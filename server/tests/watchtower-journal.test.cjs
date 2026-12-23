// Run after `yarn build`: node --test tests/watchtower-journal.test.cjs
// The Watchtower's journal: the lines Quest Helper compares that the capture's pages do not show, and the end.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { lines, open } = require("./helpers/quest-journal.cjs").questJournal("watchtower");

const DRAGON_BONES = 536;
const bits = (...set) => ({ "quest.watchtower.bits": set.reduce((value, bit) => value | (1 << bit), 0) });

test("Toban's entry: asked for, carried, given", () => {
  const toban = (page) => page.filter((line) => /Toban/.test(line)).join("|");
  assert.equal(toban(lines(2)), "");
  assert.equal(toban(open(lines(2, bits(0)))), "{Toban wants me to give him [some dragon bones.");
  assert.equal(toban(open(lines(2, bits(0), [DRAGON_BONES]))), "{I have the [dragon bones{; I should give them to [Toban{ for a");
  assert.equal(toban(lines(2, bits(0, 1), [DRAGON_BONES])), "<str>I gave the dragon bones to Toban.");
});

test("the rock cake, and the four skavids' words", () => {
  const cake = "<str>I gave the north-east guard a rock cake.";
  assert.equal(lines(4).includes(cake), false);
  assert.equal(lines(4, bits(11)).at(-1), cake);
  const words = lines(6, bits(12, 13, 14, 15, 16));
  for (const phrase of ["'Bidith tanath'", "'Gor cur'", "'Cur bidith'", "'Gor nod'"]) {
    assert.equal(words.filter((line) => line.includes(phrase)).length, 1, phrase);
    assert.equal(lines(6, bits(12)).some((line) => line.includes(phrase)), false, phrase);
  }
});

test("the end: the crystals, the pillars, and the spell scroll once it is read", () => {
  assert.match(open(lines(11))[0], /pillars/);
  const scroll = "<str>I read the scroll and gained a new teleport spell.";
  assert.equal(lines(13).includes(scroll), false);
  assert.equal(lines(14).includes(scroll), true);
  assert.equal(open(lines(14)).join(), "<col=ff0000>QUEST COMPLETE!");
});
