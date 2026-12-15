// Run after `yarn build`: node --test tests/price-checker-full-inventory.test.cjs
//
// Chopping goes on while the price checker is open, and logs can fill the slot an item left. Closing
// the checker must not strand that item. Native fixture: every step is a packet dispatched through
// ClientConnection and handled by real World.process ticks. It shows the server's behaviour for these
// packets in this order, not that a client sends them.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { World } = require("../dist/game/World");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
const { MAX_STACK_AMOUNT } = require("../dist/game/model/container/StackType");

const HOME = [3222, 3218];
const TREE_TILE = [3223, 3218];
const OAK_TREE = 10820;
const OPEN_PRICE_CHECKER = (387 << 16) | 3;
const PRICE_CHECKER_INTERFACE = 464;
const PRICE_CHECKER_INVENTORY = 238 << 16;
const LOGS_WANTED = 2;

let core;
let I;
let PlayerSave;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  ({ PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave"));
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...HOME);
});

function actor(t, username) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const session = new PlayerSession(channel);
  const p = new Player(session, new core.Location(HOME[0], HOME[1], 0));
  p.setUsername(username);
  p.setNeedsPlacement(false);
  session.setPlayer(p);
  t.mock.method(p, "onAdd", () => {});
  t.mock.method(p, "onRemove", () => {});
  p.setAttribute("bot-skip-persistence", true);
  for (const name of ["ATTACK", "WOODCUTTING"]) {
    p.getSkillManager().setMaxLevels(core.Skill[name], 99, false).setCurrentLevels(core.Skill[name], 99, false);
  }
  const c = new ClientConnection(channel);
  c.player = p;
  session.setTurnPacketProcessor(() => c.processTurnPackets());
  assert.ok(World.getPlayers().add(p), "the player is in the world");
  t.after(() => World.getPlayers().remove(p));
  World.refreshActiveRegions();
  return { p, c, inv: p.getInventory() };
}

/** A real oak beside the player, and rolls that land a log, with no nest and no pet. */
function oak(t) {
  const tree = new core.GameObject(OAK_TREE, new core.Location(...TREE_TILE, 0), 10, 0, null);
  core.ObjectManager.register(tree, true);
  t.after(() => core.ObjectManager.deregister(tree, true));
  t.mock.method(Math, "random", () => (new Error().stack.includes("maybeDropBirdNest") ? 0.99 : 0.3));
  return tree;
}

function kit(f, freeSlots) {
  f.inv.setItem(0, new core.Item(I.ARMADYL_GODSWORD, 1));
  f.inv.setItem(1, new core.Item(I.DRAGON_AXE, 1));
  while (f.inv.getFreeSlots() > freeSlots) f.inv.add(new core.Item(I.RAKE, 1), false);
  f.inv.refreshItems();
  assert.equal(f.inv.getFreeSlots(), freeSlots);
}

async function send(f, packet) {
  await f.c.dispatch([packet]);
  World.process();
}

const widget = (uid, extra = {}) => ({ type: "widget_action", widgetId: uid, groupId: uid >>> 16, childId: uid & 0xffff, buttonNum: 1, ...extra });

/** Chop, open the checker from the Worn tab's button, Add the godsword, and wait for the logs. */
async function chopThenCheck(f) {
  await send(f, { type: "object_option", id: OAK_TREE, x: TREE_TILE[0], y: TREE_TILE[1], action: "Chop down" });
  await send(f, widget(OPEN_PRICE_CHECKER));
  assert.equal(f.p.getInterfaceId(), PRICE_CHECKER_INTERFACE, "the price checker opened");
  await send(f, widget(PRICE_CHECKER_INVENTORY, { slot: 0, itemId: I.ARMADYL_GODSWORD }));
  assert.equal(f.inv.getAmount(I.ARMADYL_GODSWORD), 0, "the godsword went into the checker");
  for (let i = 0; i < 60 && f.inv.getAmount(I.OAK_LOGS) < LOGS_WANTED; i++) World.process();
  assert.equal(f.inv.getAmount(I.OAK_LOGS), LOGS_WANTED, "chopping went on with the checker open");
  assert.equal(f.p.getInterfaceId(), PRICE_CHECKER_INTERFACE, "the checker is still open");
}

function floor(f, id) {
  const found = ItemOnGroundManager.getGroundItem(f.p.getUsername(), id, f.p.getLocation(), f.p.getPrivateArea?.());
  return found ? found.getItem().getAmount() : 0;
}

function reloaded(t, f, username) {
  f.p.onLogout();
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const g = new Player(new PlayerSession(channel), new core.Location(HOME[0], HOME[1], 0));
  g.setUsername(username);
  PlayerSave.fromPlayer(f.p).applyToPlayer(g);
  return g;
}

