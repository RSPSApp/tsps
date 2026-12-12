"use strict";

/**
 * Draynor Manor's possessed chairs (NPC 3567, gameval `draynor_possesed_chair`).
 *
 * Wiki: "Chairs with no name or examine text are NPCs rather than scenery like the others, and if
 * the player walks into their line of sight, they will begin to follow." The live capture
 * (`captures/draynor_manor.bin`, rev 243.1) spawns three of them at 3117/3118/3119,3356 and shows
 * them stepping west toward the player at t144 and t151. Rsprox recordings 1001725, 1002202,
 * 1001965, 1002633, 1001680, 1000155, 1001333 and 3209 also show one on the first floor
 * (3106,3364,1 in the commonest adds); it is part of the same room's set.
 *
 * A chair that sees a player starts following them with the core's follow movement (the same
 * `setFollowing` pets use); it stops when the player dies, logs out, changes plane or gets more
 * than `LOSE_RANGE` tiles away. The spawns themselves are in `data/definitions/npc-spawns.json`.
 */
const CHAIR_GAMEVAL = "draynor_possesed_chair";
const SIGHT_RANGE = 8;
const LOSE_RANGE = 12;
/** The manor's two chair floors; the area only wakes their process. */
const MANOR_CHAIRS = Object.freeze({
  minX: 3085, maxX: 3132, minY: 3342, maxY: 3376, levels: Object.freeze([0, 1]),
});

let core;
let chairId = null;
/** Follow timers by chair, so a second sighting does not add another. */
const followTimers = new WeakMap();

function isChair(mobile) {
  return mobile?.isNpc?.() === true && mobile.getId?.() === chairId;
}

/** The chair's own line of sight: a projectile ray with no wall in the way (Wiki: line of sight). */
function canSee(chair, player) {
  const at = chair.getLocation();
  const to = player.getLocation();
  if (at.getZ() !== to.getZ() || at.getDistance(to) > SIGHT_RANGE) return false;
  return core.RegionManager.canProjectileMove(
    at.getX(), at.getY(), to.getX(), to.getY(), at.getZ(), 1, 1,
    chair.getPrivateArea?.() ?? null,
  );
}

/** The nearest player a chair can see, or null. */
function playerInSight(chair) {
  let best = null;
  for (const player of core.World.getPlayers()) {
    if (!player || player.getHitpoints() <= 0 || !player.isRegistered?.()) continue;
    if (player.getPrivateArea?.() !== chair.getPrivateArea?.()) continue;
    if (!canSee(chair, player)) continue;
    const distance = chair.getLocation().getDistance(player.getLocation());
    if (!best || distance < best.distance) best = { player, distance };
  }
  return best?.player ?? null;
}

/**
 * Ends the chair's follow, including the timer that watches it. A timer only clears the chair it
 * still belongs to: a chair that was re-acquired by a newer follower must not have its new leader
 * dropped by the previous timer's next run.
 */
function stopFollowing(chair, task = null) {
  if (task && followTimers.get(chair) !== task) return;
  followTimers.get(chair)?.stop?.();
  followTimers.delete(chair);
  chair.setFollowing(null);
  chair.setMobileInteraction(null);
  chair.getMovementQueue().reset();
}

function follow(chair, player) {
  stopFollowing(chair);
  chair.setFollowing(player);
  // A league's "Get a chair to follow you".
  core.PluginManager?.emitCustomEvent?.("chair:followed", { player });
  const task = new (class extends core.Task {
    constructor() { super(2, chair); }
    execute() {
      const at = chair.getLocation();
      const leader = player.getLocation?.();
      if (!chair.isRegistered() || !player.isRegistered?.() || player.getHitpoints() <= 0
          || !leader || at.getZ() !== leader.getZ() || at.getDistance(leader) > LOSE_RANGE) {
        stopFollowing(chair, this);
        this.stop();
      }
    }
  })();
  followTimers.set(chair, task);
  core.TaskManager.submit(task);
}

function processChair(chair) {
  if (chair.getFollowing()) return;
  const player = playerInSight(chair);
  if (player) follow(chair, player);
}

function createArea(Area, Boundary) {
  return new (class ManorChairs extends Area {
    process(mobile) {
      if (isChair(mobile)) processChair(mobile.getAsNpc?.() ?? mobile);
    }
  })(MANOR_CHAIRS.levels.map((level) => new Boundary(
    MANOR_CHAIRS.minX, MANOR_CHAIRS.maxX, MANOR_CHAIRS.minY, MANOR_CHAIRS.maxY, level,
  )));
}

module.exports = {
  name: "PossessedChairs",
  description: "Draynor Manor's possessed chairs follow a player who walks into their line of sight.",
  _test: { canSee, playerInSight, follow, stopFollowing, processChair, followTimers, MANOR_CHAIRS, SIGHT_RANGE, LOSE_RANGE },
  register(pluginApi) {
    core = pluginApi.core;
    chairId = core.CacheDefinitions.getNpcId(CHAIR_GAMEVAL);
    if (chairId == null) return;
    pluginApi.registerArea(createArea(core.Area, core.Boundary));
  },
};
