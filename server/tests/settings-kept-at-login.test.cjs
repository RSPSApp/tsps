// Run after `yarn build`: node --test tests/settings-kept-at-login.test.cjs
// Private chat, the zoom lock and the bank's tab display after a new login, through the real login, saves and client messages, with every plugin loaded.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");

require("./helpers/isolated-plugin-runtime.cjs")("settings-kept");
process.env.DISABLE_PLAYER_BOTS = "1";
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { GameConstants } = require("../dist/game/GameConstants");
const { World } = require("../dist/game/World");
const { HeadlessBinaryChannel } = require("../dist/net/BinaryChannel");
const { connectHeadlessClient, dispatchClientMessages } = require("../dist/net/NetworkBuilder");
const { SERVER_PACKET_LENGTHS } = require("../dist/net/protocol/ServerPackets");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");

// ServerPacketId (a const enum, so not in the build).
const VARBIT = 42;
const WIDGET_SET_FLAGS_RANGE = 109;
const WIDGET_SET_FLAGS_RANGE_V2 = 112;
const WIDGET_SET_ROOT = 102;
const CHANNEL_FILTER = 928; // chat_filter_friendschat
const CLAN_FILTER = 929; // chat_filter_clanchat
const PRIVATE_FILTER = 13674; // chat_filter_private
const ZOOM_LOCK = 6357; // camera_zoom_mouse_disabled
const TAB_DISPLAY = 4170; // bank_tab_display
const TAB_DISPLAY_ROWS = [12, 121]; // bankmain:dropdown_content
const PRIVATE = { on: 0, friends: 1, off: 2 };

const sent = [];
HeadlessBinaryChannel.prototype.send = (data) => {
  const bytes = Buffer.from(data);
  for (let at = 0; at < bytes.length;) {
    const id = bytes[at++];
    let length = SERVER_PACKET_LENGTHS[id];
    if (length === -1) length = bytes[at++];
    else if (length === -2) { length = bytes.readUInt16BE(at); at += 2; }
    assert.ok(length >= 0, `packet ${id}`);
    sent.push({ id, payload: bytes.subarray(at, at + length) });
    at += length;
  }
};

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadPluginSwitches = () => ({ switches: new Map() });
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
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
async function send(player, message) {
  assert.equal(dispatchClientMessages(player, [message]), true);
  await ticks(3);
}
const press = (player, groupId, childId, buttonNum) => send(player, {
  type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, slot: -1, itemId: -1, buttonNum,
});
const filter = (player, { publicMode = 0, privateMode = 0, tradeMode = 0 }) => send(player, { type: "chat_filter", publicMode, privateMode, tradeMode });

/** What a varbit is in the client when the game frame opens. */
function atFrame(varbit) {
  let value = 0;
  for (const { id, payload } of sent) {
    if (id === WIDGET_SET_ROOT) return value;
    if (id === VARBIT && payload.readUInt16BE(0) === varbit) value = payload.readInt32BE(2);
  }
  throw new Error("no game frame");
}

/**
 * A login as the browser client goes through it. The chatbox's script compares the private mode with varbit 13674 as it opens;
 * where they differ it takes the varbit's and reports it, and the report arrives once the login is done.
 */
async function login(name, savedPrivate) {
  sent.length = 0;
  const { player, error } = await connectHeadlessClient(name, "settings-kept");
  assert.ok(player, error);
  const shown = atFrame(PRIVATE_FILTER);
  if (savedPrivate !== undefined && shown !== savedPrivate) {
    await filter(player, { publicMode: player.getRelations().getPublicChatMode(), privateMode: shown, tradeMode: player.getRelations().getTradeChatMode() });
  }
  await ticks(2);
  return player;
}
async function relog(player, savedPrivate) {
  const name = player.getUsername();
  player.getSession().getChannel?.()?.close?.();
  player.requestLogout();
  for (let i = 0; i < 20 && World.getPlayerByName(name); i++) await ticks(1);
  assert.ok(!World.getPlayerByName(name), "logged out");
  await GameConstants.PLAYER_PERSISTENCE.flush();
  return login(name, savedPrivate);
}
const status = (player) => player.getRelations().getStatus();

