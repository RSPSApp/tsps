// Run after `yarn build`: node --test tests/garden-of-death-vines.test.cjs
// The Garden of Death: cutting the vines and squeezing through them, against public rsprox.com recordings.
// Real packets, plugins, cache and map (tests/quest-capture-harness.cjs).
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");

const VINES = { id: 46437, on: [1375, 10024] }, ROPE = { id: 46330, on: [1374, 10033] };
const NORTH = [1375, 10025], SOUTH = [1375, 10024];
const BUSY_VARBIT = 12393, SQUEEZE_SOUND = 2489, CLIMB_UP = 828;
const LINE = "You squeeze through the vines.";
let core;

before(async () => {
  h.key = "the_garden_of_death";
  await h.setup([VINES.on, [1364, 3636]]);
  core = h.core;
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

function actor(t, at, stage = 24) {
  const f = h.actor(t, { stage, at: [...at, 0], done: [] });
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  h.ticks(f, 3);
  f.calls.length = f.animations.length = 0;
  f.stepped = undefined;
  return f;
}
const click = (f, { id, on: [x, y] }) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY()]; };
const lines = (f) => f.messages.filter(({ text }) => text === LINE);
const busy = (f, from) => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === BUSY_VARBIT).map(({ tick, args }) => [tick - from, args[1]]);
const sounds = (f) => f.calls.filter(({ name, args }) => name === "sendSoundEffect" && args[0] === SQUEEZE_SOUND).length;
/** Clicks the vines and runs until the squeeze; returns its tick. */
async function squeeze(f) {
  await click(f, VINES);
  for (let i = 0; i < 15; i++) {
    h.tick(f);
    if (lines(f).length) return f.tick;
  }
  assert.fail(`never squeezed, player at ${at(f)}`);
}

// 68af9cfd t7419-7424, 55232d01 t813-818; also cb452112 t2325-2327, 25ba13c3 t4026-4028, e17a0b04 t4553-4555.
for (const [name, from, to] of [["south", [1375, 10022], NORTH], ["north", [1375, 10028], SOUTH]]) {
  test(`walked up from the ${name}: two ticks after the last step, busy from that tick to the third after it`, async (t) => {
    const f = actor(t, from);
    const began = await squeeze(f);
    assert.equal(began, f.stepped + 2);
    assert.equal(sounds(f), 1);
    h.ticks(f, 6);
    assert.deepEqual(at(f), to);
    assert.deepEqual(busy(f, began), [[0, 1], [3, 0]]);
  });
}

// 68af9cfd t7332-7335, 4dfe341f t1895-1898 and t1992-1995, 55232d01 t735-738.
for (const [name, from, to] of [["north", NORTH, SOUTH], ["south", SOUTH, NORTH]]) {
  test(`already beside the vines on the ${name}: at once, busy from the next tick to the third`, async (t) => {
    const f = actor(t, from), clicked = f.tick;
    const began = await squeeze(f);
    assert.equal(began, clicked + 1);
    h.ticks(f, 6);
    assert.deepEqual(at(f), to);
    assert.deepEqual(busy(f, began), [[1, 1], [3, 0]]);
  });
}

// 68af9cfd t7421-7433: the rope clicked two and three ticks after the squeeze does nothing, and works later.
test("clicks during the squeeze do nothing: the rope, a walk, the vines again", async (t) => {
  const f = actor(t, [1375, 10022]);
  const began = await squeeze(f);
  await click(f, VINES);
  h.tick(f);
  await f.connection.dispatch([{ type: "move", worldX: 1375, worldY: 10029, modifierFlags: 0 }]);
  h.tick(f);
  await click(f, ROPE);
  h.tick(f);
  assert.equal(f.tick, began + 3);
  h.ticks(f, 6);
  assert.deepEqual(at(f), NORTH);
  assert.equal(lines(f).length, 1);
  await click(f, ROPE);
  for (let i = 0; i < 12 && !f.animations.some(({ id }) => id === CLIMB_UP); i++) h.tick(f);
  h.ticks(f, 2);
  assert.deepEqual(at(f), [1364, 3636]);
});

// Half a second and more of holding a movement key, enough for a tile and a half. FreeMovement times it by the clock, which stands in here.
let clock = 1e6, seq = 0;
async function holdKey(t, f, dy) {
  t.mock.method(performance, "now", () => clock);
  for (let i = 0; i < 14; i++) {
    clock += 40;
    await f.connection.dispatch([{ type: "movement_input", seq: ++seq, dx: 0, dy, rotation: 0, duration: 40, active: true, running: false }]);
  }
}
for (const after of [0, 1, 2]) {
  test(`movement keys ${after} ticks after the squeeze do not move the player, and do from the third`, async (t) => {
    for (const [from, to, dy] of [[SOUTH, NORTH, 1], [NORTH, SOUTH, -1]]) {
      const f = actor(t, from);
      const began = await squeeze(f);
      h.ticks(f, after);
      await holdKey(t, f, dy);
      h.ticks(f, 3 - after);
      assert.deepEqual(at(f), to);
      assert.deepEqual(busy(f, began), [[1, 1], [3, 0]]);
      await holdKey(t, f, dy);
      assert.deepEqual(at(f), [1375, to[1] + dy]);
    }
  });
}

test("gone before or during the squeeze: nothing follows the player", async (t) => {
  const away = [1375, 10032];
  const leave = {
    teleport: (f) => f.player.moveTo(new core.Location(...away, 0)),
    death: (f) => f.player.setHitpoints(0),
    logout: (f) => { h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }); core.World.getPlayers().remove(f.player); },
  };
  for (const [how, run] of Object.entries(leave)) {
    let f = actor(t, [1375, 10022]);
    await click(f, VINES);
    for (let i = 0; i < 15 && !(f.stepped < f.tick); i++) h.tick(f);
    run(f);
    h.ticks(f, 3);
    assert.equal(lines(f).length, 0, `${how} during the arrive delay`);

    f = actor(t, NORTH);
    const began = await squeeze(f);
    h.tick(f);
    run(f);
    h.ticks(f, 1);
    if (how === "teleport") {
      // Not held where the vines are not.
      await f.connection.dispatch([{ type: "move", worldX: 1375, worldY: 10030, modifierFlags: 0 }]);
      h.ticks(f, 3);
      assert.deepEqual(at(f), [1375, 10030]);
    } else h.ticks(f, 3);
    // The logout itself clears the varbit; nothing is sent after it.
    assert.deepEqual(busy(f, began).filter(([tick]) => tick > 1), how === "logout" ? [] : [[3, 0]], how);
  }
});

// 68af9cfd t7318-7321, 55232d01 t726-729, 25ba13c3 t3932-3935: the cutting ends with the line, where it would go on for 14 ticks.
test("cutting the vines ends with the line, three ticks in", async (t) => {
  const f = actor(t, NORTH, 22);
  f.player.getInventory().adds(core.ItemIdentifiers.SECATEURS, 1);
  await click(f, VINES);
  let line = null;
  for (let i = 0; i < 8; i++) {
    h.tick(f);
    if (line === null && h.shown(f)?.text === "You cut through the vines.") line = f.tick;
  }
  assert.deepEqual(f.animations.map(({ id }) => id), [2275, core.Animation.DEFAULT_RESET_ANIMATION.getId()]);
  assert.equal(f.animations[1].tick - f.animations[0].tick, 3);
  assert.equal(line, f.animations[1].tick, "with the line");
  assert.equal(h.stage(f), 24);
});
