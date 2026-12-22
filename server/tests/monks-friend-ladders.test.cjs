// Run after `yarn build`: node --test tests/monks-friend-ladders.test.cjs
//
// Monk's Friend against six public rsprox.com recordings on normal worlds (docs/quests/monks-friend/README.md).
// Real Player, PlayerSession and ClientConnection, every plugin, the real cache and map: clicks are packets, and
// each tick is the server's own Player.process.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const CIRCLE_LADDER = 16680;
const CIRCLE_LADDER_TILE = [2561, 3222];
const CAVE_LADDER = 17385;
const CAVE_LADDER_TILE = [2561, 9622];
const CLIMB_UP_ANIMATION = 828;
const CAVE_LANDING = [2561, 9621, 0];
const CIRCLE_LANDING = [2561, 3221, 0];

before(async () => {
  h.key = "monks_friend";
  await h.setup([[2561, 3221], [2561, 9621], [2606, 3210]], { definitions: true });
});
after(h.teardown);

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];

function serverTick(f) {
  const from = at(f);
  f.tick++;
  h.core.World.processCycle++;
  h.core.TaskManager.process();
  f.connection.processTurnPackets(); // Player.process reads its client input first
  f.player.process();
  f.player.needsPlacement = false;
  f.player.resetUpdating();
  const to = at(f);
  if (String(from) !== String(to)) f.moves.push({ tick: f.tick, to });
}

function actor(t, tile) {
  const f = h.actor(t, { at: tile, done: [] });
  f.moves = [];
  for (let i = 0; i < 3; i++) serverTick(f);
  f.moves = [];
  return f;
}

/** The packet is read on the next tick, as the server's client input is. */
async function click(f, id, [x, y]) {
  await f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
}

const climbs = (f) => f.animations.filter((entry) => entry.id === CLIMB_UP_ANIMATION);
const LADDERS = [
  ["the circle's ladder", CIRCLE_LADDER, CIRCLE_LADDER_TILE, CIRCLE_LANDING, [2559, 3222, 0], CAVE_LANDING],
  ["the cave's ladder", CAVE_LADDER, CAVE_LADDER_TILE, CAVE_LANDING, [2564, 9620, 0], CIRCLE_LANDING],
];

for (const [name, id, tile, beside, away, landing] of LADDERS) {
  test(`${name}: a player already beside it climbs at once and lands a tick later`, async (t) => {
    const f = actor(t, beside);
    await click(f, id, tile);
    serverTick(f);
    assert.deepEqual(climbs(f).map((entry) => entry.tick), [f.tick], "the climb starts on the click's tick");
    assert.deepEqual(at(f), beside);
    serverTick(f);
    assert.deepEqual(at(f), landing);
    assert.equal(climbs(f).length, 1);
  });

  test(`${name}: walked up to, the climb starts two ticks after the last step`, async (t) => {
    const f = actor(t, away);
    await click(f, id, tile);
    for (let i = 0; i < 12 && String(at(f)) !== String(landing); i++) serverTick(f);
    assert.deepEqual(at(f), landing);
    const steps = f.moves.slice(0, -1);
    assert.ok(steps.length > 0, "the player walked");
    const lastStep = steps.at(-1).tick;
    assert.deepEqual(climbs(f).map((entry) => entry.tick - lastStep), [2]);
    assert.equal(f.moves.at(-1).tick - lastStep, 3);
  });

  test(`${name}: a second click and a walk click during the climb change nothing`, async (t) => {
    const f = actor(t, beside);
    await click(f, id, tile);
    await click(f, id, tile);
    serverTick(f);
    await click(f, id, tile);
    await f.connection.dispatch([{ type: "move", worldX: away[0], worldY: away[1], modifierFlags: 0 }]);
    serverTick(f);
    assert.deepEqual(at(f), landing);
    for (let i = 0; i < 4; i++) serverTick(f);
    assert.equal(climbs(f).length, 1);
    assert.deepEqual(at(f), landing);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "the player can walk again");
  });

  test(`${name}: death or a teleport during the climb stops it`, async (t) => {
    const elsewhere = [2606, 3212, 0];
    for (const [stop, end] of [
      [(f) => f.player.setHitpoints(0), beside],
      [(f) => f.player.moveTo(new h.core.Location(...elsewhere)), elsewhere],
    ]) {
      const f = actor(t, beside);
      await click(f, id, tile);
      serverTick(f);
      assert.equal(climbs(f).length, 1);
      stop(f);
      serverTick(f);
      assert.deepEqual(at(f), end);
    }
  });

  test(`${name}: a logout during the climb leaves the player where they were`, async (t) => {
    const f = actor(t, beside);
    await click(f, id, tile);
    serverTick(f);
    f.player.onLogout();
    h.core.World.processCycle++;
    h.core.TaskManager.process();
    assert.deepEqual(at(f), beside);
  });
}
