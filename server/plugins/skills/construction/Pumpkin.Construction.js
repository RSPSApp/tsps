"use strict";

const { Animation, ChatType, CountdownTask, TaskManager, World } = require("./Core.Construction");
const Ids = require("./Ids.Construction");
const House = require("./House.Construction");

/**
 * The garden's pumpkin (furniture PUMPKIN): Take-candy.
 *
 * rsprox captures (rec 245, rev 229, ticks 41-475): the player plays `human_pickuptable` with synth 2581,
 * and a tick later the candy is in the inventory with the spam line "You grab a candy from the pumpkin."
 * With no free slot: gamemessage "You don't have space for any candy.", with no animation (tick 475).
 * The colours and their chances are the Wiki's (Pumpkin (Construction), from the developer's figures).
 * Eating one is the Food plugin's.
 */
const TAKE_ANIMATION = Ids.seq("human_pickuptable");
const TAKE_SOUND = 2581;
const TAKEN = "You grab a candy from the pumpkin.";
const NO_SPACE = "You don't have space for any candy.";
/** Candy obj and its chance in a thousand. */
const CANDIES = [["brown", 150], ["red", 150], ["blue", 150], ["pink", 150], ["purple", 150], ["orange", 150], ["green", 98], ["white", 1], ["black", 1]]
  .map(([colour, weight]) => ({ itemId: Ids.obj(`hw20_candy_${colour}`), weight }));
const TOTAL_WEIGHT = CANDIES.reduce((total, { weight }) => total + weight, 0);

/** Player -> the cycle their candy arrives on: a click before it does nothing. */
const takingUntil = new WeakMap();

function rollCandy(random = Math.random) {
  let roll = random() * TOTAL_WEIGHT;
  return CANDIES.find(({ weight }) => (roll -= weight) < 0).itemId;
}

function takeCandy({ player, location, objectId, object }) {
  const house = House.houseFor(player);
  const furniture = house?.getFurnitureAt(location, objectId, object?.getType() ?? 10);
  if (furniture?.buildableKey !== "PUMPKIN") return false;
  if ((takingUntil.get(player) ?? 0) > World.getProcessCycle()) return true;
  if (player.getInventory().getFreeSlots() === 0) return player.sendMessage(NO_SPACE), true;
  takingUntil.set(player, World.getProcessCycle() + 1);
  player.performAnimation(new Animation(TAKE_ANIMATION));
  player.getPacketSender().sendSound(TAKE_SOUND, 0, 0);
  TaskManager.submit(new CountdownTask(house, 1, () => {
    if (House.houseFor(player) !== house) return;
    if (player.getInventory().getFreeSlots() === 0) return player.sendMessage(NO_SPACE);
    player.getInventory().adds(rollCandy(), 1);
    player.getPacketSender().sendTypedMessage(ChatType.SPAM, TAKEN);
  }));
  return true;
}

function attachPumpkin(api) {
  api.onObjectInteraction("Magical pumpkin", { "Take-candy": takeCandy });
}

Object.assign(module.exports, { attachPumpkin, takeCandy, rollCandy, CANDIES, TAKEN, NO_SPACE });
