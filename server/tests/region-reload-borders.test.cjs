// From server/: node --test tests/region-reload-borders.test.cjs (after yarn build).
// Reloading a region (a map edit, a scene's map put back) clears its clipping, and with it what the objects of the
// regions next to it put on its border tiles. Those come back, and the region's own clipping is what it was. An object
// that is gone after the reload takes its flags off the neighbours' tiles too.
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
/** The regions around `id` that are loaded, and the clipping of all their tiles. */
const neighbours = (id) => [-257, -256, -255, -1, 1, 255, 256, 257].map((step) => id + step).filter((next) => RegionManager.getRegionid(next)?.isLoaded());
const clipsOf = (ids) => new Map(ids.map((id) => [id, Array.from(RegionManager.getRegionid(id).clips ?? [])]));
/** The tiles whose flags differ, by region: [index, was, is]. */
const differences = (was, is) => [...was].flatMap(([id, clips]) => clips.flatMap((clip, index) => (clip === is.get(id)[index] ? [] : [[id, index, clip, is.get(id)[index]]])));

test('objects that are gone after a reload leave the neighbours\' tiles, and come back with the map', () => {
  const { MapRegionReplacementManager } = require('../dist/game/collision/MapRegionReplacementManager');
  const { CacheMaps } = require('../dist/game/cache/CacheMaps');
  let cleared = 0;
  // Two regions around, so that reloading a neighbour loads nothing new beside it.
  for (const id of REGIONS) for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) RegionManager.loadMapFiles(((id >> 8) + dx) * 64, ((id & 0xff) + dy) * 64);
  for (const id of REGIONS) {
    const around = neighbours(id);
    const before = clipsOf(around);
    MapRegionReplacementManager.replaceMapRegionData(id, CacheMaps.getRegion(id).terrainData, Buffer.from([0]), 'border test');
    try {
      assert.equal(RegionManager.reloadRegion(id), true);
      const emptied = clipsOf(around);
      cleared += differences(before, emptied).length;
      // Reloading a neighbour builds its clipping afresh from what stands there and around it.
      for (const next of around) RegionManager.reloadRegion(next);
      assert.deepEqual(differences(emptied, clipsOf(around)).slice(0, 5), [], `region ${id} emptied`);
    } finally {
      MapRegionReplacementManager.removeMapRegion(id);
    }
    RegionManager.reloadRegion(id);
    assert.deepEqual(differences(before, clipsOf(around)).slice(0, 5), [], `region ${id} back`);
  }
  assert.ok(cleared > 0, 'the emptied regions had flagged tiles outside them');
});
