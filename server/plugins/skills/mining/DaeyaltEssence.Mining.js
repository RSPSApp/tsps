"use strict";

/**
 * The Daeyalt essence mine under Darkmeyer (Wiki: Daeyalt essence mine): three rocks, one active
 * at a time, moving every 55.2-66 seconds. The map places the active rock (39095) at the third
 * spot and the idle one (39094) at the others; rsprox 1862 swaps them 99 ticks apart.
 */
const { createMovingRock } = require("./MovingRock.Mining");

const SPOTS = [
  { x: 3674, y: 9765 },
  { x: 3687, y: 9755 },
  { x: 3671, y: 9750 },
];

module.exports = createMovingRock({
  spots: SPOTS, activeId: 39095, idleId: 39094, z: 2, minTicks: 92, maxTicks: 110, initial: SPOTS[2],
});
