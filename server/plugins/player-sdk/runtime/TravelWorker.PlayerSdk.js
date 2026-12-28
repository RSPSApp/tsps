"use strict";

// Worker thread for route planning off the game thread (TravelWorkerPool.PlayerSdk.js): the planner's own code (TravelRoutes, TravelAreas)
// over map squares the game thread hands it once.
// "plan": a route near by, one search over the collision standing now. "far": a long route over the coarse map of travel areas, on the
// static map (doors shut, as the cache has them), as Travel.planning's; it asks for the squares it lacks as it goes (`missing`)
// and carries on when they come.
const { parentPort } = require("node:worker_threads");
const path = require("node:path");
const { searchTravel, goalSealed, toLegs, indexTransports, key, BLOCKED } = require("../../agent/mcp/TravelRoutes.AgentMcp");
const Areas = require("../client/navigation/TravelAreas.PlayerSdk");

const DATA_FILE = path.join(__dirname, "..", "..", "agent", "data", "transports.json");
const transportIndex = indexTransports(require(DATA_FILE));
const transportKey = (t) => `${t.type}:${t.from.join(",")}>${t.to.join(",")}:${t.menu}`;
const transportsAt = (x, y, z) => transportIndex.get(key(x, y, z)) ?? [];
const arrivals = new Map();
for (const row of [...transportIndex.values()].flat()) { const k = key(...row.to); arrivals.has(k) ? arrivals.get(k).push(row) : arrivals.set(k, [row]); }
const arrivalsAt = (x, y, z) => arrivals.get(key(x, y, z)) ?? [];
const squareOf = (x, y) => ((x >> 6) << 8) | (y >> 6);
const tileOf = (x, y, z) => (z << 12) | ((x & 63) << 6) | (y & 63);
const usableBut = (avoid) => { const failed = new Set(avoid ?? []); return (transport) => !failed.has(transportKey(transport)) && !failed.has(transport.type); };
const run = (search) => { for (;;) { const next = search.next(); if (next.done) return next.value; } };

// regionId -> Uint32Array(4 * 64 * 64) | null (null = region exists with no clip array / open)
const regionClips = new Map();

function planNear({ from, to, goalReach, maxExpansions, avoid }) {
  let hitUnloaded = false;
  const getFlag = (x, y, z) => {
    const square = squareOf(x, y);
    if (!regionClips.has(square)) {
      hitUnloaded = true;
      return BLOCKED;
    }
    const clips = regionClips.get(square);
    return clips ? (clips[tileOf(x, y, z >= 0 && z < 4 ? z : 0)] ?? 0) | 0 : 0;
  };
  const found = run(searchTravel({ from, to, getFlag, transportsAt, usable: usableBut(avoid),
    ...(goalReach != null ? { goalReach } : {}), ...(maxExpansions != null ? { maxExpansions } : {}) }));
  if (found && !found.limited) return { status: "planned", legs: toLegs(found.steps), cost: found.cost };
  return { status: hitUnloaded ? "unloaded" : found?.limited ? "limited" : "none" };
}

