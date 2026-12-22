/**
 * The boots made from a Drake's unique drops (docs/drake-boots.md): a Drake's claw on boots of stone
 * makes Boots of Brimstone, a Drake's tooth on holy sandals makes Devout boots, either way round.
 * Devout boots also Dismantle back into the sandals and the tooth.
 *
 * The texts are the Wiki's (Transcript: Drake's claw, Drake's tooth, Devout boots); it names no level
 * and no experience. No capture shows these pairs. The box, the menu, the one-tick delay, the result
 * taking the drop's slot, the sequence, spotanim and sound are those of the same "alchemical
 * combination" captured for the Dragon hunter lance (rsprox 1532, rev 224, ticks 94-103;
 * DragonHunterLance.plugin.js). Ours: the dismantle's one-tick delay, its slots and its
 * inventory-space line.
 */
const { restricted, PRESET_TEXT } = require("./PoweredStaff");

const MENU_TITLE = "Select an option";
const PROCEED = "Proceed with the alchemical combination.";
const PROCEED_DISMANTLE = "Proceed with the dismantling.";
const CANCEL = "Cancel.";
// "a Drake Tooth" is live's wording (the Wiki marks it [sic]).
const DISMANTLE_TEXT = "Are you sure you wish to dismantle your Devout boots into Holy Sandals and a Drake Tooth?";
const DISMANTLED_TEXT = "You dismantle the Devout boots into Holy Sandals and a Drake Tooth.";
const NO_SPACE_TEXT = "You don't have enough inventory space to do that.";
const ANIMATION = 4462; // human_xbow_enchant_arrowtip
const SPOTANIM = 759; // xbows_enchanting_tips_spot
const SOUND = 140;

const BRIMSTONE = {
  drop: "DRAKES_CLAW", base: "BOOTS_OF_STONE", result: "BOOTS_OF_BRIMSTONE",
  confirm: "Are you sure you wish to alchemically combine the Boots of stone and Drake's claw to create Boots of Brimstone? This cannot be reversed.",
  success: "You successfully combine the Boots of stone and Drake's claw to create Boots of Brimstone.",
};
const DEVOUT = {
  drop: "DRAKES_TOOTH", base: "HOLY_SANDALS", result: "DEVOUT_BOOTS",
  confirm: "Are you sure you wish to alchemically combine the Holy sandals and Drake's tooth to create Devout boots?",
  success: "You successfully combine the Holy sandals and Drake's tooth to create Devout boots.",
};

let api;

function idOf(name) {
  return api.core.ItemIdentifiers[name];
}

/** The slot of an unrestricted copy of the item, the one that would be consumed, or -1. */
function plainSlot(player, id) {
  return player.getInventory().getItems().findIndex((item) => item?.getId() === id && !restricted(item));
}

/** The slots of the drop and the base footwear that would be consumed, or null. */
function ingredientSlots(player, recipe) {
  const drop = plainSlot(player, idOf(recipe.drop));
  const base = plainSlot(player, idOf(recipe.base));
  return drop >= 0 && base >= 0 ? { drop, base } : null;
}

function cancel(player) {
  player.getPacketSender().sendInterfaceRemoval();
}

/** Shows `box`, then a menu of `option` and Cancel; picking `option` runs `action` a tick later. */
function askFirst(player, box, option, action) {
  const { DialogueChainBuilder, ActionDialogue } = api.core;
  const showMenu = () => api.sendMultiChatboxPrompt(player, MENU_TITLE,
    option, () => nextTick(action),
    CANCEL, () => cancel(player));
  player.getDialogueManager().startDialogues(new DialogueChainBuilder()
    .add(box)
    .add(new ActionDialogue(1, { execute: showMenu })));
}

function nextTick(action) {
  const { Task, TaskManager } = api.core;
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(1);
    }
    execute() {
      this.stop();
      action();
    }
  })());
}

function showResult(player, box) {
  const { DialogueChainBuilder, EndDialogue } = api.core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(box).add(new EndDialogue(1)));
}

/** Drop on footwear (either way round): ask first, nothing is consumed yet. */
function ask(recipe, { player, usedItem, usedWithItem }) {
  if (restricted(usedItem) || restricted(usedWithItem)) {
    player.sendMessage(PRESET_TEXT);
    return;
  }
  if (!ingredientSlots(player, recipe)) return false;
  const { DoubleItemStatementDialogue } = api.core;
  askFirst(player, new DoubleItemStatementDialogue(0, idOf(recipe.base), idOf(recipe.drop), recipe.confirm),
    PROCEED, () => combine(player, recipe));
}

/** The items are checked again here: the inventory may have changed since the prompt. */
function combine(player, recipe) {
  const slots = ingredientSlots(player, recipe);
  if (!slots) {
    cancel(player);
    return;
  }
  const { Item, Animation, Graphic, ItemStatementDialogue } = api.core;
  const inventory = player.getInventory();
  inventory.setItem(slots.base, new Item(-1, 0));
  inventory.setItem(slots.drop, new Item(idOf(recipe.result), 1));
  inventory.refreshItems();
  player.performAnimation(new Animation(ANIMATION));
  player.performGraphic(new Graphic(SPOTANIM));
  player.getPacketSender().sendSound(SOUND, 1, 0);
  showResult(player, new ItemStatementDialogue(0, idOf(recipe.result), recipe.success));
}

function makeBrimstone(event) {
  return ask(BRIMSTONE, event);
}

function makeDevout(event) {
  return ask(DEVOUT, event);
}

/** Devout boots' Dismantle: ask first, as the combination does. */
function dismantleDevout({ player, item }) {
  if (restricted(item)) {
    player.sendMessage(PRESET_TEXT);
    return true;
  }
  const { ItemStatementDialogue } = api.core;
  askFirst(player, new ItemStatementDialogue(0, idOf(DEVOUT.result), DISMANTLE_TEXT),
    PROCEED_DISMANTLE, () => dismantle(player));
  return true;
}

/** The sandals take the boots' slot and the tooth needs a free one, checked when it happens. */
function dismantle(player) {
  const slot = plainSlot(player, idOf(DEVOUT.result));
  if (slot < 0) return;
  const inventory = player.getInventory();
  if (inventory.getFreeSlots() < 1) {
    player.sendMessage(NO_SPACE_TEXT);
    return;
  }
  const { Item, DoubleItemStatementDialogue } = api.core;
  inventory.setItem(slot, new Item(idOf(DEVOUT.base), 1));
  inventory.add(new Item(idOf(DEVOUT.drop), 1), true);
  showResult(player, new DoubleItemStatementDialogue(0, idOf(DEVOUT.base), idOf(DEVOUT.drop), DISMANTLED_TEXT));
}

module.exports = {
  name: "DrakeBoots",
  description: "Lets players combine a Drake's claw with boots of stone into Boots of Brimstone, or a Drake's tooth with holy sandals into Devout boots, after a Proceed or Cancel menu, and dismantle Devout boots.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    api.onItemOnItem("Drake's claw", "Boots of stone", makeBrimstone, { noted: false });
    api.onItemOnItem("Drake's tooth", "Holy sandals", makeDevout, { noted: false });
    api.onItemAction("Devout boots", { Dismantle: dismantleDevout });
  },
};
