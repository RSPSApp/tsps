// Run after `yarn build`: node --test tests/wilderness-supply-drops.test.cjs
// Food and potions dropped in the Wilderness stay the dropper's and go after 15 seconds; raw food stays the dropper's
// for the usual three minutes; everything else shows to everyone at once (Wiki: Wilderness, Drop; update of 10 April
// 2024). Real client messages through ClientConnection.dispatch, every plugin loaded.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
const { World } = require("../dist/game/World");

const LOBSTER = 379, NOTED_LOBSTER = 380, PRAYER_POTION = 2434, BEER = 1917, RAW_SHARK = 383, RAW_BIRD_MEAT = 9978;
const UNCOOKED_PIZZA = 2287, SWAMP_PASTE = 1940, BRONZE_DAGGER = 1205, VIAL_OF_WATER = 227, HARD_CLUE = 2722;
const WILDERNESS = [3200, 3528], LUMBRIDGE_ROAD = [3200, 3300], FEROX = [3130, 3631];
/** The drop's own cycle counts as the stack's first tick, so it is gone one cycle short of its lifetime. */
const SUPPLY_GONE = 24, USUAL_REVEAL = 99, USUAL_GONE = 299;

let core;
let next = 6400;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  for (const [x, y] of [WILDERNESS, LUMBRIDGE_ROAD, FEROX]) core.RegionManager.loadMapFiles(x, y);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, [x, y], items = []) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("supplies" + p.getIndex());
  p.setRegistered(true);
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
function scene(t, tile, items) {
  const floor = World.getItems(), previous = floor.splice(0);
  t.after(() => floor.splice(0, floor.length, ...previous));
  const cycle = () => { World.processCycle = World.getProcessCycle() + 1; ItemOnGroundManager.process(); };
  cycle();
  const dropper = actor(t, tile, items), other = actor(t, tile);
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

for (const [name, id] of [["a cooked lobster", LOBSTER], ["a prayer potion", PRAYER_POTION], ["a beer", BEER]]) {
  test(`${name} dropped in the Wilderness never shows to others and goes after 15 seconds`, async (t) => {
    const { dropper, other, seen, watch } = scene(t, WILDERNESS, [id]);
    await dropper.drop(id);
    assert.equal(dropper.holds(id), 0, "it left the inventory");
    assert.equal(seen(dropper, id), true, "the dropper sees it");
    await other.take(id);
    assert.equal(other.holds(id), 0, "another player can't take it");
    assert.deepEqual(watch(id), { shown: null, gone: SUPPLY_GONE });
  });
}

test("the dropper can pick their food up again before it goes", async (t) => {
  const { dropper, cycle, stackOf } = scene(t, WILDERNESS, [LOBSTER]);
  await dropper.drop(LOBSTER);
  for (let i = 0; i < SUPPLY_GONE - 1; i++) cycle();
  assert.ok(stackOf(LOBSTER), "still there a tick before");
  await dropper.take(LOBSTER);
  assert.equal(dropper.holds(LOBSTER), 1);
  assert.equal(stackOf(LOBSTER), undefined);
});

for (const [name, id] of [["a raw shark", RAW_SHARK], ["raw meat for a spit", RAW_BIRD_MEAT], ["an uncooked pizza", UNCOOKED_PIZZA]]) {
  test(`${name} dropped in the Wilderness never shows to others and stays the usual three minutes`, async (t) => {
    const { dropper, other, seen, watch } = scene(t, WILDERNESS, [id]);
    await dropper.drop(id);
    assert.equal(seen(dropper, id), true);
    await other.take(id);
    assert.equal(other.holds(id), 0);
    assert.deepEqual(watch(id), { shown: null, gone: USUAL_GONE });
  });
}

for (const [name, id] of [["a dagger", BRONZE_DAGGER], ["a noted lobster", NOTED_LOBSTER], ["a vial of water", VIAL_OF_WATER], ["swamp paste", SWAMP_PASTE]]) {
  test(`${name} dropped in the Wilderness still shows to everyone at once`, async (t) => {
    const { dropper, other, seen, watch } = scene(t, WILDERNESS, [id]);
    await dropper.drop(id);
    assert.equal(seen(other, id), true);
    assert.deepEqual(watch(id), { shown: 0, gone: USUAL_GONE });
  });
  test(`another player can take ${name} dropped in the Wilderness`, async (t) => {
    const { dropper, other } = scene(t, WILDERNESS, [id]);
    await dropper.drop(id);
    await other.take(id);
    assert.equal(other.holds(id), 1);
  });
}

for (const [name, tile] of [["outside the Wilderness", LUMBRIDGE_ROAD], ["in the Ferox Enclave", FEROX]]) {
  test(`food dropped ${name} shows after a minute and goes after three, as any drop there`, async (t) => {
    for (const id of [LOBSTER, RAW_SHARK]) {
      const { dropper, seen, other, watch } = scene(t, tile, [id]);
      await dropper.drop(id);
      assert.equal(seen(other, id), false);
      assert.deepEqual(watch(id), { shown: USUAL_REVEAL, gone: USUAL_GONE });
    }
  });
}

test("a clue scroll dropped in the Wilderness keeps its own hour", async (t) => {
  const { dropper, stackOf } = scene(t, WILDERNESS, [HARD_CLUE]);
  await dropper.drop(HARD_CLUE);
  assert.ok(stackOf(HARD_CLUE).getDespawnDelay() > 6000);
});
