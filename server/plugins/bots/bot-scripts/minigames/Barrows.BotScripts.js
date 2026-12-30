"use strict";

// The Barrows, played as a player plays them: it digs into each brother's crypt and beats him, remembers under which coffin the way
// goes on, and goes down there last. In the tunnels it finds its way by the doors that open, solves the lock on the chest room, wakes
// the last brother, loots the chest, leaves by its tablet and puts the reward in the bank. The brothers are fought with the boss
// fighter's own turn. Whose grave each mound is, how they fight and how the tunnels join is `sdk.data`'s (bossFight("Barrows")).

const Fight = require("../boss-fighter/Fight.BotScripts");
const Supplies = require("../boss-fighter/Supplies.BotScripts");
const { LEVEL_IDS, skillOf } = require("../boss-fighter/Skill.BotScripts");
const { NO_JOB, SCENE, apart, inBox, nearest, due } = require("./Rounds.BotScripts");

const ACTIVITY = "Barrows";
/** The hardest hitters while the prayer is full, then as the graves lie (indexes of the brothers). */
const ORDER = Object.freeze([1, 0, 3, 4, 2, 5]);
const CRYPT_TILES = 10;
/** Before the next grave it wants this much food, else it goes to the bank first. */
const LEAST_FOOD = 4;
const NO_ESCAPE_RATIO = 0.4;
const TRAVEL_TICKS = 2000;
const DIG_TICKS = 6;
/** How long after the chest's lid is up its brother may take to come. */
const WAKE_TICKS = 10;
const TELEPORT_TICKS = 8;
/** A long way through a tunnel is walked with one click. */
const DOOR_TICKS = 8;
const REGEAR_TICKS = 60;
/** How long it may take to change back into its own gear. */
const DRESS_TICKS = 20;

const boxed = (at, [x, y, z], half) => at.z === z && apart(at, { x, y }) <= half;

/** The crypt it stands in (a brother's index), or -1. */
const cryptAt = (me, { brothers }) => brothers.findIndex(({ crypt }) => boxed(me, crypt, CRYPT_TILES));

/** Which grave is next: one whose brother still stands, the one with the tunnel under it last; with that one unknown, one it has not looked in. */
function nextGrave({ tunnel, searched }, beaten) {
  const standing = ORDER.find((index) => !beaten[index] && index !== tunnel);
  return standing ?? tunnel ?? ORDER.find((index) => !searched.includes(index)) ?? ORDER[0];
}

const other = ({ rooms }, room) => (rooms[0] === room ? rooms[1] : rooms[0]);

/**
 * The next doorway on the shortest way to a room: `{ passage, room }`, the end of the passage it opens into. `open` are the indexes of
 * the passages whose doors open; `at` is the room it stands in, or `{ passage }` in a tunnel between two. Null with no way.
 */
function nextDoor(passages, open, at, goal) {
  const steps = new Map([[goal, 0]]);
  const queue = [goal];
  while (queue.length) {
    const room = queue.shift();
    for (const index of open) {
      const { rooms } = passages[index];
      if (!rooms.includes(room) || steps.has(other(passages[index], room))) continue;
      steps.set(other(passages[index], room), steps.get(room) + 1);
      queue.push(other(passages[index], room));
    }
  }
  const far = (room) => steps.get(room) ?? Infinity;
  if (typeof at === "object") {
    const [room] = [...passages[at.passage].rooms].sort((a, b) => far(a) - far(b));
    return { passage: at.passage, room };
  }
  const ways = [...open].filter((index) => passages[index].rooms.includes(at) && far(other(passages[index], at)) < far(at));
  return ways.length ? { passage: ways[0], room: at } : null;
}

const heardSince = (sdk, serial, text) => sdk.client.read.getChat({ limit: 20 }).some((line) => line.serial > serial && line.text.includes(text));
const lastHeard = (sdk) => sdk.client.read.getChat({ limit: 1 })[0]?.serial ?? -1;

/** Clicks an object's option when it is due (Rounds' `due`), named after it. */
function clickLoc({ sdk, state }, loc, option, patience) {
  const { read, write } = sdk.client;
  const me = read.getPlayer();
  const name = `${option} ${loc.id} ${loc.x},${loc.y}`;
  if (due(state, { tick: read.tick(), name, sign: `${me.x},${me.y},${me.z}`, motion: -1, works: false, patience })) write.interactLoc(loc.x, loc.y, loc.id, option);
}

/** The brother who is on the player now, or the one it was on until his body is gone. */
function brotherNear({ sdk, state }, me) {
  const { names } = state.facts;
  return sdk.client.read.getNearbyNpcs({ radius: SCENE }).find((npc) => names.includes(npc.name)
    && ((npc.interactingPlayer && npc.interactingIndex === me.index) || (npc.index === state.visit?.mainIndex && npc.hitpoints <= 0))) ?? null;
}

