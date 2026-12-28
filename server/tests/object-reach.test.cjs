// Run after `yarn build`: node --test tests/object-reach.test.cjs
// Reference: OpenRune ReachStrategy, ProtectedAccess.arriveDelay and LadderScript.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { RsmodRouteFinding } = require('../dist/game/model/movement/path/RsmodRouteFinding');
const { PathFinder } = require('../dist/game/model/movement/path/PathFinder');
const { MovementQueue } = require('../dist/game/model/movement/MovementQueue');
const { ObjectDefinition } = require('../dist/game/definition/ObjectDefinition');
const { GameObject } = require('../dist/game/entity/impl/object/GameObject');
const { Location } = require('../dist/game/model/Location');
const { TaskManager } = require('../dist/game/task/TaskManager');
const { World } = require('../dist/game/World');
const { SceneView } = require('../dist/game/SceneView');
const { ItemOnGroundManager } = require('../dist/game/entity/impl/grounditem/ItemOnGroundManager');
const { MapObjects } = require('../dist/game/entity/impl/object/MapObjects');
const { Item } = require('../dist/game/model/Item');
const { UseItemPacketListener } = require('../dist/net/packet/impl/UseItemPacketListener');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Sounds } = require('../dist/game/Sounds');
const { TimerKey } = require('../dist/util/timers/TimerKey');

const { ItemOnGround, State } = require('../dist/game/entity/impl/grounditem/ItemOnGround');
const target = { level: 0, destX: 100, destY: 100, srcSize: 1, privateArea: null };

let cacheReady;
function ensureCache() {
  if (!cacheReady) {
    const path = require('node:path');
    const { CachePipeline } = require('../dist/game/cache/CachePipeline');
    cacheReady = CachePipeline.initialize(path.resolve(__dirname, '..'));
  }
  return cacheReady;
}

test('wall-door crossings align both coordinates for every face and angled approach', () => {
  const { crossingFor } = require('../plugins/objects/WallDoor.Doors');
  for (let face = 0; face < 4; face++) {
    const door = new GameObject(30112, new Location(100, 100, 0), 0, face, null);
    const [dx, dy] = [[-1,0],[0,1],[1,0],[0,-1]][face];
    const tile = {x:100,y:100,z:0},neighbour={x:100+dx,y:100+dy,z:0};
    for (const side of [-1,1]) for (const offset of [-5,-1,0,1,5]) {
      const source = {x:100+dx*side*4+dy*offset,y:100+dy*side*4+dx*offset,z:0};
      const crossing = crossingFor(door, source);
      assert.deepEqual(crossing.approach, side>0?neighbour:tile);
      assert.deepEqual(crossing.destination, side>0?tile:neighbour);
      assert.equal(Math.abs(crossing.approach.x-crossing.destination.x)+Math.abs(crossing.approach.y-crossing.destination.y),1);
    }
    assert.deepEqual(crossingFor(door,tile),{approach:tile,destination:neighbour});
  }
  assert.equal(crossingFor(new GameObject(30112,new Location(100,100,0),2,0,null),target),null,'corner walls need their own route');
});

test('object reach respects cardinal sides, walls, rotated footprints and access masks', () => {
  let wall = 0;
  const route = new RsmodRouteFinding(() => wall);
  const reached = (x, y, options = {}) => route.reachedAbsolute({ ...target, locShape: 10, srcX: x, srcY: y, ...options });
  assert.equal(reached(99, 99), false, 'diagonals cannot operate a loc');
  assert.equal(reached(98, 100), false);
  for (const [x, y, flag] of [[99, 100, 8], [101, 100, 128], [100, 99, 2], [100, 101, 32]]) {
    wall = 0;
    assert.equal(reached(x, y), true);
    wall = flag;
    assert.equal(reached(x, y), false, 'a wall blocks the shared edge');
  }
  wall = 0;
  // Cache ladder 132 has clipMask=27: only the south side is accessible at angle 0.
  for (let angle = 0; angle < 4; angle++) {
    const sides = [[100, 99], [99, 100], [100, 101], [101, 100]];
    for (let side = 0; side < sides.length; side++) {
      assert.equal(reached(...sides[side], { locAngle: angle, blockAccessFlags: 27 }), side === angle);
    }
  }
  assert.equal(reached(101, 102, { destWidth: 2, destLength: 3 }), true, 'inside the footprint');
  assert.equal(reached(103, 101, { destWidth: 2, destLength: 3, locAngle: 1 }), true);
  assert.equal(reached(103, 102, { destWidth: 2, destLength: 3, locAngle: 1 }), false);
  assert.equal(reached(100, 100, { locShape: -2 }), false, 'entity reach excludes overlap');
});

test('large actors can reach walls and decorations inside their footprint', () => {
  const route = new RsmodRouteFinding(() => 0x2401ff);
  for (let shape = 0; shape <= 9; shape++) {
    for (let angle = 0; angle < 4; angle++) {
      assert.equal(route.reachedAbsolute({ ...target, srcX: 99, srcY: 99, srcSize: 2, locShape: shape, locAngle: angle }), true);
    }
  }
});

test('wall approach masks reject door flanks in both reach checks and route searches', () => {
  const route = new RsmodRouteFinding(() => 0);
  for (let face = 0; face < 4; face++) {
    const [dx, dy] = [[-1, 0], [0, 1], [1, 0], [0, -1]][face];
    const door = { ...target, locShape: 0, locAngle: face, blockAccessFlags: 0x5 };
    const valid = [[100, 100], [100 + dx, 100 + dy]];
    for (let x = 98; x <= 102; x++) for (let y = 98; y <= 102; y++) {
      const options = { ...door, srcX: x, srcY: y };
      assert.equal(route.reachedAbsolute(options), valid.some(([vx, vy]) => x === vx && y === vy));
      const path = route.findRoute(options);
      assert.equal(path.alternative, false);
      assert.ok(valid.some(([vx, vy]) => path.endX === vx && path.endY === vy), `face ${face}: ${x},${y}`);
    }
    // An unmarked wall ladder keeps the ordinary wall reach strategy.
    assert.equal(route.reachedAbsolute({ ...door, srcX: 100 + dy, srcY: 100 + dx, blockAccessFlags: 0 }), true);
    for (const [x, y] of [[98, 98], [98, 100], [100, 98], [101, 101]]) {
      const options = { ...door, srcX: x, srcY: y, srcSize: 2 };
      assert.equal(route.reachedAbsolute(options), valid.some(([vx, vy]) =>
        vx >= x && vx < x + 2 && vy >= y && vy < y + 2));
    }
  }

  const blocked = new RsmodRouteFinding((x, y) => x === 100 && y === 100 ? 0x100 : 0);
  const otherSide = blocked.findRoute({ ...target, locShape: 0, locAngle: 2, blockAccessFlags: 0x5,
    srcX: 100, srcY: 99 });
  assert.deepEqual([otherSide.endX, otherSide.endY], [101, 100], 'use the other reachable face when one tile is blocked');
  const sealed = new RsmodRouteFinding((x, y) => y === 100 && (x === 100 || x === 101) ? 0x100 : 0);
  const near = sealed.findRoute({ ...target, locShape: 0, locAngle: 2, blockAccessFlags: 0x5,
    srcX: 100, srcY: 99 });
  assert.equal(near.alternative, true);
  assert.equal(sealed.reachedAbsolute({ ...target, locShape: 0, locAngle: 2, blockAccessFlags: 0x5,
    srcX: near.endX, srcY: near.endY }), false, 'move-near cannot make a blocked doorway operable');
});


