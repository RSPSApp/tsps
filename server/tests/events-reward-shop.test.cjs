// Nevet's Events Reward Shop (Wiki "Events Reward Shop"): Grid Master cosmetics for Grid Points.
// Run after `yarn build`: node --test tests/events-reward-shop.test.cjs
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, beforeEach } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const Shop = require("../plugins/world/EventsRewardShop.plugin");
const Data = require("../plugins/modes/gridmaster/Data.GridMaster");

let core;
let members = true;
/** The account's Grid Master save, as persistence would load it. */
let gridSave = null;
const loads = [];
/** Custom events the shop emitted; a test may lock the Bank PIN by setting `pinLocked`. */
const emitted = [];
let pinLocked = false;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = {
    ...PluginManager.getCoreApi(),
    GameConstants: { PLAYER_PERSISTENCE: { load: (username, profile) => { loads.push([username, profile]); return gridSave; } } },
    WorldDefinition: { isMembersWorld: () => members },
    ItemDefinition: { forId: () => ({ getName: () => "Grid master tabard" }) },
    DialogueChainBuilder: class { constructor() { this.chain = []; } add(...entries) { this.chain.push(...entries); return this; } },
    NpcDialogue: class { constructor(index, npc, text) { Object.assign(this, { index, npc, text }); } },
    PlayerDialogue: class { constructor(index, text) { this.index = index; this.text = text; } },
    StatementDialogue: class { constructor(index, text) { this.index = index; this.text = text; } send(player) { player.sentBoxes?.push(this.text); } },
    ActionDialogue: class { constructor(index, action) { this.index = index; this.action = action; } },
    OptionDialogue: class { constructor(index, action, ...options) { Object.assign(this, { index, action, options }); } setTitle() { return this; } },
  };
  Shop.register({
    core, persistAttribute() {}, onServerStartup() {}, onPlayerLogin() {}, onNpcInteraction() {}, onInterfaceActionButton() {}, emitCustomEvent: (name, payload) => { emitted.push([name, payload]); if (name === "bank-pin:guard" && pinLocked) payload.locked = true; }, spawnNpc() {},
  });
});

beforeEach(() => {
  members = true;
  pinLocked = false;
  emitted.length = 0;
  loads.length = 0;
  gridSave = null;
});

/** A saved Grid Master state with these tiles complete. */
function saved(tiles) {
  const progress = {};
  for (const tile of tiles) progress[tile.id] = tile.bitcount ? (2 ** tile.count) - 1 : tile.count;
  return { attributes: { "gridmaster:state": { progress, claimed: {} } } };
}

function fakePlayer(profile = "main") {
  const attributes = new Map();
  const sent = { varps: new Map(), varbits: new Map(), subs: [], flags: [] };
  const items = [];
  const messages = [];
  const shown = [];
  let interfaceId = -1;
  const sender = {
    sendConfig: (id, value) => sent.varps.set(id, value),
    sendVarbit: (id, value) => sent.varbits.set(id, value),
    sendInterfaceScript() {}, sendInterfaceRemoval() {},
    sendSubInterface: (...args) => sent.subs.push(args),
    closeSubInterface() {},
    sendInterfaceFlagsRange: (...args) => sent.flags.push(args),
  };
  const player = {
    sent, items, messages, shown, free: 28,
    getProfile: () => profile, getUsername: () => "Tester",
    getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
    getPacketSender: () => sender,
    getInterfaceId: () => interfaceId, setInterfaceId: (id) => { interfaceId = id; },
    sendMessage: (text) => messages.push(text),
    getDialogueManager: () => ({ startDialogues: (builder) => shown.push(builder.chain) }),
    getInventory: () => ({ getFreeSlots: () => player.free, adds: (id, amount) => items.push([id, amount]), refreshItems() {} }),
  };
  return player;
}

const { _test } = Shop;
const points = (player) => player.sent.varps.get(core.CacheDefinitions.getVarpId("event_points_currency"));

test("the cache's stock is the Wiki's ten cosmetics at its prices, 19,400 in all", () => {
  const stock = _test.shopStock();
  assert.deepEqual(stock.map((entry) => entry.price), [750, 750, 750, 750, 1100, 1100, 1100, 1100, 6000, 6000]);
  assert.equal(stock.reduce((sum, entry) => sum + entry.price, 0), 19400);
  assert.deepEqual(stock.map((entry) => core.CacheDefinitions.getItem(entry.itemId).name), [
    "Grid master tabard", "Grid master tabard (b)", "Grid master tabard (p)", "Grid master tabard (g)",
    "Swords and emblem", "Swords and emblem (b)", "Swords and emblem (p)", "Swords and emblem (g)",
    "Grid master altar icon scroll", "Grid master torch scroll",
  ]);
});

test("the balance is the Grid Master save's completed tiles, less what was spent", () => {
  const player = fakePlayer();
  assert.equal(_test.balance(player), 0, "no Grid Master character");
  const { tiles } = Data.load(core.CacheDefinitions);
  gridSave = saved(tiles);
  assert.equal(_test.balance(player), 20700, "the Wiki's total");
  assert.deepEqual(loads.at(-1), ["Tester", "gridmaster"]);
  player.setAttribute(_test.SPENT_ATTRIBUTE, 19400);
  assert.equal(_test.balance(player), 1300);
});

