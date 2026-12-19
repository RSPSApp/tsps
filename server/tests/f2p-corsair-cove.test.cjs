// Run after `yarn build`: node --test tests/f2p-corsair-cove.test.cjs
// Issue 7933: on a free-to-play world, Corsair Cove, its Resource Area and the dungeon east of Ponts' barrier are
// free land (Wiki), the Myths' Guild, its basement and the Feldip hunter area stay members-only, and a quest scene's
// instance counts as the map it copies, so The Corsair Curse can be played.
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { parseWorldDefinition, zoneContains } = require("../dist/game/definition/WorldDefinition");
const FreeToPlay = require("../plugins/modes/FreeToPlay.plugin");

const zones = parseWorldDefinition(require("../data/definitions/world.json")).zones.filter((zone) => zone.tags.includes("f2p"));
const free = (x, y) => zones.some((zone) => zoneContains(zone, x, y));
let core;
let evicted;

before(async () => {
  await CachePipeline.initialize();
  const real = PluginManager.getCoreApi();
  core = Object.create(real);
  Object.defineProperty(core, "WorldDefinition", { value: {
    WORLD_SPAWN: real.WorldDefinition.WORLD_SPAWN,
    isMembersWorld: () => false,
    isMembersArea: (x, y) => !free(x, y),
  } });
  const api = new Proxy({ core }, { get: (target, key) => (key in target ? target[key] : () => {}) });
  FreeToPlay.register(api);
});

test("the cove, its Resource Area and the dungeon east of the barrier are free; their members-only neighbours are not", () => {
  for (const [x, y, what] of [
    [2578, 2837, "the quest ship's landing"], [2586, 2867, "Captain Tock"], [2523, 2861, "the hole into the dungeon"],
    [2480, 2875, "Haris"], [2477, 2892, "the Resource Area"], [2455, 2891, "its fishing spots"],
    [2011, 9007, "the quest's dungeon landing"], [2012, 9005, "the vine ladder"], [1969, 8987, "Ponts"],
    [1970, 9022, "an ogress"], [1977, 9042, "the Resource Area's mine"], [2064, 8977, "the dungeon's east edge"],
    // The mine's west half, where the barrier no longer divides the dungeon: its ogresses (Wiki), anvil and gold bars.
    ...[[1957, 9037], [1962, 9044], [1963, 9077], [1964, 9034], [1965, 9072], [1968, 9040], [1968, 9080]].map(([x, y]) => [x, y, "an ogress in the mine"]),
    [1962, 9072, "the mine's anvil"], [1965, 9082, "its gold bars"],
    [2458, 2869, "Alec Kincade, on his island"], [2458, 2862, "the guild's front barrier, from outside"], [2477, 2857, "the path west to the island"],
    // Where Scenes.CorsairCurse.js puts the player in each scene's copy.
    [2528, 2841, "the Colin flashback"], [2500, 2840, "the Gnocci flashback"], [2528, 2816, "the telescope"],
    [2530, 2841, "the fire flashback"], [2529, 2835, "Ithoi's fight"],
  ]) assert.equal(free(x, y), true, `${what} (${x},${y}) is free`);
  for (const [x, y, what] of [
    [2457, 2846, "the Myths' Guild"], [2458, 2860, "inside its barrier"], [1937, 9009, "the guild's basement"], [1939, 9019, "its runite"],
    [1946, 8971, "the basement's black dragons"], [1952, 9030, "west of the mine"],
    [2527, 2893, "the Feldip hunter area"], [2503, 2883, "its chinchompas"],
  ]) assert.equal(free(x, y), false, `${what} (${x},${y}) stays members-only`);
});

function player(x, y, z, area = null) {
  const messages = [];
  const p = {
    location: new core.Location(x, y, z),
    getLocation() { return this.location; },
    getPrivateArea: () => area,
    moveTo(location) { this.location = location; evicted = true; },
    sendMessage: (text) => messages.push(text),
  };
  return { p, messages };
}

/** A scene copying the 8x8 chunk (sourceChunkX, sourceChunkY) at instance base (8192, 4096). */
function instance(sourceChunkX, sourceChunkY) {
  const area = Object.create(core.TemplatedInstanceArea.prototype);
  Object.assign(area, {
    getBaseX: () => 8192, getBaseY: () => 4096,
    contains: (location) => location.getX() >= 8192 && location.getX() < 8256 && location.getY() >= 4096 && location.getY() < 4160,
    getChunk: (_plane, chunkX, chunkY) => (chunkX === 0 && chunkY === 0 ? { sourceChunkX, sourceChunkY, sourcePlane: 0, rotation: 0 } : null),
  });
  return area;
}

test("standing in the cove or in a scene copying it is allowed; a copy of members' land still evicts", () => {
  const { evictFromMembersArea } = FreeToPlay._test;
  for (const [p, stays, what] of [
    [player(2578, 2837, 1).p, true, "the landing"],
    [player(8195, 4099, 1, instance(322, 354)).p, true, "Ithoi's fight, copying chunk (322, 354): 2576-2583, 2832-2839"],
    [player(8195, 4099, 0, instance(307, 355)).p, false, "a copy of the Myths' Guild (chunk 307, 355)"],
    [player(8195, 4099, 0).p, false, "the same tile outside any instance"],
    [player(2457, 2846, 0).p, false, "the Myths' Guild"],
  ]) {
    evicted = false;
    evictFromMembersArea({ player: p });
    assert.equal(evicted, !stays, what);
  }
});
