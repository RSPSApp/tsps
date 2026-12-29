"use strict";

// Trouble Brewing, played as a player plays it: it joins a crew, keeps its three boilers burning, and makes one brew after another on its
// own: water, coloured water, bark, a sweetgrub and a bitternut into the hoppers, and the bottle off the conveyor. Nothing on the screen
// says what is in the hoppers or on the fires, so it keeps count of what it put there. Where everything is, is `sdk.data`'s
// (bossFight("Trouble Brewing")).

const { SCENE, apart } = require("./Rounds.BotScripts");

const ACTIVITY = "Trouble Brewing";
const TRAVEL_TICKS = 3000;
const WALK_TICKS = 150;
const ANSWER_TICKS = 8;
const CHOP_TICKS = 40;
const NUT_TICKS = 14;
const BAG = 28;
/** Meat for the mounds: a sweetgrub gets away now and then. */
const MEAT = 2;
/** Logs it lets a boiler burn down to over the least one needs, before it brings more. */
const SPARE_LOGS = 1;
/** Ticks a job takes over the walk there and back to the conveyor. */
const JOB_TICKS = 15;
/** So long it leaves a tree or a mound that gave nothing. */
const AVOID_TICKS = 60;
const DRINK_TICKS = 5;

const until = (sdk, condition, ticks) => sdk.client.actions.waitForCondition(condition, ticks).then(() => true, () => false);
const bag = (sdk, which) => sdk.client.read.getInventory(which);
const count = (sdk, id) => bag(sdk, { notes: false }).filter((item) => item.id === id).reduce((sum, item) => sum + item.amount, 0);
const slotOf = (sdk, id) => bag(sdk, { notes: false }).find((item) => item.id === id)?.slot;
const room = (sdk) => BAG - bag(sdk).length;
/** What it carries against poison, and what is left of it. */
const cureIn = (sdk) => bag(sdk, { notes: false }).find(({ id }) => sdk.data.db.item(id)?.potion?.curesPoison);
const vialIn = (sdk) => bag(sdk, { notes: false }).find(({ name }) => name === "Vial");
const place = ([x, y]) => ({ x, y });
const playing = (sdk, { field }) => { const { x, y } = sdk.client.read.getPlayer(); return x >= field.minX && x <= field.maxX && y >= field.minY && y <= field.maxY; };
const waitingIn = (sdk, { bases }) => { const { x, y } = sdk.client.read.getPlayer(); return Object.values(bases).some(({ waiting: box }) => x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY); };

/** Next to a thing, on its own floor: up and down the base's ladder where that takes it. */
async function goTo(ctx, [x, y, z = 0]) {
  const { sdk, state } = ctx;
  const { read, write, actions } = sdk.client;
  if (read.getPlayer().z !== z) {
    const [ladderX, ladderY] = state.base.ladder;
    if (z > 0) await actions.walkTo(ladderX, ladderY, 1, { z: 0, timeoutTicks: WALK_TICKS });
    const option = z > 0 ? "Climb-up" : "Climb-down";
    const ladder = read.getNearbyLocs({ radius: BAG }).find((loc) => loc.x === ladderX && loc.y === ladderY);
    if (!ladder) return false;
    write.interactLoc(ladderX, ladderY, ladder.id, option);
    if (!(await until(sdk, () => read.getPlayer().z === z, ANSWER_TICKS * 3))) return false;
  }
  return (await actions.walkTo(x, y, 1, { z, timeoutTicks: WALK_TICKS })).success;
}

const locAt = (sdk, [x, y]) => sdk.client.read.getNearbyLocs({ radius: ANSWER_TICKS }).filter((loc) => loc.x === x && loc.y === y && loc.name).at(-1);

/** Uses so many of an item on a thing, one after another; how many went. */
async function useOn(ctx, id, tile, times = 1) {
  const { sdk, state } = ctx;
  if (!(await goTo(ctx, tile))) return 0;
  let used = 0;
  while (used < times && playing(sdk, state.facts)) {
    const [before, slot, loc] = [count(sdk, id), slotOf(sdk, id), locAt(sdk, tile)];
    if (slot === undefined || !loc) break;
    sdk.client.write.useItemOnLoc(slot, tile[0], tile[1], loc.id);
    if (!(await until(sdk, () => count(sdk, id) !== before, ANSWER_TICKS))) break;
    used += Math.abs(before - count(sdk, id));
  }
  return used;
}

