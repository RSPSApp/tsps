// Run after `yarn build`: node --test tests/cox-leader-logout.test.cjs
// Chambers of Xeric: the party's leader logs out. A logout takes a raider out only "until the raid party has all left"
// (Wiki), so it ends nobody else's raid:
// - With someone inside who can kick from the channel, the lead passes on.
// - Without, the raid goes on, and the leader is still its leader when they come back.
// - A leader who really leaves with no one to pass the lead to still ends it, and so does the last raider's going.
// A logout reaches the party twice, as they leave the raid's map and as they leave the chat-channel.
const cox = require("./helpers/cox-party.cjs");
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { World } = require("../dist/game/World");

const STEPS = 49999;
const OPTIONS = 219;
const DESTROYED = "As there is no one else eligible to kick players from this channel, the raid has been destroyed.";
const NOT_FOUND = "Your party could not be re-found.";
const [RAIDER, KICKER, GENERAL, OWNER] = [0, 5, 6, 7];

/** Every line a player is sent, from the very start of their login: the player -> their lines. */
const lines = new WeakMap();
before(async () => {
  await cox.start();
  const { prototype } = require("../dist/net/packet/PacketSender").PacketSender;
  for (const [method, position] of [["sendMessage", 0], ["sendTypedMessage", 1]]) {
    const send = prototype[method];
    prototype[method] = function (...args) {
      if (!lines.has(this.player)) lines.set(this.player, []);
      lines.get(this.player).push(String(args[position]));
      return send.apply(this, args);
    };
  }
});

// Assertions compare names and booleans: printing a player or a raid that differs takes gigabytes.
const names = (raid) => [...raid.players].map((player) => player.getUsername()).sort();
const nameOf = (...clients) => clients.map(({ name }) => name).sort();
const inside = (raid, client) => raid.players.has(client.player) && raid.map.contains(client.player.getLocation());
const heard = ({ player }, text) => (lines.get(player) ?? []).some((line) => line.includes(text));
const varbit = ({ player }, id) => player.getPacketSender().getVarbit(id);
const isParty = (party) => cox.Parties.all().includes(party);
/** The first answer of the question on screen. */
const firstOption = async (client) => {
  await client.connection.dispatch([{ type: "dialogue_continue", widgetId: (OPTIONS << 16) | 1, childIndex: 1 }]);
  cox.ticks(2);
};
const leaveChannel = (client) => client.connection.dispatch([{ type: "friends_chat_action", action: { action: "leave" } }]);

/** Who may kick from the party's channel: these raiders, for as long as they are in it. */
function kickers(party, ...clients) {
  const able = new Set(nameOf(...clients));
  cox.Shared.api().emitCustomEvent("friends-chat:system-channel", {
    key: party.channelKey,
    channel: { ownerName: party.channelKey, channelName: "Raid", kickRank: KICKER, rankOf: (player) => (able.has(player.getUsername()) ? KICKER : RAIDER) },
  });
}

/** Out by the first room's steps, with the question it asks. */
async function climbOut(raid, client) {
  const [steps] = cox.room(raid, "RAID_START").templateObjects(STEPS);
  cox.place(client, cox.beside(raid, steps));
  await cox.clickObject(client, steps, "Climb");
  cox.until(() => client.player.getPacketSender().isChatboxInterface(OPTIONS));
  await firstOption(client);
  cox.until(() => !raid.players.has(client.player));
  cox.ticks(6);
}

/** The entrance on the mountain, and a tile beside it. */
function entrance() {
  const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
  const at = new cox.core.Location(1232, 3573, 0);
  const object = MapObjects.getObjectsAt(at, null).find((object) => object.getId() === cox.Shared.OBJECT.ENTRANCE);
  return { object, beside: cox.beside({ map: null }, object) };
}

/** Up to the entrance if they aren't there yet, and in on the next tick. */
async function clickEntrance(...clients) {
  const { object, beside } = entrance();
  for (const client of clients) {
    client.player.setAttribute(cox.Shared.ATTR.WARNED, true);
    if (!client.player.getLocation().equals(beside)) cox.place(client, beside);
  }
  for (const client of clients) await cox.clickObject(client, object, "Enter");
}

