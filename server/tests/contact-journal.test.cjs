// Run after `yarn build`: node --test tests/contact-journal.test.cjs
// Contact!'s journal during the Giant Scarab fight: its own line, not the earlier Osman meeting line.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { lines, short } = require("./helpers/quest-journal.cjs").questJournal("contact");

test("the Giant Scarab fight has its own journal line", () => {
  const fight = short(lines(100)).join(" ");
  assert.match(fight, /defeat the \[Giant Scarab/);
  assert.doesNotMatch(fight, /agreed to meet/);
  assert.match(short(lines(90)).join(" "), /give him two hours/);
  assert.match(short(lines(110)).join(" "), /I defeated the \[Giant Scarab/);
});

test("stage 40 distinguishes Jex, the descent and the unread orders", () => {
  const page = (bits, items = []) => short(lines(40, { "quest.contact.bits": bits }, items)).join(" ");
  for (const flags of [0, -1, 16.5, "16", 32, [16]]) assert.match(page(flags), /Jex told me/);
  assert.match(page(16), /I climbed down/);
  assert.match(page(24), /find the parchment/);
  assert.match(page(24, [10585]), /read the bloody parchment/);
  assert.match(short(lines(50)).join(" "), /Maisa/);
});
