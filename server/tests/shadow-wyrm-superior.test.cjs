// Run after `yarn build`: node --test tests/shadow-wyrm-superior.test.cjs
// A superior Shadow Wyrm spawns burrowed (10398) and goes for its player: it must rise as 10399 before it
// attacks, and die in that form (issue #792). Real Slayer, DormantNpcs and Wyrms plugins, real combat cycle.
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
  require("../plugins/skills/Slayer.plugin").register(api);
  require("../plugins/npcs/Wyrms.plugin").register(api);
  Dormant.register(api);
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
  player.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 99);
  player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99);
  player.setHitpoints(99);
  return player;
}

/** One world tick's order: tasks, then the NPC's combat. Returns the animations it played. */
function tick(npc) {
  World.processCycle = World.getProcessCycle() + 1;
  TaskManager.process();
  HitQueue.processAll(World.getProcessCycle());
  npc.getCombat().preMovementProcess();
  npc.getCombat().postMovementProcess();
}

function record(npc) {
  const shown = [];
  const perform = npc.performAnimation.bind(npc);
  npc.performAnimation = (animation) => { shown.push([animation.getId(), npc.getId()]); return perform(animation); };
  return shown;
}

test("a superior Shadow Wyrm rises before its first attack, dies risen, and brings another burrowed one", (t) => {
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

  for (let i = 0; i < 8 && shown.length < 2; i++) tick(superior);
  assert.deepEqual(shown[0], [8761, RISEN], "it rises first, as the risen form");
  assert.ok([8270, 8271].includes(shown[1]?.[0]), `then attacks (${shown[1]})`);
  assert.equal(shown[1][1], RISEN);
  assert.equal(Superiors.isSuperior(superior), true, "still a superior, for its XP and drops");

  const definition = superior.getCurrentDefinition();
  assert.equal(superior.getMaxHitpoints(), 290);
  assert.equal(definition.getDeathAnim(), 8272);
  const again = Superiors.superiorAgain(player, superior, () => 0);
  spawned.push(again);
  assert.equal(again.getId(), BURROWED, "another starts burrowed too");
});
