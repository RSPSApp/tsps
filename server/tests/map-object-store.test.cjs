// Run after `yarn build`: node --test tests/map-object-store.test.cjs
// MapObjects.mapObjects keeps the cache map's objects packed until a tile is read. It has to
// behave as the plain Map it replaced: same tiles, same order, the same instances on every read.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { RegionManager } = require('../dist/game/collision/RegionManager');
const { GameObject } = require('../dist/game/entity/impl/object/GameObject');
const { MapObjects } = require('../dist/game/entity/impl/object/MapObjects');
const { MapObjectStore } = require('../dist/game/entity/impl/object/MapObjectStore');
const { ObjectManager } = require('../dist/game/entity/impl/object/ObjectManager');
const { Location } = require('../dist/game/model/Location');

const key = (x, y, z = 0) => MapObjects.getHash(x, y, z);
const regionOf = (x, y) => (x >> 6) << 8 | y >> 6;
const seen = (object) => [object.getId(), object.getLocation().getX(), object.getLocation().getY(), object.getLocation().getZ(), object.getType(), object.getFace()];
const loc = (id, x, y, z = 0, type = 10, face = 0) => new GameObject(id, new Location(x, y, z), type, face, null);

/** A store holding these [id, x, y, z, type, face] rows packed. */
function packed(rows) {
  const store = new MapObjectStore();
  for (const row of rows) store.addPacked(...row);
  for (const regionId of new Set(rows.map(([, x, y]) => regionOf(x, y)))) store.seal(regionId);
  return store;
}

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  RegionManager.init();
});

test('a tile is made into objects once, in the order they were added, and stays that way', () => {
  const rows = [[900, 3200, 3201, 1, 22, 3], [40000, 3200, 3201, 1, 0, 2], [7, 3200, 3201, 1, 10, 0], [8, 3263, 3263, 3, 4, 1]];
  const store = packed(rows);
  assert.equal(store.size, 2);
  assert.equal(store.unpackedTiles, 0);
  assert.equal(store.has(key(3200, 3201, 1)), true);
  assert.equal(store.has(key(3200, 3201, 0)), false, 'the same tile on another plane');
  assert.equal(store.unpackedTiles, 0, 'asking whether a tile has something does not unpack it');

  const tile = store.get(key(3200, 3201, 1));
  assert.deepEqual(tile.map(seen), rows.slice(0, 3));
  assert.ok(tile.every((object) => object.isMapOriginal() && object.isBaseMap()));
  assert.equal(store.get(key(3200, 3201, 1)), tile, 'the same array');
  assert.equal(store.unpackedTiles, 1);
  assert.equal(store.size, 2, 'reading changes no count');

  tile.splice(0, 2);
  tile[0].setFace(2);
  assert.deepEqual(store.get(key(3200, 3201, 1)).map(seen), [[7, 3200, 3201, 1, 10, 2]], 'changes stay');
  assert.deepEqual([...store.values()].flat().map((object) => object.getId()).sort(), [7, 8], 'nothing comes back from the packed rows');
});

test('deleting, replacing and clearing a packed tile', () => {
  const store = packed([[1, 10, 10, 0, 10, 0], [2, 11, 10, 0, 10, 0], [3, 12, 10, 0, 10, 0]]);
  assert.equal(store.delete(key(10, 10)), true);
  assert.equal(store.delete(key(10, 10)), false);
  assert.equal(store.get(key(10, 10)), undefined);
  assert.equal(store.has(key(10, 10)), false);
  const mine = [loc(9, 11, 10)];
  store.set(key(11, 10), mine);
  assert.equal(store.get(key(11, 10)), mine);
  assert.equal(store.size, 2);
  assert.deepEqual([...store.keys()].sort((a, b) => a - b), [key(11, 10), key(12, 10)]);
  store.deleteRegion(0);
  assert.equal(store.size, 0);
  store.addPacked(4, 10, 10, 0, 10, 0);
  assert.deepEqual(store.get(key(10, 10)).map((object) => object.getId()), [4], 'a region can be loaded again');
  store.clear();
  assert.equal(store.size, 0);
  assert.equal(store.get(key(10, 10)), undefined);
});

test('an object placed before the region loads stays first on its tile', () => {
  const store = new MapObjectStore();
  const spawn = loc(50, 100, 100);
  store.set(key(100, 100), [spawn]);
  store.addPacked(51, 100, 100, 0, 22, 0);
  store.addPacked(52, 101, 100, 0, 10, 0);
  store.seal(regionOf(100, 100));
  assert.equal(store.size, 2);
  assert.deepEqual(store.get(key(100, 100)).map((object) => object.getId()), [50, 51]);
  assert.equal(store.get(key(100, 100))[0], spawn);
});

test('a region read while it is still loading shows what is in so far, then the rest', () => {
  const store = new MapObjectStore();
  store.addPacked(1, 70, 70, 0, 10, 0);
  const early = store.get(key(70, 70));
  assert.deepEqual(early.map((object) => object.getId()), [1]);
  store.addPacked(2, 70, 70, 0, 22, 0);
  store.addPacked(3, 71, 70, 0, 10, 0);
  store.seal(regionOf(70, 70));
  assert.equal(store.get(key(70, 70)), early);
  assert.deepEqual(early.map((object) => object.getId()), [1, 2]);
  assert.deepEqual(store.get(key(71, 70)).map((object) => object.getId()), [3]);
  assert.equal(store.size, 2);
});

