"use strict";
// sdk.client.queries.nearestIndexedObject says "anywhere (far regions too)", but it searched only 8 regions (512 tiles) round the player: from
// Lumbridge the Gnome Stronghold course's first obstacle (Log balance, 23145, about 750 tiles away) was null, so a bot read the course
// as having no start on the map (found live with the Living Player, 2026-12-18). Nearest within the 8 regions first (cheap, as before);
// otherwise the nearest anywhere in the index.
const test = require("node:test");
const assert = require("node:assert/strict");
const os = require("node:os");
const path = require("node:path");
const { scenario } = require("./helpers/scenario.cjs");
const ObjectIndex = require("../plugins/player-sdk/data/ObjectIndex.PlayerSdk");

const LOG_BALANCE = 23145;
const regionOf = (x, y) => ((x >> 6) << 8) + (y >> 6);
// An index over a two-region map: the log balance at Gnome Stronghold (2474,3435), a second one 3 regions from Lumbridge (3100,3300).
function fakeIndex(placed) {
  const regions = new Map(placed.map(([x, y]) => [regionOf(x, y), {}]));
  const api = {
    getRegionManager: () => ({ regions, getRegionid: (id) => (regions.has(id) ? { isLoaded: () => false } : null), regionIdForTile: (x, y) => regionOf(x, y) }),
    core: {
      MapObjects: {},
      readTemplateRegion: (id) => {
        const here = placed.filter(([x, y]) => regionOf(x, y) === id);
        return here.length ? { chunks: [here.map(([x, y]) => ({ id: LOG_BALANCE, localX: x & 63, localY: y & 63, plane: 0 }))], settings: new Uint8Array(4 << 12) } : null;
      },
    },
  };
  const index = ObjectIndex.createObjectIndex(api, { objectIds: [LOG_BALANCE], seedPath: null, cachePath: path.join(os.tmpdir(), "tsps-object-index-test-" + process.pid + "-" + placed.length + ".json") });
  assert.equal(index.initializePersistentIndex({ forceRescan: true }), true);
  return index;
}

test("nearestIndexedObject finds an indexed object beyond 8 regions (the Gnome course's log balance from Lumbridge)", async (t) => {
  const before = ObjectIndex.objectIndex();
  t.after(() => ObjectIndex.setObjectIndex(before));
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const self = bot.sdk.client.read.self();
  ObjectIndex.setObjectIndex(fakeIndex([[2474, 3435]]));
  assert.deepEqual(bot.sdk.client.queries.nearestIndexedObject(self, [LOG_BALANCE], () => true), { x: 2474, y: 3435, z: 0 });
  // `accept` still filters, and an id the index lacks is still null.
  assert.equal(bot.sdk.client.queries.nearestIndexedObject(self, [LOG_BALANCE], () => false), null);
  assert.equal(bot.sdk.client.queries.nearestIndexedObject(self, [LOG_BALANCE + 1], () => true), null);
  // One within 8 regions is still the answer, nearest first.
  ObjectIndex.setObjectIndex(fakeIndex([[2474, 3435], [3100, 3300]]));
  assert.deepEqual(bot.sdk.client.queries.nearestIndexedObject(self, [LOG_BALANCE], () => true), { x: 3100, y: 3300, z: 0 });
});
