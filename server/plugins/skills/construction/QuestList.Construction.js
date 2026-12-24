"use strict";

const { api, CacheDefinitions } = require("./Core.Construction");
const Ids = require("./Ids.Construction");
const Instance = require("./Instance.Construction");

// Achievement gallery quest list (cache loc poh_quest_list 29226, option Read).
// rsprox.net 2914 tick 15-19, rev 230.1, world 367: Read opens questdisplay (473) and runs
// questdisplay (5997) with the reader's name, a coord whose x and z are the quest-point
// counts ("Quest points: x / z"), and one digit per cache quest id. Script 1412 colours
// each row from that digit: 1 not started (red), 0 started (yellow), 2 completed (green),
// the same states RuneLite's Quest.getState reads. The capture is the owner reading their
// own list (195 digits, every one 2, quest points 321/321). The digits are sent by the
// server, so a guest is shown the house owner's progress (Wiki Quest list (Construction):
// players can show others their progress). Current cache quest ids run 1..224.
const QUEST_LIST = "QUEST_LIST";
const QUEST_DISPLAY = Ids.iface("questdisplay");
const QUEST_DISPLAY_SCRIPT = 5997;
const QUEST_TABLE = 0;
const NOT_STARTED = "1", STARTED = "0", COMPLETED = "2";

function furnitureAt(event) {
  const house = event.player.getPrivateArea();
  if (!(house instanceof Instance.PlayerHouseInstance)) return null;
  return house.getFurnitureAt(event.location, event.objectId, event.object?.getType() ?? 10);
}

function questRows() {
  const idColumn = CacheDefinitions.getDbColumn(QUEST_TABLE, "id");
  const nameColumn = CacheDefinitions.getDbColumn(QUEST_TABLE, "displayname");
  const pointsColumn = CacheDefinitions.getDbColumn(QUEST_TABLE, "questpoints_override");
  return CacheDefinitions.getDbTableRows(QUEST_TABLE).map(row => ({
    id: row.column(idColumn)?.[0],
    name: row.column(nameColumn)?.[0],
    points: Number(row.column(pointsColumn)?.[0] ?? 0),
  })).filter(row => Number.isInteger(row.id) && row.id > 0);
}

function digitFor(owner, name) {
  if (!name) return NOT_STARTED;
  const complete = { player: owner, name, complete: false };
  api.emitCustomEvent("quest:is-complete", complete);
  if (complete.complete) return COMPLETED;
  const started = { player: owner, name, started: false };
  api.emitCustomEvent("quest:is-started", started);
  return started.started ? STARTED : NOT_STARTED;
}

/** One digit per quest id, index id-1, for the house owner. */
function progressOf(owner) {
  const rows = questRows();
  const byId = new Map(rows.map(row => [row.id, row]));
  const last = Math.max(0, ...rows.map(row => row.id));
  let digits = "";
  for (let id = 1; id <= last; id++) digits += digitFor(owner, byId.get(id)?.name);
  const earned = Number(owner.getAttribute("quest.points")) || 0;
  const total = rows.reduce((sum, row) => sum + (Number.isFinite(row.points) ? row.points : 0), 0);
  return { digits, earned, total };
}

function readQuestList(event) {
  const furniture = furnitureAt(event);
  if (furniture?.buildableKey !== QUEST_LIST) return false;
  const house = event.player.getPrivateArea();
  const owner = house.owner;
  if (!owner) return false;
  const { digits, earned, total } = progressOf(owner);
  const sender = event.player.getPacketSender();
  sender.sendInterface(QUEST_DISPLAY);
  // Coord packing is (x << 14) | z; 5997 prints coordx / coordz as the quest-point line.
  sender.sendClientScript(QUEST_DISPLAY_SCRIPT, owner.getDisplayName(), (earned << 14) | total, digits);
  return true;
}

Object.assign(module.exports, { readQuestList, QUEST_DISPLAY, progressOf });
