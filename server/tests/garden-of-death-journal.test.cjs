// Run after `yarn build`: node --test tests/garden-of-death-journal.test.cjs
// The Garden of Death's quest journal, against public rsprox.com 68af9cfd (revision 241), the one recording that opens it.
// Real packets, plugins, cache and map (tests/quest-capture-harness.cjs).
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const AT = [1309, 3469, 0];
const QUEST_LIST = (399 << 16) | 7, JOURNAL = 119, FIRST_LINE = 11, TITLE = 5;
const LATEST_JOURNAL = 3679, LINE_COUNT = 4398;
// The words that player had found by tick 8077: some of every tablet, all of none.
const WORDS = "island|water|time|vessel|north|west|poison|body|food|earth|make|yes|no|move|arrive|east|south|few|big|sun|moon|life|death|mind|home|air|fire";
const ALL = "little|time|soul|vessel|success|send|north|life|garden|below|water|lake|island|many|body|need|feed|knowledge|transfer|method|west|poison|land|arrive|death|create|deliver|south|east|forest|building|failure|plant|dark|home|destroy|no";

before(async () => { h.key = "the_garden_of_death"; await h.setup([AT]); });
after(() => h.teardown());

function actor(t, stage, words = "") {
  const f = h.actor(t, { stage, at: AT, done: [], items: [], attributes: { "garden-of-death:translations": words } });
  h.ticks(f, 6);
  return f;
}

/** "Read journal" on the quest's row, as the client sends it: what the journal interface was then sent. */
async function readJournal(f) {
  const from = f.calls.length;
  await h.dispatch(f, { type: "widget_action", widgetId: QUEST_LIST, groupId: 399, childId: 7, slot: 182, buttonNum: 2, option: "Read journal" });
  const calls = f.calls.slice(from), lines = [];
  const text = (child) => calls.filter((c) => c.name === "sendString" && c.args[1] === ((JOURNAL << 16) | child)).at(-1)?.args[0];
  for (let child = FIRST_LINE; text(child) !== undefined; child++) lines.push(text(child));
  const config = (id) => calls.filter((c) => c.name === "sendConfig" && c.args[0] === id).at(-1)?.args[1];
  return { lines, title: text(TITLE), latest: config(LATEST_JOURNAL), count: config(LINE_COUNT) };
}

// Tick, stage, lines, struck lines, last line.
const OPENINGS = [
  [6826, 2, 2, 0, "<col=000080>found a <col=800000>Journal<col=000080>. Maybe I should read it."],
  [6858, 4, 5, 0, "<col=000080>climb down into the <col=800000>Hole<col=000080> he has dug in the <col=800000>Camp<col=000080>."],
  [6893, 6, 7, 4, "<col=000080>what I can find."],
  [6905, 8, 8, 4, "<col=000080><col=800000>Tablet<col=000080>."],
  [6915, 10, 8, 4, "<col=000080><col=800000>Tablet<col=000080>."],
  [6924, 12, 7, 4, "<col=800000>Tablet<col=000080> along with a <col=800000>Translation List<col=000080>. I should inspect this <col=800000>List<col=000080>."],
  [6933, 14, 10, 4, "<col=000080><col=800000>Translations<col=000080> are by exploring the <col=800000>Ruin<col=000080>."],
  [7000, 16, 10, 7, "<col=000080>them to decipher the writing on the <col=800000>Stone Tablet<col=000080>."],
  [7291, 20, 13, 10, "<col=000080>explore this <col=800000>Ruin<col=000080> and see what I can find."],
  [7305, 22, 14, 10, "<col=000080>of the <col=800000>Ruin<col=000080>. I'll need to cut them away with some <col=800000>Secateurs<col=000080>."],
  [7323, 24, 13, 10, "<col=000080>explore this <col=800000>Ruin<col=000080> and see what I can find."],
  [7348, 26, 14, 10, "<col=000080>decipher the writing on it."],
  [7361, 28, 16, 13, "<col=000080>by exploring the <col=800000>Ruin<col=000080> beneath <col=800000>Lake Molch Island<col=000080>."],
  [7405, 30, 17, 13, "<col=000080>second <col=800000>Stone Tablet<col=000080>."],
  [7534, 34, 19, 16, "<col=000080>explore this <col=800000>Ruin<col=000080> and see what I can find."],
  [7556, 36, 20, 16, "<col=000080>decipher the writing on it."],
  [7567, 38, 22, 19, "<col=000080>exploring the <col=800000>Ruin<col=000080> beneath <col=800000>Kebos Swamp<col=000080>."],
  [7655, 40, 23, 19, "<col=000080>third <col=800000>Stone Tablet<col=000080>."],
  [7924, 44, 25, 22, "<col=000080>should explore this <col=800000>Ruin<col=000080> and see what I can find."],
  [7942, 46, 26, 22, "<col=000080>decipher the writing on it."],
  [7954, 48, 28, 25, "<col=000080>by exploring the <col=800000>Ruin<col=000080> beneath the <col=800000>Ruins of Morra<col=000080>."],
  [8029, 50, 29, 25, "<col=000080>fourth <col=800000>Stone Tablet<col=000080>."],
  [8041, 52, 29, 25, "<col=000080>fourth <col=800000>Stone Tablet<col=000080>."],
  [8051, 54, 30, 25, "<col=000080>should read it."],
  [8077, 56, 49, 36, "<col=800000>Tablet 4"],
];

