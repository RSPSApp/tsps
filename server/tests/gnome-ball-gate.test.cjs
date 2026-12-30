const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, each, at, send } = require("./helpers/tears-of-guthix-interrupts.cjs");
const Obstacle = require("../plugins/skills/agility/ObstacleRunner.Agility");

before(() => h.setup([[2383, 3488], [3222, 3218]], { definitions: true }));
after(h.teardown);

const hud = (161 << 16) | 8;
const busy = 12393;
const Pitch = require("../plugins/minigames/gnomeball/Pitch.GnomeBall");
const { encodeWidgetOpenSub, encodeWidgetCloseSub, encodeSound, encodeVarbit } = require("../dist/net/protocol/ClientProtocol");
const sound = id => encodeSound(id, { loops: 1, delay: 0 });
const click = f => h.dispatch(f, { type: "object_option", id: 2394, x: 2383, y: 3488, clickType: 1 });

function outside(t) {
  const f = h.actor(t, { at: [2382, 3488, 0] });
  f.sender = f.player.getPacketSender();
  h.ticks(f, 2);
  f.frames = [];
  f.player.getSession().addFrameTap(frame => f.frames.push(frame));
  return f;
}

async function start(f) {
  await click(f);
  for (let i = 0; i < 3 && !f.player.getMovementQueue().isMovementBlocked(); i++) h.tick(f);
  assert.ok(f.player.getMovementQueue().isMovementBlocked());
}

test("the gate replaces both wall tiles for two ticks and gives the entrant the score overlay", async t => {
  const f = outside(t);
  const panels = [];
  for (const name of ["sendObject", "sendObjectRemoval"]) {
    const original = f.sender[name].bind(f.sender);
    f.sender[name] = object => {
      if ([2382, 2383].includes(object.getLocation().getX())) panels.push([f.tick, name, object.getId(), object.getLocation().getX(), object.getFace()]);
      return original(object);
    };
  }
  f.player.getEquipment().setItem(3, new h.core.Item(11998, 1));
  await start(f);
  h.tick(f);
  const opened = f.tick;
  assert.deepEqual(at(f), [2383, 3488]);
  assert.equal(f.sender.getVarbit(busy), 0);
  assert.equal(f.sender.getSubInterfaceAt(hud)?.groupId, 139);
  assert.equal(f.player.getInventory().getAmount(11998), 1);
  h.ticks(f, 2);
  assert.deepEqual(panels, [[opened, "sendObject", 38848, 2383, 0], [opened, "sendObject", 2395, 2382, 1],
    [opened + 2, "sendObject", 2394, 2383, 0], [opened + 2, "sendObjectRemoval", 2395, 2382, 1]]);
  for (const sound of [2247, 62]) assert.ok(f.calls.some(c => c.name === "sendSoundEffect" && c.args[0] === sound && c.tick === opened));
  await start(f);
  h.ticks(f, 3);
  assert.deepEqual(at(f), [2382, 3488]);
  assert.equal(f.sender.getSubInterfaceAt(hud), undefined);
});

test("one space cannot take two pieces of gear", async t => {
  const f = outside(t);
  for (let i = 0; i < 27; i++) f.player.getInventory().adds(1277, 1);
  const gear = f.player.getEquipment();
  gear.setItem(3, new h.core.Item(1277, 1));
  gear.setItem(5, new h.core.Item(1171, 1));
  await click(f);
  h.ticks(f, 5);
  assert.deepEqual(at(f), [2382, 3488]);
  assert.equal(gear.getSlot(3), 1277);
  assert.equal(gear.getSlot(5), 1171);
  assert.equal(f.player.getInventory().getFreeSlots(), 1);
});

for (const before of [true, false]) test("preserve an overlay mounted " + (before ? "before" : "after") + " entry", async t => {
  const f = outside(t);
  let mount;
  if (before) mount = f.sender.mountSubInterface(hud, 174, 1);
  await click(f);
  h.ticks(f, 4);
  assert.deepEqual(at(f), [2383, 3488]);
  if (!before) mount = f.sender.mountSubInterface(hud, 139, 1);
  await click(f);
  h.ticks(f, 4);
  assert.deepEqual(at(f), [2382, 3488]);
  assert.equal(f.sender.getSubInterfaceAt(hud), mount);
});

test("every teleport cancels a pending crossing", async () => {
  for (const [name, type] of Object.entries(h.core.TeleportType)) await each(async t => {
    const f = outside(t);
    await start(f);
    h.core.TeleportHandler.teleport(f.player, new h.core.Location(3222, 3218, 0), type, false);
    h.ticks(f, 16);
    assert.deepEqual(at(f), [3222, 3218], name);
    assert.equal(f.sender.getVarbit(busy), 0, name);
  });
});

