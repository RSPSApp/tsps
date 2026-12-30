// Run after `yarn build`: node --test tests/fritz-glassblower-subsequent.test.cjs
// Fritz the Glassblower (2053 at (2831, 3350, 0)): after discussing
// glassmaking with him once, his next Talk-to plays the subsequent dialogue
// ("have you come to sell me some molten glass?") instead of repeating the
// introduction. Wiki evidence (Transcript:Fritz the Glassblower); no
// recording checked. Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "one_small_favour";

const FRITZ = 2053;
const TILE = [2831, 3350, 0], PLAYER = [2831, 3349, 0];
const AFTER_LINE = "have you come to sell me some molten glass?";
before(() => h.setup([[2831, 3350]], { definitions: true }));
after(() => h.teardown());

test("a second talk to Fritz uses the subsequent dialogue", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0 });
  const npc = h.spawn(f, FRITZ, TILE);
  await h.converse(f, () => h.talk(f, npc), ["Yes please. I'd be fascinated to hear what you do."]);
  const lines = await h.converse(f, () => h.talk(f, npc));
  assert.ok(lines.some((line) => line.includes(AFTER_LINE)), JSON.stringify(lines));
});

const MOLTEN_GLASS = 1775, BUCKET_ITEM = 1925;
const explained = { "dialogue-handouts:fritz-explained": true };

test("selling molten glass: quote is 20 a piece and the exchange completes", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0, attributes: explained, items: [MOLTEN_GLASS, MOLTEN_GLASS, MOLTEN_GLASS] });
  const npc = h.spawn(f, FRITZ, TILE);
  const before = f.player.getInventory().getAmount(h.core.ItemIdentifiers.COINS);
  const lines = await h.converse(f, () => h.talk(f, npc), ["Yes", "Sure, that sounds like a fair price."]);
  assert.ok(lines.some((line) => line.includes("... 60 gold pieces!")), JSON.stringify(lines));
  assert.ok(lines.some((line) => line.includes("Thanks very much")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(MOLTEN_GLASS), 0, "the glass is Fritz's now");
  assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.COINS) - before, 60);
});

test("declining the quote keeps the glass and the coins", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0, attributes: explained, items: [MOLTEN_GLASS] });
  const npc = h.spawn(f, FRITZ, TILE);
  const lines = await h.converse(f, () => h.talk(f, npc), ["Yes", "Are you mad? I've run all over the island to make this glass."]);
  assert.ok(lines.some((line) => line.includes("Pity. Well you can find me here if you change your mind.")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(MOLTEN_GLASS), 1);
});

test("with no molten glass he will not pay for what you do not have", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0, attributes: explained });
  const npc = h.spawn(f, FRITZ, TILE);
  const lines = await h.converse(f, () => h.talk(f, npc), ["Yes"]);
  assert.ok(lines.some((line) => line.includes("not much point me trying to pay you for glass you don't have")), JSON.stringify(lines));
  assert.ok(lines.some((line) => line.includes("You bring glass, me pay shiny gold coins.")), JSON.stringify(lines));
});

test("repeat explanation with the bucket ends on the bucket line", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0, attributes: explained, items: [BUCKET_ITEM] });
  const npc = h.spawn(f, FRITZ, TILE);
  const lines = await h.converse(f, () => h.talk(f, npc), ["No", "Could you tell me how to make molten glass again, please?"]);
  assert.ok(lines.some((line) => line.includes("You can use the bucket I gave you earlier.")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("buy another from a general store")), JSON.stringify(lines));
});

test("repeat explanation without the bucket is refused one", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0, attributes: explained });
  const npc = h.spawn(f, FRITZ, TILE);
  const lines = await h.converse(f, () => h.talk(f, npc), ["No", "Could you tell me how to make molten glass again, please?"]);
  assert.ok(lines.some((line) => line.includes("Do I look like I'm made of buckets?")), JSON.stringify(lines));
});
