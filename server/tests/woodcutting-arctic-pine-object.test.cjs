// Run after `yarn build`: node --test tests/woodcutting-arctic-pine-object.test.cjs
// The arctic pine tree object (3037) belongs to the arctic pine row (level 54), not the oak row (level 15).
const assert = require('node:assert/strict');
const { test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { ObjectIdentifiers } = require('../dist/util/ObjectIdentifiers');
const Woodcutting = require('../plugins/skills/Woodcutting.plugin');

test('the arctic pine tree object id is listed on the arctic pine row only', () => {
  const rows = Woodcutting.TREES.filter((tree) => (tree.objectIds ?? []).includes(ObjectIdentifiers.ARCTIC_PINE_TREE));
  assert.deepEqual(rows.map((tree) => tree.name), ['arctic pine']);
  assert.equal(rows[0].requiredLevel, 54);
});
