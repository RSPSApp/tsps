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

const { DisplayNames } = require("../dist/game/entity/impl/player/DisplayNames");
const { Accounts } = require("../dist/game/entity/impl/player/Accounts");
const nameScreen = require("./helpers/name-screen.cjs");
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

/** Runs `play` with this as the server's world. */
async function onWorld(profile, play) {
  const world = GameConstants.WORLD_PROFILE;
  GameConstants.WORLD_PROFILE = profile;
  try {
    return await play();
  } finally {
    GameConstants.WORLD_PROFILE = world;
  }
}

/** Every main interface the player has open over the next ticks. */
async function shown(player, count) {
  const seen = [player.getInterfaceId()];
  for (let i = 0; i < count; i++) {
    await ticks(1);
    seen.push(player.getInterfaceId());
  }
  return seen;
}

/** Leaves a new account on the screen, saved. */
async function leftOnScreen(name) {
  const player = await login(name);
  assert.equal(player.getInterfaceId(), NAME);
  await logout(player);
}

/** Logs in an account that has left the screen behind: only the design opens, and it isn't asked later. */
async function onlyDesign(name) {
  let player = await login(name);
  assert.deepEqual(new Set(await shown(player, 3)), new Set([DESIGN]), `${name}: straight to the design`);
  assert.equal(player.getAttribute(PENDING), false);
  await logout(player);
  player = await login(name);
  assert.ok(!(await shown(player, 3)).includes(NAME), `${name}: not asked later either`);
  await logout(player);
}

const send = (player, ...messages) => assert.equal(dispatchClientMessages(player, messages), true);
const confirmDesign = (player) => send(player, { type: "widget_action", widgetId: (DESIGN << 16) | 74, groupId: DESIGN, childId: 74, buttonNum: 1, slot: -1, itemId: -1 });
const lookUp = (player, name) => send(player, ...nameScreen.lookUp(name));
const setName = (player) => send(player, nameScreen.button("set_name"));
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

