// Run after `yarn build`: node --test tests/map-region-restore.test.cjs
// A plugin's in-memory region replacement: only its owner can hand it back, the native map
// reaches every connected client (one failed send does not stop the rest, and is reported),
// and a region without a native map keeps its replacement rather than diverging.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { CacheMaps } = require('../dist/game/cache/CacheMaps');
const { RegionManager } = require('../dist/game/collision/RegionManager');
const { MapRegionReplacementManager } = require('../dist/game/collision/MapRegionReplacementManager');
const { World } = require('../dist/game/World');
const { readWorldConfig } = require('../dist/game/definition/WorldDefinition');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { reloadSavedMap } = require('../plugins/world/SavedMapReload');
const { commitMapEdit, effectiveFile, regionFiles } = require('../plugins/world/MapEditFiles');

const LUMBRIDGE = (50 << 8) | 50;
let owner, other;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  RegionManager.init();
  owner = PM.createApi('RestoreOwner');
  other = PM.createApi('RestoreOther');
});
function client(send) {
  const sent = [];
  return { sent, player: { getSession: () => ({ sendClientPacket: packet => { sent.push(packet); return send(packet); } }) } };
}
function connected(t, players) {
  t.mock.method(World, 'getPlayers', () => players);
  t.mock.method(World, 'isPlayerSessionConnected', () => true);
}

test('only the owner hands a region back, and every connected client gets the native map', (t) => {
  const native = CacheMaps.getRegion(LUMBRIDGE);
  const good = client(() => true), broken = client(() => { throw new Error('socket gone'); }), late = client(() => true);
  connected(t, [good.player, broken.player, late.player]);
  assert.equal(owner.replaceMapRegionData(LUMBRIDGE, native.terrainData, native.objectData ?? null), true);
  assert.equal(MapRegionReplacementManager.getSource(LUMBRIDGE), 'RestoreOwner');
  assert.equal(other.replaceMapRegionData(LUMBRIDGE, native.terrainData, null), false, 'no stacking over another owner');
  assert.equal(other.restoreMapRegion(LUMBRIDGE), false, 'another plugin cannot hand it back');
  assert.ok(MapRegionReplacementManager.getRegionIds().includes(LUMBRIDGE));
  for (const c of [good, broken, late]) c.sent.length = 0;
  assert.equal(owner.restoreMapRegion(LUMBRIDGE), false, 'a client that missed the native map is reported');
  assert.equal(MapRegionReplacementManager.getRegionIds().includes(LUMBRIDGE), false, 'the server side is restored');
  assert.equal(good.sent.length, 1);
  assert.equal(late.sent.length, 1, 'one failed send does not stop the rest');
  assert.equal(owner.restoreMapRegion(LUMBRIDGE), false, 'nothing left to restore');
});

test('all clients served: restore reports success', (t) => {
  const native = CacheMaps.getRegion(LUMBRIDGE), a = client(() => true);
  connected(t, [a.player]);
  owner.replaceMapRegionData(LUMBRIDGE, native.terrainData, native.objectData ?? null);
  a.sent.length = 0;
  assert.equal(owner.restoreMapRegion(LUMBRIDGE), true);
  assert.equal(a.sent.length, 1);
});

test('a region with no native map keeps its replacement instead of diverging from clients', (t) => {
  const empty = [...Array(256).keys()].map(x => (x << 8) | 255).find(id => !CacheMaps.getRegion(id));
  assert.ok(empty !== undefined, 'a region the cache has no map for');
  const native = CacheMaps.getRegion(LUMBRIDGE), a = client(() => true);
  connected(t, [a.player]);
  assert.equal(owner.replaceMapRegionData(empty, native.terrainData, null), true);
  a.sent.length = 0;
  assert.equal(owner.restoreMapRegion(empty), false);
  assert.ok(MapRegionReplacementManager.getRegionIds().includes(empty), 'still replaced');
  assert.equal(a.sent.length, 0);
  MapRegionReplacementManager.removeMapRegion(empty);
});

