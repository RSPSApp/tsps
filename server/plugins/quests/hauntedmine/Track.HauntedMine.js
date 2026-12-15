/**
 * Haunted Mine's level-4 mine-cart track, as the points-settings panel (interface 144) draws it.
 *
 * Each junction has a tail ("t") and two legs: straight ("s") and branch ("b"). Levers A-E and
 * I-K set their junction (varbit 1 = branch); F, G and H are fixed. A cart that reaches a junction
 * by its tail takes the set leg; one that comes in on the straight leg leaves by the tail; one that
 * comes in on the branch leg leaves by the tail only when the junction is set to branch, and
 * otherwise derails there.
 *
 * The links were read off the OSRS Wiki's "Haunted Mine" track diagram. Checks against RSProx:
 * the Wiki's solution (A, B, E, I branch; C, D, J, K straight) reaches the end cart, and capture
 * 1846's settings (A and I branch, rest straight) derail at H, which sinks the cart at local tile
 * 37_47 as captured.
 */

const LINKS = [
  ["START", "A.s"],
  ["A.t", "B.t"],
  ["B.s", "E.t"],
  ["E.s", "H.b"],
  ["A.b", "C.t"],
  ["C.b", "DEAD_CV"],
  ["C.s", "G.s"],
  ["G.b", "DEAD_GV"],
  ["G.t", "I.b"],
  ["I.s", "DEAD_BRH"],
  ["I.t", "H.t"],
  ["H.s", "J.t"],
  ["J.s", "SUCCESS"],
  ["J.b", "K.b"],
  ["K.t", "DEAD_KV"],
  ["K.s", "D.b"],
  ["D.s", "E.b"],
  ["D.t", "F.t"],
  ["F.s", "B.b"],
  ["F.b", "DEAD_BLH"],
];

const TRACK = new Map();
for (const [a, b] of LINKS) {
  TRACK.set(a, b);
  TRACK.set(b, a);
}

/** The junctions with no lever: 1 = branch. */
const FIXED_JUNCTIONS = { F: 1, G: 1, H: 0 };

/** The lever junctions and the cache varbit each one reads (hauntedmine_lever_a ... _k). */
const LEVER_JUNCTION_VARBITS = { A: 2386, B: 2385, C: 2387, D: 2388, E: 2389, I: 2390, J: 2391, K: 2392 };

/**
 * Follows the cart from the start cart. `settingOf(junction)` gives 1 (branch) or 0 (straight)
 * for a lever junction. Returns "SUCCESS", "START" (back where it began), "CRASH_<junction>"
 * (derailed at a junction), a "DEAD_*" dead end, or "LOOP".
 */
function runTrack(settingOf) {
  let at = TRACK.get("START");
  const seen = new Set();
  while (at.includes(".")) {
    if (seen.has(at)) return "LOOP";
    seen.add(at);
    const [junction, port] = at.split(".");
    const setting = junction in FIXED_JUNCTIONS ? FIXED_JUNCTIONS[junction] : settingOf(junction);
    const set = setting === 1 ? "b" : "s";
    let out;
    if (port === "t") out = set;
    else if (port === "s") out = "t";
    else if (set === "b") out = "t";
    else return `CRASH_${junction}`;
    at = TRACK.get(`${junction}.${out}`);
  }
  return at;
}

/**
 * Where each derailment sinks the cart into the flooded track: the hauntedmine_animate_sink_*
 * varbit and its tile (the varbit names are region-local tiles from 2752,4480). Only CRASH_H is
 * captured (1846, sink 37_47); the rest are placed by the nearest sink on the Wiki diagram.
 */
const SINKS = {
  "38_42": { varbit: 2520, x: 2790, y: 4522 },
  "38_44": { varbit: 2521, x: 2790, y: 4524 },
  "37_47": { varbit: 2522, x: 2789, y: 4527 },
  "39_50": { varbit: 2523, x: 2791, y: 4530 },
  "35_59": { varbit: 2524, x: 2787, y: 4539 },
};

const SINK_BY_OUTCOME = {
  CRASH_H: "37_47",
  CRASH_E: "38_44",
  CRASH_I: "39_50",
  CRASH_K: "35_59",
  DEAD_KV: "35_59",
  DEAD_CV: "38_42",
  DEAD_BLH: "38_42",
  DEAD_GV: "38_42",
  DEAD_BRH: "39_50",
};

/** "success", "returned" or { sink } for a finished run. */
function cartOutcome(settingOf) {
  const end = runTrack(settingOf);
  if (end === "SUCCESS") return { kind: "success", end };
  if (end === "START" || end === "LOOP") return { kind: "returned", end };
  return { kind: "sink", end, sink: SINKS[SINK_BY_OUTCOME[end] ?? "37_47"] };
}

module.exports = { runTrack, cartOutcome, LEVER_JUNCTION_VARBITS, SINKS, SINK_BY_OUTCOME };
