// Run after `yarn build`: node --test tests/theatre-late-hits.test.cjs
// What a Theatre of Blood room has on its way (balls, falling rocks, the moves of Sotetseg's maze) and when it still
// arrives: not before the maze has moved anybody, not after the room is won, not on somebody who has left the raid.
const h = require("./helpers/theatre-raid.cjs")("theatre-late-hits");
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Raid, Shared, FULL, OUTSIDE, again, at, crystal, fight, heal, hitpoints, reconnect, stand, ticks } = h;

const REPEATS = 20;
/** Where recording 3299's player stood as a maze began (tick 5466), and where it moved him. */
const IN_THE_MAZE = { x: 3279, y: 4321 };
const PULLED_TO = [3274, 4307, 0];
const REALM = [3360, 4309, 3];
/** The first of the room's jail tiles. */
const JAIL = [3270, 4313, 0];
const WRONG_TILE = 33036;
// Assertions compare names, ids and numbers: printing a player or a raid that differs takes gigabytes.

/** Brings Sotetseg to the share of hitpoints his next maze begins at, and stops on the tick it does. */
function beginMaze(room) {
  room.mazesDone = 0;
  room.sotetseg.setHitpoints(Math.floor(room.sotetseg.getMaxHitpoints() * 0.6));
  ticks(1);
  assert.equal(room.maze !== null, true, "the maze begins");
}

test("nobody is hurt where the maze finds them, before it moves them", async (t) => {
  const { raid, room, party } = await fight(t, 4, "SOTETSEG");
  let marked = 0;
  const place = room.placeObject.bind(room);
  t.mock.method(room, "placeObject", (id, ...rest) => { if (id === WRONG_TILE) marked++; return place(id, ...rest); });
  for (let round = 0; round < REPEATS; round++) {
    for (const client of party) stand(client, IN_THE_MAZE);
    heal(party);
    beginMaze(room);
    for (let tick = 0; tick <= 3; tick++) {
      assert.deepEqual([party.map(hitpoints), marked], [party.map(() => FULL), 0], `round ${round}, ${tick} ticks in`);
      if (tick < 3) ticks(1);
    }
    const moved = party.map(at).sort((a, b) => a[2] - b[2]);
    assert.deepEqual(moved, [PULLED_TO, PULLED_TO, PULLED_TO, REALM], "then it does");
    // From then on a wrong tile hurts.
    const waiting = party.find((client) => at(client)[2] === 0);
    const row = [3273, 3274, 3275, 3276, 3277, 3278, 3279].map((x) => ({ x, y: 4310 }));
    const wrong = row.find(({ x, y }) => !room.maze.realTiles.has(`${x},${y}`));
    stand(waiting, wrong);
    ticks(2);
    assert.equal(hitpoints(waiting) < FULL && marked > 0, true, "a wrong tile hurts after the move");
    room.endMaze();
    ticks(3);
    marked = 0;
  }
});

/** The last fade each of `party` was sent: a raider left with FADE_WHITE sees a white screen. */
function watchScreens(party) {
  const screens = new Map();
  for (const client of party) {
    const sender = client.player.getPacketSender();
    const send = sender.sendClientScript;
    sender.sendClientScript = function (id, ...args) {
      if (id === Shared.SCRIPT.FADE_WHITE || id === Shared.SCRIPT.FADE) screens.set(client, id);
      return send.call(this, id, ...args);
    };
  }
  return (client) => screens.get(client) === Shared.SCRIPT.FADE_WHITE;
}

const GOES = {
  "uses an escape crystal": crystal,
  dies: async ({ player }) => Shared.damage(player, FULL),
  "loses the connection": reconnect,
};
for (const [how, goes] of Object.entries(GOES)) {
  test(`one who ${how} as the maze begins isn't moved by it any more`, async (t) => {
    for (const leaver of ["the runner", "the other"]) {
      for (let waited = 0; waited < 3; waited++) {
        const when = `${leaver}, ${waited} ticks in`;
        const { raid, room, party } = await fight(t, 2, "SOTETSEG");
        const white = watchScreens(party);
        beginMaze(room);
        t.mock.method(room, "attack", () => {}); // the other one lives on
        const { maze } = room;
        const gone = party.find(({ player }) => (player === maze.runners[0]) === (leaver === "the runner"));
        const stays = party.find((client) => client !== gone);
        const stood = at(stays);
        ticks(waited);
        const back = await goes(gone) ?? gone;
        ticks(12);
        if (goes === crystal) assert.deepEqual([at(gone), hitpoints(gone), Raid.raidOf(gone.player) === null], [OUTSIDE, FULL, true], when);
        else assert.deepEqual([at(back), raid.member(back.player).jailed], [JAIL, true], when);
        // Without a runner there is no maze: the fight goes on where it was, or where the other had just been moved.
        if (leaver === "the runner") assert.deepEqual([at(stays), room.maze, room.mazesDone], [maze.begun ? PULLED_TO : stood, null, 1], when);
        else assert.deepEqual(at(stays), REALM, when);
        // A new login begins with a screen of its own.
        assert.deepEqual([white(stays), goes !== reconnect && white(gone)], [false, false], `${when}: nobody is left with a white screen`);
        raid.leave(stays.player, "");
        if (goes !== crystal) raid.leave(back.player, "");
        ticks(4);
      }
    }
  });
}

