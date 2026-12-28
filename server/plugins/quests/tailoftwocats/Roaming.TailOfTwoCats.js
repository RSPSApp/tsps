/**
 * A Tail of Two Cats: Bob roams the world from his spawn outside Unferth's house.
 *
 * Wiki (A Tail of Two Cats; Bob (cat)): Bob spawns outside Unferth's house in Burthorpe and "is allowed to roam up to
 * 30,000 tiles in any direction. He is only found in Misthalin, Asgarnia, and the northern part of the Kharidian Desert.
 * He cannot enter the Wilderness, nor pass through the Shantay Pass." Players meet him "as far away as Edgeville, Port
 * Sarim, the Wise Old Man's house, or even Lumbridge's church". Recordings put him by Catherby (2821,3441,
 * rsprox-815-rev234), west of Burthorpe (2821,3527 to 2839,3529, rsprox-3276-rev234), at Port Sarim (3038,3286 to
 * 3040,3296), by the Wise Old Man's house (3087,3251 to 3097,3240) and north of Falador (3054,3334 to 3059,3360). In
 * every one he is death_growncat_black with its multinpc death_growncat_black_vis: one Bob, always in the world.
 * Recordings on members' worlds at revisions 241 to 243 also put him west of the Wiki's region, in Kandarin: East
 * Ardougne (2643-2649,3271-3272, rsprox 243/923418 from tick 419), Seers' Village (2704-2714,3491-3496, 243/921869
 * from tick 10673, and 241/911576), south of it (2711-2716,3467-3468, 242/920303 from tick 10985, and 243/920788)
 * and by Camelot (2742-2746,3448-3453, 242/912134 from tick 3397). Recordings win over the Wiki, so his region takes
 * those in.
 *
 * When he is idle (no walk queued, nobody talking to him, at home by his movement coordinator) he now and then walks a
 * leg to a random tile the route finder reaches exactly, and that tile becomes his spawn, so his ordinary wander (radius
 * from npc-spawns.json) carries on around it. A player talking to him mid-leg stops him where he stands.
 *
 * Ours, as no source gives Bob's pace or the exact edges of his region:
 *  - LEG_CHANCE: the chance per idle tick that he sets off (about one leg a minute).
 *  - LEG_REACH: a leg's target is up to this many tiles from him on each axis.
 *  - BOUNDS / WILDERNESS: a box over Asgarnia, Misthalin, the northern desert and Kandarin as far west as the recorded
 *    East Ardougne tiles (west edge x 2638: a leg can end on x 2643, and his wander reaches x 2638), north of the
 *    Shantay Pass gate and south of Death Plateau, less the Wilderness south-west corner (x 2944, y 3520). Every tile
 *    of a leg lies at least his wander radius inside it, so wherever he stops, his wander stays in it too.
 *  - STUCK_TICKS: a leg he has not moved on for this many ticks (a door shut in his way) is given up and he settles
 *    where he stands. Shut in a room, he stays in it until the door opens.
 *  - World spawns come in lazily, when a player first comes near. At server start Bob alone is spawned from his own
 *    npc-spawns.json row (tile, wander radius, facing, leash), so he roams, and the amulet finds him, before anyone
 *    visits Burthorpe; while that Bob is in the world the loader's copy of the row is held back, so a player arriving
 *    does not bring a second one. Nothing else near Burthorpe is woken.
 */
const LEG_CHANCE = 1 / 100;
const LEG_REACH = 24;
const STUCK_TICKS = 30;
const PLANE = 0;
const BOUNDS = Object.freeze({ minX: 2638, maxX: 3390, minY: 3117, maxY: 3590 });
const WILDERNESS = Object.freeze({ minX: 2944, minY: 3520 });
const COORDINATOR_HOME = 0; // NPCMovementCoordinator's CoordinateState.HOME: no walk home or retreat under way

/** Whether (x, y, z) lies at least `margin` tiles inside Bob's region. */
function inside(x, y, z, margin = 0) {
  if (z !== PLANE) return false;
  if (x < BOUNDS.minX + margin || x > BOUNDS.maxX - margin || y < BOUNDS.minY + margin || y > BOUNDS.maxY - margin) {
    return false;
  }
  return x < WILDERNESS.minX - margin || y < WILDERNESS.minY - margin;
}

/** Every tile walked from `from` through the queued checkpoints (diagonal first, then straight), `margin` inside the region. */
function routeInside(from, points, margin) {
  let x = from.getX();
  let y = from.getY();
  for (const { position } of points) {
    while (x !== position.getX() || y !== position.getY()) {
      x += Math.sign(position.getX() - x);
      y += Math.sign(position.getY() - y);
      if (!inside(x, y, position.getZ(), margin)) return false;
    }
  }
  return true;
}

/**
 * `npcId`: the world Bob's spawn id. `home`: his npc-spawns.json tile [x, y, z], spawned from at start-up. `refresh`:
 * called after every tick's steps (the amulet's open compasses). `random`: the draws for setting off and for a leg's
 * target, in [0, 1) (Math.random unless a caller gives its own).
 */
