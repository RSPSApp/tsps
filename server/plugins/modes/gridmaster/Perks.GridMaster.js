/**
 * The perks with no league relic of the same name (the rest: modes/leaguerelics), each as its Wiki
 * page puts it; numbers in data `perks`:
 *  - Bottomless Brew: a drunk potion keeps its dose, but not a beverage (registerDrink) or one on the Wiki's exception list
 *  - Exposure: a special attack's hit has a chance to deal more damage
 *  - Minimum Potential: a melee, ranged or magic hit that lands deals at least 5
 *  - Rune Saviour: spells need no runes; powered staves and tomes keep their charges
 *  - Spiky Aura: a share of the damage taken is reflected, besides any other recoil
 * Guardian (the Guardian horn, custom item 50001) is modes/leaguerelics/Guardian.LeagueRelics.js.
 */
const Common = require("./Common.GridMaster");
const Grid = require("./Grid.GridMaster");

const { perks } = Common.DATA;

function has(player, key) {
  return Common.isPlaying(player) && Grid.claimedRewards(player).some((reward) => reward.relic && Grid.relicKey(reward.name) === key);
}

/** `potions:dose`: asked before a dose is taken from the potion. */
function keepDose(dose) {
  if (dose.beverage || !has(dose.player, "bottomless-brew") || perks.bottomlessBrew.consumed.some((name) => dose.name.toLowerCase().startsWith(name))) return;
  dose.keep = true;
  dose.keptLine = Common.message("potionKept");
}

/** `combat:hit-rolled`: the damage roll, before defences. A miss is zeroed after this. */
function rolled(event) {
  const { attacker } = event;
  if (!attacker?.isPlayer?.() || !(event.maximum > 0)) return;
  const { exposure, minimumPotential } = perks;
  if (attacker.isSpecialActivated() && has(attacker, "exposure") && Math.random() < exposure.chance) {
    event.damage = Math.floor(event.damage * exposure.damageMultiplier);
  }
  if (event.damage < minimumPotential.damage && has(attacker, "minimum-potential")) event.damage = minimumPotential.damage;
}

function noRunes(event) {
  if (!has(event.player, "rune-saviour")) return;
  const name = Common.core.ItemDefinition.forId(event.runeId)?.getName?.() ?? "";
  if (/rune$/i.test(name)) event.bypass = true;
}

/** `combat:consume-charge` from a powered staff (`magic`), and `magic:tome-charge`. */
function keepCharge(request) {
  if (request.magic && has(request.player, "rune-saviour")) request.skip = true;
}

function reflect({ attacker, target, hit }) {
  if (!target?.isPlayer?.() || !attacker || attacker === target || !has(target, "spiky-aura")) return;
  const { HitDamage, HitMask, CombatFactory } = Common.core;
  // ponytail: "at least 25%" rounded up; live's rounding is unrecorded.
  const damage = Math.ceil(Number(hit?.getTotalDamage?.() ?? 0) * perks.spikyAura.share);
  if (damage <= 0 || !CombatFactory.canReceiveRecoil(attacker)) return;
  attacker.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, HitMask.RED).markReflected().setSource(target)]);
}

module.exports = function attach(api) {
  api.onCustomEvent("potions:dose", keepDose);
  api.onCustomEvent("combat:hit-rolled", rolled);
  api.onSpellRuneBypass(noRunes);
  api.onCustomEvent("combat:consume-charge", keepCharge);
  api.onCustomEvent("magic:tome-charge", keepCharge);
  api.onCombatHitResolved(reflect);
};

Object.assign(module.exports, { keepDose, rolled, noRunes, keepCharge, reflect });
