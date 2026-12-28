// Run after `yarn build`: node --test tests/eyes-of-glouphrie-singing-bowl.test.cjs
//
// Sing-crystal at the bowl (rsprox 310 t1773-1779): seq 4558, sound 8, the camera
// (2384,9812,400) -> (2388,9813,50) at 232/232 drifting to (2386,9810,400) at 1/1, and
// the saw's object box with cam_reset six ticks on. A logout, death or teleport mid-shot resets the camera.
// The song is picked in crystal singing's menu (CrystalSinging.plugin.js).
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

/** Sing-crystal, then the saw in the menu. */
async function sing(f) {
  assert.equal(open(f), true);
  const menu = f.player.getCreationMenu();
  assert.deepEqual(menu.getItems(), [SAW]);
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 1 }]);
  h.tick(f);
}

const resets = (f) => f.cam.filter((c) => c.name === "sendCameraReset").length;

function open(f) {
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
  await sing(f);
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
  h.ticks(f, 5);
  assert.equal(resets(f), 0);
  h.ticks(f, 1);
  assert.equal(resets(f), 1, "camera released with the box");
  assert.equal(h.shown(f).text, "With the help of the crystal bowl, you sing a beautiful song and shape the crystals.");
});

test("logging out during the singing shot resets the camera", async (t) => {
  const f = actor(t);
  await sing(f);
  PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.ok(f.cam.some((c) => c.name === "sendCameraReset"), "camera released on logout");
});

test("a player taken from the bowl mid-shot keeps the saw, gets the camera back and no box, and can sing again", async (t) => {
  const { Location, Item } = h.core;
  const away = {
    teleport: (player) => player.moveTo(new Location(3222, 3218, 0)),
    death: (player) => player.setHitpoints(0).appendDeath(),
  };
  for (const [name, leave] of Object.entries(away)) {
    const f = actor(t), { player } = f;
    await sing(f);
    leave(player);
    h.ticks(f, 12);
    if (name === "death") assert.ok(resets(f) >= 1, name); // the death resets it as well
    else assert.equal(resets(f), 1, name);
    assert.ok(!f.said.some(({ text }) => text.startsWith("With the help")), name);
    if (name === "death") continue; // what becomes of the items is the death's own
    assert.equal(player.getInventory().getAmount(SAW), 1, name);
    player.moveTo(new Location(2388, 9814, 0));
    player.getInventory().add(new Item(SEED, 1), false);
    h.ticks(f, 1);
    await sing(f);
    assert.equal(player.getInventory().getAmount(SAW), 2, name);
  }
});

test("a full pack has the saw in the seed's slot", async (t) => {
  const f = actor(t), inventory = f.player.getInventory();
  inventory.add(new h.core.Item(h.core.ItemIdentifiers.BUCKET, 27), false);
  assert.equal(inventory.getFreeSlots(), 0);
  await sing(f);
  assert.equal(inventory.getItems()[0].getId(), SAW);
  assert.equal(inventory.getFreeSlots(), 0);
});
