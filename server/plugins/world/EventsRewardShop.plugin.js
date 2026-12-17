/**
 * Nevet's Events Reward Shop north of the Grand Exchange (https://oldschool.runescape.wiki/w/Nevet,
 * https://oldschool.runescape.wiki/w/Events_Reward_Shop): the Grid Master cosmetics, bought on the
 * main character with the Grid Points earned on the account's Grid Master character. Her lines are
 * the Wiki's transcript.
 *
 * The cache has the shop: interface event_rewards (927), which draws the stock of db row 6926 (the
 * event's item, count, price triples) and the balance from varp event_points_currency. A click on
 * an entry (927:9, one child an entry) selects it; the client draws the offer and its question, and
 * the question's Confirm (927:22) buys what was selected (checked in the web client).
 * The npc is events_shop, which shows Trade once varbit events_shop_owner_met is set.
 *
 * The balance is what the Grid Master save's completed tiles are worth, less what this character
 * has spent, so nothing is ever written to the other save. Not here: a view on other worlds (the
 * client's own "Info" mode).
 */
const Data = require("../modes/gridmaster/Data.GridMaster");
const Grid = require("../modes/gridmaster/Grid.GridMaster");

const MET_ATTRIBUTE = "events-shop:met";
const SPENT_ATTRIBUTE = "events-shop:spent";
const SELECTED_ATTRIBUTE = "events-shop:selected";

const NAME = "Nevet";
const NPC_GAMEVAL = "events_shop";
/** Her chat head: the spawned events_shop is a multi-npc with no name or head of its own. */
const HEAD_GAMEVAL = "events_shop_1op";
const SPAWN = { x: 3154, y: 3514, z: 0 };
const INTERFACE = 927;
const LIST_COMPONENT = (INTERFACE << 16) | 9;
const CONFIRM_COMPONENT = (INTERFACE << 16) | 22;
const MAIN_MODAL = (161 << 16) | 16;
const MAINMODAL_BACKGROUND_SCRIPT = 917;
/** bingo_events row jagex_bingo_event1: column 7 is the shop's (obj, count, price) triples. */
const EVENT_ROW = 6926;
const STOCK_COLUMN = 7;

const LINES = {
  greet: "Hello! Looking to buy?",
  asking: "What are you selling?",
  selling: "A selection of items for those who partake in variety! That said, be aware that I have little interest in coins...",
  right: "Right...",
  box: "You can only purchase items from the Events Rewards Shop using Event Points. Event Points can only be earned within limited-time Events on separate worlds.",
  again: "So, looking to buy?",
  yes: "Yes please.",
  pass: "I'll pass.",
  fair: "Fair enough.",
  busy: "Hey there! Sorry, I'd love to talk, but I'm very busy right now.",
  elsewhere: "Hey there. I'm afraid I don't have anything for sale at the moment. Maybe another time?",
  mainOnly: "You can only purchase items from the events Rewards Shop while on your main profile.",
  // Ours: no capture shows a refused purchase.
  poor: "You don't have enough Event Points.",
  full: "You don't have enough inventory space.",
  bought: "You buy {item} for {price} Event Points.",
};

let api;
let core;
let stock = null;

function shopStock() {
  if (stock) return stock;
  const values = core.CacheDefinitions.getDbRow(EVENT_ROW)?.columns.get(STOCK_COLUMN) ?? [];
  stock = [];
  for (let n = 0; n + 2 < values.length; n += 3) stock.push({ itemId: Number(values[n]), amount: Number(values[n + 1]), price: Number(values[n + 2]) });
  return stock;
}

/** The Grid Points the account's Grid Master character has earned (0 without one). */
function earned(player) {
  const save = core.GameConstants.PLAYER_PERSISTENCE?.load(player.getUsername(), "gridmaster");
  const state = save?.attributes?.[Grid.STATE_ATTRIBUTE];
  if (!state?.progress) return 0;
  return Grid.pointsOf(Data.load(core.CacheDefinitions).tiles, { progress: state.progress });
}

