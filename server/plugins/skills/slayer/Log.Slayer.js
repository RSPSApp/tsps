"use strict";

/**
 * The Slayer Kill Log (docs/slayer.md): the `kill_log` interface (549) fed the Slayer rows — every
 * kill of most Slayer monsters, per monster type, with a resettable streak.
 *
 * Rows and their order are captured, not derived: rsprox 2905 (rev 230) opens the log from a POH
 * adventure log and runs script 1584 with 50 names, a kills array, a streak array and the title
 * "Slayer Kill Log"; rsprox 4083 (237.1) carries the same call with 54, the list this file serves.
 * The server's cache (242) runs it as script 9525, and KillLog.plugin.js owns the interface.
 *
 * The cache has per-monster kill varps for bosses only, so the counts are ours to keep: they live in
 * one persisted attribute and are incremented where every player kill is seen (onNpcDeath, the
 * same place Tasks.Slayer.js credits a task).
 *
 * A row is a Slayer task id (an NPC's param 50) with an optional name filter where live splits one
 * task into several rows — Basilisk knights out of Basilisks, Spiritual mages/rangers/warriors out
 * of Spiritual Creatures, Vyrewatch out of Vampyres — plus a row for the superiors themselves.
 * Kills count whether or not a task is held (Wiki: the log records "every kill of most Slayer
 * monsters the player has killed").
 *
 * The streak is the kills since that row was last reset through the log's own Reset Streak op, the
 * boss log's model (KillLog.plugin.js): before a reset it is the whole count. Measured on rsprox
 * 2905, where most rows' two figures match and the reset rows' second figure is lower or zero.
 *
 * The collection log's Revenants page ("Revenant kills: 1") shows the Revenants row's count.
 */
const Data = require("./Data.Slayer");
const Superiors = require("./Superiors.Slayer");
const ROWS = require("./data/slayer-kill-log.json");

/** `{ [row name]: kills }` — the player's own kills per log row. */
const KILLS_ATTRIBUTE = "slayer:kill-log";
/** `{ [row name]: kills when the row was last reset }`; the streak is the difference. */
const BASES_ATTRIBUTE = "slayer:kill-log-bases";
/** The interface's log key; KillLog.plugin.js asks us for the rows under it. */
const LOG = "slayer";
const ROWS_EVENT = "kill-log:rows";
const RESET_EVENT = "kill-log:reset";
const OPEN_EVENT = "kill-log:open";
/** The log row that is also a collection log page, under the same name. */
const REVENANTS = "Revenants";
/** The superior row, counted from the superior itself rather than from a task. */
const SUPERIOR_ROW = "Superior creatures";
/** The gem's Log option; the ring's Rub row reads "Open Log" and the worn ring's "Log". */
const LOG_ACTIONS = new Set(["Open Log", "Log"]);
const GEMS = ["Enchanted gem", "Eternal gem"];

let api = null;
let core = null;
let byTask = null;

function buildRows() {
  const map = new Map();
  for (const row of ROWS.rows) {
    if (!Number.isInteger(row.task)) continue;
    if (!map.has(row.task)) map.set(row.task, []);
    map.get(row.task).push(row);
  }
  return map;
}

function npcName(npc, npcId) {
  return npc?.getDefinition?.()?.getName?.() ?? core.NpcDefinition.forId(npcId)?.getName?.() ?? "";
}

/**
 * The logged row an NPC's death belongs to, or null when it is not a Slayer monster. The task
 * comes from the same place the task system finds it: param 50, or the named monsters of a task
 * (Fever spiders, Brine rats, Brutal black dragons, Araxytes have no task in their param).
 */
function rowFor(npc, npcId) {
  if (Superiors.isSuperior(npc)) return SUPERIOR_ROW;
  const name = npcName(npc, npcId);
  const rows = byTask ??= buildRows();
  for (const task of Data.npcTaskIdsFor(npcId, name)) {
    const hit = (rows.get(task) ?? []).find((row) => !row.nameMatch || name.toLowerCase().includes(row.nameMatch));
    if (hit) return hit.name;
  }
  return null;
}

function countsOf(player) {
  const counts = player.getAttribute(KILLS_ATTRIBUTE);
  return counts && typeof counts === "object" ? counts : {};
}

/** Every player kill of a logged monster counts, on task or not (Wiki: the log records "every kill"). */
function npcKilled({ killer, npc, npcId }) {
  if (!killer?.isPlayer?.() || !npc) return;
  const id = Number.isInteger(npcId) ? npcId : npc.getId();
  const row = rowFor(npc, id);
  if (!row) return;
  const counts = { ...countsOf(killer) };
  counts[row] = (Number(counts[row]) || 0) + 1;
  killer.setAttribute(KILLS_ATTRIBUTE, counts);
}

/** Fills a `kill-log:rows` request with the 54 captured rows, in the captured order. */
function provideRows(request) {
  if (request?.log !== LOG || !request.player) return;
  const counts = countsOf(request.player);
  const bases = request.player.getAttribute(BASES_ATTRIBUTE) ?? {};
  request.title = ROWS.title;
  request.rows = ROWS.rows.map((row) => {
    const count = Number(counts[row.name]) || 0;
    return { name: row.name, count, streak: Math.max(0, count - (Number(bases[row.name]) || 0)) };
  });
}

/** "collection-log:category-count" { player, category }: the Revenants page shows this log's kills. */
function collectionLogCount(request) {
  if (request?.category !== REVENANTS || !request.player) return;
  request.count = Number(countsOf(request.player)[REVENANTS]) || 0;
}

/** The log's Reset Streak op: the row's streak starts again from here. */
function resetRow(event) {
  if (event?.log !== LOG || !event.player || !event.name) return;
  const counts = countsOf(event.player);
  const bases = { ...(event.player.getAttribute(BASES_ATTRIBUTE) ?? {}) };
  bases[event.name] = Number(counts[event.name]) || 0;
  event.player.setAttribute(BASES_ATTRIBUTE, bases);
}

function open(player) {
  const event = { player, log: LOG, handled: false };
  api.emitCustomEvent(OPEN_EVENT, event);
  return event.handled === true;
}

/** "jewellery:action": the ring's Rub "Open Log" row and the worn ring's "Log". */
function jewelleryAction(event) {
  if (!event?.player || !LOG_ACTIONS.has(event.action)) return;
  if (open(event.player)) event.handled = true;
}

function gemLog(event) {
  if (open(event.player)) event.handled = true;
}

function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
}

function attach(pluginApi) {
  init(pluginApi);
  pluginApi.persistAttribute(KILLS_ATTRIBUTE, {});
  pluginApi.persistAttribute(BASES_ATTRIBUTE, {});
  pluginApi.onNpcDeath(npcKilled);
  pluginApi.onCustomEvent(ROWS_EVENT, provideRows);
  pluginApi.onCustomEvent(RESET_EVENT, resetRow);
  pluginApi.onCustomEvent("collection-log:category-count", collectionLogCount);
  pluginApi.onCustomEvent("jewellery:action", jewelleryAction);
  for (const gem of GEMS) pluginApi.onItemAction(gem, { Log: gemLog });
}

module.exports = {
  init,
  attach,
  open,
  rowFor,
  npcKilled,
  provideRows,
  collectionLogCount,
  resetRow,
  jewelleryAction,
  gemLog,
  KILLS_ATTRIBUTE,
  BASES_ATTRIBUTE,
  LOG,
  ROWS_EVENT,
  RESET_EVENT,
  SUPERIOR_ROW,
  GEMS,
  _test: { buildRows, npcName },
};
