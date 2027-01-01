// Run after `yarn build`: node --test tests/theatre-falling-at-win.test.cjs
// A Theatre of Blood room won while somebody is falling in its fight: a death like any other, for the counts, the chat and the tasks.
const h = require("./helpers/theatre-raid.cjs")("theatre-falling-at-win");
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Shared, FULL, again, fight, hitpoints, reconnect, ticks } = h;
// Assertions compare names, ids and numbers: printing a player or a raid that differs takes gigabytes.

/** Every death `client` is told of from now on: whose, and the count. */
function watchDeaths(t, client) {
  const told = [];
  const send = client.player.sendMessage.bind(client.player);
  t.mock.method(client.player, "sendMessage", (line) => {
    const [, who, count] = /^(.*?) ha(?:ve|s) died\. Death count: (\d+)/.exec(String(line).replace(/<[^>]*>/g, "")) ?? [];
    if (who) told.push([who, +count]);
    return send(line);
  });
  return told;
}

/** What asks about a raider's deaths: their own count, the room's supply points, the tasks, the raid's record. */
const counted = (raid, room, { player }) => [raid.member(player).deaths, raid.member(player).roomStats(room.key).deaths];

for (const key of ["BLOAT", "SOTETSEG", "VERZIK"]) {
  test(`${key}: whoever is falling as the room is won has died in it, once, and gets up with the others`, async (t) => {
    // rsprox.net 1852: no hitpoints left at t1099, the Bloat beaten at t1102, "You have died." at t1108.
    // The first falls `fell` ticks before the win, up to one who is in the jail by then, and the second as it comes: too late to count.
    for (let fell = 1; fell <= 11; fell++) {
      const when = `fell ${fell} ticks before the win`;
      const { raid, room, party } = await fight(t, 3, key);
      if (key === "VERZIK") room.start();
      t.mock.method(room, "tick", () => {});
      const [alive, dying, late] = party;
      const told = party.map((client) => watchDeaths(t, client));
      let asPointsAreGiven = null;
      const grant = raid.grantSupplyPoints.bind(raid);
      t.mock.method(raid, "grantSupplyPoints", (...args) => { asPointsAreGiven = counted(raid, room, dying); return grant(...args); });
      const completed = [];
      const api = Shared.api();
      const emit = api.emitCustomEvent.bind(api);
      const spy = t.mock.method(api, "emitCustomEvent", (name, event) => { if (name === "tob:completed") completed.push(event.deaths); return emit(name, event); });
      Shared.damage(dying.player, FULL);
      ticks(fell);
      assert.equal(hitpoints(dying) === 0 || raid.member(dying.player).jailed, true, when);
      Shared.damage(late.player, FULL);
      room.complete();
      spy.mock.restore();
      assert.deepEqual([counted(raid, room, dying), counted(raid, room, late), counted(raid, room, alive)], [[1, 1], [0, 0], [0, 0]], when);
      assert.deepEqual([raid.hadDeath, room.anyDeath, raid.taskLive("Perfect Theatre"), raid.deaths], [true, true, false, 1], when);
      if (key === "VERZIK") assert.deepEqual(completed, [1, 1, 1], `${when}: a death in the raid each of them has completed`);
      else assert.deepEqual(asPointsAreGiven, [1, 1], `${when}: before the supply points`);
      ticks(12);
      assert.deepEqual([dying, late].map((client) => [hitpoints(client), raid.member(client.player).jailed, !!client.player.isDyingReturn(), client.player.getMovementQueue().blockMovement]),
        [[FULL, false, false, false], [FULL, false, false, false]], when);
      assert.deepEqual([counted(raid, room, dying), counted(raid, room, late), raid.deaths], [[1, 1], [0, 0], 1], `${when}: once`);
      const name = Shared.displayName(dying.player);
      assert.deepEqual(told, [[[name, 1]], [["You", 1]], [[name, 1]]], `${when}: told once`);
      for (const { player } of party) raid.leave(player, "");
      ticks(4);
    }
  });
}

test("two falling as a room is won have both died in it, and the next death is the next room's", async (t) => {
  const { raid, room, party } = await fight(t, 3, "BLOAT");
  t.mock.method(room, "tick", () => {});
  const [, first, second] = party;
  const told = watchDeaths(t, first);
  Shared.damage(first.player, FULL);
  ticks(2);
  Shared.damage(second.player, FULL);
  ticks(2);
  room.complete();
  assert.deepEqual([counted(raid, room, first), counted(raid, room, second), raid.deaths], [[1, 1], [1, 1], 2]);
  ticks(12);
  const next = again(raid, party, "XARPUS");
  t.mock.method(next, "tick", () => {});
  Shared.damage(first.player, FULL);
  ticks(12);
  assert.deepEqual([raid.member(first.player).jailed, raid.member(first.player).deaths, counted(raid, next, first)[1], raid.deaths], [true, 2, 1, 3]);
  // The raid's deaths, whoever's: each told as they get up (rsprox.net 1833 t6642 and t6643: 1, then 2, the room won at t6640).
  assert.deepEqual(told, [["You", 1], [Shared.displayName(second.player), 2], ["You", 3]]);
});

test("one who loses the connection while falling as the room is won has died once, also in the next room", async (t) => {
  const { raid, room, party: [alive, falling] } = await fight(t, 2, "BLOAT");
  t.mock.method(room, "tick", () => {});
  Shared.damage(falling.player, FULL);
  ticks(2);
  room.complete();
  const back = await reconnect(falling);
  assert.deepEqual([raid.players.includes(back.player), counted(raid, room, back), raid.deaths], [true, [1, 1], 1]);
  const told = watchDeaths(t, back);
  const next = again(raid, [alive, back], "XARPUS");
  t.mock.method(next, "tick", () => {});
  Shared.damage(back.player, FULL);
  ticks(12);
  assert.deepEqual([counted(raid, next, back), raid.deaths, told], [[2, 1], 2, [["You", 2]]]);
});

test("in Entry Mode too, and the last one standing falling as well", async (t) => {
  const { raid, room, party } = await fight(t, 2, "BLOAT", "entry");
  t.mock.method(room, "tick", () => {});
  for (const { player } of party) Shared.damage(player, FULL);
  ticks(3);
  room.complete();
  ticks(14);
  assert.deepEqual([raid.room === room, room.isCompleted(), !!raid.failed], [true, true, false], "won, with no second try");
  assert.deepEqual(party.map((client) => [counted(raid, room, client), hitpoints(client)]), party.map(() => [[1, 1], FULL]));
});
