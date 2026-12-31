"use strict";

// Stealing artefacts, played as a player plays it: Captain Khaled names a house, it picks the lock of the drawers there and runs the artefact
// back to him, going round the guards of the streets. The houses, drawers and guards are `sdk.data`'s (bossFight("Stealing artefacts")).

const { apart, ask, inBox, nearest, talk, SCENE } = require("./Rounds.BotScripts");

const ACTIVITY = "Stealing artefacts";
const TRAVEL_TICKS = 2000;
const TALK_TICKS = 60;
const CLIMB_TICKS = 12;
const HOUSE_TILES = 9;
const PICK_TICKS = 15;
/** How far it looks ahead as it runs from the guards. */
const AHEAD_TICKS = 14;
/** It picks the lock with so much run energy left: they walk, it has to run. */
const ENERGY_WANTED = 45;
/** It sets out when it sees a way that gets it so many tiles on; else it goes back up the house's ladder until the guards have wandered off. */
const HEADWAY = 22;
const HIDE_TICKS = 20;
/** Where it can wait, it sets out only when the way is open with guards that see so much farther. */
const MARGIN = 2;
/** Held up for so long it stops minding that, and for so long it runs for it: to be caught only costs it another errand. */
const BOLD_TICKS = 40;
const RUSH_TICKS = 120;
/** And after so long it no longer minds them at all. */
const BLIND_TICKS = 320;

const tileOf = ([x, y, z]) => ({ x, y, z });
const key = (x, y) => `${x},${y}`;
/** Walks where nobody is after it, to have the energy to run where they are. */
function pace(sdk, run) {
  const { read, write } = sdk.client;
  if (read.runToggled(read.self()) !== run) write.setRun(run);
}
const carries = (sdk, names) => sdk.client.read.getInventory({ notes: false }).some(({ name }) => names.includes(name));

async function walk(sdk, tile, distance, what) {
  const { x, y, z } = tileOf(tile);
  const walked = await sdk.client.actions.walkTo(x, y, distance, { z, timeoutTicks: TRAVEL_TICKS });
  if (!walked.success) throw new Error(`Could not reach ${what}: ${walked.message}`);
}

/** The house Khaled last sent it to, from what he said. */
function named(sdk, { houses }) {
  const said = sdk.client.read.getDialog()?.text ?? "";
  return houses.find(({ label }) => said.includes(`the ${label}`)) ?? null;
}

/** The ladder by a house's drawers. */
function ladderOf(sdk, { ladder }, { tile }) {
  return nearest(tileOf(tile), sdk.client.read.getNearbyLocs({ radius: SCENE }).filter((near) => near.name === ladder.object && near.options.includes(ladder.option)));
}

/** Whether it is at the ladder before any guard could be. */
function ladderFirst(sdk, state, house) {
  const { read } = sdk.client;
  const loc = ladderOf(sdk, state.facts, house);
  const mine = loc ? apart(read.getPlayer(), loc) : Infinity;
  return mine <= HOUSE_TILES && read.getNearbyNpcs({ radius: SCENE }).every((npc) => !state.facts.guards.names.includes(npc.name) || apart(npc, loc) > mine / 2 + 1);
}

/** Up or down it. */
async function climb(sdk, state, house, z) {
  const { read, write, actions } = sdk.client;
  const { ladder } = state.facts;
  const loc = ladderOf(sdk, state.facts, house);
  if (!loc) throw new Error("No ladder in sight");
  write.interactLoc(loc.x, loc.y, loc.id, ladder.option);
  await actions.waitForCondition(() => read.getPlayer().z === z, CLIMB_TICKS).catch(() => null);
}

/** How many steps it is from every tile of the streets to the nearest of these. */
function distances(steps, goals) {
  const found = new Map(goals.map(({ x, y }) => [key(x, y), 0]));
  const queue = [...goals];
  for (const at of queue) {
    const next = found.get(key(at.x, at.y)) + 1;
    for (const tile of steps[key(at.x, at.y)] ?? []) {
      if (found.has(key(tile.x, tile.y))) continue;
      found.set(key(tile.x, tile.y), next);
      queue.push(tile);
    }
  }
  return found;
}

