// Run after `yarn build`: node --test tests/construction-league-hall.test.cjs
// Wiki (League hall): a level 27, 15,000 coin room, one per house, with seven kinds of space.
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
  p.setUsername(`hall${++index}`); p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setAttribute('bot-skip-persistence', true);
  assert.equal(core.World.getPlayers().add(p), true);
  t.after(() => {
    try { PM.emitPlayerLogout({ player: p, username: p.getUsername() }); }
    finally { try { House.releaseHouse(p, true); } finally { core.World.getPlayers().remove(p); core.TaskManager.cancelTasks(p); } }
  });
  const save = Instance.createDefaultHouseSave(); save.location = 6;
  save.rooms[1][4][6] = { roomKey: 'LEAGUE_HALL', rotation: 0, furniture, ...(furnitureByLocation ? { furnitureByLocation } : {}) };
  p.setAttribute('construction:house', save);
  p.moveTo(new core.Location(2542, 3096, 0)); p.setNeedsPlacement(false);
  assert.equal(House.enterHouse(p, false), true);
  const house = House.houseFor(p);
  assert.ok(house instanceof Instance.PlayerHouseInstance);
  return house;
}

test('the league hall builds its furniture from the Wiki list, and a house has only one', t => {
  const house = enter(t, {
    LEAGUE_PEDESTAL_1: 'TROPHY_PEDESTAL', LEAGUE_PEDESTAL_2: 'ORNATE_TROPHY_PEDESTAL', LEAGUE_PEDESTAL_3: 'TROPHY_PEDESTAL',
    LEAGUE_TROPHY_CASE: 'OAK_TROPHY_CASE', LEAGUE_BANNER_STAND: 'BANNER_STAND', LEAGUE_OUTFIT_STAND: 'MAHOGANY_OUTFIT_STAND',
    LEAGUE_STATUE: 'TRAILBLAZER_GLOBE', LEAGUE_RUG: 'LEAGUE_OPULENT_RUG', LEAGUE_SCROLL: 'LEAGUE_ACCOMPLISHMENT_SCROLL',
  });
  const room = Data.ROOM_BY_KEY.get('LEAGUE_HALL');
  assert.deepEqual([room.level, room.cost], [27, 15000]);
  assert.ok(house.getOnlyCopy(room));
  const drawn = house.furnitureObjects.map(o => o.getId()).filter(id => id !== 4525); // the garden's exit portal
  const counts = {};
  for (const id of drawn) counts[id] = (counts[id] ?? 0) + 1;
  // One of each piece; the rug is 8 middle, 12 side and 4 corner tiles.
  assert.deepEqual(counts, {
    41035: 1, 41080: 1, 41095: 1, 41155: 1, 41159: 1, 41172: 1, 41181: 1, 41182: 1, 41126: 8, 41128: 12, 41130: 4,
  });
  assert.equal(Data.BUILDABLE_BY_KEY.get('TRAILBLAZER_GLOBE').materials.length, 2);
});

test('every pedestal can be removed, the globe comes back, and the room\'s rug is not the Raging Echoes one', t => {
  const house = enter(t, {
    LEAGUE_PEDESTAL_1: 'TROPHY_PEDESTAL', LEAGUE_PEDESTAL_2: 'ORNATE_TROPHY_PEDESTAL', LEAGUE_PEDESTAL_3: 'TROPHY_PEDESTAL',
    LEAGUE_STATUE: 'TRAILBLAZER_GLOBE', LEAGUE_RUG: 'LEAGUE_HALL_RUG',
  });
  const found = house.furnitureObjects.filter(o => [41035, 41080, 41095, 41181].includes(o.getId()))
    .map(o => house.getFurnitureAt(o.getLocation(), o.getId(), o.getType())?.buildableKey).sort();
  assert.deepEqual(found, ['ORNATE_TROPHY_PEDESTAL', 'TRAILBLAZER_GLOBE', 'TROPHY_PEDESTAL', 'TROPHY_PEDESTAL']);
  assert.equal(Data.BUILDABLE_BY_KEY.get('TRAILBLAZER_GLOBE').requiresItem, 25093);
  assert.equal(Data.BUILDABLE_BY_KEY.get('TRAILBLAZER_GLOBE').returnsItem, true);
  assert.equal(Data.BUILDABLE_BY_KEY.get('LEAGUE_RUG').requiresItem, 30554, 'the Raging Echoes rug keeps its key');
  const query = { player: house.owner, owner: null };
  PM.emitCustomEvent('poh:owner', query);
  assert.equal(query.owner, house.owner);
});