test('keys that are not map tiles are ordinary Map keys', () => {
  const store = packed([[1, 0, 0, 0, 10, 0]]);
  for (const odd of [-2435, 2 ** 30, 2 ** 40, Number.NaN, 1.5]) {
    assert.equal(store.get(odd), undefined, String(odd));
    assert.equal(store.has(odd), false, String(odd));
    const list = [];
    store.set(odd, list);
    assert.equal(store.get(odd), list, String(odd));
    assert.equal(store.delete(odd), true, String(odd));
  }
  assert.equal(store.unpackedTiles, 0);
});

test('a key between two tiles finds nothing and leaves the tile its objects', () => {
  const at = key(3200, 3200);
  for (const odd of [key(3200, 3200.5), at + 0.25]) {
    const store = packed([[900, 3200, 3200, 0, 10, 0]]);
    assert.equal(store.get(odd), undefined);
    assert.equal(store.has(odd), false);
    assert.equal(store.delete(odd), false);
    store.set(odd, []);
    assert.equal(store.size, 2);
    assert.deepEqual(store.get(at).map(seen), [[900, 3200, 3200, 0, 10, 0]]);
    // The same while the region's objects are still being added.
    const loading = new MapObjectStore();
    loading.addPacked(900, 3200, 3200, 0, 10, 0);
    assert.equal(loading.get(odd), undefined);
    assert.deepEqual(loading.get(at).map(seen), [[900, 3200, 3200, 0, 10, 0]]);
  }
});

test('a tile nobody is near and nothing changed is packed again; a changed one stays as it is', () => {
  const rows = [[1, 3200, 3200, 1, 22, 3], [2, 3200, 3200, 1, 10, 1], [3, 3201, 3200, 0, 10, 0], [4, 3202, 3200, 0, 10, 0], [5, 3203, 3200, 0, 10, 0], [6, 3204, 3200, 0, 10, 0], [7, 3300, 3200, 0, 10, 0]];
  const store = packed(rows);
  const all = () => store.inArea(3190, 3190, 3310, 3210).map(seen);
  const before = all();
  store.get(key(3201, 3200)).push(loc(90, 3201, 3200));
  store.get(key(3202, 3200)).splice(0, 1);
  store.get(key(3203, 3200))[0].setFace(2);
  store.get(key(3204, 3200))[0].setFlag('lit');
  assert.equal(store.unpackedTiles, 6);
  const changed = [3201, 3202, 3203, 3204].map((x) => store.get(key(x, 3200)));
  const sweep = (quiet) => { let n = 0; for (let i = 0; i < 1024; i++) n += store.repackQuiet(quiet); return n; };
  assert.equal(sweep(() => false), 0, 'someone is near');
  assert.equal(sweep((regionId) => regionId === regionOf(3200, 3200)), 1);
  assert.equal(store.unpackedTiles, 5, 'the tile of two objects; the far square was not quiet');
  assert.equal(store.size, 6);
  assert.deepEqual([3201, 3202, 3203, 3204].map((x) => store.get(key(x, 3200))), changed);
  assert.deepEqual(store.get(key(3200, 3200, 1)).map(seen), rows.slice(0, 2), 'the same objects in the same order when it is read again');
  assert.equal(store.get(key(3202, 3200)).length, 0, 'what was taken away stays away');
  assert.equal(sweep(() => true), 2);
  assert.equal(store.unpackedTiles, 4);
  assert.equal(before.length, 7);
});

test('random reads and writes match a plain Map', () => {
  let state = 6036;
  const random = (n) => (state = state * 48271 % 2147483647) % n;
  for (let round = 0; round < 60; round++) {
    const plain = new Map(), store = new MapObjectStore();
    const same = () => {
      assert.equal(store.size, plain.size);
      const list = (map) => [...map].sort((a, b) => a[0] - b[0]).map(([at, objects]) => [at, objects.map(seen)]);
      assert.deepEqual(list(store), list(plain));
    };
    let id = 1;
    // Two neighbouring regions on a few tiles, so tiles are hit again and again.
    const spot = () => [60 + random(8), 3 + random(3), random(2)];
    for (let step = 0; step < 120; step++) {
      const [x, y, z] = spot(), at = key(x, y, z);
      if (step % 5 === 4) store.repackQuiet?.(() => true);
      const action = random(9);
      if (action <= 3) {
        const row = [id++, x, y, z, random(23), random(4)];
        store.addPacked(...row);
        plain.set(at, [...(plain.get(at) ?? []), loc(...row)]);
        if (random(3) === 0) store.seal(regionOf(x, y));
      } else if (action === 4) {
        assert.deepEqual((store.get(at) ?? []).map(seen), (plain.get(at) ?? []).map(seen));
      } else if (action === 5) {
        assert.equal(store.delete(at), plain.delete(at));
      } else if (action === 6) {
        const row = [id++, x, y, z, 10, 0];
        store.set(at, [loc(...row)]);
        plain.set(at, [loc(...row)]);
      } else if (action === 7) {
        assert.equal(store.has(at), plain.has(at));
      } else {
        const regionId = regionOf(x, y), visited = [], expected = [];
        store.visitRegion(regionId, (...row) => visited.push(row));
        for (const [tile, objects] of [...plain].sort((a, b) => a[0] - b[0])) {
          if (regionOf(tile >> 14 & 16383, tile & 16383) === regionId) expected.push(...objects.map(seen));
        }
        assert.deepEqual(visited, expected);
      }
    }
    same();
  }
});

