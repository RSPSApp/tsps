/**
 * Skeletal wyverns (Asgarnian Ice Dungeon), https://oldschool.runescape.wiki/w/Skeletal_Wyvern:
 * a bite / tail swipe at melee distance (max 13, Protect from Melee), the iceball (ranged, max 13,
 * 6 tiles, Protect from Missiles) and the icy breath (5 tiles, max 50). The breath ignores
 * Protect from Melee, is cut to 20 by Protect from Magic and to 10 by an elemental, mind or dragonfire
 * shield (an anti-dragon shield and antifire do nothing), and can freeze for 6.6 seconds, which stops
 * the player attacking too (the shared rules in wyvern/IcyBreath.Wyvern.js). Animations and graphics are the cache's WYVERN_SKELETON_*
 * sequences and spotanims. The wiki gives no rule for choosing between attacks; see docs/skeletal-wyvern.md.
 */
const IcyBreath = require("./wyvern/IcyBreath.Wyvern");

const ICE_BREATH_UNPROTECTED_MAX = 50;
const BASIC_MAX_HIT = 13;
const ICEBALL_DISTANCE = 6;
const BREATH_DISTANCE = 5;

const Attack = { MELEE: 0, ICEBALL: 1, BREATH: 2 };

const SEQ = { bite: 2985, tailSwipe: 2986, breath: 2988, iceball: 2989 };
const SPOTANIM = { iceballLaunch: 499, iceballTravel: 500, breathTravel: 501 };

function iceBreathMax(protection) {
  return IcyBreath.breathMax(ICE_BREATH_UNPROTECTED_MAX, protection);
}

/**
 * Which attack comes next. `canMelee` is whether the wyvern could bite right now (an open shared edge, as for
 * any one-tile melee), `distance` the gap from its footprint: biting needs `canMelee`, the breath 5 tiles.
 */
function chooseAttack(canMelee, distance, roll) {
  if (canMelee) {
    if (roll < 0.5) return Attack.MELEE;
    return roll < 0.75 ? Attack.ICEBALL : Attack.BREATH;
  }
  if (distance > BREATH_DISTANCE) return Attack.ICEBALL;
  return roll < 0.5 ? Attack.ICEBALL : Attack.BREATH;
}

function combatClass(api) {
  const { Animation, Graphic, CombatMethod, CombatType, PendingHit, Projectile, CombatRange } = api.core;
  // The bite and tail swipe alternate per wyvern; a method is built fresh each cycle, so the count lives here.
  const swings = new WeakMap();
  const CombatFactory = api.getCombatFactory();

  class SkeletalWyvernCombatMethod extends CombatMethod {
    constructor() {
      super();
      // Not melee: the reach check runs before start(), and a stale melee type with a 6 tile range
      // skips the adjacency check. start() picks the real attack from the distance at that moment.
      this.attack = Attack.ICEBALL;
    }

    start(character, target) {
      const canMelee = CombatRange.canReach(character, CombatFactory.MELEE_COMBAT, target);
      const distance = CombatRange.footprintDistance(character.getLocation(), character.getSize(), target.getLocation());
      this.attack = chooseAttack(canMelee, distance, Math.random());
      if (this.attack === Attack.MELEE) {
        const swing = swings.get(character) ?? 0;
        swings.set(character, swing + 1);
        character.performAnimation(new Animation(swing % 2 === 0 ? SEQ.bite : SEQ.tailSwipe));
        return;
      }
      const iceball = this.attack === Attack.ICEBALL;
      character.performAnimation(new Animation(iceball ? SEQ.iceball : SEQ.breath));
      if (iceball) character.performGraphic(new Graphic(SPOTANIM.iceballLaunch));
      Projectile.createProjectile(
        character, target, iceball ? SPOTANIM.iceballTravel : SPOTANIM.breathTravel,
        40, Projectile.arrivalCycles(character, target), 43, 31,
      ).sendProjectile();
    }

    attackDistance() {
      return ICEBALL_DISTANCE;
    }

    type() {
      return this.attack === Attack.MELEE ? CombatType.MELEE : this.attack === Attack.ICEBALL ? CombatType.RANGED : CombatType.MAGIC;
    }

    hits(character, target) {
      if (this.attack === Attack.MELEE) return [new PendingHit(character, target, this, 1)];
      const delay = Projectile.arrivalTicks(character, target);
      if (this.attack === Attack.ICEBALL) return [new PendingHit(character, target, this, delay)];

      return [IcyBreath.breathHit(api, this, character, target, delay, ICE_BREATH_UNPROTECTED_MAX, { impactOnLanding: true })];
    }

    handleAfterHitEffects(hit) {
      IcyBreath.landBreath(api, hit);
    }

    // Choosing in start() leaves nothing to carry from one attack to the next.
    finished() {}
  }

  return SkeletalWyvernCombatMethod;
}

module.exports = {
  name: "SkeletalWyvern",
  description: "Skeletal wyverns: bite and tail swipe, the iceball and the icy breath with its freeze.",
  members: true,
  register(api) {
    const { NpcIdentifiers } = api.core;
    IcyBreath.register(api);
    api.registerNpcCombatMethodProvider(
      [NpcIdentifiers.SKELETAL_WYVERN, NpcIdentifiers.SKELETAL_WYVERN_2, NpcIdentifiers.SKELETAL_WYVERN_3, NpcIdentifiers.SKELETAL_WYVERN_4],
      combatClass(api),
      { singleton: false },
    );
  },
  _test: { iceBreathMax, chooseAttack, Attack, BREATH_SHIELDS: IcyBreath.BREATH_SHIELDS, BASIC_MAX_HIT },
};
