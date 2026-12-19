// Run after `yarn build`: node --test tests/hunter-area-spawns.test.cjs
//
// Issue 6898: the hunter areas north of Falador (added to OSRS on 11 November 2026), east of the Al Kharid mine and
// west of Musa Point had no creatures. They stand on the Wiki's spawn tiles and wander as far as they do live
// (docs/npc-spawn-captures.md).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");

const spawns = require("../data/definitions/npc-spawns.json");

const FALADOR = { where: "north of Falador", minX: 2970, maxX: 3005, minY: 3390, maxY: 3420 };
const AL_KHARID = { where: "east of the Al Kharid mine", minX: 3305, maxX: 3340, minY: 3280, maxY: 3315 };
const MUSA_POINT = { where: "west of Musa Point", minX: 2840, maxX: 2900, minY: 3130, maxY: 3185 };

const CREATURES = [
  { area: FALADOR, name: "Copper longtail", id: 5552, radius: 10, tiles: ["2981,3406", "2983,3401", "2985,3405", "2988,3401", "2988,3409", "2991,3404"] },
  { area: FALADOR, name: "Ruby harvest", id: 5556, radius: 10, tiles: ["2985,3401", "2985,3409", "2988,3405", "2991,3407", "2994,3400", "2994,3403"] },
  { area: AL_KHARID, name: "Golden warbler", id: 5551, radius: 10, tiles: ["3321,3294", "3321,3298", "3323,3295", "3323,3301", "3325,3302", "3326,3294", "3327,3298"] },
  { area: MUSA_POINT, name: "Crimson swift", id: 5549, radius: 9, tiles: ["2882,3172", "2882,3175", "2884,3173", "2886,3172", "2886,3175"] },
  { area: MUSA_POINT, name: "Tropical wagtail", id: 5548, radius: 9, tiles: ["2851,3147", "2852,3149", "2854,3143", "2855,3148", "2857,3144", "2860,3149", "2861,3146"] },
];

let CacheDefinitions;
before(async () => {
  require("../dist/Server").Server.installProductionPathResolver();
  await require("../dist/game/cache/CachePipeline").CachePipeline.initialize(path.resolve(__dirname, ".."));
  ({ CacheDefinitions } = require("../dist/game/cache/CacheDefinitions"));
});

for (const { area, name, id, radius, tiles } of CREATURES) {
  test(`${tiles.length} ${name} spawns stand ${area.where}`, () => {
    const here = spawns.filter((s) => s.id === id && s.x >= area.minX && s.x <= area.maxX && s.y >= area.minY && s.y <= area.maxY && !s.level);
    assert.deepEqual(here.map((s) => `${s.x},${s.y}`).sort(), tiles);
    assert.deepEqual([...new Set(here.map((s) => s.wanderRadius))], [radius]);
    assert.equal(CacheDefinitions.getNpc(id).name, name);
  });
}