/** Someone else in the party's channel, on the mountain. */
async function anotherMember(party) {
  const client = cox.login(`late${party.channelKey.slice(5)}`);
  await new Promise(setImmediate); // a new account's character designer opens after the login
  cox.Shared.api().emitCustomEvent("account:skip-onboarding", { player: client.player });
  client.player.moveTo(cox.Shared.loc(cox.Shared.OUTSIDE));
  cox.Shared.api().emitCustomEvent("friends-chat:join", { player: client.player, owner: party.channelKey });
  cox.ticks(1);
  return client;
}

/** A leader and Generals at the entrance, with no raid yet. A General may go in before the leader. */
async function partyOutside(t, size) {
  const { raid, party, clients } = await cox.party(t, size, { begin: false });
  cox.Shared.api().emitCustomEvent("friends-chat:system-channel", {
    key: party.channelKey, channel: { ownerName: party.channelKey, channelName: "Raid", kickRank: OWNER, rankOf: () => GENERAL },
  });
  raid.destroy("empty");
  cox.ticks(6);
  for (const client of clients) cox.place(client, entrance().beside);
  return { party, clients };
}

const beginRaid = async (client) => {
  await cox.press(client, cox.Shared.INTERFACE.PARTY_TAB, 14);
  await firstOption(client);
};

/** Not in yet, as a leader is whose General went first. */
function putOutside(raid, { player }) {
  raid.players.delete(player);
  player.setAttribute(cox.RaidState.ATTR_RAID, null);
  player.setAttribute(cox.Shared.ATTR.INSIDE, null);
  player.moveTo(cox.Shared.loc(cox.Shared.OUTSIDE));
  cox.ticks(2);
}

/** Nothing of the raid is left: not the raid, its map, its party or a place kept in it. */
function assertGone(raid, party) {
  cox.ticks(6);
  assert.equal(raid.destroyed, true, "the raid is over");
  assert.equal(cox.RaidState.all().includes(raid), false, "the raid is let go");
  assert.equal(raid.map.isDestroyed(), true, "and its map");
  assert.equal([...cox.RaidState._test.rejoining.values()].includes(raid), false, "nobody is waited for");
  assert.equal(party.raid === null, true, "the party has no raid");
}

test("the leader logs out and nobody can kick: the others play on, and the leader comes back as the leader", async (t) => {
  const { raid, party, clients: [leader, second, third] } = await cox.party(t, 3);
  const at = [second, third].map(cox.at);
  await cox.logout(leader);
  cox.ticks(10);
  assert.equal(raid.destroyed, false);
  assert.deepEqual(names(raid), nameOf(second, third));
  assert.deepEqual([second, third].map(cox.at), at, "where they were");
  assert.equal([second, third].some((client) => heard(client, DESTROYED)), false);
  assert.equal(isParty(party), true);

  const back = cox.comeBack(leader);
  assert.equal(inside(raid, back), true);
  assert.equal(party.isLeader(back.player), true);
  assert.equal(varbit(back, cox.Shared.VARBIT.TAB_LEADER), 1, "the party tab says so");
  assert.equal(varbit(back, cox.Shared.VARBIT.TAB_PLAYERS), 3);
});

test("the raid is finished without its leader, who has their loot and count on their return", async (t) => {
  const { raid, party, clients: [leader, second, third] } = await cox.party(t, 3);
  for (const { player } of [leader, second, third]) raid.addPoints(player, 20000);
  await cox.logout(leader);
  for (const client of [second, third]) cox.place(client, raid.map.landing(raid.map.olmCentre));
  raid.complete();
  cox.ticks(2);
  for (const { name } of [leader, second, third]) assert.ok(raid.rewards.get(name).length > 0, `${name} has loot`);
  await climbOut(raid, second);
  const back = cox.comeBack(leader);
  assert.equal(inside(raid, back), true);
  assert.equal(back.player.getAttribute("cox:kills"), 1);
  assert.equal(third.player.getAttribute("cox:kills"), 1);
  await climbOut(raid, third);
  assert.equal(raid.destroyed, false, "the leader is inside");
  await climbOut(raid, back);
  assertGone(raid, party);
  assert.equal(isParty(party), true, "its leader is in the channel, for another raid");
});

