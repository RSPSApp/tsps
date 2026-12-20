// Run after `yarn build`: node --test tests/gridmaster-account.test.cjs
// A Grid Master character's start (Wiki "Grid Master" and "Update:Grid Master - Out Today!").
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { Item } = require("../dist/game/model/Item");
const { Location } = require("../dist/game/model/Location");
const { Skill } = require("../dist/game/model/Skill");
const { SkillManager } = require("../dist/game/content/skill/SkillManager");
// The character's own units; the grid's, which the mode also attaches, have their own tests.
const Common = require("../plugins/modes/gridmaster/Common.GridMaster");
const Grid = require("../plugins/modes/gridmaster/Grid.GridMaster");
const Account = require("../plugins/modes/gridmaster/Account.GridMaster");

const hooks = { events: [], persisted: [] };
let worldProfile = null;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  Grid.sync = () => {}; // sends the grid to the client
  Grid.beginTutorial = () => {}; // gridmaster-play covers the complete tutorial with real inventories
  const api = {
    core: { CacheDefinitions, Item, Location, Skill },
    getSkillManager: () => SkillManager,
    getPluginConfig: (key, fallback) => (key === "GridMaster:enabled" ? true : fallback),
    setWorldProfile: (profile) => { worldProfile = profile; },
    onPlayerLogin: (handler) => { hooks.login = handler; },
    onCanGainExperience: (handler) => { hooks.xp = handler; },
    registerRunEnergyDrainModifier: (handler) => { hooks.drain = handler; },
    onCustomEvent: (name, handler) => { hooks[name] = handler; },
    emitCustomEvent: (name, payload) => hooks.events.push({ name, payload }),
  };
  assert.ok(Common.init(api));
  Account(api);
});

function makePlayer(profile = "gridmaster") {
  const items = [], messages = [], levels = new Map();
  return {
    items, messages, levels, location: null,
    sendMessage: (text) => messages.push(text),
    getSkillManager: () => ({
      setExperiences: (skill, experience) => levels.set(skill, { ...levels.get(skill), experience }),
      setMaxLevels: (skill, level) => levels.set(skill, { ...levels.get(skill), level }),
      setCurrentLevels() {},
    }),
    isPlayer: () => true,
    getProfile: () => profile,
    getAttribute: () => undefined,
    getInventory: () => ({ add: (item) => items.push([item.getId(), item.getAmount()]) }),
    moveTo(location) { this.location = location; },
  };
}

const emitted = (name) => hooks.events.find((event) => event.name === name)?.payload;

test("the world runs on the Grid Master profile", () => {
  assert.equal(worldProfile, "gridmaster");
});

test("a new character starts in Lumbridge with the quests and Ironman; the tutorial owns the kit", () => {
  hooks.events.length = 0;
  const player = makePlayer();
  hooks.login({ player, isNewAccount: true });
  // rsprox 3275, a new Grid Master character's first login.
  assert.deepEqual([player.location.getX(), player.location.getY()], [3221, 3219]);
  assert.deepEqual([...player.levels].map(([skill, now]) => [skill.getName(), now.level, now.experience]), [["Herblore", 3, 174]]);
  assert.deepEqual(player.messages, ["We've Auto-completed 30 quests for you! Check your quest log for details"]);
  assert.deepEqual(player.items.length, 0);
  assert.equal(emitted("league:complete-quests").items, false);
  assert.equal(emitted("league:complete-quests").announce, false, "quietly, as rsprox 3275 shows");
  assert.ok(emitted("league:complete-quests").quests.includes("Priest in Peril"));
  assert.ok(emitted("ironman:mode"), "asks for the character's mode");
});

test("a returning character keeps its place and gets no second kit; a main character gets nothing", () => {
  const back = makePlayer();
  hooks.login({ player: back, isNewAccount: false });
  assert.deepEqual([back.location, back.items, back.messages, back.levels.size], [null, [], [], 0]);
  hooks.events.length = 0;
  hooks.login({ player: makePlayer("main"), isNewAccount: true });
  assert.deepEqual(hooks.events, []);
});

test("5x experience, and the Ironman mode cannot be changed", () => {
  const gain = (player) => { const event = { player, multiplier: 1 }; hooks.xp(event); return event.multiplier; };
  assert.deepEqual([gain(makePlayer()), gain(makePlayer("main"))], [5, 1]);
  const change = { player: makePlayer(), allowed: true };
  hooks["ironman:change-mode"](change);
  assert.equal(change.allowed, false);
});

test("running never drains a Grid Master character's energy; a main character's drains", () => {
  assert.deepEqual([hooks.drain(makePlayer(), 2), hooks.drain(makePlayer("main"), 2)], [0, 2]);
});

test("the Ironman account type is hidden on the client for a Grid Master character", () => {
  const grid = { player: makePlayer(), hidden: false };
  hooks["ironman:account-type-hidden"](grid);
  assert.equal(grid.hidden, true);
  const main = { player: makePlayer("main"), hidden: false };
  hooks["ironman:account-type-hidden"](main);
  assert.equal(main.hidden, false);
});
