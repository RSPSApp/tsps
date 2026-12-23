// Run after `yarn build`: node --test tests/garden-of-death-arrive.test.cjs
// The Garden of Death's tent, holes, ropes and tablet tables: live's arrive delay, against public rsprox.com recordings.
// Real packets, plugins, cache and map (tests/quest-capture-harness.cjs).
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");

const BUSY_VARBIT = 12393, CLIMB_DOWN = 827, CLIMB_UP = 828, TAKE_SOUND = 2582;
let core, I;

before(async () => {
  h.key = "the_garden_of_death";
  await h.setup([[1308, 3467], [1309, 9867], [1364, 3637], [1375, 10032], [1314, 3617], [1296, 10033], [1450, 3511], [1456, 9824]]);
  core = h.core;
  I = core.ItemIdentifiers;
  // The server's order (Player.process): the player steps, then looks for an arrival. The harness looks first.
  h.tick = (f) => {
    f.tick++;
    core.World.processCycle++;
    core.TaskManager.process();
    f.connection.processTurnPackets();
    const from = f.player.getLocation().clone();
    f.player.getMovementQueue().process();
    if (!f.player.getLocation().equals(from)) f.stepped = f.tick;
    core.TaskManager.processWalkTo(f.player.getIndex());
    AreaManager.process(f.player);
    f.player.getSession().flushClient(core.World.processCycle);
    f.player.resetUpdating();
  };
});
after(() => h.teardown());

// `walk`: where the recorded player came from (4dfe341f), `beside`: where the op was done from.
const CLIMBS = [
  { name: "hole 1", id: 46326, on: [1308, 3467], walk: [1312, 3471], beside: [1309, 3469], to: [1309, 9869], animation: CLIMB_DOWN, stage: 4, sent: 6 },
  { name: "rope 1", id: 46327, on: [1309, 9867], walk: [1310, 9873], beside: [1310, 9869], to: [1309, 3469], animation: CLIMB_UP, stage: 16, sent: 16 },
  { name: "hole 2", id: 46434, on: [1364, 3637], walk: [1367, 3639], beside: [1364, 3636], to: [1375, 10032], animation: CLIMB_DOWN, stage: 16, sent: 20 },
  { name: "rope 2", id: 46330, on: [1374, 10033], walk: [1375, 10029], beside: [1375, 10032], to: [1364, 3636], animation: CLIMB_UP, stage: 30, sent: 30 },
  { name: "hole 3", id: 46435, on: [1314, 3617], walk: [1313, 3614], beside: [1315, 3617], to: [1296, 10033], animation: CLIMB_DOWN, stage: 30, sent: 34 },
  { name: "rope 3", id: 46333, on: [1294, 10033], walk: [1300, 10033], beside: [1296, 10033], to: [1315, 3617], animation: CLIMB_UP, stage: 40, sent: 40 },
  { name: "hole 4", id: 46436, on: [1450, 3511], walk: [1445, 3513], beside: [1449, 3511], to: [1456, 9824], animation: CLIMB_DOWN, stage: 40, sent: 44 },
  { name: "rope 4", id: 46336, on: [1457, 9823], walk: [1452, 9823], beside: [1456, 9824], to: [1449, 3511], animation: CLIMB_UP, stage: 56, sent: 56 },
];
const TABLES = [
  { name: "table 1", id: 46376, on: [1306, 9885], walk: [1309, 9881], beside: [1307, 9884], stage: 6, sent: 8 },
  { name: "table 2", id: 46377, on: [1373, 10014], walk: [1376, 10017], beside: [1374, 10015], stage: 24, sent: 26 },
  { name: "table 3", id: 46378, on: [1311, 10018], walk: [1308, 10022], beside: [1311, 10019], stage: 34, sent: 36 },
  { name: "table 4", id: 46379, on: [1440, 9816], walk: [1442, 9821], beside: [1441, 9817], stage: 44, sent: 46 },
];
const TENT = { id: 46324, on: [1313, 3469], walk: [1310, 3473], beside: [1313, 3472] };

