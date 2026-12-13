// Run after `yarn build`: node --test tests/shade-shadows-rise.test.cjs
// The shades' shadows rise as live's do (1,051 Loar rises in 9 rsprox recordings, 105532 and 105977 the most): one
// hunting a player rises beside them, one that is hit rises where it is; it stands still for 2 ticks and
// attacks 6 ticks after rising, or on arrival when it has to walk. Real plugin, real combat cycle (issue #793).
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
const Common = require("../plugins/minigames/shadesofmortton/Common.ShadesOfMortton");
const Shades = require("../plugins/minigames/shadesofmortton/Shades.ShadesOfMortton");

const PAIRS = [[1276, 1277], [1279, 1280], [1281, 1282], [1283, 1284], [1285, 1286], [6143, 10589]];
const [SHADOW, SHADE] = PAIRS[0];
const RISE = 1288;
const ATTACK = 1283;
let core;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3222, 3218);
  require("../plugins/minigames/ShadesOfMortton.plugin").register(PluginManager.createApi("ShadeShadowsTest"));
});

after(() => {
  if (previousBotsSetting === undefined) delete process.env.DISABLE_PLAYER_BOTS;
  else process.env.DISABLE_PLAYER_BOTS = previousBotsSetting;
});

function scene(t, { shadowId = SHADOW, x }) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(9410);
  player.setUsername("shadefighter");
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(3222, 3218, 0));
  player.setNeedsPlacement(false);
  player.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 99);
  player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99);
  player.setHitpoints(99);
  const npc = PluginManager.spawnNpc({ id: shadowId, x, y: 3218, z: 0, wanderRadius: 0 });
  npc.setNeedsPlacement(false);
  t.after(() => {
    npc.getCombat().reset();
    npc.getCombat().getHitQueue().clear();
    PluginManager.removeNpc(npc);
    TaskManager.cancelTasks(player.getIndex());
    player.setRegistered(false);
  });
  const shown = [];
  const perform = npc.performAnimation.bind(npc);
  npc.performAnimation = (animation) => { shown.push([World.getProcessCycle(), animation.getId(), npc.getId()]); return perform(animation); };
  return { player, npc, shown };
}

/** One world tick's order (World.process): tasks, the NPC's hits, combat and step, then the hits left. */
function tick(npc) {
  World.processCycle = World.getProcessCycle() + 1;
  TaskManager.process();
  npc.getCombat().getHitQueue().process(World.getProcessCycle());
  npc.getCombat().preMovementProcess();
  npc.getMovementQueue().process();
  npc.getCombat().postMovementProcess();
  HitQueue.processAll(World.getProcessCycle());
}

/** The player's hit lands on the shadow: its rise, then its reply. */
function land(npc, player) {
  npc.manipulateHit({});
  npc.getCombat().attack(player, true);
}

const distance = (npc, player) => npc.getLocation().getDistance(player.getLocation());

for (const [shadowId, shadeId] of PAIRS) {
  test(`shadow ${shadowId}, beside its player, rises as ${shadeId} instead of swinging and attacks 6 ticks later`, (t) => {
    const { player, npc, shown } = scene(t, { shadowId, x: 3223 });
    const roles = () => {
      const definition = npc.getCurrentDefinition();
      return [definition.getAttackAnim(), definition.getDefenceAnim(), definition.getDeathAnim()];
    };
    assert.ok(!roles().some((id) => [422, 424, 836].includes(id)), "no human animation as a shadow");
    npc.getCombat().attack(player);
    for (let i = 0; i < 9 && shown.length < 2; i++) tick(npc);
    const [rise, attack] = shown;
    assert.deepEqual(rise.slice(1), [RISE, shadeId]);
    assert.deepEqual(attack, [rise[0] + 6, ATTACK, shadeId]);
    assert.deepEqual(roles(), [1283, 1286, 1287]);
  });
}

test("a shadow hunting from afar walks up as a shadow and rises on the tick it arrives", (t) => {
  const { player, npc, shown } = scene(t, { x: 3226 });
  npc.getCombat().attack(player);
  let last = npc.getLocation();
  while (shown.length === 0) {
    assert.equal(npc.getId(), SHADOW);
    last = npc.getLocation().clone();
    tick(npc);
    assert.ok(World.getProcessCycle() < 1000);
  }
  assert.equal(distance(npc, player), 1);
  assert.ok(!npc.getLocation().equals(last), "it stepped there that same tick");
  assert.deepEqual(shown[0].slice(1), [RISE, SHADE]);
});

test("one hit from afar rises where it is, stands for 2 ticks, then walks over and attacks on arrival", (t) => {
  const { player, npc, shown } = scene(t, { x: 3226 });
  tick(npc);
  const from = npc.getLocation().clone();
  land(npc, player);
  assert.equal(npc.getId(), SHADE);
  const rose = World.getProcessCycle();
  tick(npc);
  assert.ok(npc.getLocation().equals(from), "still rising");
  tick(npc);
  assert.ok(!npc.getLocation().equals(from), "its first step is 2 ticks after the rise");
  while (distance(npc, player) > 1) tick(npc);
  const arrived = World.getProcessCycle();
  while (shown.length < 2 && World.getProcessCycle() < rose + 12) tick(npc);
  assert.equal(shown[1][1], ATTACK);
  assert.ok(shown[1][0] - arrived <= 1, `attacked ${shown[1][0] - arrived} ticks after arriving`);
  assert.ok(shown[1][0] - rose >= 3 && shown[1][0] - rose < 6);
});

test("a hit landing while it rises doesn't put its first attack off", (t) => {
  const { player, npc, shown } = scene(t, { x: 3223 });
  land(npc, player);
  const rose = World.getProcessCycle();
  for (let i = 0; i < 8; i++) {
    tick(npc);
    if (World.getProcessCycle() === rose + 5) npc.getCombat().extendAttackDelay(2); // the flinch
  }
  assert.deepEqual(shown.slice(0, 2), [[rose, RISE, SHADE], [rose + 6, ATTACK, SHADE]]);
});

test("left alone while rising it can walk again, and it sinks back 68 ticks after its last fight", (t) => {
  const { npc } = scene(t, { x: 3223 });
  npc.manipulateHit({});
  assert.equal(npc.getMovementQueue().getMobility().canMove(), false);
  for (let i = 0; i < 2; i++) TaskManager.process();
  assert.equal(npc.getMovementQueue().getMobility().canMove(), true);
  for (let i = 2; i < 67; i++) TaskManager.process();
  assert.equal(npc.getId(), SHADE);
  TaskManager.process();
  assert.equal(npc.getId(), SHADOW);
  assert.equal(Shades.risen.has(npc), false);
});

test("the data pairs every shadow with its shade", () => {
  assert.deepEqual(Common.data.shades.map(({ shadow, shade }) => [Common.npcId(shadow), Common.npcId(shade)]), PAIRS);
});
