// Run after `yarn build`: node --test tests/gaps18-itemon.test.cjs
// Item-on reactions that silently did nothing on main (gaps18 fresh census):
// Fayeth and compostable items, the Apothecary and cadava berries after
// Romeo & Juliet, Petrified Pete and a broken dragon pickaxe, the undead
// cow and a bucket, the Sinister Stranger and garlic, Alyssa and any item
// but the memoirs, Fortunato buying back empty wine bottles. All lines are
// the Wiki transcripts' (npc-dialogues.json variants, Pete's from the Wiki
// page because the dump variant truncates).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "one_small_favour";
before(() => h.setup([[3222, 3218, 0]], { definitions: true }));
after(() => h.teardown());

async function useItem(t, { npcId, tile, itemId, amount = 1, done }) {
  const f = h.actor(t, { at: [tile[0], tile[1] + 1, tile[2] || 0], ...(done ? { done } : {}) });
  const npc = h.spawn(f, npcId, tile);
  f.player.getInventory().add(new h.core.Item(itemId, amount));
  const slot = f.player.getInventory().getSlotForItemId(itemId);
  const lines = await h.converse(f, async () => {
    await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot, widgetId: 149 << 16 });
  });
  return { f, lines };
}

test("Fayeth names compost from weeds and supercompost from pineapple", async (t) => {
  const { lines } = await useItem(t, { npcId: 2681, tile: [3193, 3233, 0], itemId: 6055 });
  assert.ok(lines.some((line) => line.includes("make normal compost out of")), JSON.stringify(lines));
  const again = await useItem(t, { npcId: 2681, tile: [3193, 3233, 0], itemId: 2114 });
  assert.ok(again.lines.some((line) => line.includes("make supercompost out of")), JSON.stringify(again.lines));
});

test("the Apothecary turns cadava berries away after Romeo & Juliet", async (t) => {
  const { lines } = await useItem(t, { npcId: 5036, tile: [3195, 3404, 0], itemId: 753, done: ["romeo_and_juliet"] });
  assert.ok(lines.some((line) => line.includes("I don't need those any more")), JSON.stringify(lines));
});

test("Petrified Pete marvels at a broken dragon pickaxe and keeps it yours", async (t) => {
  const { f, lines } = await useItem(t, { npcId: 7776, tile: [3818, 3809, 0], itemId: 27695 });
  assert.ok(lines.some((line) => line.includes("dragon one! They're really rare")), JSON.stringify(lines));
  assert.ok(lines.some((line) => line.includes("called Nurmof")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(27695), 1);
});

test("the undead cow cannot be milked", async (t) => {
  const { f } = await useItem(t, { npcId: 2992, tile: [3611, 3527, 0], itemId: 1925 });
  assert.ok(f.messages.some((m) => m.text.includes("udders seem to have fallen off")), JSON.stringify(f.messages.map((m) => m.text)));
});

test("the Sinister Stranger hates garlic", async (t) => {
  const { lines } = await useItem(t, { npcId: 6185, tile: [2637, 3440, 0], itemId: 1550 });
  assert.ok(lines.some((line) => line.includes("Uurrggh!")), JSON.stringify(lines));
});

test("Alyssa turns away items that are not the memoirs", async (t) => {
  const { lines } = await useItem(t, { npcId: 8515, tile: [1623, 3659, 0], itemId: 1965 });
  assert.ok(lines.some((line) => line.includes("not paid to serve every lazy adventurer")), JSON.stringify(lines));
});

test("Fortunato buys empty wine bottles at 2 coins each", async (t) => {
  const { f, lines } = await useItem(t, { npcId: 1260, tile: [3085, 3251, 0], itemId: 7921, amount: 3 });
  assert.ok(lines.some((line) => line.includes("I buy wine bottles back")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(7921), 0);
  assert.equal(f.player.getInventory().getAmount(995), 6);
});

test("Fortunato keeps the bottles when the coin payout cannot fit", async (t) => {
  const f = h.actor(t, { at: [3085, 3252, 0] });
  const npc = h.spawn(f, 1260, [3085, 3251, 0]);
  const inventory = f.player.getInventory();
  inventory.add(new h.core.Item(995, 2147483647)); // a maxed coin stack: no payout can land on it
  for (let i = 0; i < 24; i++) inventory.add(new h.core.Item(1965, 1)); // fill the rest of the pack
  inventory.add(new h.core.Item(7921, 3));
  const slot = inventory.getSlotForItemId(7921);
  await h.converse(f, async () => {
    await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId: 7921, slot, widgetId: 149 << 16 });
  });
  assert.equal(inventory.getAmount(7921), 3);
  assert.equal(inventory.getAmount(995), 2147483647);
});