/** Clicks a thing's option until it holds so many of an item. */
async function takeFrom(ctx, tile, option, id, wanted, ticks = ANSWER_TICKS) {
  const { sdk, state } = ctx;
  if (!(await goTo(ctx, tile))) return false;
  while (count(sdk, id) < wanted && room(sdk) > 0 && playing(sdk, state.facts)) {
    const [before, loc] = [count(sdk, id), locAt(sdk, tile)];
    if (!loc) return false;
    sdk.client.write.interactLoc(tile[0], tile[1], loc.id, option);
    if (!(await until(sdk, () => count(sdk, id) !== before, ticks))) return false;
  }
  return count(sdk, id) >= wanted;
}

/** The nearest of a kind of place that has not just disappointed it. */
function nearestOf({ sdk, state }, tiles) {
  const { read } = sdk.client;
  const me = read.getPlayer();
  const open = tiles.filter((tile) => !(state.avoid.get(tile.join()) > read.tick()));
  return [...(open.length ? open : tiles)].sort((a, b) => apart(me, place(a)) - apart(me, place(b)))[0];
}
const avoid = ({ sdk, state }, tile) => state.avoid.set(tile.join(), sdk.client.read.tick() + AVOID_TICKS);

/** The workbench hands out one of each tool one does not hold: what more of it wants is laid down first, and picked up after. */
async function fetchTools(ctx) {
  const { sdk, state } = ctx;
  const { write, actions } = sdk.client;
  const { bench } = state.base;
  const wanted = toolsWanted(ctx);
  const first = wanted[0].id;
  if (!(await takeFrom(ctx, bench, "Take-Tool", first, Math.max(1, count(sdk, first))))) return;
  const laid = [];
  for (;;) {
    const short = wanted.filter(({ id, amount }) => count(sdk, id) + laid.filter((one) => one.id === id).length < amount);
    if (!short.length || !playing(sdk, state.facts)) break;
    for (const { id } of short) while (count(sdk, id) > 0) {
      const { x, y } = sdk.client.read.getPlayer();
      const before = count(sdk, id);
      write.dropItem(slotOf(sdk, id));
      if (!(await until(sdk, () => count(sdk, id) < before, ANSWER_TICKS))) break;
      laid.push({ id, x, y });
    }
    if (!(await takeFrom(ctx, bench, "Take-Tool", short[0].id, 1))) break;
  }
  for (const { id, x, y } of laid) {
    const before = count(sdk, id);
    write.pickup(x, y, id);
    await until(sdk, () => count(sdk, id) > before, ANSWER_TICKS);
  }
  await actions.waitForTicks(1);
}

/** Buckets for a brew's water, bowls for its colour and one for the monkey, a knife, a tinderbox and meat: how many it is short of. */
function toolsWanted({ sdk, state }) {
  const { items, brew } = state.facts;
  const has = (...ids) => ids.reduce((sum, id) => sum + count(sdk, id), 0);
  const wants = (id, amount, ...full) => ({ id, amount: amount - has(...full), short: amount - has(id, ...full) });
  return [
    wants(items.bucket, brew.water, items.water), wants(items.bowl, brew.colour + 1, state.base.colour),
    wants(items.knife, 1), wants(items.tinderbox, 1), wants(items.meat, state.meatless ? MEAT : 0),
  ].filter(({ short }) => short > 0);
}

const logsIn = (boiler, tick, { ticksPerLog }) => (boiler.lit ? Math.max(0, boiler.logs - Math.floor((tick - boiler.since) / ticksPerLog)) : boiler.logs);

