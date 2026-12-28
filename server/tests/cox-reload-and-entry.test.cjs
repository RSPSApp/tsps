// Run after `yarn build`: node --test tests/cox-reload-and-entry.test.cjs
// Chambers of Xeric: the way into a raid that is built for a player, and a Reload, tick by tick as rsprox.net 2528 has them
// (rev 229, world 367, a solo leader: the entry at t421-431, 16 reloads at t471-686). A Reload takes the leader from one raid
// straight into the next, and every way out of its two ticks keeps them, their items and the others where they belong.
// Every plugin loaded, real logins and clicks, World ticks, and the packets the client is sent.
const cox = require("./helpers/cox-party.cjs");
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { PlayerSession } = require("../dist/net/PlayerSession");
const Protocol = require("../dist/net/protocol/ClientProtocol");

const STEPS = 49999;
const OPTIONS = 219;
const SLOT = (161 << 16) | 1;
const BLACK = 174;
const POINTS = 513;
const FRIENDS_CHAT_NOTIFICATION = 11;
const BUILDING = "being constructed";
const WHIP = 4151;
/** An elder potion of the raid's, which never leaves it. */
const RAID_ITEM = 20921;
const DEATH = 14;

/** session -> [tick, frame] of everything sent to that client. */
const sent = new WeakMap();
let tick = 0;
before(async () => {
  await cox.start();
  const send = PlayerSession.prototype.sendClientPacket;
  PlayerSession.prototype.sendClientPacket = function (frame) {
    if (!sent.has(this)) sent.set(this, []);
    sent.get(this).push([tick, Buffer.from(frame)]);
    return send.call(this, frame);
  };
});

/** World ticks, counted from 1: what tick n sends is under n, and what the ticks before it left on the player is `see(n)`. */
function run(client, ticks, see = () => {}) {
  sent.set(client.player.getSession(), []);
  for (tick = 1; tick <= ticks; tick++) {
    cox.ticks(1);
    see(tick);
  }
}
/** The ticks on which this client was sent exactly this packet. */
const ticksOf = ({ player }, frame) => sent.get(player.getSession()).filter(([, seen]) => seen.equals(frame)).map(([at]) => at);
const fade = (cycles) => Protocol.encodeRunClientScript(948, [0, 255, 0, 0, cycles]);
const sound = (id) => Protocol.encodeSound(id, { loops: 1, delay: 0, volume: 1 });
const line = (text) => Protocol.encodeChatMessage("game", text, "", "", -1, FRIENDS_CHAT_NOTIFICATION);
const INVITING = "<col=ef20ff>Inviting party...</col>";
/** rsprox 820 t2324: what the party on the mountain is told, with sound 1952, as the raid's first raider lands. */
const COME = "<col=ef20ff>Your party has entered the dungeons! Come and join them now.</col>";
const INVITED = "has invited you to their raid party";
/** The ticks on which a client was told to come, and those of sound 1952. */
const called = (client) => [ticksOf(client, line(COME)), ticksOf(client, sound(1952))];
const varbit = ({ player }, id) => player.getPacketSender().getVarbit(id);
const { VARBIT } = cox.Shared;
const counts = (client) => [VARBIT.TAB_PLAYERS, VARBIT.SCALED_SIZE, VARBIT.HIGHEST_COMBAT].map((id) => varbit(client, id));

/** Forgets what an earlier raid left on the tab. */
const clearCounts = ({ player }) => { for (const id of [VARBIT.TAB_PLAYERS, VARBIT.SCALED_SIZE, VARBIT.HIGHEST_COMBAT]) player.getPacketSender().sendVarbit(id, 0); };

const names = (raid) => [...raid.players].map((player) => player.getUsername()).sort();
const inside = (raid, { player }) => raid.players.has(player) && raid.map.contains(player.getLocation());
const outside = ({ player }) => cox.Shared.onMount(player);
const marked = ({ player }) => player.getAttribute(cox.RaidState.ATTR_RAID) != null || player.getAttribute(cox.Shared.ATTR.INSIDE) != null
  || cox.RaidState.leaving.has(player) || cox.RaidState.reloading?.has(player) === true;

