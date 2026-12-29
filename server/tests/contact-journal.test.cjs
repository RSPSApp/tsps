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
