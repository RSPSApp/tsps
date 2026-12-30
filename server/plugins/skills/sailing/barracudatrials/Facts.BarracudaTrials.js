"use strict";

/**
 * What a sailor knows of the Barracuda Trials from their guides: who starts each, what every rank asks, and the round past its lost
 * supplies and errands that sails well. For sdk.data.server.bossFight("Barracuda Trials"). The places, ranks and errands are the trials'
 * own (Common, Tempor); the round is worked out here over the same open water a boat may sail.
 */

const Common = require("./Common.BarracudaTrials");
const Selection = require("./Selection.BarracudaTrials");
const Supplies = require("./Supplies.BarracudaTrials");
const Tempor = require("./Tempor.BarracudaTrials");
const { content } = require("../SailingContent.Sailing");

const NAME = "Barracuda Trials";
const FINE = 128;
/** The hull keeps so many tiles of open water around its middle. */
const CLEARANCE = 1;
const STEPS = [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [1, -1], [-1, -1], [-1, 1]];
/** Rounds tried: shuffles of the best one so far, each mended until no single stop or stretch is better elsewhere. */
const TRIES = 60;
const KICKS = 3;

const tileOf = ({ fineX, fineY }) => [Math.floor(fineX / FINE), Math.floor(fineY / FINE)];

/** Distances over the open water of a trial's bounds, from any tile. */
function water(core, { minX, maxX, minY, maxY }) {
  const width = maxX - minX + 1, height = maxY - minY + 1;
  const sails = Array.from({ length: width * height }, (_, i) => core.BoatManager.isSailable(minX + (i % width), minY + Math.floor(i / width), 0));
  const open = sails.map((_, i) => {
    const x = i % width, y = Math.floor(i / width);
    for (let dx = -CLEARANCE; dx <= CLEARANCE; dx++) {
      for (let dy = -CLEARANCE; dy <= CLEARANCE; dy++) {
        if (x + dx < 0 || y + dy < 0 || x + dx >= width || y + dy >= height || !sails[(y + dy) * width + x + dx]) return false;
      }
    }
    return true;
  });
  return {
    /** The open tile nearest to a place, which may lie on a rock or a deck. */
    near([x, y], within) {
      let best = null;
      for (let dx = -within; dx <= within; dx++) {
        for (let dy = -within; dy <= within; dy++) {
          const tx = x + dx - minX, ty = y + dy - minY, far = Math.max(Math.abs(dx), Math.abs(dy));
          if (tx < 0 || ty < 0 || tx >= width || ty >= height || !open[ty * width + tx] || (best && best.far <= far)) continue;
          best = { far, at: [x + dx, y + dy] };
        }
      }
      return best?.at ?? null;
    },
    from([x, y]) {
      const far = new Int32Array(width * height).fill(-1);
      const queue = [(y - minY) * width + x - minX];
      far[queue[0]] = 0;
      for (let i = 0; i < queue.length; i++) {
        const cx = queue[i] % width, cy = Math.floor(queue[i] / width);
        for (const [dx, dy] of STEPS) {
          const nx = cx + dx, ny = cy + dy, next = ny * width + nx;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height || !open[next] || far[next] >= 0) continue;
          far[next] = far[queue[i]] + 1;
          queue.push(next);
        }
      }
      return ([tx, ty]) => far[(ty - minY) * width + tx - minX];
    },
  };
}

/** The shortest round found from `start` past every stop; a stop's `after` names the one that must come before it. */
function round(sea, start, stops, random) {
  const spots = [start, ...stops.map((stop) => stop.by)];
  const legs = spots.map((spot) => { const far = sea.from(spot); return spots.map((to) => { const steps = far(to); return steps < 0 ? Infinity : steps; }); });
  const index = new Map(stops.map((stop, i) => [stop.key, i + 1]));
  const before = [0, ...stops.map((stop) => (stop.after ? index.get(stop.after) : 0))];
  const cost = (order) => {
    let total = 0, at = 0;
    const done = new Set([0]);
    for (const next of order) {
      if (!done.has(before[next])) return Infinity;
      total += legs[at][next];
      done.add(next);
      at = next;
    }
    return total;
  };
  const mend = (order) => {
    let best = order, length = cost(order);
    for (let better = true; better;) {
      better = false;
      for (let i = 0; i < best.length; i++) {
        for (let size = 1; size <= Math.min(KICKS, best.length - i); size++) {
          const rest = [...best.slice(0, i), ...best.slice(i + size)];
          const moved = best.slice(i, i + size);
          for (let j = 0; j <= rest.length; j++) {
            for (const part of [moved, [...moved].reverse()]) {
              const next = [...rest.slice(0, j), ...part, ...rest.slice(j)];
              const total = cost(next);
              if (total < length) { best = next; length = total; better = true; }
            }
          }
        }
        for (let j = i + 2; j <= best.length; j++) {
          const next = [...best.slice(0, i), ...best.slice(i, j).reverse(), ...best.slice(j)];
          const total = cost(next);
          if (total < length) { best = next; length = total; better = true; }
        }
      }
    }
    return { order: best, length };
  };
  // From the errands in their order, each other stop where it costs least.
  let first = stops.map((_, i) => i + 1).filter((i) => stops[i - 1].errand);
  for (const next of stops.map((_, i) => i + 1).filter((i) => !stops[i - 1].errand)) {
    first = Array.from({ length: first.length + 1 }, (_, j) => [...first.slice(0, j), next, ...first.slice(j)]).reduce((a, b) => (cost(b) < cost(a) ? b : a));
  }
  let best = mend(first);
  for (let i = 0; i < TRIES; i++) {
    const cuts = Array.from({ length: KICKS }, () => 1 + Math.floor(random() * (stops.length - 1))).sort((a, b) => a - b);
    const { order } = best;
    const found = mend([...order.slice(0, cuts[0]), ...order.slice(cuts[1], cuts[2]), ...order.slice(cuts[0], cuts[1]), ...order.slice(cuts[2])]);
    if (found.length < best.length) best = found;
  }
  return { length: best.length, stops: best.order.map((i) => stops[i - 1]) };
}

