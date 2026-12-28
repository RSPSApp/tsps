"use strict";

/**
 * Managing Miscellania: Read on Ghrim's book opens book 392. The first spread is capture 91 t19979's (a Leagues V world,
 * before Royal Trouble; the words are the Wiki's Transcript:Ghrim's book). After Royal Trouble the book is the Wiki's 2nd
 * Edition, paged and titled as the Wiki's five pictures of it show, with its Etceterian Citizens section.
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

/** The title and every page (15 lines each), turning the pages with the next-page button. */
async function wholeBook(f) {
  const pages = [];
  let strings = await read(f);
  const title = strings.get(6);
  for (let spread = 0; spread < 10; spread++) {
    pages.push(side(strings, 44), side(strings, 60));
    const from = f.calls.length;
    await f.connection.dispatch([{ type: "dialogue_continue", widgetId: NEXT, childIndex: -1 }]);
    h.tick(f);
    strings = bookStrings(f, from);
    if (!strings.size) break;
  }
  return { title, pages };
}

/** The Wiki's pictures: every section starts a new page, and so does what runs over from one. */
function assertPageStarts(pages) {
  assert.deepEqual(pages.slice(2, 8).map((page) => page[0]), ["what methods you can use to", "Approval Ratings",
    "drop quite low over time if", "The Royal Coffers", "are distributed to your", "Division of Labour"]);
  assert.deepEqual(pages[2].slice(3, 5), ["in the pages that follow.", ""], "page 3 holds four lines");
  assert.deepEqual(pages[3].slice(12), ["all!", "", "Your approval rating will"], "page 4 ends mid-paragraph");
  assert.deepEqual(pages[5].slice(11), ["gather anything for you.", "", "Each day, one tenth of the", "contents of the royal coffers"]);
  assert.equal(pages[7][14], "gathering each resource.", "page 8 ends with Division of Labour");
}

test("Read on Ghrim's book opens the book with live's first spread", async (t) => {
  const f = h.actor(t, { at: CASTLE, items: [GHRIMS_BOOK] });
  const strings = await read(f);
  assert.equal(strings.get(6), "Managing Thine Kingdom for Noobes");
  assert.deepEqual([strings.get(9), strings.get(10)], ["1", "2"]);
  assert.deepEqual(side(strings, 44), COVER);
  assert.deepEqual(side(strings, 60), COLLECTING);
});

test("before Royal Trouble the first edition has four spreads, each section starting a page", async (t) => {
  const { title, pages } = await wholeBook(h.actor(t, { at: CASTLE, items: [GHRIMS_BOOK] }));
  assert.equal(title, "Managing Thine Kingdom for Noobes");
  assert.equal(pages.length, 8, "pages 1 to 8");
  assertPageStarts(pages);
  assert.ok(!pages.flat().some((line) => line.includes("2nd Edition") || line === "Etceterian Citizens"));
});

test("after Royal Trouble the 2nd Edition is titled so, has the blue cover line and Etceteria's citizens on page 9", async (t) => {
  const { title, pages } = await wholeBook(h.actor(t, { at: CASTLE, items: [GHRIMS_BOOK], done: ["lost_city", "nature_spirit", "royal_trouble"] }));
  assert.equal(title, "Managing Thine Kingdom for Noobes, 2nd Edition");
  assert.equal(pages.length, 10, "five spreads");
  assert.equal(pages[0][5], "<col=000080>2nd Edition</col>");
  assertPageStarts(pages);
  assert.deepEqual(pages[8], ["Etceterian Citizens", "", "Etceteria has pledged some of", "its subjects to gather",
    "resources for you. If you", "help them with their tasks,", "they will be as willing as any",
    "loyal Miscellanian to aid you", "and give you the results of", "their work.", "", "", "", "", ""]);
  assert.deepEqual(pages[9], Array(15).fill(""), "page 10 is empty");
});
