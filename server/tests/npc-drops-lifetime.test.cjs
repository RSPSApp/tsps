// Run after `yarn build`: node --test tests/npc-drops-lifetime.test.cjs
// The recordings add monster drops with despawn=200, tradeable (rsprox_transcripts/224/01463.txt tick 3491) or not
// (242/920003.txt tick 14620: a mossy key), and a player's own drops with despawn=300 (232/00428.txt).
const assert = require("node:assert/strict");
const { test, before, afterEach } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { Location } = require("../dist/game/model/Location");
const { Item } = require("../dist/game/model/Item");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { World } = require("../dist/game/World");
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
const NpcDrops = require("../plugins/npcs/NpcDrops.plugin");

const BONES = 526;            // tradeable
const ECUMENICAL_KEY = 11942; // untradeable
const listeners = new Map();
const TILE = new Location(3229, 3297, 0);

before(async () => {
  await CachePipeline.initialize(require("node:path").resolve(__dirname, ".."));
  require('../plugins/items/ItemDefinitionLoader.plugin').register({ log() {}, registerContentEndpoint() {}, onPlayerLogin() {} });
  const noop = () => undefined;
  NpcDrops.register(new Proxy({
    core: {},
    getItemOnGroundManager: () => ItemOnGroundManager,
    onCustomEvent: (name, handler) => { listeners.set(name, handler); },
  }, { get: (target, key) => (key in target ? target[key] : noop) }));
});

afterEach(() => {
  for (const item of [...World.getItems()]) ItemOnGroundManager.deregister(item);
});

function killer(name) {
  const player = new Player(null);
  player.setUsername(name);
  return player;
}

const place = (player, drops) => listeners.get("npc-drops:place")({ player, drops, location: TILE.clone() });
const floor = (id) => World.getItems().filter((item) => item.getItem().getId() === id && !item.isPendingRemoval());

test("a monster drop lasts 200 ticks, tradeable or not", () => {
  const player = killer("drop-lifetime");
  place(player, [{ itemId: BONES, amount: 1 }, { itemId: ECUMENICAL_KEY, amount: 1 }]);
  const [bones] = floor(BONES);
  const [key] = floor(ECUMENICAL_KEY);
  assert.equal(bones.getDespawnDelay(), 200);
  assert.equal(key.getDespawnDelay(), 200);
  for (let tick = 0; tick < 199; tick++) bones.process();
  assert.equal(bones.isPendingRemoval(), false);
  bones.process();
  assert.equal(bones.isPendingRemoval(), true, "gone at 200");
});

test("the untradeable drops recorded with another lifetime have theirs", () => {
  const player = killer("drop-lifetime-3");
  // Giant 242/920224.txt tick 350, ghoul 242/920576.txt tick 743, hobgoblin 243/922051.txt tick 11434, imp 241/911426.txt tick 3004; zombie: inferred.
  // Fire feather 243/970029.txt tick 1842, jail key 243/923357.txt tick 634, crab claw 243/923738.txt tick 1957,
  // heavy box 243/975876.txt tick 4302.
  const recorded = { 6800: 18000, 6799: 18000, 6803: 18000, 6802: 18000, 6807: 18000, 1583: 100, 1591: 100, 7536: 500, 7959: 500 };
  place(player, Object.keys(recorded).map((id) => ({ itemId: Number(id), amount: 1 })));
  const lifetimes = Object.keys(recorded).map((id) => [id, floor(Number(id))[0].getDespawnDelay()]);
  assert.deepEqual(Object.fromEntries(lifetimes), recorded);
});

test("a drop's own lifetime and an instance's floor lifetime are kept; a player's own drop keeps 300", () => {
  const player = killer("drop-lifetime-2");
  place(player, [{ itemId: BONES, amount: 1, ground: { despawnDelay: 18000 } }]);
  assert.equal(floor(BONES)[0].getDespawnDelay(), 18000);
  ItemOnGroundManager.deregister(floor(BONES)[0]);

  const room = { groundItemDespawnDelay: () => 3000, getPlayers: () => [], isDestroyed: () => false };
  player.getPrivateArea = () => room;
  place(player, [{ itemId: BONES, amount: 1 }]);
  assert.equal(floor(BONES)[0].getDespawnDelay(), 3000);
  ItemOnGroundManager.deregister(floor(BONES)[0]);

  player.getPrivateArea = () => null;
  const own = ItemOnGroundManager.registerLocation(player, new Item(BONES, 1), TILE.clone());
  assert.equal(own.getDespawnDelay(), 300, "the shared default is unchanged");
});
