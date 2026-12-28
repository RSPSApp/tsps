// Run after `yarn build`: node --test tests/getting-ahead-lair.test.cjs
//
// The way in and out of the Headless Beast's lair and what lies in it, as the public recordings on
// docs/quests/getting-ahead/README.md show them. Real packets, every plugin, the real cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const OUTSIDE = [1212, 3648, 0];
const INSIDE = [1190, 10028, 0];
const EXIT = [1189, 10029];
const SKELETON = [1187, 10018];
const FLOATER = (161 << 16) | 1;
const MINIMAP = 6719;
let core, I, O;

before(async () => {
  h.key = "getting_ahead";
  await h.setup([OUTSIDE, INSIDE], { definitions: true });
  core = h.core;
  I = core.ItemIdentifiers;
  O = core.ObjectIdentifiers;
});
after(() => h.teardown());

function actor(t, stage = 10, at = OUTSIDE) {
  const f = h.actor(t, { stage, at, done: [] });
  f.fades = [];
  const sender = f.player.getPacketSender();
  f.cameraResets = [];
  const reset = sender.sendCameraReset.bind(sender);
  sender.sendCameraReset = () => { f.cameraResets.push(f.tick); return reset(); };
  const mount = sender.mountSubInterface.bind(sender);
  sender.mountSubInterface = (uid, group, type, options) => {
    if (uid === FLOATER) f.fades.push({ tick: f.tick, group, args: options?.postScripts?.[0]?.args });
    return mount(uid, group, type, options);
  };
  const close = sender.closeSubInterface.bind(sender);
  sender.closeSubInterface = (uid) => {
    if (uid === FLOATER) f.fades.push({ tick: f.tick, group: null });
    return close(uid);
  };
  return f;
}

const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const facing = (f) => { const l = f.player.getPositionToFace(); return [l.getX(), l.getY()]; };
const area = (f) => f.player.getPrivateArea();
const sent = (f, from) => ({
  animations: f.animations.filter((a) => a.tick >= from).map((a) => [a.tick - from, a.id]),
  sounds: f.calls.filter((c) => c.name === "sendSoundEffect" && c.tick >= from).map((c) => [c.tick - from, ...c.args.slice(0, 3)]),
  minimap: f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === MINIMAP && c.tick >= from).map((c) => [c.tick - from, c.args[1]]),
  fades: f.fades.filter((c) => c.tick >= from && c.args).map((c) => [c.tick - from, ...c.args]),
});
const locs = (f) => [EXIT, SKELETON].map(([x, y]) =>
  area(f).getObjects().filter((o) => o.getLocation().getX() === x && o.getLocation().getY() === y).map((o) => o.getId()));