/** Distance from a guard's usual beat. Both bridge guards have the same id. */
function outside({ x, y }, { minX, maxX, minY, maxY }) {
  return Math.max(0, minX - x, x - maxX, minY - y, y - maxY);
}

function watching({ x, y, id }, patrols) {
  const matches = patrols.filter(patrol => patrol.id === id);
  const beat = matches.reduce((best, next) => outside({ x, y }, next) < outside({ x, y }, best) ? next : best);
  return { x, y, beat };
}

/** Scripted guards pursue in sight even off their route. Estimate their return by the nearest point in bounds. */
function pursue(steps, guard, seen, { sight }) {
  const { beat } = guard;
  if (apart(guard, seen) <= 1) return guard;
  const returning = outside(guard, beat) > 0 && (!beat.scripted || apart(guard, seen) > sight);
  if (!returning && apart(guard, seen) > sight) return guard;
  const prey = !returning ? seen : beat.scripted ? {
    x: Math.max(beat.minX, Math.min(beat.maxX, guard.x)),
    y: Math.max(beat.minY, Math.min(beat.maxY, guard.y)),
  } : tileOf(beat.post);
  const dx = Math.sign(prey.x - guard.x), dy = Math.sign(prey.y - guard.y);
  const open = steps[key(guard.x, guard.y)] ?? [];
  for (const [x, y] of [[dx, dy], [dx, 0], [0, dy]]) {
    const tile = (x || y) && open.find((step) => step.x === guard.x + x && step.y === guard.y + y);
    if (tile) return { x: tile.x, y: tile.y, beat };
  }
  return guard;
}

/** The streets as steps, with how far everywhere is from their end (`away`) and from the nearest spot that no guard ever sees (`haven`). */
function chart(sdk, { streets, guards, away }) {
  const steps = sdk.client.queries.walkMap(streets);
  const toAway = distances(steps, [tileOf(away)]);
  const unseen = Object.keys(steps).filter((name) => toAway.has(name)).map((name) => { const [x, y] = name.split(",").map(Number); return { x, y }; })
    .filter((tile) => guards.patrols.every(beat => outside(tile, beat) > guards.sight));
  return { steps, away: toAway, haven: distances(steps, unseen), runs: new Map() };
}

/** Whether a guard there has who stands here: beside them, with no wall between. */
const caught = (steps, guard, prey) => apart(guard, prey) === 0
  || (apart(guard, prey) === 1 && (steps[key(guard.x, guard.y)] ?? []).some((step) => step.x === prey.x && step.y === prey.y));

/**
 * The next tile on the way to one of the chart's goals, past guards that come for it: it looks some ticks ahead at everywhere it could run and
 * where they would be, and takes the way that leaves it nearest to the end without one beside it on any tick. `wary` keeps out of reach of
 * wherever an idle guard could step next. `margin` reckons with guards that see so many tiles
 * farther; `clear` says that way gets it well on.
 */
