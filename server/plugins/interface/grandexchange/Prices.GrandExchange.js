/**
 * The Grand Exchange pricing experts' Prices option: ge_pricelist (237), a list of guide prices.
 * Wiki: https://oldschool.runescape.wiki/w/Grand_Exchange#Pricing_experts
 *
 * Each expert's list is a cache inventory whose stack counts are the items' guide prices; script
 * 799 (ge_pricelist) draws it under the list's title. The lists are in data/ge-price-lists.json.
 *
 * Brugsen Bursen's Prices asks about one item instead (rsprox 3236, tick 1316): the chatbox item
 * search, then the item in an objectbox with its price and Done/Another. Done is the player's
 * "Thank you."; Another searches again.
 */
const LISTS = require("../data/ge-price-lists.json");

const PRICELIST = 237;
const MAIN_MODAL = (161 << 16) | 16;
// ge_pricelist:list takes Examine (op 10) on each entry.
const LIST = (PRICELIST << 16) | 2;
const LIST_EVENTS = 1 << 10;
const EXAMINE_OP = 10;
// ge_pricelist:displaymode switches the list between its two layouts.
const DISPLAY_MODE = (PRICELIST << 16) | 4;
const DISPLAY_MODE_VARBIT = 4440; // ge_pricelist_mode
const SCRIPT_MAINMODAL_OPEN = 2524;
const SCRIPT_PRICELIST = 799;
const BRUGSEN = "Brugsen Bursen";
const SCRIPT_ITEM_SEARCH = 750; // meslayer_mode14
const SEARCH_PROMPT = "Select an item to ask about its price:";
const OBJECTBOX = 193 << 16; // objectbox:universe, whose sub is the button picked
const SCRIPT_OBJBOX_BUTTONS = 2868; // objbox_setbuttons
const CHATHAP1 = 567;
// Players looking at one of Brugsen's prices.
const quoted = new WeakSet();
// The list open per player: its NPC's entry in LISTS.
const open = new WeakMap();
let api;
let price;

function openPrices(event) {
  const { player } = event;
  const list = LISTS[event.definition?.getName?.() ?? event.npc?.getDefinition?.()?.getName?.()];
  if (!list) return false;
  player.getMovementQueue().reset();
  player.getPacketSender().sendInterfaceRemoval();
  player.setInterfaceId(PRICELIST);
  open.set(player, list);
  player.getPacketSender()
    .sendInventory(list.inventory, list.items.length, list.items.map((id) => ({ id, amount: price(id) })))
    .sendInterfaceScript(SCRIPT_MAINMODAL_OPEN, [-1, -1])
    .sendSubInterface(MAIN_MODAL, PRICELIST, 0)
    .sendInterfaceScript(SCRIPT_PRICELIST, [list.inventory, list.title])
    .sendInterfaceFlagsRange(LIST, 0, list.items.length - 1, LIST_EVENTS);
  return true;
}

function askBrugsen({ player }) {
  player.getMovementQueue().reset();
  player.getPacketSender().sendInterfaceRemoval();
  search(player);
  return true;
}

function search(player) {
  player.setEnteredSyntaxAction({ execute: (input) => quote(player, Number(input)) });
  player.getPacketSender().sendInterfaceScript(SCRIPT_ITEM_SEARCH, [SEARCH_PROMPT, 1, -1, 0]);
}

function quote(player, id) {
  const definition = api.core.ItemDefinition.forId(id);
  if (!Number.isInteger(id) || id < 0 || !definition?.getName?.()) return;
  api.core.ItemStatementDialogue.send(player, id, `${definition.getName()}:<br><br>${price(id).toLocaleString("en-US")} coins`);
  player.getPacketSender().sendInterfaceScript(SCRIPT_OBJBOX_BUTTONS, ["Done|Another"]);
  quoted.add(player);
}

function answerQuote({ player, action }) {
  if (!quoted.delete(player)) return false;
  // Another box from a talk opened since (the dialogue manager's) is not ours.
  if (player.getDialogueManager().getCurrent?.()) return false;
  if (action === 1) {
    search(player);
    return true;
  }
  const { DialogueChainBuilder, PlayerDialogue } = api.core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new PlayerDialogue(0, "Thank you.", CHATHAP1)));
  return true;
}

function openList(player) {
  return player.getInterfaceId() === PRICELIST ? open.get(player) : undefined;
}

function examine({ player, slot, action, opId }) {
  const list = openList(player);
  const id = list?.items[slot];
  if ((opId ?? action) !== EXAMINE_OP || !Number.isInteger(id)) return false;
  api.core.examineItem(player, id, 1);
  return true;
}

function toggleDisplay({ player }) {
  if (!openList(player)) return false;
  const sender = player.getPacketSender();
  sender.sendVarbit(DISPLAY_MODE_VARBIT, sender.getVarbit(DISPLAY_MODE_VARBIT) ? 0 : 1);
  return true;
}

module.exports = function attach(pluginApi, guidePrice) {
  api = pluginApi;
  price = guidePrice;
  api.onNpcsInteraction(Object.keys(LISTS), { Prices: openPrices });
  api.onNpcInteraction(BRUGSEN, { Prices: askBrugsen });
  api.onInterfaceActionButton(OBJECTBOX, answerQuote);
  api.onInterfaceActionButton(LIST, examine);
  api.onInterfaceActionButton(DISPLAY_MODE, toggleDisplay);
};
module.exports.LISTS = LISTS;
module.exports._test = { askBrugsen, quote, answerQuote };
