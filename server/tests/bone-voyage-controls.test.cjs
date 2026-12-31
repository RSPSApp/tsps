"use strict";
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("bone-voyage-controls");
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, afterEach, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { GameEngine } = require("../dist/game/GameEngine");
const { GameConstants } = require("../dist/game/GameConstants");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

let core, engine;
let next = 0;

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
afterEach(async () => {
  for (const player of [...World.getPlayers()]) if (player) await leave(player);
  await saves().flush();
});

const saves = () => GameConstants.PLAYER_PERSISTENCE;
const ticks = async (n) => { for (let i = 0; i < n; i++) await engine.run(); };
const onFloor = ({ player }, id) => World.getItems().filter((item) => item.getOwner() === player.getUsername() && (id === undefined || item.getItem().getId() === id)).length;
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

async function enter({ at, items, welcome }) {
  const save = welcome ? { applyToPlayer(p) { p.setLocation(new core.Location(...at)); } } : null;
  const client = connect(`voyager${next++}`, save);
  const { player } = client;
  player.setHitpoints(10);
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

const VOYAGE = "quest.bone_voyage.voyage";
const SIDE = (161 << 16) | 74, HUD = (161 << 16) | 8;
const mount = (p, target) => p.getPacketSender().getSubInterfaceAt(target);
const state = (p) => p.getAttribute(VOYAGE);
const click = (childId, groupId = 604) => ({
  type: "widget_action", groupId, childId, widgetId: (groupId << 16) | childId, buttonNum: 1, slot: -1,
});

function operate(player) {
  const location = player.getArea().sourceTile(1818, 4761, 1);
  const objectId = 30569;
  const object = new core.GameObject(objectId, location, 10, 0);
  PM.emitObjectInteraction({ player, object, location, objectId, clickType: 1, option: "Operate", handled: false });
  assert.equal(mount(player, SIDE)?.groupId, 604);
  assert.equal(mount(player, HUD)?.groupId, 603);
}

async function aboard(welcome = false) {
  const client = await enter({ welcome, at: [3362, 3452, 1],
    items: { 995: 500, 960: 23, 21528: 1, 21529: 1, 21530: 1, 21531: 1 } });
  const { player } = client;
  const quest = QuestRuntime.getRegisteredQuests().findLast(entry => entry.key === "bone_voyage");
  quest.setStage(player, 9);
  PM.emitCustomEvent("npc-dialogue:choice", { player, npcId: 7761, option: "I'm ready, let's go." });
  assert.equal(quest.getStage(player), 10);
  await ticks(3);
  assert.ok(player.getArea()?.sourceTile, "boarded the sailing instance");
  player.needsPlacement = false;
  operate(player);
  return client;
}

async function turn({ connection }, ...packets) {
  await connection.dispatch(packets);
  connection.processTurnPackets();
}

test("a turn queued before the controls reopen belongs to the old barge panel", async () => {
  const client = await aboard();
  const { player, connection } = client;
  await connection.dispatch([click(38)]);
  player.getPacketSender().closeSubInterface(SIDE);
  operate(player);
  connection.processTurnPackets();
  assert.equal(state(player).steer, 0);
  await turn(client, click(38));
  assert.equal(state(player).steer, 2);
  await turn(client, click(39));
  assert.equal(state(player).steer, 0);
});

test("contradictory addresses, invalid slots and other tabs leave the rudder alone", async () => {
  const c = await aboard();
  const panel = mount(c.player, SIDE);
  for (const packet of [
    { ...click(38), groupId: 161, childId: 62 },
    { ...click(38), widgetId: click(15, 239).widgetId },
    { ...click(38), childId: 39 },
    { ...click(38), slot: 0 },
    { ...click(38), buttonNum: 2 },
    click(15, 239), click(62, 161),
  ]) {
    await turn(c, packet);
    assert.equal(state(c.player).steer, 0);
    assert.ok(mount(c.player, SIDE) === panel);
  }
});

test("Play retires the queued turn and a new turn still works", async () => {
  const c = await aboard(true);
  const { player } = c;
  const old = mount(player, SIDE);
  await c.connection.dispatch([click(72, 378), click(38)]);
  c.connection.processTurnPackets();
  assert.equal(state(player).steer, 0);
  assert.ok(mount(player, SIDE) !== old);
  await turn(c, click(39));
  assert.equal(state(player).steer, 1);
});

for (const [name, interrupt] of Object.entries({
  "closed panel": p => p.getPacketSender().closeSubInterface(SIDE),
  "new panel with the same id": p => p.getPacketSender().sendSubInterface(SIDE, 604, 0),
  "movement hold": p => p.getMovementQueue().setBlockMovement(true),
  "released movement hold": p => p.getMovementQueue().setBlockMovement(true).setBlockMovement(false),
  "cancelled teleport": p => { p.setTeleporting(true); p.setTeleporting(false); },
  "busy write": p => p.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId("busy"), 1),
  "zero hitpoints": p => p.setHitpoints(0),
  "unregistration": p => p.setRegistered(false),
  "bank": p => p.getPacketSender().sendInterface(12),
  "new overlay": p => p.getPacketSender().sendSubInterface(HUD, 77, 1),
})) {
  test(name + " interrupts steering without releasing a newer owner", async () => {
    const c = await aboard();
    const { player: p } = c;
    const queue = p.getMovementQueue();
    await c.connection.dispatch([click(38)]);
    interrupt(p);
    const hud = mount(p, HUD), panel = mount(p, SIDE);
    const blocked = queue.isMovementBlocked(), writes = p.getPacketSender().getBusyWrites();
    try {
      c.connection.processTurnPackets();
      assert.equal(state(p).steer, 0);
      for (let i = 0; i < 8; i++) p.getArea().process(p);
      assert.equal(state(p).progress, 0);
      assert.equal(queue.isMovementBlocked(), blocked);
      assert.equal(p.getPacketSender().getBusyWrites(), writes);
      assert.ok(mount(p, HUD) === hud);
      if (name === "bank") assert.equal(p.getInterfaceId(), 12);
      if (name === "new panel with the same id") assert.ok(mount(p, SIDE) === panel);
    } finally {
      p.setRegistered(true);
      p.setHitpoints(10);
      queue.setBlockMovement(false);
    }
  });
}

