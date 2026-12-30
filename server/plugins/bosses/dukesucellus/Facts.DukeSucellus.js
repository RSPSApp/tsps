"use strict";

/** The fight's facts as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const Banks = require("../Banks.Bosses");
const data = require("../data/duke-sucellus.json");
const Model = require("./Model.DukeSucellus");
const { DESTINATIONS } = require("../../items/RingOfShadows.plugin");

const { animations, graphics, items, normal, npcs, objects, pillars, resources, site, timing } = data;
const TELEPORT = DESTINATIONS.find(({ label }) => label === "Ghorrock Dungeon");
/** The whole asylum, and the part he is fought in: before him, between the corridors. */
const lair = { minX: 3029, maxX: 3049, minY: 6434, maxY: 6459, z: 0 };
const floor = { minX: 3034, maxX: 3044, minY: 6445, maxY: 6451, z: 0 };
/** A vent's gas: how long after it opens in the preparation it hurts, and for how many ticks. */
const GAS = { landsAfter: 5, lasts: 5 };
/** From the south-west tile of what stands for an extremity's sight to the tip of it. */
const CONE_TIP = [2, 2];
const CONE_ROWS = 3;
const TOP_LEVEL = 99;
/** What the way past Ghorrock Prison (`site.postquestDoor`) is shown as once Desert Treasure II is complete. */
const DOOR = 49091;

/** The tiles near his front from which a pillar hides a player from him. */
function hideouts() {
  const tiles = [];
  for (let x = floor.minX; x <= floor.maxX; x++) for (let y = floor.minY; y <= floor.maxY; y++) {
    const inside = pillars.some(([px, py, width, height]) => x >= px && x < px + width && y >= py && y < py + height);
    if (!inside && Model.hidden([x, y])) tiles.push({ x, y });
  }
  return tiles;
}

/** From which level on a mushroom or a lump of salt gives how much. */
function yields(of) {
  const steps = [];
  for (let level = 1; level <= TOP_LEVEL; level++) if (of(level) !== steps.at(-1)?.[1]) steps.push([level, of(level)]);
  return steps;
}

function bossFight({ CacheDefinitions: cache }) {
  const itemName = (id) => cache.getItem(id).name;
  const sizeOf = (id, turned) => {
    const { sizeX, sizeY } = cache.getObject(id);
    return turned ? [sizeY, sizeX] : [sizeX, sizeY];
  };
  return {
    npc: npcs.awake,
    restingStyle: "melee",
    bank: Banks.SEERS_VILLAGE,
    bySpell: true,
    lair,
    floor,
    centre: [3039, 6449, 0],
    animations: {
      // The blow lands where the player stood as he raised his fist.
      [animations.melee]: { shape: "under", length: 0, landsAfter: timing.slam, beat: timing.gaze },
      [animations.magic]: { style: "magic", landsAfter: timing.magic },
    },
    walls: [npcs.vent],
    cover: { spots: hideouts(), animations: { [animations.gaze]: { landsAfter: timing.gazeWarning } } },
    // Asleep until he is fed what is brewed in the room.
    brew: {
      asleep: npcs.asleep, feed: "Feed", potion: itemName(items.poison), doses: Math.ceil(normal.meter / normal.poison), amount: resources.ingredients,
      tools: [
        { item: itemName(items.pestle), object: objects.pestle, size: sizeOf(objects.pestle, true) },
        { item: itemName(items.ironPickaxe), object: objects.pickaxe, size: sizeOf(objects.pickaxe, true), like: "pickaxe" },
      ],
      parts: [
        { item: itemName(items.arderPowder), raw: itemName(items.arder), object: objects.arder, size: sizeOf(objects.arder), option: "Pick", skill: "herblore", yields: yields(Model.powderYield) },
        { item: itemName(items.muscaPowder), raw: itemName(items.musca), object: objects.musca, size: sizeOf(objects.musca), option: "Pick", skill: "herblore", yields: yields(Model.powderYield) },
        { item: itemName(items.salt), object: objects.salt, size: sizeOf(objects.salt), option: "Mine", skill: "mining", yields: yields(Model.saltYield) },
      ],
      vat: { object: objects.vat, ready: objects.readyVat, timer: npcs.vatTimer, size: sizeOf(objects.vat, true), fill: "Fill", collect: "Collect-from" },
      floor: { ...lair, minY: site.arrival[1] },
      marks: {
        ...Object.fromEntries(npcs.cones.map((id) => [id, { landsAfter: timing.eyeCatch, lasts: 0, beat: timing.eyeCycle, cone: { from: CONE_TIP, length: CONE_ROWS } }])),
        [npcs.vent]: GAS,
      },
      fallingGraphics: { [graphics.iceWarning]: { landsAfter: timing.iceWarning } },
    },
    entrance: { object: site.entry, options: { private: "Open" }, tile: site.outside, outer: { object: DOOR, option: "Enter", tile: site.postquestDoor.tile, to: site.postquestDoor.to } },
    exit: { object: site.leave, option: "Leave", tile: site.arrival },
    // With an orb in the bag the way to the fight asks whether to use it up for the awakened form.
    declines: "awakener's orb",
    teleport: { item: "Ring of shadows", option: "Teleport", pick: TELEPORT.label, tile: TELEPORT.tile },
  };
}

module.exports = { bossFight };
