// Recipe for Disaster's mixes take the ingredient in the clicked slot, not the first copy in the pack.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "recipe_for_disaster";
before(async () => h.setup([[3222, 3218]], { definitions: true }));
after(() => h.teardown());

const COPY = 5; // the second copy's slot, the one clicked
/** `tool` in slot 0 used on the copy of `ingredient` in slot COPY, with another copy in slot 1. */
async function mix(t, stage, tool, ingredient, extra = []) {
  const I = h.core.ItemIdentifiers;
  const f = h.actor(t, { stage, at: [3222, 3218, 0], done: [],
    items: [I[tool], I[ingredient], I.LOGS, I.LOGS, I.LOGS, I[ingredient], ...extra.map((name) => I[name])] });
  await h.dispatch(f, { type: "inventory_use_on", itemId: I[tool], slot: 0,
    target: { kind: "inventory", itemId: I[ingredient], slot: COPY } });
  const inventory = f.player.getInventory();
  return { f, I, at: (slot) => inventory.get(slot)?.getId(), count: (name) => inventory.getAmount(I[name]) };
}

test("the clicked red banana is sliced", async (t) => {
  const { I, at, count } = await mix(t, 4, "KNIFE", "RED_BANANA");
  assert.equal(at(1), I.RED_BANANA);
  assert.equal(at(COPY), I.SLICED_RED_BANANA);
  assert.equal(count("KNIFE"), 1);
});

test("the clicked Tchiki nuts are ground first, then the rest", async (t) => {
  const { f, I, at, count } = await mix(t, 4, "PESTLE_AND_MORTAR", "TCHIKI_MONKEY_NUTS");
  assert.equal(at(1), I.TCHIKI_MONKEY_NUTS);
  assert.equal(at(COPY), I.TCHIKI_NUT_PASTE);
  h.ticks(f, 3);
  assert.equal(count("TCHIKI_MONKEY_NUTS"), 0);
  assert.equal(count("TCHIKI_NUT_PASTE"), 2);
});

test("the clicked banana slices go in the snake", async (t) => {
  const { I, at, count } = await mix(t, 4, "SNAKE_CORPSE", "SLICED_RED_BANANA", ["TCHIKI_NUT_PASTE"]);
  assert.equal(at(1), I.SLICED_RED_BANANA);
  assert.notEqual(at(COPY), I.SLICED_RED_BANANA);
  assert.equal(count("RAW_STUFFED_SNAKE"), 1);
  assert.equal(count("SNAKE_CORPSE") + count("TCHIKI_NUT_PASTE"), 0);
});

test("the shaker takes the clicked fruit", async (t) => {
  const { I, at, count } = await mix(t, 1, "COCKTAIL_SHAKER", "LEMON_SLICES", ["PINEAPPLE_CHUNKS", "ORANGE_SLICES"]);
  assert.equal(at(1), I.LEMON_SLICES);
  assert.equal(at(COPY), I.FRUIT_BLAST);
  assert.equal(count("COCKTAIL_SHAKER"), 1);
});
