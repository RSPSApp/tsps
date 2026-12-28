"use strict";

const { api, Animation, CacheDefinitions, Graphic, Skill } = require("./Core.Construction");
const Ids = require("./Ids.Construction");

/**
 * Garden plants: furniture built from a bagged plant, the cache's poh_sapling_* objs (bagged
 * trees, plants, flowers and the hedges). rsprox captures (poh_furniture_creation:contents, rev
 * 230-234, recordings 2856, 3267, 3275): the pick waters the plant in. On that tick the player
 * plays farming_watering with spotanim farming_wateringcan_water_spotanim at height 92, the
 * watering can loses a charge, synth 2446 plays, and Farming and Construction experience arrive
 * together. With no water: gamemessage "You need a watering can with water in order to plant
 * garden plants."
 *
 * Wiki (Formal garden, Hedging): bagged plants are placed with a filled watering can alone; the
 * saw and hammer are for the other decorations. Recordings 911430, 923299 and 923725 (rev 241 and
 * 243, normal worlds) plant without a saw or hammer.
 *
 * Wiki (Bagged plants): the plants give "the same amount of experience to both Construction and
 * Farming", the Zen theme included (474 each). The menagerie's habitats also take a bagged plant
 * and need a watering can (Wiki: Pet house), but give no Farming experience.
 *
 * The superior garden's topiary bush, themes (Wiki: Theme space) and natural teleports (spirit
 * tree, fairy ring and both together; Wiki: Teleport space) are built with a filled watering can in
 * place of a saw and hammer (`tool: "watering-can"`). They play their build animation and synth 938,
 * not the watering: recordings 2884 (rev 230) ticks 7435 (Zen), 8336 (Otherworldly) and 9928 (topiary
 * bush) and 2879 (rev 230) ticks 4736 (fairy ring) and 8194 (spirit tree) play human_poh_build and
 * take one charge. Recording 1851 (rev 227, a Leagues world) tick 18562 plants the tree and ring
 * without a saw. The pieces without a bagged plant reuse the garden plants' no-water line; no capture
 * has their own.
 *
 * The magical pumpkin (furniture PUMPKIN) waters in like a plant and is kept: recording 2856 (rev 230),
 * ticks 1404 and 2330, plays farming_watering, takes one charge, sends the seeds line, gives 1 Construction
 * experience and no Farming, and leaves the pumpkin in the inventory (Wiki: Pumpkin (Construction)).
 */
const WATERING_ANIMATION = Ids.seq("farming_watering");
const WATERING_GRAPHIC = Ids.spotanim("farming_wateringcan_water_spotanim");
const WATERING_GRAPHIC_HEIGHT = 92;
const WATERING_SOUND = 2446;
const NO_WATER = "You need a watering can with water in order to plant garden plants.";
const NO_FARMING_EXPERIENCE = new Set(["GRASSLAND_HABITAT", "FOREST_HABITAT", "DESERT_HABITAT"]);

const PUMPKIN = "PUMPKIN";
const PUMPKIN_PLANTED = "You take some seeds from the pumpkin and plant it in the ground. It grows fast and the produce is sweet!";

const BAGGED_PLANTS = new Set([...CacheDefinitions.getObjNames()]
  .filter(([, name]) => name.startsWith("poh_sapling_"))
  .map(([id]) => id));

/** A piece planted from a bagged plant or the magical pumpkin, which waters it in. */
function isGardenPlant(buildable) {
  return buildable.key === PUMPKIN || buildable.materials.some(material => BAGGED_PLANTS.has(material.itemId));
}

/** A build that needs a watering can with water, and takes a charge from it. */
function needsWater(buildable) {
  return isGardenPlant(buildable) || buildable.tool === "watering-can";
}

/** Built with the watering can alone. The menagerie's habitats also take a saw and hammer (Wiki: Menagerie). */
function needsOnlyWater(buildable) {
  return needsWater(buildable) && !NO_FARMING_EXPERIENCE.has(buildable.key);
}

/** Farming's watering ("farming:use-water"): `check` only asks whether a carried can has water. */
function water(player, check) {
  const request = { player, check, used: false };
  api.emitCustomEvent("farming:use-water", request);
  return request.used === true;
}

/** Why a build that needs water can't go in yet, or null. */
function refusal(player, buildable) {
  return needsWater(buildable) && !water(player, true) ? NO_WATER : null;
}

/**
 * The pick's animation: watering for a plant. False for the superior garden's pieces, the menagerie's habitats
 * (recordings 2791, ticks 1948 and 6750, and 2792, tick 42) and other furniture (the hammer plays).
 */
function animate(player, buildable) {
  if (!needsOnlyWater(buildable) || buildable.tool === "watering-can") return false;
  player.performAnimation(new Animation(WATERING_ANIMATION));
  player.performGraphic(new Graphic(WATERING_GRAPHIC, 0, WATERING_GRAPHIC_HEIGHT));
  player.getPacketSender().sendSound(WATERING_SOUND, 0, 0);
  return true;
}

/** On completion: a charge of water goes, and a plant gives its experience in Farming as well. */
function complete(player, buildable) {
  if (needsWater(buildable)) water(player, false);
  if (buildable.key === PUMPKIN) return player.sendMessage(PUMPKIN_PLANTED);
  // The natural teleports' Farming experience is in furniture.json; the other themes give none.
  if (isGardenPlant(buildable) && !NO_FARMING_EXPERIENCE.has(buildable.key)) player.getSkillManager().addExperiences(Skill.FARMING, buildable.experience);
}

module.exports = { isGardenPlant, needsWater, needsOnlyWater, refusal, animate, complete, NO_WATER, PUMPKIN_PLANTED };
