"use strict";

/**
 * Spinolyp attacks (see ../DagannothKings.plugin.js for behaviour and sources).
 *
 * Wiki (Spinolyp) + Mod Ash: two styles, both rolling ranged accuracy against the
 * target's Ranged defence - one deals ranged damage and can poison, the other looks like
 * Water Strike, deals magic damage and drains 1 prayer point (halved by the spectral
 * spirit shield). The poison itself is the engine's (severity 30 starts at 6 damage, as live).
 *
 * rsprox captures (docs/dagannoth-kings.md, Spinolyps): the form decides the style (5947
 * ranged, 5961 magic, 5963 either, evenly), the shot flies 46 + 5 cycles a tile and the hit
 * shows after its whole ticks, and the impact is sent with the cast, delayed to the landing.
 */
const Common = require("./Common.DagannothKings");
const Dive = require("./Dive.Spinolyp.DagannothKings");

const SHOTS = Common.SPINOLYP;

let SpinolypMethod = null;

/** npc -> the style of its shot that landed last, for the poison roll that follows each landing. */
const landedStyle = new WeakMap();

/** The style this form attacks with: its only one, or an even pick. */
function styleFor(npc) {
  const { CombatType, Misc } = Common.core;
  const styles = SHOTS.styles[npc.getId()] ?? ["ranged", "magic"];
  const style = styles[styles.length > 1 ? Misc.randomInclusive(0, styles.length - 1) : 0];
  return style === "magic" ? CombatType.MAGIC : CombatType.RANGED;
}

const shotOf = (style) => (style === Common.core.CombatType.MAGIC ? SHOTS.magic : SHOTS.ranged);

/** Client cycles from the cast to the shot reaching the target. */
function flightCycles(npc, target) {
  return SHOTS.endBase + SHOTS.endPerTile * Common.tileDistance(npc.getLocation(), target.getLocation());
}

/** Ticks from the cast to the hitsplat: the whole ticks of the flight. */
function landTicks(cycles) {
  return Math.max(1, Math.floor(cycles / 30));
}

function areaSound(source, soundId, delay = 0) {
  const at = source.getLocation();
  Common.core.Sounds.playAreaSound({
    soundId, source, x: at.getX(), y: at.getY(), level: at.getZ(), loops: 1, delay, radius: SHOTS.soundRange,
  });
}

/** What live sends with the cast for the landing: the block, and the magic's impact or splash. */
function queueImpact(hit, target, shot, cycles) {
  const { Animation, Graphic } = Common.core;
  const block = target.getBlockAnim?.() ?? -1;
  if (block >= 0) {
    target.performAnimation(new Animation(block, cycles));
    hit.getQueuedImpact().block = true;
  }
  const impact = hit.isAccurate() ? shot.hit : shot.miss;
  if (!impact) return;
  target.performGraphic(Graphic.delayed(Common.cacheId("spotanim", impact.spotanim), cycles, impact.height));
  areaSound(target, impact.sound, cycles);
}

function methodClass() {
  if (SpinolypMethod) return SpinolypMethod;
  const { Animation, CombatMethod, CombatType, PendingHit, Projectile } = Common.core;
  SpinolypMethod = class extends CombatMethod {
    constructor() {
      super();
      this.style = CombatType.RANGED;
    }

    type() {
      return this.style;
    }

    /** Mod Ash: the magic also rolls against Ranged defence. */
    accuracyDefenceType() {
      return CombatType.RANGED;
    }

    attackDistance() {
      return Common.SPINOLYP_DISTANCE;
    }

    attackSpeed() {
      return Common.ATTACK_SPEED;
    }

    start(character, target) {
      this.style = styleFor(character);
      const shot = shotOf(this.style);
      const { arc } = shot;
      character.performAnimation(new Animation(Common.ANIM.spinolypAttack));
      Projectile.createProjectile(character, target, Common.cacheId("spotanim", shot.projectile),
        arc.delay, flightCycles(character, target), arc.startHeight, arc.endHeight)
        .withAngle(arc.angle).withProgress(arc.progress).sendProjectile();
      // Only the spines have a launch sound.
      if (shot.launchSound) areaSound(character, shot.launchSound);
    }

    hits(character, target) {
      const cycles = flightCycles(character, target);
      const hit = new PendingHit(character, target, this, landTicks(cycles));
      queueImpact(hit, target, shotOf(this.style), cycles);
      // A splash shows no hitsplat, so it makes no block sound either.
      if (this.style === CombatType.MAGIC && !hit.isAccurate()) {
        hit.withoutHitsplat();
        hit.silentImpact = true;
      }
      return [hit];
    }

    handleAfterHitEffects(hit) {
      const attacker = hit.getAttacker?.();
      // The hit's own style: a 5963 can have cast its next shot by the time this one lands.
      const style = hit.getCombatType();
      if (attacker) landedStyle.set(attacker, style);
      Dive.afterOwnAttack(attacker);
      const target = hit.getTarget?.();
      if (!target?.isPlayer?.() || !hit.isAccurate() || hit.getTotalDamage() <= 0) return;
      if (style !== CombatType.MAGIC) return;
      // Mod Ash: the magic drains 1 prayer; the spectral shield halves it (coin flip).
      const apply = Common.core.applyPrayerDrainModifiers;
      const drain = typeof apply === "function"
        ? apply(target, Common.SPINOLYP_PRAYER_DRAIN, { attacker: hit.getAttacker?.() })
        : Common.SPINOLYP_PRAYER_DRAIN;
      if (drain > 0) target.getSkillManager().decreaseCurrentLevel(Common.core.Skill.PRAYER, drain, 0);
    }
  };
  return SpinolypMethod;
}

/** "combat:npc-poison": only the spines poison (Wiki: "Their ranged attack is poisonous"). */
function magicNeverPoisons(event) {
  if (Common.isSpinolyp(event?.attacker) && landedStyle.get(event.attacker) === Common.core.CombatType.MAGIC) event.handled = true;
}

// One method instance per spinolyp: the style lives on `this` between start() and
// hits(), and several spinolyps share the room and attack on the same tick.
function attach(api) {
  api.registerNpcCombatMethodProvider([...Common.SPINOLYP_IDS], methodClass(), { singleton: false });
  api.onCustomEvent("combat:npc-poison", magicNeverPoisons);
}

module.exports = { attach, methodClass, flightCycles, landTicks };
