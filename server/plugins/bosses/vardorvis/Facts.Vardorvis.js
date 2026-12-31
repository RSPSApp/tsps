"use strict";

/** The fight's facts as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const Banks = require("../Banks.Bosses");
const data = require("../data/vardorvis.json");

const { DESTINATIONS } = require("../../items/RingOfShadows.plugin");

const { axes, barrier, boss, dash, head, instance, npcs, site, strangle } = data;
const CHUNK_TILES = 8;
/** What the rocks of the way in (`site.entryLoc`) are shown as once Desert Treasure II is complete. */
const ROCKS = 48740;
const TELEPORT = DESTINATIONS.find(({ label }) => label === "The Stranglewood");

// From the rocks on: what lies before them is the open Stranglewood, which the instance copies too.
const minX = site.arrival[0];
const [maxX, minY] = [(instance.sourceChunkX + instance.width) * CHUNK_TILES - 1, instance.sourceChunkY * CHUNK_TILES];

const bossFight = {
  npc: npcs.boss,
  restingStyle: "melee",
  bank: Banks.SEERS_VILLAGE,
  bySpell: true,
  lair: { minX, maxX, minY, maxY: minY + instance.height * CHUNK_TILES - 1, z: 0 },
  floor: { minX: barrier.west + 1, maxX: barrier.east - 1, minY: barrier.south + 1, maxY: barrier.north - 1, z: 0 },
  centre: boss.tile,
  projectiles: Object.fromEntries(Object.entries(head.styles).map(([style, { projectile }]) => [projectile, { style, landsAfter: head.flightTicks }])),
  fallingGraphics: { [dash.warningSpot]: { landsAfter: dash.eruptTicks } },
  // Each tendril throws an axe across the floor, over the middle of it.
  sweeps: { [npcs.largeTendril]: { landsAfter: axes.throwTicks, size: axes.size, inset: axes.inset, steps: axes.steps } },
  struggle: { interface: strangle.interface, varp: strangle.sporeVarp, components: strangle.sporeComponents },
  entrance: { object: ROCKS, options: { private: "Climb-over" }, tile: site.outside },
  exit: { object: site.exitLoc, option: "Leave", tile: site.arrival },
  // With an orb in the bag the way to the fight asks whether to use it up for the awakened form.
  declines: "awakener's orb",
  teleport: { item: "Ring of shadows", option: "Teleport", pick: TELEPORT.label, tile: TELEPORT.tile },
};

module.exports = { bossFight };
