// Run after `yarn build`: node --test tests/zalcano-barrier-walk.test.cjs
// How crossing the barrier of Zalcano's prison reaches the client: a two-tile walk, never a teleport
// (rsprox 237/04056, 237/04057). A real player, real clicks and every plugin loaded.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./shilo-village-harness.cjs");

const BARRIER = 36201, AT = [3033, 6062];
const PRISON = "Zalcano's prison";

before(() => h.setup([[...AT], [3033, 6068]]));
after(() => h.teardown());

function stand(t, at, attributes = { "zalcano:skip-warning": true }) {
  const f = h.actor(t, { at: [...at, 0], done: ["song_of_the_elves"], attributes });
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f); // the login's own hold drops clicks
  h.turn(f);
  return f;
}
const click = (f) => f.connection.dispatch([{ type: "object_option", id: BARRIER, x: AT[0], y: AT[1], clickType: 1 }]);
const tephra = (f) => f.player.getInventory().getAmount(require("../plugins/bosses/zalcano/Common.Zalcano").ids.items.tephra);
const area = (f) => f.player.getArea()?.getName?.() ?? null;

/** Each change of tile as the client is sent it, with what the player holds and where they count as being. */
function moves(t, f) {
  const sent = [], reset = f.player.resetUpdating.bind(f.player);
  let last = h.at(f).join();
  t.mock.method(f.player, "resetUpdating", () => {
    if (h.at(f).join() !== last) {
      last = h.at(f).join();
      sent.push({ to: h.at(f), twoTiles: !!f.player.getRunningDirection(), movementType: f.player.getTemporaryMovementType(), teleport: f.player.isNeedsPlacement(), tephra: tephra(f), area: area(f) });
    }
    return reset();
  });
  return sent;
}
const step = (to, held, where) => ({ to, twoTiles: true, movementType: 1, teleport: false, tephra: held, area: where }); // 1 is a walk
const carry = (f) => f.player.getInventory().add(new h.core.Item(require("../plugins/bosses/zalcano/Common.Zalcano").ids.items.tephra, 3), false);

for (const x of [3033, 3034]) {
  test(`leaving during a fight from x ${x} walks two tiles out, the tephra going with that step`, async (t) => {
    const f = stand(t, [x, 6061]);
    carry(f);
    for (let i = 0; i < 3; i++) h.turn(f);
    assert.equal(area(f), PRISON);
    const sent = moves(t, f);
    await click(f);
    for (let i = 0; i < 4; i++) h.turn(f);
    assert.deepEqual(sent, [step([x, 6063], 0, null)]);
  });
  test(`going in from x ${x} walks two tiles straight through`, async (t) => {
    const f = stand(t, [x, 6063]), sent = moves(t, f);
    await click(f);
    for (let i = 0; i < 4; i++) h.turn(f);
    assert.deepEqual(sent, [step([x, 6061], 0, PRISON)]);
  });
}

for (const [what, from, tiles] of [["out", 6057, [6059, 6061, 6061, 6063]], ["in", 6067, [6065, 6063, 6063, 6061]]]) {
  test(`after a walk up, Pass goes ${what} two ticks after arriving`, async (t) => {
    const f = stand(t, [3033, from]), ticks = [];
    f.player.setRunning(true);
    await click(f);
    for (let i = 0; i < 4; i++) { h.turn(f); ticks.push(h.at(f)); }
    assert.deepEqual(ticks, tiles.map((y) => [3033, y]));
  });
}

test("after a walk up, the warning comes two ticks after arriving", async (t) => {
  const f = stand(t, [3033, 6067], {}), seen = [];
  f.player.setRunning(true);
  await click(f);
  for (let i = 0; i < 4; i++) { h.turn(f); seen.push([h.at(f)[1], h.shown(f) !== null]); }
  assert.deepEqual(seen, [[6065, false], [6063, false], [6063, false], [6063, true]]);
});

test("two clicks on one tick cross once", async (t) => {
  const f = stand(t, [3033, 6061]), sent = moves(t, f);
  await click(f);
  await click(f);
  for (let i = 0; i < 4; i++) h.turn(f);
  assert.deepEqual(sent.map(({ to }) => to), [[3033, 6063]]);
});

test("a walk click after crossing is walked from the other side, not added to the step", async (t) => {
  const f = stand(t, [3033, 6061]), sent = moves(t, f);
  await click(f);
  h.turn(f);
  await f.connection.dispatch([{ type: "move", worldX: 3033, worldY: 6065, modifierFlags: 0 }]);
  for (let i = 0; i < 4; i++) h.turn(f);
  assert.deepEqual([h.at(f), sent[0]], [[3033, 6065], step([3033, 6063], 0, null)]);
});

test("the warning's Yes walks in, and only a player still beside the barrier", async (t) => {
  for (const moved of [false, true]) {
    const f = stand(t, [3033, 6063], {});
    await click(f);
    h.turn(f);
    await h.continueLine(f);
    if (moved) { f.player.moveTo(new h.core.Location(3033, 6066, 0)); h.turn(f); }
    const sent = moves(t, f);
    await h.choose(f, "Yes.");
    h.turn(f);
    assert.deepEqual(sent.map(({ to, teleport }) => [to, teleport]), moved ? [] : [[[3033, 6061], false]]);
  }
});

test("food eaten on the tick of the step is not cut off by an animation reset", async (t) => {
  const f = stand(t, [3033, 6061]), SHARK = 385;
  f.player.getInventory().add(new h.core.Item(SHARK, 1), false);
  await click(f);
  h.turn(f);
  assert.deepEqual(h.at(f), [3033, 6063]);
  const from = f.animations.length;
  await f.connection.dispatch([{ type: "inventory_action", slot: f.player.getInventory().getSlotForItemId(SHARK), itemId: SHARK, widgetId: 3214, option: "Eat" }]);
  await f.connection.processTurnPackets();
  for (let i = 0; i < 3; i++) h.turn(f);
  assert.equal(f.player.getInventory().getAmount(SHARK), 0, "eaten");
  assert.deepEqual(f.animations.slice(from).map(({ id }) => id), [829]); // eating, and nothing after it
});
