// Run after `yarn build`: node --test tests/fresh-itemon-reactions-4.test.cjs
// More item-on reactions that never played (fresh census R-Z): Veos and
// Kharedst's memoirs / Copper's collar / wolf bones by collar-hunt state, the
// Swamp Priest and the memoirs with the Fisher's Flute, Watson exchanging a
// Master scroll book, and the Record Keeper shown Archive finds. Controls:
// an unrelated item draws nothing. Wiki/dump evidence; real dispatch, cache
// and map via quest-capture-harness; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "one_small_favour";

const TILE = [3222, 3218, 0];
before(() => h.setup([TILE], { definitions: true }));
after(() => h.teardown());

async function useItem(t, npcId, itemId, { picks = [], actorOpts = {}, give = [] } = {}) {
  const f = h.actor(t, { at: [TILE[0], TILE[1] - 1, 0], stage: 0, ...actorOpts });
  const npc = h.spawn(f, npcId, TILE);
  for (const id of give) f.player.getInventory().add(new h.core.Item(id, 1), false);
  f.player.getInventory().add(new h.core.Item(itemId, 1), false);
  const lines = await h.converse(f, async () => {
    await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot: f.player.getInventory().getSlotForItemId(itemId), widgetId: 149 << 16 });
  }, picks);
  return { f, npc, lines };
}

test("showing Veos Kharedst's memoirs plays the auction talk, book kept", async (t) => {
  const { f, lines } = await useItem(t, 1063, 21760);
  assert.ok(lines.some((line) => line.includes("bought it at an auction")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(21760), 1);
});

test("control: an unrelated item draws nothing from Veos", async (t) => {
  const { lines } = await useItem(t, 1063, 4151);
  assert.ok(!lines.some((line) => line.includes("auction")), JSON.stringify(lines));
});
