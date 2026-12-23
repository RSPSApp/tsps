// Run after `yarn build`: node --test tests/dwarf-cannon-mudpile.test.cjs
//
// Climbing the goblin cave's mud pile (rsprox.com 835c79e45b2b4b4780a9079678645039 t5358-5362,
// a1f3b1aef1b04ca39ea2dc302b13ceec t2856-2860; both ran up to it from (2616, 9801)): the reach-for-ladder animation
// 2 ticks after the last step, and outside a tick later. Real packets, plugins, cache and map. A tick steps the
// player before it looks for an arrival, as Player.process does (the shared harness looks first, which hides a tick).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");

const MUDPILE = { type: "object_option", id: 13, x: 2621, y: 9796, clickType: 1 };
const BESIDE = "2620,9797,0";
const OUTSIDE = "2623,3391,0";
const LUMBRIDGE = [3222, 3218, 0];
const CLIMB = 828;
let core;
before(async () => {
  h.key = "dwarf_cannon";
  await h.setup([[2621, 9796], [2623, 3391]]);
  core = h.core;
});
after(() => h.teardown());

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()].join();
const climbs = (f) => f.animations.filter(({ id }) => id === CLIMB).map(({ tick }) => tick);
const held = (f) => f.player.getMovementQueue().isMovementBlocked();
const click = (f) => f.connection.dispatch([MUDPILE]);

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
    if (at(f) !== f.steps.at(-1)?.at) f.steps.push({ tick: f.tick, at: at(f) });
    f.player.resetUpdating();
  }
}

function actor(t, from) {
  const f = h.actor(t, { at: from, done: [] });
  f.steps = [];
  f.player.setAttribute("dwarf-cannon:stage-schema", 1);
  h.quest().setStage(f.player, 6);
  tick(f, 6); // a fresh login is busy for its first ticks
  return f;
}
const reached = (f, tile) => f.steps.find((step) => step.at === tile)?.tick;

test("running up to it: the animation 2 ticks after the last step, outside a tick later", async (t) => {
  const f = actor(t, [2616, 9801, 0]);
  f.player.setRunning(true);
  await click(f);
  tick(f, 12);
  const step = reached(f, BESIDE);
  assert.ok(step, "it stops beside the pile");
  assert.deepEqual(climbs(f), [step + 2]);
  assert.equal(reached(f, OUTSIDE), step + 3);
  assert.equal(held(f), false);
});

test("a second click during the climb changes nothing", async (t) => {
  const f = actor(t, [2620, 9797, 0]);
  await click(f);
  tick(f);
  const clicked = f.tick;
  await click(f);
  tick(f, 8);
  assert.deepEqual(climbs(f), [clicked + 1]);
  assert.equal(reached(f, OUTSIDE), clicked + 2);
  assert.equal(held(f), false);
});

test("a walk click during the climb is ignored", async (t) => {
  const f = actor(t, [2620, 9797, 0]);
  await click(f);
  tick(f);
  await f.connection.dispatch([{ type: "move", worldX: 2618, worldY: 9799, modifierFlags: 0, run: false }]);
  tick(f, 6);
  assert.deepEqual(f.steps.map((step) => step.at), [BESIDE, OUTSIDE]);
});

const interrupts = {
  "a teleport": (f) => f.player.moveTo(new core.Location(...LUMBRIDGE)),
  "a death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  "a logout": (f) => {
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    f.player.setRegistered(false);
    core.TaskManager.cancelTasks(f.player.getIndex());
  },
};
for (const [name, interrupt] of Object.entries(interrupts)) {
  test(`${name} during the climb: the player isn't taken outside`, async (t) => {
    const f = actor(t, [2620, 9797, 0]);
    await click(f);
    tick(f);
    interrupt(f);
    tick(f, 4);
    assert.equal(reached(f, OUTSIDE), undefined);
    if (name === "a teleport") assert.equal(held(f), false, "free to walk where they landed");
  });
}

test("the player's own tasks being cancelled leaves no hold behind", async (t) => {
  const f = actor(t, [2620, 9797, 0]);
  await click(f);
  tick(f);
  assert.equal(held(f), true);
  core.TaskManager.cancelTasks(f.player);
  tick(f, 4);
  assert.equal(held(f), false);
  assert.equal(at(f), OUTSIDE);
});
