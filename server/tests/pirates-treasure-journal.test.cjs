"use strict";
// Pirate's Treasure's journal past the recorded pages: the lines Quest Helper compares, each at its part-step only.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { questJournal } = require("./helpers/quest-journal.cjs");
const journal = questJournal("pirates_treasure");

const A = "pirates-treasure.", RUM = 431, KEY = 432, MESSAGE = 433;
const facts = (employment, rum, bananas) => ({ [A + "employment"]: employment, [A + "rum"]: rum, [A + "bananas"]: bananas });
const plain = (page) => page.map((line) => line.replace(/<[^>]+>/g, ""));

test("the crate, the job, and the rum each have their line", () => {
  const pages = {
    hidden: journal.lines(1, facts(1, 1, 9)),
    filled: journal.lines(1, facts(1, 1, 10)),
    shipped: journal.lines(1, facts(0, 2, 0)),
    job: journal.lines(1, facts(2, 2, 0)),
    rum: journal.lines(1, facts(2, 0, 0), [RUM]),
  };
  const texts = {
    "in the crate and filled it with": ["filled"],
    "the crate has been shipped": ["shipped", "job"],
    "I have taken a job at": ["job"],
    "I should take it to": ["rum"],
  };
  for (const [text, where] of Object.entries(texts)) {
    for (const [name, page] of Object.entries(pages)) {
      assert.equal(plain(page).some((line) => line.includes(text)), where.includes(name), `${name}: ${text}`);
    }
  }
  assert.ok(plain(pages.hidden).includes("I have hidden my rum in the crate. I should fill it with bananas"), "the recorded page stays");
  assert.ok(journal.short(pages.job).includes("~I have spoken to Luthas, and the crate has been shipped to"));
});

test("a lost key, the note and the end follow the journal transcript", () => {
  assert.ok(plain(journal.lines(2, {}, [KEY])).includes("I have a key that can be used to unlock the chest that holds"));
  const lost = plain(journal.lines(2));
  assert.deepEqual(lost.slice(lost.indexOf("I have lost the key that Redbeard Frank gave me. I should see"))
    .filter(Boolean), ["I have lost the key that Redbeard Frank gave me. I should see", "if he has another."]);
  // The chest takes the key: with its message unread, the key is not lost.
  assert.deepEqual(journal.open(journal.lines(2, {}, [MESSAGE])),
    ["{I have opened the chest in the [Blue Moon{, and found a [note{", "{inside. I think it will tell me where to dig."]);
  assert.deepEqual(journal.open(journal.lines(3)).map((line) => line.replace(/^\{|\[/g, "")),
    ["The note reads 'Visit the city of the White Knights. In the", "park, Saradomin faces the X which marks the spot.'"]);
  assert.deepEqual(journal.open(journal.lines(4)), ["<col=ff0000>QUEST COMPLETE!</col>"]);
});
