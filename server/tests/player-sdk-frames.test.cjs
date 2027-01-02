// Run after `yarn build`: node --test tests/player-sdk-frames.test.cjs
//
// Frame decoders (plugins/player-sdk/client/mirror/Frames.PlayerSdk.js): the REAL server encoders write the frames, the decoder applies them to a
// mirror, and the mirror holds what the client would. Also: a session with a frame tap hands every frame to it, and a bot session
// has no connection yet still passes frames to its taps.
const assert = require("node:assert/strict");
const { test } = require("node:test");

process.env.DISABLE_PLAYER_BOTS = "1";
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { encodeGroundItems, encodeGroundItemsDelta, encodeChatMessage, encodeClanSettingsFull, encodeWidgetSetText } = require("../dist/net/protocol/ClientProtocol");
const { BotPlayerSession } = require("../dist/net/BotPlayerSession");
const { cp1252 } = require("../dist/util/ClientText");
const Frames = require("../plugins/player-sdk/client/mirror/Frames.PlayerSdk.js");
const Sync = require("../plugins/player-sdk/client/mirror/Sync.PlayerSdk.js");
const Widgets = require("../plugins/player-sdk/client/mirror/ClientWidgets.PlayerSdk.js");

const stack = (id, itemId, x, y, extra = {}) => ({ id, itemId, quantity: 3, x, y, level: 0, createdTick: 10, privateUntilTick: 0, expiresTick: 0, ownerId: -1, isPrivate: false, ownership: 0, enabledOps: 0x1f, ...extra });
const fresh = () => ({ ground: new Map() });

test("a ground-item snapshot replaces the region, a delta upserts and removes", () => {
  const state = fresh();
  assert.equal(Frames.applyGround(state, encodeGroundItems(1, [stack(1, 995, 3200, 3200), stack(2, 526, 3201, 3200, { quantity: 1 })])), true);
  assert.deepEqual([...state.ground.keys()].sort(), [1, 2]);
  assert.equal(state.ground.get(1).itemId, 995);
  assert.equal(state.ground.get(1).quantity, 3);
  Frames.applyGround(state, encodeGroundItemsDelta(2, [stack(3, 592, 3202, 3200, { privateUntilTick: 120, ownerId: 7, isPrivate: true, ownership: 1 })], [1]));
  assert.deepEqual([...state.ground.keys()].sort(), [2, 3]);
  assert.deepEqual([state.ground.get(3).privateUntilTick, state.ground.get(3).ownerId, state.ground.get(3).isPrivate, state.ground.get(3).ownership], [120, 7, true, 1]);
  Frames.applyGround(state, encodeGroundItems(3, [stack(9, 1, 1, 1)]));
  assert.deepEqual([...state.ground.keys()], [9], "a snapshot is the whole region");
});

test("an empty delta and a frame of another kind change nothing", () => {
  const state = fresh();
  Frames.applyGround(state, encodeGroundItems(1, [stack(1, 995, 3200, 3200)]));
  Frames.applyGround(state, encodeGroundItemsDelta(2, [], []));
  assert.equal(state.ground.size, 1);
  assert.equal(Frames.applyGround(state, Buffer.from([1, 0])), false);
});

test("a bot session passes frames to its taps and queues none", () => {
  const session = new BotPlayerSession();
  assert.equal(session.sendClientPacket(Buffer.from([1])), false, "no tap: nothing is sent");
  const seen = [];
  session.addFrameTap((frame) => seen.push(frame[0]));
  assert.equal(session.hasFrameTap(), true);
  assert.equal(session.sendClientPacket(encodeGroundItems(1, [])), true);
  assert.deepEqual(seen, [54]);
});

test("strings are read as CP1252, as the server writes them", () => {
  const text = "€5 • Tom™ œuf café";
  const line = Frames.decodeChat(encodeChatMessage("public", text, text));
  assert.deepEqual([line.text, line.from], [text, text]);

  const state = { clans: {}, widgets: Widgets.newWidgets() };
  Frames.applyClan(state, encodeClanSettingsFull(1, {
    updateNum: 1, creationTime: 8000, name: text, allowGuests: false, talkRank: 0, kickRank: 126, ownerSlot: 0, replacementOwnerSlot: 0xffff,
    members: [], banned: [], settings: [],
  }));
  assert.equal(state.clans[1].settings.name, text);

  Widgets.apply(state, encodeWidgetSetText(1 << 16, text), 0);
  assert.equal(state.widgets.text.get(1 << 16), text);
});

test("the scene sync reads every CP1252 character the server writes", () => {
  const text = "€ƒ†‡ˆ‰Š‹ŒŽ•˜™š›œžŸ café";
  const bytes = Buffer.concat([cp1252(text), Buffer.from([0])]);
  assert.equal(new Sync.BitStream(bytes).readStringCp1252NullTerminated(), text);
});
