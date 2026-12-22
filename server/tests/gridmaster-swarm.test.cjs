// Run after `yarn build`: node --test tests/gridmaster-swarm.test.cjs
// The first lesser demon of the Wizards' Tower's top floor (Wiki, Grid Master trivia).
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { Location } = require("../dist/game/model/Location");
const { Misc } = require("../dist/util/Misc");
const Common = require("../plugins/modes/gridmaster/Common.GridMaster");
const Swarm = require("../plugins/modes/gridmaster/Swarm.GridMaster");

const spawned = [];
let died, dying;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const api = {
    core: { Location, RegionManager, Misc },
    getPluginConfig: (key, fallback) => (key === "GridMaster:enabled" ? true : fallback),
    setWorldProfile() {},
    spawnNpc: (definition) => {
      const npc = demon(definition.x, definition.y, definition.z);
      spawned.push(npc);
      return npc;
    },
    onNpcBeforeDeath: (handler) => { dying = handler; },
    onNpcDeath: (handler) => { died = handler; },
  };
  assert.ok(Common.init(api));
  Swarm(api);
});

function demon(x, y, z, killer = player) {
  return {
    said: null,
    getCombat: () => ({ getKiller: () => killer }),
    getId: () => 2005,
    getDefinition: () => ({ getName: () => "Lesser demon" }),
    getLocation: () => new Location(x, y, z),
    forceChat(text) { this.said = text; },
  };
}
const player = { getProfile: () => "gridmaster" };

test("the first top-floor demon swarms the tower, once", () => {
  Swarm._test.reset();
  const first = demon(3110, 3157, 2);
  dying({ npc: first });
  assert.equal(first.said, "Swarm the tower, my brethren", "said as its death starts, while it is still in the world");
  assert.equal(spawned.length, 0, "the swarm spawns at the end of the death");
  died({ npc: first, killer: player });
  assert.ok(spawned.length >= 4, "several demons");
  assert.deepEqual([...new Set(spawned.map((npc) => npc.getLocation().getZ()))].sort(), [0, 1, 2]);
  assert.ok(spawned.some((npc) => npc.getLocation().getY() > 9000), "the basement too");
  const count = spawned.length;
  const second = demon(3110, 3157, 2);
  dying({ npc: second });
  died({ npc: second, killer: player });
  assert.deepEqual([second.said, spawned.length], [null, count]);
});

test("a swarm demon is replaced where it dies", () => {
  const count = spawned.length;
  died({ npc: spawned[0], killer: player });
  assert.equal(spawned.length, count + 1);
  const at = spawned[0].getLocation();
  assert.deepEqual(spawned.at(-1).getLocation().getX(), at.getX());
});

test("another floor's demon, or a main character's kill, does not start it", () => {
  Swarm._test.reset();
  const count = spawned.length;
  const other = demon(3110, 3157, 0), main = demon(3110, 3157, 2, { getProfile: () => "main" });
  for (const npc of [other, main]) { dying({ npc }); died({ npc }); }
  assert.deepEqual([other.said, main.said, spawned.length], [null, null, count]);
});

test("a real npc death still has its killer after the swarm line, so the swarm spawns", (t) => {
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const { TaskManager } = require("../dist/game/task/TaskManager");
  const { NPC } = require("../dist/game/entity/impl/npc/NPC");
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const killer = new Player(null);
  killer.setUsername("swarmkiller");
  killer.setProfile("gridmaster");
  killer.setRegistered(true);
  const sender = new Proxy({}, { get: () => () => sender });
  killer.getPacketSender = () => sender;
  const { emitNpcBeforeDeath, emitNpcDeath } = PluginManager;
  const deaths = [];
  PluginManager.emitNpcBeforeDeath = (event) => (dying(event), false);
  PluginManager.emitNpcDeath = (event) => (deaths.push(event.killer), died(event));
  t.after(() => {
    Object.assign(PluginManager, { emitNpcBeforeDeath, emitNpcDeath });
    killer.setRegistered(false);
  });
  Swarm._test.reset();
  const npc = new NPC(2005, new Location(3110, 3157, 2));
  const count = spawned.length;
  npc.getCombat().addDamage(killer, 10);
  npc.appendDeath();
  for (let tick = 0; tick < 12; tick++) TaskManager.process();
  assert.deepEqual(deaths, [killer]);
  assert.ok(spawned.length >= count + 4, "the swarm spawned");
});
