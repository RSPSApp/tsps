/**
 * Bonecrusher necklace (Wiki: Bonecrusher necklace). A bonecrusher, a dragonbone necklace and a
 * hydra tail combine into it. The charges stay on the bonecrusher's own store. Worn, it crushes
 * and restores Prayer. In the inventory it only crushes. Dismantle gives the three pieces back.
 */
const CONFIRM = "Are you sure you wish to combine the Hydra Tail, Dragonbone Necklace, and the Bonecrusher to create the Bonecrusher Necklace.";
const SUCCESS = "You successfully combine the Hydra Tail, Dragonbone Necklace, and the Bonecrusher into the Bonecrusher Necklace.";
const NEED = "You need a bonecrusher, hydra tail and dragonbone necklace to make the bonecrusher necklace.";
const DISMANTLE = "Are you sure you wish to dismantle your Bonecrusher Necklace into a Hydra Tail, Dragonbone Necklace and Bonecrusher?";
const NO_ROOM = "You don't have enough inventory space.";

let api;
let core;

function pieces(ids) {
  return [ids.BONECRUSHER, ids.DRAGONBONE_NECKLACE, ids.HYDRA_TAIL];
}

function hasAll(inventory, ids) {
  return pieces(ids).every((id) => inventory.contains(id));
}

function combine(event) {
  const ids = core.ItemIdentifiers;
  const used = [event.usedItemId, event.usedWithItemId];
  const set = new Set(pieces(ids));
  if (!set.has(used[0]) || !set.has(used[1]) || used[0] === used[1]) return;
  event.handled = true;
  const { player } = event;
  const inventory = player.getInventory();
  if (!hasAll(inventory, ids)) {
    player.sendMessage(NEED);
    return;
  }
  api.sendMultiChatboxPrompt(player, CONFIRM,
    "Proceed with the combination.", () => {
      if (!hasAll(inventory, ids)) return;
      for (const id of pieces(ids)) inventory.deleteNumber(id, 1);
      inventory.adds(ids.BONECRUSHER_NECKLACE, 1);
      player.sendMessage(SUCCESS);
    },
    "Cancel.", () => player.getPacketSender().sendInterfaceRemoval());
}

function dismantle({ player, item }) {
  if (item?.getId?.() !== core.ItemIdentifiers.BONECRUSHER_NECKLACE) return;
  const inventory = player.getInventory();
  if (inventory.getFreeSlots() < 2) {
    player.sendMessage(NO_ROOM);
    return;
  }
  api.sendMultiChatboxPrompt(player, DISMANTLE,
    "Yes.", () => {
      if (!inventory.getItems().includes(item)) return;
      const slot = inventory.getItems().indexOf(item);
      if (slot < 0) return;
      inventory.deleteAtSlot(slot, 1, false);
      for (const id of pieces(core.ItemIdentifiers)) inventory.adds(id, 1);
      inventory.refreshItems();
    },
    "No.", () => player.getPacketSender().sendInterfaceRemoval());
}

function attach(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  const pairs = [
    ["Bonecrusher", "Dragonbone necklace"],
    ["Bonecrusher", "Hydra tail"],
    ["Dragonbone necklace", "Hydra tail"],
  ];
  for (const [left, right] of pairs) pluginApi.onItemOnItem(left, right, combine, { noted: false });
  pluginApi.onItemAction("Bonecrusher necklace", { Dismantle: dismantle });
}

module.exports = attach;