test('straight wall decorations 4/5 are operated from their own tile, as live', async () => {
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  await ensureCache();
  ObjectDefinition.init();
  RegionManager.init();
  RegionManager.loadMapFiles(1632, 4833, true);
  assert.equal(RegionManager.getClipping(1631, 4833, 0, null), 0, 'library side is open');
  assert.equal(RegionManager.getClipping(1632, 4833, 0, null) & 0x100, 0, 'the painting tile is walkable');
  assert.equal(RegionManager.getClipping(1633, 4833, 0, null) & 0x80, 0x80, 'corridor side has the wall');

  const player = { getPacketSender: () => ({ getVarbit: id => id === 3468 ? 40 : 0, getVarp: () => 0 }) };
  const painting = ObjectDefinition.forPlayer(29650, player);
  assert.equal(painting?.id, 30125, 'cache 29650 resolves to the visible Painting 30125');
  assert.equal(painting?.getBlockingMask(), 0);

  const stand = (x, y, size = 1) => ({
    getLocation: () => new Location(x, y, 0),
    getSize: () => size,
    getPrivateArea: () => null, getTeleportSerial: () => 0, getWalkClipArea: () => null,
  });
  // 29650 is shape 4, face 2 at 1632,4833: reached on its own tile only, never from the
  // library tile beside it or through the wall from the corridor.
  for (const shape of [4, 5]) {
    assert.equal(PathFinder.reachedObject(stand(1632, 4833), 1632, 4833, 1, 1, 2, shape, 0), true,
      `shape ${shape} own tile`);
    assert.equal(PathFinder.reachedObject(stand(1631, 4833), 1632, 4833, 1, 1, 2, shape, 0), false,
      `shape ${shape} library tile beside it`);
    assert.equal(PathFinder.reachedObject(stand(1633, 4833), 1632, 4833, 1, 1, 2, shape, 0), false,
      `shape ${shape} corridor side stays blocked`);
    // A size-2 footprint covering the tile reaches it; one beside it does not.
    assert.equal(PathFinder.reachedObject(stand(1631, 4833, 2), 1632, 4833, 1, 1, 2, shape, 0), true,
      `shape ${shape} size-2 footprint over the tile`);
    assert.equal(PathFinder.reachedObject(stand(1630, 4833, 2), 1632, 4833, 1, 1, 2, shape, 0), false,
      `shape ${shape} size-2 footprint beside it`);
  }
  // Diagonal wall-deco forms and the other shape families keep their existing rules.
  assert.equal(PathFinder.reachedObject(stand(1633, 4833), 1632, 4833, 1, 1, 2, 6, 0), false);
  assert.equal(PathFinder.reachedObject(stand(1632, 4832), 1632, 4833, 1, 1, 2, 7, 0), true);
  assert.equal(PathFinder.reachedObject(stand(1631, 4833), 1632, 4833, 1, 1, 2, 8, 0), true);
  assert.equal(PathFinder.reachedObject(stand(1631, 4833), 1632, 4833, 1, 1, 2, 10, 0), true);

  // The route walks onto the tile: the painting from the library, and the Wilderness levers
  // from where live players clicked them, ending on the lever's tile as in
  // rsprox_transcripts/224/01444.txt (Edgeville 3090,3475 from 3093,3479; Keep 3153,3923 from
  // 3158,3943) and 233/00454.txt (bank 3090,3956 from 3092,3957; cellar 2539,4712 from 2536,4712).
  const route = new RsmodRouteFinding((x, y, z) => RegionManager.getClipping(x, y, z, null));
  for (const [from, to, shape, angle] of [
    [[1630, 4833], [1632, 4833], 4, 2],
    [[3093, 3479], [3090, 3475], 4, 0],
    [[3158, 3943], [3153, 3923], 5, 0],
    [[3092, 3957], [3090, 3956], 4, 0],
    [[2536, 4712], [2539, 4712], 4, 3],
    [[2562, 3311], [2561, 3311], 4, 0], // Ardougne, no recording: from the Keep lever's landing tile
  ]) {
    RegionManager.loadMapFiles(to[0], to[1], true);
    const path = route.findRoute({ level: 0, srcX: from[0], srcY: from[1], destX: to[0], destY: to[1],
      srcSize: 1, locShape: shape, locAngle: angle, blockAccessFlags: 0, privateArea: null });
    assert.equal(path.alternative, false, `${to}: a real route`);
    assert.deepEqual([path.endX, path.endY], to, `${from} -> ${to} ends on the lever's own tile`);
  }
});

