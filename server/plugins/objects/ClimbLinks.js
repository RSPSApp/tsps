/**
 * Where a ladder, staircase or trapdoor leads, worked out from the map itself (issue #119):
 * the object at the other end is found in the cache's map data, and the player lands on a
 * walkable tile from which that object can be used. A few cache arrangements the search
 * cannot derive are declared in data/climb-links.json and matched first.
 *
 * - The other end has a climb option in the opposite direction (a Climb-up staircase pairs with
 *   a Climb-down one above it; a trapdoor pairs with the ladder below it).
 * - It is looked for on the plane above or below, around the clicked object; failing that,
 *   underground ladders and trapdoors lead 6400 tiles north or south on plane 0, the map's own
 *   layout (Lumbridge's trapdoor at 3209,3216 opens over the cellar ladder at 3209,9616).
 * - Landing tiles are next to it on a side it can be used from (its access mask and rotation,
 *   the same reach check object clicks use), nearest the tile the player climbed from.
 *
 * Content that knows better (an area plugin, a minigame) passes an explicit destination
 * through the ladders:climbUp / ladders:climbDown events, which skip all of this.
 */
const { Location } = require("../../src/main/typescript/elvarg/game/model/Location");
const { RegionManager } = require("../../src/main/typescript/elvarg/game/collision/RegionManager");
const { MapObjects } = require("../../src/main/typescript/elvarg/game/entity/impl/object/MapObjects");
const { ObjectDefinition } = require("../../src/main/typescript/elvarg/game/definition/ObjectDefinition");
const { PathFinder } = require("../../src/main/typescript/elvarg/game/model/movement/path/PathFinder");

const UP = 1;
const DOWN = -1;
const UP_OPTIONS = new Set(["climb-up", "climb", "top-floor", "climb up", "walk-up", "ascend"]);
const DOWN_OPTIONS = new Set(["climb-down", "climb", "bottom-floor", "climb down", "walk-down", "descend"]);
/** How far from a gangplank its other half lies (the ships' pairs are side by side). */
const GANGPLANK_RADIUS = 2;
/** Underground areas lie this many tiles north of the surface above them. */
const UNDERGROUND_OFFSET = 6400;
/** How far around the clicked object the other end may lie. */
const SEARCH_RADIUS = 4;
const MAX_PLANE = 3;

function loadDeclaredLinks() {
  const data = require("./data/climb-links.json");
  const links = new Map();
  const declare = (end, direction, link) => {
    const key = `${end.id}:${end.x},${end.y},${end.z}`;
    links.set(key, { ...links.get(key), [direction]: link });
  };
  // `landing` is where climbing up lands, `downLanding` where climbing down does. The middle of a
  // flight is the top of one pair and the foot of the next.
  for (const { up, down, landing, downLanding } of data.pairs) {
    declare(up, UP, { id: down.id, x: down.x, y: down.y, z: down.z, landing: landing ?? null });
    declare(down, DOWN, { id: up.id, x: up.x, y: up.y, z: up.z, landing: downLanding ?? null });
  }
  return links;
}

const DECLARED_LINKS = loadDeclaredLinks();

function declaredLinks(object) {
  const at = object.getLocation();
  return DECLARED_LINKS.get(`${object.getId()}:${at.getX()},${at.getY()},${at.getZ()}`);
}

/** A section of data/climb-links.json that is keyed by loc id, without its comment. */
function byLocId(section) {
  return new Map(Object.entries(require("./data/climb-links.json")[section] ?? {})
    .filter(([id]) => /^\d+$/.test(id))
    .map(([id, value]) => [Number(id), value]));
}

const CLIMB_MESSAGES = byLocId("messages");
const CLIMB_SPAM_MESSAGES = byLocId("spamMessages");
const CLIMB_TIMINGS = byLocId("timings");
const USUAL_TIMING = Object.freeze({});

/**
 * What climbing loc `id` in `direction` says as the player lands: { text, spam }, or null. `spam` is the channel live
 * sends it on. The middle of a flight has a line for each way.
 */
