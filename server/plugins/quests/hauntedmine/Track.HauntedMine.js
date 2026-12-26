/**
 * Haunted Mine's level-4 mine-cart track, as the points-settings panel (interface 144) draws it.
 *
 * Each junction has a tail ("t") and two legs: straight ("s") and branch ("b"). Levers A-E and
 * I-K set their junction (varbit 1 = branch); F, G and H are fixed. A cart that reaches a junction
 * by its tail takes the set leg; one that comes in on a leg leaves by the tail, however it is set.
 *
 * The links were read off the OSRS Wiki's "Haunted Mine" track diagram. The panel's eight hidden
 * layers (`hauntedmine_controls`: success, returned, 38_42, 38_44, 37_47, 39_50, 35_59_v1 and _v2)
 * each draw the way of one outcome, and they are the eight ways this graph has. None ends at a
 * junction. The Wiki has a cart plunge at a corner whose arrow doesn't point its way; the 37_47
 * and 39_50 layers go round H against its fixed setting, and rsprox.net 1846 (Leagues V)'s levers (A and I
 * branch, rest straight) sent the cart that way to its sink at 37_47.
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
 * for a lever junction. Returns { end, passed }: "SUCCESS", "START" (back where it began) or a
 * "DEAD_*" dead end, and the ports it came in by.
 */
function runTrack(settingOf) {
  let at = TRACK.get("START");
  const passed = new Set();
  while (at.includes(".")) {
    if (passed.has(at)) throw new Error("Haunted Mine track: the cart goes round for ever");
    passed.add(at);
    const [junction, port] = at.split(".");
    const setting = junction in FIXED_JUNCTIONS ? FIXED_JUNCTIONS[junction] : settingOf(junction);
    at = TRACK.get(`${junction}.${port !== "t" ? "t" : setting === 1 ? "b" : "s"}`);
  }
  return { end: at, passed };
}

/**
 * Where a cart sinks into the flooded track: the hauntedmine_animate_sink_* varbit and its tile (the
 * varbit names are region-local tiles from 2752,4480). Only 37_47 is recorded (rsprox.net 1846 (Leagues V)).
 */
const SINKS = {
  "38_42": { varbit: 2520, x: 2790, y: 4522 },
  "38_44": { varbit: 2521, x: 2790, y: 4524 },
  "37_47": { varbit: 2522, x: 2789, y: 4527 },
  "39_50": { varbit: 2523, x: 2791, y: 4530 },
  "35_59": { varbit: 2524, x: 2787, y: 4539 },
};

/** The sink at the end of each dead end, by the panel layer that draws the way there. */
const SINK_BY_DEAD_END = { DEAD_BLH: "38_42", DEAD_CV: "38_44", DEAD_GV: "37_47", DEAD_BRH: "39_50", DEAD_KV: "35_59" };

/** The panel's layers, by component name. */
const PANEL_ROUTES = ["success", "38_42", "38_44", "37_47", "39_50", "35_59_v1", "35_59_v2", "returned"];

/** A finished run: its kind ("success", "returned" or "sink"), the panel layer that draws its way, and its sink. */
function cartOutcome(settingOf) {
  const { end, passed } = runTrack(settingOf);
  if (end === "SUCCESS") return { kind: "success", end, route: "success" };
  if (end === "START") return { kind: "returned", end, route: "returned" };
  const sink = SINK_BY_DEAD_END[end];
  // The way to the last sink by way of J, or straight on from D.
  const route = end === "DEAD_KV" ? (passed.has("J.t") ? "35_59_v1" : "35_59_v2") : sink;
  return { kind: "sink", end, route, sink: SINKS[sink] };
}

module.exports = { runTrack, cartOutcome, LEVER_JUNCTION_VARBITS, SINKS, PANEL_ROUTES };