for (const [mode, value] of [["Friends", PRIVATE.friends], ["Off", PRIVATE.off]]) {
  test(`Private: ${mode} stays through new logins`, async () => {
    let player = await login(`Kept ${mode}`);
    await filter(player, { privateMode: value });
    assert.equal(status(player), value, "chosen");
    for (let i = 0; i < 2; i++) {
      player = await relog(player, value);
      assert.equal(status(player), value, `after login ${i + 1}`);
      assert.equal(atFrame(PRIVATE_FILTER), value, "the varbit is there when the frame opens");
    }
  });
}

test("the other filters keep theirs beside it, and On stays On", async () => {
  let player = await login("Kept All");
  await press(player, 162, 19, 4); // Channel: Friends
  await press(player, 162, 23, 5); // Clan: Off
  await filter(player, { publicMode: 1, privateMode: PRIVATE.friends, tradeMode: 2 });
  player = await relog(player, PRIVATE.friends);
  assert.deepEqual([CHANNEL_FILTER, CLAN_FILTER, PRIVATE_FILTER].map(atFrame), [1, 2, PRIVATE.friends]);
  assert.deepEqual([player.getRelations().getPublicChatMode(), status(player), player.getRelations().getTradeChatMode()], [1, PRIVATE.friends, 2]);
  await filter(player, { publicMode: 1, privateMode: PRIVATE.on, tradeMode: 2 });
  player = await relog(player, PRIVATE.on);
  assert.deepEqual([CHANNEL_FILTER, CLAN_FILTER, PRIVATE_FILTER].map(atFrame), [1, 2, PRIVATE.on]);
  assert.equal(status(player), PRIVATE.on);
});

test("the Display tab's zoom icon is saved both ways; restoring the zoom isn't", async () => {
  const lock = (player) => player.getPacketSender().getVarbit(ZOOM_LOCK);
  let player = await login("Kept Zoom");
  assert.equal(lock(player), 0);
  await press(player, 116, 43, 2); // Restore Default Zoom
  assert.equal(lock(player), 0);
  await press(player, 116, 43, 1); // Disable
  assert.equal(lock(player), 1);
  player = await relog(player);
  assert.equal(lock(player), 1, "locked after a new login");
  await press(player, 116, 43, 1); // Enable
  player = await relog(player);
  assert.equal(lock(player), 0, "unlocked after a new login");
});

/** Whether the server has switched the first op of a component's row on. The client reports a click on a row only then. */
function clickable(groupId, childId, slot) {
  let flags = 0;
  for (const { id, payload } of sent) {
    if (id !== WIDGET_SET_FLAGS_RANGE && id !== WIDGET_SET_FLAGS_RANGE_V2) continue;
    if (payload.readUInt32BE(0) !== ((groupId << 16) | childId)) continue;
    if (slot >= payload.readUInt16BE(4) && slot <= payload.readUInt16BE(6)) flags = payload.readUInt32BE(8);
  }
  return (flags & (1 << 1)) !== 0;
}

test("the bank's tab display is saved", async () => {
  const display = (player) => player.getPacketSender().getVarbit(TAB_DISPLAY);
  async function choose(player, choice) {
    sent.length = 0;
    player.getBank(0).open();
    await ticks(1);
    const slot = 1 + 2 * choice; // each choice's row; its text follows it
    assert.equal(clickable(...TAB_DISPLAY_ROWS, slot), true, `choice ${choice} can be clicked`);
    await send(player, { type: "widget_action", widgetId: (TAB_DISPLAY_ROWS[0] << 16) | TAB_DISPLAY_ROWS[1], groupId: TAB_DISPLAY_ROWS[0], childId: TAB_DISPLAY_ROWS[1], slot, itemId: -1, buttonNum: 1 });
    assert.equal(display(player), choice);
  }
  let player = await login("Kept Tabs");
  PM.emitCustomEvent("account:skip-onboarding", { player }); // else the name window takes the bank's place
  await ticks(2);
  for (const choice of [1, 2, 3, 0]) {
    await choose(player, choice);
    player = await relog(player);
    assert.equal(display(player), choice, `choice ${choice} after a new login`);
  }
});
