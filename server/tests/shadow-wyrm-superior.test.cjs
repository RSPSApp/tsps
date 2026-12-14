// Run after `yarn build`: node --test tests/shadow-wyrm-superior.test.cjs
// A superior Shadow Wyrm spawns burrowed (10398) and lies still until its player attacks it; then it rises as
// 10399, attacks, and dies in that form (issue #792). Real Slayer, DormantNpcs and Wyrms plugins, real combat cycle.
const previousBotsSetting = process.env.DISABLE_PLAYER_BOTS;
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { HitQueue } = require("../dist/game/content/combat/hit/HitQueue");
const { World } = require("../dist/game/World");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const Dormant = require("../plugins/npcs/DormantNpcs.plugin");
const Superiors = require("../plugins/skills/slayer/Superiors.Slayer");

const WYRM = 8611;
const BURROWED = 10398;
const RISEN = 10399;
let core;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3222, 3218);
  const api = PluginManager.createApi("ShadowWyrmTest");
  // The plugin loader's order: its canAttack handler runs before the Slayer level check.
  Dormant.register(api);
  require("../plugins/npcs/Wyrms.plugin").register(api);
  require("../plugins/skills/Slayer.plugin").register(api);
  Dormant._test.start(api);
  api.onCustomEvent("slayer:superior-spawn", (rule) => { rule.unlocked = true; });
  api.onCustomEvent("slayer:superior-again", (rule) => { rule.chance = 1; });
});

after(() => {
  if (previousBotsSetting === undefined) delete process.env.DISABLE_PLAYER_BOTS;
  else process.env.DISABLE_PLAYER_BOTS = previousBotsSetting;
});

function makePlayer() {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(9400);
  player.setUsername("shadowwyrm");
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(3222, 3218, 0));
  player.setNeedsPlacement(false);
  for (const skill of [core.Skill.HITPOINTS, core.Skill.SLAYER]) {
    player.getSkillManager().setMaxLevel(skill, 99);
    player.getSkillManager().setCurrentLevel(skill, 99);
  }
  player.setHitpoints(99);
  return player;
}

/** One world tick's order (World.process): tasks, each one's hits and combat (NPCs before players), then the hits left. */
function tick(...mobiles) {
  World.processCycle = World.getProcessCycle() + 1;
  TaskManager.process();
  for (const mobile of mobiles) {
    mobile.getCombat().getHitQueue().process(World.getProcessCycle());
    mobile.getCombat().preMovementProcess();
    mobile.getCombat().postMovementProcess();
  }
  HitQueue.processAll(World.getProcessCycle());
}

function record(npc) {
  const shown = [];
  const perform = npc.performAnimation.bind(npc);
  npc.performAnimation = (animation) => { shown.push([animation.getId(), npc.getId()]); return perform(animation); };
  return shown;
}

/** The player swings once at `npc`: its rise and first attack, as [ticks after the swing, animation, form]. */
function opening(player, npc) {
  const seen = [];
  let swing = null;
  const perform = npc.performAnimation.bind(npc);
  npc.performAnimation = (animation) => { seen.push([World.getProcessCycle(), animation.getId(), npc.getId()]); return perform(animation); };
  player.performAnimation = () => { swing ??= World.getProcessCycle(); };
  player.getCombat().attack(npc);
  for (let i = 0; i < 10 && seen.length < 2; i++) {
    tick(npc, player);
    if (swing != null) player.getCombat().reset();
  }
  const [rise, attack] = seen.map(([cycle, ...rest]) => [cycle - swing, ...rest]);
  return { rise, attack };
}

test("an ordinary wyrm rises the tick after the swing and attacks 2 later; a refused click leaves it burrowed", (t) => {
  const player = makePlayer();
  const wyrm = PluginManager.spawnNpc({ id: 8610, x: 3223, y: 3218, z: 0, wanderRadius: 0 });
  wyrm.setNeedsPlacement(false);
  t.after(() => {
    wyrm.getCombat().getHitQueue().clear();
    PluginManager.removeNpc(wyrm);
    TaskManager.cancelTasks(player.getIndex());
    player.setRegistered(false);
  });
  player.getSkillManager().setMaxLevel(core.Skill.SLAYER, 1);
  player.getSkillManager().setCurrentLevel(core.Skill.SLAYER, 1);
  player.getCombat().attack(wyrm);
  for (let i = 0; i < 5; i++) tick(wyrm, player);
  assert.equal(wyrm.getId(), 8610, "62 Slayer needed: the attack is refused and it stays burrowed");
  assert.equal(wyrm.getCombat().getTarget(), null);

  player.getSkillManager().setMaxLevel(core.Skill.SLAYER, 99);
  player.getSkillManager().setCurrentLevel(core.Skill.SLAYER, 99);
  assert.deepEqual(opening(player, wyrm), { rise: [1, 8268, WYRM], attack: [3, 8270, WYRM] });
});

test("a superior Shadow Wyrm lies burrowed until attacked, rises, dies risen, and brings another burrowed one", (t) => {
  const player = makePlayer();
  const spawned = [];
  t.after(() => {
    for (const npc of spawned) { npc.getCombat().getHitQueue().clear(); PluginManager.removeNpc(npc); }
    TaskManager.cancelTasks(player.getIndex());
    player.setRegistered(false);
  });
  const wyrm = PluginManager.spawnNpc({ id: WYRM, x: 3223, y: 3218, z: 0, wanderRadius: 0 });
  spawned.push(wyrm);

  const superior = Superiors.taskKill({ player, npc: wyrm }, () => 0);
  assert.ok(superior, "the kill brings its superior");
  spawned.push(superior);
  superior.setNeedsPlacement(false);
  assert.equal(superior.getId(), BURROWED);
  const shown = record(superior);

  for (let i = 0; i < 14; i++) {
    tick(superior);
    assert.equal(superior.getCombat().getTarget(), null, "it has no target, so it neither faces nor follows");
  }
  assert.deepEqual(shown, [], "left alone, it shows nothing");
  assert.equal(superior.getId(), BURROWED);
  assert.equal(player.getHitpoints(), 99);

  const fight = opening(player, superior);
  assert.deepEqual(fight.rise, [1, 8761, RISEN], "it rises the tick after the swing, as the risen form");
  assert.deepEqual(fight.attack, [3, 8270, RISEN], "and first attacks 3 ticks after the swing");
  assert.equal(Superiors.isSuperior(superior), true, "still a superior, for its XP and drops");

  const definition = superior.getCurrentDefinition();
  assert.equal(superior.getMaxHitpoints(), 290);
  assert.equal(definition.getDeathAnim(), 8272);
  const again = Superiors.superiorAgain(player, superior, () => 0);
  spawned.push(again);
  assert.equal(again.getId(), BURROWED, "another starts burrowed too");
});
