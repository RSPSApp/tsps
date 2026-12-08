/**
 * The Fossil Island wyverns of the Wyvern Cave: Spitting, Taloned, Long-tailed and Ancient
 * (https://oldschool.runescape.wiki/w/Spitting_Wyvern, /Taloned_Wyvern, /Long-tailed_Wyvern,
 * /Ancient_Wyvern, /Fossil_Island_Wyverns/Strategies). Each has a slash melee attack at melee
 * distance, a ranged attack and the icy breath (shared with the skeletal wyverns in
 * wyvern/IcyBreath.Wyvern.js: Protect from Magic 20, a shield 10, a 6.6 second freeze that stops the
 * player moving and attacking, which only the ancient wyvern shield prevents).
 *
 * - Spitting: melee 9, the spit (ranged, Protect from Missiles works): one accuracy roll, and a landed
 *   spit is four equal splats of 0-2 on one tick (max 8), a missed one a single 0. Breath "50+" (taken
 *   as 50). Spits only from a distance, melees only when the target is in melee range.
 * - Taloned: melee 12, typeless ranged 10 from any distance (less likely in melee range), breath 55.
 * - Long-tailed: melee 13, typeless ranged 10 only out of melee distance, breath not listed (taken as 50).
 * - Ancient: melee 16, typeless ranged 10 from any distance, breath 44.
 *
 * The typeless ranged attack rolls accuracy (it can miss) and ignores protection prayers.
 *
 * Graphics, sounds and timing per reviewer's reading of rsprox 3038 and 3040 (rev 231) and 1843 and
 * 1857 (rev 227, Leagues V), all sent on the attack tick:
 * - Breath: seq 7657 and, on the wyvern, spotanim 501 at height 240 (the Ancient: 1392 at 320), delay 1;
 *   no projectile. The impact (502) goes out on the target at once, a cycle delay later (61-81 live).
 * - Typeless ranged: seq 7657, projectile 500 (start 51, end 66-71 at the usual range, angle 0,
 *   heights 60 -> 31, the Ancient's 80 -> 31; rsprox prints rev 231 heights four times over).
 * - Spit: seq 7653, spotanim 1393 on the wyvern (delay 1), projectile 1394 (start 120, end 135-150,
 *   heights 0, angle 0); the splats come 4 ticks after the attack for an end up to 145, 5 for 150.
 * - Synth 586 at launch; 170 at once for the breath, at the impact for the other two.
 * The 5 cycles per tile follow the recordings; the breath base 51 remains qualified (see docs).
 * The attack choice odds are not documented, see docs/fossil-wyverns.md.
 */
const IcyBreath = require("./wyvern/IcyBreath.Wyvern");

const Attack = { MELEE: 0, RANGED: 1, BREATH: 2 };

const SEQ = { claw: 7651, spit: 7653, tail: 7654, fire: 7657, bite: 7658 };
const SPOTANIM = { breath: 501, ancientBreath: 1392, spitLaunch: 1393 };
/** Client cycles: the breath graphic and spit launch graphic both start one cycle late. */
const LAUNCH_GRAPHIC_DELAY = 1;
/** Projectiles: start cycle, end = base + perTile * distance, heights in packet units, angle. */
const PROJECTILES = Object.freeze({
  iceball: { id: 500, start: 51, base: 51, perTile: 5, startHeight: 60, endHeight: 31, angle: 0 },
  spit: { id: 1394, start: 120, base: 120, perTile: 5, startHeight: 0, endHeight: 0, angle: 0 },
});
/** The breath's impact graphic delay: base + perTile * distance, in client cycles. */
const IMPACT_DELAY = Object.freeze({ base: 51, perTile: 5 });
const SOUND = { launch: 586, impact: 170 };
/** A landed spit: four splats of one value, 0 to 2 (Wiki max 8). */
const SPIT_SPLATS = 4;
const SPIT_SPLAT_MAX = 2;
/** The combat methods' ordinary ranged reach; the Wiki gives no distance for these wyverns. */
const ATTACK_DISTANCE = 6;

/**
 * Per wyvern (Wiki infobox max hits). `typeless` marks the prayer-ignoring ranged attack;
 * `rangedInMelee` whether that attack is still used with the target in melee range. `breathGraphic`
 * plays on the wyvern as it breathes; `iceballStartHeight` is where its typeless shot leaves.
 */
