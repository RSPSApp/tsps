"use strict";

/**
 * Small permanent-Deadman rules, each from the Wiki's Deadman Mode page:
 * - "Attacking players first will always give you a 5-minute skull" (Skull status): the PvP skull lasts 5 minutes
 *   (`combat:pvp-skull`), restarted by attacking again, in place of the usual 30.
 * - "Looting bags may not be filled inside of safezones, but unlike other game modes, can be freely used anywhere
 *   outside of these guarded areas" (Town protection): `looting-bag:usable` is true outside the guarded zones
 *   (data/guarded-zones.json) and false inside them, whatever the Wilderness says.
 * - "Minigame Teleports" are disabled (Other disabled content and restrictions): `minigame-teleport:allowed`.
 * The refusal lines for the bag and the teleports are ours (the Wiki gives none).
 */
const Zones = require("./Zones.DeadmanMode");

const PROFILE = "deadman";
const CONFIG = "DeadmanMode:enabled";
const Common = {
  enabled: (api) => api.getPluginConfig(CONFIG, false) === true,
  participant: (player) => player?.getProfile?.() === PROFILE,
};
const SKULL_SECONDS = 5 * 60;

module.exports = function attach(api) {
  if (!Common.enabled(api)) return;
  api.onCustomEvent("combat:pvp-skull", (policy) => {
    if (Common.participant(policy.attacker)) policy.seconds = SKULL_SECONDS;
  });
  api.onCustomEvent("looting-bag:usable", (request) => {
    if (!Common.participant(request.player)) return;
    request.usable = !Zones.inGuarded(request.player.getLocation());
    if (!request.usable) request.message = "You can't put items in the looting bag inside a guarded area.";
  });
  api.onCustomEvent("minigame-teleport:allowed", (request) => {
    if (Common.participant(request.player)) request.allowed = false;
  });
};
