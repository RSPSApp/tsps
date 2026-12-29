// Run after `yarn build`: node --test tests/forgettable-tale-seeds-and-letter.test.cjs
//
// Kelda seeds can always be had again until they are planted; the patch and Elstan's letter count once.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const DWARF = 3198;
const ELSTAN = 2663;
const PATCH = 8877;
const KELDA_SEED = 6112;
const BEER = 1917;
const LETTER = 6121;
const SEED_DIBBER = 5343;
const [BEER_GIVEN, SEEDS_GATHERED, RIND_ASKED, PLANTED, HOPS_HARVESTED, COMPLETE] = [3, 4, 5, 6, 7, 18];
const SEEDS = "quest.forgettable_tale.seeds";
const FARMING = "quest.forgettable_tale.farming";
const LETTER_STATE = "quest.forgettable_tale.letter";
const PATCH_TILE = [2853, 10203];

before(async () => {
  h.key = "forgettable_tale";
  await h.setup([[2913, 10224], [2854, 10204]]);
});
after(() => h.teardown());

const count = (f, id) => f.player.getInventory().getAmount(id);
const near = (t, options) => h.actor(t, { at: [2913, 10223, 0], done: ["giant_dwarf", "fishing_contest"], ...options });
const talkTo = (f, id) => {
  const npc = h.spawn(f, id, [2913, 10224, 0]);
  return () => h.talk(f, npc);
};

test("the first seed can still be had after leaving the talk once the beer is given", async (t) => {
  const f = near(t, { stage: 2, items: [BEER] });
  const talk = talkTo(f, DWARF);
  await talk();
  await h.choose(f, "I need to know about the Red Axe...");
  for (let i = 0; i < 20 && !/What wash that/.test(h.shown(f)?.text ?? ""); i++) await h.continueLine(f);
  assert.match(h.shown(f)?.text ?? "", /What wash that/);
  f.player.getDialogueManager().reset();
  assert.deepEqual([h.stage(f), count(f, BEER), count(f, KELDA_SEED)], [2, 0, 0]);
  await h.converse(f, talk, ["I need to know about the Red Axe..."]);
  assert.equal(count(f, KELDA_SEED), 1);
  assert.equal(f.player.getAttribute(SEEDS) & 1, 1);
  await h.converse(f, talk, ["I need to know about the Red Axe..."]);
  assert.equal(count(f, KELDA_SEED), 1, "once");
});

test("the first seed, had late, completes the four", async (t) => {
  const f = near(t, { stage: BEER_GIVEN, items: [KELDA_SEED, KELDA_SEED, KELDA_SEED], attributes: { [SEEDS]: 14 } });
  await h.converse(f, talkTo(f, DWARF), ["I need to know about the Red Axe..."]);
  assert.deepEqual([count(f, KELDA_SEED), h.stage(f)], [4, SEEDS_GATHERED]);
});

test("a seed lost after asking Rind is replaced", async (t) => {
  const f = near(t, { stage: RIND_ASKED, items: [KELDA_SEED, KELDA_SEED, KELDA_SEED], attributes: { [SEEDS]: 15 } });
  const talk = talkTo(f, DWARF);
  await h.converse(f, talk, ["I need to know about the Red Axe..."]);
  assert.deepEqual([count(f, KELDA_SEED), h.stage(f)], [4, RIND_ASKED]);
  await h.converse(f, talk, ["I need to know about the Red Axe..."]);
  assert.equal(count(f, KELDA_SEED), 4, "no more than four");
});

const plant = (f) => h.dispatch(f, {
  type: "item_on_object", itemId: KELDA_SEED, slot: f.player.getInventory().getSlotForItemId(KELDA_SEED), widgetId: 149 << 16,
  objectId: PATCH, x: PATCH_TILE[0], y: PATCH_TILE[1],
});
const gardener = (t, stage) => h.actor(t, {
  at: [PATCH_TILE[0] - 1, PATCH_TILE[1], 0], stage, done: [], items: [SEED_DIBBER, KELDA_SEED, KELDA_SEED, KELDA_SEED, KELDA_SEED],
  attributes: { [FARMING]: 3, [SEEDS]: 15 },
});

test("spare seeds are planted only while the quest still needs hops", async (t) => {
  const needed = gardener(t, RIND_ASKED);
  await plant(needed);
  h.ticks(needed, 5);
  assert.deepEqual([h.stage(needed), count(needed, KELDA_SEED)], [PLANTED, 0]);
  for (const stage of [HOPS_HARVESTED, COMPLETE]) {
    const f = gardener(t, stage);
    await plant(f);
    h.ticks(f, 5);
    assert.deepEqual([h.stage(f), count(f, KELDA_SEED)], [stage, 4]);
    assert.ok(f.messages.some(({ text }) => text === "You don't need to grow any more kelda hops."), JSON.stringify(f.messages));
  }
});

test("Elstan reads the letter once", async (t) => {
  const f = near(t, { stage: PLANTED, items: [LETTER], attributes: { [LETTER_STATE]: 0 } });
  const talk = talkTo(f, ELSTAN);
  await h.converse(f, talk);
  assert.deepEqual([count(f, LETTER), f.player.getAttribute(LETTER_STATE)], [0, 1]);
  for (const state of [1, 3]) {
    f.player.setAttribute(LETTER_STATE, state);
    f.player.getInventory().add(new h.core.Item(LETTER, 1), false);
    await h.converse(f, talk);
    assert.equal(f.player.getAttribute(LETTER_STATE), state, "a second copy changes nothing");
    f.player.getInventory().deleteNumber(LETTER, 1);
  }
});
