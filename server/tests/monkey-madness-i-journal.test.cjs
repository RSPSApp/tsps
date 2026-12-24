"use strict";
// Monkey Madness I's journal by chapter: the recorded page (rev 243) and the lines Quest Helper compares.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { questJournal } = require("./helpers/quest-journal.cjs");
const journal = questJournal("monkey_madness_i");

const Q = "quest.monkey_madness_i.", EXCHANGE = "monkey-madness-i:greegree-exchange";
const flags = (...names) => Object.fromEntries(names.map((name) => [Q + name, true]));
const MET = flags("garkor-met", "zooknock-met");
const AMULET = 4021, TALISMAN = 4023;
const has = (page, text) => page.some((line) => line.includes(text));

test("the page on reaching Ape Atoll is the recorded one", () => {
  assert.deepEqual(journal.short(journal.lines(7)).slice(0, 8), [
    "[Chapter 1:",
    "",
    "~I have found that the 10th squad were indeed blown off",
    "~course and never reached the shipyard. I am currently on a",
    "~mission for King Narnode Shareen to investigate their",
    "~whereabouts.",
    "",
    "[Chapter 2:",
  ]);
  assert.deepEqual(journal.open(journal.lines(7)), ["[Chapter 1:", "[Chapter 2:"]);
});

test("each item handed to Zooknock is struck out once he has it", () => {
  const AMULET_ITEMS = { "dentures-given": "Something to do with monkey speech.", "bar-given": "A gold bar.", "mould-given": "A monkey amulet mould." };
  for (const given of [[], ["dentures-given"], ["dentures-given", "mould-given"], Object.keys(AMULET_ITEMS)]) {
    const page = journal.lines(7, { ...MET, ...flags(...given) });
    for (const [name, text] of Object.entries(AMULET_ITEMS)) {
      assert.equal(has(page, `<str> - ${text}`), given.includes(name), text);
      assert.ok(has(page, ` - ${text}`), text);
    }
  }
  const TALISMAN_LINE = "<str> - An authentic magical monkey talisman.", REMAINS_LINE = "<str> - Some kind of monkey remains.";
  const states = [
    [{}, [AMULET, TALISMAN], false, false],
    [{ [EXCHANGE]: { initial: true, talisman: true, talismanCredit: true } }, [AMULET], true, false],
    [{ [EXCHANGE]: { initial: true, talisman: true, talismanCredit: true, remains: 3179, remainsCredit: true } }, [AMULET], true, true],
    [flags("talisman-given"), [AMULET], true, false], // a save from before the exchange was kept
  ];
  for (const [attributes, items, talisman, remains] of states) {
    const page = journal.lines(7, { ...MET, ...attributes }, items);
    assert.equal(has(page, TALISMAN_LINE), talisman);
    assert.equal(has(page, REMAINS_LINE), remains);
    assert.ok(!has(page, "A gold bar."), "the amulet's list is over");
    assert.ok(has(page, "I can understand the monkeys"));
  }
  const amuletLost = journal.lines(7, MET, [TALISMAN]);
  assert.ok(has(amuletLost, "An authentic magical monkey talisman."));
  assert.ok(!has(amuletLost, "I can understand the monkeys"));
});

test("Awowogei's favour is there once he has the monkey, and every page says what is left", () => {
  const favour = "appear to have earnt Awowogei's favour.";
  const steps = [
    [8, {}, false], [8, flags("garkor-disguised"), false], [8, flags("garkor-disguised", "awowogei-met"), false],
    [8, flags("garkor-disguised", "awowogei-met", "monkey-delivered"), true],
    [8, flags("garkor-disguised", "awowogei-met", "monkey-delivered", "sigil-given"), true],
    [8, flags("garkor-disguised", "awowogei-met", "monkey-delivered", "sigil-given", "demon-killed"), false],
  ];
  let last = [];
  for (const [stage, attributes, expected] of steps) {
    const page = journal.lines(stage, attributes), open = journal.open(page);
    assert.equal(has(page, favour), expected);
    assert.ok(open.length > 3);
    assert.notDeepEqual(open, last);
    last = open;
  }
  for (let stage = 1; stage < 7; stage++) assert.ok(journal.open(journal.lines(stage)).length >= 3, `stage ${stage}`);
  assert.ok(journal.open(journal.lines(9)).includes("<col=ff0000>QUEST COMPLETE!</col>"));
  assert.ok(has(journal.lines(10), "<str>I found Daero and enrolled"));
});