function createRoaming(api, { npcId, home, refresh, random = () => Math.random() }) {
  const { core } = api;
  /** World Bobs -> { end, at, still } for the leg he is walking, else null. */
  const bobs = new Map();
  let task = null;
  /** The Bob spawned at start-up, standing in for the loader's own spawn of his row. */
  let booted = null;

  const isHome = (at) => at.getX() === home[0] && at.getY() === home[1] && at.getZ() === home[2];

  /** Bob's own row, spawned now rather than when a player first comes near. */
  function spawnAtBoot() {
    const definition = core.NpcSpawnDefinition.all().find((row) => row.getId() === npcId && isHome(row.getPosition()));
    if (!definition) return;
    const at = definition.getPosition();
    booted = api.spawnNpc({ id: npcId, x: at.getX(), y: at.getY(), z: at.getZ(), wanderRadius: definition.getRadius() });
    if (!booted) return;
    booted.setFace(definition.getFacing());
    booted.getMovementCoordinator().setLeashRadius(definition.getLeashRadius());
  }

  /** The loader's spawn of the same row waits while the booted Bob is in the world (it comes back if he ever goes). */
  function holdLoaderSpawn(event) {
    if (event.npcId !== npcId || !booted?.isRegistered() || !event.location || !isHome(event.location)) return;
    event.allow = false;
  }

  function added({ npc }) {
    if (npc.getId() !== npcId || npc.getPrivateArea?.() != null) return;
    bobs.set(npc, null);
  }

  /** The roaming Bob nearest a tile, or null when none is in the world. */
  function findNearest(at) {
    let nearest = null;
    let best = Infinity;
    for (const npc of bobs.keys()) {
      if (!npc.isRegistered()) continue;
      const here = npc.getLocation();
      const distance = (here.getX() - at.getX()) ** 2 + (here.getY() - at.getY()) ** 2;
      if (distance < best) {
        best = distance;
        nearest = npc;
      }
    }
    return nearest;
  }

  /** He stays here: his spawn moves to the tile, so the coordinator neither walks him back nor away. */
  function settle(npc, at) {
    npc.setSpawnPosition(at.clone());
    npc.getMovementQueue().reset();
    npc.getMovementCoordinator().updateCoordinator();
  }

  function startLeg(npc) {
    const here = npc.getLocation();
    const margin = npc.getMovementCoordinator().getRadius();
    const x = here.getX() + Math.floor(random() * (2 * LEG_REACH + 1)) - LEG_REACH;
    const y = here.getY() + Math.floor(random() * (2 * LEG_REACH + 1)) - LEG_REACH;
    if (!inside(x, y, here.getZ(), margin) || (x === here.getX() && y === here.getY())) return;
    const queue = npc.getMovementQueue();
    core.PathFinder.calculateWalkRoute(npc, x, y);
    const points = queue.pointsReturn();
    const end = points.at(-1)?.position;
    // Only a tile the route reaches exactly: the coordinator then sees its own route home and leaves it be.
    if (!end || end.getX() !== x || end.getY() !== y || !routeInside(here, points, margin)) {
      queue.reset();
      return;
    }
    npc.setSpawnPosition(end.clone());
    bobs.set(npc, { end, at: here.clone(), still: 0 });
  }

  /** A leg ends when he arrives, is talked to, or has stood still for STUCK_TICKS. */
  function walkLeg(npc, leg) {
    const at = npc.getLocation();
    leg.still = at.equals(leg.at) ? leg.still + 1 : 0;
    leg.at = at.clone();
    const talkedTo = npc.getInteractingMobile() != null;
    if (talkedTo || !npc.getMovementQueue().hasPendingWork() || leg.still >= STUCK_TICKS) {
      if (!at.equals(leg.end) || talkedTo) settle(npc, at);
      bobs.set(npc, null);
    }
  }

  function process() {
    for (const [npc, leg] of bobs) {
      if (!npc.isRegistered()) {
        bobs.delete(npc);
        continue;
      }
      if (leg) {
        walkLeg(npc, leg);
        continue;
      }
      if (npc.getInteractingMobile() != null || npc.getMovementQueue().hasPendingWork()) continue;
      if (npc.getMovementCoordinator().getCoordinateState() !== COORDINATOR_HOME) continue;
      if (random() < LEG_CHANCE) startLeg(npc);
    }
    refresh?.();
  }

  function start() {
    spawnAtBoot();
    class BobRoamingTask extends core.Task {
      execute() { process(); }
    }
    task = new BobRoamingTask(1);
    core.TaskManager.submit(task);
  }

  function stop() {
    task?.stop();
    task = null;
    if (booted) api.removeNpc(booted);
    booted = null;
  }

  return { added, start, stop, process, findNearest, holdLoaderSpawn };
}

module.exports = { createRoaming, _test: { inside, LEG_CHANCE, LEG_REACH, STUCK_TICKS, BOUNDS, WILDERNESS } };
