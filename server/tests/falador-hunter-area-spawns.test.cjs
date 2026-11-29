// Run after `yarn build`: node --test tests/falador-hunter-area-spawns.test.cjs
//
// Issue 6898: the hunter area north of Falador, added to OSRS on 11 November 2026, had no creatures. Its six
// copper longtails and six ruby harvests stand on the Wiki's spawn tiles and wander as far as they do live
// (docs/npc-spawn-captures.md).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");

const spawns = require("../data/definitions/npc-spawns.json");

const AREA = [
  { name: "Copper longtail", id: 5552, radius: 9, tiles: ["2981,3406", "2983,3401", "2985,3405", "2988,3401", "2988,3409", "2991,3404"] },
  { name: "Ruby harvest", id: 5556, radius: 10, tiles: ["2985,3401", "2985,3409", "2988,3405", "2991,3407", "2994,3400", "2994,3403"] },
];

let CacheDefinitions;
before(async () => {
  require("../dist/Server").Server.installProductionPathResolver();
  await require("../dist/game/cache/CachePipeline").CachePipeline.initialize(path.resolve(__dirname, ".."));
  ({ CacheDefinitions } = require("../dist/game/cache/CacheDefinitions"));
});

for (const { name, id, radius, tiles } of AREA) {
  test(`six ${name} spawns stand north of Falador`, () => {
    const here = spawns.filter((s) => s.id === id && s.x >= 2970 && s.x <= 3005 && s.y >= 3390 && s.y <= 3420 && !s.level);
    assert.deepEqual(here.map((s) => `${s.x},${s.y}`).sort(), tiles);
    assert.deepEqual([...new Set(here.map((s) => s.wanderRadius))], [radius]);
    assert.equal(CacheDefinitions.getNpc(id).name, name);
  });
}