test("price checker sends a fixed unit price and a linear total for noted Spice", async (t) => {
  const f = actor(t, "checkerspice");
  const spice = new core.Item(I.SPICE_2, 390);
  t.mock.method(spice.getDefinition(), "getGrandExchangeValue", () => 39);
  f.inv.setItem(0, spice);

  const sender = f.p.getPacketSender();
  let unitPrices;
  let displayedTotal;
  const sendInterfaceScript = sender.sendInterfaceScript.bind(sender);
  const sendString = sender.sendString.bind(sender);
  t.mock.method(sender, "sendInterfaceScript", (script, args) => {
    if (script === 785) unitPrices = args;
    return sendInterfaceScript(script, args);
  });
  t.mock.method(sender, "sendString", (value, uid) => {
    if (uid === ((PRICE_CHECKER_INTERFACE << 16) | 12)) displayedTotal = value;
    return sendString(value, uid);
  });

  await send(f, widget(OPEN_PRICE_CHECKER));
  await send(f, widget(PRICE_CHECKER_INVENTORY, { slot: 0, itemId: I.SPICE_2, buttonNum: 2 }));
  assert.equal(f.inv.getAmount(I.SPICE_2), 385);
  assert.equal(unitPrices[0], 39n);
  assert.equal(unitPrices[1], 0n);
  assert.match(displayedTotal, />195<\/col>$/);

  await send(f, widget(PRICE_CHECKER_INVENTORY, { slot: 0, itemId: I.SPICE_2, buttonNum: 4 }));
  assert.equal(f.inv.getAmount(I.SPICE_2), 0);
  assert.equal(unitPrices[0], 39n);
  assert.match(displayedTotal, />15,210<\/col>$/);
});

test("logs filling the inventory while the price checker is open don't strand the item in it", async (t) => {
  oak(t);

  const control = actor(t, "checkercontrol");
  kit(control, 3);
  await chopThenCheck(control);
  assert.ok(control.inv.getFreeSlots() > 0, "control: room is left");
  await send(control, { type: "interface_close" });
  assert.equal(control.inv.getAmount(I.ARMADYL_GODSWORD), 1, "control: closing returns the godsword");
  const controlSave = reloaded(t, control, "checkercontrol2");
  assert.equal(controlSave.getInventory().getAmount(I.ARMADYL_GODSWORD), 1, "control: it is in the save");

  const f = actor(t, "checkerfull");
  kit(f, 1);
  await chopThenCheck(f);
  assert.equal(f.inv.getFreeSlots(), 0, "the logs took the slot the godsword left");
  await send(f, { type: "interface_close" });
  const held = f.inv.getAmount(I.ARMADYL_GODSWORD);
  const onFloor = floor(f, I.ARMADYL_GODSWORD);
  const inChecker = f.p.__priceCheckerContainer?.getAmount?.(I.ARMADYL_GODSWORD) ?? 0;
  t.diagnostic(`after close: held=${held} floor=${onFloor} checker=${inChecker}`);
  const saved = reloaded(t, f, "checkerfull2").getInventory().getAmount(I.ARMADYL_GODSWORD);
  t.diagnostic(`after logout and reload: saved=${saved} floor=${floor(f, I.ARMADYL_GODSWORD)}`);
  assert.equal(held + onFloor, 1, "closing leaves the godsword held or on the floor");
  assert.equal(saved + floor(f, I.ARMADYL_GODSWORD), 1, "after a logout it is in the save or still on the floor");
});

test("closing returns what fits and puts the rest on the floor, and says so", async (t) => {
  const start = async (f, items) => {
    t.mock.method(f.p.getPacketSender(), "sendMessage", (message) => {
      (f.messages ??= []).push(message);
      return f.p.getPacketSender();
    });
    items.forEach((item, slot) => f.inv.setItem(slot, item));
    await send(f, widget(OPEN_PRICE_CHECKER));
    for (let slot = 0; slot < items.length; slot++) {
      const item = items[slot];
      await send(f, widget(PRICE_CHECKER_INVENTORY, { slot, itemId: item.getId(), buttonNum: 4 }));
      assert.equal(f.inv.getAmount(item.getId()), 0, "it went into the checker");
    }
  };
  const close = (f) => send(f, { type: "interface_close" });
  const onTheGround = (f) => (f.messages ?? []).filter((message) => /on the ground/.test(message)).length;

  const control = actor(t, "checkerroom");
  await start(control, [new core.Item(I.ARMADYL_GODSWORD, 1), new core.Item(I.ABYSSAL_WHIP, 1)]);
  await close(control);
  assert.equal(control.inv.getAmount(I.ARMADYL_GODSWORD), 1, "control: both come back");
  assert.equal(control.inv.getAmount(I.ABYSSAL_WHIP), 1, "control: both come back");
  assert.equal(onTheGround(control), 0, "control: nothing to say");

  const some = actor(t, "checkersome");
  await start(some, [new core.Item(I.ARMADYL_GODSWORD, 1), new core.Item(I.ABYSSAL_WHIP, 1)]);
  while (some.inv.getFreeSlots() > 1) some.inv.add(new core.Item(I.RAKE, 1), false);
  await close(some);
  for (const id of [I.ARMADYL_GODSWORD, I.ABYSSAL_WHIP]) {
    assert.equal(some.inv.getAmount(id) + floor(some, id), 1, "each is held or on the floor, once");
  }
  assert.equal(some.p.__priceCheckerContainer.getValidItems().length, 0, "the checker is empty");
  assert.equal(some.inv.getFreeSlots(), 0, "one fitted");
  assert.equal(onTheGround(some), 1, "and the player is told once");

  const stack = actor(t, "checkerstack");
  await start(stack, [new core.Item(I.DEATH_RUNE, 100)]);
  stack.inv.setItem(5, new core.Item(I.DEATH_RUNE, MAX_STACK_AMOUNT - 40));
  await close(stack);
  assert.equal(stack.inv.getAmount(I.DEATH_RUNE), MAX_STACK_AMOUNT, "the stack fills");
  assert.equal(floor(stack, I.DEATH_RUNE), 60, "the exact remainder is on the floor");
  assert.equal(stack.p.__priceCheckerContainer.getValidItems().length, 0, "the checker is empty");
  assert.equal(onTheGround(stack), 1);
});

