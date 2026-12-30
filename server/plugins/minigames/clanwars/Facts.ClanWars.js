"use strict";

/** What a player knows of Clan Wars (the lobby, how captains challenge, the lines they are told, where each side starts), for sdk.data.server.bossFight("Clan Wars"). */

const { LOBBY } = require("./Common.ClanWars");
const Layout = require("./Layout.ClanWars");

const spot = ([x, y, z]) => [x, y, z];
const grounds = [];
for (let id = 0; Layout.get(id); id++) grounds.push({ landings: Layout.get(id).landings.map(spot), middle: spot(Layout.get(id).middle) });

const bossFight = {
  npc: "Clan Wars",
  hall: [LOBBY.minX, LOBBY.minY, LOBBY.maxX, LOBBY.maxY],
  portal: "Challenge portal",
  challenge: { option: "Challenge", received: "challenges your team to Clan Wars" },
  terms: { setup: "clanwars_setup:accept", confirm: "clanwars_confirm:button" },
  agreed: "has agreed a Clan Wars battle",
  // The result screen's own script: whether the reader's side won, then the line it shows.
  resultScript: 592,
  // Each arena: where each side starts and the middle between them.
  grounds,
};

module.exports = { bossFight };
