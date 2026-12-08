"use strict";

/**
 * The level 84 moss giants of the Iorwerth Dungeon (Prifddinas).
 *
 * Wiki (Moss Giant (Iorwerth Dungeon)): attack style "Melee, Magic", max hit 14, attack speed 6;
 * "they also use a magic attack" and "they only use their magic attack within melee range", which is
 * why safespotting them is recommended. The dump's attack_type ["melee", "magic"] resolves to a single
 * melee style (NpcDefinitionLoader.resolveAttackType), so without this method the magic attack never
 * happened at all.
 *
 * Ours:
 * - the giant reaches, pursues and hunts as a melee monster: away from melee reach it walks in and
 *   never casts;
 * - in melee reach each attack is a swing (the dump/capture's giant_update_moss_attack, 4658) or a
 *   cast at even odds. The Wiki gives no split, so the odds are ours;
 * - the cast plays giant_basic_spell (7173), the giant rig's only spell sequence, which live captures
 *   show Bryophyta (also a moss giant) casting with. No capture of this giant casting is available, so
 *   the cast has no projectile or spotanim of its own: the Wiki names none;
 * - the cast rolls magic accuracy (the Wiki's Magic 1, magic attack +0) and the same max hit of 14, and
 *   lands with the engine's NPC magic delay (Protect from Magic blocks it).
 */
const IORWERTH_MOSS_GIANT_IDS = [8736]; // prif_mossgiant
const CAST_ANIMATION = 7173; // giant_basic_spell

let core;
let MethodClass = null;
/** One method per giant, so the attack it picked survives between the engine's lookups. */
const methods = new WeakMap();

/** Ours: the Wiki documents both attacks in melee reach but not how often each is used. */
function picksMagic() {
  return core.Misc.randomInclusive(0, 1) === 0;
}

function methodClass() {
  if (MethodClass) return MethodClass;
  const { Animation, CombatMethod, CombatType, MagicCombatMethod, PendingHit } = core;
  MethodClass = class IorwerthMossGiantCombatMethod extends CombatMethod {
    constructor(npc) {
      super();
      const existing = npc ? methods.get(npc) : null;
      // The provider builds one per lookup; returning the giant's own keeps its picked attack.
      if (existing) return existing;
      if (npc) methods.set(npc, this);
      this.npc = npc ?? null;
      this.magic = false;
    }

    melee(npc) {
      return (npc ?? this.npc).getCombatMethod();
    }

    /** Melee until an attack in reach picks the cast, so pursuit and reach stay a melee monster's. */
    type() {
      return this.magic ? CombatType.MAGIC : CombatType.MELEE;
    }

    attackDistance(npc) {
      const giant = npc ?? this.npc;
      return this.melee(giant).attackDistance(giant);
    }

    attackSpeed(npc) {
      const giant = npc ?? this.npc;
      return this.melee(giant).attackSpeed(giant);
    }

    canAttack(npc, target) {
      return this.melee(npc).canAttack(npc, target);
    }

    /** Combat only starts an attack in melee reach, so the cast is only ever made from there. */
    start(npc, target) {
      this.magic = picksMagic();
      if (!this.magic) {
        this.melee(npc).start(npc, target);
        return;
      }
      npc.performAnimation(new Animation(CAST_ANIMATION));
    }

    hits(npc, target) {
      if (!this.magic) return this.melee(npc).hits(npc, target);
      return [new PendingHit(npc, target, this, MagicCombatMethod.hitDelay(npc, target))];
    }

    finished(npc, target) {
      const magic = this.magic;
      this.magic = false;
      if (!magic) this.melee(npc).finished?.(npc, target);
    }
  };
  return MethodClass;
}

function attach(api) {
  core = api.core;
  api.registerNpcCombatMethodProvider(IORWERTH_MOSS_GIANT_IDS, methodClass(), { singleton: false });
}

module.exports = {
  name: "IorwerthMossGiants",
  description: "The Iorwerth Dungeon moss giants swing or cast in melee reach, and only walk in from further away.",
  members: true,
  register: attach,
  _test: { IORWERTH_MOSS_GIANT_IDS, CAST_ANIMATION, methodClass, methods, picksMagic },
};
