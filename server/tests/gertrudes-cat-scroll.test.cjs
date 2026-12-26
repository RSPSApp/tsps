// Run after `yarn build`: node --test tests/gertrudes-cat-scroll.test.cjs
// Gertrude's Cat's completion scroll as live sends it: rsprox.com 4dfe341f46a8418e9538f71cb8ec6564 tick 9460,
// f580d17cd2a646819c3e4574a06fbf7f tick 3356, d1e95306cf6a48ca9716ec84bde90087 tick 788,
// b3ad9e0e3b004712aa75126a9c0300e8 tick 1694, 734ba552922f49e581c0b293a7f2b3f1 tick 1014 and
// 7f956b11db934176b73f133eb84d4960 tick 9553. Real packets, dialogue, plugins, cache and map; what is checked is the
// bytes the client is sent.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodePlayJingle, encodeWidgetSetItem, encodeWidgetSetPosition } = require("../dist/net/protocol/ClientProtocol");

const GERTRUDE = 3500, KITTEN_MODEL = 24965; // the world's Gertrude; kittenobject_dummy
const SCROLL = 153;
const uid = (child) => (SCROLL << 16) | child;
const MODEL = uid(5), FIRST_REWARD = 9;
const [RETURNED, COMPLETE] = [5, 6];
const SCROLL_TICKS = 9; // from the last box to the scroll (3347 to 3356)

before(async () => {
  h.key = "gertrudes_cat";
  await h.setup([[3150, 3410]], { definitions: true });
});
after(h.teardown);

test("the scroll comes 9 ticks after the kitten, with live's kitten model, place, words and jingle", async (t) => {
  const f = h.actor(t, { stage: RETURNED, at: [3149, 3412, 0], done: [] });
  const session = f.player.getSession();
  const packets = [];
  const send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (packet) => { packets.push([f.tick, Buffer.from(packet)]); return send(packet); };
  const sent = (packet) => packets.filter(([, entry]) => entry.equals(packet)).map(([tick]) => tick);
  /** The packets that carry `text` to `component`. */
  const carries = (text, component) => {
    const id = Buffer.alloc(4);
    id.writeUInt32BE(component);
    return packets.filter(([, entry]) => entry.includes(Buffer.from(text)) && entry.includes(id)).length;
  };

  const gertrude = h.spawn(f, GERTRUDE, [3149, 3413, 0]);
  await h.talk(f, gertrude);
  for (let i = 0; i < 20 && h.stage(f) === RETURNED; i++) await h.continueLine(f);
  assert.equal(h.stage(f), COMPLETE);
  assert.notEqual(f.player.getInterfaceId(), SCROLL, "not with the kitten");
  const kitten = f.tick;
  h.ticks(f, SCROLL_TICKS);
  assert.equal(f.player.getInterfaceId(), SCROLL, "the scroll is up");
  const [shown, ...again] = sent(encodeWidgetSetItem(MODEL, KITTEN_MODEL, 400));
  assert.deepEqual([shown - kitten, again], [SCROLL_TICKS, []], "the kitten at zoom 400, once");
  assert.deepEqual(sent(encodeWidgetSetPosition(MODEL, 79, 126)), [shown], "placed at 79,126");
  assert.deepEqual(sent(encodePlayJingle(152, 6325)), [shown], "jingle 152");
  assert.equal(carries("You have completed Gertrude's Cat!", uid(4)), 1);
  ["1 Quest Point", "1,525 Cooking XP", "A Kitten", "A Chocolate Cake", "Some Stew"].forEach((text, index) => {
    assert.equal(carries(text, uid(FIRST_REWARD + index)), 1, `${text} on reward line ${index + 1}`);
  });
});
