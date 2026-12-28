// Run after `yarn build`: node --test tests/hardcore-first-design.test.cjs
// A Hardcore world without Tutorial Island, through the real login, saves and client messages with every plugin loaded:
// Death waits for a character that logged out in its first design, and greets it once it is done.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");

const directory = require("./helpers/isolated-plugin-runtime.cjs")("hardcore-design");
process.env.TSPS_ACCOUNTS_FILE = path.join(directory, "accounts.json");
process.env.TSPS_DISPLAY_NAMES_FILE = path.join(directory, "display-names.json");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { GameConstants } = require("../dist/game/GameConstants");
const { World } = require("../dist/game/World");
const { connectHeadlessClient, dispatchClientMessages } = require("../dist/net/NetworkBuilder");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const nameScreen = require("./helpers/name-screen.cjs");

const DESIGN = 679, CONFIRM = 74, NAME = "Hard Design";

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const read = PM.getPluginConfig;
  PM.getPluginConfig = (key, fallback) => (key === "HardcoreWorld:enabled" ? true : read.call(PM, key, fallback));
  PM.loadPluginSwitches = () => ({ switches: new Map([["tutorialisland", false]]) });
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

async function ticks(count) {
  for (let i = 0; i < count; i++) {
    World.process();
    await new Promise((resolve) => setImmediate(resolve));
  }
}

async function login() {
  const { player, error } = await connectHeadlessClient(NAME, "hardcore-design");
  assert.ok(player, error);
  await ticks(1);
  return player;
}

async function logout(player) {
  player.getSession().getChannel?.()?.close?.();
  player.requestLogout();
  await ticks(3);
  assert.ok(!World.getPlayerByName(player.getUsername()), "logged out");
  await GameConstants.PLAYER_PERSISTENCE.flush();
}

const send = (player, ...messages) => assert.equal(dispatchClientMessages(player, messages), true);
const talking = (player) => !!player.getDialogueManager().getCurrent();

test("back from a logout in the first design, the designer is alone on the screen; Death greets after Confirm", async () => {
  let player = await login();
  assert.equal(player.getProfile(), "hardcore", "control: a Hardcore character");
  send(player, ...nameScreen.lookUp(NAME));
  await ticks(4);
  send(player, nameScreen.button("set_name"));
  await ticks(5);
  for (let i = 0; i < 2; i++) {
    assert.equal(player.getInterfaceId(), DESIGN);
    await logout(player);
    player = await login();
    for (let tick = 0; tick < 8; tick++) {
      assert.deepEqual([player.getInterfaceId(), talking(player)], [DESIGN, false], `login ${i + 2}, tick ${tick}`);
      await ticks(1);
    }
  }
  send(player, { type: "widget_action", widgetId: (DESIGN << 16) | CONFIRM, groupId: DESIGN, childId: CONFIRM, buttonNum: 1, slot: -1, itemId: -1 });
  await ticks(2);
  assert.ok(talking(player), "Death greets");
  await logout(player);
  player = await login();
  await ticks(5);
  assert.notEqual(player.getInterfaceId(), DESIGN, "the design is done with");
  await logout(player);
});
