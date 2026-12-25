// Run after `yarn build`: node --test tests/my-arms-soil-patch.test.cjs
// My Arm's Big Adventure, preparing the soil. My Arm's own patch is loc 18867 at 2830,3695 (rsprox 243/923067, 242/920247); the herb
// patch beside it (18816 at 2826,3694) is Farming's.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "my_arms_big_adventure";
const SOIL = 18867, SOIL_AT = [2830, 3695], HERB_PATCH = 18816, HERB_AT = [2826, 3694];
const DUNG = 4601, SUPERCOMPOST = 6034, SPADE = 952;
const DONE = ["eadgars_ruse", "troll_stronghold", "jungle_potion"];

before(() => h.setup([SOIL_AT], { definitions: true }));
after(() => h.teardown());

const count = (f, id) => f.player.getInventory().getAmount(id);
async function use(f, itemId, objectId = SOIL, [x, y] = SOIL_AT) {
  const inventory = f.player.getInventory();
  await h.dispatch(f, { type: "item_on_object", objectId, x, y, itemId, slot: inventory.getSlotForItemId(itemId), widgetId: 149 << 16 });
  h.ticks(f, 6);
  for (let i = 0; i < 12 && h.shown(f); i++) await h.continueLine(f);
}

test("three dungs and seven supercomposts on My Arm's patch treat it", async (t) => {
  const items = [SPADE, ...Array(3).fill(DUNG), ...Array(7).fill(SUPERCOMPOST)];
  const f = h.actor(t, { stage: 110, at: [2829, 3697, 0], items, done: DONE });
  for (let i = 0; i < 3; i++) await use(f, DUNG);
  assert.equal(count(f, DUNG), 0);
  assert.equal(h.stage(f), 110);
  for (let i = 0; i < 7; i++) await use(f, SUPERCOMPOST);
  assert.equal(count(f, SUPERCOMPOST), 0);
  assert.equal(h.stage(f), 120);
});

test("the herb patch next to it takes nothing for the quest", async (t) => {
  const f = h.actor(t, { stage: 110, at: [2828, 3697, 0], items: [SPADE, DUNG], done: DONE });
  await use(f, DUNG, HERB_PATCH, HERB_AT);
  assert.equal(count(f, DUNG), 1);
  assert.equal(h.stage(f), 110);
});
