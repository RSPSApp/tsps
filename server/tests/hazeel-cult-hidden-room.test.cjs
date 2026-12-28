// Run after `yarn build`: node --test tests/hazeel-cult-hidden-room.test.cjs
//
// The way to the scroll as rsprox.com d4cf049a51874054b417a1a712bddfcc (revision 243, a normal world) shows it: the key in
// the kitchen's crate (ticks 2283-2285), the false wall in (2310-2321) and out (2350-2352), and the ladder between.
// Real packets, every plugin, the real map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { encodeSound } = require("../dist/net/protocol/ClientProtocol");
const { h, HAZEEL, setup, enter, sentAt, until, walk } = require("./hazeel-cult-harness.cjs");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects"); // after the harness: alone it loads half a circle

const CRATE = 2858, WALL = 46902, OPEN = 38848, TURNED = 2855, LADDER_UP = 16683;
const WALL_AT = [2572, 3270, 1], ROOM = [2572, 3271, 1], LANDING = [2572, 3269, 1], STAIRS = [2568, 3267, 1];
const ITEM_BOX = 193, STATEMENT_BOX = 229;
const TURN = encodeSound(62, { delay: 0 });

before(setup);
after(h.teardown);

const click = (f, id, [x, y]) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
const where = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
const stands = (id, tile) => !!MapObjects.get(id, new h.core.Location(...tile), null);
const walls = () => [stands(WALL, WALL_AT), stands(OPEN, WALL_AT), stands(TURNED, ROOM)];
const SHUT = [true, false, false], AJAR = [false, true, true];
const chatbox = (f) => f.player.getPacketSender().getChatboxGroupId();
const keys = (f) => f.player.getInventory().getAmount(h.core.ItemIdentifiers.CHEST_KEY_3);

test("the crate's key comes in an item box with its sound, two ticks after the last step", async (t) => {
  const f = enter(t, { side: HAZEEL, stage: 6, at: [2544, 9697, 0] });
  await click(f, CRATE, [2545, 9696]);
  let stepped = f.tick;
  for (let i = 0, last = where(f).join(); i < 10 && !h.shown(f); i++) {
    h.tick(f);
    if (where(f).join() !== last) { last = where(f).join(); stepped = f.tick; }
  }
  assert.equal(h.shown(f)?.text, "You search the crate and find an old key hidden at the bottom.");
  assert.deepEqual([chatbox(f), keys(f), f.tick - stepped], [ITEM_BOX, 1, 2]);
  assert.deepEqual(sentAt(f, encodeSound(2582, { delay: 0 })), [f.tick]);
  await click(f, CRATE, [2545, 9696]);
  h.ticks(f, 4);
  assert.equal(keys(f), 1, "one key only");
});

async function knock(t) {
  const f = enter(t, { side: HAZEEL, stage: 6, at: LANDING });
  await click(f, WALL, WALL_AT);
  until(f, () => h.shown(f), 10);
  return f;
}

test("through the false wall and back: a box, a question, and the wall turns for two ticks", async (t) => {
  const f = await knock(t);
  assert.equal(h.shown(f).text, "You knock on the wall. It sounds like there's a hollow space on the other side.");
  assert.deepEqual([chatbox(f), where(f), walls()], [STATEMENT_BOX, WALL_AT, SHUT]);
  await h.continueLine(f);
  assert.equal(h.shown(f)?.title, "Push against the wall?");
  await h.choose(f, "Yes.");
  assert.deepEqual([where(f), walls(), sentAt(f, TURN)], [ROOM, AJAR, [f.tick]]);
  h.tick(f);
  assert.deepEqual(walls(), AJAR);
  h.tick(f);
  assert.deepEqual([where(f), walls()], [ROOM, SHUT]);
  assert.equal(h.shown(f), null);

  await click(f, LADDER_UP, [2573, 3271]);
  h.ticks(f, 4);
  assert.deepEqual(where(f), [2572, 3271, 2], "the ladder keeps the player's tile, a floor up");
  f.player.moveTo(new h.core.Location(...ROOM));
  h.ticks(f, 2);
  await click(f, WALL, WALL_AT);
  until(f, () => where(f).join() === WALL_AT.join(), 6);
  assert.deepEqual(walls(), AJAR);
  assert.equal(h.shown(f), null, "no knock from inside");
  h.ticks(f, 3);
  assert.deepEqual([where(f), walls()], [WALL_AT, SHUT]);
  assert.deepEqual(f.messages.filter(({ text }) => /^You (push|climb)/.test(text)), [], "no chat lines of our own");
});

test("a player who has left before the answer stays where they are, and the wall stays shut", async (t) => {
  const f = await knock(t);
  await h.continueLine(f);
  f.player.setLocation(new h.core.Location(...STAIRS));
  await h.choose(f, "Yes.");
  h.ticks(f, 2);
  assert.deepEqual([where(f), walls()], [STAIRS, SHUT]);
});

test("walking off or teleporting on the turn: the wall closes, and nobody keeps walking through walls", async (t) => {
  for (const leave of [(f) => walk(f, [2572, 3269]), (f) => f.player.moveTo(new h.core.Location(2570, 9682, 0)),
    (f) => h.core.TaskManager.cancelTasks(f.player), (f) => f.player.setHitpoints(0)]) {
    const f = await knock(t);
    await h.continueLine(f);
    await h.choose(f, "Yes.");
    await leave(f);
    h.ticks(f, 5);
    assert.deepEqual(walls(), SHUT);
    assert.ok(!f.player.hasFlag("movement:ignore-clipping"));
  }
});

test("two players at once share the turned wall, and it closes once behind both", async (t) => {
  const [a, b] = [await knock(t), await knock(t)];
  await h.continueLine(a);
  await h.continueLine(b);
  await h.choose(a, "Yes.");
  await h.choose(b, "Yes.");
  assert.deepEqual(walls(), AJAR);
  h.ticks(b, 4);
  assert.deepEqual(walls(), SHUT);
});
