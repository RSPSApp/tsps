"use strict";

// The Mage Training Arena, played as a player plays it: one room after another, a visit at a time. The Telekinetic mazes are solved from the
// walls on the map; the item worth most and the bonus shape are read off the overlays. What the rooms are is `sdk.data`'s
// (bossFight("Mage Training Arena")); a script reads and clicks only.

const Supplies = require("../boss-fighter/Supplies.BotScripts");
const { apart, inBox, nearest, SCENE } = require("./Rounds.BotScripts");

const ACTIVITY = "Mage Training Arena";
const TRAVEL_TICKS = 3000;
/** Ticks for a click on something across a room, and for a cast to show. */
const WALK_TICKS = 40;
const CAST_TICKS = 6;
/** The guardian's glide over the longest side of a maze, with the grab's flight before it. */
const GLIDE_TICKS = 16;
const OVERLAY_TICKS = 15;
/** Telekinetic Grab's reach. */
const GRAB_REACH = 10;
/** Clicks in a row that come to nothing before a room is given up for this trip to the bank. */
const FRUITLESS = 5;
/** What a visit is, in what each room pays for: coins (10 points), orbs (two rewards of runes) and deposits of fruit. */
const VISIT_COINS = 1000;
const VISIT_ORBS = 40;
const VISIT_FRUIT = 5;
/** All of a stack, however large. */
const ALL = 1_000_000;
/** Below this share of its hitpoints the bones that fall in the Graveyard have hurt enough for a banana. */
const HURT = 0.4;
const SIDES = [[0, 1], [0, -1], [1, 0], [-1, 0]];

const me = (sdk) => sdk.client.read.getPlayer();
const items = (sdk, id) => sdk.client.read.getInventory().filter((item) => item.id === id);
const held = (sdk, id) => items(sdk, id).reduce((sum, { count }) => sum + count, 0);
const free = (sdk) => 28 - sdk.client.read.getInventory().length;
const locs = (sdk, ids) => sdk.client.read.getNearbyLocs({ radius: SCENE }).filter(({ id }) => ids.includes(id));
const shown = (sdk, name) => !sdk.client.read.isWidgetHidden(sdk.client.read.componentId(name));
const number = (sdk, name) => Number(String(sdk.client.read.getWidgetText(sdk.client.read.componentId(name)) ?? "").replace(/\D/g, "")) || 0;
/** The points the hall shows for a room; null before it was ever shown. */
const pointsOf = (sdk, room) => sdk.client.read.getWidgetText(sdk.client.read.componentId(room.points));
const inside = (sdk, { box }) => { const at = me(sdk); return inBox(at, { ...box, z: box.z ?? at.z }); };

async function until(sdk, done, ticks) {
  for (let waited = 0; waited < ticks && !done(); waited++) await sdk.client.actions.waitForTicks(1);
  return done();
}

/** Clicks a map object and waits for what comes of it. */
function click(sdk, loc, option, done, ticks = WALK_TICKS) {
  if (!loc) return false;
  sdk.client.write.interactLoc(loc.x, loc.y, loc.id, option);
  return until(sdk, done, ticks);
}

/** Casts on an item of the pack until it is gone. */
function castOn(sdk, id, spell) {
  const before = held(sdk, id);
  sdk.client.write.spellOnItem(items(sdk, id)[0].slot, spell);
  return until(sdk, () => held(sdk, id) < before, CAST_TICKS);
}

/** The best of a list of spells for the level, those it had no runes for left out. */
function bestSpell(sdk, spells, spent) {
  const { level } = sdk.client.read.getSkill("magic");
  return spells.find((spell) => spell.level <= level && !spent.has(spell.name))?.name ?? null;
}

/** Notes a click that came to nothing; too many in a row say `spell` has no runes left. */
function count(state, worked, spell) {
  state.failed = worked ? 0 : state.failed + 1;
  if (state.failed < FRUITLESS) return;
  state.spent.add(spell);
  state.failed = 0;
}

// --- The Telekinetic Theatre

/** The shortest run of pulls that slides a statue from `from` to `goal`, each `[dx, dy]`, over a walk map; null when there is none. */
function solve(map, from, goal) {
  const open = (x, y, dx, dy) => map[`${x},${y}`]?.some((to) => to.x === x + dx && to.y === y + dy);
  const queue = [{ x: from.x, y: from.y, pulls: [] }];
  const seen = new Set([`${from.x},${from.y}`]);
  for (const at of queue) {
    if (at.x === goal[0] && at.y === goal[1]) return at.pulls;
    for (const [dx, dy] of SIDES) {
      let { x, y } = at;
      while (open(x, y, dx, dy)) { x += dx; y += dy; }
      if (seen.has(`${x},${y}`)) continue;
      seen.add(`${x},${y}`);
      queue.push({ x, y, pulls: [...at.pulls, [dx, dy]] });
    }
  }
  return null;
}

