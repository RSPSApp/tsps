// Run after `yarn build`: node --test tests/tfa-xarth-smork-bleed.test.cjs
//
// Xarth's melee and the Smorks' ranged volley start the shared bleed (#8060). Wiki (The Fractured Archive/Strategies,
// 15430133): Xarth's melee "has a chance to apply a bleed that has a starting value of 2"; the Smorks' ranged attack,
// "If unblocked", can "inflict bleed starting at 2 damage". Real players in the real rooms with every plugin loaded; the
// attacks go through the rooms' own attack methods and land through the hit queue. The hits' timing is the shared
// bleed's (tests/bleed.test.cjs).
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

const TFA = "../plugins/minigames/tfa";
const GUARDIAN_AT = [4127, 5574, 0];
const START = "You have started bleeding!";
const BLEED_SPLAT = 67;
let core, Parties, Raid;

before(async () => {
  await h.setup([GUARDIAN_AT, [4184, 5535], [4190, 5598]]);
  new NpcDefinitionLoader().load();
  core = h.core;
  Parties = require(`${TFA}/Parties.FracturedArchive`);
  Raid = require(`${TFA}/RaidState.FracturedArchive`);
});
after(() => h.teardown());

function ticks(all, count) {
  for (let i = 0; i < count; i++) {
    for (const f of all) f.connection.processTurnPackets();
    core.World.process();
  }
}

/** A party of `count` in `key`'s room, with every hitsplat and bleed line each player gets recorded. */
function inRoom(t, key, count) {
  const all = Array.from({ length: count }, () => {
    const f = h.actor(t, { at: GUARDIAN_AT, done: [] });
    for (const skill of [core.Skill.HITPOINTS, core.Skill.PRAYER]) f.player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
    f.player.setRegistered(true);
    // Standing still: a player who retaliates runs at the boss, and running adds bleed hits (tests/bleed.test.cjs).
    f.player.setAutoRetaliate(false);
    return f;
  });
  const players = all.map((f) => f.player);
  const party = Parties.create(players[0]);
  for (const other of players.slice(1)) party.members.push(other);
  const raid = Raid.begin(players[0]);
  t.after(() => raid.dispose());
  for (const player of players) raid.enter(player);
  ticks(all, 10);
  raid.challengeStarted();
  raid.section = key === "XARTH" ? 3 : 1;
  raid.path[1] = "east";
  for (const player of players) raid.moveTo(player, key);
  ticks(all, 4);
  const room = raid.room;
  t.mock.method(room, "later", () => {});
  t.mock.method(room, "fighters", () => players);
  t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", () => true);
  const seen = new Map(players.map((p) => [p, { starts: 0, hits: [], bleeds: [] }]));
  for (const player of players) {
    const log = seen.get(player);
    t.mock.method(player, "sendMessage", (text) => { if (String(text).includes(START)) log.starts++; });
    const add = player.addTickHit.bind(player);
    t.mock.method(player, "addTickHit", (damage) => { (damage.getSplatType(true) === BLEED_SPLAT ? log.bleeds : log.hits).push(damage.getDamage()); add(damage); });
  }
  return { all, players, room, seen };
}

/** Runs `attack` with Math.random high (a near-max damage roll, the ranged volley), then restores it. */
function highRolls(t, attack) {
  const random = t.mock.method(Math, "random", () => 0.99);
  try {
    attack();
  } finally {
    random.mock.restore();
  }
}

test("Xarth's slash bleeds 2 a hit when its chance comes up, and only then", (t) => {
  const { all, players: [player], room, seen } = inRoom(t, "XARTH", 1);
  assert.ok(room.boss, "the Xarth room is built");
  const at = room.boss.getLocation();
  player.setLocation(new core.Location(at.getX() - 1, at.getY() + 1, at.getZ()));
  const log = seen.get(player);

  // The chance (ours) is set per slash: an own property shadows the room's roll.
  let bleeds = false;
  room.meleeBleeds = () => bleeds;
  room.slashes = () => true; // beside him, his ranged turn is only sometimes a slash (tests/tfa-xarth-slash.test.cjs)
  highRolls(t, () => room.ranged());
  ticks(all, 20);
  assert.equal(log.hits.length, 1, "control: the ranged turn was a slash");
  assert.ok(log.hits[0] > 0);
  assert.equal(log.starts, 0, "no bleed when the chance does not come up");
  assert.equal(log.bleeds.length, 0);

  bleeds = true;
  highRolls(t, () => room.ranged());
  ticks(all, 20);
  assert.equal(log.hits.length, 2);
  assert.equal(log.starts, 1);
  assert.equal(log.bleeds.join(","), "2,2,2");
});

test("an unblocked Smork ranged volley bleeds 2 a hit; Protect from Missiles blocks it and the bleed", (t) => {
  const { all, players: [target, open, prayed], room, seen } = inRoom(t, "BORK", 3);
  assert.ok(room.smork, "the Bork room is built");
  room.target = target;
  core.PrayerHandler.activatePrayerPrayerId(prayed, core.PrayerHandler.PROTECT_FROM_MISSILES);
  assert.equal(core.PrayerHandler.isActivated(prayed, core.PrayerHandler.PROTECT_FROM_MISSILES), true);
  highRolls(t, () => room.volley());
  ticks(all, 25);

  assert.equal(seen.get(target).hits.length, 0, "Bork's target is not in the volley");
  assert.equal(seen.get(open).hits.length, 1);
  assert.ok(seen.get(open).hits[0] > 0, "control: the volley hurt the unprotected player");
  assert.equal(seen.get(open).starts, 1);
  assert.equal(seen.get(open).bleeds.join(","), "2,2,2");
  assert.equal(seen.get(prayed).hits.join(","), "0", "Protect from Missiles blocks the volley");
  assert.equal(seen.get(prayed).starts, 0);
  assert.equal(seen.get(prayed).bleeds.length, 0);
});

test("a Smork potion volley does not bleed", (t) => {
  const { all, players: [target, open], room, seen } = inRoom(t, "BORK", 2);
  room.target = target;
  const random = t.mock.method(Math, "random", () => 0.2);
  try {
    room.volley();
  } finally {
    random.mock.restore();
  }
  ticks(all, 25);
  assert.equal(seen.get(open).hits.length, 1, "control: the potion volley reached the player");
  assert.equal(seen.get(open).starts, 0);
  assert.equal(seen.get(open).bleeds.length, 0);
});
