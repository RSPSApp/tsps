"use strict";

const { Animation, ChatType, CountdownTask, ItemDefinition, ItemIdentifiers, Skill, TaskManager, World } = require("./Core.Construction");
const Ids = require("./Ids.Construction");
const Instance = require("./Instance.Construction");

// Parlour / dining / bedroom fireplaces. Evidence:
// - rsprox.net 262 (rev 229, world 367, 10 Mar 2025): Light on limestone 6782 at tick 151;
//   seq poh_fireplace_light 3658 and ordinary logs consumed at 153; synth 2596; tick 158
//   spam "You light the fireplace.", loc 6783, Firemaking +80. Loc back to 6782 at tick 265
//   (107 ticks). Second light 1012-1018. Building-mode Light refused.
// - rsprox.net 261 (rev 229, world 367, same day): building-mode Light "You can't light the
//   fire in building mode." (ticks 84/86). Teak 8790, tinderbox 590, or logs then tinderbox
//   on 6782: "Only ordinary logs can be used to light the fireplace." Decorated limestone
//   40774 Light at tick 386: seq 3658, logs consumed, synth 2596; tick 391 spam, loc 40775,
//   Firemaking +80; loc back to 40774 at tick 522 (131 ticks).
// Wiki furniture pages: ordinary logs and a tinderbox, 80 Firemaking. The general Fireplace
// page's "equivalent to burning logs" (ordinary logs 40) disagrees with the recordings.
// Wiki: the fire goes out on leaving the house, and marble also in building mode. Those
// extinguish paths are unrecorded here.
// Live Light refusals, confirmed in game: no normal logs "You don't have any normal logs to
// light a fire with."; normal logs but no tinderbox "You need a tinderbox to light the fire."
// Only normal logs light it. Other logs get the normal-logs refusal. rsprox.net 261 still
// has the older item-on line "Only ordinary logs can be used to light the fireplace." for
// teak and for a tinderbox; a tinderbox used on the fireplace keeps that recorded line.
const FIREPLACES = new Set(["CLAY_FIREPLACE", "STONE_FIREPLACE", "MARBLE_FIREPLACE"]);
const LOGS = Ids.obj("logs");
const TINDERBOX = ItemIdentifiers.TINDERBOX;
const GOBLIN_KIT = Ids.obj("xmas20_decor");
const LIGHT_ANIMATION = new Animation(Ids.seq("poh_fireplace_light"));
const LIGHT_SOUND = 2596;
const LIGHT_XP = 80;
const LIGHT_DELAY = 5;
const BUILDING_MODE = "You can't light the fire in building mode.";
const LIT_MESSAGE = "You light the fireplace.";
const ORDINARY_LOGS = "Only ordinary logs can be used to light the fireplace.";
const NO_LOGS = "You don't have any normal logs to light a fire with.";
const NO_TINDERBOX = "You need a tinderbox to light the fire.";
// Recorded burns lasted 107 and 131 ticks. Wiki: 1-2 minutes.
const BURN_TICKS_MIN = 100;
const BURN_TICKS_SPAN = 40;

const lighting = new WeakSet();

function furnitureAt(event) {
  const house = event.player.getPrivateArea();
  if (!Instance.isHouse(house)) return null;
  return { house, furniture: house.getFurnitureAt(event.location, event.objectId, event.object?.getType() ?? 10) };
}

function isFireplace(furniture) {
  return FIREPLACES.has(furniture?.buildableKey);
}

function isLit(house, furniture) {
  return (house.litBurners.get(furniture) ?? 0) > World.getProcessCycle();
}

function canLight(player) {
  const inventory = player.getInventory();
  return inventory.contains(LOGS) && inventory.contains(TINDERBOX);
}

function startLight(player, house, furniture) {
  if (house.buildingMode || house.isBuildingFor?.(player)) {
    player.sendMessage(BUILDING_MODE);
    return true;
  }
  if (isLit(house, furniture) || lighting.has(player)) return true;
  const inventory = player.getInventory();
  if (!inventory.contains(LOGS)) {
    player.sendMessage(NO_LOGS);
    return true;
  }
  if (!inventory.contains(TINDERBOX)) {
    player.sendMessage(NO_TINDERBOX);
    return true;
  }
  lighting.add(player);
  player.getInventory().delete(LOGS, 1);
  player.performAnimation(LIGHT_ANIMATION);
  player.getPacketSender().sendSound(LIGHT_SOUND, 0, 0);
  TaskManager.submit(new CountdownTask(player, LIGHT_DELAY, () => {
    lighting.delete(player);
    if (!player.isRegistered() || player.getPrivateArea() !== house || house.isDestroyed?.()) return;
    if (house.buildingMode || house.isBuildingFor?.(player)) return;
    player.getPacketSender().sendTypedMessage(ChatType.SPAM, LIT_MESSAGE);
    player.getSkillManager().addExperiences(Skill.FIREMAKING, LIGHT_XP);
    house.litBurners.set(furniture, World.getProcessCycle() + BURN_TICKS_MIN + Math.floor(Math.random() * BURN_TICKS_SPAN));
    house.redrawFurniture();
  }));
  return true;
}

/** Light on a clay, stone or marble fireplace, including a goblin-decorated one. */
function lightHouseFireplace(event) {
  const found = furnitureAt(event);
  if (!found || !isFireplace(found.furniture)) return false;
  return startLight(event.player, found.house, found.furniture);
}

/**
 * Using an item on a fireplace. Ordinary logs start the same Light as the option.
 * Other logs get the live normal-logs refusal. A tinderbox keeps the line recorded in
 * rsprox.net 261. Other items keep that recorded ordinary-logs line as well.
 */
function useItemOnFireplace(event) {
  const found = furnitureAt(event);
  if (!found || !isFireplace(found.furniture)) return false;
  if (event.itemId === GOBLIN_KIT) return false;
  if (event.itemId === LOGS) return startLight(event.player, found.house, found.furniture);
  if (event.itemId === TINDERBOX) {
    event.player.sendMessage(ORDINARY_LOGS);
    return true;
  }
  const name = ItemDefinition.forId(event.itemId)?.getName()?.toLowerCase() ?? "";
  event.player.sendMessage(name === "logs" || name.endsWith(" logs") ? NO_LOGS : ORDINARY_LOGS);
  return true;
}

function isFireplaceFurniture(furniture) {
  return isFireplace(furniture);
}

/** Marble goes out in building mode (Wiki). Clay/stone leaving is handled on leftHouse. */
function extinguishForBuildingMode(house) {
  let changed = false;
  for (const furniture of [...house.litBurners.keys()]) {
    if (!isFireplace(furniture) || furniture.buildableKey !== "MARBLE_FIREPLACE") continue;
    house.litBurners.delete(furniture);
    changed = true;
  }
  return changed;
}

function extinguishAll(house) {
  let changed = false;
  for (const furniture of [...house.litBurners.keys()]) {
    if (!isFireplace(furniture)) continue;
    house.litBurners.delete(furniture);
    changed = true;
  }
  if (changed && !house.isDestroyed?.()) house.redrawFurniture();
}

function leftHouse(house) {
  if ([...house.getPlayers()].length === 0) extinguishAll(house);
}

Object.assign(module.exports, {
  lightHouseFireplace, useItemOnFireplace, isFireplaceFurniture, extinguishForBuildingMode, extinguishAll, leftHouse,
  BUILDING_MODE, LIT_MESSAGE, ORDINARY_LOGS, NO_LOGS, NO_TINDERBOX, LIGHT_XP,
});
