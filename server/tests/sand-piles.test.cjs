// Run after `yarn build`: node --test tests/sand-piles.test.cjs
// Sand piles: Look says the size of the pile, and buckets and sacks are filled from it (plugins/objects/SandPiles.plugin.js). Real engine: every plugin
// loaded, a real Player, real object_option packets, tick by tick. No client ran.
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

const LARGE = 14914; // sand1, Shilo Village (rsprox 3030 t650)
const MEDIUM = 14915; // sand2, Hobgoblin Peninsula (rsprox 469 t90)
const SMALL = 14948; // sand3 (Wiki only)
const LARGE_TILE = [2848, 2989, 0];
const MEDIUM_TILE = [2906, 3291, 0];
const LINES = {
  [LARGE]: "This looks like a large pile of sand.",
  [MEDIUM]: "This looks like a medium pile of sand.",
  [SMALL]: "This looks like a small pile of sand.",
};

let core;
let next = 9500;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, at) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("sandqa" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(at[0], at[1], at[2]));
  p.needsPlacement = false;
  const c = new ClientConnection(channel);
  c.player = p;
  const f = { p, c, clock: 0, seen: [] };
  const sender = p.getPacketSender();
  t.mock.method(sender, "sendMessage", (text) => { f.seen.push(`${f.clock} message ${text}`); return sender; });
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
    core.TaskManager.cancelTasks(p);
  });
  return f;
}

const here = (f) => `${f.p.getLocation().getX()},${f.p.getLocation().getY()}`;

function tick(f) {
  const at = here(f);
  core.World.processCycle++;
  f.clock++;
  core.TaskManager.process();
  f.c.processTurnPackets();
  f.p.getMovementQueue().process();
  core.TaskManager.processWalkTo(f.p.getIndex());
  if (here(f) !== at) f.seen.push(`${f.clock} step ${here(f)}`);
}

/** Clicks Look (op1) and ticks until quiet; returns what came after the last step, as "+TICKS message TEXT". */
async function look(f, id, [x, y]) {
  await f.c.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
  for (let i = 0; i < 20; i++) tick(f);
  const steps = f.seen.filter((line) => line.split(" ")[1] === "step");
  assert.ok(steps.length > 0, "the player walked to the pile");
  const arrival = Number(steps.at(-1).split(" ")[0]);
  return f.seen.filter((line) => line.split(" ")[1] !== "step").map((line) => {
    const [at, ...rest] = line.split(" ");
    return `+${Number(at) - arrival} ${rest.join(" ")}`;
  });
}

test("the large pile in Shilo Village: its line a tick after the last step, nothing else (rsprox 3030 t650)", async (t) => {
  core.RegionManager.loadMapFiles(LARGE_TILE[0], LARGE_TILE[1]);
  const f = actor(t, [2841, 2986, 0]);
  assert.deepEqual(await look(f, LARGE, LARGE_TILE), [`+1 message ${LINES[LARGE]}`]);
});

test("the medium pile on the Hobgoblin Peninsula: its line a tick after the last step (rsprox 469 t90)", async (t) => {
  core.RegionManager.loadMapFiles(MEDIUM_TILE[0], MEDIUM_TILE[1]);
  const f = actor(t, [2906, 3295, 0]);
  assert.deepEqual(await look(f, MEDIUM, MEDIUM_TILE), [`+1 message ${LINES[MEDIUM]}`]);
});

test("a small pile (sand3) answers the Wiki's small line", async (t) => {
  core.RegionManager.loadMapFiles(MEDIUM_TILE[0], MEDIUM_TILE[1]);
  const at = new core.Location(...MEDIUM_TILE);
  const original = core.MapObjects.getObjectsAt(at, null).find((object) => object.getId() === MEDIUM);
  assert.ok(original, "the medium pile stands on its recorded tile");
  const small = new core.GameObject(SMALL, at.clone(), original.getType(), original.getFace(), null);
  core.MapObjects.remove(original);
  core.MapObjects.add(small);
  t.after(() => { core.MapObjects.remove(small); core.MapObjects.add(original); });
  const f = actor(t, [2906, 3295, 0]);
  assert.deepEqual(await look(f, SMALL, MEDIUM_TILE), [`+1 message ${LINES[SMALL]}`]);
});

