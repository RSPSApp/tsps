// Run after `yarn build`: node --test tests/eyes-of-glouphrie-singing-bowl.test.cjs
//
// Sing-crystal at the bowl (rsprox 310 t1773-1779): seq 4558, sound 8, the camera
// (2384,9812,400) -> (2388,9813,50) at 232/232 drifting to (2386,9810,400) at 1/1, and
// the saw's object box with cam_reset six ticks on. A logout mid-shot resets the camera.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");

const BOWL = 17239;
const SEED = 9626, SAW = 9625;

before(async () => {
  h.key = "the_eyes_of_glouphrie";
  await h.setup([[2388, 9814]], { definitions: true });
});
after(() => h.teardown());

function recordCamera(f) {
  f.cam = [];
  const sender = f.player.getPacketSender();
  for (const name of ["sendCameraMoveTo", "sendCameraLookAt", "sendCameraReset", "sendSound"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { f.cam.push({ name, args }); return original(...args); };
  }
  return f;
}

function actor(t) {
  const f = recordCamera(h.actor(t, { stage: 1, at: [2388, 9814, 0], items: [SEED] }));
  return f;
}

function sing(f) {
  // emitObjectInteraction returns the handled boolean itself (true.handled is undefined), and
  // named dispatch keys off definition.getInteractions()[clickType - 1], not event.option:
  // clickType 1 is Inspect, so Sing-crystal takes its own index (2).
  const definition = h.core.ObjectDefinition.forId(BOWL);
  const clickType = definition.getInteractions().indexOf("Sing-crystal") + 1;
  return PM.emitObjectInteraction({
    player: f.player, objectId: BOWL, clickType, option: "Sing-crystal", handled: false,
    location: { x: 2388, y: 9813, z: 0 },
    definition,
    object: new h.core.GameObject(BOWL, new h.core.Location(2388, 9813, 0), 10, 3, null),
  });
}

test("singing the seed into a saw plays the captured shot and box, then resets", async (t) => {
  const f = actor(t);
  assert.equal(sing(f), true);
  assert.equal(f.player.getInventory().getAmount(SAW), 1);
  assert.equal(f.player.getInventory().getAmount(SEED), 0);
  assert.deepEqual(f.animations.map((a) => a.id), [4558]);
  assert.deepEqual(f.cam.map((c) => [c.name, ...c.args.slice(0, 3)]), [
    ["sendCameraMoveTo", 2384, 9812, 400],
    ["sendCameraLookAt", 2388, 9813, 50],
    ["sendCameraMoveTo", 2386, 9810, 400],
    ["sendCameraLookAt", 2388, 9813, 50],
    ["sendSound", 8, 1, 0],
  ]);
  assert.deepEqual(f.cam[0].args[3], { rate: 232, rate2: 232 });
  assert.deepEqual(f.cam[2].args[3], { rate: 1, rate2: 1 });
  h.ticks(f, 6);
  assert.ok(f.cam.some((c) => c.name === "sendCameraReset"), "camera released with the box");
  assert.equal(h.shown(f).text, "With the help of the crystal bowl, you sing a beautiful song and shape the crystals.");
});

test("logging out during the singing shot resets the camera", async (t) => {
  const f = actor(t);
  assert.equal(sing(f), true);
  PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.ok(f.cam.some((c) => c.name === "sendCameraReset"), "camera released on logout");
});
