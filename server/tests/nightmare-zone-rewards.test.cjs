"use strict";

// Real client options and queued count replies against the mounted reward shop.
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
const { ClientPacketId } = require("../dist/net/protocol/NativeClientPackets");
const Shop = require("../plugins/minigames/nightmarezone/Rewards.NightmareZone");
const Common = require("../plugins/minigames/nightmarezone/Common.NightmareZone");
const Potions = require("../plugins/minigames/nightmarezone/Potions.NightmareZone");

let core, items;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  items = core.ItemIdentifiers;
  core.ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const POINTS = 2_000_000;
const component = (name) => core.CacheDefinitions.getComponentId(name);
const main = () => component("toplevel_osrs_stretch:mainmodal");

function chest(t, item) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const client = new ClientConnection(channel);
  const player = client.player = new Player(new PlayerSession(channel));
  player.setUsername("chesttest");
  player.setAttribute("bot-skip-persistence", true);
  player.setRegistered(true);
  player.setLocation(new core.Location(2609, 3118, 0));
  player.setNeedsPlacement(false);
  const sender = player.getPacketSender(), inventory = player.getInventory();
  t.after(() => {
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player);
  });
  const open = () => Shop.search({ player, object: { getId: () => core.CacheDefinitions.getLocId("nzone_lobby_chest") } });
  Common.addPoints(player, POINTS);
  if (item) inventory.add(item);
  assert.ok(open());
  const mount = () => sender.getSubInterfaceAt(main());
  assert.equal(mount().groupId, core.CacheDefinitions.getInterfaceId("nzone_rewards"));
  async function click(pane, op, slot, beforeTurn, itemId = 0xffff) {
    const frame = Buffer.alloc(9);
    frame[0] = ClientPacketId[`IF_BUTTON${op}`];
    frame.writeInt32BE(component(`nzone_rewards:${pane}`), 1);
    frame.writeUInt16BE(slot, 5);
    frame.writeUInt16BE(itemId, 7);
    await client.handle(frame);
    beforeTurn?.();
    client.processTurnPackets();
  }
  async function amount(value, beforeTurn) {
    await client.dispatch([{ type: "dialogue_amount", amount: value }]);
    beforeTurn?.();
    client.processTurnPackets();
  }
  async function send(frame) {
    await client.handle(frame);
    client.processTurnPackets();
  }
  return { player, inventory, sender, open, mount, click, amount, send };
}

test("an Imbue needs the item's even child and option one", async t => {
  const f = chest(t, new core.Item(items.BERSERKER_RING, 1));
  await f.click("upgrades", 2, 0);
  await f.click("upgrades", 1, 1);
  await f.click("upgrades", 1, 0, null, items.SEERS_RING);
  assert.equal(Common.points(f.player), POINTS);
  await f.click("upgrades", 1, 0);
  assert.equal(f.inventory.getAmount(items.BERSERKER_RING_I_), 1);
  assert.equal(Common.points(f.player), POINTS - 650_000);
});

test("a queued Imbue naming an item spares its replacement in the same slot", async t => {
  const f = chest(t, new core.Item(items.BERSERKER_RING, 1));
  await f.click("upgrades", 1, 0, () => {
    f.inventory.setItem(0, new core.Item(items.SEERS_RING, 1));
  }, items.BERSERKER_RING);
  assert.equal(f.inventory.getAmount(items.SEERS_RING), 1);
  assert.equal(Common.points(f.player), POINTS);
  await f.click("upgrades", 1, 0, null, items.SEERS_RING);
  assert.equal(Common.points(f.player), POINTS - 650_000);
});

const RING_SLOT = 12, WORN_RING = (387 << 16) | 24; // wornitems:slot12

