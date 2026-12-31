// Real logins, World ticks and client frames for the steps, rsprox.net 2528 t934-948.
const cox = require("./helpers/cox-party.cjs");
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const Protocol = require("../dist/net/protocol/ClientProtocol");
const OVERLAY = (161 << 16) | 1;
const leave = { type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 1 };
const sound = Protocol.encodeSound(1956, { loops: 1, delay: 0, volume: 1 });
const black = Protocol.encodeRunClientScript(1512, []);
const fade = Protocol.encodeRunClientScript(948, [0, 0, 0, 255, 50]);
before(() => cox.start());

async function ready(t) {
  const { raid, clients: [client] } = await cox.party(t, 1);
  const { player } = client;
  const [steps] = cox.room(raid, "RAID_START").templateObjects(49999);
  cox.place(client, cox.beside(raid, steps));
  await cox.clickObject(client, steps, "Climb");
  const sender = player.getPacketSender();
  cox.until(() => sender.isChatboxInterface(219));
  const frames = [];
  const session = player.getSession();
  const original = session.sendClientPacket.bind(session);
  let tick = 0;
  session.sendClientPacket = frame => {
    frames.push([tick, Buffer.from(frame)]);
    return original(frame);
  };
  const ticks = packet => frames.filter(([, frame]) => frame.equals(packet)).map(([at]) => at);
  function step() { tick++; cox.ticks(1); }
  return { client, player, sender, ticks, step, frames };
}

test("2528: sound with black, outside one tick later, then the plain fade", async t => {
  const { client, player, sender, ticks, step, frames } = await ready(t);
  await client.connection.dispatch([leave, leave]);
  step();
  assert.deepEqual(ticks(black), [1]);
  assert.deepEqual(ticks(sound), [1]);
  assert.ok(frames.findIndex(([, f]) => f.equals(black)) < frames.findIndex(([, f]) => f.equals(sound)));
  assert.equal(cox.Shared.onMount(player), false);
  step();
  assert.deepEqual(cox.at(client), [1246, 3558, 0]);
  assert.deepEqual([5432, 9540, 12285, 6386, 5424, 5425].map(id => sender.getVarbit(id)), [0, 0, 0, 0, 0, 5]);
  step();
  step();
  assert.equal(sender.getSubInterfaceAt(OVERLAY)?.groupId, 174);
  step();
  assert.deepEqual(ticks(sound), [1]);
  assert.deepEqual(ticks(Protocol.encodeWidgetOpenSub(OVERLAY, 174)), [3]);
  assert.deepEqual(ticks(fade), [3]);
  assert.deepEqual(ticks(Protocol.encodeRunClientScript(2249, [(303 << 16) | 1])), [3]);
  assert.deepEqual(ticks(Protocol.encodeWidgetCloseSub(OVERLAY)), [5]);
  assert.deepEqual(ticks(Protocol.encodeRunClientScript(1513, [])), []);
});

for (const after of [1, 2, 3, 4]) {
  test(`a replacement overlay survives the steps at tick ${after}`, async t => {
    const { client, sender, step, ticks } = await ready(t);
    await client.connection.dispatch([leave]);
    for (let i = 0; i < after; i++) step();
    const other = sender.mountSubInterface(OVERLAY, 174, 1);
    for (let i = after; i < 6; i++) step();
    assert.ok(sender.getSubInterfaceAt(OVERLAY) === other);
    assert.deepEqual(ticks(fade), after < 3 ? [] : [3]);
    assert.deepEqual(cox.at(client), [1246, 3558, 0]);
  });
}

test("a move after landing prevents a stale fade", async t => {
  const { client, player, sender, step, ticks } = await ready(t);
  await client.connection.dispatch([leave]);
  step();
  step();
  player.moveTo(new cox.core.Location(3213, 3424, 0));
  step();
  assert.deepEqual(ticks(fade), []);
  assert.equal(sender.getSubInterfaceAt(OVERLAY)?.groupId, undefined);
  assert.deepEqual(cox.at(client), [3213, 3424, 0]);
});

test("Stay keeps the raid and makes no exit sound", async t => {
  const { client, player, ticks, step } = await ready(t);
  await client.connection.dispatch([{ ...leave, childIndex: 2 }]);
  for (let i = 0; i < 5; i++) step();
  assert.ok(cox.RaidState.raidOf(player));
  for (const frame of [black, sound, fade]) assert.deepEqual(ticks(frame), []);
});

for (const wait of [1, 2, 3, 4]) {
  test(`calling off shutdown at exit tick ${wait} leaves no supplies or black screen`, async t => {
    const { Server } = require("../dist/Server");
    const { client, sender, step } = await ready(t);
    cox.give(client, 4151);
    await client.connection.dispatch([leave]);
    step();
    cox.give(client, 20921);
    for (let i = 1; i < wait; i++) step();
    await new Promise(resolve => Server.shutdown("test", {
      afterPersist() { throw new Error("called off"); }, onCancelled: resolve,
    }));
    assert.equal(Server.shuttingDown, false);
    for (let i = wait; i < 6; i++) step();
    assert.deepEqual(cox.at(client), [1246, 3558, 0]);
    assert.deepEqual([cox.amount(client, 4151), cox.amount(client, 20921)], [1, 0]);
    assert.equal(sender.getSubInterfaceAt(OVERLAY)?.groupId, undefined);
  });
}
