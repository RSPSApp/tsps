// Run after `yarn build`: node --test tests/gertrudes-cat-return.test.cjs
//
// Fluffs and her kitten walking off, as six public rsprox.com recordings on normal worlds show it: each case starts
// with the two cats on the tiles that recording has them on and must follow it tile by tile. Real packets, map,
// plugins and NPC movement.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const FLUFFS = 3497, KITTEN = 3498, FLUFFS_KITTEN = 1554;
const LOFT = 1;
const SPAWN = [3306, 3512]; // Fluffs' map spawn, where live has her back
const [GAVE_SARDINE, RETURNED] = [4, 5];
const [WALK, GONE, BACK] = [6, 11, 21]; // ticks after the hand-over

/** [recording and hand-over tick, Fluffs' tile, the player's and so the kitten's, Fluffs' five steps, the kitten's, the tile she was still walking from]. */
const RECORDED = [
  ["4dfe341f46a8418e9538f71cb8ec6564 9350", [3310, 3510], [3309, 3510],
    [[3311, 3510], [3311, 3509], [3311, 3509], [3311, 3509], [3311, 3509]],
    [[3310, 3510], [3311, 3510], [3311, 3510], [3311, 3510], [3311, 3510]]],
  ["f580d17cd2a646819c3e4574a06fbf7f 3248", [3306, 3512], [3307, 3512],
    [[3306, 3512], [3307, 3512], [3308, 3512], [3309, 3511], [3309, 3510]],
    [[3308, 3512], [3309, 3511], [3309, 3510], [3310, 3510], [3311, 3510]]],
  ["d1e95306cf6a48ca9716ec84bde90087 675", [3306, 3512], [3306, 3513],
    [[3307, 3512], [3308, 3512], [3309, 3511], [3309, 3510], [3310, 3510]],
    [[3307, 3513], [3308, 3513], [3308, 3512], [3309, 3511], [3309, 3510]]],
  ["b3ad9e0e3b004712aa75126a9c0300e8 1591", [3306, 3512], [3307, 3512],
    [[3306, 3512], [3307, 3512], [3308, 3512], [3309, 3511], [3309, 3510]],
    [[3308, 3512], [3309, 3511], [3309, 3510], [3310, 3510], [3311, 3510]]],
  ["734ba552922f49e581c0b293a7f2b3f1 858", [3306, 3513], [3307, 3513],
    [[3306, 3512], [3307, 3512], [3308, 3512], [3309, 3511], [3309, 3510]],
    [[3308, 3512], [3309, 3511], [3309, 3510], [3310, 3510], [3311, 3510]]],
  ["7f956b11db934176b73f133eb84d4960 9408", [3306, 3512], [3308, 3512],
    [[3307, 3512], [3308, 3512], [3309, 3511], [3309, 3510], [3310, 3510]],
    [[3309, 3511], [3309, 3510], [3310, 3510], [3311, 3510], [3311, 3509]], [3307, 3512]],
];

before(async () => {
  h.key = "gertrudes_cat";
  await h.setup([[3308, 3510]], { definitions: true });
});
after(h.teardown);

/** One server tick: the tasks and the player, then every NPC. */
function tick(f) {
  h.tick(f);
  h.core.World.getNpcs().forEach((npc) => npc.process());
}
const tile = (npc) => [npc.getLocation().getX(), npc.getLocation().getY()];
const kittenOf = (f) => h.core.World.getNpcs().search((npc) => npc.getId() === KITTEN && npc.getOwner?.() === f.player);

const player = (t, at) => h.actor(t, { stage: GAVE_SARDINE, at: [...at, LOFT], done: [], items: [FLUFFS_KITTEN] });

async function handOver(f, fluffs) {
  for (let i = 0; i < 10 && f.player.busy(); i++) tick(f);
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === FLUFFS_KITTEN);
  await f.connection.dispatch([{ type: "item_on_npc", targetIndex: fluffs.getIndex(), itemId: FLUFFS_KITTEN, slot, widgetId: 149 << 16 }]);
  for (let i = 0; i < 5 && h.stage(f) !== RETURNED; i++) tick(f);
  assert.equal(h.stage(f), RETURNED);
}

