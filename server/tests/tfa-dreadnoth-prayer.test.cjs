// Run after `yarn build`: node --test tests/tfa-dreadnoth-prayer.test.cjs
//
// Dreadnoth and his jellies against prayer (#8585). Wiki (The Fractured Archive/Strategies, oldid 15437710): "If he
// reaches a player, he can deal up to 30 damage, even with Protect from Melee active" (his max hit is 45, Dreadnoth
// the Jellied infobox); the jellies "will attack with melee, which can be prayed against; however, the damage they
// would have dealt is instead replaced by prayer point drain". A real player in Dreadnoth's room with every plugin
// loaded; the hits are made and land through the engine's own hit path.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

const TFA = "../plugins/minigames/tfa";
const GUARDIAN_AT = [4127, 5574, 0];
let core, Parties, Raid, Shared;

before(async () => {
  await h.setup([GUARDIAN_AT, [4189, 5661]]);
  new NpcDefinitionLoader().load();
  core = h.core;
  Parties = require(`${TFA}/Parties.FracturedArchive`);
  Raid = require(`${TFA}/RaidState.FracturedArchive`);
  Shared = require(`${TFA}/Shared.FracturedArchive`);
});
after(() => h.teardown());

function ticks(all, count) {
  for (let i = 0; i < count; i++) {
    for (const f of all) f.connection.processTurnPackets();
    core.World.process();
  }
}

function dreadnothRoom(t) {
  const f = h.actor(t, { at: GUARDIAN_AT, done: [] });
  const player = f.player;
  for (const skill of [core.Skill.HITPOINTS, core.Skill.PRAYER]) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  player.setRegistered(true);
  Parties.create(player);
  const raid = Raid.begin(player);
  t.after(() => raid.dispose());
  raid.enter(player);
  ticks([f], 10);
  raid.challengeStarted();
  raid.section = 2;
  raid.path[0] = "east";
  raid.moveTo(player, "DREADNOTH");
  ticks([f], 4);
  const room = raid.room;
  assert.ok(room?.boss && room.jellies, "Dreadnoth's room is built");
  t.mock.method(room, "later", () => {});
  room.start();
  assert.ok(room.fighters().includes(player), "fighting in the room");
  return { f, player, room };
}

/** Every damage roll (and accuracy) comes out at `raw` while `action` runs. */
function rolling(raw, action) {
  const damage = core.CombatFactory.getHitDamage;
  const accuracy = core.AccuracyFormulasDpsCalc.rollAccuracy;
  core.CombatFactory.getHitDamage = () => new core.HitDamage(raw, core.HitMask.RED);
  core.AccuracyFormulasDpsCalc.rollAccuracy = () => true;
  try {
    return action();
  } finally {
    core.CombatFactory.getHitDamage = damage;
    core.AccuracyFormulasDpsCalc.rollAccuracy = accuracy;
  }
}

const prayer = (player) => player.getSkillManager().getCurrentLevel(core.Skill.PRAYER);

test("Dreadnoth's melee goes through Protect from Melee for up to 30 of its 45", (t) => {
  const { f, player, room } = dreadnothRoom(t);
  const at = room.boss.getLocation();
  player.moveTo(Shared.loc({ x: at.getX() - 1, y: at.getY() + 2, z: 0 }));
  ticks([f], 2);
  core.PrayerHandler.activatePrayerPrayerId(player, core.PrayerHandler.PROTECT_FROM_MELEE);
  assert.ok(Shared.isProtected(player, "melee"));
  const before = player.getHitpoints();
  rolling(45, () => room.melee(Shared.cycle()));
  ticks([f], 2);
  assert.equal(before - player.getHitpoints(), 30, "45 rolled, 30 through the prayer");
});

test("a jelly's melee: prayed against, it drains the prayer it would have dealt; unprayed, it hurts", (t) => {
  const { f, player, room } = dreadnothRoom(t);
  const at = Shared.tileOf(player);
  const jelly = room.raiseJelly({ x: at.x + 1, y: at.y }, 75);
  assert.ok(jelly, "a jelly rises");
  const method = jelly.getCombat().getMethod?.() ?? new core.MeleeCombatMethod();
  const land = () => {
    const hit = rolling(12, () => new core.PendingHit(jelly, player, method, { rollAccuracy: false }));
    core.CombatFactory.executeHit(hit);
  };

  core.PrayerHandler.activatePrayerPrayerId(player, core.PrayerHandler.PROTECT_FROM_MELEE);
  let hp = player.getHitpoints();
  let points = prayer(player);
  land();
  ticks([f], 1);
  assert.equal(hp - player.getHitpoints(), 0, "the prayer takes the damage");
  assert.equal(points - prayer(player), 12, "and the 12 it would have dealt comes off the prayer");

  core.PrayerHandler.deactivatePrayer(player, core.PrayerHandler.PROTECT_FROM_MELEE);
  hp = player.getHitpoints();
  points = prayer(player);
  land();
  ticks([f], 1);
  assert.equal(hp - player.getHitpoints(), 12, "unprayed, it hurts");
  assert.equal(points - prayer(player), 0, "and drains nothing");
});
