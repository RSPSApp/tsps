"use strict";

// Dying aboard a boat (Wiki, Sailing, Death & Capsizing): the gravestone stands by the last gangplank
// the player set sail from, and the boat goes down with the cargo a capsize loses. The boat is lost
// as the death takes effect, before anything moves the player: a respawn that puts them straight in
// an instance (the first visit to Death's Office) would otherwise leave it out at sea on its own.
// A guest's death leaves the host's boat alone.

let pluginApi;
/** Players whose death this tick was aboard a boat -> the gangplank's tile. */
const gangplanks = new Map();

/** The first event of the respawn tick; the bones would have gone down with the boat. */
function diedAboard(event) {
  const { player } = event;
  const { Sailing } = pluginApi.core;
  const guest = Sailing.guestBoat(player);
  if (!guest && !Sailing.instanceAboard(player)) return;
  const gangplank = Sailing.returnLocation(player);
  gangplanks.set(player, gangplank);
  event.allow = false;
  if (guest) Sailing.ejectGuest(player, gangplank);
  else Sailing.escape(player);
}

function graveByGangplank(event) {
  const gangplank = gangplanks.get(event.player);
  if (gangplank) event.tile = { x: gangplank.getX(), y: gangplank.getY(), z: gangplank.getZ() };
}

function deathOver({ player }) {
  gangplanks.delete(player);
}

function register(api) {
  pluginApi = api;
  api.onCustomEvent("player:death-bones", diedAboard);
  api.onCustomEvent("gravestones:grave-location", graveByGangplank);
  api.onCustomEvent("player:died", deathOver);
}

module.exports = { register };