/** Where to stand on the side of the maze a pull comes from: in reach of the statue, and near. */
function standFor(map, { minX, maxX, minY, maxY }, [dx, dy], statue, at) {
  const row = [];
  for (let step = 1; step < Math.max(maxX - minX, maxY - minY); step++) row.push(dx === 0 ? { x: minX + step, y: dy > 0 ? maxY : minY } : { x: dx > 0 ? maxX : minX, y: minY + step });
  const free = row.filter(({ x, y }) => map[`${x},${y}`]);
  const near = free.filter((tile) => apart(tile, statue) <= GRAB_REACH);
  return nearest(at, near) ?? nearest(statue, free);
}

async function maze(sdk, state, room) {
  const { read, write, queries, actions } = sdk.client;
  const guardian = () => read.getNearbyNpcs({ radius: SCENE }).find(({ id }) => room.guardian.includes(id));
  const statue = guardian();
  if (!statue) {
    // It stands out of sight of where the longest mazes let one in.
    const { x, y } = me(sdk);
    const { walls: { minX, maxX, minY, maxY, z } } = room.mazes.filter(({ walls }) => walls.z === me(sdk).z).sort((a, b) => apart(me(sdk), a.arrive) - apart(me(sdk), b.arrive))[0];
    const walked = await actions.walkTo(Math.min(maxX, Math.max(minX, x)), Math.min(maxY, Math.max(minY, y)), 1, { z, timeoutTicks: WALK_TICKS });
    return void count(state, walked.success, room.spell);
  }
  if (statue.options.includes(room.next)) {
    state.done++;
    if (state.done >= room.inARow) return undefined;
    write.interactNpc(statue.index, room.next);
    await until(sdk, () => { const next = guardian(); return next && !next.options.includes(room.next); }, WALK_TICKS);
    return undefined;
  }
  const here = room.mazes.find(({ walls }) => inBox(statue, walls));
  const { walls } = here;
  const map = queries.walkMap({ minX: walls.minX - 1, maxX: walls.maxX + 1, minY: walls.minY - 1, maxY: walls.maxY + 1 });
  const pulls = solve(map, statue, here.goal);
  if (!pulls?.length) throw new Error(`No way through the maze at ${walls.minX}, ${walls.minY}`);
  const stand = standFor(map, walls, pulls[0], statue, me(sdk));
  if (me(sdk).x !== stand.x || me(sdk).y !== stand.y) {
    const walked = await actions.walkTo(stand.x, stand.y, 0, { z: walls.z, timeoutTicks: WALK_TICKS });
    if (!walked.success) return void count(state, false, room.spell);
  }
  const moved = () => { const now = guardian(); return !now || now.x !== statue.x || now.y !== statue.y; };
  write.spellOnNpc(statue.index, room.spell);
  const worked = await until(sdk, moved, CAST_TICKS);
  count(state, worked, room.spell);
  // It is pulled again once it stands still: with its own options back, or the next maze's.
  if (worked) await until(sdk, () => (guardian()?.options.length ?? 0) > 0, GLIDE_TICKS);
  return undefined;
}

// --- The Alchemists' Playground

/** What each thing converts into now, by item id: the costs on the overlay. */
const costsOf = (sdk, room) => new Map(room.costs.map(({ item, cost }) => [item, number(sdk, cost)]));

