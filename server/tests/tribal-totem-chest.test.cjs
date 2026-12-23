// Run after `yarn build`: node --test tests/tribal-totem-chest.test.cjs
// Opening the totem chest with real packets, plugins, cache and map, against public rsprox.com recordings.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");

const CHEST = [2638, 3324];
const BESIDE = [2638, 3323, 1];
const CLOSED = 2709;
const OPEN = 2710;
const OPENING = "You open the chest.";
const BUSY_VARBIT = 12393;
let core;

before(async () => {
  h.key = "tribal_totem";
  await h.setup([CHEST]);
  core = h.core;
  // The server's order (Player.process): the player steps, then looks for an arrival. The harness looks first.
  h.tick = (f) => {
    f.tick++;
    core.World.processCycle++;
    core.TaskManager.process();
    for (const g of [f, ...(f.others ?? [])]) {
      g.tick = f.tick;
      g.connection.processTurnPackets();
      g.player.getMovementQueue().process();
      core.TaskManager.processWalkTo(g.player.getIndex());
      AreaManager.process(g.player);
      g.player.getSession().flushClient(core.World.processCycle);
      g.player.resetUpdating();
    }
  };
});
after(() => h.teardown());

const chestAt = (id) => core.MapObjects.get(id, new core.Location(...CHEST, 1), null);
function shut() {
  const open = chestAt(OPEN);
  if (!open) return;
  core.ObjectManager.deregister(open, true);
  core.ObjectManager.register(new core.GameObject(CLOSED, new core.Location(...CHEST, 1), open.getType(), open.getFace(), null), true);
}
function actor(t, at) {
  const f = h.actor(t, { stage: 4, at, done: [] });
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  h.ticks(f, 2);
  t.after(shut);
  return f;
}
const open = (f) => f.connection.dispatch([{ type: "object_option", id: CLOSED, x: CHEST[0], y: CHEST[1], clickType: 1 }]);
const messageTick = (f) => f.messages.find(({ text }) => text === OPENING)?.tick;
const animationTick = (f) => f.animations.find(({ id }) => id === 536)?.tick;
const busyCalls = (f, from) => f.calls.filter(({ name, args, tick }) => name === "sendVarbit" && args[0] === BUSY_VARBIT && tick >= from)
  .map(({ tick, args }) => [tick - from, args[1]]);

/** Ticks until `done`, at most ten; returns how many. */
function until(f, done) {
  for (let i = 1; i <= 10; i++) { h.tick(f); if (done()) return i; }
  assert.fail("never happened in ten ticks");
}

// rsprox.com 2276f7ac90cb4a36a739db56c2701ce4 ticks 681-684.
test("a player already beside the chest lifts the lid as the message shows", async (t) => {
  const f = actor(t, BESIDE);
  await open(f);
  until(f, () => messageTick(f));
  const at = f.tick;
  assert.equal(animationTick(f), at);
  assert.deepEqual(f.calls.filter(({ name, tick }) => name === "sendSoundEffect" && tick === at).map(({ args }) => args[0]), [52]);
  assert.ok(chestAt(CLOSED), "still shut on that tick");
  h.tick(f);
  assert.ok(chestAt(OPEN), "open one tick later");
  assert.deepEqual(busyCalls(f, at), []);
});

// rsprox.com 1b8a7d5f18914ed68a72fe7275a0ca5c ticks 5988-5991.
test("a player who walked up lifts the lid a tick after the message", async (t) => {
  const f = actor(t, [2638, 3320, 1]);
  await open(f);
  until(f, () => messageTick(f));
  const at = f.tick;
  assert.equal(animationTick(f), undefined);
  h.tick(f);
  assert.equal(animationTick(f), at + 1);
  assert.ok(chestAt(CLOSED));
  h.tick(f);
  assert.ok(chestAt(OPEN));
  assert.deepEqual(busyCalls(f, at), [[1, 1], [2, 0]]);
});

test("leaving, dying or logging out during the arrive delay leaves the chest shut", async (t) => {
  const ends = {
    teleport: (f) => f.player.moveTo(new core.Location(2790, 3182, 0)),
    death: (f) => f.player.setHitpoints(0),
    logout: (f) => core.World.getPlayers().remove(f.player),
  };
  for (const [name, end] of Object.entries(ends)) {
    const f = actor(t, [2638, 3320, 1]);
    await open(f);
    until(f, () => messageTick(f));
    end(f);
    h.ticks(f, 4);
    assert.equal(animationTick(f), undefined, name);
    assert.ok(chestAt(CLOSED), name);
    assert.deepEqual(busyCalls(f, 0).filter(([, value]) => value === 1), [], name);
  }
});

test("a click during the arrive delay is ignored, and two clicks in a tick open the chest once", async (t) => {
  const f = actor(t, [2638, 3320, 1]);
  await open(f);
  await open(f);
  until(f, () => messageTick(f));
  await f.connection.dispatch([{ type: "move", worldX: 2638, worldY: 3321, modifierFlags: 0 }]);
  h.ticks(f, 2);
  assert.ok(chestAt(OPEN));
  h.ticks(f, 3);
  assert.equal(f.messages.filter(({ text }) => text === OPENING).length, 1);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [2638, 3323]);
});

test("two players opening it a tick apart leave one open chest", async (t) => {
  const f = actor(t, [2638, 3320, 1]);
  const other = actor(t, BESIDE);
  f.others = [other];
  await open(f);
  until(f, () => messageTick(f));
  await open(other);
  h.ticks(f, 5);
  for (const who of [f, other]) assert.ok(animationTick(who), "both lift the lid");
  const standing = core.World.getObjects().filter((object) => object.getLocation().equals(new core.Location(...CHEST, 1)));
  assert.deepEqual(standing.map((object) => object.getId()), [OPEN]);
});