/** Brings every boiler up to `most` logs, and lights what is out. */
async function stoke(ctx) {
  const { sdk, state } = ctx;
  const { read, write } = sdk.client;
  const { items, fire } = state.facts;
  const short = () => state.boilers.map((boiler) => fire.most - logsIn(boiler, read.tick(), fire));
  // The first time just enough to brew on: the rest comes while it brews.
  const level = state.boilers.some((boiler) => !boiler.lit) ? fire.least + SPARE_LOGS : fire.most;
  const wanted = Math.min(room(sdk) + count(sdk, items.logs), short().reduce((sum, one) => sum + Math.max(0, one - fire.most + level), 0));
  if (!(await takeFrom(ctx, state.base.logStore, "Take-Log", items.logs, wanted)) && !count(sdk, items.logs)) return;
  for (const [index, tile] of state.base.boilers.entries()) {
    const boiler = state.boilers[index];
    const left = logsIn(boiler, read.tick(), fire);
    const put = await useOn(ctx, items.logs, tile, Math.min(count(sdk, items.logs), level - left));
    Object.assign(boiler, { logs: left + put, since: boiler.lit && left > 0 ? read.tick() - ((read.tick() - boiler.since) % fire.ticksPerLog) : read.tick() });
    if ((boiler.lit && left > 0) || !boiler.logs) continue;
    const [firemaking, loc] = [read.getSkill("firemaking").experience, locAt(sdk, tile)];
    if (loc) write.useItemOnLoc(slotOf(sdk, items.tinderbox), tile[0], tile[1], loc.id);
    boiler.lit = await until(sdk, () => read.getSkill("firemaking").experience > firemaking, ANSWER_TICKS);
    boiler.since = read.tick();
  }
}

/** What the brew in hand still wants, over what is in its hoppers and what it carries. */
function missing({ sdk, state }, kind) {
  const { items, brew } = state.facts;
  const item = { water: items.water, colour: state.base.colour, bark: items.bark, sweetgrub: items.sweetgrubs, bitternut: items.bitternut }[kind];
  return { item, amount: brew[kind] - state.hoppers[kind] - count(sdk, item) };
}

/** The jobs that bring the brew in hand closer, each with where it is done. */
function jobs(ctx) {
  const { sdk, state } = ctx;
  const { facts, base } = state;
  const { items } = facts;
  const { read, write } = sdk.client;
  const wants = (kind) => missing(ctx, kind).amount;
  const list = [];
  const add = (name, tile, run) => list.push({ name, tile, run: () => run(tile) });

  if (wants("water") > 0) add("fetch water", base.pump, (tile) => fill(ctx, tile));

  const forMonkey = wants("bitternut") > 0 && !count(sdk, base.dyedMonkey) ? 1 : 0;
  const colour = wants("colour") + forMonkey;
  if (colour > 0) {
    if (state.kettle >= colour) add("draw coloured water", base.kettle, async (tile) => {
      const drawn = await useOn(ctx, items.bowl, tile, colour);
      state.kettle = drawn ? state.kettle - drawn : 0;
    });
    else if (state.kettle + count(sdk, base.flower) >= colour) add("steep flowers", base.kettle, async (tile) => { state.kettle += await useOn(ctx, base.flower, tile, facts.flowersCarried); });
    else add("pick flowers", nearestOf(ctx, base.flowers), (tile) => takeFrom(ctx, tile, "Pick", base.flower, facts.flowersCarried));
  }

  if (wants("sweetgrub") > 0 && count(sdk, items.meat)) add("bait a mound", nearestOf(ctx, facts.mounds), (tile) => useOn(ctx, items.meat, tile));

  if (wants("bark") > 0) add("cut a scrapey tree", nearestOf(ctx, facts.scrapeyTrees), async (tile) => {
    if (!(await takeFrom(ctx, tile, "Cut-Down", items.scrapeyLogs, 1, CHOP_TICKS))) avoid(ctx, tile);
  });

  if (wants("bitternut") > 0) {
    if (count(sdk, base.dyedMonkey)) add("send the monkey up", nearestOf(ctx, facts.bitternutTrees), async (tile) => {
      const before = count(sdk, items.bitternut);
      if (await useOn(ctx, base.dyedMonkey, tile)) await until(sdk, () => count(sdk, items.bitternut) > before, NUT_TICKS);
    });
    else if (!count(sdk, items.monkey)) add("catch a monkey", nearestOf(ctx, facts.monkeys), async (tile) => {
      await goTo(ctx, tile);
      const monkey = read.findNearbyNpc("Monkey", { option: "Catch" });
      if (!monkey) return avoid(ctx, tile);
      write.interactNpc(monkey.index, "Catch");
      if (!(await until(sdk, () => count(sdk, items.monkey) > 0, ANSWER_TICKS * 2))) avoid(ctx, tile);
    });
  }
  return list;
}

