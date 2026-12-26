"use strict";

/** What a player knows of Bounty Hunter (the crater and its fort, the ways in and out, where its overlay names the target), for sdk.data.server.bossFight("Bounty Hunter"). */

const CRATER = require("./data/crater.json");
const { TARGET_NAME_UID } = require("./Hud.BountyHunter");

const box = ({ minX, minY, maxX, maxY }) => [minX, minY, maxX, maxY];
const spot = ({ x, y }) => [x, y];

const bossFight = {
  npc: "Bounty Hunter",
  crater: box(CRATER.arena),
  fort: box(CRATER.lobby),
  fortArrival: spot(CRATER.lobbyArrival),
  portal: { name: "Bounty Hunter portal", outside: spot(CRATER.feroxArrival) },
  gates: { name: "Arena", exits: CRATER.exits.map(spot) },
  // Players arrive at one of these, so there is always someone to find near them.
  sigils: CRATER.sigils.map(spot),
  answers: ["Yes, I acknowledge these rules.", "Yes"],
  coffer: { name: "Coffer", deposit: "Deposit coins.", short: "coins in your coffer to enter" },
  targetName: TARGET_NAME_UID,
  paid: "Bounty Hunter points. You now have",
};

module.exports = { bossFight };
