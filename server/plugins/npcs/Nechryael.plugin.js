"use strict";

/**
 * Nechryael and greater nechryael summon death spawns (docs/nechryael.md):
 * - an attack may be a summon instead of a hit: the nechryael plays demons_bringdead with
 *   sound 2418, and a death spawn appears on a free tile beside its target, with the
 *   demon_spawn_portal graphic, and attacks that target as it joins the world (rsprox
 *   recordings 90, 4092: on the tick it appears or the next);
 * - at most two of a nechryael's death spawns are alive at a time (Wiki: Nechryael);
 * - a death spawn that isn't killed leaves the world 99 ticks after it appeared (recordings 90
 *   and 4092: every uncut lifetime), stops attacking a target more than 7 tiles away and hits
 *   through protection prayers (Wiki: Death spawn);
 * - it fights alongside its nechryael in single-way combat, never draws the target's
 *   auto-retaliate and doesn't keep the target from logging out (Wiki: Death spawn);
 * - in single-way combat a player can't attack it while fighting its nechryael (Wiki: Death
 *   spawn: not until they kill the nechryael they are in combat with).
 *
 * Their superior, the nechryarch, calls three chaotic death spawns at once, one of each combat style
 * (docs/superior-slayer-monsters.md): as death spawns, except that protection prayers stop their hits,
 * that a new three come while the last are still there, and that they leave when the nechryarch does.
 */
const CHAOS = require("./data/nechryarch.json");

const NECHRYAEL_NAMES = ["NECHRYAEL", "NECHRYAEL_2", "GREATER_NECHRYAEL", "GREATER_NECHRYAEL_2"];
const DEATH_SPAWN_NAME = "Death spawn";
/** demons_bringdead and the sound every recorded summon played. */
const SUMMON_ANIMATION = 1529;
const SUMMON_SOUND = 2418;
/** demon_spawn_portal, at the height recording 90 gives it. */
const PORTAL_GRAPHIC = 333;
const PORTAL_HEIGHT = 92;
const MAX_SPAWNS = 2;
/**
 * Ours: one attack in six is a summon while a nechryael has room for one. No source states the
 * chance; recordings 90, 3314 and 4092 have 163 summons in 986 attacks below the cap (16.5%).
 */
const SUMMON_ONE_IN = 6;
const LIFETIME_TICKS = 99;
const LEASH_TILES = 7;
/** Combat.ts's single-combat refusal, which a plugin refusal doesn't print on its own. */
/** CanAttackResponse name: the core sends its "I'm already under attack." (Combat). */
const ALREADY_UNDER_ATTACK_RESPONSE = "ALREADY_UNDER_ATTACK";
const BESIDE = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];

let api = null;
let core = null;
let areas = null;
/** Each nechryael's death spawns. */
const spawnsOf = new WeakMap();
/** Nechryael whose current attack is a summon, so their hits() hit nothing. */
const summoning = new WeakSet();
/** Each death spawn's nechryael. */
const ownerOf = new WeakMap();
/** Each death spawn's target and the tick it leaves. */
const spawnState = new WeakMap();
/** Nechryarch -> ordinary attacks left before it calls its spawns. */
const untilChaos = new WeakMap();

const alive = (npc) => npc.isRegistered?.() !== false && npc.getHitpoints() > 0;

/** Dead, or out of the world after joining it (a spawn queued because the NPC list was full joins a tick later). */
function gone(spawn) {
  const state = spawnState.get(spawn);
  if (spawn.getHitpoints() <= 0) return true;
  if (spawn.isRegistered()) {
    state.joined = true;
    return false;
  }
  return state.joined === true;
}

function liveSpawns(nechryael) {
  const spawns = (spawnsOf.get(nechryael) ?? []).filter((spawn) => !gone(spawn));
  spawnsOf.set(nechryael, spawns);
  return spawns;
}

function isDeathSpawn(mobile) {
  return mobile?.isNpc?.() === true && mobile.getCurrentDefinition?.()?.getName?.() === DEATH_SPAWN_NAME;
}

function occupied(tile, privateArea) {
  return core.World.getNpcsNear(tile, 0, privateArea).some((npc) => alive(npc) && npc.getLocation().equals(tile));
}

/** Ours: a random open tile of the eight beside the target, one step from it; recordings show all eight used. */
function freeTileBeside(target) {
  const at = target.getLocation();
  const offsets = [...BESIDE].sort(() => Math.random() - 0.5);
  for (const [dx, dy] of offsets) {
    const tile = new core.Location(at.getX() + dx, at.getY() + dy, at.getZ());
    const area = target.getPrivateArea?.() ?? null;
    // A step from the player, so no spawn lands across a wall it could never fight through.
    const reachable = core.RegionManager.canMove(at.getX(), at.getY(), tile.getX(), tile.getY(), at.getZ(), 1, 1, area);
    if (!core.RegionManager.blocked(tile, area) && reachable && !occupied(tile, area)) return tile;
  }
  return null;
}

