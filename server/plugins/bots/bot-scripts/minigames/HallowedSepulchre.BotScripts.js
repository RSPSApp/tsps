"use strict";

// The Hallowed Sepulchre, run after run: down the lobby stairs, floor by floor past the traps (SepulchreTraps), and out by the obelisk, or
// on floor 5 with what the Grand Hallowed Coffin holds. The floors and their traps are `sdk.data`'s (bossFight("Hallowed Sepulchre")).

const { NO_JOB, SCENE, apart, due, talk } = require("./Rounds.BotScripts");
const { trapMap, distances, nextStep } = require("./SepulchreTraps.BotScripts");

const ACTIVITY = "Hallowed Sepulchre";
const SIDE = 96;
const MOST_SIDE = 64;
/** How far off a bolt shows. */
const SIGHT = 14;
const TALK_TICKS = 80;
const ENTER_TICKS = 30;
const SEEN_TICKS = 100;
const TRAVEL_TICKS = 3000;
/** So long without a floor's end or a new floor, and the run is given up. */
const LOST_TICKS = 700;
/** An obstacle takes no longer than this to cross. */
const ASTRAY_TICKS = 12;
/** Below this it eats, and drinks for its run energy. */
const EAT_BELOW = 25;
const TIRED = 25;
const ENERGY = /^(?:Stamina|Super energy|Energy) potion/;
const LAST_WORDS = /You need (?:an?|at least)/i;

const plain = (text) => text.replace(/<[^>]+>/g, "");
const locOf = (sdk, id) => sdk.client.read.getNearbyLocs({ radius: SCENE }).filter((loc) => loc.id === id);

/** The lines of chat that are new to it. */
function heard({ sdk, state }) {
  const lines = sdk.client.read.getChat({ limit: 40 }).filter(({ serial }) => serial > state.heard);
  if (lines.length) state.heard = Math.max(...lines.map(({ serial }) => serial));
  return lines.map((line) => ({ ...line, text: plain(line.text) }));
}

/** A floor as it begins: which it is, by which of its starts, and since when its traps turn. */
function newFloor({ sdk, state }, number, tick) {
  const facts = state.facts.floors[number - 1];
  const map = sdk.client.read.getTemplateTile();
  const me = sdk.client.read.getPlayer();
  const start = facts.starts.find(({ at }) => at[0] === map.x && at[1] === map.y) ?? facts.starts[0];
  // Every tile of the floor lies as far from its place on the map as the player does from theirs.
  return { number, facts, route: start.route, leg: 0, far: null, startedAt: tick, traps: trapMap(facts, state.facts), off: { x: me.x - map.x, y: me.y - map.y }, job: { ...NO_JOB } };
}

/** The walking map of the plane the player is on, by map tile. */
function walkingMap(sdk, floor) {
  const [x0, y0] = floor.facts.source;
  const parts = new Map();
  // Boxes that lie over each other: one leaves out the steps over its own edge.
  for (const x of [0, SIDE - MOST_SIDE]) {
    for (const y of [0, SIDE - MOST_SIDE]) {
      const minX = x0 + x + floor.off.x, minY = y0 + y + floor.off.y;
      const found = sdk.client.queries.walkMap({ minX, maxX: minX + MOST_SIDE - 1, minY, maxY: minY + MOST_SIDE - 1 });
      for (const [id, next] of Object.entries(found)) {
        const [tx, ty] = id.split(",").map(Number);
        const name = `${tx - floor.off.x},${ty - floor.off.y}`;
        if ((parts.get(name)?.length ?? -1) < next.length) parts.set(name, next.map((tile) => ({ x: tile.x - floor.off.x, y: tile.y - floor.off.y })));
      }
    }
  }
  return (id) => parts.get(id) ?? [];
}

/** Whether a bolt shot on a tick is where it would be by now on its lane; null for one not shot yet or out of sight. */
function watchBolts({ sdk, state }, floor, tick, me) {
  const bolts = sdk.client.read.getNearbyNpcs({ radius: SIGHT }).filter(({ id }) => state.facts.boltNpcs.includes(id)).map(({ x, y }) => ({ x: x - floor.off.x, y: y - floor.off.y }));
  const seen = ({ at: [x, y], way: [dx, dy] }, out, born) => {
    const there = { x: x + dx * out, y: y + dy * out };
    if (born > tick || apart(there, me) > SIGHT) return null;
    return bolts.some((bolt) => bolt.x === there.x && bolt.y === there.y) ? 1 : 0;
  };
  return Object.assign(seen, { now: tick });
}

