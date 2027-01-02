"use strict";
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
if (process.platform === "win32") process.env.TSPS_WORLD_ADMIN_SOCKET = "\\\\.\\pipe\\spirit-trees-" + process.pid;
const { Server } = require("../dist/Server");
const { GameConstants } = require("../dist/game/GameConstants");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const { CustomInterfaceRegistry } = require("../dist/game/interfaces/CustomInterfaceRegistry");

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
  // Node's own warning as the save database loads is no error of the server's.
  assert.deepEqual(errors.filter(line => !/^\(node:\d+\) ExperimentalWarning: SQLite is an experimental feature/.test(line)), []);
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
      h.ticks(f, 3);
      assert.equal(f.sender.getSubInterfaceAt(CHAT), replacement);
      assert.equal(f.sender.getChatboxOwner(), owner);
      assert.equal(f.queue.isMovementBlocked(), false);
      assert.equal(f.player.getLocation().getX(), phase === "greeting" ? START[0] : 2555);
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
    if (abort) h.core.TaskManager.cancelTasks(f.player);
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

for (const exit of ["move", "force", "cancel", "logout", "death"]) {
  test(exit + " interrupts the reach before landing", async t => {
    const f = await start(t);
    const { player, sender, queue } = f;
    h.tick(f);
    if (exit === "move") player.moveTo(player.getLocation().clone());
    if (exit === "force") {
      player.setForceMovement(new h.core.ForceMovement(player.getLocation().clone(), new h.core.Location(1, 0, 0), 0, 30, 0, 0));
      player.setForceMovement(null);
    }
    if (exit === "cancel") h.core.TaskManager.cancelTasks(player);
    if (exit === "logout") player.requestLogout();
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
    h.ticks(f, 3);
    assert.equal(player.getLocation().getX(), START[0]);
    assert.equal(queue.isMovementBlocked(), false);
    assert.notEqual(sender.getChatboxGroupId(), 193);
    if (exit === "logout") h.core.World.process();
  });
}

for (const what of ["equipment stats", "equipment stats, closed again", "All Settings", "bank", "prompt", "escape"]) {
  test(what + " during the reach leaves the landing alone", async t => {
    const f = await start(t);
    const { player, sender, queue } = f;
    const press = hex => f.connection.dispatch(decodeClientPackets(Buffer.from(hex, "hex"))).then(() => f.connection.processTurnPackets());
    if (what.startsWith("equipment")) {
      await press("5b01830001ffffffff01");
      if (what.endsWith("again")) await press("37");
    }
    if (what === "All Settings") await send(f, settingsButton()[0]);
    if (what === "bank") sender.sendInterface(12);
    if (what === "escape") await press("37");
    if (what === "prompt") {
      let answer;
      player.setEnteredAmountAction({ execute: n => { answer = n; } });
      sender.sendEnterAmountPrompt("How many?");
      await send(f, { type: "dialogue_amount", amount: 7 });
      assert.equal(answer, 7);
    }
    const window = player.getInterfaceId();
    h.ticks(f, 3);
    assert.equal(player.getLocation().getX(), 2555);
    assert.equal(queue.isMovementBlocked(), false);
    assert.equal(player.getInterfaceId(), window, "their window is left as it was");
    sender.sendInterfaceRemoval();
    h.tick(f);
    assert.equal(sender.getVarbit(BUSY), 0);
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
  assert.equal(f.sender.getChatboxGroupId(), 231, "the tree says why");
  assert.match(f.player.getDialogueManager().getCurrent().getText(), /^You cannot travel to that land at this time\.$/);
  await send(f, chat(231));
  assert.equal(f.sender.getVarbit(BUSY), 0);
  assert.equal(other.player.getInterfaceId(), 187);
  await send(other, { ...menu(), childIndex: 14 });
  assert.equal(other.sender.getVarbit(BUSY), 0);
});

test("a server stop that is called off leaves the list and the trip as they were", async t => {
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
      if (ticks < 0) {
        assert.equal(f.player.getInterfaceId(), 187);
        await send(f, menu());
      }
      h.ticks(f, 4);
      assert.equal(f.player.getLocation().getX(), 2555, String(ticks));
      assert.equal(f.sender.getChatboxGroupId(), 193);
      await send(f, chat(193));
      h.ticks(f, 1);
      assert.equal(f.queue.isMovementBlocked(), false);
      assert.equal(f.sender.getVarbit(BUSY), 0);
      assert.equal(f.sender.getChatboxGroupId(), -1);
    }
    await start(t);
  } finally { console.error = previous; }
});

