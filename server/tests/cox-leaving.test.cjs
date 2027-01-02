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

// The party dissolving as its leader leaves the chat-channel: rsprox.net 820 t2306-2320 and a later solo capture.
const CONTINUE = (229 << 16) | 4;
const quit = { type: "friends_chat_action", action: { action: "leave" } };

async function inRaid(t, size = 1) {
  const made = await cox.party(t, size);
  const [client] = made.clients;
  const { player } = client;
  const sender = player.getPacketSender();
  const frames = [];
  const session = player.getSession();
  const original = session.sendClientPacket.bind(session);
  let tick = 0;
  session.sendClientPacket = frame => { frames.push([tick, Buffer.from(frame)]); return original(frame); };
  const ticks = packet => frames.filter(([, frame]) => frame.equals(packet)).map(([at]) => at);
  return { ...made, client, player, sender, ticks, step() { tick++; cox.ticks(1); } };
}

test("the leader leaves the chat-channel: a held box with black, outside a tick later, then the box and fade until it is read", async t => {
  const { raid, client, player, sender, ticks, step } = await inRaid(t);
  const { PrayerHandler } = cox.core;
  player.setPrayerActive(PrayerHandler.PROTECT_FROM_MELEE, true);
  assert.equal(PrayerHandler.isActivated(player, PrayerHandler.PROTECT_FROM_MELEE), true);
  const praying = () => PrayerHandler.isActivated(player, PrayerHandler.PROTECT_FROM_MELEE);
  const outside = () => cox.at(client).join() === "1246,3558,0";
  await client.connection.dispatch([quit]);
  step();
  assert.equal(raid.destroyed, true);
  assert.equal(sender.isChatboxPauseOff(CONTINUE), true, "the box has no continue yet");
  assert.deepEqual([5423, 9540, 12285, 6386, 5424, 5425].map(id => sender.getVarbit(id)), [0, 0, 0, 0, 0, 5]);
  assert.deepEqual([ticks(black), outside(), praying()], [[1], false, true]);
  const text = Protocol.encodeWidgetSetText((229 << 16) | 3, "The raiding party has dissolved.");
  assert.deepEqual(ticks(text), [1]);
  step();
  assert.deepEqual([outside(), praying(), ticks(fade)], [true, false, []]);
  step();
  assert.deepEqual(ticks(fade), [3]);
  assert.ok(sender.isChatboxInterface(229));
  assert.equal(sender.isChatboxPauseOff(CONTINUE), false, "continue comes with the fade");
  for (let i = 0; i < 8; i++) step();
  assert.equal(sender.getSubInterfaceAt(OVERLAY)?.groupId, 174, "stays until the box is read");
  assert.ok(sender.isChatboxInterface(229));
  await client.connection.dispatch([{ type: "dialogue_continue", widgetId: CONTINUE, childIndex: -1 }]);
  step();
  assert.equal(sender.isChatboxInterface(229), false);
  assert.equal(sender.getSubInterfaceAt(OVERLAY)?.groupId, undefined);
  assert.deepEqual(ticks(sound), []);
});

for (const [what, cut] of [
  ["a move", ({ player }) => player.moveTo(new cox.core.Location(3213, 3424, 0))],
  ["another overlay", ({ sender }) => sender.mountSubInterface(OVERLAY, 174, 1)],
]) {
  test(`${what} during the dissolving leaves no box without a continue`, async t => {
    const made = await inRaid(t);
    await made.client.connection.dispatch([quit]);
    made.step();
    made.step();
    assert.equal(made.sender.isChatboxPauseOff(CONTINUE), true);
    cut(made);
    for (let i = 0; i < 3; i++) made.step();
    assert.equal(made.sender.isChatboxPauseOff(CONTINUE), false);
  });
}

test("walking on closes the box and the fade with it", async t => {
  const { client, sender, step } = await inRaid(t);
  await client.connection.dispatch([quit]);
  for (let i = 0; i < 5; i++) step();
  assert.equal(sender.getSubInterfaceAt(OVERLAY)?.groupId, 174);
  sender.sendInterfaceRemoval();
  step();
  assert.equal(sender.getSubInterfaceAt(OVERLAY)?.groupId, undefined);
});

test("a raider who doesn't lead leaves the chat-channel with no such box, and the raid goes on", async t => {
  const { raid, clients: [, second] } = await inRaid(t, 2);
  await second.connection.dispatch([quit]);
  cox.ticks(4);
  assert.deepEqual([raid.destroyed, raid.players.size, cox.at(second)], [false, 1, [1246, 3558, 0]]);
  assert.equal(second.player.getPacketSender().isChatboxInterface(229), false);
});

test("a leader who leaves the chat-channel with someone to take the lead ends nobody's raid", async t => {
  const { raid, party, clients: [leader, second] } = await inRaid(t, 2);
  const everyoneKicks = { kickRank: 0, rankOf: () => 7 };
  party.channel = player => (player === second.player ? everyoneKicks : null);
  await leader.connection.dispatch([quit]);
  cox.ticks(4);
  assert.deepEqual([raid.destroyed, party.isLeader(second.player), cox.at(leader)], [false, true, [1246, 3558, 0]]);
  assert.equal(leader.player.getPacketSender().isChatboxInterface(229), false);
});
