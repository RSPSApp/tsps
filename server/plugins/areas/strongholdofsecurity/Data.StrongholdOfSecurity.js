/**
 * plugins/areas/data/stronghold-of-security.json, plus the player's progress: a floor counts as
 * completed once its reward is claimed, which is also what unlocks its emote (the emote tab's
 * cache scripts read the four sos_emote varbits).
 */
const fs = require("fs");
const path = require("path");
const { GameConstants } = require("../../../src/main/typescript/elvarg/game/GameConstants");
const { Location } = require("../../../src/main/typescript/elvarg/game/model/Location");
const { inGridMaster } = require("../../items/EchoItems");

const DATA = JSON.parse(
  fs.readFileSync(path.join(__dirname, "..", "data", "stronghold-of-security.json"), "utf8"),
);
const FLOORS = DATA.floors;
const CLAIMED_ATTRIBUTE = "sos.claimed";

const toLocation = ([x, y, z]) => new Location(x, y, z ?? 0);

/** Where a floor's up-ladder leads: the surface, or the start (arrival tile) of the floor above. */
function upDestination(floor) {
  if (floor.upTo === "surface") return toLocation(DATA.surface);
  return toLocation(FLOORS[FLOORS.indexOf(floor) - 1].arrival);
}

function floorByObject(field, id) {
  return FLOORS.find((floor) => (Array.isArray(floor[field]) ? floor[field].includes(id) : floor[field] === id)) ?? null;
}

/** One of the two leaves of the first door, just inside the entrance. */
function isFirstDoor(object) {
  const at = object.getLocation();
  return DATA.firstDoor.tiles.some(([x, y, z]) => at.getX() === x && at.getY() === y && at.getZ() === z);
}

function claimed(player) {
  return new Set(player.getAttribute(CLAIMED_ATTRIBUTE) ?? []);
}

function isClaimed(player, floor) {
  return claimed(player).has(FLOORS.indexOf(floor));
}

function claim(player, floor) {
  const all = claimed(player);
  all.add(FLOORS.indexOf(floor));
  player.setAttribute(CLAIMED_ATTRIBUTE, [...all]);
  player.getPacketSender().sendVarbit(floor.reward.emoteVarbit, 1);
}

/** Wiki: "Full completion of the stronghold ceases all questioning by doors." */
function isComplete(player) {
  return FLOORS.every((floor) => isClaimed(player, floor));
}

/** A league or Grid Master character. */
function inSpecialMode(api, player) {
  const query = { player, league: null };
  api.emitCustomEvent("league:profile", query);
  return query.league !== null || inGridMaster(api, player);
}

function restore({ player }) {
  for (const floor of FLOORS) if (isClaimed(player, floor)) player.getPacketSender().sendVarbit(floor.reward.emoteVarbit, 1);
}

module.exports = { DATA, FLOORS, CLAIMED_ATTRIBUTE, toLocation, upDestination, floorByObject, isFirstDoor, claimed, isClaimed, claim, isComplete, inSpecialMode, restore };
