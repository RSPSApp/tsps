"use strict";

/**
 * Ancient essence crystals in the Ghorrock Dungeon mine (Wiki: Ancient essence crystals).
 *
 * The map places only the empty "Wall" (loc 46702) at the mine's three spots. Wiki: "Only one spot
 * will be active at a time, switching between two other nearby spots randomly with 60 to 90 seconds
 * between each movement." So one wall at a time is swapped for the crystals (loc 46701, the wall's own
 * rotation) and moves to a random one of the other two every 100-150 ticks. A miner at the spot it leaves
 * is stopped by the Mining loop, which finds no rock there.
 * shortcut: no capture shows the move, so the swap is a plain loc change with no sound or animation.
 */
const { createMovingRock } = require("./MovingRock.Mining");

const SPOTS = [
  { x: 2908, y: 10311, face: 3 },
  { x: 2915, y: 10311, face: 0 },
  { x: 2912, y: 10307, face: 1 },
];
// Cache locs (Wiki: Ancient essence crystals, Wall).
const CRYSTALS_ID = 46701;
const WALL_ID = 46702;
const MIN_TICKS = 100;
const MAX_TICKS = 150;
// Wiki: 1-2 essence at 75-77 Mining, 2-3 at 78-89, 3-4 from 90.
const AMOUNT_BY_LEVEL = [
  { from: 90, min: 3, max: 4 },
  { from: 78, min: 2, max: 3 },
  { from: 75, min: 1, max: 2 },
];

/** The essence a success gives at this visible Mining level. */
function essenceAmount(level, random = Math.random) {
  const band = AMOUNT_BY_LEVEL.find(({ from }) => level >= from) ?? AMOUNT_BY_LEVEL.at(-1);
  return band.min + Math.floor(random() * (band.max - band.min + 1));
}

const crystals = createMovingRock({
  spots: SPOTS, activeId: CRYSTALS_ID, idleId: WALL_ID, z: 0, minTicks: MIN_TICKS, maxTicks: MAX_TICKS,
});

module.exports = { attach: crystals.attach, essenceAmount, _test: crystals._test };
