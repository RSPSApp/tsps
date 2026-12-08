// Pockets: the parts of the map joined by walking alone (a zoo cage, an island, the desert, the
// mainland). A route search proves there is no way to a tile only by searching hundreds of
// thousands of them, and towards a dungeon it heads the wrong way: its tiles are thousands from
// its ladder. A pocket is flooded once and kept, and then the question is only which stairs,
// boats and shortcuts lead into it, and into the pockets those start in.
//
// Doors count as open here, whoever may use them: a pocket only ever says "no way at all" or
// "perhaps, this way", and the route search decides the rest.
const { key, openSteps, BLOCKED, LOC, STRAIGHT } = require("./Routes.Travel");

// Above the ground floor the map has no edge where a building ends, so a flood stops at this many tiles.
const MAX_UPSTAIRS = 8000;
const SLICE_TILES = 512;
const AROUND = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => [dx, dy]));

/**
 * @param getFlag (x, y, z) => collision flags
 * @param isDoor (x, y, z) => whether a door or gate stands on that tile
 * @param transports every transport row (indexTransports' entries)
 * @param limit a flood stops at this many tiles and calls the place `open`; for telling cages
 *   from the rest of the map cheaply (closed()). Infinity floods each pocket whole (approach()).
 */
function createPockets({ getFlag, isDoor, transports, limit = Infinity }) {
  /** tile key -> its pocket: { open, into } (into: the transports that land in it) */
  const pocketOf = new Map();

  function* flood(x, y, z) {
    const start = key(x, y, z);
    if (pocketOf.has(start)) return pocketOf.get(start);
    const pocket = { open: false, into: null };
    const seen = new Set([start]);
    const queue = [[x, y]];
    const add = (nx, ny) => {
      const at = key(nx, ny, z);
      if (seen.has(at)) return;
      seen.add(at);
      queue.push([nx, ny]);
      if (seen.size > limit || pocketOf.get(at)?.open) pocket.open = true;
    };
    for (let i = 0; i < queue.length && !pocket.open && (z === 0 || i < MAX_UPSTAIRS); i++) {
      if (i % SLICE_TILES === SLICE_TILES - 1) yield i;
      const [tx, ty] = queue[i];
      for (const [nx, ny] of openSteps(getFlag, tx, ty, z)) add(nx, ny);
      for (const { dx, dy } of STRAIGHT) {
        const [nx, ny] = [tx + dx, ty + dy];
        if (seen.has(key(nx, ny, z))) continue;
        // As the route search has it: through a wall by a door on either side, onto a solid tile only when it is a door.
        const solid = getFlag(nx, ny, z) & BLOCKED;
        if (solid & ~LOC) continue;
        if (isDoor(nx, ny, z) || (!solid && isDoor(tx, ty, z))) add(nx, ny);
      }
    }
    // Another search flooded the same pocket in the meantime: there is one of each.
    if (pocketOf.has(start)) return pocketOf.get(start);
    for (const at of seen) if (!pocketOf.has(at)) pocketOf.set(at, pocket);
    return pocket;
  }

  // A boat or staircase may land on the edge of a loc: a tile around its landing counts.
  const touches = (pocket, [x, y, z]) => AROUND.some(([dx, dy]) => pocketOf.get(key(x + dx, y + dy, z)) === pocket);
  const into = (pocket) => (pocket.into ??= transports.filter((transport) => touches(pocket, transport.to) && pocketOf.get(key(...transport.from)) !== pocket));

  /** Whether nobody can walk to the tile: a pocket under the limit that only such pockets lead into. */
  function* closed(to, usable) {
    const asked = new Set();
    const queue = [[to.x, to.y, to.z]];
    for (let i = 0; i < queue.length; i++) {
      const pocket = yield* flood(...queue[i]);
      if (pocket.open) return false;
      if (asked.has(pocket)) continue;
      asked.add(pocket);
      for (const transport of into(pocket)) if (usable(transport)) queue.push(transport.from);
    }
    return true;
  }

  /**
   * The way from `from` to `to` with the fewest changes of pocket: null when there is none, else
   * { direct } when both are in one pocket, or { left(x, y, z) }: about how far a tile is from
   * the nearest way on towards `to` in its pocket, Infinity in a pocket that is not on the way.
   * `reach` is how close to `to` is close enough (1: it may be a rock).
   */
  function* approach({ from, to, usable, reach = 1 }) {
    let queue = reach > 0 ? AROUND.map(([dx, dy]) => [to.x + dx, to.y + dy, to.z]).filter((tile) => !(getFlag(...tile) & BLOCKED)) : [[to.x, to.y, to.z]];
    if (!queue.length) return { direct: true };
    /** pocket -> the tiles in it to make for */
    const ways = new Map();
    for (let first = true; queue.length; first = false) {
      const level = new Map();
      for (const tile of queue) {
        const pocket = yield* flood(...tile);
        if (ways.has(pocket)) continue;
        if (!level.has(pocket)) level.set(pocket, new Map());
        level.get(pocket).set(key(...tile), tile);
      }
      for (const [pocket, tiles] of level) ways.set(pocket, [...tiles.values()]);
      if ([...level.keys()].some((pocket) => touches(pocket, [from.x, from.y, from.z]))) {
        if (first) return { direct: true };
        const left = (x, y, z) => {
          let nearest = Infinity;
          for (const [wx, wy] of ways.get(pocketOf.get(key(x, y, z))) ?? []) nearest = Math.min(nearest, Math.max(Math.abs(x - wx), Math.abs(y - wy)));
          return nearest;
        };
        return { direct: false, left };
      }
      queue = [...level.keys()].flatMap((pocket) => into(pocket).filter(usable).map((transport) => transport.from));
    }
    return null;
  }

  return { closed, approach };
}

module.exports = { createPockets };
