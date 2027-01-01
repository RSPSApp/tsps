// Run after `yarn build`: node --test tests/theatre-sotetseg-maze.test.cjs
// When Sotetseg's maze is over and what happens then: he is back once everybody alive in the arena is past it, on a beat of 4 ticks that
// both mazes of a fight keep. The runners come home by the portal one by one, also after that.
const h = require("./helpers/theatre-raid.cjs")("theatre-sotetseg-maze");
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Shared, FULL, at, fight, heal, hitpoints, reconnect, stand, ticks } = h;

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
  t.mock.method(room, "setMazeFloor", (id, box) => { if (id === OBJECT.LIGHT && !box) lights.push(Shared.cycle()); setMazeFloor(id, box); });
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
    assert.equal(room.maze === null, true, `over within ${limit} ticks`); // never the maze itself: node would print all it links to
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

/** The floor objects of the realm and how many of its tiles have each. */
function realmFloor(room) {
  const { REALM } = require("../plugins/minigames/tob/Sotetseg.TheatreOfBlood");
  const last = new Map();
  for (const object of room.objects) {
    const at = object.getLocation();
    if (at.getZ() === REALM.z && object.getType() === 22) last.set(`${at.getX()},${at.getY()}`, object.getId());
  }
  const count = {};
  for (const id of last.values()) count[id] = (count[id] ?? 0) + 1;
  return count;
}

test("a runner still in the realm doesn't hold it: they are drained there on a light floor until they take the portal", async (t) => {
  // rsprox.net 582: over at t1314, drained at t1305, t1312 and t1319, home at t1323.
  const { room, party, drains, tick, begin, over } = await sotetseg(t, 2);
  const { runners: [runner], waiting: [other] } = begin();
  assert.deepEqual(realmFloor(room), { [OBJECT.DARK]: 210 - room.maze.path.length, [OBJECT.RED]: room.maze.path.length });
  stand(other, ACROSS);
  over(5);
  assert.deepEqual([form(room), at(runner), realmFloor(room)], [NPC.FIGHTING, REALM_START, { [OBJECT.LIGHT]: 210 }]);
  drains.length = 0;
  tick(14);
  assert.deepEqual([drains.length, drains[1][0] - drains[0][0], drains[0][1]], [2, 7, party.indexOf(runner)]);
  await portal(runner);
  drains.length = 0;
  tick(14);
  assert.deepEqual([at(runner), drains], [HOME, []]);
});

test("while they are in the realm his attacks are for those in the arena", async (t) => {
  const { room, party } = await fight(t, 2, "SOTETSEG");
  t.mock.method(room, "tickTornadoes", () => {});
  room.sotetseg.setHitpoints(Math.floor(room.sotetseg.getMaxHitpoints() * 0.6));
  ticks(4);
  const runner = party.find(({ player }) => room.maze.runners.includes(player));
  const other = party.find((client) => client !== runner);
  stand(other, ACROSS);
  // He picks one of those he may attack at random: the runner, if they are ever among them.
  t.mock.method(Shared, "randomOf", (list) => list.find((player) => player === runner.player) ?? list[0]);
  const targets = [];
  // Next to his target he strikes or throws, one or the other at random: both count.
  const aimed = (to) => targets.push(party.findIndex(({ player }) => player === to));
  const { projectile } = Shared;
  t.mock.method(Shared, "projectile", (area, from, to, ...rest) => { aimed(to); return projectile(area, from, to, ...rest); });
  const strike = room.strike.bind(room);
  t.mock.method(room, "strike", (npc, target, style, ...rest) => { if (style === "melee") aimed(target); return strike(npc, target, style, ...rest); });
  for (let i = 0; i < 8 && room.maze; i++) { heal(party); ticks(1); }
  for (let i = 0; i < 18; i++) { heal(party); ticks(1); }
  assert.deepEqual([room.maze === null, at(runner), new Set(targets)], [true, REALM_START, new Set([party.indexOf(other)])]);
});

test("the next maze, and the win, find a runner still in the realm: neither leaves them there", async (t) => {
  const { raid, room, party, tick, begin, over } = await sotetseg(t, 3);
  const first = begin();
  for (const client of first.waiting) stand(client, ACROSS);
  over(5);
  const { runners: [runner], waiting } = begin();
  for (const client of waiting) stand(client, ACROSS);
  over(5);
  assert.deepEqual([at(runner), room.mazesDone], [REALM_START, 2]);
  room.sotetseg.setHitpoints(0);
  tick(8);
  assert.deepEqual([room.isCompleted(), at(runner), party.map(({ player }) => raid.member(player).jailed)], [true, HOME, [false, false, false]]);
});

test("ours: a runner who doesn't take the portal is brought home 20 ticks after the end", async (t) => {
  const { party, tick, begin, over } = await sotetseg(t, 3);
  const { runners: [runner], waiting } = begin();
  for (const client of waiting) stand(client, ACROSS);
  over(5);
  const seen = [];
  for (let i = 1; i <= 26; i++) { tick(1); seen.push(at(runner)[2]); }
  // Taken at 20, as by the portal, and home the tick after.
  assert.deepEqual([seen.lastIndexOf(REALM_START[2]) + 2, at(runner), party.map(hitpoints).filter((left) => left <= 0)], [21, HOME, []]);
});

