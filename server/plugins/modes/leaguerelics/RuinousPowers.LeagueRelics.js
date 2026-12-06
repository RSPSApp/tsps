/**
 * Ruinous Powers (https://oldschool.runescape.wiki/w/Ruinous_Powers_(relic)), Trailblazer Reloaded's
 * tier 6 relic: the Ruinous powers book (item 28775) swaps the prayer tab between the standard book
 * and the Ruinous Powers book. The client already draws the 24-prayer book from the cache when
 * varbit prayerbook (14826) is 1, and lights each prayer as a bit of prayer_allactive_ruinous
 * (14827); PrayerHandler keeps the prayers (ids 30-53), their levels, drain and exclusions.
 *
 * Here: the book's Change Prayerbook, the stat prayers (Ancient Strength/Sight/Will, Trinitas,
 * Decimate, Annihilate, Vaporise: PrayerHandler.ruinousBoost, read by the combat formulas),
 * Dampen Melee/Ranged/Magic as protection prayers, and Intensify's +50% attack roll in every style.
 * Not here yet: the prayers with an effect of their own (Rejuvenation, Protect Item, Ruinous Grace,
 * Berserker, Purge, Metabolise, Rebuke, Vindication, the four Vows, Wrath) light up and drain, but
 * do nothing; head icons and quick prayers for the book.
 */
const Common = require("./Common.LeagueRelics");

const INTENSIFY_PERCENT = 150;
let effect;
let PrayerHandler;

function active(player) {
  return Common.effectActive(player, effect);
}

function swap({ player }) {
  if (!active(player)) return;
  const open = !PrayerHandler.ruinousBookOpen(player);
  PrayerHandler.setRuinousBook(player, open);
  player.sendMessage(open ? "You switch to the Ruinous Powers prayer book." : "You switch to the standard prayer book.");
}

function intensify(entity, roll) {
  return entity?.isPlayer?.() && PrayerHandler.isActivated(entity, PrayerHandler.INTENSIFY)
    ? Math.floor((roll * INTENSIFY_PERCENT) / 100) : roll;
}

function login({ player }) {
  if (PrayerHandler.ruinousBookOpen(player) && !active(player)) PrayerHandler.setRuinousBook(player, false);
  else PrayerHandler.syncPrayerBook(player);
}

module.exports = function attach(api) {
  effect = Common.data.effects.ruinousPowers;
  PrayerHandler = api.core.PrayerHandler;
  api.persistAttribute(PrayerHandler.RUINOUS_BOOK_ATTRIBUTE, false);
  api.onItemAction("Ruinous powers", { "Change Prayerbook": swap });
  api.onPlayerLogin(login);
  api.registerMeleeAttackAccuracyModifier(intensify);
  api.registerRangedAttackAccuracyModifier(intensify);
  api.registerMagicAttackAccuracyModifier(intensify);
};