const WYVERNS = Object.freeze({
  spitting: {
    melee: 9, ranged: 8, breath: 50, typeless: false, rangedInMelee: false, meleeSeqs: [SEQ.bite], rangedSeq: SEQ.spit,
    breathGraphic: { id: SPOTANIM.breath, height: 240 }, iceballStartHeight: null,
  },
  taloned: {
    melee: 12, ranged: 10, breath: 55, typeless: true, rangedInMelee: true, meleeSeqs: [SEQ.claw], rangedSeq: SEQ.fire,
    breathGraphic: { id: SPOTANIM.breath, height: 240 }, iceballStartHeight: 60,
  },
  longTailed: {
    melee: 13, ranged: 10, breath: 50, typeless: true, rangedInMelee: false, meleeSeqs: [SEQ.tail], rangedSeq: SEQ.fire,
    breathGraphic: { id: SPOTANIM.breath, height: 240 }, iceballStartHeight: 60,
  },
  ancient: {
    melee: 16, ranged: 10, breath: 44, typeless: true, rangedInMelee: true, meleeSeqs: [SEQ.claw, SEQ.tail, SEQ.bite], rangedSeq: SEQ.fire,
    breathGraphic: { id: SPOTANIM.ancientBreath, height: 320 }, iceballStartHeight: 80,
  },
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

/** Ticks from the attack to the splats for something landing `endCycle` client cycles out (captured spits: 135-145 -> 4, 150 -> 5). */
function landingTicks(endCycle) {
  return Math.max(1, Math.floor(endCycle / 30));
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
  const { Animation, Graphic, CombatMethod, CombatType, PendingHit, Projectile, CombatRange, Misc, AccuracyFormulasDpsCalc } = api.core;
  const CombatFactory = api.getCombatFactory();

  function sound(target, id, delay) {
    if (target.isPlayer()) target.getAsPlayer().getPacketSender().sendSoundEffect(id, 1, delay, 1);
  }

  /** Sends a captured projectile shape; returns its end cycle. */
  function shoot(character, target, shape, startHeight) {
    const end = Projectile.arrivalCycles(character, target, shape.base, shape.perTile);
    Projectile.createProjectile(character, target, shape.id, shape.start, end, startHeight, shape.endHeight)
      .withAngle(shape.angle).sendProjectile();
    return end;
  }

  class FossilWyvernCombatMethod extends CombatMethod {
    constructor() {
      super();
      // Not melee: the reach check runs before start(), and a stale melee type with a ranged reach
      // skips the adjacency check. start() picks the real attack from the distance at that moment.
      this.attack = Attack.RANGED;
      /** Client cycles from the attack to its landing, set by start(). */
      this.end = 0;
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
      if (this.attack === Attack.BREATH) {
        character.performAnimation(new Animation(SEQ.fire));
        character.performGraphic(Graphic.atHeight(wyvern.breathGraphic.id, wyvern.breathGraphic.height, LAUNCH_GRAPHIC_DELAY));
        this.end = Projectile.arrivalCycles(character, target, IMPACT_DELAY.base, IMPACT_DELAY.perTile);
        target.performGraphic(Graphic.atHeight(IcyBreath.IMPACT_SPOTANIM, 0, this.end));
        sound(target, SOUND.launch, 0);
        sound(target, SOUND.impact, 0);
        return;
      }
      character.performAnimation(new Animation(wyvern.rangedSeq));
      if (wyvern.typeless) {
        this.end = shoot(character, target, PROJECTILES.iceball, wyvern.iceballStartHeight);
      } else {
        character.performGraphic(Graphic.atHeight(SPOTANIM.spitLaunch, 0, LAUNCH_GRAPHIC_DELAY));
        this.end = shoot(character, target, PROJECTILES.spit, PROJECTILES.spit.startHeight);
      }
      sound(target, SOUND.launch, 0);
      sound(target, SOUND.impact, this.end);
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
      const delay = landingTicks(this.end);
      if (this.attack === Attack.BREATH) return [IcyBreath.breathHit(api, this, character, target, delay, wyvern.breath)];
      if (wyvern.typeless) {
        const hit = new PendingHit(character, target, this, delay);
        CombatFactory.applyStyleDamage(hit, wyvern.ranged, { bypassProtectionPrayer: true });
        return [hit];
      }
      // The spit: one accuracy roll; landed, one value 0-2 shown as four splats on one tick.
      if (!AccuracyFormulasDpsCalc.rollAccuracy(character, target, CombatType.RANGED)) {
        return [new PendingHit(character, target, this, { delay, damage: 0, rollAccuracy: false })];
      }
      const value = Misc.randomInclusive(0, SPIT_SPLAT_MAX);
      return [new PendingHit(character, target, this, {
        delay, hitAmount: SPIT_SPLATS, rollAccuracy: false,
        splitDamage: (splats) => { for (const splat of splats) splat.setDamage(value); },
      })];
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
  description: "Fossil Island wyverns: slash melee, the spit or typeless ranged attack and the icy breath with its freeze.",
  members: true,
  register(api) {
    const { NpcIdentifiers } = api.core;
    IcyBreath.register(api);
    api.registerNpcCombatMethodProvider(
      [NpcIdentifiers.SPITTING_WYVERN, NpcIdentifiers.TALONED_WYVERN, NpcIdentifiers.LONG_TAILED_WYVERN, NpcIdentifiers.ANCIENT_WYVERN],
      combatClass(api),
      { singleton: false },
    );
  },
  _test: { chooseAttack, landingTicks, Attack, WYVERNS, SEQ, SPOTANIM, PROJECTILES, SOUND },
};