function actor(t, stage, at, items = []) {
  const f = h.actor(t, { stage, at: [...at, 0], items, done: [] });
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  h.ticks(f, 3);
  f.calls.length = f.animations.length = 0;
  f.stepped = undefined;
  return f;
}
const click = (f, { id, on: [x, y] }) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY()]; };
const animated = (f, id) => f.animations.find((entry) => entry.id === id)?.tick;
const busy = (f) => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === BUSY_VARBIT).map(({ tick, args }) => [tick, args[1]]);
const found = (f) => f.calls.find(({ name, args }) => name === "sendSoundEffect" && args[0] === TAKE_SOUND)?.tick;
/** Clicks and runs until `done`; returns that tick. */
async function acts(f, scene, done) {
  await click(f, scene);
  for (let i = 0; i < 15; i++) {
    h.tick(f);
    if (done(f)) return f.tick;
  }
  assert.fail(`${scene.name}: never acted, player at ${at(f)}`);
}
/** Clicks a scene from its walk tile and stops on the tick the player arrives. */
async function arrive(t, scene, items) {
  const f = actor(t, scene.stage, scene.walk, items);
  await click(f, scene);
  for (let i = 0; i < 15; i++) {
    h.tick(f);
    if (f.stepped !== undefined && f.stepped < f.tick) return f; // the tick after the last step: main acted on it
  }
  assert.fail(`${scene.name}: never arrived`);
}

/** Walks to the tile beside a scene, stands there for one tick and clicks: the recorded standstill. */
async function stood(t, scene) {
  const f = actor(t, scene.stage, scene.walk);
  await f.connection.dispatch([{ type: "move", worldX: scene.beside[0], worldY: scene.beside[1], modifierFlags: 0 }]);
  for (let i = 0; i < 15 && !(f.stepped < f.tick); i++) h.tick(f);
  assert.equal(f.stepped, f.tick - 1, scene.name);
  assert.deepEqual(at(f), scene.beside, scene.name);
  return f;
}

for (const scene of CLIMBS) {
  // Walked up: 4dfe341f t1602-1605 and t1741-1744, 68af9cfd t7023-7026. Standing: 55232d01 t602-603, t904-906, t1071-1073.
  test(`${scene.name}: two ticks after the last step, at once from beside it, and the move a tick later`, async (t) => {
    let f = actor(t, scene.stage, scene.walk);
    let began = await acts(f, scene, (g) => animated(g, scene.animation));
    assert.equal(began, f.stepped + 2);
    assert.equal(h.stage(f), scene.sent, "the stage on the climb's tick");
    assert.deepEqual(busy(f), [[began, 1]]);
    h.tick(f);
    assert.deepEqual(at(f), scene.to);
    assert.deepEqual(busy(f), [[began, 1], [began + 1, 0]]);

    f = actor(t, scene.stage, scene.beside);
    const from = f.tick;
    began = await acts(f, scene, (g) => animated(g, scene.animation));
    assert.equal(began, from + 1);
    assert.equal(f.stepped, undefined);
    assert.equal(h.stage(f), scene.sent);
    h.tick(f);
    assert.deepEqual(at(f), scene.to);
    assert.deepEqual(busy(f), []);
  });
}

for (const scene of TABLES) {
  // Walked up: 4dfe341f t1618-1620, t1909-1911, t2105-2107, t2378-2380; clicked the tick after the last step: 55232d01 t507-509, t748-750.
  // Standing: 55232d01 t924-926 and t1089-1091, where live handles the click a tick late, once the player has stood still.
  test(`${scene.name}: the tablet two ticks after the last step, at once from beside it`, async (t) => {
    let f = actor(t, scene.stage, scene.walk);
    assert.equal(await acts(f, scene, found), f.stepped + 2);
    assert.equal(h.stage(f), scene.sent);
    f = actor(t, scene.stage, scene.beside);
    const from = f.tick;
    assert.equal(await acts(f, scene, found), from + 1);
    assert.equal(h.stage(f), scene.sent);
    f = await stood(t, scene);
    assert.equal(await acts(f, scene, found), f.stepped + 2, "stood for one tick");
  });
}