test("buying takes the selected entry's price once; each list child is an entry", () => {
  const player = fakePlayer();
  const { tiles } = Data.load(core.CacheDefinitions);
  gridSave = saved(tiles);
  _test.open(player);
  assert.equal(points(player), 20700);
  assert.deepEqual(player.sent.flags, [[_test.LIST_COMPONENT, 0, 9, 2], [_test.CONFIRM_COMPONENT, -1, -1, 2]]);
  const [tabard, , , , swords] = _test.shopStock();
  assert.equal(_test.entryAt(0), tabard);
  assert.equal(_test.entryAt(4), swords);
  _test.select({ player, slot: 4 });
  _test.buy({ player });
  assert.deepEqual(player.items, [[swords.itemId, 1]]);
  assert.equal(points(player), 19600);
  assert.equal(player.sent.subs.length, 2, "drawn afresh over the client's spinner");
  _test.buy({ player });
  assert.equal(player.items.length, 1, "Confirm without a fresh selection buys nothing");
});

test("too few points or no room buys nothing", () => {
  const player = fakePlayer();
  _test.open(player);
  _test.select({ player, slot: 0 });
  _test.buy({ player });
  const { tiles } = Data.load(core.CacheDefinitions);
  gridSave = saved(tiles);
  player.free = 0;
  _test.select({ player, slot: 0 });
  _test.buy({ player });
  assert.deepEqual(player.items, []);
  assert.equal(_test.balance(player), 20700);
});

test("she sells only to a main character on a members' world", () => {
  for (const [profile, membersWorld, line] of [["gridmaster", true, "nothing"], ["main", false, "busy"]]) {
    members = membersWorld;
    const player = fakePlayer(profile);
    _test.trade({ player });
    assert.deepEqual(player.sent.subs, []);
    assert.match(player.shown[0].map((entry) => entry.text).join(" "), new RegExp(line === "busy" ? "very busy" : "anything for sale"));
  }
});

test("the first talk sets the met varbit that gives her Trade option, once her explanation box shows", () => {
  const player = fakePlayer();
  _test.talk({ player });
  assert.notEqual(player.getAttribute(_test.MET_ATTRIBUTE), true);
  player.shown[0].find((entry) => entry.text?.startsWith("You can only purchase")).send(player);
  assert.equal(player.getAttribute(_test.MET_ATTRIBUTE), true);
  assert.equal(player.sent.varbits.get(core.CacheDefinitions.getVarbitId("events_shop_owner_met")), 1);
});

test("each of her chats keeps every line: chain indexes run 0, 1, 2, ...", () => {
  const player = fakePlayer();
  const check = () => {
    const chain = player.shown.at(-1);
    assert.deepEqual(chain.map((entry) => entry.index), chain.map((entry, index) => index));
    return chain;
  };
  _test.talk({ player });
  assert.equal(check()[0].text, "Hello! Looking to buy?");
  check().at(-1).action.executeOption(2);
  check();
  player.setAttribute(_test.MET_ATTRIBUTE, true);
  _test.talk({ player });
  assert.equal(check().length, 2);
  check().at(-1).action.executeOption(1);
  check();
  _test.talk({ player });
  check().at(-1).action.executeOption(3);
  check();
});

test("her chat box wears a head the cache names Nevet", () => {
  const player = fakePlayer();
  _test.talk({ player });
  const [greeting] = player.shown[0];
  assert.equal(core.CacheDefinitions.getNpc(greeting.npc).name, "Nevet");
});

test("her first meeting follows rsprox 1001397: no menu, the varbit with the box, then Yes please. before the shop", () => {
  const player = fakePlayer();
  _test.talk({ player });
  const chain = player.shown[0];
  assert.deepEqual(chain.map((entry) => entry.text ?? "(menu)").slice(0, 5), [
    "Hello! Looking to buy?", "What are you selling?", "A selection of items for those who partake in variety! That said, be aware that I have little interest in coins...", "Right...",
    "You can only purchase items from the Events Rewards Shop using Event Points. Event Points can only be earned within limited-time Events on separate worlds.",
  ], "greeting, her question, the explanation, no menu in between");
  assert.equal(player.getAttribute(_test.MET_ATTRIBUTE) !== true, true, "not met until the box shows");
  player.sentBoxes = [];
  chain[4].send(player);
  assert.equal(player.getAttribute(_test.MET_ATTRIBUTE), true);
  assert.equal(player.sent.varbits.get(core.CacheDefinitions.getVarbitId("events_shop_owner_met")), 1);
  const menu = chain.at(-1);
  assert.equal(chain.at(-2).text, "So, looking to buy?");
  menu.action.executeOption(1);
  const [said, open] = player.shown.at(-1);
  assert.equal(said.text, "Yes please.");
  assert.deepEqual(player.sent.subs, [], "the shop waits for the Continue");
  const order = [];
  const sender = player.getPacketSender();
  sender.sendInterfaceRemoval = () => order.push("close");
  const { sendSubInterface } = sender;
  sender.sendSubInterface = (...args) => { order.push("shop"); sendSubInterface(...args); };
  open.action.execute();
  assert.deepEqual(order, ["close", "shop"], "the chat box closes before the shop opens (rsprox 1001397 t3308)");
  assert.equal(player.sent.subs.length, 1);
});

test("both ways into the shop go through the Bank PIN, and a locked PIN keeps it shut", () => {
  for (const open of [(player) => _test.trade({ player }), (player) => { _test.talk({ player }); player.shown.at(-1).at(-1).action.executeOption(1); player.shown.at(-1)[1].action.execute(); }]) {
    pinLocked = true;
    const locked = fakePlayer();
    locked.setAttribute(_test.MET_ATTRIBUTE, true);
    open(locked);
    assert.equal(emitted.some(([name, request]) => name === "bank-pin:guard" && request.feature === "events-shop"), true);
    assert.deepEqual(locked.sent.subs, [], "shut while the PIN is locked");
    pinLocked = false;
    emitted.length = 0;
    const free = fakePlayer();
    free.setAttribute(_test.MET_ATTRIBUTE, true);
    open(free);
    assert.equal(free.sent.subs.length, 1);
  }
});
