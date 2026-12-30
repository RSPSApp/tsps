process.env.DISABLE_PLAYER_BOTS = "1";
// Run after `yarn build`: node --test tests/east-ardougne-door-sides.test.cjs
//
// The East Ardougne house doors: 11719 (north wall) and 11720 (south wall), with the cache's second pair at
// 3378,5929 and 3378,5928. Each door stands on the street side of its wall and opens into the small room behind
// it: at 2674,3305 (face 1, north) the room is 2673-2676 x 3306-3310, and at 2674,3304 (face 3, south) it is
// 2673-2675 x 3299-3303. So the room tile is inside (no pick needed) and the street tile is outside (locked).
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, describe, test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { PluginManager } = require("../dist/plugins/PluginManager");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const Doors = require("../plugins/objects/Doors.plugin");
const Thieving = require("../plugins/skills/Thieving.plugin");
const LockedDoors = require("../plugins/skills/thieving/LockedDoors.Thieving")._test;

const core = PluginManager.getCoreApi();
const savedHooks = {
  before: PluginManager.beforeObjectInteractionHooks,
  named: PluginManager.objectHooksByName,
  byId: PluginManager.objectHooksById,
  generic: PluginManager.objectInteractionHooks,
  custom: PluginManager.customEventHooks,
};
const placed = new Map();

/** The four East Ardougne placements and the room/street tiles either side of each wall (from the cache map). */
const SIDES = {
  "11719,2674,3305,0": { inside: [2674, 3306], outside: [2674, 3305] },
  "11720,2674,3304,0": { inside: [2674, 3303], outside: [2674, 3304] },
  "11719,3378,5929,0": { inside: [3378, 5930], outside: [3378, 5929] },
  "11720,3378,5928,0": { inside: [3378, 5927], outside: [3378, 5928] },
};
const PLACEMENTS = [...LockedDoors.DOORS]
  .filter(([key]) => Object.hasOwn(SIDES, key))
  .map(([key, row]) => {
    const [id, x, y, z] = key.split(",").map(Number);
    return { key, id, x, y, z, ...row };
  });

before(async () => {
  assert.equal(PLACEMENTS.length, 4, "the four East Ardougne placements are in the door table");
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const door of PLACEMENTS) {
    core.RegionManager.loadMapFiles(door.x, door.y);
    const object = core.MapObjects.get(door.id, new core.Location(door.x, door.y, door.z), null);
    assert.ok(object, `the map cache places door ${door.id} at ${door.x},${door.y},${door.z}`);
    placed.set(door.key, object);
  }
  PluginManager.beforeObjectInteractionHooks = [];
  PluginManager.objectHooksByName = new Map();
  PluginManager.objectHooksById = new Map();
  PluginManager.objectInteractionHooks = [];
  PluginManager.customEventHooks = new Map();
  Doors.register({ ...PluginManager.createApi("Doors"), onServerStartup() {}, onRegionLoaded() {} });
  Thieving.register(PluginManager.createApi("Thieving"));
});

after(() => {
  PluginManager.beforeObjectInteractionHooks = savedHooks.before;
  PluginManager.objectHooksByName = savedHooks.named;
  PluginManager.objectHooksById = savedHooks.byId;
  PluginManager.objectInteractionHooks = savedHooks.generic;
  PluginManager.customEventHooks = savedHooks.custom;
  LockedDoors.setRandom(null);
});

function actor(tile, { thieving = 99 } = {}) {
  const player = new Player(null, new core.Location(tile[0], tile[1], 0));
  player.setIndex(82000 + Math.floor(Math.random() * 10000));
  player.setUsername("east-ardougne-door-test");
  player.setRegistered(true);
  player.setNeedsPlacement(false);
  player.packets = [];
  player.getPacketSender = () => new Proxy({}, { get: (_, name) => (...args) => { player.packets.push([name, ...args]); } });
  const skills = player.getSkillManager();
  skills.setMaxLevels(core.Skill.THIEVING, thieving, false);
  skills.setCurrentLevel(core.Skill.THIEVING, thieving, false);
  skills.setMaxLevels(core.Skill.HITPOINTS, 10, false);
  skills.addExperiences = (skill, amount) => { (player.xp ??= []).push([skill, amount]); };
  player.messages = [];
  player.sendMessage = (text) => player.messages.push(text);
  return player;
}

function click(player, door, option, ticks = 9) {
  const object = placed.get(door.key);
  const clickType = core.ObjectDefinition.forId(door.id).getInteractions().indexOf(option) + 1;
  assert.ok(clickType > 0, `the cache definition offers ${option}`);
  const location = object.getLocation();
  new ObjectActionPacketListener().executeAction(player, object.getId(), location.getX(), location.getY(), clickType);
  run(player, ticks);
}

function run(player, ticks) {
  for (let tick = 0; tick < ticks; tick++) {
    core.World.processCycle = (core.World.processCycle + 1) & 0x7fffffff;
    player.setNeedsPlacement(false);
    core.TaskManager.process();
    player.getMovementQueue().beginCycle();
    player.getMovementQueue().process();
    core.TaskManager.processWalkTo(player.getIndex());
  }
}

const passable = (door) => core.RegionManager.canMove(door.outside[0], door.outside[1], door.inside[0], door.inside[1], door.z, 1, 1, null);
const settle = () => {
  for (let i = 0; i < 600; i++) {
    core.World.processCycle = (core.World.processCycle + 1) & 0x7fffffff;
    core.TaskManager.process();
  }
};

describe("the East Ardougne house doors", { concurrency: false }, () => {
  test("each door's room is inside and the street is outside", () => {
    const sides = Object.fromEntries(PLACEMENTS.map(({ key, inside, outside }) => [key, { inside, outside }]));
    assert.deepEqual(sides, SIDES);
  });

  test("Open from the street says the door is locked; Pick-lock picks it and pays its XP", () => {
    for (const door of PLACEMENTS) {
      const sides = SIDES[door.key];
      const opener = actor(sides.outside);
      click(opener, door, "Open");
      assert.equal(opener.messages.at(-1), "The door is locked.", door.key);
      assert.equal(passable({ ...door, ...sides }), false, door.key);
      settle();

      LockedDoors.setRandom(() => 0);
      const picker = actor(sides.outside);
      click(picker, door, "Pick-lock");
      LockedDoors.setRandom(null);
      assert.ok(picker.messages.includes("You manage to pick the lock."), door.key);
      assert.deepEqual(picker.xp, [[core.Skill.THIEVING, door.door.xp]], door.key);
      assert.equal(passable({ ...door, ...sides }), true, `${door.key} opens for travel`);
      settle();
    }
  });

  test("from the room the door just opens, with no pick and no XP", () => {
    for (const door of PLACEMENTS) {
      const sides = SIDES[door.key];
      LockedDoors.setRandom(() => 0.9999);
      const picker = actor(sides.inside);
      click(picker, door, "Pick-lock");
      LockedDoors.setRandom(null);
      assert.equal(picker.xp, undefined, door.key);
      assert.ok(picker.messages.includes("The door is already unlocked."), door.key);
      assert.equal(passable({ ...door, ...sides }), true, door.key);
      settle();

      const opener = actor(sides.inside);
      click(opener, door, "Open");
      assert.equal(opener.messages.includes("The door is locked."), false, door.key);
      assert.equal(passable({ ...door, ...sides }), true, door.key);
      settle();
    }
  });
});