test("a new movement hold or busy writer owns the crossing, and a called-off stop allows retry", async () => {
  for (const mode of ["movement", "busy", "stop"]) await each(async t => {
    const f = outside(t);
    await start(f);
    if (mode === "stop") h.PM.emitServerShutdown({});
    else if (mode === "busy") f.sender.sendVarbit(busy, 1);
    else Obstacle.run(f, [{ wait: 4 }]);
    h.tick(f);
    assert.deepEqual(at(f), [2382, 3488]);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), mode === "movement");
    h.ticks(f, 6);
    assert.equal(f.sender.getVarbit(busy), Number(mode === "busy"));
    if (mode === "stop") {
      await start(f);
      h.ticks(f, 3);
      assert.deepEqual(at(f), [2383, 3488]);
    }
  });
});

test("the crossing holds movement without writing BUSY", async t => {
  const f = outside(t);
  await start(f);
  h.tick(f);
  assert.deepEqual(at(f), [2383, 3488]);
  assert.ok(!f.frames.some(frame => frame.equals(encodeVarbit(busy, 1))));
});

for (const [weapon, id] of [[11998, 2247], [3053, 2247], [1277, 2248]]) {
  test("gear sound before HUD and gate sound for " + weapon, async t => {
    const f = outside(t);
    f.player.getEquipment().setItem(3, new h.core.Item(weapon, 1));
    await click(f);
    h.ticks(f, 4);
    const expected = [sound(id), encodeWidgetOpenSub(hud, 139), sound(62)];
    assert.deepEqual(f.frames.filter(frame => expected.some(packet => packet.equals(frame))), expected);
  });
}

test("exit clears a goal before closing the HUD and sounding the gate", async t => {
  const f = outside(t);
  await click(f);
  h.ticks(f, 4);
  assert.ok(Pitch.beginGame(f.player));
  Pitch.scoreGoal(f.player, Pitch._test.sessions.get(f.player));
  assert.equal(f.sender.getVarp(143), 1);
  f.frames.length = 0;
  await click(f);
  h.ticks(f, 4);
  assert.equal(f.sender.getVarbit(8387), 0);
  assert.equal(f.sender.getVarp(143), 0);
  const expected = [encodeVarbit(8387, 0), encodeWidgetCloseSub(hud), sound(62)];
  assert.deepEqual(f.frames.filter(frame => expected.some(packet => packet.equals(frame))), expected);
});

for (const delay of [0, 1]) test("repeat exit at +" + delay + " leaves the player outside until a fresh click", async t => {
  const f = outside(t);
  await click(f);
  h.ticks(f, 4);
  f.frames.length = 0;
  await start(f);
  h.ticks(f, 1 + delay);
  assert.deepEqual(at(f), [2382, 3488]);
  await send(f, { type: "object_option", id: 2394, x: 2383, y: 3488, clickType: 1 });
  h.ticks(f, 4);
  assert.deepEqual(at(f), [2382, 3488]);
  assert.equal(f.frames.filter(frame => frame.equals(sound(62))).length, 1);
  await click(f);
  h.ticks(f, 4);
  assert.deepEqual(at(f), [2383, 3488]);
});

for (const mode of ["merge", "overflow", "metadata", "veto"]) test("both hands preflight " + mode, async t => {
  const f = outside(t);
  const gear = f.player.getEquipment(), pack = f.player.getInventory();
  const amount = mode === "overflow" ? 2147483646 : 20;
  pack.adds(806, amount);
  if (mode === "merge" || mode === "metadata") for (let i = 0; i < 26; i++) pack.adds(1277, 1);
  const darts = new h.core.Item(806, 10);
  if (mode === "metadata") {
    darts.setMetaValue("test", true);
    pack.setItem(1, darts.clone());
  }
  gear.setItem(3, darts);
  gear.setItem(5, new h.core.Item(1171, 1));
  if (mode === "veto") t.mock.method(h.PM, "emitCanUnequip", (_, slot) => slot !== 5);
  await click(f);
  h.ticks(f, 4);
  const moved = mode === "merge" || mode === "metadata";
  assert.deepEqual(at(f), [moved ? 2383 : 2382, 3488]);
  assert.equal(gear.getSlot(3), moved ? -1 : 806);
  assert.equal(gear.getSlot(5), moved ? -1 : 1171);
  if (mode === "metadata") {
    assert.equal(pack.getItems()[0].getAmount(), amount);
    assert.equal(pack.getItems()[1].getAmount(), 20);
    assert.equal(pack.getItems()[1].getMetaValue("test"), true);
  } else assert.equal(pack.getAmount(806), amount + (moved ? 10 : 0));
  assert.equal(pack.getAmount(1171), Number(moved));
});
