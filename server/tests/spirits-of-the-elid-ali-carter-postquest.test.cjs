// Run after `yarn build`: node --test tests/spirits-of-the-elid-ali-carter-postquest.test.cjs
// Spirits of the Elid: after the quest, Ali the Carter (4746 at his Nardah tile
// (3421, 2914, 0)) talks about his dried-up business (Transcript:Ali the Carter,
// "standard-dialogue-after-completion-of-the-spirits-of-the-elid") instead of the
// pre-quest water-selling talk. Before the quest he still sells water (control).
// Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "spirits_of_the_elid";

const ALI = 4746, STAGE_COMPLETE = 60;
const CART_TILE = [3421, 2914, 0], PLAYER_TILE = [3421, 2915, 0];
before(() => h.setup([[3421, 2915]], { definitions: true }));
after(() => h.teardown());

async function talk(t, stage) {
  const f = h.actor(t, { at: PLAYER_TILE, stage });
  const npc = h.spawn(f, ALI, CART_TILE);
  assert.equal(npc.getContentId?.(f.player) ?? npc.getId?.(), ALI);
  return h.converse(f, () => h.talk(f, npc));
}

test("post-quest Ali the Carter talks about his dried-up business", async (t) => {
  const lines = await talk(t, STAGE_COMPLETE);
  assert.ok(lines.some((line) => line.includes("You look glum.")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("Water, water get your fresh water here")), JSON.stringify(lines));
});

test("control: before the quest Ali still sells his water", async (t) => {
  const lines = await talk(t, 0);
  assert.ok(lines.some((line) => line.includes("Water, water get your fresh water here")), JSON.stringify(lines));
});