/** Every empty bucket at the pump: one click, a bucket a tick. */
async function fill(ctx, tile) {
  const { sdk, state } = ctx;
  const { items } = state.facts;
  if (!(await goTo(ctx, tile))) return;
  const [slot, loc] = [slotOf(sdk, items.bucket), locAt(sdk, tile)];
  if (slot === undefined || !loc) return;
  sdk.client.write.useItemOnLoc(slot, tile[0], tile[1], loc.id);
  await until(sdk, () => missing(ctx, "water").amount <= 0 || !playing(sdk, state.facts), ANSWER_TICKS * 2);
}

/** Up the ladder with a whole brew, and back down when it is in. */
async function pour(ctx) {
  const { sdk, state, log } = ctx;
  const { brew } = state.facts;
  for (const kind of Object.keys(brew)) state.hoppers[kind] += await useOn(ctx, missing(ctx, kind).item, state.base.hoppers[kind], brew[kind] - state.hoppers[kind]);
  if (Object.keys(brew).some((kind) => state.hoppers[kind] < brew[kind])) return;
  for (const kind of Object.keys(brew)) state.hoppers[kind] = 0;
  state.brews += 1;
  state.bottleAt = sdk.client.read.tick() + state.facts.brewTicks;
  log(`Brew ${state.brews} is in the hoppers`);
}

