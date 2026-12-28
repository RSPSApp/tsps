// Run after `yarn build`: node --test tests/sea-slug-arrive.test.cjs
// Sea Slug: the ticks from a click (or from the last step up to it) to the loose panel's kick and to the crane's fade,
// against seven rsprox.com recordings (revisions 241 to 243, normal worlds), which agree. Real packets, real plugins,
// cache and map. A tick steps the player before it looks for an arrival, as Player.process does (the shared harness
// looks first, which hides a tick).
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");

const PANEL = [18251, 2768, 3289];
const PANEL_TILE = [2768, 3288, 1];
const CRANE = [18327, 2770, 3287];
const CONTROLS = [2772, 3291, 1];
const DOOR = 18168; // Kennith's cabin
const KICK = 4804;
const LUMBRIDGE = [3222, 3218, 0];
let core;

before(async () => {
  h.key = "sea_slug";
  await h.setup([[2768, 3288]], { definitions: true });
  core = h.core;
  const door = [...core.MapObjects.mapObjects.values()].flat().find((object) => {
    const at = object.getLocation();
    return object.getId() === DOOR && at.getX() === 2767 && at.getY() === 3285 && at.getZ() === 1;
  });
  core.ObjectManager.deregister(door, true); // open, as the recordings have it
});
after(() => h.teardown());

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
    const where = at(f).join();
    if (where !== f.steps.at(-1)?.at) f.steps.push({ tick: f.tick, at: where });
    f.player.resetUpdating();
  }
}
const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const click = (f, [id, x, y]) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
const move = (f, [x, y]) => f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0, run: false }]);
const kicks = (f) => f.animations.filter(({ id }) => id === KICK).map((animation) => animation.tick);
const kickLines = (f) => f.messages.filter(({ text }) => /loose panel|rotten and crumbles|leaving an opening/.test(text)).length;
const arrived = (f, tile) => f.steps.find((step) => step.at === tile.join())?.tick;
const blocked = (f) => f.player.getMovementQueue().isMovementBlocked();

function actor(t, stage, tile) {
  const f = h.actor(t, { stage, at: tile, done: [] });
  f.steps = [];
  f.fades = [];
  const sender = f.player.getPacketSender();
  const mount = sender.mountSubInterface.bind(sender);
  sender.mountSubInterface = (...args) => {
    if (args[1] === 174) f.fades.push(f.tick);
    return mount(...args);
  };
  tick(f, 6); // a fresh login is busy for its first ticks
  f.start = f.tick;
  return f;
}
const LEAVE = {
  "a teleport": (f) => core.TeleportHandler.teleport(f.player, new core.Location(...LUMBRIDGE), core.TeleportType.NORMAL, false),
  "being moved": (f) => f.player.moveTo(new core.Location(...LUMBRIDGE)),
  "a death": (f) => f.player.appendDeath(),
  // As World removes one: the logout event, then the player and their walk are gone.
  "a logout": (f) => {
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    f.player.setRegistered(false);
    core.TaskManager.cancelTasks(f.player.getIndex());
  },
};

// 86c02ac8957541919d5ae5831030ae45 t1089-1091, 342140e743014fd5a3a74fe34409a832 t5202-5204,
// 53fafec2fb674c3eb73e5a90199f92af t25413-25415, dc66ff420374457db30ec0894ac9cf87 t14192-14194,
// ae23b865e17a4b718e37223966290dda t1035-1037.
test("walking up to the loose panel, the kick comes two ticks after the last step", async (t) => {
  for (const from of [[2768, 3287, 1], [2768, 3286, 1], [2767, 3285, 1]]) {
    const f = actor(t, 8, from);
    await click(f, PANEL);
    tick(f, 14);
    assert.deepEqual(kicks(f), [arrived(f, PANEL_TILE) + 2], from.join());
    assert.equal(h.stage(f), 9);
    assert.equal(blocked(f), false);
  }
});

/** Walks onto `tile` beside the panel, stands there `still` ticks, then clicks it. */
async function clickAfterStep(t, from, tile, still) {
  const f = actor(t, 8, from);
  f.faced = [];
  const face = f.player.setPositionToFace.bind(f.player);
  f.player.setPositionToFace = (position, ...rest) => {
    if (position?.getX() === PANEL[1] && position.getY() === PANEL[2]) f.faced.push(f.tick);
    return face(position, ...rest);
  };
  await move(f, tile);
  for (let i = 0; i < 5 && !arrived(f, tile); i++) tick(f);
  const step = arrived(f, tile);
  assert.equal(step, f.tick, "just stepped there");
  tick(f, still);
  await click(f, PANEL);
  tick(f, 10);
  assert.equal(kickLines(f), 3);
  assert.equal(h.stage(f), 9);
  return { faced: f.faced[0] - step, kicked: kicks(f).map((at) => at - step) };
}

// 82ae8a2e56814a0a9da1d437506f487b: last step t762, click and facing t763, kick t764.
test("clicked the tick after the last step, the player faces the panel at once and kicks a tick later", async (t) => {
  assert.deepEqual(await clickAfterStep(t, [2769, 3288, 1], [2769, 3289, 1], 0), { faced: 1, kicked: [2] });
});

// 961aabd82f464a089db149b78f3ab163: last step t2185, still at t2186, facing and kick t2187.
test("clicked after a tick of standing still, the facing and the kick share a tick", async (t) => {
  assert.deepEqual(await clickAfterStep(t, [2769, 3288, 1], [2769, 3289, 1], 1), { faced: 2, kicked: [2] });
});