test('clipped type-10 crate 16560 uses its real wall sides without unmasked through-wall reach', async () => {
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  await ensureCache();
  ObjectDefinition.init();
  RegionManager.init();
  RegionManager.loadMapFiles(2951, 3508, true);
  const crate = MapObjects.get(16560, new Location(2951, 3508, 0), null);
  assert.ok(crate, 'real west goblin crate exists');
  const def = ObjectDefinition.forId(16560);
  assert.deepEqual([crate.getType(), def.getSizeX(), def.getSizeY(), def.getBlockingMask()], [10, 1, 1, 0]);

  const stand = (x, y) => ({
    getLocation: () => new Location(x, y, 0),
    getSize: () => 1,
    getPrivateArea: () => null, getTeleportSerial: () => 0, getWalkClipArea: () => null,
  });
  // Real clipping: west/south are the wall/corridor sides; east/north satisfy the
  // type-10 rectangle reach. The failed native tile 2950,3508 is correctly false.
  assert.equal(PathFinder.reachedObject(stand(2950, 3508), 2951, 3508, 1, 1, 2, 10, 0), false,
    'west wall side is not a type-10 reach side');
  assert.equal(PathFinder.reachedObject(stand(2951, 3509), 2951, 3508, 1, 1, 2, 10, 0), false,
    'south wall side is not a type-10 reach side');
  assert.equal(PathFinder.reachedObject(stand(2952, 3508), 2951, 3508, 1, 1, 2, 10, 0), true,
    'east side is a legitimate type-10 reach side');
  assert.equal(PathFinder.reachedObject(stand(2951, 3507), 2951, 3508, 1, 1, 2, 10, 0), true,
    'north side is a legitimate type-10 reach side');

  const player = {
    isPlayer: () => true, isNpc: () => false, getAsPlayer() { return this; }, getAttribute: () => undefined,
    getIndex: () => 1, getUsername: () => 'crate-reach', getSize: () => 1,
    getLocation: () => new Location(2950, 3508, 0),
    getPrivateArea: () => null, getTeleportSerial: () => 0, getWalkClipArea: () => null,
    getPacketSender: () => ({ getVarbit: () => 0, getVarp: () => 0 }),
  };
  const queue = new MovementQueue(player);
  const spec = queue.buildObjectRouteSpec(crate);
  assert.deepEqual([spec.reachShape, spec.reachWidth, spec.reachLength, spec.reachAngle, spec.reachBlockAccessFlags],
    [10, 1, 1, 2, 0], 'type-10 spec matches the direct reach inputs');
  assert.equal(PathFinder.reachedObject(player, 2951, 3508, spec.reachWidth, spec.reachLength,
    spec.reachAngle, spec.reachShape, spec.reachBlockAccessFlags), false,
    'the spec does not silently accept the wall side');
  assert.equal(queue.isMountedDecorationReachable(crate, 0, 2), false,
    'mask 0 declares no mounted front, so the heuristic cannot grant through-wall reach');
  const east = { ...player, getLocation: () => new Location(2952, 3508, 0) };
  assert.equal(PathFinder.reachedObject(east, 2951, 3508, spec.reachWidth, spec.reachLength,
    spec.reachAngle, spec.reachShape, spec.reachBlockAccessFlags), true,
    'the same spec accepts the legitimate east side');

  // The legitimate east tile is already adjacent, so the real walkToObject route
  // fires the Search action without moving; the west tile never gets this far.
  const noop = () => {};
  let eastLocation = new Location(2952, 3508, 0);
  const eastPlayer = {
    ...east,
    isPlayerBot: () => false, getIndex: () => 4242, getRights: () => -1,
    getLocation: () => eastLocation,
    getInventory: () => ({ capacity: () => 28, getItems: () => [] }),
    getPacketSender: () => ({ getVarbit: () => 0, getVarp: () => 0, sendDestination: noop }),
    getFollowing: () => null, getTimers: () => ({ has: () => false }), getHitpoints: () => 10,
    getCombat: () => ({ setCastSpell: noop, reset: noop, isAnimationStalled: () => false }), getSkillManager: () => ({ stopSkillable: noop }),
    getDueling: () => ({ getButtonDelay: () => ({ finished: () => true }), inDuel: () => false }),
    getTrading: () => ({ getButtonDelay: () => ({ finished: () => true }) }),
    setPositionToFace: noop, setDirection: noop, setWalkingDirection: noop, setRunningDirection: noop,
    sendMessage: noop, isRunningReturn: () => false, setRunning: noop,
  };
  const eastQueue = new MovementQueue(eastPlayer);
  eastPlayer.getMovementQueue = () => eastQueue;
  eastQueue.getMobility = () => ({ canMove: () => true });
  eastQueue.checkDestination = () => true;
  eastQueue.walkToReset = noop;
  let searched = 0;
  eastQueue.walkToObject(crate, { execute: () => { searched++; } });
  for (let i = 0; i < 10 && searched === 0; i++) {
    World.processCycle++;
    TaskManager.process();
    eastQueue.beginCycle?.();
    if (eastQueue.hasPendingWork?.()) eastQueue.process();
    TaskManager.processWalkTo(eastPlayer.getIndex());
  }
  assert.equal(searched, 1, 'the legitimate east side operates the crate');
  TaskManager.cancelTasks(eastPlayer.getIndex());
});

test('stage 6 painting resolves to its MORPH child and west-adjacent canvas reach', async () => {
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  await ensureCache();
  ObjectDefinition.init();
  RegionManager.init();
  const regionId = RegionManager.regionIdForTile(1719, 9706);
  RegionManager.loadMapFiles(1719, 9706, true);
  assert.ok(RegionManager.getRegionid(regionId)?.isLoaded(), 'real map region loaded');
  assert.ok(MapObjects.get(56522, new Location(1719, 9706, 0), null), 'real raw painting exists');
  const player = { getPacketSender: () => ({ getVarbit: id => id === 16663 ? 6 : 0, getVarp: () => 0 }) };
  const painting = ObjectDefinition.forPlayer(56522, player);
  assert.equal(painting.id, 56523);
  assert.deepEqual([painting.getSizeX(), painting.getSizeY(), painting.getBlockingMask()], [1, 2, 23]);
  const stand = {
    getLocation: () => ({ getZ: () => 0, getX: () => 1718, getY: () => 9706 }),
    getSize: () => 1, getPrivateArea: () => null, getTeleportSerial: () => 0, getWalkClipArea: () => null,
  };
  assert.equal(RegionManager.getClipping(1718, 9706, 0, null), 8, 'drawing wall blocks the west edge');
  const atTile = MapObjects.mapObjects.get(MapObjects.getHash(1719, 9706, 0)) ?? [];
  assert.ok(atTile.some(o => o.getId() === 24720 && o.getType() === 0), 'painting is mounted on a wall');
  assert.equal(PathFinder.reachedObject(stand, 1719, 9706, painting.getSizeX(), painting.getSizeY(),
    0, 10, painting.getBlockingMask()), false, 'plain rectangle reach rejects the mounted-wall edge');
  const plain = ObjectDefinition.forPlayer(56523, player);
  assert.deepEqual([plain.getSizeX(), plain.getSizeY(), plain.getBlockingMask()],
    [painting.getSizeX(), painting.getSizeY(), painting.getBlockingMask()],
    'untransformed routing keeps the same footprint and mask');
});

test('stage 6 canvas dispatches on the painting through the real item-on-object route', async (t) => {
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  await ensureCache();
  ObjectDefinition.init();
  RegionManager.init();
  const regionId = RegionManager.regionIdForTile(1719, 9706);
  RegionManager.loadMapFiles(1719, 9706, true);
  assert.ok(RegionManager.getRegionid(regionId)?.isLoaded(), 'real map region loaded');
  const painting = MapObjects.get(56522, new Location(1719, 9706, 0), null);
  assert.ok(painting, 'real raw painting exists');

  const noop = () => {};
  let location = new Location(1718, 9706, 0);
  const player = {
    isPlayer: () => true, isNpc: () => false, isPlayerBot: () => false, getAsPlayer() { return this; }, getAttribute: () => undefined,
    getIndex: () => 999, getUsername: () => 'canvas-route', getSize: () => 1, getRights: () => -1,
    getLocation: () => location, getPrivateArea: () => null, getTeleportSerial: () => 0, getWalkClipArea: () => null,
    getPacketSender: () => ({ getVarbit: id => id === 16663 ? 6 : 0, getVarp: () => 0, sendDestination: noop }),
    getInventory: () => ({ capacity: () => 28, getItems: () => [new Item(30950, 1)] }),
    getPacketSender: () => ({ getVarbit: () => 0, getVarp: () => 0, sendDestination: noop }),
    getFollowing: () => null, getTimers: () => ({ has: () => false }), getHitpoints: () => 10, busy: () => false,
    getCombat: () => ({ setCastSpell: noop, reset: noop, isAnimationStalled: () => false }), getSkillManager: () => ({ stopSkillable: noop }),
    getDueling: () => ({ getButtonDelay: () => ({ finished: () => true }), inDuel: () => false }),
    getTrading: () => ({ getButtonDelay: () => ({ finished: () => true }) }),
    setPositionToFace: noop, setDirection: noop, setWalkingDirection: noop, setRunningDirection: noop,
    sendMessage: noop,
  };
  const queue = new MovementQueue(player);
  player.getMovementQueue = () => queue;
  queue.getMobility = () => ({ canMove: () => true });
  queue.checkDestination = () => true;
  queue.walkToReset = noop;
  const seen = [];
  t.mock.method(PluginManager, 'emitCanUseItem', () => true);
  t.mock.method(PluginManager, 'emitItemOnObject', event => { seen.push(event); event.handled = true; return true; });
  t.after(() => TaskManager.cancelTasks(player.getIndex()));

  UseItemPacketListener.itemOnObject(player, 149, 56522, 30950, 0, 1719, 9706);
  for (let i = 0; i < 10 && seen.length === 0; i++) {
    World.processCycle++;
    TaskManager.process();
    queue.beginCycle?.();
    if (queue.hasPendingWork?.()) queue.process();
    TaskManager.processWalkTo(player.getIndex());
  }
  assert.equal(seen.length, 1);
  assert.equal(seen[0].objectId, 56522);
  assert.equal(seen[0].itemId, 30950);
  assert.deepEqual([seen[0].location.x, seen[0].location.y], [1719, 9706]);

  assert.equal(queue.isMountedDecorationReachable(painting, 23, 0), true, 'west mounting-wall edge allowed');
  for (const [x, y] of [[1720, 9706], [1719, 9705], [1719, 9708]]) {
    location = new Location(x, y, 0);
    assert.equal(queue.isMountedDecorationReachable(painting, 23, 0), false,
      `mask23 blocks non-west approach ${x},${y}`);
  }
  location = new Location(1718, 9706, 0);
  assert.equal(queue.isMountedDecorationReachable(painting, 23, 1), false,
    'rotated mask23 still blocks the west edge');
  assert.equal(queue.isMountedDecorationReachable(painting, 0, 0), false,
    'ordinary default mask0 is not a single declared front');
  const wrongWall = new GameObject(56522, new Location(1711, 9711, 0), 10, 0, null);
  MapObjects.add(wrongWall);
  t.after(() => MapObjects.remove(wrongWall));
  location = new Location(1710, 9711, 0);
  assert.equal(queue.isMountedDecorationReachable(wrongWall, 23, 0), false,
    'wall orientation must match the declared front edge');
  location = new Location(1718, 9706, 1);
  assert.equal(queue.isMountedDecorationReachable(painting, 23, 0), false,
    'different floor has no mounted wall');
});

