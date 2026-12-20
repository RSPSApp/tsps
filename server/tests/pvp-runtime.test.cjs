'use strict';

// Run: node --test tests/pvp-runtime.test.cjs
// The pvp_fighter script's roaming area: a fighter with no hotspot wanders the 64-tile map square it started in.

const assert = require('node:assert/strict');
const { test } = require('node:test');

test('a roaming PvP fighter wanders within the map square it started in', () => {
  const { boundsFor } = require('../plugins/bots/bot-scripts/PvpFighterScript.plugin');
  const sdk = { data: { server: { wildernessHotspots: () => [] } } };
  assert.deepEqual(boundsFor(sdk, 'roaming', { x: 3095, y: 3497, z: 0 }), { minX: 3072, maxX: 3135, minY: 3456, maxY: 3519, z: 0, wilderness: true });
});
