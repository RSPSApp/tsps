/**
 * Wiki: imbued weapons can only attack inside the listed PvP minigames and combat rings. Zuriel's staff (bh),
 * Morrigan's javelin (bh) and throwing axe (bh), Vesta's spear (bh) and Statius's warhammer (bh) too (Wiki: "it can only
 * be used within" the same areas; only the activated ones can be wielded, cache).
 */

function restrictWeapon(api, event) {
  const { core } = api;
  const { attacker, target } = event;
  if (!attacker?.isPlayer?.()) return;
  const weapon = attacker.getAsPlayer().getEquipment().get(core.Equipment.WEAPON_SLOT);
  const { ItemIdentifiers: I } = core;
  if (![I.DARK_BOW_BH_, I.ABYSSAL_DAGGER_BH_, I.ABYSSAL_DAGGER_BH_P_,
    I.ABYSSAL_DAGGER_BH_P_PLUS_, I.ABYSSAL_DAGGER_BH_P_PLUS_PLUS_, I.ZURIELS_STAFF_BH_,
    I.BARRELCHEST_ANCHOR_BH_, I.DRAGON_LONGSWORD_BH_, I.DRAGON_MACE_BH_,
    I.MORRIGANS_JAVELIN_BH_, I.MORRIGANS_THROWING_AXE_BH_, I.VESTAS_SPEAR_BH_,
    I.STATIUSS_WARHAMMER_BH_].includes(weapon?.getId())) return;
  const request = { attacker, target, allowed: false };
  api.emitCustomEvent("bounty-hunter:weapon-area", request);
  if (!request.allowed) {
    event.allow = false;
    event.message = "This weapon can only be used in the permitted PvP minigames and combat rings.";
  }
}

/**
 * Wiki, Morrigan's javelin (bh) and throwing axe (bh): not stackable, "effectively providing unlimited charges". They are
 * their own ammunition, and a throw doesn't use them up.
 */
function keepThrown(core, player) {
  const { ItemIdentifiers: I } = core;
  return [I.MORRIGANS_JAVELIN_BH_, I.MORRIGANS_THROWING_AXE_BH_]
    .includes(player.getEquipment().get(core.Equipment.WEAPON_SLOT)?.getId());
}

module.exports = {
  name: "BountyHunterWeapons",
  description: "Restricts imbued Bounty Hunter weapons, like the dark bow (BH), abyssal daggers (BH), barrelchest anchor (bh), dragon longsword (bh), dragon mace (bh), Zuriel's staff (bh), Morrigan's javelin and throwing axe (bh), Vesta's spear (bh) and Statius's warhammer (bh), to permitted PvP minigames and combat rings. Keeps Morrigan's two from being used up.",
  members: true,
  register(pluginApi) {
    pluginApi.onCanAttack(restrictWeapon.bind(null, pluginApi));
    pluginApi.registerRangedAmmoHandler({ checkAmmo: () => null, decrementAmmo: keepThrown.bind(null, pluginApi.core) });
  },
};
