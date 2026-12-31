"use strict";
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
if (process.platform === "win32") process.env.TSPS_WORLD_ADMIN_SOCKET = "\\\\.\\pipe\\spirit-trees-" + process.pid;
const { Server } = require("../dist/Server");
const { GameConstants } = require("../dist/game/GameConstants");

const MAIN = (161 << 16) | 16, CHAT = (162 << 16) | 568;
const BUSY = 12393, MINIMAP = 6719;
const START = [2542, 3170, 0];
const menu = () => ({ type: "dialogue_continue", widgetId: (187 << 16) | 3, childIndex: 2 });
const button = (groupId, childId) => ({ type: "widget_action", groupId, childId,
  widgetId: (groupId << 16) | childId, buttonNum: 1, slot: -1, opId: 1 });
const chat = (group, type = "dialogue_continue") => type === "widget_action" ? button(group, group === 193 ? 0 : 5)
  : { type, widgetId: (group << 16) | (group === 193 ? 0 : 5), childIndex: -1 };
const errors = [], log = console.error;
before(async () => {
  console.error = (...args) => { errors.push(args.map(String).join(" ")); log(...args); };
  await h.setup([START.slice(0, 2), [2555, 3259]], { definitions: true });
});
after(() => {
  h.teardown();
  console.error = log;
  assert.deepEqual(errors, []);
});

function actor(t) {
  const f = h.actor(t, { done: ["tree_gnome_village"], at: START, items: [995] });
  h.ticks(f, 3);
  f.sender = f.player.getPacketSender();
  f.sender.sendInterfaceRemoval();
  f.queue = f.player.getMovementQueue();
  return f;
}

async function open(f, option = "Travel") {
  const id = 1293;
  const clickType = h.core.ObjectDefinition.forPlayer(id, f.player).getInteractions().indexOf(option) + 1;
  assert.ok(clickType);
  await f.connection.dispatch([{ type: "object_option", id, x: 2543, y: 3168, clickType }]);
  const target = option === "Travel" ? MAIN : CHAT;
  for (let i = 0; i < 12 && !f.sender.getSubInterfaceAt(target); i++) h.tick(f);
  assert.equal(f.sender.getSubInterfaceAt(target)?.groupId, option === "Travel" ? 187 : 231);
}

async function send(f, packet) {
  await f.connection.dispatch([packet]);
  f.connection.processTurnPackets();
}

async function start(t) {
  const f = actor(t);
  await open(f);
  h.tick(f);
  await send(f, menu());
  assert.ok(f.queue.isMovementBlocked());
  return f;
}

test("Travel holds busy from menu +1 through both boxes and releases it on Continue", async t => {
  const f = actor(t);
  const flags = t.mock.method(f.sender, "sendInterfaceFlagsRange");
  const camera = t.mock.method(f.sender, "sendCameraReset");
  await open(f);
  assert.ok(flags.mock.calls.some(c => c.arguments.join() === [menu().widgetId, 0, 512, 1].join()));
  assert.equal(f.sender.getVarbit(BUSY), 0);
  h.tick(f);
  assert.equal(f.sender.getVarbit(BUSY), 1);
  const writes = f.sender.getBusyWrites();
  await send(f, menu());
  assert.equal(f.sender.getChatboxGroupId(), 193);
  assert.equal(f.sender.getVarbit(20252), 3);
  const first = f.sender.getSubInterfaceAt(CHAT);
  await send(f, chat(193));
  h.tick(f);
  assert.equal(f.player.getLocation().getX(), START[0]);
  h.tick(f);
  assert.ok(f.player.getLocation().equals(new h.core.Location(2555, 3259, 0)));
  assert.equal(camera.mock.callCount(), 1);
  assert.ok(f.animations.some(a => a.id === 828));
  assert.ok(f.animations.some(a => a.id === 65535));
  assert.equal(f.sender.getSubInterfaceAt(CHAT), first);
  h.tick(f);
  assert.notEqual(f.sender.getSubInterfaceAt(CHAT), first);
  assert.equal(f.sender.getBusyWrites(), writes);
  assert.equal(f.queue.isMovementBlocked(), false);
  await send(f, chat(193));
  assert.equal(f.sender.getChatboxGroupId(), -1);
  assert.equal(f.sender.getVarbit(BUSY), 0);
});

