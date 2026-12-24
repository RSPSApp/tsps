// Run after `yarn build`: node --test tests/barbarian-assault-lobby.test.cjs
// Barbarian Assault's lobby in the whole headless world: a team holds only players who are at the Outpost, and several
// teams play at once, each in its own copy of the arena (Wiki, Barbarian Assault, oldid 15404822: "in an instanced area").
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const data = require("../plugins/minigames/barbarianassault/Data.BarbarianAssault");
const Lobby = require("../plugins/minigames/barbarianassault/Lobby.BarbarianAssault");
const Match = require("../plugins/minigames/barbarianassault/Match.BarbarianAssault");

const { ATTACKER, COLLECTOR, DEFENDER, HEALER } = data.ROLE;
const ROLES = [ATTACKER, COLLECTOR, DEFENDER, HEALER, ATTACKER];
const OUTPOST = [2534, 3570];
const LUMBRIDGE = [3222, 3218];
/** The countdown, and a tick for the last player's areas to follow. */
const START_TICKS = Math.ceil(data.START_COUNTDOWN_SECONDS / 0.6) + 2;

/** `count` players at the ladder, in the world, with the lines they are told. */
async function visitors(t, count) {
  const people = [];
  for (let i = 0; i < count; i++) {
    const s = await scenario(t, { at: OUTPOST });
    s.player.setBotRules({ fullSpeed: true }); // A turn every tick, as a real player gets.
    const lines = [];
    t.mock.method(s.player, "sendMessage", (line) => { lines.push(line); });
    people.push({ ...s, lines });
  }
  t.after(() => {
    for (const { player } of people) {
      if (Lobby.inQueue(player)) Lobby.leave(player);
      Match.matchFor(player)?.finish(false, "");
    }
    Lobby.cancelCountdown();
  });
  await people[0].ticks(1);
  return people;
}

const joinAll = (people, roles = ROLES) => people.map(({ player }, i) => Lobby.join(player, roles[i]));
const playing = ({ player }) => Match.matchFor(player) != null;
const at = ({ player }) => [player.getLocation().getX(), player.getLocation().getY()];
const goTo = ({ core, player }, [x, y]) => player.moveTo(new core.Location(x, y, 0));
/** Steps the world until `held` does, at most `most` ticks. */
async function until({ ticks }, held, most) {
  for (let i = 0; i < most && !held(); i++) await ticks(1);
  return held();
}

test("leaving the Outpost takes a player off the team: the place is free and the team starts without them", async (t) => {
  const people = await visitors(t, 6);
  const [first, gone, third, fourth, fifth, substitute] = people;
  assert.deepEqual(joinAll([first, gone, third, fourth]), [true, true, true, true]);
  goTo(gone, LUMBRIDGE);
  await first.ticks(1);
  assert.equal(Lobby.inQueue(gone.player), false, "off the team");
  assert.equal(gone.lines.at(-1), "You leave the team.");

  assert.equal(Lobby.join(fifth.player, ATTACKER), true);
  await first.ticks(START_TICKS);
  assert.deepEqual([people.some(playing), at(gone)], [false, LUMBRIDGE], "four at the Outpost are no team, and nobody is fetched");

  assert.equal(Lobby.join(substitute.player, COLLECTOR), true, "the free place can be taken");
  await first.ticks(START_TICKS);
  assert.deepEqual(people.map(playing), [true, false, true, true, true, true]);
  assert.deepEqual(at(gone), LUMBRIDGE);
});

test("a player who leaves during the countdown stops it, and the others are told", async (t) => {
  const people = await visitors(t, 5);
  joinAll(people);
  await people[0].ticks(4);
  goTo(people[1], LUMBRIDGE);
  await people[0].ticks(START_TICKS);
  assert.deepEqual([people.some(playing), at(people[1])], [false, LUMBRIDGE]);
  for (const other of [people[0], people[2], people[3], people[4]]) {
    assert.deepEqual([Lobby.inQueue(other.player), other.lines.at(-1)], [true, "A player has left your team. The game waits for another."]);
  }
});

test("a player on their way out on the very tick the game starts is not fetched back", async (t) => {
  for (const leaving of [
    (s) => goTo(s, LUMBRIDGE), // Landed, and the lobby hasn't heard yet.
    (s) => s.player.setTeleporting(true), // The teleport has begun.
  ]) {
    const people = await visitors(t, 5);
    joinAll(people);
    await people[0].ticks(Math.ceil(data.START_COUNTDOWN_SECONDS / 0.6) - 1);
    assert.equal(people.some(playing), false, "one tick to go");
    leaving(people[1]);
    await people[0].ticks(1);
    assert.deepEqual([people.some(playing), Lobby.inQueue(people[1].player)], [false, false]);
    people[1].player.setTeleporting(false);
    for (const { player } of people) if (Lobby.inQueue(player)) Lobby.leave(player);
  }
});

