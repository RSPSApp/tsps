"use strict";

/**
 * The Tar Monsters of Fossil Island's Tar Swamp (docs/tar-monster.md). They wander under the tar as Tar Bubbles (7801). A
 * player who comes within two squares brings one out: it faces them and rises (7675), two ticks later it is the Tar Monster
 * (7804) and attacks, and it never leaves that spot. 149 ticks after that it is bubbles again at its spawn, healed, whether
 * or not it is fighting (rsprox 231/711 ticks 4423 -> 4572, 231/710 634 -> 783, 231/3038 8745 -> 8894 and 9499 -> 9648).
 * A rolled hoop snake stuns it (HoopSnake.plugin.js, "tar-monster:stunned").
 */
const NEAR = 2;
const RISE_ANIMATION = 7675; // fossil_npc_lavabeast_spawn
const RISE_TICKS = 2;
const OUT_TICKS = 149;
const RESPAWN_TICKS = 50; // Wiki, Tar Bubbles
const ATTACK_ANIMATION = 7678; // fossil_npc_lavabeast_attack
/** tarbeast_bomb_proj: 113 recorded, from its south-west tile, landing at 46 + 5 cycles a square. */
const BOMB = { id: 1404, start: 35, landing: 46, perSquare: 5, startHeight: 80, endHeight: 64, angle: 15, progress: 32 };
const FIRE_SOUND = 1649;
const IMPACT_SOUND = 2285;
/**
 * 24 of the 113 recorded shots splash as they land, three of those on a hit of 0: a graphic on the player's tile and mud over
 * their screen. The message comes with 16 of them: never within 19 ticks of the last one, always from 23 on.
 */
const SPLAT = { oneIn: 5, graphic: 1405, script: 2003, value: 135, messageEvery: 20 };
const RANGE = 10;
const MAX_HIT = 9; // Wiki
/** The 64x64 map squares of the Tar Swamp. */
const SQUARES = new Set(["57,58", "57,59"]);

let core = null;
/** Players in the Tar Swamp's map squares. */
const watched = new Set();
/** Monsters rising or out -> { target, rising (ticks left), left (ticks left out) }. */
const awake = new Map();
/** Player -> the tick they were last told of the tar. */
const mired = new WeakMap();

/** Squares from the bubbles (one tile, unlike the monster) to the player. */
function gap(npc, player) {
  return core.CombatRange.footprintDistance(npc.getLocation(), npc.getSize(), player.getLocation());
}

function mayBeHunted(player) {
  return player?.isRegistered?.() === true && player.getHitpoints() > 0;
}

function track({ player }) {
  const at = player.getLocation();
  if (SQUARES.has(`${at.getX() >> 6},${at.getY() >> 6}`)) watched.add(player);
  else watched.delete(player);
}

function forgetPlayer({ player }) {
  watched.delete(player);
}

function wakeNear(player) {
  if (!mayBeHunted(player)) return;
  for (const npc of player.getLocalNpcs()) {
    if (npc?.getId() !== core.NpcIdentifiers.TAR_BUBBLES || awake.has(npc) || npc.getHitpoints() <= 0) continue;
    if (npc.getLocation().getZ() !== player.getLocation().getZ() || gap(npc, player) > NEAR) continue;
    const movement = npc.getMovementQueue();
    movement.reset();
    movement.setBlockMovement(true);
    npc.setMobileInteraction(player);
    npc.performAnimation(new core.Animation(RISE_ANIMATION));
    awake.set(npc, { target: player, rising: RISE_TICKS, left: OUT_TICKS });
  }
}

function comeOut(npc, state) {
  const hitpoints = core.NpcDefinition.forId(core.NpcIdentifiers.TAR_MONSTER).getHitpoints();
  npc.setHitpointsLocked(false);
  npc.setNpcTransformationId(core.NpcIdentifiers.TAR_MONSTER);
  npc.setMaxHitpoints(hitpoints);
  npc.setHitpoints(hitpoints);
  if (mayBeHunted(state.target)) npc.getCombat().attack(state.target);
}

/**
 * It stops being a monster where it is: healed, its fight forgotten, free to move. Bubbles can't be fought, so a hit still
 * on its way to the monster (or its poison) takes nothing from their few hitpoints.
 */
function calm(npc) {
  if (!awake.delete(npc)) return;
  npc.getCombat().reset();
  npc.getCombat().clearDamageMap();
  npc.setMobileInteraction(null);
  npc.setMaxHitpoints(-1);
  npc.setHitpoints(npc.getMaxHitpoints());
  npc.setPoisonDamage(0);
  npc.setHitpointsLocked(true);
  npc.getMovementQueue().setBlockMovement(false);
}

