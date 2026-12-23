// Run after `yarn build`: node --test tests/gridmaster-tiles.test.cjs
// Grid Master's tiles completed through the task engine: the mapping holds against the cache, and
// the content's events complete the tiles they should, and not the ones they shouldn't.
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { Skill } = require("../dist/game/model/Skill");
const { Item } = require("../dist/game/model/Item");
const { Location } = require("../dist/game/model/Location");
const { PlayerRights } = require("../dist/game/model/rights/PlayerRights");
const Data = require("../plugins/modes/gridmaster/Data.GridMaster");
const Grid = require("../plugins/modes/gridmaster/Grid.GridMaster");
const gridPlugin = require("../plugins/modes/GridMaster.plugin");
const Common = require("../plugins/modes/leaguetasks/Common.LeagueTasks");
const tasksPlugin = require("../plugins/modes/Tasks.LeagueMode");
const Rewards = require("../plugins/modes/gridmaster/Rewards.GridMaster");
const FILE = require("../plugins/modes/gridmaster/data/tile-triggers.json");

const handlers = new Map();
const hooks = new Map();
const emit = (name, payload) => { for (const handler of handlers.get(name) ?? []) handler(payload); return payload; };
const api = new Proxy({
  core: { CacheDefinitions, Skill, Item, Location, PlayerRights, World: { getProcessCycle: () => 0 }, ItemIdentifiers: {}, MeleeCombatMethod: class {} },
  getPluginConfig: (key, fallback) => (key === "GridMaster:enabled" ? true : fallback),
  onCustomEvent: (name, handler) => handlers.set(name, [...(handlers.get(name) ?? []), handler]),
  emitCustomEvent: emit,
}, {
  // Every other hook is recorded by name; the engine attaches more than these tests drive.
  get: (target, key) => target[key] ?? ((...args) => hooks.set(key, [...(hooks.get(key) ?? []), args.at(-1)])),
});

let grid;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  gridPlugin.register(api);
  tasksPlugin.register(api);
  grid = Data.load(CacheDefinitions);
});

function makePlayer({ worn = [], at = [3222, 3218] } = {}) {
  const attributes = new Map();
  const equipment = worn.map((id) => new Item(id, 1));
  const sender = new Proxy({}, { get: () => () => sender });
  return {
    getProfile: () => "gridmaster",
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getPacketSender: () => sender,
    sendMessage: () => {},
    getLocation: () => new Location(at[0], at[1], 0),
    getEquipment: () => ({ getItems: () => equipment }),
    getBonusManager: () => ({ getOtherBonus: () => [0, 0, 0, 0] }),
  };
}

const done = (player) => grid.tiles.filter((tile) => Grid.isComplete(Grid.state(player), tile)).map((tile) => tile.id);
const progressOf = (player, tile) => Grid.state(player).progress[tile] ?? 0;
const objId = (name) => CacheDefinitions.getObjId(name);

test("every tile but the tutorial's is mapped, to the tile the cache has there", () => {
  assert.deepEqual(FILE.tiles.map((entry) => entry.tile), grid.tiles.map((tile) => tile.id).filter((id) => id !== 24));
  for (const entry of FILE.tiles) {
    assert.equal(entry.action, grid.tiles[entry.tile].action, entry.name);
    assert.ok(entry.trigger || entry.any || entry.parts, entry.name);
    if (entry.parts) assert.equal(entry.parts.length, grid.tiles[entry.tile].count);
  }
});