test("a ring moved or taken off while the chest is open is imbued where it now lies", async t => {
  const f = chest(t, new core.Item(items.BERSERKER_RING, 1));
  const before = f.mount();
  // INVENTORY_MOVE from slot 0 to slot 5.
  await f.send(Buffer.from([242, 0, 0, 0, 5]));
  assert.equal(f.inventory.getItems()[5].getId(), items.BERSERKER_RING);
  await f.click("upgrades", 1, 10, null, items.BERSERKER_RING);
  assert.equal(f.inventory.getItems()[5].getId(), items.BERSERKER_RING_I_);
  assert.equal(Common.points(f.player), POINTS - 650_000);

  f.player.getEquipment().setItem(RING_SLOT, new core.Item(items.SEERS_RING, 1));
  const remove = Buffer.alloc(9, 0xff);
  remove[0] = ClientPacketId.IF_BUTTON1;
  remove.writeInt32BE(WORN_RING, 1);
  await f.send(remove);
  assert.equal(f.inventory.getItems()[0].getId(), items.SEERS_RING);
  await f.click("upgrades", 1, 0, null, items.SEERS_RING);
  assert.equal(f.inventory.getItems()[0].getId(), items.SEERS_RING_I_);
  assert.equal(Common.points(f.player), POINTS - 1_300_000);
  assert.ok(before === f.mount(), "the same opening of the chest");
});

test("a queued Imbue rejects an ID change on the original item", async t => {
  const f = chest(t, new core.Item(items.BERSERKER_RING, 1));
  const ring = f.inventory.getItems()[0];
  await f.click("upgrades", 1, 0, () => ring.setId(items.SEERS_RING), items.BERSERKER_RING);
  assert.equal(Common.points(f.player), POINTS);
  assert.equal(ring.getId(), items.SEERS_RING);
});

test("a new Search does not inherit queued Buy, Imbue or Buy-X clicks", async t => {
  const f = chest(t, new core.Item(items.BERSERKER_RING, 1));
  await f.click("resources", 1, 0, f.open);
  await f.click("upgrades", 1, 0, f.open);
  await f.click("benefits", 5, 9, f.open);
  assert.equal(Common.points(f.player), POINTS);
  assert.ok(!f.player.getEnteredAmountAction());
  await f.click("resources", 1, 0);
  assert.equal(Common.points(f.player), POINTS - 75);
});

test("Buy-X stops on close and on a same-group replacement, including one outside Search", async t => {
  const f = chest(t);
  for (const replace of [
    () => f.sender.closeSubInterface(main()),
    f.open,
    () => f.sender.sendSubInterface(main(), f.mount().groupId, 0),
  ]) {
    f.open();
    await f.click("benefits", 5, 9);
    assert.ok(f.player.getEnteredAmountAction());
    await f.amount(4, replace);
    assert.equal(Potions.stored(f.player, Common.data.potions.absorption), 0);
    assert.equal(Common.points(f.player), POINTS);
  }
  await f.click("resources", 1, 0);
  assert.equal(Common.points(f.player), POINTS, "a copy of the group is not a shop");
  f.open();
  await f.click("benefits", 5, 9);
  const action = f.player.getEnteredAmountAction();
  await f.amount(4);
  action.execute(4);
  assert.equal(Potions.stored(f.player, Common.data.potions.absorption), 4);
  assert.equal(Common.points(f.player), POINTS - 4000);
});

test("queued amounts cannot cross between Buy-X and an unrelated question in either direction", async t => {
  const f = chest(t);
  await f.click("resources", 5, 0);
  const calls = [], other = { execute: n => calls.push(n) };
  await f.amount(7, () => f.player.setEnteredAmountAction(other));
  assert.deepEqual(calls, []);
  assert.equal(f.player.getEnteredAmountAction(), other);
  await f.amount(3);
  assert.deepEqual(calls, [3]);
  f.player.setEnteredAmountAction(other);
  await f.amount(8, () => {
    f.player.setEnteredAmountAction(null);
    Shop.resources({ player: f.player, opId: 5, slot: 0 });
  });
  assert.equal(Common.points(f.player), POINTS);
  await f.amount(2);
  assert.equal(Common.points(f.player), POINTS - 150);
});

test("the till charges only for what fits in a stack, herb quota or barrel", async t => {
  const f = chest(t);
  const max = 0x7fffffff, flax = items.FLAX + 1;
  f.inventory.add(new core.Item(flax, max - 2));
  await f.click("resources", 3, 0);
  await f.click("resources", 1, 0);
  assert.equal(f.inventory.getAmount(flax), max);
  assert.equal(Common.points(f.player), POINTS - 150);
  await f.click("resources", 4, 20);
  await f.click("resources", 1, 20);
  assert.equal(f.inventory.getAmount(Common.data.rewards.herbBox), 15);
  Potions.setStored(f.player, Common.data.potions.absorption, 254);
  await f.click("benefits", 2, 9);
  assert.equal(Potions.stored(f.player, Common.data.potions.absorption), 255);
  assert.equal(Common.points(f.player), POINTS - 150 - 15 * 9500 - 1000);
});