test('loads a saved synthetic square and rebuilds clipping even when a client disconnects', (t) => {
  const regionId = Array.from({ length: 100 }, (_, x) => (x << 8) | 199)
    .find((id) => !RegionManager.getRegionid(id) && !CacheMaps.getArchiveIds(id));
  assert.notEqual(regionId, undefined);
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'saved-region-'));
  t.after(() => {
    MapRegionReplacementManager.removeMapRegion(regionId);
    RegionManager.regions.delete(regionId);
    fs.rmSync(scratch, { recursive: true, force: true });
  });

  // The first tile has the walking block, the rest are native procedural height.
  const terrain = Buffer.alloc(4 * 64 * 64 * 2 + 2);
  terrain.writeUInt16BE(50);
  MapRegionReplacementManager.replaceMapRegionData(regionId, terrain, Uint8Array.of(0), 'test');
  const pack = MapRegionReplacementManager.getRegionPack(regionId);
  assert.equal(pack.readInt32BE(4), -1);
  assert.equal(pack.readInt32BE(8), -1);
  const data = path.join(scratch, "data");
  const relative = `regions/${regionId}.pack`;
  const saved = path.join(data, relative);
  fs.mkdirSync(path.dirname(saved), { recursive: true });
  fs.writeFileSync(saved, pack);
  const edited = Buffer.from(pack);
  // First encoded tile: block walking and set a fixed elevation.
  const terrainOffset = 28 + pack.readInt32BE(20);
  edited.writeUInt16BE(51, terrainOffset);
  const layer = commitMapEdit(new Map([[relative, edited]]), data);
  assert.deepEqual(fs.readFileSync(saved), pack);
  assert.equal(regionFiles(data).find(({ file }) => file === path.join(layer, relative))?.name, `${regionId}.pack`);
  MapRegionReplacementManager.removeMapRegion(regionId);

  const resolve = path.resolve;
  t.mock.method(path, 'resolve', (...segments) =>
    segments[0] === 'data/regions' && segments[1] === `${regionId}.pack` ? saved : resolve(...segments));
  const disconnected = client(() => { throw new Error('socket closed'); });
  const active = client(() => true);
  connected(t, [null, disconnected.player, active.player]);
  const core = { MapRegionReplacementManager, RegionManager, World };
  t.mock.method(RegionManager, 'reloadRegion', () => false, { times: 1 });
  assert.throws(() => reloadSavedMap(core, regionId), /Could not load clipping/);
  assert.equal(MapRegionReplacementManager.getReplacementMapData(regionId), null);
  assert.equal(RegionManager.getRegionid(regionId), undefined);
  assert.equal(active.sent.length, 0);

  const result = reloadSavedMap(core, regionId);
  assert.equal(result.clientsUpdated, 1);
  assert.equal(result.clientsFailed, 1);
  assert.equal(RegionManager.getRegionid(regionId).isLoaded(), true);
  assert.equal(active.sent.length, 1);
  assert.deepEqual(MapRegionReplacementManager.getRegionPack(regionId), edited);

  const restored = commitMapEdit(new Map([[relative, pack]]), data);
  assert.equal(effectiveFile(saved), path.join(restored, relative));
  assert.deepEqual(fs.readFileSync(path.join(layer, relative)), edited);
  const previousSource = MapRegionReplacementManager.getSource(regionId);
  t.mock.method(RegionManager, 'reloadRegion', () => false, { times: 1 });
  assert.throws(() => reloadSavedMap(core, regionId), /Could not load clipping/);
  assert.deepEqual(MapRegionReplacementManager.getRegionPack(regionId), edited);
  assert.equal(MapRegionReplacementManager.getSource(regionId), previousSource);
  assert.equal(RegionManager.getRegionid(regionId).isLoaded(), true);
  assert.equal(active.sent.length, 1);
  reloadSavedMap(core, regionId);
  assert.deepEqual(MapRegionReplacementManager.getRegionPack(regionId), pack);

  commitMapEdit(new Map([[relative, null]]), data);
  assert.equal(effectiveFile(saved), null);
  assert.equal(regionFiles(data).some(({ name }) => name === `${regionId}.pack`), false);
  assert.deepEqual(fs.readFileSync(saved), pack);
});

