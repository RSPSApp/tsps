// Run after `yarn build`: node --test tests/fremennik-trials-askeladden-parts.test.cjs
// The Fremennik Trials: after the quest, using a Dagannoth hide on
// Askeladden on Waterbirth (2260 at (2539, 3739, 0), west of Rellekka)
// plays his using-animal-parts-on-him trade talk. Controls: before the
// quest he does not use that line; a noted hide and the Rellekka form
// (3927) are refused, as in the Talk-to trade. Wiki evidence
// (Transcript:Askeladden); no recording checked. Real dispatch, cache and
// map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "fremennik_trials";

const ASKELADDEN = 2260, DAGANNOTH_HIDE = 6155, DAGANNOTH_HIDE_NOTED = 6156;
const TILE = [2539, 3739, 0], PLAYER = [2539, 3738, 0];
const RELLEKKA_TILE = [2658, 3660, 0], RELLEKKA_PLAYER = [2658, 3659, 0];
const AFTER_LINE = "I'll trade ya that for some food!";
before(() => h.setup([[2658, 3660], [2539, 3739]], { definitions: true }));
after(() => h.teardown());

async function useItemOn(f, npcId, tile, itemId) {
  const npc = h.spawn(f, npcId, tile);
  f.player.getInventory().add(new h.core.Item(itemId, 1));
  const slot = f.player.getInventory().getItems().findIndex((i) => i?.getId?.() === itemId);
  return h.converse(f, async () => {
    await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot, widgetId: 149 << 16 });
  }, ["YES"]);
}

const useHide = (f) => useItemOn(f, ASKELADDEN, TILE, DAGANNOTH_HIDE);

test("after the Trials using a hide on Askeladden offers the trade", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: h.quest().completionValue });
  const lines = await useHide(f);
  assert.ok(lines.some((line) => line.includes(AFTER_LINE)), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(DAGANNOTH_HIDE), 0, "the hide is traded away");
  assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.LOBSTER), 1, "a lobster comes back");
});

test("control: before the Trials he does not use the trade line", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0 });
  const lines = await useHide(f);
  assert.ok(!lines.some((line) => line.includes(AFTER_LINE)), JSON.stringify(lines));
});

test("refusal: a noted hide is not traded, as in the Talk-to trade", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: h.quest().completionValue });
  const lines = await useItemOn(f, ASKELADDEN, TILE, DAGANNOTH_HIDE_NOTED);
  assert.ok(!lines.some((line) => line.includes(AFTER_LINE)), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(DAGANNOTH_HIDE_NOTED), 1, "the noted hide is kept");
  assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.LOBSTER), 0);
});

test("refusal: on Rellekka the Waterbirth trade talk is not offered", async (t) => {
  const f = h.actor(t, { at: RELLEKKA_PLAYER, stage: h.quest().completionValue });
  const lines = await useItemOn(f, 3927, RELLEKKA_TILE, DAGANNOTH_HIDE);
  assert.ok(!lines.some((line) => line.includes(AFTER_LINE)), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(DAGANNOTH_HIDE), 1, "the hide is kept");
});