/** The leader (and others) inside a raid that waits, the leader beside its steps with the Reload question up. */
async function asked(t, size = 1) {
  const made = await cox.party(t, size, { begin: false });
  for (const { player } of made.clients) player.setAttribute("account:onboarded", true);
  cox.give(made.clients[0], WHIP);
  cox.ticks(12);
  await ask(made.party, made.clients[0]);
  return { ...made, leader: made.clients[0] };
}
async function ask(party, leader) {
  const [steps] = cox.room(party.raid, "RAID_START").templateObjects(STEPS);
  cox.place(leader, cox.beside(party.raid, steps));
  await cox.clickObject(leader, steps, "Reload");
  cox.until(() => leader.player.getPacketSender().isChatboxInterface(OPTIONS));
}
/** "Yes, reload the raid.": the next World tick answers it. */
const answer = ({ connection }) => connection.dispatch([{ type: "dialogue_continue", widgetId: (OPTIONS << 16) | 1, childIndex: 1 }]);

/** The entrance on the mountain, and a tile beside it. */
function entrance() {
  const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
  const door = MapObjects.getObjectsAt(new cox.core.Location(1232, 3573, 0), null).find((found) => found.getId() === cox.Shared.OBJECT.ENTRANCE);
  return { door, beside: cox.beside({ map: null }, door) };
}

function assertOut(client, party, old, message) {
  assert.equal(outside(client), true, `${message}: on the mountain, not at ${cox.at(client)}`);
  assert.equal(marked(client), false, `${message}: nothing left of the raid`);
  assert.equal(client.player.getPrivateArea() == null, true, `${message}: on no raid's map`);
  assert.deepEqual([old.destroyed, old.map.isDestroyed()], [true, true], `${message}: the old raid is gone`);
}

test("rsprox 2528 t421-431: the entry a raid is built for", async (t) => {
  const { party, clients: [leader] } = await cox.party(t, 1, { begin: false });
  party.raid.destroy("empty");
  cox.ticks(6);
  leader.player.setAttribute(cox.Shared.ATTR.WARNED, true);
  const { door, beside } = entrance();
  cox.place(leader, beside);
  await cox.clickObject(leader, door, "Enter");
  leader.lines.length = 0;
  const seen = {};
  run(leader, 12, (at) => {
    if (seen.inside == null && party.raid?.map && inside(party.raid, leader)) seen.inside = at;
    if (seen.counts == null && varbit(leader, VARBIT.TAB_PLAYERS) === 1 && at > 2) seen.counts = at;
  });
  // t421 at the entrance is tick 1 here.
  assert.deepEqual({
    black: ticksOf(leader, Protocol.encodeWidgetOpenSub(SLOT, BLACK)), fade: ticksOf(leader, fade(15)),
    targetHud: ticksOf(leader, Protocol.encodeRunClientScript(2249, [(303 << 16) | 1])),
    inviting: ticksOf(leader, line(INVITING)), sound: ticksOf(leader, sound(1952)), inside: seen.inside,
    hud: ticksOf(leader, Protocol.encodeWidgetOpenSub(SLOT, POINTS)), fadeIn: ticksOf(leader, Protocol.encodeRunClientScript(1513, [])),
    counts: seen.counts,
  }, { black: [2], fade: [2], targetHud: [2], inviting: [3], sound: [3], inside: 3, hud: [4], fadeIn: [4], counts: 11 });
  assert.equal(leader.lines.some((text) => text.includes(BUILDING)), false, "no line about the building");
});

test("rsprox 820 t1333-1340: a scaled party's scale is on the tab from its opening, and the counts follow", async (t) => {
  const { party, clients: [leader] } = await cox.party(t, 1, { begin: false });
  party.raid.destroy("empty");
  cox.ticks(6);
  party.scaling = 50;
  leader.player.setAttribute(cox.Shared.ATTR.WARNED, true);
  const { door, beside } = entrance();
  cox.place(leader, beside);
  await cox.clickObject(leader, door, "Enter");
  const seen = [];
  run(leader, 11, () => seen.push(counts(leader)));
  // t1330 at the entrance is tick 1 here: t1333 the overlay, t1340 the counts.
  const combat = leader.player.getSkillManager().getCombatLevel();
  assert.deepEqual(seen.slice(3, 10), Array(7).fill([0, 50, 0]));
  assert.deepEqual([seen[10][0], seen[10][2]], [1, combat]);
  // A Reload's new tab too.
  cox.ticks(6);
  await ask(party, leader);
  await answer(leader);
  cox.ticks(4);
  assert.deepEqual(counts(leader), [0, 50, 0], "after a Reload");
});

