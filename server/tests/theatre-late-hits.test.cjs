// Run after `yarn build`: node --test tests/theatre-late-hits.test.cjs
// What a Theatre of Blood room has on its way (balls, falling rocks, the moves of Sotetseg's maze) and when it still
// arrives: not before the maze has moved anybody, on the tick the room is won but not after it, not on somebody who has left the raid.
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
const JAIL = [3270, 4314, 0];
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
    for (const client of party) stand(client, IN_THE_MAZE); // the realm drains whoever is still in it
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

/** When everything thrown from now on is due. */
function watchThrows(t) {
  const due = [];
  const { projectile } = Shared;
  t.mock.method(Shared, "projectile", (...args) => {
    const flight = projectile(...args);
    due.push(Shared.cycle() + flight);
    return flight;
  });
  return due;
}

/** The ball after `balls` others, and nothing else, thrown in a new room: `due` then holds the tick it lands, and later those of the ones it splits into. */
function throwBall(room, balls, due) {
  room.balls = balls;
  due.length = 0;
  for (let tick = 0; tick < 30 && due.length === 0; tick++) ticks(1);
  assert.equal(due.length, 1, "on its way");
  room.attack = () => {};
}

const BALLS = { "a ball and the two it splits into": { balls: 0, each: 3 }, "the big ball": { balls: 10, each: 1 } };
for (const [name, { balls, each }] of Object.entries(BALLS)) {
  test(`${name} from Sotetseg hurt until the room is won, also once he has fallen, and not after`, async (t) => {
    const { raid, party } = await fight(t, 3, "SOTETSEG");
    const shown = [];
    for (const client of party) watchHits(t, client, shown);
    const due = watchThrows(t);
    let late = 0;
    // Never beaten, and on every tick until all have landed: the first after 7, those it splits into up to 8 later; the big one after 16.
    for (let beaten = -1; beaten < 18; beaten++) {
      for (let round = 0; round < 3; round++) {
        const when = `beaten ${beaten} ticks after the throw, round ${round}`;
        const room = again(raid, party, "SOTETSEG");
        heal(party);
        throwBall(room, balls, due);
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
        const landed = due.filter((tick) => tick <= won);
        assert.deepEqual([...new Set(shown)], [...new Set(landed)].sort((a, b) => a - b), when);
        assert.equal(due.length, due[0] - 1 < won ? each : 1, `${when}: a ball splits a tick before it lands, not on the tick of the win`);
        if (landed.some((tick) => tick > won - WON)) late++;
      }
    }
    assert.equal(late > 0, true, "some land between his death and the win");
  });

  test(`${name} thrown before a maze don't land after it either, however soon it ends`, async (t) => {
    const due = watchThrows(t);
    for (let waited = 0; waited < 3; waited++) {
      for (let round = 0; round < 5; round++) {
        const { room, party } = await fight(t, 3, "SOTETSEG");
        const shown = party.map((client) => watchHits(t, client));
        throwBall(room, balls, due);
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

/** How many deaths these lines tell of. */
const deathsTold = (lines) => lines.filter((line) => /died\. Death count/.test(line)).length;

test("a raider who falls just before the win or on its tick has died in the fight, and gets up with the others", async (t) => {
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
      assert.deepEqual([room.isCompleted(), member.deaths, member.roomStats("SOTETSEG").deaths, raid.hadDeath, room.anyDeath], [true, 1, 1, true, true], when);
      ticks(12);
      assert.deepEqual([party.map(hitpoints), member.jailed, member.deaths, !!dead.player.isDyingReturn(), dead.player.getMovementQueue().blockMovement],
        [[FULL, FULL, FULL], false, 1, false, false], when);
      assert.deepEqual(lines.map(deathsTold), [1, 1, 1], `${when}: told once`);
      const query = { player: dead.player };
      PM.emitCustomEvent("ironman:mode", query);
      assert.deepEqual([raid.taskLive("Perfect Theatre"), query.mode], [false, "ironman"], when);
      for (const { player } of party) raid.leave(player, "");
      ticks(4);
    }
  }
});

/** Beats Sotetseg and has `throws` send something that lands `flight` ticks later and `late` ticks after the win; stops on that tick. */
function dueAtTheWin(t, room, throws, flight, late = 0) {
  const thrown = Shared.projectile;
  let throwing = false; // what a ball splits into takes its own time
  const projectile = t.mock.method(Shared, "projectile", (...args) => (throwing ? flight : thrown(...args)));
  const due = WON + late;
  for (let tick = Math.min(0, due - flight); tick < due; tick++) {
    if (tick === 0) room.sotetseg.setHitpoints(0);
    if (tick === due - flight) {
      throwing = true;
      throws();
      throwing = false;
    }
    ticks(1);
  }
  projectile.mock.restore(); // a second mock over it would outlive the test
  assert.equal(room.isCompleted(), true);
}

/** What a client is sent whenever one of `party` is hit: the hits, and the bar and the graphic with them. */
function watchSplats(t, party) {
  const sent = party.map(() => []);
  const seen = [];
  const emit = PM.emitCustomEvent.bind(PM);
  const { mock } = t.mock.method(PM, "emitCustomEvent", (name, event) => {
    const index = name === "player:sync-view" && event.view.hits ? party.findIndex(({ player }) => player === event.player) : -1;
    // Each client is sent the same: one of them will do.
    if (index >= 0 && seen[index] !== Shared.cycle()) {
      seen[index] = Shared.cycle();
      const { hits, health, graphics } = event.view;
      sent[index].push({ hits: hits.map(({ damage }) => damage), bar: health.current, big: graphics?.[0].id === 1605 });
    }
    return emit(name, event);
  });
  return { sent, stop: () => mock.restore() };
}

const sum = (numbers) => numbers.reduce((total, number) => total + number, 0);
/** Everything Sotetseg throws, by how many hits each of three raiders on one tile takes from it. */
const THROWN = {
  "a ball": { throws: (room, first, attack) => attack(), hits: [1, 0, 0] },
  "the two a ball splits into": { throws: (room, first) => room.ricochet(first), hits: [0, 1, 1] },
  "a big ball": { throws: (room, first) => room.bigBall(first, room.fighters()), hits: [1, 1, 1], big: true },
  "a ball and a big one": { throws: (room, first, attack) => { room.bigBall(first, room.fighters()); attack(); }, hits: [2, 1, 1], big: true },
};
for (const [name, { throws, hits, big = false }] of Object.entries(THROWN)) {
  test(`${name} due on the tick of the win lands, and then everybody is restored; a tick later it doesn't`, async (t) => {
    const { raid, party } = await fight(t, 3, "SOTETSEG");
    const { Skill, PrayerHandler } = h.core;
    const [first] = party.map(({ player }) => player);
    const { sent } = watchSplats(t, party);
    const prayer = ({ player }) => player.getSkillManager().getCurrentLevel(Skill.PRAYER);
    const praying = ({ player }) => PrayerHandler.isActivated(player, PrayerHandler.PROTECT_FROM_MELEE);
    t.mock.method(Shared, "randomOf", () => first);
    // On its way before he is beaten and thrown after: the win is made in between.
    for (const flight of [2, 3, 4, 5, 6, 9, 16]) {
      for (const late of [0, 1]) {
        const when = `${flight} ticks on its way, ${late} after the win`;
        const room = again(raid, party, "SOTETSEG");
        raid.failedTasks.clear();
        const attack = room.attack.bind(room);
        t.mock.method(room, "attack", () => {});
        heal(party);
        for (const { player } of party) {
          player.getSkillManager().setMaxLevels(Skill.PRAYER, FULL, false).setCurrentLevel(Skill.PRAYER, 50, false);
          player.getCombat().getPrayerBlockTimer().stop(); // it runs in real seconds
          PrayerHandler.activatePrayerPrayerId(player, PrayerHandler.PROTECT_FROM_MELEE);
        }
        for (const all of sent) all.length = 0;
        dueAtTheWin(t, room, () => throws(room, first, attack), flight, late);
        const expected = late ? [0, 0, 0] : hits;
        assert.deepEqual(sent.map((all) => all.flatMap((one) => one.hits).length), expected, when);
        for (const [one] of sent) if (one) assert.deepEqual([one.bar, one.big], [FULL - sum(one.hits), big], `${when}: the bar shows what the hit left`);
        assert.deepEqual(party.map(hitpoints), [FULL, FULL, FULL], when);
        if (!late) assert.deepEqual(party.map(prayer), [FULL, FULL, FULL], `${when}: prayer points too`);
        // As on any other tick: a ball turns the prayers off, a big one doesn't.
        const small = expected.map((count) => count - (big && !late ? 1 : 0) > 0);
        assert.deepEqual([party.map(praying), raid.taskLive("Perfect Sotetseg")], [small.map((hit) => !hit), !small.includes(true)], when);
        ticks(10);
        assert.deepEqual([sent.map((all) => all.length), party.map(hitpoints)], [expected.map((count) => +(count > 0)), [FULL, FULL, FULL]], `${when}: nothing after`);
      }
    }
  });
}

test("a big ball on the tick of the win can kill: a death in the fight, and up with the others", async (t) => {
  // rsprox 1837 t8224: 75 off 75, and only the league's relic Last Stand kept them up.
  for (const flight of [2, 9]) {
    for (const spared of [0, 1]) {
      const when = `${flight} ticks on its way, ${spared} more than it takes`;
      const { raid, room, party } = await fight(t, 3, "SOTETSEG");
      const [hit, beside, apart] = party;
      t.mock.method(room, "attack", () => {});
      stand(hit, { x: 3279, y: 4316 });
      stand(beside, { x: 3280, y: 4316 });
      stand(apart, { x: 3274, y: 4312 });
      heal(party);
      const takes = 72; // half of the 143 for three
      hit.player.setHitpoints(takes + spared);
      const { sent, stop } = watchSplats(t, party);
      const lines = party.map((client) => watchLines(t, client));
      dueAtTheWin(t, room, () => room.bigBall(hit.player, room.fighters()), flight);
      assert.deepEqual(sent, [[{ hits: [takes], bar: spared, big: true }], [{ hits: [takes], bar: FULL - takes, big: true }], []], when);
      const died = 1 - spared;
      const counts = () => party.map(({ player }) => [raid.member(player).deaths, raid.member(player).roomStats("SOTETSEG").deaths]);
      assert.deepEqual([counts(), !!raid.hadDeath, raid.taskLive("Perfect Theatre")], [[[died, died], [0, 0], [0, 0]], !!died, !died], when);
      assert.deepEqual([hitpoints(beside), hitpoints(apart)], [FULL, FULL], when);
      ticks(12);
      assert.deepEqual([party.map(hitpoints), counts(), lines.map(deathsTold)], [[FULL, FULL, FULL], [[died, died], [0, 0], [0, 0]], [died, died, died]], when);
      assert.deepEqual([raid.member(hit.player).jailed, !!hit.player.isDyingReturn(), !!raid.failed], [false, false, false], when);
      stop();
      for (const { player } of party) raid.leave(player, "");
      ticks(4);
    }
  }
});

test("a ball on the tick of the win reaches nobody who is in the jail, falling or gone", async (t) => {
  const { raid, room, party } = await fight(t, 4, "SOTETSEG");
  const [stands, jailed, falling, gone] = party;
  t.mock.method(room, "attack", () => {});
  Shared.damage(jailed.player, FULL);
  ticks(12);
  assert.equal(raid.member(jailed.player).jailed, true);
  const shown = party.map((client) => watchHits(t, client));
  dueAtTheWin(t, room, () => {
    room.bigBall(stands.player, room.fighters());
    room.ricochet(stands.player);
    raid.leave(gone.player, "");
    room.later(6, () => Shared.damage(falling.player, FULL));
    room.later(8, () => { for (const hits of shown) hits.length = 0; });
  }, 9);
  assert.deepEqual(shown.map((hits) => hits.length), [1, 0, 0, 0]);
  ticks(2); // the jail lets out on every third tick
  assert.deepEqual([raid.member(jailed.player).jailed, raid.member(falling.player).deaths, raid.players.length, hitpoints(stands)], [false, 1, 3, FULL]);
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
  "uses an escape crystal": { goes: crystal, wonFrom: { alone: 4, "with one in the jail": 1 } },
  "logs out": {
    goes: async ({ player }) => { player.getForcedLogoutTimer().start(0); player.requestLogout(); },
    wonFrom: { alone: 5, "with one in the jail": 2 },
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
    for (let tick = 0; tick < 20 && !(at(runner)[2] === REALM[2] && room.clock % 7 === 6 - early); tick++) ticks(1);
    assert.deepEqual([at(runner), room.clock % 7], [REALM, 6 - early]);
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