// Walked up: 4dfe341f t1579-1581; clicked the tick after the last step: 55232d01 t468-470.
// Standing: 615b1743 t12269-12271, the last step, a tick without one, then the click and the menu together.
test("the tent asks two ticks after the last step, at once from beside it", async (t) => {
  let f = actor(t, 0, TENT.walk);
  assert.equal(await acts(f, TENT, h.shown), f.stepped + 2);
  assert.equal(h.shown(f).title, "Start The Garden of Death quest?");
  f = actor(t, 0, TENT.beside);
  const from = f.tick;
  assert.equal(await acts(f, TENT, h.shown), from + 1);
  f = await stood(t, { ...TENT, name: "tent", stage: 0 });
  assert.equal(await acts(f, TENT, h.shown), f.stepped + 2, "stood for one tick");
});

const LEAVE = {
  teleport: (f) => f.player.moveTo(new core.Location(3222, 3218, 0)),
  death: (f) => f.player.setHitpoints(0),
  logout: (f) => core.World.getPlayers().remove(f.player),
};

test("gone during the arrive delay: no climb, no tablet, no stage", async (t) => {
  for (const [how, leave] of Object.entries(LEAVE)) {
    for (const scene of [CLIMBS[0], CLIMBS[1], TABLES[0]]) {
      const f = await arrive(t, scene);
      leave(f);
      const where = at(f);
      h.ticks(f, 4);
      assert.equal(h.stage(f), scene.stage, `${scene.name}, ${how}`);
      assert.deepEqual(f.animations.filter(({ id }) => id === scene.animation), []);
      assert.equal(found(f), undefined);
      assert.deepEqual(at(f), where);
    }
  }
});

test("gone during the climb: no move, and the player can walk again (after the respawn, if it was a death)", async (t) => {
  for (const [how, leave] of Object.entries({ teleport: LEAVE.teleport, death: LEAVE.death, logout: (f) => h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }) })) {
    for (const scene of [CLIMBS[0], CLIMBS[1]]) {
      const f = actor(t, scene.stage, scene.walk);
      await acts(f, scene, (g) => animated(g, scene.animation));
      leave(f);
      const where = at(f);
      h.ticks(f, 3);
      assert.deepEqual(at(f), where, `${scene.name}, ${how}`);
      // A dying player stays held until the respawn, as any death does.
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), how === "death", how);
      if (how !== "death") continue;
      h.ticks(f, 10);
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "respawned");
    }
  }
});

test("a walk or a second click during the arrive delay changes nothing", async (t) => {
  for (const [how, packet] of Object.entries({
    walk: (scene) => ({ type: "move", worldX: scene.walk[0], worldY: scene.walk[1], modifierFlags: 0 }),
    click: ({ id, on: [x, y] }) => ({ type: "object_option", id, x, y, clickType: 1 }),
  })) {
    for (const scene of [CLIMBS[0], CLIMBS[1]]) {
      const f = await arrive(t, scene);
      await f.connection.dispatch([packet(scene), packet(scene)]);
      h.ticks(f, 5);
      assert.deepEqual(at(f), scene.to, `${scene.name}, ${how}`);
      assert.equal(f.animations.filter(({ id }) => id === scene.animation).length, 1);
    }
    const f = await arrive(t, TABLES[0]);
    await f.connection.dispatch([packet(TABLES[0])]);
    h.ticks(f, 5);
    assert.equal(f.player.getInventory().getAmount(I.STONE_TABLET_6), 1, how);
    assert.equal(h.stage(f), TABLES[0].sent);
  }
});
