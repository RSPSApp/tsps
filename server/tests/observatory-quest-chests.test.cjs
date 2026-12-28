// Run after `yarn build`: node --test tests/observatory-quest-chests.test.cjs
// The three marked chests of the Observatory dungeon, against rsprox.com recordings on normal worlds
// (docs/quests/observatory-quest/README.md). Ticks are 6fda120df59944eb819955286a075c63's.
// Real packets, every plugin, the real cache and map; the chests are the map's own.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

/** [closed, open, x, y, a tile beside it, a tile to walk up from] */
const CHESTS = [[25385, 25386, 2364, 9355], [25387, 25388, 2360, 9366], [25389, 25390, 2351, 9361]];
const BESIDE = [[2363, 9355], [2359, 9366], [2351, 9360]];
const BUSY = 12393;
const OPENS = 536, CLOSES = 535, SEARCHES = 6840;
const OPEN_SOUND = 52, CLOSE_SOUND = 51;
/** Ticks the chest shows open before the map's own is back (t736, t1035). */
const STAYS = 299;
const CHOICE = "observatory-quest:chest-choice";
let core, I;

h.tick = function turn(f) {
  f.tick++;
  core.World.processCycle++;
  core.TaskManager.process();
  f.player.process();
  h.PM.emitPlayerProcess({ player: f.player });
  f.player.getSession().flushClient(core.World.processCycle);
  f.player.resetUpdating();
};

before(async () => {
  h.key = "observatory_quest";
  await h.setup([[2360, 9366], [2364, 9355]], { definitions: true });
  core = h.core;
  I = core.ItemIdentifiers;
});
after(h.teardown);

function actor(t, at, { stage = 4, choice = 1, items = [] } = {}) {
  const f = h.actor(t, { stage, at: [...at, 0], done: [], items, attributes: { [CHOICE]: choice } });
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  const sender = f.player.getPacketSender(), sound = sender.sendSound.bind(sender);
  f.sounds = [];
  sender.sendSound = (id, ...rest) => { f.sounds.push({ tick: f.tick, id }); return sound(id, ...rest); };
  h.ticks(f, 4);
  f.calls.length = f.messages.length = f.animations.length = 0;
  return f;
}
const shows = (index) => {
  const [closed, open, x, y] = CHESTS[index];
  const at = new core.Location(x, y, 0);
  return [closed, open].filter((id) => core.MapObjects.get(id, at, null)?.getId() === id);
};
const click = (f, index, id, clickType = 1) => f.connection.dispatch([{ type: "object_option", id, x: CHESTS[index][2], y: CHESTS[index][3], clickType }]);
const busy = (f) => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === BUSY).map(({ tick, args }) => ({ tick, value: args[1] }));
const said = (f) => f.messages.map(({ text }) => text);
const opened = "You open the chest.";
const until = (f, condition, limit = 20) => { for (let i = 0; i < limit && !condition(); i++) h.tick(f); assert.ok(condition()); };
/** Lets every running countdown end, so each test starts with the map's own chests. */
const settle = (f) => { h.ticks(f, STAYS + 3); for (const i of [0, 1, 2]) assert.deepEqual(shows(i), [CHESTS[i][0]]); };

test("Open beside it: message, animation and sound, the open chest a tick later, the closed one back 299 ticks after (t735-736, t1035)", async (t) => {
  for (const index of [0, 1, 2]) {
    const [closed, open] = CHESTS[index];
    const f = actor(t, BESIDE[index]);
    await click(f, index, closed);
    until(f, () => f.messages.length > 0, 3);
    const tick = f.tick;
    assert.deepEqual(said(f), [opened]);
    assert.deepEqual(f.animations, [{ tick, id: OPENS }]);
    assert.deepEqual(f.sounds, [{ tick, id: OPEN_SOUND }]);
    assert.deepEqual(shows(index), [closed]);
    h.tick(f);
    assert.deepEqual(shows(index), [open]);
    assert.deepEqual(busy(f), [{ tick, value: 1 }, { tick: tick + 1, value: 0 }]);
    h.ticks(f, STAYS - 1);
    assert.deepEqual(shows(index), [open], "still open");
    h.tick(f);
    assert.deepEqual(shows(index), [closed], "and shut again");
  }
});

test("walked up to, it opens a tick after the arrival, not on it (t734-735)", async (t) => {
  const [closed] = CHESTS[1];
  const f = actor(t, [2360, 9361]);
  await click(f, 1, closed);
  const spot = () => [f.player.getLocation().getX(), f.player.getLocation().getY()].join();
  let last = spot(), arrived = 0;
  for (let i = 0; i < 20 && !f.messages.length; i++) {
    h.tick(f);
    if (spot() !== last) { last = spot(); arrived = f.tick; }
  }
  assert.deepEqual(said(f), [opened]);
  assert.equal(f.tick - arrived, 2, "arrival, the op's tick, then the delay");
  settle(f);
});

