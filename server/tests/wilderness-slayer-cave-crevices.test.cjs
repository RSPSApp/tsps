// Run after `yarn build`: node --test tests/wilderness-slayer-cave-crevices.test.cjs
//
// The Wilderness Slayer Cave's four crevices (#8551). Each is a pair of locs (53259) facing each other through
// the rock, on the cache map. Either loc takes the player from the open tile before it to the far side of the
// pair: not sideways, and not onto the other loc's own tile.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");

const CREVICE = 53259;
/** The south and north loc of each pair, as the map has them. */
const PAIRS = [
  [[3334, 10119, 0], [3334, 10121, 0]],
  [[3342, 10149, 0], [3342, 10153, 0]],
  [[3434, 10091, 0], [3434, 10093, 0]],
  [[3435, 10112, 0], [3435, 10115, 0]],
];
let core;
let SHORTCUTS;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const [south] of PAIRS) core.RegionManager.loadMapFiles(south[0], south[1]);
  ({ SHORTCUTS } = require("../plugins/skills/agility/shortcuts/Shortcuts.Agility"));
});

const tile = ([x, y, z]) => new core.Location(x, y, z);
const entryAt = (at) => SHORTCUTS.find((entry) => entry.object === CREVICE && String(entry.at) === String(at));
const asPoint = ([x, y, z]) => ({ x, y, z });
const asTile = (to) => (Array.isArray(to) ? [...to] : [to.x, to.y, to.z ?? 0]);

/** The tile a crossing ends on, clicked at `at` from `from`. */
function landing(at, from) {
  const steps = entryAt(at).steps({ obj: { id: CREVICE, ...asPoint(at) }, pos: asPoint(from) });
  return asTile(steps.findLast((step) => step.tele).tele);
}

test("each crevice crosses to the far side of its pair, from either loc and either side", () => {
  for (const [south, north] of PAIRS) {
    for (const at of [south, north]) {
      assert.ok(core.MapObjects.get(CREVICE, tile(at), null), `loc ${CREVICE} at ${at}`);
      const below = [south[0], south[1] - 1, 0];
      const above = [north[0], north[1] + 1, 0];
      assert.equal(core.RegionManager.blocked(tile(below), null), false, `${below} is open`);
      assert.equal(core.RegionManager.blocked(tile(above), null), false, `${above} is open`);

      const up = landing(at, below);
      assert.equal(up[0], north[0], `${at} going north keeps its column`);
      assert.ok(up[1] > north[1], `${at} going north lands past ${north}, not at ${up}`);
      assert.equal(core.RegionManager.blocked(tile(up), null), false, `${up} is open`);

      const down = landing(at, above);
      assert.equal(down[0], south[0], `${at} going south keeps its column`);
      assert.ok(down[1] < south[1], `${at} going south lands past ${south}, not at ${down}`);
      assert.equal(core.RegionManager.blocked(tile(down), null), false, `${down} is open`);
    }
  }
});
