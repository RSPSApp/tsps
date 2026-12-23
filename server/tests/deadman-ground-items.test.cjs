// Run after `yarn build`: node --test tests/deadman-ground-items.test.cjs
// What a Deadman character drops outside the Wilderness shows to everyone at once, in the guarded towns too (rsprox
// 241/911423, 911424 and 911427, world 345); what no recording shows stays as on other worlds.
// Real client messages through ClientConnection.dispatch, every plugin loaded as a permanent Deadman world.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("deadman-ground-items");
require("./helpers/deadman-on.cjs");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
const { World } = require("../dist/game/World");

const LOBSTER = 379, RAW_SHARK = 383, BEER = 1917, PRAYER_POTION = 2434, BUCKET = 1925, NOTED_OAK_LOGS = 1522, HARD_CLUE = 2722, KNIGHTS_PORTRAIT = 666, BONES = 526;
const TOWN = [3206, 3216], OPEN = [3092, 3498], WILDERNESS = [3200, 3528], FEROX = [3130, 3631]; // Lumbridge Castle, Edgeville
/** The drop's own cycle counts as the stack's first tick, so it is gone one cycle short of its lifetime. */
const USUAL = { shown: 99, gone: 299 }, AT_ONCE = { shown: 0, gone: 299 }, NEVER = { shown: null, gone: 299 };

let core;
let next = 6700;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  for (const [x, y] of [TOWN, OPEN, WILDERNESS, FEROX]) core.RegionManager.loadMapFiles(x, y);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, [x, y], items = [], profile = "deadman") {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("grounditems" + p.getIndex());
  p.setRegistered(true);
  p.setProfile(profile);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(x, y, 0));
  p.needsPlacement = false;
  const conn = new ClientConnection(channel);
  conn.player = p;
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p);
  });
  for (const id of items) p.getInventory().addItem(new core.Item(id, 1));
  const send = async (message) => { await conn.dispatch([message]); conn.processTurnPackets(); };
  return {
    p,
    holds: (id) => p.getInventory().getAmount(id),
    drop: (id) => send({ type: "inventory_action", widgetId: 149 << 16, slot: p.getInventory().getItems().findIndex((item) => item?.getId() === id), itemId: id, option: "Drop" }),
    take: (id) => send({ type: "ground_item_action", itemId: id, x: p.getLocation().getX(), y: p.getLocation().getY(), option: "Take" }),
  };
}

/** Two players on one tile and an empty floor; `cycle` runs the world's ground-item pass once. */
function scene(t, tile, items, profile) {
  const floor = World.getItems(), previous = floor.splice(0);
  t.after(() => floor.splice(0, floor.length, ...previous));
  const cycle = () => { World.processCycle = World.getProcessCycle() + 1; ItemOnGroundManager.process(); };
  cycle();
  const dropper = actor(t, tile, items, profile), other = actor(t, tile);
  const stackOf = (id) => floor.find((stack) => stack.getItem().getId() === id && !stack.isPendingRemoval());
  const seen = (who, id) => { const stack = stackOf(id); return !!stack && ItemOnGroundManager.canSee(who.p, stack); };
  /** Runs until the stack is gone: the cycles after which the other player first sees it, and it goes (null: never seen). */
  const watch = (id) => {
    let shown = seen(other, id) ? 0 : null, cycles = 0;
    while (stackOf(id)) {
      assert.ok(cycles++ < 400, "the stack never went");
      cycle();
      if (shown === null && seen(other, id)) shown = cycles;
    }
    return { shown, gone: cycles };
  };
  return { dropper, other, cycle, stackOf, seen, watch };
}

for (const [name, tile, id, expected] of [
  ["a bucket in a guarded town", TOWN, BUCKET, AT_ONCE],
  ["a bucket outside the towns", OPEN, BUCKET, AT_ONCE],
  ["noted logs in a guarded town", TOWN, NOTED_OAK_LOGS, AT_ONCE],
  ["a beer in a guarded town", TOWN, BEER, AT_ONCE],
  ["a lobster outside the towns", OPEN, LOBSTER, NEVER],
  ["a bucket in the Wilderness", WILDERNESS, BUCKET, AT_ONCE],
  ["a lobster in the Wilderness", WILDERNESS, LOBSTER, { shown: null, gone: 24 }],
  // Not recorded: as on other worlds.
  ["a lobster in a guarded town", TOWN, LOBSTER, USUAL],
  ["a potion outside the towns", OPEN, PRAYER_POTION, USUAL],
  ["a raw shark in a guarded town", TOWN, RAW_SHARK, USUAL],
  ["a raw shark outside the towns", OPEN, RAW_SHARK, USUAL],
  ["a bucket in the Ferox Enclave", FEROX, BUCKET, USUAL],
]) {
  test(`${name}: ${expected.shown === 0 ? "others see it at once" : expected.shown === null ? "others never see it" : "others see it after a minute"}`, async (t) => {
    const { dropper, other, seen, watch } = scene(t, tile, [id]);
    await dropper.drop(id);
    assert.equal(dropper.holds(id), 0, "it left the inventory");
    assert.equal(seen(dropper, id), true, "the dropper sees it");
    assert.equal(seen(other, id), expected.shown === 0);
    assert.deepEqual(watch(id), expected);
  });
}

test("a dropped bucket goes to one player only when both take it on the same tick", async (t) => {
  const { dropper, other, stackOf } = scene(t, TOWN, [BUCKET]);
  await dropper.drop(BUCKET);
  await Promise.all([other.take(BUCKET), dropper.take(BUCKET)]);
  assert.equal(dropper.holds(BUCKET) + other.holds(BUCKET), 1);
  assert.equal(stackOf(BUCKET), undefined);
});

test("an untradeable item and a clue scroll stay the dropper's", async (t) => {
  for (const id of [KNIGHTS_PORTRAIT, HARD_CLUE]) {
    const { dropper, other, seen, stackOf } = scene(t, OPEN, [id]);
    await dropper.drop(id);
    assert.ok(stackOf(id), `${id} is on the floor`);
    assert.equal(seen(dropper, id), true);
    assert.equal(seen(other, id), false);
    if (id === HARD_CLUE) assert.ok(stackOf(id).getDespawnDelay() > 6000, "its own hour");
  }
});

test("a drop inside an instance keeps the usual minute", async (t) => {
  const { dropper, other, stackOf } = scene(t, OPEN, [BUCKET]);
  const area = new (class extends core.PrivateArea {})([]);
  t.after(() => area.destroy());
  for (const { p } of [dropper, other]) area.enter(p);
  assert.ok(dropper.p.getPrivateArea());
  await dropper.drop(BUCKET);
  assert.equal(ItemOnGroundManager.canSee(other.p, stackOf(BUCKET)), false);
});

test("another profile's drop, and what is put on the floor other than by hand, keep the usual minute", async (t) => {
  const main = scene(t, OPEN, [BUCKET], "main");
  await main.dropper.drop(BUCKET);
  assert.equal(main.seen(main.other, BUCKET), false);
  const loot = scene(t, OPEN, []);
  ItemOnGroundManager.registers(loot.dropper.p, new core.Item(BONES, 1));
  assert.equal(loot.seen(loot.other, BONES), false);
});
