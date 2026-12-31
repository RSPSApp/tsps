// Run after `yarn build`: node --test tests/scenery-duplicates.test.cjs
// A spawned copy of a loc already standing on the tile must not be kept as a second scenery object.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");

require("../dist/Server").Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { Location } = require("../dist/game/model/Location");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const { GameObject } = require("../dist/game/entity/impl/object/GameObject");

const TILE = [100, 100, 0]; // no cache region is loaded here, so the test only touches MapObjects
const WEB = 733;

before(async () => {
  await CachePipeline.initialize();
});

test("adding a fresh copy of the scenery already on a tile does not duplicate it", () => {
  const key = MapObjects.getHash(...TILE);
  MapObjects.add(new GameObject(WEB, new Location(...TILE), 10, 1, null));
  MapObjects.add(new GameObject(WEB, new Location(...TILE), 10, 1, null));
  const webs = (MapObjects.mapObjects.get(key) ?? []).filter((object) => object.getId() === WEB);
  assert.equal(webs.length, 1, "the tile holds one copy of the loc");
});
