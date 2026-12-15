/**
 * Wesley in Nardah crushes what a pestle and mortar would, for 50 coins an item
 * (https://oldschool.runescape.wiki/w/Wesley; plugins/npcs/data/wesley.json is the Wiki's list).
 *
 * rsprox.net recordings 1834 (ticks 3969-3972 and 4156-4163) and 1788 (tick 17639), rev 227:
 * - an item he crushes, noted or not, used on him opens "Select an option": "Crush 1: 50 coins",
 *   "Crush X: 50 coins each", "Crush <held>: <held x 50> coins", "Cancel";
 * - the choice crushes them on the spot, noted ones staying noted (250 noted blue dragon scales ->
 *   250 noted dragon scale dust; 44 noted superior dragon bones -> 44 noted crushed ones), takes
 *   the coins, and opens the objectbox with the unnoted product: "Wesley puts your items in his
 *   mortar and crushes them. You pay him 12,500 coins."
 * Transcript:Wesley (npc-dialogues.json "Wesley") gives the rest, played from its variants:
 * "No, that's not the sort of thing I like crushing." for anything else, "Sorry, I charge 50 coins
 * per item." without the coins, and the lava scale warning (3 shards a scale) before those are crushed.
 */
const fs = require("fs");
const path = require("path");

const NPC_NAME = "Wesley";
const MENU_TITLE = "Select an option";
/** Ours: the prompt Crush X opens has no recording. */
const AMOUNT_PROMPT = "Enter amount:";
/** Transcript:Wesley's Incomplete note names this line; no recording shows when he says it. */
const NO_SPACE = "You should probably free up some inventory space first.";
const REFUSE_VARIANT = "using-something-on-him-that-he-does-not-crush";
const NO_COINS_VARIANT = "using-something-on-him-without-enough-coins";

let api = null;
let core = null;
let DATA = null;
/** A lava scale crush waiting for "3 shards per scale is fine.": player -> { entry, usedId, amount }. */
const pending = new WeakMap();

function data() {
  if (DATA) return DATA;
  const raw = JSON.parse(fs.readFileSync(path.join(__dirname, "data", "wesley.json"), "utf8"));
  const obj = (name) => core.CacheDefinitions.getObjId(name);
  DATA = {
    fee: raw.fee,
    crushes: raw.crushes.map((entry) => ({ ...entry, itemId: obj(entry.item), productId: obj(entry.product), amount: entry.amount ?? 1 })),
  };
  return DATA;
}

const coins = (amount) => amount.toLocaleString("en-US");

function isWesley(event) {
  const definition = event.definition ?? event.target?.getDefinition?.();
  return definition?.getName?.() === NPC_NAME;
}

/** Preset, untradeable and unbankable copies keep their restrictions: he never turns one into a plain product. */
function restricted(item) {
  const { Item } = core;
  return item?.isPresetItem?.() === true
    || item?.getMetaValue?.(Item.PRESET_META) === true
    || item?.getMetaValue?.(Item.UNTRADEABLE_META) === true
    || item?.getMetaValue?.(Item.UNBANKABLE_META) === true;
}

function plainAmount(inventory, id) {
  return inventory.getItems().reduce((sum, item) => (item && item.getId() === id && !restricted(item) ? sum + item.getAmount() : sum), 0);
}

function takePlain(inventory, id, count) {
  let left = count;
  inventory.getItems().forEach((item, slot) => {
    if (left <= 0 || !item || item.getId() !== id || restricted(item)) return;
    const take = Math.min(item.getAmount(), left);
    inventory.deleteAtSlot(slot, take, false);
    left -= take;
  });
}

/** The entry for an item used on him, noted or not, with what a crush of it gives. */
function crushFor(usedId) {
  const definition = core.ItemDefinition.forId(usedId);
  if (!definition) return null;
  const noted = definition.isNoted();
  const entry = data().crushes.find((crush) => crush.itemId === (noted ? definition.unNote() : usedId));
  if (!entry) return null;
  // A noted item gives the noted product, as recorded. A product with no note (lava scale shards stack; ground
  // ashes, ground charcoal and karambwan paste have none) comes back unnoted, as many as there is room for (ours:
  // the Wiki says noted items work, and no recording has one of these noted).
  const product = core.ItemDefinition.forId(entry.productId);
  const noteId = product.getNoteId?.() ?? -1;
  const outputId = noted && !product.isStackable() && noteId > 0 ? noteId : entry.productId;
  return { entry, usedId, outputId };
}

/** Whether `amount` of the output fits once the items and coins are gone, worked out on a copy of the inventory. */
function fits(player, crush, count, fee) {
  const { Inventory, Item, ItemIdentifiers } = core;
  const plan = new Inventory(player).setItems(player.getInventory().getCopiedItems());
  plan.deleted(crush.usedId, count, false);
  plan.deleted(ItemIdentifiers.COINS, count * fee, false);
  const amount = count * crush.entry.amount;
  return plan.getAddableAmount(new Item(crush.outputId, amount)) >= amount;
}

/** The most of `count` crushes whose output fits (a noted input with an unnoted product needs a slot each). */
function mostThatFit(player, crushing, count, fee) {
  if (fits(player, crushing, count, fee)) return count;
  let low = 0;
  let high = count - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (fits(player, crushing, mid, fee)) low = mid;
    else high = mid - 1;
  }
  return low;
}

