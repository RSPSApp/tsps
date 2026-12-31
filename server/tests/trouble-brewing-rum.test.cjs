// Production cache, item packets, Sailing warnings, teleport tasks and save snapshots.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const WorldDefinition = require("../dist/game/definition/WorldDefinition");
const Common = require("../plugins/minigames/troublebrewing/Common.TroubleBrewing");
const Game = require("../plugins/minigames/troublebrewing/Game.TroubleBrewing");
const RED = 8940, BLUE = 8941, CHAT = (162 << 16) | 568;
let core, next = 6200;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3200, 3200);
  core.RegionManager.loadMapFiles(3816, 3024);
  core.RegionManager.loadMapFiles(3812, 2948);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, { quest = true, boat = false, pvp = false } = {}) {
  const wire = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(wire));
  const c = new ClientConnection(wire);
  c.player = p;
  p.setUsername("rumtest" + next);
  p.setIndex(next++);
  p.setRegistered(true);
  p.setLocation(new core.Location(3200, 3200, 0));
  p.needsPlacement = false;
  const inv = p.getInventory(), sender = p.getPacketSender();
  const messages = [], lines = [], animations = [];
  const perform = p.performAnimation.bind(p);
  t.mock.method(p, "performAnimation", a => { animations.push(a.getId()); return perform(a); });
  t.mock.method(sender, "sendMessage", message => { messages.push(message); return sender; });
  t.mock.method(p, "forceChat", line => lines.push(line));
  t.mock.method(Common.api, "emitCustomEvent", (name, e) => {
    if (name === "quest:is-complete" && e.key === "cabin_fever") e.complete = quest;
    else PM.emitCustomEvent(name, e);
  });
  if (boat) t.mock.method(core.Sailing, "instanceAboard", () => ({ containsDeckTile: () => true }));
  if (pvp) t.mock.method(WorldDefinition, "hasGlobalWorldTag", tag => tag === "pvp");
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  async function drink(id = RED) {
    inv.add(new core.Item(id, 1));
    const optionIndex = core.CacheDefinitions.getItem(id).inventoryActions.indexOf("Drink") + 1;
    assert.ok(optionIndex > 0);
    await c.dispatch([{ type: "inventory_action", widgetId: 149 << 16, itemId: id,
      slot: inv.getSlotForItemId(id), option: "Drink", optionIndex }]);
    c.processTurnPackets();
  }
  const choose = slot => core.MultiChatboxPrompt.handleInterfaceActionClick({
    player: p, buttonId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, slot,
  });
  const mount = () => sender.getSubInterfaceAt(CHAT);
  return { c, p, inv, sender, messages, lines, animations, drink, choose, mount };
}

function ticks(n = 8) {
  for (let i = 0; i < n; i++) core.TaskManager.process();
}

for (const [id, sequence, line] of [[RED, 4329, "Oh gods! It tastes like burning!"],
  [BLUE, 4330, "My Liver! My Liver is melting!"]]) {
  test(`Drink ${id} consumes one bottle and lands outside the lobby`, async t => {
    const f = actor(t);
    f.inv.add(new core.Item(id, 1));
    await f.drink(id);
    assert.equal(f.inv.getAmount(id), 1);
    assert.ok(f.animations.includes(sequence));
    ticks();
    assert.deepEqual(f.lines, [line]);
    assert.equal(Common.key(f.p.getLocation()), "3816,3024,0");
    assert.equal(f.p.isTeleportingReturn(), false);
  });
}

test("Cabin Fever gates Drink independently of Cooking", async t => {
  const f = actor(t, { quest: false });
  await f.drink();
  assert.ok(f.messages.includes("You need to complete the Cabin Fever quest before you can drink the rum."));
  assert.equal(f.inv.getAmount(RED), 1);
});

test("the lobby, waiting rooms and upper floor refuse rum", async t => {
  const f = actor(t);
  for (const tile of [Common.LOBBY_RETURN, Common.WAITING.blue.spawn, [3816, 2948, 2]]) {
    f.p.setLocation(Common.toLocation(tile));
    await f.drink(BLUE);
    assert.equal(f.messages.pop(), "It hardly seems worth drinking the 'rum' here.");
  }
  assert.equal(f.inv.getAmount(BLUE), 3);
});

