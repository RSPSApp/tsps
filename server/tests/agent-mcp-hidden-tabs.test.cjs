// Run after `yarn build`: node --test tests/agent-mcp-hidden-tabs.test.cjs
//
// A scene closes the side tabs and a bank or shop covers them, so a client has nothing there to click. The server still
// acted on a click sent for a hidden tab: an agent could eat during a cutscene, which no player can.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerStatus } = require("../dist/game/model/PlayerStatus");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { createContext } = require("../plugins/agent/mcp/Context.AgentMcp");
const { PlayerSDK } = require("../plugins/player-sdk/runtime/Sdk.PlayerSdk");
const { hideSideTabs, restoreSideTabs, init } = require("../plugins/quests/QuestScenes");

const SHARK = 385;
const WIND_STRIKE_WIDGET = (218 << 16) | 9;
const eat = { type: "inventory_action", slot: 0, itemId: SHARK, widgetId: 3214, option: "Eat" };
const HIDDEN = /tab is hidden/;

let core;
let next = 2460;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
  init(core);
});

function setup() {
  const channel = { kind: "test", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("tabs" + next).setIndex(next++);
  player.setRegistered(true);
  player.setLocation(new core.Location(3222, 3218, 0));
  const dispatched = [];
  const handlers = new Map();
  const ctx = createContext({ ...core, dispatchClientMessages: (_player, messages) => (dispatched.push(...messages), true) },
    { registerTool: (name, _definition, handler) => handlers.set(name, handler) });
  require("../plugins/agent/mcp/World.AgentMcp")(ctx);
  return { player, sender: player.getPacketSender(), dispatched, handlers, send: (message) => ctx.send(player, message) };
}

const slot = (child) => (161 << 16) | child;
const click = (group, childId = 1) => ({ type: "widget_action", widgetId: (group << 16) | childId, groupId: group, childId, buttonNum: 1 });

test("a scene's closed tabs cannot be clicked until they are given back", () => {
  const { player, sender, dispatched, send } = setup();
  send(eat);
  hideSideTabs(player);
  for (const message of [
    eat,
    { type: "inventory_use_on", slot: 0, itemId: SHARK, target: { kind: "npc", id: 1 } },
    { type: "widget_action", widgetId: (387 << 16) | 15, groupId: 387, childId: 15, buttonNum: 1 },
    { type: "widget_action", widgetId: (541 << 16) | 9, groupId: 541, childId: 9, buttonNum: 1 },
    { type: "spell_on_npc", targetIndex: 1, spellWidget: WIND_STRIKE_WIDGET },
  ]) assert.throws(() => send(message), HIDDEN, message.type);
  assert.equal(dispatched.length, 1, "nothing was sent for a hidden tab");
  // What needs no tab still goes.
  send({ type: "interface_close" });
  restoreSideTabs(player);
  assert.equal(sender.isSubInterfaceClosed((161 << 16) | 79), false);
  send(eat);
  assert.equal(dispatched.length, 3);
});

test("a side panel over the tabs hides the inventory, and its own clicks still go", () => {
  const { sender, dispatched, send } = setup();
  sender.sendSubInterface((161 << 16) | 74, core.Bank.SIDE_INTERFACE_ID, 3);
  assert.throws(() => send(eat), HIDDEN);
  send({ type: "widget_action", widgetId: (core.Bank.SIDE_INTERFACE_ID << 16) | 3, groupId: core.Bank.SIDE_INTERFACE_ID, buttonNum: 1 });
  sender.sendInterfaceRemoval();
  send(eat);
  assert.equal(dispatched.length, 2);
});

test("with the bank open, inventory_option uses the bank side panel's Eat and Wield clicks", async (t) => {
  const { player, sender, dispatched, handlers } = setup();
  const byName = core.World.getPlayerByName;
  core.World.getPlayerByName = (name) => name.toLowerCase() === player.getUsername().toLowerCase() ? player : byName.call(core.World, name);
  t.after(() => { core.World.getPlayerByName = byName; });
  player.getInventory().setItem(0, new core.Item(SHARK, 1));
  player.getInventory().setItem(1, new core.Item(core.ItemIdentifiers.RUNE_SCIMITAR, 1));
  player.setStatus(PlayerStatus.BANKING);
  player.setInterfaceId(core.Bank.MAIN_INTERFACE_ID);
  sender.sendSubInterface((161 << 16) | 74, core.Bank.SIDE_INTERFACE_ID, 3);

  const eatResult = await handlers.get("inventory_option")({ player: player.getUsername(), item: "Shark", option: "Eat" });
  assert.equal(eatResult.isError, undefined, JSON.stringify(eatResult));
  assert.deepEqual(JSON.parse(eatResult.content[0].text).sent, {
    type: "widget_action", widgetId: (core.Bank.SIDE_INTERFACE_ID << 16) | core.Bank.SIDE_ITEMS_CHILD,
    groupId: core.Bank.SIDE_INTERFACE_ID, childId: core.Bank.SIDE_ITEMS_CHILD,
    slot: 0, itemId: SHARK, buttonNum: core.Bank.SIDE_ITEM_OP, option: "Eat",
  });

  const wieldResult = await handlers.get("inventory_option")({ player: player.getUsername(), item: "Rune scimitar", option: "Wield" });
  assert.equal(wieldResult.isError, undefined, JSON.stringify(wieldResult));
  const wield = JSON.parse(wieldResult.content[0].text).sent;
  assert.equal(wield.type, "widget_action");
  assert.equal(wield.groupId, core.Bank.SIDE_INTERFACE_ID);
  assert.equal(wield.childId, core.Bank.SIDE_WORN_CHILD);
  assert.equal(wield.buttonNum, 1);
  assert.equal(wield.slot, 1);
  assert.equal(wield.itemId, core.ItemIdentifiers.RUNE_SCIMITAR);
  assert.equal(wield.option, "Wield");

  const dropResult = await handlers.get("inventory_option")({ player: player.getUsername(), item: "Shark", option: "Drop" });
  assert.equal(dropResult.isError, true, "an option the panel does not show stays hidden");
  assert.match(dropResult.content[0].text, HIDDEN);
  assert.equal(dispatched.length, 2);

  // Hide inventory options hides the side panel's op 9, so Eat is not a click the client can make then.
  const hideId = core.CacheDefinitions.getVarbitId("bank_hidesideops");
  sender.sendVarbit(hideId, 1);
  const hiddenEat = await handlers.get("inventory_option")({ player: player.getUsername(), item: "Shark", option: "Eat" });
  assert.equal(hiddenEat.isError, true);
  assert.match(hiddenEat.content[0].text, HIDDEN);
  sender.sendVarbit(hideId, 0);
  assert.equal(dispatched.length, 2);
});

test("every way of sending a tab's click is refused, and the special attack still goes", () => {
  const { player, sender, dispatched, send } = setup();
  hideSideTabs(player);
  for (const child of [83, 84, 85, 86, 89]) sender.closeSubInterface(slot(child));
  for (const message of [
    { ...eat, widgetId: 149 << 16 },
    { type: "inventory_move", from: 0, to: 1 },
    { type: "inventory_move", from: 0, to: 1, widgetId: 1688 },
    { type: "item_on_npc", targetIndex: 1, itemId: SHARK, slot: 0, widgetId: 3214 },
    { type: "item_on_player", targetIndex: 1, itemId: SHARK, slot: 0, widgetId: 3214 },
    { type: "item_on_object", objectId: 1, x: 3222, y: 3218, itemId: SHARK, slot: 0, widgetId: 3214 },
    { type: "item_on_ground", groundItemId: 1, x: 3222, y: 3218, itemId: SHARK, slot: 0, widgetId: 3214 },
    { type: "varp_transmit", varpId: 172, value: 0 },
    { type: "varp_transmit", varpId: 43, value: 1 },
    { type: "emote", index: 0, loop: false },
    click(593, 6), click(429), click(109), click(182), click(239), click(707), click(7), click(399),
  ]) assert.throws(() => send(message), HIDDEN, JSON.stringify(message));
  assert.equal(dispatched.length, 0);
  // The run orb, and the special attack, which the minimap orb also does, need no tab.
  send({ type: "varp_transmit", varpId: 173, value: 1 });
  send(click(593, 57));
  send(click(593, 67));
  assert.equal(dispatched.length, 3);
});

test("content inside a tab goes while the tab is up, in either social frame", () => {
  const { sender, dispatched, send } = setup();
  send(click(7));
  send(click(399));
  sender.sendSubInterface(slot(83), 727, 1);
  send(click(727));
  send(click(7));
  assert.throws(() => send(click(707)), HIDDEN);
  assert.equal(dispatched.length, 4);
});

test("the journal's Leagues and Adventure Paths pages hide with the journal", () => {
  const { player, sender, dispatched, send } = setup();
  const JOURNAL_CONTENT = (629 << 16) | 43;
  const SIDE_MODAL = (161 << 16) | 74;
  const pages = [656, 736, 644, 30015];
  for (const group of pages) {
    sender.sendSubInterface(JOURNAL_CONTENT, group, 1);
    send(click(group, 2));
  }
  assert.equal(dispatched.length, pages.length);
  hideSideTabs(player);
  for (const group of pages) {
    sender.sendSubInterface(JOURNAL_CONTENT, group, 1);
    assert.throws(() => send(click(group, 2)), HIDDEN, `group ${group}`);
  }
  // The Adventure Paths panel also opens as the side modal over the tabs, where its own clicks go.
  sender.sendSubInterface(SIDE_MODAL, 644, 0);
  send(click(644, 2));
  sender.closeSubInterface(SIDE_MODAL);
  restoreSideTabs(player);
  for (const group of pages) {
    sender.sendSubInterface(JOURNAL_CONTENT, group, 1);
    send(click(group, 2));
  }
  assert.equal(dispatched.length, pages.length * 2 + 1);
});

test("an inventory move on the worn-equipment container still needs the inventory tab", () => {
  const { player, dispatched, send } = setup();
  const move = { type: "inventory_move", from: 0, to: 1, widgetId: 1688 };
  hideSideTabs(player, [79]);
  assert.throws(() => send(move), HIDDEN);
  restoreSideTabs(player, [79]);
  send(move);
  assert.equal(dispatched.length, 1);
});

test("sending the gameframe again brings the closed tabs back", () => {
  const { player, sender, send } = setup();
  hideSideTabs(player);
  assert.throws(() => send(eat), HIDDEN);
  sender.forgetClosedSubInterfaces();
  send(eat);
});

test("the player SDK refuses a hidden tab's click too", () => {
  const { player, sender } = setup();
  const sent = [];
  const dispatchClientMessages = (_player, messages) => (sent.push(...messages), true);
  const sdk = new PlayerSDK({ core: { ...core, dispatchClientMessages }, username: player.getUsername(), owner: player });
  sdk.tick = () => 0;
  sdk._dispatch(eat);
  hideSideTabs(player);
  assert.throws(() => sdk._dispatch(eat), HIDDEN);
  assert.equal(sent.length, 1);
});
