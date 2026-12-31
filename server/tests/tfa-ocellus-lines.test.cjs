// Run after `yarn build`: node --test tests/tfa-ocellus-lines.test.cjs
//
// Ocellus' first phase: the lines and what he throws while he walks. Wiki (The Fractured Archive/Strategies, Ocellus -
// phase 1): "the entire team must step on them in tandem to successfully block the energy"; "The player will take minor
// damage from blocking the flow of energy, but gain "healing charges""; "When attacking, these charges will be expended".
// His charge a step (4 in a duo, 2 with three or four, 1 with five or six) is from the rev 241 spectator captures, as is
// that a change of style in flight can be prayed against (docs/fractured-archive.md). Real players in the real room.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { PluginManager } = require("../dist/plugins/PluginManager");

const TFA = "../plugins/minigames/tfa";
const GUARDIAN_AT = [4127, 5574, 0];
const LINE = { near: { x: 4130, y: 5669 }, way: [-1, 0], length: 8 };
let core, Parties, Raid, Shared, Ocellus;

before(async () => {
  await h.setup([GUARDIAN_AT, [4127, 5673]]);
  new NpcDefinitionLoader().load();
  core = h.core;
  Parties = require(`${TFA}/Parties.FracturedArchive`);
  Raid = require(`${TFA}/RaidState.FracturedArchive`);
  Shared = require(`${TFA}/Shared.FracturedArchive`);
  Ocellus = require(`${TFA}/Ocellus.FracturedArchive`);
});
after(() => h.teardown());

const hitpoints = (player, level) => player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, level, false);

/** A party of `count` in his first phase, everything he does by himself held back: `due` has what would have come. */
function phaseOne(t, count) {
  const all = Array.from({ length: count }, () => h.actor(t, { at: GUARDIAN_AT, done: [] }));
  const players = all.map((f) => f.player);
  for (const player of players) {
    for (const skill of [core.Skill.HITPOINTS, core.Skill.PRAYER]) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
    player.setRegistered(true);
    player.setAutoRetaliate(false);
  }
  Parties.create(players[0]).members.push(...players.slice(1));
  const raid = Raid.begin(players[0]);
  t.after(() => raid.dispose());
  for (const player of players) raid.enter(player);
  const ticks = (n) => {
    for (let i = 0; i < n; i++) {
      for (const f of all) f.connection.processTurnPackets();
      core.World.process();
    }
  };
  ticks(10);
  raid.section = 3;
  for (const player of players) raid.moveTo(player, "OCELLUS");
  ticks(8);
  const room = raid.rooms.get("OCELLUS");
  room.start();
  room.gen++;
  room.boss.getMovementQueue().reset();
  const due = [];
  t.mock.method(room, "later", (after, action) => due.push({ after, action }));
  return { room, players, due, line: (standing) => {
    players.forEach((player, i) => player.moveTo(Shared.loc({ x: 4128, y: i < standing ? 5669 : 5675, z: 1 })));
    room.tendril(LINE, 60, 5);
    due.pop().action();
  } };
}

test("with the whole party on a line he gets nothing, and it costs each of them a little", (t) => {
  const { room, players, line } = phaseOne(t, 4);
  line(4);
  assert.equal(room.charge, 0);
  for (const player of players) assert.ok(player.getHitpoints() >= 96 && player.getHitpoints() <= 98, `has ${player.getHitpoints()} left`);
});

test("each of the party who is not on a line charges him", (t) => {
  for (const [size, step] of [[2, 4], [3, 2], [4, 2], [5, 1]]) {
    const { room, players, line } = phaseOne(t, size);
    line(size - 1);
    assert.equal(room.charge, step, `one of ${size} missing`);
    assert.equal(players.at(-1).getHitpoints(), 99, "it costs whoever stood off it nothing");
    if (size < 4) continue;
    line(1);
    assert.equal(room.charge, step + step * (size - 1), `only one of ${size} on it`);
  }
});

test("an attack on him spends the healing charges", (t) => {
  const { room, players: [player, other], line } = phaseOne(t, 2);
  line(2);
  line(2);
  hitpoints(player, 50);
  const attack = (target) => PluginManager.emitCombatHitRoll({ attacker: player, target, combatType: core.CombatType.RANGED });
  attack(other);
  assert.equal(player.getHitpoints(), 50, "only an attack on him does");
  attack(room.boss);
  assert.equal(player.getHitpoints(), 50 + 2 * Ocellus.DAMAGE.LINE_HEAL);
  attack(room.boss);
  assert.equal(player.getHitpoints(), 50 + 2 * Ocellus.DAMAGE.LINE_HEAL, "once each");
});

test("prayer against what he throws counts as it lands", (t) => {
  const { room, players, due } = phaseOne(t, 2);
  const [changes, drops] = players;
  const { PrayerHandler, CombatFactory } = core;
  t.mock.method(Math, "random", () => 0.9); // water: magic
  const landed = new Map();
  t.mock.method(CombatFactory, "executeHit", (hit) => landed.set(hit.getTarget(), hit.getTotalDamage()));
  changes.getPrayerActive()[PrayerHandler.PROTECT_FROM_MISSILES] = true;
  drops.getPrayerActive()[PrayerHandler.PROTECT_FROM_MAGIC] = true;
  room.basic();
  assert.equal(due.length, 2);
  assert.ok(due.every(({ after }) => after >= 3), "in flight");
  changes.getPrayerActive()[PrayerHandler.PROTECT_FROM_MAGIC] = true;
  drops.getPrayerActive()[PrayerHandler.PROTECT_FROM_MAGIC] = false;
  for (const { action } of due) action();
  assert.equal(landed.get(changes), 0, "up in time");
  assert.ok(landed.get(drops) > 0, "down too early");
});