test("nobody joins a team from elsewhere, with a role prompt left open", async (t) => {
  const [s] = await visitors(t, 1);
  goTo(s, LUMBRIDGE);
  await s.ticks(1);
  assert.deepEqual([Lobby.join(s.player, ATTACKER), Lobby.inQueue(s.player)], [false, false]);
});

test("a second team plays while the first does, each in its own copy of the arena", async (t) => {
  const people = await visitors(t, 10);
  const [one, two] = [people.slice(0, 5), people.slice(5)];
  joinAll(one);
  await one[0].ticks(START_TICKS);
  assert.ok(one.every(playing));
  assert.deepEqual(joinAll(two), [true, true, true, true, true]);
  await one[0].ticks(START_TICKS);
  assert.ok(two.every(playing));

  const [first, second] = [Match.matchFor(one[0].player), Match.matchFor(two[0].player)];
  assert.notEqual(first, second);
  for (const [team, match] of [[one, first], [two, second]]) {
    for (const { player } of team) assert.deepEqual([Match.matchFor(player) === match, player.getPrivateArea() === match.area], [true, true]);
    for (const npc of match.npcs) assert.equal(npc.getPrivateArea(), match.area);
    const targets = () => [...match.npcs].map((npc) => npc.getCombat().getTarget()).filter(Boolean);
    assert.ok(await until(one[0], () => targets().length > 0, 60), "its Penance fight");
    assert.ok(targets().every((player) => Match.matchFor(player) === match), "only their own team");
  }
  const traps = (match) => match.traps.map((trap) => one[0].core.World.getObjects().includes(trap.object));
  assert.deepEqual([traps(first), traps(second)], [[true, true], [true, true]], "both arenas have their traps");

  goTo(one[0], LUMBRIDGE); // One of the first team leaves: their game is lost.
  await one[0].ticks(1);
  assert.deepEqual([first.ended, one.some(playing), two.every(playing), second.ended], [true, false, true, false]);
  assert.deepEqual(traps(second), [true, true], "the first game's end leaves the second's traps");
  assert.deepEqual(one.slice(1).map((s) => at(s)), one.slice(1).map(() => [data.SURFACE_RETURN.x, data.SURFACE_RETURN.y]));
});

test("two games on different waves keep their own Penance's strength", async (t) => {
  const people = await visitors(t, 10);
  const { NpcDefinition } = require("../dist/game/definition/NpcDefinition");
  const id = data.PENANCE_IDS.fighter[8]; // Waves 9 and 10 share their monsters' ids.
  const before = JSON.stringify([NpcDefinition.forId(id).getHitpoints(), NpcDefinition.forId(id).getStats(), NpcDefinition.forId(id).getCombatLevel()]);
  const api = { core: people[0].core, emitCustomEvent() {} };
  const matches = [9, 10].map((wave, i) => {
    const match = new Match.BarbarianAssaultMatch(api, people.slice(i * 5, i * 5 + 5).map(({ player }, role) => [player, ROLES[role]]), () => {});
    match.wave = wave;
    match.start();
    return match;
  });
  const fighters = matches.map((match) => [...match.npcs].find((npc) => match.npcMeta.get(npc).type === "fighter"));
  assert.deepEqual(fighters.map((npc) => npc.getId()), [id, id]);
  assert.deepEqual(fighters.map((npc) => npc.getMaxHitpoints()), [9, 10].map((wave) => data.WAVES[wave].fighter.hp));
  assert.deepEqual(fighters.map((npc) => npc.getCurrentDefinition().getStats().slice(0, 3)), [[69, 69, 69], [75, 75, 75]]);
  assert.equal(JSON.stringify([NpcDefinition.forId(id).getHitpoints(), NpcDefinition.forId(id).getStats(), NpcDefinition.forId(id).getCombatLevel()]), before,
    "the monster's own definition is untouched");

  const last = matches[1]; // The Queen's own spawn: a fighter turned into one, with the spawn's levels.
  last.spawnQueen();
  last.queenNextSpawn = last.elapsedTicks;
  last.processQueen();
  const spawn = [...last.npcs].find((npc) => last.npcMeta.get(npc).type === "queenspawn");
  assert.deepEqual([spawn.getCurrentDefinition().getStats(), spawn.getHitpoints(), spawn.getMaxHitpoints()],
    [NpcDefinition.forId(data.NPC.QUEEN_SPAWN).getStats(), 30, 30]);
});
