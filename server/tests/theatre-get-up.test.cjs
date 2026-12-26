// Run after `yarn build`: node --test tests/theatre-get-up.test.cjs
// Where the raiders who died in a Theatre of Blood room get up once the others have won it.
const h = require("./helpers/theatre-raid.cjs")("theatre-get-up");
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Shared, FULL, again, at, fight, hitpoints, reconnect, ticks } = h;

/** Captured (rsprox.net 1758, 1764, 1833, 1837, 1852 and 3299): everyone jailed gets up on the room's one tile. */
const UP = { BLOAT: [3281, 4447, 0], NYLOCAS: [3294, 4259, 0], SOTETSEG: [3280, 4305, 0], XARPUS: [3170, 4396, 1], VERZIK: [3168, 4310, 0] };
// Assertions compare names, ids and numbers: printing a player or a raid that differs takes gigabytes.

/** Two of three die in the room's fight; the third is kept alive to win it. */
async function twoDown(t, key) {
  const { raid, room, party } = await fight(t, 3, key);
  if (key === "VERZIK") room.start();
  const crossedFrom = party.map(({ player }) => raid.member(player).beforeBarrier);
  const [alive, ...dead] = party;
  t.mock.method(room, "tick", () => {}); // nothing else happens in the room meanwhile
  for (const { player } of dead) Shared.damage(player, FULL);
  for (let tick = 0; tick < 15 && dead.some(({ player }) => !raid.member(player).jailed); tick++) ticks(1);
  assert.deepEqual(dead.map(({ player }) => raid.member(player).jailed), [true, true], "both wait in the jail");
  return { raid, room, alive, dead, crossedFrom };
}

for (const [key, tile] of Object.entries(UP)) {
  test(`${key}: the jailed get up on the room's own tile, free to go`, async (t) => {
    const { raid, room, dead } = await twoDown(t, key);
    room.complete();
    ticks(1);
    assert.deepEqual(dead.map(at), [tile, tile]);
    assert.deepEqual(dead.map(({ player }) => [raid.member(player).jailed, player.isUntargetable()]), [[false, false], [false, false]]);
    assert.deepEqual(dead.map(hitpoints), [FULL, FULL]);
    assert.equal(Shared.floorFree(room.area, dead[0].player.getLocation()), true, "on the floor");
    const { player } = dead[0];
    const [x, y, z] = tile;
    const [dx, dy] = [[0, -1], [0, 1]].find((step) => player.getMovementQueue().canWalk(...step));
    h.core.PathFinder.calculateWalkRoute(player, x + dx, y + dy);
    ticks(2);
    assert.deepEqual(at(dead[0]), [x + dx, y + dy, z], "and walk");
  });
}

test("MAIDEN: no recording settles her room's tile, so they get up where they crossed in", async (t) => {
  const { room, dead, crossedFrom } = await twoDown(t, "MAIDEN");
  room.complete();
  ticks(1);
  assert.deepEqual(dead.map(at), crossedFrom.slice(1).map(({ x, y, z }) => [x, y, z]));
});

test("a death still under way as the room is won ends on the same tile", async (t) => {
  // rsprox.net 1852: no hitpoints left at t1099, the Bloat beaten at t1102, up at t1110.
  const { raid, room, party } = await fight(t, 2, "BLOAT");
  const [alive, dying] = party;
  t.mock.method(room, "tick", () => {});
  Shared.damage(dying.player, FULL);
  ticks(2);
  assert.deepEqual([hitpoints(dying), raid.member(dying.player).jailed], [0, false], "falling");
  room.complete();
  ticks(10);
  assert.deepEqual([at(dying), hitpoints(dying), raid.member(dying.player).jailed], [UP.BLOAT, FULL, false]);
  assert.equal(raid.players.includes(alive.player), true);
});

test("one who died in an earlier room and loses the connection in Verzik's fight gets up in her arena", async (t) => {
  const { raid, room, party } = await fight(t, 2, "MAIDEN");
  const [alive, second] = party;
  t.mock.method(room, "tick", () => {});
  Shared.damage(second.player, FULL);
  for (let tick = 0; tick < 15 && !raid.member(second.player).jailed; tick++) ticks(1);
  room.complete();
  ticks(1);
  assert.equal(raid.member(second.player).jailed, false, "up again at the Maiden");
  const verzik = again(raid, party, "VERZIK");
  t.mock.method(verzik, "tick", () => {});
  verzik.start();
  const back = await reconnect(second);
  assert.deepEqual([raid.players.includes(back.player), raid.member(back.player).jailed], [true, true], "back, in the jail");
  verzik.complete();
  ticks(1);
  assert.deepEqual([at(back), hitpoints(back)], [UP.VERZIK, FULL]);
  assert.equal(raid.players.includes(alive.player), true);
});
