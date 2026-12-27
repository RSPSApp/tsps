/**
 * The Gorak Plane's cloud banks (fairy ring DIR). The plane is a doughnut: the goraks and the fairy ring in the middle, a
 * ring of thick cloud around it. Both edges of the ring are walls of "Cloud bank" with Enter-cloud:
 * - the inner rim (fairytale2_gorakcloudfloor_endside) lets the player through, two tiles towards the cloud they clicked;
 * - the outer rim (fairytale2_gorakcloudfloor_blocker) can't be passed: the player comes out somewhere else in the ring.
 * The ticks and sources are in docs/gorak-plane.md.
 */
const ObstacleRunner = require("../skills/agility/ObstacleRunner.Agility");

const TRY_MESSAGE = "You try to enter the cloud.";
/** Mod Ash, quoted on the Wiki's Cloud bank page. Ours: it follows the first message on the same tick. */
const SHUT_MESSAGE = "The cloud doesn't yield to you.";
const LOST_MESSAGE = "You become disorientated in the thick cloud.";
/** The tiles between which the clouds stand. */
const PLANE = Object.freeze({ minX: 3009, maxX: 3072, minY: 5312, maxY: 5380 });
/** A tile of the ring, from which the rest of it is found. */
const RING_START = Object.freeze([3040, 5326]);
const STEPS = Object.freeze([[1, 0], [-1, 0], [0, 1], [0, -1]]);
/** The side of its tile a straight wall stands on, by rotation. */
const WALL_SIDES = Object.freeze([[-1, 0], [0, 1], [1, 0], [0, -1]]);
const STRAIGHT_WALL = 0;

let core;
/** Every tile of the ring a player can stand on, found the first time someone gets lost. */
let ring = null;

const canStep = (x, y, dx, dy) => core.RegionManager.canMove(x, y, x + dx, y + dy, 0, 1, 1, null);
const solid = (x, y) => core.RegionManager.blocked(new core.Location(x, y, 0), null);

/** Where Enter-cloud on an inner cloud takes a player who stands at `at`: two tiles towards it, or null where that isn't open. */
function throughCloud(at, cloud) {
  const x = at.getX(), y = at.getY();
  const cloudX = cloud.getLocation().getX(), cloudY = cloud.getLocation().getY();
  const under = x === cloudX && y === cloudY;
  // On the cloud's own tile, the way is out through its wall. A corner post has no such side.
  if (under && cloud.getType() !== STRAIGHT_WALL) return null;
  const [dx, dy] = under ? WALL_SIDES[cloud.getFace()] : [Math.sign(cloudX - x), Math.sign(cloudY - y)];
  const middleX = x + dx, middleY = y + dy;
  // The cloud is what they pass through; only what lies behind it can stop them.
  if (under && solid(middleX, middleY)) return null;
  // A diagonal cloud fills its tile, so the step off it asks for the landing alone.
  const open = solid(middleX, middleY) ? !solid(middleX + dx, middleY + dy) : canStep(middleX, middleY, dx, dy);
  return open ? [middleX + dx, middleY + dy] : null;
}

function ringTiles() {
  if (ring) return ring;
  const seen = new Set([RING_START.join()]);
  const found = [RING_START];
  for (const [x, y] of found) {
    for (const [dx, dy] of STEPS) {
      const tile = [x + dx, y + dy];
      if (tile[0] < PLANE.minX || tile[0] > PLANE.maxX || tile[1] < PLANE.minY || tile[1] > PLANE.maxY) continue;
      if (seen.has(tile.join()) || !canStep(x, y, dx, dy)) continue;
      seen.add(tile.join());
      found.push(tile);
    }
  }
  ring = found;
  return ring;
}

function enterInnerCloud(player, cloud) {
  const landing = throughCloud(player.getLocation(), cloud);
  const at = cloud.getLocation();
  ObstacleRunner.run({ player }, [
    { msg: landing ? TRY_MESSAGE : [TRY_MESSAGE, SHUT_MESSAGE] },
    landing && { walk: [landing], tilesPerTick: 2, traversalType: 1, arrive: true },
    landing && { face: [at.getX(), at.getY()] },
  ], { keepAnimation: true });
}

function enterOuterCloud(player) {
  const tiles = ringTiles();
  ObstacleRunner.run({ player }, [
    { msg: TRY_MESSAGE },
    { wait: 1 },
    { busy: true },
    { wait: 2 },
    { msg: LOST_MESSAGE },
    { tele: tiles[Math.floor(Math.random() * tiles.length)] },
  ], { keepAnimation: true });
}

function enterCloud({ player, object, objectId }) {
  if (ObstacleRunner.isBusy(player)) return true;
  if (objectId === core.ObjectIdentifiers.CLOUD_BANK) enterInnerCloud(player, object);
  else if (objectId === core.ObjectIdentifiers.CLOUD_BANK_2) enterOuterCloud(player);
  else return false;
  return true;
}

module.exports = {
  name: "GorakPlane",
  description: "The Gorak Plane's cloud banks: through the inner rim into the ring of cloud and back, and lost in the outer rim.",
  members: true,
  register(api) {
    core = api.core;
    ObstacleRunner.init(api);
    api.onObjectInteraction("Cloud bank", { "Enter-cloud": enterCloud });
  },
  _test: { throughCloud, ringTiles },
};