test("the journal has live's lines at each of the 25 openings", async (t) => {
  for (const [tick, stage, count, struck, last] of OPENINGS) {
    const { lines } = await readJournal(actor(t, stage, WORDS));
    assert.equal(lines.length, count, `t${tick}`);
    assert.equal(lines.filter((line) => line.startsWith("<str>")).length, struck, `t${tick}`);
    assert.equal(lines.at(-1), last, `t${tick}`);
  }
});

test("t6826: the first page, its title and line count", async (t) => {
  const page = await readJournal(actor(t, 2));
  assert.deepEqual(page.lines, [
    "<col=000080>I searched a <col=800000>Camp<col=000080> south east of <col=800000>Mount Quidamortem<col=000080> and",
    "<col=000080>found a <col=800000>Journal<col=000080>. Maybe I should read it.",
  ]);
  assert.match(page.title, /^<col=7f0000>The Garden of Death/);
  assert.deepEqual([page.latest, page.count], [180, 2]);
});

test("t6905: a highlight that runs on to the next line", async (t) => {
  assert.deepEqual((await readJournal(actor(t, 8))).lines, [
    "<str>I searched a Camp south east of Mount Quidamortem and",
    "<str>found a Journal written by someone called Kasonde Shaw. The",
    "<str>Journal detailed Kasonde's search for traces left by an",
    "<str>ancient race known as the Old Ones.",
    "<col=000080>I climbed down into the <col=800000>Hole<col=000080> that <col=800000>Kasonde<col=000080> had dug in his <col=800000>Camp<col=000080>",
    "<col=000080>and found an <col=800000>Ancient Ruin<col=000080>. Within the <col=800000>Ruin<col=000080>, I found a <col=800000>Stone",
    "<col=800000>Tablet<col=000080> with some writing on it. I should see if I can decipher the",
    "<col=000080><col=800000>Tablet<col=000080>.",
  ]);
});

test("t8051: the note found, with everything before it struck through", async (t) => {
  assert.deepEqual((await readJournal(actor(t, 54, WORDS))).lines, [
    "<str>I searched a Camp south east of Mount Quidamortem and",
    "<str>found a Journal written by someone called Kasonde Shaw. The",
    "<str>Journal detailed Kasonde's search for traces left by an",
    "<str>ancient race known as the Old Ones.",
    "<str>I climbed down into the Hole that Kasonde had dug in his Camp",
    "<str>and found an Ancient Ruin. Within the Ruin, I found a Stone",
    "<str>Tablet along with a Translation List.",
    "<str>I explored the Ancient Ruin and was able to add some missing",
    "<str>Translations to the Translation List. I then used them to",
    "<str>decipher some of the writing on the Stone Tablet.",
    "<str>Using information from the Stone Tablet, I was able to find a",
    "<str>second Ancient Ruin beneath Lake Molch Island. Within the",
    "<str>Ruin, I found another Stone Tablet.",
    "<str>I explored the Ruin and was able to add some more missing",
    "<str>Translations to the Translation List. I then used them to",
    "<str>decipher some of the writing on the second Stone Tablet.",
    "<str>Using information from the second Stone Tablet, I was able to",
    "<str>find a third Ancient Ruin beneath Kebos Swamp. Within the",
    "<str>Ruin, I found another Stone Tablet.",
    "<str>I explored the Ruin and was able to add some more missing",
    "<str>Translations to the Translation List. I then used them to",
    "<str>decipher some of the writing on the third Stone Tablet.",
    "<str>Using information from the third Stone Tablet, I was able to",
    "<str>find a fourth Ancient Ruin beneath the Ruins of Morra. Within",
    "<str>the Ruin, I found another Stone Tablet.",
    "<col=000080>I explored the <col=800000>Ruin<col=000080> beneath the <col=800000>Ruins of Morra<col=000080> and was able",
    "<col=000080>to add some more missing <col=800000>Translations<col=000080> to the <col=800000>Translation List<col=000080>.",
    "<col=000080>I then used them to decipher some of the writing on the",
    "<col=000080>fourth <col=800000>Stone Tablet<col=000080>. While doing so, I found a <col=800000>Note<col=000080>. Perhaps I",
    "<col=000080>should read it.",
  ]);
});

