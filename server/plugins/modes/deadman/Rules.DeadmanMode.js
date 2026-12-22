"use strict";

/**
 * Small permanent-Deadman rules, each from the Wiki's Deadman Mode page:
 * - "Looting bags may not be filled inside of safezones, but unlike other game modes, can be freely used anywhere
 *   outside of these guarded areas" (Town protection): `looting-bag:usable` is true outside the safezones
 *   (Safezones.DeadmanMode.js) and false inside them, whatever the Wilderness says.
 * - "Minigame Teleports" are disabled (Other disabled content and restrictions): `minigame-teleport:allowed`.
 * - "Healing by monks and the Emir's Arena nurses" is disabled (same list): `npc-healing:allowed` (the Elidinis
 *   statuette's Hitpoints boost asks it too; Abbot Langley still heals, Wiki: Abbot Langley).
 * - "Players who have recently been in combat cannot trade" (same list), "within 20 ticks of combat" (the page's
 *   change of 1 October 2025): neither side of a trade may have hit or been hit that recently, outside multi-combat. The line shown is the usual refusal.
 * The bag's refusal is the recorded line (rsprox 241/911423 ticks 17097, 17104); the teleports' is ours.
 */
const Safezones = require("./Safezones.DeadmanMode");

const PROFILE = "deadman";
const CONFIG = "DeadmanMode:enabled";
const Common = {
  enabled: (api) => api.getPluginConfig(CONFIG, false) === true,
  participant: (player) => player?.getProfile?.() === PROFILE,
};

const TRADE_BLOCK_TICKS = 20;

module.exports = function attach(api) {
  if (!Common.enabled(api)) return;
  api.onCustomEvent("looting-bag:usable", (request) => {
    if (!Common.participant(request.player)) return;
    request.usable = !Safezones.zoneAt(request.player.getLocation());
    if (!request.usable) request.message = "You can't put items in the looting bag in a guarded area.";
  });
  api.onCustomEvent("npc-healing:allowed", (request) => {
    if (Common.participant(request.player)) request.allowed = false;
  });
  api.onCanTrade((event) => {
    // In combat is hitting or being hit; "Multi-combat zones are unaffected" (update of 1 October 2025).
    const recent = (player) => Common.participant(player) && !api.core.AreaManager.inMulti(player) &&
      Math.min(player.getCombat().ticksSinceAttacked(), player.getCombat().ticksSinceSwing()) < TRADE_BLOCK_TICKS;
    if (recent(event.player) || recent(event.target)) event.allow = false;
  });
  api.onCustomEvent("minigame-teleport:allowed", (request) => {
    if (Common.participant(request.player)) request.allowed = false;
  });
};
