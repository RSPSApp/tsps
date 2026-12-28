/**
 * The Suqah of Lunar Isle that carries a shield casts Ice Barrage between its melee attacks (docs/freezes.md,
 * "The Suqahs' ice barrage").
 *
 * Wiki (Suqah, revision 15359423): one variety "uses only melee attacks", the other "wields a weapon and a
 * shield, using weaker versions of Ice Barrage and Water Wave, in addition to melee"; it "will not cast spells
 * out of melee range"; and "when they successfully cast Ice Barrage and the player is not using Protect from
 * Magic, it is guaranteed to hit 10 damage".
 *
 * rsprox, normal worlds (casts in 241/911550, 241/911554, 243/975051 and one more):
 * - Only 787 casts: 49 casts to 344 melee attacks, 1 in 8. The other ids made 7,658 melee attacks and no cast;
 *   793 has only 6 of those, so whether it casts is open.
 * - The cast has no animation and no attack sound. The projectile, sounds and impact go out on its tick, the
 *   projectile from the player to the Suqah. The next attack comes 6 ticks later, as after a melee attack.
 * - A tick later the player takes 10 (40 of 40) and is frozen. They stand still for the 8 ticks after that one:
 *   the first step is on the ninth (241/911550 t8739 and t9608; the third recording shows the same).
 * - All nine casts on a player who was still frozen, or immune just after, splashed with no hitsplat; every
 *   other cast landed.
 * - Both players who walked on from the tile they were cast at took the 10 but were not frozen
 *   (243/975051 t2715 and t3125).
 *
 * Ours: Protect from Magic also stops the freeze (no cast on it is recorded). Water Wave is left out, as none
 * was recorded.
 */
const SUQAH = 787; // lunar_suqka
/** One attack in this many is a cast (49 of 393). */
const CAST_ONE_IN = 8;
const BARRAGE_DAMAGE = 10;
/** The timer also counts the turn the hit lands in, so 9 holds the player for the recorded 8 after it. */
const FREEZE_TICKS = 9;
const PROJECTILE = { id: 368, start: 51, end: 56, startHeight: 172, endHeight: 0, angle: 16, progress: 64 };
const CAST_SOUND = 172; // ice_magic_all
const IMPACT = { graphic: 369, height: 0, sound: 168 };
const SPLASH = { graphic: 85, height: 124, sound: 227 };

function combatMethod(core) {
  const { MeleeCombatMethod, CombatFactory, CombatType, PendingHit, Projectile, Graphic, TimerKey, Misc } = core;

  /** What the player sees and hears on the cast's tick; the impact waits for the projectile. */
  function showCast(npc, target, impact) {
    const inset = npc.getSize() >> 1;
    // The constructor takes the sent heights / 4.
    new Projectile(target.getLocation(), npc.getLocation().transform(inset, inset), npc, PROJECTILE.id,
      PROJECTILE.start, PROJECTILE.end, PROJECTILE.startHeight / 4, PROJECTILE.endHeight / 4, npc.getPrivateArea())
      .withAngle(PROJECTILE.angle)
      .withProgress(PROJECTILE.progress)
      .sendProjectile();
    target.performGraphic(Graphic.delayed(impact.graphic, PROJECTILE.end, impact.height));
    target.getPacketSender().sendSoundEffect(CAST_SOUND, 1, 0, 0);
    target.getPacketSender().sendSoundEffect(impact.sound, 1, PROJECTILE.end, 0);
  }

  /** The barrage's hit, with the tile it was cast at. */
  class BarrageHit extends PendingHit {
    constructor(npc, target, method) {
      super(npc, target, method, { delay: 1, damage: BARRAGE_DAMAGE, rollAccuracy: false });
      this.castAt = target.getLocation().clone();
    }
  }

  return class SuqahCombatMethod extends MeleeCombatMethod {
    constructor() {
      super();
      // An attack begins as melee, which its reach is read from: it casts only where it could strike.
      this.casting = false;
    }

    type() {
      return this.casting ? CombatType.MAGIC : CombatType.MELEE;
    }

    playsOwnAttackSound() {
      return this.casting;
    }

    start(npc, target) {
      this.casting = target.isPlayer() && Misc.randomInclusive(1, CAST_ONE_IN) === 1;
      if (!this.casting) super.start(npc, target);
    }

    hits(npc, target) {
      if (!this.casting) return super.hits(npc, target);
      const timers = target.getTimers();
      const splashes = timers.has(TimerKey.FREEZE) || timers.has(TimerKey.FREEZE_IMMUNITY);
      showCast(npc, target, splashes ? SPLASH : IMPACT);
      const hit = new BarrageHit(npc, target, this);
      return [splashes ? hit.withoutHitsplat() : hit];
    }

    handleAfterHitEffects(hit) {
      if (!(hit instanceof BarrageHit) || hit.getTotalDamage() <= 0) return;
      const target = hit.getTarget();
      if (!target.getLocation().equals(hit.castAt)) return;
      CombatFactory.freezeTicks(target, FREEZE_TICKS, null, hit.getAttacker(), "ice");
    }
  };
}

module.exports = {
  name: "Suqah",
  description: "The shield-bearing Suqah of Lunar Isle casts an ice barrage in one attack of eight: 10 damage and an 8-tick freeze.",
  members: true,
  register(api) {
    api.registerNpcCombatMethodProvider(SUQAH, combatMethod(api.core), { singleton: false });
  },
};