test("a cancelled shutdown keeps the full pack and the same voyage until logout", async () => {
  const c = await aboard();
  const { player: p } = c;
  const pack = () => p.getInventory().getValidItems().map(item => [item.getId(), item.getAmount()]);
  const before = pack();
  assert.equal(before.length, 28);
  const area = p.getArea();
  const stop = new Error("continue sailing");
  const report = console.error;
  try {
    console.error = (...args) => {
      if (!args.includes(stop)) report(...args);
    };
    const reason = await new Promise(onCancelled => Server.shutdown("voyage test", {
      afterPersist() { throw stop; }, onCancelled,
    }));
    assert.equal(reason, stop.message);
  } finally {
    console.error = report;
  }
  assert.ok(p.getArea() === area);
  await turn(c, click(38));
  assert.equal(state(p).steer, 2);
  assert.deepEqual(pack(), before);
  assert.equal(onFloor(c), 0);
  await leave(p);
  assert.ok(area.isDestroyed());
  assert.equal(onFloor(c), 0);
});

test("Abort uses the native prompt and leaves replacement panels and fades alone", async () => {
  const c = await aboard();
  const { player } = c;
  const sender = player.getPacketSender();
  await turn(c, click(2));
  assert.equal(mount(player, SIDE), undefined);
  assert.equal(mount(player, HUD)?.groupId, 603);
  const answer = { type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 1 };
  sender.sendSubInterface(HUD, 77, 1);
  const overlay = mount(player, HUD);
  await turn(c, answer);
  assert.equal(state(player).phase, "returning");
  const atmosphere = (161 << 16) | 1;
  sender.sendSubInterface(atmosphere, 174, 1);
  const replacement = mount(player, atmosphere);
  await ticks(8);
  assert.equal(state(player).phase, "returned");
  assert.ok(mount(player, HUD) === overlay);
  assert.ok(mount(player, atmosphere) === replacement);
  assert.equal(player.getMovementQueue().isMovementBlocked(), false);
});

test("a bank opened during the abort fade interrupts the return and keeps the barge usable", async () => {
  const c = await aboard();
  const { player } = c;
  const area = player.getArea();
  await turn(c, click(2));
  await turn(c, { type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 1 });
  assert.equal(state(player).phase, "returning");
  player.getPacketSender().sendInterface(12);
  await ticks(7);
  assert.equal(player.getInterfaceId(), 12);
  assert.ok(player.getArea() === area);
  assert.equal(state(player).phase, "sailing");
  player.getPacketSender().sendInterfaceRemoval();
  operate(player);
  await turn(c, click(11));
  assert.equal(state(player).throttle, 2);
});

test("middle sail advances every eight ticks and waits a further eight before closing", async () => {
  const { player } = await aboard();
  const area = player.getArea();
  const bar = () => player.getPacketSender().getVarbit(5798);
  for (let i = 1; i <= 16; i++) {
    area.process(player);
    if (i < 8) assert.equal(bar(), 0);
    if (i >= 8 && i < 16) assert.equal(bar(), 10);
    // Keep the bearing north independently of the estimated wind.
    area.state.bearing = 0;
  }
  assert.equal(bar(), 20);
  area.state.progress = 90;
  for (let i = 0; i < 8; i++) area.process(player);
  assert.equal(bar(), 100);
  assert.equal(state(player).phase, "arriving");
  await ticks(7);
  assert.equal(mount(player, SIDE)?.groupId, 604);
  await ticks(1);
  assert.equal(mount(player, SIDE), undefined);
  assert.equal(mount(player, HUD), undefined);
  await ticks(3);
  assert.equal(state(player).phase, "arrived");
  assert.ok(area.isDestroyed());
  await ticks(3);
  assert.equal(player.getAttribute("quest.bone_voyage.stage"), 11);
});
