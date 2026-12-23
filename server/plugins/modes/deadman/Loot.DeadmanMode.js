"use strict";

/**
 * Iteration: permanent Deadman (world 345) only. Two loot rules (Wiki: Deadman Mode#Drop rate and #Changes, 12 March
 * 2025): revenants "are unable to drop ancient artefacts", each such roll giving magic or yew seeds to a skulled killer
 * and a dragon med helm to an unskulled one; and green and black dragons in the Wilderness, and Vorkath, drop double
 * bones. Ancient crystals stay ("Unskulled players can now obtain ancient crystals from Revenants", 27 August 2025).
 * The seeds' amount is the artefact table's own 2-6 and the choice between the two even (ours).
 */
const PROFILE = "deadman";
const CONFIG = "DeadmanMode:enabled";
/** Relic, effigy, medallion, statuette, totem, emblem. */
const ARTEFACTS = new Set([22305, 22302, 22299, 21813, 21810, 21807]);
const MAGIC_SEED = 5316;
const YEW_SEED = 5315;
const DRAGON_MED_HELM = 1149;
const BONES = new Set([536, 22124]); // Dragon bones, superior dragon bones
const WILDERNESS_DRAGONS = new Set(["Green dragon", "Black dragon"]);
const participant = (player) => player?.getProfile?.() === PROFILE;

/** `revenants:rolled` { player, rolled, skulled }: the roll before anything is logged or dropped. */
function replaceArtefacts({ player, rolled, skulled }) {
  if (!participant(player)) return;
  for (let i = 0; i < rolled.length; i++) {
    if (!ARTEFACTS.has(rolled[i].itemId)) continue;
    rolled[i] = skulled
      ? { itemId: Math.random() < 0.5 ? MAGIC_SEED : YEW_SEED, amount: 2 + Math.floor(Math.random() * 5) }
      : { itemId: DRAGON_MED_HELM, amount: 1 };
  }
}

module.exports = function attach(api) {
  if (api.getPluginConfig(CONFIG, false) !== true) return;
  api.onCustomEvent("revenants:rolled", replaceArtefacts);
  api.onCustomEvent("npc-drops:add", ({ player, npc, drops }) => {
    if (!participant(player)) return;
    const name = npc?.getDefinition?.()?.getName?.();
    if (name !== "Vorkath" && !(WILDERNESS_DRAGONS.has(name) && api.core.Wilderness.isInLocation(npc.getLocation()))) return;
    for (const drop of drops) if (BONES.has(drop.itemId)) drop.amount *= 2;
  });
};
