// Run after `yarn build`: node --test tests/theatre-tornado-heal.test.cjs
// The tornadoes of Verzik's last phase: what she is healed when a tornado touches its player, and when something else
// kills them or they leave.
const h = require("./helpers/theatre-raid.cjs")("theatre-tornado-heal");
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Shared, FULL, OUTSIDE, at, crystal, fight, heal, hitpoints, stand, ticks } = h;

/** Two corners of the arena, away from her: a tornado starts 4 or 5 tiles from its player. */
const CORNERS = [{ x: 3156, y: 4305 }, { x: 3180, y: 4305 }];
// Assertions compare names, ids and numbers: printing a player or a raid that differs takes gigabytes.

/** Verzik below a fifth of her last phase, a tornado after each of two players, and no attack of hers. */
async function tornadoes(t) {
  const { raid, room, party } = await fight(t, 2, "VERZIK");
  const verzik = room.verzik;
  room.start();
  for (const phase of [2, 3]) {
    verzik.setHitpoints(0);
    for (let tick = 0; tick < 40 && (room.phase !== phase || room.transition); tick++) { ticks(1); heal(party); }
    assert.deepEqual([room.phase, room.transition], [phase, false]);
  }
  party.forEach((client, index) => stand(client, CORNERS[index]));
  verzik.setHitpoints(Math.floor(verzik.getMaxHitpoints() * 0.15));
  ticks(1);
  room.nextAttack = Infinity;
  const after = (client) => [...room.minions].find((minion) => minion.__tornado?.target === client.player);
  assert.deepEqual(party.map((client) => after(client) !== undefined), [true, true], "a tornado after each");
  // Every heal of hers by the room; what she regains by herself is left out.
  const healed = [];
  const { heal: healNpc } = Shared;
  t.mock.method(Shared, "heal", (npc, amount) => { if (npc === verzik) healed.push(amount); return healNpc(npc, amount); });
  return { raid, party, verzik, after, healed };
}

/** Until none of `clients` has a tornado after them, within 12 ticks. */
function untilGone({ after }, clients) {
  for (let tick = 0; tick < 12 && clients.some(after); tick++) ticks(1);
  assert.equal(clients.some(after), false, "gone");
}

test("a tornado heals her for three times what its touch takes", async (t) => {
  const { party, verzik, healed, ...world } = await tornadoes(t);
  const before = verzik.getHitpoints();
  untilGone(world, party);
  const taken = Math.floor(FULL / 2);
  assert.deepEqual([healed, party.map(hitpoints)], [[3 * taken, 3 * taken], [FULL - taken, FULL - taken]]);
  assert.equal(verzik.getHitpoints() >= before + 6 * taken, true);
});

test("a tornado whose player dies to another attack heals her once, and the other goes on", async (t) => {
  const { raid, party, healed, ...world } = await tornadoes(t);
  const [dead, other] = party;
  // The tornado is still on its way: another attack of the room is the one that kills.
  Shared.damage(dead.player, FULL);
  ticks(1);
  untilGone(world, [dead]);
  assert.deepEqual([healed, hitpoints(dead)], [[15], 0], "ours: the least touch, 5, three times");
  assert.equal(world.after(other) !== undefined, true, "the other's is still after them");
  // Nothing more for the same death, down to the jail.
  for (let tick = 0; tick < 12 && !raid.member(dead.player).jailed; tick++) { stand(other, CORNERS[(tick + 1) % 2]); ticks(1); }
  assert.deepEqual([raid.member(dead.player).jailed, healed], [true, [15]]);
});

/** No tornado comes for `dead` in the 16 ticks after a touch and some more, while the `other` gets their next one. */
function nextOneIsNotFor(dead, other, { after }) {
  let others = 0;
  for (let tick = 0; tick < 24; tick++) {
    ticks(1);
    assert.equal(after(dead), undefined, `${tick} ticks on`);
    if (after(other)) others++;
  }
  assert.equal(others > 0, true, "the other's next one comes");
}

test("nothing comes for a player who dies between two touches", async (t) => {
  const { party, healed, ...world } = await tornadoes(t);
  const [dead, other] = party;
  untilGone(world, party);
  assert.deepEqual(healed, [147, 147]);
  Shared.damage(dead.player, FULL);
  nextOneIsNotFor(dead, other, world);
  // What the other's next touch heals is on top.
  assert.deepEqual([healed.slice(0, 2), healed.slice(2).includes(15)], [[147, 147], false]);
});

test("a player who dies of the touch itself heals her for that touch alone", async (t) => {
  const { party, healed, ...world } = await tornadoes(t);
  const [dead, other] = party;
  dead.player.setHitpoints(5);
  untilGone(world, party);
  assert.deepEqual([[...healed].sort((a, b) => a - b), hitpoints(dead)], [[15, 147], 0]);
  nextOneIsNotFor(dead, other, world);
  assert.equal(healed.filter((amount) => amount === 15).length, 1);
});

test("a tornado whose player leaves by escape crystal heals her for nothing", async (t) => {
  const { party: [gone], healed, ...world } = await tornadoes(t);
  await crystal(gone);
  untilGone(world, [gone]);
  assert.deepEqual([at(gone), healed], [OUTSIDE, []]);
});
