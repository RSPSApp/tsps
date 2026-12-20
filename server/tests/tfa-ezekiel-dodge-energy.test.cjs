// Run after `yarn build`: node --test tests/tfa-ezekiel-dodge-energy.test.cjs
//
// Ezekiel's dodges restore special attack energy (#8585). Wiki (The Fractured Archive/Strategies, oldid 15437710): a
// sword dodged at the last moment "will restore 5% special attack energy. In a four sword setup, only 5% energy will be
// restored, since they all launch on the same tick. On three sword setups, players who perfectly dodge the entire
// configuration will restore 15% energy"; in the finale "Each of the three dodges restores 5% special attack energy when
// timed correctly". Two real players in Ezekiel's room with every plugin loaded; the rolls are the room's own walk-click
// handling (routeRoll), and the swords and strikes are the room's, run on the ticks they are due.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

const TFA = "../plugins/minigames/tfa";
const GUARDIAN_AT = [4127, 5574, 0];
/** Wiki: 5% special attack energy a dodge. */
const DODGE = 5;
let core, Parties, Raid, Shared, Ezekiel;

before(async () => {
  await h.setup([GUARDIAN_AT, [4062, 5536]]);
  new NpcDefinitionLoader().load();
  core = h.core;
  Parties = require(`${TFA}/Parties.FracturedArchive`);
  Raid = require(`${TFA}/RaidState.FracturedArchive`);
  Shared = require(`${TFA}/Shared.FracturedArchive`);
  Ezekiel = require(`${TFA}/Ezekiel.FracturedArchive`);
});
after(() => h.teardown());

function ticks(all, count) {
  for (let i = 0; i < count; i++) {
    for (const f of all) f.connection.processTurnPackets();
    core.World.process();
  }
}

/** Two real players in Ezekiel's room, the room's own timers captured instead of run. */
function setup(t) {
  const all = [0, 1].map(() => {
    const f = h.actor(t, { at: GUARDIAN_AT, done: [] });
    for (const skill of [core.Skill.HITPOINTS, core.Skill.PRAYER]) f.player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
    f.player.setRegistered(true);
    return f;
  });
  const [dodger, still] = all.map((f) => f.player);
  const party = Parties.create(dodger);
  party.members.push(still);
  const raid = Raid.begin(dodger);
  t.after(() => raid.dispose());
  for (const player of [dodger, still]) raid.enter(player);
  ticks(all, 10);
  raid.challengeStarted();
  raid.section = 1;
  raid.path[1] = "west";
  for (const player of [dodger, still]) raid.moveTo(player, "EZEKIEL");
  ticks(all, 3);
  const room = raid.room;
  assert.ok(room instanceof Ezekiel.EzekielRoom, "Ezekiel's room is built");
  const timers = [];
  t.mock.method(room, "later", (after, action) => timers.push({ after, action }));
  t.mock.method(room, "fighters", () => [dodger, still]);
  t.mock.method(room, "isStarted", () => true);
  for (const sword of [...room.swords.keys()]) room.despawn(sword);
  room.swords.clear();
  const z = dodger.getLocation().getZ();
  const place = (player, x, y) => player.setLocation(new core.Location(x, y, z));
  for (const player of [dodger, still]) player.setSpecialPercentage(50);
  return { room, timers, dodger, still, place };
}

/** Runs (and removes) the captured timers due `after` ticks on. */
function run(timers, after) {
  for (const timer of timers.filter((entry) => entry.after === after)) {
    timers.splice(timers.indexOf(timer), 1);
    timer.action();
  }
}

test("four swords on one tick: a roll out of their lanes restores 5% once; standing in them restores nothing", (t) => {
  const { room, timers, dodger, still, place } = setup(t);
  // The cross: a vertical lane over x 4059-4061 and a horizontal one over y 5534-5536.
  room.raiseSwords([["N", 4059, 0], ["S", 4059, 0], ["W", 5534, 0], ["E", 5534, 0]]);
  assert.equal(room.swords.size, 4);
  for (const state of room.swords.values()) state.fliesAt = Shared.cycle() + 1;
  place(dodger, 4060, 5535);
  place(still, 4061, 5536);
  assert.equal(room.routeRoll(dodger, { x: 4063, y: 5532 }), true, "the click rolls the dodger out of both lanes");
  run(timers, Ezekiel.TIME.FLY);
  assert.equal(dodger.getSpecialPercentage(), 50 + DODGE, "one dodge's energy for swords flying together");
  assert.equal(still.getSpecialPercentage(), 50, "no energy for a player the swords went through");
  assert.ok(still.getHitpoints() < 99, "control: the swords hurt the one who stayed");
});

test("three swords a tick apart: a roll out of each restores 5% each, 15% in all", (t) => {
  const { room, timers, dodger, still, place } = setup(t);
  room.raiseSwords([["N", 4059, 0], ["N", 4062, 1], ["N", 4065, 2]]);
  for (const state of room.swords.values()) state.fliesAt = Shared.cycle() + 1;
  place(dodger, 4060, 5534);
  place(still, 4057, 5534);
  assert.equal(room.routeRoll(dodger, { x: 4063, y: 5534 }), true);
  run(timers, Ezekiel.TIME.FLY);
  assert.equal(dodger.getSpecialPercentage(), 55, "the first sword dodged");
  assert.equal(room.routeRoll(dodger, { x: 4066, y: 5534 }), true);
  run(timers, Ezekiel.TIME.FLY + 1);
  assert.equal(dodger.getSpecialPercentage(), 60, "the second");
  assert.equal(room.routeRoll(dodger, { x: 4063, y: 5534 }), true);
  run(timers, Ezekiel.TIME.FLY + 2);
  assert.equal(dodger.getSpecialPercentage(), 65, "the third: 15% for the whole configuration");
  assert.equal(still.getSpecialPercentage(), 50, "no energy for a player outside every lane who never rolled");
});

test("the finale: each strike rolled clear of restores 5%; standing on a tile it spares restores nothing", (t) => {
  const { room, timers, dodger, still, place } = setup(t);
  let clock = Shared.cycle();
  t.mock.method(Shared, "cycle", () => clock);
  // In order, so the strikes spare the north, middle and south rows' east tiles (4064, 5536 / 5535 / 5534).
  t.mock.method(Shared, "shuffle", (list) => [...list]);
  room.finale();
  run(timers, Ezekiel.TIME.FINALE_SETUP);
  run(timers, Ezekiel.TIME.FINALE_SWORDS);
  timers.length = 0;
  place(dodger, 4062, 5534);
  place(still, 4064, 5536);
  room.barrage();
  const strikes = [...timers].sort((a, b) => a.after - b.after);
  assert.equal(strikes.length, 3, "three strikes a tick apart");
  const safe = [5536, 5535, 5534];
  strikes.forEach((strike, step) => {
    clock += 1;
    assert.equal(room.routeRoll(dodger, { x: 4064, y: safe[step] }), true, `roll ${step + 1}`);
    strike.action();
    assert.equal(dodger.getSpecialPercentage(), 50 + DODGE * (step + 1), `after strike ${step + 1}`);
  });
  assert.equal(still.getSpecialPercentage(), 50, "spared by the first strike without rolling: nothing");
});
