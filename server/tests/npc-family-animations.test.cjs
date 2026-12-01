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