/** Off the way to its obstacle for long: a trap has sent it back past one it had behind it, so it looks for the one it can get to. */
function astray(floor) {
  floor.astray = (floor.astray ?? 0) + 1;
  if (floor.astray < ASTRAY_TICKS) return;
  floor.leg = (floor.leg || floor.route.length) - 1;
  floor.far = null;
  floor.astray = 0;
}

/** One tick of a floor. */
function floorTurn(ctx, floor) {
  const { sdk } = ctx;
  const { read, write } = sdk.client;
  const now = read.tick();
  const map = read.getTemplateTile();
  if (!map) return;
  const at = { x: map.x, y: map.y };
  const leg = floor.route[floor.leg];
  if (leg.to && map.z === leg.to[2] && apart(at, { x: leg.to[0], y: leg.to[1] }) <= 1 && !leg.from.some(([x, y, z]) => z === map.z && x === at.x && y === at.y)) {
    floor.leg += 1;
    floor.far = null;
    return;
  }
  const [, , z] = leg.from[0];
  if (map.z !== z) return astray(floor);
  if (!floor.far) {
    floor.steps = walkingMap(sdk, floor);
    floor.far = distances(leg.from.map(([x, y]) => ({ x, y })), floor.steps);
  }
  const left = floor.far.get(`${at.x},${at.y}`);
  // The Grand Coffin stands behind a barrier that lets one through but looks shut: a click walks there.
  if (left === undefined && leg.to) return astray(floor);
  floor.astray = 0;
  if (!left) {
    const [x, y] = leg.at;
    if (due(floor.job, { tick: now, name: `leg ${floor.leg}`, sign: `${at.x},${at.y},${map.z}`, motion: -1, works: false, patience: 6 })) {
      const loc = locOf(sdk, leg.id).find((one) => one.x === x + floor.off.x && one.y === y + floor.off.y);
      write.interactLoc(x + floor.off.x, y + floor.off.y, leg.id, loc?.options[0] ?? 1);
    }
    return;
  }
  const tick = now - floor.startedAt;
  const to = nextStep(floor.traps, { me: at, z, tick, far: floor.far, steps: floor.steps, seen: watchBolts(ctx, floor, tick, at) });
  if (to.x !== at.x || to.y !== at.y) write.walk(to.x + floor.off.x, to.y + floor.off.y, true);
}

/** Eats and drinks on the way; both without stopping. */
function keepUp(sdk) {
  const { read, write } = sdk.client;
  const me = read.getPlayer();
  const pack = read.getInventory({ notes: false });
  const food = me.hitpoints < EAT_BELOW && pack.find(({ id }) => sdk.data.server.isFood(id));
  if (food) write.useItem(food.slot, 1);
  const potion = me.runEnergy < TIRED && pack.find(({ name }) => ENERGY.test(name));
  if (potion) write.useItem(potion.slot, "Drink");
}

/** From the lobby stairs to the lobby again. */
async function play(ctx) {
  const { sdk, state, params, log } = ctx;
  const { read, write, actions } = sdk.client;
  const { facts } = state;
  const begins = new RegExp(facts.says.begins);
  let floor = null;
  let done = 0;
  let since = read.tick();
  let refused = false;
  while (read.tick() - since < LOST_TICKS) {
    for (const line of heard(ctx)) {
      if (begins.test(line.text)) {
        floor = newFloor(ctx, (floor?.number ?? 0) + 1, line.tick);
        since = line.tick;
      }
      if (/^You have completed Floor \d/.test(line.text)) {
        done += 1;
        log(`${line.text.split("!")[0]} in ${floor ? line.tick - floor.startedAt : "?"} ticks`);
      }
      if (LAST_WORDS.test(line.text)) refused = true;
    }
    const inside = read.getTemplateTile();
    const [x, y] = facts.door.stand;
    if (floor && apart(inside, { x, y }) < SCENE / 2) break;
    if (floor) {
      keepUp(sdk);
      const last = floor.leg === floor.route.length - 1;
      const looted = read.getVarbit(facts.looted) === 1;
      const enough = floor.number >= params.floors || refused || looted;
      if (last && (looted || (enough && floor.number < facts.floors.length))) {
        const obelisk = read.getNearbyLocs({ radius: SCENE }).find((loc) => loc.options.includes("Quick-exit"));
        if (!obelisk) throw new Error("No obelisk in sight to leave by");
        if (due(floor.job, { tick: read.tick(), name: "leave", sign: `${inside.x},${inside.y}`, motion: -1, works: false, patience: 8 })) write.interactLoc(obelisk.x, obelisk.y, obelisk.id, "Quick-exit");
      } else floorTurn(ctx, floor);
    }
    await actions.waitForTicks(1);
  }
  state.runs += 1;
  if (done > state.best) state.best = done;
  log(floor && done ? `Finished ${done} floor${done === 1 ? "" : "s"}` : `Got no further than floor ${floor?.number ?? 0}`);
}

