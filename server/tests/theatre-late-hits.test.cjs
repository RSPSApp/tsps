// Run after `yarn build`: node --test tests/theatre-late-hits.test.cjs
// What a Theatre of Blood room has on its way (balls, falling rocks, the moves of Sotetseg's maze) and when it still
// arrives: not before the maze has moved anybody, not after the room is won, not on somebody who has left the raid.
const h = require("./helpers/theatre-raid.cjs")("theatre-late-hits");
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Raid, Shared, FULL, OUTSIDE, again, at, crystal, fight, heal, hitpoints, reconnect, stand, ticks } = h;

const REPEATS = 20;
/** Where recording 3299's player stood as a maze began (tick 5466), and where it moved him. */
const IN_THE_MAZE = { x: 3279, y: 4321 };
const PULLED_TO = [3274, 4307, 0];
const REALM = [3360, 4309, 3];
/** The first of the room's jail tiles. */
const JAIL = [3270, 4313, 0];
const WRONG_TILE = 33036;
/** Ticks until the win once Sotetseg's hitpoints are set to 0: seen on the first, he falls on the second, and it is 3 later. */
const WON = 5;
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

/** Every hit `client` is shown from now on, by the tick it is. */
function watchHits(t, client, shown = []) {
  const show = client.player.addTickHit.bind(client.player);
  t.mock.method(client.player, "addTickHit", (hit) => { shown.push(Shared.cycle()); return show(hit); });
  return shown;
}

/** The ball after `balls` others, and nothing else, thrown in a new room: gives the tick it lands, and later those of the ones it splits into. */
function throwBall(room, balls) {
  room.balls = balls;
  const due = [];
  const later = room.later.bind(room);
  room.later = (wait, action) => { due.push(Shared.cycle() + wait); return later(wait, action); };
  for (let tick = 0; tick < 30 && due.length === 0; tick++) ticks(1);
  assert.equal(due.length, 1, "on its way");
  room.attack = () => {};
  return due;
}

const BALLS = { "a ball and the two it splits into": { balls: 0, each: 3 }, "the big ball": { balls: 10, each: 1 } };
for (const [name, { balls, each }] of Object.entries(BALLS)) {
  test(`${name} from Sotetseg hurt until the room is won, also once he has fallen, and not after`, async (t) => {
    const { raid, party } = await fight(t, 3, "SOTETSEG");
    const shown = [];
    for (const client of party) watchHits(t, client, shown);
    let late = 0;
    // Never beaten, and on every tick until all have landed: the first after 7, those it splits into up to 8 later; the big one after 16.
    for (let beaten = -1; beaten < 18; beaten++) {
      for (let round = 0; round < 3; round++) {
        const when = `beaten ${beaten} ticks after the throw, round ${round}`;
        const room = again(raid, party, "SOTETSEG");
        heal(party);
        const due = throwBall(room, balls);
        shown.length = 0;
        let won = Infinity;
        for (let tick = 0; tick < 40; tick++) {
          if (tick === beaten) {
            room.sotetseg.setHitpoints(0);
            won = Shared.cycle() + WON;
          }
          ticks(1);
          assert.equal(room.isCompleted(), Shared.cycle() >= won, `${when}, tick ${tick}`);
          if (room.isCompleted()) assert.deepEqual(party.map(hitpoints), [FULL, FULL, FULL], `${when}, tick ${tick}`);
        }
        const landed = due.filter((tick) => tick < won);
        assert.deepEqual([...new Set(shown)], [...new Set(landed)].sort((a, b) => a - b), when);
        // The win waits in the same place as the balls.
        assert.equal(due.length - (beaten >= 0), landed.length ? each : 1, `${when}: a ball that lands splits`);
        if (landed.some((tick) => tick > won - WON)) late++;
      }
    }
    assert.equal(late > 0, true, "some land between his death and the win");
  });

  test(`${name} thrown before a maze don't land after it either, however soon it ends`, async (t) => {
    for (let waited = 0; waited < 3; waited++) {
      for (let round = 0; round < 5; round++) {
        const { room, party } = await fight(t, 3, "SOTETSEG");
        const shown = party.map((client) => watchHits(t, client));
        throwBall(room, balls);
        beginMaze(room);
        ticks(waited);
        const runner = party.findIndex(({ player }) => player === room.maze.runners[0]);
        Shared.damage(party[runner].player, FULL);
        for (const hits of shown) hits.length = 0;
        ticks(3);
        assert.equal(room.maze, null, "no runner, no maze");
        ticks(20);
        assert.deepEqual(shown.map((hits) => hits.length), [0, 1, 2].map((index) => +(index === runner)), `the runner killed ${waited} ticks in, round ${round}`);
      }
    }
  });
}

test("the room is won 3 ticks after Sotetseg falls, with no attack and no maze in between, and its time runs until then", async (t) => {
  for (let waited = 1; waited <= 6; waited++) {
    const { raid, room, party } = await fight(t, 2, "SOTETSEG");
    const npc = room.sotetseg;
    let fell = null;
    const falls = npc.getCurrentDefinition().getDeathAnim();
    const animate = npc.performAnimation.bind(npc);
    t.mock.method(npc, "performAnimation", (animation) => { if (animation.getId() === falls) fell = Shared.cycle(); return animate(animation); });
    ticks(waited);
    Shared.damage(npc, npc.getHitpoints());
    ticks(1);
    const { ticks: attacks } = room;
    const attack = t.mock.method(room, "attack");
    for (let tick = 0; tick < 12 && !room.isCompleted(); tick++) {
      Shared.damage(npc, 10);
      ticks(1);
    }
    assert.deepEqual([room.isCompleted(), Shared.cycle() - fell, raid.roomTicks.SOTETSEG], [true, 3, Shared.cycle() - room.startCycle], `hit at ${waited}`);
    assert.deepEqual([attack.mock.callCount(), room.ticks, room.maze, room.mazesDone], [0, attacks, null, 0], `hit at ${waited}`);
    for (const { player } of party) raid.leave(player, "");
    ticks(4);
  }
});

