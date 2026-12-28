// Live opens the nexus Teleport Menu, nexus Configuration and jewellery box Teleport Menu with
// toplevel_mainmodal_open (2524, -1, -1) before the modal (rsprox.net 2890, 2966, 4248, 4260).
// The bank opens with 917 [-1, -2]; without this reset the next menu keeps the bank's size.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
const root = path.resolve(__dirname, '..');
process.env.DISABLE_PLAYER_BOTS = '1';
require(root + '/dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require(root + '/dist/game/cache/CachePipeline');
const { PluginManager: PM } = require(root + '/dist/plugins/PluginManager');
const { Player } = require(root + '/dist/game/entity/impl/player/Player');
const { PlayerSession } = require(root + '/dist/net/PlayerSession');
const { ClientConnection } = require(root + '/dist/net/NetworkBuilder');

const MAIN_MODAL_OPEN = 2524;
let core, House, MaxHouse, Data, next = 1760;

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
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername('pohmodal' + next);
  p.setRegistered(true);
  p.setLocation(new core.Location(3222, 3218, 0));
  p.needsPlacement = false;
  const c = new ClientConnection(channel);
  c.player = p;
  const sender = p.getPacketSender(), log = [];
  const scripts = sender.sendInterfaceScript.bind(sender), open = sender.sendInterface.bind(sender);
  t.mock.method(sender, 'sendInterfaceScript', (id, args, ...rest) => { log.push(['script', id, args]); return scripts(id, args, ...rest); });
  t.mock.method(sender, 'sendInterface', id => { log.push(['open', id]); return open(id); });
  t.after(() => {
    House.releaseHouse(p, true);
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return { p, c, log };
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

function inHouse(t) {
  const f = actor(t);
  MaxHouse.maxHouse({ player: f.p });
  const h = House.houseFor(f.p);
  assert.ok(h);
  return { ...f, h };
}

function piece(f, key) {
  const entry = f.h.furnitureEntries().find(e => e.furniture.buildableKey === key);
  assert.ok(entry, key);
  const id = Data.BUILDABLE_BY_KEY.get(key).objectIds[0];
  const object = f.h.furnitureObjects.find(o => o.getId() === id && o.getLocation().equals(entry.location));
  assert.ok(object, key);
  f.p.setLocation(entry.location.clone().add(-1, 0));
  f.p.needsPlacement = false;
  return object;
}

function openedWithReset(log, interfaceId) {
  const at = log.findIndex(([kind, id]) => kind === 'open' && id === interfaceId);
  assert.notEqual(at, -1, `interface ${interfaceId} opened`);
  assert.deepEqual(log[at - 1], ['script', MAIN_MODAL_OPEN, [-1, -1]]);
}

test('the nexus Teleport Menu resets the main modal before telenexus_teleport', async t => {
  const f = inHouse(t);
  const object = piece(f, 'CRYSTALLINE_PORTAL_NEXUS');
  f.log.length = 0;
  await send(f, { type: 'object_option', id: object.getId(), x: object.getLocation().getX(), y: object.getLocation().getY(), action: 'Teleport Menu' });
  assert.equal(f.p.getInterfaceId(), 17);
  openedWithReset(f.log, 17);
});

test('nexus Configuration resets the main modal before telenexus', async t => {
  const f = inHouse(t);
  const object = piece(f, 'CRYSTALLINE_PORTAL_NEXUS');
  f.log.length = 0;
  await send(f, { type: 'object_option', id: object.getId(), x: object.getLocation().getX(), y: object.getLocation().getY(), action: 'Configuration' });
  assert.equal(f.p.getInterfaceId(), 19);
  openedWithReset(f.log, 19);
});

test('the jewellery box Teleport Menu resets the main modal before poh_jewellery_box', async t => {
  const f = inHouse(t);
  const object = piece(f, 'ORNATE_JEWELLERY_BOX');
  f.log.length = 0;
  await send(f, { type: 'object_option', id: object.getId(), x: object.getLocation().getX(), y: object.getLocation().getY(), action: 'Teleport Menu' });
  assert.equal(f.p.getInterfaceId(), 590);
  openedWithReset(f.log, 590);
});