test('map settings layers preserve the rest of the local world configuration', (t) => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'map-world-layer-'));
  t.after(() => fs.rmSync(data, { recursive: true, force: true }));
  fs.mkdirSync(path.join(data, 'definitions'));
  fs.writeFileSync(path.join(data, 'definitions/world.json'), JSON.stringify({ zones: [], experienceMultiplier: 1 }));
  const local = path.join(data, 'definitions/world.local.json');
  fs.writeFileSync(local, JSON.stringify({ experienceMultiplier: 4, spawn: { x: 3200, y: 3200, z: 0 } }));
  const resolve = path.resolve;
  t.mock.method(path, 'resolve', (...segments) =>
    typeof segments[0] === 'string' && /^data(?:\/|$)/.test(segments[0])
      ? resolve(data, segments[0].slice(5), ...segments.slice(1)) : resolve(...segments));

  const spawn = { x: 4200, y: 4200, z: 0 };
  const zones = [{ minX: 4200, maxX: 4203, minY: 4200, maxY: 4203, z: 0, tags: ['safe'] }];
  commitMapEdit(new Map([['definitions/map-zones.json', JSON.stringify(zones)]]), data);
  commitMapEdit(new Map([['definitions/map-spawn.json', JSON.stringify(spawn)]]), data);
  assert.deepEqual(readWorldConfig().zones, zones);
  assert.deepEqual(readWorldConfig().spawn, spawn);
  assert.equal(readWorldConfig().experienceMultiplier, 4);
  commitMapEdit(new Map([['definitions/map-spawn.json', null]]), data);
  assert.deepEqual(readWorldConfig().spawn, { x: 3200, y: 3200, z: 0 });
  assert.equal(JSON.parse(fs.readFileSync(local)).experienceMultiplier, 4);
});

test('a rejected second square never publishes or streams the first', t => {
  const c = client(() => true);
  connected(t, [c.player]);
  const square = { region: 1, terrain: Uint8Array.of(0), objects: Uint8Array.of(0) };
  assert.throws(() => owner.registerMapPatch([square,
    { ...square, region: 2, terrain: require('node:crypto').randomBytes(80000) }]), /large|exceed|size|fit|payload/i);
  assert.equal(MapRegionReplacementManager.getSource(1), null);
  assert.equal(MapRegionReplacementManager.getSource(2), null);
  assert.equal(c.sent.length, 0);
});

test('only patch objects precede world edits, and the browser host exports the loaded square', t => {
  const { DefinitionLoader } = require('../dist/game/definition/loader/DefinitionLoader');
  const { ObjectSpawnDefinitionLoader } = require('../dist/game/definition/loader/impl/ObjectSpawnDefinitionLoader');
  const { ObjectManager } = require('../dist/game/entity/impl/object/ObjectManager');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'map-patch-'));
  const cwd = process.cwd();
  const host = process.env.BROWSER_HOST;
  t.after(() => {
    process.chdir(cwd);
    if (host === undefined) delete process.env.BROWSER_HOST;
    else process.env.BROWSER_HOST = host;
    fs.rmSync(tmp, { recursive: true, force: true });
    MapRegionReplacementManager.removeMapRegion(257);
  });
  const row = id => ({ id, position: { x: 64, y: 64, z: 0 } });
  const calls = [];
  t.mock.method(ObjectManager, 'register', object => calls.push(object.getId()));
  t.mock.method(ObjectManager, 'deregister', object => calls.push(-object.getId()));
  t.mock.method(RegionManager, 'loadMapFiles', () => {});
  DefinitionLoader.registerSource('object_spawns', 'Other', { load: () => [row(3)] });
  require('../plugins/world/MapPatch').applyMapPatch(owner, { regions: { 257: { new: true } }, objects: [row(1)] });
  const loader = new ObjectSpawnDefinitionLoader();
  loader.file = () => path.join(tmp, 'object-spawns.json');
  fs.writeFileSync(loader.file(), JSON.stringify([{ ...row(1), remove: true }, row(2)]));
  loader.load();
  assert.deepEqual(calls, [1, -1, 2, 3]);
  const editor = require('../plugins/world/EditModeApi.plugin');
  process.env.BROWSER_HOST = '1';
  process.chdir(tmp);
  let startup;
  editor.register({ core: owner.core, emitCustomEvent: owner.emitCustomEvent,
    registerContentEndpoint() {}, onServerStartup(callback) { startup = callback; } });
  startup();
  const snapshot = JSON.parse(fs.readFileSync('editor-map.json', 'utf8'));
  assert.deepEqual(snapshot.regions, [257]);
  assert.deepEqual(snapshot.packs, [MapRegionReplacementManager.getRegionPack(257).toString('base64')]);
  assert.deepEqual(snapshot.objects, [row(1)]);
  assert.deepEqual(snapshot.afterWorldObjects, [row(3)]);
  RegionManager.init();
  assert.ok(RegionManager.getRegionid(257), "startup preserves the new square in the collision index");
});

