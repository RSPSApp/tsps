// Run after `yarn build`: node --test tests/dragon-slayer-ii-orb-other-digs.test.cjs
// Carrying the locator orb must leave a spade dig elsewhere to whatever else is dug there (clues, Barrows).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "dragon_slayer_ii";
before(() => h.setup([[3222, 3218]], { definitions: true }));
after(() => h.teardown());

test("a dig away from the piece is not claimed by Dragon Slayer II", async (t) => {
  const core = h.core, I = core.ItemIdentifiers;
  const { S } = require("../plugins/quests/Progress.DragonSlayerII");
  const f = h.actor(t, { stage: S.KEYS, at: [3222, 3218, 0], done: [], items: [I.LOCATOR_ORB, I.SPADE],
    attributes: { "dragon-slayer-ii:morytania-step": 5, "dragon-slayer-ii:orb-target": [3450, 3330] } });
  h.ticks(f, 2);
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === I.SPADE);
  await h.dispatch(f, { type: "inventory_action", widgetId: 149 << 16, slot, itemId: I.SPADE, option: "Dig", optionIndex: 1 });
  h.ticks(f, 5);
  const texts = f.messages.map((m) => m.text);
  assert.ok(!texts.includes("You dig around, but the ground here does not seem right."), texts.join("\n"));
});