test('every walkToObject caller shares route masks and cannot operate a door from its flank', (t) => {
  const noop = () => {};
  let location = new Location(100, 99, 0);
  const player = {
    isPlayer: () => true, isNpc: () => false, isPlayerBot: () => true, getAsPlayer() { return this; }, getAttribute: () => undefined,
    getIndex: () => 1, getUsername: () => 'door-reach', getSize: () => 1,
    getLocation: () => location, getPrivateArea: () => null, getTeleportSerial: () => 0, getWalkClipArea: () => null, setPositionToFace: noop, setDirection: noop,
  };
  const queue = new MovementQueue(player);
  player.getMovementQueue = () => queue;
  queue.getMobility = () => ({ canMove: () => true });
  queue.checkDestination = () => true;
  queue.walkToReset = noop;
  const definition = { getName: () => 'Door' };
  t.mock.method(ObjectDefinition, 'forId', () => definition);
  const requests = [];
  let explicitDestination = null;
  t.mock.method(PluginManager, 'emitObjectRoute', (event) => {
    requests.push(event);
    event.blockAccessFlags = 0x5;
    event.destination = explicitDestination;
  });
  const previousRoute = PathFinder.rsmodRouteFinding;
  PathFinder.rsmodRouteFinding = new RsmodRouteFinding(() => 0);
  t.after(() => { PathFinder.rsmodRouteFinding = previousRoute; TaskManager.cancelTasks(1); });
  const door = new GameObject(1535, new Location(100, 100, 0), 0, 2, null);
  for (const clickType of [undefined, 0, 1, 2, 3, 4, 5]) {
    location = new Location(100, 99, 0);
    let operations = 0;
    queue.walkToObject(door, { execute: () => { operations++; } }, clickType);
    assert.ok(queue.points.length > 0, 'even an already adjacent caller must route to a door face');
    assert.equal(requests.at(-1).clickType, clickType ?? 0);
    assert.equal(requests.at(-1).definition, definition);
    // Losing the path beside the wall must repath, not fire the operation early.
    queue.reset();
    TaskManager.process();
    TaskManager.processWalkTo(1);
    assert.equal(operations, 0);
    assert.ok(queue.points.length > 0);
    location = new Location(100, 100, 0);
    queue.reset();
    TaskManager.process();
    TaskManager.processWalkTo(1);
    assert.equal(operations, 1);
  }
  assert.equal(requests.length, 7, 'one route hook per object interaction');

  explicitDestination = { x: 99, y: 98, z: 0 };
  let destination;
  queue.walkToTile = (tile, action) => { destination = tile; action(); };
  queue.walkToObject(door, { execute: noop });
  assert.deepEqual([destination.x, destination.y, destination.z], [99, 98, 0], 'explicit quest routes retain priority');
});

test('ground-item routes can stop on a reachable tile beside a blocked item tile', (t) => {
  const options = [];
  const checkpoints = [];
  const queue = {
    reset() { return this; },
    setRoute() { return this; },
    setPathX() { return this; },
    setPathY() { return this; },
    syncDestinationFlagToRoute() {},
    addCheckpoint(location) { checkpoints.push(location); },
  };
  const player = {
    isPlayer: () => false,
    getLocation: () => new Location(2598, 7842, 0),
    getSize: () => 1,
    getPrivateArea: () => null, getTeleportSerial: () => 0, getWalkClipArea: () => null,
    getMovementQueue: () => queue,
  };
  const oldRoute = PathFinder.rsmodRouteFinding;
  PathFinder.rsmodRouteFinding = {
    findRoute(request) {
      options.push(request);
      return request.moveNear
        ? { success: true, alternative: false, endX: 2602, endY: 7848, waypoints: [{ x: 2602, y: 7848, z: 0 }] }
        : { success: false, alternative: false, waypoints: [] };
    },
  };
  t.after(() => { PathFinder.rsmodRouteFinding = oldRoute; });

  assert.equal(PathFinder.calculateGroundItemRoute(player, new Location(2603, 7847, 0)), 1);
  assert.equal(options[0].moveNear, true);
  assert.equal(options[0].locShape, -1);
  assert.deepEqual(checkpoints.map(({ x, y, z }) => [x, y, z]), [[2602, 7848, 0]]);
});

