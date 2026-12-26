// Run after `yarn build`: node --test tests/new-account-name-login.test.cjs
// The Set display name screen through the real login, saves and client messages, with every plugin loaded, on a
// world without Tutorial Island: the screen, the character design, then the account type.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");

const directory = require("./helpers/isolated-plugin-runtime.cjs")("new-name");
process.env.TSPS_ACCOUNTS_FILE = path.join(directory, "accounts.json");
process.env.TSPS_DISPLAY_NAMES_FILE = path.join(directory, "display-names.json");
process.env.DISABLE_PLAYER_BOTS = "1";
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { GameConstants } = require("../dist/game/GameConstants");
const { World } = require("../dist/game/World");
const { connectHeadlessClient, dispatchClientMessages } = require("../dist/net/NetworkBuilder");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");

const { PlayerSDK } = require("../plugins/player-sdk/runtime/Sdk.PlayerSdk");
const { track } = require("../plugins/player-sdk/client/mirror/ClientView.PlayerSdk");

const NAME = 558;
const DESIGN = 679;
const ACCOUNT_TYPE = 890;
const PENDING = "display-names:first-name-pending";
const PASSWORD = "new-name";
const config = {};

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const read = PM.getPluginConfig;
  PM.getPluginConfig = (key, fallback) => (key in config ? config[key] : read.call(PM, key, fallback));
  PM.loadPluginSwitches = () => ({ switches: new Map([["tutorialisland", false]]) });
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  // A scripted player's reads start with its login, as a bot's do.
  PM.createApi("NewAccountNameTest").onPlayerLogin(({ player }) => { if (player.getUsername() === "Script Bot") track(player, World); });
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const settle = () => new Promise((resolve) => setImmediate(resolve));

async function ticks(count) {
  for (let i = 0; i < count; i++) {
    World.process();
    await settle();
  }
}

async function login(name) {
  const { player, error } = await connectHeadlessClient(name, PASSWORD);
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

const button = (group, childId) => ({ type: "widget_action", widgetId: (group << 16) | childId, groupId: group, childId, buttonNum: 1, slot: -1, itemId: -1 });
const send = (player, ...messages) => assert.equal(dispatchClientMessages(player, messages), true);
const lookUp = (player, name) => send(player, { type: "dialogue_input", value: name }, button(NAME, 18));
const setName = (player) => send(player, button(NAME, 19));
const close = (player) => send(player, { type: "interface_close" });
const status = (player) => player.getPacketSender().getVarbit(5605);

test("a new account sets its name before the design and the account type, over a relog at each step", async () => {
  let player = await login("Fresh One");
  assert.equal(player.getInterfaceId(), NAME);
  close(player);
  await ticks(3);
  assert.equal(player.getInterfaceId(), NAME, "closed: it comes back");
  await logout(player);

  player = await login("Fresh One");
  assert.equal(player.getInterfaceId(), NAME, "logged out on the screen: it comes back");
  const welcome = { player, skip: false };
  PM.emitCustomEvent("welcome-screen:skip", welcome);
  assert.equal(welcome.skip, true, "without the welcome screen, as a new account");
  lookUp(player, "   ");
  await ticks(4);
  assert.equal(status(player), 1, "an empty name is not looked up");
  lookUp(player, "bad!name");
  await ticks(4);
  assert.equal(status(player), 1, "an invalid name isn't available");
  lookUp(player, "New Alias");
  await ticks(4);
  assert.equal(status(player), 4);
  setName(player);
  await ticks(1);
  await logout(player); // before the name service answers
  player = await login("Fresh One");
  assert.equal(player.getDisplayName().toLowerCase(), "fresh one", "nothing was set");
  assert.equal(player.getInterfaceId(), NAME);

  lookUp(player, "New Alias");
  await ticks(4);
  setName(player);
  await ticks(1);
  close(player);
  await ticks(5);
  assert.equal(player.getDisplayName(), "New Alias");
  assert.equal(player.getInterfaceId(), DESIGN, "closed during Set name: the design follows");
  assert.equal(player.getAttribute(PENDING), false);
  close(player);
  await ticks(2);
  assert.equal(player.getInterfaceId(), ACCOUNT_TYPE, "then the account type");
  await logout(player);

  player = await login("Fresh One");
  assert.equal(player.getDisplayName(), "New Alias");
  assert.notEqual(player.getInterfaceId(), NAME, "a set name is not asked for again");
  await logout(player);

  // The same account's first character on another world.
  const world = GameConstants.WORLD_PROFILE;
  GameConstants.WORLD_PROFILE = "hardcore";
  try {
    player = await login("Fresh One");
    assert.equal(player.getProfile(), "hardcore");
    assert.equal(player.getInterfaceId(), DESIGN, "straight to the design");
    await logout(player);
  } finally {
    GameConstants.WORLD_PROFILE = world;
  }
});

test("two new accounts asking for one name: the second is told and chooses another", async () => {
  const first = await login("Racer One");
  const second = await login("Racer Two");
  for (const player of [first, second]) lookUp(player, "Same Name");
  await ticks(4);
  assert.deepEqual([status(first), status(second)], [4, 4], "free for both");
  for (const player of [first, second]) setName(player);
  await ticks(1);
  close(second); // refused with the screen gone: it opens again
  await ticks(5);
  assert.equal(first.getDisplayName(), "Same Name");
  assert.equal(first.getInterfaceId(), DESIGN);
  assert.equal(second.getDisplayName(), "Racer Two");
  assert.equal(second.getInterfaceId(), NAME);
  assert.equal(status(second), 1, "not available any more");
  lookUp(second, "racer_two");
  await ticks(4);
  setName(second);
  await ticks(5);
  assert.equal(second.getInterfaceId(), DESIGN, "its own login name is always free");
  await logout(first);
  await logout(second);
});

test("switched off while an account was on the screen, it plays on and never sees it again", async () => {
  let player = await login("Switched");
  assert.equal(player.getInterfaceId(), NAME);
  await logout(player);
  config["DisplayName:newAccountScreen"] = false;
  player = await login("Switched");
  assert.notEqual(player.getInterfaceId(), NAME);
  assert.equal(player.getAttribute(PENDING), false);
  await logout(player);
  delete config["DisplayName:newAccountScreen"];
  player = await login("Switched");
  assert.notEqual(player.getInterfaceId(), NAME);
  await logout(player);
});

test("a scripted player's skipTutorial keeps its own name and gets past the design", async () => {
  const player = await login("Script Bot");
  assert.equal(player.getInterfaceId(), NAME);
  const sdk = new PlayerSDK({ core: PM.getCoreApi(), username: player.getUsername(), owner: player });
  let result = null;
  sdk.client.actions.skipTutorial().then((value) => { result = value; }, (error) => { result = error; });
  // Its waits look at the clock between ticks.
  for (let i = 0; i < 100 && !result; i++) {
    await ticks(1);
    await new Promise((resolve) => setTimeout(resolve, 60));
  }
  assert.equal(result?.success, true, String(result?.stack ?? result?.message));
  assert.equal(player.getDisplayName(), "Script Bot");
  assert.equal(player.getAttribute(PENDING), false);
  assert.ok(![NAME, DESIGN].includes(player.getInterfaceId()), `open: ${player.getInterfaceId()}`);
  await logout(player);
});