// Run after `yarn build`: node --test tests/sailing-moorings.test.cjs
// Where a recovered, summoned or new boat is put at each dock (docs/sailing-osrs-reference.md, "The mooring"),
// on the real map.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");

const root = path.join(__dirname, "..");
require("../dist/Server").Server.installProductionPathResolver();
const { PluginManager } = require("../dist/plugins/PluginManager");
const { content, dockById } = require("../plugins/skills/sailing/SailingContent.Sailing");

const TYPES = ["raft", "skiff", "sloop"];
let core;

before(async () => {
  await require("../dist/game/cache/CachePipeline").CachePipeline.initialize(root);
  core = PluginManager.getCoreApi();
  content();
  core.RegionManager.init();
});

const mooringOf = (dock, type) => dock.moorings?.[type] ?? dock.mooring;

test("every boat floats where it is put, bow and all, at every dock", () => {
  const { BoatManager, RegionManager, Sailing } = core;
  const aground = [];
  for (const { id } of content().docks) {
    for (const type of TYPES) {
      const at = mooringOf(dockById(id), type);
      const [x, y] = [at.fineX >> 7, at.fineY >> 7];
      RegionManager.loadMapFiles(x, y);
      const boat = BoatManager.spawn(-1, Sailing.types.get(type), at);
      let hull = 0;
      let land = 0;
      for (let dx = -12; dx <= 12; dx++) {
        for (let dy = -12; dy <= 12; dy++) {
          if (!BoatManager.isUnderHull(boat, x + dx, y + dy)) continue;
          hull++;
          if (!BoatManager.isSailable(x + dx, y + dy, 0)) land++;
        }
      }
      BoatManager.dispose(boat);
      assert.ok(hull > 0, `${type} has a hull`);
      if (land) aground.push(`${type} at ${id}: ${land} of ${hull} hull tiles`);
    }
  }
  assert.deepEqual(aground, []);
});

// The Graveyard's landing follows the Wiki's map, and our map has water there.
const UNSETTLED = ["the_graveyard"];
const ASHORE = 40; // tiles: more than any walled-in pocket beside a mooring point

/** How many land tiles can be walked to from a landing without entering the sea, counted up to ASHORE. */
function landFrom({ x, y, z }) {
  const { BoatManager, Location, RegionManager } = core;
  const onLand = (tx, ty) => {
    RegionManager.loadMapFiles(tx, ty);
    return !BoatManager.isSailable(tx, ty, z) && !RegionManager.blocked(new Location(tx, ty, z), null);
  };
  if (!onLand(x, y)) return 0;
  const seen = new Set([`${x},${y}`]);
  const open = [[x, y]];
  while (open.length && seen.size < ASHORE) {
    const [fx, fy] = open.shift();
    for (const [tx, ty] of [[fx + 1, fy], [fx - 1, fy], [fx, fy + 1], [fx, fy - 1]]) {
      if (seen.has(`${tx},${ty}`) || !onLand(tx, ty)) continue;
      if (!RegionManager.canMovestart(new Location(fx, fy, z), new Location(tx, ty, z), 1, 1, null)) continue;
      seen.add(`${tx},${ty}`);
      open.push([tx, ty]);
    }
  }
  return seen.size;
}

test("every mooring point puts the player on land they can walk inland from", () => {
  const stranded = [];
  for (const { id, mooringPoint, landing } of content().docks) {
    if (!mooringPoint || UNSETTLED.includes(id)) continue;
    const land = landFrom(landing);
    if (land < ASHORE) stranded.push(`${id} (${landing.x}, ${landing.y}): ${land} tiles`);
  }
  assert.deepEqual(stranded, []);
});

// [dock, type, x, y, angle], x and y the tile whose middle the boat's centre is on. rsprox recording and tick;
// those named by a hash were found in the review of #9944.
const RECORDED = [
  ["port_sarim", "sloop", 3054, 3193, 0], // 945, 3838
  ["port_sarim", "skiff", 3054, 3193, 0], // 3448, 3450, 3651, 3838
  ["port_sarim", "raft", 3053, 3193, 0], // 3842, 3844
  ["the_pandemonium", "sloop", 3075, 2987, 1024], // 3651, 3655
  ["the_pandemonium", "skiff", 3075, 2987, 1024], // 936 t16379
  ["the_pandemonium", "raft", 3074, 2987, 1024], // 3543, 3550
  ["catherby", "sloop", 2796, 3407, 0], // 949 t142
  ["catherby", "skiff", 2796, 3408, 0], // 3461 t6109
  ["catherby", "raft", 2796, 3409, 0], // 948 t17138
  ["port_piscarilius", "sloop", 1845, 3684, 1536], // 1029 t24941
  ["port_piscarilius", "skiff", 1845, 3684, 1536], // 3792 t1105
  ["the_summer_shore", "sloop", 3174, 2361, 512], // 4251 t193
  ["the_summer_shore", "skiff", 3174, 2361, 512], // 3458 t47
  ["ruins_of_unkah", "sloop", 3139, 2821, 0], // 948 t16063
  ["port_roberts", "sloop", 1858, 3307, 1024], // 4290 t18470
  ["port_roberts", "skiff", 1858, 3307, 1024], // 1007 t9081
  ["rellekka", "sloop", 2628, 3711, 1024], // 948 t16012
  ["rellekka", "raft", 2630, 3708, 1024], // 948 t19893
  ["port_tyras", "sloop", 2136, 3115, 0], // 948 t6496
  ["deepfin_point", "sloop", 1923, 2755, 512], // 944 t37
  ["deepfin_point", "skiff", 1923, 2755, 512], // 948 t20633
  ["deepfin_point", "raft", 1923, 2756, 512], // 3980 t76
  ["prifddinas", "sloop", 2158, 3321, 512], // 1030
  ["prifddinas", "skiff", 2158, 3321, 512], // 1031, 936
  ["lunar_isle", "sloop", 2157, 3881, 1536], // 949 t1123
  ["rainbows_end", "sloop", 2350, 2270, 1024], // 941 t74
  ["laguna_aurorae", "sloop", 1209, 2729, 1536], // 1203 t1290
  ["musa_point", "raft", 2964, 3146, 1536], // 3461, 3467; 85480c88 t4838
  ["musa_point", "skiff", 2965, 3147, 1536], // 3451, 3455, 3467; 2280aa37 t10544
  ["musa_point", "sloop", 2966, 3147, 1536], // 8d0903cc t11101, 623cd003 t15106
  ["lands_end", "raft", 1511, 3400, 1536], // 5e7e23e0 t4952, 6f2d0236 t26011
  ["lands_end", "skiff", 1512, 3399, 1536], // f1c93c9e t35834, fa1a85db t9593
  ["void_knights_outpost", "sloop", 2651, 2682, 512], // 3837 t8669
  ["port_khazard", "skiff", 2690, 3162, 0], // 302a5d08 t3779
];

test("boats are put where live puts them, where that is recorded", () => {
  for (const [id, type, x, y, angle] of RECORDED) {
    assert.deepEqual(mooringOf(dockById(id), type), { fineX: x * 128 + 64, fineY: y * 128 + 64, level: 0, angle }, `${type} at ${id}`);
  }
});
