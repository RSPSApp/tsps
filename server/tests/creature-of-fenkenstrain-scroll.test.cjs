// Run after `yarn build`: node --test tests/creature-of-fenkenstrain-scroll.test.cjs
//
// Creature of Fenkenstrain's completion scroll as the client gets it, against rsprox.com f7b90a4870f943268c4ce094d791a998
// tick 2097 and 062f9a696a544b7aaf2d622c1e1929ff tick 8545 (revision 243, normal worlds). What is checked is the bytes sent.
const { before, after, test } = require("node:test");
const { encodePlayJingle, encodeWidgetSetItem, encodeWidgetSetPosition, encodeWidgetSetText } = require("../dist/net/protocol/ClientProtocol");
const { h, assert, STAGE, setup, enter, beside, sentAt, itemId } = require("./creature-of-fenkenstrain-harness.cjs");

const SCROLL = 153, TITLE = 4, MODEL = 5, FIRST_LINE = 8, LINES = 8, PICKPOCKET = 3;
const component = (child) => (SCROLL << 16) | child;

before(setup);
after(h.teardown);

test("the scroll: the ring at zoom 400 and 78,128, live's three lines and jingle 152, once", async (t) => {
  const f = enter(t, { stage: STAGE.CONVINCED });
  await h.talk(f, beside(f, "fenk_fenkenstrain"), PICKPOCKET);
  assert.equal(h.stage(f), STAGE.COMPLETE);
  assert.equal(f.player.getInterfaceId(), SCROLL, "the scroll is up");
  assert.equal(sentAt(f, encodeWidgetSetText(component(TITLE), "You have completed Creature of Fenkenstrain!")).length, 1);
  assert.equal(sentAt(f, encodeWidgetSetItem(component(MODEL), itemId("RING_OF_CHAROS"), 400)).length, 1, "zoom 400");
  assert.equal(sentAt(f, encodeWidgetSetPosition(component(MODEL), 78, 128)).length, 1, "placed at 78,128");
  assert.equal(sentAt(f, encodePlayJingle(152, 6325)).length, 1, "jingle 152");
  const texts = Object.fromEntries(f.calls.filter(({ name }) => name === "sendString").map(({ args: [text, uid] }) => [uid, text]));
  assert.deepEqual(Array.from({ length: LINES }, (_, i) => texts[component(FIRST_LINE + i)]),
    ["You are awarded:", "2 Quest Points", "1,000 Thieving XP", "The Ring of Charos", "", "", "", ""]);
});
