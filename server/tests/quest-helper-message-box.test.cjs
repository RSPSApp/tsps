// A message box's text is component 229:3 (rsprox.com, revision 243, 8292afa5a81342a999bd711229848baf, tick 5687: "messagebox:text
// (229:3)"). Quest Helper's pinned guides read most boxes there, but four quests still name 229:1, where the text was before the box had
// a frame: The Tourist Trap, Tribal Totem, Nature Spirit and The Fremennik Trials never saw their line and stayed on the step.
//
// Run after `yarn build`: node --test tests/quest-helper-message-box.test.cjs
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { withMessageBox } = require("../plugins/quests/questhelper/Runtime.QuestHelper");

const uid = (child) => (229 << 16) | child;
const LINE = "The captain starts rambling on about his days as a salty sea dog. He<br>looks quite distracted...";
const find = (widgets, id) => {
  for (const widget of widgets ?? []) {
    if (widget?.id === id) return widget;
    for (const key of ["children", "staticChildren", "dynamicChildren", "nestedChildren"]) {
      const found = find(widget?.[key], id);
      if (found) return found;
    }
  }
  return null;
};

test("a message box's line is also where the older guides look for it", () => {
  const flat = withMessageBox([{ id: uid(3), text: LINE }, { id: uid(0) }]);
  assert.equal(find(flat, uid(1))?.text, LINE);
  assert.equal(find(flat, uid(3))?.text, LINE, "and where the box has it");
});

test("in a browser's tree the frame takes the line, keeping what it is", () => {
  const tree = [{ id: uid(0), staticChildren: [{ id: uid(1), hidden: false, staticChildren: [{ id: uid(2), staticChildren: [{ id: uid(3), text: LINE }] }] }] }];
  const seen = withMessageBox(tree);
  const frame = find(seen, uid(1));
  assert.deepEqual([frame.text, frame.hidden], [LINE, false]);
  assert.equal(find(frame.staticChildren, uid(3))?.text, LINE);
  assert.equal(find(tree, uid(1)).text, undefined, "the browser's own tree is not changed");
});

test("no box open, or an empty one: nothing is added", () => {
  assert.deepEqual(withMessageBox([{ id: 5, text: "x" }]), [{ id: 5, text: "x" }]);
  assert.equal(find(withMessageBox([{ id: uid(3), text: "" }]), uid(1)), null);
  assert.equal(withMessageBox(undefined), undefined);
});
