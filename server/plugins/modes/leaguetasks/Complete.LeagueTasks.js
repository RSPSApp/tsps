/**
 * Completing a task: the client's completion bit (script 9470 reads bit position % 32 of the
 * completion varps) goes out first, so the redraw LeaguePoints' points varp causes shows the
 * tick, then LeaguePoints awards the points (its varps and popup), then the captured game
 * message, then `league:task-completed` { player, league, id, pactTask } for what else it gives.
 * Other plugins complete a task with `league:complete-task` { player, id }; the award itself stays
 * LeaguePoints' and is idempotent. Every points change re-syncs the bits from the
 * saved tasks, whatever awarded them (an ad-hoc `::leaguetask` id has no bit).
 */
const Common = require("./Common.LeagueTasks");

const BITS_PER_VARP = 32;
/** Player -> the completion varp values last sent, by varp position. */
const lastSent = new WeakMap();
/** Player -> the points of the tasks completed this tick, not yet announced. */
const unannounced = new WeakMap();
/** The completion varps in position order (set once at attach). */
let VARPS = [];

function completionVarps() {
  const varps = [];
  for (const [first, last] of Common.data.completionVarps) {
    for (let id = first; id <= last; id++) varps.push(id);
  }
  return varps;
}

/** The completion varp values for a set of task ids. */
function bitsOf(type, ids) {
  const { byId } = Common.catalog(type);
  const values = new Array(VARPS.length).fill(0);
  for (const id of ids) {
    const task = byId.get(String(id));
    if (!task) continue;
    const slot = Math.floor(task.index / BITS_PER_VARP);
    if (slot < values.length) values[slot] |= 1 << (task.index % BITS_PER_VARP);
  }
  return values;
}

/** Sends the varps whose value changed since the last send (every one on `all`). */
function sendBits(player, values, { all = false } = {}) {
  const previous = lastSent.get(player) ?? [];
  const sender = player.getPacketSender();
  VARPS.forEach((varp, slot) => {
    if (all || previous[slot] !== values[slot]) sender.sendConfig(varp, values[slot]);
  });
  lastSent.set(player, values);
}

function syncBits(player, type, options) {
  sendBits(player, bitsOf(type, Common.completedIds(player)), options);
}

/**
 * A task's area is the client's area enum (3412); the areas plugin numbers its areas by the cache's
 * region table, which is the same id for every area but Kourend & Kebos (10 in the enum, 20 there).
 */
const REGION_OF_TASK_AREA = { 10: 20 };

/**
 * "Completing a task requires its respective area to be unlocked, unless otherwise stated" (the
 * Wiki's Demonic_Pacts_League/Tasks): a task of an area of the league the character has not
 * unlocked does not complete, wherever the deed was done ("Catch a Snowy Knight", Fremennik, in
 * Varlamore). General tasks, areas the league does not have, and a world where nobody answers
 * `league:areas` are open.
 */
function areaLocked(player, task) {
  const area = Number(task.area) || 0;
  if (area === 0) return false;
  const query = { player, league: null, areas: null, unlocked: null };
  Common.api.emitCustomEvent("league:areas", query);
  if (query.league === null || !Array.isArray(query.areas) || !Array.isArray(query.unlocked)) return false;
  const region = REGION_OF_TASK_AREA[area] ?? area;
  return query.areas.includes(region) && !query.unlocked.includes(region);
}

/** One points line for all the tasks of a tick, a tick after them (rsprox 227/00075 tick 17131). */
function announcePoints(player, type, points) {
  const sum = unannounced.get(player);
  unannounced.set(player, (sum ?? 0) + points);
  if (sum !== undefined) return;
  const { Task, TaskManager } = Common.api.core;
  TaskManager.submit(new (class extends Task {
    execute() {
      this.stop();
      const total = { player, points: 0 };
      Common.api.emitCustomEvent("league:points", total);
      player.sendMessage(Common.message("pointsEarned", { colour: Common.colourOf(type), points: unannounced.get(player), total: total.points }));
      unannounced.delete(player);
    }
  })(1));
}

/**
 * Completes a task of the character's league once; false when it isn't one, isn't in the league or
 * is done, or its area is locked. `type` is the league a caller already looked up, else it is asked for here.
 */
function complete(player, id, type = Common.leagueOf(player), gift = false) {
  if (type === null) return false;
  const task = Common.task(type, id);
  if (!task) return false;
  const completed = Common.completedIds(player);
  if (completed.includes(task.id)) return false;
  const external = Common.catalog(type).external;
  if (external) return external.complete(player, task);
  if (!gift && areaLocked(player, task)) return false;
  sendBits(player, bitsOf(type, [...completed, task.id]));
  const award = { player, id: task.id, points: task.points, name: task.name, awarded: false };
  Common.api.emitCustomEvent("league:award-task", award);
  if (!award.awarded) return false;
  const tier = Common.tierName(task.tier).toLowerCase();
  player.sendMessage(Common.message("completed", {
    article: /^[aeiou]/.test(tier) ? "an" : "a", tier, colour: Common.colourOf(type), name: task.name,
  }));
  if (Common.data.messages.pointsEarned.leagues.includes(type)) announcePoints(player, type, task.points);
  // After the captured line: what a task's completion gives beyond its points (Demonic Pacts' pact point).
  Common.api.emitCustomEvent("league:task-completed", { player, league: type, id: task.id, pactTask: task.pactTask === true });
  return true;
}

/** `league:complete-task` { player, id, gift? } (`gift`: an area gives it, its own area locked or not) -> found (the id is a task of the character's league), completed (awarded now). */
function completeRequest(request) {
  if (!request?.player) return;
  const type = Common.leagueOf(request.player);
  request.found = type !== null && Common.task(type, request.id) !== null;
  request.completed = request.found ? complete(request.player, request.id, type, request.gift === true) : false;
}

function pointsChanged({ player }) {
  const type = Common.leagueOf(player);
  if (type !== null) syncBits(player, type);
}

function login({ player, league }) {
  if (Common.catalog(league)) syncBits(player, league, { all: true });
}

module.exports = function attach(api) {
  VARPS = completionVarps();
  api.onCustomEvent("league:complete-task", completeRequest);
  api.onCustomEvent("league:points-changed", pointsChanged);
  api.onCustomEvent("league:login", login);
};

module.exports.complete = complete;