test("t8077: the finished quest, with the tablets still to translate", async (t) => {
  assert.deepEqual((await readJournal(actor(t, 56, WORDS))).lines, [
    "<str>I searched a Camp south east of Mount Quidamortem and",
    "<str>found a Journal written by someone called Kasonde Shaw. The",
    "<str>Journal detailed Kasonde's search for traces left by an",
    "<str>ancient race known as the Old Ones.",
    "<str>I climbed down into the Hole that Kasonde had dug in his Camp",
    "<str>and found an Ancient Ruin. Within the Ruin, I found a Stone",
    "<str>Tablet along with a Translation List.",
    "<str>I explored the Ancient Ruin and was able to add some missing",
    "<str>Translations to the Translation List. I then used them to",
    "<str>decipher some of the writing on the Stone Tablet.",
    "<str>Using information from the Stone Tablet, I was able to find a",
    "<str>second Ancient Ruin beneath Lake Molch Island. Within the",
    "<str>Ruin, I found another Stone Tablet.",
    "<str>I explored the Ruin and was able to add some more missing",
    "<str>Translations to the Translation List. I then used them to",
    "<str>decipher some of the writing on the second Stone Tablet.",
    "<str>Using information from the second Stone Tablet, I was able to",
    "<str>find a third Ancient Ruin beneath Kebos Swamp. Within the",
    "<str>Ruin, I found another Stone Tablet.",
    "<str>I explored the Ruin and was able to add some more missing",
    "<str>Translations to the Translation List. I then used them to",
    "<str>decipher some of the writing on the third Stone Tablet.",
    "<str>Using information from the third Stone Tablet, I was able to",
    "<str>find a fourth Ancient Ruin beneath the Ruins of Morra. Within",
    "<str>the Ruin, I found another Stone Tablet.",
    "<str>I explored the Ruin beneath the Ruins of Morra and was able",
    "<str>to add some more missing Translations to the Translation List.",
    "<str>I then used them to decipher some of the writing on the",
    "<str>fourth Stone Tablet. This writing suggested that the Old Ones",
    "<str>were researching a method of Soul Transference, but that",
    "<str>they went extinct before they could finish their work. After",
    "<str>deciphering the Tablet, I found a Note from Kasonde. The Note",
    "<str>was directly written to me, and it revealed that Kasonde was",
    "<str>aware I'd been following him. The Note told me of his intention",
    "<str>to find more knowledge from the Old Ones, and it warned me",
    "<str>not to get in his way.",
    "",
    "<col=ff0000>QUEST COMPLETE!",
    "",
    "<col=000080>Although I've now partially deciphered the <col=800000>Tablets<col=000080> I found,",
    "<col=000080>and discovered the fate of the <col=800000>Old Ones<col=000080> in the process, there",
    "<col=000080>might still be more to discover. Perhaps I should return to the",
    "<col=000080><col=800000>Ancient Ruins<col=000080> and see if I can fully translate the <col=800000>Tablets<col=000080>.",
    "",
    "<col=000080>I still need to fully translate the following:",
    "<col=800000>Tablet 1",
    "<col=800000>Tablet 2",
    "<col=800000>Tablet 3",
    "<col=800000>Tablet 4",
  ]);
});

// Ours: no public recording opens the journal with a tablet, or all of them, fully translated.
test("a fully translated tablet is no longer listed, and none leaves the quest complete line last", async (t) => {
  // "Water" is wrong on the first tablet (rsprox.net 1692 t802 shows it in blue there), so without "lake" that tablet stays.
  const withoutLake = await readJournal(actor(t, 56, WORDS + "|little|soul|success|send"));
  assert.deepEqual(withoutLake.lines.slice(-4), ["<col=800000>Tablet 1", "<col=800000>Tablet 2", "<col=800000>Tablet 3", "<col=800000>Tablet 4"]);
  const first = await readJournal(actor(t, 56, WORDS + "|little|soul|success|send|lake"));
  assert.deepEqual(first.lines.slice(-4), ["<col=000080>I still need to fully translate the following:", "<col=800000>Tablet 2", "<col=800000>Tablet 3", "<col=800000>Tablet 4"]);
  const none = await readJournal(actor(t, 56, ALL));
  assert.equal(none.lines.length, 38);
  assert.equal(none.lines.at(-1), "<col=ff0000>QUEST COMPLETE!");
});
