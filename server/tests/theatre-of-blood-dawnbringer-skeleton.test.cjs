// Run after `yarn build`: node --test tests/theatre-of-blood-dawnbringer-skeleton.test.cjs
// Searching the skeleton for the Dawnbringer changes it in that raid only, not on the map everyone shares.
const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const world = require('./helpers/boss-world.cjs');

const SKELETON = 32741;
const SKELETON_SEARCHED = 32742;
let core;

before(async () => ({ core } = await world.start([[3170, 4380]])));
after(() => world.stop());

test('a searched skeleton is still there for the next raid', (t) => {
  const Parties = require('../plugins/minigames/tob/Parties.TheatreOfBlood');
  const Raid = require('../plugins/minigames/tob/RaidState.TheatreOfBlood');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { MapObjects } = require('../dist/game/entity/impl/object/MapObjects');
  const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');

  const player = world.player(t, [3670, 3219]);
  Parties.create(player);
  const raid = Raid.begin(player);
  t.after(() => raid.dispose());
  raid.enter(player);
  world.tick(3);

  // Xarpus beaten: the raid's current room is his, completed.
  const room = raid.buildRoom('XARPUS');
  room.isCompleted = () => true;
  Object.defineProperty(raid, 'room', { get: () => room, set: () => {}, configurable: true });

  let skeleton;
  for (let x = 3150; x < 3200 && !skeleton; x++) {
    for (let y = 4365; y < 4410 && !skeleton; y++) {
      for (const type of [10, 11, 22]) {
        const object = MapObjects.getType(new core.Location(x, y, 1), type, null);
        if (object?.getId() === SKELETON) skeleton = object;
      }
    }
  }
  assert.ok(skeleton, 'the map has the skeleton');

  const definition = CacheDefinitions.getObject(SKELETON);
  PluginManager.emitObjectInteraction({
    player, object: skeleton, objectId: SKELETON, clickType: 1, location: skeleton.getLocation(), handled: false,
    definition: { id: SKELETON, getName: () => definition.name, getInteractions: () => definition.actions },
  });
  assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.DAWNBRINGER), 1);

  const at = skeleton.getLocation();
  const removedForAll = core.World.getRemovedObjects()
    .some((object) => object.getId() === SKELETON && !object.getPrivateArea());
  assert.equal(removedForAll, false, 'not removed from the shared map');
  assert.equal(MapObjects.getType(at, skeleton.getType(), null)?.getId(), SKELETON, 'still on the shared map');
  assert.equal(MapObjects.getType(at, skeleton.getType(), raid.area)?.getId(), SKELETON_SEARCHED,
    'searched in this raid');
});
