// Run after `yarn build`: node --test tests/next-line.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");
const NextLine = require("../plugins/world/NextLine");

const CHATBOX = (162 << 16) | 568;
const onNextLine = (player, clickedMount, talk, click = {}) => NextLine.onNextLine({ player, clickedMount, ...click }, talk);
/** A player whose chatbox shows a line of `talk` in a box of `groupId`; every `show` mounts a new one. */
function reader() {
  let box, line, owner;
  const player = {
    getPacketSender: () => ({ getSubInterfaceAt: (target) => (target === CHATBOX ? box : undefined), getChatboxOwner: () => owner }),
    getDialogueManager: () => ({ getCurrent: () => line }),
  };
  return { player, show(talk, groupId, next = {}) {
    box = { targetUid: CHATBOX, groupId };
    line = next;
    owner = talk;
    return box;
  } };
}

test("each further Continue on a line counts on the same talk's next line in the same kind of box", () => {
  const f = reader(), talk = {}, first = f.show(talk, 231);
  assert.equal(onNextLine(f.player, first), false, "its own line is no next line");
  for (let i = 0; i < 2; i++) {
    f.show(talk, 231);
    assert.equal(onNextLine(f.player, first), true);
  }
});

for (const [what, show] of Object.entries({
  "the other speaker's line": (f, talk) => f.show(talk, 217),
  "an item box": (f, talk) => f.show(talk, 193),
  "a menu": (f, talk) => f.show(talk, 219),
  "another talk's line": (f) => f.show({}, 231),
  "a line nobody owns": (f) => f.show(undefined, 231),
  "the same line drawn again": (f, talk, line) => f.show(talk, 231, line),
})) test(`it does not count on ${what}`, () => {
  const f = reader(), talk = {}, line = {}, first = f.show(talk, 231, line);
  onNextLine(f.player, first);
  show(f, talk, line);
  assert.equal(onNextLine(f.player, first), false);
});

test("a menu's click never counts on a later box, nor does one that found no box", () => {
  const f = reader(), talk = {}, menu = f.show(talk, 219);
  onNextLine(f.player, menu);
  f.show(talk, 219);
  for (const clicked of [menu, null, undefined]) assert.equal(onNextLine(f.player, clicked), false);
});

test("a talk whose every line has an owner of its own names itself", () => {
  const f = reader(), talk = {}, first = f.show({}, 231);
  onNextLine(f.player, first, talk);
  f.show({}, 231);
  assert.equal(onNextLine(f.player, first, talk), true);
  f.show({}, 231);
  assert.equal(onNextLine(f.player, first, {}), false);
});

test("a button's click is no Continue, as a packet or as an interface action", () => {
  const f = reader(), talk = {}, first = f.show(talk, 231);
  onNextLine(f.player, first);
  f.show(talk, 231);
  const counts = (click) => onNextLine(f.player, first, undefined, click);
  assert.deepEqual([{ packet: { type: "widget_action" } }, { opId: 1 }, { packet: { type: "dialogue_continue" } }, {}].map(counts), [false, false, true, true]);
});
