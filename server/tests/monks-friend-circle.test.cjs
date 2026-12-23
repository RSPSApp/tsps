// Run after `yarn build`: node --test tests/monks-friend-circle.test.cjs
//
// The stone circle above the thieves' cave, as public recordings on normal worlds show it
// (docs/quests/monks-friend/README.md). Real Player, PlayerSession and ClientConnection, every plugin, the real
// cache and map: walks and clicks are packets, and each tick is the server's own Player.process.
const assert = require("node:assert/strict");
const { before, after, beforeEach, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodeLocAddChange, encodeLocDel } = require("../dist/net/protocol/ClientProtocol");

const LADDER = 16680;
const LADDER_TILE = [2561, 3222, 0];
const CAVE_LADDER = 17385;
const LINE = "A ladder mysteriously appears.";
/** Ours: no public recording we found shows the removal; rsprox.net 1694 only places it after 169 ticks and by 348. */
const STANDS = 200;
const RECORDED_STANDING = 169;
const RECORDED_GONE = 348;
/** The loc packets as the client gets them. */
const SHOWN = encodeLocAddChange(LADDER, ...LADDER_TILE, 10, 1).toString("hex");
const TAKEN_AWAY = encodeLocDel(...LADDER_TILE, 10, 1).toString("hex");

before(async () => {
  h.key = "monks_friend";
  await h.setup([[2561, 3221], [2561, 9621]], { definitions: true });
});
after(h.teardown);
// The ladder is the world's, not a player's: each test starts with it gone.
beforeEach(() => { for (let i = 0; i < 2 * STANDS; i++) worldTick(); assert.equal(ladder(), false); });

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
  }
  for (const f of players) f.player.getSession().flushClient(h.core.World.processCycle);
  for (const f of players) f.player.resetUpdating();
}

function actor(t, tile) {
  const f = h.actor(t, { at: tile, done: [] });
  f.frames = [];
  const session = f.player.getSession();
  const send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (frame) => {
    f.frames.push({ tick: f.tick, hex: Buffer.from(frame).toString("hex") });
    return send(frame);
  };
  worldTick(f);
  return f;
}

const sent = (f, packet) => f.frames.filter((frame) => frame.hex === packet).map((frame) => frame.tick);
const click = (f, id, x, y) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
const ticks = (count, ...players) => { for (let i = 0; i < count; i++) worldTick(...players); };
function logout(f) {
  f.player.onLogout();
  h.core.World.getPlayers().remove(f.player);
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
  ["south", [2563, 3219], [2563, 3220]],
  ["north", [2560, 3225], [2560, 3224]],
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
    assert.deepEqual(sent(f, SHOWN), [stepped + 1]);
  });
}

test("running through still brings it up, and it stands with the circle empty for as long as recorded", async (t) => {
  const f = actor(t, [2564, 3222, 0]);
  await walkTo(f, [2556, 3228], true);
  const [appeared] = lines(f);
  ticks(appeared + RECORDED_STANDING - f.tick, f);
  assert.equal(ladder(), true);
  assert.deepEqual(sent(f, TAKEN_AWAY), []);
  ticks(appeared + RECORDED_GONE - f.tick, f);
  assert.equal(ladder(), false);
  assert.deepEqual(sent(f, TAKEN_AWAY), [appeared + STANDS]);
  assert.deepEqual([lines(f), sent(f, SHOWN)], [[appeared], [appeared]]);
});

/** Down the ladder as soon as it is up, and back so as to land beside it `after` ticks after it appeared. */
async function downAndBack(t, after) {
  const f = actor(t, [2564, 3221, 0]);
  await walkTo(f, [2561, 3221]);
  worldTick(f);
  const [appeared] = lines(f);
  await click(f, LADDER, 2561, 3222);
  ticks(20, f);
  assert.deepEqual(at(f), [2561, 9621]);
  // The climb takes as long every time: measured once, then timed.
  downAndBack.climb ??= await (async () => {
    const other = actor(t, [2561, 9621, 0]);
    const from = other.tick;
    await click(other, CAVE_LADDER, 2561, 9622);
    for (let i = 0; i < 10 && at(other)[1] !== 3221; i++) worldTick(f, other);
    assert.deepEqual(at(other), [2561, 3221]);
    const taken = other.tick - from;
    logout(other);
    return taken;
  })();
  ticks(appeared + after - downAndBack.climb - f.tick, f);
  await click(f, CAVE_LADDER, 2561, 9622);
  ticks(downAndBack.climb - 1, f);
  assert.deepEqual(at(f), [2561, 9621]);
  worldTick(f);
  assert.deepEqual(at(f), [2561, 3221]);
  assert.equal(f.tick, appeared + after);
  return { f, appeared };
}

// 29dea326 lands 42 ticks after it appeared; 0dba39ab, 2eb3dce4 and 2ffabf3c land 55 after.
for (const after of [42, 55]) {
  test(`coming back up ${after} ticks after it appeared finds it standing, with no second line`, async (t) => {
    const { f, appeared } = await downAndBack(t, after);
    assert.equal(ladder(), true);
    assert.deepEqual(sent(f, SHOWN), [appeared, appeared + after], "sent again with the new scene, on the landing tick");
    await walkTo(f, [2565, 3222], true); // 0dba39ab leaves the circle at +59
    ticks(appeared + RECORDED_STANDING - f.tick, f);
    assert.equal(ladder(), true);
    assert.deepEqual(sent(f, TAKEN_AWAY), []);
    assert.deepEqual(lines(f), [appeared]);
  });
}

