"use strict";

// The Volcanic Mine, played as a player plays it: it pays Petrified Pete, climbs down, keeps the two eastern chambers open or blocked as
// their gas asks, crosses the lava on what its water hardens, mines the boulder from stop to stop until it falls into the vortex, and is up
// the ladder before the volcano erupts or the mine caves in. The mine's map, screen and rules are `sdk.data`'s
// (bossFight("Volcanic Mine")), the lava is the cache's map.

const Supplies = require("../boss-fighter/Supplies.BotScripts");
const { SCENE, apart, talk } = require("./Rounds.BotScripts");

const ACTIVITY = "Volcanic Mine";
const PROTECTION = "Protect from Missiles";
const TRAVEL_TICKS = 3000;
const ANSWER_TICKS = 10;
const TALK_TICKS = 25;
/** It eats below this share of its health, and goes home when it has no food and less than the second. */
const EAT_AT = 0.6;
const NO_FOOD_AT = 0.45;
/** Food it wants to go down with. */
const LEAST_FOOD = 8;
/** Trips it fetches the fee for at once. */
const TRIPS_PAID = 10;
/** What a tile of lava costs on a way, in steps: a throw and a wait. Ticks the way home may take over its reckoning. */
const LAVA_STEPS = 6;
const HOME_SPARE = 30;
/** The stability moves once in so many ticks. A fall is reckoned to go on as the last one, and this much worse. */
const STABLE_EVERY = 25;
const FALL_SPARE = 3;
/** Stability it keeps in hand over the way home. */
const STABLE_SPARE = 8;
/** Gas past these (open and falling, blocked and rising) is worth crossing the mine for; past the nearer ones, a chamber it is beside anyway. */
const FAR_GAS = [35, 65];
const NEAR_GAS = [47, 53];
/** What a vent nobody inspected is taken to hold at the start, and what a chamber adds or lets out a tick. */
const GUESSED_GAS = 50;
const GAS_DRIFT = 0.15;
/** Throws of water it keeps over what the way home takes. */
const SPARE_THROWS = 3;
const MAP_SIDE = 60;
/** The lava is looked up in squares of this half side, at most so many places each. */
const PATCH = 10;
const PATCH_SITES = 500;
/** A chamber is beside its way only this near. */
const DETOUR = 20;
/** No point gained for so long, and it clicks again. */
const IDLE_TICKS = 8;
/** A vent is worth going to read this near, over no more lava than this. */
const VENT_WAY = 25;
const VENT_LAVA = 2;
const WALK_STRETCH = 12;
const UNREADY_CLICK = 4;

const key = (x, y) => `${x},${y}`;
const SIDES = [[0, 1], [1, 0], [0, -1], [-1, 0]];
const until = (sdk, condition, ticks) => sdk.client.actions.waitForCondition(condition, ticks).then(() => true, () => false);
const varOf = ({ sdk, state }, name) => sdk.client.read.getVarbit(state.facts.vars[name]);
/** Where it stands on the mine's own map. */
const here = ({ sdk, state }) => { const { x, y, z } = sdk.client.read.getPlayer(); return { x: x - state.shift.x, y: y - state.shift.y, z }; };

const inside = (ctx) => {
  if (ctx.state.shift === null) return false;
  const { level } = ctx.state.facts;
  const { x, y } = here(ctx);
  return x >= level.minX && x <= level.maxX && y >= level.minY && y <= level.maxY;
};

/** The mine's floor as the client has it: which tiles can be walked, and which are lava. */
function survey({ sdk, state }) {
  const { level, lava } = state.facts;
  const steps = {};
  for (let y = level.minY; y <= level.maxY; y += MAP_SIDE) {
    const box = { minX: level.minX, maxX: level.maxX, minY: y, maxY: Math.min(level.maxY, y + MAP_SIDE) };
    for (const [tile, to] of Object.entries(sdk.client.queries.walkMap({ minX: box.minX + state.shift.x, maxX: box.maxX + state.shift.x, minY: box.minY + state.shift.y, maxY: box.maxY + state.shift.y }))) steps[tile] = [...(steps[tile] ?? []), ...to];
  }
  const own = ({ x, y }) => key(x - state.shift.x, y - state.shift.y);
  const floor = new Map(Object.entries(steps).map(([tile, to]) => { const [x, y] = tile.split(",").map(Number); return [own({ x, y }), new Set(to.map(own))]; }));
  // Patch by patch: one lookup lists only so many places.
  const molten = new Set();
  for (let x = level.minX; x <= level.maxX + PATCH; x += PATCH) {
    for (let y = level.minY; y <= level.maxY + PATCH; y += PATCH) {
      for (const site of sdk.data.cache.objectSites({ id: lava, near: { x, y, z: level.z }, radius: PATCH, limit: PATCH_SITES })) molten.add(key(site.x, site.y));
    }
  }
  return { floor, molten };
}

