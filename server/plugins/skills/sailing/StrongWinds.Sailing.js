/**
 * Strong winds, the commonest ocean encounter (Wiki: Strong winds, Ocean encounters; 49 caught winds and about 60 missed
 * ones in 24 rsprox recordings, rev 231-235, e.g. 235/939 t705-730). ClueTurtle.Sailing rolls the encounters.
 *
 * - They blow over 7x7 tiles for 100 ticks: each tick 1 to 3 gusts on one of the tiles, low, medium or high alike, gone
 *   3 ticks later. Sound 10969 comes a tick before the first.
 * - A boat with its sails set that touches them catches them: "Some strong winds are catching the sails!" From the next
 *   tick they blow around the boat, high gusts only, until "The strong winds have died down." 16 or 17 ticks on. What
 *   they do to the sails is Trim.Helm's.
 * Ours: the recordings don't hold the boat's tile, so how near counts as touching is a guess (the hull over the area),
 * as are the winds' direction (random), that only the player they came for catches them, and that a Barracuda Trial has
 * none.
 */
const Trim = require("./Trim.Helm");
const { playSound } = require("./SailingContent.Sailing");
const seaCommon = require("./seacombat/Common.SeaCombat");
const { runs: trialRuns } = require("./barracudatrials/Common.BarracudaTrials");

const GUSTS = Object.freeze([15117, 15118, 15119]); // low, medium, high
const HIGH_GUST = 15119;
const GUST_ANIMATION = 13179; // sailing_windgust01
const GUST_LIFETIME = 3;
const MAX_GUSTS = 3;
const AREA_RADIUS = 3;
const LIFETIME_TICKS = 100;
/** How far a gust turns off the winds' direction (of 2048; the recorded winds span 340 to 815). */
const ANGLE_SPREAD = 400;
const SOUND_ENCOUNTER = 10969;
const TILE_ATTEMPTS = 4;
const CAUGHT = "Some strong winds are catching the sails!";

let api;
let core;
/** `{ owner, x, y, z, angle, age, boat }`: `boat` once caught. */
const areas = new Set();
/** gust npc -> ticks left. */
const gusts = new Map();

function spawn(player, tile, random = Math.random) {
  const area = { owner: player, x: tile.x, y: tile.y, z: tile.z, angle: Math.floor(random() * 2048), age: 0, boat: undefined };
  areas.add(area);
  playSound(player, SOUND_ENCOUNTER);
  return area;
}

function touches(area, boat) {
  if (boat.level !== area.z) return false;
  const hull = seaCommon.hullTiles(boat);
  const tiles = hull.length ? hull : [{ x: boat.tileX, y: boat.tileY }];
  return tiles.some((tile) => Math.abs(tile.x - area.x) <= AREA_RADIUS && Math.abs(tile.y - area.y) <= AREA_RADIUS);
}

function blow(area, random) {
  const offset = () => Math.floor(random() * (AREA_RADIUS * 2 + 1)) - AREA_RADIUS;
  for (let attempt = 0; attempt < TILE_ATTEMPTS; attempt++) {
    const x = area.x + offset();
    const y = area.y + offset();
    if (!core.BoatManager.isSailable(x, y, area.z)) continue;
    const count = 1 + Math.floor(random() * MAX_GUSTS);
    for (let i = 0; i < count; i++) {
      const id = area.boat ? HIGH_GUST : GUSTS[Math.floor(random() * GUSTS.length)];
      const npc = api.spawnNpc({ id, x, y, z: area.z, wanderRadius: 0 });
      if (!npc) continue;
      npc.setFaceAngle(Math.round(area.angle + (random() * 2 - 1) * ANGLE_SPREAD));
      npc.performAnimation(new core.Animation(GUST_ANIMATION));
      gusts.set(npc, GUST_LIFETIME);
    }
    return;
  }
}

/** The boat the winds came for, when it can catch them now. */
function catcher(area) {
  if (trialRuns.has(area.owner)) return undefined;
  const boat = core.Sailing.instanceAboard(area.owner);
  return boat && Trim.sailsUp(boat) && touches(area, boat) ? boat : undefined;
}

function onTick(random = Math.random) {
  for (const [npc, left] of gusts) {
    if (npc.isRegistered?.() && left > 1) {
      gusts.set(npc, left - 1);
      continue;
    }
    gusts.delete(npc);
    if (npc.isRegistered?.()) core.World.getRemoveNPCQueue().push(npc);
  }
  for (const area of areas) {
    if (area.boat) {
      if (!Trim.inStrongWinds(area.boat) || core.Sailing.instanceAboard(area.owner) !== area.boat) {
        areas.delete(area);
        continue;
      }
      Object.assign(area, { x: area.boat.tileX, y: area.boat.tileY, z: area.boat.level, angle: area.boat.angle });
      blow(area, random);
      continue;
    }
    if (++area.age > LIFETIME_TICKS) {
      areas.delete(area);
      continue;
    }
    const boat = catcher(area);
    if (!boat) {
      blow(area, random);
      continue;
    }
    area.boat = boat;
    area.owner.sendMessage(CAUGHT);
    Trim.startStrongWinds(boat);
  }
}

module.exports = {
  GUSTS,
  LIFETIME_TICKS,
  CAUGHT,
  areas,
  gusts,
  spawn,
  onTick,
  attach(pluginApi) {
    api = pluginApi;
    core = api.core;
  },
};