test("every item and NPC a trigger names is in the cache", () => {
  const items = new Set();
  const npcs = new Set();
  for (let id = 0; id < 60000; id++) {
    const item = CacheDefinitions.getItem(id)?.name;
    const npc = CacheDefinitions.getNpc(id)?.name;
    if (item) items.add(item.toLowerCase());
    if (npc) npcs.add(npc.toLowerCase());
  }
  const dosed = (name) => items.has(name.toLowerCase()) || items.has(`${name.toLowerCase()}(4)`) || items.has(`${name.toLowerCase()}(3)`);
  for (const entry of FILE.tiles) {
    for (const trigger of entry.parts ?? entry.any ?? [entry.trigger]) {
      for (const unit of [...(trigger.items ?? []), ...(trigger.wearing ?? []), ...(trigger.wearingAll ?? [])]) {
        if (typeof unit === "string") assert.ok(dosed(unit), `${entry.name}: ${unit}`);
      }
      for (const npc of trigger.kind === "kill" ? trigger.npcs : trigger.from ?? []) {
        assert.ok(/^\d+$/.test(npc) ? CacheDefinitions.getNpc(Number(npc)) : npcs.has(npc.toLowerCase()) || npc === "Moons of Peril", `${entry.name}: ${npc}`);
      }
    }
  }
});

test("a main character's deeds complete nothing", () => {
  const player = { ...makePlayer(), getProfile: () => "main" };
  assert.equal(Common.leagueOf(player), null);
  emit("tempoross:subdued", { player });
  assert.deepEqual(done(player), []);
});

test("skilling deeds: maple logs, gold ore, a fruit tree, a magic totem, Tempoross", () => {
  const player = makePlayer();
  emit("woodcutting:success", { player, logId: objId("maple_logs") ?? 1517, logAmount: 1 });
  emit("mining:success", { player, itemId: 444 });
  emit("farming:check-health", { player, type: "FRUIT_TREE", cropType: "FRUIT_TREE", crop: "APPLE" });
  emit("vale-totems:decorated", { player, wood: "yew" });
  assert.deepEqual(done(player), [17, 31, 39]);
  emit("vale-totems:decorated", { player, wood: "magic" });
  emit("tempoross:subdued", { player });
  assert.deepEqual(done(player), [2, 17, 30, 31, 39]);
});

test("three clean herbs: the client's counter climbs, whichever herbs they are", () => {
  const player = makePlayer();
  emit("skills:produced", { player, itemId: 249, amount: 1 });
  assert.equal(progressOf(player, 27), 1);
  emit("skills:produced", { player, itemId: 251, amount: 1 });
  emit("skills:produced", { player, itemId: 249, amount: 1 });
  assert.deepEqual(done(player), [27]);
});

test("a shark counts only cooked in a chef's hat", () => {
  const bare = makePlayer();
  emit("skills:produced", { player: bare, itemId: 385, amount: 1 });
  assert.deepEqual(done(bare), []);
  const chef = makePlayer({ worn: [1949] });
  emit("skills:produced", { player: chef, itemId: 385, amount: 1 });
  assert.deepEqual(done(chef), [11]);
  // Animal Wrangler's cooked catch (Wiki, Grid Master/Guide: "may simply fish for sharks").
  const fisher = makePlayer({ worn: [1949] });
  emit("fishing:success", { player: fisher, itemId: 383, amount: 1 });
  assert.deepEqual(done(fisher), [], "a raw shark does not");
  emit("items:made", { player: fisher, itemId: 385, amount: 1 });
  assert.deepEqual(done(fisher), [11]);
});

test("alchemy needs more than 30,000 coins from one cast", () => {
  const player = makePlayer();
  emit("magic:alchemy-completed", { player, coins: 30000 });
  assert.deepEqual(done(player), []);
  emit("magic:alchemy-completed", { player, coins: 30001 });
  assert.deepEqual(done(player), [21]);
});

test("a boss's rare drop or reward completes its tile", () => {
  const player = makePlayer();
  emit("collection-log:obtain", { player, itemId: 20997, amount: 1 }); // Twisted bow
  emit("collection-log:obtain", { player, itemId: 22324, amount: 1 }); // Ghrazi rapier
  emit("collection-log:obtain", { player, itemId: 29796, amount: 1 });
  assert.ok(done(player).includes(6) && done(player).includes(48));
  assert.ok(!done(player).includes(28));
});

