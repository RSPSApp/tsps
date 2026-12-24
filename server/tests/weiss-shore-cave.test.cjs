// Run after `yarn build`: node --test tests/weiss-shore-cave.test.cjs
// Weiss from the boat, once Making Friends with My Arm is done. RSProx 91, 554, 1751 and 1767: the cave entrance on the shore
// (33329) fades to 2854,3941, and the broken fence (46815) is a one-tile squeeze between 2865 and 2866,3938.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "making_friends_with_my_arm";
const CAVE = 33329, FENCE = 46815, SHORE = [2849, 3968, 0], ABOVE = [2854, 3941, 0];

before(() => h.setup([[2858, 3966], [2866, 3938]], { definitions: true }));
after(() => h.teardown());

const tile = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];

test("the cleared cave takes the player from the shore to the fence, and the fence into Weiss and back", async (t) => {
  const f = h.actor(t, { stage: 200, at: SHORE, done: [] });
  await h.clickObject(f, CAVE, [2858, 3966]);
  h.ticks(f, 5);
  assert.deepEqual(tile(f), ABOVE);
  await h.clickObject(f, FENCE, [2866, 3938]);
  h.ticks(f, 12);
  assert.deepEqual(tile(f), [2866, 3938, 0]);
  await h.clickObject(f, FENCE, [2866, 3938]);
  h.ticks(f, 5);
  assert.deepEqual(tile(f), [2865, 3938, 0]);
});

test("the cleared passage returns through the town hole with the recorded fades", async (t) => {
  const f = h.actor(t, { stage: 200, at: SHORE, done: [] });
  const sender = f.player.getPacketSender();
  const send = sender.mountSubInterface.bind(sender);
  const fades = [];
  sender.mountSubInterface = (...args) => {
    for (const script of args[3]?.postScripts ?? []) if (script.scriptId === 948) fades.push(script.args);
    return send(...args);
  };
  await h.dispatch(f, { type: "object_option", id: CAVE, x: 2858, y: 3966, clickType: 1 });
  const arrival = new h.core.Location(...ABOVE);
  for (let i = 0; i < 16 && !f.player.getLocation().equals(arrival); i++) h.tick(f);
  assert.deepEqual(tile(f), ABOVE);
  await h.clickObject(f, 33227, [2853, 3943]);
  assert.deepEqual(tile(f), [2859, 3968, 0]);
  const crossing = [[0, 255, 0, 0, 15], [0, 0, 0, 255, 50]];
  assert.deepEqual(fades, [...crossing, ...crossing]);
});

test("both town approaches lead to the shore once mined and the quest cave beforehand", async (t) => {
  for (const [x, stage, to] of [[2853, 76, [2859, 3968, 0]], [2855, 200, [2859, 3968, 0]], [2854, 50, [2705, 5795, 0]]]) {
    const f = h.actor(t, { stage, at: [x, 3941, 0], done: [] });
    await h.clickObject(f, 33227, [2853, 3943]);
    assert.deepEqual(tile(f), to);
  }
});

test("the cave is no way through while it is blocked", async (t) => {
  const f = h.actor(t, { stage: 45, at: SHORE, done: [] });
  await h.clickObject(f, CAVE, [2858, 3966]);
  h.ticks(f, 5);
  assert.notDeepEqual(tile(f), ABOVE);
});

test("after the quest the cliff path is climbed both ways", async (t) => {
  const f = h.actor(t, { stage: 200, at: [2851, 3967, 0], done: [] });
  const climb = [
    [33184, [2852, 3965], [2852, 3964]], [33185, [2853, 3964], [2855, 3964]], [33328, [2854, 3962], [2853, 3961]],
    [33190, [2854, 3961], [2857, 3961]], [33191, [2859, 3961], [2859, 3960]], [33192, [2857, 3955], [2857, 3954]],
  ];
  for (const [id, at, to] of climb) {
    await h.clickObject(f, id, at);
    h.ticks(f, 4);
    assert.deepEqual(tile(f), [...to, 0], `up at ${id}`);
  }
  const down = [
    [33192, [2857, 3955], [2857, 3957]], [33191, [2859, 3961], [2859, 3962]], [33190, [2854, 3961], [2853, 3961]],
    [33327, [2853, 3962], [2855, 3964]], [33185, [2854, 3964], [2852, 3964]], [33184, [2852, 3965], [2852, 3966]],
  ];
  for (const [id, at, to] of down) {
    await h.clickObject(f, id, at);
    h.ticks(f, 4);
    assert.deepEqual(tile(f), [...to, 0], `down at ${id}`);
  }
});
