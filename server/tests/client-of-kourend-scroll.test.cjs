// Run after `yarn build`: node --test tests/client-of-kourend-scroll.test.cjs
// Client of Kourend's completion scroll as live sends it: rsprox.com 68af9cfd89fc42c7ba5ec91a8eedd215 tick 5423,
// 5c8ae8c829da478b939bae20312d2231 tick 2127, 80acaac968e048b783354933a3e92d69 tick 4257,
// a6d139491b9347aba9bc1bfa4d65f92c tick 1818, fdc9b203a59649b395a57324299c9322 tick 1902 and
// 580bbfa57c3c4f9ab8a3d97b3b2c87d4 tick 17271. Real packets, dialogue, plugins, cache and map; what is
// checked is the bytes the client is sent.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodePlayJingle, encodeWidgetSetItem, encodeWidgetSetPosition } = require("../dist/net/protocol/ClientProtocol");

const VEOS = [1825, 3691, 0];
/** questscroll's model component. */
const SCROLL_MODEL = (153 << 16) | 5;
const QUEST_COMPLETE_1 = 152;
let I;

before(async () => {
  h.key = "client_of_kourend";
  await h.setup([[1825, 3691]]);
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

test("the client's last line opens the scroll with the quill at live's zoom and place, and live's jingle", async (t) => {
  const f = h.actor(t, { stage: 4, at: [1824, 3691, 0], done: ["x_marks_the_spot"] });
  const session = f.player.getSession();
  const packets = [];
  const send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (packet) => { packets.push(Buffer.from(packet)); return send(packet); };
  const sent = (packet) => packets.filter((entry) => entry.equals(Buffer.from(packet))).length;
  // Any jingle: the same packet but for its two id bytes.
  const [jingle, other] = [Buffer.from(encodePlayJingle(QUEST_COMPLETE_1, 0)), Buffer.from(encodePlayJingle(0, 0))];
  const jingles = () => packets.filter((p) => p.length === jingle.length && p.every((byte, i) => byte === jingle[i] || jingle[i] !== other[i])).length;

  const veos = h.spawn(f, h.core.NpcIdentifiers.VEOS_7, VEOS);
  const lines = await h.converse(f, () => h.talk(f, veos), ["Let's talk about your client..."]);
  assert.match(lines.at(-1), /^Veos' Client: /);
  assert.equal(h.stage(f), 5);
  assert.equal(f.player.getInterfaceId(), 153, "the scroll is up");
  assert.equal(sent(encodeWidgetSetItem(SCROLL_MODEL, I.ENCHANTED_QUILL, 400)), 1, "the quill at zoom 400");
  assert.equal(sent(encodeWidgetSetPosition(SCROLL_MODEL, 78, 128)), 1, "placed at 78,128");
  assert.equal(sent(jingle), 1, "quest complete 1");
  assert.equal(jingles(), 1, "and no other jingle");
});