test('ground-item pickup accepts only a collision-reachable adjacent tile on the same plane', (t) => {
  const oldRoute = PathFinder.rsmodRouteFinding;
  const oldItems = World.getItems;
  const oldPickup = PluginManager.emitGroundItemPickup;
  const oldDeregister = ItemOnGroundManager.deregister;
  const oldSound = Sounds.sendSound;
  let location = new Location(99, 100, 0);
  let inventoryAdds = 0;
  let resets = 0;
  let removed = 0;
  const floorItem = new Item(33788, 1);
  const groundItem = new ItemOnGround(State.SEEN_BY_PLAYER, 'ObjectReachTest',
    new Location(100, 100, 0), floorItem, true, -1, null);
  const received = [];
  const animations = [];
  const faced = [];
  const player = {
    performAnimation: (animation) => animations.push(animation.getId()),
    setPositionToFace: (tile) => faced.push([tile.getX(), tile.getY()]),
    getUsername: () => 'ObjectReachTest',
    getLocation: () => location,
    getSize: () => 1,
    getPrivateArea: () => null, getTeleportSerial: () => 0, getWalkClipArea: () => null,
    getMovementQueue: () => ({ reset: () => { resets++; } }),
    getInventory: () => ({
      getFreeSlots: () => 1,
      getItems: () => received,
      getAmount: () => 0,
      addItem: (item) => { inventoryAdds++; received.push(item.clone()); },
    }),
    getLastItemPickup: () => ({ reset() {} }),
  };
  World.getItems = () => [groundItem];
  PluginManager.emitGroundItemPickup = () => false;
  ItemOnGroundManager.deregister = () => { removed++; };
  Sounds.sendSound = () => {};
  let wallMask = 0;
  PathFinder.rsmodRouteFinding = new RsmodRouteFinding((x, y) =>
    x === 100 && y === 100 ? 0x100 : x === 99 && y === 100 ? wallMask : 0);
  t.after(() => {
    PathFinder.rsmodRouteFinding = oldRoute;
    World.getItems = oldItems;
    PluginManager.emitGroundItemPickup = oldPickup;
    ItemOnGroundManager.deregister = oldDeregister;
    Sounds.sendSound = oldSound;
  });

  // The item occupies a blocked tile, but the player can still take it from a
  // reachable side of the tile.
  ItemOnGroundManager.pickup(player, groundItem);
  assert.equal(inventoryAdds, 1);
  assert.equal(removed, 1);
  // Taken from the neighbouring tile: the table reach (human_pickuptable_walkmerge, live rev 239+).
  assert.deepEqual(animations, [9401]);
  assert.deepEqual(faced, [[100, 100]], 'the player turns to the item first');

  // A wall between the player and item makes that same adjacent-looking tile
  // unreachable; move-near pathing must not turn it into a pickup.
  wallMask = 8;
  ItemOnGroundManager.pickup(player, groundItem);
  assert.equal(inventoryAdds, 1);

  wallMask = 0;
  location = new Location(99, 100, 1);
  ItemOnGroundManager.pickup(player, groundItem);
  assert.equal(inventoryAdds, 1, 'a ground item on another plane cannot be picked up');

  location = new Location(95, 100, 0);
  ItemOnGroundManager.pickup(player, groundItem);
  assert.equal(inventoryAdds, 1, 'a distant item is not within pickup reach');
  assert.equal(resets, 3, 'all rejected attempts clear their stale movement action');

  // Taken from the player's own tile: no animation (6,859 of 6,860 live own-tile takes).
  location = new Location(100, 100, 0);
  ItemOnGroundManager.pickup(player, groundItem);
  assert.equal(inventoryAdds, 2);
  assert.deepEqual(animations, [9401], 'an own-tile take plays nothing');
  assert.equal(faced.length, 1, 'and does not turn');
});

test('ladder click waits for arrival before animating and changes plane one tick later', (t) => {
  const events = [];
  let location = new Location(100, 97, 0);
  let forceMovement = null;
  const noop = () => {};
  const player = {
    isPlayer: () => true, isNpc: () => false, isPlayerBot: () => true, getAsPlayer() { return this; }, getAttribute: () => undefined,
    getIndex: () => 1, getUsername: () => 'tester', getSize: () => 1,
    getLocation: () => location, setLocation: (value) => { location = value; },
    getPrivateArea: () => null, getTeleportSerial: () => 0, getWalkClipArea: () => null, getHitpoints: () => 10, isNeedsPlacement: () => false,
    getForceMovement: () => forceMovement,
    getTimers: () => ({ has: () => false }), getFollowing: () => null,
    getDueling: () => ({ getButtonDelay: () => ({ finished: () => true }), inDuel: () => false }),
    getTrading: () => ({ getButtonDelay: () => ({ finished: () => true }) }),
    getCombat: () => ({ setCastSpell: noop, reset: noop, isAnimationStalled: () => false }),
    getSkillManager: () => ({ stopSkillable: noop }),
    setFollowing: noop, setCombatFollowing: noop, setPositionToFace: noop,
    setDirection: noop, setWalkingDirection: noop, setRunningDirection: noop,
    isRunningReturn: () => false, endHeldPose: noop, sendMessage: noop,
    performAnimation: (animation) => events.push(['anim', World.getProcessCycle(), animation.getId()]),
    moveTo: (destination) => { queue.reset(); location = destination.clone(); events.push(['tele', World.getProcessCycle()]); },
  };
  const queue = new MovementQueue(player);
  player.getMovementQueue = () => queue;
  queue.handleRegionChange = noop;
  queue.syncWildernessStateForMovedPlayer = noop;
  queue.drainRunEnergy = noop;
  queue.canWalkTo = (next) => !(next.x === 100 && next.y === 100);
  const route = new RsmodRouteFinding((x, y) => x === 100 && y === 100 ? 0x100 : 0);
  const oldRoute = PathFinder.rsmodRouteFinding;
  const oldCycle = World.processCycle;
  PathFinder.rsmodRouteFinding = route;
  t.after(() => { PathFinder.rsmodRouteFinding = oldRoute; World.processCycle = oldCycle; TaskManager.cancelTasks(player); TaskManager.cancelTasks(1); });
  // Match the cache's directional ladder without booting a world or loading map regions.
  t.mock.method(ObjectDefinition, 'forId', () => ({ getSizeX: () => 1, getSizeY: () => 1, getBlockingMask: () => 27 }));
  const handlers = new Map();
  require('../plugins/objects/Ladders.plugin').register({
    getTaskManager: () => TaskManager,
    onCustomEvent: (name, handler) => handlers.set(name, handler),
    onObjectInteraction: noop,
  });
  const climb = () => handlers.get('ladders:climbUp')({ player, destination: new Location(location.x, location.y, 1) });
  const tick = () => {
    World.processCycle++;
    TaskManager.process();
    queue.beginCycle();
    if (queue.hasPendingWork()) queue.process();
    TaskManager.processWalkTo(1);
  };
  World.processCycle = 100;
  queue.walkToObject(new GameObject(132, new Location(100, 100, 0), 10, 0, null), { execute: climb });
  tick();
  assert.equal(location.y, 98);
  tick();
  assert.equal(location.y, 99);
  assert.deepEqual(events, [], 'no operation on the movement cycle');
  tick();
  assert.deepEqual(events, [], 'arriveDelay leaves another cycle for the final client step');
  assert.equal(queue.isMovementBlocked(), true);
  tick();
  assert.deepEqual(events, [['anim', 104, 828]]);
  tick();
  assert.equal(location.z, 1);
  assert.equal(location.y, 99, 'translate the arrival tile, not the blocked ladder tile');
  assert.deepEqual(events.at(-1), ['tele', 105]);
  assert.equal(queue.isMovementBlocked(), false);

  events.length = 0;
  location = new Location(100, 99, 0);
  queue.walkToObject(new GameObject(132, new Location(100, 100, 0), 10, 0, null), { execute: climb });
  assert.deepEqual(events, [], 'an adjacent click must still run from the player turn');
  tick();
  assert.deepEqual(events, [['anim', 106, 828]], 'a stationary player needs no arriveDelay');
  tick();
  assert.equal(location.z, 1);

  events.length = 0;
  location = new Location(100, 99, 0);
  climb();
  assert.equal(queue.isMovementBlocked(), true);
  location = new Location(200, 200, 0);
  tick();
  assert.equal(location.x, 200, 'an intervening teleport cancels the climb');
  assert.equal(queue.isMovementBlocked(), false);
  assert.equal(events.some(([event]) => event === 'tele'), false);

  // Every forced movement (ditch jumps, knockback, etc.) owns movement until
  // completion. A walk click must not queue a competing route from its start.
  forceMovement = {};
  assert.equal(queue.getMobility().canMove(), false);
  queue.requestWalk(new Location(200, 201, 0));
  assert.equal(queue.hasPendingWork(), false);
  forceMovement = null;
  assert.equal(queue.getMobility().canMove(), true);
});

