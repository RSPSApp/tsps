"use strict";

/**
 * Hat stands (Wiki: Hat stand). A head-slot item used on one falls to the floor with the chatbox line
 * "Oops - it fell off the hatstand!" (RSProx 227/70 tick 2220-2221: the item leaves the inventory, synth
 * 2739, the line as a game message and a chatbox); a ram skull helm says "That is too valuable to use here.
 * What if it fell off?" and stays; any other item says "You can't put that on a hatstand.". Emits
 * `hat-stand:used` { player, itemId } when a hat fell (the league's "Use a Hat Stand"). Not here: the Wiki's
 * "It'll probably fall off if you do that." for destroyable hats (no recording says which items), so those drop.
 */
const NAMES = ["Hat stand"];
const FELL = "Oops - it fell off the hatstand!";
const TOO_VALUABLE = "That is too valuable to use here. What if it fell off?";
const NOT_A_HAT = "You can't put that on a hatstand.";
const SOUND = 2739;

let core;
let api;

function say(player, text) {
  player.sendMessage(text);
  const { DialogueChainBuilder, StatementDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)));
}

function itemOnHatStand({ player, itemId, itemSlot, slot }) {
  itemSlot = itemSlot ?? slot ?? player.getInventory().getSlotForItemId(itemId);
  const definition = core.ItemDefinition.forId(itemId);
  if (definition?.getEquipmentType?.().getSlot?.() !== core.Equipment.HEAD_SLOT) return say(player, NOT_A_HAT);
  if (definition.getName() === "Ram skull helm") return say(player, TOO_VALUABLE);
  const inventory = player.getInventory();
  if (inventory.getItems()[itemSlot]?.getId() !== itemId) return;
  const item = inventory.getItems()[itemSlot];
  inventory.setItem(itemSlot, new core.Item(-1, 0));
  inventory.refreshItems();
  core.ItemOnGroundManager.registerLocation(player, new core.Item(itemId, item.getAmount(), item.getMeta()), player.getLocation().clone());
  player.getPacketSender().sendSound(SOUND, 1, 0);
  say(player, FELL);
  api.emitCustomEvent("hat-stand:used", { player, itemId });
}

function onHatStand(event) {
  const name = event.definition?.getName?.() ?? core.ObjectDefinition?.forId?.(event.objectId)?.getName?.();
  if (!NAMES.includes(name)) return;
  itemOnHatStand(event);
  event.handled = true;
}

module.exports = {
  name: "HatStand",
  description: "Hat stands: a hat used on one falls off onto the floor; other items cannot be put on it.",
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    pluginApi.onItemOnObject(onHatStand);
  },
};
