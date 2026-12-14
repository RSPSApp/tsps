// Gnomes fight with their own rig's animations, not the emote loops they idle with (#791).
// An observed list holding only emote_* loops says nothing about combat, so the loader's
// order guess leaves them out.
//
// rsprox: 5970 attacks with 12043 (105805, 105803, 4005); 6087 plays 12043 on catching a
// pickpocket (3225); 1612 casts with 12049 (3344, 4155). 4974, 6086, 6095 and 6096 share a
// recorded NPC's models; 6078 and 6082 follow child 6077 (12044) and guard 6081 (12045).
//
// Run after `yarn build`: node --test tests/gnome-combat-animations.test.cjs
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { NpcDefinition } = require("../dist/game/definition/NpcDefinition");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

before(async () => {
  await CachePipeline.initialize(require("node:path").resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
});

const animations = (id) => {
  const definition = NpcDefinition.forId(id);
  return [definition.getAttackAnim(), definition.getDefenceAnim(), definition.getDeathAnim()]
    .map((anim) => CacheDefinitions.getSeqName(anim));
};

test("gnomes attack, block and die with gnome animations", () => {
  const bow = ["gnome_attackbow", "gnome_block", "gnome_death"];
  for (const id of [4974, 5966, 5967, 5968, 5969, 5970, 6086, 6087, 6094, 6095, 6096]) {
    assert.deepEqual(animations(id), bow, `npc ${id}`);
  }
  assert.deepEqual(animations(6078), ["gnome_attackunarmed", "gnome_block", "gnome_death"]);
  assert.deepEqual(animations(6082), ["gnome_attacksword", "gnome_blockshield", "gnome_death"]);
  assert.deepEqual(animations(1612), ["gnome_chanting", "gnome_block", "gnome_death"]);
});

test("no attackable NPC fights with an emote", () => {
  const emotes = [];
  for (let id = 0; id < CacheDefinitions.getCounts().npcs; id++) {
    if (!CacheDefinitions.getNpc(id)?.actions?.includes("Attack") || !NpcDefinition.forId(id)) continue;
    if (animations(id).some((name) => name?.startsWith("emote_"))) emotes.push(id);
  }
  assert.deepEqual(emotes, []);
});
