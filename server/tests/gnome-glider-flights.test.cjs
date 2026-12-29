"use strict";

const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const errors = [], log = console.error;
before(async () => {
  console.error = (...args) => { errors.push(args.join(" ")); log(...args); };
  h.key = "one_small_favour";
  await h.setup([[3284, 3212], [2549, 2972], [2465, 3500]], { definitions: true });
});
after(() => {
  try { h.teardown(); } finally { console.error = log; }
  assert.deepEqual(errors, []);
});

const widget = (groupId, childId) => ({ type: "widget_action", groupId, childId,
  widgetId: (groupId << 16) | childId, buttonNum: 1, opId: 1, slot: -1 });
const tile = ({ player }) => {
  const l = player.getLocation();
  return [l.getX(), l.getY(), l.getZ()];
};

async function dalbur(t, { stage = 0, quick = false, destination = 0, distance = 1, refused = false } = {}) {
  const f = h.actor(t, { at: [3284, 3212 - distance, 0], done: ["grand_tree"], stage });
  const session = f.player.getSession(), send = session.sendClientPacket.bind(session);
  f.packets = [];
  session.sendClientPacket = packet => {
    f.packets.push([f.tick, packet]);
    return send(packet);
  };
  const pilot = h.spawn(f, 6089, [3284, 3212, 0]);
  pilot.getMovementQueue().setBlockMovement(true);
  f.player.getPacketSender().sendVarbit(9584, destination);
  h.ticks(f, 2);
  await f.connection.dispatch([{ type: "npc_option", index: pilot.getIndex(), clickType: quick ? 4 : 1 }]);
  for (let i = 0; i < 10 && f.player.getInterfaceId() !== 138; i++) h.tick(f);
  assert.equal(f.player.getInterfaceId(), refused ? -1 : 138);
  return f;
}

async function choose(f, child) {
  await f.connection.dispatch([widget(138, child)]);
  f.connection.processTurnPackets();
}

for (const quick of [false, true]) {
  test(`Feldip Hills via ${quick ? "Glider-to" : "138:21"} opens at One Small Favour 200 (script 1288)`, async (t) => {
    for (const stage of [195, 200]) {
      const f = await dalbur(t, { stage, quick, refused: quick && stage === 195, destination: 5 });
      if (!quick) await choose(f, 21);
      h.ticks(f, 5);
      if (stage === 195) assert.deepEqual(tile(f), [3284, 3211, 0]);
      else {
        const [x, y, z] = tile(f);
        assert.ok(Math.abs(x - 2549) <= 1 && Math.abs(y - 2972) <= 1 && z === 0);
        assert.equal(f.player.getAttribute("gnome-gliders:multinpc-dest"), 5);
      }
    }
  });
}

const { encodeVarp, encodeVarbit, encodeWidgetSetHidden, encodeWidgetRunScript, encodeWidgetSetText, encodeWidgetOpenSub } = require("../dist/net/protocol/ClientProtocol");
for (const quick of [false, true]) {
  test(`${quick ? "Quick" : "Map"} flight clears the health overlay and fade message on both fades`, async (t) => {
    const f = await dalbur(t, { quick });
    if (!quick) await choose(f, 4);
    const start = f.tick;
    h.tick(f);
    assert.deepEqual(tile(f), [2465, 3500, 3]);
    h.ticks(f, 3);
    const ticks = expected => f.packets.filter(([, p]) => p.equals(expected)).map(([when]) => when - start);
    assert.deepEqual(ticks(encodeWidgetSetHidden((303 << 16) | 5, true)), [0, 3]);
    assert.deepEqual(ticks(encodeWidgetRunScript(2249, [(303 << 16) | 1])), [0, 3]);
    assert.deepEqual(ticks(encodeWidgetSetText((174 << 16) | 4, "")), [0, 3]);
    for (const [tick, from, to] of [[0, 255, 0], [3, 0, 255]]) {
      assert.deepEqual(ticks(encodeWidgetOpenSub((161 << 16) | 1, 174, 1, {
        postScripts: [{ scriptId: 948, args: [1512708, from, 1512708, to, 20] }],
      })), [tick]);
    }
    assert.equal(f.player.getInterfaceId(), -1);
  });
}

const hidden = encodeWidgetSetHidden((303 << 16) | 5, true);
const opened = encodeWidgetRunScript(2376, [0, 2, 4, 5, 8, 10, 21, 14, 15, 16, 9, 6, 7, 12, 19, 20, 17, 18, 3]
  .map(child => (303 << 16) | child));
const count = (f, packet) => f.packets.filter(([, p]) => p.equals(packet)).length;

for (const quick of [false, true]) {
  const route = quick ? "Quick" : "Map";
  test(route + " sends the recorded health packets at takeoff", async t => {
    const f = await dalbur(t, { quick });
    if (!quick) await choose(f, 4);
    const start = f.tick;
    h.ticks(f, 4);
    for (const packet of [encodeVarp(1683, -1), ...[6099, 6100, 12401].map(id => encodeVarbit(id, 0))]) {
      assert.deepEqual(f.packets.filter(([, p]) => p.equals(packet)).map(([tick]) => tick - start), quick ? [] : [0]);
    }
    assert.equal(count(f, hidden), 2);
  });

  test(route + " preserves a new health bar through the return fade or cancellation", async t => {
    for (const cancel of [false, true]) for (const step of [0, 1, 2]) {
      const f = await dalbur(t, { quick });
      if (!quick) await choose(f, 4);
      h.ticks(f, step);
      assert.equal(count(f, hidden), 1);
      const { player } = f;
      h.PM.emitCustomEvent("boss-hud:show", { player, npcId: 123, current: 88, maximum: 99 });
      if (cancel) player.getPacketSender().mountSubInterface((161 << 16) | 1, 174, 1);
      f.packets.length = 0;
      h.ticks(f, 5);
      assert.equal(count(f, hidden), 0);
      h.PM.emitCustomEvent("boss-hud:reopen", { player });
      h.PM.emitCustomEvent("boss-hud:update", { player, current: 77 });
      assert.equal(count(f, opened), 1);
      assert.equal(count(f, encodeVarbit(6099, 77)), 1);
    }
  });
}
