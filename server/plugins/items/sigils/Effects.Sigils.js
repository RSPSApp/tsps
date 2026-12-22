"use strict";

/**
 * The passive sigils of Deadman: Annihilation (docs/deadman-sigils.md, Wiki: each Sigil of ... page, its Annihilation row).
 * An attuned sigil held in the inventory or bank is active (Common.attunedSigils). Damage: Consistency +1 on a landed hit,
 * Aggression +10%, Rampage +7% a count (6 idle seconds = 10 game ticks) (not with Aggression), Restoration, Resistance 25% / Titanium 60% less from monsters
 * (the better one only), Pious Protection. Accuracy: Deft Strikes +30% and Meticulousness +75% against monsters, Adroit, Rampage.
 * Speed: Swashbuckler, Gunslinger and Arcane Swiftness take 1 tick off an attack speed above 4.
 */
const { attunedSigils } = require("./Common.Sigils");
const { targetNpc } = require("../../combat/effects/GearChecks.EquipmentEffects");

const RAMPAGE_MAX = 2;
const RAMPAGE_STEP = 0.07;
const RAMPAGE_IDLE_TICKS = 10; // 6 seconds
const FROM_NPC = { "Sigil of Resistance": 0.75, "Sigil of Titanium": 0.4 };
const MONSTER_ACCURACY = { "Sigil of Deft Strikes": 1.3, "Sigil of Meticulousness": 1.75 };
const SPEED = { MELEE: "Sigil of the Swashbuckler", RANGED: "Sigil of the Gunslinger", MAGIC: "Sigil of Arcane Swiftness" };
const rampage = new WeakMap();

module.exports = function attach(api) {
  const core = api.core;
  const { CombatType, PrayerHandler } = core;
  const protectionFor = { [CombatType.MELEE]: PrayerHandler.PROTECT_FROM_MELEE, [CombatType.RANGED]: PrayerHandler.PROTECT_FROM_MISSILES, [CombatType.MAGIC]: PrayerHandler.PROTECT_FROM_MAGIC };
  const has = (entity) => {
    if (!entity?.isPlayer?.()) return new Set();
    return new Set(attunedSigils(entity.getAsPlayer?.() ?? entity, core).map((entry) => entry.name));
  };
  const count = (player, now = core.World.getProcessCycle()) => {
    const state = rampage.get(player);
    return state && now - state.at <= RAMPAGE_IDLE_TICKS ? state.count : 0;
  };

  api.onCombatHitPrepare((event) => {
    const player = event.attacker;
    if (!has(player).has("Sigil of Rampage")) return;
    const state = rampage.get(player);
    const now = core.World.getProcessCycle();
    const live = state && now - state.at <= RAMPAGE_IDLE_TICKS;
    const next = live && state.type !== event.combatType ? Math.min(RAMPAGE_MAX, state.count + 1) : 0;
    rampage.set(player, { type: event.combatType, count: next, at: now });
  });

  api.onCombatHitDamage((event) => {
    const damage = event.damage;
    const before = damage.getDamage();
    let amount = before;
    const mine = has(event.attacker);
    if (mine.has("Sigil of Consistency") && amount > 0) amount += 1;
    if (mine.has("Sigil of Rampage")) amount = Math.floor(amount * (1 + RAMPAGE_STEP * count(event.attacker)));
    else if (mine.has("Sigil of Aggression")) amount = Math.floor(amount * 1.1);
    const theirs = has(event.target);
    if (event.attacker?.isNpc?.()) {
      const keep = Math.min(...[...theirs].map((name) => FROM_NPC[name]).filter(Boolean), 1);
      amount = Math.floor(amount * keep);
    }
    if (theirs.has("Sigil of Pious Protection") && amount > 0 && event.combatType in protectionFor) {
      const player = event.target.getAsPlayer?.() ?? event.target;
      if (PrayerHandler.isActivated(player, protectionFor[event.combatType])) amount = Math.floor(amount * 0.65);
      else if (PrayerHandler.PROTECTION_PRAYERS.some((id) => PrayerHandler.isActivated(player, id))) amount = Math.ceil(amount * 1.05);
    }
    if (amount !== before) damage.setDamage(amount);
    // ponytail: multi-target hits aren't told apart from single ones, so Restoration also heals on them.
    if (mine.has("Sigil of Restoration") && event.accurate && amount > 0 && !event.attacker.isSpecialActivated?.()) {
      const player = event.attacker.getAsPlayer?.() ?? event.attacker;
      player.heal(Math.ceil(Math.min(amount, event.target.getHitpoints?.() ?? amount) * 0.1));
    }
  });

  const accuracy = (entity, roll) => {
    const mine = has(entity);
    if (mine.size === 0) return roll;
    let scale = 1;
    if (mine.has("Sigil of Rampage")) scale += RAMPAGE_STEP * count(entity);
    if (mine.has("Sigil of the Adroit")) {
      const player = entity.getAsPlayer?.() ?? entity;
      const hp = player.getHitpoints();
      const missing = Math.max(0, player.getSkillManager().getMaxLevel(core.Skill.HITPOINTS) - hp);
      scale += missing * (hp <= 20 ? 0.02 : 0.01);
    }
    if (targetNpc(entity)) for (const name of mine) if (MONSTER_ACCURACY[name]) scale *= MONSTER_ACCURACY[name];
    return Math.floor(roll * scale);
  };
  api.registerMeleeAttackAccuracyModifier(accuracy);
  api.registerRangedAttackAccuracyModifier(accuracy);
  api.registerMagicAttackAccuracyModifier(accuracy);

  api.onAttackSpeed((event) => {
    const name = SPEED[core.CombatType[event.combatType]];
    if (name && event.speed > 4 && has(event.attacker).has(name)) event.speed--;
  });
};
