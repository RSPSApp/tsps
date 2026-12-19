// Run after `yarn build`: node --test tests/tzhaar-a-near-miss.test.cjs
//
// "A Near Miss!" (#8555), Wiki: "Complete the Fight Caves after surviving a hit from TzTok-Jad without praying";
// "The task requires TzTok-Jad to deal at least 1 damage to the player". A protection prayer is read as Jad attacks, so
// one switched on while his attack is in the air blocks nothing, and the hit still counts.
// Real: the player, Jad from the cache, the queued hit and its landing, every plugin. Seam: the hit's damage is set.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const Achievements = require("../plugins/minigames/tzhaar/CombatAchievements.TzhaarFightCaves");

const TASK = "A Near Miss!";
const TILE = [3222, 3218, 0];
let core;
let nextIndex = 8555;
let completed = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  const emit = PM.emitCustomEvent.bind(PM);
  PM.emitCustomEvent = (name, event) => {
    if (name === "combat-achievements:complete") completed.push(event.task);
    return emit(name, event);
  };
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const tick = (n = 1) => { for (let i = 0; i < n; i++) core.World.process(); };

function fixture(t) {
  completed = [];
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex?.(nextIndex);
  player.setUsername(`nearmiss${nextIndex++}`);
  player.setAttribute("bot-skip-persistence", true);
  for (const skill of core.Skill.values()) player.getSkillManager().setCurrentLevels(skill, 99).setMaxLevel(skill, 99);
  player.setHitpoints(99);
  player.setLocation(new core.Location(...TILE));
  assert.equal(core.World.getPlayers().add(player), true);
  player.setNeedsPlacement(false);
  t.after(() => {
    core.TaskManager.cancelTasks(player.getIndex());
    if (player.isRegistered()) core.World.getPlayers().removes(player);
    tick();
  });
  tick();
  const jad = core.NPC.create(core.NpcIdentifiers.TZTOK_JAD, new core.Location(TILE[0] + 3, TILE[1], 0));
  jad.isRegistered = () => true;
  Achievements.start(player);
  return { player, jad };
}

/** Jad's ranged hit of 40: `before` and `inFlight` switch Protect from Missiles as he attacks and once it is queued. */
function jadHits({ player, jad }, { before: prayedBefore, inFlight }) {
  const { PrayerHandler, CombatFactory } = core;
  const pray = (on) => (on ? PrayerHandler.activatePrayerPrayerId : PrayerHandler.deactivatePrayer).call(PrayerHandler, player, PrayerHandler.PROTECT_FROM_MISSILES);
  pray(prayedBefore);
  const hit = new core.PendingHit(jad, player, CombatFactory.RANGED_COMBAT, 3);
  hit.setTotalDamage(40);
  CombatFactory.addPendingHit(hit);
  tick(); // the player's turn this tick reads the prayer
  pray(inFlight);
  assert.equal(Boolean(PrayerHandler.isActivated(player, PrayerHandler.PROTECT_FROM_MISSILES)), inFlight, "control: the prayer as the hit lands");
  tick(4);
  return 99 - player.getHitpoints();
}

const awarded = (player) => {
  Achievements.finish(player, true);
  return completed.includes(TASK);
};

test("an unprayed hit that is survived awards it", (t) => {
  const f = fixture(t);
  assert.ok(jadHits(f, { before: false, inFlight: false }) > 0);
  assert.equal(awarded(f.player), true);
});

test("a prayer switched on after Jad attacked blocks nothing, and the hit still awards it", (t) => {
  const f = fixture(t);
  assert.ok(jadHits(f, { before: false, inFlight: true }) > 0, "control: the late prayer did not block it");
  assert.equal(awarded(f.player), true);
});

test("a hit prayed against does not, also with the prayer off by the time it lands", (t) => {
  for (const inFlight of [true, false]) {
    const f = fixture(t);
    assert.equal(jadHits(f, { before: true, inFlight }), 0, "control: blocked");
    assert.equal(awarded(f.player), false);
  }
});
