/**
 * Boots of brimstone creation (docs/boots-of-brimstone.md): a Drake's claw used on boots of stone,
 * or the other way round.
 *
 * The texts are the Wiki's (Transcript:Drake's claw); it names no level and no experience. No
 * capture shows this pair. The box, the menu, the one-tick delay, the result taking the claw's slot,
 * the sequence, spotanim and sound are those of the same "alchemical combination" captured for the
 * Dragon hunter lance (rsprox 1532, rev 224, ticks 94-103; DragonHunterLance.plugin.js).
 */
const { restricted, PRESET_TEXT } = require("./PoweredStaff");

const MENU_TITLE = "Select an option";
const PROCEED = "Proceed with the alchemical combination.";
const CANCEL = "Cancel.";
const CONFIRM_TEXT = "Are you sure you wish to alchemically combine the Boots of stone and Drake's claw to create Boots of Brimstone? This cannot be reversed.";
const SUCCESS_TEXT = "You successfully combine the Boots of stone and Drake's claw to create Boots of Brimstone.";
const ANIMATION = 4462; // human_xbow_enchant_arrowtip
const SPOTANIM = 759; // xbows_enchanting_tips_spot
const SOUND = 140;

let api;

/** The slots of the claw and boots that would be consumed (never a restricted copy), or null. */
function ingredientSlots(player) {
  const { DRAKES_CLAW, BOOTS_OF_STONE } = api.core.ItemIdentifiers;
  const items = player.getInventory().getItems();
  const plainSlot = (id) => items.findIndex((item) => item?.getId() === id && !restricted(item));
  const claw = plainSlot(DRAKES_CLAW);
  const boots = plainSlot(BOOTS_OF_STONE);
  return claw >= 0 && boots >= 0 ? { claw, boots } : null;
}

function cancel(player) {
  player.getPacketSender().sendInterfaceRemoval();
}

function showMenu(player) {
  api.sendMultiChatboxPrompt(player, MENU_TITLE,
    PROCEED, () => proceed(player),
    CANCEL, () => cancel(player));
}

/** Claw on boots (either way round): warn first, nothing is consumed yet. */
function ask({ player, usedItem, usedWithItem }) {
  if (restricted(usedItem) || restricted(usedWithItem)) {
    player.sendMessage(PRESET_TEXT);
    return;
  }
  if (!ingredientSlots(player)) return false;
  const { ItemIdentifiers, DialogueChainBuilder, DoubleItemStatementDialogue, ActionDialogue } = api.core;
  const chain = new DialogueChainBuilder();
  chain.add(new DoubleItemStatementDialogue(0, ItemIdentifiers.BOOTS_OF_STONE, ItemIdentifiers.DRAKES_CLAW, CONFIRM_TEXT));
  chain.add(new ActionDialogue(1, { execute: () => showMenu(player) }));
  player.getDialogueManager().startDialogues(chain);
}

function proceed(player) {
  const { Task, TaskManager } = api.core;
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(1);
    }
    execute() {
      this.stop();
      combine(player);
    }
  })());
}

/** The items are checked again here: the inventory may have changed since the prompt. */
function combine(player) {
  const slots = ingredientSlots(player);
  if (!slots) {
    cancel(player);
    return;
  }
  const { ItemIdentifiers, Item, Animation, Graphic, DialogueChainBuilder, ItemStatementDialogue, EndDialogue } = api.core;
  const inventory = player.getInventory();
  inventory.setItem(slots.boots, new Item(-1, 0));
  inventory.setItem(slots.claw, new Item(ItemIdentifiers.BOOTS_OF_BRIMSTONE, 1));
  inventory.refreshItems();
  player.performAnimation(new Animation(ANIMATION));
  player.performGraphic(new Graphic(SPOTANIM));
  player.getPacketSender().sendSound(SOUND, 1, 0);
  const chain = new DialogueChainBuilder();
  chain.add(new ItemStatementDialogue(0, ItemIdentifiers.BOOTS_OF_BRIMSTONE, SUCCESS_TEXT));
  chain.add(new EndDialogue(1));
  player.getDialogueManager().startDialogues(chain);
}

module.exports = {
  name: "BootsOfBrimstone",
  description: "Lets players combine a Drake's claw with boots of stone into Boots of Brimstone, after a warning and a Proceed or Cancel menu.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    api.onItemOnItem("Drake's claw", "Boots of stone", ask, { noted: false });
  },
};
