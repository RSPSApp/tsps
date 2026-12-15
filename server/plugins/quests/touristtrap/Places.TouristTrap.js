"use strict";

/** The Desert Mining Camp's places, as the map's clipping closes them off. Each is a plugin zone. */
const CAMP = { minX: 3274, maxX: 3305, minY: 3014, maxY: 3037, levels: [0, 1] };
const MINE = { minX: 3265, maxX: 3330, minY: 9405, maxY: 9470, levels: [0] };
/** Captain Siad's cell, and the yard and ledge its window leads to: no guard comes here. */
const CELL = { minX: 3284, maxX: 3287, minY: 3032, maxY: 3037, levels: [0] };
const ESCAPE_ROUTE = [
  { minX: 3279, maxX: 3283, minY: 3032, maxY: 3040, levels: [0] },
  { minX: 3273, maxX: 3278, minY: 3035, maxY: 3040, levels: [0] },
];
/** The punishment mine behind the gate at 3292,9434-9435. */
const PRISON_MINE = { minX: 3283, maxX: 3292, minY: 9427, maxY: 9454, levels: [0] };

function inside(place, location) {
  const x = location.getX();
  const y = location.getY();
  return x >= place.minX && x <= place.maxX && y >= place.minY && y <= place.maxY
    && place.levels.includes(location.getZ());
}

const inCell = (location) => inside(CELL, location);
const inPrisonMine = (location) => inside(PRISON_MINE, location);
const inMine = (location) => inside(MINE, location) && !inPrisonMine(location);
const inCamp = (location) => inside(CAMP, location) && !inCell(location)
  && !ESCAPE_ROUTE.some((place) => inside(place, location));
/** Anywhere in the camp or the mine, guarded or not. */
const onGrounds = (location) => inside(CAMP, location) || inside(MINE, location);

module.exports = { CAMP, MINE, inCell, inPrisonMine, inMine, inCamp, onGrounds };
