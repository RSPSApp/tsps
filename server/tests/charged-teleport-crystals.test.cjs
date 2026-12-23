// Run after `yarn build`: node --test tests/charged-teleport-crystals.test.cjs
// Teleport crystals (5) to (1): Lletya, Prifddinas once Song of the Elves is complete, and the Toggle they share with
// the eternal crystal, for a charge a teleport. Real engine: every plugin loaded, a real Player, native
// inventory_action packets. The Wilderness and Tele Block rules are in seed-pod-crystal-teleport-rules.test.cjs.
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
const { TELEPORTED_EVENT, PRIFDDINAS_LOCKED, LLETYA_ARRIVAL } = require("../plugins/items/EternalTeleportCrystal.plugin")._test;

const HOME = [3222, 3218, 0];
const LLETYA = [2328, 3170, 0];
/** Players who have completed Song of the Elves. */
const finished = new Set();
const arrivals = [];
let core;
let I;
let toggleVarbit;
let next = 9700;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  toggleVarbit = core.CacheDefinitions.getVarbitId("mourning_teleport_destination_toggle");
  core.RegionManager.init();
  PM.emitServerStartup({});
  const api = PM.createApi("ChargedTeleportCrystalsTest");
  api.onCustomEvent("quest:is-complete", (query) => {
    if (query.key === "song_of_the_elves" && finished.has(query.player)) query.complete = true;
  });
  api.onCustomEvent(TELEPORTED_EVENT, ({ itemId, destination }) => arrivals.push([itemId, destination]));
});
after(() => PM.emitServerShutdown({}));

function actor(t, itemId, { songOfTheElves = false, others = 0 } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("crystal" + p.getIndex()); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  core.RegionManager.loadMapFiles(HOME[0], HOME[1]);
  p.setLocation(new core.Location(...HOME)); p.needsPlacement = false;
  const conn = new ClientConnection(channel); conn.player = p;
  if (songOfTheElves) finished.add(p);
  t.after(() => { finished.delete(p); PM.emitPlayerLogout({ player: p, username: p.getUsername() }); core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(p.getIndex()); p.setRegistered(false); });
  for (let i = 0; i < others; i++) p.getInventory().add(new core.Item(I.SHARK, 1), false);
  p.getInventory().add(new core.Item(itemId, 1), false);
  const messages = [];
  t.mock.method(p.getPacketSender(), "sendMessage", (m) => { messages.push(m); return p.getPacketSender(); });
  arrivals.length = 0;
  return { p, conn, messages };
}

/** Runs the teleport out; the player update, which a test has no client for, then places the player where they landed. */
function settle(f, ticks = 8) {
  for (let i = 0; i < ticks; i++) core.TaskManager.process();
  f.p.needsPlacement = false;
}
const tile = (f) => [f.p.getLocation().getX(), f.p.getLocation().getY(), f.p.getLocation().getZ()];
const slotItem = (f, slot) => f.p.getInventory().getItems()[slot]?.getId();
const inPrifddinas = (f) => Math.abs(tile(f)[0] - 3264) <= 2 && Math.abs(tile(f)[1] - 6066) <= 2;

/** Clicks the cache's option on the item, as the client sends it. */
async function click(f, itemId, option) {
  const slot = f.p.getInventory().getSlotForItemId(itemId);
  await f.conn.dispatch([{ type: "inventory_action", slot, itemId, widgetId: 3214, option }]);
  f.conn.processTurnPackets();
}

test("each charged crystal goes to Lletya for one charge, and the last leaves the seed", async (t) => {
  const steps = [I.TELEPORT_CRYSTAL_5_, I.TELEPORT_CRYSTAL_4_, I.TELEPORT_CRYSTAL_3_, I.TELEPORT_CRYSTAL_2_, I.TELEPORT_CRYSTAL_1_, I.CRYSTAL_TELEPORT_SEED];
  const f = actor(t, steps[0]);
  for (let i = 0; i < steps.length - 1; i++) {
    f.p.setLocation(new core.Location(...HOME));
    await click(f, steps[i], "Lletya");
    assert.equal(slotItem(f, 0), steps[i + 1], `after ${core.CacheDefinitions.getItem(steps[i]).name}`);
    settle(f);
    assert.deepEqual(tile(f), LLETYA, f.messages.join(" | "));
    assert.deepEqual(arrivals.pop(), [steps[i], "lletya"]);
  }
  assert.deepEqual(f.messages, Array(5).fill(LLETYA_ARRIVAL));
  assert.equal(f.p.getInventory().getValidItems().length, 1);
});

