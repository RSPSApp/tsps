"use strict";

// 2-worker pool for off-main-thread route planning (TravelWorker.PlayerSdk.js): routes near by, and long ones (planFar).
// Lazily syncs loaded Region.clips to each worker once per region, so steady-state route
// searches run with 0 ms of main-thread tick time. Any edge case (unloaded region, dynamic
// map-door, restricted transport, or worker disabled) returns null so the caller falls back
// seamlessly to the main-thread sliced planner.
const path = require("node:path");
const { Worker } = require("node:worker_threads");

const WORKER_SCRIPT = path.join(__dirname, "TravelWorker.PlayerSdk.js");
const DEFAULT_WORKERS = 2;

let pool = null;
let nextReqId = 1;

function workerCount() {
  if (process.env.TRAVEL_WORKER_DISABLED === "1") return 0;
  const raw = process.env.TRAVEL_WORKER_COUNT;
  const n = raw !== undefined ? Math.floor(Number(raw)) : DEFAULT_WORKERS;
  return Number.isFinite(n) && n >= 0 ? Math.min(n, 8) : DEFAULT_WORKERS;
}

function makeSlot() {
  const worker = new Worker(WORKER_SCRIPT);
  const slot = { worker, synced: new Set(), busy: 0, pending: new Map(), dead: false };
  worker.on("message", (msg) => {
    const req = slot.pending.get(msg?.id);
    if (msg?.missing) {
      req?.pause();
      supply(slot, msg.id, msg.missing, req).then(() => req?.goOn(), (error) => { stats.error = String(error?.message ?? error); req?.drop(); worker.postMessage({ type: "forget", id: msg.id }); });
      return;
    }
    if (!req) return;
    slot.pending.delete(msg.id);
    slot.busy = Math.max(0, slot.busy - 1);
    req.resolve(msg);
  });
  worker.on("error", () => {
    slot.dead = true;
    for (const req of slot.pending.values()) req.resolve(null);
    slot.pending.clear();
    slot.busy = 0;
  });
  worker.on("exit", () => {
    slot.dead = true;
    for (const req of slot.pending.values()) req.resolve(null);
    slot.pending.clear();
    slot.busy = 0;
  });
  // After the listeners: a listener for its messages holds the process open again. While a question waits, its timer holds it (ask).
  worker.unref();
  return slot;
}

function getPool() {
  const count = workerCount();
  if (count <= 0) return null;
  if (!pool) pool = [];
  for (let i = 0; i < count; i++) {
    if (!pool[i] || pool[i].dead) pool[i] = makeSlot();
  }
  return pool;
}

// Loaded squares copied to a worker before the time is looked at again (each 64 KB).
const REGIONS_AT_ONCE = 16;
const newRegions = (RegionManager, slot) => (typeof RegionManager?.regions?.entries !== "function" ? []
  : [...RegionManager.regions.entries()].filter(([id, region]) => !slot.synced.has(id) && region?.isLoaded?.()));

/** The squares loaded since the worker was last given them, a few at a time within the tick's planning time; whoever asks meanwhile waits for them too. */
async function giveRegions(slot, RegionManager, within) {
  while (slot.giving) await slot.giving;
  const fresh = newRegions(RegionManager, slot);
  if (!fresh.length) return;
  const give = function* () {
    for (let i = 0; i < fresh.length; i += REGIONS_AT_ONCE) {
      const regions = fresh.slice(i, i + REGIONS_AT_ONCE).map(([id, region]) => ({ id, clips: region.clips ? region.clips.slice() : null }));
      slot.worker.postMessage({ type: "regions", regions }, regions.filter((r) => r.clips).map((r) => r.clips.buffer));
      for (const { id } of regions) slot.synced.add(id);
      yield;
    }
  };
  slot.giving = within(give()).catch((error) => { stats.error = String(error?.message ?? error); }).finally(() => { slot.giving = null; });
  await slot.giving;
}

// How long a route may take on a worker before the caller plans it on the game thread, not counting the time it waits for map squares.
const ANSWER_MS = 8000;