function spent(player) {
  return Number(player.getAttribute(SPENT_ATTRIBUTE)) || 0;
}

function balance(player) {
  return Math.max(0, earned(player) - spent(player));
}

function npcId() {
  return core.CacheDefinitions.getNpcId(NPC_GAMEVAL);
}

function head() {
  return core.CacheDefinitions.getNpcId(HEAD_GAMEVAL);
}

function show(player, ...dialogues) {
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(...dialogues));
}

function choose(index, player, options, title = "Select an option") {
  const { OptionDialogue } = core;
  return new OptionDialogue(index, { executeOption: (option) => {
    player.getPacketSender().sendInterfaceRemoval();
    options[Number(option) - 1]?.[1]();
  } }, ...options.map(([label]) => label)).setTitle(title);
}

/** Why she won't trade here, or null. */
function closed(player) {
  if (player.getProfile() !== "main") return "elsewhere";
  // Only members may buy (Wiki).
  return core.WorldDefinition.isMembersWorld() ? null : "busy";
}

function sendMet(player) {
  const varbit = core.CacheDefinitions.getVarbitId("events_shop_owner_met");
  player.getPacketSender().sendVarbit(varbit, player.getAttribute(MET_ATTRIBUTE) === true ? 1 : 0);
}

function sendBalance(player) {
  player.getPacketSender().sendConfig(core.CacheDefinitions.getVarpId("event_points_currency"), balance(player));
}

function open(player) {
  const sender = player.getPacketSender();
  player.setAttribute(SELECTED_ATTRIBUTE, null);
  sendBalance(player);
  sender.sendInterfaceScript(MAINMODAL_BACKGROUND_SCRIPT, [-1, -3]);
  player.setInterfaceId(INTERFACE);
  sender.sendSubInterface(MAIN_MODAL, INTERFACE, 0);
  sender.sendInterfaceFlagsRange(LIST_COMPONENT, 0, shopStock().length - 1, 1 << 1);
  // A static component's own click: child -1.
  sender.sendInterfaceFlagsRange(CONFIRM_COMPONENT, -1, -1, 1 << 1);
}

/**
 * Both ways into the shop go through the Bank PIN (Wiki: Events Reward Shop is in Category:Bank PIN protection;
 * bank-pin.json guardShops "1481": "events-shop"): a locked PIN asks first, then reopens the shop.
 */
function openGuarded(player) {
  const request = { player, feature: "events-shop", resume: () => open(player) };
  api.emitCustomEvent("bank-pin:guard", request);
  if (!request.locked) open(player);
}

function refuseTalk(player, reason) {
  const { NpcDialogue, StatementDialogue } = core;
  const lines = [new NpcDialogue(0, head(), LINES[reason])];
  if (reason === "elsewhere") lines.push(new StatementDialogue(1, LINES.mainOnly));
  show(player, ...lines);
}

/** The explanation box: live sets the met varbit on the tick it appears (rsprox 1001397, t3303), which gives her Trade. */
function meetingBox(index) {
  return new (class extends core.StatementDialogue {
    send(player) {
      if (player.getAttribute(MET_ATTRIBUTE) !== true) {
        player.setAttribute(MET_ATTRIBUTE, true);
        sendMet(player);
      }
      super.send(player);
    }
  })(index, LINES.box);
}

/**
 * "Yes please.", then the shop opens on its Continue, the chat box closed first (rsprox 1001397, t3307-t3308:
 * live closes 217 on the tick it opens 927; left up, its own Continue would close the shop).
 */
function yes(player, index = 0) {
  return [new core.PlayerDialogue(index, LINES.yes), new core.ActionDialogue(index + 1, { execute: () => {
    player.getPacketSender().sendInterfaceRemoval();
    openGuarded(player);
  } })];
}

function explain(player, then, first = false) {
  const { PlayerDialogue, NpcDialogue } = core;
  const start = first ? 1 : 0;
  show(player,
    ...(first ? [new NpcDialogue(0, head(), LINES.greet)] : []),
    new PlayerDialogue(start, LINES.asking),
    new NpcDialogue(start + 1, head(), LINES.selling),
    new PlayerDialogue(start + 2, LINES.right),
    meetingBox(start + 3),
    new NpcDialogue(start + 4, head(), LINES.again),
    choose(start + 5, player, then));
}

