"use strict";

/**
 * The Chasm of Fire's two infernal shale deposits (Wiki: Infernal shale deposit, revision 15312931): "Two deposits are
 * located close together in the mine, with only one of them being minable at a time. The minable deposit alternates
 * regularly every 4.5 to 5 minutes." The map places the minable one (56362, crimson_lovakite_large_active) at 1469,10090
 * and the depleted one (56363, crimson_lovakite_large_inactive, no option) at 1467,10098; they swap every 450-500 ticks.
 * A miner at the deposit that goes is stopped by the Mining loop, which finds no rock there.
 * shortcut: no recording shows the swap, so it is a plain loc change with no sound or animation.
 */
const { createMovingRock } = require("./MovingRock.Mining");

const SPOTS = [
  { x: 1469, y: 10090 },
  { x: 1467, y: 10098 },
];
const DEPOSIT_ID = 56362;
const DEPLETED_ID = 56363;
const MIN_TICKS = 450;
const MAX_TICKS = 500;

module.exports = createMovingRock({
  spots: SPOTS, activeId: DEPOSIT_ID, idleId: DEPLETED_ID, z: 0, minTicks: MIN_TICKS, maxTicks: MAX_TICKS, initial: SPOTS[0],
});
