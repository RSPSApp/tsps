/**
 * A Legacy Duel's options, as captured (rsprox 1591-1604; the lines are data/pvp-arena.json's messages):
 * - each option has its name in "Duel Option change - <name> ON!", shown to the player who didn't press it;
 * - three option sets are refused as they are pressed, and nothing changes: no way left to fight, and No Weapon
 *   Switching with either a style turned off or Fun Weapons;
 * - the rest are looked at when both have accepted, and each is told on the screen.
 * The Wiki (Emir's Arena, Duel options): fun weapons are "those with negative attack stats".
 */
const Common = require("./Common.DuelArena");

/** By the names of core's DuelRule, which is there only once the plugin is attached. */
const EQUIPMENT_RULES = [
  "NO_HELM", "NO_CAPE", "NO_AMULET", "NO_WEAPON", "NO_BODY", "NO_SHIELD", "NO_LEGS", "NO_GLOVES", "NO_BOOTS", "NO_RING", "NO_AMMUNITION",
];
const STYLE_RULES = ["NO_MELEE", "NO_RANGED", "NO_MAGIC"];
/** As the change line names them. */
const NAMES = {
  NO_RANGED: "No Ranged", NO_MELEE: "No Melee", NO_MAGIC: "No Magic", NO_SPECIAL_ATTACKS: "No Special attacks", FUN_WEAPONS: "Fun weapons",
  NO_FORFEIT: "Forfeit", NO_PRAYER: "No Prayer", NO_POTIONS: "No Drinks", NO_FOOD: "No Food", NO_MOVEMENT: "No Movement",
  LOCK_WEAPON: "No Weapon Switching", SHOW_INVENTORIES: "Show Inventories", NO_HELM: "Disable Head Slot", NO_CAPE: "Disable Back Slot",
  NO_AMULET: "Disable Neck Slot", NO_AMMUNITION: "Disable Ammo Slot", NO_WEAPON: "Disable Right hand Slot", NO_BODY: "Disable Torso Slot",
  NO_SHIELD: "Disable Left hand Slot", NO_LEGS: "Disable Leg Slot", NO_GLOVES: "Disable Hand Slot", NO_BOOTS: "Disable Feet Slot",
  NO_RING: "Disable Ring Slot",
};

const ruleOf = (name) => Common.core.DuelRule[name];
/** Whether these options have the rule of that name on. */
const has = (mask, name) => (mask & ruleOf(name).getConfigId()) !== 0;
/** The option that keeps `slot` empty. */
const slotRule = (slot) => EQUIPMENT_RULES.map(ruleOf).find((rule) => rule.getEquipmentSlot() === slot);

/** Why live won't press this option, as message names: none, and it is pressed. */
function pressRefusals(mask, rule) {
  const next = mask ^ rule.getConfigId();
  if (next < mask) return []; // an option taken off again
  if (STYLE_RULES.every((style) => has(next, style))) return ["noStyleLeft"];
  const refusals = [];
  if (has(next, "LOCK_WEAPON")) {
    if (STYLE_RULES.some((style) => has(next, style))) refusals.push("stylesWithoutSwitching");
    if (has(next, "FUN_WEAPONS")) refusals.push("funWithoutSwitching");
  }
  return refusals;
}

function isFunWeapon(item) {
  const bonuses = item?.isValid() ? item.getDefinition().getBonuses() : null;
  return !!bonuses && bonuses.length >= 3 && bonuses.slice(0, 3).every((bonus) => bonus < 0);
}

/** `stake`: what they put up, by inventory slot. It is out of their inventory once the fight starts, so it is none to fight with. */
function hasFunWeapon(player, stake) {
  const { Equipment } = Common.core;
  const kept = player.getInventory().getItems().filter((item, slot) => item.getAmount() > (stake.get(slot)?.getAmount() ?? 0));
  return [player.getEquipment().getItems()[Equipment.WEAPON_SLOT], ...kept]
    .some((item) => isFunWeapon(item) && item.getDefinition().getEquipmentType()?.getSlot() === Equipment.WEAPON_SLOT);
}

/** The worn items the options take off: a two-handed weapon goes with the left hand too. */
function slotsTakenOff(player, mask) {
  const { Equipment } = Common.core;
  const worn = player.getEquipment().getItems();
  const slots = new Set(EQUIPMENT_RULES.filter((name) => has(mask, name)).map((name) => ruleOf(name).getEquipmentSlot()));
  const weapon = worn[Equipment.WEAPON_SLOT];
  if (has(mask, "NO_SHIELD") && weapon.isValid() && weapon.getDefinition().isDoubleHanded()) slots.add(Equipment.WEAPON_SLOT);
  return [...slots].filter((slot) => worn[slot].isValid());
}

/** One slot an item is asked for, wherever it could stack; a stack too large to join counts as no room. */
function hasRoom(player, mask) {
  const inventory = player.getInventory();
  const worn = player.getEquipment().getItems();
  const slots = slotsTakenOff(player, mask);
  return inventory.getFreeSlots() >= slots.length && slots.every((slot) => inventory.getAddableAmount(worn[slot]) >= worn[slot].getAmount());
}

/** What stops a duel with these options and stakes (`offers`, by player) once both have accepted: [player, message name] for each, or nothing. */
function startRefusals(players, mask, offers) {
  const both = (name) => players.map((player) => [player, name]);
  if (STYLE_RULES.every((style) => has(mask, style))) return both("noStyleLeft");
  if (has(mask, "FUN_WEAPONS")) {
    if (has(mask, "NO_WEAPON")) return both("funNoRightHand");
    if (has(mask, "NO_FORFEIT")) return both("noForfeitFun");
    const armed = players.map((player) => hasFunWeapon(player, offers.get(player)));
    if (armed.includes(false)) return players.map((player, i) => [player, armed[i] ? "opponentNoFunWeapon" : "noFunWeapon"]);
  }
  if (has(mask, "NO_FORFEIT") && has(mask, "NO_MELEE")) return both("noForfeitNoMelee");
  if (players.every((player) => hasRoom(player, mask))) return [];
  return players.map((player) => [player, hasRoom(player, mask) ? "opponentNoSpace" : "noSpace"]);
}

/** The line for a change, as the other player reads it. */
function changeLine(rule, on) {
  const option = Object.keys(NAMES).find((name) => ruleOf(name) === rule);
  return Common.message("optionChange", { option: NAMES[option], state: on ? "ON" : "OFF" });
}

module.exports = {
  has, slotRule, pressRefusals, isFunWeapon, slotsTakenOff, startRefusals, changeLine,
};
