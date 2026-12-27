// Run after `yarn build`: node --test tests/ribbiting-tale-scroll.test.cjs
// The completion scroll as live sends it: rsprox.com 00f9e47ab3884a55b2c1fd82c66653b4 tick 1368,
// 5c233a3a07df4e2fa5e7d38ec2bddf4c tick 1306, ebad4536d9a847b387ba6cc5a537950c tick 5516 and
// 1cd8a386473d4f2b84efdddabdd26aea tick 8705. Real packets, dialogue, plugins, cache and map; what is checked is
// the bytes the client is sent.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodePlayJingle, encodeWidgetSetItem, encodeWidgetSetPosition, encodeWidgetSetText } = require("../dist/net/protocol/ClientProtocol");

const SUE_SPAWN = 13404;
const SUE_TILE = [1694, 2996, 0];
const SCROLL = 153;
const component = (child) => (SCROLL << 16) | child;
/** questscroll's model and its first reward line. */
const MODEL = 5, FIRST_LINE = 8;

before(async () => {
  h.key = "the_ribbiting_tale_of_a_lily_pad_labour_dispute";
  await h.setup([[1694, 2996]], { definitions: true });
});
after(() => h.teardown());

test("the last line opens the scroll with live's jingle, orange and lines", async (t) => {
  const f = h.actor(t, { stage: 30, at: [1694, 2995, 0], done: ["children_of_the_sun"] });
  const session = f.player.getSession();
  const packets = [];
  const send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (packet) => { packets.push(Buffer.from(packet)); return send(packet); };
  const sent = (packet) => packets.filter((entry) => entry.equals(packet)).length;

  const sue = h.spawn(f, SUE_SPAWN, SUE_TILE);
  const lines = await h.converse(f, () => h.talk(f, sue));
  assert.match(lines.at(-1), /true hero/);
  assert.equal(h.stage(f), 32);
  assert.equal(f.player.getInterfaceId(), SCROLL, "the scroll is up");
  assert.equal(sent(encodePlayJingle(154, 5869)), 1, "jingle 154");
  assert.equal(sent(encodeWidgetSetItem(component(MODEL), h.core.ItemIdentifiers.ORANGE, 400)), 1, "the orange at zoom 400");
  assert.equal(sent(encodeWidgetSetPosition(component(MODEL), 78, 128)), 1, "placed at 78,128");
  const expected = ["You are awarded:", "1 Quest Point", "Access to a new Hardwood", "Farming Patch", "2,000 Woodcutting XP", "", "", ""];
  const texts = Object.fromEntries(f.calls.filter(({ name }) => name === "sendString").map(({ args: [text, uid] }) => [uid, text]));
  assert.deepEqual(expected.map((_, i) => texts[component(FIRST_LINE + i)]), expected);
  for (const [i, text] of expected.entries()) {
    if (text) assert.ok(sent(encodeWidgetSetText(component(FIRST_LINE + i), text)) >= 1, `the client gets "${text}"`);
  }
});