function wayPast(sdk, state, goal, { wary = true, margin = 0 } = {}) {
  const { read } = sdk.client;
  const guards = { ...state.facts.guards, sight: state.facts.guards.sight + margin };
  const me = read.getPlayer();
  state.chart ??= chart(sdk, state.facts);
  const { steps } = state.chart;
  const left = (tile) => state.chart[goal].get(key(tile.x, tile.y)) ?? Infinity;
  const stride = read.runEnergy(read.self()) > 0 ? 2 : 1;
  const start = { x: me.x, y: me.y, first: null, ticks: 0, watch: read.getNearbyNpcs({ radius: SCENE }).filter(({ name }) => guards.names.includes(name)).map(npc => watching(npc, guards.patrols)) };
  const better = (one, other) => left(one) / stride + one.ticks < left(other) / stride + other.ticks;
  let best = null, wave = [start];
  for (let ticks = 1; ticks <= AHEAD_TICKS && wave.length; ticks++) {
    const next = new Map();
    // Guards act first, pursuing the last visible tile. Keep alternative approaches
    // to the same tile when they draw a bridge guard to different sides of the road.
    for (const at of wave) {
      const here = key(at.x, at.y);
      const watch = at.watch.map(guard => pursue(steps, guard, at, guards));
      const positions = watch.map(guard => key(guard.x, guard.y)).join("|");
      let reach = state.chart.runs.get(here);
      if (!reach || stride === 1) {
        reach = new Map([[here, { x: at.x, y: at.y }]]);
        for (let step = 0; step < stride; step++) for (const tile of [...reach.values()]) for (const one of steps[key(tile.x, tile.y)] ?? []) reach.set(key(one.x, one.y), one);
        if (stride === 2) state.chart.runs.set(here, reach);
      }
      for (const [name, tile] of reach) {
        const route = name + "|" + positions;
        if (next.has(route) || watch.some(guard => caught(steps, guard, tile))) continue;
        if (wary && ticks === 1 && at.watch.some(guard => apart(guard, at) > guards.sight &&
            (steps[key(guard.x, guard.y)] ?? []).some(step => caught(steps, step, tile)))) continue;
        next.set(route, { x: tile.x, y: tile.y, ticks, watch, first: at.first ?? tile, distance: left(tile) });
      }
    }
    // Bound the search even when many different lures are possible.
    wave = [...next.values()].sort((a, b) => a.distance - b.distance).slice(0, 64);
    // Any way that lives longer beats one that ends sooner.
    if (wave.length) best = wave.reduce((one, other) => (better(other, one) ? other : one));
    if (best && left(best) <= stride) break;
  }
  if (!best && wary) return { ...wayPast(sdk, state, goal, { wary: false, margin }), clear: false };
  return { tile: best?.first ?? null, clear: best !== null && left(start) - left(best) >= Math.min(HEADWAY, left(start) - stride) };
}

const stealingArtefacts = {
  id: "stealing_artefacts",
  name: "Stealing artefacts",
  description: "Steals artefacts from the houses of Port Piscarilius for Captain Khaled, going round the guards.",
  members: true,
  params: {
    artefacts: { type: "number", label: "Artefacts (0 = until stopped)", default: 0, min: 0 },
  },
  onStart({ sdk, state }) {
    Object.assign(state, { facts: sdk.data.server.bossFight(ACTIVITY), house: null, carrying: false, delivered: 0, caught: 0, hiddenUntil: 0, goal: "away", takenAt: 0 });
  },
  tasks: [
    {
      name: "lost it",
      when: ({ sdk, state }) => state.carrying && !carries(sdk, state.facts.artefacts),
      run({ state, log }) {
        Object.assign(state, { carrying: false, house: null });
        log(`The guards took it, ${++state.caught} times in all`);
      },
    },
    {
      name: "bring it back",
      when: ({ sdk, state }) => carries(sdk, state.facts.artefacts),
      async run({ sdk, state, log, params }) {
        const { read, write, actions } = sdk.client;
        const { captain, streets, away, artefacts } = state.facts;
        if (!state.carrying) state.takenAt = read.tick();
        state.carrying = true;
        const me = read.getPlayer();
        pace(sdk, me.z > 0 || inBox(me, streets));
        const house = nearestHouse(sdk, state.facts);
        if (me.z > 0) {
          if (read.tick() < state.hiddenUntil) return void await actions.waitForTicks(1);
          state.goal = "away";
          return void await climb(sdk, state, house, 0);
        }
        if (inBox(me, streets) && apart(me, tileOf(away)) > 2) {
          const next = chooseWay(sdk, state, house);
          if (next === "wait") return void await actions.waitForTicks(1);
          if (next === "hide") {
            state.hiddenUntil = read.tick() + HIDE_TICKS;
            return void await climb(sdk, state, house, 1);
          }
          if (next) write.walk(next.x, next.y);
          return void await actions.waitForTicks(1);
        }
        await walk(sdk, captain.tile, 4, captain.npc);
        await ask(sdk, captain);
        if (!(await talk(sdk, captain.answers, () => !carries(sdk, artefacts), TALK_TICKS))) return undefined;
        Object.assign(state, { carrying: false, house: null, delivered: state.delivered + 1 });
        log(`Artefact ${state.delivered} brought to ${captain.npc}`);
        await talk(sdk, captain.answers, () => read.getDialog() === null, TALK_TICKS);
        return params.artefacts > 0 && state.delivered >= params.artefacts ? "stop" : undefined;
      },
    },
    {
      name: "hear where to go",
      when: ({ state }) => state.house === null,
      async run({ sdk, state, log }) {
        const { read } = sdk.client;
        const { captain, level, picks } = state.facts;
        if (read.getSkill("thieving").level < level) {
          log(`${captain.npc} asks for ${level} thieving`);
          return "stop";
        }
        if (!carries(sdk, picks)) {
          log("It has nothing to pick a lock with");
          return "stop";
        }
        await walk(sdk, captain.tile, 4, captain.npc);
        await ask(sdk, captain);
        await talk(sdk, captain.answers, () => (state.house = named(sdk, state.facts)) !== null, TALK_TICKS);
        await talk(sdk, captain.answers, () => read.getDialog() === null, TALK_TICKS);
        return undefined;
      },
    },
    {
      name: "to the drawers",
      async run({ sdk, state }) {
        const { read, write, actions } = sdk.client;
        const { drawers, artefacts } = state.facts;
        const { id, tile } = state.house;
        const [x, y, z] = tile;
        const me = read.getPlayer();
        pace(sdk, false);
        if (me.z !== z) {
          // The ladder is in the house, below the drawers.
          if (apart(me, { x, y }) > 12) return void await walk(sdk, [x, y, 0], 8, "the house");
          return void await climb(sdk, state, state.house, z);
        }
        if (apart(me, { x, y }) > 12) return void await walk(sdk, tile, 2, "the house");
        if (read.runEnergy(read.self()) < ENERGY_WANTED) return void await actions.waitForTicks(1);
        // A circuit can keep the forecast blocked indefinitely. Try the lock after a bounded wait.
        if (me.z === 0 && apart(me, { x, y }) <= 2) {
          state.pickBy ??= read.tick() + BOLD_TICKS;
          if (read.tick() < state.pickBy && !wayPast(sdk, state, "away").clear) return void await actions.waitForTicks(1);
        }
        state.pickBy = null;
        write.interactLoc(x, y, id, drawers.option);
        await actions.waitForCondition(() => carries(sdk, artefacts), PICK_TICKS).catch(() => null);
        return undefined;
      },
    },
  ],
};

