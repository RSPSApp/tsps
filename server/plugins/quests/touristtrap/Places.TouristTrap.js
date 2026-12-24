"use strict";

const { heat: HEAT, towns: TOWNS } = require("../../areas/data/desert-heat.json");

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

/**
 * Below the Kharidian Desert, by map square (64 x 64 tiles): the dungeons its Wiki page lists, and what lies inside or
 * under the areas it lists. The Chasm of Tears (50,148) is mapped among them, but is Misthalin's.
 */
const DESERT_DUNGEONS = {
  "Ancient Pyramid": ["43,77", "44,77", "45,77", "50,145"],
  "Ancient Vault": ["49,100", "51,100"],
  "Desert eagle's eyrie, by Uzer": ["53,149"],
  "Desert Mining Camp": ["51,147"],
  "Enakhra's Temple": ["48,145"],
  "Genie's cave, Nardah": ["52,145"],
  "Kalphite Cave": ["51,148", "51,149", "52,148"],
  "Kalphite Lair": ["54,148"],
  "Pyramid Plunder": ["30,69"],
  "Ruins of Uzer": ["42,76"],
  "Scabaras Dungeon": ["52,144", "53,144"],
  "Smoke Dungeon": ["49,146", "50,146", "51,146"],
  "Sophanem Dungeon, bank and pyramid": ["33,68", "35,67", "37,66", "43,80", "51,143", "51,144"],
  "Tombs of Amascut": ["52,142"],
  "Water Ravine Dungeon": ["52,149"],
};
const DESERT_SQUARES = new Set(Object.values(DESERT_DUNGEONS).flat());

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
/**
 * The boxes of the desert's heat, on any floor, or a dungeon below them. The desert's towns lie inside those boxes and
 * count, Al Kharid lies outside; Tutorial Island's east side is the one place in them that is not the desert.
 */
function inDesert(location) {
  const x = location.getX();
  const y = location.getY();
  const inBox = ([minX, maxX, minY, maxY]) => x >= minX && x <= maxX && y >= minY && y <= maxY;
  return HEAT.boxes.some(inBox) && !inBox(TOWNS.boxes["Tutorial Island"]) || DESERT_SQUARES.has(`${x >> 6},${y >> 6}`);
}

module.exports = { CAMP, MINE, inCell, inPrisonMine, inMine, inCamp, inDesert, onGrounds };