test("a level gained during the greeting, the list or the reach waits until the trip is over", async t => {
  const gain = player => {
    const skills = player.getSkillManager(), skill = h.core.Skill.FIREMAKING;
    skills.addExperience(skill, h.core.SkillManager.getExperienceForLevel(skills.getMaxLevel(skill) + 1) - skills.getExperience(skill));
  };
  for (const when of ["greeting", "list", "reach"]) {
    const f = actor(t), { player, sender } = f;
    await open(f, "Talk-to");
    if (when === "greeting") gain(player);
    h.ticks(f, 2);
    await send(f, chat(231));
    if (when === "list") gain(player);
    h.ticks(f, 3);
    assert.equal(player.getInterfaceId(), 187, when);
    await send(f, menu());
    if (when === "reach") gain(player);
    h.ticks(f, 3);
    assert.equal(player.getLocation().getX(), 2555, when);
    assert.equal(sender.getChatboxGroupId(), 193, when);
    await send(f, chat(193));
    h.ticks(f, 2);
    assert.equal(sender.getChatboxGroupId(), 233, when);
  }
});

// Native frames, as the client sends them: a button with no slot, and a pause button.
const frame = (opcode, widgetId, ...shorts) => {
  const bytes = Buffer.alloc(5 + shorts.length * 2, 0xff);
  bytes[0] = opcode;
  bytes.writeInt32BE(widgetId, 1);
  return decodeClientPackets(bytes);
};
const settingsButton = () => frame(23, (116 << 16) | 32, 0xffff, 0xffff);

/** Ticks in which the player also walks. */
const walkTicks = (f, count) => { for (let i = 0; i < count; i++) h.worldTick(f); };

/** Puts the player where a walk to the tree starts, placed as after an update. */
const farOff = player => {
  player.moveTo(new h.core.Location(2538, 3172, 0));
  player.needsPlacement = false;
  player.setRunning(false);
};

/** Clicks the tree's option from a few tiles off and has `open` run on the way. */
async function walkUp(f, option, open) {
  farOff(f.player);
  const clickType = h.core.ObjectDefinition.forPlayer(1293, f.player).getInteractions().indexOf(option) + 1;
  await f.connection.dispatch([{ type: "object_option", id: 1293, x: 2543, y: 3168, clickType }]);
  walkTicks(f, 2);
  assert.ok(f.queue.size() > 0, "still on the way");
  await open();
}

for (const [name, group] of [["All Settings", 134], ["a panel that allows play", 64123], ["a bank", 12]]) {
  const plays = group !== 12;
  test(name + " opened on the walk " + (plays ? "leaves" : "refuses") + " Talk-to and Last-destination", async t => {
    if (group === 64123) {
      CustomInterfaceRegistry.register({ groupId: group, widgets: [], lifecycle: { persistOnWorldInteraction: true, blocksGameplay: false } });
      t.after(() => CustomInterfaceRegistry.unregister?.(group));
    }
    const f = actor(t);
    const open = async () => {
      if (group === 134) {
        await f.connection.dispatch(settingsButton());
        f.connection.processTurnPackets();
      } else f.sender.sendInterface(group);
      assert.equal(f.player.getInterfaceId(), group);
    };
    await walkUp(f, "Talk-to", open);
    walkTicks(f, 14);
    assert.equal(f.sender.getChatboxGroupId(), plays ? 231 : -1);
    if (plays) {
      await send(f, chat(231));
      assert.equal(f.player.getInterfaceId(), 187, "Continue opens the list");
      await send(f, { ...menu(), childIndex: 14 });
    }
    f.sender.sendInterfaceRemoval();
    f.player.setAttribute("spirit-trees:last-destination", "Battlefield of Khazard");
    await walkUp(f, "Last-destination", open);
    walkTicks(f, 16);
    assert.equal(f.player.getLocation().getX() === 2555, plays);
    assert.equal(f.queue.isMovementBlocked(), false);
  });
}