test("the leader logs out and someone inside can kick: the lead passes to them, and stays theirs", async (t) => {
  const { raid, party, clients: [leader, second, third] } = await cox.party(t, 3);
  kickers(party, leader, third);
  await cox.logout(leader);
  assert.equal(party.leader, third.name);
  assert.equal(heard(third, "You are the new party leader."), true);
  assert.equal(heard(second, "is your new party leader."), true);
  const back = cox.comeBack(leader);
  assert.equal(inside(raid, back), true);
  assert.equal(party.leader, third.name);
  assert.equal(varbit(back, cox.Shared.VARBIT.TAB_LEADER), 0);
});

test("the lead passes on, and the new leader logs out too: the raid waits for them", async (t) => {
  const { raid, party, clients: [leader, second, third] } = await cox.party(t, 3);
  kickers(party, leader, second);
  await cox.logout(leader);
  await cox.logout(second);
  assert.deepEqual([raid.destroyed, party.leader], [false, second.name]);
  assert.deepEqual(names(raid), nameOf(third));
  const back = cox.comeBack(second);
  assert.equal(inside(raid, back), true);
  assert.equal(varbit(back, cox.Shared.VARBIT.TAB_LEADER), 1);
});

test("while the leader is logged out, others may leave, die or log out: the raid lasts as long as someone is inside", async (t) => {
  const { raid, party, clients: [leader, second, third, fourth, fifth] } = await cox.party(t, 5);
  await cox.logout(leader);
  await climbOut(raid, second);
  assert.equal(cox.Shared.onMount(second.player), true, "left by the steps");
  assert.equal(raid.destroyed, false);
  third.player.setHitpoints(0);
  cox.ticks(12);
  assert.equal(third.player.getHitpoints() > 0 && inside(raid, third), true, "up again at the respawn");
  await cox.logout(third);
  await leaveChannel(fourth);
  cox.ticks(6);
  assert.deepEqual([raid.destroyed, names(raid).join()], [false, fifth.name]);
  assert.equal(inside(raid, fifth), true);
  // Whoever was logged out may be back before the last one goes, the leader too.
  const back = cox.comeBack(third);
  assert.equal(inside(raid, back), true);
  await climbOut(raid, fifth);
  assert.equal(raid.destroyed, false);
  const leading = cox.comeBack(leader);
  assert.deepEqual([inside(raid, leading), party.isLeader(leading.player)], [true, true]);
});

for (const [how, go] of [["leaves by the steps", climbOut], ["logs out", (raid, client) => cox.logout(client)]]) {
  test(`the last raider inside ${how}: the raid is over, and the channel can make another party`, async (t) => {
    const { raid, party, clients: [leader, second] } = await cox.party(t, 2);
    await cox.logout(leader);
    await go(raid, second);
    assertGone(raid, party);
    assert.equal(isParty(party), false, "nobody could disband it");
    const back = cox.comeBack(leader);
    assert.equal(cox.Shared.onMount(back.player), true);
    assert.equal(heard(back, NOT_FOUND), true);
    require("../plugins/minigames/cox/Lobby.ChambersOfXeric").makeParty(back.player);
    // A channel nobody ranks in: only the party that was in the way matters here.
    assert.equal(cox.Parties.partyForChannel(party.channelKey), null);
    kickers(party, back);
    require("../plugins/minigames/cox/Lobby.ChambersOfXeric").makeParty(back.player);
    const next = cox.Parties.partyForChannel(party.channelKey);
    assert.equal(next !== null && next !== party && next.isLeader(back.player), true);
    cox.Parties.disband(next);
  });
}

test("everybody logs out at once: nothing of the raid stays behind", async (t) => {
  const { raid, party, clients } = await cox.party(t, 3);
  for (const client of clients) {
    client.player.getForcedLogoutTimer().start(0);
    client.socket.close();
  }
  cox.ticks(6);
  assertGone(raid, party);
  assert.equal(isParty(party), false);
});

test("a leader who comes back and then really leaves ends the raid, if nobody can take the lead", async (t) => {
  for (const [how, go] of [
    ["by the steps", climbOut],
    ["out of the channel", (raid, client) => leaveChannel(client)],
    ["with an escape crystal", (raid, { player }) => cox.Shared.api().emitCustomEvent("escape-crystal:escape", { player })],
  ]) {
    const { raid, party, clients: [leader, second, third] } = await cox.party(t, 3);
    await cox.logout(leader);
    await go(raid, cox.comeBack(leader));
    cox.ticks(6);
    for (const client of [second, third]) {
      assert.equal(heard(client, DESTROYED), true, how);
      assert.equal(cox.Shared.onMount(client.player), true, how);
    }
    assertGone(raid, party);
  }
});

