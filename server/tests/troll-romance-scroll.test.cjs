// Run after `yarn build`: node --test tests/troll-romance-scroll.test.cjs
// Troll Romance's completion scroll as live sends it: rsprox.com 0fa27169aa2042b38b4e7adc9fb0ff7b tick 26935,
// 6a2e12566b9e46298af1fce846130f3c tick 4610,
// 8fa6a7185b82467daaa48024ce01b99b tick 2685, b42dff9d4d424090bf7645134461ba64 tick 3094 and
// 78796958eaa94c7f876c99f2734fd7cf tick 6766. Real packets, dialogue, plugins, cache and map; what is
// checked is the bytes the client is sent.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodePlayJingle, encodeWidgetSetItem, encodeWidgetSetPosition } = require("../dist/net/protocol/ClientProtocol");

const UG_TILE = [2827, 10064, 1];
/** questscroll's model component. */
const SCROLL_MODEL = (153 << 16) | 5;
let I;

before(async () => {
  h.key = "troll_romance";
  await h.setup([[2827, 10064]]);
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

test("Ug's last line opens the scroll with the Trollweiss at live's zoom and place", async (t) => {
  const f = h.actor(t, { stage: 40, at: [2827, 10065, 1], done: ["death_plateau", "troll_stronghold"] });
  const session = f.player.getSession();
  const packets = [];
  const send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (packet) => { packets.push(Buffer.from(packet)); return send(packet); };
  const sent = (packet) => packets.filter((entry) => entry.equals(packet)).length;

  const ug = h.spawn(f, h.core.NpcIdentifiers.UG, UG_TILE);
  const lines = await h.converse(f, () => h.talk(f, ug));
  assert.match(lines.at(-1), /^Ug: Whaaat\? Man-thing want to die\?/);
  assert.equal(h.stage(f), 45);
  assert.equal(f.player.getInterfaceId(), 153, "the scroll is up");
  const jingle = encodePlayJingle(152, 6325);
  assert.deepEqual(packets.filter(packet => packet[0] === jingle[0]), [jingle]);
  assert.equal(sent(encodeWidgetSetItem(SCROLL_MODEL, I.TROLLWEISS, 400)), 1, "the Trollweiss at zoom 400");
  assert.equal(sent(encodeWidgetSetPosition(SCROLL_MODEL, 78, 128)), 1, "placed at 78,128");
});
