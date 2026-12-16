"use strict";

/**
 * Revert on the crystal tools and crystal weapons sung at the singing bowl (issue 8075), and Check on the
 * crystal bow and crystal shield.
 *
 * Weapons (crystal bow, halberd and shield, charged, new or inactive) go back to one crystal weapon seed in the
 * same slot. Recorded in captures 819 and 1134 (bow 24123) and 1162 (shield 23991): Revert shows a mesbox
 * warning, then "Are you sure you want to dismantle this?" (Yes, dismantle it. / No, I want to keep it.), and Yes
 * swaps the item for the seed and shows the seed in an item box, "You take apart your crystal shield.".
 *
 * Tools (crystal axe, felling axe, pickaxe and harpoon, charged or inactive) give back the dragon tool and a
 * crystal tool seed (Wiki: Crystal_pickaxe, Crystal_axe, Crystal_harpoon, Crystal_felling_axe). No recording shows
 * a tool reverted, so the tool warning and the full-inventory line are written on the weapons' and the armour's
 * pattern. Shard charges are lost either way (Wiki); the Gauntlet's tools (23862-23864) have no Revert.
 *
 * Check on the crystal bow and shield says the charges left as recorded for the shield (capture 1157, worn):
 * "Your crystal shield has 861 charges remaining.". Nothing spends their charges yet, so a bow or shield with no
 * saved count reports the 2,500 a new one holds (Wiki: Crystal_shield, Crystal_bow re-enchanted by Ilfeen).
 */

const WEAPON_SEED_WARNING = "When you dismantle this, you will receive one crystal weapon seed but <col=ff0000>no crystal shards</col>.";
const CONFIRM = "Are you sure you want to dismantle this?";
const START_CHARGES = 2500;
const MAX_CHARGES = 20000;

/** itemName: the cache name the hooks bind; ids: the gameval names of the forms that have Revert. */
const WEAPONS = [
  { itemName: "Crystal bow", label: "crystal bow", ids: ["CRYSTAL_BOW", "CRYSTAL_BOW_3", "CRYSTAL_BOW_INACTIVE_"], chargesKey: "crystal-bow" },
  { itemName: "Crystal halberd", label: "crystal halberd", ids: ["CRYSTAL_HALBERD", "CRYSTAL_HALBERD_3", "CRYSTAL_HALBERD_INACTIVE_"] },
  { itemName: "Crystal shield", label: "crystal shield", ids: ["CRYSTAL_SHIELD", "CRYSTAL_SHIELD_3", "CRYSTAL_SHIELD_INACTIVE_"], chargesKey: "crystal-shield" },
];

const TOOLS = [
  { itemName: "Crystal axe", label: "crystal axe", dragon: "DRAGON_AXE", dragonLabel: "dragon axe", ids: ["CRYSTAL_AXE", "CRYSTAL_AXE_INACTIVE_"] },
  { itemName: "Crystal felling axe", label: "crystal felling axe", dragon: "DRAGON_FELLING_AXE", dragonLabel: "dragon felling axe", ids: ["CRYSTAL_FELLING_AXE", "CRYSTAL_FELLING_AXE_INACTIVE_"] },
  { itemName: "Crystal pickaxe", label: "crystal pickaxe", dragon: "DRAGON_PICKAXE", dragonLabel: "dragon pickaxe", ids: ["CRYSTAL_PICKAXE", "CRYSTAL_PICKAXE_INACTIVE_"] },
  { itemName: "Crystal harpoon", label: "crystal harpoon", dragon: "DRAGON_HARPOON", dragonLabel: "dragon harpoon", ids: ["CRYSTAL_HARPOON", "CRYSTAL_HARPOON_INACTIVE_"] },
];

let core = null;
let api = null;
/** Item id -> { label, seedId, returnId (the dragon tool, or null), warning }. */
let revertById = new Map();
/** Charged bow or shield id -> its WEAPONS row. */
let checkById = new Map();

function toolWarning(tool) {
  return `When you dismantle this, you will receive your ${tool.dragonLabel} and one crystal tool seed but <col=ff0000>no crystal shards</col>.`;
}

function statement(player, text) {
  const { DialogueChainBuilder, StatementDialogue, EndDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text), new EndDialogue(1)));
}

