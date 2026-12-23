// Run after `yarn build`: node --test tests/map-object-store-plugins.test.cjs
// With every plugin loaded, the map's objects stay packed: no plugin may read the objects of every
// tile, at startup or when a region loads (MapObjects.mapObjects.values(), or get() tile by tile over
// a region). inArea, withIds and visitRegion answer those questions without it.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test, mock } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
let core;

before(async () => {
  const worldConfig = require("../dist/game/definition/WorldDefinition");
  const readConfig = worldConfig.readWorldConfig;
  const config = mock.method(worldConfig, "readWorldConfig", (...args) => {
    const actual = readConfig(...args);
    return { ...actual, plugins: { ...actual.plugins, WorldAdmin: false } };
  });
  try {
    await CachePipeline.initialize(path.resolve(__dirname, ".."));
    PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
    core = PluginManager.getCoreApi();
    core.ObjectDefinition.init();
    core.RegionManager.init();
    PluginManager.emitServerStartup({});
  } finally { config.mock.restore(); }
});
after(() => PluginManager.emitServerShutdown({}));

test("starting up and loading regions leaves nearly every tile packed", () => {
  // Lumbridge, Varrock, Falador, Seers' Village, Edgeville, the Wilderness and Zeah.
  for (const [x, y] of [[3222, 3218], [3212, 3424], [2965, 3380], [2757, 3478], [3093, 3495], [3100, 3700], [1640, 3673]]) {
    core.RegionManager.loadMapFiles(x, y);
  }
  const { size, unpackedTiles } = core.MapObjects.mapObjects;
  assert.ok(size > 100000, `${size} tiles loaded`);
  assert.ok(unpackedTiles < size * 0.05, `${unpackedTiles} of ${size} tiles were made into objects`);
});