test("a queued choice cannot select a reopened menu, and a fresh choice works", async t => {
  const f = actor(t);
  await open(f);
  await f.connection.dispatch([menu()]);
  h.PM.emitCustomEvent("spirit-trees:open", { player: f.player, x: 0, y: 0, z: 0 });
  const replacement = f.sender.getSubInterfaceAt(MAIN);
  assert.equal(replacement.groupId, 187);
  f.connection.processTurnPackets();
  assert.equal(f.sender.getSubInterfaceAt(MAIN), replacement);
  assert.equal(f.queue.isMovementBlocked(), false);
  await send(f, menu());
  assert.equal(f.queue.isMovementBlocked(), true);
});

test("a foreign 187 stays mounted and working after retirement", async t => {
  const f = actor(t);
  await open(f);
  await f.connection.dispatch([menu()]);
  const replacement = f.sender.mountSubInterface(MAIN, 187, 0);
  h.ticks(f, 2);
  assert.equal(f.sender.getSubInterfaceAt(MAIN), replacement);
  assert.equal(f.player.getInterfaceId(), 187);
  assert.equal(f.queue.isMovementBlocked(), false);
  assert.equal(f.player.getAttribute("spirit-trees:menu"), null);
});

for (const type of ["dialogue_continue", "widget_action"]) {
  for (const phase of ["greeting", "reach", "landed"]) {
    test(type + " queued on " + phase + " leaves another owner's box alone", async t => {
      const f = phase === "greeting" ? actor(t) : await start(t);
      if (phase === "greeting") await open(f, "Talk-to");
      if (phase === "landed") h.ticks(f, 3);
      const group = phase === "greeting" ? 231 : 193;
      await f.connection.dispatch([chat(group, type)]);
      const owner = {};
      f.sender.withChatboxOwner(owner, () => f.sender.sendChatboxInterface(group));
      const replacement = f.sender.getSubInterfaceAt(CHAT);
      h.ticks(f, 2);
      assert.equal(f.sender.getSubInterfaceAt(CHAT), replacement);
      assert.equal(f.sender.getChatboxOwner(), owner);
      assert.equal(f.queue.isMovementBlocked(), false);
      assert.equal(f.player.getLocation().getX(), phase === "landed" ? 2555 : START[0]);
    });
  }
}

for (const group of [231, 193]) {
  for (const type of ["dialogue_continue", "widget_action"]) {
    for (const delay of [0, 1]) {
      test(type + " across a " + group + " redraw after " + delay + " ticks", async t => {
        const f = group === 231 ? actor(t) : await start(t);
        if (group === 231) await open(f, "Talk-to");
        else h.ticks(f, 3);
        const old = f.sender.getSubInterfaceAt(CHAT);
        const packet = chat(group, type);
        if (type === "widget_action") packet.widgetId = packet.childId;
        await f.connection.dispatch([packet]);
        f.player.getDialogueManager().refreshCurrent();
        const replacement = f.sender.getSubInterfaceAt(CHAT);
        assert.equal(replacement.groupId, group);
        assert.notEqual(old, replacement);
        if (delay) h.core.TaskManager.process();
        f.connection.processTurnPackets();
        assert.equal(f.sender.getSubInterfaceAt(CHAT), replacement);
        await send(f, chat(group));
        if (group === 231) assert.equal(f.player.getInterfaceId(), 187);
        else assert.equal(f.sender.getChatboxGroupId(), -1);
      });
    }
  }
}