test('a frozen player climbs a ladder in reach, and gets "I can\'t reach that!" for one further away', (t) => {
  // Wiki (Freeze): freezes do not stop interacting with adjacent ladders or cave entrances.
  // rsprox 2238: a frozen player's clicks on an exit 14 tiles away answer "I can't reach that!".
  const events = [], messages = [], faces = [], timers = new Set([TimerKey.FREEZE]);
  let location = new Location(100, 99, 0);
  const noop = () => {};
  const player = {
    isPlayer: () => true, isNpc: () => false, isPlayerBot: () => true, getAsPlayer() { return this; }, getAttribute: () => undefined,
    getIndex: () => 1, getUsername: () => 'frozen', getSize: () => 1,
    getLocation: () => location, setLocation: (value) => { location = value; },
    getPrivateArea: () => null, getTeleportSerial: () => 0, getWalkClipArea: () => null, getHitpoints: () => 10, isNeedsPlacement: () => false,
    getForceMovement: () => null,
    getTrading: () => ({ getButtonDelay: () => ({ finished: () => true }) }),
    getDueling: () => ({ getButtonDelay: () => ({ finished: () => true }), inDuel: () => false }),
    getTimers: () => ({ has: (key) => timers.has(key) }), getFollowing: () => null,
    getCombat: () => ({ setCastSpell: noop, reset: noop, isAnimationStalled: () => false }),
    getSkillManager: () => ({ stopSkillable: noop }),
    setFollowing: noop, setCombatFollowing: noop, setPositionToFace: (location) => faces.push(location),
    forcePositionToFace: (location) => faces.push(location),
    setDirection: noop, setWalkingDirection: noop, setRunningDirection: noop,
    isRunningReturn: () => false, endHeldPose: noop, sendMessage: (message) => messages.push(message),
    getPacketSender: () => new Proxy({}, { get: (_target, key) => (key === 'sendTypedMessage' ? (type, message) => messages.push([type, message]) : () => {}) }),
    performAnimation: (animation) => events.push(['anim', animation.getId()]),
    moveTo: (destination) => { queue.reset(); location = destination.clone(); events.push(['tele']); },
  };
  const queue = new MovementQueue(player);
  player.getMovementQueue = () => queue;
  queue.handleRegionChange = noop;
  queue.syncWildernessStateForMovedPlayer = noop;
  queue.drainRunEnergy = noop;
  const oldRoute = PathFinder.rsmodRouteFinding;
  const oldCycle = World.processCycle;
  PathFinder.rsmodRouteFinding = new RsmodRouteFinding((x, y) => x === 100 && y === 100 ? 0x100 : 0);
  t.after(() => { PathFinder.rsmodRouteFinding = oldRoute; World.processCycle = oldCycle; TaskManager.cancelTasks(player); TaskManager.cancelTasks(1); });
  t.mock.method(ObjectDefinition, 'forId', () => ({ getSizeX: () => 1, getSizeY: () => 1, getBlockingMask: () => 27 }));
  const handlers = new Map();
  require('../plugins/objects/Ladders.plugin').register({
    getTaskManager: () => TaskManager,
    onCustomEvent: (name, handler) => handlers.set(name, handler),
    onObjectInteraction: noop,
  });
  const climb = () => handlers.get('ladders:climbUp')({ player, destination: new Location(location.x, location.y, 1) });
  const tick = () => {
    World.processCycle++;
    TaskManager.process();
    queue.beginCycle();
    if (queue.hasPendingWork()) queue.process();
    TaskManager.processWalkTo(1);
  };
  World.processCycle = 200;
  assert.equal(queue.getMobility().canMove(), false);
  queue.walkToObject(new GameObject(132, new Location(100, 100, 0), 10, 0, null), { execute: climb });
  tick();
  assert.deepEqual(events, [['anim', 828]]);
  tick();
  assert.equal(location.z, 1, 'the frozen player still climbs');
  assert.deepEqual(messages, []);

  events.length = 0;
  location = new Location(100, 96, 0);
  faces.length = 0;
  queue.walkToObject(new GameObject(132, new Location(100, 100, 0), 10, 0, null), { execute: climb });
  for (let n = 0; n < 4; n++) tick();
  assert.deepEqual(messages, ["I can't reach that!"]);
  assert.deepEqual(events, []);
  assert.equal(location.y, 96);
  // rsprox 2238: each of those clicks still sends a FaceAngle towards the loc (issue #1944).
  const face = faces.at(-1);
  assert.deepEqual(face && [face.x, face.y, face.z], [100, 100, 0], 'an unreachable frozen object click turns the player to the loc');
  assert.equal(queue.points.length, 0, 'nothing is queued to walk once the freeze ends');

  // A stun on top of the freeze still stops the climb, even in reach.
  events.length = 0;
  messages.length = 0;
  timers.add(TimerKey.STUN);
  location = new Location(100, 99, 0);
  queue.walkToObject(new GameObject(132, new Location(100, 100, 0), 10, 0, null), { execute: climb });
  for (let n = 0; n < 4; n++) tick();
  assert.deepEqual(messages, [[105, "You're stunned!"]], 'the stun refusal is a spam line (ChatType.SPAM)');
  assert.deepEqual(events, []);
  assert.equal(location.z, 0, 'a stunned frozen player does not climb');
});

