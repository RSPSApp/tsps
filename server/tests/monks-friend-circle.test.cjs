// Run after `yarn build`: node --test tests/monks-friend-circle.test.cjs
//
// The stone circle above the thieves' cave, as public rsprox.com recordings on normal worlds show it
// (docs/quests/monks-friend/README.md). Real Player, PlayerSession and ClientConnection, every plugin, the real
// cache and map: walks and clicks are packets, and each tick is the server's own Player.process.
const assert = require("node:assert/strict");
const { before, after, beforeEach, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const LADDER = 16680;
const LADDER_TILE = [2561, 3222, 0];
const CAVE_LADDER = 17385;
const LINE = "A ladder mysteriously appears.";
/** 0dba39ab814c4739a04638b69b08c918 ticks 3285-3340. */
const STANDS_AT_LEAST = 55;

before(async () => {
  h.key = "monks_friend";
  await h.setup([[2561, 3221], [2561, 9621]], { definitions: true });
});
after(h.teardown);
// The ladder is the world's, not a player's: each test starts with it gone.
beforeEach(() => { for (let i = 0; i < 2 * STANDS_AT_LEAST; i++) worldTick(); assert.equal(ladder(), false); });

const ladder = () => h.core.MapObjects.get(LADDER, new h.core.Location(...LADDER_TILE), null) != null;
const lines = (f) => f.messages.filter((entry) => entry.text === LINE).map((entry) => entry.tick);

function worldTick(...players) {
  h.core.World.processCycle++;
  for (const f of players) f.tick++;
  h.core.TaskManager.process();
  for (const f of players) {
    f.connection.processTurnPackets(); // Player.process reads its client input first
    f.player.process();
    f.player.needsPlacement = false;
    f.player.resetUpdating();
  }
}

function actor(t, tile) {
  const f = h.actor(t, { at: tile, done: [] });
  worldTick(f);
  return f;
}

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const walk = (f, [x, y], run = false) => f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0, run }]);
async function walkTo(f, tile, run = false) {
  await walk(f, tile, run);
  for (let i = 0; i < 20 && String(at(f)) !== String(tile); i++) worldTick(f);
  assert.deepEqual(at(f), tile);
}

// The last tile outside and the first inside, as recorded.
for (const [side, outside, inside] of [
  ["east", [2564, 3222], [2563, 3222]],
  ["south", [2562, 3219], [2562, 3220]],
  ["north", [2559, 3225], [2559, 3224]],
]) {
  test(`from the ${side}, the ladder appears a tick after the step within two tiles of it, and not before`, async (t) => {
    const f = actor(t, [...outside, 0]);
    for (let i = 0; i < 5; i++) worldTick(f);
    assert.equal(ladder(), false);
    await walkTo(f, inside);
    const stepped = f.tick;
    assert.equal(ladder(), false);
    worldTick(f);
    assert.equal(ladder(), true);
    assert.deepEqual(lines(f), [stepped + 1]);
  });
}

test("running through still brings it up, and it stays after the player has left", async (t) => {
  const f = actor(t, [2564, 3222, 0]);
  await walkTo(f, [2556, 3228], true);
  assert.equal(lines(f).length, 1);
  assert.equal(ladder(), true);
  for (let i = f.tick - lines(f)[0]; i < STANDS_AT_LEAST - 1; i++) worldTick(f);
  assert.equal(ladder(), true);
  worldTick(f);
  assert.equal(ladder(), false);
});

test("coming back up from the cave says nothing while the ladder stands", async (t) => {
  const f = actor(t, [2564, 3221, 0]);
  await walkTo(f, [2561, 3221]);
  worldTick(f);
  await f.connection.dispatch([{ type: "object_option", id: LADDER, x: 2561, y: 3222, clickType: 1 }]);
  for (let i = 0; i < 40; i++) worldTick(f);
  assert.deepEqual(at(f), [2561, 9621]);
  await f.connection.dispatch([{ type: "object_option", id: CAVE_LADDER, x: 2561, y: 9622, clickType: 1 }]);
  for (let i = 0; i < 5; i++) worldTick(f);
  assert.deepEqual(at(f), [2561, 3221]);
  assert.equal(lines(f).length, 1);
  assert.equal(ladder(), true);
});

test("it never goes while somebody is in the circle, and goes when the last one leaves", async (t) => {
  const first = actor(t, [2564, 3222, 0]);
  await walkTo(first, [2562, 3222]);
  const second = actor(t, [2559, 3221, 0]);
  for (let i = 0; i < 2 * STANDS_AT_LEAST; i++) worldTick(first, second);
  assert.equal(ladder(), true);
  assert.deepEqual([lines(first).length, lines(second).length], [1, 0]);
  second.player.onLogout();
  h.core.World.getPlayers().remove(second.player);
  for (let i = 0; i < 3; i++) worldTick(first);
  assert.equal(ladder(), true);
  await walkTo(first, [2565, 3222]);
  assert.equal(ladder(), false);
  await walkTo(first, [2562, 3222]);
  worldTick(first);
  assert.equal(lines(first).length, 2);
});

test("a logout on the tick of the step brings up no ladder and does not block the next player's", async (t) => {
  const f = actor(t, [2564, 3222, 0]);
  await walkTo(f, [2563, 3222]);
  f.player.onLogout();
  h.core.World.getPlayers().remove(f.player);
  worldTick();
  assert.equal(ladder(), false);
  const next = actor(t, [2564, 3222, 0]);
  await walkTo(next, [2563, 3222]);
  worldTick(next);
  assert.equal(ladder(), true);
});