test("a leader who comes back and then really leaves passes the lead on, if somebody can take it", async (t) => {
  const { raid, party, clients: [leader, second, third] } = await cox.party(t, 3);
  await cox.logout(leader);
  const back = cox.comeBack(leader);
  kickers(party, second);
  await climbOut(raid, back);
  assert.deepEqual([raid.destroyed, party.leader], [false, second.name]);
  await climbOut(raid, second);
  assert.equal(heard(third, DESTROYED), true);
  assertGone(raid, party);
});

test("a leader who comes back for a moment and is gone again still has a raid to lead", async (t) => {
  const { raid, party, clients: [leader, second] } = await cox.party(t, 2);
  await cox.logout(leader);
  await cox.logout(cox.login(leader.name));
  assert.deepEqual([raid.destroyed, names(raid).join()], [false, second.name]);
  const back = cox.comeBack(leader);
  assert.deepEqual([inside(raid, back), party.isLeader(back.player)], [true, true]);
});

test("a leader who comes back without the chat-channel is in the raid, and the party goes with it", async (t) => {
  const { raid, party, clients: [leader, second] } = await cox.party(t, 2);
  await cox.logout(leader);
  cox.Shared.api().emitCustomEvent("friends-chat:system-channel", {
    key: party.channelKey, channel: { ownerName: party.channelKey, channelName: "Raid", admits: () => false },
  });
  const back = cox.comeBack(leader);
  assert.equal(cox.Shared.channelOf(back.player), null, "not in the channel");
  assert.deepEqual([inside(raid, back), party.isLeader(back.player)], [true, true]);
  await climbOut(raid, second);
  assert.equal(raid.destroyed, false, "the leader is inside");
  await climbOut(raid, back);
  assertGone(raid, party);
  assert.equal(isParty(party), false);
});

test("before the raid begins, the others wait inside for a leader who logged out, and only the leader begins it", async (t) => {
  const { raid, party, clients: [leader, second, third] } = await cox.party(t, 3, { begin: false });
  await cox.logout(leader);
  cox.ticks(10);
  assert.deepEqual([raid.destroyed, names(raid).join()], [false, nameOf(second, third).join()]);
  await cox.press(second, cox.Shared.INTERFACE.PARTY_TAB, 14);
  assert.equal(heard(second, "Only the party leader can begin the raid."), true);

  const back = cox.comeBack(leader);
  assert.equal(inside(raid, back), true, "put back in");
  assert.equal(heard(back, NOT_FOUND), false);
  await beginRaid(back);
  assert.equal(raid.stage, cox.RaidState.STAGE.STARTED);
  assert.deepEqual([...raid.original].sort(), nameOf(leader, second, third));
});

// The raid takes 100. A smaller limit fills it as well, without a hundred logins.
test("before the raid begins, a full raid keeps the place of a leader who logged out: it can't begin with one too many", async (t) => {
  const LIMIT = 4;
  t.mock.property(cox.Shared, "MAX_RAIDERS", LIMIT);
  const { raid, party, clients: [leader, second] } = await cox.party(t, LIMIT, { begin: false });
  const late = await anotherMember(party);
  const refused = () => late.lines.filter((line) => line === "The raid is full!").length;
  const tryToEnter = async () => { await clickEntrance(late); cox.ticks(6); };
  await tryToEnter();
  assert.deepEqual([raid.players.size, refused()], [LIMIT, 1]);

  await cox.logout(leader);
  await tryToEnter();
  assert.deepEqual([raid.players.size, inside(raid, late), refused()], [LIMIT - 1, false, 2], "the leader's place");
  await cox.logout(second);
  await tryToEnter();
  assert.deepEqual([raid.players.size, inside(raid, late), refused()], [LIMIT - 1, true, 2], "any other place is free");

  const back = cox.comeBack(leader);
  assert.deepEqual([raid.players.size, inside(raid, back)], [LIMIT, true], "put back in");
  await beginRaid(back);
  assert.deepEqual([raid.stage, raid.original.size, raid.scale], [cox.RaidState.STAGE.STARTED, LIMIT, LIMIT]);
});

