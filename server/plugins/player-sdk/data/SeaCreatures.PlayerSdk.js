"use strict";

// Where aggressive sea creatures live: sharks and krakens that take on any boat that comes near. A small boat is sunk by a few of them,
// so the sea planner goes round. From the NPC spawn table (as npcClusters is), worked out once per world.

/** How far from its spawn tile such a creature is a danger, in tiles: what it notices, the boat's length and a little wandering. */
const REACH = 12;
const CELL_SHIFT = 5;
/** The kinds that take on a boat, by name: the sailable test alone also passes some pirates, muggers and others by the shore. */
const TAKES_ON_BOATS = /\b(?:shark|kraken)$/i;
const NOWHERE = () => false;

const byCore = new WeakMap();
const cellOf = (x, y) => (x >> CELL_SHIFT) * 0x8000 + (y >> CELL_SHIFT);

/** `(x, y)` => whether a surface tile lies within reach of an aggressive creature that lives in the water. */
function watchedBy(core) {
  const known = byCore.get(core);
  if (known) return known;
  const spawns = core.NpcSpawnDefinition?.all() ?? [];
  // Queried before the spawn table loads: not kept, so the next query reads it again.
  if (!spawns.length) return NOWHERE;
  const cells = new Map();
  for (const spawn of spawns) {
    const definition = core.NpcDefinition.forId(spawn.getId());
    if (!definition?.isAggressive() || !definition.isAttackable() || !TAKES_ON_BOATS.test(definition.getName() ?? "")) continue;
    const at = spawn.getPosition(), x = at.getX(), y = at.getY();
    if (at.getZ() !== 0 || !core.BoatManager.isSailable(x, y, 0)) continue;
    for (let cx = (x - REACH) >> CELL_SHIFT; cx <= (x + REACH) >> CELL_SHIFT; cx++) {
      for (let cy = (y - REACH) >> CELL_SHIFT; cy <= (y + REACH) >> CELL_SHIFT; cy++) {
        const key = cx * 0x8000 + cy;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push({ x, y });
      }
    }
  }
  const watched = (x, y) => cells.get(cellOf(x, y))?.some((at) => Math.abs(at.x - x) <= REACH && Math.abs(at.y - y) <= REACH) === true;
  byCore.set(core, watched);
  return watched;
}

module.exports = { watchedBy };