test("Wilderness level 21 refuses before the bottle goes", async t => {
  const f = actor(t);
  f.p.setLocation(new core.Location(3200, 3680, 0));
  t.mock.method(f.p, "getWildernessLevel", () => 21);
  await f.drink();
  assert.ok(f.messages.some(m => m.includes("level 20")));
  assert.equal(f.inv.getAmount(RED), 1);
});

test("a PvP warning can be declined without paying", async t => {
  const f = actor(t, { pvp: true });
  await f.drink();
  assert.match(core.MultiChatboxPrompt.getPending(f.p)?.title ?? "", /PvP/);
  assert.ok(f.choose(2));
  assert.equal(f.inv.getAmount(RED), 1);
  assert.equal(f.p.isTeleportingReturn(), false);
});

test("a PvP yes still asks about the boat and spends only on the final yes", async t => {
  const f = actor(t, { pvp: true, boat: true });
  await f.drink();
  assert.ok(f.choose(1));
  assert.equal(f.mount()?.groupId, 229);
  f.p.getDialogueManager().advance();
  assert.equal(f.inv.getAmount(RED), 1);
  assert.ok(f.choose(1));
  assert.equal(f.inv.getAmount(RED), 0);
  ticks();
  assert.equal(Common.key(f.p.getLocation()), "3816,3024,0");
});

const boatContinue = (229 << 16) | 4;
const boatClicks = [];
for (const slot of [-1, null]) {
  for (const packed of [true, false]) {
    boatClicks.push([`Continue ${packed ? "packed" : "split only"} slot ${slot}`,
      { groupId: 229, childId: 4, slot, ...(packed ? { widgetId: boatContinue } : {}) }, true]);
  }
}
boatClicks.push(
  ["packed child 8", { groupId: 229, childId: 4, widgetId: (229 << 16) | 8 }],
  ["split child 8", { groupId: 229, childId: 8, widgetId: boatContinue }],
  ["packed group 217", { groupId: 229, childId: 4, widgetId: (217 << 16) | 4 }],
  ["split group 217", { groupId: 217, childId: 4, widgetId: boatContinue }],
  ["Music tab", { groupId: 239, childId: 15, widgetId: (239 << 16) | 15 }],
  ["Inventory tab", { groupId: 161, childId: 62, widgetId: (161 << 16) | 62 }],
);

for (const [name, click, valid] of boatClicks) {
  for (const bank of [false, true]) {
    test(`boat widget ${name} ${bank ? "before a later bank" : "on a fresh statement"}`, async t => {
      const f = actor(t, { boat: true });
      await f.drink();
      const statement = f.mount();
      assert.equal(statement?.groupId, 229);
      await f.c.dispatch([{ type: "widget_action", buttonNum: 1, slot: -1, ...click }]);
      if (bank) f.sender.sendInterface(12);
      f.c.processTurnPackets();
      if (bank) assert.equal(f.p.getInterfaceId(), 12);
      if (!valid) assert.equal(f.mount(), statement);
      else if (bank) assert.ok(!f.mount());
      else assert.equal(f.mount()?.groupId, 219);
      assert.equal(f.inv.getAmount(RED), 1);
    });
  }
}

function redraw(f) {
  f.sender.forgetClosedSubInterfaces();
  f.p.getDialogueManager().refreshCurrent();
  PM.emitCustomEvent("gameframe:ready", { player: f.p });
}

test("Play redraw protects both statement mounts and leaves native options alone", async t => {
  const f = actor(t, { boat: true });
  await f.drink();
  const first = f.mount();
  assert.equal(first?.groupId, 229);
  redraw(f);
  const second = f.mount();
  assert.notEqual(first, second);
  function input(clickedMount, type, groupId, widget = groupId) {
    const event = { player: f.p, clickedMount, handled: false, packet: { type, groupId, widgetId: widget << 16 } };
    PM.emitCustomEvent("player:input", event);
    return event.handled;
  }
  for (const type of ["dialogue_continue", "widget_action"]) {
    assert.equal(input(first, type, 229), true);
    assert.equal(input(first, type, 219), false);
  }
  assert.equal(input(second, "widget_action", 229, 220), true);
  f.p.getDialogueManager().advance();
  assert.ok(f.choose(3));
  f.sender.sendChatboxInterface(229);
  assert.equal(input(second, "dialogue_continue", 229), true);
  assert.equal(f.inv.getAmount(RED), 1);
});