function line(player, npcId, variant) {
  api.emitCustomEvent("npc-dialogue:start", { player, npc: null, npcId, variant, exact: true, handled: false });
}

/**
 * Crushes up to `requested` of the used item: as many as are held and paid for (ours: no recording
 * asks for more than the coins cover), and as many as there is room for. Returns the objectbox's text, or a refusal: "coins" or "space".
 */
function crush(player, crushing, requested) {
  const { fee } = data();
  const inventory = player.getInventory();
  const { ItemIdentifiers } = core;
  let count = Math.min(requested, plainAmount(inventory, crushing.usedId), Math.floor(inventory.getAmount(ItemIdentifiers.COINS) / fee));
  if (plainAmount(inventory, crushing.usedId) <= 0 || requested <= 0) return { refused: "none" };
  if (count <= 0) return { refused: "coins" };
  const fitting = mostThatFit(player, crushing, count, fee);
  if (fitting <= 0) return { refused: "space" };
  count = fitting;
  takePlain(inventory, crushing.usedId, count);
  inventory.deleteNumber(ItemIdentifiers.COINS, count * fee);
  inventory.adds(crushing.outputId, count * crushing.entry.amount);
  inventory.refreshItems();
  api.emitCustomEvent("wesley:crushed", { player, itemId: crushing.entry.itemId, productId: crushing.entry.productId, amount: count });
  // Rec 1834 tick 3972: the plural line; the Wiki writes "item[s]" for one.
  const text = count === 1
    ? `Wesley puts your item in his mortar and crushes it. You pay him ${coins(fee)} coins.`
    : `Wesley puts your items in his mortar and crushes them. You pay him ${coins(count * fee)} coins.`;
  return { text, boxItem: crushing.entry.productId };
}

function refuse(player, npcId, refused) {
  if (refused === "coins") line(player, npcId, NO_COINS_VARIANT);
  else if (refused === "space") sayLine(player, npcId, NO_SPACE);
}

function sayLine(player, npcId, text) {
  const { DialogueChainBuilder, NpcDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new NpcDialogue(0, npcId, text)));
}

/** The amount chosen: lava scales first play his warning, the rest are crushed at once. */
function chosen(player, npcId, crushing, amount) {
  if (amount <= 0) return;
  if (crushing.entry.variant) {
    pending.set(player, { crushing, amount, npcId });
    line(player, npcId, crushing.entry.variant);
    return;
  }
  const result = crush(player, crushing, amount);
  if (result.refused) return void refuse(player, npcId, result.refused);
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.ItemStatementDialogue(0, result.boxItem, result.text)));
}

function promptAmount(player, npcId, crushing) {
  player.setEnteredAmountAction({ execute: (amount) => chosen(player, npcId, crushing, Math.max(0, Math.floor(Number(amount) || 0))) });
  player.getPacketSender().sendEnterAmountPrompt(AMOUNT_PROMPT);
}

function useOnWesley(event) {
  if (!isWesley(event)) return;
  event.handled = true;
  const { player, itemId } = event;
  const npcId = event.npcId ?? event.target?.getId?.();
  const crushing = crushFor(itemId);
  if (!crushing) return void line(player, npcId, REFUSE_VARIANT);
  const { fee } = data();
  if (player.getInventory().getAmount(core.ItemIdentifiers.COINS) < fee) return void line(player, npcId, NO_COINS_VARIANT);
  const held = plainAmount(player.getInventory(), itemId);
  if (held <= 0) return;
  const options = [
    `Crush 1: ${coins(fee)} coins`, () => chosen(player, npcId, crushing, 1),
    `Crush X: ${coins(fee)} coins each`, () => promptAmount(player, npcId, crushing),
  ];
  // Ours: with one held, no recording shows whether the all-option is still drawn; it would repeat "Crush 1".
  if (held > 1) options.push(`Crush ${coins(held)}: ${coins(held * fee)} coins`, () => chosen(player, npcId, crushing, held));
  options.push("Cancel", () => {});
  api.sendMultiChatboxPrompt(player, MENU_TITLE, ...options);
}

/** Transcript:Wesley's lava scale branch ends in the crush box: the crush happens there, with its real text. */
function onDialogueAction(event) {
  if (event.kind !== "message" || !event.player) return;
  const waiting = pending.get(event.player);
  if (!waiting || core.NpcDefinition.forId(event.npcId)?.getName?.() !== NPC_NAME) return;
  pending.delete(event.player);
  const result = crush(event.player, waiting.crushing, waiting.amount);
  if (result.refused === "coins") {
    event.steps = [{ npc: "Sorry, I charge 50 coins per item." }];
    return;
  }
  if (result.refused === "space") {
    event.steps = [{ npc: NO_SPACE }];
    return;
  }
  if (result.refused) {
    event.end = true;
    return;
  }
  event.text = result.text;
  event.box = { items: [result.boxItem] };
}

function start(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
}

module.exports = {
  name: "Wesley",
  description: "Wesley in Nardah crushes pestle-and-mortar items, noted or not, for 50 coins each: the Crush 1/X/all menu and the recorded crush box.",
  members: true,
  register(pluginApi) {
    start(pluginApi);
    pluginApi.onItemOnNpc(useOnWesley);
    pluginApi.onCustomEvent("npc-dialogue:action", onDialogueAction);
  },
  _test: { start, data, crushFor, crush, useOnWesley, chosen, onDialogueAction, pending },
};
