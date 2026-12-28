// Run after `yarn build`: node --test tests/hazeel-cult-scroll.test.cjs
//
// Hazeel Cult's two scrolls as the client gets them: the quest's own (rsprox.com d4cf049a51874054b417a1a712bddfcc tick 2510
// on Hazeel's side, 27244c3571ca431f87a34e7dd54baf61 tick 6452 on the Carnilleans') and Ceril's mock one (tick 6299).
// Real packets, dialogue, plugins, cache and map; what is checked is the bytes the client is sent.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { encodePlayJingle, encodeWidgetSetItem, encodeWidgetSetPosition, encodeWidgetSetText } = require("../dist/net/protocol/ClientProtocol");
const { h, HAZEEL, HIDEOUT, setup, enter, own, sentAt, play } = require("./hazeel-cult-harness.cjs");

const SCROLL = 153;
const TITLE = 4, MODEL = 5, FIRST_LINE = 8;
const VALVE = 25127;
const component = (child) => (SCROLL << 16) | child;

before(setup);
after(h.teardown);

function assertScroll(f, title, lines, jingle, lengthMs) {
  assert.equal(f.player.getInterfaceId(), SCROLL, "the scroll is up");
  assert.equal(sentAt(f, encodeWidgetSetText(component(TITLE), title)).length, 1, title);
  assert.equal(sentAt(f, encodeWidgetSetItem(component(MODEL), VALVE, 400)).length, 1, "the sewer valve at zoom 400");
  assert.equal(sentAt(f, encodeWidgetSetPosition(component(MODEL), 78, 128)).length, 1, "placed at 78,128");
  assert.equal(sentAt(f, encodePlayJingle(jingle, lengthMs)).length, 1, `jingle ${jingle}`);
  const texts = Object.fromEntries(f.calls.filter(({ name }) => name === "sendString").map(({ args: [text, uid] }) => [uid, text]));
  const expected = ["You are awarded:", ...lines];
  while (expected.length < 8) expected.push("");
  assert.deepEqual(expected.map((_, i) => texts[component(FIRST_LINE + i)]), expected);
}

test("the quest's scroll", async (t) => {
  const f = enter(t, { side: HAZEEL, stage: 7, items: ["HAZEEL_SCROLL"], at: HIDEOUT });
  await h.talk(f, own(f, h.core.NpcIdentifiers.ALOMONE));
  await play(f);
  assert.equal(h.stage(f), 9);
  assertScroll(f, "You have completed Hazeel Cult!", ["1 Quest Point", "1,500 Thieving XP", "2,000 Coins"], 152, 6325);
});

test("Ceril's mock scroll for the armour", async (t) => {
  const f = enter(t, { stage: 6, items: ["CARNILLEAN_ARMOUR"] });
  await h.talk(f, own(f, h.core.NpcIdentifiers.CERIL_CARNILLEAN));
  await play(f);
  assert.equal(h.stage(f), 7);
  assertScroll(f, "You have... kind of... completed Hazeel Cult!", ["5 Coins"], 89, 5418);
});
