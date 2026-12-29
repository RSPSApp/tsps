// Run after `yarn build`: node --test tests/blood-moon-sangvesti-doors.test.cjs
//
// The Blood Moon Rises: the Sangvesti open-only doors swing from the real Doors plugin and cache definitions.
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { Location } = require('../dist/game/model/Location');
const { GameObject } = require('../dist/game/entity/impl/object/GameObject');
const { MapObjects } = require('../dist/game/entity/impl/object/MapObjects');
const { Sounds } = require('../dist/game/Sounds');
const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
const { ObjectManager } = require('../dist/game/entity/impl/object/ObjectManager');
const { RegionManager } = require('../dist/game/collision/RegionManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');

let cacheReady;
before(() => (cacheReady ??= CachePipeline.initialize(process.cwd())));

const tileKey = (id, x, y, z) => `${id}@${x},${y},${z}`;

function buildHarness(cacheObjects) {
  const world = new Map();
  const ops = [];
  const sounds = [];
  const originalGet = MapObjects.get;
  const originalSound = Sounds.sendSound;
  const originalGetObject = CacheDefinitions.getObject;
  const originalGetCounts = CacheDefinitions.getCounts;
  MapObjects.get = (id, location) => world.get(tileKey(id, location.getX(), location.getY(), location.getZ())) ?? null;
  Sounds.sendSound = (...args) => sounds.push(args);
  CacheDefinitions.getObject = (id) => cacheObjects.get(id) ?? { name: 'Gate' };
  CacheDefinitions.getCounts = () => ({ npcs: 0, items: 0, objects: 62522 });

  const handlers = new Map();
  const routes = [];
  const startup = [];
  const customHandlers = new Map();
  let regionLoaded;
  const objectManager = {
    register: (o) => ops.push(['register', o.getId(), o.getLocation().getX(), o.getLocation().getY(), o.getFace()]),
    deregister: (o) => ops.push(['deregister', o.getId(), o.getLocation().getX(), o.getLocation().getY(), o.getFace()]),
  };
  const taskManager = { submit: () => {}, cancelTasks: () => {} };
  const api = {
    core: {
      CacheDefinitions, GameObject, Location, MapObjects, RegionManager, Sounds,
      ObjectIdentifiers: require('../dist/util/ObjectIdentifiers').ObjectIdentifiers,
      ObjectDefinition: { forPlayer: (id) => ({ id, getInteractions: () => cacheObjects.get(id)?.actions ?? [] }) },
      Sound: require('../dist/game/Sound').Sound,
      Task: require('../dist/game/task/Task').Task,
      ForceMovement: require('../dist/game/model/ForceMovement').ForceMovement,
      ForceMovementTask: require('../dist/game/task/impl/ForceMovementTask').ForceMovementTask,
      ObjectManager: objectManager,
      TaskManager: taskManager,
    },
    getObjectManager: () => objectManager,
    getTaskManager: () => taskManager,
    emitCustomEvent: (name, event) => customHandlers.get(name)?.(event),
    onCustomEvent: (name, handler) => customHandlers.set(name, handler),
    onObjectInteraction: (name, actions) => handlers.set(name, actions),
    onRegionLoaded: (handler) => { regionLoaded = handler; },
    onObjectRoute: (handler) => routes.push(handler),
    onServerStartup: (handler) => startup.push(handler),
    onPlayerProcess: () => {},
    persistAttribute() {}, onPlayerLogout() {}, onPlayerDeath() {}, onPlayerLogin() {},
  };
  delete require.cache[require.resolve('../plugins/objects/Doors.plugin')];
  require('../plugins/objects/Doors.plugin').register(api);
  for (const handler of startup) handler();

  const click = (id, x, y, face, action, name) => {
    const object = new GameObject(id, new Location(x, y, 0), 0, face, null);
    const player = {
      getUsername: () => 'tester', isPlayerBot: () => false, getPrivateArea: () => null,
      getLocation: () => object.getLocation(), getAttribute: () => 0, setAttribute: () => {},
      isNeedsPlacement: () => false, isAllowRegionChangePacket: () => false,
      getPacketSender: () => ({}),
      getMovementQueue: () => ({ reset: () => {}, canWalkTo: () => true, addSteps: () => {} }),
      moveTo: () => {}, getCombat: () => ({ reset: () => {} }), getForceMovement: () => null,
      getSkillAnimation: () => null, setSkillAnimation: () => {}, getUpdateFlag: () => ({ flag: () => {} }),
      setForceMovement: () => {},
    };
    ops.length = 0;
    handlers.get(name)[action]({ player, object, objectId: id, clickType: 1, location: { x, y, z: 0 } });
    return ops.splice(0);
  };

  const restore = () => {
    MapObjects.get = originalGet;
    Sounds.sendSound = originalSound;
    CacheDefinitions.getObject = originalGetObject;
    CacheDefinitions.getCounts = originalGetCounts;
  };
  return { click, restore };
}

test('the Blood Hunt Sangvesti open-only doors swing from their real cache definitions', () => {
  const h = buildHarness(new Map([
    [61844, { name: 'Door', actions: ['Open'], models: [[60964]] }],
    [61845, { name: 'Door', actions: ['Open'], models: [[60956]] }],
    [61846, { name: 'Door', actions: ['Open'], models: [[60957]] }],
    [61847, { name: 'Door', actions: ['Open'], models: [[60957]] }],
    [61854, { name: 'Gate', actions: ['Open'], models: [[60806]] }],
  ]));
  try {
    assert.deepEqual(h.click(61844, 2587, 7857, 3, 'Open', 'Door'), [
      ['deregister', 61844, 2587, 7857, 3],
      ['register', 61844, 2587, 7856, 0],
    ], 'the fancy-house 3 front door opens into house 3 after the crank releases it');
    assert.deepEqual(h.click(61845, 2585, 7860, 0, 'Open', 'Door'), [
      ['deregister', 61845, 2585, 7860, 0],
      ['register', 61845, 2584, 7860, 1],
    ], 'the fancy-house 3 back door opens too');
    assert.deepEqual(h.click(61847, 2581, 7842, 3, 'Open', 'Door'), [
      ['deregister', 61847, 2581, 7842, 3],
      ['register', 61847, 2581, 7841, 0],
    ], 'the chapel back door opens after the chest puzzle');
    assert.deepEqual(h.click(61854, 2580, 7832, 3, 'Open', 'Gate'), [
      ['deregister', 61854, 2580, 7832, 3],
      ['register', 61854, 2580, 7831, 0],
    ], 'the inner bank gate opens after the bank crank');
  } finally {
    h.restore();
  }
});
