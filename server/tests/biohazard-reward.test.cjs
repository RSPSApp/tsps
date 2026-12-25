// Run after `yarn build`: node --test tests/biohazard-reward.test.cjs
//
// King Lathas and the end of Biohazard, as public rsprox.com recordings on normal worlds show them (named at each
// test). Real packets, every plugin, the real transcript.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const KING_LATHAS = 9228, REPORTED = 15, COMPLETE = 16;
const SCROLL_GROUP = 153, SCROLL_BUTTON = (SCROLL_GROUP << 16) | 16, SCROLL_MODEL = (SCROLL_GROUP << 16) | 5;
const SCROLL_LINES = [9, 10, 11, 12, 13].map((child) => (SCROLL_GROUP << 16) | child);
const AT = [2578, 3293, 1], KING_AT = [2578, 3294, 1];
const LAST = /^I'll also let the mourners know/, QUESTION = "Do you need anything else adventurer?";
const CLOSE = { type: "interface_close" };
const BUTTON = { type: "widget_action", widgetId: SCROLL_BUTTON, groupId: SCROLL_GROUP, childId: 16, buttonNum: 1, opId: 1, slot: -1, itemId: -1 };

before(async () => {
  h.key = "biohazard";
  await h.setup([[2578, 3293], [3222, 3218]], { definitions: true });
});
after(h.teardown);

const open = (f) => f.player.getInterfaceId();

/** Plays the king's talk through his last line of the quest. */
async function finished(t, items = []) {
  const f = h.actor(t, { stage: REPORTED, at: AT, items, done: ["plague_city"] });
  const king = h.spawn(f, KING_LATHAS, KING_AT);
  const sender = f.player.getPacketSender();
  f.placed = [];
  f.jingles = [];
  for (const [name, list] of [["sendInterfacePosition", f.placed], ["sendJingle", f.jingles]]) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { list.push(args); return send(...args); };
  }
  await h.talk(f, king);
  for (let i = 0; i < 40 && !LAST.test(h.shown(f)?.text ?? ""); i++) await h.continueLine(f);
  assert.match(h.shown(f)?.text ?? "", LAST);
  assert.equal(h.stage(f), REPORTED, "not before his last line is continued");
  await h.continueLine(f);
  return { f, king };
}

// 3dbbd0ed20244e8bbb768da411822849 t1955-1957, a8eb6d7663f545469af0d2609e8a32c1 t2035-2037.
for (const [client, packets] of [["live's client", [CLOSE, BUTTON]], ["the web client", [BUTTON, CLOSE]], ["Escape", [CLOSE]]]) {
  test(`${client}: the quest scroll comes as his last line is continued, and his question as it closes`, async (t) => {
    const { f } = await finished(t);
    assert.deepEqual([h.stage(f), open(f), h.shown(f)], [COMPLETE, SCROLL_GROUP, null]);
    h.ticks(f, 5);
    assert.deepEqual([open(f), h.shown(f)], [SCROLL_GROUP, null], "it waits for the player");
    await f.connection.dispatch(packets);
    h.tick(f);
    assert.notEqual(open(f), SCROLL_GROUP);
    assert.equal(h.shown(f)?.text, QUESTION);
    await h.continueLine(f);
    assert.equal(h.shown(f)?.text, "Why don't I get started right away?|I don't think so.");
    await h.choose(f, "I don't think so.");
    assert.equal(h.shown(f)?.text, "I don't think so.");
  });
}

// a8eb6d76 t2035: if_setobject 153:5 with item 420 at 400, if_setposition 153:5 to 71,128, midi_jingle 152, and the lines.
test("the quest scroll shows the distillator at live's size and place, live's rewards and jingle", async (t) => {
  const { f } = await finished(t);
  assert.deepEqual(f.calls.filter(({ name, args }) => name === "sendItemOnInterfaces" && args[0] === SCROLL_MODEL).map(({ args }) => args),
    [[SCROLL_MODEL, h.core.ItemIdentifiers.DISTILLATOR, 400]]);
  assert.deepEqual(f.placed.filter(([uid]) => uid === SCROLL_MODEL), [[SCROLL_MODEL, 71, 128]]);
  assert.deepEqual(f.jingles.map(([id]) => id), [152]);
  const texts = SCROLL_LINES.map((uid) => f.calls.findLast(({ name, args }) => name === "sendString" && args[1] === uid)?.args[0]);
  assert.deepEqual(texts, ["3 Quest Points", "1,250 Thieving XP", "Full West Ardougne Access", "Combat Training Camp Access", ""]);
});

test("his question stays unasked for a player who is no longer with him, or on the way out", async (t) => {
  for (const [name, leave] of [
    ["elsewhere", (f) => f.player.moveTo(new h.core.Location(3222, 3218, 0))],
    ["another floor", (f) => f.player.moveTo(new h.core.Location(2578, 3293, 0))],
    ["a teleport", (f) => { h.core.TeleportHandler.teleport(f.player, new h.core.Location(3222, 3218, 0), h.core.TeleportType.NORMAL, false); }],
    ["a death", (f) => f.player.appendDeath()],
  ]) {
    const { f } = await finished(t);
    leave(f);
    await f.connection.dispatch([CLOSE]);
    h.ticks(f, 8);
    assert.deepEqual([h.shown(f), h.stage(f)], [null, COMPLETE], name);
  }
});

test("leaving on his last line completes nothing, and he can be asked again", async (t) => {
  const f = h.actor(t, { stage: REPORTED, at: AT, done: ["plague_city"] });
  const king = h.spawn(f, KING_LATHAS, KING_AT);
  await h.talk(f, king);
  for (let i = 0; i < 40 && !LAST.test(h.shown(f)?.text ?? ""); i++) await h.continueLine(f);
  await h.dispatch(f, { type: "move", worldX: 2577, worldY: 3292, modifierFlags: 0 });
  h.ticks(f, 3);
  assert.deepEqual([h.stage(f), h.shown(f), open(f)], [REPORTED, null, -1]);
  await h.talk(f, king);
  assert.match(h.shown(f)?.text ?? "", /^I assume that you are King Lathas/);
});
