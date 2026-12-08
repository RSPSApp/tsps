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
 * Capture: rsprox 1104 (rev 237, Leagues VI), per the reviewer's reading of it on PR #7511. One giant
 * attacks a player ten times from the next tile, every 6 ticks, while the player switches protection
 * prayers. Every attack, swing or magic, plays giant_update_moss_attack (4658), puts spotanim
 * roving_mossgiant_impact (339, height 92) on the player, sends synth 448 and shows its hitsplat on
 * the attack tick. Hits through Protect from Melee (the magic attack) still make the player block.
 * There is no projectile and no giant_basic_spell (7173). Ordinary moss giants (2090/2091) in the
 * same recording play 4658 without 339. rsprox search, NPC 8736: 1104 (17 matches) and 1144 (2
 * matches); spotanim 339 and synth 448 match only 1104 (10 each), so 1144 has the giant but none of
 * its attacks.
 *
 * Ours:
 * - the giant reaches, pursues and hunts as a melee monster: away from melee reach it walks in and
 *   never uses magic;
 * - in melee reach each attack is melee or magic at even odds. The Wiki gives no split and ten
 *   recorded attacks can't measure one, so the odds are ours;
 * - both look the same, as recorded: 4658, 339 on the player, synth 448, the player's block, and the
 *   hit on the attack tick. Only the hit's type differs: the magic one rolls magic accuracy (the
 *   Wiki's Magic 1, magic attack +0) with the same max hit of 14, and Protect from Magic stops it.
 */
const IORWERTH_MOSS_GIANT_IDS = [8736]; // prif_mossgiant
const IMPACT_GRAPHIC = 339; // roving_mossgiant_impact
const IMPACT_HEIGHT = 92;
const ATTACK_SOUND = 448;

let core;
let MethodClass = null;
/** One method per giant, so the attack type it picked survives between the engine's lookups. */
const methods = new WeakMap();

/** Ours: the Wiki documents both attacks in melee reach but not how often each is used. */
function picksMagic() {
  return core.Misc.randomInclusive(0, 1) === 0;
}

function methodClass() {
  if (MethodClass) return MethodClass;
  const { CombatMethod, CombatType, Graphic, PendingHit } = core;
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

    /** The sound is sent with the attack here, so a later npc-combat-sounds entry doesn't double it. */
    playsOwnAttackSound() {
      return true;
    }

    /** Combat only starts an attack in melee reach, so magic is only ever used from there. */
    start(npc, target) {
      this.magic = picksMagic();
      this.melee(npc).start(npc, target); // giant_update_moss_attack (4658) for both
      target.performGraphic(Graphic.atHeight(IMPACT_GRAPHIC, IMPACT_HEIGHT));
      if (target.isPlayer?.()) target.getAsPlayer().getPacketSender().sendSound(ATTACK_SOUND, 1, 0);
    }

    hits(npc, target) {
      if (!this.magic) return this.melee(npc).hits(npc, target);
      // Lands on the attack tick, as recorded. The engine plays the player's block for a non-melee
      // hit when it lands (CombatFactory.executeHit), so that is this same tick too.
      return [new PendingHit(npc, target, this, 0)];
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
  description: "The Iorwerth Dungeon moss giants use melee or magic in melee reach, and only walk in from further away.",
  members: true,
  register: attach,
  _test: { IORWERTH_MOSS_GIANT_IDS, IMPACT_GRAPHIC, IMPACT_HEIGHT, ATTACK_SOUND, methodClass, methods, picksMagic },
};
