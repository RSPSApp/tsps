"use strict";

// Matthias's one-time falconry investment (Wiki: Falconry): players "may invest in Matthias'
// operation for a one-time fee of 500,000 coins", after which his falcons are lent without the
// 500-coin fee. His transcript (npc-dialogues.json, "Matthias") asks the four conditions below and
// takes the coins on its give step (_q4osw); Catching.Hunter.js hire() skips the fee once invested.
const C = require("./Context.Hunter"), { H } = C;

const MATTHIAS = "Matthias";
const ATTRIBUTE = "hunter:falconry-invested";
const INVESTMENT = 500000;
const FEE = 500;
const FALCONRY_LEVEL = 43;

function invested(player) {
  return player.getAttribute(ATTRIBUTE) === true;
}

function coins(player) {
  return player.getInventory().getAmount(H.core.ItemIdentifiers.COINS);
}

/** The slots a falcon needs free that hold something. */
function wornSlots(player) {
  const E = H.core.Equipment;
  return [E.WEAPON_SLOT, E.SHIELD_SLOT, E.HANDS_SLOT].filter((slot) => player.getEquipment().get(slot).getId() > 0);
}

/**
 * Wiki (Falconry, 19 August 2026): the weapon, shield and gloves come off by themselves if the inventory has room for
 * them; only when it has not does Matthias tell the player to take them off.
 */
function handsFull(player) {
  const inventory = player.getInventory();
  const needed = wornSlots(player).filter((slot) => {
    const item = player.getEquipment().get(slot);
    return !(item.getDefinition().isStackable() && inventory.contains(item.getId()));
  });
  return needed.length > inventory.getFreeSlots();
}

/** Takes the weapon, shield and gloves off into the inventory; false when one stays on. */
function freeHands(player) {
  return wornSlots(player).every((slot) => H.core.EquipPacketListener.unequip(player, slot));
}

function condition({ player, definition, text }) {
  if (definition?.getName?.() !== MATTHIAS) return null;
  switch (String(text ?? "")) {
    case "If the player hasn't invested in the Falconry area:":
    case "If the player hasn't invested in the Falconry area yet:": return !invested(player);
    case "If the player has invested in the Falconry area:":
    case "If the player has invested in the Falconry area already:": return invested(player);
    // "That sounds like fun; could I have a go?": the rules Catching.Hunter.js lend() applies.
    case "Without 43 Hunter:": return player.getSkillManager().getCurrentLevel(H.core.Skill.HUNTER) < FALCONRY_LEVEL;
    case "If the player doesn't have enough coins in their inventory": return coins(player) < FEE;
    case "If the player has at least 500 coins in their inventory": return coins(player) >= FEE;
    case "If the player has gear equipped in their hands or glove slots": return handsFull(player);
    case "If the player has other gear equipped that covers their hands": return false;
    case "If the player has both their hands and glove slots free": return !handsFull(player);
    case "If the player does not have 500,000 coins in their inventory:": return coins(player) < INVESTMENT;
    case "If the player has 500,000 coins in their inventory:": return coins(player) >= INVESTMENT;
    default: return null;
  }
}

/** "Unlock permanent access for 500,000 coins?" Yes: the transcript's give step. */
function action(event) {
  if (event.action !== "give" || (event.target ?? event.text) !== "500,000 coins") return;
  if (event.definition?.getName?.() !== MATTHIAS) return;
  event.handled = true;
  const { player } = event;
  if (invested(player) || coins(player) < INVESTMENT) return;
  player.getInventory().delete(H.core.ItemIdentifiers.COINS, INVESTMENT);
  player.setAttribute(ATTRIBUTE, true);
}

module.exports = { ATTRIBUTE, INVESTMENT, FEE, FALCONRY_LEVEL, invested, handsFull, freeHands, condition, action };
