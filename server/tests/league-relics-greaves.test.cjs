// Corner Cutter's Sage's greaves and doubled finds (Wiki "Sage's greaves", "Corner Cutter").
// Run after `yarn build`: node --test tests/league-relics-greaves.test.cjs
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Location } = require("../dist/game/model/Location");
const RELICS = require("../plugins/modes/data/league-relics.json");

let core;
let CornerCutter;
let league = 5;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = { ...PluginManager.getCoreApi(), TaskManager: { submit() {} } };
  const api = {
    core, onCustomEvent() {}, onPlayerLogin() {},
    emitCustomEvent: (name, payload) => {
      if (name === "league:profile") payload.league = league;
    },
  };
  require("../plugins/modes/leaguerelics/Common.LeagueRelics").init(api);
  require("../plugins/modes/leaguerelics/Hotfoot.LeagueRelics")(api);
  CornerCutter = require("../plugins/modes/leaguerelics/CornerCutter.LeagueRelics");
  CornerCutter(api);
});

/** A Raging Echoes character, with Corner Cutter (its tier 2, first choice) unless `owns` is false. */
function runner(owns = true, shod = true) {
  const player = {
    gained: [], location: new Location(3200, 3200, 0), shod,
    isPlayer: () => true, isRegistered: () => true,
    getAttribute: (key) => (key === "league:relics" && owns ? { 1: 1 } : {}),
    getLocation: () => player.location,
    getEquipment: () => ({ contains: (id) => player.shod && id === RELICS.effects.cornerCutter.greaves }),
    getSkillManager: () => ({ getMaxLevel: () => 99, addExperiences: (skill, amount) => player.gained.push(amount) }),
  };
  return player;
}

function run(player, tiles) {
  player.location = new Location(player.location.getX() + tiles, 3200, 0);
  CornerCutter.runs.tick(player);
}

test("every tenth running tick in the greaves pays 0.66 of the Agility level", () => {
  const player = runner();
  CornerCutter.runs.watch(player);
  run(player, 0);
  for (let tick = 0; tick < 9; tick++) run(player, 2);
  for (let tick = 0; tick < 5; tick++) run(player, 1);
  assert.deepEqual(player.gained, [], "walking does not count");
  run(player, 2);
  assert.deepEqual(player.gained, [65]);
  player.shod = false;
  for (let tick = 0; tick < 20; tick++) run(player, 2);
  assert.deepEqual(player.gained, [65]);
});

test("Trickster's greaves pay two thirds of the Agility level, Trailblazer Reloaded's formula", () => {
  league = 4;
  try {
    const player = runner();
    player.getAttribute = (key) => (key === "league:relics" ? { 0: 3 } : {});
    CornerCutter.runs.watch(player);
    run(player, 0);
    for (let tick = 0; tick < 10; tick++) run(player, 2);
    assert.deepEqual(player.gained, [66]);
  } finally {
    league = 5;
  }
});

test("without Corner Cutter nothing watches", () => {
  const player = runner(false);
  CornerCutter.runs.watch(player);
  assert.equal(CornerCutter.runs.runners.has(player), false);
});

test("pyramid tops, Hallowed marks, Brimhaven vouchers and Prifddinas shards come doubled", () => {
  const player = runner();
  const find = (course, name) => {
    const request = { player, course, itemId: core.ItemIdentifiers[name], amount: 1 };
    CornerCutter.courseItem(request);
    return request.amount;
  };
  assert.equal(find("agility-pyramid", "PYRAMID_TOP"), 2);
  assert.equal(find("prifddinas", "CRYSTAL_SHARD"), 2);
  assert.equal(find("wyrm-basic", "TERMITES"), 1);
  const points = (minigame) => { const request = { player, minigame, points: 5 }; CornerCutter.minigamePoints(request); return request.points; };
  assert.equal(points("hallowed-sepulchre"), 10);
  assert.equal(points("brimhaven-vouchers"), 10);
  assert.equal(points("brimhaven-agility-arena"), 5, "the tickets, and the tasks that count them, are not doubled");
  assert.equal(points("pest-control"), 5);
});

test("the greaves are the cache's Searing boots under their live name, given by Corner Cutter and Trickster", () => {
  const items = require("../data/definitions/custom-items.json");
  const greaves = items.find((row) => row.id === RELICS.effects.cornerCutter.greaves);
  assert.equal(greaves.objType.name, "Sage's greaves");
  const base = core.CacheDefinitions.getItem(greaves.baseItemId);
  assert.equal(base.name, "Searing boots");
  assert.equal(base.examine, greaves.objType.examine);
  const granting = JSON.stringify(RELICS.leagues);
  for (const key of ["corner-cutter", "trickster"]) assert.match(granting, new RegExp(`"key":"${key}"[^}]*"grants":\\[${greaves.id}\\]`), key);
});