test("rsprox 2528 t471-500: two reloads in a row, and the leader is never outside", async (t) => {
  const { party, leader } = await asked(t);
  for (const round of [1, 2]) {
    const old = party.raid;
    await answer(leader);
    const tiles = [];
    let counted = null;
    run(leader, 12, (at) => {
      tiles.push([old.map.contains(leader.player.getLocation()) && !old.map.isDestroyed(), party.raid !== old && inside(party.raid, leader), outside(leader)]);
      if (counted === null && at > 4 && varbit(leader, VARBIT.TAB_PLAYERS) === 1) counted = at;
      if (at === 4) assert.deepEqual(counts(leader), [0, 0, 0], "the counts start again");
    });
    const { raid } = party;
    assert.notEqual(raid === old, true, "a new raid");
    // t475 is tick 1 here: t477 inside, t478 the HUD, t485 the counts.
    assert.deepEqual({
      black: ticksOf(leader, Protocol.encodeWidgetOpenSub(SLOT, BLACK)), fade: ticksOf(leader, fade(50)), shortFade: ticksOf(leader, fade(15)),
      inviting: ticksOf(leader, line(INVITING)), sound: ticksOf(leader, sound(1952)),
      hud: ticksOf(leader, Protocol.encodeWidgetOpenSub(SLOT, POINTS)), fadeIn: ticksOf(leader, Protocol.encodeRunClientScript(1513, [])), counted,
    }, { black: [1], fade: [1], shortFade: [], inviting: [3], sound: [], hud: [4], fadeIn: [4], counted: 11 }, `reload ${round}`);
    assert.deepEqual(tiles.slice(0, 3), [[true, false, false], [true, false, false], [false, true, false]], `reload ${round}`);
    assert.equal(tiles.every(([, , out]) => !out), true, "never on the mountain");
    assert.deepEqual(cox.at(leader), [raid.respawn.getX(), raid.respawn.getY(), raid.respawn.getZ()], "on the new raid's start tile");
    assert.deepEqual([old.destroyed, old.map.isDestroyed(), names(raid), raid.stage], [true, true, [leader.name], cox.RaidState.STAGE.WAITING]);
    assert.deepEqual([cox.amount(leader, WHIP), leader.lines.some((text) => text.includes(BUILDING))], [1, false]);
    if (round === 1) await ask(party, leader);
  }
});

test("the others inside are put out as before, and can walk in again", async (t) => {
  const { raid: old, party, leader, clients: [, second] } = await asked(t, 2);
  cox.give(second, WHIP);
  cox.give(second, RAID_ITEM);
  second.lines.length = 0;
  await answer(leader);
  const where = [];
  run(second, 6, () => where.push(outside(second)));
  assert.deepEqual(where.slice(0, 2), [false, true], "out a tick after the answer");
  assert.deepEqual(called(second), [[3], [3]], "told as the leader lands");
  assertOut(second, party, old, "the other");
  assert.deepEqual([cox.amount(second, WHIP), cox.amount(second, RAID_ITEM), cox.onFloor(RAID_ITEM)], [1, 0, 0]);
  assert.deepEqual([names(party.raid), party.isLeader(leader.player)], [[leader.name], true]);
  party.raid.enter(second.player);
  cox.until(() => inside(party.raid, second));
});

test("the raid's items stay in the old raid, also one taken up after the answer", async (t) => {
  const { raid: old, party, leader } = await asked(t);
  cox.give(leader, RAID_ITEM);
  await answer(leader);
  cox.ticks(1);
  assert.equal(cox.amount(leader, RAID_ITEM), 0, "dropped with the answer");
  cox.give(leader, RAID_ITEM);
  cox.ticks(8);
  assert.equal(inside(party.raid, leader), true);
  assert.deepEqual([cox.amount(leader, RAID_ITEM), cox.onFloor(RAID_ITEM), cox.amount(leader, WHIP), old.destroyed], [0, 0, 1, true]);
});

