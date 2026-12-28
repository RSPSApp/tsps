// Run after `yarn build`: node --test tests/garden-of-death-scroll.test.cjs
// The Garden of Death's completion scroll and the box after it, against public rsprox.com recordings.
// Real packets, plugins, cache and map (tests/quest-capture-harness.cjs).
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { worldTick } = require("./capture-diff.cjs");
const { ChatType } = require("../dist/net/protocol/ClientProtocol");

const RUIN = [1450, 9820, 0], CAMP = [1312, 3471, 0]; // the ruins refuse teleports, the camp above does not
const VARROCK = [3213, 3424], PHASMATYS = [3660, 3522];
const NOTE = 625, SCROLL = 153, SCROLL_MODEL = (SCROLL << 16) | 5, SCROLL_CLOSE = (SCROLL << 16) | 16;
const LAST_BOX = "Although you've now discovered the fate of the Old Ones, you feel that there could be more to find. Perhaps you should continue exploring and see if you can fully translate the stone tablets.";
let I;

before(async () => {
  h.key = "the_garden_of_death";
  await h.setup([RUIN, CAMP, VARROCK, PHASMATYS]);
  h.tick = (f) => worldTick(h, f);
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
async function send(f, packet) { await f.connection.dispatch([packet]); h.tick(f); }
const use = (f, id, option) => send(f, { type: "inventory_action", slot: slotOf(f, id), itemId: id, widgetId: 3214, option });
const read = (f, id) => use(f, id, "Read");
const where = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY()]; };
const boxes = (f) => f.messages.filter(({ text, type }) => text === LAST_BOX && type === ChatType.MESBOX).length;
const button = { type: "widget_action", widgetId: SCROLL_CLOSE, groupId: SCROLL, childId: 16, buttonNum: 1 };
const escape = { type: "interface_close" };

/** Reads the warning and closes it: the scroll is up. */
async function complete(t, at = RUIN, items = []) {
  const f = h.actor(t, { stage: 54, at, done: [], farming: 47, items: [I.WARNING_NOTE, I.STONE_TABLET_6, ...items] });
  // The harness hides calls made inside another packet call, and the note's close opens the scroll.
  f.scroll = [];
  const sender = f.player.getPacketSender();
  for (const name of ["sendItemOnInterfaces", "sendInterfacePosition"]) {
    const original = sender[name].bind(sender);
    sender[name] = (uid, ...args) => { if (uid === SCROLL_MODEL) f.scroll.push([name, ...args]); return original(uid, ...args); };
  }
  h.ticks(f, 6);
  await read(f, I.WARNING_NOTE);
  assert.equal(f.player.getInterfaceId(), NOTE);
  await send(f, escape);
  assert.equal(h.stage(f), 56);
  assert.equal(f.player.getInterfaceId(), SCROLL);
  return f;
}

// 4dfe341f t2502, cb452112 t2845, 55232d01 t1203, 25ba13c3 t4556, e17a0b04 t5054, 615b1743 t13339, 68af9cfd t8065.
test("the scroll shows the first stone tablet, and nothing opens over it", async (t) => {
  const f = await complete(t);
  assert.deepEqual(f.scroll, [["sendItemOnInterfaces", I.STONE_TABLET_6, 400], ["sendInterfacePosition", 78, 128]]);
  h.ticks(f, 14);
  assert.equal(f.player.getInterfaceId(), SCROLL);
  assert.equal(h.shown(f), null);
  assert.equal(boxes(f), 0);
});

// The button: cb452112 t2859, 4dfe341f t2516, 55232d01 t1207-1208. The client's own close beside it, in either order. That close alone, by a key: 68af9cfd t8068-8069.
for (const [how, packets] of Object.entries({
  "its button": [button],
  "its button, then the client's close": [button, escape],
  "the client's close, then its button": [escape, button],
  Escape: [escape],
  "two clicks": [button, button],
})) {
  test(`the scroll closed by ${how} opens the last box once`, async (t) => {
    const f = await complete(t);
    h.ticks(f, 4);
    await f.connection.dispatch(packets);
    h.tick(f);
    assert.notEqual(f.player.getInterfaceId(), SCROLL);
    assert.equal(h.shown(f)?.text, LAST_BOX);
    h.ticks(f, 5);
    assert.equal(h.shown(f)?.text, LAST_BOX, "still up five ticks later");
    assert.equal(boxes(f), 1);
    await h.continueLine(f);
    h.ticks(f, 6);
    assert.equal(boxes(f), 1);
  });
}

test("a walk closes the scroll as its button does; a death or a logout with it up opens no box", async (t) => {
  let f = await complete(t);
  await send(f, { type: "move", worldX: RUIN[0], worldY: RUIN[1] + 2, modifierFlags: 0 });
  assert.notEqual(f.player.getInterfaceId(), SCROLL);
  assert.equal(boxes(f), 1);
  for (const [how, leave] of Object.entries({
    death: (g) => { g.player.setHitpoints(0); g.player.appendDeath(); },
    logout: (g) => h.PM.emitPlayerLogout({ player: g.player, username: g.player.getUsername() }),
  })) {
    f = await complete(t);
    leave(f);
    h.ticks(f, 8);
    assert.equal(boxes(f), 0, how);
  }
});

/** Teleports with the scroll up: the player lands within 3 tiles of `to`, and nothing holds them or the chatbox there. */
async function teleportsAway(t, item, option, to, boxStays) {
  const f = await complete(t, CAMP, [item]);
  await use(f, item, option);
  assert.notEqual(f.player.getInterfaceId(), SCROLL, "the teleport closes the scroll");
  assert.equal(boxes(f), 1);
  const landed = () => where(f).every((value, axis) => Math.abs(value - to[axis]) <= 3);
  const box = boxStays ? LAST_BOX : undefined;
  for (let i = 0; i < 10 && !landed(); i++) {
    assert.equal(h.shown(f)?.text, box, "on the way");
    h.tick(f);
  }
  assert.ok(landed(), `landed at ${where(f)}`);
  h.ticks(f, 6);
  assert.equal(h.shown(f)?.text, box, "after landing");
  if (boxStays) await h.continueLine(f);
  assert.equal(h.shown(f), null);
  // The landing tile is random: walk to an open tile beside it.
  const [x, y] = where(f), { Location, RegionManager } = h.core;
  const next = [[x, y + 1], [x + 1, y], [x, y - 1], [x - 1, y]].find((tile) => !RegionManager.blocked(new Location(...tile, 0), null));
  await send(f, { type: "move", worldX: next[0], worldY: next[1], modifierFlags: 0 });
  h.ticks(f, 3);
  assert.deepEqual(where(f), next, "free to walk");
  assert.equal(boxes(f), 1);
  assert.notEqual(f.player.getInterfaceId(), SCROLL);
}

// Ours: no public recording teleports with the scroll up.
test("a Varrock teleport tablet closes the scroll: the box's line is in the chat, the box itself is never up", (t) =>
  teleportsAway(t, I.VARROCK_TELEPORT, "Break", VARROCK, false));

test("an ectophial closes the scroll: the box opens and stays up through the teleport", (t) =>
  teleportsAway(t, I.ECTOPHIAL, "Empty", PHASMATYS, true));

test("reading the warning again after the quest opens neither the scroll nor the box", async (t) => {
  const f = await complete(t);
  await send(f, button);
  await h.continueLine(f);
  h.ticks(f, 6);
  await read(f, I.WARNING_NOTE);
  await send(f, escape);
  h.ticks(f, 6);
  assert.notEqual(f.player.getInterfaceId(), SCROLL);
  assert.equal(boxes(f), 1);
});
