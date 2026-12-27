// Run after `yarn build`: node --test tests/league-globetrotter-alternates.test.cjs
// Globetrotter's table (Wiki) lists other landings beside the spells' own: Seers' Village, the Grand Exchange, Yanille,
// the Troll Stronghold, Weiss and the outside of the player's house.
// Real clicks, every plugin loaded: the pendant's Nexus option, then the menu's.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { GameConstants } = require("../dist/game/GameConstants");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { ItemActionPacketListener } = require("../dist/net/packet/impl/ItemActionPacketListener");

const TRAILBLAZER_RELOADED = 4;
const GLOBETROTTER = { 1: 2 };
const LUMBRIDGE = [3222, 3218, 0];
/** The league's area ids (docs/leagues.md, Areas). */
const [MISTHALIN, ASGARNIA, FREMENNIK] = [1, 3, 8];
const INVENTORY = 149;

let core;
let next = 1;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GameConstants.setWorldProfile("league");
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function traveller(t, areas) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(1700 + next);
  player.setUsername(`globe${next++}`);
  player.setProfile("league");
  player.setRegistered(true);
  player.setLocation(new core.Location(...LUMBRIDGE));
  player.setNeedsPlacement(false);
  PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: true, profile: "league" });
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  player.setAttribute("league:tutorial-stage", 14);
  player.setAttribute("league:type", TRAILBLAZER_RELOADED);
  player.setAttribute("league:relics", GLOBETROTTER);
  player.setAttribute("league:areas", areas);
  player.moveTo(new core.Location(...LUMBRIDGE));
  player.setNeedsPlacement(false);
  player.getPacketSender().sendInterfaceRemoval();
  player.getInventory().resetItems();
  player.getInventory().adds(core.ItemIdentifiers.GLOBETROTTER_PENDANT, 1);
  const messages = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => (messages.push(String(text)), send(text, ...rest));
  const connection = new ClientConnection(channel);
  connection.player = player;
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return { player, connection, messages };
}

async function click(f, message) {
  await f.connection.dispatch([message]);
  f.connection.processTurnPackets();
}

async function pendant(f, option) {
  const itemId = core.ItemIdentifiers.GLOBETROTTER_PENDANT;
  const buttonNum = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].find((op) => ItemActionPacketListener.resolveInventoryWidgetAction(itemId, op)?.option === option);
  assert.ok(buttonNum, option);
  await click(f, { type: "widget_action", widgetId: INVENTORY << 16, groupId: INVENTORY, childId: 0, buttonNum, slot: 0, itemId });
}

/** Clicks the entry in the open menu, through "More..." as far as it takes. */
async function choose(f, label) {
  for (let page = 0; page < 6; page++) {
    const options = MultiChatboxPrompt.getPending(f.player)?.options ?? [];
    const at = options.indexOf(label) >= 0 ? options.indexOf(label) : options.indexOf("More...");
    assert.ok(at >= 0, `${label} is in the menu`);
    const found = options[at] === label;
    await click(f, { type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: at + 1 });
    if (found) return;
  }
  assert.fail(`${label} is not in the menu`);
}

function land(f) {
  for (let i = 0; i < 10; i++) core.TaskManager.process();
  f.player.setNeedsPlacement(false);
  const at = f.player.getLocation();
  return [at.getX(), at.getY(), at.getZ()];
}

async function travel(f, label) {
  await pendant(f, "Nexus");
  await choose(f, "Standard");
  await choose(f, label);
  return land(f);
}

function backToLumbridge(f) {
  f.player.moveTo(new core.Location(...LUMBRIDGE));
  f.player.setNeedsPlacement(false);
}

test("the pendant goes to each spell's other landing, and Last-destination back to it", async (t) => {
  const f = traveller(t, Array.from({ length: 30 }, (_, index) => index));
  for (const [label, ...tile] of [
    ["Seers' Village", 2725, 3485, 0], ["Grand Exchange", 3165, 3479, 0], ["Yanille", 2584, 3097, 0],
    ["Troll Stronghold", 2845, 3694, 0], ["Weiss", 2846, 3938, 0],
  ]) {
    assert.deepEqual(await travel(f, label), tile, label);
    backToLumbridge(f);
    await pendant(f, "Last-destination");
    assert.deepEqual(land(f), tile, `${label}, again`);
    backToLumbridge(f);
  }
});

test("Troll Stronghold needs Asgarnia and Weiss the Fremennik Province", async (t) => {
  for (const [label, area, other] of [["Troll Stronghold", ASGARNIA, FREMENNIK], ["Weiss", FREMENNIK, ASGARNIA]]) {
    const without = traveller(t, [MISTHALIN, other]);
    assert.deepEqual(await travel(without, label), LUMBRIDGE, label);
    assert.match(without.messages.at(-1), /haven't unlocked/);
    const unlocked = traveller(t, [MISTHALIN, area]);
    assert.notDeepEqual(await travel(unlocked, label), LUMBRIDGE, label);
  }
});

test("a house's owner is offered its inside and its outside", async (t) => {
  const f = traveller(t, Array.from({ length: 30 }, (_, index) => index));
  const house = { player: f.player, option: "outside", destination: null, onArrival: null };
  PM.emitCustomEvent("construction:grant-house", { player: f.player, granted: false });
  PM.emitCustomEvent("construction:house-tablet", house);
  const portal = [house.destination.getX(), house.destination.getY(), house.destination.getZ()];
  assert.deepEqual(await travel(f, "Teleport To House (outside)"), portal, "beside the house's portal, not in it");
  assert.equal(f.player.getPrivateArea() == null, true);
  backToLumbridge(f);
  await travel(f, "Teleport To House");
  assert.equal(f.player.getPrivateArea() == null, false, "in the house");
});