test("nothing is dropped, and nobody teleports, between the two raids", async (t) => {
  const { widgetId } = cox.core.CacheDefinitions.getSpellByName("Varrock Teleport");
  for (const wait of [1, 2]) {
    const { party, leader } = await asked(t);
    for (const [rune, amount] of [[556, 3], [554, 1], [563, 1]]) cox.give(leader, rune, amount);
    await answer(leader);
    cox.ticks(wait);
    const slot = leader.player.getInventory().getSlotForItemId(WHIP);
    leader.lines.length = 0;
    await leader.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, itemId: WHIP, slot, option: "Drop" }]);
    await leader.connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, buttonNum: 1, slot: -1, itemId: -1 }]);
    cox.ticks(8);
    assert.equal(inside(party.raid, leader), true, `${wait} ticks after the answer`);
    assert.deepEqual([cox.amount(leader, WHIP), cox.amount(leader, 563), cox.onFloor(WHIP)], [1, 1, 0], `${wait} ticks after the answer`);
    // On the landing tick the engine refuses it: a player being placed is busy.
    assert.ok(leader.lines.includes(wait === 1 ? "You cannot teleport from the Chambers of Xeric." : "You cannot do that right now."), leader.lines.join("|"));
    assert.ok(leader.lines.includes("You should keep your raiding dungeon tidy until your raid has begun."), leader.lines.join("|"));
  }
});

test("a leader who dies between the two raids gets up outside with everything", async (t) => {
  for (const wait of [1, 2]) {
    const { raid: old, party, leader } = await asked(t);
    for (const id of [11802, 11832, 11834, 6585]) cox.give(leader, id);
    await answer(leader);
    cox.ticks(wait);
    leader.player.setHitpoints(0);
    leader.player.appendDeath();
    cox.ticks(DEATH);
    assert.ok(leader.player.getHitpoints() > 0, "up again");
    assertOut(leader, party, old, `dead ${wait} ticks after the answer`);
    assert.deepEqual([WHIP, 11802, 11832, 11834, 6585].map((id) => cox.amount(leader, id)), [1, 1, 1, 1, 1], "a safe death");
    assert.equal(cox.Parties.partyOf(leader.player) === party, true, "still their party");
    party.raid ??= new cox.RaidState.Raid(party);
    party.raid.enter(leader.player);
    cox.until(() => inside(party.raid, leader));
  }
});

test("a leader who logs out between the two raids is saved outside with everything", async (t) => {
  for (const wait of [1, 2]) {
    const { raid: old, party, leader } = await asked(t);
    await answer(leader);
    cox.ticks(wait);
    const { raid } = party;
    await cox.logout(leader);
    cox.ticks(6);
    assert.deepEqual([old.destroyed, old.map.isDestroyed(), raid.destroyed, raid.map.isDestroyed()], [true, true, true, true], `${wait} ticks after the answer`);
    const back = cox.comeBack(leader);
    assert.deepEqual([outside(back), marked(back), cox.amount(back, WHIP)], [true, false, 1], `${wait} ticks after the answer`);
  }
});

test("a leader who leaves the channel between the two raids is put out, and the raid closes", async (t) => {
  for (const wait of [1, 2]) {
    const { raid: old, party, leader } = await asked(t);
    await answer(leader);
    cox.ticks(wait);
    const { raid } = party;
    await leader.connection.dispatch([{ type: "friends_chat_action", action: { action: "leave" } }]);
    cox.ticks(8);
    assertOut(leader, party, old, `${wait} ticks after the answer`);
    assert.deepEqual([raid.destroyed, raid.map.isDestroyed(), cox.amount(leader, WHIP)], [true, true, 1]);
    assert.equal(cox.Parties.all().includes(party), false, "nobody leads it any more");
  }
});

test("something else that moves the leader between the two raids keeps them", async (t) => {
  const { raid: old, party, leader } = await asked(t);
  await answer(leader);
  cox.ticks(1);
  leader.player.moveTo(new cox.core.Location(3213, 3424, 0));
  run(leader, 8);
  assert.deepEqual([cox.at(leader), marked(leader), old.map.isDestroyed(), !party.raid], [[3213, 3424, 0], false, true, true]);
  assert.equal(ticksOf(leader, Protocol.encodeWidgetOpenSub(SLOT, POINTS)).length, 0);
});