for (const interruption of ["same-id replacement", "closed window before Play", "leaving world", "movement block"]) {
  test(`boat warning cannot spend after ${interruption}`, async t => {
    const f = actor(t, { boat: true });
    await f.drink();
    assert.equal(f.mount()?.groupId, 229);
    if (interruption === "same-id replacement") f.inv.setItem(0, new core.Item(RED, 1));
    if (interruption === "closed window before Play") {
      const target = (161 << 16) | 42;
      f.sender.sendSubInterface(target, 12, 0);
      f.sender.closeSubInterface(target);
      redraw(f);
    }
    if (interruption === "leaving world") t.mock.method(f.p, "isLeavingWorld", () => true);
    if (interruption === "movement block") {
      f.p.getMovementQueue().setBlockMovement(true);
      f.p.getMovementQueue().setBlockMovement(false);
    }
    f.p.getDialogueManager().advance();
    f.choose(1);
    assert.equal(f.inv.getAmount(RED), 1);
    assert.equal(f.p.isTeleportingReturn(), false);
  });
}

test("a boat yes rechecks the selected slot after the statement", async t => {
  const f = actor(t, { boat: true });
  await f.drink();
  f.p.getDialogueManager().advance();
  assert.ok(core.MultiChatboxPrompt.getPending(f.p));
  f.inv.add(new core.Item(RED, 1));
  f.inv.swap(0, 1);
  assert.ok(f.choose(1));
  assert.equal(f.inv.getAmount(RED), 2);
  assert.equal(f.p.isTeleportingReturn(), false);
});

test("a committed drink finishes on logout", async t => {
  const f = actor(t);
  await f.drink(BLUE);
  assert.equal(f.inv.getAmount(BLUE), 0);
  PM.emitPlayerLogout({ player: f.p, username: f.p.getUsername() });
  core.TaskManager.cancelTasks(f.p);
  assert.equal(Common.key(f.p.getLocation()), "3816,3024,0");
});

test("the warning watcher leaves a replacement chatbox alone", async t => {
  const f = actor(t, { boat: true });
  await f.drink();
  assert.equal(f.mount()?.groupId, 229);
  f.sender.sendChatboxInterface(229);
  const other = f.mount();
  ticks(2);
  assert.equal(f.mount(), other);
  assert.equal(f.inv.getAmount(RED), 1);
});

test("saving mid-drink records the arrival without moving the live player twice", async t => {
  const f = actor(t);
  await f.drink();
  PM.emitServerShutdown({ timestamp: Date.now() });
  for (let i = 0; i < 2; i++) {
    assert.equal(Common.key(PlayerSave.fromPlayer(f.p).getPosition()), "3816,3024,0");
    assert.equal(Common.key(f.p.getLocation()), "3200,3200,0");
  }
  ticks();
  assert.equal(f.lines.length, 1);
  assert.equal(Common.key(f.p.getLocation()), "3816,3024,0");
});

test("recovery and round cleanup spare purchased rum but remove game ingredients", t => {
  const f = actor(t);
  for (const clear of [Game.clearOwnItems, Game.clearItems]) {
    for (const id of [RED, BLUE, Game.items().bark]) f.inv.add(new core.Item(id, 1));
    clear(f.p);
    assert.equal(f.inv.getAmount(RED), f.inv.getAmount(BLUE));
    assert.ok(f.inv.getAmount(RED) > 0);
    assert.equal(f.inv.getAmount(Game.items().bark), 0);
  }
});

test("only the actual belt bottle refuses Telekinetic Grab", t => {
  const f = actor(t);
  const game = Game.startNew({ blue: [f.p] });
  const dropped = core.ItemOnGroundManager.registerLocation(f.p, new core.Item(RED, 1), new core.Location(3812, 2949, 0));
  t.after(() => {
    if (dropped) core.ItemOnGroundManager.deregister(dropped);
    game.finish();
    core.ItemOnGroundManager.process();
  });
  game.completeBrew("blue");
  const bottle = game.stateOf("blue").bottle;
  assert.ok(bottle);
  assert.ok(dropped);
  for (const groundItem of [bottle, dropped]) {
    const request = { player: f.p, groundItem, allow: true };
    PM.emitCustomEvent("magic:can-telekinetic-grab", request);
    assert.equal(request.allow, groundItem !== bottle);
  }
});