const hallowedSepulchre = {
  id: "hallowed_sepulchre",
  name: "Hallowed Sepulchre",
  description: "Runs the Hallowed Sepulchre's floors past their traps, as far down as its Agility goes, and loots the Grand Hallowed Coffin.",
  members: true,
  params: {
    runs: { type: "number", label: "Runs to make (0 = forever)", default: 0, min: 0 },
    floors: { type: "number", label: "The lowest floor to go down to", default: 5, min: 1, max: 5 },
  },
  onStart({ sdk, state }) {
    Object.assign(state, { facts: sdk.data.server.bossFight(ACTIVITY), runs: 0, best: 0, heard: sdk.client.read.getChat({ limit: 1 })[0]?.serial ?? -1 });
  },
  tasks: [
    { name: "done", when: ({ params, state }) => params.runs > 0 && state.runs >= params.runs, run: () => "stop" },
    {
      name: "meet the stranger",
      when: ({ sdk, state }) => locOf(sdk, state.facts.door.id).length > 0 && sdk.client.read.getVarbit(state.facts.met) === 0,
      async run({ sdk, state }) {
        const { read, write, actions } = sdk.client;
        const { npc: id, option } = state.facts.host;
        const seen = () => read.getNearbyNpcs({ radius: SCENE }).find((npc) => npc.id === id || npc.shownId === id);
        // Just arrived, they may not have come into view yet.
        await actions.waitForCondition(() => Boolean(seen()), SEEN_TICKS).catch(() => null);
        const host = seen();
        if (!host) throw new Error("The Mysterious Stranger is not in sight");
        write.interactNpc(host.index, option);
        await actions.waitForCondition(() => read.getDialog() !== null, ENTER_TICKS).catch(() => null);
        await talk(sdk, [], () => read.getDialog() === null && read.getVarbit(state.facts.met) === 1, TALK_TICKS);
        if (read.getVarbit(state.facts.met) === 0) throw new Error("The Mysterious Stranger would not explain the place");
      },
    },
    {
      name: "a run",
      when: ({ sdk, state }) => locOf(sdk, state.facts.door.id).length > 0,
      async run(ctx) {
        const { sdk, state } = ctx;
        const { read, write, actions } = sdk.client;
        const [stairs] = locOf(sdk, state.facts.door.id);
        const from = read.getTemplateTile();
        write.interactLoc(stairs.x, stairs.y, stairs.id, stairs.options[0]);
        const away = () => apart(read.getTemplateTile(), from) > SCENE;
        await talk(sdk, state.facts.answers, away, ENTER_TICKS);
        if (!away()) throw new Error(`The way down stays shut: ${read.getDialog()?.text ?? read.getChat({ limit: 1 })[0]?.text}`);
        await play(ctx);
      },
    },
    {
      name: "to the Sepulchre",
      when: () => true,
      async run({ sdk, state }) {
        const { read, write, actions } = sdk.client;
        const { object, at: [x, y, z] } = state.facts.mausoleum;
        const walked = await actions.walkTo(x, y, 2, { z, teleports: true, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach the mausoleum: ${walked.message}`);
        const [door] = locOf(sdk, object);
        if (!door) throw new Error("No door to the mausoleum in sight");
        write.interactLoc(door.x, door.y, door.id, state.facts.mausoleum.option);
        await actions.waitForCondition(() => locOf(sdk, state.facts.door.id).length > 0, ENTER_TICKS).catch(() => null);
        await actions.waitForTicks(4);
      },
    },
  ],
};

module.exports = { hallowedSepulchre };