test("whoever leads by now reloads: the lead passed on, and the old leader is put out", async (t) => {
  const { party, clients: [first, second] } = await cox.party(t, 2, { begin: false });
  const key = party.channelKey;
  cox.ticks(12);
  party.leader = second.player.getUsername();
  party.raid.refreshTabs();
  const old = party.raid;
  await ask(party, second);
  await answer(second);
  cox.ticks(8);
  assert.deepEqual([party.raid !== old, names(party.raid), inside(party.raid, second), party.channelKey], [true, [second.name], true, key]);
  assertOut(first, party, old, "the old leader");
});

test("someone who enters the new raid first keeps it when its leader logs out on the way", async (t) => {
  const { raid: old, party, leader, clients: [, second] } = await asked(t, 2);
  await answer(leader);
  cox.ticks(1);
  const { raid } = party;
  raid.enter(second.player);
  cox.ticks(1);
  await cox.logout(leader);
  cox.ticks(6);
  assert.deepEqual([raid.destroyed, names(raid), inside(raid, second), old.map.isDestroyed()], [false, [second.name], true, true]);
});

test("a raid item taken in a reload's two ticks doesn't get out, whatever stops the reload", async (t) => {
  const leave = { type: "friends_chat_action", action: { action: "leave" } };
  for (const [how, packets, stop] of [
    ["leaves the channel", [leave], async () => {}],
    ["is moved away", [], async ({ player }) => player.moveTo(new cox.core.Location(3213, 3424, 0))],
  ]) {
    const { raid: old, party, leader } = await asked(t);
    cox.give(leader, RAID_ITEM);
    await answer(leader);
    cox.ticks(1); // the raid's own copy lies at their feet now
    const [x, y] = cox.at(leader);
    await leader.connection.dispatch([{ type: "ground_item_action", itemId: RAID_ITEM, x, y, option: "Take" }, ...packets]);
    cox.ticks(1);
    assert.equal(cox.amount(leader, RAID_ITEM), 1, `${how}: taken up`);
    await stop(leader);
    cox.ticks(16);
    assert.deepEqual([cox.amount(leader, RAID_ITEM), cox.amount(leader, WHIP), marked(leader), old.map.isDestroyed(), !party.raid], [0, 1, false, true, true], how);
    const at = cox.at(leader);
    await cox.logout(leader);
    const back = cox.comeBack(leader);
    assert.deepEqual([cox.amount(back, RAID_ITEM), cox.amount(back, WHIP), cox.at(back)], [0, 1, at], `${how}: saved`);
  }
});

/** A shove one tile east that lands `ticks` from now. */
function shove({ player }, ticks = 5) {
  const { ForceMovement } = require("../dist/game/model/ForceMovement");
  const { ForceMovementTask } = require("../dist/game/task/impl/ForceMovementTask");
  const { TaskManager } = require("../dist/game/task/TaskManager");
  const { Location } = cox.core;
  TaskManager.submit(new ForceMovementTask(player, ticks, new ForceMovement(player.getLocation().clone(), new Location(1, 0, 0), 0, 150, 1, 819)));
}

test("a forced movement under way in a reload's two ticks doesn't land: the leader is put out", async (t) => {
  for (const wait of [1, 2]) {
    const { raid: old, party, leader } = await asked(t);
    await answer(leader);
    cox.ticks(wait);
    const { raid } = party;
    shove(leader);
    const tiles = [];
    run(leader, 16, () => tiles.push(cox.at(leader).join()));
    assertOut(leader, party, old, `${wait} ticks after the answer`);
    const { x, y, z } = cox.Shared.OUTSIDE;
    assert.deepEqual([...new Set(tiles.slice(2))], [`${x},${y},${z}`], "and stays there");
    assert.deepEqual([raid.destroyed, leader.player.getForceMovement() == null, cox.amount(leader, WHIP)], [true, true, 1]);
  }
});

