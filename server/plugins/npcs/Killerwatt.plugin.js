"use strict";

/**
 * Killerwatts hit hard unless the player wears insulated boots (docs/killerwatt.md): their
 * melee tops out at 6 with the boots on, and both their attacks reach 15 without them
 * (https://oldschool.runescape.wiki/w/Killerwatt). The monster dump holds one max hit (8) for
 * the NPC, so the hit is re-rolled to the wearer's maximum after its accuracy is known and
 * before protection prayers reduce it. Both maxima come from the Wiki's labelled max hits
 * (npc-max-hits.json, read through the NPC definition's getMaxHits()).
 *
 * The idle form (470) is the floating ball. Clicking Attack turns it into the biped form (469)
 * with the cache's killerwatt_transform graphic, and the biped attacks with killerwatt_biped_attack
 * or killerwatt_biped_cast. Wiki (Killerwatt#Strategy): a killerwatt attacked in melee keeps
 * trying to reach melee range; ranged from two or more tiles it answers with magical ranged
 * attacks (13-tile range) and does not close in. In melee range without a melee first attack it
 * alternates between the two styles.
 */
const IDLE_KILLERWATT = 470;
const ATTACKING_KILLERWATT = 469;
const ATTACK_ANIMATION = 3163; // killerwatt_biped_attack
const CAST_ANIMATION = 3164; // killerwatt_biped_cast
const TRANSFORM_GRAPHIC = 2651; // killerwatt_transform: the ball's model breaking apart
const ATTACK_SPEED = 2;
const RANGED_DISTANCE = 13;
const DEFAULT_MAGIC_PROJECTILE = 91; // core's generic NPC cast projectile
const MELEE_LABEL = "Melee";
const UNINSULATED_LABEL_PART = "without insulated boots";
// The Wiki's values, for data from before npc-max-hits.json.
const FALLBACK_INSULATED_MELEE_MAX_HIT = 6;
const FALLBACK_UNINSULATED_MAX_HIT = 15;

let core = null;
let MethodClass = null;
/** Killerwatts first attacked in melee stay on the melee chase until combat ends. */
const forcedMelee = new WeakSet();

function wearsInsulatedBoots(player) {
  const boots = player.getEquipment().get(core.Equipment.FEET_SLOT);
  return boots?.getDefinition?.()?.getName?.() === "Insulated boots";
}

function killerwattDefinition(attacker) {
  if (!attacker.isNpc()) return null;
  const definition = attacker.getCurrentDefinition?.();
  return definition?.getName?.() === "Killerwatt" ? definition : null;
}

function listedMaxHit(definition, matches, fallback) {
  const entry = (definition.getMaxHits?.() ?? []).find((hit) => typeof hit.label === "string" && matches(hit.label));
  return Number.isInteger(entry?.maxHit) ? entry.maxHit : fallback;
}

function insulatedMeleeMaxHit(definition) {
  return listedMaxHit(definition, (label) => label === MELEE_LABEL, FALLBACK_INSULATED_MELEE_MAX_HIT);
}

function uninsulatedMaxHit(definition) {
  return listedMaxHit(definition, (label) => label.toLowerCase().includes(UNINSULATED_LABEL_PART), FALLBACK_UNINSULATED_MAX_HIT);
}

function scaleKillerwattHit({ attacker, target, combatType, damage, accurate }) {
  if (!accurate || !target.isPlayer()) return;
  const definition = killerwattDefinition(attacker);
  if (!definition) return;
  const insulated = wearsInsulatedBoots(target.getAsPlayer());
  if (insulated && combatType !== core.CombatType.MELEE) return;
  const maximum = insulated ? insulatedMeleeMaxHit(definition) : uninsulatedMaxHit(definition);
  damage.setDamage(core.Misc.randomInclusive(0, maximum));
}

/** The tiles a mobile covers: [minX, minY, maxX, maxY]. */
function footprint(mobile) {
  const at = mobile.getLocation();
  const size = Math.max(1, mobile.getSize?.() ?? 1);
  return [at.getX(), at.getY(), at.getX() + size - 1, at.getY() + size - 1];
}