const press = async (f, ...frames) => {
  await f.connection.dispatch(frames.flatMap(hex => decodeClientPackets(Buffer.from(hex, "hex"))));
  f.connection.processTurnPackets();
};
const WINDOWS = [["All Settings", "1700740020ffffffff", 134], ["equipment stats", "5b01830001ffffffff01", 84],
  ["items kept on death", "5b01830005ffffffff01", 4], ["XP drops setup", "1900a00006ffffffff", 137]];
/** A box of the tree's that waits for Continue, and how to bring it up. */
const BOXES = [
  ["greeting", 231, f => open(f, "Talk-to")],
  ["first Last-destination line", 231, f => open(f, "Last-destination")],
  ["arrival box", 193, async f => { await open(f); await send(f, menu()); h.ticks(f, 3); }],
];
for (const [name, hex, window] of WINDOWS) {
  for (const [box, group, show] of BOXES) {
    test(name + " beside the " + box + " leaves it up and its Continue working", async t => {
      const f = actor(t);
      await show(f);
      const mount = f.sender.getSubInterfaceAt(CHAT);
      assert.equal(mount.groupId, group);
      await press(f, hex);
      h.ticks(f, 2);
      assert.equal(f.player.getInterfaceId(), window);
      assert.equal(f.sender.getSubInterfaceAt(CHAT), mount);
      await send(f, chat(group));
      assert.equal(f.sender.getSubInterfaceAt(CHAT), undefined);
      if (group === 193) return;
      h.ticks(f, 2);
      assert.equal(f.player.getInterfaceId(), 187, "the list opens and stays");
      await send(f, menu());
      h.ticks(f, 3);
      assert.equal(f.player.getLocation().getX(), 2555);
    });

    test("closing " + name + " takes the " + box + " with it and a late Continue does nothing", async t => {
      const f = actor(t);
      await show(f);
      const x = f.player.getLocation().getX();
      await press(f, hex);
      h.tick(f);
      await f.connection.dispatch([...decodeClientPackets(Buffer.from("37", "hex")), chat(group)]);
      f.connection.processTurnPackets();
      h.ticks(f, 3);
      assert.equal(f.sender.getChatboxGroupId(), -1);
      assert.equal(f.player.getInterfaceId(), -1);
      assert.equal(f.player.getLocation().getX(), x);
      assert.equal(f.sender.getVarbit(BUSY), 0);
      assert.equal(f.queue.isMovementBlocked(), false);
    });
  }

  test(name + " open before the click leaves Talk-to working", async t => {
    const f = actor(t);
    await press(f, hex);
    await open(f, "Talk-to");
    await send(f, chat(231));
    h.ticks(f, 2);
    assert.equal(f.player.getInterfaceId(), 187);
  });
}

test("a Continue queued for the greeting cannot act on a box that replaced it beside All Settings", async t => {
  const f = actor(t), owner = {};
  await open(f, "Talk-to");
  await press(f, WINDOWS[0][1]);
  await f.connection.dispatch([chat(231)]);
  f.sender.withChatboxOwner(owner, () => f.sender.sendChatboxInterface(231));
  const replacement = f.sender.getSubInterfaceAt(CHAT);
  h.ticks(f, 3);
  assert.equal(f.sender.getSubInterfaceAt(CHAT), replacement);
  assert.equal(f.sender.getChatboxOwner(), owner);
  assert.equal(f.player.getInterfaceId(), 134);
});

test("a bank or a prompt beside the greeting leaves it up, and a level-up box ends it", async t => {
  for (const what of ["bank", "prompt", "level-up"]) {
    const f = actor(t), { player, sender } = f;
    await open(f, "Talk-to");
    if (what === "bank") player.getBank(0).open();
    if (what === "level-up") sender.sendChatboxInterface(233);
    if (what === "prompt") {
      let answer;
      player.setEnteredAmountAction({ execute: n => { answer = n; } });
      sender.sendEnterAmountPrompt("How many?");
      h.tick(f);
      await send(f, { type: "dialogue_amount", amount: 7 });
      assert.equal(answer, 7);
    }
    h.ticks(f, 2);
    assert.equal(sender.getChatboxGroupId(), what === "level-up" ? 233 : 231, what);
    assert.equal(h.shown(f) === null, what === "level-up");
    if (what === "level-up") continue;
    await send(f, chat(231));
    h.ticks(f, 2);
    assert.equal(player.getInterfaceId(), 187, what);
  }
});

