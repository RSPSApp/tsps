// Run after `yarn build`: node --test tests/empty-and-unpack-gaps.test.cjs
// Empty on buckets, cups and vials, Unpack on Sir Tiffy's harnesses and Take-grubs on sandworms, which did nothing.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");

const Run = require("../plugins/minigames/gauntlet/RunState.Gauntlet");

const TILE = [3222, 3218, 0];
const GAUNTLET_LOBBY = [3032, 6127, 1];
let core, I, C;
before(async () => { ({ core } = await World.start([TILE, GAUNTLET_LOBBY])); I = core.ItemIdentifiers; C = core.CacheDefinitions; });
after(() => World.stop());

function holding(t, ...ids) {
  const it = World.player(t, TILE);
  for (const id of ids) it.getInventory().adds(id, 1);
  World.tick(1);
  it.messages.length = 0;
  return it;
}
async function click(it, id, option) { await World.clickItem(it, id, option); World.tick(1); }
const carried = (it) => it.getInventory().getValidItems().map((item) => item.getId()).sort((a, b) => a - b);

const SANFEW_STEPS = [10909, 10911, 10913, 10915, 10917, 10919, 10921, 10923];
const HERB_TEA_MIXES = [4464, 4466, 4468, 4470, 4472, 4474, 4476, 4478, 4480, 4482];
for (const [empty, line, ids] of [
  ["bucket_empty", "You empty the contents of the bucket on the floor.", [5992, 4601, 4602, 22590, 13430, 9592, 9593, 7471]],
  ["cup_empty", "You empty the contents of the cup on the floor.", [4460, 4462, 30985, 30987, ...HERB_TEA_MIXES]],
  ["vial_empty", "You empty the vial.", [5936, 5939, 5942, 5951, 4840, 11264, 11262, 11204, ...SANFEW_STEPS]],
  ["spade", "You empty the coke on the floor.", [6448]],
]) {
  test(`Empty leaves ${empty}`, async (t) => {
    for (const id of ids) {
      const it = holding(t, id);
      await click(it, id, "Empty");
      assert.deepEqual(carried(it), [C.getObjId(empty)], `${id} ${C.getItem(id).name}`);
      assert.deepEqual(it.messages, [line], `${id} ${C.getItem(id).name}`);
    }
  });
}

test("the Gauntlet's vials still leave the run's own vial", async (t) => {
  for (const [corrupted, vial] of [[false, "gauntlet_vial_empty"], [true, "gauntlet_vial_empty_hm"]]) {
    for (const filled of [I.WATER_FILLED_VIAL, I.GRYM_POTION_UNF_]) {
      const it = World.player(t, GAUNTLET_LOBBY);
      const run = Run.startRun(it, { corrupted });
      t.after(() => run.end("left", { fade: false }));
      // The way in waits for the save that keeps their own things.
      for (let i = 0; i < 40 && !Run.runInside(it); i++) { World.tick(1); await new Promise((done) => setTimeout(done, 5)); }
      assert.ok(Run.runInside(it), "in the maze");
      it.getInventory().adds(filled, 1);
      await click(it, filled, "Empty");
      assert.equal(it.getInventory().getAmount(filled), 0);
      assert.equal(it.getInventory().getAmount(C.getObjId(vial)), 1, vial);
    }
  }
});

test("a harness unpacks into its three pieces", async (t) => {
  for (const [harness, ...pieces] of [
    [I.INITIATE_HARNESS_M, I.INITIATE_SALLET, I.INITIATE_HAUBERK, I.INITIATE_CUISSE],
    [I.PROSELYTE_HARNESS_M, I.PROSELYTE_SALLET, I.PROSELYTE_HAUBERK, I.PROSELYTE_CUISSE],
    [I.PROSELYTE_HARNESS_F, I.PROSELYTE_SALLET, I.PROSELYTE_HAUBERK, I.PROSELYTE_TASSET],
  ]) {
    const it = holding(t, harness);
    await click(it, harness, "Unpack");
    assert.deepEqual(carried(it), pieces);
  }
});

test("a harness needs two free slots", async (t) => {
  const it = holding(t, I.PROSELYTE_HARNESS_M, ...Array(26).fill(I.BONES));
  await click(it, I.PROSELYTE_HARNESS_M, "Unpack");
  assert.equal(it.getInventory().getAmount(I.PROSELYTE_HARNESS_M), 1);
  it.getInventory().deleteNumber(I.BONES, 1);
  await click(it, I.PROSELYTE_HARNESS_M, "Unpack");
  assert.equal(it.getInventory().getAmount(I.PROSELYTE_HARNESS_M), 0);
  assert.equal(it.getInventory().getFreeSlots(), 0);
});

test("Take-grubs gives 1 to 5 sandworms and the bucket, and waits for room", async (t) => {
  for (const [roll, worms] of [[0, 1], [0.999, 5]]) {
    const it = holding(t, I.BUCKET_OF_SANDWORMS);
    t.mock.method(Math, "random", () => roll);
    await click(it, I.BUCKET_OF_SANDWORMS, "Take-grubs");
    t.mock.restoreAll();
    assert.deepEqual(carried(it), [I.BUCKET, I.SANDWORMS]);
    assert.equal(it.getInventory().getAmount(I.SANDWORMS), worms);
  }
  const full = holding(t, I.BUCKET_OF_SANDWORMS, ...Array(27).fill(I.BONES));
  await click(full, I.BUCKET_OF_SANDWORMS, "Take-grubs");
  assert.equal(full.getInventory().getAmount(I.BUCKET_OF_SANDWORMS), 1);
});
