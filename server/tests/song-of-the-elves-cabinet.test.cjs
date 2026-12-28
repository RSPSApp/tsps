// Run after `yarn build`: node --test tests/song-of-the-elves-cabinet.test.cjs
// Elena's cabinet in East Ardougne (sote_chemical_cabinet, 2590,3337). Searched on an account that had not started Biohazard, it
// answers with a game message on the tick of the search (rsprox 242/900272, a normal world, tick 398); while Elena is to be
// freed it offers her chemicals (rsprox 236/911323, ticks 1503-1511).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "song_of_the_elves";
const CABINET = 35796, CABINET_AT = [2590, 3337], BESIDE = [2591, 3338, 0];
const OTHER_CABINET = 41780;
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

const PROGRESS = "song-of-the-elves:elena-escape-progress", CHEMICAL_ASKED = 22, CHEMICAL_TAKEN = 24, CHEMICAL_GIVEN = 26;
const BLUE = 23792, CLEAR = 23794; // sote_chemical_1, sote_chemical_3
const OPTIONS = "The thin blue liquid.|The light green powder.|The thick clear liquid.|The dark red powder.|Nothing.";

/** One search in the escape's chapter, up to and including the box of what was taken: the lines, and the item in the box. */
async function take(t, items, pick, progress = CHEMICAL_ASKED) {
  const f = h.actor(t, { stage: FREEING_ELENA, at: BESIDE, items, attributes: { [PROGRESS]: progress } });
  await search(f);
  await h.continueLine(f);
  await h.choose(f, pick);
  const box = f.player.getDialogueManager().getCurrent?.()?.getItemId?.() ?? null;
  await h.converse(f, () => {});
  assert.equal(h.shown(f), null, "the search is over");
  assert.equal(answers(f).length, 0);
  return { f, box, said: f.said.map(({ who, title, text }) => `${who}${title ? `[${title}]` : ""}: ${text}`),
    held: (id) => f.player.getInventory().getAmount(id), progress: f.player.getAttribute(PROGRESS) };
}

test("while Elena is to be freed it offers her chemicals, and shows the one taken in an item box", async (t) => {
  const { f, box, said, held, progress } = await take(t, [], "The thick clear liquid.");
  assert.deepEqual(said, [
    "PLAYER: Now what did Elena say it looked like?",
    `menu[Which would you like to take?]: ${OPTIONS}`,
    "ItemStatementDialogue: You take the chemical from the cabinet.",
  ]);
  assert.equal(box, CLEAR);
  assert.equal(held(CLEAR), 1);
  assert.equal(progress, CHEMICAL_TAKEN);
  assert.equal(f.messages.some(({ text }) => /return your other chemical/.test(text)), false, "nothing was returned");
});

test("with a chemical in hand, the one taken replaces it", async (t) => {
  const { box, said, held } = await take(t, [CLEAR], "The thin blue liquid.");
  assert.deepEqual(said.slice(2), ["ItemStatementDialogue: You take the chemical from the cabinet and return your other chemical."]);
  assert.equal(box, BLUE);
  assert.deepEqual([held(BLUE), held(CLEAR)], [1, 0]);
});

test("another clear liquid after Elena has hers doesn't undo the hand-over", async (t) => {
  const { f, held, progress } = await take(t, [], "The thick clear liquid.", CHEMICAL_GIVEN);
  assert.equal(held(CLEAR), 1);
  assert.equal(progress, CHEMICAL_GIVEN);
  assert.equal(f.calls.some(({ name, args }) => name === "sendVarbit" && args[0] === 9016 && args[1] === CHEMICAL_TAKEN), false, "nor for the client");
});

test("clear liquid taken before Elena has asked for it doesn't skip her request", async (t) => {
  const { held, progress } = await take(t, [], "The thick clear liquid.", 20);
  assert.equal(held(CLEAR), 1);
  assert.equal(progress, 20);
});

test("Nothing. takes nothing", async (t) => {
  const { box, said, held } = await take(t, [], "Nothing.");
  assert.equal(said.length, 2, JSON.stringify(said));
  assert.equal(box, null);
  assert.deepEqual([held(BLUE), held(CLEAR)], [0, 0]);
});

test("another loc named Cabinet is not Elena's", async (t) => {
  const { GameObject, Location, ObjectDefinition, ObjectManager } = h.core, at = [2592, 3337];
  assert.equal(ObjectDefinition.forId(OTHER_CABINET).getName(), "Cabinet");
  const f = h.actor(t, { at: BESIDE });
  const other = new GameObject(OTHER_CABINET, new Location(...at, 0), 10, 0, null);
  ObjectManager.register(other, true);
  t.after(() => ObjectManager.deregister(other, true));
  h.ticks(f, 3);
  await h.clickObject(f, OTHER_CABINET, at);
  assert.equal(answers(f).length, 0);
});
