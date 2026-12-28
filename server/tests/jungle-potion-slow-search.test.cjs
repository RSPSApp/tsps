// Run after `yarn build`: node --test tests/jungle-potion-slow-search.test.cjs
// Jungle Potion's two slow searches, the marshy jungle vine and the fungus covered cavern wall, tick by tick against
// five rsprox.com recordings (revisions 242 and 243, normal worlds). Real packets, plugins, cache and map. A tick steps
// the player before it looks for an arrival, as Player.process does (the shared harness looks first, which hides a tick).
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");

const VINE = { id: 2575, empty: 2576, at: [2765, 3043], beside: [2765, 3044, 0], from: [2765, 3047, 0], line: "You search the vine...", stage: 1 };
const WALL = { id: 2583, empty: 6840, at: [2848, 9491], beside: [2848, 9490, 0], from: [2846, 9488, 0], line: "You search the wall...", stage: 9 };
const SOUND = 1957;
const LUMBRIDGE = [3222, 3218, 0];
let core;

before(async () => {
  h.key = "jungle_potion";
  await h.setup([[2765, 3043], [2848, 9491]], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    f.tick++;
    core.World.processCycle++;
    core.TaskManager.process();
    f.connection.processTurnPackets();
    const movement = f.player.getMovementQueue();
    movement.beginCycle();
    movement.process();
    core.TaskManager.processWalkTo(f.player.getIndex());
    AreaManager.process(f.player);
    f.player.getSession().flushClient(core.World.processCycle);
    if (at(f).join() !== f.steps.at(-1)?.at) f.steps.push({ tick: f.tick, at: at(f).join() });
    f.player.resetUpdating();
  }
}
const click = (f, { id, at: [x, y] }) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 2 }]);
const locAt = (id, [x, y]) => core.MapObjects.get(id, new core.Location(x, y, 0), null);
const herbs = (f) => f.player.getInventory().getAmount(core.ItemIdentifiers.GRIMY_SNAKE_WEED)
  + f.player.getInventory().getAmount(core.ItemIdentifiers.GRIMY_ROGUES_PURSE);

function actor(t, spot, tile) {
  const f = h.actor(t, { stage: spot.stage, at: tile, done: [] });
  f.steps = [];
  f.faced = [];
  const face = f.player.setPositionToFace.bind(f.player);
  f.player.setPositionToFace = (position, ...rest) => { f.faced.push(f.tick); return face(position, ...rest); };
  tick(f, 6); // a fresh login is busy for its first ticks
  t.after(() => {
    for (let i = 0; i < 100; i++) core.TaskManager.process(); // the loc grows back for the next test
    assert.ok(locAt(spot.id, spot.at), "grown back");
  });
  return f;
}
/** Everything the client is sent for the search from tick `zero`: [tick, line | animation | "sound" | "herb"]. */
function events(f, spot, zero) {
  return [
    ...f.messages.filter((m) => m.text === spot.line).map((m) => [m.tick, "line"]),
    ...f.animations.map((a) => [a.tick, a.id]),
    ...f.calls.filter((c) => c.name === "sendSoundEffect" && c.args[0] === SOUND).map((c) => [c.tick, "sound"]),
    ...f.said.filter((s) => s.text === "You find a herb.").map((s) => [s.tick, "herb"]),
  ].map(([when, what]) => [when - zero, what]).sort((a, b) => a[0] - b[0]);
}
// h.tick notes the lines shown; this file's own tick does not.
function noteBox(f) {
  const line = h.shown(f);
  if (line && f.said.at(-1)?.text !== line.text) f.said.push({ tick: f.tick, ...line });
}
function run(f, count) {
  for (let i = 0; i < count; i++) { tick(f); noteBox(f); }
}

/** Fixes only this quest's rolls: HIT and MISS. */
const HIT = 0;
const MISS = 0.99;
function draws(t, values) {
  const real = Math.random;
  t.mock.method(Math, "random", () => {
    if (!String(new Error().stack).includes("JunglePotion.Quest.js")) return real();
    assert.ok(values.length, "a draw too many");
    return values.shift();
  });
}

// 04a1ebe93855449b8c2fcc6ad53851e5 t2739-2773 (two misses), b5c8010aca0e4fc9aa766cdf4cd5d3af t6711-6723,
// 9e5ba8058b764116bd114d8879690ee4 t6150-6162.
test("vine, walked up to: the line, 2094 and the sound come together two ticks after the last step", async (t) => {
  draws(t, [MISS, MISS, HIT]);
  const f = actor(t, VINE, VINE.from);
  await click(f, VINE);
  run(f, 45);
  const step = f.steps.at(-1).tick;
  assert.deepEqual(events(f, VINE, step), [
    [2, "line"], [2, 2094], [2, "sound"], [12, "sound"], [13, 2094], [13, "sound"], [23, "sound"], [24, 2094], [24, "sound"],
    [34, "sound"], [34, "herb"],
  ]);
  assert.equal(h.stage(f), 2);
  assert.ok(locAt(VINE.empty, VINE.at));
});

// eccb0e8991794333b2b680e655c7bfc1 t1982-2004, f1b344438d2e40c9aff4ee9d2567d0bd t1810-1832.
test("vine, already there: the line comes with the turn to it, 2094 and the sound a tick later", async (t) => {
  draws(t, [MISS, HIT]);
  const f = actor(t, VINE, VINE.beside);
  await click(f, VINE);
  run(f, 30);
  const turned = f.faced[0];
  assert.deepEqual(events(f, VINE, turned), [
    [0, "line"], [1, 2094], [1, "sound"], [11, "sound"], [12, 2094], [12, "sound"], [22, "sound"], [22, "herb"],
  ]);
});

