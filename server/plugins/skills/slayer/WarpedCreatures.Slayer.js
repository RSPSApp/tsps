"use strict";

/**
 * The warped terrorbirds of the Poison Waste Dungeon and the crystal chime (docs/slayer.md, "Warped
 * creatures"); the values and their sources are in data/warped-creatures.json. The chime every warped
 * creature is immune without is slayer-gear.json's `needsCarried`, applied by Equipment.Slayer.js.
 *
 * - A bird shoots from up to 8 tiles and bites next to its target. An attack stopped by the right
 *   protection prayer makes it change style (Wiki): with Protect from Missiles up it walks in to bite,
 *   and one that can't get there doesn't go back to shooting, so it stops attacking.
 * - A shot's maximum comes from its Ranged level; the Wiki's max hit is the bite's, from its Strength.
 * - Earmuffs or a Slayer helmet halve what its shots can hit; without either, part of a shot gets
 *   through Protect from Missiles.
 * - It never becomes tolerant of a player (Wiki, Mod Ash). The tortoises aren't aggressive at all.
 */
const DATA = require("../data/warped-creatures.json");
const Equipment = require("./Equipment.Slayer");

let core = null;
/** NPC ids of the birds, the quest's and the superior too. */
let birdIds = new Set();
/** Bird -> the target whose Protect from Missiles stopped its last shot: it only bites that one until the fight ends. */
const walkingIn = new WeakMap();
let MethodClass = null;

function init(pluginApi) {
  core = pluginApi.core;
  birdIds = new Set(DATA.terrorbirds.map((key) => core.NpcIdentifiers[key]));
}

function praying(target, prayer) {
  return Boolean(target?.isPlayer?.()) && core.PrayerHandler.isActivated(target, core.PrayerHandler[prayer]);
}

/** Whether the bird goes in to bite its target; a new target is shot at first. */
function walksIn(npc) {
  const target = walkingIn.get(npc);
  return target != null && target === npc.getCombat().getTarget();
}

/** A bird in biting reach: shots under Protect from Melee, bites under Protect from Missiles, else mostly bites. */
function bites(target) {
  if (praying(target, "PROTECT_FROM_MELEE")) return false;
  if (praying(target, "PROTECT_FROM_MISSILES")) return true;
  return Math.random() < DATA.biteChance;
}

/** When a shot lands, by the tiles between the target and the bird's nearest side (edgeDistance measures from its first mobile's own tile). */
function landingCycles(npc, target) {
  const { landBase, landPerTile, landMin } = DATA.projectile;
  return Math.max(landMin, landBase + landPerTile * core.CombatPosition.edgeDistance(target, npc));
}

/** Whether the target stands along one of the bird's sides: a corner is out of biting reach. */
function beside(npc, target) {
  const at = npc.getLocation(), to = target.getLocation(), size = npc.getSize();
  if (at.getZ() !== to.getZ()) return false;
  const gapX = Math.max(0, to.getX() - (at.getX() + size - 1), at.getX() - to.getX());
  const gapY = Math.max(0, to.getY() - (at.getY() + size - 1), at.getY() - to.getY());
  return gapX + gapY === 1;
}

function playSound(target, sounds) {
  if (!target?.isPlayer?.()) return;
  core.Sounds.sendSound(target, new core.Sound(sounds[Math.floor(Math.random() * sounds.length)], 1, 0, 0));
}

function methodClass() {
  if (MethodClass) return MethodClass;
  const { CombatMethod, CombatType, PendingHit, Animation, Projectile } = core;
  MethodClass = class WarpedTerrorbirdCombatMethod extends CombatMethod {
    constructor(npc) {
      super();
      this.npc = npc ?? null;
      /** The style of the attack under way; between attacks walksIn decides. */
      this.style = null;
    }

    type() {
      return this.style ?? (this.npc && walksIn(this.npc) ? CombatType.MELEE : CombatType.RANGED);
    }

    attackDistance() {
      return this.type() === CombatType.MELEE ? 1 : DATA.ranged.range;
    }

    /** Walking in to bite, it still follows as far from its spawn as it shoots. */
    aggressionReach() {
      return DATA.ranged.range;
    }

    onCombatEnded(npc) {
      walkingIn.delete(npc);
    }

    attackSpeed(npc) {
      return npc.getCurrentDefinition().getAttackSpeed();
    }

    playsOwnAttackSound() {
      return true;
    }

    start(npc, target) {
      const melee = beside(npc, target) && bites(target);
      this.style = melee ? CombatType.MELEE : CombatType.RANGED;
      const attack = melee ? DATA.melee : DATA.ranged;
      npc.performAnimation(new Animation(attack.anim));
      playSound(target, attack.sounds);
      if (!melee) {
        const { id, delay, startHeight, endHeight, angle, progress } = DATA.projectile;
        Projectile.createProjectile(npc, target, id, delay, landingCycles(npc, target), startHeight, endHeight)
          .withAngle(angle).withProgress(progress).sendProjectile();
      }
      if (praying(target, "PROTECT_FROM_MISSILES")) walkingIn.set(npc, target);
      else walkingIn.delete(npc);
    }

    hits(npc, target) {
      if (this.style === CombatType.MELEE) return [new PendingHit(npc, target, this)];
      const hit = new PendingHit(npc, target, this, Projectile.ticksToLand(landingCycles(npc, target)));
      if (target.isPlayer?.()) {
        if (Equipment.protectedFrom(target, { protection: DATA.ears })) hit.changeRolls((rolled) => Math.floor(rolled * DATA.earsShare));
        else hit.setProtectionShare(DATA.prayerShareWithoutEars);
      }
      return [hit];
    }
  };
  return MethodClass;
}

/** What a bird's shot can hit, by the Wiki's formula for an NPC's Ranged level (no strength bonus); null for anything else. */
function shotMaxHit(attacker, target, maxHit) {
  if (!attacker?.isNpc?.() || !birdIds.has(attacker.getAsNpc().getId())) return null;
  const level = attacker.getAsNpc().getCurrentLevel(core.Skill.RANGED);
  return Math.min(maxHit, Math.floor(0.5 + ((level + 9) * 64) / 640));
}

/** Wiki, Warped Terrorbird: it "will never grow tolerant of intruders". */
function neverTolerant(event) {
  if (birdIds.has(event.npc?.getId?.())) event.override = true;
}

/** Ring: the player strikes the chime. No recording has a message for it. */
function ringChime({ player }) {
  player.performAnimation(new core.Animation(DATA.chime.anim));
  playSound(player, [DATA.chime.sound]);
}

function attach(pluginApi) {
  pluginApi.registerNpcCombatMethodProvider([...birdIds], methodClass(), { singleton: false });
  pluginApi.registerRangedCombatModifier({ modifyMaxHit: shotMaxHit, modifyAttackRoll: () => null });
  pluginApi.onNpcAggressionTolerance(neverTolerant);
  pluginApi.onItemAction(DATA.chime.item, { Ring: ringChime });
}

module.exports = { init, attach, DATA, _test: { walkingIn } };