test("Search: the look, then two ticks later the key's box or an empty chest (t741-743, t1079-1092)", async (t) => {
  const f = actor(t, BESIDE[1], { choice: 1 });
  await click(f, 1, CHESTS[1][0]);
  h.ticks(f, 3);
  f.messages.length = f.animations.length = f.calls.length = 0;
  await click(f, 1, CHESTS[1][1]);
  until(f, () => f.animations.length > 0, 3);
  const tick = f.tick;
  assert.deepEqual(f.animations, [{ tick, id: SEARCHES }]);
  h.tick(f);
  assert.equal(h.shown(f), null);
  h.tick(f);
  assert.equal(h.shown(f).text, "You find a kitchen key.");
  assert.deepEqual(busy(f), [{ tick: tick + 1, value: 1 }, { tick: tick + 2, value: 0 }]);
  assert.equal(f.player.getInventory().getAmount(I.GOBLIN_KITCHEN_KEY), 0);
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: 193 << 16, childIndex: -1 }]);
  h.tick(f);
  assert.equal(f.player.getInventory().getAmount(I.GOBLIN_KITCHEN_KEY), 1);
  f.player.setAttribute(CHOICE, 0);
  f.messages.length = 0;
  await click(f, 1, CHESTS[1][1]);
  h.ticks(f, 4);
  assert.deepEqual(said(f), ["The chest is empty."]);
  settle(f);
});

test("Close: message, animation and sound, the closed chest a tick later", async (t) => {
  const f = actor(t, BESIDE[2]);
  await click(f, 2, CHESTS[2][0]);
  h.ticks(f, 3);
  f.messages.length = f.animations.length = f.sounds.length = 0;
  await click(f, 2, CHESTS[2][1], 2);
  until(f, () => f.messages.length > 0, 3);
  assert.deepEqual([said(f), f.animations, f.sounds], [["You close the chest."], [{ tick: f.tick, id: CLOSES }], [{ tick: f.tick, id: CLOSE_SOUND }]]);
  h.tick(f);
  assert.deepEqual(shows(2), [CHESTS[2][0]]);
  settle(f);
});

test("opened twice in one tick, or by two players at once, it is swapped once", async (t) => {
  const [closed, open] = CHESTS[0];
  const f = actor(t, BESIDE[0]);
  await click(f, 0, closed);
  await click(f, 0, closed);
  h.ticks(f, 4);
  assert.deepEqual([said(f), shows(0)], [[opened], [open]]);
  settle(f);
});

test("a search walked or teleported away from finds nothing", async (t) => {
  const f = actor(t, BESIDE[1], { choice: 1 });
  await click(f, 1, CHESTS[1][0]);
  h.ticks(f, 3);
  await click(f, 1, CHESTS[1][1]);
  until(f, () => f.animations.some(({ id }) => id === SEARCHES), 3);
  f.player.moveTo(new core.Location(2357, 9366, 0));
  h.ticks(f, 4);
  assert.equal(h.shown(f), null);
  assert.equal(busy(f).at(-1).value, 0);
  settle(f);
});

/** Beside chest 1, which is open and has no key for them; nothing recorded yet. */
async function beside(t, choice = 0) {
  const f = actor(t, BESIDE[1], { choice });
  await click(f, 1, CHESTS[1][0]);
  h.ticks(f, 3);
  f.messages.length = f.animations.length = f.calls.length = 0;
  return f;
}

test("Search clicked on every tick: one look and one result for each search, never two at once", async (t) => {
  const f = await beside(t);
  for (let i = 0; i < 5; i++) { await click(f, 1, CHESTS[1][1]); await click(f, 1, CHESTS[1][1]); h.tick(f); }
  h.ticks(f, 4);
  const looks = f.animations.filter(({ id }) => id === SEARCHES).map(({ tick }) => tick), results = f.messages.map(({ tick }) => tick);
  assert.deepEqual(new Set(said(f)), new Set(["The chest is empty."]));
  assert.deepEqual(results, looks.map((tick) => tick + 2));
  assert.ok(looks.every((tick, i) => !i || tick >= looks[i - 1] + 2), String(looks));
  assert.equal(busy(f).at(-1).value, 0);
  settle(f);
});

for (const ticks of [0, 1, 2]) {
  test(`the player's tasks cancelled ${ticks} ticks into a search: it ends, busy is off and the chest can be searched again`, async (t) => {
    const f = await beside(t);
    await click(f, 1, CHESTS[1][1]);
    until(f, () => f.animations.length > 0, 3);
    h.ticks(f, ticks);
    core.TaskManager.cancelTasks(f.player);
    h.ticks(f, 3);
    assert.deepEqual([said(f), f.player.getPacketSender().getVarbit(BUSY)], [["The chest is empty."], 0]);
    await click(f, 1, CHESTS[1][1]);
    h.ticks(f, 4);
    assert.equal(said(f).length, 2);
    settle(f);
  });
}
