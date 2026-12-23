// Run after `yarn build`: node --test tests/kings-ransom-cell-door.test.cjs
// King's Ransom: picking the lock of the Keep Le Faye cell takes the player through the door. The door
// (25876 at 1904,4273) closes the south edge of its tile, so a player inside the cell clicks it from that tile.
// The keep's ladder does not lead back to the jail (Wiki, Transcript:King's Ransom, "Attempting to go down the ladder").
// Who has to go back to the cell does so by the Camelot gates (camelot-gate.test.cjs).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const DOOR = 25876, OPEN_DOOR = 25877, LOCKPICK = 1523;
const DOOR_TILE = [1904, 4273, 0], OUTSIDE = [1904, 4272, 0];
const JAIL_LADDER = [25663, [1887, 4269, 0]], KEEP_LADDER = [25662, [1696, 4262, 0]], KEEP = [1695, 4262, 0];

before(async () => {
  h.key = "kings_ransom";
  await h.setup([[1904, 4273], [1887, 4269], [1696, 4262]]);
});
after(() => h.teardown());

const prisoner = (t, stage, at = [1904, 4275, 0], items = [LOCKPICK]) => h.actor(t, { at, stage, items, done: [] });
function tile(f) {
  const at = f.player.getLocation();
  return [at.getX(), at.getY(), at.getZ()];
}
async function clickDoor(f) {
  await h.clickObject(f, DOOR, DOOR_TILE);
  h.ticks(f, 3);
}

for (const stage of [45, 50, 55]) {
  test(`stage ${stage}: picking the lock takes the player out of the cell, to the ladder`, async (t) => {
    const f = prisoner(t, stage);
    await clickDoor(f);
    assert.deepEqual(tile(f), OUTSIDE);
    assert.equal(h.stage(f), 65);
    await h.clickObject(f, ...JAIL_LADDER);
    h.ticks(f, 25);
    assert.deepEqual(tile(f), KEEP, "the ladder is in reach without opening the door again");
  });
}

for (const at of [[1901, 4278, 0], [1903, 4273, 0], DOOR_TILE, [1905, 4273, 0], [1906, 4280, 0]]) {
  test(`from ${at.slice(0, 2)} inside the cell: out`, async (t) => {
    const f = prisoner(t, 55, at);
    await clickDoor(f);
    assert.deepEqual(tile(f), OUTSIDE);
  });
}

for (const at of [OUTSIDE, [1903, 4272, 0], [1905, 4270, 0]]) {
  test(`from ${at.slice(0, 2)} outside: in`, async (t) => {
    const f = prisoner(t, 55, at);
    await clickDoor(f);
    assert.deepEqual(tile(f), DOOR_TILE);
  });
}

test("the lockpick used on the door does the same", async (t) => {
  const f = prisoner(t, 55);
  const slot = f.player.getInventory().getSlotForItemId(LOCKPICK);
  await h.dispatch(f, { type: "item_on_object", itemId: LOCKPICK, slot, widgetId: 149 << 16, objectId: DOOR, x: DOOR_TILE[0], y: DOOR_TILE[1] });
  h.ticks(f, 10);
  assert.deepEqual(tile(f), OUTSIDE);
  assert.equal(h.stage(f), 65);
});

test("without a lockpick the player stays in, and another prisoner is not moved", async (t) => {
  const f = prisoner(t, 55), other = prisoner(t, 45, [1904, 4275, 0], []);
  await clickDoor(other);
  assert.deepEqual([tile(other), h.stage(other)], [DOOR_TILE, 45]);
  await clickDoor(f);
  assert.deepEqual(tile(f), OUTSIDE);
  assert.deepEqual([tile(other), h.stage(other)], [DOOR_TILE, 45]);
  await clickDoor(other);
  assert.deepEqual([tile(other), h.stage(other)], [DOOR_TILE, 45], "the lock holds for the next one");
});

test("once it is picked, the door opens like any other and the open door is walked through", async (t) => {
  const f = prisoner(t, 65);
  await clickDoor(f);
  assert.ok(h.core.MapObjects.get(OPEN_DOOR, new h.core.Location(...OUTSIDE), null), "it stands open");
  const other = prisoner(t, 55);
  await h.clickObject(other, ...JAIL_LADDER);
  h.ticks(other, 25);
  assert.deepEqual([tile(other), h.stage(other)], [KEEP, 55], "walking out picks no lock");
});

for (const stage of [55, 65, 70, 85]) {
  test(`stage ${stage}: the keep's ladder answers its line and leads nowhere`, async (t) => {
    const f = prisoner(t, stage, [1695, 4260, 0]);
    await h.clickObject(f, ...KEEP_LADDER);
    h.ticks(f, 8);
    const said = [...f.said, ...f.messages].filter(({ text }) => text === "Why would you want to go back to jail?");
    assert.equal(said.length, 1);
    assert.deepEqual([tile(f), h.stage(f)], [KEEP, stage]);
  });
}