test("a place is kept for a leader who logged out on the mountain as well, until they are in", async (t) => {
  t.mock.property(cox.Shared, "MAX_RAIDERS", 3);
  const { raid, party, clients: [leader, second, third] } = await cox.party(t, 3, { begin: false });
  const late = await anotherMember(party);
  putOutside(raid, leader);
  await cox.logout(leader);
  await clickEntrance(late);
  cox.ticks(6);
  assert.deepEqual([names(raid), late.lines.includes("The raid is full!")], [nameOf(second, third), true]);
  const back = cox.comeBack(leader);
  await clickEntrance(back);
  cox.ticks(6);
  assert.deepEqual([names(raid), party.isLeader(back.player)], [nameOf(back, second, third), true]);
  await climbOut(raid, second);
  await clickEntrance(late);
  cox.ticks(6);
  assert.deepEqual(names(raid), nameOf(back, third, late), "no place is kept any more");
});

test("before the raid begins, nobody has to wait for a leader who stays away", async (t) => {
  const { raid, party, clients: [leader, second, third] } = await cox.party(t, 3, { begin: false });
  await cox.logout(leader);
  await climbOut(raid, second);
  assert.equal(raid.destroyed, false);
  await climbOut(raid, third);
  assertGone(raid, party);
  assert.equal(isParty(party), false, "the channel can make another");
});

test("a leader who logs out on the mountain, with others already inside, is waited for as well", async (t) => {
  const { raid, party, clients: [leader, second] } = await cox.party(t, 2, { begin: false });
  putOutside(raid, leader);
  await cox.logout(leader);
  assert.deepEqual([raid.destroyed, isParty(party), names(raid).join()], [false, true, second.name]);
  const back = cox.comeBack(leader);
  assert.equal(cox.Shared.onMount(back.player), true);
  raid.enter(back.player);
  cox.ticks(6);
  assert.deepEqual([inside(raid, back), party.isLeader(back.player)], [true, true]);
  // Out of the channel, they have left the party.
  await climbOut(raid, second);
  await leaveChannel(back);
  assertGone(raid, party);
});

// Whoever clicked first is in 2 ticks after their click is handled, and those behind them are raiders a tick before they stand on its map.
for (const [who, leaderFirst, ticks] of [["the leader", true, [1, 2, 3]], ["a General", false, [2, 3, 4]]]) {
  test(`the raid is being built for ${who} as the leader logs out: the General inside plays on, on a map that lasts`, async (t) => {
    for (const after of ticks) {
      const { party, clients: [leader, general] } = await partyOutside(t, 2);
      for (const client of leaderFirst ? [leader, general] : [general, leader]) {
        cox.ticks(1);
        await clickEntrance(client);
      }
      cox.ticks(after);
      const { raid } = party;
      await cox.logout(leader);
      cox.ticks(6);
      assert.deepEqual([raid.destroyed, raid.map.isDestroyed(), inside(raid, general)], [false, false, true], `after ${after} ticks`);
      assert.equal(heard(general, DESTROYED), false);

      const back = cox.comeBack(leader);
      if (!inside(raid, back)) await clickEntrance(back); // logged out before they were in: they walk in again
      cox.ticks(3);
      assert.deepEqual([inside(raid, back), party.isLeader(back.player)], [true, true], `after ${after} ticks`);
      await cox.logout(general);
      await cox.logout(back);
      assertGone(raid, party);
      assert.equal(isParty(party), false);
    }
  });
}

// Others may walk in while the raid is being built, so whoever clicked first counts before they are in. Five want to go in
// here, and the raid takes four.
const fiveForFour = async (t) => {
  const { party, clients } = await partyOutside(t, 5);
  t.mock.property(cox.Shared, "MAX_RAIDERS", 4);
  t.after(() => { World.nextPlayerOrderShuffleCycle = 0; });
  return { party, clients };
};
const refused = (...clients) => clients.filter((client) => client.lines.includes("The raid is full!")).map(({ name }) => name);
/** They all click on one tick, in this order: the server shuffles whose turn is first now and then. */
const enter = async (...clients) => {
  World.playerProcessOrder = [...new Set([...clients.map(({ player }) => player), ...World.playerProcessOrder])];
  World.nextPlayerOrderShuffleCycle = Infinity;
  await clickEntrance(...clients);
  cox.ticks(1);
};