test("logged out in the character design, the account goes back to it until it is confirmed or closed", async () => {
  for (const [name, finish] of [["Half Done", confirmDesign], ["Closes Early", close]]) {
    let player = await login(name);
    lookUp(player, name);
    await ticks(4);
    setName(player);
    await ticks(5);
    assert.equal(player.getInterfaceId(), DESIGN);
    await logout(player);
    for (let i = 0; i < 2; i++) {
      player = await login(name);
      const welcome = { player, skip: false };
      PM.emitCustomEvent("welcome-screen:skip", welcome);
      assert.equal(welcome.skip, true, `${name}: without the welcome screen`);
      assert.deepEqual(new Set(await shown(player, 3)), new Set([DESIGN]), `${name}: the design again`);
      if (i === 0) await logout(player);
    }
    finish(player);
    await ticks(2);
    assert.equal(player.getInterfaceId(), ACCOUNT_TYPE, `${name}: then the account type`);
    await logout(player);
    player = await login(name);
    assert.ok(!(await shown(player, 3)).includes(DESIGN), `${name}: not once it is done`);
    await logout(player);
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

test("switched off while an account was on the screen, it still designs its character and never sees it again", async () => {
  let player = await login("Switched");
  assert.equal(player.getInterfaceId(), NAME);
  await logout(player);
  config["DisplayName:newAccountScreen"] = false;
  player = await login("Switched");
  assert.equal(player.getInterfaceId(), DESIGN, "the design it still has to do");
  assert.equal(player.getAttribute(PENDING), false);
  close(player);
  await ticks(2);
  assert.equal(player.getInterfaceId(), ACCOUNT_TYPE, "then the account type");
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
test("left on the screen on one world and played on another, it gets only the design back on the first", async () => {
  await onWorld("hardcore", () => leftOnScreen("Two Worlds"));
  const player = await login("Two Worlds");
  assert.equal(player.getInterfaceId(), DESIGN, "the other world doesn't ask");
  await logout(player);
  await onWorld("hardcore", () => onlyDesign("Two Worlds"));
});

test("left on the screen and named since, it gets only the design", async () => {
  await leftOnScreen("Named Since");
  DisplayNames.set("Named Since", "Since Then", Date.now(), 1000);
  await onlyDesign("Named Since");
  assert.equal(DisplayNames.nameOf("Named Since"), "Since Then");
});

test("a second character isn't asked, nor the first one once the second has played", async () => {
  await leftOnScreen("First Char");
  Accounts.ensure("First Char");
  Accounts.addCharacter("first char", "Second Char");
  await leftOnScreen("First Char"); // a character never entered changes nothing
  const second = await login("Second Char");
  assert.deepEqual(new Set(await shown(second, 3)), new Set([DESIGN]), "straight to the design");
  assert.notEqual(second.getAttribute(PENDING), true);
  await logout(second);
  await onlyDesign("First Char");
});

test("closed, the screen opens again asking to look up a name (rsprox 241/911494 tick 16)", async (t) => {
  const player = await login("Closes It");
  const sender = player.getPacketSender();
  const texts = [];
  const sendString = sender.sendString;
  t.mock.method(sender, "sendString", function (text, uid) { if (uid === nameScreen.uid("status")) texts.push(text); return sendString.call(this, text, uid); });
  close(player);
  await ticks(3);
  assert.equal(player.getInterfaceId(), NAME);
  assert.deepEqual(texts, ["Please look up a name to see whether it is available."]);
  assert.equal(status(player), 1);
  await logout(player);
});

test("Enter looks the name up as the button does, and Set name only sets the last name looked up", async () => {
  const player = await login("Types It");
  send(player, { type: "dialogue_input", value: "Entered One" }); // Enter: no click (1002546 tick 158)
  await ticks(2);
  assert.equal(status(player), 2);
  await ticks(2);
  assert.equal(status(player), 4);
  // Changed: the client shows Look up name again, and its answer is still to come.
  lookUp(player, "Entered Two");
  setName(player);
  await ticks(2);
  assert.equal(status(player), 2, "not set meanwhile");
  await ticks(3);
  assert.equal(status(player), 4);
  // Enter name, then Look up name with the text unchanged: the client sends only the clicks.
  send(player, nameScreen.button("name"));
  send(player, nameScreen.button("look_up_name"));
  await ticks(4);
  assert.equal(status(player), 4);
  setName(player);
  await ticks(5);
  assert.equal(player.getDisplayName(), "Entered Two");
  assert.equal(player.getInterfaceId(), DESIGN);
  await logout(player);
});

test("no click on the screen leaves the player stuck, Look up name with nothing typed included", async (t) => {
  const player = await login("Clicks All");
  const scripts = [];
  const sender = player.getPacketSender();
  const sendClientScript = sender.sendClientScript;
  t.mock.method(sender, "sendClientScript", function (...args) { scripts.push(args); return sendClientScript.apply(this, args); });
  send(player, nameScreen.button("look_up_name"));
  await ticks(2);
  assert.deepEqual(scripts.map(([id, ...args]) => [id, args.at(-1)]), [[4145, undefined], [4139, 1]], "an empty input, on again");
  for (let childId = 0; childId < 20; childId++) {
    send(player, { type: "widget_action", widgetId: (NAME << 16) | childId, groupId: NAME, childId, buttonNum: 1, slot: -1, itemId: -1 });
    await ticks(1);
    assert.equal(player.getInterfaceId(), NAME, `component ${childId}`);
  }
  await ticks(3);
  lookUp(player, "Clicked All");
  await ticks(4);
  setName(player);
  await ticks(5);
  assert.equal(player.getDisplayName(), "Clicked All");
  assert.equal(player.getInterfaceId(), DESIGN);
  await logout(player);
});

test("a first name is only for an account without one: named another way on the screen, the design follows", async () => {
  const names = (op, name) => ({ type: "plugin_message", channel: "display-names", data: name ? { op, name } : { op } });
  for (const [way, account, name] of [["Name Changer", "Other Way", "Changer Name"], ["::displayname", "Command Way", "Command Name"]]) {
    const player = await login(account);
    lookUp(player, "Screen Name");
    await ticks(3);
    const before = Date.now();
    if (way === "Name Changer") send(player, names("status"), names("claim", name));
    else {
      player.setAttribute("ironman:initial-setup-pending", false); // as on Tutorial Island, where commands work
      send(player, { type: "chat", text: `::displayname ${name}`, messageType: "public" });
      await ticks(2);
      send(player, { type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 1 }); // Yes
    }
    await ticks(2);
    assert.equal(player.getDisplayName(), name, way);
    assert.equal(player.getAttribute(PENDING), false);
    setName(player);
    await ticks(6);
    assert.equal(player.getDisplayName(), name, way);
    assert.ok(DisplayNames.entryOf(account).changedAt >= before, way);
    assert.equal(player.getInterfaceId(), DESIGN, way);
    await logout(player);
    const back = await login(account);
    assert.ok(!(await shown(back, 3)).includes(NAME), way);
    await logout(back);
  }
});

test("the name set, the screen doesn't come back after a logout before it closed", async () => {
  let player = await login("Quick Exit");
  lookUp(player, "Quick Name");
  await ticks(3);
  setName(player);
  for (let i = 0; i < 5 && player.getDisplayName() !== "Quick Name"; i++) await ticks(1);
  assert.equal(player.getInterfaceId(), NAME, "not closed yet");
  await logout(player);
  player = await login("Quick Exit");
  assert.ok(!(await shown(player, 3)).includes(NAME));
  assert.equal(player.getDisplayName(), "Quick Name");
  await logout(player);
});