/** One tick against a brother: the boss fighter's, on the ground around the player. */
function fight(ctx, me) {
  const { state, params } = ctx;
  state.visit ??= Fight.newVisit();
  const lair = { minX: me.x - SCENE, maxX: me.x + SCENE, minY: me.y - SCENE, maxY: me.y + SCENE, z: me.z };
  const { crypts, ...facts } = state.facts;
  const boss = { ...facts, name: ACTIVITY, safeHitpoints: 0, alwaysLoot: [], size: 1, lair, floor: lair, centre: { x: me.x, y: me.y, z: me.z }, entrance: { tile: facts.teleport.tile }, exit: crypts.stairs };
  Fight.turn({ ...ctx, params: { ...params, kills: 0, minFood: 0, party: 1, lootValue: Infinity } }, boss, skillOf(params));
}

/** Between fights: prayers off, its own gear on, well fed, running. */
function lookAfter(ctx) {
  const { sdk, state, params } = ctx;
  const me = sdk.client.read.getPlayer();
  Fight.rest(ctx);
  if (me.hitpoints <= me.maxHitpoints * Math.max(skillOf(params).eatAtRatio, 0.5)) Supplies.eat(sdk);
  if (!Supplies.wearAgain(sdk, state.worn)) Supplies.keepRunning(sdk);
}

/** By tablet, out of a fight it cannot finish or home with the loot; false without one. */
function breakTablet({ sdk, state }) {
  const { read, write } = sdk.client;
  const { item, option } = state.facts.teleport;
  const tablet = read.getInventory({ notes: false }).find(({ name }) => name === item);
  if (tablet && read.tick() - state.brokeAt >= TELEPORT_TICKS) {
    state.brokeAt = read.tick();
    write.useItem(tablet.slot, option);
  }
  return !!tablet;
}

/** In a crypt: the coffin until its brother is down, then the stairs; the way on when everyone else is. */
function inCrypt(ctx, index, beaten) {
  const { sdk, state, log } = ctx;
  const { read, write } = sdk.client;
  const { coffin, stairs, tunnel } = state.facts.crypts;
  const me = read.getPlayer();
  const dialog = read.getDialog();
  const others = beaten.every((down, brother) => down || brother === index);
  if (dialog) {
    if (dialog.options?.includes(tunnel.confirm)) {
      if (state.tunnel !== index) log(`The tunnels are under ${state.facts.names[index]}`);
      state.tunnel = index;
      write.clickDialog(dialog.options.indexOf(others ? tunnel.confirm : tunnel.decline));
      state.enters = others;
    } else if (!dialog.options?.length) write.continueDialog();
    return;
  }
  if (heardSince(sdk, state.enteredAt, coffin.empty) && !state.searched.includes(index)) state.searched.push(index);
  const done = state.looted || (state.tunnel === index ? !others : beaten[index] && (state.tunnel !== null || !beaten.every(Boolean) || state.searched.includes(index)));
  const wanted = done ? stairs : coffin;
  const loc = nearest(me, read.getNearbyLocs({ radius: CRYPT_TILES }).filter(({ name, options }) => name === wanted.object && options.includes(wanted.option)));
  if (loc) clickLoc(ctx, loc, wanted.option);
}

/** The picture on the lock: the answer that goes with the row, clicked. */
function solveLock({ sdk, state, log }, { first, options, answers }) {
  const { read, write } = sdk.client;
  const modelOf = (uid) => read.getWidgetState(uid).model?.modelId ?? read.getWidgetState(uid).model;
  const answer = answers[modelOf(first)];
  const right = options.find(({ model }) => modelOf(model) === answer);
  if (!right || read.tick() === state.answeredAt) return;
  state.answeredAt = read.tick();
  log("Solved the lock");
  write.clickComponent(right.button);
}

/** The ladder to leave by: the one it saw while there was only one to see. Farther off the client shows all four again, and three lead nowhere. */
function wayUp(state, ladders) {
  if (ladders.length === 1) [state.ladder] = ladders;
  return state.ladder ?? ladders[0] ?? null;
}

