// Run after `yarn build`: node --test tests/lizardman-shaman.test.cjs
// The surface Lizardman shamans' jump and spawns, timed as rsprox 3276 (ticks 6666-6696). Real plugins, map, NPCs and Player.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, afterEach, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const Shaman = require("../plugins/bosses/LizardmanShaman.plugin");
let core;
const realRandom = Math.random;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(1310, 10095);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));
afterEach(() => { Math.random = realRandom; });

function scene(t, id = 8565) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setUsername("shaman" + Math.floor(Math.random() * 1e6));
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  const npc = PM.spawnNpc({ id, x: 1310, y: 10095, z: 0, wanderRadius: 0 });
  core.World.getAddNPCQueue().length && core.World.getAddNPCQueue().splice(0).forEach((n) => core.World.getNpcs().add(n));
  player.setLocation(new core.Location(1315, 10097, 0));
  const hits = [];
  t.mock.method(player.getCombat().getHitQueue(), "addPendingDamage", (list) => hits.push(...list.map((h) => h.getDamage())));
  t.after(() => { PM.removeNpc(npc); player.setRegistered(false); core.TaskManager.cancelTasks(player); });
  return { player, npc, hits };
}

function ticks(n) {
  for (let i = 0; i < n; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
  }
}

test("the jump lands 6 ticks on around the old tile and crushes only those still under it", (t) => {
  const { player, npc, hits } = scene(t);
  const at = player.getLocation().clone();
  assert.equal(Shaman._test.jump(npc, player), true);
  ticks(5);
  assert.equal(npc.getLocation().getX(), 1310, "still up");
  ticks(1);
  assert.deepEqual([npc.getLocation().getX(), npc.getLocation().getY()], [at.getX() - 1, at.getY() - 1]);
  assert.equal(hits.length, 1);
  assert.ok(hits[0] >= 20 && hits[0] <= 25, String(hits[0]));
  player.setLocation(new core.Location(1315, 10097, 0));
  assert.equal(Shaman._test.jump(npc, player), true);
  player.setLocation(new core.Location(1320, 10097, 0));
  ticks(6);
  assert.equal(hits.length, 1, "moved out of the landing");
});

test("a size 3 shaman's landing has the player's tile as its north-east (Wiki)", (t) => {
  const { player, npc } = scene(t, 6766);
  assert.equal(npc.getSize(), 3);
  const at = player.getLocation().clone();
  assert.equal(Shaman._test.jump(npc, player), true);
  ticks(6);
  assert.deepEqual([npc.getLocation().getX(), npc.getLocation().getY()], [at.getX() - 2, at.getY() - 2]);
});

test("three spawns appear 2 ticks after the cast and burst 3 ticks after they swell, hurting only those near", (t) => {
  const { player, npc, hits } = scene(t);
  const spawns = () => [...core.World.getNpcs()].concat(core.World.getAddNPCQueue()).filter((n) => n?.getId() === 6768);
  Shaman._test.summon(npc, player);
  ticks(1);
  assert.equal(spawns().length, 0);
  ticks(1);
  assert.equal(spawns().length, 3);
  ticks(7); // the one under the player: 5 to swell, 3 to burst
  assert.equal(hits.length, 0);
  ticks(1);
  assert.equal(hits.length, 1);
  assert.ok(hits[0] >= 5 && hits[0] <= 10, String(hits[0]));
  player.setLocation(new core.Location(1325, 10097, 0));
  ticks(2);
  assert.equal(hits.length, 1, "the others burst out of range");
});

test("a surface shaman's combat method is this plugin's, and its ranged attack hits", (t) => {
  const { player, npc } = scene(t);
  const method = core.CombatFactory.getMethod(npc);
  assert.equal(method.constructor.name, "LizardmanShamanCombat");
  const queued = [];
  t.mock.method(player.getCombat().getHitQueue(), "addPendingHit", (hit) => queued.push(hit));
  Math.random = () => 0; // ranged
  method.start(npc, player);
  assert.equal(queued.length, 1);
});

test("a full Shayzien (5) set stops the acid, each piece a fifth", () => {
  const wearing = (ids) => ({ getEquipment: () => ({ getItems: () => ids.map((id) => ({ getId: () => id })) }) });
  assert.equal(Shaman._test.acidShare(wearing([])), 1);
  assert.equal(Shaman._test.acidShare(wearing([13379, 13381])), 0.6);
  assert.equal(Shaman._test.acidShare(wearing([13377, 13378, 13379, 13380, 13381])), 0);
});
