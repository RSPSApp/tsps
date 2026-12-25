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
/** The hooks CornerCutter attached: "login" (the player login) and custom events by name. */
const hooks = { login: [], events: new Map() };
/** Tasks submitted to the TaskManager, run by `tickTasks`. */
let tasks = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = { ...PluginManager.getCoreApi(), TaskManager: { submit: (task) => tasks.push(task) } };
  const api = {
    core,
    onCustomEvent: (name, handler) => hooks.events.set(name, [...(hooks.events.get(name) ?? []), handler]),
    onPlayerLogin: (handler) => hooks.login.push(handler),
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
    perks, gained: [], location: new Location(3200, 3200, 0), shod, registered: true,
    isPlayer: () => true, isRegistered: () => player.registered,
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

/** One game tick of the submitted tasks: each CountdownTask here is due after one tick. */
function tickTasks() {
  const due = tasks;
  tasks = [];
  for (const task of due) task.execute();
}

test("a Grid Master character's greaves pay again after a logout and a new login", () => {
  // Grid Master characters are not league characters, so they never get `league:login`: the
  // watch must start from the player login, or the greaves stop paying after the first logout.
  const player = runner();
  tasks = [];
  for (const login of hooks.login) login({ player });
  assert.equal(CornerCutter.runs.runners.has(player), true, "watched from the login");
  for (let tick = 0; tick < 11; tick++) {
    player.location = new Location(player.location.getX() + (tick === 0 ? 0 : 2), 3200, 0);
    tickTasks();
  }
  assert.deepEqual(player.gained, [76]);

  // Logout: the watch ends; the next login (a new Player, as a relog loads one) is watched again.
  player.registered = false;
  tickTasks();
  assert.equal(CornerCutter.runs.runners.has(player), false);
  const relogged = runner();
  for (const login of hooks.login) login({ player: relogged });
  for (let tick = 0; tick < 11; tick++) {
    relogged.location = new Location(relogged.location.getX() + (tick === 0 ? 0 : 2), 3200, 0);
    tickTasks();
  }
  assert.deepEqual(relogged.gained, [76]);
});

test("a login without the perk, or on a second hook, starts no watch", () => {
  assert.equal(hooks.login.length, 1, "the watch listens to the player login");
  const player = runner([]);
  tasks = [];
  for (const login of hooks.login) login({ player });
  assert.equal(CornerCutter.runs.runners.has(player), false);
  assert.equal(tasks.length, 0);
  const owner = runner();
  for (const login of hooks.login) login({ player: owner });
  for (const unlocked of hooks.events.get("league:relic-unlocked") ?? []) unlocked({ player: owner });
  assert.equal(tasks.length, 1, "one watch per player, however many events start it");
});
