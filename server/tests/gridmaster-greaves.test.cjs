// The Sage's greaves on Grid Master (Wiki "Sage's greaves"): its own running XP. The rest of the
// greaves and Corner Cutter's finds are league-relics-greaves.test.cjs.
// Run after `yarn build`: node --test tests/gridmaster-greaves.test.cjs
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

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = { ...PluginManager.getCoreApi(), TaskManager: { submit() {} } };
  const api = {
    core, onCustomEvent() {},
    emitCustomEvent: (name, payload) => {
      if (name === "gridmaster:relics") payload.keys = payload.player.perks;
    },
  };
  require("../plugins/modes/leaguerelics/Common.LeagueRelics").init(api);
  require("../plugins/modes/leaguerelics/Hotfoot.LeagueRelics")(api);
  CornerCutter = require("../plugins/modes/leaguerelics/CornerCutter.LeagueRelics");
  CornerCutter(api);
});

function runner(perks = ["corner-cutter"], shod = true) {
  const player = {
    perks, gained: [], location: new Location(3200, 3200, 0), shod,
    isPlayer: () => true, isRegistered: () => true,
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

test("on Grid Master every tenth running tick in the greaves pays 10 + two thirds of the Agility level", () => {
  const player = runner();
  CornerCutter.runs.watch(player);
  run(player, 0);
  for (let tick = 0; tick < 9; tick++) run(player, 2);
  for (let tick = 0; tick < 5; tick++) run(player, 1);
  assert.deepEqual(player.gained, [], "walking does not count");
  run(player, 2);
  assert.deepEqual(player.gained, [76]);
  player.shod = false;
  for (let tick = 0; tick < 20; tick++) run(player, 2);
  assert.deepEqual(player.gained, [76]);
});
