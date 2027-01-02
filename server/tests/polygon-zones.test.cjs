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
const safe = parseWorldZone(require("../docs/agents/grand-exchange-safe-zone.json"));
const square = [[3200, 3200], [3264, 3200], [3264, 3264], [3200, 3264]];
const concave = [...square, [3200, 3224], [3224, 3224], [3224, 3220], [3200, 3220]];

test("polygon errors cannot silently turn a local tag into a global zone", () => {
  for (const value of [
    { polygon: square }, { holes: [square], z: 0 }, { polygon: [], z: 0 },
    { polygon: square, z: 4 }, { polygon: square, z: 0, minX: 1 },
    { polygon: square, z: 0, holes: [square] }, { polygon: square, z: 0, holes: [null] },
    { polygon: [[1, 1], [2, 2], [3, 3]], z: 0 }, { polygon: [[-1, 0], [1, 2], [2, 0]], z: 0 },
  ]) assert.throws(() => parseWorldZone({ ...value, tags: ["safe"] }), WorldDefinitionValidationError);
  assert.ok(zoneContains(parseWorldZone({ tags: ["safe"] }), 1, 1));
});

test("concave outlines, diagonal edges, and reversed winding", () => {
  const polygon = [[0, 0], [8, 0], [8, 8], [4, 4], [0, 8]];
  for (const ring of [polygon, [...polygon].reverse()]) {
    const zone = parseWorldZone({ polygon: ring, z: 1, tags: ["safe"] });
    for (const x of [0, 6, 7]) assert.ok(zoneContains(zone, x, 2));
    assert.ok(!zoneContains(zone, 4, 6));
    assert.ok(zoneContains(zone, 7, 6));
    assert.ok(!zoneContains(zone, 8, 0));
  }
});

