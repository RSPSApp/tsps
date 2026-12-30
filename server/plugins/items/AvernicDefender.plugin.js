/**
 * Avernic defender (Wiki: Avernic defender, Avernic defender hilt, and both items' transcripts).
 *
 * The hilt on a dragon defender warns that the hilt can't be had back, then asks "Proceed regardless?".
 * Yes puts the Avernic defender in the dragon defender's slot and empties the hilt's, with no message
 * (rsprox 3285, rev 234, t26901-26904: a Grid Master world, word for word the Wiki's transcript 15007684;
 * its slot was also the first free one, so keeping the slot is our reading).
 * Dismantle warns (rsprox 1000310, rev 227, t4528), asks the same and returns the dragon defender in place,
 * destroying the hilt; its last box is the Wiki's (14829468). Inspect on the hilt gives the Wiki's line.
 * Only the ordinary dragon defender takes the hilt: the copy lent kits use and the bank placeholders share its
 * name, so the name hook matches them too, and they are left to "Nothing interesting happens." (#11707).
 * Preset (untradeable, unbankable) copies never convert: they are refused at the prompt. Yes takes the very items
 * the warning was opened for, wherever they were moved to, and nothing if one is gone or no longer qualifies.
 */
const INSPECT_LINE = "You raise the hilt, inspecting each section carefully. It looks as though it could combine with a powerful parrying dagger.";
const COMBINE_WARNING = "WARNING: You will not be able to re-obtain the Avernic hilt after<br>combining it with a dragon defender.";
const DISMANTLE_WARNING = "WARNING: You will not be able to re-obtain the Avernic hilt. It will<br>become too damaged in the process and you will be left with only a<br>Dragon defender.";
const DISMANTLED_TEXT = "You dismantle your Avernic defender and are left with only a Dragon defender.";
const QUESTION = "Proceed regardless?";

const PRESET_TEXT = "Preset items cannot be used for this.";

let api = null;
let core = null;

/** Preset (and other untradeable or unbankable) copies keep their restrictions, so they never convert. */
function restricted(item) {
  const Item = core.Item;
  return !!item && (item.isPresetItem?.() === true
    || item.getMetaValue?.(Item.PRESET_META) === true
    || item.getMetaValue?.(Item.UNTRADEABLE_META) === true
    || item.getMetaValue?.(Item.UNBANKABLE_META) === true);
}

/** Where the inventory holds this very item, -1 once it is gone, changed or restricted. */
function heldSlot(player, item, itemId) {
  return item.getId() === itemId && !restricted(item) ? player.getInventory().getItems().indexOf(item) : -1;
}

/** The warning box, then "Proceed regardless?". */
function warn(player, warning, proceed) {
  const { DialogueChainBuilder, StatementDialogue, ActionDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder()
    .add(new StatementDialogue(0, warning))
    .add(new ActionDialogue(1, { execute: () => api.sendMultiChatboxPrompt(player, QUESTION, "Yes.", proceed, "No.", () => {}) })));
}

function combine({ player, usedItem, usedWithItem }) {
  const I = core.ItemIdentifiers;
  const [hilt, defender] = usedItem.getId() === I.AVERNIC_DEFENDER_HILT ? [usedItem, usedWithItem] : [usedWithItem, usedItem];
  if (hilt.getId() !== I.AVERNIC_DEFENDER_HILT || defender.getId() !== I.DRAGON_DEFENDER) return false;
  if (restricted(hilt) || restricted(defender)) {
    player.sendMessage(PRESET_TEXT);
    return true;
  }
  warn(player, COMBINE_WARNING, () => {
    const inventory = player.getInventory();
    const hiltSlot = heldSlot(player, hilt, I.AVERNIC_DEFENDER_HILT);
    const defenderSlot = heldSlot(player, defender, I.DRAGON_DEFENDER);
    if (hiltSlot < 0 || defenderSlot < 0) return;
    inventory.setItem(hiltSlot, new core.Item(-1, 0));
    inventory.setItem(defenderSlot, new core.Item(I.AVERNIC_DEFENDER, 1));
    inventory.refreshItems();
  });
  return true;
}

function dismantle({ player, item }) {
  const I = core.ItemIdentifiers;
  if (restricted(item)) {
    player.sendMessage(PRESET_TEXT);
    return true;
  }
  warn(player, DISMANTLE_WARNING, () => {
    const inventory = player.getInventory();
    const slot = heldSlot(player, item, I.AVERNIC_DEFENDER);
    if (slot < 0) return;
    inventory.setItem(slot, new core.Item(I.DRAGON_DEFENDER, 1));
    inventory.refreshItems();
    player.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
      .add(new core.StatementDialogue(0, DISMANTLED_TEXT))
      .add(new core.EndDialogue(1)));
  });
  return true;
}

function inspect({ player }) {
  player.sendMessage(INSPECT_LINE);
}

module.exports = {
  name: "AvernicDefender",
  description: "Avernic defender: combine the hilt with a dragon defender, dismantle it back, and inspect the hilt, with confirmations and preset-item protection.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    core = api.core;
    api.onItemOnItem("Avernic defender hilt", "Dragon defender", combine, { noted: false });
    api.onItemAction("Avernic defender", { Dismantle: dismantle });
    api.onItemAction("Avernic defender hilt", { Inspect: inspect });
  },
  _test: { combine, dismantle, inspect },
};
