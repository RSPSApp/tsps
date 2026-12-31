// Run after `yarn build`: node --test tests/rogue-trader-ali-flyer.test.cjs
// Rogue Trader: using the Al Kharid flyer on Ali Morrisane (3533 at
// (3304, 3211, 0)) after all three errands are done plays his expired-voucher
// talk. Control: before the errands are done nothing happens. Wiki evidence
// (Transcript:Ali Morrisane); no recording checked. Real dispatch, cache and
// map via quest-capture-harness; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "one_small_favour";

const ALI = 3533, FLYER = 7922;
const TILE = [3304, 3211, 0], PLAYER = [3304, 3210, 0];
const EXPIRED_LINE = "Unfortunately it seems to have expired yesterday!";
const STATE_ATTR = "rogue-trader:state";
const ALL_DONE = { blackjacks: 4, clothes: 3, runes: 5, cheapflights: 1 };
before(() => h.setup([[3304, 3211]], { definitions: true }));
after(() => h.teardown());

async function useFlyer(f) {
  const npc = h.spawn(f, ALI, TILE);
  f.player.getInventory().add(new h.core.Item(FLYER, 1));
  const slot = f.player.getInventory().getSlotForItemId(FLYER);
  return h.converse(f, async () => {
    await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId: FLYER, slot, widgetId: 149 << 16 });
  });
}

test("after the errands the flyer draws Ali's expired-voucher talk", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0, attributes: { [STATE_ATTR]: ALL_DONE } });
  const lines = await useFlyer(f);
  assert.ok(lines.some((line) => line.includes(EXPIRED_LINE)), JSON.stringify(lines));
});

test("control: before the errands are done the flyer does nothing", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0 });
  const lines = await useFlyer(f);
  assert.ok(!lines.some((line) => line.includes(EXPIRED_LINE)), JSON.stringify(lines));
});
