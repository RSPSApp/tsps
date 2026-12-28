// The key zombie in Melzar's Maze (NPC 3980) is removed 7 ticks after its death animation (rsprox 243/971032
// ticks 19302 to 19309, and 240/911378, 242/900232, 243/920958, 923093, 923191, 923265: 7 in every one). Its
// swing 5571, block 5574 and death 5575 are the animations the cache gives it, which the recordings show; this
// pins them too. Run after `yarn build`.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core;
let next = 8300;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(2933, 9644);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function fight(t, id) {
  let cycle = 1000;
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("zomanim" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(2932, 9644, 0));
  p.needsPlacement = false;
  const npc = new NPC(id, new core.Location(2933, 9644, 0));
  const animations = [], sounds = [];
  const original = npc.performAnimation.bind(npc);
  t.mock.method(npc, "performAnimation", (animation) => { animations.push([animation.getId(), cycle]); return original(animation); });
  const sender = p.getPacketSender();
  const sendSound = sender.sendSoundEffect.bind(sender);
  t.mock.method(sender, "sendSoundEffect", (...args) => { sounds.push([args[0], cycle]); return sendSound(...args); });
  t.after(() => core.TaskManager.cancelTasks(p.getIndex()));
  const tick = () => {
    cycle++;
    core.TaskManager.process();
    npc.process();
    p.getCombat().preMovementProcess();
    p.getCombat().postMovementProcess();
    p.getSkillManager().setCurrentLevels(core.Skill.HITPOINTS, 99);
  };
  npc.setRegistered(true);
  p.getCombat().attack(npc);
  npc.getCombat().attack(p);
  return { p, npc, animations, sounds, tick, cycle: () => cycle };
}

test("the key zombie swings with 5571, dies with 5575 and is removed 7 ticks after it", (t) => {
  const f = fight(t, 3980);
  const def = f.npc.getDefinition();
  assert.deepEqual([def.getAttackAnim(), def.getDefenceAnim(), def.getDeathAnim()], [5571, 5574, 5575]);
  for (let i = 0; i < 40; i++) f.tick();
  const swings = f.animations.filter(([id]) => id === 5571);
  const swingSounds = f.sounds.filter(([id]) => id === 3763);
  assert.ok(swings.length > 3, "it swings");
  assert.deepEqual(swings.map(([, c]) => c), swingSounds.map(([, c]) => c), "each swing animation is on its sound's tick (#9014)");
  const queue = core.World.getRemoveNPCQueue();
  let removed = -1;
  f.npc.getCombat().addDamage(f.p, 1); // the death sound goes to damagers or the killer; every swing in the fight may have missed
  f.npc.setHitpoints(0);
  let animated = -1;
  for (let i = 0; i < 16; i++) {
    f.tick();
    if (removed < 0 && queue.includes(f.npc)) removed = f.cycle();
    if (animated < 0 && f.animations.some(([id]) => id === 5575)) animated = f.cycle();
  }
  assert.ok(animated > 0, "the death animation plays");
  assert.equal(f.animations.filter(([id]) => id === 5575).length, 1, "once");
  assert.equal(removed - animated, 7, "removed 7 ticks after the animation, as recorded");
  assert.equal(f.sounds.filter(([id]) => id === 3764).length, 1, "the death sound of #9014 is unchanged");
});

test("the other maze zombie (3981, never recorded dying) keeps the default timing", () => {
  assert.equal(core.NpcDefinition.forId(3981).deathTicks, 2);
});