const troubleBrewing = {
  id: "trouble_brewing",
  name: "Trouble Brewing",
  description: "Joins a crew at Mos Le'Harmless and brews rum for it, from the pump to the bottle.",
  members: true,
  params: {
    games: { type: "number", label: "Games (0 = until stopped)", default: 0, min: 0 },
  },
  onStart({ sdk, state }) {
    Object.assign(state, { facts: sdk.data.server.bossFight(ACTIVITY), games: 0, base: null });
  },
  tasks: [
    {
      name: "count the pay",
      when: ({ sdk, state }) => state.base !== null && !playing(sdk, state.facts),
      async run({ sdk, state, log }) {
        const { read, actions } = sdk.client;
        await actions.waitForTicks(2);
        state.games += 1;
        state.base = null;
        log(`Game ${state.games}: ${state.brews} brews poured, ${state.bottles} bottles collected, ${read.getVarp(state.facts.pieces) - state.pieces} pieces of eight`);
      },
    },
    {
      name: "done",
      when: ({ params, state }) => params.games > 0 && state.games >= params.games,
      run: () => "stop",
    },
    {
      name: "take up the work",
      when: ({ sdk, state }) => state.base === null && playing(sdk, state.facts),
      run({ sdk, state }) {
        const { read } = sdk.client;
        const me = read.getPlayer();
        const base = Object.values(state.facts.bases).sort((a, b) => apart(me, place(a.start)) - apart(me, place(b.start)))[0];
        const hoppers = Object.fromEntries(Object.keys(state.facts.brew).map((kind) => [kind, 0]));
        Object.assign(state, { base, hoppers, kettle: 0, boilers: base.boilers.map(() => ({ logs: 0, lit: false, since: 0 })), avoid: new Map(), brews: 0, bottles: 0, bottleAt: null, meatless: true, pieces: read.getVarp(state.facts.pieces) });
      },
    },
    {
      name: "take the bottle",
      when: ({ sdk, state }) => state.base !== null && bottle({ sdk, state }) !== undefined,
      async run(ctx) {
        const { sdk, state } = ctx;
        if (!(await goTo(ctx, state.base.conveyor))) return;
        const rum = bottle(ctx);
        if (!rum) return;
        sdk.client.write.pickup(rum.x, rum.y, state.facts.items.rum);
        if (await until(sdk, () => !bottle(ctx), ANSWER_TICKS)) Object.assign(state, { bottles: state.bottles + 1, bottleAt: null });
      },
    },
    {
      name: "fetch tools",
      when: (ctx) => {
        if (ctx.state.base === null) return false;
        ctx.state.meatless = missing(ctx, "sweetgrub").amount > 0 && !count(ctx.sdk, ctx.state.facts.items.meat);
        return toolsWanted(ctx).length > 0;
      },
      run: fetchTools,
    },
    {
      name: "stoke the boilers",
      when: ({ sdk, state }) => state.base !== null && state.boilers.some((boiler) => logsIn(boiler, sdk.client.read.tick(), state.facts.fire) <= state.facts.fire.least) && room(sdk) >= state.boilers.length,
      run: stoke,
    },
    {
      name: "cut the bark off",
      when: ({ sdk, state }) => state.base !== null && count(sdk, state.facts.items.scrapeyLogs) > 0,
      async run({ sdk, state }) {
        const { items } = state.facts;
        sdk.client.write.useItemOnItem(slotOf(sdk, items.knife), slotOf(sdk, items.scrapeyLogs));
        await until(sdk, () => !count(sdk, items.scrapeyLogs), ANSWER_TICKS);
      },
    },
    {
      name: "dye the monkey",
      when: ({ sdk, state }) => state.base !== null && count(sdk, state.facts.items.monkey) > 0 && count(sdk, state.base.colour) > 0,
      async run({ sdk, state }) {
        const { items } = state.facts;
        sdk.client.write.useItemOnItem(slotOf(sdk, state.base.colour), slotOf(sdk, items.monkey));
        await until(sdk, () => !count(sdk, items.monkey), ANSWER_TICKS);
      },
    },
    {
      name: "pour the brew",
      when: (ctx) => ctx.state.base !== null && Object.keys(ctx.state.facts.brew).every((kind) => missing(ctx, kind).amount <= 0),
      run: pour,
    },
    {
      name: "gather for the brew",
      when: ({ state }) => state.base !== null,
      async run(ctx) {
        const { sdk, state } = ctx;
        const me = sdk.client.read.getPlayer();
        const { conveyor } = state.base;
        const stale = state.bottleAt === null ? Infinity : state.bottleAt + state.facts.bottleTicks - sdk.client.read.tick();
        if (stale <= 0) state.bottleAt = null;
        // A bottle on its way is not left to go stale: only what it can be back from in time, else it waits by the conveyor.
        const inTime = ({ tile }) => apart(me, place(tile)) + apart(place(tile), place(conveyor)) + JOB_TICKS < stale;
        const [next] = jobs(ctx).filter((job) => stale <= 0 || inTime(job)).sort((a, b) => apart(me, place(a.tile)) - apart(me, place(b.tile)));
        if (next) await next.run();
        else await goTo(ctx, conveyor);
        await ctx.sdk.client.actions.waitForTicks(1);
      },
    },
    {
      name: "wait for the game",
      when: ({ sdk, state }) => waitingIn(sdk, state.facts),
      run: ({ sdk }) => sdk.client.actions.waitForTicks(1),
    },
    {
      name: "drink the cure",
      when: ({ sdk }) => cureIn(sdk) !== undefined || vialIn(sdk) !== undefined,
      // The jungle on the way there poisons, and nobody may carry a cure into the game: it is drunk before setting out.
      async run({ sdk }) {
        const { write } = sdk.client;
        const cure = cureIn(sdk);
        if (cure) write.useItem(cure.slot, "Drink");
        else write.dropItem(vialIn(sdk).slot);
        await until(sdk, () => (cure ? cureIn(sdk)?.id !== cure.id : vialIn(sdk) === undefined), DRINK_TICKS);
      },
    },
    {
      name: "join a crew",
      async run({ sdk, state, log }) {
        const { read, write, actions } = sdk.client;
        const { start: [x, y], crew } = state.facts;
        if (bag(sdk).length) throw new Error("Only an empty-handed player may join a crew");
        const walked = await actions.walkTo(x, y, 3, { z: 0, teleports: true, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach ${crew.npc}: ${walked.message}`);
        const jimmy = read.findNearbyNpc(crew.npc, { option: crew.option });
        if (!jimmy) return void (await actions.waitForTicks(1));
        write.interactNpc(jimmy.index, crew.option);
        if (!(await until(sdk, () => waitingIn(sdk, state.facts), ANSWER_TICKS * 2))) log(read.getChat({ limit: 1 })[0]?.text ?? `${crew.npc} did not answer`);
      },
    },
  ],
};

/** A bottle of rum on its own conveyor. */
function bottle({ sdk, state }) {
  const [x, y] = state.base.conveyor;
  return sdk.client.read.getGroundItems({ radius: SCENE }).find((item) => item.id === state.facts.items.rum && item.x === x && item.y === y);
}

module.exports = { troubleBrewing };