// f1b344438d2e40c9aff4ee9d2567d0bd t2368-2372, with its re-click at t2371, and the re-click at t2399. The starts
// alone: ours rolls every 6 ticks, and live's waits vary (docs/quests/jungle-potion/README.md).
test("wall, walked up to and clicked again twice: every line, animation and sound of the starts on its recorded tick", async (t) => {
  draws(t, [MISS, MISS, MISS, MISS, HIT]);
  const f = actor(t, WALL, WALL.from);
  await click(f, WALL);
  for (let i = 0; i < 10 && at(f).join() !== WALL.beside.join(); i++) run(f, 1);
  const step = f.tick; // t2368
  run(f, 2);
  await click(f, WALL); // handled at t2371
  run(f, 28);
  await click(f, WALL); // handled at t2399
  run(f, 10);
  const all = events(f, WALL, step - 2368);
  assert.deepEqual(all.filter(([when]) => when <= 2372 || when === 2399 || when === 2400), [
    [2370, "line"], [2370, -1], [2370, "sound"], [2370, "sound"], [2371, "line"], [2371, 2096], [2371, "sound"], [2372, -1],
    [2399, "line"], [2399, 2096], [2399, "sound"], [2400, -1],
  ]);
  assert.deepEqual(all.filter(([, what]) => what === "herb").length, 1);
  assert.equal(h.stage(f), 10);
  assert.ok(locAt(WALL.empty, WALL.at));
});

const LEAVE = {
  "a teleport": (f) => core.TeleportHandler.teleport(f.player, new core.Location(...LUMBRIDGE), core.TeleportType.NORMAL, false),
  "being moved": (f) => f.player.moveTo(new core.Location(...LUMBRIDGE)),
  "a death": (f) => f.player.appendDeath(),
  "a logout": (f) => {
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    f.player.setRegistered(false);
    core.TaskManager.cancelTasks(f.player.getIndex());
  },
};
for (const [how, leave] of Object.entries(LEAVE)) {
  test(`${how} in the arrive delay, or between the vine's line and its animation, ends the search`, async (t) => {
    draws(t, [HIT, HIT, HIT]);
    for (const spot of [VINE, WALL]) {
      const f = actor(t, spot, spot.from);
      await click(f, spot);
      for (let i = 0; i < 10 && at(f).join() !== spot.beside.join(); i++) run(f, 1);
      run(f, 1);
      leave(f);
      run(f, 15);
      const seen = events(f, spot, 0).map(([, what]) => what);
      assert.ok(!seen.some((what) => ["line", "sound", "herb", 2094, 2096, 2098].includes(what)), `${spot.line} ${seen}`);
      assert.equal(herbs(f), 0);
      assert.ok(locAt(spot.id, spot.at));
    }
    const f = actor(t, VINE, VINE.beside);
    await click(f, VINE);
    for (let i = 0; i < 5 && !f.messages.some((m) => m.text === VINE.line); i++) run(f, 1);
    leave(f);
    run(f, 15);
    assert.deepEqual(events(f, VINE, 0).map(([, what]) => what).filter((what) => ["line", 2094, "sound", "herb"].includes(what)), ["line"]);
    assert.equal(herbs(f), 0);
  });
}

test("walking off after the line ends the search; a walk or second click in the arrive delay is ignored", async (t) => {
  draws(t, [HIT]);
  const walk = (f) => f.connection.dispatch([{ type: "move", worldX: 2765, worldY: 3047, modifierFlags: 0, run: false }]);
  const away = actor(t, VINE, VINE.beside);
  await click(away, VINE);
  for (let i = 0; i < 5 && !away.messages.some((m) => m.text === VINE.line); i++) run(away, 1);
  await walk(away);
  run(away, 15);
  assert.equal(herbs(away), 0);
  assert.ok(events(away, VINE, 0).filter(([, what]) => what === 2094).length <= 1, "no second attempt");
  const f = actor(t, VINE, VINE.from);
  await click(f, VINE);
  for (let i = 0; i < 10 && at(f).join() !== VINE.beside.join(); i++) run(f, 1);
  run(f, 1);
  await click(f, VINE);
  await walk(f);
  run(f, 14);
  assert.deepEqual(events(f, VINE, 0).filter(([, what]) => what === "line").length, 1);
  assert.equal(herbs(f), 1);
});

test("a vine someone else emptied in the arrive delay starts no search; a full inventory at the find gives nothing", async (t) => {
  draws(t, [HIT, HIT]);
  const first = actor(t, VINE, VINE.beside);
  await click(first, VINE);
  run(first, 11);
  const f = actor(t, VINE, VINE.beside);
  const full = locAt(VINE.id, VINE.at);
  assert.ok(full || locAt(VINE.empty, VINE.at));
  run(first, 3);
  assert.equal(herbs(first), 1);
  await click(f, VINE);
  run(f, 12);
  assert.equal(events(f, VINE, 0).length, 0);
  for (let i = 0; i < 100; i++) core.TaskManager.process();
  const packed = actor(t, VINE, VINE.beside);
  await click(packed, VINE);
  run(packed, 4);
  packed.player.getInventory().add(new core.Item(core.ItemIdentifiers.LOGS, 28), false);
  run(packed, 12);
  assert.equal(herbs(packed), 0);
  assert.ok(packed.messages.some((m) => /no room to store it/.test(m.text)));
  assert.equal(h.stage(packed), 1);
});
