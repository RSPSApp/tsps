"use strict";
// Run after `yarn build`: node --test tests/object-index-reads-map-once.test.cjs
// A script that looked for a kind of object the index did not track had the whole map read again, in the middle of the game: with
// 200 bots that was a pause of one to two seconds for everyone, for each new kind. The map is read once and new kinds looked up in it.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const ObjectIndex = require("../plugins/player-sdk/data/ObjectIndex.PlayerSdk");
const MapIcons = require("../plugins/player-sdk/data/MapIcons.PlayerSdk");
const Host = require("../plugins/bots/Host.Bots");

const TREE = 1276, OAK = 10820, ALTAR = 409, WIDE = 300000; // the last: an id past 18 bits, as a content pack may add
const LUMBRIDGE = 12850, VARROCK = 12853;
const at = (regionId, localX, localY, z = 0) => ({ x: (regionId >> 8) * 64 + localX, y: (regionId & 255) * 64 + localY, z });

/** An index over a small map, which counts how often a region's map is read. */
function smallWorld(t) {
  const map = new Map([
    [LUMBRIDGE, [[TREE, 5, 6, 0], [OAK, 63, 63, 0], [ALTAR, 0, 0, 3]]],
    [VARROCK, [[TREE, 1, 2, 0], [WIDE, 40, 41, 2], [ALTAR, 10, 11, 1]]],
  ]);
  const live = new Map(); // regionId -> its objects as loaded
  const reads = [];
  let onLoaded;
  const cachePath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "object-index-")), "index.json");
  t.after(() => fs.rmSync(path.dirname(cachePath), { recursive: true, force: true }));
  const settings = new Uint8Array(4 << 12);
  settings[(1 << 12) | (10 << 6) | 11] = 2; // a bridge: Varrock's altar stands a floor lower
  const api = {
    getRegionManager: () => ({ regions: map, getRegionid: (id) => (map.has(id) ? { isLoaded: () => live.has(id) } : null), regionIdForTile: (x, y) => ((x >> 6) << 8) + (y >> 6) }),
    onRegionLoaded: (listener) => { onLoaded = listener; },
    core: {
      MapObjects: { mapObjects: { visitRegion: (id, visit) => {
        reads.push(id);
        for (const [object, x, y, z] of live.get(id)) { const tile = at(id, x, y, z); visit(object, tile.x, tile.y, tile.z); }
      } } },
      readTemplateRegion: (id) => {
        reads.push(id);
        return { settings, chunks: [map.get(id).map(([object, localX, localY, plane]) => ({ id: object, localX, localY, plane }))] };
      },
    },
  };
  const index = ObjectIndex.createObjectIndex(api, { objectIds: [TREE], seedPath: null, cachePath });
  return { index, reads, map, cachePath, api, load: (id, objects) => { live.set(id, objects); onLoaded({ regionId: id }); } };
}

/** Where the index says the nearest object of a kind is, for a player on a floor of Lumbridge. */
async function finder(t) {
  const bots = new Map();
  for (const z of [0, 2, 3]) bots.set(z, (await scenario(t, { at: [3222, 3218, z], name: `Finder ${z}` })).player);
  return (index, id, z = 0) => index.findNearestIndexedLocation(bots.get(z), [id]);
}

test("a kind asked for after the index was made is found without the map being read again", async (t) => {
  const { index, reads } = smallWorld(t), find = await finder(t);
  assert.equal(index.initializePersistentIndex({ forceRescan: true }), true);
  assert.deepEqual(reads.splice(0), [LUMBRIDGE, VARROCK]);
  assert.deepEqual(find(index, TREE), at(LUMBRIDGE, 5, 6));
  assert.deepEqual(find(index, OAK), at(LUMBRIDGE, 63, 63));
  assert.deepEqual(find(index, ALTAR, 0), at(VARROCK, 10, 11, 0), "down a floor, off the bridge");
  assert.deepEqual(find(index, ALTAR, 3), at(LUMBRIDGE, 0, 0, 3));
  assert.deepEqual(find(index, WIDE, 2), at(VARROCK, 40, 41, 2));
  assert.equal(find(index, 5), null, "a kind the map does not have");
  assert.deepEqual(reads, []);
});

test("an index loaded from its file reads the map once for the first new kind, and leaves the file as it was", async (t) => {
  const first = smallWorld(t), find = await finder(t);
  first.index.initializePersistentIndex();
  const file = fs.readFileSync(first.cachePath, "utf8");
  const index = ObjectIndex.createObjectIndex(first.api, { objectIds: [TREE], seedPath: null, cachePath: first.cachePath });
  first.reads.length = 0;
  assert.deepEqual(find(index, TREE), at(LUMBRIDGE, 5, 6));
  assert.deepEqual(first.reads, [], "from the file");
  assert.deepEqual(find(index, OAK), at(LUMBRIDGE, 63, 63));
  assert.deepEqual(find(index, WIDE, 2), at(VARROCK, 40, 41, 2));
  assert.deepEqual(first.reads, [LUMBRIDGE, VARROCK]);
  assert.equal(fs.readFileSync(first.cachePath, "utf8"), file, "the next start can load it: it holds the kinds a start tracks");
});

