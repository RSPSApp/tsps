// Run after `yarn build`: node --test tests/set-tile-unreachable.test.cjs
// A click whose handler picks the tile to walk to (onObjectRoute's `destination`) ends with "I can't reach that!" when that
// tile can't be reached, as any other click on a loc does. Betty's counter in Port Sarim, sent to the tile inside her doorway
// (3016,3259) as her quests do; her closed door shuts that tile off from the street.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const COUNTER = 10812, LENS = 6956, OPEN_DOOR = 1541, CLOSED_DOOR = 1540;
const REFUSED = "I can't reach that!";

const sent = new WeakSet(), arrived = new WeakSet();

before(async () => {
  await h.setup([[3014, 3259]], { definitions: true });
  const api = h.PM.createApi("SetTileUnreachable");
  api.onObjectRoute((event) => {
    if (sent.has(event.player) && event.objectId === COUNTER) event.destination = { x: 3016, y: 3259, z: 0 };
  });
  api.onItemOnObject((event) => {
    if (!sent.has(event.player)) return;
    arrived.add(event.player);
    event.handled = true;
  });
});
after(() => h.teardown());

const useLens = async (t, at) => {
  const f = h.actor(t, { at, items: [LENS] });
  sent.add(f.player);
  await h.dispatch(f, { type: "inventory_use_on", slot: 0, itemId: LENS, target: { kind: "loc", id: COUNTER, x: 3013, y: 3258 } });
  return f;
};
const refusals = (f) => f.messages.filter(({ text }) => text === REFUSED).length;

test("a set tile behind a closed door is refused once, and the click is over", async (t) => {
  const inside = h.actor(t, { at: [3015, 3259, 0] });
  await h.clickObject(inside, OPEN_DOOR, [3016, 3259]);
  h.ticks(inside, 4);
  assert.ok(h.core.MapObjects.get(CLOSED_DOOR, new h.core.Location(3017, 3259, 0), null), "the door is closed");

  const f = await useLens(t, [3019, 3259, 0]);
  let lastStep = 0, refusedAt = 0;
  for (let tick = 1; tick <= 14; tick++) {
    const from = f.player.getLocation().clone();
    h.core.World.process();
    if (!f.player.getLocation().equals(from)) lastStep = tick;
    if (!refusedAt && refusals(f)) refusedAt = tick;
  }
  assert.equal(refusals(f), 1);
  assert.equal(refusedAt - lastStep, 1, "the tick after the last step, as in the recordings");
  const stopped = f.player.getLocation().clone();
  await h.clickObject(inside, CLOSED_DOOR, [3017, 3259]);
  h.ticks(f, 10);
  assert.ok(f.player.getLocation().equals(stopped), "opening the door later does not start the old walk again");
  assert.equal(arrived.has(f.player), false);
});

test("a set tile that can be reached is still walked to", async (t) => {
  const f = await useLens(t, [3019, 3259, 0]);
  h.ticks(f, 14);
  assert.equal(refusals(f), 0);
  assert.equal(arrived.has(f.player), true);
});
