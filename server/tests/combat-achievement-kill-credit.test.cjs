// Run after `yarn build`: node --test tests/combat-achievement-kill-credit.test.cjs
// A Combat Achievement about how a boss was killed goes to the player who got the kill, as its kill count and loot do.
// Wiki, Toppling the Diarchy: "Ensure you have kill credit on both". Real players, bosses, hits and deaths.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { World } = require("../dist/game/World");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { FightType } = require("../dist/game/content/combat/FightType");
const { PendingHit } = require("../dist/game/content/combat/hit/PendingHit");
const { MeleeCombatMethod } = require("../dist/game/content/combat/method/impl/MeleeCombatMethod");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const Progress = require("../plugins/achievements/combatachievements/Progress.CombatAchievements");
const Data = require("../plugins/achievements/combatachievements/Data.CombatAchievements");

let core, N;
let next = 9800;
let cycle = 90000;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  N = core.NpcIdentifiers;
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const tick = (n = 1) => { for (let i = 0; i < n; i++) { cycle += 1; core.TaskManager.process(); } };

function character(t) {
  t.mock.method(World, "getProcessCycle", () => cycle);
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setUsername(`killcredit${next++}`);
  player.setAttribute("bot-skip-persistence", true);
  assert.ok(World.getPlayers().add(player, false));
  player.setRegistered(true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(3222, 3222, 0));
  for (const skill of core.Skill.values()) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  player.setHitpoints(99);
  player.setFightType(FightType.DAGGER_STAB);
  t.after(() => {
    core.TaskManager.cancelTasks(player.getIndex());
    World.getPlayers().remove(player);
    player.setRegistered(false);
  });
  return player;
}

function boss(id) {
  const npc = core.NPC.create(id, new core.Location(3223, 3222, 0));
  npc.setRegistered(true);
  return npc;
}

/** The player's hit, landing on this tick. */
function strike(player, npc, damage) {
  CombatFactory.addPendingHit(new PendingHit(player, npc, new MeleeCombatMethod(), { delay: 0, damage, rollAccuracy: false, experience: false, bypassProtectionPrayer: true }));
  cycle += 1;
  npc.getCombat().getHitQueue().process(cycle);
}

/** The last hit on each, and their deaths through the real death task. */
function finish(player, ...bosses) {
  for (const npc of bosses) strike(player, npc, npc.getHitpoints());
  assert.equal(bosses.every((npc) => npc.getHitpoints() === 0), true);
  tick(12);
}

/** The player dies and comes back at the respawn point. */
function die(player) {
  player.setHitpoints(0);
  player.appendDeath();
  for (let i = 0; i < 20 && player.isDying; i++) tick();
  assert.equal(Boolean(player.isDying), false);
  assert.ok(player.getHitpoints() > 0);
}

const done = (player, name) => Progress.isComplete(player, Data.taskNamed(name).id);

for (const [task, name, more] of [
  ["Hide Penetration", "KING_BLACK_DRAGON"],
  ["Toppling the Diarchy", "DAGANNOTH_REX", ["DAGANNOTH_PRIME"]],
  ["Rapid Succession", "DAGANNOTH_REX", ["DAGANNOTH_PRIME", "DAGANNOTH_SUPREME"]],
]) {
  test(`${task}: a player who died in the fight doesn't get it from someone else's kill; the killer does`, (t) => {
    const [gone, killer] = [character(t), character(t)];
    const bosses = [name, ...(more ?? [])].map((key) => boss(N[key]));
    for (const npc of bosses) strike(gone, npc, 5);
    die(gone);
    finish(killer, ...bosses);
    assert.deepEqual([done(gone, task), done(killer, task)], [false, true]);
  });
}

test("two players in one fight: the kill's own player gets the task, whoever hit last", (t) => {
  const [most, last] = [character(t), character(t)];
  const dragon = boss(N.KING_BLACK_DRAGON);
  strike(most, dragon, 150);
  finish(last, dragon);
  assert.deepEqual([done(most, "Hide Penetration"), done(last, "Hide Penetration")], [true, false]);
  finish(last, boss(N.KING_BLACK_DRAGON));
  assert.equal(done(last, "Hide Penetration"), true, "their own kill");
});