/** A tool hands back two items for one, so it needs a free slot beside its own. */
function hasRoom(player, entry) {
  return entry.returnId == null || player.getInventory().getFreeSlots() >= 1;
}

function noRoom(player, entry) {
  player.sendMessage(`You need more inventory space to revert the ${entry.label}.`);
}

/** Yes: the item is still where it was clicked, so it becomes the seed (and a tool's dragon tool joins it). */
function takeApart(player, item, slot, entry) {
  const inventory = player.getInventory();
  if (inventory.getItems()[slot] !== item || revertById.get(item.getId()) !== entry) return false;
  if (!hasRoom(player, entry)) {
    noRoom(player, entry);
    return false;
  }
  if (entry.returnId == null) {
    inventory.setItem(slot, new core.Item(entry.seedId, 1));
  } else {
    inventory.setItem(slot, new core.Item(entry.returnId, 1));
    inventory.adds(entry.seedId, 1);
  }
  inventory.refreshItems();
  const { DialogueChainBuilder, ItemStatementDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new ItemStatementDialogue(0, entry.seedId, `You take apart your ${entry.label}.`),
  ));
  return true;
}

/** Revert: the warning, then the confirmation; the item is only taken apart on "Yes, dismantle it.". */
function revert(event) {
  const { player, item, slot } = event;
  const entry = revertById.get(item?.getId?.());
  if (!entry || event.interfaceId === core.Equipment?.INVENTORY_INTERFACE_ID) return false;
  if (!hasRoom(player, entry)) {
    noRoom(player, entry);
    return true;
  }
  const { DialogueChainBuilder, StatementDialogue, ActionDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new StatementDialogue(0, entry.warning),
    new ActionDialogue(1, { execute: () => api.sendMultiChatboxPrompt(player, CONFIRM,
      "Yes, dismantle it.", () => takeApart(player, item, slot, entry),
      "No, I want to keep it.", () => {}) }),
  ));
  return true;
}

function charges(item, weapon) {
  const saved = Number(item?.getMetaValue?.(weapon.chargesKey)?.charges);
  return Number.isFinite(saved) ? Math.max(0, Math.min(MAX_CHARGES, Math.floor(saved))) : START_CHARGES;
}

/** Check on a charged crystal bow or shield, in the inventory or worn. */
function check({ player, item }) {
  const weapon = checkById.get(item?.getId?.());
  if (!weapon) return false;
  const left = charges(item, weapon);
  player.sendMessage(`Your ${weapon.label} has ${left.toLocaleString("en-US")} charge${left === 1 ? "" : "s"} remaining.`);
  return true;
}

function attach(pluginApi) {
  api = pluginApi;
  core = api.core;
  const ids = core.ItemIdentifiers;
  revertById = new Map();
  checkById = new Map();
  for (const weapon of WEAPONS) {
    for (const name of weapon.ids) {
      revertById.set(ids[name], { label: weapon.label, seedId: ids.CRYSTAL_WEAPON_SEED, returnId: null, warning: WEAPON_SEED_WARNING });
      if (weapon.chargesKey && !name.endsWith("_INACTIVE_")) checkById.set(ids[name], weapon);
    }
  }
  for (const tool of TOOLS) {
    for (const name of tool.ids) {
      revertById.set(ids[name], { label: tool.label, seedId: ids.CRYSTAL_TOOL_SEED, returnId: ids[tool.dragon], warning: toolWarning(tool) });
    }
  }
}

module.exports = {
  name: "CrystalRevert",
  description: "Revert on crystal tools (back to the dragon tool and a crystal tool seed) and crystal bows, halberds and shields (back to a crystal weapon seed), and Check on the crystal bow and shield.",
  members: true,
  register(pluginApi) {
    attach(pluginApi);
    for (const { itemName, chargesKey } of WEAPONS) {
      api.onItemAction(itemName, chargesKey ? { Revert: revert, Check: check } : { Revert: revert });
      api.onItemAction(`${itemName} (inactive)`, { Revert: revert });
    }
    for (const { itemName } of TOOLS) {
      api.onItemAction(itemName, { Revert: revert });
      api.onItemAction(`${itemName} (inactive)`, { Revert: revert });
    }
  },
  _test: { attach, revert, takeApart, check, charges, WEAPONS, TOOLS, WEAPON_SEED_WARNING, CONFIRM, START_CHARGES, revertById: () => revertById },
};
