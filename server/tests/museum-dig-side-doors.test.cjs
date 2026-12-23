// Run after `yarn build`: node --test tests/museum-dig-side-doors.test.cjs
//
// Varrock Museum's south doors into the cleaning area (24565 at 3265,3441 and 24567 at 3264,3441, north
// edge). rsprox local recordings, main world: 1003041 ticks 665-672, 1003208 ticks 2773-2779 (in, left
// leaf), 1002900 ticks 18708-18713 (in by one leaf, out by the other) and 18731-18733; the guard's
// refusal is 1002760 ticks 4820-4823. Real map, packets and ticks.
const assert = require("node:assert/strict");
const { before, after, test, mock } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const INVISWALL = 38848, DOOR_OPEN = 62;
// Each closed leaf, and the loc live puts on the tile north of it: the other leaf's open id.
const LEFT = { id: 24565, x: 3265, open: 24568, openFace: 2 };
const RIGHT = { id: 24567, x: 3264, open: 24566, openFace: 0 };
const OUT_Y = 3441, IN_Y = 3442;
const REFUSAL = "Sorry, you can't come in here unless you've completed the Dig Site quest.";
const FREE_WORLD = "Sorry, you can't come in here.";

before(async () => {
  h.key = "the_dig_site";
  const world = require("../dist/game/definition/WorldDefinition"), read = world.readWorldConfig;
  const config = mock.method(world, "readWorldConfig", (...args) => {
    const actual = read(...args);
    return { ...actual, plugins: { ...actual.plugins, WorldAdmin: false } };
  });
  try { await h.setup([[3265, 3441]]); } finally { config.mock.restore(); }
});
after(() => h.teardown());

const actor = (t, { stage = 9, at }) => h.actor(t, { stage, at, done: [] });
const position = (f) => { const p = f.player.getLocation(); return [p.getX(), p.getY(), p.getZ()]; };
const click = (f, leaf) => h.dispatch(f, { type: "object_option", id: leaf.id, x: leaf.x, y: OUT_Y, clickType: 1 });
const walk = (f, x, y) => h.dispatch(f, { type: "move", worldX: x, worldY: y, modifierFlags: 0, run: false });
const locsAt = (x, y) => h.core.World.getObjects()
  .filter((o) => o.getLocation().getX() === x && o.getLocation().getY() === y && o.getLocation().getZ() === 0 && o.getType() === 0)
  .map((o) => [o.getId(), o.getFace()]);
const sounds = (f) => f.calls.filter((c) => c.name === "sendSoundEffect").map((c) => c.args[0]);
const isShut = (leaf) => !locsAt(leaf.x, OUT_Y).some(([id]) => id === INVISWALL) && !locsAt(leaf.x, IN_Y).some(([id]) => id === leaf.open);

function assertOpen(leaf) {
  assert.deepEqual(locsAt(leaf.x, OUT_Y), [[INVISWALL, 1]], "the blocker stands in the doorway");
  assert.deepEqual(locsAt(leaf.x, IN_Y), [[leaf.open, leaf.openFace]], "the open leaf stands on the tile north");
}

for (const [name, leaf, other] of [["left", LEFT, RIGHT], ["right", RIGHT, LEFT]]) {
  test(`the ${name} leaf alone opens, walks the player in and out, and shuts two ticks later`, async (t) => {
    const f = actor(t, { at: [leaf.x, OUT_Y, 0] });
    for (const y of [IN_Y, OUT_Y]) {
      f.calls.length = 0;
      await click(f, leaf);
      assert.deepEqual(position(f), [leaf.x, y, 0], "crossed on the tick of the click");
      assertOpen(leaf);
      assert.ok(isShut(other), "the other leaf stays shut");
      assert.deepEqual(sounds(f), [DOOR_OPEN]);
      h.tick(f);
      assertOpen(leaf);
      h.tick(f);
      assert.ok(isShut(leaf), "shut two ticks after opening");
      assert.equal(h.shown(f), null, "no guard line");
      assert.deepEqual(sounds(f), [DOOR_OPEN], "it shuts silently");
    }
  });
}

test("a player who walks up first is let in", async (t) => {
  const f = actor(t, { at: [3266, 3437, 0] });
  await click(f, LEFT);
  h.ticks(f, 8);
  assert.deepEqual(position(f), [LEFT.x, IN_Y, 0]);
  assert.ok(isShut(LEFT));
});

test("in by one leaf and straight out by the other", async (t) => {
  const f = actor(t, { at: [LEFT.x, OUT_Y, 0] });
  await click(f, LEFT);
  assert.deepEqual(position(f), [LEFT.x, IN_Y, 0]);
  await click(f, RIGHT);
  assert.deepEqual(position(f), [RIGHT.x, IN_Y, 0], "steps across inside to the other leaf");
  h.ticks(f, 2);
  assertOpen(RIGHT);
  h.ticks(f, 3);
  assert.deepEqual(position(f), [RIGHT.x, OUT_Y, 0]);
  assert.ok(isShut(LEFT) && isShut(RIGHT));
});

test("before The Dig Site is complete the guard refuses at both leaves", async (t) => {
  for (const leaf of [LEFT, RIGHT]) {
    for (const stage of [0, 8]) {
      const f = actor(t, { stage, at: [leaf.x, OUT_Y, 0] });
      await click(f, leaf);
      h.ticks(f, 3);
      assert.deepEqual(position(f), [leaf.x, OUT_Y, 0]);
      assert.equal(h.shown(f)?.text, REFUSAL);
      assert.equal(h.shown(f)?.npcId, h.core.NpcIdentifiers.MUSEUM_GUARD);
      assert.ok(isShut(leaf));
      assert.deepEqual(sounds(f), []);
    }
  }
});

test("a free world refuses entry; leaving is free in every case", async (t) => {
  const f = actor(t, { at: [LEFT.x, OUT_Y, 0] });
  const free = t.mock.method(h.core.WorldDefinition, "isMembersWorld", () => false);
  await click(f, LEFT);
  h.ticks(f, 3);
  assert.deepEqual(position(f), [LEFT.x, OUT_Y, 0]);
  assert.equal(h.shown(f)?.text, FREE_WORLD);
  f.player.closeInterruptibleInterfaces();
  h.quest().setStage(f.player, 0);
  f.player.setLocation(new h.core.Location(LEFT.x, IN_Y, 0));
  await click(f, LEFT);
  h.ticks(f, 3);
  assert.deepEqual(position(f), [LEFT.x, OUT_Y, 0]);
  assert.equal(h.shown(f), null);
  free.mock.restore();
});

test("nobody else can walk through while the door stands open", async (t) => {
  const owner = actor(t, { at: [LEFT.x, OUT_Y, 0] });
  const bystander = actor(t, { stage: 0, at: [LEFT.x, OUT_Y, 0] });
  h.tick(bystander); // placed and idle, so the walk below is taken on the door's open tick
  assert.equal(bystander.player.busy(), false);
  await click(owner, LEFT);
  assertOpen(LEFT);
  const opened = bystander.tick;
  await walk(bystander, LEFT.x, IN_Y);
  assert.equal(bystander.tick, opened + 1);
  assertOpen(LEFT);
  assert.notDeepEqual(position(bystander), [LEFT.x, IN_Y, 0]);
  h.ticks(bystander, 4);
  assert.ok(bystander.player.getLocation().getY() <= OUT_Y, "still outside");
});