function message(id, direction) {
  const spam = CLIMB_SPAM_MESSAGES.has(id);
  const line = spam ? CLIMB_SPAM_MESSAGES.get(id) : CLIMB_MESSAGES.get(id);
  if (!line) return null;
  return { text: typeof line === "string" ? line : line[direction === UP ? "up" : "down"], spam };
}

/**
 * How live climbs loc `id` where that isn't the usual way: { animation, arriveDelay, landAfter }, each only when it
 * differs. `animation` is an id, or false for none; `landAfter` is the ticks from the animation to the landing.
 */
function timing(id) {
  return CLIMB_TIMINGS.get(id) ?? USUAL_TIMING;
}

function options(id) {
  return (ObjectDefinition.forId(id)?.getInteractions?.() ?? []).filter(Boolean).map((option) => option.toLowerCase());
}

function climbs(id, direction) {
  const wanted = direction === UP ? UP_OPTIONS : DOWN_OPTIONS;
  return options(id).some((option) => wanted.has(option));
}

/** Tiles an object covers: its size, turned with its rotation. */
function footprint(object) {
  const def = ObjectDefinition.forId(object.getId());
  const turned = (object.getFace() & 1) === 1;
  const width = Math.max(1, turned ? def.getSizeY() : def.getSizeX());
  const length = Math.max(1, turned ? def.getSizeX() : def.getSizeY());
  return { x: object.getLocation().getX(), y: object.getLocation().getY(), width, length };
}

function distanceToFootprint(x, y, area) {
  const dx = Math.max(area.x - x, 0, x - (area.x + area.width - 1));
  const dy = Math.max(area.y - y, 0, y - (area.y + area.length - 1));
  return Math.max(dx, dy);
}

function loadedRegion(x, y) {
  return RegionManager.getRegionid(RegionManager.regionIdForTile(x, y));
}

// Normal clipping access loads regions. Public inspection supplies this loaded-only view instead.
const LOADED_CLIPPING = {
  hasClip: () => true,
  getClip: tile => {
    const region = loadedRegion(tile.getX(), tile.getY());
    return region?.isLoaded() ? region.getClip(tile.getX(), tile.getY(), tile.getZ()) : -1;
  },
};

function objectsAround(x, y, z, radius, loadMaps = true) {
  if (z < 0 || z > MAX_PLANE) return [];
  if (loadMaps) RegionManager.loadMapFiles(x, y);
  const found = [];
  for (let dx = -radius; dx <= radius; dx++) {
    for (let dy = -radius; dy <= radius; dy++) {
      if (!loadMaps && !loadedRegion(x + dx, y + dy)?.isLoaded()) continue;
      for (const object of MapObjects.mapObjects.get(MapObjects.getHash(x + dx, y + dy, z)) ?? []) found.push(object);
    }
  }
  return found;
}

/** Objects covering the same footprint as `object` on `z` (not a broad search). */
function objectsOnFootprint(object, z, loadMaps) {
  const area = footprint(object);
  const found = [];
  const seen = new Set();
  for (let x = area.x; x < area.x + area.width; x++) {
    for (let y = area.y; y < area.y + area.length; y++) {
      for (const candidate of objectsAround(x, y, z, 0, loadMaps)) {
        const key = `${candidate.getId()}:${candidate.getLocation().getX()},${candidate.getLocation().getY()},${z}`;
        if (seen.has(key)) continue;
        seen.add(key);
        found.push(candidate);
      }
    }
  }
  return found;
}

function objectName(id) {
  return ObjectDefinition.forId(id)?.getName?.() ?? null;
}

/**
 * A decorative/inert segment of the same climb (e.g. Goblin Village's middle ladder on
 * plane 1, which has no Climb option) sitting exactly in the clicked object's column.
 * Only an actual same-name, non-climbable object unlocks skipping that plane; a missing
 * floor or another kind of object never does.
 */
function inertSameColumnSegment(object, z, loadMaps) {
  const name = objectName(object.getId());
  if (!name) return null;
  return objectsOnFootprint(object, z, loadMaps).find((candidate) =>
    objectName(candidate.getId()) === name
    && !climbs(candidate.getId(), UP)
    && !climbs(candidate.getId(), DOWN)
  ) ?? null;
}