test("it never goes while somebody is in the circle, and goes when the last one leaves", async (t) => {
  const first = actor(t, [2564, 3222, 0]);
  await walkTo(first, [2562, 3222]);
  const second = actor(t, [2559, 3221, 0]);
  for (let i = 0; i < 2 * STANDS; i++) worldTick(first, second);
  assert.equal(ladder(), true);
  assert.deepEqual([lines(first).length, lines(second).length], [1, 0]);
  logout(second);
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
  logout(f);
  worldTick();
  assert.equal(ladder(), false);
  const next = actor(t, [2564, 3222, 0]);
  await walkTo(next, [2563, 3222]);
  worldTick(next);
  assert.equal(ladder(), true);
});

test("two players step in on the same tick: one ladder for both and one line, to the first", async (t) => {
  const first = actor(t, [2564, 3222, 0]);
  const second = actor(t, [2564, 3220, 0]);
  await walk(first, [2563, 3222]);
  await walk(second, [2563, 3220]);
  worldTick(first, second);
  assert.deepEqual([at(first), at(second)], [[2563, 3222], [2563, 3220]]);
  ticks(20, first, second);
  assert.equal(ladder(), true);
  assert.deepEqual([lines(first).length, lines(second).length], [1, 0]);
  assert.deepEqual([sent(first, SHOWN).length, sent(second, SHOWN).length], [1, 1]);
});

test("two players step in on the same tick and the first logs out: the ladder comes up for the one who stayed", async (t) => {
  const first = actor(t, [2564, 3222, 0]);
  const second = actor(t, [2564, 3220, 0]);
  await walk(first, [2563, 3222]);
  await walk(second, [2563, 3220]);
  worldTick(first, second);
  assert.deepEqual([at(first), at(second)], [[2563, 3222], [2563, 3220]]);
  logout(first);
  const stepped = second.tick;
  worldTick(second);
  assert.equal(ladder(), true);
  assert.deepEqual([lines(second), sent(second, SHOWN)], [[stepped + 1], [stepped + 1]]);
  assert.equal(lines(first).length, 0);
});

test("a teleport tablet broken on the way to the ladder wins: no climb, and the ladder stands", async (t) => {
  const tablet = h.core.ItemIdentifiers.VARROCK_TELEPORT;
  const f = actor(t, [2564, 3222, 0]);
  f.player.getInventory().add(new h.core.Item(tablet, 1), false);
  await walkTo(f, [2563, 3222]);
  await walkTo(f, [2566, 3222]);
  await click(f, LADDER, 2561, 3222);
  worldTick(f);
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId?.() === tablet);
  await f.connection.dispatch([{ type: "inventory_action", slot, itemId: tablet, widgetId: 3214, option: "Break" }]);
  ticks(15, f);
  assert.ok(Math.abs(at(f)[0] - 3213) < 10 && Math.abs(at(f)[1] - 3424) < 10, `in Varrock, not ${at(f)}`);
  assert.equal(ladder(), true);
});

test("walking off after the click on the ladder cancels the climb", async (t) => {
  const f = actor(t, [2564, 3222, 0]);
  await walkTo(f, [2563, 3222]);
  worldTick(f);
  await click(f, LADDER, 2561, 3222);
  worldTick(f);
  await walkTo(f, [2566, 3222]);
  ticks(5, f);
  assert.deepEqual(at(f), [2566, 3222]);
});

test("clicking the ladder twice climbs once", async (t) => {
  const f = actor(t, [2564, 3221, 0]);
  await walkTo(f, [2561, 3221]);
  worldTick(f);
  await click(f, LADDER, 2561, 3222);
  await click(f, LADDER, 2561, 3222);
  ticks(10, f);
  assert.deepEqual(at(f), [2561, 9621]);
  assert.equal(lines(f).length, 1);
});

test("a logout between the click on the ladder and the climb leaves nothing behind", async (t) => {
  const f = actor(t, [2564, 3222, 0]);
  await walkTo(f, [2563, 3222]);
  worldTick(f);
  await click(f, LADDER, 2561, 3222);
  worldTick(f);
  logout(f);
  const where = at(f);
  ticks(STANDS);
  assert.deepEqual(at(f), where);
  assert.equal(ladder(), false);
});

test("a ladder that goes while a player walks up to it comes back when they step in", async (t) => {
  const first = actor(t, [2564, 3222, 0]);
  await walkTo(first, [2563, 3222]);
  worldTick(first);
  await walkTo(first, [2570, 3222]);
  ticks(lines(first)[0] + STANDS - 2 - first.tick, first);
  assert.equal(ladder(), true);
  await click(first, LADDER, 2561, 3222);
  ticks(2, first);
  assert.equal(ladder(), false);
  await walkTo(first, [2561, 3221]);
  ticks(1, first);
  assert.equal(ladder(), true);
  assert.equal(lines(first).length, 2);
  await click(first, LADDER, 2561, 3222);
  ticks(10, first);
  assert.deepEqual(at(first), [2561, 9621]);
});
