"use strict";

/** What a player knows of Last Man Standing (its lobby, its modes and Lisa's menus, its overlay and lines), for sdk.data.server.bossFight("Last Man Standing"). */

const data = require("../data/last-man-standing.json");

const bossFight = {
  npc: "Last Man Standing",
  foyer: data.lobby.bounds,
  host: "Lisa",
  counter: data.lobby.afterGame[1],
  // Lisa's answers on the way to the menu of modes, the ones furthest along first.
  answers: ["I'd like to play.", "Tell me more."],
  modes: Object.fromEntries(data.modes.map(({ key, menu, waiting, plane, minPlayers, ranked }) => [key, { menu, waiting, plane, players: minPlayers, ranked }])),
  fewest: data.minPlayersFloor,
  // The overlay's kill count reads this until the fight begins.
  notBegun: "Safe",
  keys: [data.keys.bloody, data.keys.bloodier],
  chests: ["br_loot_chest_closed", "br_loot_chest_looted_open"],
  ending: { won: data.messages.victorious, earned: "You have earned", none: "You earned no points" },
};

module.exports = { bossFight };
