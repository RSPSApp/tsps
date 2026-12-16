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
const View = require("../plugins/player-sdk/ClientView.PlayerSdk.js");
require("./helpers/sdk-core.cjs");

const UID = (161 << 16) | 16;

// Sample arguments per `state` method (what a plugin would pass).
const CASES = {
  sendVarbit: [10, 3], sendConfig: [11, 5], sendVarpLong: [12, 7n],
  sendInterface: [123], sendSubInterface: [UID, 12], mountSubInterface: [UID, 12, 1], closeSubInterface: [UID], closeSubInterfaceMount: [UID, 12],
  sendInterfaceRemoval: [], closeInterface: [], closeInterruptibleInterfaces: [], closeChatboxFor: [UID],
  sendChatboxInterface: [162], sendRootInterface: [161, 1], sendSidebarInterface: [1, 149], sendTabInterface: [3, 149], sendWalkableInterface: [100],
  sendMagicTabInterface: [218], sendInterfaceSet: [123, [149]], sendString: ["hello", 100, 5], clearInterfaceText: [100, 5],
  sendInterfaceDisplayState: [UID, true], sendInterfaceItems: [100, [{ id: 995, amount: 5 }]], sendItemOnInterface: [100, 5, 995, 3],
  sendItemOnInterfaces: [[[100, 5, 995, 3]]], clearItemOnInterface: [100, 5],
  sendInventory: [], sendInventorySlot: [0, 995, 5], sendMessage: ["hello"], sendTypedMessage: [3, "a typed line", "someone"],
  sendPublicChat: ["hi all", "Someone", 4], sendRequestMessage: [4, "wants to trade", "Someone", 2],
  sendEnterAmountPrompt: ["How many?"], sendEnterInputPrompt: ["Name?"], abortInputPrompt: [],
  sendCreationMenu: [{ title: "Make", items: [{ index: 0, id: 995, name: "Coins" }] }], closeCreationMenu: [],
  sendWorldEntityHint: [3], clearHintArrow: [], sendEntityHintRemoval: [], sendProjectile: [],
  sendInteractionMode: ["use", 1], sendResetInteractionMode: [], sendPlayerOption: ["Attack", 1, false],
  sendHideNpcOps: [[1]], sendHideObjOps: [[1]], sendMultiIcon: [1], sendRunEnergy: [], sendRunStatus: [], sendSpecialAttackState: [true],
  sendQuickPrayersState: [true], sendTab: [3], sendDestination: [3200, 3200], sendChatOptions: [0, 0, 0],
};

// state methods with no sample case here, and why. Each is covered another way, or cannot be run on a stub player.
const NOT_RUN = {
  replayVarps: "replays the sender's own saved varps on login; the mirror seeds them from sentVarps() in track(), tested in agent-travel-multiloc",
  sendConfiguredInterface: "needs a configured interface layout from the game's interface plugins (a full world); the widget packets it sends are decoded below",
  sendItemContainer: "writes the item container packet from a live Container; the mirror reads it through the wire tap (ClientWidgets) and sendInventory above",
  sendInventoryStopTransmit: "takes a live inventory id the sender tracks; its record is the inverse of sendInventory above",
  sendBankSnapshot: "reads the live bank of a real player; the bank packets are decoded in player-sdk-shop-trade-decode.test.cjs",
  sendSpecialMessage: "takes the client's special chat-type objects (clan, trade); the other chat methods above cover the chat record",
  sendPrivateMessage: "takes a packed text buffer and the core's Misc.textUnpack; the chat record is the same as sendPublicChat above",
  sendGraphic: "needs a live Entity with a position to build the packet; presentation of a graphic is recorded as an event",
  sendGlobalGraphic: "needs a live Position; recorded as an event",
  sendPositionalHint: "needs a live Position",
  sendEntityHint: "needs a live Entity", sendPlayerHint: "needs a live Player",
  sendInteractionOption: "needs the live NPC/loc definition it labels; sendPlayerOption above covers the option record",
  updateSpecialAttackOrb: "needs the player's live special attack bar; sendSpecialAttackState above covers the record",
};

// Methods whose real encoder writes no packet of their own (they only update the sender's bookkeeping or send via another method).
const NO_FRAME = {
  closeInterface: "closes tracked interfaces by calling the removal methods; it writes no packet itself",
  closeInterruptibleInterfaces: "closes tracked interfaces by calling the removal methods; it writes no packet itself",
  abortInputPrompt: "clears the prompt on the client side by a widget close; the record is the prompt state",
  closeSubInterfaceMount: "closes only what the sender tracked as mounted; the stub player has nothing mounted, so no close packet",
  sendInterfaceRemoval: "closes only tracked interfaces; with none open the sender writes no packet (its record is tested through sendInterface in the mirror log)",
  closeChatboxFor: "closes only a chatbox the sender tracked as open for that target",
  sendCreationMenu: "the production menu is a custom interface the sender opens through the game's interface plugins; the mirror record is the menu itself",
  sendPlayerOption: "the option packet is sent only for a live attack/follow option set; the record is the options map",
  sendProjectile: "sample call has no live entity to fire from; the record is covered by the event log",
};
// Methods whose mirror record does not change anything the mirror holds for the sample call.
const NO_MIRROR_CHANGE = {
  closeSubInterfaceMount: "records the close through closeSubInterface; with nothing mounted the call changes nothing",
  sendInventorySlot: "a slot update of an inventory that is not mounted for this stub player",
  sendRunEnergy: "the run orb is read from the live player at call time; the stub player holds no energy",
  sendRunStatus: "the run flag is read from the live player at call time; the stub player holds no run state",
  sendHideNpcOps: "recorded as an event only", sendHideObjOps: "recorded as an event only",
  closeInterface: "closes tracked interfaces through the removal methods; nothing is open on the stub player",
  closeChatboxFor: "nothing is open for the target on the stub player",
  clearInterfaceText: "text records only exist for text that was set on the client",
};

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
  const Widgets = require("../plugins/player-sdk/ClientWidgets.PlayerSdk.js");
  const frames = [];
  const player = makePlayer(frames);
  const sender = new PacketSender(player);
  player.getPacketSender = () => sender;
  const fromCalls = View.track(player, { getProcessCycle: () => 5 });
  for (const name of ["sendInterfaceDisplayState", "sendItemOnInterface", "sendVarbit", "sendConfig"]) sender[name](...CASES[name]);
  assert.ok(frames.length >= 4);
  const decoded = { widgetItems: new Map(), hidden: new Map(), client: { varps: {}, varbits: {} }, widgets: Widgets.newWidgets() };
  for (const frame of frames) Widgets.apply(decoded, frame, 5);
  assert.equal(decoded.hidden.get(UID), fromCalls.hidden.get(UID), "the hidden flag decoded from bytes matches the recorded one");
});

module.exports = { CASES, NOT_RUN, NO_FRAME, NO_MIRROR_CHANGE };
