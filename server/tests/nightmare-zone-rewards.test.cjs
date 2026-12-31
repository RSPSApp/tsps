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
  return { player, inventory, sender, open, mount, click, amount };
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
  assert.equal(Common.points(f.player), POINTS);
  f.open();
  await f.click("upgrades", 1, 0, null, items.SEERS_RING);
  assert.equal(Common.points(f.player), POINTS - 650_000);
});

for (const [wire, replacement] of [[0xffff, 6731], [6737, 6737]]) {
  test("queued Imbue spares replacement " + replacement, async t => {
    const f = chest(t, new core.Item(6737, 1));
    const original = f.inventory.getItems()[0];
    const other = new core.Item(replacement, 1, { custom: "replacement" });
    await f.click("upgrades", 1, 0, () => f.inventory.setItem(0, other), wire);
    assert.equal(Common.points(f.player), POINTS);
    assert.equal(f.inventory.getItems()[0], other);
    f.inventory.setItem(0, original);
    await f.click("upgrades", 1, 0);
    assert.equal(Common.points(f.player), POINTS, "the changed slot stays invalid until Search");

    f.inventory.setItem(0, other);
    f.open();
    await f.click("upgrades", 1, 0, null, replacement);
    await f.click("upgrades", 1, 0);
    assert.equal(Common.points(f.player), POINTS - 650_000);
    assert.equal(f.inventory.getItems()[0].getId(), replacement === 6731 ? 11770 : 11773);
    assert.equal(f.inventory.getItems()[0].getMeta().custom, "replacement");
  });
}

test("a queued Imbue rejects an ID change on the original item", async t => {
  const f = chest(t, new core.Item(items.BERSERKER_RING, 1));
  const ring = f.inventory.getItems()[0];
  await f.click("upgrades", 1, 0, () => ring.setId(items.SEERS_RING));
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

test("a displaced Buy-X leaves a new modal, new busy write or Play redraw alone", async t => {
  const f = chest(t);
  for (const interrupt of [
    () => f.player.setLocation(new core.Location(2608, 3118, 0)),
    () => f.player.setForceMovement({}).setForceMovement(null),
    () => f.player.getMovementQueue().setBlockMovement(true).setBlockMovement(false),
    () => f.sender.sendVarbit(12393, 0),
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
