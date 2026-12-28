"use strict";

/**
 * The passive sigils of Deadman: Annihilation (docs/deadman-sigils.md, Wiki: each Sigil of ... page, its Annihilation row).
 * An attuned sigil held in the inventory or bank is active (Common.attunedSigils). Damage: Consistency +1 on a landed hit,
 * Aggression +10%, Rampage +7% a count (6 idle seconds = 10 game ticks) (not with Aggression), Restoration, Resistance 25% / Titanium 60% less from monsters
 * (the better one only), Pious Protection. Accuracy: Deft Strikes +30% and Meticulousness +75% against monsters, Adroit, Rampage.
 * Speed: Swashbuckler, Gunslinger and Arcane Swiftness take 1 tick off a base attack speed above 4.
 * Reductions and prayers are read as the hit lands; Restoration heals what a single-target attack really took.
 */
const { attunedSigils } = require("./Common.Sigils");
const { targetNpc } = require("../../combat/effects/GearChecks.EquipmentEffects");

const RAMPAGE_MAX = 2;
const RAMPAGE_STEP = 0.07;
const RAMPAGE_IDLE_TICKS = 10; // 6 seconds
const FROM_NPC = { "Sigil of Resistance": 0.75, "Sigil of Titanium": 0.4 };
const MONSTER_ACCURACY = { "Sigil of Deft Strikes": 1.3, "Sigil of Meticulousness": 1.75 };
const SPEED = { MELEE: "Sigil of the Swashbuckler", RANGED: "Sigil of the Gunslinger", MAGIC: "Sigil of Arcane Swiftness" };
/** Weapons the Gunslinger excludes (Wiki, the Annihilation skull shop row). */
const NO_GUNSLINGER = /crystal bow|faerdhinen|morrigan's (throwing axe|thrownaxe)/i;
const rampage = new WeakMap();
const held = new WeakMap(); // ponytail: one inventory and bank scan a tick; a sigil moved mid-tick counts from the next
const swings = new WeakMap(); // the attacker's targets this tick

module.exports = function attach(api) {
  const core = api.core;
  const { CombatType, PrayerHandler } = core;
  const protectionFor = { [CombatType.MELEE]: PrayerHandler.PROTECT_FROM_MELEE, [CombatType.RANGED]: PrayerHandler.PROTECT_FROM_MISSILES, [CombatType.MAGIC]: PrayerHandler.PROTECT_FROM_MAGIC };
  const has = (entity) => {
    if (!entity?.isPlayer?.()) return new Set();
    const player = entity.getAsPlayer?.() ?? entity;
    const cycle = core.World.getProcessCycle();
    let entry = held.get(player);
    if (entry?.cycle !== cycle) {
      entry = { cycle, names: new Set(attunedSigils(player, core).map((sigil) => sigil.name)) };
      held.set(player, entry);
    }
    return entry.names;
  };
  const swingOf = (attacker, target) => {
    const cycle = core.World.getProcessCycle();
    let swing = swings.get(attacker);
    if (swing?.cycle !== cycle) swings.set(attacker, swing = { cycle, targets: new Set() });
    swing.targets.add(target);
    return swing;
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
    if (state?.at === now) return; // one attack, however many targets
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
    // Rampage and Aggression don't stack: the larger bonus applies.
    const bonus = Math.max(mine.has("Sigil of Rampage") ? RAMPAGE_STEP * count(event.attacker) : 0, mine.has("Sigil of Aggression") ? 0.1 : 0);
    if (bonus) amount = Math.floor(amount * (1 + bonus) + 1e-9);
    if (amount !== before) damage.setDamage(amount);
    if (!event.attacker?.isPlayer?.()) return;
    const swing = swingOf(event.attacker, event.target);
    if (mine.has("Sigil of Restoration") && event.accurate && !event.attacker.isSpecialActivated?.()) {
      const player = event.attacker.getAsPlayer?.() ?? event.attacker;
      damage.onApplied((taken) => {
        if (taken > 0 && swing.targets.size === 1) player.heal(Math.ceil(taken * 0.1));
      });
    }
  });

  api.registerIncomingDamageModifier((entity, damage, context = {}) => {
    const theirs = has(entity);
    if (theirs.size === 0) return;
    if (!(damage.getDamage() > 0)) return;
    // multiplyDamage takes the share off the roll, then caps to the health left again (not off the capped amount).
    if (context.attacker?.isNpc?.()) {
      const keep = Math.min(...[...theirs].map((name) => FROM_NPC[name]).filter(Boolean), 1);
      if (keep < 1) damage.multiplyDamage(keep);
    }
    if (!theirs.has("Sigil of Pious Protection")) return;
    const type = context.protectionType ?? context.type;
    if (!(type in protectionFor)) return;
    const player = entity.getAsPlayer?.() ?? entity;
    if (PrayerHandler.isActivated(player, protectionFor[type])) damage.multiplyDamage(0.65);
    else if (PrayerHandler.PROTECTION_PRAYERS.some((id) => PrayerHandler.isActivated(player, id))) {
      const cap = damage.getUncappedDamage() > damage.getDamage() ? damage.getDamage() : undefined;
      damage.setDamage(Math.ceil(damage.getUncappedDamage() * 1.05));
      if (cap !== undefined) damage.capTo(cap);
    }
  }, { reducesRoll: true });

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

  const speed = (event) => {
    const name = SPEED[core.CombatType[event.combatType]];
    if (!name || !has(event.attacker).has(name)) return;
    let base = event.speed;
    if (event.combatType === CombatType.RANGED) {
      const player = event.attacker.getAsPlayer?.() ?? event.attacker;
      const weapon = player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT];
      if (weapon?.getId() > 0 && NO_GUNSLINGER.test(weapon.getDefinition().getName())) return;
      if (core.FightType.resolve(player.getFightType())?.isRapid()) base += 1; // rapid is already off the speed here
    }
    if (base > 4) event.speed--;
  };
  // Registered once every plugin has loaded, so it runs after weapons set their own speed (Twinflame staff).
  api.onServerStartup(() => api.onAttackSpeed(speed));

};
