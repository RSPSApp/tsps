// Run after `yarn build`: node --test tests/theatre-logout-death-counts.test.cjs
// A logout in a Theatre of Blood fight is a death (Wiki): also on the scoreboard and for the room's supply chest.
const h = require("./helpers/theatre-raid.cjs")("theatre-logout-death-counts");
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Shared, World, FULL, fight, reconnect, ticks } = h;

/** The deaths on a player's own side of the scoreboard. */
const onBoard = ({ player }, mode = "normal") => player.getAttribute("tob:stats")?.[mode]?.deaths ?? 0;
/** The deaths a raid's member has in its room, which the chest's grade goes by. */
const inRoom = (member, room) => member.roomStats(room.key).deaths;
const fall = ({ player }) => Shared.damage(player, FULL);

/** How many deaths the raid tells the plugins of, by name. */
function told(t) {
  const names = [];
  const emit = PM.emitCustomEvent;
  t.mock.method(PM, "emitCustomEvent", function (event, payload) {
    if (event === "tob:player-died") names.push(payload.player.getUsername());
    return emit.apply(this, arguments);
  });
  return names;
}

for (const mode of ["normal", "entry"]) {
  test(`a logout in the fight counts once on the scoreboard and in the room, ${mode}`, async (t) => {
    const { raid, room, party: [stays, leaves] } = await fight(t, 2, "MAIDEN", mode);
    const names = told(t);
    const member = raid.member(leaves.player);
    const back = await reconnect(leaves);
    assert.deepEqual(names, [leaves.username]);
    assert.equal(onBoard(back, mode), 1, "saved with the logout");
    assert.equal(inRoom(member, room), 1);
    assert.equal(raid.member(back.player), member, "the same member, back with the party");
    assert.deepEqual([onBoard(stays, mode), inRoom(raid.member(stays.player), room)], [0, 0]);
    assert.equal(raid.deaths, 1);
  });
}

test("a logout of one in the cell, or still falling, adds nothing to the death they had", async (t) => {
  const { raid, room, party: [, jailed, falling] } = await fight(t, 3, "MAIDEN");
  const names = told(t);
  fall(jailed);
  ticks(10);
  assert.equal(raid.member(jailed.player).jailed, true);
  assert.equal(onBoard(jailed), 1);
  const members = [jailed, falling].map(({ player }) => raid.member(player));
  const again = await reconnect(jailed);
  fall(falling);
  ticks(3);
  assert.equal(falling.player.isDyingReturn(), true);
  const back = await reconnect(falling);
  assert.deepEqual(names, [jailed.username, falling.username]);
  assert.deepEqual([onBoard(again), onBoard(back)], [1, 1]);
  assert.deepEqual(members.map((member) => inRoom(member, room)), [1, 1]);
  assert.equal(raid.deaths, 2);
});

test("a logout in a won room is no death", async (t) => {
  const { raid, room, party: [, leaves] } = await fight(t, 2, "MAIDEN");
  const names = told(t);
  const member = raid.member(leaves.player);
  room.complete();
  const back = await reconnect(leaves);
  assert.deepEqual(names, []);
  assert.deepEqual([onBoard(back), inRoom(member, room)], [0, 0]);
});

test("a kick in the fight is the raid's death, but not the player's on the scoreboard", async (t) => {
  const { raid, room, party: [, kicked] } = await fight(t, 2, "MAIDEN");
  const names = told(t);
  const member = raid.member(kicked.player);
  const { player } = kicked;
  player.requestLogout();
  ticks(2);
  assert.equal(World.getPlayerByName(kicked.username) ?? null, null);
  assert.deepEqual(names, []);
  assert.equal(onBoard(kicked), 0);
  assert.deepEqual([raid.deaths, inRoom(member, room)], [1, 1]);
});

for (const mode of ["normal", "entry"]) {
  test(`an escape crystal saves who logs out with one: no death on the scoreboard, ${mode}`, async (t) => {
    const { raid, party: [, leaves] } = await fight(t, 2, "MAIDEN", mode);
    const names = told(t);
    leaves.player.getInventory().adds(Shared.ITEM.ESCAPE_CRYSTAL, 1);
    const back = await reconnect(leaves);
    assert.deepEqual(names, []);
    assert.equal(onBoard(back, mode), 0);
    assert.equal(back.player.getInventory().contains(Shared.ITEM.ESCAPE_CRYSTAL), false, "used up");
    assert.equal(raid.players.includes(back.player), false, "outside");
  });
}