/** Whether a tile can be stepped on now: lava that was hardened can. */
const openNow = ({ sdk, state }, [x, y]) => {
  const at = { minX: x + state.shift.x, maxX: x + state.shift.x, minY: y + state.shift.y, maxY: y + state.shift.y };
  return Object.keys(sdk.client.queries.walkMap(at)).length > 0;
};

/** The way the boulder still has to go: no water there, and no standing in it. */
function inItsWay({ facts, stage }, x, y) {
  return stage < facts.boulders.length && facts.boulders.some(({ at: [west, south], width }, index) => index >= stage && x >= west && x < west + width
    && y < south + width && y >= (index === stage ? south : facts.boulders[index - 1].at[1]));
}

/** The tiles along the sides of a square thing. */
function beside({ x, y, width = 1 }) {
  const along = Array.from({ length: width }, (_, step) => step);
  return new Set(along.flatMap((step) => [[x + step, y - 1], [x + step, y + width], [x - 1, y + step], [x + width, y + step]]).map(([a, b]) => key(a, b)));
}

/** The cheapest way to any of `goals`, straight steps only, over lava where that is shorter: its tiles, from the first step on; null when there is none. */
function wayTo(ctx, goals) {
  const { state, sdk } = ctx;
  const { floor, molten } = state.map;
  const from = here(ctx);
  const tick = sdk.client.read.tick();
  const cost = (tile) => (floor.has(tile) || state.crust.get(tile) > tick ? 1 : molten.has(tile) ? LAVA_STEPS : Infinity);
  const start = key(from.x, from.y);
  const best = new Map([[start, 0]]);
  const back = new Map();
  const rings = [[start]];
  for (let total = 0; total < rings.length; total++) {
    for (const tile of rings[total] ?? []) {
      if (best.get(tile) !== total) continue;
      if (goals.has(tile)) {
        const way = [];
        for (let at = tile; at !== start; at = back.get(at)) way.unshift(at.split(",").map(Number));
        return way;
      }
      const [x, y] = tile.split(",").map(Number);
      for (const [dx, dy] of SIDES) {
        const next = key(x + dx, y + dy);
        // From floor to floor only where nothing stands between; the walls of the mine are between floor tiles.
        if (floor.has(tile) && floor.has(next) && !floor.get(tile).has(next) && !floor.get(next).has(tile)) continue;
        const sum = total + cost(next);
        if (!(sum < (best.get(next) ?? Infinity)) || inItsWay(state, x + dx, y + dy)) continue;
        best.set(next, sum);
        back.set(next, tile);
        (rings[sum] ??= []).push(next);
      }
    }
  }
  return null;
}

const moltenOn = ({ sdk, state }, way) => way.filter(([x, y]) => !state.map.floor.has(key(x, y)) && !(state.crust.get(key(x, y)) > sdk.client.read.tick())).length;

