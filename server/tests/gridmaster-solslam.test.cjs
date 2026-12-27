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
const { CombatSpecial } = require("../dist/game/content/combat/CombatSpecial");
const { World } = require("../dist/game/World");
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

test("Sol Slam leaves an NPC another player is fighting alone in single-way land, and takes a free one", (t) => {
  const busy = npc(t, 3201, 3200);
  const free = npc(t, 3202, 3200);
  const player = slammer(t, [busy, free]);
  busy.getCombat().setUnderAttack(new Player(null));
  Weapons.solSlam(player, () => 0.5);
  for (let i = 0; i < 3; i++) tick(busy, free);
  assert.equal(busy.getHitpoints(), 50, "the other player's fight is not stolen");
  assert.equal(free.getHitpoints(), 0);
});

test("Sol Slam and the khopesh's bolt count towards a kill only as far as they take hitpoints", (t) => {
  t.mock.method(CombatFactory, "canAttackSecondaryTarget", () => true);
  t.mock.method(DamageFormulas, "calculateMaxMeleeHit", () => 200);
  t.mock.method(World, "sendLocalGraphics", () => {});
  t.mock.method(Math, "random", () => 0.5);
  let safe = null; // the NPC whose hits do 0, as an immunity does it
  PluginManager.createApi("SolSlamCreditTest").onCustomEvent("combat:damage-apply", ({ target, hit }) => { if (target === safe) hit.setDamage(0); });
  const attacks = { slam: (player) => Weapons.solSlam(player, () => 0.5), bolt: (player, victim) => Weapons.callLightning(player, victim, "passive") };
  for (const [name, start] of Object.entries(attacks)) {
    for (const [hitpoints, prevent, expected] of [[80, false, 50], [20, false, 20], [80, true, 0]]) {
      const victim = npc(t, 3201, 3200, hitpoints);
      const player = slammer(t, [victim]);
      safe = prevent ? victim : null;
      const credit = [];
      t.mock.method(victim.getCombat(), "addDamage", (from, damage) => { if (damage > 0) credit.push([from === player, damage]); }); // a 0 is ignored
      start(player, victim);
      for (let i = 0; i < 5; i++) tick(victim);
      assert.equal(hitpoints - victim.getHitpoints(), expected);
      assert.deepEqual(credit, expected > 0 ? [[true, expected]] : [], `${name}, ${hitpoints} hitpoints${prevent ? ", nothing taken" : ""}`);
    }
  }
});

test("Sol Slam's prayer bonus is integer maths: max 50 with +38 prayer is 107, max 60 with +35 is 123", (t) => {
  for (const [max, prayer, expected] of [[50, 38, 107], [60, 35, 123], [100, 0, 100]]) {
    const victim = npc(t, 3201, 3200, 1000);
    const player = slammer(t, [victim]);
    DamageFormulas.sourceMaxHit.mock.mockImplementation(() => max);
    player.getBonusManager().getOtherBonus()[core.BonusManager.PRAYER] = prayer;
    Weapons.solSlam(player, () => 0.999999);
    for (let i = 0; i < 3; i++) tick(victim);
    assert.equal(1000 - victim.getHitpoints(), expected, `max ${max}, prayer ${prayer}`);
  }
});

test("the special button runs Sol Slam: CombatSpecial.activate spends the stacks and hits", (t) => {
  const victim = npc(t, 3201, 3200);
  const player = slammer(t, [victim]);
  Weapons.registerSpecials(PluginManager.createApi("SolSlamTest"));
  player.setCombatSpecial(CombatSpecial.getById("sunlight_spear"));
  CombatSpecial.activate(player);
  assert.equal(Weapons.stacks(player), 13, "seven stacks are spent");
  for (let i = 0; i < 3; i++) tick(victim);
  assert.ok(victim.getHitpoints() < 50, "the slam hit");
});

test("the khopesh bolt lands on a large target's centre tile and strikes everything in its 3x3", (t) => {
  const size3 = Object.assign(npc(t, 3166, 3603, 500), { getSize: () => 3 });
  const farSide = npc(t, 3168, 3605, 500);
  const nearCorner = npc(t, 3165, 3602, 500);
  const player = slammer(t, [size3, farSide, nearCorner]);
  t.mock.method(player, "getLocalNpcs", () => [size3, farSide, nearCorner]);
  t.mock.method(CombatFactory, "canAttackSecondaryTarget", () => true);
  const lit = [];
  t.mock.method(World, "sendLocalGraphics", (id, at) => lit.push([at.getX(), at.getY()]));
  const shown = new Set();
  for (const victim of [size3, farSide, nearCorner]) t.mock.method(victim, "performGraphic", () => shown.add(victim));
  Weapons.callLightning(player, size3, "passive");
  for (let i = 0; i < 5; i++) tick(size3, farSide, nearCorner);
  assert.deepEqual(lit, [[3167, 3604]], "the strike is on the centre of the mammoth (rsprox 3267 tick 297)");
  assert.equal(shown.has(farSide), true, "a neighbour in the 3x3 shows the strike");
  assert.equal(shown.has(nearCorner), false, "off the near corner: outside the 3x3 of the centre");
});
