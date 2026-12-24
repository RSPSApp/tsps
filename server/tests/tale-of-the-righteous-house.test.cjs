// Run after `yarn build`: node --test tests/tale-of-the-righteous-house.test.cjs
//
// Phileas' trashed house in Tale of the Righteous, as five public rsprox.com recordings on normal worlds show it
// (44d8e050b28d435994838b4c3f8d6dbf ticks 2080-2084; docs/quests/tale-of-the-righteous/README.md has the others): nothing
// at the door, and the player's line with its stage the tick after they step inside. Real packets, every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const STAGE_VARBIT = 6358;
const SENT_BY_LORD = 15, HOUSE_SEEN = 16;
const DOOR = [1540, 3570], INSIDE = [1541, 3570], STREET = [1530, 3570];
const CLOSED_DOOR = 42120;
const LINE = "Err, this doesn't look good. I'd better tell Lord Shayzien.";

before(async () => {
  h.key = "tale_of_the_righteous";
  await h.setup([DOOR], { definitions: true });
});
after(h.teardown);

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const state = (f) => [h.stage(f), f.player.getPacketSender().getVarbit(STAGE_VARBIT), h.shown(f)?.text ?? null];
const click = (f, [x, y]) => f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0 }]);
const NOTHING = [SENT_BY_LORD, SENT_BY_LORD, null], SEEN = [HOUSE_SEEN, HOUSE_SEEN, LINE];

/** A player at the door, which they have opened. */
async function atDoor(t, stage = SENT_BY_LORD) {
  const f = h.actor(t, { stage, at: [...DOOR, 0], done: ["client_of_kourend"] });
  f.player.setRunning(false);
  h.ticks(f, 5);
  await h.dispatch(f, { type: "object_option", id: CLOSED_DOOR, x: DOOR[0], y: DOOR[1], clickType: 1 });
  h.ticks(f, 3);
  assert.deepEqual(at(f), DOOR);
  return f;
}
async function stepInside(f) {
  await click(f, INSIDE);
  for (let i = 0; i < 4 && at(f)[0] < INSIDE[0]; i++) h.tick(f);
  assert.deepEqual(at(f), INSIDE);
}

test("the player notices the room the tick after stepping inside, not at the door", async (t) => {
  const f = await atDoor(t);
  assert.deepEqual(state(f), NOTHING, "at the open door");
  await stepInside(f);
  assert.deepEqual(state(f), NOTHING, "on the tick of the step");
  h.tick(f);
  assert.deepEqual(state(f), SEEN);
  await h.continueLine(f);
  h.ticks(f, 3);
  assert.deepEqual(state(f), [HOUSE_SEEN, HOUSE_SEEN, null], "said once");
});

test("a player who clicks straight back out gets the stage, but the line closes at once and is not said again", async (t) => {
  const f = await atDoor(t);
  await stepInside(f);
  await click(f, DOOR);
  h.tick(f);
  assert.deepEqual(state(f), [HOUSE_SEEN, HOUSE_SEEN, null], "the look comes first, then the step");
  h.ticks(f, 2);
  assert.deepEqual(at(f), DOOR);
  await stepInside(f);
  h.ticks(f, 3);
  assert.deepEqual(state(f), [HOUSE_SEEN, HOUSE_SEEN, null]);
});

test("a player moved out of the house in that tick sees it on the next visit", async (t) => {
  const f = await atDoor(t);
  await stepInside(f);
  f.player.moveTo(new h.core.Location(...STREET, 0));
  h.ticks(f, 3);
  assert.deepEqual(state(f), NOTHING);
  f.player.moveTo(new h.core.Location(...INSIDE, 0));
  h.ticks(f, 2);
  assert.deepEqual(state(f), SEEN);
});

test("a teleport under way, a death or a logout in that tick leaves it for the next visit", async (t) => {
  for (const [how, leave] of [
    ["a teleport", (f) => h.core.TeleportHandler.teleport(f.player, new h.core.Location(3222, 3218, 0), h.core.TeleportType.NORMAL, false)],
    ["a death", (f) => f.player.appendDeath()],
    ["a logout", (f) => {
      h.core.World.getPlayers().remove(f.player);
      assert.equal(f.player.isRegistered(), false);
    }],
  ]) {
    const f = await atDoor(t);
    await stepInside(f);
    leave(f);
    h.ticks(f, 2);
    assert.deepEqual(state(f), NOTHING, how);
  }
});

test("a task cancelled with the player's others does not hold the line back", async (t) => {
  const f = await atDoor(t);
  await stepInside(f);
  h.core.TaskManager.cancelTasks(f.player);
  h.tick(f);
  assert.deepEqual(state(f), SEEN);
});

test("nobody but a player Lord Shayzien has sent notices it", async (t) => {
  for (const stage of [0, 14, HOUSE_SEEN, 17]) {
    const f = await atDoor(t, stage);
    await stepInside(f);
    h.ticks(f, 3);
    assert.deepEqual([h.stage(f), h.shown(f)], [stage, null], String(stage));
  }
});