test("what leaves the chest open does not stop a purchase", async t => {
  const f = chest(t);
  let left = POINTS;
  for (const [name, happen] of [
    ["a forced move that ended", () => f.player.setForceMovement({}).setForceMovement(null)],
    ["a movement hold that ended", () => f.player.getMovementQueue().setBlockMovement(true).setBlockMovement(false)],
    ["a busy write", () => f.sender.sendVarbit(12393, 0)],
    ["a server stop called off", () => PM.emitServerShutdown({})],
  ]) {
    await f.click("resources", 5, 0);
    happen();
    await f.amount(2);
    assert.equal(Common.points(f.player), left -= 150, `${name}: Buy-X`);
    await f.click("resources", 1, 0);
    assert.equal(Common.points(f.player), left -= 75, `${name}: Buy-1`);
  }
});

// IF_BUTTON2 on the last backpack slot (149:0), as the client sends it. Each holds the player for a few ticks.
for (const [name, id, hex] of [
  ["a Zadimus corpse buried", 610, "1900950000001b0262"],
  ["a bullroarer swung", 716, "1900950000001b02cc"],
  ["a dossier read", 9589, "1900950000001b2575"],
]) {
  test(`${name} while the chest is open leaves it selling, during the hold and after`, async t => {
    const f = chest(t), use = async () => {
      f.inventory.setItem(27, new core.Item(id, 1));
      await f.send(Buffer.from(hex, "hex"));
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, "the item holds the player");
    };
    const opened = f.mount();
    await f.click("resources", 5, 0);
    await use();
    await f.amount(2);
    assert.equal(Common.points(f.player), POINTS - 150, "Buy-X answered during the hold");
    await f.click("resources", 1, 0);
    assert.equal(Common.points(f.player), POINTS - 225, "Buy-1 during the hold");
    for (let i = 0; i < 4; i++) core.TaskManager.process();
    assert.ok(opened === f.mount(), "the window never closed");
    await f.click("resources", 1, 0);
    assert.equal(Common.points(f.player), POINTS - 300, "Buy-1 after it");
  });
}

test("a click refused for a moment does not end the opening", async t => {
  const f = chest(t);
  f.player.isLeavingWorld = () => true;
  await f.click("resources", 1, 0);
  assert.equal(Common.points(f.player), POINTS);
  delete f.player.isLeavingWorld;
  f.player.setForceMovement({});
  await f.click("resources", 1, 0);
  assert.equal(Common.points(f.player), POINTS - 75, "a forced move does not refuse it, as on main");
  f.player.setForceMovement(null);
  await f.click("resources", 1, 0);
  assert.equal(Common.points(f.player), POINTS - 150);
});

test("an amount prompt of another feature stops neither Search nor a purchase", async t => {
  const f = chest(t), calls = [], other = { execute: n => calls.push(n) };
  f.sender.closeSubInterface(main());
  f.player.setEnteredAmountAction(other);
  f.open();
  await f.click("resources", 1, 0);
  assert.equal(Common.points(f.player), POINTS - 75);
  await f.amount(3);
  assert.deepEqual(calls, [3]);
  f.player.setEnteredAmountAction(other);
  await f.click("resources", 5, 0);
  await f.amount(2);
  assert.deepEqual(calls, [3], "Buy-X took the prompt");
  assert.equal(Common.points(f.player), POINTS - 225);
});

test("a displaced Buy-X leaves a new modal or Play redraw alone", async t => {
  const f = chest(t);
  for (const interrupt of [
    () => f.player.setLocation(new core.Location(2608, 3118, 0)),
    () => {
      f.sender.forgetClosedSubInterfaces();
      f.player.getDialogueManager().refreshCurrent();
      PM.emitCustomEvent("gameframe:ready", { player: f.player });
    },
    () => f.sender.sendSubInterface(main(), core.CacheDefinitions.getInterfaceId("menu"), 0),
  ]) {
    f.open();
    await f.click("resources", 5, 0);
    assert.ok(f.player.getEnteredAmountAction());
    interrupt();
    const replacement = f.mount();
    await f.amount(5);
    assert.equal(Common.points(f.player), POINTS);
    assert.ok(replacement === f.mount());
  }
  f.open();
  await f.click("resources", 1, 0);
  assert.equal(Common.points(f.player), POINTS - 75);
});
