// Run after `yarn build`: node --test tests/tfa-xarth-slash.test.cjs
//
// Xarth's slash in both phases (#8585). Wiki (The Fractured Archive/Strategies, oldid 15437710): "melee is used in both
// phases", beside magic in the first and ranged in the second. The recordings (phase two) show someone beside him
// taking either a slash or a ranged attack. Real players in his room with every plugin loaded; his turns are the
// room's own, and the hits land through the hit queue.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

const TFA = "../plugins/minigames/tfa";
const GUARDIAN_AT = [4127, 5574, 0];
let core, Parties, Raid, Shared, Xarth;

before(async () => {
  await h.setup([GUARDIAN_AT, [4184, 5535]]);
  new NpcDefinitionLoader().load();
  core = h.core;
  Parties = require(`${TFA}/Parties.FracturedArchive`);
  Raid = require(`${TFA}/RaidState.FracturedArchive`);
  Shared = require(`${TFA}/Shared.FracturedArchive`);
  Xarth = require(`${TFA}/Xarth.FracturedArchive`);
});
after(() => h.teardown());

function ticks(all, count) {
  for (let i = 0; i < count; i++) {
    for (const f of all) f.connection.processTurnPackets();
    core.World.process();
  }
}

/** Two players in his started room: `near` at `offset` from his south-west tile, `far` across the arena. */
function xarthRoom(t, offset) {
  const all = [0, 1].map(() => {
    const f = h.actor(t, { at: GUARDIAN_AT, done: [] });
    for (const skill of [core.Skill.HITPOINTS, core.Skill.PRAYER]) f.player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
    f.player.setRegistered(true);
    f.player.getCombat().setAutoRetaliate?.(false);
    return f;
  });
  const [near, far] = all.map((f) => f.player);
  Parties.create(near);
  const raid = Raid.begin(near);
  t.after(() => raid.dispose());
  for (const player of [near, far]) raid.enter(player);
  ticks(all, 10);
  raid.challengeStarted();
  raid.section = 3;
  raid.path[1] = "east";
  for (const player of [near, far]) raid.moveTo(player, "XARTH");
  ticks(all, 4);
  const room = raid.room;
  assert.ok(room?.boss, "the Xarth room is built");
  t.mock.method(room, "later", () => {});
  t.mock.method(room, "fighters", () => [near, far]);
  room.start();
  const { boss } = Xarth.LAYOUT;
  const place = (player, [dx, dy]) => player.setLocation(new core.Location(boss.x + dx, boss.y + dy, boss.z));
  place(near, offset);
  place(far, [8, 1]);
  t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", () => true);
  const swings = [];
  t.mock.method(room, "strike", (npc, player, style) => {
    swings.push(`${style} ${player === near ? "near" : "far"}`);
    return { getHits: () => [] };
  });
  const played = [];
  t.mock.method(room.boss, "performAnimation", (animation) => { played.push(animation.getId()); });
  return { room, swings, played };
}

const seq = (name) => Shared.named("seq", name);

for (const [turn, style, sequence] of [["magic", "magic", "xarth_attack_magic_01"], ["ranged", "ranged", "xarth_attack_ranged_01"]]) {
  test(`his ${turn} turn on someone beside him is a slash or the ${style} attack, by the roll`, (t) => {
    const { room, swings, played } = xarthRoom(t, [3, 3]); // the corner tile next to his 3x3 footprint
    room.phaseTwo = turn === "ranged";
    room.slashes = () => true;
    room[turn]();
    room.slashes = () => false;
    room[turn]();
    assert.equal(swings.join(", "), `melee near, ${style} near`, "whoever is beside him is the target either way");
    assert.equal(played.join(), [seq("xarth_attack_melee_01"), seq(sequence)].join());
  });

  test(`his ${turn} turn is never a slash with nobody beside him`, (t) => {
    const { room, swings } = xarthRoom(t, [4, 1]); // a tile short of him
    room.phaseTwo = turn === "ranged";
    room.slashes = () => true;
    for (let i = 0; i < 10; i++) room[turn]();
    assert.equal(swings.length, 10);
    assert.ok(swings.every((swing) => swing.startsWith(style)), swings.join());
  });
}

test("the slash roll is SLASH_CHANCE", (t) => {
  const { room } = xarthRoom(t, [3, 1]);
  let roll = Xarth.SLASH_CHANCE - 0.001;
  t.mock.method(Math, "random", () => roll);
  assert.equal(room.slashes(), true);
  roll = Xarth.SLASH_CHANCE;
  assert.equal(room.slashes(), false);
});
