// Run after `yarn build`: node --test tests/guardians-of-the-rift-barrier-walk.test.cjs
// How crossing the Guardians of the Rift barrier reaches the client: a two-tile step at walking speed with no facing,
// never a teleport (rsprox recordings, e.g. 227/00566). A real player, real clicks and every plugin loaded.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./shilo-village-harness.cjs");
const { Flag } = require("../dist/game/model/Flag");

const BARRIER = 43700, AT = [3613, 9483];
const LOBBY = [3615, 9482], INSIDE = [3615, 9484];

before(() => h.setup([[...AT]]));
after(() => h.teardown());

function stand(t, at) {
  const done = ["temple_of_the_eye"];
  const f = h.actor(t, { at: [...at, 0], done, levels: { RUNECRAFTING: 27 } });
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f); // the login's own hold drops clicks
  h.turn(f);
  return f;
}
const click = (f) => f.connection.dispatch([{ type: "object_option", id: BARRIER, x: AT[0], y: AT[1], clickType: 3 }]); // Quick-pass
const playing = (f) => f.player.getPacketSender().getVarbit(h.core.CacheDefinitions.getVarbitId("gotr_is_playing"));

/** Each change of tile as the client is sent it, read before the tick's flags are cleared. */
function moves(t, f) {
  const sent = [], reset = f.player.resetUpdating.bind(f.player);
  let last = h.at(f).join();
  t.mock.method(f.player, "resetUpdating", () => {
    if (h.at(f).join() !== last) {
      last = h.at(f).join();
      const facing = f.player.getUpdateFlag().flagged(Flag.FACE_POSITION) && !!f.player.getPositionToFace();
      sent.push({ to: h.at(f), twoTiles: !!f.player.getRunningDirection(), movementType: f.player.getTemporaryMovementType(), teleport: f.player.isNeedsPlacement(), facing });
    }
    return reset();
  });
  return sent;
}
const step = (to) => ({ to, twoTiles: true, movementType: 1, teleport: false, facing: false }); // 1 is a walk

for (const run of [false, true]) {
  test(`Quick-pass goes in and out by a two-tile walk${run ? " with run on" : ""}`, async (t) => {
    const f = stand(t, LOBBY), sent = moves(t, f);
    f.player.setRunning(run);
    for (const [to, inGame] of [[INSIDE, 1], [LOBBY, 0]]) {
      await click(f);
      h.turn(f);
      assert.deepEqual([h.at(f), playing(f)], [to, inGame]);
      h.turn(f);
    }
    assert.deepEqual(sent, [step(INSIDE), step(LOBBY)]);
  });
}

test("a second click on the same tick does not walk the player back out", async (t) => {
  const f = stand(t, LOBBY), sent = moves(t, f);
  await click(f);
  await click(f);
  for (let i = 0; i < 4; i++) h.turn(f);
  assert.deepEqual([h.at(f), playing(f), sent], [INSIDE, 1, [step(INSIDE)]]);
});

test("a Pass naming the neighbouring tile does not walk the player back out either", async (t) => {
  const f = stand(t, LOBBY), sent = moves(t, f);
  await click(f);
  await f.connection.dispatch([{ type: "object_option", id: BARRIER, x: AT[0] + 1, y: AT[1], clickType: 3 }]);
  for (let i = 0; i < 4; i++) h.turn(f);
  assert.deepEqual([h.at(f), playing(f), sent], [INSIDE, 1, [step(INSIDE)]]);
});

test("a walk click after the Pass is walked from the far side, not added to the step", async (t) => {
  const f = stand(t, LOBBY), sent = moves(t, f);
  await click(f);
  h.turn(f);
  await f.connection.dispatch([{ type: "move", worldX: 3615, worldY: 9486, modifierFlags: 0 }]);
  for (let i = 0; i < 3; i++) h.turn(f);
  assert.deepEqual([h.at(f), playing(f), sent[0]], [[3615, 9486], 1, step(INSIDE)]);
});

for (const [from, beside, to] of [[[3615, 9478], LOBBY, INSIDE], [[3615, 9488], INSIDE, LOBBY]]) {
  test(`after walking up from ${from} the step comes two ticks after arriving`, async (t) => {
    const f = stand(t, from), sent = moves(t, f);
    await click(f);
    const ticks = [];
    for (let i = 0; i < 10 && h.at(f).join() !== to.join(); i++) {
      h.turn(f);
      ticks.push(h.at(f).join());
    }
    // One tick beside the barrier after the arriving step, then the crossing.
    assert.deepEqual(ticks.slice(-3), [String(beside), String(beside), String(to)]);
    assert.notEqual(ticks.at(-4), String(beside));
    assert.deepEqual(sent.at(-1), step(to));
  });
}
