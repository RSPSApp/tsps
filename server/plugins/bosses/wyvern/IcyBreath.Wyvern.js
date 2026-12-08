/**
 * The wyverns' icy breath, shared by the skeletal (SkeletalWyvern.plugin.js) and Fossil Island
 * (FossilWyverns.plugin.js) wyverns. Wiki Dragonfire: Protect from Magic without a shield cuts the
 * breath to 20, an elemental, mind or dragonfire shield, a dragonfire ward or an ancient wyvern shield
 * to 10; an anti-dragon shield and antifire do nothing. The breath can freeze for 6.6 seconds and only
 * the ancient wyvern shield prevents it (Wiki Ancient_wyvern_shield; Fossil_Island_Wyverns/Strategies:
 * with another shield "you will occasionally become frozen"). Each wyvern's unprotected maximum is its
 * own Wiki infobox value.
 */
const PROTECTED_MAX = Object.freeze({ prayer: 20, shield: 10 });
const FREEZE_TICKS = 11; // 6.6 seconds
/** With a shield or Protect from Magic, the same 1 in 7 as the dragons' special breaths. */
const FREEZE_DENOMINATOR_PROTECTED = 7;
/** The breath's impact graphic (cache wyvern_skeleton_impact_breath). */
const IMPACT_SPOTANIM = 502;

/** Shields that cut the breath to 10 (Wiki). The anti-dragon shield is not among them. */
const BREATH_SHIELDS = new Set([
  "Elemental shield", "Mind shield", "Dragonfire shield", "Dragonfire ward", "Ancient wyvern shield",
]);
const FREEZE_IMMUNE_SHIELD = "Ancient wyvern shield";
const SHIELD_SLOT = 5;

/** The breath's maximum for a wyvern whose unprotected maximum is `unprotected`. */
function breathMax(unprotected, { shield, prayer }) {
  if (shield) return Math.min(unprotected, PROTECTED_MAX.shield);
  if (prayer) return Math.min(unprotected, PROTECTED_MAX.prayer);
  return unprotected;
}

function shieldName(player) {
  const item = player.getEquipment().get(SHIELD_SLOT);
  const def = item && item.getId() > 0 ? item.getDefinition() : null;
  return def && !def.isNoted() ? def.getName() : "";
}

/**
 * The breath's hit from `character` on `target`, landing after `delay` ticks: its own damage table
 * (no accuracy roll, no generic prayer stage) and whether it freezes. `method` is the attacker's
 * combat method, whose handleAfterHitEffects calls landBreath.
 */
function breathHit(api, method, character, target, delay, unprotected) {
  const { PendingHit, Misc } = api.core;
  const hit = new PendingHit(character, target, method, { delay, rollAccuracy: false });
  hit.markProtectionBypassed();
  hit.wyvernBreath = true;
  if (!target.isPlayer()) {
    hit.setTotalDamage(Misc.randomInclusive(0, unprotected));
    return hit;
  }
  const player = target.getAsPlayer();
  const PrayerHandler = api.getPrayerHandler();
  const name = shieldName(player);
  const shield = BREATH_SHIELDS.has(name);
  const prayer = PrayerHandler.isActivated(player, PrayerHandler.PROTECT_FROM_MAGIC);
  hit.setTotalDamage(Misc.randomInclusive(0, breathMax(unprotected, { shield, prayer })));
  if (name !== FREEZE_IMMUNE_SHIELD) {
    hit.wyvernFreeze = shield || prayer ? Misc.randomInclusive(0, FREEZE_DENOMINATOR_PROTECTED - 1) === 0 : true;
  }
  return hit;
}

/** The breath's impact graphic and freeze land with the hit, not when the breath launches. */
function landBreath(api, hit) {
  if (!hit || !hit.wyvernBreath) return;
  const target = hit.getTarget();
  if (!target) return;
  target.performGraphic(new api.core.Graphic(IMPACT_SPOTANIM));
  if (hit.wyvernFreeze && target.isPlayer()) {
    api.getCombatFactory().freezeTicks(target.getAsPlayer(), FREEZE_TICKS, undefined, null, "icy-breath");
  }
}

module.exports = {
  breathMax, breathHit, landBreath, shieldName,
  BREATH_SHIELDS, FREEZE_IMMUNE_SHIELD, FREEZE_TICKS, FREEZE_DENOMINATOR_PROTECTED, PROTECTED_MAX,
};
