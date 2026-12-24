// Run after `yarn build`: node --test tests/construction-nexus-amulet-spaces.test.cjs
// Wiki (Portal nexus, Amulet space): "There are two separate slots to mount amulets from, one for each that
// can be mounted." The room's two Amulet space locs are two hotspots: one mount fills one wall, not both.
process.env.DISABLE_PLAYER_BOTS = '1';
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
let core, House, Instance, Data;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  PM.emitServerStartup({});
  House = require('../plugins/skills/construction/House.Construction');
  Instance = require('../plugins/skills/construction/Instance.Construction');
  Data = require('../plugins/skills/construction/Data.Construction');
});
after(() => PM.emitServerShutdown({}));

let index = 0;
function enter(t, furniture, furnitureByLocation = null) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername(`amulets${++index}`); p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setAttribute('bot-skip-persistence', true);
  assert.equal(core.World.getPlayers().add(p), true);
  t.after(() => {
    try { PM.emitPlayerLogout({ player: p, username: p.getUsername() }); }
    finally { try { House.releaseHouse(p, true); } finally { core.World.getPlayers().remove(p); core.TaskManager.cancelTasks(p); } }
  });
  const save = Instance.createDefaultHouseSave(); save.location = 6;
  save.rooms[1][4][6] = { roomKey: 'PORTAL_NEXUS', rotation: 0, furniture, ...(furnitureByLocation ? { furnitureByLocation } : {}) };
  p.setAttribute('construction:house', save);
  p.moveTo(new core.Location(2542, 3096, 0)); p.setNeedsPlacement(false);
  assert.equal(House.enterHouse(p, false), true);
  const house = House.houseFor(p);
  assert.ok(house instanceof Instance.PlayerHouseInstance);
  return house;
}

/** The room's two amulet walls: hotspot key -> what stands there and the loc drawn for it. */
function walls(house) {
  const room = house.save.rooms[1][4][6];
  const amulets = Object.values(room.furnitureByLocation).filter(f => /^NEXUS_AMULET/.test(f.hotspotKey));
  return amulets.map(f => {
    const drawn = house.furnitureObjects.find(o => {
      const a = o.getLocation();
      return house.getFurnitureAt({ x: a.getX(), y: a.getY(), z: a.getZ() }, o.getId(), o.getType()) === f;
    });
    return { hotspot: f.hotspotKey, built: f.buildableKey ?? null, loc: drawn?.getId() ?? null };
  });
}

test('the portal nexus room has two Amulet space hotspots, one loc each', () => {
  const spaces = [33352, 33353].map(id => Data.HOTSPOT_BY_OBJECT_ID.get(id));
  assert.equal(new Set(spaces.map(hotspot => hotspot?.key)).size, 2, 'each Amulet space loc is its own hotspot');
  for (const hotspot of spaces) {
    assert.equal(hotspot.objectIds.length, 1);
    assert.deepEqual(hotspot.buildables, ['MOUNTED_XERICS_TALISMAN', 'MOUNTED_DIGSITE_PENDANT']);
  }
});

test('one mounted pendant fills one wall and leaves the other space empty', t => {
  const house = enter(t, { NEXUS_AMULET: 'MOUNTED_DIGSITE_PENDANT' });
  const built = walls(house).filter(w => w.built);
  assert.equal(built.length, 1, 'a single Digsite Pendant, not one on each wall');
  assert.equal(built[0].loc, core.CacheDefinitions.getLocId('poh_amulet_digsite'));
});

test('the talisman and the pendant are mounted together, one per wall', t => {
  const house = enter(t, { NEXUS_AMULET: 'MOUNTED_XERICS_TALISMAN', NEXUS_AMULET_2: 'MOUNTED_DIGSITE_PENDANT' });
  const built = walls(house).filter(w => w.built).sort((a, b) => a.hotspot.localeCompare(b.hotspot));
  assert.deepEqual(built.map(w => w.loc),
    [core.CacheDefinitions.getLocId('poh_amulet_xeric'), core.CacheDefinitions.getLocId('poh_amulet_digsite')]);
});

/** The saved placements of both walls, read from a house with an amulet on each. */
function placementsOfBothWalls(t) {
  const house = enter(t, { NEXUS_AMULET: 'MOUNTED_DIGSITE_PENDANT', NEXUS_AMULET_2: 'MOUNTED_XERICS_TALISMAN' });
  const saved = Object.values(house.save.rooms[1][4][6].furnitureByLocation);
  const first = saved.find(f => f.hotspotKey === 'NEXUS_AMULET');
  const second = saved.find(f => f.hotspotKey === 'NEXUS_AMULET_2');
  assert.ok(first && second);
  return { first, second };
}

test('a house saved before the split keeps its amulet on the first wall only', t => {
  const { first, second } = placementsOfBothWalls(t);
  // Before the split, one build saved a placement on each wall, both under NEXUS_AMULET.
  const old = { ...second, hotspotKey: 'NEXUS_AMULET', buildableKey: 'MOUNTED_DIGSITE_PENDANT' };
  const furnitureByLocation = {};
  for (const f of [first, old]) furnitureByLocation[`${f.localX},${f.localY},${f.type}`] = f;
  const furniture = { NEXUS_AMULET: 'MOUNTED_DIGSITE_PENDANT' };
  const house = enter(t, furniture, furnitureByLocation);
  const built = walls(house).filter(w => w.built);
  assert.equal(built.length, 1, 'the 33353 placement saved under NEXUS_AMULET is dropped');
  assert.equal(built[0].hotspot, 'NEXUS_AMULET');
  assert.equal(built[0].loc, core.CacheDefinitions.getLocId('poh_amulet_digsite'));
});

test('an amulet mounted on one wall is unavailable on the other (one of each per room)', t => {
  const { second } = placementsOfBothWalls(t);
  const house = enter(t, { NEXUS_AMULET: 'MOUNTED_DIGSITE_PENDANT' });
  const p = house.owner;
  p.getSkillManager().setMaxLevels(core.Skill.CONSTRUCTION, 99, false).setCurrentLevel(core.Skill.CONSTRUCTION, 99, false);
  p.getInventory().adds(core.ItemIdentifiers.HAMMER, 1);
  p.getInventory().adds(core.ItemIdentifiers.SAW, 1);
  const target = { position: { plane: 1, x: 4, y: 6 }, hotspotKey: 'NEXUS_AMULET_2', sourceObjectId: second.sourceObjectId,
    localX: second.localX, localY: second.localY, type: second.type, face: second.face };
  const refusal = 'You can only mount one of those in this room.';
  assert.equal(House.getBuildMaterials(p, house, target, Data.BUILDABLE_BY_KEY.get('MOUNTED_DIGSITE_PENDANT')), refusal);
  assert.notEqual(House.getBuildMaterials(p, house, target, Data.BUILDABLE_BY_KEY.get('MOUNTED_XERICS_TALISMAN')), refusal);
});