for (const abort of [true, false]) {
  test("Grand Exchange travel credit " + (abort ? "cancelled" : "on landing"), async t => {
    const f = actor(t);
    const events = t.mock.method(h.PM, "emitCustomEvent");
    const trips = () => events.mock.calls.filter(c => c.arguments[0] === "spirit-trees:travelled");
    await open(f);
    const from = f.player.getLocation().clone();
    await send(f, { ...menu(), childIndex: 3 });
    assert.equal(f.sender.getVarbit(20252), 4);
    const before = trips().length;
    if (abort) await send(f, { type: "interface_close" });
    h.ticks(f, 4);
    assert.equal(f.player.getLocation().equals(from), abort);
    assert.equal(trips().length, abort ? 0 : 1);
    if (!abort) {
      const event = trips()[0].arguments[1];
      assert.equal(event.tree, "Grand Exchange");
      assert.ok(event.from.equals(from));
      assert.equal(event.fromInstance, false);
    }
    assert.equal(before, 0);
  });
}

test("a redrawn greeting rejects the old reply and accepts a fresh one", async t => {
  const f = actor(t);
  await open(f, "Talk-to");
  const old = f.sender.getSubInterfaceAt(CHAT);
  await f.connection.dispatch([chat(231)]);
  f.player.getDialogueManager().refreshCurrent();
  const current = f.sender.getSubInterfaceAt(CHAT);
  assert.notEqual(old, current);
  h.tick(f);
  assert.equal(f.sender.getSubInterfaceAt(CHAT), current);
  await send(f, chat(231));
  assert.equal(f.player.getInterfaceId(), 187);
});

test("Talk-to survives Inventory and Music, and opens a usable list", async t => {
  const f = actor(t);
  await open(f, "Talk-to");
  for (const packet of [button(161, 62), button(239, 15)]) {
    await send(f, packet);
    h.tick(f);
    assert.equal(f.sender.getChatboxGroupId(), 231);
  }
  await send(f, chat(231));
  assert.equal(f.player.getInterfaceId(), 187);
  await send(f, menu());
  assert.ok(f.queue.isMovementBlocked());
});

for (const exit of ["move", "force", "hold", "cancel", "logout", "prompt", "bank", "death", "escape"]) {
  test(exit + " interrupts the reach before landing", async t => {
    const f = await start(t);
    const { player, sender, queue } = f;
    h.tick(f);
    if (exit === "move") player.moveTo(player.getLocation().clone());
    if (exit === "force") {
      player.setForceMovement(new h.core.ForceMovement(player.getLocation().clone(), new h.core.Location(1, 0, 0), 0, 30, 0, 0));
      player.setForceMovement(null);
    }
    if (exit === "hold") queue.setBlockMovement(true);
    if (exit === "cancel") h.core.TaskManager.cancelTasks(player);
    if (exit === "logout") player.requestLogout();
    if (exit === "prompt") {
      let answer;
      player.setEnteredAmountAction({ execute: n => { answer = n; } });
      sender.sendEnterAmountPrompt("How many?");
      await send(f, { type: "dialogue_amount", amount: 7 });
      assert.equal(answer, 7);
    }
    if (exit === "bank") sender.sendInterface(12);
    if (exit === "death") {
      const items = h.core.World.getItems();
      const before = new Set(items);
      const ownDrop = item => !before.has(item) && item.getOwner() === player.getUsername();
      t.after(() => {
        for (let i = items.length - 1; i >= 0; i--) {
          if (ownDrop(items[i])) items.splice(i, 1);
        }
        assert.equal(items.filter(ownDrop).length, 0);
      });
      player.getInventory().resetItems();
      player.setHitpoints(0);
      player.appendDeath();
      h.ticks(f, 10);
      assert.notEqual(player.getLocation().getX(), 2555);
      assert.notEqual(sender.getChatboxGroupId(), 193);
      assert.equal(sender.getVarbit(BUSY), 0);
      return;
    }
    if (exit === "escape") await send(f, { type: "interface_close" });
    h.ticks(f, 3);
    assert.equal(player.getLocation().getX(), START[0]);
    assert.equal(queue.isMovementBlocked(), exit === "hold");
    if (exit === "hold") queue.setBlockMovement(false);
    if (exit === "bank") assert.equal(player.getInterfaceId(), 12);
    assert.notEqual(sender.getChatboxGroupId(), 193);
    if (exit === "logout") h.core.World.process();
  });
}