/** In the tunnels: door by door to the chest, and once it is looted out by tablet or by the ladder. */
function inTunnels(ctx) {
  const { sdk, state, log } = ctx;
  const { read } = sdk.client;
  const { tunnels } = state.facts;
  const { rooms, passages, door, chest, ladder, lock } = tunnels;
  const me = read.getPlayer();
  if (!state.looted && heardSince(sdk, state.enteredAt, chest.says)) {
    Object.assign(state, { looted: true, chests: state.chests + 1 });
    log(`Chest ${state.chests}: looted`);
  }
  // Looted before the script (re)started: there is nothing left to stay for, and nothing to count.
  if (!state.looted && heardSince(sdk, state.enteredAt, chest.empty)) {
    state.looted = true;
    log("The chest was looted already");
  }
  if (read.isInterfaceOpen(lock.interface)) {
    solveLock(ctx, lock);
    return;
  }
  if (state.looted && breakTablet(ctx)) return;
  const locs = read.getNearbyLocs({ radius: SCENE });
  const inRoom = rooms.findIndex((floor) => inBox(me, floor));
  if (inRoom >= 0) state.passage = null;
  const goal = state.looted ? wayUp(state, locs.filter(({ name, x, y, options }) => name === ladder.object && options.includes(ladder.option) && rooms.some((floor) => inBox({ x, y, z: floor.z }, floor)))) : null;
  const goalRoom = state.looted ? rooms.findIndex((floor) => goal && inBox({ ...goal, z: me.z }, floor)) : chest.room;
  if (inRoom === goalRoom) {
    const loc = goal ?? nearest({ x: chest.tile[0], y: chest.tile[1] }, locs.filter(({ name }) => name === chest.object));
    if (!loc) return;
    if (goal) {
      clickLoc(ctx, loc, ladder.option);
      return;
    }
    // The lid wakes the last brother: what lies in it waits until he is down, or has not come.
    const lid = loc.options.includes(chest.option);
    if (lid) state.lidAt = read.tick();
    if (lid || beatenOf(sdk, state.facts).every(Boolean) || read.tick() - state.lidAt > WAKE_TICKS) clickLoc(ctx, loc, loc.options.find((option) => option !== "Close"));
    return;
  }
  const opens = new Set(locs.filter(({ name, options }) => name === door.object && options.includes(door.option)).map(({ x, y }) => `${x},${y}`));
  const open = passages.map(({ doors }, index) => (doors.some(({ x, y }) => opens.has(`${x},${y}`)) ? index : -1)).filter((index) => index >= 0);
  const between = () => passages.map(({ doors }, index) => ({ index, tiles: Math.min(...doors.map((leaf) => apart(me, leaf))) })).filter(({ index }) => open.includes(index)).sort((a, b) => a.tiles - b.tiles)[0]?.index;
  const next = nextDoor(passages, open, inRoom >= 0 ? inRoom : { passage: state.passage ??= between() }, goalRoom);
  if (!next) return;
  if (inRoom >= 0) state.passage = next.passage;
  const leaf = nearest(me, passages[next.passage].doors.filter(({ room }) => room === next.room));
  const loc = locs.find(({ name, x, y }) => name === door.object && x === leaf.x && y === leaf.y);
  if (loc) clickLoc(ctx, loc, door.option, apart(me, leaf) <= 1 ? undefined : DOOR_TICKS);
}

async function walkTo({ sdk, state }, at, tolerance, what) {
  const walked = await sdk.client.actions.walkTo(at.x, at.y, tolerance, { z: at.z, timeoutTicks: TRAVEL_TICKS });
  if (!walked.success && state.diedAt === null) throw new Error(`Could not reach ${what}: ${walked.message}`);
}

const beatenOf = (sdk, { crypts }) => crypts.brothers.map(({ beaten }) => sdk.client.read.getVarbit(beaten) === 1);
const NEW_RUN = () => ({ tunnel: null, searched: [], looted: false, ladder: null });