test("a full pack keeps its order: the crystal changes in its own slot", async (t) => {
  const f = actor(t, I.TELEPORT_CRYSTAL_1_, { others: 27 });
  await click(f, I.TELEPORT_CRYSTAL_1_, "Lletya");
  settle(f);
  assert.deepEqual(tile(f), LLETYA);
  assert.equal(slotItem(f, 27), I.CRYSTAL_TELEPORT_SEED);
  assert.equal(f.p.getInventory().getAmount(I.SHARK), 27);
});

test("Prifddinas after Song of the Elves, for a charge", async (t) => {
  for (const [crystal, left] of [[I.TELEPORT_CRYSTAL_5_, I.TELEPORT_CRYSTAL_4_], [I.TELEPORT_CRYSTAL_1_, I.CRYSTAL_TELEPORT_SEED]]) {
    const f = actor(t, crystal, { songOfTheElves: true });
    await click(f, crystal, "Prifddinas");
    settle(f);
    assert.ok(inPrifddinas(f), `${tile(f)} ${f.messages.join(" | ")}`);
    assert.equal(slotItem(f, 0), left);
    assert.deepEqual(arrivals, [[crystal, "prifddinas"]]);
    assert.deepEqual(f.messages, []);
  }
});

test("before Song of the Elves, Prifddinas and Toggle are refused and cost nothing", async (t) => {
  const f = actor(t, I.TELEPORT_CRYSTAL_4_);
  await click(f, I.TELEPORT_CRYSTAL_4_, "Prifddinas");
  await click(f, I.TELEPORT_CRYSTAL_4_, "Toggle");
  settle(f);
  assert.deepEqual(tile(f), HOME);
  assert.deepEqual(f.messages, [PRIFDDINAS_LOCKED, PRIFDDINAS_LOCKED]);
  assert.equal(slotItem(f, 0), I.TELEPORT_CRYSTAL_4_);
  assert.equal(f.p.getPacketSender().getVarbit(toggleVarbit) ?? 0, 0);
});

test("Toggle on a charged crystal costs nothing, and the eternal crystal follows it", async (t) => {
  const f = actor(t, I.TELEPORT_CRYSTAL_2_, { songOfTheElves: true });
  f.p.getInventory().add(new core.Item(I.ETERNAL_TELEPORT_CRYSTAL, 1), false);
  await click(f, I.TELEPORT_CRYSTAL_2_, "Toggle");
  assert.equal(f.p.getPacketSender().getVarbit(toggleVarbit), 1);
  assert.equal(slotItem(f, 0), I.TELEPORT_CRYSTAL_2_);
  await click(f, I.ETERNAL_TELEPORT_CRYSTAL, "Lletya");
  settle(f);
  assert.ok(inPrifddinas(f), "the first option now goes to Prifddinas");
  await click(f, I.TELEPORT_CRYSTAL_2_, "Prifddinas");
  settle(f);
  assert.deepEqual(tile(f), LLETYA, "and the second to Lletya");
  assert.equal(slotItem(f, 0), I.TELEPORT_CRYSTAL_1_);
});

test("a second click while the first teleport runs costs no second charge", async (t) => {
  const f = actor(t, I.TELEPORT_CRYSTAL_4_);
  await click(f, I.TELEPORT_CRYSTAL_4_, "Lletya");
  settle(f, 1);
  await click(f, I.TELEPORT_CRYSTAL_3_, "Lletya");
  settle(f);
  assert.equal(slotItem(f, 0), I.TELEPORT_CRYSTAL_3_);
});

test("a player who dies on the way stays where they fell", async (t) => {
  const f = actor(t, I.TELEPORT_CRYSTAL_4_);
  await click(f, I.TELEPORT_CRYSTAL_4_, "Lletya");
  t.mock.method(f.p, "isFinishingDeath", () => true);
  settle(f);
  assert.deepEqual(tile(f), HOME);
  assert.deepEqual(arrivals, []);
});