// Adding by id took the first copy of the id: a preset (untradeable) copy was deleted while a plain clone went in,
// and closing returned it, so the plain item was doubled and the free preset copy became a real one. The checker now
// moves the slots it adds.
test("adding a plain item never takes a preset copy of it, and closing returns exactly what was added", async (t) => {
  const f = actor(t, "pcpreset");
  const PLATE = I.RUNE_PLATEBODY;
  const preset = new core.Item(PLATE, 1);
  preset.setMetaValue(core.Item.UNTRADEABLE_META, true);
  preset.setMetaValue(core.Item.UNBANKABLE_META, true);
  preset.setMetaValue(core.Item.PRESET_META, true);
  f.inv.setItem(0, preset);
  f.inv.setItem(3, new core.Item(PLATE, 1));
  f.inv.refreshItems();
  await send(f, widget(OPEN_PRICE_CHECKER));
  assert.equal(f.p.getInterfaceId(), PRICE_CHECKER_INTERFACE);
  await send(f, widget((PRICE_CHECKER_INTERFACE << 16) | 10)); // Add-All
  assert.ok(f.inv.getItems()[0]?.isPresetItem(), "the preset copy stays where it was");
  await send(f, { type: "interface_close" });
  const plates = f.inv.getValidItems().filter((item) => item.getId() === PLATE);
  assert.equal(plates.length, 2, "two platebodies, as before");
  assert.equal(plates.filter((item) => !item.isPresetItem()).length, 1, "only one of them real");
});

test("Add-All and Withdraw-All on one rune stack move that stack, not a second stack of the same runes", async (t) => {
  const f = actor(t, "pcstacks");
  const RUNE = I.DEATH_RUNE;
  const other = new core.Item(RUNE, 50);
  other.setMetaValue("test-stack", 1); // a second, separate stack of the same id
  f.inv.setItem(0, new core.Item(RUNE, 100));
  f.inv.setItem(1, other);
  f.inv.refreshItems();
  await send(f, widget(OPEN_PRICE_CHECKER));
  assert.equal(f.p.getInterfaceId(), PRICE_CHECKER_INTERFACE);
  await send(f, widget(PRICE_CHECKER_INVENTORY, { slot: 0, itemId: RUNE, buttonNum: 4 })); // Add-All
  assert.equal(f.inv.getItems()[1]?.getAmount(), 50, "the other stack stays in the inventory");
  assert.equal(f.inv.getAmount(RUNE), 50);

  await send(f, widget(PRICE_CHECKER_INVENTORY, { slot: 1, itemId: RUNE, buttonNum: 4 })); // Add-All the second
  assert.equal(f.inv.getAmount(RUNE), 0, "both stacks are in the checker");
  const checker = f.p.__priceCheckerContainer;
  const first = checker.getItems().findIndex((item) => item?.getId() === RUNE && item.getAmount() === 100);
  assert.ok(first >= 0, "the plain stack is in the checker");
  await send(f, widget((PRICE_CHECKER_INTERFACE << 16) | 2, { slot: first, itemId: RUNE, buttonNum: 4 })); // Withdraw-All
  assert.equal(f.inv.getAmount(RUNE), 100, "only that stack came back");
  assert.equal(checker.getAmount(RUNE), 50, "the other stays in the checker");
  await send(f, { type: "interface_close" });
  assert.equal(f.inv.getAmount(RUNE), 150, "closing returns the rest");
});
