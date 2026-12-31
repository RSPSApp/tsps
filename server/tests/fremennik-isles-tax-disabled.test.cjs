"use strict";

// Plugin switches are read once per process. The packet suite exercises the same NPC with both plugins enabled.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");
if (process.platform === "win32") process.env.TSPS_WORLD_ADMIN_SOCKET = "\\\\.\\pipe\\isles-tax-" + process.pid;

test("with Quests disabled an unrelated amount prompt still works without a tax listener", async t => {
  const load = h.PM.loadPluginSwitches.bind(h.PM);
  t.mock.method(h.PM, "loadPluginSwitches", settings => {
    const config = load(settings);
    config.switches.set("quests", false);
    return config;
  });
  await h.setup([]);
  t.after(h.teardown);
  assert.ok(h.PM.loadedPlugins.includes("NpcDialogues"));
  assert.ok(!h.PM.loadedPlugins.includes("Quests"));
  assert.ok(!h.quest("the_fremennik_isles"));
  assert.ok(!require.cache[require.resolve("../plugins/quests/fremennikisles/Tax.FremennikIsles")]);
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { PlayerSession } = require("../dist/net/PlayerSession");
  const { ClientConnection } = require("../dist/net/NetworkBuilder");
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  const client = new ClientConnection(channel);
  client.player = player;
  player.setRegistered(true);
  player.setUsername("taxswitch");
  player.setAttribute("bot-skip-persistence", true);
  t.after(() => {
    h.PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
  });
  let amount;
  player.setEnteredAmountAction({ execute: n => { amount = n; } });
  player.getPacketSender().sendEnterAmountPrompt("Quantity");
  await client.dispatch([{ type: "dialogue_amount", amount: 5000 }]);
  client.processTurnPackets();
  assert.equal(amount, 5000);
});