test("a level-up box or a prompt beside the list leaves it up, and another window in its place ends it", async t => {
  for (const what of ["level-up", "prompt", "settings"]) {
    const f = actor(t);
    await open(f);
    if (what === "level-up") f.sender.sendChatboxInterface(233);
    if (what === "prompt") f.player.setEnteredAmountAction({ execute() {} }), f.sender.sendEnterAmountPrompt("How many?");
    if (what === "settings") await press(f, WINDOWS[0][1]);
    h.ticks(f, 2);
    await send(f, menu());
    h.ticks(f, 3);
    assert.equal(f.player.getLocation().getX(), what === "settings" ? START[0] : 2555, what);
  }
});

test("the fairy mushroom's list stays up through a walk already under way", async t => {
  const f = actor(t), { player } = f, mushroom = h.core.ItemIdentifiers.FAIRY_MUSHROOM;
  const emit = h.PM.emitCustomEvent;
  t.mock.method(h.PM, "emitCustomEvent", function (name, event) {
    const result = emit.call(this, name, event);
    if (name === "gridmaster:relics" && event.player === player) event.keys = ["fairys-flight"];
    return result;
  });
  player.getInventory().add(new h.core.Item(mushroom, 1), false);
  farOff(player);
  await send(f, { type: "move", worldX: 2542, worldY: 3171, modifierFlags: 0, run: false });
  h.worldTick(f);
  const slot = player.getInventory().getSlotForItemId(mushroom);
  await send(f, { type: "inventory_action", itemId: mushroom, slot, widgetId: 149 << 16, option: "Teleport", optionIndex: 2 });
  const options = h.MultiChatboxPrompt.getPending(player).options;
  await send(f, { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: options.indexOf("Spirit trees.") + 1 });
  assert.equal(player.getInterfaceId(), 187);
  const from = player.getLocation().clone();
  walkTicks(f, 3);
  assert.equal(player.getLocation().equals(from), false, "the walk goes on");
  assert.equal(player.getInterfaceId(), 187, "and the list stays");
  await send(f, menu());
  walkTicks(f, 5);
  assert.equal(player.getLocation().getX(), 2555);
  assert.equal(f.sender.getVarbit(BUSY), 0);
});

/** Counts chatdefault_restoreinput (2158), which gives the chatbox back what a numbered list (217) took, from the last list on. */
function chatInput(t, f) {
  let sent = 0;
  for (const name of ["sendInterfaceScript", "sendClientScript"]) {
    const original = f.sender[name];
    t.mock.method(f.sender, name, function (id, ...args) {
      if (id === 217) sent = 0;
      if (id === 2158) sent++;
      return original.call(this, id, ...args);
    });
  }
  return () => sent;
}

