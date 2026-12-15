// Spinning plate Spin (#783): rev 243 rsprox recording: start_spinning_plate at the click and again every
// 2 ticks, no message, until the player does something else.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const plugin = require("../plugins/items/SpinningPlate.plugin");

const PLATE = 4613, SEQ = 1902;
let handlers, logout;
const submitted = [];
class Task {
  constructor(delay) { this.delay = delay; this.stopped = false; }
  stop() { this.stopped = true; }
}
function setup() {
  submitted.length = 0;
  plugin.register({
    core: {
      Task, Animation: class { constructor(id) { this.id = id; } },
      CacheDefinitions: { getSeqId: (name) => (name === "start_spinning_plate" ? SEQ : -1) },
      ItemIdentifiers: { SPINNING_PLATE: PLATE },
      TaskManager: { submit: (task) => submitted.push(task) },
    },
    onItemAction: (name, map) => { handlers = { name, ...map }; },
    onPlayerLogout: (fn) => { logout = fn; },
  });
}
function fakePlayer() {
  const player = {
    played: [], plates: 1, x: 3200, busyNow: false, animation: null,
    isRegistered: () => true, getHitpoints: () => 10, busy() { return this.busyNow; },
    getIndex: () => 1, getAnimation() { return this.animation; },
    performAnimation(a) { this.animation = a; this.played.push(a.id); },
    getLocation() { return { clone: () => ({ x: player.x }), equals: (o) => o.x === player.x }; },
    getInventory: () => ({ contains: () => player.plates > 0 }),
  };
  return player;
}

test("Spin plays the sequence at once and every 2 ticks, with no message", () => {
  setup();
  const player = fakePlayer();
  assert.equal(handlers.name, "Spinning plate");
  assert.equal(handlers.Spin({ player, itemId: PLATE }), true);
  assert.deepEqual(player.played, [SEQ]);
  const task = submitted[0];
  assert.equal(task.delay, 2);
  task.execute(); task.execute();
  assert.deepEqual(player.played, [SEQ, SEQ, SEQ]);
  assert.equal(task.stopped, false);
});

test("it ends when another animation replaces it, the player moves, or the plate is gone", () => {
  setup();
  const replaced = fakePlayer();
  handlers.Spin({ player: replaced, itemId: PLATE });
  replaced.animation = { id: 99 };
  submitted[0].execute();
  assert.equal(submitted[0].stopped, true);
  assert.deepEqual(replaced.played, [SEQ], "no replay over the new animation");

  const walked = fakePlayer();
  handlers.Spin({ player: walked, itemId: PLATE });
  walked.x++;
  submitted[1].execute();
  assert.equal(submitted[1].stopped, true);

  const dropped = fakePlayer();
  handlers.Spin({ player: dropped, itemId: PLATE });
  dropped.plates = 0;
  submitted[2].execute();
  assert.equal(submitted[2].stopped, true);
});

test("spinning again restarts it, and logging out ends it; other items fall through", () => {
  setup();
  const player = fakePlayer();
  handlers.Spin({ player, itemId: PLATE });
  handlers.Spin({ player, itemId: PLATE });
  assert.equal(submitted[0].stopped, true);
  assert.equal(submitted[1].stopped, false);
  logout({ player });
  assert.equal(submitted[1].stopped, true);
  assert.equal(handlers.Spin({ player, itemId: 1 }), false);
});
