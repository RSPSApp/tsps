// Run after `yarn build`: node --test tests/wgs-spy-cell.test.cjs
// While Guthix Sleeps: the cell in the White Knights' castle is the barred room north of its gate (53281 at 2988,3343), x 2988 to
// 2990 and y 3344 to 3346. Its prisoner stands inside at (2989, 3344) and is talked to through the bars from (2989, 3343): rsprox
// recording 482 (revision 233), ticks 1889 and 2896. The truth serum is used on him from inside, through the gate from (2988, 3343) to
// (2988, 3344): recording 1698 (revision 226), ticks 3493 to 3525. After the quest the gate is locked: 482, ticks 2806 to 2808.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "while_guthix_sleeps";
const GATE = 53281, GATE_AT = [2988, 3343], OUTSIDE = [2988, 3343, 0], INSIDE = [2988, 3344, 0], CELL = [2989, 3344, 0];
const STRANGER = 13546, SUROK = 13548, SUPER_SERUM = 29531, LOCKED = "The gate is securely locked.";

before(() => h.setup([[2988, 3343], [2944, 3328]], { definitions: true }));
after(() => h.teardown());

const tile = (l) => [l.getX(), l.getY(), l.getZ()];
const at = (f) => tile(f.player.getLocation());
/** The quest's own prisoner, placed as the player comes into the castle's map square. */
function prisoner(f, id) {
  h.PM.emitPlayerMapSquareChange({ player: f.player, previous: new h.core.Location(2950, 3390, 0), location: f.player.getLocation() });
  h.tick(f);
  const found = [...h.core.World.getNpcs()].filter((npc) => npc?.getId?.() === id && npc.getOwner?.() === f.player);
  assert.equal(found.length, 1, "one of him");
  return found[0];
}

test("the gate leads into the cell and out again", async (t) => {
  const f = h.actor(t, { stage: 300, at: OUTSIDE });
  await h.clickObject(f, GATE, GATE_AT);
  assert.deepEqual(at(f), INSIDE);
  await h.clickObject(f, GATE, GATE_AT);
  assert.deepEqual(at(f), OUTSIDE);
});

test("it is locked until the super truth serum is ready", async (t) => {
  const f = h.actor(t, { stage: 250, at: OUTSIDE });
  await h.clickObject(f, GATE, GATE_AT);
  assert.deepEqual(at(f), OUTSIDE);
  assert.equal(h.shown(f)?.text, LOCKED);
});

test("it is locked again after the quest, and lets out a player who is still inside", async (t) => {
  const f = h.actor(t, { stage: 900, at: [2989, 3343, 0] });
  await h.clickObject(f, GATE, GATE_AT);
  assert.equal(at(f)[1], 3343, "still outside");
  assert.equal(h.shown(f)?.text, LOCKED);
  f.player.moveTo(new h.core.Location(...INSIDE));
  h.tick(f);
  await h.clickObject(f, GATE, GATE_AT);
  assert.deepEqual(at(f), OUTSIDE);
});

test("the prisoner stands in the cell: the stranger, and Surok later", (t) => {
  for (const [stage, id] of [[250, STRANGER], [300, STRANGER], [620, SUROK], [900, SUROK]]) {
    const f = h.actor(t, { stage, at: OUTSIDE });
    assert.deepEqual(tile(prisoner(f, id).getLocation()), CELL, `stage ${stage}`);
  }
});

test("he is talked to through the bars", async (t) => {
  const f = h.actor(t, { stage: 250, at: [2989, 3341, 0] });
  await h.talk(f, prisoner(f, STRANGER));
  assert.ok(h.shown(f), "a talk opens");
  assert.equal(at(f)[1], 3343, "from the bars, outside");
});

test("the serum is for inside the cell", async (t) => {
  const f = h.actor(t, { stage: 300, at: [2989, 3343, 0] });
  f.player.getInventory().adds(SUPER_SERUM, 1);
  const stranger = prisoner(f, STRANGER);
  await h.talk(f, stranger);
  assert.equal(h.shown(f), null, "not through the bars");
  f.player.moveTo(new h.core.Location(...OUTSIDE));
  h.tick(f);
  await h.clickObject(f, GATE, GATE_AT);
  assert.deepEqual(at(f), INSIDE);
  await h.talk(f, stranger);
  assert.ok(h.shown(f), "the talk with the serum opens");
});
