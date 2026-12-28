// From server/ after `yarn build`: node --test tests/spirits-elid-lake-door.test.cjs
// Who may pass the Water Ravine Dungeon's doors, asked of the quest's own door:toggle handler with a stubbed player on
// every tile that matters (RSPSApp/tsps#6305, #9713). The doors themselves, walked through with real packets, are in
// spirits-elid-capture.test.cjs. The collision map and the cave exit are the cache's.
const assert = require('node:assert/strict');
const path = require('node:path');
const { test, before } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Location } = require('../dist/game/model/Location');
const { RegionManager } = require('../dist/game/collision/RegionManager');
const { MapObjects } = require('../dist/game/entity/impl/object/MapObjects');
const runtime = require('../plugins/quests/QuestRuntime');

const LAKE_DOOR = 10423; // 10425 is the mirror leaf
const CAVE_EXIT = 10417;
const BITS_ATTRIBUTE = 'quest.spirits_of_the_elid.bits';
const ALL_GOLEMS_AND_CHANNELS = 0b1111111;
const STAGE_CHANNELS = 30;
const DUNGEON_ENTRY = [3349, 9536, 0];
const CACHE_CAVE_EXIT = [3347, 9533, 0];
const GOLEM_SIDE = [3354, 9557, 0];
const LAKE_SIDE = [3354, 9559, 0];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  RegionManager.init();
  RegionManager.loadMapFiles(3354, 9558, true);
  RegionManager.loadMapFiles(3347, 9533, true);
});

function walkable(x, y, z = 0) {
  return (RegionManager.getClipping(x, y, z, null) & RegionManager.BLOCKED_MASK) === 0;
}

/** Chebyshev distance from a tile to a loc's footprint (0 on it). */
function distanceToFootprint(tile, object) {
  const at = object.getLocation();
  const definition = object.getDefinition();
  const width = Math.max(1, definition?.getSizeX?.() ?? 1);
  const length = Math.max(1, definition?.getSizeY?.() ?? 1);
  const dx = Math.max(at.getX() - tile[0], 0, tile[0] - (at.getX() + width - 1));
  const dy = Math.max(at.getY() - tile[1], 0, tile[1] - (at.getY() + length - 1));
  return Math.max(dx, dy);
}

/** A cave exit whose 3x3 footprint covers `tile`, wherever its origin is. */
function caveExitCovering(tile) {
  for (const objects of MapObjects.mapObjects.values()) {
    for (const object of objects) {
      if (object.getId() === CAVE_EXIT && distanceToFootprint(tile, object) === 0) return object;
    }
  }
  return null;
}

function setup(username = 'elid-lake-door-test') {
  const hooks = { custom: new Map(), login: [], objectRoute: [], objectInteraction: [] };
  const core = PluginManager.getCoreApi();
  const api = new Proxy({
    core,
    persistAttribute() {},
    getWorld: () => ({ getNpcs: () => [] }),
    getItemOnGroundManager: () => ({ getGroundItem: () => null, registerLocation() {} }),
    onPlayerLogin(fn) { hooks.login.push(fn); },
    onCustomEvent(name, fn) { const list = hooks.custom.get(name) ?? []; list.push(fn); hooks.custom.set(name, list); },
    emitCustomEvent(name, event) { for (const fn of hooks.custom.get(name) ?? []) fn(event); },
    onObjectRoute(fn) { hooks.objectRoute.push(fn); },
    onObjectInteraction(nameOrFn, handlers) {
      if (typeof nameOrFn === 'function') hooks.objectInteraction.push(nameOrFn);
    },
  }, { get(target, key) { return target[key] ?? (() => {}); } });
  require('../plugins/quests/quests/SpiritsOfTheElid.Quest')(api);
  const quest = runtime.getRegisteredQuests().at(-1);

  const attrs = new Map([[BITS_ATTRIBUTE, ALL_GOLEMS_AND_CHANNELS]]);
  const messages = [];
  let location = new Location(...GOLEM_SIDE);
  const sender = new Proxy({}, { get: () => () => sender });
  const player = {
    getUsername: () => username,
    getAttribute: (key) => attrs.get(key),
    setAttribute: (key, value) => attrs.set(key, value),
    getIndex: () => 9,
    isPlayer: () => true,
    isRegistered: () => true,
    getHitpoints: () => 10,
    getSize: () => 1,
    getPacketSender: () => sender,
    getInventory: () => ({
      getAmount: () => 0,
      contains: () => false,
      getItems: () => [],
      deleteNumber() {},
      adds() {},
      isFull: () => false,
      getFreeSlots: () => 28,
    }),
    getEquipment: () => ({ getItems: () => [], get: () => null }),
    getSkillManager: () => ({
      getCurrentLevel: () => 99, getMaxLevel: () => 99,
      addExperiences() {}, stopSkillable() {},
    }),
    getLocation: () => location,
    setPositionToFace() {},
    performAnimation() {},
    moveTo(to) { location = to; },
    getPrivateArea: () => null,
    getDialogueManager: () => ({ isActive: () => false, reset() {}, startDialogues() {} }),
    getMovementQueue: () => ({ reset() { return this; } }),
    sendMessage: (message) => messages.push(message),
  };
  quest.setStage(player, STAGE_CHANNELS);

  const setLocation = (x, y, z = 0) => { location = new Location(x, y, z); };
  const at = () => [location.getX(), location.getY(), location.getZ()];

  /** Whether the quest lets the Doors plugin open the door for a player standing on `from`; it never moves them itself. */
  function mayPass(objectId, from) {
    setLocation(...from);
    const toggle = { player, objectId, handled: false };
    for (const fn of hooks.custom.get('door:toggle') ?? []) fn(toggle);
    assert.deepEqual(at(), from, 'the quest does not move the player');
    return !toggle.handled;
  }

  function clickCaveExit() {
    const event = {
      player, objectId: CAVE_EXIT, clickType: 1,
      definition: { getActions: () => ['Leave'] },
      location: player.getLocation(),
    };
    for (const fn of hooks.objectInteraction) fn(event);
    assert.equal(event.handled, true, 'the cache cave exit keeps its Leave action');
    return at();
  }

  return { hooks, quest, player, messages, setLocation, at, mayPass, clickCaveExit };
}

