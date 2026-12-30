// Run after `yarn build`: node --test tests/colosseum-harminia-champion.test.cjs
// From Champion rank in the Fortis Colosseum (Glory 16000+), Harminia (12766
// at (1584, 3100, 0)) drops the farming menu and greets the contender
// (Transcript:Harminia), naming the exact title branch. Control: below
// Champion she keeps the farming menu. Real dispatch, cache and map via
// quest-capture-harness; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "one_small_favour";

const HARMINIA = 12766;
const TILE = [1584, 3100, 0], PLAYER = [1584, 3099, 0];
const GLORY_ATTR = "colosseum:glory";
const MENU_LINE = "Would you look after my crops for me?";
before(() => h.setup([[1584, 3100]], { definitions: true }));
after(() => h.teardown());

async function talkAtGlory(t, glory) {
  const f = h.actor(t, { at: PLAYER, stage: 0, attributes: { [GLORY_ATTR]: glory } });
  const npc = h.spawn(f, HARMINIA, TILE);
  return h.converse(f, () => h.talk(f, npc));
}

test("at Champion glory her talk names the Champion branch", async (t) => {
  const lines = await talkAtGlory(t, 16000);
  assert.ok(lines.some((line) => line.includes("you're that adventurer that has been taking on the Colosseum!")), JSON.stringify(lines));
  assert.ok(lines.some((line) => line.includes("The Champion!")), JSON.stringify(lines));
  assert.ok(lines.some((line) => line.includes("Best of luck on your journey, Champion!")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes(MENU_LINE)), JSON.stringify(lines));
});

test("at Grand Champion glory her talk names the Grand Champion branch", async (t) => {
  const lines = await talkAtGlory(t, 20000);
  assert.ok(lines.some((line) => line.includes("The Grand Champion!")), JSON.stringify(lines));
  assert.ok(lines.some((line) => line.includes("Best of luck on your journey, Grand Champion!")), JSON.stringify(lines));
});

test("control: below Champion she keeps the farming menu", async (t) => {
  const lines = await talkAtGlory(t, 12000);
  assert.ok(lines.some((line) => line.includes(MENU_LINE)), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("taking on the Colosseum")), JSON.stringify(lines));
});

test("the greeting is initial-only: a second talk returns to the menu", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0, attributes: { [GLORY_ATTR]: 20000 } });
  const npc = h.spawn(f, HARMINIA, TILE);
  const first = await h.converse(f, () => h.talk(f, npc));
  assert.ok(first.some((line) => line.includes("The Grand Champion!")), JSON.stringify(first));
  const second = await h.converse(f, () => h.talk(f, npc));
  assert.ok(second.some((line) => line.includes(MENU_LINE)), JSON.stringify(second));
  assert.ok(!second.some((line) => line.includes("taking on the Colosseum")), JSON.stringify(second));
});

test("a saved greeting stays finished: at Champion glory the menu plays", async (t) => {
  const f = h.actor(t, {
    at: PLAYER, stage: 0,
    attributes: { [GLORY_ATTR]: 20000, "colosseum:harminia-greeted": true },
  });
  const npc = h.spawn(f, HARMINIA, TILE);
  const lines = await h.converse(f, () => h.talk(f, npc));
  assert.ok(lines.some((line) => line.includes(MENU_LINE)), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("taking on the Colosseum")), JSON.stringify(lines));
});
