/**
 * The Fossil Island wyverns of the Wyvern Cave: Spitting, Taloned, Long-tailed and Ancient
 * (https://oldschool.runescape.wiki/w/Spitting_Wyvern, /Taloned_Wyvern, /Long-tailed_Wyvern,
 * /Ancient_Wyvern, /Fossil_Island_Wyverns/Strategies). Each has a slash melee attack at melee
 * distance, a ranged attack and the icy breath (shared with the skeletal wyverns in
 * wyvern/IcyBreath.Wyvern.js: Protect from Magic 20, a shield 10, a 6.6 second freeze that only the
 * ancient wyvern shield prevents).
 *
 * - Spitting: melee 9, a ranged attack (max 8, Protect from Missiles works), breath "50+" (taken as 50).
 *   Ranged only from a distance, melee only when the target is in melee range.
 * - Taloned: melee 12, typeless ranged 10 from any distance (less likely in melee range), breath 55.
 * - Long-tailed: melee 13, typeless ranged 10 only out of melee distance, breath not listed (taken as 50).
 * - Ancient: melee 16, typeless ranged 10 from any distance, breath 44.
 *
 * The typeless ranged attack rolls accuracy (it can miss) and ignores protection prayers. Sequences are
 * the cache's fossil_npc_wyvern_flight_* and the breath projectile is wyvern_skeleton_travel_breath_ancient;
 * the attack choice odds and which sequence goes with which attack are not documented, see
 * docs/fossil-wyverns.md.
 */
const IcyBreath = require("./wyvern/IcyBreath.Wyvern");

const Attack = { MELEE: 0, RANGED: 1, BREATH: 2 };

const SEQ = { claw: 7651, spit: 7653, tail: 7654, fire: 7657, bite: 7658 };
/** The only Fossil Island wyvern projectile in the cache (wyvern_skeleton_travel_breath_ancient). */
const PROJECTILE = 1392;
/** The combat methods' ordinary ranged reach; the Wiki gives no distance for these wyverns. */
const ATTACK_DISTANCE = 6;

/**
 * Per wyvern (Wiki infobox max hits). `typeless` marks the prayer-ignoring ranged attack;
 * `rangedInMelee` whether that attack is still used with the target in melee range.
 */
const WYVERNS = Object.freeze({
  spitting: { melee: 9, ranged: 8, breath: 50, typeless: false, rangedInMelee: false, meleeSeqs: [SEQ.bite], rangedSeq: SEQ.spit },
  taloned: { melee: 12, ranged: 10, breath: 55, typeless: true, rangedInMelee: true, meleeSeqs: [SEQ.claw], rangedSeq: SEQ.fire },
  longTailed: { melee: 13, ranged: 10, breath: 50, typeless: true, rangedInMelee: false, meleeSeqs: [SEQ.tail], rangedSeq: SEQ.fire },
  ancient: { melee: 16, ranged: 10, breath: 44, typeless: true, rangedInMelee: true, meleeSeqs: [SEQ.claw, SEQ.tail, SEQ.bite], rangedSeq: SEQ.fire },
});

/**
 * Which attack comes next. `canMelee` is whether the wyvern could hit in melee right now. In melee range
 * a wyvern that keeps its ranged attack there uses it a quarter of the time (Taloned: "less likely");
 * the others melee or breathe. Out of melee range the ranged attack and the breath share the turns.
 */
function chooseAttack(wyvern, canMelee, roll) {
  if (canMelee) {
    if (roll < (wyvern.rangedInMelee ? 0.5 : 0.75)) return Attack.MELEE;
    if (wyvern.rangedInMelee && roll < 0.75) return Attack.RANGED;
    return Attack.BREATH;
  }
  return roll < 0.5 ? Attack.RANGED : Attack.BREATH;
}

function wyvernFor(api, npcId) {
  const { NpcIdentifiers } = api.core;
  switch (npcId) {
    case NpcIdentifiers.SPITTING_WYVERN: return WYVERNS.spitting;
    case NpcIdentifiers.TALONED_WYVERN: return WYVERNS.taloned;
    case NpcIdentifiers.LONG_TAILED_WYVERN: return WYVERNS.longTailed;
    case NpcIdentifiers.ANCIENT_WYVERN: return WYVERNS.ancient;
    default: return WYVERNS.spitting;
  }
}

function combatClass(api) {
  const { Animation, CombatMethod, CombatType, PendingHit, Projectile, CombatRange, Misc } = api.core;
  const CombatFactory = api.getCombatFactory();

  class FossilWyvernCombatMethod extends CombatMethod {
    constructor() {
      super();
      // Not melee: the reach check runs before start(), and a stale melee type with a ranged reach
      // skips the adjacency check. start() picks the real attack from the distance at that moment.
      this.attack = Attack.RANGED;
    }

    start(character, target) {
      const wyvern = wyvernFor(api, character.getId());
      const canMelee = CombatRange.canReach(character, CombatFactory.MELEE_COMBAT, target);
      this.attack = chooseAttack(wyvern, canMelee, Math.random());
      if (this.attack === Attack.MELEE) {
        const seqs = wyvern.meleeSeqs;
        character.performAnimation(new Animation(seqs[Misc.randomInclusive(0, seqs.length - 1)]));
        return;
      }
      character.performAnimation(new Animation(this.attack === Attack.RANGED ? wyvern.rangedSeq : SEQ.fire));
      Projectile.createProjectile(character, target, PROJECTILE, 40, Projectile.arrivalCycles(character, target), 43, 31).sendProjectile();
    }

    attackDistance() {
      return ATTACK_DISTANCE;
    }

    type() {
      return this.attack === Attack.MELEE ? CombatType.MELEE : this.attack === Attack.RANGED ? CombatType.RANGED : CombatType.MAGIC;
    }

    hits(character, target) {
      const wyvern = wyvernFor(api, character.getId());
      if (this.attack === Attack.MELEE) {
        const hit = new PendingHit(character, target, this, 1);
        CombatFactory.applyStyleDamage(hit, wyvern.melee);
        return [hit];
      }
      const delay = Projectile.arrivalTicks(character, target);
      if (this.attack === Attack.RANGED) {
        const hit = new PendingHit(character, target, this, delay);
        CombatFactory.applyStyleDamage(hit, wyvern.ranged, { bypassProtectionPrayer: wyvern.typeless });
        return [hit];
      }
      return [IcyBreath.breathHit(api, this, character, target, delay, wyvern.breath)];
    }

    handleAfterHitEffects(hit) {
      IcyBreath.landBreath(api, hit);
    }

    // Choosing in start() leaves nothing to carry from one attack to the next.
    finished() {}
  }

  return FossilWyvernCombatMethod;
}

module.exports = {
  name: "FossilWyverns",
  description: "Fossil Island wyverns: slash melee, their ranged or typeless ranged attack and the icy breath with its freeze.",
  members: true,
  register(api) {
    const { NpcIdentifiers } = api.core;
    api.registerNpcCombatMethodProvider(
      [NpcIdentifiers.SPITTING_WYVERN, NpcIdentifiers.TALONED_WYVERN, NpcIdentifiers.LONG_TAILED_WYVERN, NpcIdentifiers.ANCIENT_WYVERN],
      combatClass(api),
      { singleton: false },
    );
  },
  _test: { chooseAttack, Attack, WYVERNS },
};
