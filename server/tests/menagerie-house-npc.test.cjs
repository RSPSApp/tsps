const assert = require('node:assert/strict'), path = require('node:path');
const {before, after, test} = require('node:test');
const root = path.resolve(__dirname, '..');
require(root + '/dist/Server').Server.installProductionPathResolver();
const {CachePipeline} = require(root + '/dist/game/cache/CachePipeline');
const {PluginManager: PM} = require(root + '/dist/plugins/PluginManager');
const {Player} = require(root + '/dist/game/entity/impl/player/Player');
const {PlayerSession} = require(root + '/dist/net/PlayerSession');
const {ClientConnection} = require(root + '/dist/net/NetworkBuilder');

// Roaming POH pets must spawn the cache house NPC (isFollower false). Follower NPCs lose
// every menu option on a client whose follower index is not that NPC.
let core, House, MaxHouse, Data, next = 1920;
before(async () => {
  await CachePipeline.initialize(root);
  PM.loadFromDirectory(root + '/plugins');
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3222, 3218);
  PM.emitServerStartup({});
  House = require(root + '/plugins/skills/construction/House.Construction');
  MaxHouse = require(root + '/plugins/skills/construction/MaxHouse.Construction');
  Data = require(root + '/plugins/skills/construction/Data.Construction');
});
after(() => PM.emitServerShutdown({}));

function actor(t) {
  const channel = {kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {}};
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername('menaghouse' + next); p.setRegistered(true);
  p.setLocation(new core.Location(3222, 3218, 0)); p.needsPlacement = false;
  const c = new ClientConnection(channel); c.player = p;
  t.after(() => {
    House.releaseHouse(p, true);
    PM.emitPlayerLogout({player: p, username: p.getUsername()});
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return {p, c};
}

async function send(f, packet) {
  await f.c.dispatch([packet]);
  f.c.processTurnPackets();
  for (let i = 0; i < 15; i++) {
    core.TaskManager.processWalkTo(f.p.getIndex());
    f.p.getMovementQueue().process();
    core.TaskManager.process();
  }
}

async function storeOnHouse(t, objName) {
  const f = actor(t);
  MaxHouse.maxHouse({player: f.p});
  House.enterHouse(f.p, false);
  const h = House.houseFor(f.p);
  const e = h.furnitureEntries().find(entry => entry.room.roomKey === 'MENAGERIE_INDOORS' && /HOUSE$/.test(entry.furniture.buildableKey));
  const id = Data.BUILDABLE_BY_KEY.get(e.furniture.buildableKey).objectIds[0];
  const object = h.furnitureObjects.find(o => o.getId() === id && o.getLocation().equals(e.location));
  f.p.setLocation(e.location.clone().add(-1, 0)); f.p.needsPlacement = false;
  const itemId = core.CacheDefinitions.getObjId(objName);
  f.p.getInventory().add(new core.Item(itemId), true);
  await send(f, {type: 'item_on_object', objectId: id, x: e.location.getX(), y: e.location.getY(), itemId, slot: f.p.getInventory().getSlotForItemId(itemId), widgetId: 149 << 16});
  return {...f, h, itemId, object};
}

test('Lil\' Zik stored in the pet house roams as poh_verzik_pet, not the follower', async t => {
  const f = await storeOnHouse(t, 'verzikpet');
  assert.equal(f.p.getInventory().getAmount(f.itemId), 0);
  const roaming = f.h.getNpcs().filter(n => n.isRegistered());
  assert.equal(roaming.length, 1);
  const houseId = core.CacheDefinitions.getNpcId('poh_verzik_pet');
  const followerId = core.CacheDefinitions.getNpcId('verzik_pet');
  assert.equal(roaming[0].getId(), houseId);
  assert.notEqual(roaming[0].getId(), followerId);
  const def = core.CacheDefinitions.getNpc(houseId);
  assert.equal(def.isFollower, false);
  assert.ok(def.actions.includes('Talk-to'));
  assert.ok(def.actions.includes('Pick-up'));
  assert.equal(core.CacheDefinitions.getNpc(followerId).isFollower, true);
  assert.equal(roaming[0].getMovementCoordinator().getRadius(), 6);
  const room = f.h.getRoom(f.h.getRoomPositionAt(roaming[0].getLocation()));
  assert.ok(room && (room.roomKey === 'MENAGERIE_INDOORS' || room.roomKey === 'MENAGERIE_OUTDOORS'), 'the pet starts in a menagerie room');
});

test('every unique menagerie pet definition names a non-follower house NPC', () => {
  const request = {pets: []};
  PM.emitCustomEvent('pets:definitions', request);
  const missing = [];
  for (const [, itemId] of core.CacheDefinitions.getEnumValues(985)) {
    const pet = request.pets.find(row => row.itemId === itemId || row.familyItemId === itemId);
    if (!pet) continue;
    const npcId = pet.houseNpcId ?? pet.petId;
    const def = core.CacheDefinitions.getNpc(npcId);
    if (!def || def.isFollower) missing.push({itemId, npcId, follower: def?.isFollower, name: def?.name});
  }
  assert.deepEqual(missing, []);
});
