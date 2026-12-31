const NORMAL_TIERS = [
  { interval: 3, shots: 6, styles: ["magic", "ranged"], flight: 5 },
  { interval: 2, shots: 8, styles: ["magic", "ranged"], flight: 5 },
  { interval: 2, shots: 8, styles: ["magic", "ranged", "melee"], flight: 4 },
  { interval: 1, shots: 12, styles: ["magic", "ranged"], flight: 3 },
  { interval: 1, shots: 10, styles: ["magic", "ranged", "melee"], flight: 3 },
  { interval: 1, shots: 10, styles: ["magic", "ranged", "melee"], flight: 2 },
  { interval: 1, shots: 10, styles: ["magic", "ranged", "melee"], flight: 1 },
].map((tier, index) => ({ ...tier, looped: tier.interval === 1, recoveryTicks: index >= 3 ? 6 : 5 }));
// Recovery is additional to the regular attack interval: one-tick volleys leave
// seven ticks between their last shot and the next first shot (2-tick volleys
// do too, because their roar adds two ticks). Awakened opens on the second
// entry of the same list; the remaining seven-entry progression is shared.
/**
 * Desert Treasure II's boss opens with three slower volleys, then goes down the ordinary list (rsprox
 * 1703: 5x4, 5x4, 4x5, 3x6, 2x8, 2x8 with melee, 1x12, then one a tick in all three styles). Its one
 * recorded 2x8 with melee ends as the one-tick volleys do.
 */
const QUEST_TIERS = [
  ...[[5, 4], [5, 4], [4, 5]].map(([interval, shots]) => ({ ...NORMAL_TIERS[0], interval, shots })),
  ...NORMAL_TIERS,
].map(tier => tier.interval === 2 && tier.styles.includes("melee") ? { ...tier, looped: true, recoveryTicks: 6 } : tier);
const AWAKENED_START_TIER = 1;
const tiers = quest => quest ? QUEST_TIERS : NORMAL_TIERS;
const lastTier = (quest = false) => tiers(quest).length - 1;
const startTier = (awakened = false) => awakened ? AWAKENED_START_TIER : 0;
const volley = (tier, quest = false) => tiers(quest)[Math.max(0, Math.min(lastTier(quest), tier))];
const nextTier = (tier, quest = false) => Math.min(lastTier(quest), tier + 1);
/**
 * Tier after a wound-hit special: the number of stuns this fight, capped at tier 2 (the
 * 2x8 volley with melee). Live: one stun -> tier 1 (409, 992, 1211, 1621, 1846), two or three
 * -> tier 2 (515, 1967, 2057 after 3 stuns). The quest keeps its own tier list.
 */
const resetTier = (stuns, quest = false) => Math.min(quest ? lastTier(true) : 2, Math.max(1, stuns));
const key = ([x, y]) => `${x},${y}`;
const distance = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
const inAura = (centre, tile, awakened) => distance(centre, tile) <= (awakened ? 3 : 2);
// The player's glow/tint stays the normal 5x5 even when the awakened prayer-block aura is 7x7 (public packets).
const inGlow = (centre, tile) => distance(centre, tile) <= 2;