test("the portal does nothing in the moment the next maze takes to begin: who runs it again has it to run", async (t) => {
  const { room, party, tick, begin, over } = await sotetseg(t, 3);
  const { runners: [runner], waiting } = begin();
  for (const client of waiting) stand(client, ACROSS);
  over(5);
  t.mock.method(Shared, "randomOf", (list) => (list.includes(runner.player) ? runner.player : list[0]));
  room.sotetseg.setHitpoints(Math.floor(room.sotetseg.getMaxHitpoints() * 0.3));
  tick(1);
  assert.deepEqual([room.maze !== null, room.maze.runners.length, room.maze.runners[0] === runner.player], [true, 1, true]);
  await portal(runner); // the click's own tick is the maze's third
  tick(6);
  assert.deepEqual([room.maze !== null, at(runner), room.maze?.home.size], [true, REALM_START, 0]);
  Shared.damage(runner.player, 2 * FULL);
  ticks(2);
  assert.deepEqual([room.maze === null, party.length], [true, 3], "nobody is left to run it");
});

test("Just To Be Safe: a big ball shared by those in the arena isn't shared by all while one is in the realm", async (t) => {
  for (const away of [true, false]) {
    const { room, party, tick, begin, over } = await sotetseg(t, 3);
    const { runners: [runner], waiting } = begin();
    for (const client of waiting) stand(client, ACROSS);
    over(5);
    if (!away) stand(runner, ACROSS);
    room.bigBall(waiting[0].player, waiting.map(({ player }) => player));
    for (let i = 0; i < 16; i++) { heal(party); tick(1); }
    assert.equal(room.sharedWithAll, !away);
  }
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

test("alone in Entry the runner comes home beside him, and it is over", async (t) => {
  // rsprox.net 101 t26719 and t26770.
  const { room, tick, begin, over } = await sotetseg(t, 1, "entry");
  const { runners: [runner] } = begin();
  tick(9);
  assert.equal(room.maze !== null, true, "nobody is in the arena yet");
  await portal(runner);
  over(6);
  assert.deepEqual(at(runner), HOME);
});

test("alone in the fight the runner comes to the near end, and has the maze still to cross", async (t) => {
  // rsprox.net 3285 t25517 and t25610, alone in the raid; 3299 t5492 and t5605, their partner dead.
  for (const partner of [false, true]) {
    const { room, tick, begin, over } = await sotetseg(t, partner ? 2 : 1);
    const { runners: [runner], waiting: [other] } = begin();
    if (partner) { Shared.damage(other.player, 2 * FULL); ticks(1); heal([runner]); }
    tick(9);
    assert.equal(room.maze !== null, true, "nobody is in the arena yet");
    await portal(runner);
    tick(8);
    assert.deepEqual([at(runner), room.maze !== null], [PULLED_TO, true], `partner ${partner}`);
    stand(runner, ACROSS);
    over(5);
    assert.equal(form(room), NPC.FIGHTING);
  }
});

test("Hard: each runner comes home alone, is drained no more, and the last one doesn't hold it", async (t) => {
  const { room, party, drains, tick, begin, over } = await sotetseg(t, 3, "hard");
  const { runners, waiting } = begin();
  assert.deepEqual([runners.length, waiting.length], [2, 1]);
  const [first, last] = runners;
  await portal(first);
  await portal(first); // a second click changes nothing
  tick(3);
  assert.deepEqual([at(first), at(last)], [HOME, REALM_START]);
  drains.length = 0;
  tick(15);
  assert.deepEqual([new Set(drains.map(([, who]) => who)), form(room)], [new Set([party.indexOf(last)]), HARD.WAITING], "only the one still there");
  stand(waiting[0], ACROSS);
  over(5);
  assert.deepEqual([at(last), form(room)], [REALM_START, HARD.FIGHTING]);
  await portal(last);
  tick(2);
  assert.deepEqual(at(last), HOME);
});

test("a runner who is home and then dies, leaves or loses the connection ends nothing", async (t) => {
  for (const how of ["dies", "leaves", "is cut off"]) {
    const { raid, room, party, tick, begin, over } = await sotetseg(t, 3);
    const { runners: [runner], waiting } = begin();
    await portal(runner);
    tick(3);
    if (how === "dies") Shared.damage(runner.player, 2 * FULL);
    else if (how === "leaves") raid.leave(runner.player, "");
    else await reconnect(runner);
    for (let i = 0; i < 12; i++) { heal(waiting); ticks(1); }
    assert.deepEqual([room.maze !== null, waiting.map(at)], [true, [PULLED_TO, PULLED_TO]], how);
    for (const client of waiting) stand(client, ACROSS);
    over(5);
    for (const player of [...raid.players]) raid.leave(player, "");
    ticks(12);
  }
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
    assert.deepEqual([room.maze === null, form(room)], [true, NPC.FIGHTING], how);
    for (const { player } of [here, runner]) raid.leave(player, "");
    ticks(12);
  }
});

test("ours: with every runner dead in the realm it is over at once, wherever the others are", async (t) => {
  const { room, begin } = await sotetseg(t, 3);
  const { runners: [runner], waiting } = begin();
  Shared.damage(runner.player, 2 * FULL);
  ticks(2);
  assert.deepEqual([room.maze === null, form(room), waiting.map(at), waiting.map(hitpoints)], [true, NPC.FIGHTING, [PULLED_TO, PULLED_TO], [FULL, FULL]]);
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