const remains = (f) => core.World.getItems().filter((item) => item.getPrivateArea() && item.getPrivateArea() === area(f))
  .map((item) => [item.getItem().getId(), item.getPosition().getX(), item.getPosition().getY()]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
const beastOf = (f) => area(f).getNpcs().find((npc) => npc.getId() === core.NpcIdentifiers.HEADLESS_BEAST_2);

/** Into the lair through its warning; returns the tick the crawl began. */
async function enter(f) {
  await h.clickObject(f, O.CAVE_55, [1211, 3646]);
  await h.choose(f, "Yes.");
  return f.animations.at(-1).tick;
}

test("the crawl in: animation, sound, minimap, the dim fade and the overlay that stays", async (t) => {
  const f = actor(t);
  const from = await enter(f);
  h.tick(f);
  assert.deepEqual(at(f), OUTSIDE);
  h.tick(f);
  assert.deepEqual([at(f), h.stage(f)], [INSIDE, 12], "two ticks after the crawl begins");
  assert.equal(facing(f)[1] < INSIDE[1], true, "south");
  h.ticks(f, 6);
  assert.deepEqual(sent(f, from), {
    animations: [[0, 2796], [2, core.Animation.DEFAULT_RESET_ANIMATION.getId()]],
    sounds: [[0, 2454, 4, 4]],
    minimap: [[1, 2], [4, 0]],
    fades: [[0, 0, 255, 0, 0, 50], [4, 0, 0, 0, 200, 50]],
  });
  assert.deepEqual(f.calls.filter((c) => c.name === "sendSubInterface" && c.args[0] === FLOATER).map((c) => [c.tick - from, c.args[1]]).at(-1), [6, 97]);
  assert.equal(f.fades.some((c) => c.group === null && c.tick > from + 6), false, "the overlay stays up");
});

test("the lair before the kill: the escape, the unsearchable skeleton and the beast's leavings", async (t) => {
  const f = actor(t);
  await enter(f);
  h.ticks(f, 3);
  assert.deepEqual(locs(f), [[O.CAVE_57], [O.SKELETON_78]]);
  assert.deepEqual(remains(f), [
    [I.BONES, 1181, 10023], [I.BONES, 1187, 10025], [I.BONES, 1189, 10020], [I.BONES, 1192, 10014], [I.BONES, 1194, 10026], [I.BONES, 1197, 10022],
    [I.COWHIDE, 1182, 10024], [I.COWHIDE, 1187, 10021], [I.COWHIDE, 1192, 10024],
    [I.RAW_BEEF, 1188, 10016], [I.RAW_BEEF, 1195, 10023],
  ]);
});

test("the exit and the skeleton change with the death animation", async (t) => {
  const f = actor(t);
  await enter(f);
  h.ticks(f, 6);
  const beast = beastOf(f);
  beast.getCombat().addDamage(f.player, 100);
  let changed = null, died = null;
  const animate = beast.performAnimation.bind(beast);
  beast.performAnimation = (animation) => { if (animation.getId() === 4929) died = f.tick; return animate(animation); };
  beast.setHitpoints(0);
  if (!beast.isDyingFunction?.()) beast.appendDeath();
  for (let i = 0; i < 12 && changed === null; i++) { h.tick(f); if (locs(f)[0][0] === O.CAVE_56) changed = f.tick; }
  assert.notEqual(died, null);
  assert.equal(changed, died);
  assert.deepEqual(locs(f), [[O.CAVE_56], [O.SKELETON_77]]);
  h.ticks(f, 6);
  assert.equal(remains(f).filter(([id]) => id === I.COWHIDE).length, 3, "the cowhides stay in the visit of the kill");
});

for (const [name, id, stage, option] of [["Escape", "CAVE_57", 10, 1], ["Quick-escape", "CAVE_57", 10, 2], ["Exit after the kill", "CAVE_56", 14, 1]]) {
  test(`the crawl out: ${name}`, async (t) => {
    const f = actor(t, stage);
    await enter(f);
    h.ticks(f, 8);
    const lair = area(f), before = f.animations.length;
    await h.dispatch(f, { type: "object_option", id: O[id], x: EXIT[0], y: EXIT[1], clickType: option });
    for (let i = 0; i < 6 && f.animations.length === before; i++) h.tick(f);
    const from = f.animations.at(-1).tick;
    assert.deepEqual(f.cameraResets.filter((tick) => tick >= from), [from], "the camera reset as the crawl out begins");
    h.tick(f);
    assert.deepEqual(at(f), INSIDE);
    h.tick(f);
    assert.deepEqual([at(f), area(f), lair.isDestroyed()], [OUTSIDE, null, true]);
    assert.deepEqual(facing(f), [1212, 3658], "north");
    assert.equal(core.World.getItems().some((item) => item.getPrivateArea() === lair && !item.isPendingRemoval()), false);
    h.ticks(f, 6);
    assert.deepEqual(sent(f, from), {
      animations: [[0, 2796], [2, core.Animation.DEFAULT_RESET_ANIMATION.getId()]],
      sounds: [[0, 2454, 4, 4]],
      minimap: [[1, 2], [4, 0]],
      fades: [[0, 0, 200, 0, 0, 50], [4, 0, 0, 0, 255, 50]],
    });
    assert.equal(f.player.getMovementQueue().isMovementBlocked?.() ?? false, false);
  });
}

test("a lair entered after the kill has no cowhides", async (t) => {
  const f = actor(t, 14);
  await enter(f);
  h.ticks(f, 3);
  assert.deepEqual(locs(f), [[O.CAVE_56], [O.SKELETON_77]]);
  assert.deepEqual([I.COWHIDE, I.BONES, I.RAW_BEEF].map((id) => remains(f).filter(([item]) => item === id).length), [0, 6, 2]);
});

test("one who teleports during the crawl stays where they went, with the screen back", async (t) => {
  const f = actor(t);
  const from = await enter(f);
  const elsewhere = [1248, 3684, 0];
  f.player.moveTo(new core.Location(...elsewhere));
  h.ticks(f, 8);
  assert.deepEqual([at(f), h.stage(f), area(f)], [elsewhere, 10, null]);
  assert.deepEqual(sent(f, from).minimap, [[1, 2], [2, 0]]);
  assert.deepEqual(sent(f, from).fades.at(-1), [2, 0, 0, 0, 255, 50]);
});

test("one who dies during the crawl stays where they fell, with the screen back", async (t) => {
  const f = actor(t);
  const from = await enter(f);
  f.player.setHitpoints(0);
  f.player.appendDeath();
  h.ticks(f, 3);
  assert.deepEqual([at(f), h.stage(f), area(f)], [OUTSIDE, 10, null]);
  assert.deepEqual(sent(f, from).minimap, [[1, 2], [2, 0]]);
});

test("leaving the lair by teleport takes its overlay down", async (t) => {
  const f = actor(t);
  await enter(f);
  h.ticks(f, 8);
  const from = f.tick;
  f.player.moveTo(new core.Location(1248, 3684, 0));
  h.ticks(f, 3);
  assert.equal(area(f), null);
  assert.equal(f.fades.some((c) => c.group === null && c.tick >= from), true);
});
