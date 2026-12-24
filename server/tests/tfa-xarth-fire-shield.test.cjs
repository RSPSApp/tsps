// Run after `yarn build`: node --test tests/tfa-xarth-fire-shield.test.cjs
//
// Xarth's fire shield (#8585). Wiki (The Fractured Archive/Strategies, oldid 15437710): "Upon starting the encounter,
// Xarth has a fire shield that renders him immune to melee attacks"; in phase two he "will now also take regular damage
// from melee attacks". A real player in Xarth's room with every plugin loaded; hits go through the NPC's own hit hook.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

const TFA = "../plugins/minigames/tfa";
const GUARDIAN_AT = [4127, 5574, 0];
let core, Parties, Raid;

before(async () => {
  await h.setup([GUARDIAN_AT, [4184, 5535]]);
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

/** A hit of `raw` from the player in one style, through the boss's hit hook as it lands. */
function landed(player, npc, method, raw) {
  const original = core.CombatFactory.getHitDamage;
  core.CombatFactory.getHitDamage = () => new core.HitDamage(raw, core.HitMask.RED);
  let hit;
  try {
    hit = new core.PendingHit(player, npc, method, { rollAccuracy: false });
  } finally {
    core.CombatFactory.getHitDamage = original;
  }
  npc.manipulateHit(hit);
  return hit.getTotalDamage();
}

test("melee does nothing to Xarth in phase one and lands in phase two; ranged and magic land in both", (t) => {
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
  raid.section = 3;
  raid.path[1] = "east";
  raid.moveTo(player, "XARTH");
  ticks([f], 4);
  const room = raid.room;
  assert.ok(room?.boss, "the Xarth room is built");
  t.mock.method(room, "later", () => {});
  const boss = room.boss;
  const melee = new core.MeleeCombatMethod();

  assert.equal(room.phaseTwo, undefined, "phase one");
  assert.equal(landed(player, boss, melee, 30), 0, "his fire shield: melee lands for nothing");
  assert.equal(landed(player, boss, core.CombatFactory.RANGED_COMBAT, 30), 30, "ranged still lands");
  assert.equal(landed(player, boss, core.CombatFactory.MAGIC_COMBAT, 30), 30, "magic still lands");

  room.startPhaseTwo();
  assert.equal(room.phaseTwo, true);
  assert.equal(landed(player, boss, melee, 30), 30, "phase two: melee does regular damage");
});