test('an inventory item action cancels the queued object op but keeps the walk', (t) => {
  const events = [];
  let location = new Location(100, 97, 0);
  const noop = () => {};
  const combat = { clearInteraction: () => events.push('clear-interaction'), setCastSpell: noop, reset: noop, isAnimationStalled: () => false };
  const player = {
    isPlayer: () => true, isNpc: () => false, isPlayerBot: () => true, getAsPlayer() { return this; }, getAttribute: () => undefined,
    getIndex: () => 1, getUsername: () => 'tester', getSize: () => 1,
    getLocation: () => location, setLocation: (value) => { location = value; },
    getPrivateArea: () => null, getTeleportSerial: () => 0, getWalkClipArea: () => null, getHitpoints: () => 10, isNeedsPlacement: () => false,
    getForceMovement: () => null,
    getTimers: () => ({ has: () => false }), getFollowing: () => null, interactionCleared: noop,
    getDueling: () => ({ getButtonDelay: () => ({ finished: () => true }), inDuel: () => false }),
    getTrading: () => ({ getButtonDelay: () => ({ finished: () => true }) }),
    getCombat: () => combat,
    getSkillManager: () => ({ stopSkillable: noop }),
    setFollowing: noop, setCombatFollowing: noop, setPositionToFace: noop,
    setDirection: noop, setWalkingDirection: noop, setRunningDirection: noop,
    isRunningReturn: () => false, endHeldPose: noop, sendMessage: noop, performAnimation: noop,
    moveTo: (destination) => { queue.reset(); location = destination.clone(); },
  };
  const queue = new MovementQueue(player);
  player.getMovementQueue = () => queue;
  queue.handleRegionChange = noop;
  queue.syncWildernessStateForMovedPlayer = noop;
  queue.drainRunEnergy = noop;
  queue.canWalkTo = (next) => !(next.x === 100 && next.y === 100);
  const route = new RsmodRouteFinding((x, y) => x === 100 && y === 100 ? 0x100 : 0);
  const oldRoute = PathFinder.rsmodRouteFinding;
  const oldCycle = World.processCycle;
  PathFinder.rsmodRouteFinding = route;
  t.after(() => { PathFinder.rsmodRouteFinding = oldRoute; World.processCycle = oldCycle; TaskManager.cancelTasks(1); });
  t.mock.method(ObjectDefinition, 'forId', () => ({ getSizeX: () => 1, getSizeY: () => 1, getBlockingMask: () => 27 }));
  World.processCycle = 100;
  const tick = () => {
    World.processCycle++;
    TaskManager.process();
    queue.beginCycle();
    if (queue.hasPendingWork()) queue.process();
    TaskManager.processWalkTo(1);
  };

  queue.walkToObject(new GameObject(132, new Location(100, 100, 0), 10, 0, null), { execute: () => events.push('op') });
  tick();
  assert.equal(location.y, 98, 'the red click walks toward the object');

  // What an Eat/Drink click does before the plugin runs: clear the interaction, keep walking.
  require('../dist/game/entity/impl/player/Player').Player.prototype.clearPendingAction.call(player);
  assert.ok(events.includes('clear-interaction'), 'the item action cleared the combat interaction');
  assert.ok(queue.hasRoute() || queue.points.length > 0, 'the walk queue survives the item action');

  tick();
  tick();
  tick();
  assert.equal(location.y, 99, 'the player walks on to the clicked object');
  assert.equal(events.includes('op'), false, 'the queued object op never runs');
});

test('a skilling loc keeps its action going from any side of its footprint (5x5 essence rock)', () => {
  const originalForId = ObjectDefinition.forId;
  ObjectDefinition.forId = () => ({ getSizeX: () => 5, getSizeY: () => 5 });
  try {
    // The north-west Rune Essence rock: south-west corner 2891,4847 (#1706).
    const rock = new GameObject(34773, new Location(2891, 4847, 0), 10, 3, null);
    assert.equal(rock.footprintDistance(new Location(2896, 4849, 0)), 1, 'east side');
    assert.equal(rock.footprintDistance(new Location(2893, 4852, 0)), 1, 'north side');
    assert.equal(rock.footprintDistance(new Location(2893, 4849, 0)), 0, 'inside');
    assert.equal(rock.isWithinInteractionDistance(new Location(2896, 4849, 0)), true);
    assert.equal(rock.isWithinInteractionDistance(new Location(2899, 4849, 0)), false);
    assert.equal(rock.isWithinInteractionDistance(new Location(2896, 4849, 1)), false, 'another plane');
  } finally {
    ObjectDefinition.forId = originalForId;
  }
  const originalSizes = ObjectDefinition.forId;
  ObjectDefinition.forId = () => ({ getSizeX: () => 1, getSizeY: () => 3 });
  try {
    const turned = new GameObject(1, new Location(100, 100, 0), 10, 1, null);
    assert.equal(turned.footprintDistance(new Location(103, 100, 0)), 1, 'a quarter turn lays a 1x3 loc along x');
    assert.equal(turned.footprintDistance(new Location(100, 102, 0)), 2);
  } finally {
    ObjectDefinition.forId = originalSizes;
  }
});

// ---------------------------------------------------------------------------------------------
// Interaction parity with live recordings (ultraviolet-jordan/testing-scenarios). Mechanism per
// LostCity Player.processInteraction/validateTarget: a route that runs out short of its target
// ends with "I can't reach that!" on the tick it stops; a target removed or changed on the way
// ends the walk where the player stands, silently.

/** A real MovementQueue on a mock player over a synthetic clipping map; `blocked` tiles are solid. */
function parityScene(t, start, blocked) {
  const messages = [];
  let location = start;
  const noop = () => {};
  const player = {
    isPlayer: () => true, isNpc: () => false, isPlayerBot: () => false, getAsPlayer() { return this; }, getAttribute: () => undefined,
    getIndex: () => 1, getUsername: () => 'tester', getSize: () => 1,
    getLocation: () => location, setLocation: (value) => { location = value; },
    getPrivateArea: () => null, getTeleportSerial: () => 0, getWalkClipArea: () => null, getHitpoints: () => 10, isNeedsPlacement: () => false,
    getForceMovement: () => null, getTimers: () => ({ has: () => false }), getFollowing: () => null,
    getDueling: () => ({ getButtonDelay: () => ({ finished: () => true }), inDuel: () => false }),
    getTrading: () => ({ getButtonDelay: () => ({ finished: () => true }) }),
    getCombat: () => ({ setCastSpell: noop, reset: noop, isAnimationStalled: () => false }),
    getSkillManager: () => ({ stopSkillable: noop }),
    setFollowing: noop, setCombatFollowing: noop, setPositionToFace: noop, setMobileInteraction: noop,
    setDirection: noop, setWalkingDirection: noop, setRunningDirection: noop,
    isRunningReturn: () => false, endHeldPose: noop, sendMessage: (message) => messages.push(message),
    getArea: () => null,
    getPacketSender: () => new Proxy({}, { get: () => () => {} }),
  };
  const queue = new MovementQueue(player);
  player.getMovementQueue = () => queue;
  queue.handleRegionChange = noop;
  queue.syncWildernessStateForMovedPlayer = noop;
  queue.drainRunEnergy = noop;
  queue.checkDestination = () => true;
  const solid = new Set(blocked.map(([x, y]) => `${x},${y}`));
  queue.canWalkTo = (next) => !solid.has(`${next.x},${next.y}`);
  const oldRoute = PathFinder.rsmodRouteFinding;
  const oldCycle = World.processCycle;
  PathFinder.rsmodRouteFinding = new RsmodRouteFinding((x, y) => solid.has(`${x},${y}`) ? 0x100 : 0);
  World.processCycle = 100;
  t.after(() => {
    PathFinder.rsmodRouteFinding = oldRoute; World.processCycle = oldCycle;
    TaskManager.cancelTasks(player); TaskManager.cancelTasks(1);
  });
  const tick = () => {
    World.processCycle++;
    TaskManager.process();
    queue.beginCycle();
    queue.processEntityPursuit();
    if (queue.hasPendingWork()) queue.process();
    TaskManager.processWalkTo(1);
  };
  return { player, queue, messages, tick, where: () => [location.x, location.y] };
}

