const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodeWidgetRunScript, encodeWidgetSetHidden, encodeWidgetSetText, encodeWidgetOpenSub,
  encodeVarbit, encodeVarp } = require("../dist/net/protocol/ClientProtocol");
require("./helpers/clean-hook-log.cjs");

before(async () => {
  h.key = "twilights_promise";
  await h.setup([[1696, 3141], [1437, 3171], [3281, 3413]], { definitions: true });
});
after(() => h.teardown());

const FADE = (161 << 16) | 1, MAIN = (161 << 16) | 16;
const widget = (groupId, childId, slot = -1) => ({ type: "widget_action", groupId, childId,
  widgetId: (groupId << 16) | childId, buttonNum: 1, opId: 1, slot });
async function send(f, packet) {
  await f.connection.dispatch([packet]);
  f.connection.processTurnPackets();
}
const pick = f => send(f, widget(874, 12, 1));
const at = f => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const ticksOf = (f, packet) => f.packets.filter(([, bytes]) => bytes.equals(packet)).map(([tick]) => tick - f.start);

async function map(t, logical = false, distance = 1) {
  const f = h.actor(t, { at: [1697, 3141 - distance, 0], items: [995], done: ["children_of_the_sun", "twilights_promise"] });
  const { player } = f;
  h.PM.emitCustomEvent("quetzal:unlock", { player });
  const bird = h.spawn(f, 13355, [1696, 3141, 0]);
  bird.getMovementQueue().setBlockMovement(true);
  h.ticks(f, 2);
  if (logical) player.setPlayerBot(true);
  f.s = player.getPacketSender();
  const session = player.getSession(), post = session.sendClientPacket.bind(session);
  f.packets = [];
  session.sendClientPacket = packet => {
    f.packets.push([f.tick, packet]);
    return post(packet);
  };
  const clickType = bird.getCurrentDefinition(player).getActions().indexOf("Travel") + 1;
  assert.ok(clickType);
  await f.connection.dispatch([{ type: "npc_option", index: bird.getIndex(), clickType }]);
  for (let i = 0; i < 12 && player.getInterfaceId() !== 874; i++) h.tick(f);
  assert.equal(player.getInterfaceId(), 874);
  h.tick(f);
  assert.equal(f.s.getVarbit(12393), 1);
  f.start = f.tick;
  return f;
}

const blank = encodeWidgetSetText((174 << 16) | 4, "");
const hide = encodeWidgetSetHidden((303 << 16) | 5, true);
const clear = encodeWidgetRunScript(2249, [(303 << 16) | 1]);

test("Renu sends the recorded message, fade and health display packets in order", async t => {
  const f = await map(t);
  await pick(f);
  h.ticks(f, 7);
  assert.deepEqual(at(f), [1437, 3171]);
  for (const packet of [blank, hide, clear]) assert.deepEqual(ticksOf(f, packet), [0, 5]);
  for (const packet of [encodeVarp(1683, -1), ...[6099, 6100, 12401].map(id => encodeVarbit(id, 0))]) {
    assert.deepEqual(ticksOf(f, packet), [0]);
  }
  for (const [tick, from, to] of [[0, 255, 0], [5, 0, 255]]) {
    const fade = encodeWidgetOpenSub(FADE, 174, 1, { postScripts: [{ scriptId: 948, args: [0, from, 0, to, 50] }] });
    const order = [blank, fade, hide, clear].map(packet => f.packets.findIndex(([when, bytes]) => when === tick + f.start && bytes.equals(packet)));
    assert.ok(order[0] >= 0 && order.slice(1).every((index, i) => index > order[i]));
  }
  assert.equal(f.s.getSubInterfaceAt(FADE) == null, true);
});

test("prior and replacement fades and boss bars keep their owners", async t => {
  for (const step of [-1, 0, 3, 5]) for (const bar of [false, true]) {
    const f = await map(t);
    const { player, s } = f;
    if (step >= 0) { await pick(f); h.ticks(f, step); }
    let mount;
    if (bar) h.PM.emitCustomEvent("boss-hud:show", { player, npcId: 123, current: 88, maximum: 99 });
    else mount = s.mountSubInterface(FADE, 174, 1);
    f.packets.length = 0;
    if (step < 0) await pick(f);
    h.ticks(f, 8);
    if (bar) {
      assert.deepEqual(ticksOf(f, hide), []);
      assert.deepEqual(ticksOf(f, clear), []);
      h.PM.emitCustomEvent("boss-hud:update", { player, current: 77 });
      assert.equal(s.getVarbit(6099), 77);
    } else {
      assert.equal(s.getSubInterfaceAt(FADE), mount);
      assert.deepEqual(ticksOf(f, blank), []);
    }
  }
});
