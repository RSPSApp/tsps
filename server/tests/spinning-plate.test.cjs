// Spinning plate Spin (#783): rev 243 rsprox recordings: start_spinning_plate at the click and every 2 ticks
// (11 plays), stop_spinning_plate 22 ticks in and emote_cheer 3 ticks after that; no message.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const plugin = require("../plugins/items/SpinningPlate.plugin");

const PLATE = 4613, SPIN = 1902, STOP = 1904, CHEER = 862;
let handlers, logout, events;
const submitted = [];
class Task {
  constructor(delay) { this.delay = delay; this.stopped = false; }
  stop() { this.stopped = true; }
}
class CountdownTask { constructor(player, ticks, run) { this.ticks = ticks; this.run = run; this.stopped = false; } stop() { this.stopped = true; } }
function setup() {
  submitted.length = 0;
  events = {};
  plugin.register({
    core: {
      Task, CountdownTask, Animation: class { constructor(id) { this.id = id; } },
      CacheDefinitions: { getSeqId: (name) => ({ start_spinning_plate: SPIN, stop_spinning_plate: STOP, emote_cheer: CHEER })[name] },
      ItemIdentifiers: { SPINNING_PLATE: PLATE },
      TaskManager: { submit: (task) => submitted.push(task) },
    },
    onItemAction: (name, map) => { handlers = { name, ...map }; },
    onCustomEvent: (name, fn) => { events[name] = fn; },
    onPlayerLogout: (fn) => { logout = fn; },
  });
}
function fakePlayer() {
  const player = {
    played: [], plates: 1, x: 3200, busyNow: false, animation: null, generation: 0,
    isRegistered: () => true, getHitpoints: () => 10, busy() { return this.busyNow; },
    getIndex: () => 1, getAnimation() { return this.animation; }, getAnimationGeneration() { return this.generation; },
    performAnimation(a) { this.animation = a; this.generation++; this.played.push(a.id); },
    getLocation() { return { clone: () => ({ x: player.x }), equals: (o) => o.x === player.x }; },
    getInventory: () => ({ contains: () => player.plates > 0 }),
  };
  return player;
}

test("Spin plays 11 times 2 ticks apart, then stops 22 ticks in and cheers 3 ticks later", () => {
  setup();
  const player = fakePlayer();
  assert.equal(handlers.name, "Spinning plate");
  assert.equal(handlers.Spin({ player, itemId: PLATE }), true);
  assert.deepEqual(player.played, [SPIN]);
  const task = submitted[0];
  assert.equal(task.delay, 2);
  for (let tick = 2; tick <= 20; tick += 2) task.execute();
  assert.deepEqual(player.played, Array(11).fill(SPIN), "11 plays by tick 20");
  assert.equal(task.stopped, false);
  task.execute(); // tick 22
  assert.deepEqual(player.played.slice(11), [STOP]);
  assert.equal(task.stopped, true);
  const cheer = submitted[1];
  assert.equal(cheer.ticks, 3);
  cheer.run();
  assert.deepEqual(player.played.slice(11), [STOP, CHEER]);
});

test("it ends where it is when another animation replaces it, the player moves, or the plate is gone", () => {
  setup();
  const replaced = fakePlayer();
  handlers.Spin({ player: replaced, itemId: PLATE });
  replaced.performAnimation({ id: 99 }); replaced.played.pop();
  submitted[0].execute();
  assert.equal(submitted[0].stopped, true);
  assert.deepEqual(replaced.played, [SPIN], "no replay over the new animation");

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
  assert.equal(submitted.length, 3, "no stop or cheer follows an interrupted spin");
});

test("a cheer is skipped when the player acted after the stop", () => {
  setup();
  const player = fakePlayer();
  handlers.Spin({ player, itemId: PLATE });
  const task = submitted[0];
  for (let tick = 2; tick <= 22; tick += 2) task.execute();
  player.performAnimation({ id: 99 }); player.played.pop();
  submitted[1].run();
  assert.equal(player.played.includes(CHEER), false);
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

test("an item action or an emote ends the spin through the interaction events", () => {
  setup();
  const first = fakePlayer(), second = fakePlayer();
  handlers.Spin({ player: first, itemId: PLATE });
  handlers.Spin({ player: second, itemId: PLATE });
  events["player:interaction-cleared"]({ player: first });
  events["player:emote"]({ player: second });
  assert.equal(submitted[0].stopped, true);
  assert.equal(submitted[1].stopped, true);
});

test("an item action between the stop and the cheer cancels the cheer", () => {
  setup();
  const player = fakePlayer();
  handlers.Spin({ player, itemId: PLATE });
  for (let tick = 2; tick <= 22; tick += 2) submitted[0].execute();
  const cheer = submitted[1];
  events["player:interaction-cleared"]({ player });
  assert.equal(cheer.stopped, true, "the pending cheer is stopped");
  assert.equal(plugin._test.sessions.has(player), false);
  logout({ player });
  assert.equal(player.played.includes(CHEER), false);
});