/** Melee reach: the target touches the killerwatt's footprint along an edge, not a corner. */
function adjacent(npc, target) {
  if (npc.getLocation().getZ() !== target.getLocation().getZ()) return false;
  const [ax, ay, bx, by] = footprint(npc);
  const [cx, cy, dx, dy] = footprint(target);
  const gapX = Math.max(0, cx - bx, ax - dx);
  const gapY = Math.max(0, cy - by, ay - dy);
  return (gapX === 1 && gapY === 0) || (gapY === 1 && gapX === 0);
}

function isIdle(npc) {
  return npc.getCurrentDefinition?.()?.getId?.() === IDLE_KILLERWATT;
}

/** Grow the idle ball into the attacking biped. */
function wake(npc) {
  if (!npc || !isIdle(npc)) return false;
  npc.setNpcTransformationId(ATTACKING_KILLERWATT);
  npc.performGraphic(new core.Graphic(TRANSFORM_GRAPHIC));
  return true;
}

/** A first attack from melee range, or with a melee weapon, starts the melee chase. */
function forcesMelee(player, npc) {
  return core.CombatFactory.getMethod(player)?.type?.() === core.CombatType.MELEE || adjacent(npc, player);
}

function attackOption(event) {
  const { player, npc } = event;
  if (!player || !npc) return;
  wake(npc);
  // Every attack on an armed form can start the chase, not only the click that wakes the ball.
  if (forcesMelee(player, npc)) forcedMelee.add(npc);
}

/** A hit that did not come from a clicked attack (a spell splash, a multi-target hit) still wakes it. */
function wakeOnHit({ attacker, target, combatType }) {
  if (!target?.isNpc?.()) return;
  const npc = target.getAsNpc();
  wake(npc);
  if (attacker?.isPlayer?.() && (combatType === core.CombatType.MELEE || adjacent(npc, attacker))) {
    forcedMelee.add(npc);
  }
}

function combatMethod() {
  if (MethodClass) return MethodClass;
  const { CombatMethod, CombatType, PendingHit, Animation, Projectile } = core;
  MethodClass = class KillerwattCombatMethod extends CombatMethod {
    constructor() {
      super();
      this.ranged = false;
    }

    type() {
      return this.ranged ? CombatType.RANGED : CombatType.MELEE;
    }

    /** Forced melee closes in; otherwise it answers from the Wiki's 13-tile range. */
    attackDistance(character) {
      return forcedMelee.has(character) ? 1 : RANGED_DISTANCE;
    }

    attackSpeed() {
      return ATTACK_SPEED;
    }

    start(character, target) {
      const mustMelee = forcedMelee.has(character);
      this.ranged = !mustMelee && (!adjacent(character, target) || Math.random() < 0.5);
      character.performAnimation(new Animation(this.ranged ? CAST_ANIMATION : ATTACK_ANIMATION));
      if (!this.ranged) return;
      const configured = character.getCurrentDefinition?.()?.getProjectileId?.() ?? -1;
      Projectile.createProjectile(character, target, configured >= 0 ? configured : DEFAULT_MAGIC_PROJECTILE, 0, 20, 43, 31)
        .sendProjectile();
    }

    hits(character, target) {
      const delay = this.ranged
        ? Projectile.arrivalTicks(character, target, Projectile.LEGACY_MAGIC_END_BASE)
        : 0;
      return [new PendingHit(character, target, this, delay)];
    }
  };
  return MethodClass;
}

function forgetDead({ npc }) {
  forcedMelee.delete(npc);
}

module.exports = {
  name: "Killerwatt",
  description: "Killerwatts grow into their armed form when clicked, chase on a melee first attack, and answer at range with magical ranged attacks; hits are re-rolled to the Wiki's boots maxima.",
  members: true,
  _test: {
    wake, attackOption, wakeOnHit, combatMethod, adjacent, forcedMelee,
    IDLE_KILLERWATT, ATTACKING_KILLERWATT, RANGED_DISTANCE, ATTACK_SPEED, ATTACK_ANIMATION, CAST_ANIMATION, TRANSFORM_GRAPHIC,
  },
  register(api) {
    core = api.core;
    api.onCombatHitDamage(scaleKillerwattHit);
    api.onCombatHitDamage(wakeOnHit);
    api.onNpcAttackOption(attackOption);
    api.onNpcDeath(forgetDead);
    api.registerNpcCombatMethodProvider([ATTACKING_KILLERWATT], combatMethod(), { singleton: false });
  },
};