function goUnder(npc) {
  npc.setNpcTransformationId(-1);
  calm(npc);
  npc.performAnimation(new core.Animation(-1));
  npc.moveTo(npc.getSpawnPosition());
}

function tick() {
  for (const [npc, state] of awake) {
    if (!npc.isRegistered()) killed({ npc });
    else if (npc.isDyingFunction()) continue;
    else if (state.rising > 0) {
      if (--state.rising === 0) comeOut(npc, state);
    } else if (--state.left === 0) goUnder(npc);
  }
  for (const player of watched) {
    if (player.isRegistered()) wakeNear(player);
    else watched.delete(player);
  }
}

function killed({ npc }) {
  if (awake.delete(npc)) npc.getMovementQueue().setBlockMovement(false);
}

function landingCycle(npc, target) {
  return BOMB.landing + BOMB.perSquare * npc.getLocation().getDistance(target.getLocation());
}

function splat(player) {
  const now = core.World.getProcessCycle();
  player.getPacketSender().sendGlobalGraphic(new core.Graphic(SPLAT.graphic), player.getLocation().clone())
    .sendClientScript(SPLAT.script, SPLAT.value);
  if (now - (mired.get(player) ?? -Infinity) < SPLAT.messageEvery) return;
  mired.set(player, now);
  player.sendMessage("You feel yourself mired in tar and your movements slowed.");
}

function combatMethod() {
  const { Animation, CombatFactory, CombatMethod, CombatType, PendingHit, Projectile, Sound, Sounds } = core;
  return class TarMonsterCombatMethod extends CombatMethod {
    /** It rolls against Ranged defence. */
    type() {
      return CombatType.RANGED;
    }

    attackDistance() {
      return RANGE;
    }

    attackSpeed(npc) {
      return npc.getCurrentDefinition().getAttackSpeed();
    }

    canStepOffOverlappingTarget() {
      return false;
    }

    playsOwnAttackSound() {
      return true;
    }

    start(npc, target) {
      const end = landingCycle(npc, target);
      npc.performAnimation(new Animation(ATTACK_ANIMATION));
      // Heights are sent four times over (PacketSender.sendProjectile).
      new Projectile(npc.getLocation(), target.getLocation(), target, BOMB.id, BOMB.start, end, BOMB.startHeight / 4,
        BOMB.endHeight / 4, npc.getPrivateArea()).withAngle(BOMB.angle).withProgress(BOMB.progress).sendProjectile();
      if (!target.isPlayer()) return;
      Sounds.sendSound(target, new Sound(FIRE_SOUND, 1, 0, 0));
      Sounds.sendSound(target, new Sound(IMPACT_SOUND, 1, end, 0));
    }

    hits(npc, target) {
      const hit = new PendingHit(npc, target, this, Math.floor(landingCycle(npc, target) / 30));
      // Typeless: Protect from Missiles does not block it (Wiki).
      CombatFactory.applyStyleDamage(hit, MAX_HIT, { bypassProtectionPrayer: true });
      return [hit];
    }

    handleAfterHitEffects(hit) {
      const target = hit.getTarget();
      if (target.isPlayer() && core.Misc.randomInclusive(1, SPLAT.oneIn) === 1) splat(target.getAsPlayer());
    }
  };
}

module.exports = {
  name: "TarMonster",
  description: "Fossil Island's Tar Monsters: come out of their Tar Bubbles when a player steps near, throw tar, and go back under.",
  members: true,
  register(api) {
    core = api.core;
    api.registerNpcCombatMethodProvider([core.NpcIdentifiers.TAR_MONSTER], combatMethod());
    api.onServerStartup(() => core.NpcDefinition.forId(core.NpcIdentifiers.TAR_BUBBLES).setRespawn(RESPAWN_TICKS));
    api.onServerStartup(() => core.TaskManager.submit(new (class TarMonsterTask extends core.Task {
      constructor() {
        super(1, null, false);
      }
      execute() {
        tick();
      }
    })()));
    api.onPlayerLogin(track);
    api.onPlayerMapSquareChange(track);
    api.onPlayerLogout(forgetPlayer);
    api.onPlayerDisconnect(forgetPlayer);
    api.onNpcDeath(killed);
    api.onCustomEvent("tar-monster:stunned", ({ npc }) => calm(npc));
    api.onCustomEvent("bestiary:encounters", ({ npcIds }) => npcIds.add(core.NpcIdentifiers.TAR_MONSTER));
  },
};
