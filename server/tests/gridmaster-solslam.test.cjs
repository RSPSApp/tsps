// Run after `yarn build`: node --test tests/gridmaster-solslam.test.cjs
// Sol Slam through the real core: real players, NPCs, task queue and hit queue, in single-way land.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { NpcDefinition } = require("../dist/game/definition/NpcDefinition");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { CombatFactory, CanAttackResponse } = require("../dist/game/content/combat/CombatFactory");
const { DamageFormulas } = require("../dist/game/content/combat/formula/DamageFormulas");
const { TaskManager } = require("../dist/game/task/TaskManager");
const GridCommon = require("../plugins/modes/gridmaster/Common.GridMaster");
const Weapons = require("../plugins/modes/gridmaster/Weapons.GridMaster");
const core = PluginManager.getCoreApi();

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GridCommon.init({ core, getPluginConfig: () => true, setWorldProfile: () => {} });
});

function npc(t, x, y, hitpoints = 50) {
  const definition = Object.assign(new NpcDefinition(), { stats: new Array(5).fill(1), attackable: true });
  const value = new NPC(1, new core.Location(x, y, 0));
  t.mock.method(value, "getCurrentDefinition", () => definition);
  t.mock.method(value, "isRegistered", () => true);
  value.setHitpoints(hitpoints);
  return value;
}

function slammer(t, npcs) {
  const player = new Player(null);
  t.mock.method(player, "getSession", () => ({ sendClientPacket: () => true, write() {} }));
  t.mock.method(player, "isRegistered", () => true);
  t.mock.method(player, "getLocalNpcs", () => npcs);
  player.setLocation(new core.Location(3200, 3200, 0));
  Weapons.setStacks(player, 20);
  // Single-way land, a plain 100 max hit and no sound or animation plumbing.
  t.mock.method(AreaManager, "inMulti", () => false);
  t.mock.method(CombatFactory, "canAttackByPolicy", () => CanAttackResponse.CAN_ATTACK);
  t.mock.method(DamageFormulas, "sourceMaxHit", () => 100);
  return player;
}

/** One game tick of tasks, then every hit queue's turn. */
function tick(...mobiles) {
  TaskManager.process();
  mobiles.forEach((mobile, index) => mobile.getCombat().getHitQueue().process(1000 + (tick.count ?? 0)));
  tick.count = (tick.count ?? 0) + 1;
}

test("Sol Slam damages every NPC within 3 tiles in single-way land, and none beyond", (t) => {
  const near = npc(t, 3201, 3200);
  const edge = npc(t, 3203, 3203);
  const far = npc(t, 3204, 3200);
  const player = slammer(t, [near, edge, far]);
  Weapons.solSlam(player, () => 0.5);
  assert.equal(Weapons.stacks(player), 13);
  for (let i = 0; i < 3; i++) tick(near, edge, far);
  assert.equal(near.getHitpoints(), 0, "the near NPC took 50");
  assert.equal(edge.getHitpoints(), 0, "the NPC 3 tiles away took 50");
  assert.equal(far.getHitpoints(), 50, "the NPC 4 tiles away took nothing");
});
