// Run after `yarn build`: node --test tests/vigr-warnings.test.cjs
// Vigr stops a player smelting at his furnace or using his fireplace or sink, before or
// after Forgettable Tale is started (Wiki transcripts, weaker evidence); real dispatch
// via quest-capture-harness; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "one_small_favour";

const AT = [2873, 10210, 0];
before(() => h.setup([AT], { definitions: true }));
after(() => h.teardown());

const FURNACE = [6189, 2873, 10211];
const FIREPLACE = [6095, 2871, 10212];
const SINK = [6151, 2871, 10210];

async function smelt(t, stage) {
  const f = h.actor(t, { at: AT, stage: 0, attributes: stage === null ? {} : { "quest.forgettable_tale.stage": stage } });
  f.player.getInventory().add(new h.core.Item(440, 1), false);
  const lines = await h.converse(f, () => h.clickObject(f, FURNACE[0], [FURNACE[1], FURNACE[2]], 2));
  return { f, lines };
}

async function useOn(t, fixture, stage, itemId = 440, at = AT) {
  const f = h.actor(t, { at, stage: 0, attributes: stage === null ? {} : { "quest.forgettable_tale.stage": stage } });
  f.player.getInventory().add(new h.core.Item(itemId, 1), false);
  const slot = f.player.getInventory().getSlotForItemId(itemId);
  const lines = await h.converse(f, async () => {
    await h.dispatch(f, { type: "item_on_object", objectId: fixture[0], x: fixture[1], y: fixture[2], itemId, slot, widgetId: 149 << 16 });
  });
  return { f, lines };
}

test("smelting at Vigr's furnace is stopped, before the quest", async (t) => {
  const { f, lines } = await smelt(t, null);
  assert.ok(lines.some((line) => line.includes("That furnace is the property of the Red Axe")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(440), 1, "nothing smelted");
});

test("smelting at Vigr's furnace is stopped, after the quest started", async (t) => {
  const { f, lines } = await smelt(t, 1);
  assert.ok(lines.some((line) => line.includes("That furnace is my property")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(440), 1, "nothing smelted");
});

test("ore used on Vigr's furnace is stopped", async (t) => {
  const { f, lines } = await useOn(t, FURNACE, null);
  assert.ok(lines.some((line) => line.includes("using the property of the Red Axe")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(440), 1);
});

test("food used on Vigr's fireplace is stopped, not cooked", async (t) => {
  const { f, lines } = await useOn(t, FIREPLACE, 1, 2142);
  assert.ok(lines.some((line) => line.includes("That fireplace belongs to me")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(2142), 1, "still raw");
});

test("an item used on Vigr's sink draws his objection", async (t) => {
  const { lines } = await useOn(t, SINK, null, 1931);
  assert.ok(lines.some((line) => line.includes("Who gave you permission to use that")), JSON.stringify(lines));
});

test("control: the other fireplace down the hall is not Vigr's", async (t) => {
  const { lines } = await useOn(t, [6095, 2885, 10209], null, 2142, [2885, 10208, 0]);
  assert.ok(!lines.some((line) => line.includes("Red Axe")), JSON.stringify(lines));
});
