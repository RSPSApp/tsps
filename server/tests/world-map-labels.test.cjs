// From server/: node --test tests/world-map-labels.test.cjs (after yarn build).
// The world map's place names as plugins read them (api.core.worldMapLabels): text map
// elements from the cache with the tile each stands on.
const assert = require('node:assert/strict');
const path = require('node:path');
const { test, before } = require('node:test');
const { Server } = require('../dist/Server'); Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');

before(async () => { await CachePipeline.initialize(path.resolve(__dirname, '..')); });

test('towns and spots are read with their tiles; icons\' tooltips are not place names', () => {
  const labels = PluginManager.getCoreApi().worldMapLabels();
  assert.ok(labels.length > 500, `${labels.length} labels`);
  const lumbridge = labels.find((label) => label.text === 'Lumbridge');
  assert.ok(lumbridge && Math.abs(lumbridge.x - 3222) < 40 && Math.abs(lumbridge.y - 3218) < 40 && lumbridge.plane === 0, JSON.stringify(lumbridge));
  assert.equal(lumbridge.size, 1, 'a town is the middle size');
  assert.equal(labels.find((label) => label.text === 'Kingdom of Misthalin')?.size, 2);
  assert.equal(labels.find((label) => label.text === 'Lumbridge Swamp')?.size, 0);
  assert.ok(!labels.some((label) => /<|\s{2}/.test(label.text)), 'markup and line breaks are taken out');
  assert.ok(!labels.some((label) => label.text === 'Bank' || label.text === 'Mining site'), 'an icon\'s name is not a label');
  assert.equal(PluginManager.getCoreApi().worldMapLabels(), labels, 'read once');
});
