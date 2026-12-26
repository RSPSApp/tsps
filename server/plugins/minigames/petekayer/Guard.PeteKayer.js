/** An opponent who prays against the weapon he sees, a little after it is drawn, and the special energy to catch him with. */
const Common = require("./Common.PeteKayer");

const FULL_ENERGY = 100;
const WEAPON_SLOT = 3;

const weaponOf = (player) => player.getEquipment().getItems()[WEAPON_SLOT]?.getId() ?? -1;

/** The style a weapon is feared for: its special's own damage where that is another, as the Voidwaker's magic is. */
function threat(player) {
  const { CombatFactory, CombatSpecial, CombatType } = Common.core;
  const own = CombatSpecial.getForWeaponId(weaponOf(player))?.getTraits()?.damageType;
  return own ? CombatType[own.toUpperCase()] : CombatFactory.getMethod(player).type();
}

/** A new opponent has seen what the player holds already. */
function start(session, style = threat(session.player)) {
  Object.assign(session, { shown: null, shownFor: 0, prayed: style });
}

/**
 * What the opponents have seen by now (`session.prayed`). This runs before the tick's clicks, so with a `reaction` of 1
 * a weapon is only unseen in the very tick it is drawn, and with 2 also in the next. `style`: what he takes from it.
 */
function watch(session, reaction, style = threat(session.player)) {
  session.shownFor = style === session.shown ? session.shownFor + 1 : 1;
  session.shown = style;
  if (session.shownFor >= reaction) session.prayed = style;
}

/** `foe`: { npc, prayer }. Protects him from the style `against`, or from none (null). */
function pray(foe, against) {
  const { PrayerHandler } = Common.core;
  if (foe.prayer === against) return;
  foe.prayer = against;
  PrayerHandler.deactivatePrayers(foe.npc);
  if (against !== null) PrayerHandler.activatePrayerPrayerId(foe.npc, PrayerHandler.getProtectingPrayer(against));
}

/** Ours: special energy costs nothing in a challenge that is about specials. */
function fillEnergy(player) {
  if (player.getSpecialPercentage() >= FULL_ENERGY) return;
  player.setSpecialPercentage(FULL_ENERGY);
  Common.core.CombatSpecial.updateBar(player);
}

module.exports = { weaponOf, threat, start, watch, pray, fillEnergy };
