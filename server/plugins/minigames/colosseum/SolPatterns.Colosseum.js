"use strict";

/**
 * The tiles Sol Heredit's attacks cover, inside the gladiators' barricade.
 *
 * Wiki ("Fortis Colosseum/Strategies", Sol Heredit):
 * - Spear 1: 5x6 (under him and the row in front) with two lines towards the player.
 * - Spear 2: 5x5 under him with three lines towards the player.
 * - Shield 1: a safe ring at 9x9; Shield 2's safe ring is at 11x11.
 * - The barricade keeps the fight inside the four pillars.
 * Offline_Scape: where each line starts for each direction, the 7x7 under him for Spear 2 at a
 * diagonal, and the barricade's corners (1817, 3099)-(1832, 3114).
 *
 * Capture (R1, 23 shields and 30 spears of the 445-tick fight; the diagonal spear's three-tile lines and the
 * shield's reach of 10 below come from 394 shields and 641 spears of 15 more captures): the Wiki's 4-tile spear lines
 * are wrong - each line runs 8 tiles, from the block to the barricade (the spear at t4930 has a
 * 5x6 block and two 8-tile lines, 44 tiles). The shield covers every row of the arena up to 10 from
 * him, not a 15x15 around him: 152-169 tiles per slam, and the only tiles never covered across all 23 are
 * the arena's four corners (particle scatter). Its safe tiles are the ring at Chebyshev distance 4
 * (shield 1) or 5 (shield 2) from his centre - the 9x9 and 11x11 rings the Wiki names - which the
 * capture's missing tiles match exactly (t4950: the 32-tile ring at distance 4 around (1825,3109);
 * t5275/t5353: the 40-tile ring at distance 5).
 */

/** Where the fight happens: inside the barricade. */
const ARENA = { minX: 1818, maxX: 1831, minY: 3100, maxY: 3113 };
/** The barricade's corners; its locs run along the edges between the pillars. */
const BARRICADE = { minX: 1817, maxX: 1832, minY: 3099, maxY: 3114 };
const SIZE = 5;
const LINE = 8;
/** How far from his centre a slam reaches: 394 of 394 recorded shields stop at Chebyshev 10 (12 tiles of the arena lie beyond it when he stands near an edge). */
const SHIELD_REACH = 10;
const SHIELD_SAFE_RING = [4, 5];

const DIRECTIONS = {
  N: [0, 1], NE: [1, 1], E: [1, 0], SE: [1, -1], S: [0, -1], SW: [-1, -1], W: [-1, 0], NW: [-1, 1],
};

/**
 * From Sol's south-west tile, per direction: the row in front (cardinal only, as
 * [fromX, fromY, toX, toY), exclusive ends) and where Spear 1's and Spear 2's lines start.
 */
const SPEAR = {
  W: { strip: [-1, 0, 0, 5], first: [[-2, 1], [-2, 3]], second: [[-2, 0], [-2, 2], [-2, 4]] },
  E: { strip: [5, 0, 6, 5], first: [[6, 1], [6, 3]], second: [[6, 0], [6, 2], [6, 4]] },
  N: { strip: [0, 5, 5, 6], first: [[1, 6], [3, 6]], second: [[0, 6], [2, 6], [4, 6]] },
  S: { strip: [0, -1, 5, 0], first: [[1, -2], [3, -2]], second: [[0, -2], [2, -2], [4, -2]] },
};