test("rsprox 820 t2324: whoever is on the mountain as the raid's first raider lands is told, with a sound", async (t) => {
  const { party, clients: [leader, general, third] } = await cox.party(t, 3, { begin: false });
  cox.Shared.api().emitCustomEvent("friends-chat:system-channel", {
    key: party.channelKey, channel: { ownerName: party.channelKey, channelName: "Raid", kickRank: 7, rankOf: () => 6 },
  });
  party.raid.destroy("empty");
  cox.ticks(6);
  const away = new cox.core.Location(3213, 3424, 0);
  const { door, beside } = entrance();
  general.player.setAttribute(cox.Shared.ATTR.WARNED, true);
  cox.place(general, beside);
  cox.place(leader, away);
  cox.place(third, beside);
  for (const client of [leader, third]) sent.set(client.player.getSession(), []);
  await cox.clickObject(general, door, "Enter");
  run(general, 5, (at) => {
    if (at !== 1) return;
    third.player.moveTo(away);
    leader.player.moveTo(beside);
  });
  // The third left after the click, the leader came after it: the landing is what counts.
  assert.deepEqual([called(third), called(leader), called(general), ticksOf(general, line(INVITING))], [[[], []], [[3], [3]], [[], [3]], [3]]);
  assert.equal([leader, general, third].some(({ player }) => sent.get(player.getSession()).some(([, frame]) => frame.includes(INVITED))), false);
});

test("rsprox 820 t2336-2339: a second raider's entry, into the raid that stands", async (t) => {
  const { party, clients: [leader, second, third] } = await cox.party(t, 3, { begin: false });
  await second.connection.dispatch([{ type: "friends_chat_action", action: { action: "leave" } }]);
  await third.connection.dispatch([{ type: "friends_chat_action", action: { action: "leave" } }]);
  cox.ticks(6);
  for (const { player } of [second, third]) cox.Shared.api().emitCustomEvent("friends-chat:join", { player, owner: party.channelKey });
  const { door, beside } = entrance();
  second.player.setAttribute(cox.Shared.ATTR.WARNED, true);
  cox.place(second, beside);
  cox.place(third, beside);
  cox.ticks(12);
  const { raid } = party;
  assert.deepEqual(names(raid), [leader.name]);
  clearCounts(second);
  for (const { player } of [leader, third]) sent.set(player.getSession(), []);
  await cox.clickObject(second, door, "Enter");
  const where = [];
  const shown = [];
  run(second, 12, () => { where.push(inside(raid, second)); shown.push(counts(second)[0]); });
  // t2336 at the entrance is tick 1 here.
  assert.deepEqual({
    black: ticksOf(second, Protocol.encodeWidgetOpenSub(SLOT, BLACK)), fade: ticksOf(second, fade(15)),
    targetHud: ticksOf(second, Protocol.encodeRunClientScript(2249, [(303 << 16) | 1])),
    inviting: ticksOf(second, line(INVITING)), called: called(second), inside: where.indexOf(true) + 1,
    hud: ticksOf(second, Protocol.encodeWidgetOpenSub(SLOT, POINTS)), fadeIn: ticksOf(second, Protocol.encodeRunClientScript(1513, [])),
    counts: shown.indexOf(2) + 1,
  }, { black: [2], fade: [2], targetHud: [2], inviting: [], called: [[], [3]], inside: 3, hud: [4], fadeIn: [4], counts: 4 });
  assert.deepEqual(shown.slice(0, 3), [0, 0, 0], "no tab before the overlay");
  assert.equal(counts(second)[2], second.player.getSkillManager().getCombatLevel());
  assert.deepEqual([called(leader), called(third), counts(leader)[0]], [[[], []], [[], []], 2], "nobody else is told");
});

test("a second raider right behind the first has the counts at once, and the first still waits for them", async (t) => {
  const { party, clients: [leader, second] } = await cox.party(t, 2, { begin: false });
  party.raid.destroy("empty");
  cox.ticks(6);
  const raid = party.raid = new cox.RaidState.Raid(party);
  raid.enter(leader.player);
  cox.ticks(1);
  raid.enter(second.player);
  clearCounts(second);
  cox.ticks(3);
  assert.deepEqual([counts(leader)[0], counts(second)[0]], [0, 2]);
  cox.ticks(7);
  assert.equal(counts(leader)[0], 2);
});

test("whoever lands first calls the party, though the raid was built for someone else", async (t) => {
  const { party, clients: [leader, second, third] } = await cox.party(t, 3, { begin: false });
  party.raid.destroy("empty");
  cox.ticks(6);
  const raid = party.raid = new cox.RaidState.Raid(party);
  raid.enter(leader.player);
  cox.ticks(1);
  raid.enter(second.player);
  leader.player.moveTo(new cox.core.Location(3213, 3424, 0));
  sent.set(third.player.getSession(), []);
  run(second, 6);
  assert.deepEqual([names(raid), called(third), ticksOf(second, line(INVITING))], [[second.name], [[2], [2]], [2]]);
});

