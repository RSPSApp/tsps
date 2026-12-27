// Run after `yarn build`: node --test tests/sins-lab-door.test.cjs
//
// The Meiyerditch Laboratories' double door (myq3_lab_door_locked_l/_r at 3629-3630,9680), through the real plugins,
// cache, map, packets and World turns.
//
// Opening (rsprox 241/900105 ticks 4008-4016 and 14947-14950, rsprox.net 395 ticks 23338-23426, 1636 ticks 4990-4996): the tick
// after the player reaches it inviswall stands in both doorway tiles and the open leaves on the tiles north, with sound
// 62, and the player steps across that same tick; two ticks later the door is back. The clicked side gets _l_open.
// Across to the north the player turns back to the door a tick later (395 tick 23403); to the south they don't turn.
// Damaged (rsprox.net 101 ticks 23394-23402; Wiki, Meiyerditch Laboratories): until the mutated bloodveld is dead.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "sins_of_the_father";
const LEFT = 17911, RIGHT = 17912, LEFT_OPEN = 38098, RIGHT_OPEN = 38099, INVISWALL = 38848;
const WEST = 3629, EAST = 3630, SOUTH_Y = 9680, NORTH_Y = 9681;
const DOOR_OPEN = 62;
const BLOODVELD = 62, BLOODVELD_DEAD = 64, COMPLETE = 138;
const DAMAGED = "The door is damaged and can't be opened.";

before(() => h.setup([[WEST, SOUTH_Y]], { definitions: true }));
after(() => h.teardown());

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const loc = (x, y) => {
  const found = [];
  for (const list of h.core.MapObjects.mapObjects.values()) {
    for (const object of list) {
      const where = object.getLocation();
      if (object.getType() === 0 && where.getX() === x && where.getY() === y && where.getZ() === 0) found.push([object.getId(), object.getFace()]);
    }
  }
  return found;
};
/** What stands on the doorway and the tiles north of it: [west, east, north-west, north-east]. */
const door = () => [loc(WEST, SOUTH_Y), loc(EAST, SOUTH_Y), loc(WEST, NORTH_Y), loc(EAST, NORTH_Y)];
const SHUT = [[[LEFT, 1]], [[RIGHT, 1]], [], []];
const openTo = (west, east) => [[[INVISWALL, 1]], [[INVISWALL, 1]], [[west, 0]], [[east, 2]]];
const sounds = (f) => f.calls.filter((call) => call.name === "sendSoundEffect").map((call) => call.args[0]);

/** An actor whose clicks World.process reads, settled before the first one. */
function visitor(t, options) {
  const f = h.actor(t, options);
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  f.player.closeInterruptibleInterfaces();
  for (let i = 0; i < 3; i++) turn(f);
  assert.equal(f.player.busy(), false);
  f.faced = [];
  for (const name of ["setPositionToFace", "forcePositionToFace"]) {
    const original = f.player[name].bind(f.player);
    t.mock.method(f.player, name, (tile) => {
      if (tile) f.faced.push([tile.getX(), tile.getY()]);
      return original(tile);
    });
  }
  return f;
}

function turn(f) {
  f.tick++;
  h.core.World.process();
}

/** Open on a leaf, then one row per tick: where the player is and what the doorway holds. */
async function open(f, id, x, ticks) {
  f.calls.length = 0;
  await f.connection.dispatch([{ type: "object_option", id, x, y: SOUTH_Y, clickType: 1 }]);
  const rows = [];
  for (let i = 0; i < ticks; i++) {
    f.faced.length = 0;
    turn(f);
    rows.push({ at: at(f), faced: [...f.faced], door: door(), sounds: sounds(f).length, box: h.shown(f)?.text });
  }
  return rows;
}

/** The opening, wherever in the rows it starts: open with the player across, still open, shut again. */
function assertCrossing(f, rows, { opened, from, to }) {
  const first = rows.findIndex((row) => JSON.stringify(row.door) !== JSON.stringify(SHUT));
  assert.ok(first >= 0, "the door opened");
  if (first > 0) assert.deepEqual(rows[first - 1].at, from, "reached the door the tick before");
  assert.deepEqual(rows[first].door, opened, "both leaves swing north");
  assert.deepEqual(rows[first].at, to, "the player is across in the same tick");
  assert.equal(rows[first].sounds, 1, "with the opening sound");
  assert.deepEqual(rows[first + 1].door, opened, "open for a second tick");
  assert.deepEqual(rows[first + 2].door, SHUT, "and back two ticks after it opened");
  assert.deepEqual(rows.at(-1).at, to, "the player stays across");
  assert.deepEqual(rows[first + 1].faced, to[1] === NORTH_Y ? [[to[0], SOUTH_Y]] : [], "north of it they turn back to the door");
  assert.deepEqual(rows.slice(first + 2).flatMap((row) => row.faced), [], "and don't turn again");
  assert.deepEqual(sounds(f), [DOOR_OPEN], "it shuts without a sound");
  return first;
}

