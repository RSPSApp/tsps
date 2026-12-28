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
const { encodeGroundItems, encodeGroundItemsDelta } = require("../dist/net/protocol/ClientProtocol");
const { BotPlayerSession } = require("../dist/net/BotPlayerSession");
const Frames = require("../plugins/player-sdk/client/mirror/Frames.PlayerSdk.js");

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
