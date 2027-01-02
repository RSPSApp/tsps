// Run after `yarn build`: node --test tests/theatre-deaths-and-jail.test.cjs
// A death in a Theatre of Blood fight: how long it takes, which cell the dead wait in, and the count the chat gives.
const h = require("./helpers/theatre-raid.cjs")("theatre-deaths-and-jail");
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Shared, FULL, OUTSIDE, again, at, fight, hitpoints, reconnect, stand, ticks } = h;
// Assertions compare names, ids and numbers: printing a player or a raid that differs takes gigabytes.

const FALL = 836;
/** Captured (rsprox.net 1764, 1837 and 1852), in the order they fill, each set in its instance by where the room's others get up. */
const RECORDED = {
  MAIDEN: [[3166, 4460, 0], [3167, 4460, 0], [3166, 4433, 0], [3167, 4433, 0]],
  BLOAT: [[3295, 4459, 0]],
  NYLOCAS: [[3287, 4254, 0], [3290, 4257, 0], [3301, 4257, 0]],
  SOTETSEG: [[3270, 4314, 0], [3289, 4314, 0], [3270, 4313, 0], [3289, 4313, 0]],
  XARPUS: [[3157, 4391, 1], [3183, 4391, 1]],
  VERZIK: [[3161, 4325, 0], [3177, 4325, 0], [3159, 4325, 0]],
};

/** What `client` is told of deaths and shown of their own from now on, by the tick: lines without their colours, animations by id. The refreshment only as the filtered line it is. */
function watch(t, client, from = Shared.cycle()) {
  const lines = [];
  const restored = [];
  const animations = [];
  const { player } = client;
  const [send, animate] = [player.sendMessage.bind(player), player.performAnimation.bind(player)];
  t.mock.method(player, "sendMessage", (line) => {
    const text = String(line).replace(/<[^>]*>/g, "");
    if (/ died\. |Oh dear/.test(text)) lines.push([Shared.cycle() - from, text]);
    if (/^The Vampyres/.test(text)) restored.push([Shared.cycle() - from, text.split(" ").slice(0, 3).join(" ")]);
    return send(line);
  });
  const sender = player.getPacketSender();
  const sendTyped = sender.sendTypedMessage.bind(sender);
  t.mock.method(sender, "sendTypedMessage", (type, line, ...rest) => {
    if (type === h.core.ChatType.SPAM && /^You feel refreshed/.test(line)) restored.push([Shared.cycle() - from, "You feel refreshed"]);
    return sendTyped(type, line, ...rest);
  });
  t.mock.method(player, "performAnimation", (animation) => { animations.push([Shared.cycle() - from, animation.getId()]); return animate(animation); });
  return { lines, restored, animations };
}

/** Ticks until `client` is moved, at most 15. */
function untilMoved(client) {
  const stood = String(at(client));
  for (let tick = 1; tick <= 15; tick++) {
    ticks(1);
    if (String(at(client)) !== stood) return tick;
  }
  return null;
}

/** The fight, with nothing in the room doing anything of its own. */
async function quiet(t, size, key, mode) {
  const { raid, room, party } = await fight(t, size, key, mode);
  if (key === "VERZIK") room.start();
  t.mock.method(room, "tick", () => {});
  return { raid, room, party };
}

const fall = (...clients) => { for (const { player } of clients) Shared.damage(player, FULL); };

test("a death takes eight ticks to the jail, one of them after the usual four of the fall", async (t) => {
  // rsprox.net 3299 t733 (revision 234): no hitpoints left, the fall three ticks later, the cell and the line eight ticks later.
  for (const mode of ["normal", "hard", "entry"]) {
    const { raid, party: [alive, dying] } = await quiet(t, 2, "MAIDEN", mode);
    fall(dying);
    ticks(1);
    assert.equal(hitpoints(dying), 0, mode);
    const shown = watch(t, dying);
    assert.equal(untilMoved(dying), 8, mode);
    assert.deepEqual([at(dying), raid.member(dying.player).jailed], [RECORDED.MAIDEN[0], true], mode);
    assert.deepEqual(shown.animations.filter(([, id]) => id === FALL), [[3, FALL]], mode);
    assert.deepEqual(shown.lines, [[8, "You have died. Death count: 1."]], mode);
    raid.leave(alive.player, "");
    raid.leave(dying.player, "");
    ticks(4);
  }
});

