// Run after `yarn build`: node --test tests/museum-specimen-rocks.test.cjs
//
// Take on the Varrock Museum's specimen rocks, tick by tick, as rsprox recordings show it:
// rsprox 243/923136 and 243/921773 (rev 243, normal worlds; one click fills the pack), 243/923498 (rev 243, a minigame world;
// clicks during a run), rsprox 227/910368 (rev 227, a Leagues V world, the only kind that shows it; a full pack),
// rsprox 232/3230 (rev 232; the pile at the Digsite itself).
// Real packets, every plugin, the server's own turn.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const PILES = [[24557, 3263, 3446], [24558, 3265, 3446], [24559, 3264, 3446]];
const DIGSITE = [24557, 3356, 3415];
const TABLE = [24556, 3261, 3443];
const FIND = 11175, TAKE_ANIMATION = 827, TAKE_SOUND = 2581, ITEM_BOX = 193;
const TAKEN = "You sort through the pile of finds and take a random rock. Now to clean it!";
const FULL = "You sort through the pile of finds...they all look a bit like rocks to you. You don't have space so you don't take one.";

before(async () => {
  h.key = "cooks_assistant"; // the harness sets this quest's stage; `done` decides The Dig Site
  await h.setup([[3263, 3446], [3356, 3415]], { definitions: true });
  h.tick = (f) => {
    f.tick++;
    const was = f.player.getLocation().toString(), had = finds(f);
    h.core.World.process();
    if (f.player.getLocation().toString() !== was) f.stepped = f.tick;
    for (let i = had; i < finds(f); i++) f.taken.push(f.tick);
  };
});
after(h.teardown);

const finds = (f) => f.player.getInventory().getAmount(FIND);

function actor(t, at, { done = ["the_dig_site"], items = [] } = {}) {
  const f = h.actor(t, { stage: 0, at, done, items });
  f.taken = [];
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  h.ticks(f, 3);
  f.calls.length = f.animations.length = f.messages.length = 0;
  return f;
}

const click = (f, [id, x, y]) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
const walk = (f, x, y) => f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0 }]);
const gaps = (f) => f.taken.slice(1).map((tick, i) => tick - f.taken[i]);
const said = (f, line) => f.messages.filter(({ text }) => text === line).length;
const boxes = (f) => f.calls.filter(({ name, args }) => name === "sendString" && args[0] === FULL && args[1] >> 16 === ITEM_BOX).length;

test("one click takes a find at once, then one every 4 ticks until the pack is full, and then says nothing", async (t) => {
  const f = actor(t, [3263, 3445, 0], { items: [1351, 590] });
  await click(f, PILES[0]);
  h.ticks(f, 1);
  assert.equal(finds(f), 1, "at once from beside the pile");
  h.ticks(f, 110);
  assert.equal(finds(f), 26);
  assert.deepEqual([...new Set(gaps(f))], [4]);
  assert.equal(said(f, TAKEN), 26);
  assert.deepEqual(f.animations.map(({ id }) => id), Array(26).fill(TAKE_ANIMATION));
  assert.equal(f.calls.filter(({ name, args }) => name === "sendSoundEffect" && args[0] === TAKE_SOUND).length, 26);
  assert.deepEqual([boxes(f), f.player.getSkill() ?? null], [0, null]);
});

test("after a walk the first find comes a tick later, and the second 3 ticks after it", async (t) => {
  const f = actor(t, [3263, 3442, 0]);
  await click(f, PILES[0]);
  h.ticks(f, 20);
  assert.equal(f.taken[0] - f.stepped, 2, "243/923136: arrival, the op, the find");
  assert.deepEqual(gaps(f).slice(0, 3), [3, 4, 4]);
});

test("a new click takes a find straight away and starts the 4 ticks again", async (t) => {
  const f = actor(t, [3263, 3445, 0]);
  await click(f, PILES[0]);
  h.ticks(f, 2);
  await click(f, PILES[0]);
  h.ticks(f, 9);
  assert.deepEqual(gaps(f), [2, 4, 4]);
  for (let i = 0; i < 3; i++) { await click(f, PILES[0]); h.ticks(f, 1); }
  assert.deepEqual(gaps(f).slice(-2), [1, 1], "one find a tick at most");
});

test("a click on the tick of an automatic take does not give a second find", async (t) => {
  const f = actor(t, [3263, 3445, 0]);
  await click(f, PILES[0]);
  h.ticks(f, 4);
  await click(f, PILES[0]);
  h.ticks(f, 6);
  assert.deepEqual(gaps(f), [4, 4]);
});

test("every pile in the museum gives finds", async (t) => {
  for (const pile of PILES) {
    const f = actor(t, [pile[1], 3445, 0]);
    await click(f, pile);
    h.ticks(f, 6);
    assert.equal(finds(f), 2, String(pile[0]));
  }
});

test("walking off, the table or a relocation ends the run", async (t) => {
  for (const [name, leave] of [
    ["a walk", (f) => walk(f, 3263, 3443)],
    ["the table", (f) => click(f, TABLE)],
    ["a relocation", (f) => f.player.moveTo(new h.core.Location(3222, 3218, 0))],
  ]) {
    const f = actor(t, [3263, 3445, 0]);
    await click(f, PILES[0]);
    h.ticks(f, 2);
    await leave(f);
    h.ticks(f, 12);
    assert.equal(finds(f), 1, name);
  }
});

test("a click with a full pack shows the recorded item box and takes nothing", async (t) => {
  const f = actor(t, [3263, 3445, 0], { items: Array(28).fill(1351) });
  await click(f, PILES[0]);
  h.ticks(f, 6);
  assert.deepEqual([finds(f), boxes(f), said(f, TAKEN), f.animations.length], [0, 1, 0, 0]);
  assert.ok(f.calls.some(({ name, args }) => name === "sendItemOnInterfaces" && args[1] === FIND && args[2] === 400));
});

test("the pile at the Digsite itself has nothing to take", async (t) => {
  const f = actor(t, [3356, 3414, 0]);
  await click(f, DIGSITE);
  h.ticks(f, 6);
  assert.deepEqual([finds(f), said(f, "Nothing interesting happens.")], [0, 1]);
});

test("before The Dig Site is complete nothing is taken", async (t) => {
  const f = actor(t, [3263, 3445, 0], { done: [] });
  await click(f, PILES[0]);
  h.ticks(f, 6);
  assert.deepEqual([finds(f), said(f, "You need to have completed The Dig Site to clean finds here.")], [0, 1]);
});
