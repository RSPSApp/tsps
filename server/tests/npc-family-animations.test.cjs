// NPCs nothing else covers take their combat animations from their stand animation's family.
// The family's number can name another model: the three attackable Custodian stalkers have
// their own sequences (npc_custodian_stalker02/03/04), and one's animations distort another.
// Elder (14704) attack 12380 and death 12383 are what live sends (rsprox capture 4190).
//
// Run after `yarn build`: node --test tests/npc-family-animations.test.cjs
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { NpcDefinition } = require("../dist/game/definition/NpcDefinition");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { PluginManager } = require("../dist/plugins/PluginManager");
const ids = PluginManager.getCoreApi().NpcIdentifiers;

before(async () => {
  await CachePipeline.initialize(require("node:path").resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
});

const animations = (id) => {
  const definition = NpcDefinition.forId(id);
  return [definition.getAttackAnim(), definition.getDeathAnim()].map((anim) => CacheDefinitions.getSeqName(anim));
};

test("each Custodian stalker fights with its own model's animations", () => {
  for (const [id, model] of [
    [ids.JUVENILE_CUSTODIAN_STALKER, "stalker02"],
    [ids.MATURE_CUSTODIAN_STALKER, "stalker03"],
    [ids.ELDER_CUSTODIAN_STALKER, "stalker04"],
  ]) {
    assert.deepEqual(animations(id), [`npc_custodian_${model}_attack01`, `npc_custodian_${model}_death01`]);
  }
  const elder = NpcDefinition.forId(ids.ELDER_CUSTODIAN_STALKER);
  assert.equal(elder.getAttackAnim(), 12380);
  assert.equal(elder.getDeathAnim(), 12383);
});

// Issue #792: combat animations built on another creature's frame map distort the model.
const roles = (id) => {
  const definition = NpcDefinition.forId(id);
  return { attack: definition.getAttackAnim(), block: definition.getDefenceAnim(), death: definition.getDeathAnim() };
};

test("the family step takes nothing from another creature's frame map, and leaves -1 instead", () => {
  const abyssal = { attack: 1537, block: -1, death: 1538 }; // not abyssal_leech_defend (2182)
  assert.deepEqual(roles(12451), abyssal);
  assert.deepEqual(roles(12581), abyssal);
  // elemental_idle: not elemental_fire_attack / elemental_fire_defend (1029, 1030).
  assert.deepEqual(roles(15993), { attack: -1, block: -1, death: 8097 });
  // The barricade stands in "fire": not fire_minion_attack01 / fire_minion_death01.
  for (const id of [5723, 5725, 15583, 15585]) assert.deepEqual(roles(id), { attack: -1, block: -1, death: -1 });
});

test("the small spiders, the shades and the Canifis citizens play their own model's animations", () => {
  // Live sends 6249 for Spider 2478 (rsprox capture 1723) and all three for Spider 3019.
  for (const id of [1683, 2478]) assert.deepEqual(roles(id), { attack: 6249, block: 6250, death: 6251 });
  // Loar Shade (1277) is captured; the others share its skeleton.
  for (const id of [1277, 1280, 1282, 1284, 1286, 10589]) {
    assert.deepEqual(roles(id), { attack: 1283, block: 1286, death: 1287 }, `shade ${id}`);
  }
  // Human while the attacker wields Wolfbane; the werewolf forms keep the werewolf's.
  for (const id of [2618, 2620, 2621, 2628, 2629]) {
    assert.equal(roles(id).attack, 422, `citizen ${id}`);
    assert.equal(roles(id - 20).attack, 6536, `werewolf ${id - 20}`);
  }
  for (const id of [1683, 2478, 1280, 1282, 1284, 10589, 2618, 2620, 2621, 2628, 2629]) {
    const stand = CacheDefinitions.getSeqFrameMapId(CacheDefinitions.getNpc(id).idleSeqId);
    assert.ok(stand !== undefined);
    for (const [role, anim] of Object.entries(roles(id))) {
      assert.equal(CacheDefinitions.getSeqFrameMapId(anim), stand, `${id} ${role} ${anim}`);
    }
  }
});

test("a frame map is read from frames and from skeletal keyframes", () => {
  assert.equal(CacheDefinitions.getSeqFrameMapId(5327), 1248);
  assert.equal(CacheDefinitions.getSeqFrameMapId(12380), 2452);
  assert.equal(CacheDefinitions.getSeqFrameMapId(-1), undefined);
  assert.equal(CacheDefinitions.haveDifferentFrameMaps(6247, 5327), true);
  assert.equal(CacheDefinitions.haveDifferentFrameMaps(6247, 6249), false);
  assert.equal(CacheDefinitions.haveDifferentFrameMaps(6247, -1), false, "unknown is not different");
});