test("a death elsewhere still takes seven", async (t) => {
  const { raid, party: [, dying] } = await quiet(t, 2, "MAIDEN");
  raid.leave(dying.player, "");
  ticks(5);
  assert.deepEqual(at(dying), OUTSIDE);
  t.mock.method(dying.player, "getArea", () => null);
  fall(dying);
  ticks(1);
  assert.equal(hitpoints(dying), 0);
  assert.equal(untilMoved(dying), 7);
});

for (const [key, recorded] of Object.entries(RECORDED)) {
  test(`${key}: the dead fill the cells in the recorded order, and each has their own`, async (t) => {
    const { raid, room, party } = await quiet(t, 5, key);
    const cells = Shared.ROOMS[key].jails.map((cell) => [cell.x, cell.y, cell.z ?? 0]);
    assert.deepEqual(cells.slice(0, recorded.length), recorded);
    assert.equal(new Set(cells.map(String)).size, cells.length);
    const dead = party.slice(1);
    for (const client of dead) { fall(client); ticks(1); }
    ticks(10);
    assert.deepEqual(dead.map(at), cells.slice(0, 4));
    assert.deepEqual(dead.map(({ player }) => raid.member(player).jailed), [true, true, true, true]);
    assert.equal(room.isStarted(), true, "the fifth fights on");
  });
}

test("two who die on the same tick don't share a cell", async (t) => {
  const { party } = await quiet(t, 3, "SOTETSEG");
  fall(...party.slice(1));
  ticks(11);
  assert.deepEqual(party.slice(1).map(at).sort(), RECORDED.SOTETSEG.slice(0, 2).sort());
});

test("a cell left empty is the next one's, and a new room's fill from the first again", async (t) => {
  // rsprox.net 1852: Verzik's third cell, its raider gone at t7866, took the next to die at t8139.
  const { raid, party } = await quiet(t, 5, "VERZIK");
  const [alive, first, second, third, last] = party;
  for (const client of [first, second, third]) { fall(client); ticks(1); }
  ticks(10);
  assert.deepEqual([first, second, third].map(at), RECORDED.VERZIK);
  raid.leave(second.player, "");
  ticks(5);
  fall(last);
  ticks(11);
  assert.deepEqual(at(last), RECORDED.VERZIK[1]);
  // One who comes back from a lost connection waits in a cell nobody else is in.
  const back = await reconnect(first);
  assert.deepEqual([at(back), raid.member(back.player).jailed], [RECORDED.VERZIK[0], true]);
  assert.equal(new Set([back, third, last].map((client) => String(at(client)))).size, 3);
  raid.room.complete();
  ticks(2);
  const next = again(raid, [alive, back], "XARPUS");
  t.mock.method(next, "tick", () => {});
  fall(back);
  ticks(11);
  assert.deepEqual(at(back), RECORDED.XARPUS[0]);
});

test("with more dead than cells the raid is lost, and nobody is left without one", async (t) => {
  // Ours: the Maiden's recorded cells are four, and a fifth to die in one fight ends it three ticks later.
  const { raid, party } = await quiet(t, 5, "MAIDEN");
  for (const client of party) { fall(client); ticks(1); }
  ticks(9);
  assert.deepEqual(party.map(at), [...RECORDED.MAIDEN, RECORDED.MAIDEN[0]]);
  ticks(12);
  assert.deepEqual([raid.failed, party.map(at)], [true, party.map(() => OUTSIDE)]);
});

