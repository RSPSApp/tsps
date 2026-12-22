/**
 * Rat bone weapons in a fight (Wiki: Rat bone weapons): they hit rats only, refusing anything else
 * with "You can only use this weapon against rats." (captured), and add 10 to the maximum hit
 * against rats. The bone staff's spell carries its +10 itself (Staff.RatBoneWeapons.js); the
 * no-delay hits on Scurrius' rats are the Scurrius plugin's. The mace's swing sounds and the
 * shortbow's shot sound are here; the mace's swing animation is its `attackAnim` in item-gameplay.json.
 */
const Common = require("./Common.RatBoneWeapons");

// Captured (docs/scurrius.md): flail_crush on Pound, Pummel and Block, flail_stab on Spike.
const MACE_SOUND = Object.freeze({ crush: 1323, stab: 1324 });
// Captured: arrowlaunch2 on every shot, in every style.
const SHORTBOW_SOUND = 2693;

function onlyRats(event) {
  const { attacker, target } = event;
  if (!attacker?.isPlayer?.() || !Common.wieldsRatBone(attacker.getAsPlayer())) return;
  if (Common.isRat(target)) return;
  event.allow = false;
  event.message = Common.ONLY_RATS_MESSAGE;
}

/** Melee and ranged maximum hit: +10 with a rat bone weapon against a rat. */
function ratbane(entity, value) {
  if (!entity?.isPlayer?.() || !Common.wieldsRatBone(entity.getAsPlayer())) return value;
  return Common.isRat(Common.api.core.hitTargetOf(entity)) ? value + Common.RAT_MAX_HIT_BONUS : value;
}

function attach(api) {
  api.onCanAttack(onlyRats);
  api.registerMeleeHitModifier(ratbane);
  api.registerRangedHitModifier(ratbane);
  const { ItemIdentifiers, Sound } = api.core;
  api.registerWeaponProfile({
    itemIds: [ItemIdentifiers.BONE_MACE],
    attackSoundByType: { crush: new Sound(MACE_SOUND.crush, 1, 0, 0), stab: new Sound(MACE_SOUND.stab, 1, 0, 0) },
  });
  api.registerWeaponProfile({ itemIds: [ItemIdentifiers.BONE_SHORTBOW], fireSound: new Sound(SHORTBOW_SOUND, 1, 0, 0) });
}

module.exports = { attach, _test: { onlyRats, ratbane } };
