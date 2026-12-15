/**
 * The Great Brain Robbery: the Barrelchest's fight, and its Nightmare Zone copies
 * (https://oldschool.runescape.wiki/w/Barrelchest, https://oldschool.runescape.wiki/w/Barrelchest_(Nightmare_Zone),
 * https://oldschool.runescape.wiki/w/The_Great_Brain_Robbery):
 *
 * - In melee range it swings its anchor (brain_barrelchest_normal_attack), crush, up to its
 *   definition's max hit (35; 61 in hard mode). The swing "deactivates all prayers and drains prayer
 *   points" and drains Defence, then Attack once Defence is down to 1. Protection prayers still
 *   count for the swing that turns them off (the Wiki advises Protect from Melee).
 * - Out of reach it slams the anchor into the ground (brain_barrelchest_special_attack): an
 *   earthquake of up to 25 typeless damage, which no protection prayer blocks. The two Wiki pages
 *   bound when: the quest page warns "DO NOT hide behind a pew ... or he will strike the ground
 *   with his anchor", while the Barrelchest page says "it will not use its ranged attack if the
 *   player is safespotting" him, from the entrance or a pew corner where he is caught. So it slams
 *   only when it is stuck (it and its target have stood still out of reach for a while) and
 *   something that blocks walking - a pew - stands on the straight line from the target to its
 *   nearest footprint tile (behindCover). Caught on a corner with open floor between them, it just
 *   waits, as it did with the generic attack. This rule is inferred from those two sentences; no
 *   recording of the fight exists (rsprox search: no actions for NPC 600, 6342, 1126 or 547).
 *
 * The Wiki gives no amounts for the drains, no range for the slam and no hit timings: the values
 * marked "estimate" below are ours. The Nightmare Zone page documents only the melee, so only the
 * quest's Barrelchest slams.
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
/** Estimate: ticks from the slam to its hit (the slam's animation runs three). */
const SLAM_HIT_DELAY = 2;
/** Estimates: what each anchor swing drains. */
const DRAIN = Object.freeze({ prayer: 5, stat: 1 });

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

/** The anchor's after-effects on a player: every prayer off, prayer points and Defence/Attack drained. */
function anchorEffects(player) {
  const { PrayerHandler, Skill } = core;
  PrayerHandler.deactivatePrayers(player);
  const skills = player.getSkillManager();
  skills.decreaseCurrentLevel(Skill.PRAYER, DRAIN.prayer, 0);
  const skill = drainedSkill(skills.getCurrentLevel(Skill.DEFENCE), Skill);
  skills.decreaseCurrentLevel(skill, DRAIN.stat, 1);
}

function defineBarrelchestCombat() {
  const { Animation, CombatFactory, CombatMethod, CombatRange, CombatType, Misc, PendingHit, World } = core;

  return class BarrelchestCombat extends CombatMethod {
    constructor() {
      super();
      this.slam = false;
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
      this.slam = character.getId?.() === BARRELCHEST && !CombatRange.canReach(character, CombatFactory.MELEE_COMBAT, target);
      character.performAnimation(new Animation(this.slam ? ANIMATION.slam : ANIMATION.anchor));
    }

    hits(character, target) {
      if (!this.slam) return [new PendingHit(character, target, this)];
      const hit = new PendingHit(character, target, this, { delay: SLAM_HIT_DELAY, rollAccuracy: false });
      hit.markProtectionBypassed();
      hit.setTotalDamage(Misc.randomInclusive(0, EARTHQUAKE_MAX_HIT));
      return [hit];
    }

    handleAfterHitEffects(hit) {
      const target = hit?.getTarget?.();
      if (this.slam || !target?.isPlayer?.() || target.getHitpoints() <= 0) return;
      anchorEffects(target.getAsPlayer());
    }

    // Choosing in start() leaves nothing to carry from one attack to the next.
    finished() {}
  };
}

module.exports = function attachBarrelchestCombat(api) {
  core = api.core;
  api.registerNpcCombatMethodProvider([BARRELCHEST, ...NIGHTMARE_ZONE], defineBarrelchestCombat(), { singleton: false });
};

module.exports._test = { BARRELCHEST, NIGHTMARE_ZONE, ANIMATION, EARTHQUAKE_MAX_HIT, DRAIN, drainedSkill, stuck, STUCK_TICKS, behindCover };
