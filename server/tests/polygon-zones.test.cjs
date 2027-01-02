"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { core } = require("./helpers/sdk-core.cjs");
const { parseWorldZone, zoneContains, WorldDefinitionValidationError } = core.WorldDefinition;
const spots = require("../plugins/areas/wilderness/Hotspots.Wilderness");
const { hotspotContainsLocation, polygonSpawns } = require("../plugins/player-sdk/plan/pvp/Hotspots.PlanPvp");
const exchange = require("../plugins/areas/wilderness/hotspots.json").find(s => s.id === "grand_exchange");
function platformZone() {
  assert.ok(exchange, "Grand Exchange hotspot must be present");
  return parseWorldZone({ polygon: exchange.holes[0], tags: ["safe"], z: 0 });
}
const square = [[3200, 3200], [3264, 3200], [3264, 3264], [3200, 3264]];
const cutout = [[3220, 3220], [3224, 3220], [3224, 3224], [3220, 3224]];

test("polygon errors cannot silently turn a local tag into a global zone", () => {
  for (const value of [
    { polygon: square }, { holes: [square], z: 0 }, { polygon: [], z: 0 },
    { polygon: square, z: 4 }, { polygon: square, z: 0, minX: 1 },
    { polygon: square, z: 0, holes: [square] }, { polygon: square, z: 0, holes: [null] },
    { polygon: [[1, 1], [2, 2], [3, 3]], z: 0 }, { polygon: [[-1, 0], [1, 2], [2, 0]], z: 0 },
  ]) assert.throws(() => parseWorldZone({ ...value, tags: ["safe"] }), WorldDefinitionValidationError);
  assert.ok(zoneContains(parseWorldZone({ tags: ["safe"] }), 1, 1));
});

test("concave outlines, diagonal edges, overlapping holes and reversed winding", () => {
  const polygon = [[0, 0], [8, 0], [8, 8], [4, 4], [0, 8]];
  const holes = [[[1, 1], [4, 1], [4, 3], [1, 3]], [[3, 1], [6, 1], [6, 3], [3, 3]]];
  for (const ring of [polygon, [...polygon].reverse()]) {
    const zone = parseWorldZone({ polygon: ring, holes, z: 1, tags: ["safe"] });
    for (const x of [0, 6, 7]) assert.ok(zoneContains(zone, x, 2));
    for (const x of [1, 2, 3, 4, 5]) assert.ok(!zoneContains(zone, x, 2));
    assert.ok(!zoneContains(zone, 4, 6));
    assert.ok(zoneContains(zone, 7, 6));
    assert.ok(!zoneContains(zone, 8, 0));
  }
});

test("world load preserves the hole in free-land, safe and multi-combat indexes", () => {
  const file = require.resolve("../dist/game/definition/WorldDefinition");
  const previous = require.cache[file], cwd = process.cwd();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "polygon-world-"));
  try {
    fs.mkdirSync(path.join(dir, "data/definitions"), { recursive: true });
    fs.writeFileSync(path.join(dir, "data/definitions/world.json"), JSON.stringify({
      spawn: { x: 3200, y: 3200, z: 0 }, plugins: { FreeToPlay: true },
      zones: [{ polygon: square, holes: [cutout], z: 2, tags: ["multi-combat", "safe", "f2p"] }],
    }));
    process.chdir(dir);
    delete require.cache[file];
    const world = require(file);
    assert.equal(world.hasGlobalWorldTag("safe"), false);
    for (const [x, inside] of [[3199, false], [3200, true], [3220, false], [3223, false], [3224, true], [3264, false]]) {
      const tile = new core.Location(x, 3221, 2);
      assert.equal(world.isMembersArea(x, 3221), !inside);
      assert.equal(world.WORLD_ZONE_BOUNDARIES.safe.some(b => b.inside(tile)), inside);
      assert.equal(world.isMultiCombatZone(tile), inside);
      assert.equal(world.isMultiCombatZone(new core.Location(x, 3221, 0)), false);
    }
  } finally {
    process.chdir(cwd);
    require.cache[file] = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Grand Exchange hole matches every platform tile and keeps the steps outside", () => {
  const safe = platformZone();
  const hotspot = spots.wildernessHotspots(core.WorldDefinition).find(s => s.id === exchange.id);
  const widths = [[17,6], [16,8], [15,10], [14,12], [13,13], [12,14], [10,15], [8,16], [6,17]];
  for (let x = 3140; x <= 3190; x++) for (let y = 3465; y <= 3515; y++) {
    const tiled = widths.some(([w, h]) => x >= 3165-w && x < 3165+w && y >= 3490-h && y < 3490+h);
    assert.equal(zoneContains(safe, x, y), tiled, `${x},${y}`);
    if (tiled) assert.equal(hotspotContainsLocation(hotspot, { x, y, z: 0 }), false);
  }
  assert.ok(hotspotContainsLocation(hotspot, { x: 3182, y: 3490, z: 0 }));
  assert.ok(!hotspotContainsLocation(hotspot, { x: 3182, y: 3490, z: 1 }));
  const sdk = { client: { queries: { wildernessTile: t => t.x !== 3182, tileBlocked: (_, t) => t.y === 3490 } },
    data: { cache: { water: t => t.x === 3183 } } };
  const tiles = polygonSpawns(hotspot.area, 100, sdk);
  assert.equal(new Set(tiles.map(t => t.x + "," + t.y)).size, 100);
  assert.ok(tiles.every(t => hotspotContainsLocation(hotspot, t) && t.x !== 3182 && t.y !== 3490 && t.x !== 3183));
  sdk.client.queries.wildernessTile = () => false;
  assert.throws(() => polygonSpawns(hotspot.area, 1, sdk), /valid PvP tiles/);
});

test("a plan deploys fighters on open PvP ground around the Exchange using real map collision", async t => {
  const { CachePipeline } = require("../dist/game/cache/CachePipeline");
  const { RegionManager } = require("../dist/game/collision/RegionManager");
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  RegionManager.init();
  const { WORLD_ZONE_BOUNDARIES: zones } = core.WorldDefinition;
  const Plans = require("../plugins/player-sdk/plan/Plans.PlayerSdk");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "polygon-plan-"));
  const length = zones.pvp.length;
  t.after(() => {
    zones.pvp.length = length;
    Plans.reset();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  zones.pvp.push(new core.Boundary(3140, 3190, 3465, 3515, 0));
  Plans._state.file = path.join(dir, "bot-plans.json");
  const safe = platformZone();
  const row = { script: "pvp_fighter", params: { hotspot: exchange.id }, count: 84, spawnHotspot: exchange.id };
  assert.throws(() => Plans.normalize({ id: "bad", rows: [{ ...row, spawnHotspot: "missing" }] }), /Unknown polygon/);
  Plans.save({ id: "ring", rows: [row] }, { scripts: new Set([row.script]) });
  const spawns = [];
  const run = Plans.deploy("ring", { deploy: ({ location }) => ({ spawned: ["Ring" + spawns.push(location)] }) });
  assert.deepEqual(run.problems, []);
  assert.equal(run.bots.length, 84);
  assert.deepEqual(Plans.preview("ring").rows[0].where, { x: exchange.x, y: exchange.y, z: 0 });
  assert.equal(new Set(spawns.map(t => t.x + "," + t.y)).size, 84);
  for (const { x, y, z } of spawns) {
    assert.ok(!zoneContains(safe, x, y));
    assert.ok(!RegionManager.blocked(new core.Location(x, y, z)));
  }
});
