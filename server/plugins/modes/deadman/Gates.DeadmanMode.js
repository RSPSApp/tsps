"use strict";

/**
 * Where permanent Deadman keeps a character with PvP protection out, refused at the click, before any fee,
 * key or essence is taken (Wiki: Deadman Mode#Beginning protection, #Risk): the boss lairs of Callisto,
 * Venenatis, Vet'ion, Artio, Spindel and Cal'varion, the Revenant Caves, the four God Wars Dungeon generals'
 * doors, and the raids (Chambers of Xeric, the Theatre of Blood, the Tombs of Amascut), where a character also
 * needs to be risking 1,000,000 in alchemy value. Peeking into a lair or a general's door is refused for
 * every Deadman character: "No Peeking! It's Deadman."
 *
 * Not known or not built: the Wiki's raid entry teleports the character out afterwards with 35 damage
 * (entering Ver Sinhaza or the Chambers' staircase on foot, and the destinations, are not mapped); here the
 * entrance object refuses instead. The Revenant cave teleport scroll is not gated. The refusal lines other than the
 * raid's and the peek's are ours (no capture or Wiki text).
 */
const Common = require("./Common.DeadmanMode");
const lairs = require("../../bosses/data/wilderness-bosses.json").lairs;
const godWars = require("../../bosses/godwars/data/godwars.json").factions;

const RAID_RISK = 1_000_000;
const PEEK = "No Peeking! It's Deadman.";
const PROTECTED = "You can't go in there while you have PvP protection.";
const RAID = "You can't have protection remaining and must be risking at least 1,000,000 in alchemy value to enter this area.";
const NECROPOLIS = { x: 3357, y: 2713, radius: 8 }; // Lobby.TombsOfAmascut: the pyramid entry's search box.
const THEATRE_ENTRANCE = 32653; // Entry.TheatreOfBlood RAID_ENTRANCE, Lobby.TheatreOfBlood Shared.OBJECT.ENTRANCE.

const key = (x, y, z) => `${x},${y},${z}`;
const LAIR_ENTRANCES = new Map(lairs.map((lair) => [key(...lair.entrance.at), lair.entrance.id]));
const GENERAL_DOORS = new Set(Object.values(godWars).map((faction) => faction.door.id));
// RevenantCaves.plugin.js ENTRANCES: the level 17 and 40 caverns and the level 26 crevice.
const REVENANT_ENTRANCES = new Set(["3073,3654,0", "3124,3831,0", "3067,3740,0"]);

/** "peek", "protection" or "raid" when the click is at one of the gated ways in, else null. */
function gateOf(event) {
  const { objectId, location, option } = event;
  const at = key(location.x, location.y, location.z);
  const name = event.definition?.getName?.();
  if (LAIR_ENTRANCES.get(at) === objectId || GENERAL_DOORS.has(objectId)) return option === "Peek" ? "peek" : "protection";
  if (REVENANT_ENTRANCES.has(at) && (name === "Cavern" || name === "Crevice")) return "protection";
  if (name === "Chambers of Xeric" && option === "Enter") return "raid";
  if (objectId === THEATRE_ENTRANCE && option === "Enter") return "raid";
  if (name === "Entry" && location.z === 0 && Math.abs(location.x - NECROPOLIS.x) <= NECROPOLIS.radius
    && Math.abs(location.y - NECROPOLIS.y) <= NECROPOLIS.radius) return "raid";
  return null;
}

function refuse(event) {
  const { player } = event;
  if (!Common.participant(player)) return;
  const gate = gateOf(event);
  if (!gate) return;
  let message = null;
  if (gate === "peek") message = PEEK;
  else if (Common.protectedPlayer(player)) message = gate === "raid" ? RAID : PROTECTED;
  else if (gate === "raid" && Common.riskOf(player) < RAID_RISK) message = RAID;
  if (!message) return;
  player.sendMessage(message);
  event.handled = true;
}

module.exports = function attach(api) {
  if (!Common.enabled(api)) return;
  api.onBeforeObjectInteraction(refuse);
};

module.exports._test = { gateOf, refuse };
