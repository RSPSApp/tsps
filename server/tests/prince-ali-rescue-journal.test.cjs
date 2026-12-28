// Run after `yarn build`: node --test tests/prince-ali-rescue-journal.test.cjs
// Prince Ali Rescue's journal: the recorded pages, and the line Quest Helper reads once Osman has the key imprint.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { lines, open } = require("./helpers/quest-journal.cjs").questJournal("prince_ali_rescue");

const KEY_MADE = "made a copy of the key to his cell";
const LEELA = { "prince-ali-rescue:leela-met": true };
const [WIG, PINK_SKIRT, PASTE, KEY] = [2419, 1013, 2424, 2418];

test("Quest Helper's key line comes with the key made, and stays", () => {
  const said = (...state) => lines(...state).some((l) => l.includes(KEY_MADE));
  assert.equal(said(20), false);
  assert.equal(said(20, LEELA), false);
  for (const state of [[21, LEELA], [21], [22, LEELA], [22, LEELA, [KEY]], [30], [40], [50], [100], [110]]) assert.equal(said(...state), true, String(state[0]));
});

test("Leela's plan replaces Osman's paragraph, and the disguise is said to be carried only when it is", () => {
  assert.match(open(lines(20))[0], /^\{I spoke to \[Osman\{/);
  const plan = open(lines(20, LEELA));
  assert.match(plan[0], /^\{To free \[Prince Ali\{/);
  assert.ok(plan.includes("{disguise. I do not have all of these with me."));
  assert.ok(open(lines(20, LEELA, [WIG, PINK_SKIRT, PASTE])).includes("{disguise. I have all of these with me."));
});

test("each later stage strikes out what is done and leaves one task", () => {
  const first = { 10: /Chancellor Hassan/, 30: /Prince Ali's Personal Guard/, 40: /get \[Lady Keli\{ out of the way/, 50: /use the \[Cell Key/, 100: /able to free \[Prince Ali/, 110: /QUEST COMPLETE/ };
  for (const [stage, text] of Object.entries(first)) assert.match(open(lines(Number(stage)))[0], text, `stage ${stage}`);
});
