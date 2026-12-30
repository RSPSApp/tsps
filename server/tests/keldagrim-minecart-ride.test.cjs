const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const protocol = require("../dist/net/protocol/ClientProtocol");
const ride = require("../plugins/world/keldagrimminecarts/Ride.KeldagrimMinecarts");
const runner = require("../plugins/skills/agility/ObstacleRunner.Agility");
const FADE = (161 << 16) | 1, BUSY = 12393, MAP = 6719;
const trapdoor = { type: "object_option", id: 16168, x: 3140, y: 3504, clickType: 2 };
const start = [3141, 3504, 0];
const away = () => new h.core.Location(3222, 3218, 0);
const overlay = p => p.getPacketSender().getSubInterfaceAt(FADE);

before(async () => {
  h.key = "giant_dwarf";
  h.tick = h.worldTick;
  await h.setup([[3141, 3504], [2919, 10164], [2995, 9835], [2876, 9869]], { definitions: true });
});
after(() => h.teardown());

function passenger(t, at = start) {
  const f = h.actor(t, { at, stage: h.quest().completionValue, done: ["fishing_contest"] });
  f.player.getInventory().adds(995, 500);
  h.ticks(f, 3);
  f.player.getPacketSender().sendInterfaceRemoval();
  const session = f.player.getSession(), send = session.sendClientPacket;
  f.frames = [];
  t.mock.method(session, "sendClientPacket", function(frame) {
    f.frames.push(Buffer.from(frame));
    return send.call(this, frame);
  });
  return f;
}

async function board(f, packet = trapdoor) {
  await f.connection.dispatch([packet]);
  f.connection.processTurnPackets();
  for (let i = 0; i < 8 && !ride.riding(f.player); i++) h.tick(f);
  assert.ok(ride.riding(f.player));
}

const sound = (id, delay = 0) => protocol.encodeSound(id, { loops: 1, delay });
const roll = sound(1602, 30), turn = sound(1113), move = sound(1112);
const fade = out => [
  protocol.encodeWidgetSetText((174 << 16) | 4, ""),
  protocol.encodeWidgetOpenSub(FADE, 174, 1, { postScripts: [{ scriptId: 948, args: out ? [0, 255, 0, 0, 50] : [0, 0, 0, 255, 50] }] }),
  protocol.encodeWidgetSetHidden((303 << 16) | 5, true),
  protocol.encodeWidgetRunScript(2249, [(303 << 16) | 1]),
];
const busy = n => protocol.encodeVarbit(BUSY, n), map = n => protocol.encodeVarbit(MAP, n);
const close = protocol.encodeWidgetCloseSub(FADE);
const relevant = [roll, turn, move, ...fade(true), ...fade(false), busy(1), busy(0), map(2), map(0), close];

function packets(f, expected, last) {
  for (let tick = 0; tick <= last; tick++) {
    if (tick) h.tick(f);
    assert.deepEqual(f.frames.filter(frame => relevant.some(packet => packet.equals(frame))), expected[tick] ?? [], "tick +" + tick);
    f.frames.length = 0;
  }
}

test("arrival plays both bends, restores the screen and stays busy through dismount", async t => {
  const f = passenger(t);
  await board(f);
  packets(f, { 0: [busy(1), ...fade(true)], 5: [roll, ...fade(false), turn], 6: [turn, turn], 7: [turn], 22: [busy(0), close] }, 23);
  assert.ok(f.player.getLocation().equals(new h.core.Location(2909, 10174, 0)));
});

test("Grand Exchange departure sounds follow the two turns and fade", async t => {
  const f = passenger(t, [2923, 10172, 0]);
  await board(f, { type: "object_option", id: 7028, x: 2923, y: 10171, clickType: 1 });
  packets(f, { 0: [busy(1)], 1: [roll], 8: [turn], 9: [turn], 10: [turn], 11: [turn],
    13: [move, ...fade(true)], 19: fade(false), 22: [busy(0), close] }, 23);
  assert.ok(f.player.getLocation().equals(new h.core.Location(...start)));
});

for (const replacement of [false, true]) test("closed tunnel minimap, later writer=" + replacement, async t => {
  const f = passenger(t, [2919, 10165, 0]), p = f.player, out = p.getPacketSender();
  p.setAttribute("quest.forgettable_tale.boarding", true);
  h.quest("forgettable_tale").setStage(p, 10);
  await board(f, { type: "object_option", id: 7028, x: 2919, y: 10164, clickType: 1 });
  packets(f, { 0: [busy(1)], 1: [roll], 4: [turn], 6: [turn], 8: fade(true), 15: [map(2)] }, 15);
  if (replacement) out.sendVarbit(MAP, 2);
  f.frames.length = 0;
  h.ticks(f, 12);
  assert.equal(out.getVarbit(MAP), replacement ? 2 : 0);
  assert.equal(f.frames.filter(frame => frame.equals(map(0))).length, Number(!replacement));
  h.ticks(f, 3);
  assert.equal(out.getVarbit(MAP), replacement ? 2 : 0);
});

