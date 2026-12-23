// Run after `yarn build`: node --test tests/nature-spirit-journal.test.cjs
// Nature Spirit's journal: the pages a live recording opened, and the two lines Quest Helper reads for the offerings.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { lines, open } = require("./helpers/quest-journal.cjs").questJournal("nature_spirit");

const FUNGUS = "Mort Myre Fungi was absorbed", SPELL = "spell scroll was absorbed";

test("each offering on its stone has its line, struck out", () => {
  for (const [fungus, spell] of [[false, false], [true, false], [false, true], [true, true]]) {
    const page = lines(50, { "nature-spirit:fungus-offering": fungus, "nature-spirit:spell-offering": spell });
    assert.equal(page.some((l) => l.startsWith("<str>") && l.includes(FUNGUS)), fungus);
    assert.equal(page.some((l) => l.startsWith("<str>") && l.includes(SPELL)), spell);
    assert.ok(open(page).includes("{I need to find '[Something with faith{'"));
  }
  assert.ok(!lines(60).some((l) => l.includes("absorbed")));
});

test("the recorded pages: how long each is and what it leaves to do", () => {
  const recorded = [
    [10, 4, "{I need to look for [Filliman Tarlock{ in the [Swamps {of Mort Myre{. I"],
    [20, 8, "{I think I need to convince this poor fellow [Tarlock{ that he's"],
    [25, 10, "{Perhaps I should try to help [Filliman{ to find his [journal{?"],
    [30, 12, "[Filliman{ might need [my help{ with his [plan{."],
    [35, 17, "[Filliman{ gave me a '[bloom'{ spell but I need to be [blessed{ at"],
    [40, 18, "{I need to collect '[something of nature.{'"],
    [50, 23, "{I have a [Mort Myre Fungi{, I hope this is what [Filliman{ wanted."],
    [60, 23, "[Filliman{ asked me to meet him in his [grotto{."],
    [65, 24, "[Filliman{ asked me to meet him in his [grotto{."],
    [75, 28, "{I need to use the [sickle{ to make the swamp bloom."],
    [85, 31, "[Filliman{ said something about a '[druid pouch{' perhaps this will"],
    [90, 32, "[Filliman{ asked me to kill [three ghasts{."],
    [95, 35, "[Filliman{ asked me to kill [three ghasts{."],
    [100, 36, "[Filliman{ asked me to kill [three ghasts{."],
    [105, 36, "{I should tell [Filliman{ that I've killed the [three ghasts{."],
    [110, 11, "<col=ff0000>QUEST COMPLETE!"],
  ];
  for (const [stage, length, first] of recorded) {
    const page = lines(stage);
    assert.equal(page.length, length, `stage ${stage}`);
    assert.equal(open(page)[0], first, `stage ${stage}`);
  }
});
