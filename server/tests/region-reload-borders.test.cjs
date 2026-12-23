// From server/: node --test tests/region-reload-borders.test.cjs (after yarn build).
// Reloading a region (a map edit, a scene's map put back) clears its clipping, and with it what the objects of the
// regions next to it put on its border tiles. Those come back, and the region's own clipping is what it was.
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const path = require('node:path');
require('../dist/Server').Server.installProductionPathResolver();

// Lumbridge and the regions around it; each of these has border tiles a neighbour's objects flag.
const REGIONS = [12850, 12851, 12594, 12849, 12338];
let RegionManager;

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname, '..'));
  ({ RegionManager } = require('../dist/game/collision/RegionManager'));
  RegionManager.init();
  for (const id of REGIONS) RegionManager.loadMapFiles((id >> 8) * 64, (id & 0xff) * 64);
});

function borderClips(id) {
  const region = RegionManager.getRegionid(id);
  const x0 = (id >> 8) * 64, y0 = (id & 0xff) * 64;
  const clips = new Map();
  for (let z = 0; z < 4; z++) for (let i = 0; i < 64; i++) for (let j = 0; j < 64; j++) {
    if (i > 0 && j > 0 && i < 63 && j < 63) continue;
    clips.set(`${z},${x0 + i},${y0 + j}`, region.getClip(x0 + i, y0 + j, z));
  }
  return clips;
}

test('a region reloaded keeps the flags its neighbours put on its border tiles', () => {
  let flagged = 0;
  for (const id of REGIONS) {
    const before = borderClips(id);
    assert.equal(RegionManager.reloadRegion(id), true, `region ${id} reloads`);
    const after = borderClips(id);
    for (const [tile, clip] of before) {
      const lost = clip & ~after.get(tile);
      if (lost) assert.fail(`region ${id}, tile ${tile} (z,x,y) lost flags ${lost.toString(16)}`);
      if (clip) flagged++;
    }
  }
  assert.ok(flagged > 0, 'there are flagged border tiles to compare');
});

test('and the border tiles are not flagged more than before', () => {
  for (const id of REGIONS) {
    const before = borderClips(id);
    RegionManager.reloadRegion(id);
    for (const [tile, clip] of borderClips(id)) assert.equal(clip & ~before.get(tile), 0, `region ${id}, tile ${tile}`);
  }
});