function inside(x, y) {
  return x >= ARENA.minX && x <= ARENA.maxX && y >= ARENA.minY && y <= ARENA.maxY;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/** Which way the player is from Sol's nearest tile. */
function directionTo(sol, player) {
  const closestX = clamp(player.x, sol.x, sol.x + SIZE - 1);
  const closestY = clamp(player.y, sol.y, sol.y + SIZE - 1);
  const dx = Math.sign(player.x - closestX);
  const dy = Math.sign(player.y - closestY);
  return Object.keys(DIRECTIONS).find((key) => DIRECTIONS[key][0] === dx && DIRECTIONS[key][1] === dy) ?? "NW";
}

/**
 * Every tile of a filled square by ring around a centre, as { x, y, ring }: the ring sets when its
 * smoke shows. (Hazards' `squareRing` is the perimeter walker, for the Solarflare orbs.)
 */
function square(centreX, centreY, radius, skipRing = -1) {
  const tiles = [];
  for (let dx = -radius; dx <= radius; dx++) {
    for (let dy = -radius; dy <= radius; dy++) {
      const ring = Math.max(Math.abs(dx), Math.abs(dy));
      if (ring === skipRing) continue;
      const x = centreX + dx;
      const y = centreY + dy;
      if (inside(x, y)) tiles.push({ x, y, ring });
    }
  }
  return tiles;
}

/** A line from `start` heading `direction`, stopping at the barricade. */
function line([x, y], [dx, dy], ring) {
  const tiles = [];
  for (let n = 0; n < LINE && inside(x + dx * n, y + dy * n); n++) tiles.push({ x: x + dx * n, y: y + dy * n, ring: ring + n });
  return tiles;
}

/**
 * A diagonal spear's lines: three tiles each, from the aimed corner outward (Spear 1 flanks the corner's diagonal, Spear 2 takes
 * it and both lines three tiles out). Of the 65 spears with the player off a corner (rsprox.net 3285, a Grid Master world, and
 * 15 Leagues VI captures) this shape matches the smoke's tile set exactly on all 65, the 8-tile diagonal lines on 6. No normal-world
 * capture has a corner spear: the Wiki's 4x1 lines give no diagonal shape, and its 4 is not what a normal world draws for the
 * cardinal lines either (8 tiles, above). Change DIAGONAL_LINE if a normal-world capture shows otherwise.
 */
const DIAGONAL_LINE = 3;
const DIAGONAL_OFFSETS = { first: [-1, 1], second: [-3, 0, 3] };

function diagonalLines(sol, key, second, ring) {
  const signX = key.includes("E") ? 1 : -1;
  const signY = key.includes("N") ? 1 : -1;
  const cornerX = sol.x + (signX > 0 ? SIZE - 1 : 0);
  const cornerY = sol.y + (signY > 0 ? SIZE - 1 : 0);
  const tiles = [];
  for (const offset of second ? DIAGONAL_OFFSETS.second : DIAGONAL_OFFSETS.first) {
    for (let step = 1; step <= DIAGONAL_LINE; step++) {
      const outX = offset >= 0 ? step : step + offset;
      const outY = offset >= 0 ? step - offset : step;
      const x = cornerX + signX * outX;
      const y = cornerY + signY * outY;
      if (inside(x, y)) tiles.push({ x, y, ring: ring + step - 1 });
    }
  }
  return tiles;
}

/**
 * Spear 1 or 2, from Sol's south-west tile, towards the player. With the player under him there is no direction: live
 * draws only the 5x5 under him (31 of 31 such spears, the same 25 tiles).
 */
function spear(sol, player, second) {
  return spearTiles(sol, player, second).filter((tile) => !isCorner(tile.x, tile.y));
}

/** The arena's four corner tiles, which no spear or shield covers (a drawn spear or shield that included them was wrong on 3 of 641 spears and all 394 shields). */
function isCorner(x, y) {
  return (x === ARENA.minX || x === ARENA.maxX) && (y === ARENA.minY || y === ARENA.maxY);
}

function spearTiles(sol, player, second) {
  const under = player.x >= sol.x && player.x < sol.x + SIZE && player.y >= sol.y && player.y < sol.y + SIZE;
  if (under) return square(sol.x + 2, sol.y + 2, 2);
  const key = directionTo(sol, player);
  const shape = SPEAR[key];
  const diagonal = key.length === 2;
  const tiles = square(sol.x + 2, sol.y + 2, 2);
  if (diagonal) return tiles.concat(diagonalLines(sol, key, second, 3));
  let ring = 3;
  if (shape.strip) {
    const [fromX, fromY, toX, toY] = shape.strip;
    for (let x = sol.x + fromX; x < sol.x + toX; x++) {
      for (let y = sol.y + fromY; y < sol.y + toY; y++) if (inside(x, y)) tiles.push({ x, y, ring });
    }
    ring++;
  }
  for (const [dx, dy] of second ? shape.second : shape.first) {
    tiles.push(...line([sol.x + dx, sol.y + dy], DIRECTIONS[key], ring));
  }
  return tiles;
}

/**
 * Shield 1 or 2: everything within 10 of his centre but the safe ring (ring 4 is 9x9, ring 5 is 11x11) and the arena's corners; the
 * tile set equals the smoke on 394 of 394 recorded shields (the earlier whole-arena slam was 3-4 corner tiles too many on all of
 * them, and 12 tiles too many on the 10 he threw from near an edge).
 */
function shield(sol, second) {
  return square(sol.x + 2, sol.y + 2, SHIELD_REACH, SHIELD_SAFE_RING[second ? 1 : 0]).filter((tile) => !isCorner(tile.x, tile.y));
}

/** Up to `count` distinct tiles in the 9x9 around the player, kept inside the barricade. */
function sandTargets(player, count, random, taken = () => false) {
  const tiles = [];
  const seen = new Set();
  for (let tries = 0; tiles.length < count && tries < count * 20; tries++) {
    const x = clamp(player.x - 4 + Math.floor(random() * 9), ARENA.minX, ARENA.maxX);
    const y = clamp(player.y - 4 + Math.floor(random() * 9), ARENA.minY, ARENA.maxY);
    const key = `${x},${y}`;
    if (seen.has(key) || taken({ x, y })) continue;
    seen.add(key);
    tiles.push({ x, y });
  }
  return tiles;
}

/** The barricade's tiles: each edge between the pillars, facing in. */
function barricade() {
  const { minX, maxX, minY, maxY } = BARRICADE;
  const tiles = [];
  for (let x = minX + 2; x <= maxX - 2; x++) tiles.push({ x, y: minY, rotation: 2 }, { x, y: maxY, rotation: 0 });
  for (let y = minY + 2; y <= maxY - 2; y++) tiles.push({ x: maxX, y, rotation: 1 }, { x: minX, y, rotation: 3 });
  return tiles;
}

module.exports = { ARENA, BARRICADE, DIRECTIONS, SIZE, inside, directionTo, spear, shield, sandTargets, barricade, line };
/** The shapes themselves, for a player who has learnt them (Facts.Colosseum). */
// `corners`: the arena's own are out of both his swings' way.
module.exports.facts = { arena: ARENA, corners: true, size: SIZE, line: LINE, spear: SPEAR, diagonal: { length: DIAGONAL_LINE, ...DIAGONAL_OFFSETS }, shield: { reach: SHIELD_REACH, safe: SHIELD_SAFE_RING } };
