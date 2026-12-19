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

// Issue #793: the human punch (422), block (424) and death (836) cannot move another creature's model.
test("no attackable NPC keeps a human default on a rig that is not human", () => {
  const human = CacheDefinitions.getSeqFrameMapId(422);
  const wrong = [];
  for (let id = 0; id < CacheDefinitions.getCounts().npcs; id++) {
    const cached = CacheDefinitions.getNpc(id);
    if (!cached.actions.includes("Attack")) continue;
    const { attack, block, death } = roles(id);
    if (attack !== 422 && block !== 424 && death !== 836) continue;
    const stand = CacheDefinitions.getSeqFrameMapId(cached.idleSeqId);
    if (stand !== undefined && stand !== human) wrong.push(`${id} ${cached.name}`);
  }
  assert.deepEqual(wrong, []);
  // A human rig keeps them, whatever its stand animation is.
  assert.deepEqual(roles(ids.MAN), { attack: 422, block: 424, death: 836 });
});

test("creatures whose names match no animation family fight with their own rig's animations", () => {
  const troll = { attack: 284, block: 285, death: 287 };
  const ogre = { attack: 359, block: 360, death: 361 };
  for (const [id, expected] of [
    [722, { attack: 5549, block: 5550, death: 5555 }], // Mummy
    [949, { attack: 5554, block: 5556, death: 5555 }],
    [3901, { attack: 6562, block: 6569, death: 6570 }], // Fox
    [4125, troll], [4133, troll], [877, ogre], [878, ogre],
    [5330, { attack: 6007, block: 6008, death: 6003 }], // Cave goblin miner, as 5332
    [5940, { attack: 2368, block: 1313, death: 1314 }], // Giant Rock Crab, as 2261
    [8301, { attack: 4701, block: 4704, death: 4708 }], // Vyrewatch
    // The myq6_ Vyrewatch attack with another animation: captured for all but 16138 and 16140, which follow their group.
    ...[16127, 16138, 16140].map((id) => [id, { attack: 14143, block: 4704, death: 4708 }]),
    ...[16128, 16129, 16139].map((id) => [id, { attack: 14143, block: 4705, death: 4708 }]),
    [9731, { attack: 4716, block: 4705, death: 4708 }], // Vampyre Juvenile
    [9609, { attack: 3467, block: 1014, death: 1015 }], // Seagull
    [12288, { attack: 4925, block: 4927, death: 4929 }], // Strangled Bear
    [12760, { attack: 5568, block: 5567, death: 5569 }], // Armoured zombie
    [13968, { attack: 11597, block: -1, death: 11598 }], // Porcupine
    [15224, { attack: 13229, block: -1, death: 13230 }], // Albatross
    [15437, { attack: 13495, block: 13497, death: 13496 }], // Giant ant
    // Every one of 28 hits on live ducks showed no animation.
    [1838, { attack: 3467, block: -1, death: 3468 }],
    [2001, { attack: 3467, block: -1, death: 3468 }],
  ]) {
    assert.deepEqual(roles(id), expected, `${id} ${CacheDefinitions.getNpc(id).name}`);
    const stand = CacheDefinitions.getSeqFrameMapId(CacheDefinitions.getNpc(id).idleSeqId);
    for (const anim of Object.values(expected)) {
      if (anim >= 0) assert.equal(CacheDefinitions.getSeqFrameMapId(anim), stand, `${id}: ${anim}`);
    }
  }
});

// The POH dungeon's guard dog, hellhound and steel dragon, and the Arceuus reanimated hellhound, are fought
// in normal play. They are not on the human frame map, so they play their own death, not -1 or the human one.
test("the POH dungeon guards and the reanimated hellhound die with their own animation", () => {
  for (const [id, death] of [
    [131, 6564], // dog_update_medium_dog_death
    [135, 6576], // the hellhound death live sends for 105 and 7256
    [139, 92], // dragon_death, as for steel dragon 274
    [11463, 6576],
  ]) {
    assert.equal(roles(id).death, death, `${id} ${CacheDefinitions.getNpc(id).name}`);
    const stand = CacheDefinitions.getSeqFrameMapId(CacheDefinitions.getNpc(id).idleSeqId);
    assert.equal(CacheDefinitions.getSeqFrameMapId(death), stand, `${id}: ${death}`);
  }
});

// Removal delay and sounds: 131 and 135 from rsprox_transcripts/230/02877.txt (guard dog removed 5 ticks after the
// death animation, hellhound 4), 139 from steel dragon 274 (5 ticks, 410/409), 11463 from hellhound 105 (3719/3718).
test("the POH dungeon guards and the reanimated hellhound keep their death ticks and sounds", () => {
  for (const [id, ticks, hit, death] of [
    [131, 5, 3719, 3718],
    [135, 4, 3719, 3718],
    [139, 5, 410, 409],
    [11463, 4, 3719, 3718],
  ]) {
    const definition = NpcDefinition.forId(id);
    assert.equal(definition.getDeathTicks(), ticks, `${id} death ticks`);
    assert.equal(definition.getHitSound(), hit, `${id} hit sound`);
    assert.equal(definition.getDeathSound(), death, `${id} death sound`);
  }
});