function talk({ player }) {
  const reason = closed(player);
  if (reason) {
    refuseTalk(player, reason);
    return true;
  }
  const { PlayerDialogue, NpcDialogue } = core;
  const buy = [LINES.yes, () => show(player, ...yes(player))];
  const pass = [LINES.pass, () => show(player, new PlayerDialogue(0, LINES.pass), new NpcDialogue(1, head(), LINES.fair))];
  if (player.getAttribute(MET_ATTRIBUTE) === true) {
    show(player, new NpcDialogue(0, head(), LINES.greet),
      choose(1, player, [buy, [LINES.asking, () => explain(player, [buy, pass])], pass]));
    return true;
  }
  // Her first meeting (rsprox 1001397): no menu, she explains what she sells; Trade appears when the box does.
  explain(player, [buy, pass], true);
  return true;
}

function trade({ player }) {
  const reason = closed(player);
  if (reason) refuseTalk(player, reason);
  else openGuarded(player);
  return true;
}

/** The stock entry of a clicked list child (the client makes one an entry, in the stock's order). */
function entryAt(child) {
  return shopStock()[Number(child)] ?? null;
}

function select({ player, slot }) {
  if (player.getInterfaceId() !== INTERFACE) return;
  player.setAttribute(SELECTED_ATTRIBUTE, entryAt(slot)?.itemId ?? null);
}

/** The selected entry bought, or refused with why. */
function purchase(player) {
  const entry = shopStock().find(({ itemId }) => itemId === player.getAttribute(SELECTED_ATTRIBUTE));
  if (!entry) return;
  if (balance(player) < entry.price) {
    player.sendMessage(LINES.poor);
    return;
  }
  const inventory = player.getInventory();
  if (inventory.getFreeSlots() < entry.amount) {
    player.sendMessage(LINES.full);
    return;
  }
  player.setAttribute(SPENT_ATTRIBUTE, spent(player) + entry.price);
  inventory.adds(entry.itemId, entry.amount);
  inventory.refreshItems();
  const name = core.ItemDefinition.forId(entry.itemId).getName();
  player.sendMessage(LINES.bought.replace("{item}", name).replace("{price}", entry.price.toLocaleString("en-GB")));
  api.emitCustomEvent("persistence:save", { player, reason: "events-shop" });
}

/**
 * Confirm: the client covers the shop with a spinner until it is drawn again, so it is opened
 * afresh (which also forgets the selection) whatever came of the purchase.
 */
function buy({ player }) {
  if (player.getInterfaceId() !== INTERFACE || closed(player)) return;
  purchase(player);
  player.getPacketSender().closeSubInterface(MAIN_MODAL);
  open(player);
}

function spawnNevet() {
  api.spawnNpc({ id: npcId(), ...SPAWN, wanderRadius: 0 });
}

function login({ player }) {
  sendMet(player);
}

module.exports = {
  name: "EventsRewardShop",
  description: "Nevet's Events Reward Shop at the Grand Exchange: Grid Master cosmetics for the Grid Points the account's Grid Master character earned.",
  _test: { shopStock, earned, balance, open, select, buy, talk, trade, entryAt, SELECTED_ATTRIBUTE, SPENT_ATTRIBUTE, MET_ATTRIBUTE, LIST_COMPONENT, CONFIRM_COMPONENT },
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    api.persistAttribute(MET_ATTRIBUTE, false);
    api.persistAttribute(SPENT_ATTRIBUTE, 0);
    api.onServerStartup(spawnNevet);
    api.onPlayerLogin(login);
    api.onNpcInteraction(NAME, { "Talk-to": talk, Trade: trade });
    api.onInterfaceActionButton(LIST_COMPONENT, select);
    api.onInterfaceActionButton(CONFIRM_COMPONENT, buy);
  },
};
