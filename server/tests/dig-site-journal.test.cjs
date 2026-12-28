// Run after `yarn build`: node --test tests/dig-site-journal.test.cjs
// The Dig Site's journal: Quest Helper tells the three students apart by their line and by the row it is on.
const assert = require("node:assert/strict");
require("./helpers/dig-site-suite.cjs");
const { test } = require("node:test");
const { lines, open } = require("./helpers/quest-journal.cjs").questJournal("the_dig_site");

const LOST = { green: "quest.the_dig_site.student.animal-skull", purple: "quest.the_dig_site.student.teddy", orange: "quest.the_dig_site.student.special-cup" };
/** TheDigSite.java: [text, first row, last row] for each student's answer, by exam. */
const ANSWERS = {
  1: { purple: ["She gave me an answer", 0, 999], orange: ["He gave me an answer to one of the questions", 20, 35], green: ["He gave me an answer to one of the questions", 0, 19] },
  2: { purple: ["<str>I need to speak to the student in the purple skirt about", 43, 52], orange: ["<str>I need to speak to the student in the orange top about the", 43, 52], green: ["<str>I need to speak to the student in the green top about the", 43, 52] },
  3: { purple: ["<str>I need to bring her an opal", 56, 63], orange: ["<str>I need to speak to the student in the orange top about the", 56, 63], green: ["<str>I need to speak to the student in the green top about the", 54, 63] },
};
/** The order Quest Helper sends the player round in. */
const ORDER = ["purple", "orange", "green"];

function state(exam, told, more = {}) {
  const attributes = { ...more };
  for (const key of ORDER) {
    const level = told.includes(key) ? exam : exam - 1;
    attributes[`dig-site:learnt-${key}`] = level;
    attributes[LOST[key]] = level > 0 ? 2 : 0;
  }
  return attributes;
}
const read = (exam, page) => ORDER.filter((key) => {
  const [text, first, last] = ANSWERS[exam][key];
  return page.slice(first, last + 1).some((line) => line.includes(text));
});

test("each exam: a student's answer is read as theirs, in the order Quest Helper asks them", () => {
  for (const exam of [1, 2, 3]) {
    for (let told = 0; told <= 3; told++) {
      const asked = ORDER.slice(0, told);
      const page = lines(exam + 1, state(exam, asked));
      assert.deepEqual(read(exam, page), asked, `exam ${exam}, ${told} told`);
      assert.equal(open(page).some((line) => line.startsWith("{I should talk to the Examiner to take my")), told === 3);
    }
  }
});

test("a lost item is asked for, and the opal once the student wants it", () => {
  const asked = open(lines(2, { [LOST.orange]: 1 }));
  assert.ok(asked.includes("{He has lost his [Special Cup{ and thinks he may have dropped"));
  assert.equal(lines(2, { [LOST.orange]: 2 }).some((line) => line.startsWith("<str>He has lost his Special Cup")), true);
  assert.equal(open(lines(4, state(3, []))).some((line) => line.includes("opal")), false);
  assert.ok(open(lines(4, state(3, [], { "dig-site:opal-asked": true }))).includes("{I need to bring her an opal."));
});

test("the letter and the discovery: one page each, one task open", () => {
  const cases = [
    [1, {}, /take the \[letter\{/], [1, { "quest.the_dig_site.letter_stamped": true }, /return the \[letter of recommendation/],
    [5, {}, /find from the digsite/], [5, { "dig-site:expert-letter": true }, /take the letter to a workman/],
    [6, {}, /investigate the dig shafts/], [7, {}, /ignite the \[Explosive Compound/], [8, {}, /interesting find in the secret room/],
    [9, {}, /QUEST COMPLETE/],
  ];
  for (const [stage, attributes, text] of cases) assert.match(open(lines(stage, attributes))[0], text, `stage ${stage}`);
  assert.match(open(lines(6, { "dig-site:bricks-searched": true }))[1], /move the rocks/);
});
