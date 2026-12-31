"use strict";

// What the SDK's mirror keeps for each player is what its client was sent, once: a server of hundreds of bots holds one mirror each.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const MIRROR = path.join(__dirname, "../plugins/player-sdk/client/mirror");
const View = require(path.join(MIRROR, "ClientView.PlayerSdk.js"));
const ClientWidgets = require(path.join(MIRROR, "ClientWidgets.PlayerSdk.js"));
const QuestHelper = require(path.join(MIRROR, "ClientQuestHelper.PlayerSdk.js"));
const { PlayerSyncContext } = require(path.join(MIRROR, "Sync.PlayerSdk.js"));

const LAYOUTS = { 10: { baseVar: 1, startBit: 0, endBit: 3 }, 11: { baseVar: 1, startBit: 4, endBit: 7 }, 12: { baseVar: 2, startBit: 0, endBit: 1 } };
const cache = { getVarbit: (id) => LAYOUTS[id] ?? null };

/** A player whose client is told varps and varbits, as the server tells it. */
function told() {
  View.setCore({ CacheDefinitions: cache });
  const player = { getSession: () => null, getPacketSender: () => ({}) };
  const world = { getTickCount: () => 1, getTick: () => 1 };
  const state = View.track(player, world);
  return { player, world, state, vars: state.widgets.vars };
}

test("a varbit reads as it was last told, by itself or by its varp", () => {
  const { state, vars } = told();
  const read = (id) => View.varbitOf(vars, id, cache);
  state.setVar("varbits", 10, 5);
  state.setVar("varbits", 11, 9);
  assert.deepEqual([read(10), read(11), vars.varps[1]], [5, 9, 5 | (9 << 4)]);
  state.setVar("varps", 1, 3);
  assert.deepEqual([read(10), read(11)], [3, 0], "the varp came later");
  state.setVar("varbits", 12, 7);
  assert.equal(read(12), 7, "one too big for its bits is read as it was sent");
  state.setVar("varps", 2, 1);
  assert.equal(read(12), 1);
  state.setVar("varbits", 99, 4);
  assert.equal(read(99), 4, "one the cache does not place");
});

test("a varbit that comes with an opening interface or a script reads as it was sent, a 0 too", () => {
  const { encodeWidgetOpenSub, encodeWidgetRunScript } = require("../dist/net/protocol/ClientProtocol.js");
  const packets = {
    open: (varps, varbits) => encodeWidgetOpenSub((161 << 16) | 16, 12, 0, { varps, varbits }),
    script: (varps, varbits) => encodeWidgetRunScript(7, [], varps, varbits),
  };
  for (const [name, packet] of Object.entries(packets)) {
    const { state, vars } = told();
    const read = (id) => View.varbitOf(vars, id, cache);
    const send = (varps, varbits) => ClientWidgets.apply(state, Buffer.from(packet(varps, varbits)));
    state.setVar("varbits", 10, 3);
    send({}, { 10: 0 });
    assert.equal(read(10), 0, `${name}: 3, then 0`);
    send({}, { 10: 6, 12: 7 });
    assert.deepEqual([read(10), vars.varps[1], read(12)], [6, 6, 7], `${name}: and its varp, and one too big for its bits`);
    send({ 1: 2 | (5 << 4) }, { 11: 1 });
    assert.deepEqual([read(10), read(11)], [2, 1], `${name}: the varps first, then the varbits`);
  }
});

test("withdrawItem after the bank opens again: notes were on, the server has turned them off", async (t) => {
  const { scenario } = require("./helpers/scenario.cjs");
  const bot = await scenario(t, { at: [3185, 3438, 0], bank: [["Logs", 50]] });
  View.setCore(bot.core);
  const { result } = await bot.run(async (sdk) => {
    const { actions, read } = sdk.client;
    const opened = await actions.openBank();
    await actions.withdrawItem("Logs", 5, { asNote: true });
    await actions.closeInterface();
    await actions.waitForTicks(2);
    await actions.openBank();
    const notes = read.getVarbit(3958);
    await actions.withdrawItem("Logs", 3);
    return { opened: opened.success, notes, carried: read.getInventory().map((item) => [item.id, item.amount ?? item.quantity]) };
  }, { maxTicks: 100 });
  assert.equal(result.opened, true);
  assert.equal(result.notes, 0);
  assert.equal(result.carried.filter(([id]) => id === 1511).length, 3, JSON.stringify(result.carried));
});

test("a varbit that is in its varp is not noted a second time", () => {
  const { state, vars } = told();
  for (let i = 0; i < 5; i++) { state.setVar("varbits", 10, i); state.setVar("varbits", 11, i); }
  // The mirror's own first ones (prayers, spellbook, autocast) have no place in this cache, so they keep theirs.
  assert.deepEqual(Object.keys(vars.stamp.varbits).filter((id) => LAYOUTS[id]), []);
});

test("the first client log has every varbit since the login, the next only what came after; none is kept before one is taken", () => {
  const { player, world, state } = told();
  state.setVar("varbits", 10, 5);
  assert.equal(state.client.varbits, null);
  assert.equal(View.takeClient(player, world).varbits[10], 5);
  state.setVar("varbits", 11, 2);
  assert.deepEqual(View.takeClient(player, world).varbits, { 11: 2 });
  assert.equal(View.takeClient(player, world).varbits, undefined);
});

test("only the newest Quest Helper reply keeps how far every quest is; one a caller holds stays whole", () => {
  const { encodePluginMessage } = require("../dist/net/protocol/ClientProtocol.js");
  const state = {};
  const reply = (sequence) => {
    const frame = Buffer.from(encodePluginMessage("quest-helper", { type: "result", sequence, activeStep: { text: ["a"] }, questProgress: [{ questKey: "q", status: "NOT_STARTED" }] }));
    assert.equal(QuestHelper.accept(state, frame.subarray(frame.indexOf("{")), sequence), true);
  };
  reply(1);
  const held = state.questHelper.results[0];
  reply(2);
  assert.deepEqual(state.questHelper.results.map((r) => [r.sequence, r.activeStep.text[0], r.questProgress?.length ?? 0]), [[1, "a", 0], [2, "a", 1]]);
  assert.equal(held.questProgress.length, 1);
});

test("a scene has a slot for a player only once it is told of one", () => {
  const context = new PlayerSyncContext();
  const made = () => Object.keys(context.states).length;
  context.setLocalIndex(7);
  assert.equal(made(), 1);
  assert.deepEqual([context.stateFor(7).active, context.stateFor(2049).index], [true, 1]);
  context.deactivate(1);
  assert.deepEqual(context.pendingRemovalIndices, []);
  assert.equal(made(), 2);
});

test("a tracked player's animation keeps the call's other arguments", (t) => {
  const given = [], { world } = told();
  const player = { getSession: () => null, getPacketSender: () => ({}), performAnimation: (...args) => given.push(args) };
  View.track(player, world);
  player.performAnimation(null, true);
  assert.deepEqual(given, [[null, true]]);
});
