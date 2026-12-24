const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { Server } = require('../dist/Server');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { NpcDefinition } = require('../dist/game/definition/NpcDefinition');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');

// A monster without a max hit in monsters-complete.json keeps the definition's default of 1.
test.before(async () => {
  Server.installProductionPathResolver();
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  new NpcDefinitionLoader().load();
});

const maxHit = (id) => NpcDefinition.forId(id).getMaxHit();

test('monsters whose Wiki max hit carries a mark load that number', () => {
  // Skeleton (Stronghold of Security), "10?".
  for (let id = 2520; id <= 2526; id++) assert.equal(maxHit(id), 10, `skeleton ${id}`);
  assert.equal(maxHit(5263), 20, 'Padulah, "20+"');
  assert.equal(maxHit(16344), 87, 'Vampyre Snail, "87+ (standard), 30 (slam)"');
});

test('the Varrock armoured zombies no infobox lists fight like the ones it does', () => {
  for (const [id, listed] of [[12737, 12739], [12756, 12755], [12759, 12758], [12760, 12761], [12762, 12761]]) {
    const own = NpcDefinition.forId(id), other = NpcDefinition.forId(listed);
    assert.equal(own.getMaxHit(), 8, `zombie ${id}`);
    assert.equal(own.getAttackType(), other.getAttackType(), `zombie ${id}'s style`);
    assert.deepEqual(own.getStats(), other.getStats(), `zombie ${id}'s levels and bonuses`);
  }
});

test('the quest monsters the Wiki gives no usable number for load the corrected one', () => {
  assert.equal(maxHit(12879), 11, "Perilous Moons' Sulphur Nagua");
  for (const id of [14407, 14408]) assert.equal(maxHit(id), 8, `Emissary Archer ${id}`);
  for (const id of [11492, 11493]) assert.equal(maxHit(id), 22, `Menaphite Akh ${id}`);
});