function summon(nechryael, target) {
  const tile = freeTileBeside(target);
  if (!tile || !placeSpawn(nechryael, target, core.NpcIdentifiers.DEATH_SPAWN, tile)) return false;
  callSpawns(nechryael, target, SUMMON_ANIMATION);
  return true;
}

function callSpawns(nechryael, target, animation) {
  nechryael.performAnimation(new core.Animation(animation));
  target.getPacketSender?.().sendSound(SUMMON_SOUND, 1, 0);
}

function placeSpawn(nechryael, target, id, tile) {
  const spawn = api.spawnNpc({ id, x: tile.getX(), y: tile.getY(), z: tile.getZ(), wanderRadius: 0 });
  if (!spawn) return false;
  spawn.__skipDefaultRespawn = true;
  spawn.setMultiCombat(true);
  spawn.setFlag(core.CombatFactory.BYSTANDER_FLAG);
  nechryael.getPrivateArea?.()?.add?.(spawn);
  spawnState.set(spawn, { target, leaves: core.World.getProcessCycle() + LIFETIME_TICKS, joined: false, engaged: false });
  spawnsOf.set(nechryael, [...liveSpawns(nechryael), spawn]);
  ownerOf.set(spawn, nechryael);
  // A map anim: sendGlobalGraphic reaches every player in the instance who can see the tile.
  target.getPacketSender?.().sendGlobalGraphic(new core.Graphic(PORTAL_GRAPHIC, 0, PORTAL_HEIGHT), tile);
  core.TaskManager.submit(new DeathSpawnTask(spawn));
  return true;
}

/** On a nechryael's attack against a player: the summon roll, while it has room for a spawn. */
function maybeSummon(nechryael, target) {
  if (!target?.isPlayer?.() || liveSpawns(nechryael).length >= MAX_SPAWNS) return false;
  if (core.Misc.getRandom(SUMMON_ONE_IN - 1) !== 0) return false;
  return summon(nechryael, target);
}

/**
 * Three tiles for the nechryarch's spawns, no more than two from both its own tile and its target, wherever it
 * stands itself (rsprox.com f38486d9efdc421fb5dd1429e3c3a5f1, four summons). Where fewer are open they share.
 */
function chaosTiles(nechryarch, target) {
  const at = target.getLocation();
  const from = nechryarch.getLocation();
  const area = target.getPrivateArea();
  const open = [];
  for (let x = at.getX() - CHAOS.within; x <= at.getX() + CHAOS.within; x++) {
    for (let y = at.getY() - CHAOS.within; y <= at.getY() + CHAOS.within; y++) {
      const tile = new core.Location(x, y, at.getZ());
      if (tile.equals(at) || Math.max(Math.abs(x - from.getX()), Math.abs(y - from.getY())) > CHAOS.within) continue;
      if (core.RegionManager.blocked(tile, area) || !core.RegionManager.canMove(at.getX(), at.getY(), x, y, at.getZ(), 1, 1, area)) continue;
      open.push(tile);
    }
  }
  open.sort(() => Math.random() - 0.5);
  return open.length ? CHAOS.spawns.map((_, index) => open[index % open.length]) : null;
}

/** The nechryarch's summon in place of an attack: one chaotic death spawn of each style. */
function summonChaos(nechryarch, target) {
  const tiles = chaosTiles(nechryarch, target);
  if (!tiles) return false;
  CHAOS.spawns.forEach((name, index) => placeSpawn(nechryarch, target, core.NpcIdentifiers[name], tiles[index]));
  callSpawns(nechryarch, target, CHAOS.animation);
  return true;
}

/**
 * Each tick of a death spawn: it attacks its target once it is in the world, leaves when its
 * time is up and drops a target that went more than 7 tiles away. A chaotic one leaves with its nechryarch.
 */
function tickDeathSpawn(spawn) {
  if (gone(spawn)) return false;
  const state = spawnState.get(spawn);
  const abandoned = !isDeathSpawn(spawn) && !ownerOf.get(spawn).isRegistered();
  if (abandoned || core.World.getProcessCycle() >= state.leaves) {
    api.removeNpc(spawn);
    return false;
  }
  if (!spawn.isRegistered()) return true;
  if (!state.engaged) {
    state.engaged = true;
    if (alive(state.target)) spawn.getCombat().attack(state.target);
    return true;
  }
  const target = spawn.getCombat().getTarget();
  if (target && !target.getLocation().isWithinDistance(spawn.getLocation(), LEASH_TILES)) {
    spawn.getCombat().reset();
  }
  return true;
}

let DeathSpawnTask = null;

function defineDeathSpawnTask() {
  return class extends core.Task {
    constructor(spawn) {
      super(1, spawn, false);
      this.spawn = spawn;
    }

    execute() {
      if (!tickDeathSpawn(this.spawn)) this.stop();
    }
  };
}

