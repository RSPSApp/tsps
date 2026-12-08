"use strict";

/**
 * Hat stands (Wiki: Hat stand). A head-slot item used on one: the player pulls a lever (`macro_lever_switch_down`),
 * a tick later the hat leaves the pack, lands on the floor with synth 2739, and a tick after that the message box
 * "Oops - it fell off the hatstand!" opens and `hat-stand:used` { player, itemId } is emitted (RSProx 227/70 ticks
 * 2218-2221, 227/1000152, 227/1000359; the box is the chat line, there is no separate game message). The `busy`
 * varbit is set from the animation. An item with a Destroy option (an Ironman or Hornwood helm) stays, with the
 * game message "It'll probably fall off if you do that." (RSProx 237/1718 ticks 8210-8274, 227/1000148); the
 * progress hat is the Wiki's exception. A ram skull helm says "That is too valuable to use here. What if it fell
 * off?" and stays; any other item says "You can't put that on a hatstand." (no recording shows these two).
 */
const NAMES = ["Hat stand"];
const FELL = "Oops - it fell off the hatstand!";
const WOULD_FALL = "It'll probably fall off if you do that.";
const TOO_VALUABLE = "That is too valuable to use here. What if it fell off?";
const NOT_A_HAT = "You can't put that on a hatstand.";
const SOUND = 2739;
const PROGRESS_HAT = 6885; // Destroy in the cache, yet the Wiki says it can be dropped here

let core;
let api;

/** The message box; its own chat line is the only one, so `alsoMessage` adds a game message for refusals no recording shows. */
function say(player, text, alsoMessage = false) {
  if (alsoMessage) player.sendMessage(text);
  const { DialogueChainBuilder, StatementDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)));
}

const later = (ticks, run) => core.TaskManager.submit(new core.CountdownTask({}, ticks, run));
const setBusy = (player, value) => player.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId("busy"), value);

/** The hat falls: the item leaves the pack (the slot checked again) and lands at the player's feet. */
function drop(player, itemId, slot) {
  const inventory = player.getInventory();
  const item = inventory.getItems()[slot];
  if (item?.getId() !== itemId) return false;
  inventory.setItem(slot, new core.Item(-1, 0));
  inventory.refreshItems();
  core.ItemOnGroundManager.registerLocation(player, new core.Item(itemId, item.getAmount(), item.getMeta()), player.getLocation().clone());
  player.getPacketSender().sendSound(SOUND, 1, 0);
  return true;
}

function itemOnHatStand({ player, itemId, itemSlot, slot }) {
  itemSlot = itemSlot ?? slot ?? player.getInventory().getSlotForItemId(itemId);
  const definition = core.ItemDefinition.forId(itemId);
  if (definition?.getEquipmentType?.().getSlot?.() !== core.Equipment.HEAD_SLOT) return say(player, NOT_A_HAT, true);
  if (definition.getName() === "Ram skull helm") return say(player, TOO_VALUABLE, true);
  const actions = core.CacheDefinitions.getItem(itemId)?.inventoryActions ?? [];
  if (itemId !== PROGRESS_HAT && actions.includes("Destroy")) return player.sendMessage(WOULD_FALL);
  if (player.getInventory().getItems()[itemSlot]?.getId() !== itemId) return;
  setBusy(player, 1);
  player.performAnimation(new core.Animation(core.CacheDefinitions.getSeqId("macro_lever_switch_down")));
  later(1, () => {
    if (drop(player, itemId, itemSlot)) later(1, () => finish(player, itemId));
    else setBusy(player, 0);
  });
}

function finish(player, itemId) {
  setBusy(player, 0);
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