test('looking up an area or an id unpacks only the tiles it finds', () => {
  const rows = [];
  for (let x = 128; x < 192; x++) for (let y = 128; y < 192; y++) rows.push([1000 + (x === 150 && y >= 150 ? 1 : 0), x, y, 0, 10, 0]);
  const store = packed(rows);
  const area = store.inArea(130, 131, 132, 132);
  assert.deepEqual(area.map((object) => [object.getLocation().getX(), object.getLocation().getY()]),
    [[130, 131], [130, 132], [131, 131], [131, 132], [132, 131], [132, 132]]);
  assert.equal(store.unpackedTiles, 6);
  assert.deepEqual(store.inArea(130, 131, 132, 132, 1), []);
  const found = store.withIds([1001]);
  assert.equal(found.length, 42);
  assert.ok(found.every((object) => object.getId() === 1001));
  assert.equal(store.unpackedTiles, 48);
  assert.equal(store.withIds([1001])[0], found[0], 'the same instances');
  assert.equal(store.inArea(130, 131, 130, 131)[0], area[0]);
});

test('loading a real region unpacks nothing, and its objects are the ones on the tile', () => {
  const store = MapObjects.mapObjects, before = store.unpackedTiles;
  RegionManager.loadMapFiles(3222, 3218);
  assert.ok(store.size > 10000, `Lumbridge and its neighbours hold ${store.size} tiles`);
  assert.equal(store.unpackedTiles, before);

  let first = null, count = 0;
  store.visitRegion(regionOf(3222, 3218), (...row) => { first ??= row; count++; });
  assert.ok(count > 1000, String(count));
  assert.equal(store.unpackedTiles, before, 'visiting unpacks nothing');
  const [id, x, y, z, type, face] = first;
  const object = MapObjects.get(id, new Location(x, y, z), null);
  assert.deepEqual(seen(object), [id, x, y, z, type, face]);
  assert.equal(MapObjects.exists(object), true, 'looked up again, it is the same instance');
});

test('a map object removed at runtime stays gone when its region is loaded again', () => {
  const regionId = regionOf(3222, 3218);
  RegionManager.loadMapFiles(3222, 3218);
  const count = () => { let n = 0; MapObjects.mapObjects.visitRegion(regionId, () => n++); return n; };
  const all = count();
  let row = null;
  MapObjects.mapObjects.visitRegion(regionId, (...next) => { if (!row && next[4] === 10) row = next; });
  const object = MapObjects.get(row[0], new Location(row[1], row[2], row[3]), null);
  ObjectManager.deregister(object, true);
  assert.equal(count(), all - 1);
  assert.equal(RegionManager.reloadRegion(regionId), true);
  assert.equal(count(), all - 1, 'no duplicates and no return');
  assert.equal(MapObjects.get(row[0], object.getLocation(), null), null);
});

test('a map square is not quiet from the tick a player arrives in it', () => {
  const { World } = require('../dist/game/World');
  const store = MapObjects.mapObjects, regionId = regionOf(3222, 3218);
  RegionManager.loadMapFiles(3222, 3218);
  let row = null;
  store.visitRegion(regionId, (...next) => { if (!row && next[4] === 10) row = next; });
  const at = key(row[1], row[2], row[3]);
  const { players, processCycle } = World;
  let where = new Location(2000, 2000);
  try {
    World.players = [{ getLocation: () => where, getArea: () => null }];
    // Every place in the marking and packing rounds: far away on one tick, beside the tile on the next.
    for (let cycle = 1; cycle <= 20; cycle++) {
      World.mapNearPlayerAt.clear();
      where = new Location(2000, 2000);
      World.processCycle = cycle;
      World.repackQuietMap();
      const clicked = store.get(at);
      where = new Location(row[1], row[2]);
      World.processCycle = cycle + 1;
      store.repackAt = regionId;
      World.repackQuietMap();
      assert.equal(store.get(at)[0], clicked[0], `arriving at tick ${cycle}`);
    }
    // Once they have been gone for long enough it is packed.
    const clicked = store.get(at);
    World.mapNearPlayerAt.clear();
    where = new Location(2000, 2000);
    store.repackAt = regionId;
    World.repackQuietMap();
    assert.notEqual(store.get(at)[0], clicked[0]);
  } finally {
    World.players = players;
    World.processCycle = processCycle;
    World.mapNearPlayerAt.clear();
  }
});
