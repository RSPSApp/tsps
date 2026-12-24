"use strict";

/** The Path of Glouphrie: the storeroom's golden chest is unlocked with the chest key, which it uses up (rsprox 1694 t3009). */
const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");

const GOLDEN_CHEST = 49612, KEY_CHEST = 49615;
const CHEST = [2789, 4258];
const CHEST_KEY = 28573, STRONGROOM_KEY = 28574, CHIME_SEED = 28575;
const SECOND_SHAPES = 1 << 12, FIRST_KEY = 1 << 24, GOLDEN = 1 << 11, GATE_OPENED = 1 << 2;
// The monoliths as the recorded pushes leave them when the way to the golden chest is open.
const PUSHED = JSON.stringify([[2788, 4246], [2787, 4254], null, [2787, 4256], [2791, 4256]]);

h.key = "the_path_of_glouphrie";
before(() => h.setup([[2789, 4250]], { definitions: true }));
after(() => h.teardown());

const atChest = (t, bits, items) => h.actor(t, {
  stage: 12, at: [2789, 4257, 0], items,
  attributes: { "quest.the_path_of_glouphrie.bits": bits, "the-path-of-glouphrie:monoliths": PUSHED },
});
const count = (f, id) => f.player.getInventory().getAmount(id);

test("the golden chest takes the chest key and gives the strongroom key in its slot", async (t) => {
  const f = atChest(t, SECOND_SHAPES | FIRST_KEY, [CHEST_KEY]);
  await h.clickObject(f, GOLDEN_CHEST, CHEST);
  assert.deepEqual([CHEST_KEY, STRONGROOM_KEY, CHIME_SEED].map((id) => count(f, id)), [0, 1, 1]);
  assert.equal(f.player.getInventory().getItems()[0].getId(), STRONGROOM_KEY);
});

test("without the chest key the golden chest stays shut", async (t) => {
  const f = atChest(t, SECOND_SHAPES | FIRST_KEY, []);
  await h.clickObject(f, GOLDEN_CHEST, CHEST);
  assert.deepEqual([STRONGROOM_KEY, CHIME_SEED].map((id) => count(f, id)), [0, 0]);
  assert.equal(f.player.getAttribute("quest.the_path_of_glouphrie.bits") & GOLDEN, 0);
});

test("a chest key lost before it was used is in its chest again, one at a time", async (t) => {
  const f = h.actor(t, { stage: 12, at: [2785, 4260, 0], items: [], attributes: { "quest.the_path_of_glouphrie.bits": SECOND_SHAPES | FIRST_KEY, "the-path-of-glouphrie:monoliths": PUSHED } });
  for (let i = 0; i < 2; i++) await h.clickObject(f, KEY_CHEST, [2785, 4261]);
  assert.equal(count(f, CHEST_KEY), 1);
});

test("a strongroom key lost before the gate was unlocked is in the golden chest again; after, it is not", async (t) => {
  const f = atChest(t, SECOND_SHAPES | FIRST_KEY | GOLDEN, [CHIME_SEED]);
  for (let i = 0; i < 2; i++) await h.clickObject(f, GOLDEN_CHEST, CHEST);
  assert.equal(count(f, STRONGROOM_KEY), 1);
  const through = atChest(t, SECOND_SHAPES | FIRST_KEY | GOLDEN | GATE_OPENED, [CHIME_SEED]);
  await h.clickObject(through, GOLDEN_CHEST, CHEST);
  assert.equal(count(through, STRONGROOM_KEY), 0);
});

test("the key's own slot counts as room for what is inside", async (t) => {
  const f = atChest(t, SECOND_SHAPES | FIRST_KEY, [CHEST_KEY, ...Array(26).fill(1351)]);
  await h.clickObject(f, GOLDEN_CHEST, CHEST);
  assert.deepEqual([CHEST_KEY, STRONGROOM_KEY, CHIME_SEED].map((id) => count(f, id)), [0, 1, 1]);
});

test("a full bag leaves the key and the chest as they were", async (t) => {
  const f = atChest(t, SECOND_SHAPES | FIRST_KEY, [CHEST_KEY, ...Array(27).fill(1351)]);
  await h.clickObject(f, GOLDEN_CHEST, CHEST);
  assert.deepEqual([CHEST_KEY, STRONGROOM_KEY, CHIME_SEED].map((id) => count(f, id)), [1, 0, 0]);
});

test("a chest key still held after the chest was opened goes with the next search", async (t) => {
  const f = atChest(t, SECOND_SHAPES | FIRST_KEY | GOLDEN, [CHEST_KEY, STRONGROOM_KEY, CHIME_SEED]);
  await h.clickObject(f, GOLDEN_CHEST, CHEST);
  assert.deepEqual([CHEST_KEY, STRONGROOM_KEY, CHIME_SEED].map((id) => count(f, id)), [0, 1, 1]);
});