/**
 * The object at the other end of `object` going `direction`: one that climbs back the other
 * way, on the next plane around the object, else underground (or back up from it).
 */
function otherEnd(object, direction, loadMaps = true) {
  const from = object.getLocation();
  const links = declaredLinks(object);
  if (links) {
    // Declared one way only: the other way leads nowhere.
    const declared = links[direction];
    if (!declared) return null;
    return objectsAround(declared.x, declared.y, declared.z, 0, loadMaps)
      .find((candidate) => candidate.getId() === declared.id) ?? null;
  }
  const area = footprint(object);
  const nearest = (candidates, x, y) => candidates
    .filter((candidate) => climbs(candidate.getId(), -direction))
    .sort((a, b) => distanceToFootprint(x, y, footprint(a)) - distanceToFootprint(x, y, footprint(b)))[0] ?? null;
  const centreX = area.x + (area.width >> 1);
  const centreY = area.y + (area.length >> 1);
  const sameColumn = () => {
    let z = from.getZ() + direction;
    if (z < 0 || z > MAX_PLANE) return null;
    const first = nearest(objectsAround(centreX, centreY, z, SEARCH_RADIUS + 1, loadMaps), centreX, centreY);
    if (first) return first;
    if (!inertSameColumnSegment(object, z, loadMaps)) return null;
    // Follow a chain of same-column, same-name inert segments (bounded by the planes).
    for (;;) {
      z += direction;
      if (z < 0 || z > MAX_PLANE) return null;
      const end = nearest(objectsOnFootprint(object, z, loadMaps), centreX, centreY);
      if (end) return end;
      if (!inertSameColumnSegment(object, z, loadMaps)) return null;
    }
  };
  const underground = (y) => nearest(objectsAround(centreX, y, 0, SEARCH_RADIUS, loadMaps), centreX, y);
  // Going up from underground, the surface comes first; going down from the ground floor,
  // there is no plane below, only the underground.
  if (direction === UP && from.getY() >= UNDERGROUND_OFFSET) {
    return underground(centreY - UNDERGROUND_OFFSET) ?? sameColumn();
  }
  if (direction === DOWN && from.getZ() === 0) {
    return from.getY() < UNDERGROUND_OFFSET ? underground(centreY + UNDERGROUND_OFFSET) : null;
  }
  return sameColumn();
}

/** An object with a plain "Climb" and no option that names a direction. */
function climbsUnnamed(id) {
  const own = options(id).filter((option) => UP_OPTIONS.has(option) || DOWN_OPTIONS.has(option));
  return own.length > 0 && own.every((option) => option === "climb");
}

/**
 * The directions `object` really leads in. A plain "Climb" is looked for both ways, and the search
 * then also reaches the next flight's stairs a few tiles off, so an end counts only when it leads
 * back to the object.
 */
function directions(object, loadMaps = true) {
  return [UP, DOWN].filter((direction) => {
    const end = climbs(object.getId(), direction) ? otherEnd(object, direction, loadMaps) : null;
    const back = end ? otherEnd(end, -direction, loadMaps) : null;
    return back?.getId() === object.getId() && back.getLocation().equals(object.getLocation());
  });
}

/** Whether a player on `tile` can take a step off it (some neighbour is walkable and not walled off). */
function canStepOff(tile, privateArea) {
  return !RegionManager.blockedNorth(tile, privateArea) || !RegionManager.blockedEast(tile, privateArea)
    || !RegionManager.blockedSouth(tile, privateArea) || !RegionManager.blockedWest(tile, privateArea);
}

/**
 * Walkable tiles next to `object` from which it can be used, nearest to `hint` first. A tile the
 * player could not step off is used only when there is no other: the head of a walled staircase
 * (Braindeath Island's brewery, issue #6499) has a one-tile pocket beside it that the climber would
 * be stuck in.
 */