test("an empty sack or bucket is filled; the pile shrinks for everyone and is whole 50 ticks after the last fill (Wiki)", async (t) => {
  const { ItemIdentifiers: I, MapObjects, ObjectIdentifiers: O } = core;
  core.RegionManager.loadMapFiles(LARGE_TILE[0], LARGE_TILE[1]);
  const f = actor(t, [2847, 2988, 0]);
  const inventory = f.p.getInventory();
  for (const id of [I.EMPTY_SACK, I.BUCKET, I.EMPTY_SACK, I.EMPTY_SACK]) inventory.add(new core.Item(id, 1), false);
  const pile = ([x, y, z] = LARGE_TILE) => MapObjects.getObjectsAt(new core.Location(x, y, z), null).map((loc) => loc.getId()).filter((id) => id in LINES);
  const use = async (slot, id, [x, y] = LARGE_TILE) => {
    await f.c.dispatch([{ type: "item_on_object", objectId: id, x, y, itemId: inventory.getItems()[slot].getId(), slot, widgetId: 149 << 16 }]);
    for (let i = 0; i < 6; i++) tick(f);
    return inventory.getItems()[slot].getId();
  };
  assert.deepEqual(pile(), [LARGE]);
  assert.equal(await use(0, LARGE), I.SANDBAG);
  assert.deepEqual(pile(), [MEDIUM]);
  for (let i = 0; i < 40; i++) tick(f);
  assert.equal(await use(1, MEDIUM), I.BUCKET_OF_SAND);
  assert.ok(f.seen.some((line) => line.endsWith("You fill the bucket with sand.")));
  for (let i = 0; i < 40; i++) tick(f);
  assert.deepEqual(pile(), [SMALL], "the wait starts again at each fill");
  assert.equal(await use(2, SMALL), I.SANDBAG);
  assert.deepEqual(pile(), []);
  for (let i = 0; i < 43; i++) tick(f);
  assert.deepEqual(pile(), [], "gone for 50 ticks");
  for (let i = 0; i < 3; i++) tick(f);
  assert.deepEqual(pile(), [LARGE]);

  core.RegionManager.loadMapFiles(2504, 2839);
  f.p.setLocation(new core.Location(2504, 2837, 0));
  const lumpy = () => MapObjects.getObjectsAt(new core.Location(2504, 2839, 0), null).map((loc) => loc.getId());
  const LUMPY = O.SAND_7 + 2; // the multiloc that shows as SAND_7
  assert.equal(core.ObjectDefinition.forPlayer(LUMPY, f.p).id, O.SAND_7);
  assert.ok(lumpy().includes(LUMPY));
  assert.equal(await use(3, LUMPY, [2504, 2839]), I.SANDBAG);
  assert.ok(lumpy().includes(LUMPY), "Corsair Cove's does not shrink");
});

test("on a free world a pile fills nothing and keeps its size; Look still answers (Wiki)", async (t) => {
  const { ItemIdentifiers: I, MapObjects, ObjectIdentifiers: O } = core;
  t.mock.method(core.WorldDefinition, "isMembersWorld", () => false);
  for (const [id, stand, [x, y, z]] of [[MEDIUM, [2906, 3292, 0], MEDIUM_TILE], [O.SAND_7 + 2, [2504, 2837, 0], [2504, 2839, 0]]]) {
    core.RegionManager.loadMapFiles(x, y);
    const f = actor(t, stand), inventory = f.p.getInventory();
    inventory.add(new core.Item(I.BUCKET, 1), false);
    await f.c.dispatch([{ type: "item_on_object", objectId: id, x, y, itemId: I.BUCKET, slot: 0, widgetId: 149 << 16 }]);
    for (let i = 0; i < 6; i++) tick(f);
    assert.ok(f.seen.some((line) => line.endsWith("You need to be on a members' world to do that.")), String(f.seen));
    assert.equal(inventory.getItems()[0].getId(), I.BUCKET);
    assert.ok(MapObjects.getObjectsAt(new core.Location(x, y, z), null).some((loc) => loc.getId() === id), "the pile is as it was");
  }
  assert.deepEqual(await look(actor(t, [2906, 3295, 0]), MEDIUM, MEDIUM_TILE), [`+1 message ${LINES[MEDIUM]}`]);
});
