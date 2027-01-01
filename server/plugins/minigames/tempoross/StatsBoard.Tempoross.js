"use strict";

/**
 * The Spirit Angler stats board at the Ruins of Unkah dock entrance (loc 41314,
 * `tempoross_lobby_stats_board`, cache option View), interface `tempoross_stats` (682).
 *
 * Wiki (Spirit Angler stats, infobox id 41314, options View): the board shows personal
 * statistics - completions, fastest completion, best points and total rewards claimed -
 * and the corresponding global statistics. The interface's own labels name the rows
 * (My Total Completions, My Fastest Completion, My Best Points, My Total Rewards
 * Claimed, Global Total Completions, Global Fastest Completion).
 *
 * No recording reads the board, so the number and time formats follow the Araxxor
 * board's recording (as Amoxliatl's tablet does): thousands separators, m:ss.cc times,
 * and "-" (the cache's default text) while a time is unset. The two fastest rows
 * follow the fight's personal-best rule: every win updates them
 * (Records.recordBests runs on permit-less wins too, and fastest() mirrors it for
 * the world). Completions are counted kills only: a win short of a permit is no
 * kill on live (Fight.Tempoross), so it adds no completion personally or globally.
 * The world's totals are kept in data/saves/tempoross-stats.json, as Amoxliatl's
 * board keeps its own.
 */

const fs = require("node:fs");
const path = require("node:path");
const Shared = require("./Shared.Tempoross");
const Records = require("./Records.Tempoross");

const INTERFACE_NAME = "tempoross_stats";
/** toplevel_mainmodal_open (-1, -1), run before the board as live does for modal boards. */
const SCRIPT_MAINMODAL_OPEN = 2524;

const COMPONENT = {
  total: "text_mytotal_data",
  fastest: "text_myfastest_data",
  bestPoints: "text_mybestpoints_data",
  rewardsClaimed: "text_myrewardsused_used",
  worldTotal: "text_globaltotal_data",
  worldFastest: "text_globalfastest_data",
};

let FILE = path.join(process.cwd(), "data", "saves", "tempoross-stats.json");
let world = null;

const count = (value) => (Number.isSafeInteger(Number(value)) && Number(value) >= 0 ? Number(value) : 0);
const cache = () => Shared.core().CacheDefinitions;
const uid = (component) => cache().getComponentId(`${INTERFACE_NAME}:${component}`);

function records() {
  if (world) return world;
  let saved = null;
  try {
    saved = JSON.parse(fs.readFileSync(FILE, "utf8"));
  } catch {
    saved = null;
  }
  world = { completions: count(saved?.completions), bestTicks: count(saved?.bestTicks) };
  return world;
}

function save() {
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(records()));
    fs.renameSync(`${FILE}.tmp`, FILE);
  } catch (error) {
    console.warn(`[tempoross] stats board could not be saved: ${error.message}`);
  }
}

/** A finished win in `ticks`, from Fight.Tempoross.js where it records the personal
 * bests: every win can lower the world's fastest completion, as it can the reader's. */
function fastest(ticks) {
  const totals = records();
  const time = count(ticks);
  if (time && (!totals.bestTicks || time < totals.bestTicks)) {
    totals.bestTicks = time;
    save();
  }
}

/** A counted completion (a permit win), from Fight.Tempoross.js once it has counted the kill. */
function completed() {
  records().completions++;
  save();
}

const number = (value) => count(value).toLocaleString("en-GB");

/** m:ss.cc, as the board shows times; "-" with none. */
function formatTicks(ticks) {
  const time = count(ticks);
  return time ? Records.formatTicks(time, true) : "-";
}

function lines(player) {
  const totals = records();
  return new Map([
    [COMPONENT.total, number(Records.kills(player))],
    [COMPONENT.fastest, formatTicks(Records.bestTime(player))],
    [COMPONENT.bestPoints, number(Records.bestPoints(player))],
    [COMPONENT.rewardsClaimed, number(Records.permitsClaimed(player))],
    [COMPONENT.worldTotal, number(totals.completions)],
    [COMPONENT.worldFastest, formatTicks(totals.bestTicks)],
  ]);
}

function read(event) {
  const player = event.player;
  const sender = player.getPacketSender();
  sender.sendInterfaceScript(SCRIPT_MAINMODAL_OPEN, [-1, -1]);
  sender.sendInterface(cache().getInterfaceId(INTERFACE_NAME));
  for (const [component, text] of lines(player)) sender.sendString(text, uid(component));
  return true;
}

function attachStatsBoard(api) {
  api.onObjectInteraction("Spirit Angler stats", { View: read });
}

module.exports = {
  attachStatsBoard, fastest, completed, read, lines, formatTicks,
  INTERFACE_NAME, COMPONENT,
  /** Tests: read and write the world records at `file` instead, from scratch. */
  _useFile(file) { FILE = file; world = null; },
};
