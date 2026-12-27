"use strict";

/**
 * Managing Miscellania: Read on Ghrim's book opens book 392, "Managing Thine Kingdom for Noobes". The first spread is
 * capture 91 t19979's (a Leagues V world, before Royal Trouble; the words are the Wiki's Transcript:Ghrim's book), and
 * after Royal Trouble the book is the Wiki's 2nd Edition with its Etceterian Citizens section.
 */
const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");

const GHRIMS_BOOK = 3901;
const BOOK = 392, NEXT = (BOOK << 16) | 77;
const CASTLE = [2503, 3858, 1];

h.key = "throne_of_miscellania";
before(() => h.setup([[2503, 3858]], { definitions: true }));
after(() => h.teardown());

const COVER = ["", "Managing Thine Kingdom", " - for Noobes", " - by A. Ghrim", "", "Wherein is contained the", "TRUE and TESTED",
  "knowledge of the AUTHOR", "in matters pertaining to the", "RUNNING of one's", "KINGDOM.", "", "", "", ""];
const COLLECTING = ["Collecting Resources", "", "Your loyal subjects will work", "hard to gather resources for", "you. When you wish to",
  "collect what has been", "gathered, talk to your Advisor", "so that they may deliver", "them to your bank.", "",
  "Remember to be patient!", "Rather than continually", "pestering your Advisor to", "check if more resources have",
  "been brought in yet consider"];

/** The text sent to each book component from call `from` on. */
function bookStrings(f, from) {
  const strings = new Map();
  for (const call of f.calls.slice(from)) {
    if (call.name === "sendString" && call.args[1] >> 16 === BOOK) strings.set(call.args[1] & 0xffff, call.args[0]);
  }
  return strings;
}
const side = (strings, first) => Array.from({ length: 15 }, (_, line) => strings.get(first + line));

async function read(f) {
  const from = f.calls.length;
  const slot = f.player.getInventory().getSlotForItemId(GHRIMS_BOOK);
  await h.dispatch(f, { type: "inventory_action", itemId: GHRIMS_BOOK, slot, widgetId: 149 << 16, option: "Read" });
  return bookStrings(f, from);
}

/** Every line of every spread, turning the pages with the next-page button. */
async function wholeBook(f) {
  const lines = [];
  let strings = await read(f);
  for (let spread = 0; spread < 10; spread++) {
    lines.push(...side(strings, 44), ...side(strings, 60));
    const from = f.calls.length;
    await f.connection.dispatch([{ type: "dialogue_continue", widgetId: NEXT, childIndex: -1 }]);
    h.tick(f);
    strings = bookStrings(f, from);
    if (!strings.size) break;
  }
  return lines;
}

test("Read on Ghrim's book opens the book with live's first spread", async (t) => {
  const f = h.actor(t, { at: CASTLE, items: [GHRIMS_BOOK] });
  const strings = await read(f);
  assert.equal(strings.get(6), "Managing Thine Kingdom for Noobes");
  assert.deepEqual([strings.get(9), strings.get(10)], ["1", "2"]);
  assert.deepEqual(side(strings, 44), COVER);
  assert.deepEqual(side(strings, 60), COLLECTING);
});

test("before Royal Trouble the book is the first edition; after it, the 2nd Edition with Etceteria's citizens", async (t) => {
  const first = await wholeBook(h.actor(t, { at: CASTLE, items: [GHRIMS_BOOK] }));
  assert.ok(first.includes("Division of Labour"));
  assert.ok(!first.includes("2nd Edition") && !first.includes("Etceterian Citizens"));
  const second = await wholeBook(h.actor(t, { at: CASTLE, items: [GHRIMS_BOOK], done: ["lost_city", "nature_spirit", "royal_trouble"] }));
  assert.ok(second.includes("2nd Edition") && second.includes("Etceterian Citizens"));
  assert.ok(second.includes("their work."), "the last section's last line");
});
