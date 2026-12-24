"use strict";

const Ids = require("./Ids.Construction");
const Instance = require("./Instance.Construction");

// Achievement gallery quest list (cache loc poh_quest_list 29226, option Read).
// Interface questlist (399) is titled Quest List; its onLoad script questlist_init (1350)
// draws the viewer's quest vars. No public recording clicks Read on 29226.
// Wiki Quest list (Construction): Read shows not started / started / completed, and a
// player can show others their progress. Opening 399 shows the viewer's own list.
// A guest seeing the owner's progress would need the owner's quest vars sent without
// writing them onto the guest; that replay is uncaptured, so a guest currently sees
// their own list.
const QUEST_LIST = "QUEST_LIST";
const QUESTLIST_INTERFACE = Ids.iface("questlist");

function furnitureAt(event) {
  const house = event.player.getPrivateArea();
  if (!(house instanceof Instance.PlayerHouseInstance)) return null;
  return house.getFurnitureAt(event.location, event.objectId, event.object?.getType() ?? 10);
}

function readQuestList(event) {
  const furniture = furnitureAt(event);
  if (furniture?.buildableKey !== QUEST_LIST) return false;
  event.player.getPacketSender().sendInterface(QUESTLIST_INTERFACE);
  return true;
}

Object.assign(module.exports, { readQuestList, QUESTLIST_INTERFACE });