async function use(f, itemId, option, optionIndex) {
  const slot = f.player.getInventory().getSlotForItemId(itemId);
  assert.ok(slot >= 0);
  await send(f, { type: "inventory_action", itemId, slot, widgetId: 149 << 16, option, optionIndex });
}
/** Lists that open 187 and leave the chat input to this plugin: how each opens, and what a pick of its first row does. */
const LISTS = {
  "the monkey's Transform": {
    async open(f) {
      const id = h.core.CacheDefinitions.getObjId("mm2_monkey");
      f.player.setAttribute("agility.laps", { "ape-atoll": 100 });
      f.player.getInventory().add(new h.core.Item(id, 1), false);
      await use(f, id, "Transform", 3);
    },
    picked: f => f.player.getInventory().getAmount(h.core.CacheDefinitions.getObjId("mm2_monkey_karamja")) === 1,
  },
  "the Ring of 3rd Age": {
    async open(f) {
      const id = h.core.ItemIdentifiers.RING_OF_3RD_AGE;
      f.player.getInventory().add(new h.core.Item(id, 1), false);
      await use(f, id, "Wear", 2);
    },
    picked: f => f.player.getNpcTransformationId() >= 0,
  },
};
for (const [name, list] of Object.entries(LISTS)) {
  for (const end of ["closed", "picked from", "replaced by equipment stats", "replaced by a bank"]) {
    test(name + " " + end + " gives the chat input back once", async t => {
      const f = actor(t), restored = chatInput(t, f);
      await list.open(f);
      assert.equal(f.player.getInterfaceId(), 187);
      assert.equal(restored(), 0);
      if (end === "closed") await press(f, "37");
      if (end === "picked from") await send(f, { ...menu(), childIndex: 0 });
      if (end.endsWith("stats")) await press(f, WINDOWS[1][1]);
      if (end.endsWith("bank")) f.player.getBank(0).open();
      assert.equal(f.player.getInterfaceId(), end.endsWith("stats") ? WINDOWS[1][2] : end.endsWith("bank") ? 12 : -1);
      assert.equal(restored(), 1);
      assert.equal(list.picked(f), end === "picked from");
      h.ticks(f, 3);
      f.sender.sendInterfaceRemoval();
      assert.equal(restored(), 1);
    });
  }
}

for (const end of ["closed", "picked from", "replaced by a bank"]) {
  for (const wait of [0, 2]) {
    test("another 187 list in place of the tree's, " + end + " after " + wait + " ticks, gives the chat input back once", async t => {
      const f = actor(t), list = LISTS["the monkey's Transform"];
      await open(f);
      h.tick(f);
      const tree = f.sender.getSubInterfaceAt(MAIN), restored = chatInput(t, f);
      await list.open(f);
      assert.equal(f.player.getInterfaceId(), 187);
      assert.notEqual(f.sender.getSubInterfaceAt(MAIN), tree);
      h.ticks(f, wait);
      assert.equal(restored(), 0, "the new list keeps its keys");
      assert.equal(f.sender.getVarbit(BUSY), 0);
      if (end === "closed") await press(f, "37");
      if (end === "picked from") await send(f, { ...menu(), childIndex: 0 });
      if (end.endsWith("bank")) f.player.getBank(0).open();
      h.ticks(f, 3);
      assert.equal(restored(), 1);
      assert.equal(list.picked(f), end === "picked from");
      assert.equal(f.player.getLocation().getX(), START[0]);
    });
  }
}

// Backpack option 2 of slot 1: both items hold the player for a few ticks (Swing one, Read nine).
const HOLDS = { "a bullroarer swung": [716, "1900950000000102cc"], "a dossier read": [9589, "19009500000001" + "2575"] };
for (const [what, [item, bytes]] of Object.entries(HOLDS)) for (const when of ["list", "pick", "reach", "same turn"]) {
  if (item === 9589 && when === "list") continue; // Its own end closes every window, the list too, as on main.
  test(`${what} at the ${when} doesn't call the trip off`, async t => {
    const f = actor(t);
    f.player.getInventory().setItem(1, new h.core.Item(item, 1));
    const use = decodeClientPackets(Buffer.from(bytes, "hex"));
    await open(f);
    h.tick(f);
    if (when === "list") {
      await send(f, use[0]);
      assert.ok(f.queue.isMovementBlocked(), "held by the item");
      h.ticks(f, 12);
      assert.equal(f.player.getInterfaceId(), 187, "the list stays up");
    }
    if (when === "same turn") {
      await f.connection.dispatch([menu(), ...use]);
      f.connection.processTurnPackets();
    } else await send(f, menu());
    assert.ok(f.queue.isMovementBlocked());
    if (when === "reach") h.tick(f);
    if (when === "pick" || when === "reach") await send(f, use[0]);
    h.ticks(f, 3);
    assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [2555, 3259]);
    h.ticks(f, 12);
    assert.equal(f.queue.isMovementBlocked(), false, "free to walk");
    f.sender.sendInterfaceRemoval();
    h.tick(f);
    assert.equal(f.sender.getVarbit(BUSY), 0);
  });
}
