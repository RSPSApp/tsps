"use strict";

/**
 * Iteration: permanent Deadman (world 345) only. What the world gives its characters that an ordinary one doesn't
 * (Wiki: Deadman Mode#Changes):
 * - Chivalry, Rigour and Augury at their Prayer level "regardless of their Defence level" (26 March 2025);
 * - no Hitpoints level to wear a Nightmare staff (5 August 2026);
 * - Elite Void upgrades without the Hard Western Provinces diary (26 March 2025);
 * - God Wars kill count kept on leaving (21 January 2026);
 * - four times the Pest Control points, and 30,000 coins a pyramid top instead of 10,000 (12 March 2025);
 * - quests without their Defence level, as "1 Defence accounts can now complete King's Ransom" (27 August 2025) and the
 *   client's own quest list have it (cache scripts 417 and 5992: kind 1, the permanent world).
 * The client also locks PK Skull Prevention here (script 2520), so it is off.
 */
const PROFILE = "deadman";
const CONFIG = "DeadmanMode:enabled";
const UNLOCKED_PRAYERS = new Set(["Chivalry", "Rigour", "Augury"]);
const PEST_CONTROL_POINTS = 4;
const PYRAMID_TOP_COINS = 30000;
/** deadman_remove_prayer_def_req. */
const REMOVE_PRAYER_DEFENCE_VARBIT = 10949;
const NIGHTMARE_STAFF = /nightmare staff$/i;
const participant = (player) => player?.getProfile?.() === PROFILE;

module.exports = function attach(api) {
  if (api.getPluginConfig(CONFIG, false) !== true) return;
  // The client's own switch for the same rule (cache script 10156), so the book doesn't show them locked.
  api.onPlayerLogin(({ player }) => {
    if (participant(player)) player.getPacketSender().sendVarbit(REMOVE_PRAYER_DEFENCE_VARBIT, 1);
  });
  api.onCustomEvent("prayer:defence-level", (query) => {
    if (participant(query.player) && UNLOCKED_PRAYERS.has(query.prayer)) query.waived = true;
  });
  for (const waiver of ["quest:defence-waived", "skull-prevention:waived"]) api.onCustomEvent(waiver, (query) => {
    if (participant(query.player)) query.waived = true;
  });
  api.onCustomEvent("equipment:skill-requirement", (query) => {
    if (participant(query.wearer) && query.skill === api.core.Skill.HITPOINTS
      && NIGHTMARE_STAFF.test(query.definition.getName())) query.waived = true;
  });
  api.onCustomEvent("elite-void:diary-waived", (query) => {
    if (participant(query.player)) query.waived = true;
  });
  api.onCustomEvent("godwars:keep-essence", (query) => {
    if (participant(query.player)) query.keep = true;
  });
  api.onCustomEvent("minigame:points", (award) => {
    if (participant(award.player) && award.minigame === "pest-control") award.points *= PEST_CONTROL_POINTS;
  });
  api.onCustomEvent("pyramid-plunder:top-price", (query) => {
    if (participant(query.player)) query.coins = PYRAMID_TOP_COINS;
  });
};
