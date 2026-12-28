/**
 * The Great Brain Robbery: the Barrelchest's fight, and its Nightmare Zone copies
 * (https://oldschool.runescape.wiki/w/Barrelchest, https://oldschool.runescape.wiki/w/Barrelchest_(Nightmare_Zone),
 * https://oldschool.runescape.wiki/w/The_Great_Brain_Robbery):
 *
 * - In melee range it swings its anchor (brain_barrelchest_normal_attack), crush, up to its
 *   definition's max hit (35; 61 in hard mode). The swing "deactivates all prayers and drains prayer
 *   points" and drains Defence, then Attack once Defence is down to 1. Protection prayers still
 *   count for the swing that turns them off (the Wiki advises Protect from Melee).
 * - Every fourth attack is the slam, next to the player as well (RSProx 20261225T122747-4522a0d, revision 243: swings at ticks
 *   3538, 3543 and 3548 and the slam at 3553; 3558, 3583, 3588 and 3593). The Wiki has it only out of reach; the recording wins.
 *   It hits on its own tick, leaves the prayers on, and drains more prayer and Defence than a swing does.
 * - Out of reach it slams the anchor into the ground (brain_barrelchest_special_attack): an
 *   earthquake of up to 25 typeless damage, which no protection prayer blocks. The two Wiki pages
 *   bound when: the quest page warns "DO NOT hide behind a pew ... or he will strike the ground
 *   with his anchor", while the Barrelchest page says "it will not use its ranged attack if the
 *   player is safespotting" him, from the entrance or a pew corner where he is caught. So it slams
 *   only when it is stuck (it and its target have stood still out of reach for a while) and
 *   something that blocks walking - a pew - stands on the straight line from the target to its
 *   nearest footprint tile (behindCover). Caught on a corner with open floor between them, it just
 *   waits, as it did with the generic attack. This rule is inferred from those two sentences: in the
 *   recording the player stays next to him.
 *
 * The Wiki gives no range for the slam: the values marked "estimate" below are ours. The Nightmare Zone
 * page documents only the melee, so only the quest's Barrelchest slams.
 */

const BARRELCHEST = 600; // brain_barrel_chest
const NIGHTMARE_ZONE = Object.freeze([6342, 1126]); // nzone_brain_barrel_chest_normal / _hard

const ANIMATION = Object.freeze({
  anchor: 5894, // brain_barrelchest_normal_attack
  slam: 5895, // brain_barrelchest_special_attack
});

const EARTHQUAKE_MAX_HIT = 25;
/** Estimate: how far the slam reaches, from its footprint. */
const SLAM_DISTANCE = 8;
/** Estimate: how many ticks it stands out of reach, not moving, before it gives up walking in and slams. */
const STUCK_TICKS = 5;
/** The slam is every attack of this many. */
const SLAM_EVERY = 4;
const SLAM_SOUND = 3460; // brain_barrelchest_special_attack
/**
 * What an attack drains, as recorded: a swing 5 prayer and 0 or 1 of Defence, a slam 10 and 1 or 2. Ours: each amount of
 * Defence as often as the other.
 */
const DRAIN = Object.freeze({ swing: Object.freeze({ prayer: 5, stat: [0, 1] }), slam: Object.freeze({ prayer: 10, stat: [1, 2] }) });
/** How many times each has attacked. */
const attacks = new WeakMap();
const NO_PRAYING = "The Barrelchest strikes you with such force that you cannot keep praying."; // ticks 3558 and 3598

let core = null;
/** Where each Barrelchest and its target last stood while it was out of reach, and since when. */
const stalls = new WeakMap();

/**
 * Whether `npc` has stood still for STUCK_TICKS out of reach of a `target` that has not moved
 * either, so walking in has stopped working. Either of them moving starts the count again.
 */
function stuck(npc, target, canMelee, now) {
  if (!target || canMelee) {
    stalls.delete(npc);
    return false;
  }
  const at = npc.getLocation();
  const targetAt = target.getLocation();
  const stall = stalls.get(npc);
  if (!stall || !stall.at.equals(at) || stall.target !== target || !stall.targetAt.equals(targetAt)) {
    stalls.set(npc, { at: at.clone(), target, targetAt: targetAt.clone(), since: now });
    return false;
  }
  return now - stall.since >= STUCK_TICKS;
}

/**
 * Whether a tile that blocks walking (a pew) stands between `target` and the nearest tile of
 * `npc`'s footprint, on the straight line between them: the target is hiding behind it, not
 * safespotting a Barrelchest caught on its corner.
 */
