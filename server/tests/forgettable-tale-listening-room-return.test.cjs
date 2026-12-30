// Run after `yarn build`: node --test tests/forgettable-tale-listening-room-return.test.cjs
//
// The listening room's back entrance (8883) returns to Room 1's chasm. It left the player on Room 1's map with
// the tunnel still recorded as the listening room, so the box gave nothing and the cart said the junction was
// blocked. Room 1 (and Room 3 from the archive) must be entered again.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const STORY_EXIT_PREV = 8883;
const BOX = 8879;
const START = [1861, 4955, 1];
const ROOM = "quest.forgettable_tale.tunnel-room";
const EAVESDROPPED = 14;

before(async () => {
  h.key = "forgettable_tale";
  await h.setup([[1861, 4955]]);
});
after(() => h.teardown());

const xyz = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };

function click(f, id, [x, y, z], actions) {
  h.PM.emitObjectInteraction({
    player: f.player, objectId: id, object: new h.core.GameObject(id, new h.core.Location(x, y, z), 10, 0, null),
    definition: { getActions: () => actions, getName: () => "" }, location: { x, y, z }, clickType: 1, handled: false,
  });
  const text = h.shown(f)?.text ?? null;
  f.player.getDialogueManager().reset();
  return text;
}
const searchBox = (f) => click(f, BOX, [1862, 4954, 1], ["Search"]);

test("the listening room's back entrance puts the player back in Room 1, where its box still works", (t) => {
  const f = h.actor(t, { at: [1868, 4983, 2], stage: EAVESDROPPED, done: ["giant_dwarf"], attributes: { [ROOM]: 2 } });
  click(f, STORY_EXIT_PREV, [1867, 4983, 2], ["Enter"]);
  assert.deepEqual(xyz(f), START, "back at Room 1's chasm");
  assert.equal(f.player.getAttribute(ROOM), 1, "Room 1 again, not the listening room");
  assert.match(searchBox(f) ?? "", /green stone and a yellow stone/, "Room 1's box gives its stones again");
});
