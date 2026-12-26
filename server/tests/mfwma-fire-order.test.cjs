// Run after `yarn build`: node --test tests/mfwma-fire-order.test.cjs
// The water barrel and the Fire of Domination belong to the fight with Mother: the quest moves on there (160 to 165 to 170) and not
// before. Real engine and real item-on-object packets through the quest harness.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "making_friends_with_my_arm";
const HALL = [2869, 3935, 0], BARREL = 33308, FIRE = 33318, BUCKET = 1925, WATER = 1929;

before(() => h.setup([[2869, 3935]], { definitions: true }));
after(() => h.teardown());

const count = (f, id) => f.player.getInventory().getItems().filter((item) => item?.getId() === id).length;
async function use(f, itemId, objectId) {
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
  assert.notEqual(slot, -1, `holds ${itemId}`);
  await h.dispatch(f, { type: "item_on_object", itemId, slot, widgetId: 149 << 16, objectId, x: objectId === FIRE ? 2875 : 2868, y: 3932 });
  h.ticks(f, 12);
}

test("the barrel and the fire wait for their step of the quest", async (t) => {
  const f = h.actor(t, { stage: 85, at: HALL, done: [], items: [BUCKET] });
  await use(f, BUCKET, BARREL);
  assert.equal(h.stage(f), 85, "filling the bucket does not move the quest");
  assert.equal(count(f, WATER), 1, "the bucket still fills");
  await use(f, WATER, FIRE);
  assert.equal(h.stage(f), 85, "the fire is not put out yet");
  assert.equal(count(f, WATER), 1, "and the water is kept");
});

test("from Mother's hall the bucket, the water and the fire follow in order", async (t) => {
  const f = h.actor(t, { stage: 160, at: HALL, done: [], items: [BUCKET] });
  await use(f, BUCKET, BARREL);
  assert.equal(h.stage(f), 165);
  await use(f, WATER, FIRE);
  assert.equal(h.stage(f), 170);
  assert.equal(count(f, BUCKET), 1);
});

test("nobody is stuck: carrying water at 160, an empty bucket at 165, or a finished quest", async (t) => {
  const a = h.actor(t, { stage: 160, at: HALL, done: [], items: [WATER] });
  await use(a, WATER, FIRE);
  assert.equal(h.stage(a), 170, "water carried at 160");
  const b = h.actor(t, { stage: 165, at: HALL, done: [], items: [BUCKET] });
  await use(b, BUCKET, BARREL);
  assert.equal(h.stage(b), 165);
  await use(b, WATER, FIRE);
  assert.equal(h.stage(b), 170, "bucket lost and refilled at 165");
  const c = h.actor(t, { stage: 200, at: HALL, done: [], items: [BUCKET] });
  await use(c, BUCKET, BARREL);
  assert.equal(h.stage(c), 200);
});
