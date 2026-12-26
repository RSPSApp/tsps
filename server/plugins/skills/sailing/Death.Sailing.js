"use strict";

// Dying aboard a boat (Wiki, Sailing, Death & Capsizing): the gravestone stands by the last gangplank
// the boat set sail from, a mooring point not counting, and the boat goes down with the cargo a
// capsize loses. What a death leaves on the floor instead (an Ultimate Ironman's items) falls there too.
// The boat is lost once the items are dealt with, so that food goes in the grave as on any instance,
// and before anything moves the player: a respawn straight into an instance (the first visit to
// Death's Office) would otherwise leave it out at sea on its own. A guest's death leaves the
// host's boat alone.

let pluginApi;
/** Players whose death this tick was aboard a boat -> the gangplank's tile. */
const gangplanks = new Map();

/** The landing of the last gangplank the boat's captain set sail from. */
function lastGangplank(player, captain) {
  const { Location, Sailing } = pluginApi.core;
  const dock = Sailing.getDock(captain?.getSailing().lastStandardDock ?? "");
  return dock ? new Location(dock.landing.x, dock.landing.y, dock.landing.z) : Sailing.returnLocation(player);
}

/** The respawn tick's first event. The bones go down with the boat. */
function diedAboard(event) {
  const { player } = event;
  const { Sailing, World } = pluginApi.core;
  const boat = Sailing.instanceAboard(player) ?? Sailing.guestBoat(player);
  if (!boat) return;
  const gangplank = lastGangplank(player, World.getPlayers().get(boat.ownerPlayerId));
  gangplanks.set(player, gangplank);
  event.allow = false;
  event.location = gangplank;
}

function graveByGangplank(event) {
  const gangplank = gangplanks.get(event.player);
  if (gangplank) event.tile = { x: gangplank.getX(), y: gangplank.getY(), z: gangplank.getZ() };
}

/** The items are in the grave: the boat goes, or to its port when the death takes nothing (a server stop cut a PvP death short). */
function loseBoat({ victim: player }) {
  if (!gangplanks.has(player)) return;
  const { PlayerDeathTask, Sailing } = pluginApi.core;
  if (Sailing.guestBoat(player)) Sailing.ejectGuest(player, Sailing.returnLocation(player));
  else if (PlayerDeathTask.costsNothing(player)) Sailing.bringIn(player);
  else Sailing.escape(player);
}

function deathOver({ player }) {
  gangplanks.delete(player);
}

function register(api) {
  pluginApi = api;
  api.onCustomEvent("player:death-bones", diedAboard);
  api.onCustomEvent("gravestones:grave-location", graveByGangplank);
  api.onPlayerDefeated(loseBoat);
  api.onCustomEvent("player:died", deathOver);
}

module.exports = { register };
