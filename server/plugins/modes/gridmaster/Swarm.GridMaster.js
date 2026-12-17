/**
 * The first lesser demon killed on the Wizards' Tower's top floor after a server start (Wiki,
 * Grid Master and Lesser demon, Trivia): it says "Swarm the tower, my brethren" (no full stop) as
 * it dies, and several lesser demons appear across all the tower's floors; each, once killed, is
 * at once replaced where it died. No recording of it exists, so the number and places of the
 * demons are ours: DEMONS_PER_FLOOR free tiles in each floor's rectangle (the basement included,
 * where the Wiki says combat is single-way, as everywhere below ground).
 */
const Common = require("./Common.GridMaster");

const LINE = "Swarm the tower, my brethren";
const TOP_FLOOR = 2;
/** The tower's footprint on each plane, then the basement below it (x1, y1, x2, y2). */
const FLOORS = [
  { z: 0, rect: [3103, 3153, 3116, 3163] },
  { z: 1, rect: [3103, 3153, 3116, 3163] },
  { z: 2, rect: [3103, 3153, 3116, 3163] },
  { z: 0, rect: [3100, 9570, 3118, 9582] },
];
const DEMONS_PER_FLOOR = 2;

/** A lesser demon of the swarm: it is replaced where it dies. */
const swarm = new WeakSet();
let swarmed = false;

function isLesserDemon(npc) {
  return npc?.getDefinition?.()?.getName?.() === "Lesser demon";
}

function inTower(location) {
  const { rect } = FLOORS[0];
  return location.getZ() === TOP_FLOOR && location.getX() >= rect[0] && location.getX() <= rect[2] && location.getY() >= rect[1] && location.getY() <= rect[3];
}

function spawnAt(npc, x, y, z) {
  const demon = Common.api.spawnNpc({ id: npc.getId(), x, y, z, wanderRadius: 0 });
  if (!demon) return;
  demon.__skipDefaultRespawn = true;
  swarm.add(demon);
}

/** DEMONS_PER_FLOOR random tiles of a floor that nothing blocks. */
function freeTiles({ z, rect }) {
  const { Location, RegionManager, Misc } = Common.core;
  const free = [];
  for (let x = rect[0]; x <= rect[2]; x++) {
    for (let y = rect[1]; y <= rect[3]; y++) if (!RegionManager.blocked(new Location(x, y, z), null)) free.push([x, y]);
  }
  const picked = [];
  while (free.length && picked.length < DEMONS_PER_FLOOR) picked.push(free.splice(Misc.getRandom(free.length - 1), 1)[0]);
  return picked.map(([x, y]) => ({ x, y, z }));
}

/** The demons that said the line; their death spawns the swarm. */
const swarmers = new WeakSet();

/**
 * The first top-floor demon's death starts (before its death animation, while it is still in the world: a line said
 * from `onNpcDeath` is never encoded, its removal being queued on the same tick).
 */
function dying({ npc }) {
  if (!isLesserDemon(npc) || swarm.has(npc) || swarmed || !inTower(npc.getLocation())) return;
  // Not cleared: the death task reads the damage record after this, and without it the death has no killer.
  if (!Common.isPlaying(npc.getCombat?.().getKiller?.(false))) return;
  swarmed = true;
  swarmers.add(npc);
  npc.forceChat(LINE);
}

function died({ npc }) {
  if (!isLesserDemon(npc)) return;
  const at = npc.getLocation();
  if (swarm.has(npc)) {
    spawnAt(npc, at.getX(), at.getY(), at.getZ());
    return;
  }
  if (!swarmers.has(npc)) return;
  swarmers.delete(npc);
  for (const floor of FLOORS) for (const tile of freeTiles(floor)) spawnAt(npc, tile.x, tile.y, tile.z);
}

module.exports = function attach(api) {
  api.onNpcBeforeDeath(dying);
  api.onNpcDeath(died);
};

module.exports._test = { dying, died, reset: () => { swarmed = false; } };