test("world load preserves a concave outline in free-land, safe and multi-combat indexes", () => {
  const file = require.resolve("../dist/game/definition/WorldDefinition");
  const previous = require.cache[file], cwd = process.cwd();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "polygon-world-"));
  try {
    fs.mkdirSync(path.join(dir, "data/definitions"), { recursive: true });
    fs.writeFileSync(path.join(dir, "data/definitions/world.json"), JSON.stringify({
      spawn: { x: 3200, y: 3200, z: 0 }, plugins: { FreeToPlay: true },
      zones: [{ polygon: concave, z: 2, tags: ["multi-combat", "safe", "f2p"], _description: "Concave zone" }],
    }));
    process.chdir(dir);
    delete require.cache[file];
    const world = require(file);
    assert.equal(world.hasGlobalWorldTag("safe"), false);
    const copy = world.getWorldDefinition();
    assert.deepEqual(copy.zones, [{ polygon: concave, z: 2, tags: ["multi-combat", "safe", "f2p"], _description: "Concave zone" }]);
    assert.deepEqual(world.parseWorldDefinition(JSON.parse(JSON.stringify(copy))).zones, copy.zones);
    copy.zones[0].polygon[0][0] = 0;
    assert.deepEqual(world.getWorldDefinition().zones[0].polygon, concave);
    assert.equal(world.WORLD_ZONE_BOUNDARIES.safe.length, 1);
    assert.equal(world.WORLD_ZONE_BOUNDARIES.safe[0].inside(new core.Location(3224, 3221, 1)), false);
    for (const [x, inside] of [[3199, false], [3200, false], [3220, false], [3223, false], [3224, true], [3264, false]]) {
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

test("PvP area intersection excludes a polygon's notch and other planes", t => {
  const { Wilderness } = require("../dist/game/content/wilderness/Wilderness");
  const { WORLD_ZONE_BOUNDARIES: zones, polygonBoundary } = core.WorldDefinition;
  const previous = zones.pvp;
  t.after(() => { zones.pvp = previous; });
  zones.pvp = [polygonBoundary(parseWorldZone({ polygon: concave, z: 2, tags: ["pvp"] }))];
  assert.equal(Wilderness.intersectsArea(3200, 3223, 3220, 3223, 2), false);
  assert.equal(Wilderness.intersectsArea(3200, 3224, 3220, 3223, 2), true);
  assert.equal(Wilderness.intersectsArea(3200, 3224, 3220, 3223, 1), false);
  assert.equal(Wilderness.isGeographicPvp(new core.Location(3224, 3221, 2)), true);
});

test("the map editor receives native polygons and saves them without the runtime index", t => {
  const { Server } = require("../dist/Server");
  const { commitMapEdit } = require("../plugins/world/MapEditFiles");
  const { ContentApi } = require("../dist/net/http/ContentApi");
  const production = Server.PRODUCTION, cwd = process.cwd();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "polygon-editor-"));
  t.after(() => {
    Server.PRODUCTION = production;
    ContentApi.clear();
    process.chdir(cwd);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  Server.PRODUCTION = false;
  require("../plugins/world/EditModeApi.plugin").register({
    core, registerContentEndpoint: (name, handler) => ContentApi.register(name, handler),
  });
  const { zones } = JSON.parse(ContentApi.resolve("GET", "/api/world").body);
  const polygon = zones.find(zone => zone.polygon);
  assert.ok(polygon && polygon._description);
  assert.deepEqual(zones, core.WorldDefinition.getWorldDefinition().zones);
  fs.mkdirSync(path.join(dir, "data/definitions"), { recursive: true });
  fs.writeFileSync(path.join(dir, "data/definitions/world.json"), JSON.stringify({ spawn: { x: 3200, y: 3200, z: 0 }, zones: [] }));
  process.chdir(dir);
  commitMapEdit(new Map([["definitions/map-zones.json", JSON.stringify(zones)]]));
  assert.deepEqual(core.WorldDefinition.parseWorldDefinition(core.WorldDefinition.readWorldConfig()).zones, zones);
});

test("Grand Exchange safe zone matches every platform tile and keeps the steps outside", () => {
  const hotspot = spots.wildernessHotspots(core.WorldDefinition).find(s => s.id === exchange.id);
  const widths = [[17,6], [16,8], [15,10], [14,12], [13,13], [12,14], [10,15], [8,16], [6,17]];
  for (let x = 3140; x <= 3190; x++) for (let y = 3465; y <= 3515; y++) {
    const tiled = widths.some(([w, h]) => x >= 3165-w && x < 3165+w && y >= 3490-h && y < 3490+h);
    assert.equal(zoneContains(safe, x, y), tiled, `${x},${y}`);
    if (tiled) assert.ok(hotspotContainsLocation(hotspot, { x, y, z: 0 }));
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
  const length = zones.pvp.length, safeLength = zones.safe.length;
  t.after(() => {
    zones.pvp.length = length;
    zones.safe.length = safeLength;
    Plans.reset();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  zones.pvp.push(new core.Boundary(3140, 3190, 3465, 3515, 0));
  const { queries } = require("../plugins/player-sdk/plan/pvp/World.PlanPvp").server().client;
  const platform = { x: 3181, y: 3490, z: 0 };
  const oneTile = { z: 0, minY: 3490, rows: [[[3181, 3181]]] };
  const sdk = { client: { queries: { wildernessTile: tile => queries.wildernessTile(tile), tileBlocked: () => false } },
    data: { cache: { water: () => false } } };
  assert.deepEqual(polygonSpawns(oneTile, 1, sdk), [platform]);
  zones.safe.push(core.WorldDefinition.polygonBoundary(safe));
  assert.throws(() => polygonSpawns(oneTile, 1, sdk), /valid PvP tiles/);
  assert.ok(queries.wildernessTile({ ...platform, x: 3182 }));

  const { wander } = require("../plugins/bots/bot-scripts/pvp-fighter/Movement.BotScripts");
  const read = { self: () => null, moving: () => false, teleporting: () => false,
    location: () => ({ ...platform, x: 3182 }), nearbyPlayers: () => [] };
  const bounds = { minX: 3181, maxX: 3181, minY: 3490, maxY: 3490, wilderness: true };
  sdk.client.read = read;
  sdk.client.write = { walk: () => assert.fail("wandered onto the safe platform") };
  assert.equal(wander(sdk, {}, bounds, 0), false);

  Plans._state.file = path.join(dir, "bot-plans.json");
  const row = { script: "pvp_fighter", params: { hotspot: exchange.id }, count: 84, spawnHotspot: exchange.id };
  assert.throws(() => Plans.normalize({ id: "bad", rows: [{ ...row, spawnHotspot: "missing" }] }), /Unknown polygon/);
  Plans.save({ id: "exchange", rows: [row] }, { scripts: new Set([row.script]) });
  const spawns = [];
  const run = Plans.deploy("exchange", { deploy: ({ location }) => ({ spawned: ["Fighter" + spawns.push(location)] }) });
  assert.deepEqual(run.problems, []);
  assert.equal(run.bots.length, 84);
  assert.deepEqual(Plans.preview("exchange").rows[0].where, { x: exchange.x, y: exchange.y, z: 0 });
  assert.equal(new Set(spawns.map(t => t.x + "," + t.y)).size, 84);
  for (const { x, y, z } of spawns) {
    assert.ok(!zoneContains(safe, x, y));
    assert.ok(!RegionManager.blocked(new core.Location(x, y, z)));
  }

  const Triggers = require("../plugins/player-sdk/plan/Triggers.PlayerSdk");
  const trigger = { id: "fill-areas" };
  const waiting = Plans.deploy("exchange", { trigger });
  const pending = Plans.triggered().find(r => r.name === waiting.instance);
  const errors = [];
  const context = () => Triggers._test.context({
    S: { log: (_, detail) => errors.push(detail.error) }, trigger, run: pending,
    deps: { activityOf: () => null, deployBots: ({ location }) => ({ spawned: ["Guard" + spawns.push(location)] }) },
  });
  const pass = context();
  spawns.length = 0;
  for (let i = 0; i < 20; i++) assert.ok(pass.deploy({ row: 0 }));
  assert.equal(new Set(spawns.map(t => t.x + "," + t.y)).size, 20);
  assert.ok(spawns.every(t => queries.wildernessTile(t) && !RegionManager.blocked(new core.Location(t.x, t.y, t.z))));
  const at = { x: 3250, y: 3250, z: 0 };
  pass.deploy({ at });
  assert.deepEqual(spawns.at(-1), at);
  zones.pvp.length = length;
  assert.equal(context().deploy({ row: 0 }), null);
  assert.match(errors.at(-1), /valid PvP tiles/);
  assert.equal(spawns.length, 21);
});