/** The same rounds every time this is worked out. */
function dice(seed) {
  let state = seed;
  return () => { state = (state * 1103515245 + 12345) % 2147483648; return state / 2147483648; };
}

/** The Tempor Tantrum's errands: one shipment of rum at a time from its boat to Ralph's. */
function rum(trial, times) {
  const at = (id) => tileOf(trial.ships.find((ship) => ship.id === id));
  const errands = [];
  for (let n = 0; n < times; n++) {
    errands.push({ key: `rum ${n}`, after: n ? `ralph ${n - 1}` : null, at: at("bt_rum_boat"), errand: { loc: Tempor.LOC_COLLECT } });
    errands.push({ key: `ralph ${n}`, after: `rum ${n}`, at: at(trial.master.ship), errand: { loc: Tempor.LOC_DELIVER } });
  }
  return errands;
}

const ERRANDS = { tempor_tantrum: rum };
/** What is said when an errand's goods change hands. */
const HANDED = { tempor_tantrum: "You (?:collect|deliver) the rum shipment" };

function course(core, trial) {
  const sea = water(core, trial.bounds);
  const start = sea.near(tileOf(trial.start), Tempor.REACH);
  const crates = Common.crateTiles(trial);
  const ship = trial.ships.find(({ id }) => id === trial.master.ship);
  return {
    key: trial.key, name: trial.name, level: trial.level, quest: trial.quest ?? null,
    master: { name: trial.master.name, npcs: [trial.master.npc, ...Common.masterForms(trial)], at: tileOf(ship) },
    waters: trial.bounds,
    handed: HANDED[trial.key],
    ready: Common.trialVarbit(trial, "master_state"),
    beaten: Common.RANK_KEYS.map((key) => (key === Common.RANK_KEYS[0] ? null : Common.trialVarbit(trial, `${key}_first`))),
    ranks: Common.ranksOf(trial).map((rank, number) => {
      const stops = [
        ...ERRANDS[trial.key](trial, rank.objectives).map((stop) => ({ ...stop, by: sea.near(stop.at, Tempor.REACH) })),
        ...crates.slice(0, rank.supplies).map((crate, k) => ({ key: `crate ${k}`, at: [crate.x, crate.y], crate: k, by: sea.near([crate.x, crate.y], Supplies.PICKUP_RANGE) })),
      ];
      const lost = stops.find((stop) => !stop.by);
      if (lost) throw new Error(`${trial.name}: no open water by ${lost.key} at ${lost.at}`);
      const found = round(sea, start, stops, dice(number + 1));
      return { name: rank.name, limit: rank.limitTicks, tiles: found.length, round: found.stops.map(({ at, by, crate, errand }) => ({ at, by, ...(errand ? { use: errand.loc } : { crate }) })) };
    }),
  };
}

const bossFight = (core) => {
  content();
  return [{
    npc: NAME,
    boat: "skiff",
    selection: { group: Selection.GROUP, ranks: Selection.CLICK },
    inTrial: Common.varbit("sailing_bt_in_trial"),
    crates: Array.from({ length: Math.max(...Common.trials.map(({ collectables }) => collectables.count)) }, (_, k) => Common.varbit(`sailing_bt_objective${k}`)),
    pickup: Supplies.PICKUP_RANGE,
    courses: Common.trials.filter(({ key }) => ERRANDS[key]).map((trial) => course(core, trial)),
  }];
};

module.exports = { bossFight };