test("the chat counts the raid's deaths, whoever died, over its rooms", async (t) => {
  // rsprox.net 1852: one raider's 1 (t835), another's 2 (t846), the first's 3 (t1082, the next room), "You" 4 (t1108).
  const { raid, room, party } = await quiet(t, 3, "MAIDEN");
  const [alive, first, second] = party;
  const told = watch(t, alive).lines;
  const own = watch(t, first).lines;
  fall(first);
  ticks(2);
  fall(second);
  ticks(12);
  room.complete();
  ticks(2);
  const next = again(raid, party, "BLOAT");
  t.mock.method(next, "tick", () => {});
  fall(first);
  ticks(12);
  const [one, two] = [first, second].map(({ player }) => Shared.displayName(player));
  assert.deepEqual(told.map(([, line]) => line), [`${one} has died. Death count: 1.`, `${two} has died. Death count: 2.`, `${one} has died. Death count: 3.`]);
  assert.deepEqual(own.map(([, line]) => line), ["You have died. Death count: 1.", `${two} has died. Death count: 2.`, "You have died. Death count: 3."]);
  assert.deepEqual([raid.deaths, ...party.map(({ player }) => raid.member(player).deaths)], [3, 0, 2, 1], "each keeps their own for the rest");
});

test("the raid's deaths stay counted when a dead raider is gone", async (t) => {
  const { raid, party: [alive, gone, last] } = await quiet(t, 3, "MAIDEN");
  const told = watch(t, alive).lines;
  fall(gone);
  ticks(11);
  raid.leave(gone.player, "");
  ticks(5);
  assert.deepEqual([raid.players.includes(gone.player), raid.deaths], [false, 1]);
  fall(last);
  ticks(11);
  assert.deepEqual(told.map(([, line]) => line).at(-1), `${Shared.displayName(last.player)} has died. Death count: 2.`);
});

/** What `client`'s screen says as it fades in from now on, by the tick; "red" before it as it turns red. */
function watchScreen(t, client, from = Shared.cycle()) {
  const shown = [];
  const sender = client.player.getPacketSender();
  const send = sender.sendClientScript.bind(sender);
  t.mock.method(sender, "sendClientScript", (id, ...args) => {
    if (id === Shared.SCRIPT.FADE) shown.push([Shared.cycle() - from, args.at(-1)]);
    if (id === Shared.SCRIPT.FADE_RED) shown.push([Shared.cycle() - from, "red", args.at(-1)]);
    return send(id, ...args);
  });
  return shown;
}

/** Whether `client` is among the dead, held where they are, and has been counted as dead by the raid. */
const state = (raid, client) => [at(client), raid.member(client.player).jailed, client.player.getMovementQueue().blockMovement];
const UP = { BLOAT: Object.values(Shared.ROOMS.BLOAT.getUp) };
const WAIT = "If your party survives the wave, you will respawn.";
const RELEASED = "The wave ended, so you're released.";

/** `client` came in so long ago that their next third tick, on which a won room lets them out, is `n` ticks from now. */
const beat = (raid, client, n) => { raid.member(client.player).arrivedAt = Shared.cycle() + n - 1 - 300; };

test("the end of the wave lets each of the dead out on their own third tick, and their screen says so", async (t) => {
  // rsprox.net 1852: won at t1933, one out at t1934 and two at t1935; 1837 t3044, on the tick of the win.
  const { raid, room, party: [alive, ...dead] } = await quiet(t, 4, "BLOAT");
  const came = raid.member(alive.player).arrivedAt;
  assert.ok(came > 0);
  dead.forEach((client, i) => { raid.member(client.player).arrivedAt = came + i; });
  fall(...dead);
  ticks(10);
  assert.deepEqual(dead.map((client) => raid.member(client.player).jailed), [true, true, true]);
  const screens = [...dead, alive].map((client) => watchScreen(t, client));
  room.complete();
  const won = Shared.cycle();
  const out = dead.map(() => null);
  for (let after = 0; after < 5; after++) {
    if (after > 0) ticks(1);
    dead.forEach((client, i) => { if (out[i] === null && !raid.member(client.player).jailed) out[i] = after; });
  }
  assert.deepEqual([...out].sort(), [0, 1, 2]);
  assert.deepEqual(out.map((after, i) => (won + after - came - i) % 3), [1, 1, 1]);
  assert.deepEqual(dead.map((client) => state(raid, client)), dead.map(() => [UP.BLOAT, false, false]));
  assert.deepEqual(screens, [...out.map((after) => [[after, RELEASED]]), []]);
  // The same third tick in the next room, and after a lost connection.
  again(raid, [alive, ...dead], "NYLOCAS");
  await reconnect(alive);
  assert.deepEqual([...raid.members.values()].map(({ arrivedAt }) => arrivedAt).sort(), [came, came, came + 1, came + 2]);
});

