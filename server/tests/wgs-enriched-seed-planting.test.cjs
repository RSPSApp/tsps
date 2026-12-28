// Run after `yarn build`: node --test tests/wgs-enriched-seed-planting.test.cjs
// While Guthix Sleeps: planting the enriched snapdragon seed on the castle roof, with a dibber or as Otto teaches.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "while_guthix_sleeps";
const DIBBER = 5343, SEED = 29538;
const PATCH = 43838, PATCH_AT = [2962, 3338]; // a varying object, "Herb patch" (53290) until something is planted

before(() => h.setup([[2962, 3338]], { definitions: true }));
after(() => h.teardown());

/** Otto's planting section as Farming keeps it: 0 not started, 1 tasked, 2 done, 3 told. */
async function plant(t, { planting = 0, items = [SEED] } = {}) {
  const f = h.actor(t, { stage: 270, at: [2963, 3338, 3], items });
  if (planting) require("../plugins/skills/farming/Patches.Farming").farmFor(f.player).barbarian = { planting, smashing: 0, autoSmash: false };
  const inventory = f.player.getInventory();
  await h.dispatch(f, { type: "item_on_object", itemId: SEED, slot: inventory.getItems().findIndex((item) => item?.getId() === SEED), widgetId: 149 << 16, objectId: PATCH, x: PATCH_AT[0], y: PATCH_AT[1] });
  h.ticks(f, 3);
  return { left: inventory.getAmount(SEED), stage: h.stage(f), said: f.messages.map(({ text }) => text) };
}

test("without a dibber the seed stays, before and during Otto's lesson", async (t) => {
  for (const planting of [0, 1, 2]) {
    const { left, stage, said } = await plant(t, { planting });
    assert.deepEqual([left, stage], [1, 270], `planting ${planting}`);
    assert.ok(said.includes("You need a seed dibber to plant this seed."), `planting ${planting}`);
  }
});

test("with a dibber, or with Otto's lesson finished, the seed is planted", async (t) => {
  for (const how of [{ items: [SEED, DIBBER] }, { planting: 3 }]) {
    const { left, stage, said } = await plant(t, how);
    assert.deepEqual([left, stage], [0, 280], JSON.stringify(how));
    assert.ok(said.includes("You plant the enriched snapdragon seed."));
  }
});