/** One question to a worker: its answer, or null after `ms` or when it died. `shared`: see planFar. */
function ask(slot, message, ms, shared = null) {
  const id = nextReqId++;
  slot.busy += 1;
  return new Promise((resolve) => {
    const drop = () => {
      clearTimeout(timer);
      if (slot.pending.delete(id)) slot.busy = Math.max(0, slot.busy - 1);
      resolve(null);
    };
    let timer = setTimeout(drop, ms);
    const pause = () => clearTimeout(timer);
    const goOn = () => { clearTimeout(timer); if (slot.pending.has(id)) timer = setTimeout(drop, ms); };
    slot.pending.set(id, { ...shared, drop, pause, goOn, resolve: (answer) => { clearTimeout(timer); resolve(answer ?? null); } });
    try { slot.worker.postMessage({ ...message, id }); } catch { drop(); }
  });
}

const leastBusy = (slots) => slots.reduce((best, slot) => (slot.busy < best.busy ? slot : best));

/**
 * Runs an unrestricted searchTravel in a worker thread.
 * Returns `{ status: "planned", legs, cost }` on hit, or `null` if the caller should fall back
 * to the main-thread sliced planner (unloaded region, dynamic door needed, disabled, or error).
 */
async function planUnrestricted(RegionManager, { from, to, goalReach, maxExpansions, avoid }, { within }) {
  const slots = getPool();
  if (!slots?.length) return null;
  const slot = leastBusy(slots);
  await giveRegions(slot, RegionManager, within);
  if (slot.dead) return null;
  const answer = await ask(slot, { type: "plan", from, to, goalReach, maxExpansions, avoid }, ANSWER_MS);
  return answer?.status === "planned" ? answer : null;
}

// How the workers' long routes ended, by status ("timeout" too), and the last error: for whoever looks into a slow server.
const stats = { far: {}, error: null };
const ended = (answer) => { const how = answer?.status ?? "timeout"; stats.far[how] = (stats.far[how] ?? 0) + 1; if (answer?.error) stats.error = answer.error; return answer; };

// The static map's squares as the workers have them (Travel.staticSquare), made once and shared by all of them.
const squares = new Map();

const making = new Map(); // those being made now: id -> a promise that settles when it is done or was given up

/** One square, made within the tick's planning time for whoever asked first; the others who need it wait for it. */
async function squareFor(travel, id, within) {
  while (!squares.has(id)) {
    if (making.has(id)) { await making.get(id); continue; }
    const made = within(travel.staticSquare(id)).then((data) => { squares.set(id, data); });
    making.set(id, made.catch(() => {}).finally(() => making.delete(id)));
    await made;
  }
  return squares.get(id);
}

/** The squares a worker's search waits for; it keeps them. `req`: the question it is for, not given up nor its script stopped. */
async function supply(slot, id, wanted, req) {
  const fresh = [];
  for (const square of wanted) {
    if (!req || req.stopped?.()) throw new Error("nobody waits for this route any more");
    fresh.push({ id: square, data: await squareFor(slot.travel, square, req.within) });
  }
  if (!slot.dead) slot.worker.postMessage({ type: "squares", id, squares: fresh });
}

/**
 * A long route on a worker, past requirements (`avoid`: transport keys and kinds not to take): `{ status: "planned", legs, cost }`,
 * `{ status: "none" }` (the whole static map has no way), or null when the caller should plan it. `shared.within(generator)` runs what the
 * game thread does for the workers within the tick's planning time (PlayerActions' withinShare). Everybody waits for that, so it must go on when
 * the script that asked is paused or stopped; `shared.stopped()` tells that nothing more is needed for it.
 */
async function planFar(travel, { from, to, goalReach, avoid }, shared) {
  const slots = getPool();
  if (!slots?.length) return null;
  const slot = leastBusy(slots);
  slot.travel = travel;
  const answer = ended(await ask(slot, { type: "far", from, to, goalReach, avoid }, ANSWER_MS, shared));
  return answer?.status === "planned" || answer?.status === "none" ? answer : null;
}

module.exports = { planUnrestricted, planFar, stats };