test("a death that ends after the win goes by the first free cell, until their next third tick", async (t) => {
  // rsprox.net 1852: no hitpoints left at t1099, won at t1102, the cell and the line at t1108, out at t1110. 1833: in the cell on
  // a third tick of their own, t6643, and out at the next, t6646.
  for (const wait of [1, 2, 3]) {
    const { raid, room, party: [, dead, dying] } = await quiet(t, 3, "BLOAT");
    fall(dead);
    ticks(6);
    fall(dying);
    ticks(1);
    const screen = watchScreen(t, dying);
    const { lines, restored } = watch(t, dying);
    ticks(3);
    beat(raid, dead, 1);
    beat(raid, dying, 4 + wait + 1);
    room.complete();
    for (let tick = 0; tick < 4; tick++) {
      assert.equal(hitpoints(dying), 0, "none until they are in the cell");
      ticks(1);
    }
    assert.deepEqual([dead, dying].map((client) => raid.member(client.player).jailed), [false, false]);
    ticks(1);
    assert.deepEqual([state(raid, dying), hitpoints(dying)], [[RECORDED.BLOAT[0], true, true], FULL], "the other's cell is free again");
    ticks(wait - 1);
    assert.deepEqual(state(raid, dying), [RECORDED.BLOAT[0], true, true]);
    ticks(1);
    assert.deepEqual([state(raid, dying), screen], [[UP.BLOAT, false, false], [[7, "red", WAIT], [9, WAIT], [8 + wait, RELEASED]]]);
    ticks(2);
    assert.deepEqual(lines.filter(([, line]) => /^(You|Oh)/.test(line)), [[8, "You have died. Death count: 2."]]);
    assert.deepEqual(restored, [[9, "You feel refreshed"], [9, "The Vampyres are"]]);
    assert.deepEqual([raid.deaths, raid.member(dying.player).deaths, raid.failed], [2, 1, false]);
  }
});

test("the screen turns red a tick before the cell and clears a tick after it; in the others' panels the slot stays at 1 until the cell", async (t) => {
  // rsprox.net 1852: red at t1107, the cell at t1108, clear at t1109.
  const { raid, party: [alive, dead] } = await quiet(t, 2, "BLOAT");
  ticks(2);
  const screen = watchScreen(t, dead);
  const slots = [];
  const from = Shared.cycle();
  const sender = alive.player.getPacketSender();
  const sendVarbit = sender.sendVarbit.bind(sender);
  t.mock.method(sender, "sendVarbit", (id, value) => { if (id === Shared.VARBIT.SLOT_BASE + raid.players.indexOf(dead.player)) slots.push([Shared.cycle() - from, value]); return sendVarbit(id, value); });
  fall(dead); // on the next tick
  ticks(12);
  assert.deepEqual(screen, [[8, "red", WAIT], [10, WAIT]]);
  assert.deepEqual(slots.map(([, value]) => value), [1, 30]);
  assert.equal(slots[1][0] >= 9, true, `30 at ${slots[1][0]}`);
});

test("one falling at the win who is gone before the cell has the win's restore as they come back", async (t) => {
  for (const into of [0, 3]) {
    const { raid, room, party: [, dying] } = await quiet(t, 2, "BLOAT");
    dying.player.setSpecialPercentage(10);
    fall(dying);
    ticks(4);
    room.complete();
    ticks(into);
    const back = await reconnect(dying);
    ticks(3);
    assert.deepEqual([raid.players.includes(back.player), hitpoints(back), back.player.getSpecialPercentage(), raid.member(back.player).restoreOwed], [true, FULL, 100, false], `${into}`);
  }
});