function defineNechryaelCombatMethod() {
  return class NechryaelCombatMethod extends core.MeleeCombatMethod {
    start(character, target) {
      if (maybeSummon(character, target)) {
        summoning.add(character);
        return;
      }
      summoning.delete(character);
      super.start(character, target);
    }

    hits(character, target) {
      if (summoning.has(character)) return [];
      return super.hits(character, target);
    }
  };
}

/** The nechryarch's melee, and every few attacks its summon instead. One per attack. */
function defineNechryarchCombatMethod() {
  const attacks = () => core.Misc.randomInclusive(...CHAOS.ordinaryAttacks);
  return class NechryarchCombatMethod extends core.MeleeCombatMethod {
    start(character, target) {
      const left = untilChaos.get(character) ?? CHAOS.firstAttacks;
      this.summoned = left <= 0 && target.isPlayer() && summonChaos(character, target);
      untilChaos.set(character, this.summoned ? attacks() : left - 1);
      if (!this.summoned) super.start(character, target);
    }

    playsOwnAttackSound() {
      return this.summoned === true;
    }

    hits(character, target) {
      return this.summoned ? [] : super.hits(character, target);
    }
  };
}

/** The ranged and the magic chaotic spawn's shots; the third's claws are any NPC's melee. */
function defineChaoticSpawnCombatMethod(type, shot) {
  return class ChaoticSpawnCombatMethod extends core.MeleeCombatMethod {
    type() {
      return type;
    }

    attackDistance() {
      return LEASH_TILES;
    }

    start(character, target) {
      super.start(character, target);
      core.Projectile.createProjectile(character, target, shot.id, shot.start, shot.end, shot.startHeight / 4, shot.endHeight / 4)
        .withAngle(shot.angle).withProgress(shot.progress).sendProjectile();
    }

    hits(character, target) {
      const hit = new core.PendingHit(character, target, this, Math.floor(shot.end / 30));
      if (shot.sounds && target.isPlayer()) {
        const id = hit.isAccurate() ? shot.sounds.hit : shot.sounds.splash;
        core.Sounds.sendSound(target, new core.Sound(id, 1, shot.end, 0));
      }
      return [hit];
    }
  };
}

/** Wiki (Death spawn): their attacks hit through protection prayers. */
function deathSpawnPierces(roll) {
  if (isDeathSpawn(roll.attacker) && roll.target?.isPlayer?.()) roll.bypassProtectionPrayer = true;
}

/** True while a player and a living nechryael are fighting each other. */
function fighting(player, nechryael) {
  if (!alive(nechryael)) return false;
  const combat = player.getCombat();
  return combat.getTarget() === nechryael || combat.getAttacker() === nechryael;
}

/**
 * Wiki (Death spawn): in single-way combat the player can't attack a death spawn until the
 * nechryael they fight is dead. The spawn is always multi, so the core single-combat check
 * lets the attack through; this refuses it with that check's message.
 */
function refuseSpawnWhileFightingOwner(event) {
  const { attacker, target } = event;
  if (!attacker?.isPlayer?.()) return;
  const owner = ownerOf.get(target);
  if (!owner || areas.inMulti(attacker) || !fighting(attacker, owner)) return;
  // The core's own single-combat refusal: "I'm already under attack." once per attack, and only
  // on the player's attack, not when Retribution or a scanner asks the same question.
  event.allow = false;
  event.response = ALREADY_UNDER_ATTACK_RESPONSE;
}

function nechryaelIds() {
  return NECHRYAEL_NAMES.map((name) => core.NpcIdentifiers[name]);
}

function initialise(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  areas = pluginApi.getAreaManager();
  DeathSpawnTask = defineDeathSpawnTask();
}

module.exports = {
  name: "Nechryael",
  description: "Lets nechryael and greater nechryael summon up to two death spawns that hit through protection prayers and leave after a minute, and the superior nechryarch three chaotic death spawns at once, one of each combat style.",
  members: true,
  register(pluginApi) {
    initialise(pluginApi);
    pluginApi.registerNpcCombatMethodProvider(nechryaelIds(), defineNechryaelCombatMethod());
    const { NpcIdentifiers: Ids, CombatType } = core;
    pluginApi.registerNpcCombatMethodProvider([Ids.NECHRYARCH], defineNechryarchCombatMethod(), { singleton: false });
    pluginApi.registerNpcCombatMethodProvider([Ids[CHAOS.shots.ranged.spawn]], defineChaoticSpawnCombatMethod(CombatType.RANGED, CHAOS.shots.ranged));
    pluginApi.registerNpcCombatMethodProvider([Ids[CHAOS.shots.magic.spawn]], defineChaoticSpawnCombatMethod(CombatType.MAGIC, CHAOS.shots.magic));
    pluginApi.onCombatHitRoll(deathSpawnPierces);
    pluginApi.onCanAttack(refuseSpawnWhileFightingOwner);
  },
};

Object.assign(module.exports, { _test: { maybeSummon, summon, liveSpawns, tickDeathSpawn, freeTileBeside, isDeathSpawn, spawnState, refuseSpawnWhileFightingOwner, untilChaos } });