test("Vorkath's tile: a draconic visage only from Vorkath", () => {
  const player = makePlayer();
  emit("npc-drops:roll", { player, npcId: 239, drops: [{ itemId: 11286, amount: 1 }] }); // King Black Dragon
  emit("collection-log:obtain", { player, itemId: 11286, amount: 1 });
  assert.deepEqual(done(player), []);
  emit("npc-drops:roll", { player, npcId: 8061, drops: [{ itemId: 11286, amount: 1 }] });
  assert.deepEqual(done(player), [28]);
});

test("the Doom needs depth 8, and the Inferno 30 minutes or less", () => {
  const player = makePlayer();
  emit("doom:delve-defeated", { player, level: 7 });
  emit("inferno:completed", { player, seconds: 1860 });
  assert.deepEqual(done(player), []);
  emit("doom:delve-defeated", { player, level: 8 });
  // Recorded: a 30:05 run completes the tile (rsprox 3299).
  emit("inferno:completed", { player, seconds: 1805 });
  assert.deepEqual(done(player), [0, 13]);
});

test("deeds the content announces: gnomeball, the gemstone crab, the throne, a moth, a stored skillcape", () => {
  const player = makePlayer();
  emit("gnomeball:thrown", { player });
  emit("gemstone-crab:burrowed", { player });
  emit("construction:furniture-built", { player, key: "CRIMSON_THRONE" });
  emit("construction:item-stored", { player, hotspot: "CAPE_RACK", itemId: 6570 }); // Fire cape: not a skillcape
  emit("hunter:barehand-caught", { player, name: "ruby harvest" });
  assert.deepEqual(done(player), [23, 32]);
  emit("construction:furniture-built", { player, key: "DEMONIC_THRONE" });
  emit("construction:item-stored", { player, hotspot: "CAPE_RACK", itemId: 9808 }); // the trimmed Woodcutting cape, "Woodcut. cape(t)"
  emit("hunter:barehand-caught", { player, name: "moonlight moth" });
  assert.deepEqual(done(player), [23, 29, 32, 43, 44]);
});

test("each awakened boss sets its own part of the four", () => {
  const player = makePlayer();
  const parts = FILE.tiles.find((entry) => entry.tile === 35).parts;
  const tasks = Common.catalog(Common.GRID_TYPE).tasks.filter((task) => task.tile === 35);
  assert.deepEqual(parts.map((part) => part.task), ["Duke Sucellus Sleeper", "Leviathan Sleeper", "Vardorvis Sleeper", "Whisperer Sleeper"]);
  const Complete = require("../plugins/modes/leaguetasks/Complete.LeagueTasks");
  Complete.complete(player, tasks[2].id);
  Complete.complete(player, tasks[2].id);
  assert.equal(progressOf(player, 35), 4);
  assert.deepEqual(Common.completedIds(player), ["grid-35-2"]);
  for (const task of tasks) Complete.complete(player, task.id);
  assert.deepEqual(done(player), [35]);
});

test("the Zulrah tile takes the loaded blowpipes, the Drygore one too", () => {
  const { weapons } = FILE.tiles.find((entry) => entry.tile === 12).trigger;
  const names = weapons.map((id) => CacheDefinitions.getItem(id).name);
  assert.deepEqual(names, ["Toxic blowpipe", "Drygore blowpipe"]);
});

test("a tile's kill completes it by name, or by the cache's NPC id", () => {
  const player = makePlayer();
  emit("combat-achievements:kill", { player, monster: "Moons of Peril" });
  emit("combat-achievements:kill", { player, monster: "Corrupted Hunllef" });
  assert.deepEqual(done(player), [8, 20]);
});

test("the login checks complete what the character already meets", () => {
  const player = makePlayer({ worn: [6585] });
  const manager = { getMaxLevel: () => 25, getExperience: () => 0, getCombatLevel: () => 3, getTotalLevel: () => 575 };
  player.getSkillManager = () => manager;
  emit("tasks:login", { player, league: Common.GRID_TYPE });
  assert.ok(done(player).includes(10), "500 total level");
  assert.ok(!done(player).includes(46), "not 1,500");
  assert.ok(done(player).includes(40), "the fury worn");
});