test("whoever the raid is being built for has a place in it", async (t) => {
  const { party, clients: [leader, second, third, fourth, fifth] } = await fiveForFour(t);
  await enter(leader, second, third, fourth, fifth);
  assert.deepEqual([names(party.raid), refused(fifth)], [nameOf(second, third, fourth), nameOf(fifth)], "the leader is on the way");
  cox.ticks(6);
  assert.deepEqual(names(party.raid), nameOf(leader, second, third, fourth));
  await beginRaid(leader);
  assert.deepEqual([party.raid.original.size, party.raid.scale], [4, 4]);
});

test("whoever the raid is being built for, and a leader who logs out meanwhile, have a place each", async (t) => {
  const { party, clients: [leader, second, third, fourth, fifth] } = await fiveForFour(t);
  await enter(second, third);
  await cox.logout(leader);
  await enter(fourth, fifth);
  assert.deepEqual([names(party.raid), refused(fourth, fifth)], [nameOf(second, third, fourth), nameOf(fifth)], "the last place is the leader's");
  cox.ticks(6);
  const back = cox.comeBack(leader);
  await clickEntrance(back);
  cox.ticks(6);
  assert.deepEqual(names(party.raid), nameOf(back, second, third, fourth));
  await beginRaid(back);
  assert.deepEqual([party.raid.original.size, party.raid.scale], [4, 4]);
});

test("a leader who logs out while the raid is being built for them has one place, not two", async (t) => {
  const { party, clients: [leader, second, third, fourth, fifth] } = await fiveForFour(t);
  await enter(leader, second);
  await cox.logout(leader);
  await enter(third, fourth, fifth);
  assert.deepEqual([names(party.raid), refused(third, fourth, fifth)], [nameOf(second, third, fourth), nameOf(fifth)]);
  cox.ticks(6);
  const back = cox.comeBack(leader);
  await clickEntrance(back);
  cox.ticks(6);
  assert.deepEqual([names(party.raid), party.isLeader(back.player)], [nameOf(back, second, third, fourth), true]);
});

for (const [how, go] of [["logs out", cox.logout], ["leaves the channel", async (client) => { await leaveChannel(client); cox.ticks(1); }]]) {
  test(`whoever the raid is being built for ${how}: they aren't let in, and their place is free`, async (t) => {
    const { party, clients: [leader, second, third, fourth, fifth] } = await fiveForFour(t);
    await enter(second, third);
    await go(second);
    await enter(leader, fourth, fifth);
    assert.deepEqual([names(party.raid), refused(leader, fourth, fifth)], [nameOf(leader, third, fourth, fifth), []]);
    cox.ticks(6);
    assert.deepEqual(names(party.raid), nameOf(leader, third, fourth, fifth));
  });
}

// "No-one may join the party after the raid begins.": it begins with everyone in, and nobody comes in later.
const ON_THE_WAY = "is still on their way in.";
const STARTED = "The raid has already been started.";
const told = (client, text) => client.lines.some((line) => line.includes(text));

test("the raid begins with everyone in: Begin waits for whoever it is being built for", async (t) => {
  const { party, clients: [leader, second, third] } = await partyOutside(t, 3);
  t.after(() => { World.nextPlayerOrderShuffleCycle = 0; });
  await enter(second, leader, third);
  const { raid } = party;
  assert.deepEqual([raid.arriving === second.player, inside(raid, second)], [true, false], "Begin asks for this, and refuses");
  cox.until(() => [leader, second, third].every((client) => inside(raid, client)));
  await beginRaid(leader);
  assert.deepEqual([raid.stage, raid.original.size, raid.scale], [cox.RaidState.STAGE.STARTED, 3, 3]);
  cox.ticks(6);
  assert.deepEqual(names(raid), nameOf(leader, second, third));
});

for (const [how, go] of [["logs out", cox.logout], ["leaves the channel", leaveChannel]]) {
  test(`whoever the raid is being built for ${how}: the leader can begin without them`, async (t) => {
    const { party, clients: [leader, second, third] } = await partyOutside(t, 3);
    t.after(() => { World.nextPlayerOrderShuffleCycle = 0; });
    await enter(second, leader, third);
    await go(second);
    if (go === leaveChannel) {
      // Begin can be pressed while the leader's landing is still pending.
      await cox.press(leader, cox.Shared.INTERFACE.PARTY_TAB, 14);
      assert.ok(leader.player.getPacketSender().isChatboxInterface(OPTIONS));
      cox.until(() => inside(party.raid, leader));
      assert.equal(leader.player.getPacketSender().isChatboxInterface(OPTIONS), false);
      await firstOption(leader);
      assert.equal(party.raid.stage, cox.RaidState.STAGE.WAITING);
    }
    cox.until(() => inside(party.raid, leader));
    await beginRaid(leader);
    assert.deepEqual([party.raid.stage, told(leader, ON_THE_WAY)], [cox.RaidState.STAGE.STARTED, false]);
    cox.ticks(6);
    assert.deepEqual([names(party.raid), party.raid.original.size], [nameOf(leader, third), 2]);
  });
}