/** Stops the server for real, up to the last step before it goes, and calls that off: everyone is saved, and the world goes on. */
async function stopCalledOff() {
  const { Server } = require("../dist/Server");
  const { error } = console;
  console.error = () => {}; // it reports the thrown hook
  try {
    await new Promise((resolve) => Server.shutdown("test", { afterPersist: () => { throw new Error("called off"); }, onCancelled: resolve }));
  } finally { console.error = error; }
  assert.equal(Server.shuttingDown, false);
}

for (const way of ["first entry", "second raider's entry", "Reload"]) {
  test(`a server stop called off at any tick of a ${way}: they play on, and no raid item gets out`, async (t) => {
    for (const wait of [0, 1, 2, 3, 4]) {
      const { party, clients } = await cox.party(t, 2, { begin: false });
      const [leader, second] = clients;
      const mover = way === "second raider's entry" ? second : leader;
      for (const client of clients) {
        client.player.setAttribute("account:onboarded", true);
        client.player.setAttribute(cox.Shared.ATTR.WARNED, true);
        cox.give(client, WHIP);
      }
      cox.ticks(12);
      if (way === "Reload") {
        for (const client of clients) cox.give(client, RAID_ITEM);
        await ask(party, leader);
        await answer(leader);
      } else {
        if (mover === second) party.raid.leave(second.player);
        else party.raid.destroy("empty");
        cox.ticks(6);
        const { door, beside } = entrance();
        cox.place(mover, beside);
        await cox.clickObject(mover, door, "Enter");
      }
      cox.ticks(wait);
      await stopCalledOff();
      run(mover, 12);
      const { raid } = party;
      const message = `stopped ${wait} ticks after the click`;
      assert.deepEqual([inside(raid, mover), raid.arriving, cox.amount(mover, WHIP), cox.amount(mover, RAID_ITEM)], [true, null, 1, 0], message);
      if (wait < 3) assert.equal(ticksOf(mover, Protocol.encodeWidgetOpenSub(SLOT, POINTS)).length, 1, `${message}: the overlay`);
      if (way === "Reload") assert.deepEqual([outside(second), marked(second), cox.amount(second, WHIP), cox.amount(second, RAID_ITEM)], [true, false, 1, 0], message);
      cox.give(mover, RAID_ITEM);
      raid.leave(mover.player);
      cox.ticks(6);
      assert.deepEqual([outside(mover), marked(mover), cox.amount(mover, WHIP), cox.amount(mover, RAID_ITEM)], [true, false, 1, 0], `${message}: out again`);
      cox.Parties.disband(party);
      cox.ticks(6);
    }
  });
}

test("a second raider stopped on the way in stays out with everything, and the raid goes on", async (t) => {
  const leave = { type: "friends_chat_action", action: { action: "leave" } };
  const ways = {
    "moved away": ({ player }) => player.moveTo(new cox.core.Location(3213, 3424, 0)),
    "out of the channel": ({ connection }) => connection.dispatch([leave]),
    "dead": ({ player }) => { player.setHitpoints(0); player.appendDeath(); },
    "shoved": (client) => shove(client),
    "logged out": (client) => cox.logout(client),
  };
  for (const [how, stop] of Object.entries(ways)) {
    for (const wait of [1, 2]) {
      const { party, clients: [leader, second] } = await cox.party(t, 2, { begin: false });
      const { raid } = party;
      second.player.setAttribute(cox.Shared.ATTR.WARNED, true);
      raid.leave(second.player);
      cox.ticks(6);
      cox.give(second, WHIP);
      const { door, beside } = entrance();
      cox.place(second, beside);
      await cox.clickObject(second, door, "Enter");
      cox.ticks(wait);
      await stop(second);
      cox.ticks(DEATH);
      const message = `${how} ${wait} ticks after the click`;
      assert.deepEqual([names(raid), raid.destroyed, raid.arriving], [[leader.name], false, null], message);
      const now = how === "logged out" ? cox.comeBack(second) : second;
      assert.deepEqual([marked(now), raid.map.contains(now.player.getLocation()), cox.amount(now, WHIP)], [false, false, 1], message);
      cox.Parties.disband(party);
      cox.ticks(6);
    }
  }
});