test("a region that loads later is indexed as it stands then, for the kinds known and those asked for after", async (t) => {
  const { index, load, reads } = smallWorld(t), find = await finder(t);
  index.initializePersistentIndex({ forceRescan: true });
  assert.deepEqual(find(index, ALTAR, 3), at(LUMBRIDGE, 0, 0, 3));
  index.trackObjectId(OAK); // asked for, not looked up yet
  load(LUMBRIDGE, [[TREE, 7, 7, 0], [OAK, 8, 8, 0], [ALTAR, 9, 9, 3]]);
  reads.length = 0;
  assert.deepEqual(find(index, TREE), at(LUMBRIDGE, 7, 7));
  assert.deepEqual(find(index, OAK), at(LUMBRIDGE, 8, 8));
  assert.deepEqual(find(index, ALTAR, 3), at(LUMBRIDGE, 9, 9, 3));
  assert.deepEqual(reads, []);
});

test("before the world has its regions a new kind waits, and is found once they are there", async (t) => {
  const first = smallWorld(t), find = await finder(t);
  first.index.initializePersistentIndex();
  const regions = [...first.map];
  first.map.clear();
  const index = ObjectIndex.createObjectIndex(first.api, { objectIds: [TREE], seedPath: null, cachePath: first.cachePath });
  assert.equal(index.initializePersistentIndex(), true);
  assert.equal(find(index, OAK), null);
  for (const [id, objects] of regions) first.map.set(id, objects);
  assert.deepEqual(find(index, OAK), at(LUMBRIDGE, 63, 63));
});

/** Starts the bots' host over an index made before the world had its regions; the times it read the icons and started the bots' tick. */
function start(t, { index, map }, { allowed = true, regions = true } = {}) {
  const all = [...map], { api, started } = Host.host, off = process.env.DISABLE_PLAYER_BOTS, shared = ObjectIndex.objectIndex(), { readMapIcons } = MapIcons;
  t.after(() => {
    Object.assign(Host.host, { api, started });
    process.env.DISABLE_PLAYER_BOTS = off;
    ObjectIndex.setObjectIndex(shared);
    MapIcons.readMapIcons = readMapIcons;
  });
  map.clear();
  assert.equal(index.initializePersistentIndex(), false, "plugins load before the regions");
  if (regions) for (const [id, objects] of all) map.set(id, objects);
  ObjectIndex.setObjectIndex(index);
  const done = { icons: 0, ticks: 0 };
  MapIcons.readMapIcons = () => { done.icons++; };
  Object.assign(Host.host, { started: false, api: { core: { Task: class {}, TaskManager: { submit() { done.ticks++; } } } } });
  process.env.DISABLE_PLAYER_BOTS = allowed ? "0" : "1";
  Host.startWorld();
  return done;
}

test("the world's start reads the map once, though the index's file is out of date, and the icons", async (t) => {
  const world = smallWorld(t), { index, reads } = world, find = await finder(t);
  assert.deepEqual(start(t, world), { icons: 1, ticks: 1 });
  assert.deepEqual(reads.splice(0), [LUMBRIDGE, VARROCK]);
  assert.deepEqual(find(index, TREE), at(LUMBRIDGE, 5, 6));
  assert.deepEqual(find(index, OAK), at(LUMBRIDGE, 63, 63));
  assert.deepEqual(reads, []);
});

test("the world's start leaves the map alone with bots off, or before there are regions", (t) => {
  for (const options of [{ allowed: false }, { regions: false }]) {
    const world = smallWorld(t);
    assert.deepEqual(start(t, world, options), { icons: 0, ticks: 1 });
    assert.deepEqual(world.reads, []);
  }
});

test("a map that cannot be read at the start does not stop the bots' tick, and the first search reads it", async (t) => {
  const world = smallWorld(t), find = await finder(t), { readTemplateRegion } = world.api.core;
  t.mock.method(console, "error", () => {});
  world.api.core.readTemplateRegion = () => { throw new Error("a damaged region"); };
  assert.equal(start(t, world).ticks, 1);
  world.api.core.readTemplateRegion = readTemplateRegion;
  t.mock.method(Date, "now", () => 8e12); // past the wait before another try
  assert.deepEqual(find(world.index, TREE), at(LUMBRIDGE, 5, 6));
});

test("an index whose file cannot be written still works, read once", async (t) => {
  const { index, reads } = smallWorld(t), find = await finder(t);
  t.mock.method(fs, "renameSync", () => { throw new Error("read-only"); });
  assert.equal(index.initializePersistentIndex(), true);
  assert.deepEqual(find(index, TREE), at(LUMBRIDGE, 5, 6));
  assert.deepEqual(reads, [LUMBRIDGE, VARROCK]);
});
