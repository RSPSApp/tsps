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
 * Also: Rejuvenation (x3 Hitpoints per regen), Protect Item (one more item kept: PlayerDeath),
 * Ruinous Grace (prayer for run energy), Berserker (the Preserve stretch of boost decay: Potions).
 * Purge, Vindication, Umbra's, Glacies' and Cruor's Vows (hits and kills). Not here yet:
 * Metabolise (Food.plugin.js), Rebuke (CombatFactory.rebuked), Fumus' Vow (instant poison in
 * CombatFactory) and Wrath (Retribution.plugin.js, 5x5). Not here: head icons and quick prayers.
 */
const Common = require("./Common.LeagueRelics");

const INTENSIFY_PERCENT = 150;
let effect;
let PrayerHandler;
let api;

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

/** Rejuvenation: three times the Hitpoints a regen heals (Wiki: 3x restore rate for Hitpoints). */
function rejuvenate(regen) {
  if (PrayerHandler.isActivated(regen.player, PrayerHandler.REJUVENATION)) regen.amount *= 3;
}

/**
 * Ruinous Grace: running costs prayer points, not run energy (Wiki). Ours: a point for each
 * 100 energy units (1%) the step would have cost, the remainder kept; the Wiki gives no rate.
 */
const GRACE_UNITS_ATTRIBUTE = "prayer:ruinous-grace-units";
function grace(entity, units) {
  if (!entity?.isPlayer?.() || !PrayerHandler.isActivated(entity, PrayerHandler.RUINOUS_GRACE)) return units;
  const total = (entity.getAttribute(GRACE_UNITS_ATTRIBUTE) ?? 0) + units;
  const points = Math.floor(total / 100);
  entity.setAttribute(GRACE_UNITS_ATTRIBUTE, total % 100);
  if (points > 0) entity.getSkillManager().decreaseCurrentLevel(api.core.Skill.PRAYER, points, 0);
  return 0;
}

const on = (entity, id) => entity?.isPlayer?.() === true && PrayerHandler.isActivated(entity, id) === true;

function drainPrayer(player, points) {
  if (points > 0) player.getSkillManager().decreaseCurrentLevel(api.core.Skill.PRAYER, points, 0);
}

/** Umbra's and Glacies' Vows: 5% of the base level a hit, to 85% of it (Wiki: "up to 15% of their base level"). */
function weaken(target, skill) {
  const levels = target.isPlayer() ? target.getAsPlayer().getSkillManager() : target.getAsNpc();
  const base = levels.getMaxLevel(skill);
  const floor = Math.ceil(base * 0.85);
  const current = levels.getCurrentLevel(skill);
  if (current > floor) levels.setCurrentLevels(skill, Math.max(floor, current - Math.max(1, Math.floor(base * 0.05))));
}

/** What a landed hit does for its attacker's Purge and Vows, and for its target's Vindication. */
function hitResolved({ attacker, target, hit }) {
  const { Skill } = api.core;
  const damage = Number(hit?.getTotalDamage?.() ?? 0);
  if (on(attacker, PrayerHandler.PURGE) && damage > 0) {
    // Wiki: the player's and the opponent's prayer points both drop by 33% of the damage dealt.
    const points = Math.floor(damage * 0.33);
    drainPrayer(attacker.getAsPlayer(), points);
    if (target?.isPlayer?.()) drainPrayer(target.getAsPlayer(), points);
  }
  if (on(attacker, PrayerHandler.UMBRAS_VOW) && damage > 0) weaken(target, Skill.DEFENCE);
  if (on(attacker, PrayerHandler.GLACIES_VOW) && damage > 0 && target?.isNpc?.()) weaken(target, Skill.MAGIC);
  if (on(target, PrayerHandler.VINDICATION)) {
    const skills = target.getAsPlayer().getSkillManager();
    const hitpoints = target.getHitpoints();
    if (hitpoints > 0 && hitpoints < skills.getMaxLevel(Skill.HITPOINTS) * 0.1) {
      skills.increaseCurrentLevel(Skill.HITPOINTS, Math.floor(skills.getMaxLevel(Skill.PRAYER) * 0.25), skills.getMaxLevel(Skill.HITPOINTS));
      skills.setCurrentLevel(Skill.PRAYER, 0, true);
    }
  }
}

/** Cruor's Vow: a kill heals 3 Hitpoints and drains 3 Prayer points. */
function killed({ killer }) {
  if (!on(killer, PrayerHandler.CRUORS_VOW)) return;
  const skills = killer.getAsPlayer().getSkillManager();
  skills.increaseCurrentLevel(api.core.Skill.HITPOINTS, 3, skills.getMaxLevel(api.core.Skill.HITPOINTS));
  drainPrayer(killer.getAsPlayer(), 3);
}

function login({ player }) {
  if (PrayerHandler.ruinousBookOpen(player) && !active(player)) PrayerHandler.setRuinousBook(player, false);
  else PrayerHandler.syncPrayerBook(player);
}

module.exports = function attach(pluginApi) {
  api = pluginApi;
  effect = Common.data.effects.ruinousPowers;
  PrayerHandler = api.core.PrayerHandler;
  api.persistAttribute(PrayerHandler.RUINOUS_BOOK_ATTRIBUTE, false);
  api.onItemAction("Ruinous powers", { "Change Prayerbook": swap });
  api.onPlayerLogin(login);
  api.registerMeleeAttackAccuracyModifier(intensify);
  api.registerRangedAttackAccuracyModifier(intensify);
  api.registerMagicAttackAccuracyModifier(intensify);
  api.onCustomEvent("stats:hitpoints-regen", rejuvenate);
  api.registerRunEnergyDrainModifier(grace);
  api.onCombatHitResolved(hitResolved);
  api.onNpcDeath(killed);
};
