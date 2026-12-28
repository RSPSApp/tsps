"use strict";

process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("home-teleport-landing-chat");

const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { CustomInterfaceRegistry } = require("../dist/game/interfaces/CustomInterfaceRegistry");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const Sequence = require("../plugins/combat/HomeTeleportSequence");
const LeagueHomeTeleport = require("../plugins/modes/leagueareas/HomeTeleport.LeagueAreaUnlocks");
const LeagueAreas = require("../plugins/modes/leagueareas/Common.LeagueAreaUnlocks");
const Messages = require("../plugins/player-sdk/client/write/Messages.PlayerSdk");

const BOOK = 84;
const BANK = 12;
const PANEL = 60200;
const START = [3212, 3424];
const LUMBRIDGE = [3222, 3218];
let core;
let logins = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
  for (const [x, y] of [START, LUMBRIDGE]) core.RegionManager.loadMapFiles(x, y, true);
  PluginManager.emitServerStartup({});
});

function channel() {
  return { kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true, isOpen: () => true, send: () => true, onData() {}, onError() {}, onClose() {}, close() {}, disconnect() {} };
}

async function login() {
  const name = `windows${logins++}`;
  const connection = new ClientConnection(channel());
  connection.pending = { username: name, credentialName: name, isNewLoginAccount: true, profile: "main", passwordHash: "x", save: null, loginTokens: null, reconnect: false };
  connection.enterWorld(0, 0);
  const { player } = connection;
  player.needsPlacement = false;
  World.process();
  await new Promise(setImmediate);
  PluginManager.emitCustomEvent("account:skip-onboarding", { player });
  player.moveTo(new core.Location(...START, 0));
  World.process();
  player.getPacketSender().sendInterfaceRemoval();
  return { connection, player };
}

const cast = async ({ connection, player }) => {
  connection.inject([Messages.castSpell(core, player, "Lumbridge Home Teleport", null)]);
  await new Promise(setImmediate);
  World.process();
};
const open = (player) => player.getPacketSender().hasModalInterface() || player.getPacketSender().hasInputPrompt();
const assertClosed = (player, when) => {
  assert.equal(open(player), false, when);
  assert.equal(player.getInterfaceId(), -1, when);
  assert.equal(player.getStatus(), core.PlayerStatus.NONE, when);
};
const landed = (player) => player.getLocation().getX() === LUMBRIDGE[0] && player.getLocation().getY() === LUMBRIDGE[1];

const WINDOWS = {
  "a plugin's prompt": (player) => MultiChatboxPrompt.showPrompt("test", player, "Go in?", ["Yes.", () => {}, "No.", () => {}]),
  "an option menu": (player) => player.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
    .add(new core.OptionDialogue(0, { executeOption() {} }, "Yes.", "No."))),
  "an amount prompt": (player) => {
    player.setEnteredAmountAction({ execute() {} });
    player.getPacketSender().sendEnterAmountPrompt("How many?");
  },
  "a main window": (player) => { player.getPacketSender().sendInterface(BOOK); },
  "the bank": (player) => {
    player.getBank(0).open();
    assert.deepEqual([player.getInterfaceId(), player.getStatus()], [BANK, core.PlayerStatus.BANKING]);
  },
};

/** The spell refuses a click under a main window ("You cannot do that right now."): there the cast itself is started. */
const MAIN_WINDOWS = new Set(["a main window", "the bank"]);

for (const [name, show] of Object.entries(WINDOWS)) {
  test(`the home teleport: ${name} closes at the click, and at the landing when opened since the lock`, async () => {
    const client = await login();
    const { player } = client;
    show(player);
    assert.equal(open(player), true);
    if (MAIN_WINDOWS.has(name)) Sequence.startHomeTeleport(core, player, new core.Location(...LUMBRIDGE, 0));
    else await cast(client);
    assert.equal(Sequence.isCasting(player), true, "the cast goes on");
    assertClosed(player, "at the click");

    for (let tick = 0; tick < 30 && !player.isTeleportingReturn(); tick++) World.process();
    assert.equal(landed(player), false);
    show(player);
    assert.equal(open(player), true);
    for (let tick = 0; tick < 6 && !landed(player); tick++) World.process();
    assert.equal(landed(player), true);
    assertClosed(player, "after the landing");
  });
}

test("a home teleport refused in combat leaves the window open", async (t) => {
  const client = await login();
  t.mock.method(core.CombatFactory, "inCombat", () => true);
  WINDOWS["a plugin's prompt"](client.player);
  await cast(client);
  assert.equal(Sequence.isCasting(client.player), false);
  assert.equal(open(client.player), true);
});

test("a panel that stays through play stays through the home teleport", async (t) => {
  CustomInterfaceRegistry.register({ groupId: PANEL, widgets: [], lifecycle: { persistOnWorldInteraction: true, blocksGameplay: false } });
  t.after(() => CustomInterfaceRegistry.unregister?.(PANEL));
  const client = await login();
  const { player } = client;
  player.getPacketSender().sendInterface(PANEL);
  await cast(client);
  assert.equal(player.getInterfaceId(), PANEL, "at the click");
  for (let tick = 0; tick < 30 && !player.isTeleportingReturn(); tick++) World.process();
  WINDOWS["an option menu"](player);
  for (let tick = 0; tick < 30 && !landed(player); tick++) World.process();
  assert.equal(landed(player), true);
  assert.equal(player.getInterfaceId(), PANEL, "after the landing");
  assert.equal(player.getPacketSender().getChatboxGroupId(), -1, "the menu over it closed");
});

for (const [name, show] of Object.entries(WINDOWS)) {
  test(`Yama's portal: ${name} closes at the click, and at the landing when opened during the fall`, async (t) => {
    const { player } = await login();
    if (MAIN_WINDOWS.has(name)) t.mock.method(core.TeleportHandler, "checkReqs", () => true);
    t.mock.method(LeagueAreas, "leagueOf", () => 6);
    const { spell, yama } = LeagueAreas.league(6).homeTeleport;
    show(player);
    LeagueHomeTeleport.cast({ player, spellName: spell, opId: 2, handled: false });
    assert.equal(player.getMovementQueue().isMovementBlocked(), true, "the portal is open");
    assertClosed(player, "at the click");

    World.process();
    show(player);
    assert.equal(open(player), true);
    for (let tick = 1; tick < yama.landTick; tick++) World.process();
    const at = player.getLocation();
    assert.ok(Math.abs(at.getX() - yama.x) <= yama.spread && Math.abs(at.getY() - yama.y) <= yama.spread, "landed");
    assertClosed(player, "after the landing");
  });
}
