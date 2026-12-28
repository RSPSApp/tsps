"use strict";
// The Merchant's request in The Fremennik Trials' journal: a recording's lines (rev 241) and Quest Helper's two others.
require("./helpers/clean-hook-log.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { questJournal } = require("./helpers/quest-journal.cjs");
const journal = questJournal("fremennik_trials");

const TRIALS = "quest.fremennik_trials.trials", CHAIN = "quest.fremennik_trials.merchant_chain";
const state = (states) => states.reduce((bits, value, trial) => bits | (value << (3 * trial)), 0);
const started = 1;
/** Reveller, Bard and Hunter passed, the Merchant's trial running, as in the recording. */
const RECORDED = state([2, 2, 1, 0, 0, 0, 2]);

test("the page is the recording's, with the request of whoever asked last", () => {
  const recorded = (request) => [
    "~I spoke to Brundt the Fremennik chieftain, and he told me <str>that",
    "~I could join their tribe if I could pass some trials <str>and get",
    "~seven of the twelve council members votes.",
    "{I have [three{ votes so far",
    "",
    "{The [Merchant{ will vote for me if I can pass his trial.",
    "{Someone in this town has a [rare flower{ that he wants.",
    "",
    request,
    "",
    "~I now have the Hunter's vote at the council.",
    "",
    "",
    "~I now have the Reveller's vote at the council",
    "~I now have the Bard's vote at the council.",
  ];
  const requests = [
    [4, "{The [chieftain{ wants a [map of new hunting grounds{..."],
    [5, "{The [hunter{ is looking for a [custom bow string{..."],
    [6, "{The [armourer{ is looking for a [rare inedible fish{..."],
    [7, "{The [fisherman{ is looking for a [map of fishing spots{..."],
    [8, "{The [navigator{ is looking for a [weather forecast{..."],
    [9, "{The [seer{ is looking for a [warrior to be his bodyguard{..."],
    [10, "{The [warrior{ is looking for a [champions token{..."],
    [12, "{All [Askeladden{ wants is [some money{!"],
    [13, "{All [Askeladden{ wants is [some money{!"],
  ];
  for (const [asked, request] of requests) {
    const page = journal.short(journal.lines(started, { [TRIALS]: RECORDED, [CHAIN]: 1 + asked }));
    assert.deepEqual(page.slice(0, 15), recorded(request), `${asked} asked`);
  }
});

test("Quest Helper's texts stand in for the two requests no recording opens", () => {
  const request = (asked) => journal.open(journal.lines(started, { [TRIALS]: RECORDED, [CHAIN]: 1 + asked })).slice(3);
  assert.deepEqual(request(0), []);
  assert.deepEqual(request(2), [], "the Sailor and Olaf have no line");
  assert.deepEqual(request(3), ["{The [shopkeeper{ is looking for a [tax reduction{..."]);
  assert.deepEqual(request(11), ["{The [reveller{ is looking for a [legendary cocktail{..."]);
});

test("the Warrior's trial names Koschei, as recorded", () => {
  const page = journal.short(journal.lines(started, { [TRIALS]: state([2, 2, 2, 0, 0, 1, 2]) }));
  const at = page.indexOf("{The [Warrior{ will vote for me if I can pass his trial");
  assert.equal(page[at + 1], "{I need to fight [Koschei{ to the [death{ in [unarmed combat");
});