async function alchemy(sdk, state, room) {
  const { actions } = sdk.client;
  const costs = costsOf(sdk, room);
  const sign = [...costs.values()].join();
  // New costs: the things have moved round the cupboards as well.
  if (sign !== state.sign) Object.assign(state, { sign, start: null });
  const coins = held(sdk, room.coins);
  if (coins >= VISIT_COINS) {
    if (await click(sdk, nearest(me(sdk), locs(sdk, [room.collector.id])), room.collector.option, () => held(sdk, room.coins) === 0)) state.done = Infinity;
    return;
  }
  const best = [...costs.keys()].reduce((a, b) => (costs.get(b) > costs.get(a) ? b : a));
  const carried = [...costs.keys()].filter((id) => held(sdk, id) > 0).sort((a, b) => costs.get(b) - costs.get(a));
  // One slot is the coins'.
  const spare = free(sdk) - (coins > 0 ? 0 : 1);
  if (carried[0] === best || (carried.length > 0 && spare < 1)) {
    const spell = bestSpell(sdk, room.spells, state.spent);
    if (!spell) return void (state.done = Infinity);
    const at = sdk.client.read.tick();
    count(state, await castOn(sdk, carried[0], spell), spell);
    await actions.waitForTicks(Math.max(1, room.castTicks - (sdk.client.read.tick() - at)));
    return;
  }
  const index = state.start === null ? null : (room.order.indexOf(best) + state.start) % room.cupboards.length;
  const cupboard = index === null ? nearest(me(sdk), locs(sdk, room.cupboards).filter(({ id }) => id !== state.empty)) : locs(sdk, [room.cupboards[index]])[0];
  const before = new Map([...costs.keys()].map((id) => [id, held(sdk, id)]));
  const found = () => [...costs.keys()].find((id) => held(sdk, id) > before.get(id));
  await click(sdk, cupboard, room.take, () => found() !== undefined, WALK_TICKS / 2);
  state.empty = found() === undefined ? cupboard?.id : null;
  // One cupboard tells what all six hold.
  const holds = room.order.indexOf(found() ?? null);
  state.start = (room.cupboards.indexOf(cupboard.id) - holds + room.cupboards.length) % room.cupboards.length;
}

// --- The Enchanting Chamber

async function enchanting(sdk, state, room) {
  const { actions } = sdk.client;
  const shapes = [room.dragonstone, ...room.shapes.map(({ item }) => item)].filter((id) => held(sdk, id) > 0);
  if (shapes.length === 0) state.filling = true;
  if (free(sdk) === 0) state.filling = false;
  const orbs = held(sdk, room.orb);
  if (orbs > 0 && shapes.length === 0) {
    if (!(await click(sdk, nearest(me(sdk), locs(sdk, [room.hole.id])), room.hole.option, () => held(sdk, room.orb) === 0))) return;
    state.orbs += orbs;
    if (state.orbs >= VISIT_ORBS) state.done = Infinity;
    return;
  }
  if (state.filling) {
    const bonus = room.shapes.find((shape) => shown(sdk, shape.bonus));
    const before = free(sdk);
    await click(sdk, nearest(me(sdk), locs(sdk, [(bonus ?? room.shapes[0]).pile])), room.pile, () => free(sdk) < before);
    return;
  }
  const spell = bestSpell(sdk, room.spells, state.spent);
  if (!spell) return void (state.done = Infinity);
  count(state, await castOn(sdk, shapes[0], spell), spell);
  await actions.waitForTicks(1);
}

// --- The Creature Graveyard

async function graveyard(sdk, state, room) {
  const { write } = sdk.client;
  const { hitpoints, maxHitpoints } = me(sdk);
  const fruit = held(sdk, room.fruit);
  if (fruit > 0 && hitpoints < maxHitpoints * HURT) {
    write.useItem(items(sdk, room.fruit)[0].slot, "Eat");
    return void (await until(sdk, () => held(sdk, room.fruit) < fruit, CAST_TICKS));
  }
  if (fruit > 0) {
    if (await click(sdk, nearest(me(sdk), locs(sdk, [room.chute.id])), room.chute.option, () => held(sdk, room.fruit) === 0)) state.done++;
    if (state.done >= VISIT_FRUIT) state.done = Infinity;
    return;
  }
  const bones = room.bones.reduce((sum, id) => sum + held(sdk, id), 0);
  const worth = room.bones.reduce((sum, id, kind) => sum + held(sdk, id) * (kind + 1), 0);
  // As many bones as turn into a pack of fruit.
  if (worth < bones + free(sdk)) {
    const before = free(sdk);
    await click(sdk, nearest(me(sdk), locs(sdk, room.piles)), room.pile, () => free(sdk) < before);
    return;
  }
  if (state.spent.has(room.spell)) return void (state.done = Infinity);
  write.spellOnTarget(room.spell);
  count(state, await until(sdk, () => held(sdk, room.fruit) > 0, CAST_TICKS), room.spell);
}

const PLAY = { telekinetic: maze, alchemists: alchemy, enchanting, graveyard };
/** Whether a visit to a room is over: what it came for is done, or the runes are. */
const visited = (state, room) => state.done >= (room.inARow ?? Infinity) || state.done === Infinity || (room.spell !== undefined && state.spent.has(room.spell));
/** Whether a room can be played with the level and the runes left. */
const playable = (sdk, state, room) => sdk.client.read.getSkill("magic").level >= room.level
  && (room.spells ? bestSpell(sdk, room.spells, state.spent) !== null : !state.spent.has(room.spell));

