// Run after `yarn build`: node --test tests/fairytale-i-scroll.test.cjs
//
// Fairytale I's completion scroll as the client gets it, against rsprox.com 39e3bdf7192f4aca8656d74c4aab3351 tick 408
// (revision 243, a normal world). Real packets, dialogue, plugins, cache and map; what is checked is the bytes sent.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { encodePlayJingle, encodeWidgetSetItem, encodeWidgetSetPosition, encodeWidgetSetText } = require("../dist/net/protocol/ClientProtocol");
const { h, setup, enter, npc, sentAt, play } = require("./fairytale-i-harness.cjs");

const SCROLL = 153, TITLE = 4, MODEL = 5, FIRST_LINE = 8, LINES = 8;
const QUEENS_SECATEURS = 7410;
const component = (child) => (SCROLL << 16) | child;

before(setup);
after(h.teardown);

test("the scroll: the Queen's secateurs at zoom 400 and 78,128, live's five lines and jingle 154, once", async (t) => {
  const f = enter(t, { stage: 80, place: "godfather", items: ["QUEENS_SECATEURS"] });
  await h.talk(f, npc(f, "FAIRY_GODFATHER", "godfather"));
  await play(f);
  assert.equal(h.stage(f), 90);
  assert.equal(f.player.getInterfaceId(), SCROLL, "the scroll is up");
  assert.equal(sentAt(f, encodeWidgetSetText(component(TITLE), "You have completed Fairytale I - Growing Pains!")).length, 1);
  assert.equal(sentAt(f, encodeWidgetSetItem(component(MODEL), QUEENS_SECATEURS, 400)).length, 1, "zoom 400");
  assert.equal(sentAt(f, encodeWidgetSetPosition(component(MODEL), 78, 128)).length, 1, "placed at 78,128");
  assert.equal(sentAt(f, encodePlayJingle(154, 5869)).length, 1, "jingle 154");
  const texts = Object.fromEntries(f.calls.filter(({ name }) => name === "sendString").map(({ args: [text, uid] }) => [uid, text]));
  assert.deepEqual(Array.from({ length: LINES }, (_, i) => texts[component(FIRST_LINE + i)]),
    ["You are awarded:", "2 Quest Points", "3,500 Farming XP", "2,000 Attack XP", "1,000 Magic XP", "Some Magic Secateurs", "", ""]);
});