/** The lines `client` is sent from now on. */
function watchLines(t, client) {
  const lines = [];
  const send = client.player.sendMessage.bind(client.player);
  t.mock.method(client.player, "sendMessage", (line) => { lines.push(line); return send(line); });
  return lines;
}

test("a raider who falls just before the win has died in the fight, and gets up with the others", async (t) => {
  for (let index = 0; index < 3; index++) {
    for (let fell = -7; fell < WON; fell++) {
      const when = `raider ${index}, ${fell} ticks after he fell`;
      const { raid, room, party } = await fight(t, 3, "SOTETSEG");
      t.mock.method(room, "attack", () => {});
      const dead = party[index];
      PM.emitCustomEvent("ironman:set-mode", { player: dead.player, mode: "hardcore" });
      const lines = party.map((client) => watchLines(t, client));
      for (let tick = -7; tick < WON; tick++) {
        if (tick === fell) Shared.damage(dead.player, FULL);
        if (tick === 0) room.sotetseg.setHitpoints(0);
        ticks(1);
      }
      const member = raid.member(dead.player);
      // A hit due on the tick of the win itself comes too late.
      const died = fell < WON - 1;
      assert.deepEqual([room.isCompleted(), member.jailed, member.deaths, member.roomStats("SOTETSEG").deaths, raid.hadDeath, room.anyDeath],
        [true, false, +died, +died, died, died], when);
      ticks(12);
      assert.deepEqual([party.map(hitpoints), member.jailed, member.deaths, !!dead.player.isDyingReturn(), dead.player.getMovementQueue().blockMovement],
        [[FULL, FULL, FULL], false, +died, false, false], when);
      assert.deepEqual(lines.map((all) => all.filter((line) => /died\. Death count/.test(line)).length), [+died, +died, +died], `${when}: told once`);
      const query = { player: dead.player };
      PM.emitCustomEvent("ironman:mode", query);
      assert.deepEqual([raid.taskLive("Perfect Theatre"), query.mode], died ? [false, "ironman"] : [true, "hardcore"], when);
      for (const { player } of party) raid.leave(player, "");
      ticks(4);
    }
  }
});

test("Sotetseg beaten in a maze, or as one would begin", async (t) => {
  for (let waited = -1; waited < 8; waited++) {
    const when = waited < 0 ? "as it would begin" : `${waited} ticks in`;
    const { raid, room, party } = await fight(t, 3, "SOTETSEG");
    t.mock.method(room, "attack", () => {});
    const white = watchScreens(party);
    if (waited >= 0) {
      beginMaze(room);
      ticks(waited);
    }
    room.sotetseg.setHitpoints(0);
    ticks(1);
    assert.deepEqual([room.maze, room.isCompleted()], [null, waited >= 0], when);
    ticks(WON + 8);
    assert.deepEqual([room.isCompleted(), party.map((client) => at(client)[2]), party.map(hitpoints), party.map(white)],
      [true, [0, 0, 0], [FULL, FULL, FULL], [false, false, false]], when);
    for (const { player } of party) raid.leave(player, "");
    ticks(4);
  }
});

const ENDS = {
  dies: { goes: async ({ player }) => Shared.damage(player, FULL), wonFrom: { alone: -6, "with one in the jail": -6 } },
  "uses an escape crystal": { goes: crystal, wonFrom: { alone: 3, "with one in the jail": 0 } },
  "logs out": {
    goes: async ({ player }) => { player.getForcedLogoutTimer().start(0); player.requestLogout(); },
    wonFrom: { alone: 4, "with one in the jail": 1 },
  },
};
for (const [how, { goes, wonFrom }] of Object.entries(ENDS)) {
  test(`the last one standing ${how} as Sotetseg falls: the raid is lost for everybody or the room won, by the tick`, async (t) => {
    const seen = {};
    for (const [size, who] of ["alone", "with one in the jail"].entries()) {
      seen[who] = [];
      for (let waited = -12; waited <= WON; waited++) {
        const when = `${who}, ${waited} ticks after his hitpoints ran out`;
        const { raid, room, party: [last, jailed] } = await fight(t, size + 1, "SOTETSEG");
        t.mock.method(room, "attack", () => {});
        if (jailed) {
          Shared.damage(jailed.player, FULL);
          ticks(12);
          assert.equal(raid.member(jailed.player).jailed, true);
        }
        for (let tick = -12; tick < 24; tick++) {
          if (tick === waited) await goes(last);
          if (tick === 0) room.sotetseg.setHitpoints(0);
          ticks(1);
        }
        const won = room.isCompleted();
        if (won) seen[who].push(waited);
        assert.deepEqual(won ? !!raid.failed : raid.over, !won, `${when}: one or the other`);
        if (won && how === "dies") assert.deepEqual([hitpoints(last), raid.players.includes(last.player)], [FULL, true], when);
        if (won && jailed) assert.deepEqual([raid.member(jailed.player).jailed, hitpoints(jailed)], [false, FULL], when);
        if (!won) assert.deepEqual([raid.players, jailed && at(jailed)], [[], jailed && OUTSIDE], when);
        for (const player of [...raid.players]) raid.leave(player, "");
        ticks(4);
      }
    }
    const from = (first) => Array.from({ length: WON - first + 1 }, (_, index) => first + index);
    assert.deepEqual(seen, Object.fromEntries(Object.entries(wonFrom).map(([who, first]) => [who, from(first)])), "won when they go from then on");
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