test("a click on the entrance that never lands tells nobody", async (t) => {
  const { party, clients: [leader, second] } = await cox.party(t, 2, { begin: false });
  party.raid.destroy("empty");
  cox.ticks(6);
  const { door, beside } = entrance();
  leader.player.setAttribute(cox.Shared.ATTR.WARNED, true);
  cox.place(leader, beside);
  cox.place(second, beside);
  sent.set(second.player.getSession(), []);
  await cox.clickObject(leader, door, "Enter");
  run(leader, 6, (at) => { if (at === 1) leader.player.moveTo(new cox.core.Location(3213, 3424, 0)); });
  assert.deepEqual([!party.raid, called(second)], [true, [[], []]]);
  const notices = sent.get(second.player.getSession()).filter(([, frame]) => frame.includes(INVITED));
  assert.equal(notices.length, 0);
});

for (const areaFirst of [false, true]) {
  test(`shutdown after a second-tick Reload pickup preserves the destination (${areaFirst ? "area left before relocation" : "still inside"})`, async (t) => {
    const { leader, raid } = await asked(t);
    cox.give(leader, RAID_ITEM);
    await answer(leader);
    cox.ticks(1);
    const [x, y] = cox.at(leader);
    await leader.connection.dispatch([{ type: "ground_item_action", itemId: RAID_ITEM, x, y, option: "Take" }]);
    cox.ticks(1);
    assert.deepEqual([raid.map.contains(leader.player.getLocation()), cox.amount(leader, RAID_ITEM)], [true, 1]);
    if (areaFirst) {
      raid.map.leave(leader.player, false);
      leader.player.moveTo(new cox.core.Location(3213, 3424, 0));
      assert.deepEqual([leader.player.getAttribute(cox.Shared.ATTR.INSIDE) != null, cox.amount(leader, RAID_ITEM)], [false, 0]);
    }
    const { PLAYER_PERSISTENCE: persistence } = require("../dist/game/GameConstants").GameConstants;
    require("../dist/game/World").World.savePlayers("shutdown");
    await persistence.flush();
    const save = persistence.save;
    persistence.save = () => {};
    try { await cox.logout(leader); } finally { persistence.save = save; }
    const back = cox.comeBack(leader);
    assert.deepEqual([cox.at(back), marked(back), cox.amount(back, RAID_ITEM), cox.amount(back, WHIP)],
      [areaFirst ? [3213, 3424, 0] : [1246, 3558, 0], false, 0, 1]);
  });
}

test("rsprox 2528 t519-529, t557-567, t611-619: a quick reload still has the counts that fall due before the next raid", async (t) => {
  // Ticks from one landing to the next, and those of them (from the first landing) on which the counts are full.
  for (const [gap, full] of [[7, []], [8, []], [9, [8]], [10, [8, 9]]]) {
    const { party, leader } = await asked(t);
    await answer(leader);
    cox.ticks(3);
    const first = party.raid;
    assert.equal(inside(first, leader), true);
    const seen = [];
    const note = (at) => { if (counts(leader).join() === `1,1,${leader.player.getSkillManager().getCombatLevel()}`) seen.push(at); };
    const [steps] = cox.room(first, "RAID_START").templateObjects(STEPS);
    leader.player.moveTo(cox.beside(first, steps));
    for (let at = 1; at <= gap + 1; at++) {
      if (at === 2) await cox.clickObject(leader, steps, "Reload");
      if (at === gap - 2) await answer(leader);
      cox.ticks(1);
      // The landing tick keeps what the last raid showed, and the HUD's mount a tick later clears it (t528, t529).
      if (at < gap) note(at);
      if (at === gap) assert.deepEqual(counts(leader), gap > 8 ? [1, 1, leader.player.getSkillManager().getCombatLevel()] : [0, 0, 0], "old counts through landing");
      if (at === gap) assert.deepEqual([party.raid !== first, inside(party.raid, leader)], [true, true], `${gap} ticks on`);
      if (at === gap + 1) assert.deepEqual(counts(leader), [0, 0, 0], `${gap} ticks on`);
    }
    assert.deepEqual(seen, full, `${gap} ticks from landing to landing`);
  }
});