test("later busy, camera, minimap and animation writes survive arrival and close", async t => {
  const f = await start(t);
  const { sender, player } = f;
  sender.sendVarbit(BUSY, 1);
  sender.sendVarbit(MINIMAP, 0);
  sender.sendCameraReset();
  const reach = player.getAnimationGeneration();
  player.performAnimation(new h.core.Animation(828));
  assert.ok(player.getAnimationGeneration() > reach, "even the same animation can have a new owner");
  const camera = sender.watchCamera();
  const counters = () => [sender.getBusyWrites(), sender.getMinimapStateWrites(), player.getAnimationGeneration()];
  const written = counters();
  h.ticks(f, 3);
  assert.equal(player.getLocation().getX(), 2555);
  await send(f, chat(193));
  assert.ok(camera());
  assert.deepEqual(counters(), written);
});

for (const kind of ["NORMAL", "TELE_TAB"]) {
  test(kind + " teleport takes over the movement hold and landing", async t => {
    const f = await start(t);
    const destination = new h.core.Location(3212, 3424, 0);
    h.core.TeleportHandler.teleport(f.player, destination, h.core.TeleportType[kind], false);
    h.tick(f);
    assert.ok(f.queue.isMovementBlocked());
    h.ticks(f, 10);
    assert.ok(f.player.getLocation().equals(destination));
    assert.equal(f.sender.getChatboxGroupId(), -1);
    assert.equal(f.queue.isMovementBlocked(), false);
  });
}

test("Farming supplies only the owner's checked tree and can withdraw it before landing", async t => {
  const f = actor(t), other = actor(t);
  const Data = require("../plugins/skills/farming/Data.Farming");
  const Patches = require("../plugins/skills/farming/Patches.Farming");
  const Model = require("../plugins/skills/farming/Model.Farming");
  const patch = Data.CACHE.patches.find(p => p.type === "SPIRIT_TREE" && Math.abs(p.x - 3060) <= 3);
  const farm = Patches.farmFor(f.player);
  const crop = Data.CROPS.get("SPIRIT_TREE");
  farm.patches[Data.patchKey(patch)] = { ...Model.emptyPatch(Date.now(), farm), crop: crop.key,
    status: "grown", stage: crop.stages, checked: true, lives: 1 };
  await open(f);
  await open(other);
  assert.ok(f.player.getAttribute("spirit-trees:menu").choices[6].to);
  assert.equal(other.player.getAttribute("spirit-trees:menu").choices[6].to, null);
  await send(f, { ...menu(), childIndex: 6 });
  assert.ok(f.queue.isMovementBlocked());
  delete farm.patches[Data.patchKey(patch)];
  h.ticks(f, 3);
  assert.equal(f.player.getLocation().getX(), START[0]);
  assert.equal(f.queue.isMovementBlocked(), false);
  assert.equal(other.player.getInterfaceId(), 187);
  await send(other, { ...menu(), childIndex: 14 });
  assert.equal(other.sender.getVarbit(BUSY), 0);
});

test("cancelled shutdown releases each phase, and travel works again", async t => {
  const f = actor(t);
  const saves = GameConstants.PLAYER_PERSISTENCE;
  t.mock.method(saves, "refusedAtShutdown", () => Promise.reject(new Error("test refusal")));
  const previous = console.error;
  console.error = (...args) => { if (!String(args[0]).startsWith("[shutdown] Persistence failed")) previous(...args); };
  try {
    for (const ticks of [-1, 0, 1, 2, 3]) {
      f.player.moveTo(new h.core.Location(...START));
      h.ticks(f, 2);
      await open(f);
      h.tick(f);
      if (ticks >= 0) await send(f, menu());
      h.ticks(f, ticks);
      await Server.gracefulShutdown("test");
      assert.equal(Server.isShuttingDown(), false);
      h.ticks(f, 4);
      assert.equal(f.queue.isMovementBlocked(), false);
      assert.equal(f.sender.getVarbit(BUSY), 0);
      assert.equal(f.sender.getChatboxGroupId(), -1);
      assert.equal(f.player.getLocation().getX(), ticks >= 2 ? 2555 : START[0]);
    }
    await start(t);
  } finally { console.error = previous; }
});