test("Open on the east leaf from up the passage: open and across the tick after arriving, shut two ticks later", async (t) => {
  const f = visitor(t, { stage: COMPLETE, at: [EAST, 9687, 0] });
  const rows = await open(f, RIGHT, EAST, 14);
  assertCrossing(f, rows, { opened: openTo(RIGHT_OPEN, LEFT_OPEN), from: [EAST, NORTH_Y], to: [EAST, SOUTH_Y] });
});

test("Open beside the door: it opens on the next tick", async (t) => {
  const f = visitor(t, { stage: COMPLETE, at: [EAST, NORTH_Y, 0] });
  const first = assertCrossing(f, await open(f, RIGHT, EAST, 6),
    { opened: openTo(RIGHT_OPEN, LEFT_OPEN), from: [EAST, NORTH_Y], to: [EAST, SOUTH_Y] });
  assert.equal(first, 0);
});

test("the west leaf from the south: the clicked side gets the _l_open leaf", async (t) => {
  const f = visitor(t, { stage: COMPLETE, at: [WEST, 9676, 0] });
  assertCrossing(f, await open(f, LEFT, WEST, 14),
    { opened: openTo(LEFT_OPEN, RIGHT_OPEN), from: [WEST, SOUTH_Y], to: [WEST, NORTH_Y] });
});

test("nobody else walks through the open door", async (t) => {
  const f = visitor(t, { stage: COMPLETE, at: [EAST, NORTH_Y, 0] });
  const other = visitor(t, { stage: 0, at: [WEST, NORTH_Y, 0] });
  await f.connection.dispatch([{ type: "object_option", id: RIGHT, x: EAST, y: SOUTH_Y, clickType: 1 }]);
  turn(f);
  assert.deepEqual(door(), openTo(RIGHT_OPEN, LEFT_OPEN));
  assert.equal(other.player.getMovementQueue().canWalkTo(new h.core.Location(WEST, SOUTH_Y, 0)), false);
  for (let i = 0; i < 3; i++) turn(f);
  assert.deepEqual(door(), SHUT);
});

for (const [name, stage] of [["before the quest", 0], ["with the bloodveld still alive", BLOODVELD]]) {
  test(`${name} the door is damaged, on either leaf`, async (t) => {
    for (const [id, x] of [[LEFT, WEST], [RIGHT, EAST]]) {
      const f = visitor(t, { stage, at: [x, 9684, 0] });
      const rows = await open(f, id, x, 8);
      const { who, text } = h.shown(f) ?? {};
      assert.deepEqual([who, text], ["StatementDialogue", DAMAGED], "a messagebox");
      const arrived = rows.findIndex((row) => row.at[1] === NORTH_Y);
      assert.equal(rows.findIndex((row) => row.box === DAMAGED), arrived + 1, "the tick after reaching the door");
      assert.deepEqual(rows.at(-1).at, [x, NORTH_Y], "the player stays north of it");
      assert.ok(rows.every((row) => JSON.stringify(row.door) === JSON.stringify(SHUT)), "and it never opens");
      assert.deepEqual(sounds(f), []);
    }
  });
}

test("the bloodveld's death opens it for good", async (t) => {
  const f = visitor(t, { stage: BLOODVELD_DEAD, at: [EAST, NORTH_Y, 0] });
  assertCrossing(f, await open(f, RIGHT, EAST, 6),
    { opened: openTo(RIGHT_OPEN, LEFT_OPEN), from: [EAST, NORTH_Y], to: [EAST, SOUTH_Y] });
});

test("ours: a player already south of the damaged door is let out", async (t) => {
  const f = visitor(t, { stage: 0, at: [WEST, SOUTH_Y, 0] });
  assertCrossing(f, await open(f, LEFT, WEST, 6),
    { opened: openTo(LEFT_OPEN, RIGHT_OPEN), from: [WEST, SOUTH_Y], to: [WEST, NORTH_Y] });
});
