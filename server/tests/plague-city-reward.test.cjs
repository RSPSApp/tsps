// Run after `yarn build`: node --test tests/plague-city-reward.test.cjs
//
// Edmond's reward and the reading of his scroll, as six public rsprox.com recordings on normal worlds show them (named
// at each test). Real packets, every plugin, the real transcript.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const EDMOND = 6204, FREED = 28, COMPLETE = 29, READ = 30, MEMORISE_SOUND = 1374;
const SCROLL_GROUP = 153, SCROLL_BUTTON = (SCROLL_GROUP << 16) | 16;
const AT = [2566, 3334, 0], EDMOND_AT = [2566, 3335, 0];
const LAST = /^Now I'd recommend you go and see Elena/, MEMORISED = "You memorise what is written on the scroll. You can now use the Ardougne Teleport Spell.";
const CONTINUE = { type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 };
const CLOSE = { type: "interface_close" };
const BUTTON = { type: "widget_action", widgetId: SCROLL_BUTTON, groupId: SCROLL_GROUP, childId: 16, buttonNum: 1, opId: 1, slot: -1, itemId: -1 };
let SCROLL;

before(async () => {
  h.key = "plague_city";
  await h.setup([[2566, 3332], [3222, 3218]], { definitions: true });
  SCROLL = h.core.ItemIdentifiers.ARDOUGNE_TELEPORT_SCROLL;
});
after(h.teardown);

const open = (f) => f.player.getInterfaceId();
const amount = (f) => f.player.getInventory().getAmount(SCROLL);
const read = (f) => f.connection.dispatch([{
  type: "inventory_action", widgetId: h.core.Inventory.INTERFACE_ID, slot: f.player.getInventory().getSlotForItemId(SCROLL), itemId: SCROLL, option: "Read", optionIndex: 2 }]);

async function walk(f) {
  await f.connection.dispatch([{ type: "move", worldX: 2566, worldY: 3329, modifierFlags: 0 }]);
  h.tick(f);
}

async function rewarded(t, continues = [CONTINUE]) {
  const f = h.actor(t, { stage: FREED, at: AT, done: [] });
  const edmond = h.spawn(f, EDMOND, EDMOND_AT);
  const sender = f.player.getPacketSender();
  f.placed = [];
  f.jingles = [];
  for (const [name, list] of [["sendInterfacePosition", f.placed], ["sendJingle", f.jingles]]) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { list.push(args); return send(...args); };
  }
  await h.talk(f, edmond);
  assert.match(h.shown(f)?.text ?? "", /^Thank you, thank you!/);
  await f.connection.dispatch(continues);
  h.tick(f);
  return { f, edmond };
}

// The scroll with the stage: 4d03aefa18874e2e89b6fca6b576a56e t1473, b5689ba08ebc4fa2befc5ef3fda06876 t1834, ff5de9cad3df470bb9277e9d9d091ce1
// t1520, 9fc75a7e293e46fba628daa8d19911e8 t6561, ece7460bb26a43fa997f550bff4bd456 t9838, 46bc97e1a44c43adb87f487620a1d30c t20679.
// Edmond's last line as it closes: t1476, t1837, - (below), t6569, t9849, t20686.
for (const [client, packets] of [["live's client", [CLOSE, BUTTON]], ["the web client", [BUTTON, CLOSE]], ["Escape", [CLOSE]]]) {
  test(`${client}: the quest scroll comes with the reward, and Edmond's last line as it closes`, async (t) => {
    const { f } = await rewarded(t);
    assert.deepEqual([h.stage(f), open(f), h.shown(f), amount(f)], [COMPLETE, SCROLL_GROUP, null, 1]);
    h.ticks(f, 5);
    assert.deepEqual([open(f), h.shown(f)], [SCROLL_GROUP, null], "it waits for the player");
    await f.connection.dispatch(packets);
    h.tick(f);
    assert.notEqual(open(f), SCROLL_GROUP);
    assert.match(h.shown(f)?.text ?? "", LAST);
    await h.continueLine(f);
    h.ticks(f, 3);
    assert.deepEqual([h.shown(f), open(f), amount(f)], [null, -1, 1]);
  });
}

// The same six ticks: if_setobject 153:5 with item 1506 at 400, if_setposition 153:5 to 77,128, midi_jingle 153.
test("the quest scroll shows the gas mask at live's size and place, with live's jingle", async (t) => {
  const { f } = await rewarded(t);
  const MODEL = (SCROLL_GROUP << 16) | 5;
  assert.deepEqual(f.calls.filter(({ name, args }) => name === "sendItemOnInterfaces" && args[0] === MODEL).map(({ args }) => args),
    [[MODEL, h.core.ItemIdentifiers.GAS_MASK, 400]]);
  assert.deepEqual(f.placed.filter(([uid]) => uid === MODEL), [[MODEL, 77, 128]]);
  assert.deepEqual(f.jingles.map(([id]) => id), [153]);
});

