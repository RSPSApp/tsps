"use strict";

/**
 * Small permanent-Deadman rules, each from the Wiki's Deadman Mode page:
 * - "Attacking players first will always give you a 5-minute skull" (Skull status): the PvP skull lasts 5 minutes
 *   (`combat:pvp-skull-seconds`), restarted by attacking again, in place of the usual 30.
 * - "Looting bags may not be filled inside of safezones, but unlike other game modes, can be freely used anywhere
 *   outside of these guarded areas" (Town protection): `looting-bag:usable` is true outside the guarded zones
 *   (data/guarded-zones.json) and false inside them, whatever the Wilderness says.
 * - "Minigame Teleports" are disabled (Other disabled content and restrictions): `minigame-teleport:allowed`.
 * - The "Bolt pouch" is disabled (same list): `bolt-pouch:disabled` (store, Open and ground pickup).
 * The refusal lines for the bag, the pouch and the teleports are ours (the Wiki gives none).
 */
const Common = require("./Common.DeadmanMode");
const Zones = require("./Zones.DeadmanMode");

module.exports = function attach(api) {
  if (!Common.enabled(api)) return;
  api.onCustomEvent("combat:pvp-skull-seconds", (request) => {
    const { skullSeconds } = Common.iteration(); // data/iterations.json
    if (skullSeconds && Common.participant(request.player)) request.seconds = skullSeconds;
  });
  api.onCustomEvent("looting-bag:usable", (request) => {
    if (!Common.participant(request.player)) return;
    request.usable = !Zones.inGuarded(request.player.getLocation());
    if (!request.usable) request.message = "You can't put items in the looting bag inside a guarded area.";
  });
  api.onCustomEvent("bolt-pouch:disabled", (request) => {
    if (Common.participant(request.player)) request.disabled = true;
  });
  api.onCustomEvent("minigame-teleport:allowed", (request) => {
    if (Common.participant(request.player)) request.allowed = false;
  });
};