/** The way out by the shortest road: a tile two steps on. */
function straight({ steps, away }, from) {
  const next = (tile) => (steps[key(tile.x, tile.y)] ?? []).reduce((best, one) => ((away.get(key(one.x, one.y)) ?? Infinity) < (away.get(key(best.x, best.y)) ?? Infinity) ? one : best), tile);
  return next(next(from));
}

/**
 * Where to with an artefact: a tile to run to, "wait" where no guard sees it, "hide" up the ladder, or null when every way is as bad. It keeps to
 * the goal it has while the way there is clear, so it does not run to and fro.
 */
function chooseWay(sdk, state, house) {
  const { read } = sdk.client;
  const { x, y } = read.getPlayer();
  state.chart ??= chart(sdk, state.facts);
  const held = read.tick() - state.takenAt;
  if (held > BLIND_TICKS) return straight(state.chart, { x, y });
  if (held > RUSH_TICKS && read.runEnergy(read.self()) > 0) return wayPast(sdk, state, "away").tile;
  if (state.chart.haven.get(key(x, y)) === 0) {
    const out = wayPast(sdk, state, "away", { margin: held > BOLD_TICKS ? 0 : MARGIN });
    if (!out.clear || read.runEnergy(read.self()) < ENERGY_WANTED) return "wait";
    state.goal = "away";
    return out.tile;
  }
  const goals = state.goal === "haven" ? ["haven", "away"] : ["away", "haven"];
  let last = null;
  for (const goal of goals) {
    const way = wayPast(sdk, state, goal);
    if (way.clear) return (state.goal = goal) && way.tile;
    last ??= way.tile;
  }
  return ladderFirst(sdk, state, house) ? "hide" : last;
}

/** The house it stands in. */
function nearestHouse(sdk, { houses }) {
  const me = sdk.client.read.getPlayer();
  return [...houses].sort((a, b) => apart(me, tileOf(a.tile)) - apart(me, tileOf(b.tile)))[0];
}

module.exports = { stealingArtefacts };