function behindCover(npc, target) {
  const { Location, RegionManager } = core;
  const from = target.getLocation();
  const at = npc.getLocation();
  const size = Math.max(1, npc.getSize?.() | 0);
  const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
  const toX = clamp(from.getX(), at.getX(), at.getX() + size - 1);
  const toY = clamp(from.getY(), at.getY(), at.getY() + size - 1);
  const dx = toX - from.getX();
  const dy = toY - from.getY();
  const steps = Math.max(Math.abs(dx), Math.abs(dy));
  const area = npc.getPrivateArea?.() ?? null;
  for (let i = 1; i < steps; i++) {
    const x = from.getX() + Math.round((dx * i) / steps);
    const y = from.getY() + Math.round((dy * i) / steps);
    if (RegionManager.blocked(new Location(x, y, from.getZ()), area)) return true;
  }
  return false;
}

/** The skill an anchor swing drains: Defence, then Attack once Defence is down to 1 (Wiki, Nightmare Zone). */
function drainedSkill(defence, Skill) {
  return defence > 1 ? Skill.DEFENCE : Skill.ATTACK;
}

/** An attack's after-effects on a player: prayer points and Defence/Attack drained, and a swing's turns every prayer off. */
function drain(player, slam) {
  const { Misc, PrayerHandler, Skill } = core;
  const { prayer, stat } = slam ? DRAIN.slam : DRAIN.swing;
  if (!slam && player.getPrayerActive().some(Boolean)) {
    PrayerHandler.deactivatePrayers(player);
    player.sendMessage(NO_PRAYING);
  }
  const skills = player.getSkillManager();
  skills.decreaseCurrentLevel(Skill.PRAYER, prayer, 0);
  const skill = drainedSkill(skills.getCurrentLevel(Skill.DEFENCE), Skill);
  skills.decreaseCurrentLevel(skill, Misc.randomInclusive(...stat), 1);
}

function defineBarrelchestCombat() {
  const { Animation, CombatFactory, CombatMethod, CombatRange, CombatType, Misc, PendingHit, World } = core;

  return class BarrelchestCombat extends CombatMethod {
    constructor() {
      super();
      this.slam = false;
    }

    /** npc-combat-sounds.json has the swing's sound. */
    playsOwnAttackSound() {
      return this.slam;
    }

    type() {
      return this.slam ? CombatType.RANGED : CombatType.MELEE;
    }

    /**
     * Melee reach, unless it is stuck out of reach of a target hiding behind a pew: then the
     * slam's, which the engine gates on line of sight.
     */
    attackDistance(character) {
      if (character.getId?.() !== BARRELCHEST) return 1;
      const target = character.getCombat?.().getTarget?.() ?? null;
      const canMelee = !!target && CombatRange.canReach(character, CombatFactory.MELEE_COMBAT, target);
      // The reach check reads type() too: a melee type at the slam's range would still demand adjacency.
      this.slam = stuck(character, target, canMelee, World.getProcessCycle()) && behindCover(character, target);
      return this.slam ? SLAM_DISTANCE : 1;
    }

    start(character, target) {
      const count = (attacks.get(character) ?? 0) + 1;
      attacks.set(character, count);
      this.slam = character.getId?.() === BARRELCHEST
        && (count % SLAM_EVERY === 0 || !CombatRange.canReach(character, CombatFactory.MELEE_COMBAT, target));
      if (this.slam && target.isPlayer?.()) target.getAsPlayer().getPacketSender().sendSoundEffect(SLAM_SOUND, 1, 0);
      character.performAnimation(new Animation(this.slam ? ANIMATION.slam : ANIMATION.anchor));
    }

    hits(character, target) {
      if (!this.slam) return [new PendingHit(character, target, this)];
      const hit = new PendingHit(character, target, this, { delay: 0, rollAccuracy: false });
      hit.markProtectionBypassed();
      hit.slam = true;
      hit.setTotalDamage(Misc.randomInclusive(0, EARTHQUAKE_MAX_HIT));
      return [hit];
    }

    handleAfterHitEffects(hit) {
      const target = hit?.getTarget?.();
      if (!target?.isPlayer?.() || target.getHitpoints() <= 0) return;
      drain(target.getAsPlayer(), hit.slam === true);
    }

    // Choosing in start() leaves nothing to carry from one attack to the next.
    finished() {}
  };
}

module.exports = function attachBarrelchestCombat(api) {
  core = api.core;
  api.registerNpcCombatMethodProvider([BARRELCHEST, ...NIGHTMARE_ZONE], defineBarrelchestCombat(), { singleton: false });
};

module.exports._test = { BARRELCHEST, NIGHTMARE_ZONE, ANIMATION, EARTHQUAKE_MAX_HIT, DRAIN, NO_PRAYING, SLAM_EVERY, drainedSkill, stuck, STUCK_TICKS, behindCover };