test("standing at the panel for longer, the kick comes with the click's own turn, and a second click does nothing", async (t) => {
  const f = actor(t, 8, PANEL_TILE);
  await click(f, PANEL);
  tick(f);
  assert.deepEqual(kicks(f), [f.start + 1]);
  await click(f, PANEL);
  tick(f, 8);
  assert.equal(kicks(f).length, 1);
  assert.equal(kickLines(f), 3);
  assert.equal(h.stage(f), 9);
});

test("two clicks in one tick, or a walk click in the delay, still kick once", async (t) => {
  const twice = actor(t, 8, [2768, 3287, 1]);
  await click(twice, PANEL);
  await click(twice, PANEL);
  tick(twice, 12);
  assert.equal(kicks(twice).length, 1);
  assert.equal(kickLines(twice), 3);

  const walked = actor(t, 8, [2768, 3287, 1]);
  await click(walked, PANEL);
  tick(walked, 2); // the last step, then the delay
  assert.deepEqual(kicks(walked), []);
  await move(walked, [2768, 3286]);
  tick(walked, 10);
  assert.equal(kicks(walked).length, 1, "input in the delay is ignored");
  assert.equal(h.stage(walked), 9);
});

for (const [how, leave] of Object.entries(LEAVE)) {
  test(`${how} before or during the kick stops it there: no line follows and the quest stays put`, async (t) => {
    for (const ticks of [1, 2, 3, 5]) { // the last step, the delay, the kick, between its lines
      const f = actor(t, 8, [2768, 3287, 1]);
      await click(f, PANEL);
      tick(f, ticks);
      await leave(f);
      // The teleport's own animation runs first: the kick goes on until it has moved the player.
      for (let i = 0; i < 12 && how === "a teleport" && at(f)[1] > 3230; i++) tick(f);
      const [lines, stage] = [kickLines(f), h.stage(f)];
      if (how !== "a teleport") assert.equal(stage, 8, `${ticks}`);
      tick(f, 14);
      assert.deepEqual([kickLines(f), h.stage(f)], [lines, stage], `${ticks}`);
      if (how !== "a logout") assert.equal(blocked(f), false, `${ticks}: free`);
    }
  });
}

// 82ae8a2e56814a0a9da1d437506f487b t805-806, 961aabd82f464a089db149b78f3ab163 t2236-2237,
// dc66ff420374457db30ec0894ac9cf87 t14244-14245; walked up 53fafec2fb674c3eb73e5a90199f92af t25470-25472.
test("on the crane's controls the screen fades the tick after the click, or two after the last step onto them", async (t) => {
  const standing = actor(t, 10, CONTROLS);
  await click(standing, CRANE);
  tick(standing, 4);
  assert.deepEqual(standing.fades, [standing.start + 2]);
  assert.deepEqual(at(standing), CONTROLS);

  const walked = actor(t, 10, [2772, 3292, 1]);
  await click(walked, CRANE);
  tick(walked, 4);
  assert.deepEqual(walked.fades, [arrived(walked, CONTROLS) + 2]);
});

// ae23b865e17a4b718e37223966290dda t1101-1103; 86c02ac8957541919d5ae5831030ae45 t1155-1158,
// 342140e743014fd5a3a74fe34409a832 t5251-5254 (unchanged from before).
test("beside the controls the player steps onto them first, then the screen fades", async (t) => {
  const standing = actor(t, 10, [2771, 3291, 1]);
  await click(standing, CRANE);
  tick(standing, 4);
  assert.equal(arrived(standing, CONTROLS), standing.start + 2);
  assert.deepEqual(standing.fades, [standing.start + 3]);
  for (const [from, beside] of [[[2771, 3292, 1], [2771, 3291, 1]], [[2773, 3292, 1], [2773, 3291, 1]]]) {
    const f = actor(t, 10, from);
    await click(f, CRANE);
    tick(f, 5);
    assert.equal(arrived(f, CONTROLS), arrived(f, beside) + 2);
    assert.deepEqual(f.fades, [arrived(f, beside) + 3]);
  }
});

for (const how of ["being moved", "a death", "a logout"]) {
  test(`${how} between the crane's click and its cutscene leaves the player where they went`, async (t) => {
    for (const [from, ticks] of [[CONTROLS, 1], [[2771, 3291, 1], 1], [[2771, 3291, 1], 2], [CONTROLS, 3]]) {
      const f = actor(t, 10, from);
      await click(f, CRANE);
      tick(f, ticks);
      await LEAVE[how](f);
      tick(f, 40);
      assert.equal(h.stage(f), 10, `${from} ${ticks}`);
      if (how === "a logout") continue;
      assert.ok(at(f)[0] > 3000 && at(f)[0] < 4000, `${from} ${ticks}: at ${at(f)}`);
      assert.equal(blocked(f), false);
      assert.equal(f.fades.length % 2, 0, "a fade out is lifted again");
    }
  });
}

test("the whole crane scene still ends on the controls with the quest moved on", async (t) => {
  const f = actor(t, 10, CONTROLS);
  await click(f, CRANE);
  await click(f, CRANE);
  tick(f, 40);
  assert.equal(h.stage(f), 11);
  assert.deepEqual(at(f), CONTROLS);
  assert.equal(f.fades.length, 4);
  assert.equal(blocked(f), false);
});