test("a blow a league relic calls off doesn't turn the screen red early in the fall after it", async (t) => {
  for (const before of [2, 5]) {
    const { raid, party: [, dying] } = await quiet(t, 2, "BLOAT");
    let deaths = 0;
    const beforeDeath = PM.emitPlayerBeforeDeath;
    t.mock.method(PM, "emitPlayerBeforeDeath", function (death, ...rest) {
      const result = beforeDeath.call(this, death, ...rest);
      if (death.player !== dying.player || deaths++ > 0) return result;
      dying.player.setHitpoints(1); // as Last Stand does
      return true;
    });
    fall(dying);
    ticks(before);
    assert.deepEqual([deaths, hitpoints(dying) > 0], [1, true], "called off");
    const screen = watchScreen(t, dying);
    fall(dying);
    ticks(11);
    assert.deepEqual([deaths, raid.member(dying.player).jailed, screen], [2, true, [[8, "red", WAIT], [10, WAIT]]], `${before} ticks before`);
  }
});

test("what a relic says of a death comes a tick before the raid's own line (rsprox.net 1764, 1779, 1837, 1852 and 3299: 18 of 18)", async (t) => {
  const { party: [, dying] } = await quiet(t, 2, "BLOAT");
  const said = [];
  let tick = 0;
  const emit = PM.emitCustomEvent;
  t.mock.method(PM, "emitCustomEvent", function (name, event, ...rest) {
    if (name === "player:death-announce" && event.player === dying.player) said.push(["announced", tick]);
    return emit.call(this, name, event, ...rest);
  });
  const send = dying.player.sendMessage.bind(dying.player);
  t.mock.method(dying.player, "sendMessage", (line) => {
    if (String(line).startsWith("You have died.")) said.push(["died", tick]);
    return send(line);
  });
  fall(dying);
  ticks(1);
  assert.equal(hitpoints(dying), 0);
  for (tick = 1; tick <= 11; tick++) ticks(1);
  assert.deepEqual(said, [["announced", 7], ["died", 8]]);
});

test("a developer's ::tobroom as somebody falls clears their red screen", async (t) => {
  const { raid, party: [, falling] } = await quiet(t, 2, "BLOAT");
  const screen = watchScreen(t, falling);
  fall(falling);
  ticks(8);
  assert.deepEqual(screen, [[8, "red", WAIT]]);
  raid.buildRoom("XARPUS");
  for (const player of [...raid.players]) raid.follow(player);
  ticks(5);
  assert.deepEqual([raid.member(falling.player).jailed, screen.length > 1, screen.at(-1).includes("red")], [false, true, false]);
});

test("a raider moved out of the Theatre as they fall keeps no red screen, and is owed nothing of the win", async (t) => {
  const [x, y, z] = OUTSIDE;
  for (const won of [false, true]) {
    for (const on of [5, 8]) {
      const { raid, room, party: [, falling] } = await quiet(t, 2, "BLOAT");
      const screen = watchScreen(t, falling);
      fall(falling);
      ticks(3);
      if (won) room.complete();
      ticks(on - 3);
      assert.deepEqual(screen, on === 8 ? [[8, "red", WAIT]] : [], "red from the eighth tick on");
      stand(falling, { x, y, z });
      ticks(12);
      const member = raid.member(falling.player);
      assert.deepEqual([member.jailed, screen.some((shown) => shown.includes("red")) && screen.at(-1).includes("red")], [false, false], `${won} ${on}`);
      assert.deepEqual([member.redScreen, member.fellAtWin, member.restoreOwed], [false, null, false]);
    }
  }
});

test("a developer's ::tobroom doesn't leave anybody in the cell of a room that is never won", async (t) => {
  const { raid, party: [alive, dead] } = await quiet(t, 2, "BLOAT");
  fall(dead);
  ticks(12);
  assert.equal(raid.member(dead.player).jailed, true);
  raid.buildRoom("XARPUS");
  for (const player of [...raid.players]) raid.follow(player);
  ticks(5);
  assert.deepEqual([raid.member(dead.player).jailed, dead.player.getMovementQueue().blockMovement, at(dead)[2]], [false, false, at(alive)[2]]);
});