test("a raid that has begun lets nobody in: not by the entrance, nor by a Reload from before", async (t) => {
  const { party, clients: [reloader, second, third] } = await partyOutside(t, 3);
  t.after(() => { World.nextPlayerOrderShuffleCycle = 0; });
  const everyoneKicks = { ownerName: party.channelKey, channelName: "Raid", kickRank: KICKER, rankOf: () => GENERAL };
  cox.Shared.api().emitCustomEvent("friends-chat:system-channel", { key: party.channelKey, channel: everyoneKicks });
  await enter(reloader);
  cox.ticks(6);
  const { raid } = party;
  const [steps] = cox.room(raid, "RAID_START").templateObjects(STEPS);
  cox.place(reloader, cox.beside(raid, steps));
  await cox.clickObject(reloader, steps, "Reload");
  cox.until(() => reloader.player.getPacketSender().isChatboxInterface(OPTIONS));
  // They are to be in the new raid 2 ticks later. By then the others have entered it, the lead has passed on and it has begun.
  await reloader.connection.dispatch([{ type: "dialogue_continue", widgetId: (OPTIONS << 16) | 1, childIndex: 1 }]);
  cox.ticks(1);
  assert.equal(raid.destroyed, true, "reloaded");
  await enter(third, second);
  for (const client of [third, reloader]) await leaveChannel(client);
  cox.ticks(1);
  assert.equal(party.leader, second.name);
  cox.Shared.api().emitCustomEvent("friends-chat:join", { player: reloader.player, owner: party.channelKey });
  party.raid.start();
  cox.ticks(6);
  assert.deepEqual([names(party.raid), cox.Shared.onMount(reloader.player)], [nameOf(second), true]);
  cox.Shared.api().emitCustomEvent("friends-chat:join", { player: third.player, owner: party.channelKey });
  await clickEntrance(third);
  cox.ticks(6);
  assert.deepEqual([names(party.raid), told(third, STARTED)], [nameOf(second), true]);
});

test("a leader who logs out on the mountain with nobody inside takes the party with them", async (t) => {
  const { raid, party, clients: [leader, second] } = await cox.party(t, 2, { begin: false });
  raid.destroy("empty");
  cox.ticks(6);
  assert.equal(isParty(party), true);
  await cox.logout(leader);
  assert.equal(isParty(party), false);
  assert.equal(cox.Shared.onMount(second.player), true);
});

test("the board and the party page show the party of a leader who is logged out", async (t) => {
  const Lobby = require("../plugins/minigames/cox/Lobby.ChambersOfXeric");
  const { raid, party, clients: [leader, second, third] } = await cox.party(t, 3, { begin: false });
  cox.Parties.advertise(party);
  await cox.logout(leader);
  await climbOut(raid, third);
  const scripts = [];
  const sender = third.player.getPacketSender();
  const send = sender.sendClientScript.bind(sender);
  sender.sendClientScript = (id, ...args) => { scripts.push([id, ...args]); return send(id, ...args); };
  Lobby.openBoard(third.player);
  const row = scripts.find(([id, index]) => id === cox.Shared.SCRIPT.BOARD_ROW && index === cox.Parties.listed().indexOf(party));
  assert.deepEqual(row[2].split("|").slice(0, 2), [`<col=ffffff>${leader.name}</col>`, "1"]);
  Lobby.openParty(third.player, party);
  assert.equal(scripts.find(([id]) => id === cox.Shared.SCRIPT.PARTY_HEADER)[1], `Raiding Party of ${leader.name} (1)`);
  assert.equal(varbit(third, cox.Shared.VARBIT.PARTY_LEADER), 0);
  await climbOut(raid, second);
  assert.equal(cox.Parties.listed().includes(party), false, "off the board with the raid");
});
