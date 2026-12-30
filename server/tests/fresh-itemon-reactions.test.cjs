// Run after `yarn build`: node --test tests/fresh-itemon-reactions.test.cjs
// Item-on reactions that never played: showing the big banana to Awowogei
// (Monkey Madness I), and Imcandoria's Fall to Freja (Warriors' Guild) and
// Thurgo (The Giant Dwarf). Controls: an unrelated item draws nothing.
// Wiki/dump evidence (Transcript:Awowogei/Freja/Thurgo); no recording
// checked. Real dispatch, cache and map via quest-capture-harness; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "one_small_favour";

const CASES = [
  { name: "Awowogei", npcId: 3396, tile: [1865, 5343, 0], itemId: 27221, line: "Now that's quite the banana. Where did you get it?" },
  { name: "Freja", npcId: 8039, tile: [2454, 2850, 0], itemId: 22041, line: "Ah, so you've found my latest donation to the guild." },
  { name: "Thurgo", npcId: 4733, tile: [3001, 3144, 0], itemId: 22041, line: "Hmph, who wrote this text? It seems new." },
];
before(() => h.setup(CASES.map((c) => c.tile), { definitions: true }));
after(() => h.teardown());

async function useItem(t, c, itemId) {
  const f = h.actor(t, { at: [c.tile[0], c.tile[1] - 1, 0], stage: 0 });
  const npc = h.spawn(f, c.npcId, c.tile);
  f.player.getInventory().add(new h.core.Item(itemId, 1));
  const slot = f.player.getInventory().getSlotForItemId(itemId);
  return h.converse(f, async () => {
    await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot, widgetId: 149 << 16 });
  });
}

test("showing the big banana to Awowogei plays the reaction but keeps the banana (no handover)", async (t) => {
  const c = CASES[0];
  const f = h.actor(t, { at: [c.tile[0], c.tile[1] - 1, 0], stage: 0 });
  const npc = h.spawn(f, c.npcId, c.tile);
  f.player.getInventory().add(new h.core.Item(c.itemId, 1));
  const slot = f.player.getInventory().getSlotForItemId(c.itemId);
  const lines = await h.converse(f, async () => {
    await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId: c.itemId, slot, widgetId: 149 << 16 });
  });
  assert.ok(lines.some((line) => line.includes(c.line)), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(c.itemId), 1, "the banana is not handed over");
  assert.ok(!f.messages.some((m) => m.text.includes("You give the banana")), JSON.stringify(f.messages.map((m) => m.text)));
});

for (const c of CASES.slice(1)) {
  test(`showing the item to ${c.name} plays their reaction`, async (t) => {
    const lines = await useItem(t, c, c.itemId);
    assert.ok(lines.some((line) => line.includes(c.line)), JSON.stringify(lines));
  });
  test(`control: an unrelated item draws nothing from ${c.name}`, async (t) => {
    const lines = await useItem(t, c, 121);
    assert.ok(!lines.some((line) => line.includes(c.line)), JSON.stringify(lines));
  });
}
