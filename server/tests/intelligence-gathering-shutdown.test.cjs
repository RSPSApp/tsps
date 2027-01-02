"use strict";

process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("intelligence-gathering-shutdown");
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, beforeEach, afterEach, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { GameEngine } = require("../dist/game/GameEngine");
const { GameConstants } = require("../dist/game/GameConstants");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

let core, engine, exit;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  new NpcDefinitionLoader().load();
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PM.emitServerStartup({});
  engine = new GameEngine();
  engine.scheduleNextRun = () => {}; // ticks are driven by hand
});
beforeEach((t) => {
  // The process lives on here after a stop, so it may not end and the world keeps its objects and NPCs.
  exit = t.mock.method(process, "exit", () => {});
  t.mock.method(core.ObjectManager, "removePluginObjects", () => 0);
  t.mock.method(PM, "removeUnownedPluginNpcs", () => 0);
});
afterEach(async () => {
  goOn();
  for (const player of [...World.getPlayers()]) if (player) await leave(player);
  await saves().flush();
});

const saves = () => GameConstants.PLAYER_PERSISTENCE;
const ticks = async (n) => { for (let i = 0; i < n; i++) await engine.run(); };
const count = ({ player }, id) => player.getInventory().getAmount(id);
const onFloor = ({ player }, id) => World.getItems().filter((item) => item.getOwner() === player.getUsername() && (id === undefined || item.getItem().getId() === id)).length;

/** After a stop: the world goes on. */
function goOn() {
  Server.shuttingDown = false;
  saves().resumeSaves();
}

async function leave(player) {
  player.getSession().getChannel().close();
  for (let i = 0; i < 200 && player.isRegistered(); i++) { player.getCombat().reset(); await engine.run(); }
  assert.equal(player.isRegistered(), false);
}

function connect(name, save) {
  const listeners = [];
  const connection = new ClientConnection({
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; },
    send() { return true; }, onData() {}, onError() {}, onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  });
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: !save, profile: "main",
    passwordHash: "x", save, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  return { name, connection, player: connection.player };
}

async function enter({ at, items }) {
  const client = connect("gineastop", null);
  const { player } = client;
  PM.emitCustomEvent("account:skip-onboarding", { player });
  core.RegionManager.loadMapFiles(at[0], at[1], true);
  player.moveTo(new core.Location(...at));
  player.needsPlacement = false;
  await new Promise((resolve) => setImmediate(resolve));
  player.getPacketSender().sendInterfaceRemoval();
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  for (const [id, amount] of Object.entries(items)) player.getInventory().adds(Number(id), amount);
  await ticks(2);
  return client;
}

const PACK = 149 << 16; // the inventory's items
const slotOf = ({ player }, id) => player.getInventory().getSlotForItemId(id);
const clickItem = (client, itemId, option) => client.connection.dispatch([{ type: "inventory_action", widgetId: PACK, slot: slotOf(client, itemId), itemId, option }]);

test("Intelligence Gathering keeps the manual and retires a queued choice when shutdown is cancelled", async (t) => {
  const gang = require("../plugins/world/IntelligenceGathering.plugin")._test;
  const manual = gang.TRAINING_MANUAL;
  const client = await enter({ at: [1505, 3633, 0], items: { [manual]: 1 } });
  const { player, connection } = client;
  const experience = () => player.getSkillManager().getExperience(core.Skill.ATTACK);
  const before = experience();
  gang.despawn();
  const meeting = gang.tick(Math.floor(Date.now() / gang.SLOT_MS) * gang.SLOT_MS, () => 0);
  assert.equal(meeting.members.length, 5);
  const tasks = core.TaskManager.getTaskAmount();
  await clickItem(client, manual, "Read");
  connection.processTurnPackets();
  assert.equal(player.getPacketSender().getChatboxGroupId(), 219);
  assert.equal(core.TaskManager.getTaskAmount(), tasks);
  await connection.dispatch([{ type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 1 }]);
  const reasons = [];
  const log = t.mock.method(console, "error", () => {});
  try {
    await Server.gracefulShutdown("test", "exit", {
      afterPersist() { throw new Error("cancel after save"); },
      onCancelled(reason) { reasons.push(reason); },
    });
  } finally {
    log.mock.restore();
  }
  assert.match(reasons.join(), /cancel after save/);
  assert.equal(Server.isShuttingDown(), false);
  assert.equal(exit.mock.callCount(), 0);
  connection.processTurnPackets();
  assert.equal(experience(), before);
  assert.equal(count(client, manual), 1);
  const saved = saves().load(client.name);
  assert.equal(saved.getSkills().experience[core.Skill.ATTACK.getIndex()], before);
  assert.equal(saved.getInventory().filter((item) => item.getId() === manual).length, 1);
  await ticks(3);
  assert.equal(count(client, manual), 1);
  assert.equal(experience(), before);
  assert.equal(onFloor(client), 0);
  assert.equal(gang.current, null);
  for (const npc of meeting.members) assert.equal(npc.isRegistered(), false);
});
