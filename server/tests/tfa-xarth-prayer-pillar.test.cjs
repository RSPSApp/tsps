// Run after `yarn build`: node --test tests/tfa-xarth-prayer-pillar.test.cjs
//
// What gets through the protection prayers in Xarth's room, and a player standing in for a pillar (#8585). Wiki (The
// Fractured Archive/Strategies, the older revision 15419132, so estimates): his magic has "a max hit of 9 through
// prayer" at 5 burn stacks, his melee "can be reduced by half with Protect from Melee"; "a player can act as a pillar. They
// will take the full damage, and those behind them will take 7 base damage and be inflicted with 1 burn stack. Players
// cannot stand on top of each other, or they will all take full damage". Burn: "on the same row/column". Real players in
// the real room with every plugin loaded.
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

/** A party of `count` inside a new raid. */
function party(t, count) {
  const all = Array.from({ length: count }, () => {
    const f = h.actor(t, { at: GUARDIAN_AT, done: [] });
    for (const skill of [core.Skill.HITPOINTS, core.Skill.PRAYER]) f.player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
    f.player.setRegistered(true);
    f.player.setAutoRetaliate(false);
    return f;
  });
  const players = all.map((f) => f.player);
  const group = Parties.create(players[0]);
  for (const other of players.slice(1)) group.members.push(other);
  const raid = Raid.begin(players[0]);
  t.after(() => raid.dispose());
  for (const player of players) raid.enter(player);
  ticks(all, 10);
  return { all, players, raid };
}

const heal = (player) => player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false);

function xarthRoom(t, count) {
  const { all, players, raid } = party(t, count);
  raid.challengeStarted();
  raid.section = 3;
  raid.path[1] = "east";
  for (const player of players) raid.moveTo(player, "XARTH");
  ticks(all, 4);
  const { room } = raid;
  assert.ok(room?.boss, "the Xarth room is built");
  t.mock.method(room, "later", () => {});
  room.start();
  assert.deepEqual(room.fighters(), players, "everyone is fighting");
  return { players, room };
}

const place = (player, x, y) => player.setLocation(new core.Location(Xarth.LAYOUT.boss.x + x, Xarth.LAYOUT.boss.y + y, 0));

/** The most `attack` deals the player under `prayer`, rolled through the room's own strike and hit hook. */
function hardest(t, room, player, prayer, attack) {
  t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", () => true);
  t.mock.method(core.PrayerHandler, "isActivated", (who, id) => who === player && id === prayer);
  const hits = [];
  const strike = room.strike;
  t.mock.method(room, "strike", (npc, target, style, max, delay, options) => {
    const hit = strike.call(room, npc, target, style, max, 5, options);
    hits.push(hit);
    return hit;
  });
  t.mock.method(Math, "random", () => 0.9999);
  attack();
  assert.equal(hits.length, 1);
  return player.manipulateHit(hits[0]).getTotalDamage();
}

test("his magic through Protect from Magic: at most 7, 9 at 5 burn stacks, 11 at 8", (t) => {
  const { players: [player], room } = xarthRoom(t, 1);
  place(player, 6, 1);
  for (const [stacks, most] of [[0, 7], [5, 9], [8, 11]]) {
    room.burns.clear();
    if (stacks) room.addBurn(player, stacks);
    assert.equal(hardest(t, room, player, core.PrayerHandler.PROTECT_FROM_MAGIC, () => room.magic()), most, `${stacks} stacks`);
    t.mock.restoreAll();
    t.mock.method(room, "later", () => {});
  }
});

test("Protect from Melee halves his slash", (t) => {
  const { players: [player], room } = xarthRoom(t, 1);
  place(player, 3, 1);
  assert.equal(hardest(t, room, player, core.PrayerHandler.PROTECT_FROM_MELEE, () => room.melee(player)), 17);
});

test("a magic attack adds one stack, whatever the size of the party", (t) => {
  const { players: [player], room } = xarthRoom(t, 1);
  const hit = { getAttacker: () => room.boss, getHits: () => [], getCombatType: () => core.CombatType.MAGIC };
  for (const size of [1, 3, 4, 8]) {
    room.burns.clear();
    room.size = size;
    room.modifyPlayerHit(player, hit);
    assert.equal(room.burnStacks(player), 1, `a party of ${size}`);
  }
});

test("a player in front takes the wave for those behind on the same row or column; on one tile all take it", (t) => {
  const { players, room } = xarthRoom(t, 2);
  t.mock.method(Shared, "random", (min, max) => max);
  const wave = (front, back) => {
    room.burns.clear();
    players.forEach(heal);
    place(players[0], ...front);
    place(players[1], ...back);
    room.waveOn(players.map((player) => Shared.tileOf(player)));
    return players.map((player) => [99 - player.getHitpoints(), room.burnStacks(player)]);
  };
  const full = [45, 3];
  const behind = [7, 1];
  assert.deepEqual(wave([4, 1], [5, 1]), [full, behind], "a row");
  assert.deepEqual(wave([1, -2], [1, -4]), [full, behind], "a column");
  assert.deepEqual(wave([-1, 0], [-3, 0]), [full, behind], "west of him");
  assert.deepEqual(wave([4, 1], [4, 1]), [full, full], "on one tile");
  assert.deepEqual(wave([4, 1], [5, 2]), [full, full], "another row");
  assert.deepEqual(wave([4, 1], [-3, 1]), [full, full], "his other side");
});
