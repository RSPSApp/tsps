"use strict";

/**
 * What the Bounty Hunter Store's equipment does outside a fight; the coins and pairs are in bounty-hunter-death.json.
 *
 * - Ancient Warriors' equipment (bh) is sold inactive and "must be charged with" coins to be worn (each item's Wiki
 *   page): Activate and Uncharge.
 * - An imbue scroll on its weapon makes the imbued one (Wiki: Dark bow (bh) and the rest), and Dismantle takes it apart.
 *   These aren't ornament kits: an imbued weapon has its own stats and special attack.
 *
 * Ours, as no recording or page shows it: the question before paying, the wording, that Uncharge returns every coin and
 * Dismantle the scroll. A preset copy was never paid for, so none of it works on one.
 */
const { DATA, idOf } = require("./BountyHunterDeath.plugin");
const { restricted, plainAmount, takePlain, PRESET_TEXT } = require("./PoweredStaff");

/** Inactive id -> { active, coins }, and active id -> { inactive, coins }. */
const BY_INACTIVE = new Map();
const BY_ACTIVE = new Map();
for (const { coins, items } of DATA.activated) {
  for (const name of items) {
    const active = idOf(name);
    const inactive = idOf(`${name}INACTIVE_`);
    BY_INACTIVE.set(inactive, { active, coins });
    BY_ACTIVE.set(active, { inactive, coins });
  }
}

/** Scroll id -> { item, weapon }. The first pair counts: the Wiki's only dagger recipe has the unpoisoned one. */
const BY_SCROLL = new Map();
/** Imbued id -> { weapon, scroll }. */
const BY_IMBUED = new Map();
for (const names of DATA.imbued) {
  const [item, weapon, scroll] = [names.item, names.weapon, names.scroll].map(idOf);
  if (!BY_SCROLL.has(scroll)) BY_SCROLL.set(scroll, { item, weapon });
  BY_IMBUED.set(item, { weapon, scroll });
}

const NO_ROOM = "You don't have enough inventory space to do that.";

let core = null;

const format = (amount) => amount.toLocaleString("en-US");
const nameOf = (id) => core.ItemDefinition.forId(id).getName();

function say(player, itemId, text) {
  const { DialogueChainBuilder, ItemStatementDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, itemId, text)));
}

function activate(player, item, { active, coins }) {
  const inventory = player.getInventory();
  const inactive = item.getId();
  if (plainAmount(inventory, core.ItemIdentifiers.COINS) < coins) {
    say(player, inactive, `You need ${format(coins)} coins to activate this.`);
    return;
  }
  const { DialogueChainBuilder, OptionDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new OptionDialogue(0, {
    executeOption(option) {
      player.getPacketSender().sendInterfaceRemoval();
      // The item or the coins can go while the question is open.
      if (Number(option) !== 1 || item.getId() !== inactive || !inventory.getItems().includes(item)
        || plainAmount(inventory, core.ItemIdentifiers.COINS) < coins) return;
      takePlain(inventory, core.ItemIdentifiers.COINS, coins);
      item.setId(active);
      inventory.refreshItems();
      say(player, active, `You activate ${nameOf(active)} for ${format(coins)} coins.`);
    },
  }, "Yes.", "No.").setTitle(`Pay ${format(coins)} coins to activate this?`)));
}

function uncharge(player, item, { inactive, coins }) {
  const inventory = player.getInventory();
  const refund = new core.Item(core.ItemIdentifiers.COINS, coins);
  if (inventory.getAddableAmount(refund) < coins) {
    player.sendMessage(NO_ROOM);
    return;
  }
  item.setId(inactive);
  inventory.add(refund, false);
  inventory.refreshItems();
  say(player, inactive, `You uncharge ${nameOf(inactive)} and get ${format(coins)} coins back.`);
}

function dismantle(player, item, { weapon, scroll }) {
  const inventory = player.getInventory();
  const returned = new core.Item(scroll, 1);
  if (inventory.getAddableAmount(returned) < 1) {
    player.sendMessage(NO_ROOM);
    return;
  }
  item.setId(weapon);
  inventory.add(returned, false);
  inventory.refreshItems();
  say(player, scroll, `You take the scroll off ${nameOf(weapon)}.`);
}

const ACTIONS = {
  Activate: [BY_INACTIVE, activate],
  Uncharge: [BY_ACTIVE, uncharge],
  Dismantle: [BY_IMBUED, dismantle],
};

function itemAction(event) {
  const { player, item } = event;
  const [entries, act] = ACTIONS[event.option] ?? [];
  const entry = entries?.get(item?.getId());
  if (!entry || !player.getInventory().getItems().includes(item)) return;
  event.handled = true;
  if (restricted(item)) player.sendMessage(PRESET_TEXT);
  else act(player, item, entry);
}

function imbue(event) {
  const { player, usedItem, usedWithItem } = event;
  const scrollFirst = BY_SCROLL.has(usedItem?.getId());
  const [scroll, weapon] = scrollFirst ? [usedItem, usedWithItem] : [usedWithItem, usedItem];
  const entry = BY_SCROLL.get(scroll?.getId());
  if (!entry || weapon?.getId() !== entry.weapon) return;
  const inventory = player.getInventory();
  const slot = scrollFirst ? event.usedItemSlot : event.usedWithItemSlot;
  if (inventory.getItems()[slot] !== scroll || !inventory.getItems().includes(weapon)) return;
  event.handled = true;
  if (restricted(scroll) || restricted(weapon)) {
    player.sendMessage(PRESET_TEXT);
    return;
  }
  inventory.deleteAtSlot(slot, 1, false);
  weapon.setId(entry.item);
  inventory.refreshItems();
  say(player, entry.item, `You use the scroll to make ${nameOf(entry.item)}.`);
}

module.exports = {
  name: "BountyHunterEquipment",
  description: "Activates and uncharges Bounty Hunter's Ancient Warriors' equipment for its coins, and puts imbue scrolls on their weapons and takes them off.",
  members: true,
  register(api) {
    core = api.core;
    api.onItemAction(itemAction);
    api.onItemOnItem(imbue, { noted: false });
  },
};