test("the genie's door: going in is the Desert Diary's visit, coming out is not (3bcd4d93 t1669, t1762)", () => {
  const GENIE_DOOR = 10431;
  const h = setup();
  const visits = [];
  h.hooks.custom.set('diary:task', [({ diary, task }) => visits.push(`${diary}:${task}`)]);
  assert.equal(h.mayPass(GENIE_DOOR, [3371, 9312, 0]), true);
  assert.deepEqual(visits, ['desert:visit-the-genie']);
  assert.equal(h.mayPass(GENIE_DOOR, [3371, 9313, 0]), true);
  assert.deepEqual(visits, ['desert:visit-the-genie']);
});

test('the cache cave exit stays beside the rope landing and still leaves the cave', () => {
  const h = setup();
  const exit = MapObjects.get(CAVE_EXIT, new Location(...CACHE_CAVE_EXIT), null);
  assert.ok(exit, 'the cache map still places the entrance cave exit at 3347,9533');
  assert.ok(distanceToFootprint(DUNGEON_ENTRY, exit) <= 1, 'the exit is clickable from the rope landing');
  h.setLocation(...DUNGEON_ENTRY);
  assert.deepEqual(h.clickCaveExit(), [3371, 3129, 0], 'Leave returns to the waterfall bank');
});

test('the lake doors open both ways onto standable floor with no cave exit on it (#6305)', () => {
  const h = setup();
  for (const from of [GOLEM_SIDE, LAKE_SIDE]) {
    assert.equal(h.mayPass(LAKE_DOOR, from), true);
    assert.ok(walkable(...from));
    assert.equal(caveExitCovering(from), null);
  }
});

test('control: the doors stay locked until all three channels are clear', () => {
  const h = setup('elid-lake-door-locked');
  h.player.setAttribute(BITS_ATTRIBUTE, 0);
  h.quest.setStage(h.player, 27);
  assert.equal(h.mayPass(LAKE_DOOR, GOLEM_SIDE), false);
  assert.equal(h.messages.at(-1), 'The door is locked.');
  h.quest.setStage(h.player, STAGE_CHANNELS);
  assert.equal(h.mayPass(LAKE_DOOR, LAKE_SIDE), true, 'an old save past the channels is not shut in');
});

/** Every tile on foot from `start`, doors closed. */
function reachable(start) {
  const seen = new Map([[start.slice(0, 2).join(), start]]);
  for (const [x, y] of seen.values()) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const key = [x + dx, y + dy].join();
      if (!seen.has(key) && RegionManager.canMove(x, y, x + dx, y + dy, 0, 1, 1, null)) seen.set(key, [x + dx, y + dy, 0]);
    }
  }
  return [...seen.values()];
}

test('the ancestral doors keep the entrance room out, their own tiles included, and let those beyond them back (#9713)', () => {
  const entrance = reachable(DUNGEON_ENTRY);
  assert.ok(entrance.some(([x, y]) => x === 3353 && y === 9544), "the door's own tile is on the entrance side");
  assert.ok(entrance.some(([x, y]) => x === 3354 && y === 9544), "so is the mirror door's");
  assert.equal(entrance.some(([, y]) => y >= 9545), false, 'the doors close the room to the north');
  for (const door of [10427, 10429]) {
    const h = setup(`elid-ancestral-door-${door}`);
    for (const from of entrance) assert.equal(h.mayPass(door, from), false, `${from} is locked out`);
    assert.ok(h.messages.length === entrance.length && h.messages.every((message) => message === 'The door appears to be locked.'));
    for (const from of [[3353, 9545, 0], [3354, 9545, 0]]) assert.equal(h.mayPass(door, from), true, `${from} is let out`);
  }
});