const BALLS = {
  // Thrown on the 5th tick of his attacks, on its way 7 ticks (its flight, 23 + 180 client cycles).
  "a ball": { ready: (room) => room.balls === 1, lands: 7 },
  "the balls it splits into": { ready: (room, party) => party.some((client) => hitpoints(client) < FULL), lands: 8 },
  "the big ball": { start: (room) => { room.balls = 10; }, ready: (room) => room.balls === 0, lands: 15 },
};
for (const [name, { start, ready, lands }] of Object.entries(BALLS)) {
  test(`${name} from Sotetseg lands in the fight, and not once he is beaten`, async (t) => {
    const { raid, party } = await fight(t, 3, "SOTETSEG");
    const thrown = () => {
      const room = again(raid, party, "SOTETSEG");
      heal(party);
      start?.(room);
      for (let tick = 0; tick < 30 && !ready(room, party); tick++) ticks(1);
      assert.equal(ready(room, party), true, "on its way");
      return room;
    };
    let hurt = 0;
    for (let round = 0; round < REPEATS; round++) {
      thrown();
      const before = party.map(hitpoints);
      ticks(lands);
      if (party.some((client, index) => hitpoints(client) < before[index])) hurt++;
    }
    assert.equal(hurt > REPEATS / 2, true, `${hurt} of ${REPEATS} hurt while he lives: a ball can roll 0`);
    for (let round = 0; round < REPEATS; round++) {
      const room = thrown();
      // Beaten at each tick it is on its way, the one it lands on too.
      ticks(round % (lands + 1));
      room.sotetseg.setHitpoints(0);
      for (let tick = 0; tick < 20; tick++) {
        ticks(1);
        assert.deepEqual([room.isCompleted(), party.map(hitpoints)], [true, party.map(() => FULL)], `round ${round}, ${tick} ticks after the win`);
      }
    }
  });
}

/** `client` clicks an escape crystal now: they get out, stay there, and nothing is dealt to them any more. */
async function getsOut(raid, client, when) {
  const { player } = client;
  const queue = player.getCombat().getHitQueue();
  const addPendingDamage = queue.addPendingDamage.bind(queue);
  let dealt = 0;
  queue.addPendingDamage = (hits) => { if (!raid.players.includes(player)) dealt++; addPendingDamage(hits); };
  await crystal(client);
  ticks(2);
  for (let tick = 2; tick < 10; tick++) {
    assert.deepEqual([raid.players.includes(player), at(client), dealt], [false, OUTSIDE, 0], `${when}, ${tick} ticks after the click`);
    ticks(1);
  }
}

test("the realm's drain doesn't follow a runner out of the raid", async (t) => {
  for (let early = 0; early < 3; early++) {
    const { raid, room, party } = await fight(t, 2, "SOTETSEG");
    beginMaze(room);
    const runner = party.find(({ player }) => player === room.maze.runners[0]);
    // It is taken on every 7th tick, and hurts 2 ticks later.
    for (let tick = 0; tick < 20 && room.maze.drain !== 6 - early; tick++) ticks(1);
    assert.deepEqual([at(runner), room.maze.drain], [REALM, 6 - early]);
    await getsOut(raid, runner, `clicked ${early} ticks early`);
  }
});

test("the rocks of a falling support don't follow anybody out of the raid", async (t) => {
  for (let index = 0; index < 3; index++) {
    for (let waited = 0; waited < 4; waited++) {
      const { raid, room, party } = await fight(t, 3, "NYLOCAS");
      room.supports.get("NE").setHitpoints(0);
      ticks(waited);
      await getsOut(raid, party[index], `raider ${index}, clicked ${waited} ticks in`);
    }
  }
});

test("Verzik's body slam doesn't throw back somebody who has left", async (t) => {
  for (const [slamIn, clickIn] of [[1, 0], [1, 1], [1, 2], [2, 0], [3, 0]]) {
    const { raid, room, party } = await fight(t, 2, "VERZIK");
    const [leaver, other] = party;
    room.start();
    room.verzik.setHitpoints(0);
    for (let tick = 0; tick < 40 && (room.phase !== 2 || room.transition); tick++) { ticks(1); heal(party); }
    assert.deepEqual([room.phase, room.transition], [2, false]);
    const { x, y } = Shared.tileOf(room.verzik);
    stand(leaver, { x: x + room.verzik.getSize(), y: y + 1 });
    stand(other, { x: 3156, y: 4305 });
    heal(party);
    room.nextAttack = room.ticks + slamIn;
    ticks(clickIn);
    await getsOut(raid, leaver, `slam in ${slamIn}, click in ${clickIn}`);
  }
});
