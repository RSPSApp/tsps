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
 * or killerwatt_biped_cast. Wiki (Killerwatt#Strategy): a click immediately grows the limbs and
 * makes it hostile; a melee or adjacent attack starts a chase into melee range; the
 * click-and-walk-away melee break leaves it melee-only for the player who did it. The chase and
 * the melee-only state are per player, so a later player does not inherit them.
 */
const IDLE_KILLERWATT = 470;
const ATTACKING_KILLERWATT = 469;
const KILLERWATT_NAME = "Killerwatt";
const KILLERWATT_IDS = new Set([IDLE_KILLERWATT, ATTACKING_KILLERWATT]);
const KEEP_TARGET_FLAG = "combat:keep-target";
/** The Wiki's max range 7 plus the 13-tile attack range, measured from the static spawn. */
const AGGRESSION_RANGE = 20;
/** The plane's tile bounds (z=2): all 26 spawns are inside 2642-2675 x 5197-5230. */
const PLANE_BOUNDARY = [2600, 2700, 5150, 5300, 2];
const ATTACK_ANIMATION = 3163; // killerwatt_biped_attack
const CAST_ANIMATION = 3164; // killerwatt_biped_cast
const TRANSFORM_GRAPHIC = 2651; // killerwatt_transform: the ball's model breaking apart
const ATTACK_SPEED = 2;
const RANGED_DISTANCE = 13;
const DEFAULT_MAGIC_PROJECTILE = 91; // core's generic NPC cast projectile
const INSULATED_BOOTS_NAME = "Insulated boots";
const MELEE_LABEL = "Melee";
const UNINSULATED_LABEL_PART = "without insulated boots";
// The Wiki's values, for data from before npc-max-hits.json.
const FALLBACK_INSULATED_MELEE_MAX_HIT = 6;
const FALLBACK_UNINSULATED_MAX_HIT = 15;

let core = null;
let MethodClass = null;
/** npc -> the player who started the melee chase. */
const chase = new WeakMap();
/** npc -> the player against whom it is melee-only (it attacked before the player did). */
const meleeOnly = new WeakMap();
/** npc -> the player who has already hit it in this fight. */
const playerHits = new WeakMap();
/** Engaged NPCs, so the leash, logout and death can drop their maps (WeakMaps cannot be iterated). */
const engaged = new Set();

function wearsInsulatedBoots(player) {
  const boots = player.getEquipment().get(core.Equipment.FEET_SLOT);
  return boots?.getDefinition?.()?.getName?.() === INSULATED_BOOTS_NAME;
}

function killerwattDefinition(attacker) {
  if (!attacker.isNpc()) return null;
  const definition = attacker.getCurrentDefinition?.();
  return definition?.getName?.() === KILLERWATT_NAME ? definition : null;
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
  if (typeof npc.getLocation?.()?.getX !== "function" || typeof target.getLocation?.()?.getX !== "function") return false;
  if (npc.getLocation().getZ() !== target.getLocation().getZ()) return false;
  const [ax, ay, bx, by] = footprint(npc);
  const [cx, cy, dx, dy] = footprint(target);
  const gapX = Math.max(0, cx - bx, ax - dx);
  const gapY = Math.max(0, cy - by, ay - dy);
  return (gapX === 1 && gapY === 0) || (gapY === 1 && gapX === 0);
}

function isKillerwatt(npc) {
  return !!npc && KILLERWATT_IDS.has(npc.getId?.());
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

function currentPlayer(npc) {
  const target = npc.getCombat?.().getTarget?.();
  return target?.isPlayer?.() ? target.getAsPlayer() : null;
}

/** The owner of `map` while they are still the NPC's target, alive and on its plane. */
function activeOwner(map, npc, target = currentPlayer(npc)) {
  const owner = map.get(npc);
  if (!owner) return null;
  if (owner !== target) {
    map.delete(npc);
    if (map === chase) npc.removeFlag?.(KEEP_TARGET_FLAG);
    return null;
  }
  if (owner.isRegistered?.() === false || (owner.getHitpoints?.() ?? 1) <= 0
      || owner.getLocation?.().getZ() !== npc.getLocation?.().getZ()) {
    map.delete(npc);
    if (map === chase) npc.removeFlag?.(KEEP_TARGET_FLAG);
    return null;
  }
  return owner;
}

function allowed(player, npc) {
  // Without the method: canAttackPermission then runs the spell's canCast, which sends the
  // refusal on the click and again on the swing.
  return core.CombatFactory.canAttackPermission(player, npc) === core.CanAttackResponse.CAN_ATTACK;
}

function startChase(npc, player) {
  if (chase.get(npc) !== player) {
    playerHits.delete(npc);
    meleeOnly.delete(npc);
  }
  chase.set(npc, player);
  // The default follow distance only reaches 8; the click must hold to the Wiki's 20 tiles.
  npc.setFlag?.(KEEP_TARGET_FLAG);
  engaged.add(npc);
}

/**
 * The Wiki's on-click hostility. Only a click the game would accept may turn it: the Slayer and
 * area checks have not run at this hook, so ask them here. The accepted click also holds the
 * target out to the spawn leash, and a melee or edge-adjacent attack starts the chase.
 */
function attackOption({ player, npc }) {
  if (!player || !isKillerwatt(npc)) return;
  if (!allowed(player, npc)) return;
  wake(npc);
  const combat = npc.getCombat?.();
  // A monster already fighting someone keeps its target.
  if (combat && combat.getTarget() == null) {
    combat.attack(player, true);
    npc.setFlag?.(KEEP_TARGET_FLAG);
    engaged.add(npc);
  }
  // A monster fighting someone else keeps that player's chase and keep-target flag.
  if (combat?.getTarget() !== player) return;
  const melee = core.CombatFactory.getMethod(player)?.type?.() === core.CombatType.MELEE;
  if (melee || adjacent(npc, player)) startChase(npc, player);
}

/** A hit that did not come from a clicked attack (a spell splash, a multi-target hit) still wakes it. */
function wakeOnHit({ attacker, target, combatType }) {
  if (!target?.isNpc?.()) return;
  const npc = target.getAsNpc();
  if (!isKillerwatt(npc)) return;
  wake(npc);
  if (!attacker?.isPlayer?.()) return;
  const player = attacker.getAsPlayer();
  engaged.add(npc);
  if (combatType === core.CombatType.MELEE || adjacent(npc, player)) startChase(npc, player);
  playerHits.set(npc, player);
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

    /** A chase closes to melee; otherwise it answers from the Wiki's 13-tile range. */
    attackDistance(character) {
      return activeOwner(chase, character) ? 1 : RANGED_DISTANCE;
    }

    attackSpeed() {
      return ATTACK_SPEED;
    }

    start(character, target) {
      const chaser = activeOwner(chase, character, target);
      let onlyMelee = activeOwner(meleeOnly, character, target) !== null;
      // The killerwatt's first attack before the player's first hit is the melee break: from
      // then on it stays melee-only. A normal fight where the player hit first keeps the 50/50.
      if (chaser && !onlyMelee && playerHits.get(character) !== target
          && target.getCombat?.().getTarget?.() !== character) {
        meleeOnly.set(character, target);
        engaged.add(character);
        onlyMelee = true;
      }
      this.ranged = !onlyMelee && (!adjacent(character, target) || Math.random() < 0.5);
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

function forgetNpc(npc) {
  npc?.removeFlag?.(KEEP_TARGET_FLAG);
  chase.delete(npc);
  meleeOnly.delete(npc);
  playerHits.delete(npc);
  engaged.delete(npc);
}

function forgetDead({ npc }) {
  forgetNpc(npc);
}

function forgetForPlayer(player) {
  for (const npc of [...engaged]) {
    if (currentPlayer(npc) !== player) continue;
    npc.getCombat?.().reset?.();
    forgetNpc(npc);
  }
}

/** End the target once the player is gone, dead or beyond the Wiki's 20-tile spawn range. */
function leash({ player }) {
  if (!player) return;
  for (const npc of [...engaged]) {
    const target = npc.getCombat?.().getTarget?.();
    if (target == null) {
      forgetNpc(npc);
      continue;
    }
    if (target !== player) continue;
    const spawn = npc.getSpawnPosition?.() ?? npc.getLocation?.();
    const samePlane = player.getLocation?.().getZ?.() === spawn?.getZ?.();
    // The Wiki's aggression range starts at the static spawn, not wherever it has walked to.
    const far = !samePlane || (spawn?.getDistance?.(player.getLocation?.()) ?? 0) > AGGRESSION_RANGE;
    if (!far) continue;
    npc.getCombat?.().reset?.();
    forgetNpc(npc);
  }
}

/** The plane's own edges end the chase; the spawn leash handles the aggression range. */
function createPlaneArea(planeApi) {
  const { Area, Boundary } = planeApi.core;
  return new (class KillerwattPlaneArea extends Area {
    constructor() {
      super([new Boundary(...PLANE_BOUNDARY)]);
    }

    postLeave(character) {
      if (character?.isPlayer?.()) forgetForPlayer(character.getAsPlayer());
    }

    process(character) {
      if (!character?.isNpc?.()) return;
      const npc = character.getAsNpc();
      if (isKillerwatt(npc) && npc.getCombat?.().getTarget?.() == null) forgetNpc(npc);
    }
  })();
}

/** The player who caused a chase logged out or died: drop it for the next player. */
function forgetPlayerEvent({ player }) {
  forgetForPlayer(player);
}

module.exports = {
  name: "Killerwatt",
  description: "Killerwatts grow into their armed form when clicked, chase on a melee first attack, and answer at range with magical ranged attacks; hits are re-rolled to the Wiki's boots maxima.",
  members: true,
  _test: {
    wake, attackOption, wakeOnHit, combatMethod, adjacent, leash, chase, meleeOnly, playerHits, createPlaneArea,
    IDLE_KILLERWATT, ATTACKING_KILLERWATT, RANGED_DISTANCE, ATTACK_SPEED, ATTACK_ANIMATION, CAST_ANIMATION, TRANSFORM_GRAPHIC,
    AGGRESSION_RANGE,
  },
  register(api) {
    core = api.core;
    api.onCombatHitDamage(scaleKillerwattHit);
    api.onCombatHitDamage(wakeOnHit);
    api.onNpcAttackOption(attackOption);
    api.onPlayerProcess(leash);
    api.onNpcDeath(forgetDead);
    api.onPlayerLogout(forgetPlayerEvent);
    api.onPlayerDeath(forgetPlayerEvent);
    api.registerArea(createPlaneArea(api));
    api.registerNpcCombatMethodProvider([ATTACKING_KILLERWATT], combatMethod(), { singleton: false });
  },
};