/** One step of a way: walks to where the next lava is, or hardens it. */
async function follow(ctx, way) {
  const { sdk, state } = ctx;
  const { read, write, actions } = sdk.client;
  const { vessel } = state.facts;
  const click = ([x, y]) => write.walk(x + state.shift.x, y + state.shift.y, true);
  const [next] = way;
  if (!state.map.floor.has(key(...next)) && !openNow(ctx, next)) {
    state.crust.delete(key(...next));
    const slot = read.getInventory({ notes: false }).find((item) => item.id === vessel.id)?.slot;
    if (slot === undefined) return void (state.leaving ??= "its water is out");
    // The water goes where it faces, and a click on the lava turns it there.
    click(next);
    await actions.waitForTicks(1);
    write.useItem(slot, vessel.option);
    state.throws -= 1;
    if (await until(sdk, () => openNow(ctx, next), 2)) state.crust.set(key(...next), read.tick() + vessel.crustTicks - ANSWER_TICKS);
    return;
  }
  let reach = 0;
  while (reach + 1 < Math.min(way.length, WALK_STRETCH) && (state.map.floor.has(key(...way[reach + 1])) || openNow(ctx, way[reach + 1]))) reach++;
  // One bend at a time: the server's own way to the tile would else cut it.
  const straight = way.slice(0, reach + 1).findIndex((tile, index, list) => index > 1 && tile[0] !== list[0][0] && tile[1] !== list[0][1]);
  const target = way[straight > 0 ? straight - 1 : reach];
  click(target);
  const goal = key(...target);
  await until(sdk, () => { const { x, y } = here(ctx); return key(x, y) === goal || shaken(ctx); }, Math.ceil(reach / 2) + 2);
}

/** A stalactite over its head: it has a moment to step aside. */
function shaken({ sdk, state }) {
  const { read } = sdk.client;
  const me = read.getPlayer();
  return read.getGraphics({ sinceTick: read.tick() - 1 }).some((graphic) => graphic.id === state.facts.stalactite && graphic.x === me.x && graphic.y === me.y);
}

/** What keeps it alive, each tick; true when that took the tick. */
async function mindItself(ctx) {
  const { sdk, state } = ctx;
  const { read, write, actions } = sdk.client;
  const me = read.getPlayer();
  if (me.hitpoints <= me.maxHitpoints * EAT_AT) Supplies.eat(sdk);
  if (me.hitpoints <= me.maxHitpoints * NO_FOOD_AT && !Supplies.foodCount(sdk)) state.leaving ??= "its food is out";
  Supplies.restorePrayer(sdk);
  if (!read.isPrayerActive(PROTECTION) && me.prayerPoints > 0) write.togglePrayer(PROTECTION);
  if (!shaken(ctx)) return false;
  const { x, y } = here(ctx);
  const aside = SIDES.map(([dx, dy]) => [x + dx, y + dy]).find((tile) => state.map.floor.has(key(...tile)) && !inItsWay(state, ...tile));
  if (!aside) return false;
  write.walk(aside[0] + state.shift.x, aside[1] + state.shift.y);
  await actions.waitForTicks(1);
  return true;
}

const locOf = ({ sdk, state }, ids, { x, y } = {}) => sdk.client.read.getNearbyLocs({ radius: SCENE })
  .find((loc) => ids.includes(loc.id) && (x === undefined || (loc.x === x + state.shift.x && loc.y === y + state.shift.y)));

/** Keeps its reckoning of the gas: what the screen shows of a vent, else what the chamber did to it since the start. */
function reckonGas(ctx) {
  const { sdk, state } = ctx;
  const { read } = sdk.client;
  const tick = read.tick();
  for (const chamber of state.facts.chambers) {
    const blocked = (varOf(ctx, "chambers") & chamber.bit) !== 0;
    const shown = read.getVarbit(chamber.gas);
    const held = (state.gas[chamber.name]?.gas ?? GUESSED_GAS) + (blocked ? 1 : -1) * GAS_DRIFT * (tick - state.gasAt);
    state.gas[chamber.name] = { gas: shown === state.facts.gas.unknown ? Math.min(100, Math.max(0, held)) : shown, blocked };
  }
  state.gasAt = tick;
}

/** The nearest chamber whose gas goes the wrong way, if it is far enough gone for the way there; null for none. */
function chamberToTend(ctx) {
  const { state } = ctx;
  const me = here(ctx);
  const wrong = ({ gas, blocked }, [low, high]) => (blocked ? gas > high : gas < low);
  const chambers = state.facts.chambers.map((chamber) => ({ ...chamber, ...state.gas[chamber.name], far: apart(me, chamber) })).sort((a, b) => a.far - b.far);
  return chambers.find((chamber) => {
    if (!wrong(chamber, chamber.far <= DETOUR ? NEAR_GAS : FAR_GAS)) return false;
    // There and home again on the water it has.
    const way = wayTo(ctx, beside({ ...chamber, width: 2 }));
    return way !== null && state.throws > moltenOn(ctx, way) * 2 + SPARE_THROWS;
  }) ?? null;
}