/** One of two dying as the Bloat is beaten, in the cell for three ticks more. */
async function inTheCellAfterTheWin(t) {
  const { raid, room, party } = await quiet(t, 2, "BLOAT");
  fall(party[1]);
  ticks(4);
  room.complete();
  ticks(5);
  assert.deepEqual([state(raid, party[1]), room.isCompleted()], [[RECORDED.BLOAT[0], true, true], true]);
  beat(raid, party[1], 3);
  return { raid, room, alive: party[0], dying: party[1] };
}

test("one gone from the cell after the win is alive as they come back, and isn't charged again", async (t) => {
  const { raid, dying } = await inTheCellAfterTheWin(t);
  const charged = [];
  const api = Shared.api();
  const emit = api.emitCustomEvent.bind(api);
  t.mock.method(api, "emitCustomEvent", (name, event) => { if (/unsafe-death|player-died/.test(name)) charged.push(name); return emit(name, event); });
  const back = await reconnect(dying);
  ticks(4);
  assert.deepEqual([raid.players.includes(back.player), state(raid, back).slice(1), hitpoints(back), raid.member(back.player).deaths, raid.deaths, charged], [true, [false, false], FULL, 1, 1, []]);
});

test("one gone from the cell after the win loses nothing if the raid is over before they are back", async (t) => {
  for (const goesOn of [false, true]) {
    const { raid, alive, dying } = await inTheCellAfterTheWin(t);
    if (goesOn) {
      raid.buildRoom("NYLOCAS"); // the passage, used at once
      raid.arrive(alive.player, raid.room);
    }
    dying.player.getInventory().adds(4151, 1);
    const back = await reconnect(dying, () => { raid.leave(alive.player, ""); ticks(4); });
    ticks(4);
    assert.deepEqual([raid.players.includes(back.player), at(back), back.player.getInventory().getAmount(4151)], [false, OUTSIDE, 1], `${goesOn}`);
  }
});

test("the party goes on, or the raider leaves, while they wait in the cell after the win", async (t) => {
  const { raid, alive, dying } = await inTheCellAfterTheWin(t);
  const next = again(raid, [alive], "NYLOCAS");
  t.mock.method(next, "tick", () => {});
  ticks(3);
  assert.deepEqual([state(raid, dying).slice(1), raid.member(dying.player).roomKey, next.isStarted()], [[false, false], "NYLOCAS", true]);
  const other = await inTheCellAfterTheWin(t);
  other.raid.leave(other.dying.player, "");
  ticks(5);
  assert.deepEqual([at(other.dying), other.dying.player.getMovementQueue().blockMovement], [OUTSIDE, false]);
});

test("one gone from the cell after the win isn't among the dead of the next fight", async (t) => {
  const { raid, alive, dying } = await inTheCellAfterTheWin(t);
  const next = again(raid, [alive], "NYLOCAS");
  t.mock.method(next, "tick", () => {});
  assert.deepEqual([next.isStarted(), raid.member(dying.player).jailed], [true, true], "still in the cell");
  const back = await reconnect(dying);
  assert.deepEqual([raid.players.includes(back.player), raid.member(back.player).jailed, raid.deaths], [true, false, 1]);
  assert.ok(back.player.getHitpoints() > 0 && !back.player.getMovementQueue().blockMovement);
});

test("a server stop finishes a death from any of its ticks", async (t) => {
  for (let into = 1; into <= 8; into++) {
    const { raid, party: [alive, dying] } = await quiet(t, 2, "MAIDEN");
    fall(dying);
    ticks(into);
    const shown = watch(t, dying);
    const { deathTask } = dying.player;
    assert.deepEqual([deathTask.countsAtShutdown(), deathTask.finishForShutdown()], [true, true], `${into} ticks in`);
    assert.deepEqual([at(dying), raid.member(dying.player).jailed, raid.deaths], [RECORDED.MAIDEN[0], true, 1], `${into} ticks in`);
    assert.equal(shown.animations.filter(([, id]) => id === FALL).length, into < 4 ? 1 : 0, `${into} ticks in`);
    raid.leave(alive.player, "");
    raid.leave(dying.player, "");
    ticks(4);
  }
});
