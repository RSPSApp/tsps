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
const OBJECTBOX_GROUP = 193;
const OBJECTBOX = OBJECTBOX_GROUP << 16; // objectbox:universe, whose sub is the button picked
const PRICE_CHECKER = "Brugsen's price checker"; // his transcript's open_interface target
const SCRIPT_OBJBOX_BUTTONS = 2868; // objbox_setbuttons
const CHATHAP1 = 567;
// The quote box each player is looking at.
const quotes = new WeakMap();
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
  search(player);
  return true;
}

/** Talk-to's "Can you tell me the price of an item?": his transcript opens the same search; Done gives its "Thank you.". */
function priceChecker(event) {
  if (event.action !== "open_interface" || event.target !== PRICE_CHECKER) return;
  event.handled = true;
  event.end = true;
  search(event.player);
}

function search(player) {
  player.getDialogueManager().reset();
  player.getPacketSender().sendInterfaceRemoval();
  player.setEnteredSyntaxAction({ search: "item", execute: (input) => quote(player, Number(input)) });
  player.getPacketSender().sendInterfaceScript(SCRIPT_ITEM_SEARCH, [SEARCH_PROMPT, 1, -1, 0]);
}

/** The quote is a dialogue of its own (as Puppies' questions are), so closing or replacing the chat ends it. */
function quote(player, id) {
  const { DialogueChainBuilder, ItemStatementDialogue } = api.core;
  const definition = api.core.ItemDefinition.forId(id);
  if (!Number.isInteger(id) || id < 0 || !definition?.getName?.()) return;
  const box = new class extends ItemStatementDialogue {
    send(target) {
      super.send(target);
      target.getPacketSender().sendInterfaceScript(SCRIPT_OBJBOX_BUTTONS, ["Done|Another"]);
    }
  }(0, id, `${definition.getName()}:<br><br>${price(id).toLocaleString("en-US")} coins`);
  quotes.set(player, box);
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(box));
}

function answerQuote(event) {
  const { player, action } = event;
  const box = quotes.get(player);
  if (!box || player.getDialogueManager().getCurrent() !== box
      || !player.getPacketSender().isChatboxInterface(OBJECTBOX_GROUP)) return false;
  if (action !== 0 && action !== 1) return false;
  event.handled = true;
  quotes.delete(player);
  if (action === 1) {
    search(player);
    return true;
  }
  const { DialogueChainBuilder, PlayerDialogue } = api.core;
  player.getDialogueManager().reset();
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
  api.onCustomEvent("npc-dialogue:action", priceChecker);
  api.onInterfaceActionButton(LIST, examine);
  api.onInterfaceActionButton(DISPLAY_MODE, toggleDisplay);
};
module.exports.LISTS = LISTS;
module.exports._test = { askBrugsen, priceChecker, quote, answerQuote };