test('a ground item with no reachable side: the walk ends on the closest tile with "I can\'t reach that!" once', (t) => {
  // Live (jug on the Lumbridge kitchen table, clicked from the corridor): the player walks to the
  // nearest tile, is told once, and the take is dropped - it does not keep re-routing.
  const table = [[100, 100], [99, 100], [101, 100], [100, 99], [100, 101]];
  const scene = parityScene(t, new Location(103, 103, 0), table);
  let taken = 0;
  scene.queue.walkToGroundItem(new Location(100, 100, 0), () => { taken++; });
  for (let i = 0; i < 12; i++) scene.tick();
  assert.deepEqual(scene.where(), [101, 101], 'stops on the closest reachable tile');
  assert.deepEqual(scene.messages, ["I can't reach that!"]);
  assert.equal(taken, 0);
  assert.equal(scene.queue.points.length, 0, 'no route is left queued');
});

test('a ground item reachable from a side is still taken on arrival', (t) => {
  const scene = parityScene(t, new Location(103, 100, 0), [[100, 100]]);
  let taken = 0;
  scene.queue.walkToGroundItem(new Location(100, 100, 0), () => { taken++; });
  for (let i = 0; i < 8; i++) scene.tick();
  assert.equal(taken, 1);
  assert.deepEqual(scene.messages, []);
});

test('a loc the player cannot get any closer to is answered on the first tick', (t) => {
  // Live (West Ardougne drawers from 2472,3299): "I can't reach that!" a tick after the click,
  // without moving - not after two fruitless re-routes, and not "You can't ...".
  t.mock.method(ObjectDefinition, 'forId', () => ({ getSizeX: () => 1, getSizeY: () => 1, getBlockingMask: () => 0 }));
  t.mock.method(PluginManager, 'emitObjectRoute', () => {});
  const scene = parityScene(t, new Location(99, 99, 0), [[100, 100], [99, 100], [100, 99], [101, 100], [100, 101]]);
  let operated = 0;
  scene.queue.walkToObject(new GameObject(348, new Location(100, 100, 0), 10, 0, null), { execute: () => { operated++; } });
  scene.tick();
  assert.deepEqual(scene.messages, ["I can't reach that!"]);
  assert.deepEqual(scene.where(), [99, 99]);
  for (let i = 0; i < 4; i++) scene.tick();
  assert.deepEqual(scene.messages, ["I can't reach that!"], 'said once');
  assert.equal(operated, 0);
});

test('a loc removed while the player walks to it stops the walk where they stand', (t) => {
  // Live (a tree felled into a stump mid-approach): the player stops on the spot, no message.
  t.mock.method(ObjectDefinition, 'forId', () => ({ getSizeX: () => 1, getSizeY: () => 1, getBlockingMask: () => 0 }));
  t.mock.method(PluginManager, 'emitObjectRoute', () => {});
  let standing = true;
  t.mock.method(MapObjects, 'stillStands', () => standing);
  const scene = parityScene(t, new Location(100, 92, 0), [[100, 100]]);
  let operated = 0;
  scene.queue.walkToObject(new GameObject(1276, new Location(100, 100, 0), 10, 0, null), { execute: () => { operated++; } });
  scene.tick();
  scene.tick();
  const [, y] = scene.where();
  assert.ok(y > 92 && y < 99, 'walking towards the tree');
  standing = false;
  scene.tick();
  assert.deepEqual(scene.where(), [100, y], 'no further step once it is gone');
  for (let i = 0; i < 6; i++) scene.tick();
  assert.deepEqual(scene.where(), [100, y]);
  assert.equal(operated, 0);
  assert.deepEqual(scene.messages, []);
});

test('an NPC that changes type during the approach ends it where the player stands', (t) => {
  // Live (a sheep sheared by another player while being walked to): the follower stops, with
  // no "Nothing interesting happens." - LostCity validateTarget compares the clicked type.
  const scene = parityScene(t, new Location(100, 100, 0), []);
  let transform = -1;
  const sheep = {
    isNpc: () => true, isPlayer: () => false, getId: () => 2693, getSize: () => 1,
    getNpcTransformationId: () => transform, isRegistered: () => true, getHitpoints: () => 10,
    getPrivateArea: () => null, getTeleportSerial: () => 0, getWalkClipArea: () => null, getLocation: () => new Location(108, 100, 0), getOwner: () => null,
    getArea: () => null,
  };
  let operated = 0;
  scene.queue.walkToEntity(sheep, () => { operated++; });
  scene.tick();
  const [x] = scene.where();
  assert.ok(x > 100 && x < 107);
  transform = 1178;
  scene.tick();
  assert.deepEqual(scene.where(), [x, 100], 'stops on the tick it changes');
  for (let i = 0; i < 8; i++) scene.tick();
  assert.deepEqual(scene.where(), [x, 100]);
  assert.equal(operated, 0);
  assert.deepEqual(scene.messages, []);
});

test('item-on-NPC use checks the scene before routing and while approaching', (t) => {
  const { player, tick, where } = parityScene(t, new Location(100, 100, 0), []);
  const npc = {
    isNpc: () => true, getId: () => 2693, getContentId: () => 2693, getSize: () => 1,
    isRegistered: () => true, canBeObservedBy: () => true, getPrivateArea: () => null,
    getLocation: () => new Location(108, 100, 0), getCurrentDefinition: () => null,
  };
  const item = new Item(1735, 1);
  player.getInventory = () => ({ capacity: () => 28, getItems: () => [item] });
  t.mock.method(World, 'getNpcs', () => ({ get: () => npc }));
  const route = t.mock.method(PluginManager, 'emitNpcRoute', () => {});
  const operate = t.mock.method(PluginManager, 'emitItemOnNpc', () => {});
  let allowed = false;
  t.after(SceneView.registerPolicy({ canInteract: (_viewer, target) => target === npc ? allowed : undefined }));

  UseItemPacketListener.itemOnNpc(player, 149, 1, item.getId(), 0);
  assert.equal(route.mock.callCount(), 0);
  allowed = true;
  UseItemPacketListener.itemOnNpc(player, 149, 1, item.getId(), 0);
  assert.equal(route.mock.callCount(), 1);
  tick();
  const [x] = where();
  assert.ok(x > 100 && x < 107);

  allowed = false;
  for (let i = 0; i < 8; i++) tick();
  assert.deepEqual(where(), [x, 100]);
  assert.equal(operate.mock.callCount(), 0);
});

test('a loc route override stops when its scene no longer permits interaction', (t) => {
  const { queue, tick, where } = parityScene(t, new Location(100, 100, 0), []);
  const object = new GameObject(1276, new Location(108, 100, 0), 10, 0, null);
  t.mock.method(ObjectDefinition, 'forPlayer', () => null);
  t.mock.method(PluginManager, 'emitObjectRoute', (event) => { event.destination = { x: 107, y: 100, z: 0 }; });
  let allowed = true;
  t.after(SceneView.registerPolicy({ canInteract: (_viewer, target) => target === object ? allowed : undefined }));
  let operated = 0;

  queue.walkToObject(object, { execute: () => { operated++; } });
  tick();
  const [x] = where();
  assert.ok(x > 100 && x < 107);

  allowed = false;
  for (let i = 0; i < 8; i++) tick();
  assert.deepEqual(where(), [x, 100]);
  assert.equal(operated, 0);
});
