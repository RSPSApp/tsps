"use strict";

/**
 * Small permanent-Deadman rules, each from the Wiki's Deadman Mode page:
 * - "Looting bags may not be filled inside of safezones, but unlike other game modes, can be freely used anywhere
 *   outside of these guarded areas" (Town protection): `looting-bag:usable` is true outside the safezones
 *   (Safezones.DeadmanMode.js) and false inside them, whatever the Wilderness says.
 * - "Minigame Teleports" are disabled (Other disabled content and restrictions): `minigame-teleport:allowed`.
 * The bag's refusal is the recorded line (rsprox 241/911423 ticks 17097, 17104); the teleports' is ours.
 */
const Safezones = require("./Safezones.DeadmanMode");

const PROFILE = "deadman";
const CONFIG = "DeadmanMode:enabled";
const Common = {
  enabled: (api) => api.getPluginConfig(CONFIG, false) === true,
  participant: (player) => player?.getProfile?.() === PROFILE,
};

module.exports = function attach(api) {
  if (!Common.enabled(api)) return;
  api.onCustomEvent("looting-bag:usable", (request) => {
    if (!Common.participant(request.player)) return;
    request.usable = !Safezones.zoneAt(request.player.getLocation());
    if (!request.usable) request.message = "You can't put items in the looting bag in a guarded area.";
  });
  api.onCustomEvent("minigame-teleport:allowed", (request) => {
    if (Common.participant(request.player)) request.allowed = false;
  });
};
