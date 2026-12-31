// Run after `yarn build`: node --test tests/theatre-sotetseg-maze.test.cjs
// When Sotetseg's maze is over and what happens then: the runners come home by the portal one by one, and he is back once everybody
// alive is past the maze, on a beat of 4 ticks that both mazes of a fight keep.
const h = require("./helpers/theatre-raid.cjs")("theatre-sotetseg-maze");
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Shared, FULL, at, fight, heal, hitpoints, stand, ticks } = h;

const { NPC, OBJECT } = require("../plugins/minigames/tob/Sotetseg.TheatreOfBlood");
const HARD = { WAITING: 10867, FIGHTING: 10868 };
const HOME = [3275, 4327, 0];
const PULLED_TO = [3274, 4307, 0];
const REALM_START = [3360, 4309, 3];
const PORTAL = { x: 3357, y: 4330 };
/** Beside the portal, past the realm's maze; and past the arena's. */
const AT_PORTAL = { x: 3358, y: 4329, z: 3 };
const ACROSS = { x: 3280, y: 4325 };
// Assertions compare numbers and names: printing a player or a raid that differs takes gigabytes.

/** A fight whose attacks and floors are noted by tick, and in which nothing is dealt but the realm's drain. */
async function sotetseg(t, size, mode = "normal") {
  const { raid, room, party } = await fight(t, size, "SOTETSEG", mode);
  const attacks = [];
  t.mock.method(room, "attack", () => { attacks.push(Shared.cycle()); });
  t.mock.method(room, "punishWrongTiles", () => {});
  t.mock.method(room, "tickTornadoes", () => {});
  const lights = [];
  const setMazeFloor = room.setMazeFloor.bind(room);
  t.mock.method(room, "setMazeFloor", (id) => { if (id === OBJECT.LIGHT) lights.push(Shared.cycle()); setMazeFloor(id); });
  const drains = [];
  const drain = room.drain.bind(room);
  t.mock.method(room, "drain", (player) => { drains.push([Shared.cycle(), party.findIndex((client) => client.player === player)]); drain(player); });
  const tick = (n = 1) => { for (let i = 0; i < n; i++) { heal(party); ticks(1); } };
  /** His next maze, everybody moved: who runs and who waits in the arena. */
  const begin = () => {
    room.sotetseg.setHitpoints(Math.floor(room.sotetseg.getMaxHitpoints() * (room.mazesDone === 0 ? 0.6 : 0.3)));
    tick(1);
    assert.equal(room.maze !== null, true, "the maze begins");
    const runners = party.filter(({ player }) => room.maze.runners.includes(player));
    const waiting = party.filter((client) => !runners.includes(client));
    tick(3);
    assert.deepEqual([runners.map(at), waiting.map(at)], [runners.map(() => REALM_START), waiting.map(() => PULLED_TO)]);
    return { runners, waiting };
  };
  /** Until the maze is over: the tick it was, at most `limit` on. */
  const over = (limit) => {
    for (let i = 0; i < limit && room.maze; i++) tick(1);
    assert.equal(room.maze, null, `over within ${limit} ticks`);
    return Shared.cycle();
  };
  return { raid, room, party, attacks, lights, drains, tick, begin, over };
}

/** Clicks the portal a tick after coming to it: home 2 ticks after the click. */
async function portal(client) {
  stand(client, AT_PORTAL);
  h.core.RegionManager.loadMapFiles(PORTAL.x, PORTAL.y);
  ticks(1);
  await client.connection.dispatch([{ type: "object_option", id: OBJECT.PORTAL, ...PORTAL, clickType: 1 }]);
}

const form = (room) => room.sotetseg.getNpcTransformationId();

test("the runner is back first: the maze goes on until the others are across, then he is back, the floor is light and he attacks", async (t) => {
  const { room, attacks, lights, tick, begin, over } = await sotetseg(t, 3);
  const { runners: [runner], waiting } = begin();
  await portal(runner);
  tick(3);
  assert.deepEqual([at(runner), room.maze !== null, form(room)], [HOME, true, NPC.WAITING]);
  stand(waiting[0], ACROSS);
  const before = [attacks.length, lights.length];
  tick(12);
  assert.deepEqual([room.maze !== null, form(room), attacks.length, lights.length], [true, NPC.WAITING, ...before], "one is still to come");
  stand(waiting[1], ACROSS);
  const since = Shared.cycle();
  const end = over(4);
  assert.equal(end > since, true);
  assert.deepEqual([form(room), lights.at(-1)], [NPC.FIGHTING, end], "all on one tick");
  tick(6);
  assert.deepEqual(attacks.slice(before[0], before[0] + 2), [end + 1, end + 6], "he attacks on the next tick, and every 5 from then on");
});