test('two plugins can patch Ferox independently, in either order, and restore just their own edits', t => {
  const { applyMapPatch } = require('../plugins/world/MapPatch');
  const region = 12700;
  const maps = MapRegionReplacementManager;
  t.after(() => maps.removeMapRegion(region));
  const lobby = { floor: [[3175, 10026, 0, null, null, null, null, null, 189]], add: [[30209, 3175, 10026, 0, 10, 0]] };
  const camp = { floor: [[3166, 10008, 0, null, null, null, null, null, 63]], add: [[30210, 3166, 10008, 0, 10, 0]] };
  const patch = (api, changes) => applyMapPatch(api, { regions: { [region]: changes } });
  const bytes = () => maps.getReplacementMapData(region);
  patch(owner, lobby);
  const lobbyOnly = bytes();
  patch(other, camp);
  const both = bytes();
  assert.notDeepEqual(both.objectData, lobbyOnly.objectData);
  assert.notDeepEqual(both.terrainData, lobbyOnly.terrainData);
  const snapshot = { regions: [] };
  owner.emitCustomEvent('editor:map', snapshot);
  assert.deepEqual(snapshot.regions, [region]);
  assert.equal(owner.restoreMapRegion(region), true);
  const campOnly = bytes();
  assert.equal(other.restoreMapRegion(region), true);
  patch(other, camp);
  assert.deepEqual(bytes(), campOnly);
  patch(owner, lobby);
  assert.deepEqual(bytes(), both);
  assert.equal(other.restoreMapRegion(region), true);
  assert.deepEqual(bytes(), lobbyOnly);
  assert.equal(owner.restoreMapRegion(region), true);
  assert.equal(bytes(), null);
});

test('conflicting Ferox edits fail atomically and saved packs retain priority', t => {
  const { applyMapPatch } = require('../plugins/world/MapPatch');
  const maps = MapRegionReplacementManager;
  const region = 12700;
  t.after(() => maps.removeMapRegion(region));
  const floor = [[3175, 10026, 0, null, 4, null, null, null, 189]];
  const add = [[30209, 3175, 10026, 0, 10, 0]];
  applyMapPatch(owner, { regions: { [region]: { floor, add } } });
  const original = maps.getRegionPack(region);
  const shape = [[3175, 10026, 0, null, null, 3, null, null, null]];
  for (const edits of [{ floor }, { floor: shape }, { add: [[30210, 3175, 10026, 0, 10, 1]] }]) {
    assert.throws(() => applyMapPatch(other, { regions: { 1: { new: true }, [region]: edits } }), /Conflicting.*12700.*3175/);
    assert.equal(maps.getSource(1), null);
    assert.deepEqual(maps.getRegionPack(region), original);
  }
  const rollback = maps.rollbackPoint(region);
  const native = CacheMaps.getRegion(region);
  maps.replaceMapRegionData(region, native.terrainData, native.objectData, 'world.pack');
  applyMapPatch(other, { regions: { [region]: { floor } } });
  assert.equal(maps.getSource(region), 'world.pack');
  assert.equal(owner.restoreMapRegion(region), false);
  rollback();
  assert.equal(maps.hasPatchLayers(region), true);
  assert.deepEqual(maps.getRegionPack(region), original);
  assert.equal(owner.restoreMapRegion(region), true);
  applyMapPatch(other, { regions: { [region]: { floor: shape } } });
  assert.throws(() => applyMapPatch(owner, { regions: { [region]: { floor } } }), /Conflicting.*overlay/);
  assert.equal(other.restoreMapRegion(region), true);
});