for (const kind of ["ANCIENT", "LUNAR", "ARCEUUS", "LEVER", "LADDER_UP", "PURO_PURO"]) {
  test("a Keldagrim glide yields to " + kind + " and the next movement-only obstacle", async t => {
    const f = passenger(t), p = f.player, out = p.getPacketSender();
    await board(f);
    h.ticks(f, 7);
    assert.ok(p.getForceMovement());
    h.core.TeleportHandler.teleport(p, away(), h.core.TeleportType[kind], false,
      () => runner.run({ player: p }, [{ wait: 12 }], { busyVarbit: false }));
    h.tick(f);
    assert.equal(ride.riding(p), false);
    assert.equal(overlay(p), undefined);
    for (let tick = 0; tick < 12 && !runner.isBusy(p); tick++) h.tick(f);
    assert.ok(runner.isBusy(p));
    assert.ok(p.getMovementQueue().isMovementBlocked());
    assert.equal(out.getVarbit(BUSY), 1);
    h.ticks(f, 18);
    assert.ok(p.getLocation().equals(away()));
    assert.equal(p.getMovementQueue().isMovementBlocked(), false);
    assert.equal(out.getVarbit(BUSY), 0);
  });
}

test("a later fade, busy write and movement hold survive cart cleanup", async t => {
  const f = passenger(t), p = f.player, out = p.getPacketSender(), queue = p.getMovementQueue();
  await board(f);
  h.ticks(f, 2);
  const replacement = out.mountSubInterface(FADE, 174, 1);
  out.sendVarbit(BUSY, 1);
  queue.setBlockMovement(true);
  h.ticks(f, 24);
  assert.equal(overlay(p), replacement);
  assert.ok(queue.isMovementBlocked());
  assert.equal(out.getVarbit(BUSY), 1);
  assert.equal(ride.riding(p), false);
});

test("a paid rider lands before the owned fade closes on World removal", async t => {
  const f = passenger(t, [2923, 10176, 0]), p = f.player, out = p.getPacketSender();
  p.getInventory().adds(5020, 1);
  await board(f, { type: "object_option", id: 7028, x: 2923, y: 10175, clickType: 1 });
  h.ticks(f, 12);
  const mount = overlay(p), closed = [], closeMount = out.closeSubInterfaceMount;
  assert.equal(mount?.groupId, 174);
  t.mock.method(out, "closeSubInterfaceMount", function(layer) {
    if (layer === mount) closed.push(p.getLocation().clone());
    return closeMount.call(this, layer);
  });
  const logout = p.onLogout, registered = [];
  t.mock.method(p, "onLogout", function() {
    registered.push(this.isRegistered());
    return logout.call(this);
  });
  p.requestLogout();
  h.core.World.process();
  assert.deepEqual(registered, [false]);
  assert.ok(p.getLocation().equals(new h.core.Location(2995, 9835, 0)));
  assert.equal(closed.length, 1);
  assert.ok(closed[0].equals(p.getLocation()));
  assert.equal(p.getInventory().getAmount(5020), 0);
  assert.equal(ride.riding(p), false);
});

test("White Wolf departure turns at +9 and +10 and fades once at +16", async t => {
  const f = passenger(t, [2919, 10170, 0]);
  f.player.getInventory().adds(5022, 1);
  await board(f, { type: "object_option", id: 7028, x: 2919, y: 10169, clickType: 1 });
  packets(f, { 0: [busy(1)], 1: [roll], 9: [turn], 10: [turn], 16: [move, ...fade(true)],
    25: fade(false), 28: [busy(0), close] }, 28);
});

test("White Wolf return rolls at +5 and dismounts at +22", async t => {
  const f = passenger(t, [2876, 9869, 0]);
  f.player.getInventory().adds(5023, 1);
  await board(f, { type: "object_option", id: 7030, x: 2875, y: 9868, clickType: 1 });
  packets(f, { 0: [busy(1), ...fade(true)], 5: [roll, ...fade(false), turn], 6: [turn, turn],
    7: [turn], 22: [busy(0), close] }, 22);
});

test("a departing rider keeps the ticket through the walk-to turn", async t => {
  const f = passenger(t, [2923, 10176, 0]), p = f.player;
  p.getInventory().adds(5020, 1);
  await f.connection.dispatch([{ type: "object_option", id: 7028, x: 2923, y: 10175, clickType: 1 }]);
  f.connection.processTurnPackets();
  p.requestLogout();
  assert.ok(p.isLeavingWorld());
  h.tick(f);
  assert.equal(p.getInventory().getAmount(5020), 1);
  assert.equal(ride.riding(p), false);
});