/** 8-way directions clockwise from north: Direction name and its tile step. */
const DIRECTIONS = [
  { name: "NORTH", dx: 0, dy: 1 }, { name: "NORTH_EAST", dx: 1, dy: 1 }, { name: "EAST", dx: 1, dy: 0 },
  { name: "SOUTH_EAST", dx: 1, dy: -1 }, { name: "SOUTH", dx: 0, dy: -1 }, { name: "SOUTH_WEST", dx: -1, dy: -1 },
  { name: "WEST", dx: -1, dy: 0 }, { name: "NORTH_WEST", dx: -1, dy: 1 },
];
const bearing = (dx, dy) => (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360;
/**
 * The Leviathan's spawn facing: the 8-way direction from `origin` to the player's tile, 45° sectors.
 * Fitted to live: 310 of 311 respawns match from origin 2082,6372 (the one exception is rsprox
 * 234/03285 tick 17619, north where north-west was predicted), and the entry spawns face west
 * (face_coord 2064,6369) as the player arrives at 2071,6368 (rsprox 1703, 100, 550, 555, 1751).
 */
function spawnFacing(tile, origin) {
  const dx = tile[0] - origin[0], dy = tile[1] - origin[1];
  if (!dx && !dy) return DIRECTIONS[0];
  return DIRECTIONS[Math.floor(((bearing(dx, dy) + 22.5) % 360) / 45)];
}
/** The line between a straight and a diagonal sector starts this many tiles out from the centre and runs `across` for `along`. */
const SECTOR = { out: 2, across: 2, along: 3 };
/** A shot from this many sectors round from where the player cast the stun hits the wound. */
const REAR_SECTORS = 3;
/**
 * leviathan_sector varbit (15070): 0 north, clockwise through 7 north-west, measured from the arena
 * centre. All 1,037 live updates fit, on the player's tile at the start of the tick (rsprox 1703, 100,
 * 550, 555, 1750, 1751, 1754, 788, 3285 and three main-game recordings).
 */
function sector(tile, centre) {
  const dx = tile[0] - centre[0], dy = tile[1] - centre[1], adx = Math.abs(dx), ady = Math.abs(dy);
  if (!adx && !ady) return 0;
  if (SECTOR.along * Math.min(adx, ady) > SECTOR.across * (Math.max(adx, ady) - SECTOR.out)) {
    if (dx > 0) return dy > 0 ? 1 : 3;
    return dy > 0 ? 7 : 5;
  }
  if (adx > ady) return dx > 0 ? 2 : 6;
  return dy > 0 ? 0 : 4;
}
/**
 * Whether a shot fired in one sector hits the wound of a boss stunned from another: 40 of 40 main-game shots at the
 * stunned boss (3 or 4 sectors round: 33 wounds; 1 or 2: 7 capped hits). No angle separates them: 107 degrees round hit
 * the wound and 135 did not.
 */
function behind(stunSector, shotSector) {
  const apart = Math.abs(stunSector - shotSector);
  return Math.min(apart, 8 - apart) >= REAR_SECTORS;
}
/**
 * The tiles a line of sight passes between two tiles, both left out: from the middle of `from`, a tile at a time along the
 * longer side (north to south when they are equal), with the shorter side kept in 65536ths of a tile. Where it crosses to
 * the next row within a step, both tiles count.
 */
function sight(from, to) {
  const d = [to[0] - from[0], to[1] - from[1]];
  const along = Math.abs(d[0]) > Math.abs(d[1]) ? 0 : 1, side = 1 - along, steps = Math.abs(d[along]);
  if (!steps) return [];
  const slope = Math.trunc(d[side] * 65536 / steps), out = [];
  let at = from[side] * 65536 + 32768 - (d[side] < 0 ? 1 : 0);
  for (let step = 1; step <= steps; step++) {
    const entered = Math.floor(at / 65536), left = Math.floor((at + slope) / 65536);
    at += slope;
    for (const across of entered === left ? [entered] : [entered, left]) {
      const tile = [];
      tile[along] = from[along] + Math.sign(d[along]) * step; tile[side] = across;
      if (tile[0] !== to[0] || tile[1] !== to[1]) out.push(tile);
    }
  }
  return out;
}
/**
 * Whether rubble shelters a tile from the smoke blast: any on the line of sight from the pool's centre out to it. The blast
 * draws a graphic on each tile it reaches, and this gives all 5,562 tiles of the 18 main-game blasts. The line is not the
 * same walked from the player to the boss.
 */
const covered = (from, to, blockers) => sight(from, to).some(tile => blockers.has(key(tile)));
/** The beam's 20 recorded directions are the 18-degree grid 9 + 18k clockwise from north. */
const beamIndex = k => ((k % 20) + 20) % 20;
/** The first beam: the grid direction just behind the spin facing (strictly below bearing - 9 degrees). */
const beamFirstIndex = degrees => beamIndex(Math.ceil((degrees - 18) / 18) - 1);
/** The grid direction nearest a bearing, ties to the lower (anticlockwise) one. */
const beamNearestIndex = degrees => beamIndex(Math.ceil((degrees - 18) / 18));
/** One 18-degree step from the current direction toward the nearest, or hold when already on it. */
function turnBeam(index, nearest) {
  if (nearest === index) return index;
  return beamIndex(index + (beamIndex(nearest - index) < 10 ? 1 : -1));
}
module.exports = { volley, nextTier, resetTier, startTier, key, distance, inAura, inGlow, spawnFacing, sector, SECTOR, REAR_SECTORS, DIRECTIONS, behind, sight, covered, beamFirstIndex, beamNearestIndex, turnBeam };
