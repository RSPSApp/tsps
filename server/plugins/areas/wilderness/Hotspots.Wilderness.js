"use strict";

// The Wilderness hotspots (hotspots.json): the places where Wilderness PvP happens. Each is
// `{ id, x, y, radius, f2p? }`: the square of `radius` around x/y, and whether a free-to-play world
// has it. They are facts of the world: the PvP teleports list them, and the scripts that fight
// there (plugins/bot-scripts) add their own settings by id. Nothing here knows about bots.

const fs = require("fs");
const path = require("path");

const FILE = path.join(__dirname, "hotspots.json");

/** The hotspot as the rest of the server reads it: its anchor tile and the square around it. */
function toHotspot(spot) {
  if (!spot?.id || !Number.isInteger(spot.x) || !Number.isInteger(spot.y)) {
    throw new Error(`[hotspots] ${spot?.id ?? "a hotspot"} needs an id and integer x and y`);
  }
  const z = spot.z ?? 0;
  const radius = spot.radius ?? 6;
  return Object.freeze({
    id: spot.id,
    anchor: Object.freeze({ x: spot.x, y: spot.y, z }),
    area: Object.freeze({ minX: spot.x - radius, maxX: spot.x + radius, minY: spot.y - radius, maxY: spot.y + radius, z }),
    f2p: spot.f2p === true,
  });
}

let all = null;
/** Every hotspot, in file order. */
function wildernessHotspots() {
  if (!all) {
    const seen = new Set();
    all = Object.freeze(JSON.parse(fs.readFileSync(FILE, "utf8")).map((spot) => {
      if (seen.has(spot?.id)) throw new Error(`[hotspots] ${spot.id} is listed twice`);
      seen.add(spot.id);
      return toHotspot(spot);
    }));
  }
  return all;
}

/**
 * The hotspots this world has: on a free-to-play world only a free-to-play hotspot whose anchor
 * is in free land. `world` is the core's WorldDefinition (isMembersWorld, isMembersArea).
 */
function wildernessHotspotsOn(world) {
  return wildernessHotspots().filter((hotspot) =>
    (world.isMembersWorld() || hotspot.f2p) && !world.isMembersArea(hotspot.anchor.x, hotspot.anchor.y));
}

module.exports = { wildernessHotspots, wildernessHotspotsOn };
