// Run after `yarn build`: node --test tests/fremennik-trials-askeladden-parts.test.cjs
// The Fremennik Trials: after the quest, using a Dagannoth hide on
// Askeladden on Waterbirth (3927 at (2658, 3660, 0)) plays his
// using-animal-parts-on-him trade talk. Control: before the quest he does
// not use that line. Wiki evidence (Transcript:Askeladden); no recording
// checked. Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "fremennik_trials";

const ASKELADDEN = 3927, DAGANNOTH_HIDE = 6155;
const TILE = [2658, 3660, 0], PLAYER = [2658, 3659, 0];
const AFTER_LINE = "I'll trade ya that for some food!";
before(() => h.setup([[2658, 3660]], { definitions: true }));
after(() => h.teardown());

async function useHide(f) {
  const npc = h.spawn(f, ASKELADDEN, TILE);
  f.player.getInventory().add(new h.core.Item(DAGANNOTH_HIDE, 1));
  const slot = f.player.getInventory().getItems().findIndex((i) => i?.getId?.() === DAGANNOTH_HIDE);
  return h.converse(f, async () => {
    await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId: DAGANNOTH_HIDE, slot, widgetId: 149 << 16 });
  }, ["YES"]);
}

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
