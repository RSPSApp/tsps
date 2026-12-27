// The Final Dawn: the front doors of Janus's house in Civitas illa Fortis are locked. Open on either leaf rattles the
// lock and says so in a message box, and the leaf stays shut (rsprox 243/1003032 ticks 2110-2161, the left leaf;
// 243/2007595 ticks 1037-1175, the right one). Neither player had started the quest.
// From server/: node --test tests/final-dawn-front-doors.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const LOCKED = "The doors are securely locked.", LOCKED_SOUND = 2402;
const LEFT = { id: 56509, tile: [1648, 3096] }, RIGHT = { id: 56507, tile: [1647, 3096] };

before(async () => {
  h.key = "the_final_dawn";
  await h.setup([[1648, 3096]], { definitions: true });
  h.tick = h.worldTick;
});
after(() => h.teardown());

const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const actor = (t, tile, stage = 0) => {
  const f = h.actor(t, { stage, at: tile, done: stage ? ["the_heart_of_darkness", "perilous_moons"] : [] });
  h.ticks(f, 3);
  return f;
};
const shut = ({ id, tile: [x, y] }) => h.core.MapObjects.get(id, new h.core.Location(x, y, 0)) != null;
const click = ({ id, tile: [x, y] }) => ({ type: "object_option", id, x, y, clickType: 1 });

/** The ticks the lock's sound was sent on. */
const rattles = (f) => f.calls.filter((c) => c.name === "sendSoundEffect" && c.args[0] === LOCKED_SOUND).map((c) => c.tick);

for (const [leaf, door] of [["left", LEFT], ["right", RIGHT]]) {
  test(`the ${leaf} leaf is locked: the sound and the message box on one tick, on every Open`, async (t) => {
    const street = [...door.tile, 0];
    const f = actor(t, street);
    for (let opened = 1; opened <= 2; opened++) {
      await h.clickObject(f, door.id, door.tile);
      assert.equal(h.shown(f)?.text, LOCKED);
      assert.equal(rattles(f).length, opened);
      assert.equal(rattles(f).at(-1), f.tick, "with the box");
      await h.continueLine(f);
      assert.equal(h.shown(f), null, "one box");
    }
    h.ticks(f, 3);
    assert.deepEqual(at(f), street);
    assert.ok(shut(door));
  });
}

test("from down the street the box comes a tick after the last step (2007595 ticks 1037-1039)", async (t) => {
  const f = actor(t, [1644, 3099, 0]);
  const from = f.tick + 1; // the click's tick, and its first steps
  await h.dispatch(f, click(RIGHT));
  const path = [];
  while (!h.shown(f) && path.length < 10) {
    path.push(at(f).slice(0, 2));
    h.tick(f);
  }
  assert.deepEqual(path, [[1646, 3098], [1647, 3096]]);
  assert.equal(h.shown(f)?.text, LOCKED);
  assert.deepEqual(rattles(f), [from + 2]);
});

test("Open again with the box up rattles again and leaves one box (2007595 tick 1040)", async (t) => {
  const f = actor(t, [...RIGHT.tile, 0]);
  await h.clickObject(f, RIGHT.id, RIGHT.tile);
  await h.dispatch(f, click(RIGHT));
  h.ticks(f, 2);
  assert.equal(h.shown(f)?.text, LOCKED);
  assert.equal(rattles(f).length, 2);
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
});

// The hall behind the doors is reached through the inner door, open at stages 18 to 26 only; before and after, players
// have just the street side. 15 the window forced, 18 the inner door open, 26 after Janus.
const STREET = [1648, 3096, 0], HALL = [1648, 3095, 0];
for (const [stage, side, tile] of [[15, "the street", STREET], [18, "inside", HALL], [26, "inside", HALL], ["complete", "the street", STREET]]) {
  test(`at stage ${stage} the doors are locked from ${side} as well, and the quest stays where it is (ours)`, async (t) => {
    const value = stage === "complete" ? h.quest().completionValue : stage;
    const f = actor(t, tile, value);
    await h.clickObject(f, LEFT.id, LEFT.tile);
    assert.equal(h.shown(f)?.text, LOCKED);
    assert.equal(rattles(f).length, 1);
    assert.deepEqual(at(f), tile);
    assert.equal(h.stage(f), value);
  });
}