test("his last words stay unsaid for a player who is no longer with him, with either box closed there", async (t) => {
  for (const over of ["quest scroll", "teleport scroll"]) for (const [x, y, z] of [[3222, 3218, 0], [2566, 3334, 1]]) {
    const { f } = await rewarded(t);
    if (over === "teleport scroll") { await read(f); h.tick(f); assert.equal(h.shown(f)?.text, MEMORISED); }
    f.player.moveTo(new h.core.Location(x, y, z));
    h.tick(f);
    await f.connection.dispatch(over === "quest scroll" ? [CLOSE] : [{ type: "dialogue_continue", widgetId: f.player.getPacketSender().getChatboxGroupId() << 16, childIndex: -1 }]);
    h.ticks(f, 4);
    assert.deepEqual([h.shown(f), h.stage(f)], [null, over === "quest scroll" ? COMPLETE : READ], `${over} at ${x},${y},${z}`);
  }
});

test("two continues at once reward once", async (t) => {
  const { f } = await rewarded(t, [CONTINUE, CONTINUE]);
  h.ticks(f, 3);
  assert.deepEqual([h.stage(f), open(f), amount(f)], [COMPLETE, SCROLL_GROUP, 1]);
});

// ff5de9ca t1520-1537: read with the quest scroll up; Edmond's line waits for the box, which a walk click closes.
for (const [how, close] of [["continued", (f) => h.continueLine(f)], ["closed by a walk click", (f) => walk(f)]]) {
  test(`the teleport scroll read with the quest scroll up closes it, and Edmond's last line comes as its box is ${how}`, async (t) => {
    const { f } = await rewarded(t);
    await read(f);
    h.tick(f);
    assert.deepEqual([h.stage(f), h.shown(f)?.text, amount(f)], [READ, MEMORISED, 0]);
    assert.notEqual(open(f), SCROLL_GROUP);
    h.ticks(f, 4);
    assert.equal(h.shown(f)?.text, MEMORISED, "it waits");
    await close(f);
    assert.match(h.shown(f)?.text ?? "", LAST);
    await h.continueLine(f);
    h.ticks(f, 3);
    assert.equal(h.shown(f), null, "once");
  });
}

test("a walk click closes the quest scroll and he says it as the player goes; a teleport, a death or a logout ends it there", async (t) => {
  const { core } = h;
  const teleport = (type) => (f) => core.TeleportHandler.teleport(f.player, new core.Location(3222, 3218, 0), core.TeleportType[type], false);
  const { f, edmond } = await rewarded(t);
  await walk(f);
  assert.match(h.shown(f)?.text ?? "", LAST);
  await walk(f);
  h.ticks(f, 6);
  assert.equal(h.shown(f), null, "another click closes it for good");
  await h.talk(f, edmond);
  assert.ok(h.shown(f), "he answers again");
  for (const [how, act] of [
    ["spell", teleport("NORMAL")], ["tablet", teleport("TELE_TAB")], ["death", (g) => g.player.appendDeath()],
    ["logout", (g) => h.PM.emitPlayerLogout({ player: g.player, username: g.player.getUsername() })],
  ]) {
    const { f: g } = await rewarded(t);
    await act(g);
    h.ticks(g, 10);
    assert.equal(h.shown(g), null, how);
    assert.equal(h.stage(g), COMPLETE, how);
  }
});

// 4d03aefa t1491, b5689ba0 t1843, 9fc75a7e t6572, ece7460b t9851, 46bc97e1 t20688.
test("reading the scroll: an item box with it and its sound, on the click's tick; a second click reads nothing more", async (t) => {
  const f = h.actor(t, { stage: COMPLETE, at: AT, items: [SCROLL], done: [] });
  f.messages.length = f.calls.length = 0;
  await read(f);
  h.tick(f);
  assert.deepEqual([h.stage(f), h.shown(f)?.text, amount(f)], [READ, MEMORISED, 0]);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), 193);
  assert.equal(f.calls.filter((c) => c.name === "sendSoundEffect" && c.args[0] === MEMORISE_SOUND).length, 1);
  assert.deepEqual(f.messages.filter(({ text, type }) => /memorise/.test(text) && type === undefined), [], "not a game message");
  await read(f);
  h.ticks(f, 2);
  assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.ASHES), 0);
});
