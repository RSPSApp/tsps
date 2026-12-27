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
    if (msg?.missing) { supply(slot, msg.id, msg.missing).catch((error) => { stats.error = String(error?.message ?? error); }); return; }
    const req = slot.pending.get(msg?.id);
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

function collectNewRegions(RegionManager, synced) {
  const out = [];
  const regions = RegionManager?.regions;
  if (!regions || typeof regions.entries !== "function") return out;
  for (const [id, region] of regions.entries()) {
    if (synced.has(id)) continue;
    if (!region || !region.isLoaded?.()) continue;
    synced.add(id);
    out.push({ id, clips: region.clips ? region.clips.slice() : null });
  }
  return out;
}

// How long a route may take on a worker before the caller plans it on the game thread.
const ANSWER_MS = 8000;

/** One question to a worker: its answer, or null after `ms` or when it died. */
function ask(slot, message, ms, transfers = []) {
  const id = nextReqId++;
  slot.busy += 1;
  return new Promise((resolve) => {
    const drop = () => {
      clearTimeout(timer);
      if (slot.pending.delete(id)) slot.busy = Math.max(0, slot.busy - 1);
      resolve(null);
    };
    const timer = setTimeout(drop, ms);
    slot.pending.set(id, { resolve: (answer) => { clearTimeout(timer); resolve(answer ?? null); } });
    try { slot.worker.postMessage({ ...message, id }, transfers); } catch { drop(); }
  });
}

const leastBusy = (slots) => slots.reduce((best, slot) => (slot.busy < best.busy ? slot : best));

/**
 * Runs an unrestricted searchTravel in a worker thread.
 * Returns `{ status: "planned", legs, cost }` on hit, or `null` if the caller should fall back
 * to the main-thread sliced planner (unloaded region, dynamic door needed, disabled, or error).
 */
async function planUnrestricted(RegionManager, { from, to, goalReach, maxExpansions, avoid }) {
  const slots = getPool();
  if (!slots?.length) return null;
  const slot = leastBusy(slots);
  const regions = collectNewRegions(RegionManager, slot.synced);
  const answer = await ask(slot, { type: "plan", from, to, goalReach, maxExpansions, avoid, ...(regions.length ? { regions } : {}) }, ANSWER_MS,
    regions.filter((r) => r.clips).map((r) => r.clips.buffer));
  return answer?.status === "planned" ? answer : null;
}

// How the workers' long routes ended, by status ("timeout" too), and the last error: for whoever looks into a slow server.
const stats = { far: {}, error: null };
const ended = (answer) => { const how = answer?.status ?? "timeout"; stats.far[how] = (stats.far[how] ?? 0) + 1; if (answer?.error) stats.error = answer.error; return answer; };

// The static map's squares as the workers have them (Travel.staticSquare), made once and shared by all of them.
const squares = new Map();

/** The squares a worker's search waits for, made one per turn of the event loop so that no tick waits for the lot; it keeps them. */
async function supply(slot, id, wanted) {
  const fresh = [];
  for (const square of wanted) {
    if (!squares.has(square)) { squares.set(square, slot.travel.staticSquare(square)); await new Promise(setImmediate); }
    fresh.push({ id: square, data: squares.get(square) });
  }
  if (!slot.dead) slot.worker.postMessage({ type: "squares", id, squares: fresh });
}

/**
 * A long route on a worker, past requirements (`avoid`: transport keys and kinds not to take): `{ status: "planned", legs, cost }`,
 * `{ status: "none" }` (the whole static map has no way), or null when the caller should plan it. A search cut short here still gets the
 * squares it asks for, so the next one has them.
 */
async function planFar(travel, { from, to, goalReach, avoid }) {
  const slots = getPool();
  if (!slots?.length) return null;
  const slot = leastBusy(slots);
  slot.travel = travel;
  const answer = ended(await ask(slot, { type: "far", from, to, goalReach, avoid }, ANSWER_MS));
  return answer?.status === "planned" || answer?.status === "none" ? answer : null;
}

module.exports = { planUnrestricted, planFar, stats };
