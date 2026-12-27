// Run after `yarn build`: node --test tests/song-of-the-elves-cabinet.test.cjs
// Elena's cabinet in East Ardougne (sote_chemical_cabinet, 2590,3337). Searched on an account that had not started Biohazard, it
// answers with a game message on the tick of the search (rsprox recording 1002577, revision 242, tick 398); while Elena is to be
// freed it offers her chemicals (recording 1001293, ticks 1503-1511).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "song_of_the_elves";
const CABINET = 35796, CABINET_AT = [2590, 3337], BESIDE = [2591, 3338, 0];
const NOTHING = "You search the cabinet but find nothing of interest.";
const STARTED = 10, KNIGHTLY_DISGUISE = 20, FREEING_ELENA = 30, REVOLUTION = 40;
before(() => h.setup([CABINET_AT], { definitions: true }));
after(() => h.teardown());

const answers = (f) => f.messages.filter(({ text }) => text === NOTHING);

/** One Search from beside the cabinet: the tick of the click, and what came of it. */
async function search(f) {
  h.ticks(f, 3); // the new player's first ticks are the login's
  const clicked = f.tick;
  await h.clickObject(f, CABINET, CABINET_AT);
  return clicked;
}

for (const [when, stage] of [["before the quest", 0], ["at its start", STARTED], ["during the disguise", KNIGHTLY_DISGUISE], ["once Elena is free", REVOLUTION]]) {
  test(`${when} the cabinet holds nothing of interest`, async (t) => {
    const f = h.actor(t, { stage, at: BESIDE });
    const clicked = await search(f);
    assert.equal(h.shown(f), null, "no chatbox");
    assert.equal(answers(f).length, 1, JSON.stringify(f.messages));
    assert.ok(answers(f)[0].tick - clicked === 1, "on the tick of the search");
    assert.equal(f.messages.some(({ text }) => /nothing interesting/i.test(text)), false);
  });
}

test("after the quest it holds nothing of interest", async (t) => {
  const f = h.actor(t, { at: BESIDE });
  h.quest().setStage(f.player, h.quest().completionValue);
  assert.ok(h.quest().isComplete(f.player));
  await search(f);
  assert.equal(h.shown(f), null, "no chatbox");
  assert.equal(answers(f).length, 1);
});

test("searched twice, it answers twice", async (t) => {
  const f = h.actor(t, { at: BESIDE });
  await search(f);
  await search(f);
  assert.equal(answers(f).length, 2);
});

const taken = async (t, items, pick) => {
  const f = h.actor(t, { stage: FREEING_ELENA, at: BESIDE, items });
  const said = await h.converse(f, () => search(f), [pick]);
  assert.equal(answers(f).length, 0);
  return { f, said, held: (id) => f.player.getInventory().getAmount(id) };
};
const BLUE = 23792, CLEAR = 23794; // sote_chemical_1, sote_chemical_3

test("while Elena is to be freed it offers her chemicals, and shows the one taken in an item box", async (t) => {
  const { f, said, held } = await taken(t, [], "The thick clear liquid.");
  assert.deepEqual(said, [
    "PLAYER: Now what did Elena say it looked like?",
    "MENU[Which would you like to take?]: The thin blue liquid.|The light green powder.|The thick clear liquid.|The dark red powder.|Nothing.",
    "ItemStatementDialogue: You take the chemical from the cabinet.",
  ]);
  assert.equal(held(CLEAR), 1);
  assert.equal(f.messages.some(({ text }) => /return your other chemical/.test(text)), false, "nothing was returned");
});

test("with a chemical in hand, the one taken replaces it", async (t) => {
  const { said, held } = await taken(t, [BLUE], "The thick clear liquid.");
  assert.deepEqual(said.slice(2), ["ItemStatementDialogue: You take the chemical from the cabinet and return your other chemical."]);
  assert.deepEqual([held(BLUE), held(CLEAR)], [0, 1]);
});

test("Nothing. takes nothing", async (t) => {
  const { said, held } = await taken(t, [], "Nothing.");
  assert.equal(said.length, 2, JSON.stringify(said));
  assert.deepEqual([held(BLUE), held(CLEAR)], [0, 0]);
});
