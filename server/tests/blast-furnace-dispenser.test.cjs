// Run after yarn build. Real map, plugins, object clicks, skillmulti packets and replies.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
require("./helpers/clean-hook-log.cjs");

const IRON = 2351, STEEL = 2353;
const dispenser = { type: "object_option", id: 9092, x: 1940, y: 4963, clickType: 1 };
before(() => h.setup([[1940, 4963], [3222, 3218]], { definitions: true }));
after(h.teardown);

function smith(t, iron, steel, at = [1939, 4963, 0]) {
  const bars = { [IRON]: iron, [STEEL]: steel };
  const f = h.actor(t, { at, attributes: { "blast-furnace": { coffer: 20000, bars } } });
  h.ticks(f, 2);
  const session = f.player.getSession(), send = session.sendClientPacket.bind(session);
  f.menus = [];
  session.sendClientPacket = (packet, ...rest) => {
    // WIDGET_RUN_SCRIPT: opcode, two-byte length, script id and typed arguments.
    if (packet[0] === 110 && packet.readInt32BE(3) === 2046) {
      const args = [];
      for (let i = 0, offset = 8; i < packet[7]; i++) {
        if (packet[offset++] === 1) {
          args.push(packet.readInt32BE(offset));
          offset += 4;
        } else {
          const end = packet.indexOf(0, offset);
          args.push(packet.toString("latin1", offset, end));
          offset = end + 1;
        }
      }
      args[1] = args[1].replace(/\|+$/, "");
      f.menus.push(args);
    }
    return send(packet, ...rest);
  };
  return f;
}

async function open(f) {
  await h.dispatch(f, dispenser);
  for (let i = 0; i < 12 && !f.menus.length; i++) h.tick(f);
  assert.equal(f.menus.length, 1);
}

const choose = (f, slot, amount) => h.dispatch(f, {
  type: "dialogue_continue", widgetId: (270 << 16) | (15 + slot), childIndex: amount,
});
const counts = (f) => [IRON, STEEL].map((id) => f.player.getInventory().getAmount(id));

// Rev 241 aaf0f478 t168-170 and rev 242 e5f91789 t170-172, t1291-1293.
test("iron precedes steel even when the first quantity is larger than the iron stack", async (t) => {
  const f = smith(t, 1, 27);
  await open(f);
  assert.deepEqual(f.menus[0], [17, "What would you like to take?|Iron bar|Steel bar", 27,
    IRON, STEEL, ...Array(16).fill(-1), 27]);
  await choose(f, 0, 27);
  assert.deepEqual(counts(f), [1, 0]);
  assert.equal(f.player.getPacketSender().getVarbit(943), 27);
  assert.equal(h.shown(f)?.text, "You take one iron bar from the dispenser.");
  await h.continueLine(f);
  f.menus.length = 0;
  await open(f);
  assert.deepEqual(f.menus[0].slice(0, 4), [17, "How many would you like to take?|Steel bar", 27, STEEL]);
  await choose(f, 0, 27);
  assert.deepEqual(counts(f), [1, 27]);
});

test("the second button takes steel and leaves the other smith's bars alone", async (t) => {
  const f = smith(t, 23, 5, [1937, 4963, 0]), other = smith(t, 1, 27);
  await open(f);
  await open(other);
  await choose(f, 1, 23);
  assert.deepEqual(counts(f), [0, 5]);
  assert.equal(f.player.getPacketSender().getVarbit(942), 23);
  assert.deepEqual(counts(other), [0, 0]);
  await choose(other, 0, 27);
  assert.deepEqual(counts(other), [1, 0]);
});