const barrows = {
  id: "barrows",
  name: "Barrows",
  description: "Runs the Barrows chest after chest: beats the six brothers in their crypts, finds the way through the tunnels, solves the lock, loots the chest and banks the reward.",
  members: true,
  params: {
    chests: { type: "number", label: "Chests to loot (0 = forever)", default: 0, min: 0 },
    skill: { type: "choice", label: "Skill", choices: [...LEVEL_IDS], default: "average" },
  },
  onStart({ sdk, state }) {
    state.facts = sdk.data.server.bossFight(ACTIVITY);
    const food = Supplies.foodCount(sdk);
    if (!state.packed || food >= state.packedFood) Object.assign(state, { packed: Supplies.packed(sdk), packedFood: food });
    state.worn = sdk.client.read.getEquipment().map(({ name }) => name);
    state.ammo = Supplies.wornAmmo(sdk);
    Object.assign(state, { chests: 0, kills: 0, deaths: 0, diedAt: null, visit: null, passage: null, enteredAt: lastHeard(sdk), brokeAt: -Infinity, answeredAt: null, lidAt: -Infinity, needsBank: false, ...NEW_RUN(), ...NO_JOB });
  },
  tasks: [
    {
      name: "check supplies",
      when: ({ state }) => !state.worn.length || !state.packed.some(({ name }) => name === state.facts.crypts.item),
      run({ log, state }) {
        log(`Set out with your gear on and a ${state.facts.crypts.item.toLowerCase()} in the bag; the script packs the same again from the bank`);
        return "stop";
      },
    },
    {
      name: "after a death",
      when: ({ sdk, state }) => state.diedAt !== null || sdk.client.read.getPlayer().hitpoints <= 0,
      async run(ctx) {
        const { sdk, state, log } = ctx;
        const { read, actions } = sdk.client;
        if (state.diedAt === null) {
          Object.assign(state, { diedAt: read.tick(), deaths: state.deaths + 1, visit: null });
          log(`Died (${state.deaths})`);
        }
        await actions.waitForTicks(1);
        const worn = read.getEquipment().map(({ name }) => name);
        if (read.getPlayer().hitpoints > 0 && state.worn.every((name) => worn.includes(name))) {
          Object.assign(state, { diedAt: null, needsBank: Supplies.foodCount(sdk) < state.packedFood });
          return undefined;
        }
        if (read.tick() - state.diedAt <= REGEAR_TICKS) return undefined;
        log("Its gear is gone: fetch it from the grave, then start the script again");
        return "stop";
      },
    },
    {
      name: "underground",
      when: ({ sdk, state }) => {
        const me = sdk.client.read.getPlayer();
        return inBox(me, state.facts.tunnels) || cryptAt(me, state.facts.crypts) >= 0;
      },
      async run(ctx) {
        const { sdk, state } = ctx;
        const { read, actions } = sdk.client;
        const me = read.getPlayer();
        const { chest, lock } = state.facts.tunnels;
        // What the chest gave is shown over the bag, which cannot be clicked until that is closed.
        if (read.isInterfaceOpen(chest.interface)) {
          sdk.client.write.closeModal();
          await actions.waitForTicks(1);
          return;
        }
        const brother = brotherNear(ctx, me);
        if (brother && brother.index !== (state.visit?.mainIndex ?? brother.index)) state.visit = null;
        if (me.hitpoints <= me.maxHitpoints * NO_ESCAPE_RATIO && Supplies.foodCount(sdk) === 0 && breakTablet(ctx)) state.needsBank = true;
        else if (brother) fight(ctx, me);
        else {
          state.visit = null;
          if (!read.isInterfaceOpen(lock.interface)) lookAfter(ctx);
          if (inBox(me, state.facts.tunnels)) inTunnels(ctx);
          else inCrypt(ctx, cryptAt(me, state.facts.crypts), beatenOf(sdk, state.facts));
        }
        await actions.waitForTicks(1);
      },
    },
    {
      name: "bank",
      when: ({ sdk, state }) => state.looted || state.needsBank || Supplies.foodCount(sdk) < Math.min(LEAST_FOOD, state.packedFood),
      async run(ctx) {
        const { sdk, state, log } = ctx;
        Fight.rest(ctx);
        await sdk.client.actions.dismissBlockingUI();
        // The bank would keep whatever of its own gear is still in the bag.
        for (let tick = 0; tick < DRESS_TICKS && Supplies.wearAgain(sdk, state.worn); tick++) await sdk.client.actions.waitForTicks(1);
        await walkTo(ctx, state.facts.bank, 3, "the bank");
        const short = await Supplies.restock(sdk, state.packed, state.ammo);
        if (short.length) log(`The bank ran short of ${short.join(", ")}`);
        const looted = state.looted;
        state.needsBank = false;
        if (looted) Object.assign(state, NEW_RUN());
        if (looted && ctx.params.chests > 0 && state.chests >= ctx.params.chests) return "stop";
        if (Supplies.foodCount(sdk) >= Math.min(LEAST_FOOD, state.packedFood)) return undefined;
        log("Not enough food for another trip; stopping");
        return "stop";
      },
    },
    {
      name: "dig",
      async run(ctx) {
        const { sdk, state } = ctx;
        const { read, write, actions } = sdk.client;
        const { brothers, item, spade: tool, option } = state.facts.crypts;
        lookAfter(ctx);
        const { mound: [x, y, z] } = brothers[nextGrave(state, beatenOf(sdk, state.facts))];
        await walkTo(ctx, { x, y, z }, 1, "the mound");
        const spade = read.getInventory({ notes: false }).find(({ id }) => id === tool);
        if (!spade) {
          ctx.log(`It has no ${item.toLowerCase()} left to dig with`);
          return "stop";
        }
        state.enteredAt = lastHeard(sdk);
        write.useItem(spade.slot, option);
        await actions.waitForCondition(() => read.getPlayer().z === brothers[0].crypt[2], DIG_TICKS).catch(() => null);
        return undefined;
      },
    },
  ],
  onStop(ctx) {
    try {
      Fight.rest(ctx);
    } catch {
      // Logged out: nothing to turn off.
    }
  },
};

module.exports = { barrows, _test: { nextGrave, nextDoor, cryptAt } };