const mageTrainingArena = {
  id: "mage_training_arena",
  name: "Mage Training Arena",
  description: "Plays the four rooms of the Mage Training Arena in turn for Pizazz Points: the mazes, the alchemy, the enchanting and the graveyard.",
  members: true,
  params: {
    room: { type: "string", label: "Room", options: ["all", "telekinetic", "alchemists", "enchanting", "graveyard"], default: "all" },
    visits: { type: "number", label: "Visits to rooms (0 = until stopped)", default: 0, min: 0 },
  },
  onStart({ sdk, state }) {
    const facts = sdk.data.server.bossFight(ACTIVITY);
    Object.assign(state, { facts, room: null, last: null, packed: false, visits: 0, spent: new Set() });
  },
  tasks: [
    {
      name: "play",
      when: ({ sdk, state }) => state.facts.chambers.some((room) => inside(sdk, room)),
      async run({ sdk, state, log }) {
        const { facts } = state;
        const room = facts.chambers.find((one) => inside(sdk, one));
        if (state.room !== room) Object.assign(state, NEW_VISIT, { room, shown: pointsOf(sdk, room), experience: sdk.client.read.getSkillXp("magic") });
        if (!visited(state, room)) return PLAY[room.key](sdk, state, room);
        for (const way of locs(sdk, [facts.out.id]).sort((a, b) => apart(me(sdk), a) - apart(me(sdk), b))) {
          if (await click(sdk, way, facts.out.option, () => !inside(sdk, room))) break;
        }
        if (inside(sdk, room)) throw new Error(`Could not leave the ${room.name}`);
        // The hall shows the points once it has taken the player in.
        await sdk.client.actions.waitForTicks(1);
        await until(sdk, () => ![null, state.shown].includes(pointsOf(sdk, room)), OVERLAY_TICKS);
        if (sdk.client.read.getSkillXp("magic") > state.experience) state.visits++;
        Object.assign(state, { room: null, last: room });
        log(`Visit ${state.visits}: the ${room.name}, ${number(sdk, room.points)} points now`);
        return undefined;
      },
    },
    {
      name: "enough",
      when: ({ state, params }) => params.visits > 0 && state.visits >= params.visits,
      run: () => "stop",
    },
    {
      name: "pack runes",
      when: ({ sdk, state, params }) => !state.packed || !choice(sdk, state, params),
      async run({ sdk, state, params, log }) {
        const { read, actions } = sdk.client;
        const { chambers, runes, bank } = state.facts;
        const least = Math.min(...chambers.filter(({ key }) => params.room === "all" || params.room === key).map(({ level }) => level));
        if (read.getSkill("magic").level < least) {
          log(`The rooms ask for ${least} magic`);
          return "stop";
        }
        const pack = read.getInventory();
        // It comes with nothing but runes: the rooms let no coins, fruit or clues in.
        const ready = pack.length > 0 && pack.every(({ name }) => runes.includes(name));
        if (!state.packed && ready) return void (state.packed = true);
        const walked = await actions.walkTo(bank.x, bank.y, 3, { z: bank.z, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach the bank: ${walked.message}`);
        await Supplies.restock(sdk, runes.map((name) => ({ name, amount: ALL })));
        const more = read.getInventory().some(({ name, count }) => count > (pack.find((item) => item.name === name)?.count ?? 0));
        if (!more && state.packed) {
          log("It has no runes left for the rooms, nor has its bank");
          return "stop";
        }
        state.spent.clear();
        state.packed = true;
        return undefined;
      },
    },
    {
      name: "to a room",
      async run({ sdk, state, params }) {
        const { hall } = state.facts;
        const [x, y, z] = hall.at;
        if (apart(me(sdk), { x, y }) > 8 || me(sdk).z !== z) {
          const walked = await sdk.client.actions.walkTo(x, y, 2, { z, timeoutTicks: TRAVEL_TICKS });
          if (!walked.success) throw new Error(`Could not reach the arena: ${walked.message}`);
        }
        const room = choice(sdk, state, params);
        if (!(await click(sdk, locs(sdk, [room.portal])[0], "Enter", () => inside(sdk, room)))) throw new Error(`Could not enter the ${room.name}`);
      },
    },
  ],
};

const NEW_VISIT = Object.freeze({ done: 0, failed: 0, sign: null, start: null, empty: null, filling: true, orbs: 0 });

/** The next room: the one after the last it was in that it can play. */
function choice(sdk, state, { room: wanted }) {
  const { chambers } = state.facts;
  const from = chambers.indexOf(state.last) + 1;
  return [...chambers.slice(from), ...chambers.slice(0, from)].find((room) => (wanted === "all" || room.key === wanted) && playable(sdk, state, room)) ?? null;
}

module.exports = { mageTrainingArena, solve };