// The static map: square -> { clips, doors: Map(tile -> { id, name, option }), approaches: Map(transportKey -> [[x, y]]) }, or null off the map.
const squares = new Map();
const squareAt = (x, y) => {
  if (x < 0 || y < 0 || x >= 256 * 64 || y >= 256 * 64) return null;
  const square = squares.get(squareOf(x, y));
  // Never read as a wall: a "no way" for want of a piece of the map would be believed.
  if (square === undefined) throw Object.assign(new Error(`map square ${squareOf(x, y)} read before it came`), { square: squareOf(x, y) });
  return square;
};
/** The squares under an area and the tile around it that it has not been given (TravelAreas' `missing`). */
const missing = ({ minX, minY, maxX, maxY }) => {
  const out = new Set();
  for (const x of [minX - 1, maxX + 1]) for (const y of [minY - 1, maxY + 1]) {
    if (x >= 0 && y >= 0 && x < 256 * 64 && y < 256 * 64 && !squares.has(squareOf(x, y))) out.add(squareOf(x, y));
  }
  return [...out];
};
const staticFlag = (x, y, z) => { const square = squareAt(x, y); return square ? square.clips[tileOf(x, y, z)] | 0 : BLOCKED; };
const doorOn = (x, y, z) => squareAt(x, y)?.doors.get(tileOf(x, y, z)) ?? null;
const asDoor = (door, option, x, y, z) => ({ type: "map-door", menu: `${option} ${door.name}`, id: door.id, object: { x, y, z } });
// Any door there is for some player, for the coarse map; one every player sees the same, for the walk itself.
const coarseDoorAt = (x, y, z) => { const door = doorOn(x, y, z); return door && asDoor(door, "Open", x, y, z); };
const walkDoorAt = (x, y, z) => { const door = doorOn(x, y, z); return door?.option ? asDoor(door, door.option, x, y, z) : null; };
const approaches = (row) => {
  const [ox, oy, z] = row.from;
  return (squareAt(ox, oy)?.approaches.get(transportKey(row)) ?? []).map(([x, y]) => ({ x, y, via: { ...row, from: [x, y, z], object: { x: ox, y: oy, z } } }));
};
let areas = null;

// A goal's own side is looked at over at most this many tiles: a counter's, a cell's or a small island's.
const CLOSED_IN_TILES = 4000;
/** Whether the goal is closed in on its own side (goalSealed), asking for the map squares that side needs as it meets them. */
function* closedIn({ from, to, goalReach, usable }) {
  for (;;) {
    try {
      return run(goalSealed({ from, to, goalReach, usable, getFlag: staticFlag, transportsAt, arrivalsAt, doorAt: coarseDoorAt, maxTiles: CLOSED_IN_TILES }));
    } catch (error) {
      if (error?.square === undefined) throw error;
      yield { missing: [error.square] };
    }
  }
}

function* planFar({ from, to, goalReach, avoid }) {
  areas ??= Areas.createAreas({ getFlag: staticFlag, transports: [...transportIndex.values()].flat(), doorAt: coarseDoorAt, approaches, missing });
  const usable = usableBut(avoid);
  // Nobody gets there: known from a few map squares by the goal, where the search from the start would ask for all of them.
  if (yield* closedIn({ from, to, goalReach, usable })) return { status: "none" };
  let none = false;
  const detail = function* (hop, { box, goalReach: reach }) {
    const found = yield* searchTravel({ from: hop.from, to: hop.to, getFlag: staticFlag, transportsAt, doorAt: walkDoorAt, usable, goalReach: reach, box });
    return found && !found.limited ? found.steps : null;
  };
  const found = yield* Areas.planLong({ areas, from, to, goalReach, usable, detail, full: function* (proven) { none = proven; return null; } });
  if (found?.steps) return { status: "planned", legs: toLegs(found.steps), cost: found.cost };
  return { status: none ? "none" : "unsure" };
}

// The long routes that wait for map squares, by question: each goes on from where it stopped once they come, others are answered meanwhile.
const waiting = new Map();
function goOn(id, search) {
  const next = search.next();
  if (!next.done) {
    waiting.set(id, search);
    return { missing: next.value.missing };
  }
  waiting.delete(id);
  return next.value;
}

parentPort.on("message", (msg) => {
  if (!msg || typeof msg !== "object") return;
  for (const entry of msg.regions ?? []) regionClips.set(entry.id, entry.clips ? new Uint32Array(entry.clips) : null);
  for (const { id, data } of msg.squares ?? []) {
    squares.set(id, data && { clips: new Uint32Array(data.clips), doors: new Map(data.doors), approaches: new Map(data.approaches) });
  }
  if (msg.type === "forget") waiting.delete(msg.id);
  let answer;
  try {
    if (msg.type === "plan") answer = planNear(msg);
    else if (msg.type === "far") answer = goOn(msg.id, planFar(msg));
    else if (msg.type === "squares" && waiting.has(msg.id)) answer = goOn(msg.id, waiting.get(msg.id));
    else return;
  } catch (error) {
    waiting.delete(msg.id);
    answer = { status: "error", error: String(error?.message ?? error) };
  }
  parentPort.postMessage({ id: msg.id, ...answer });
});
