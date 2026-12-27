// Normal world, 0df9160347864bb2b6e2176a2f6fd527, ticks 4409–4466 and 4521–4529.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "taste_of_hope";
const DOOR = 32562, WATER_POTION = 22409, BLOOD_POTION = 22407, EMPTY = 229, BLOOD = 22405;
before(() => h.setup([[3596, 9680]], { definitions: true }));
after(() => h.teardown());

function actor(t, potion) {
  const f = h.actor(t, { stage: 75, at: [3596, 9679, 0], done: ["darkness_of_hallowvale"],
    attributes: { "quest.taste_of_hope.bits": 1 << 5 } }); // met Safalaan
  f.player.getInventory().setItem(3, new h.core.Item(potion, 1));
  return f;
}

async function pour(f, itemId) {
  await h.dispatch(f, { type: "item_on_object", objectId: DOOR, x: 3596, y: 9680,
    itemId, slot: 3, widgetId: h.core.Inventory.INTERFACE_ID });
  h.ticks(f, 3);
}

test("the failed potion supplies the vial for Safalaan's blood", async (t) => {
  const f = actor(t, WATER_POTION);
  await pour(f, WATER_POTION);
  assert.equal(f.player.getPacketSender().getVarbit(6396), 82);
  const inventory = f.player.getInventory();
  assert.equal(inventory.get(3).getId(), EMPTY);
  assert.equal(h.shown(f).text, "You pour the potion into the slot but nothing happens.");
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Hmmm. That doesn't seem right.");
  await h.continueLine(f);
  const safalaan = h.spawn(f, 8311, [3595, 9679, 0]);
  await h.converse(f, () => h.talk(f, safalaan), ["Yes."]);
  assert.equal(inventory.getAmount(EMPTY), 0);
  assert.equal(inventory.getAmount(BLOOD), 1);
});

test("the blood potion unlocks the door and returns its vial in place", async (t) => {
  const f = actor(t, BLOOD_POTION);
  await pour(f, BLOOD_POTION);
  assert.equal(f.player.getPacketSender().getVarbit(6396), 85);
  assert.equal(f.player.getInventory().get(3).getId(), EMPTY);
  assert.equal(h.shown(f).text, "You pour the potion into the slot and hear a click as the door unlocks.");
});

test("pouring a second potion with a full inventory leaves the earlier copy alone", async (t) => {
  const f = actor(t, WATER_POTION);
  const inventory = f.player.getInventory();
  inventory.setItem(0, new h.core.Item(WATER_POTION, 1));
  for (let slot = 1; slot < inventory.capacity(); slot++) {
    if (slot !== 3) inventory.setItem(slot, new h.core.Item(h.core.ItemIdentifiers.LOGS, 1));
  }
  await pour(f, WATER_POTION);
  assert.equal(inventory.get(0).getId(), WATER_POTION);
  assert.equal(inventory.get(3).getId(), EMPTY);
  assert.equal(inventory.getFreeSlots(), 0);
});
