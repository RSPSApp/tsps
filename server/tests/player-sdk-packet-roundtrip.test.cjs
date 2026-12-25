// Run after `yarn build`: node --test tests/player-sdk-packet-roundtrip.test.cjs
//
// COV part 1: packets round-trip. Every PacketSender method that changes what a client holds (`state` in
// ClientView.SENDER_METHODS) is run on the REAL PacketSender with sample arguments, behind the ClientView mirror. For each:
//   - the real encoder wrote a client packet (a frame), unless the method is named in NO_FRAME with the reason, and
//   - the mirror (the SDK's view of what the client holds) changed, unless the method is named in NO_MIRROR_CHANGE with the reason.
// A method with no sample case below must be named in NOT_RUN with a reason. A new `state` method fails until it has one of the three.
// The widget packets are also decoded back from their frames (the second half): the mirror built from the bytes equals the mirror
// built from the method calls.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

process.env.DISABLE_PLAYER_BOTS = "1";
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PacketSender } = require("../dist/net/packet/PacketSender");
const { FrameUpdater } = require("../dist/util/FrameUpdater");
const View = require("../plugins/player-sdk/client/mirror/ClientView.PlayerSdk.js");
require("./helpers/sdk-core.cjs");

const { UID, CASES, NOT_RUN, NO_FRAME, NO_MIRROR_CHANGE, FIELD_ASSERTED } = require("./helpers/packet-roundtrip-cases.cjs");

const snapshot = (state) => JSON.stringify(state, (key, value) => (value instanceof Map ? [...value] : typeof value === "bigint" ? String(value) : value));

function makePlayer(frames) {
  const noop = () => undefined;
  const session = { sendClientPacket: (frame) => { frames.push(frame); return true; }, write: (frame) => { frames.push(frame); return true; } };
  const player = new Proxy({
    getSession: () => session,
    getUsername: () => "tester", getIndex: () => 1, getInterfaceId: () => -1, getSkillManager: () => ({ getCurrentLevel: () => 1, getMaxLevel: () => 1, getExperience: () => 0 }),
    getRunEnergy: () => 100, getRunEnergyUnits: () => 10000, getWeightKg: () => 0, isRunningReturn: () => false,
    getFrameUpdater: (() => { const updater = new FrameUpdater(); return () => updater; })(),
    getPrayerActive: () => [], getSpecialPercentage: () => 100,
    getInventory: () => ({ getItems: () => [], getId: () => 93, capacity: () => 28 }),
  }, { get: (target, name) => (name in target ? target[name] : typeof name === "string" && /^(get|set|is|has)/.test(name) ? noop : undefined) });
  return player;
}

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
});

test("every state method has a round-trip case, or a named reason it has none", () => {
  const states = Object.entries(View.SENDER_METHODS).filter(([, kind]) => kind === "state").map(([name]) => name);
  const missing = states.filter((name) => !(name in CASES) && !(name in NOT_RUN));
  assert.deepEqual(missing, [], "a `state` PacketSender method with neither a sample case nor a NOT_RUN reason");
  for (const name of Object.keys(CASES)) assert.ok(states.includes(name), `${name} is not a state method any more: drop its case`);
  for (const [name, reason] of Object.entries(NOT_RUN)) {
    assert.ok(states.includes(name), `${name} is not a state method any more: drop it from NOT_RUN`);
    assert.ok(!(name in CASES), `${name} has a case and a NOT_RUN entry`);
    assert.ok(reason.length > 15, `${name} needs a real reason`);
  }
});

test("each state method writes a client packet and changes the mirror", () => {
  const failures = [];
  for (const [name, args] of Object.entries(CASES)) {
    const frames = [];
    const player = makePlayer(frames);
    const sender = new PacketSender(player);
    player.getPacketSender = () => sender;
    const state = View.track(player, { getProcessCycle: () => 5 });
    const before = snapshot(state);
    try { sender[name](...args); } catch (error) { failures.push(`${name}: threw ${String(error.message).slice(0, 80)}`); continue; }
    if (!frames.length && !NO_FRAME[name]) failures.push(`${name}: the real PacketSender wrote no packet`);
    if (snapshot(state) === before && !NO_MIRROR_CHANGE[name]) failures.push(`${name}: the mirror did not change`);
  }
  assert.deepEqual(failures, []);
  for (const table of [NO_FRAME, NO_MIRROR_CHANGE]) {
    for (const [name, reason] of Object.entries(table)) {
      assert.ok(name in CASES, `${name} has an excuse but no case`);
      assert.ok(reason.length > 15, `${name} needs a real reason`);
    }
  }
});

test("the decoder rebuilds the mirror from the frames the encoders wrote", () => {
  const Widgets = require("../plugins/player-sdk/client/mirror/ClientWidgets.PlayerSdk.js");
  const frames = [];
  const player = makePlayer(frames);
  const sender = new PacketSender(player);
  player.getPacketSender = () => sender;
  const fromCalls = View.track(player, { getProcessCycle: () => 5 });
  for (const name of FIELD_ASSERTED) sender[name](...CASES[name]);
  assert.ok(frames.length >= FIELD_ASSERTED.length);
  const decoded = { widgetItems: new Map(), hidden: new Map(), client: { varps: {}, varbits: {} }, widgets: Widgets.newWidgets() };
  for (const frame of frames) Widgets.apply(decoded, frame, 5);
  assert.equal(decoded.hidden.get(UID), fromCalls.hidden.get(UID), "the hidden flag decoded from bytes matches the recorded one");
  assert.equal(decoded.hidden.get(UID), true, "sendInterfaceDisplayState: the sample hides the widget");
  const [interfaceId, itemId, , amount] = CASES.sendItemOnInterface; // (frame, item, slot, amount)
  assert.deepEqual(decoded.widgetItems.get(interfaceId)?.map(({ id, amount: count }) => [id, count]), [[itemId, amount]], "sendItemOnInterface: the item and amount decoded from bytes");
});