function landingTile(object, hint, privateArea, loadMaps = true) {
  if (!loadMaps) privateArea = LOADED_CLIPPING;
  const def = ObjectDefinition.forId(object.getId());
  const area = footprint(object);
  const z = object.getLocation().getZ();
  const candidates = [];
  for (let x = area.x - 1; x <= area.x + area.width; x++) {
    for (let y = area.y - 1; y <= area.y + area.length; y++) {
      if (distanceToFootprint(x, y, area) !== 1) continue;
      const tile = new Location(x, y, z);
      if (RegionManager.blocked(tile, privateArea)) continue;
      const standIn = { getLocation: () => tile, getSize: () => 1, getPrivateArea: () => privateArea };
      const reaches = PathFinder.reachedObject(standIn, area.x, area.y, def.getSizeX(), def.getSizeY(),
        object.getFace(), object.getType(), def.getBlockingMask());
      if (reaches) candidates.push(tile);
    }
  }
  const away = (tile) => Math.abs(tile.getX() - hint.x) + Math.abs(tile.getY() - hint.y);
  const open = candidates.filter((tile) => canStepOff(tile, privateArea));
  const usable = open.length ? open : candidates;
  usable.sort((a, b) => away(a) - away(b));
  return usable[0] ?? null;
}

/**
 * Where climbing `object` (`direction` UP or DOWN, `toEnd` for Top-floor / Bottom-floor) puts a
 * player standing on `from`, or null when the map has nothing at the other end.
 */
function destination(object, direction, from, privateArea = null, toEnd = false, loadMaps = true) {
  if (!object || !climbs(object.getId(), direction)) return null;
  // A declared landing wins over the nearest tile: where the captured climb puts the player.
  let landing = declaredLinks(object)?.[direction]?.landing;
  let end = landing && !toEnd ? null : otherEnd(object, direction, loadMaps);
  // Top-floor / Bottom-floor: keep going while the next end climbs on in the same direction.
  for (let floors = 0; toEnd && end && floors < MAX_PLANE && climbs(end.getId(), direction); floors++) {
    const next = otherEnd(end, direction, loadMaps);
    if (!next) break;
    landing = declaredLinks(end)?.[direction]?.landing;
    end = next;
  }
  if (landing) {
    const { x, y, z } = landing;
    return loadMaps || loadedRegion(x, y)?.isLoaded() ? new Location(x, y, z) : null;
  }
  if (!end) return null;
  const shift = end.getLocation().getY() - object.getLocation().getY();
  const hint = { x: from.getX(), y: from.getY() + (Math.abs(shift) >= UNDERGROUND_OFFSET / 2 ? shift : 0) };
  return landingTile(end, hint, privateArea, loadMaps);
}

/**
 * Crossing a gangplank ("Cross" on both halves): from the dock (plane 0) onto the ship's deck
 * above it, or back. The other half is the gangplank of the same name on the other plane beside
 * it; the landing carries on in the direction of travel, onto the deck or back onto the dock.
 */
function crossDestination(object, privateArea = null, loadMaps = true) {
  if (!object || !options(object.getId()).includes("cross")) return null;
  const from = object.getLocation();
  const plane = from.getZ() === 0 ? 1 : from.getZ() - 1;
  const name = ObjectDefinition.forId(object.getId()).getName();
  const end = objectsAround(from.getX(), from.getY(), plane, GANGPLANK_RADIUS, loadMaps)
    .filter((candidate) => ObjectDefinition.forId(candidate.getId()).getName() === name && options(candidate.getId()).includes("cross"))
    .sort((a, b) => distanceToFootprint(from.getX(), from.getY(), footprint(a)) - distanceToFootprint(from.getX(), from.getY(), footprint(b)))[0];
  if (!end) return null;
  const stepX = Math.sign(end.getLocation().getX() - from.getX());
  const stepY = Math.sign(end.getLocation().getY() - from.getY());
  const hint = { x: end.getLocation().getX() + stepX * 3, y: end.getLocation().getY() + stepY * 3 };
  return landingTile(end, hint, privateArea, loadMaps);
}

module.exports = { destination, crossDestination, otherEnd, landingTile, climbs, climbsUnnamed, directions, message, timing, UP, DOWN };
