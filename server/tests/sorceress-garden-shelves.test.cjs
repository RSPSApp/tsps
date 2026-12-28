// Run after `yarn build`: node --test tests/sorceress-garden-shelves.test.cjs
// The Sorceress's house shelves with every plugin, the real map, real object_option packets and World.process.
// Live: rsprox.net recording 3169 (revision 232, a normal world), four searches at 3319,3137,0.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SHELVES = 21794;
const BEER_GLASS = 1919;
const SEARCH = "You search the shelves ...";
const FIND = "...and among the strange paraphernalia, you find an empty beer glass.";
/** Where the recorded player clicked, one run and one walk step from the shelves' tile. */
const FROM = [3320, 3140, 0];
const SHELF_TILES = [[3319, 3137, 0], [3324, 3137, 0], [3318, 3137, 1], [3323, 3137, 1]];
const HERE = SHELF_TILES[0];

before(async () => {
  h.key = "prince_ali_rescue";
  await h.setup([[3319, 3137]]);
});
after(() => h.teardown());

/** The world's own tick: h.tick reaches a clicked object before the tick's step, which hides the arrive delay. */
function tick(f) {
  f.tick++;
  h.core.World.process();
}
function actor(t, at) {
  const f = h.actor(t, { at, done: [] });
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  for (let i = 0; i < 3; i++) tick(f);
  f.messages.length = 0;
  return f;
}
const glasses = (f) => f.player.getInventory().getAmount(BEER_GLASS);
const where = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const click = (f, [x, y] = HERE) => f.connection.dispatch([{ type: "object_option", id: SHELVES, x, y, clickType: 1 }]);
const walk = (f, worldX, worldY) => f.connection.dispatch([{ type: "move", worldX, worldY, modifierFlags: 0, run: false }]);

/** Runs `count` ticks; returns the tick of the last step and of each new glass, with the messages sent. */
function watch(f, count) {
  const seen = { step: null, glasses: [] };
  const from = f.messages.length;
  for (let i = 0; i < count; i++) {
    const at = String(where(f)), held = glasses(f);
    tick(f);
    if (String(where(f)) !== at) seen.step = f.tick;
    if (glasses(f) > held) seen.glasses.push(f.tick);
  }
  seen.messages = f.messages.slice(from).map(({ tick, text, type }) => [tick, type, text]);
  return seen;
}

test("walking up: the first message two ticks after the last step, the glass three later, both spam", async (t) => {
  const { SPAM } = h.core.ChatType;
  const f = actor(t, FROM);
  await click(f);
  const seen = watch(f, 12);
  assert.deepEqual(where(f), HERE);
  assert.ok(seen.step > 0);
  // Recording: last step 128, message 130, glass 133.
  assert.deepEqual(seen.messages, [[seen.step + 2, SPAM, SEARCH], [seen.step + 5, SPAM, FIND]]);
  assert.deepEqual(seen.glasses, [seen.step + 5]);
});

test("standing there: no arrive delay, and every search gives another glass", async (t) => {
  const { SPAM } = h.core.ChatType;
  for (const at of SHELF_TILES) {
    const f = actor(t, at);
    for (let n = 1; n <= 3; n++) {
      await click(f, at);
      const now = f.tick + 1;
      const seen = watch(f, 5);
      assert.deepEqual(seen.messages, [[now, SPAM, SEARCH], [now + 3, SPAM, FIND]], `${at}, search ${n}`);
      assert.deepEqual(seen.glasses, [now + 3]);
      assert.equal(glasses(f), n);
    }
  }
});

test("other content's shelves are left to it", () => {
  const { searchShelves } = require("../plugins/minigames/SorceresssGarden.plugin")._test;
  assert.equal(searchShelves({ player: null, objectId: 37999 }), false);
});

test("a full backpack gets no glass", async (t) => {
  const f = actor(t, HERE);
  for (let slot = 0; slot < 28; slot++) f.player.getInventory().setItem(slot, new h.core.Item(h.core.ItemIdentifiers.LOGS, 1));
  await click(f);
  const seen = watch(f, 6);
  assert.deepEqual(seen.glasses, []);
  assert.deepEqual(seen.messages.map(([, , text]) => text), [SEARCH, "You don't have enough inventory space."]);
});

test("walking off, a teleport or a logout during the search gives no glass", async (t) => {
  const leave = {
    walk: (f) => walk(f, 3320, 3139),
    teleport: (f) => { f.player.moveTo(new h.core.Location(3222, 3218, 0)); },
    logout: (f) => { h.core.World.getPlayers().remove(f.player); },
  };
  for (const [name, run] of Object.entries(leave)) {
    const f = actor(t, HERE);
    await click(f);
    tick(f);
    assert.deepEqual(f.messages.map(({ text }) => text), [SEARCH], name);
    await run(f);
    watch(f, 6);
    assert.equal(glasses(f), 0, name);
    assert.equal(f.messages.some(({ text }) => text === FIND), false, name);
  }
});

test("a teleport or a logout in the arrive delay starts no search, and a walk cut short never does", async (t) => {
  const leave = {
    teleport: (f) => { f.player.moveTo(new h.core.Location(3222, 3218, 0)); },
    logout: (f) => { h.core.World.getPlayers().remove(f.player); },
  };
  for (const [name, run] of Object.entries(leave)) {
    const f = actor(t, FROM);
    await click(f);
    for (let i = 0; i < 8 && String(where(f)) !== String(HERE); i++) tick(f);
    tick(f); // The click is acted on here and waits out the delay.
    assert.deepEqual(f.messages, [], name);
    await run(f);
    watch(f, 6);
    assert.deepEqual([glasses(f), f.messages.filter(({ text }) => text === SEARCH).length], [0, 0], name);
  }
  const f = actor(t, FROM);
  await click(f);
  tick(f);
  await walk(f, 3322, 3140);
  watch(f, 8);
  assert.deepEqual([where(f), glasses(f), f.messages], [[3322, 3140, 0], 0, []]);
});

test("clicks during the arrive delay or a search never give two glasses at once", async (t) => {
  const f = actor(t, FROM);
  await click(f);
  for (let i = 0; i < 8 && String(where(f)) !== String(HERE); i++) tick(f);
  tick(f);
  await click(f); // During the arrive delay: ignored.
  await click(f);
  const seen = watch(f, 6);
  assert.deepEqual(seen.messages.map(([, , text]) => text), [SEARCH, FIND]);
  assert.equal(glasses(f), 1);

  const again = actor(t, HERE);
  await click(again);
  await click(again); // Twice in one tick.
  tick(again);
  await click(again); // Mid-search: it starts over.
  assert.equal(watch(again, 8).glasses.length, 1);
});
