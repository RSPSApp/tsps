// Run: node --test tests/player-sdk-sea-hazards.test.cjs
//
// The hazardous waters the sea planner keeps out of (plugins/player-sdk/data/SeaHazards.PlayerSdk.js) are read from the scenery the
// client's map draws on them. The game's own damage areas are used here only to check that reading, never by the planner.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const path = require("node:path");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../src/main/typescript/elvarg/game/cache/CachePipeline");
const { readTemplateRegion } = require("../src/main/typescript/elvarg/game/collision/TemplateRegionData");
const SeaHazards = require("../plugins/player-sdk/data/SeaHazards.PlayerSdk");
const { AREAS, areaAt } = require("../plugins/skills/sailing/hazards/Areas.Hazards");

before(() => CachePipeline.initialize(path.join(__dirname, "..")));

/**
 * The least share of each area's water its scenery marks, and the most it marks beyond (as a share of the area). Scalding waters have
 * bare patches, storms are scattered clouds, and the game's area off Crandor is small and drawn wider than its rocks on some sides.
 */
const LEAST = { stormy: 0.8, scalding: 0.75, jagged: 0.8 };
const BEYOND = { jagged: 0.2 };

test("the scenery marks nearly all of every hazard's water, and little beyond it", () => {
  const met = new Set();
  for (const { hazard, bounds } of AREAS) {
    let inside = 0, marked = 0, outside = 0, wrong = 0;
    for (let x = bounds.minX - 40; x <= bounds.maxX + 40; x += 5) {
      for (let y = bounds.minY - 40; y <= bounds.maxY + 40; y += 5) {
        const area = areaAt(x + 0.5, y + 0.5);
        const drawn = SeaHazards.isHazardous(readTemplateRegion, x, y);
        if (area?.hazard === hazard) { inside++; if (drawn) marked++; }
        else if (!area) { outside++; if (drawn) wrong++; }
      }
    }
    met.add(hazard);
    assert.ok(marked / inside >= (LEAST[hazard] ?? 0.92), `${hazard}: ${marked} of ${inside} tiles marked`);
    assert.ok(wrong / inside <= (BEYOND[hazard] ?? 0.08), `${hazard}: ${wrong} tiles marked beyond ${inside}, of ${outside}`);
  }
  assert.equal(met.size, 10, "every hazard the game has");
});

test("open sea and the land are not marked", () => {
  for (const [x, y] of [[3069, 2970], [2835, 3418], [3222, 3218]]) assert.equal(SeaHazards.isHazardous(readTemplateRegion, x, y), false, `${x},${y}`);
});