/** The nearest vent it has yet to read, when that is no long way about: until then a chamber's gas is a guess. */
function ventToRead(ctx) {
  const { sdk, state } = ctx;
  const { chambers, gas } = state.facts;
  const me = here(ctx);
  const unread = chambers.filter((chamber) => sdk.client.read.getVarbit(chamber.gas) === gas.unknown).sort((a, b) => apart(me, a.vent) - apart(me, b.vent));
  return unread.find(({ vent }) => {
    const way = wayTo(ctx, beside({ ...vent, width: 1 }));
    return way !== null && way.length <= VENT_WAY && moltenOn(ctx, way) <= VENT_LAVA;
  })?.vent ?? null;
}

/** What it goes for now: the tiles it is done from, and what is clicked there. */
function pickGoal(ctx) {
  const { sdk, state } = ctx;
  const { facts } = state;
  const { read } = sdk.client;
  const { boulders, stairs } = facts;
  if (state.leaving) return { name: "home", at: new Set([key(stairs.foot[0], stairs.foot[1])]), loc: () => locOf(ctx, [read.findNearbyLoc("Staircase", { option: "Climb-up" })?.id]), option: "Climb-up" };

  const vent = ventToRead(ctx);
  if (vent) return { name: `vent ${vent.x}`, at: beside({ ...vent, width: 1 }), loc: () => locOf(ctx, [facts.vent.id], vent), option: locOf(ctx, [facts.vent.id], vent)?.options.find(Boolean) };
  const chamber = chamberToTend(ctx);
  if (chamber) {
    const { open, blocked: shut, rock } = facts.chamber;
    const { blocked } = chamber;
    if (!blocked && !read.getInventory({ notes: false }).some((item) => item.id === rock.item)) {
      return { name: "rock", at: beside(chamber.rock), loc: () => locOf(ctx, [rock.id], chamber.rock), option: "Take" };
    }
    return { name: `chamber ${chamber.name}`, at: beside({ ...chamber, width: 2 }), loc: () => locOf(ctx, [blocked ? shut : open], chamber), option: blocked ? "Mine" : "Block" };
  }
  const { at: [x, y], width } = boulders[Math.min(state.stage, boulders.length - 1)];
  return { name: "boulder", at: beside({ x, y, width }), loc: () => locOf(ctx, [boulders[state.stage]?.id]), option: "Mine" };
}

/** Whether it stands where it would see the boulder at its stop: far off, one out of view says nothing. */
function nearBoulder(ctx) {
  const { facts, stage } = ctx.state;
  if (stage >= facts.boulders.length) return false;
  const { at: [x, y], width } = facts.boulders[stage];
  return apart(here(ctx), { x: x + width / 2, y: y + width / 2 }) <= width;
}

/** Whether it is time to go: the clock against the way home, the mine's stability, its water. */
function mindTheMine(ctx) {
  const { sdk, state } = ctx;
  const { read } = sdk.client;
  const { clock, stairs, vortex, boulders } = state.facts;
  const seen = boulders.findIndex(({ id }) => locOf(ctx, [id]));
  if (seen > state.stage) state.stage = seen;
  else if (seen < 0 && state.seen === state.stage && nearBoulder(ctx)) state.stage += 1; // broken off: it floats to its next stop
  state.seen = seen < 0 ? null : seen;
  const stability = varOf(ctx, "stability");
  if (stability !== state.stability) Object.assign(state, { fall: Math.max(0, state.stability - stability), stability });
  if (state.leaving || read.tick() % ANSWER_TICKS) return;
  if (read.getChat({ limit: 30 }).some((line) => line.tick >= state.since && line.text === vortex)) state.leaving = "the boulder is in the vortex";
  const home = wayTo(ctx, new Set([key(stairs.foot[0], stairs.foot[1])])) ?? [];
  const lava = moltenOn(ctx, home);
  const trip = home.length + lava * 3;
  if (varOf(ctx, "time") <= clock.warning + trip + HOME_SPARE) state.leaving = "the volcano will erupt";
  else if (stability <= (Math.floor(trip / STABLE_EVERY) + 1) * (state.fall + FALL_SPARE) + STABLE_SPARE) state.leaving = "the mine is unstable";
  else if (state.throws <= lava + SPARE_THROWS) state.leaving = "its water runs low";
}