test("the runner is the last: it is over when they are back", async (t) => {
  const { room, tick, begin, over } = await sotetseg(t, 2);
  const { runners: [runner], waiting: [other] } = begin();
  stand(other, ACROSS);
  tick(9);
  assert.equal(room.maze !== null, true);
  await portal(runner);
  over(6);
  assert.deepEqual(at(runner), HOME);
});

test("both mazes of a fight end on one beat of 4 ticks and drain on one of 7, whenever they began", async (t) => {
  for (let waited = 0; waited < 4; waited++) {
    const { drains, tick, begin, over } = await sotetseg(t, 2);
    const beats = [];
    for (const wait of [waited, 7 + 3 * waited]) {
      tick(wait);
      const { runners: [runner], waiting: [other] } = begin();
      tick(10 + waited);
      stand(other, ACROSS);
      await portal(runner);
      beats.push(over(6) % 4);
    }
    assert.equal(beats[0], beats[1]);
    assert.deepEqual([drains.length >= 2, new Set(drains.map(([cycle]) => cycle % 7)).size], [true, 1], "one beat of 7");
  }
});

test("a solo runner's maze is over once they are back", async (t) => {
  const { room, tick, begin, over } = await sotetseg(t, 1);
  const { runners: [runner] } = begin();
  tick(9);
  assert.equal(room.maze !== null, true);
  await portal(runner);
  over(6);
  assert.deepEqual([at(runner), form(room)], [HOME, NPC.FIGHTING]);
});

test("Hard: each runner comes home alone, is drained no more, and the last one ends the maze", async (t) => {
  const { room, party, drains, tick, begin, over } = await sotetseg(t, 3, "hard");
  const { runners, waiting } = begin();
  assert.deepEqual([runners.length, waiting.length], [2, 1]);
  stand(waiting[0], ACROSS);
  const [first, last] = runners;
  await portal(first);
  await portal(first); // a second click changes nothing
  tick(3);
  assert.deepEqual([at(first), at(last)], [HOME, REALM_START]);
  drains.length = 0;
  tick(15);
  assert.deepEqual([new Set(drains.map(([, who]) => who)), form(room)], [new Set([party.indexOf(last)]), HARD.WAITING], "only the one still there");
  await portal(last);
  over(6);
  assert.deepEqual([at(last), form(room)], [HOME, HARD.FIGHTING]);
});

test("nobody waits for the dead or for somebody who has left", async (t) => {
  for (const how of ["dies", "leaves"]) {
    const { raid, room, begin, tick } = await sotetseg(t, 3);
    const { runners: [runner], waiting: [here, gone] } = begin();
    stand(here, ACROSS);
    await portal(runner);
    tick(5);
    assert.equal(room.maze !== null, true, how);
    if (how === "dies") Shared.damage(gone.player, 2 * FULL);
    else raid.leave(gone.player, "");
    ticks(1);
    for (let i = 0; i < 5 && room.maze; i++) ticks(1);
    assert.deepEqual([room.maze, form(room)], [null, NPC.FIGHTING], how);
    for (const { player } of [here, runner]) raid.leave(player, "");
    ticks(12);
  }
});

test("ours: with no runner left alive it is over at once, wherever the others are", async (t) => {
  const { room, begin } = await sotetseg(t, 3);
  const { runners: [runner], waiting } = begin();
  Shared.damage(runner.player, 2 * FULL);
  ticks(2);
  assert.deepEqual([room.maze, form(room), waiting.map(at), waiting.map(hitpoints)], [null, NPC.FIGHTING, [PULLED_TO, PULLED_TO], [FULL, FULL]]);
});

for (const mode of ["normal", "hard"]) {
  test(`everybody beside him as a maze begins (${mode}): it doesn't end before it has moved them`, async (t) => {
    for (let waited = 0; waited < 4; waited++) {
      const { raid, room, party, tick, begin } = await sotetseg(t, 3, mode);
      tick(waited);
      for (const client of party) stand(client, ACROSS);
      begin();
      assert.deepEqual([room.maze !== null, room.mazesDone], [true, 0]);
      for (const { player } of party) raid.leave(player, "");
      ticks(4);
    }
  });
}