function loft(t, at, spawn = SPAWN) {
  const f = h.actor(t, { stage: GAVE_SARDINE, at: [3310, 3508, LOFT], done: [] });
  const fluffs = h.spawn(f, FLUFFS, [...spawn, LOFT]);
  if (tile(fluffs).join() !== at.join()) fluffs.setLocation(new h.core.Location(...at, LOFT));
  // She may wander a step before the click: hold her where the recording has her until the scene takes over.
  fluffs.setScriptedMovement(true);
  return fluffs;
}

for (const [recording, fluffsAt, mine, hers, its, from = fluffsAt] of RECORDED) {
  test(`the walk off: ${recording}`, async (t) => {
    const fluffs = loft(t, from);
    const f = player(t, mine);
    await handOver(f, fluffs);
    if (from !== fluffsAt) fluffs.getMovementQueue().addCheckpoint(new h.core.Location(...fluffsAt, LOFT));
    const kitten = kittenOf(f);
    assert.deepEqual(tile(kitten), mine, "the kitten is on the player's tile");
    for (let i = 1; i < WALK; i++) { tick(f); assert.deepEqual([tile(fluffs), tile(kitten)], [fluffsAt, mine], `still at ${i}`); }
    const walked = { hers: [], its: [] };
    for (let i = WALK; i < GONE; i++) { tick(f); walked.hers.push(tile(fluffs)); walked.its.push(tile(kitten)); }
    assert.deepEqual(walked, { hers, its });
    tick(f);
    assert.equal(fluffs.isVisible(), false, "Fluffs is gone");
    assert.equal(kittenOf(f), null, "and so is the kitten");
    assert.equal(h.shown(f)?.text, "Fluffs has run off home with her offspring.");
    for (let i = GONE + 1; i < BACK; i++) { tick(f); assert.equal(fluffs.isVisible(), false, `gone at ${i}`); }
    tick(f);
    assert.equal(fluffs.isVisible(), true, "back 10 ticks after she went");
    assert.ok(Math.max(Math.abs(tile(fluffs)[0] - SPAWN[0]), Math.abs(tile(fluffs)[1] - SPAWN[1])) <= 1, `on her spawn tile, or a step off it: ${tile(fluffs)}`);
    assert.equal(fluffs.isScriptedMovement(), false, "and wanders again");
  });
}

test("a logout, a death or a teleport in the scene: she still walks off and comes back, and the kitten is not left behind", async (t) => {
  for (const leave of ["logout", "death", "teleport"]) {
    const fluffs = loft(t, SPAWN);
    const f = player(t, [3307, 3512]);
    await handOver(f, fluffs);
    for (let i = 0; i < 3; i++) tick(f);
    const kitten = kittenOf(f);
    if (leave === "logout") {
      h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
      h.core.TaskManager.cancelTasks(f.player.getIndex());
      h.core.TaskManager.cancelTasks(f.player);
      f.player.setRegistered(false);
    } else if (leave === "death") f.player.getSkillManager().setCurrentLevel(h.core.Skill.HITPOINTS, 0, true);
    else f.player.moveTo(new h.core.Location(3213, 3424, 0));
    const world = h.actor(t, { at: [3310, 3508, LOFT], done: [] }); // another player's ticks go on
    for (let i = 3; i < GONE; i++) tick(world);
    assert.equal(fluffs.isVisible(), false, leave);
    assert.equal(kitten.isRegistered(), false, leave);
    for (let i = GONE; i < BACK; i++) tick(world);
    assert.equal(fluffs.isVisible(), true, leave);
    assert.equal(h.stage(f), RETURNED, leave);
    assert.equal(f.player.getInventory().getAmount(FLUFFS_KITTEN), 0, leave);
    h.core.World.getNpcs().remove(fluffs);
  }
});

test("two players hand kittens back together: one Fluffs walks off once, each kitten goes, both are free after their box", async (t) => {
  const fluffs = loft(t, SPAWN);
  const [a, b] = [player(t, [3307, 3512]), player(t, [3306, 3513])];
  await handOver(a, fluffs);
  await handOver(b, fluffs);
  for (let i = 0; i < GONE; i++) tick(a);
  assert.equal(fluffs.isVisible(), false);
  assert.deepEqual([kittenOf(a), kittenOf(b)], [null, null]);
  for (const f of [a, b]) {
    assert.equal(h.shown(f)?.text, "Fluffs has run off home with her offspring.");
    await h.continueLine(f);
    h.tick(f);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  }
  for (let i = 0; i < 12; i++) tick(a);
  assert.equal(fluffs.isVisible(), true);
});