const volcanicMine = {
  id: "volcanic_mine",
  name: "Volcanic Mine",
  description: "Mines the boulder down the Volcanic Mine's channel, keeps the mine stable and gets out before it erupts.",
  members: true,
  params: {
    games: { type: "number", label: "Games (0 = until stopped)", default: 0, min: 0 },
  },
  onStart({ sdk, state }) {
    Object.assign(state, { facts: sdk.data.server.bossFight(ACTIVITY), games: 0, shift: null, unpaid: false, packed: Supplies.packed(sdk) });
  },
  onStop({ sdk }) {
    if (sdk.client.read.isPrayerActive(PROTECTION)) sdk.client.write.togglePrayer(PROTECTION);
  },
  tasks: [
    {
      name: "work the mine",
      when: (ctx) => inside(ctx) && here(ctx).z === ctx.state.facts.level.z,
      async run(ctx) {
        const { sdk, state } = ctx;
        const { read, write, actions } = sdk.client;
        state.map ??= survey(ctx);
        state.points = Math.max(state.points, varOf(ctx, "points"));
        if (await mindItself(ctx)) return;
        reckonGas(ctx);
        mindTheMine(ctx);
        const goal = pickGoal(ctx);
        const me = here(ctx);
        if (!goal.at.has(key(me.x, me.y))) {
          state.clicked = null;
          const way = wayTo(ctx, goal.at);
          if (way?.length) return void (await follow(ctx, way));
          return void (await actions.waitForTicks(1));
        }
        const gained = `${goal.name} ${read.getSkill("mining").experience} ${varOf(ctx, "points")}`;
        if (gained !== state.gained) Object.assign(state, { gained, gainedAt: read.tick() });
        const loc = goal.loc();
        if (loc && (state.clicked !== `${goal.name} ${loc.id}` || read.tick() - Math.max(state.gainedAt, state.clickedAt) >= IDLE_TICKS)) {
          write.interactLoc(loc.x, loc.y, loc.id, goal.option);
          Object.assign(state, { clicked: `${goal.name} ${loc.id}`, clickedAt: read.tick() });
        }
        if (read.getDialog()) write.continueDialog();
        await actions.waitForTicks(1);
      },
    },
    {
      name: "stairs and ladder",
      when: inside,
      async run(ctx) {
        const { sdk, state, log } = ctx;
        const { read, write, actions } = sdk.client;
        const { stairs, exit } = state.facts;
        if (read.getDialog()) write.continueDialog();
        if (state.leaving) {
          const [ladderX, ladderY, z] = state.facts.start;
          await actions.walkTo(ladderX + state.shift.x, ladderY + state.shift.y, 2, { z, timeoutTicks: ANSWER_TICKS * 4 });
          const ladder = read.findNearbyLoc(exit.object, { option: exit.option });
          if (ladder) write.interactLoc(ladder.x, ladder.y, ladder.id, exit.option);
          if (!(await until(sdk, () => !inside(ctx), ANSWER_TICKS * 3))) return;
          state.games += 1;
          state.shift = null;
          if (read.isPrayerActive(PROTECTION)) write.togglePrayer(PROTECTION);
          return void log(`Game ${state.games}: ${state.points} points, boulder stage ${Math.min(state.stage + 1, state.facts.boulders.length)}; it left as ${state.leaving}`);
        }
        const [x, y] = [stairs.x + state.shift.x, stairs.y + state.shift.y];
        await actions.walkTo(x, y, 1, { z: read.getPlayer().z, timeoutTicks: ANSWER_TICKS * 4 });
        const stair = read.getNearbyLocs({ radius: ANSWER_TICKS }).find((loc) => loc.x === x && loc.y === y);
        if (varOf(ctx, "time") > state.facts.clock.warning && stair) write.interactLoc(x, y, stair.id, "Climb-down");
        await until(sdk, () => read.getPlayer().z === state.facts.level.z, UNREADY_CLICK);
      },
    },
    {
      name: "fetch what Pete kept",
      when: ({ state }) => state.shift !== null,
      async run({ sdk, state, log }) {
        const { read, write, actions } = sdk.client;
        const { keeper, outside: [x, y, z] } = state.facts;
        log(`It fell in the mine with ${state.points} points`);
        state.shift = null;
        const walked = await actions.walkTo(x, y, 2, { z, teleports: true, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not get back to the mine: ${walked.message}`);
        const pete = read.findNearbyNpc(keeper.npc, { option: keeper.option });
        if (pete) write.interactNpc(pete.index, keeper.option);
        await actions.waitForTicks(ANSWER_TICKS);
      },
    },
    {
      name: "done",
      when: ({ params, state }) => params.games > 0 && state.games >= params.games,
      run: () => "stop",
    },
    {
      name: "not let in",
      when: ({ sdk, state }) => sdk.client.read.getSkill("mining").level < state.facts.mining,
      run({ state, log }) {
        log(`The mine asks for ${state.facts.mining} Mining`);
        return "stop";
      },
    },
    {
      name: "fetch the fee",
      when: ({ state }) => state.unpaid,
      async run({ sdk, state, log }) {
        const { read, actions } = sdk.client;
        const { bank: { x, y, z }, fee: { item, amount } } = state.facts;
        const held = () => read.getInventory().filter(({ name }) => name === item).reduce((sum, { count }) => sum + count, 0);
        if (held() < amount) {
          const walked = await actions.walkTo(x, y, 1, { z, teleports: true, timeoutTicks: TRAVEL_TICKS });
          if (!walked.success) throw new Error(`Could not reach the bank: ${walked.message}`);
          const opened = await actions.openBank();
          if (!opened.success) throw new Error(`Could not open the bank: ${opened.message}`);
          const banked = read.getBankItems().find(({ name }) => name === item)?.count ?? 0;
          if (banked > 0) await actions.withdrawItem(item, Math.min(banked, amount * TRIPS_PAID));
          await actions.closeBank();
        }
        state.unpaid = false;
        if (held() >= amount) return undefined;
        log(`It has not the ${amount} ${item} Pete asks`);
        return "stop";
      },
    },
    {
      name: "restock",
      when: ({ sdk }) => Supplies.foodCount(sdk) < LEAST_FOOD,
      async run({ sdk, state }) {
        const { x, y, z } = state.facts.bank;
        const walked = await sdk.client.actions.walkTo(x, y, 1, { z, teleports: true, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach the bank: ${walked.message}`);
        await Supplies.restock(sdk, state.packed);
        if (Supplies.foodCount(sdk) < LEAST_FOOD) throw new Error("Out of food");
      },
    },
    {
      name: "go down",
      async run({ sdk, state }) {
        const { read, write, actions } = sdk.client;
        const { way, start, fee, outside: [x, y, z] } = state.facts;
        if (apart(read.getPlayer(), { x, y }) > ANSWER_TICKS || read.getPlayer().z !== z) {
          const walked = await actions.walkTo(x, y, 2, { z, teleports: true, timeoutTicks: TRAVEL_TICKS });
          if (!walked.success) throw new Error(`Could not reach the mine: ${walked.message}`);
        }
        const click = (option) => { const loc = read.findNearbyLoc(way.object, { option }); if (loc) write.interactLoc(loc.x, loc.y, loc.id, option); };
        click(way.pay);
        await until(sdk, () => read.getDialog() !== null, ANSWER_TICKS);
        await talk(sdk, [way.answer], () => !read.getDialog(), TALK_TICKS);
        const from = read.getPlayer();
        const since = read.tick();
        click(way.down);
        const down = await until(sdk, () => apart(from, read.getPlayer()) > MAP_SIDE || read.getDialog() !== null, ANSWER_TICKS);
        state.unpaid = !down && read.getChat({ limit: 10 }).some((line) => line.tick >= since && line.text === fee.unpaid);
        // A game under way: Pete says so, and it waits for the next.
        if (!down || read.getDialog()) return void (await talk(sdk, [], () => !read.getDialog(), TALK_TICKS), await actions.waitForTicks(ANSWER_TICKS));
        const at = read.getPlayer();
        Object.assign(state, {
          shift: { x: at.x - start[0], y: at.y - start[1] }, map: null, crust: new Map(), throws: state.facts.vessel.throws, stage: 0, seen: null, points: 0,
          leaving: null, gas: {}, gasAt: read.tick(), stability: 0, fall: 0, clicked: null, clickedAt: 0, gained: "", gainedAt: 0, since: read.tick(),
        });
      },
    },
  ],
};

module.exports = { volcanicMine };
