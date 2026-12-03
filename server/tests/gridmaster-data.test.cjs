// Run after `yarn build`: node --test tests/gridmaster-data.test.cjs
// Grid Master's grid as the cache has it, held against the Wiki's Grid Master page.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const Data = require("../plugins/modes/gridmaster/Data.GridMaster");

let grid;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  grid = Data.load(CacheDefinitions);
});

const at = (row, column) => grid.tiles[(row - 1) * 7 + column - 1];
const rewardNames = (slot) => grid.slots[slot].map((reward) => reward.name);

test("49 tiles worth the Wiki's points: 17 easy, 20 medium, 12 hard, 20,700 in all", () => {
  assert.equal(grid.tiles.length, 49);
  const by = (difficulty) => grid.tiles.filter((tile) => tile.difficulty === difficulty);
  assert.deepEqual([1, 2, 3].map((difficulty) => by(difficulty).length), [17, 20, 12]);
  assert.deepEqual([1, 2, 3].map((difficulty) => [...new Set(by(difficulty).map((tile) => tile.points))]), [[100], [350], [1000]]);
  assert.equal(grid.tiles.reduce((sum, tile) => sum + tile.points, 0), 20700);
});

test("the tiles sit as the Wiki's grid lays them out", () => {
  assert.match(at(1, 1).name, /Doom of Mokhaiotl at depth 8/);
  assert.match(at(1, 7).name, /Chambers of Xeric/);
  assert.match(at(3, 4).name, /Maple Logs/i);
  assert.match(at(4, 4).name, /Grid Master Tutorial/);
  assert.match(at(5, 4).name, /Gold Ore/i);
  assert.match(at(7, 7).name, /Theatre of Blood/);
});

test("each tile's own reward is the Wiki's", () => {
  assert.deepEqual(rewardNames(at(1, 1).slot), ["Avernic Treads (Max)"]);
  assert.deepEqual(rewardNames(at(4, 4).slot).sort(), ["Animal Wrangler", "Lumberjack", "Power Miner"]);
  assert.deepEqual(rewardNames(at(1, 7).slot).sort(), ["Scythe of Vitur", "Tumeken's Shadow", "Twisted Bow"]);
  assert.deepEqual(rewardNames(at(4, 6).slot), ["Sins of the Father"]);
});

test("row and column rewards are the Wiki's, and each line is its seven tiles", () => {
  const rows = ["Exposure", "Amulet of the Monarchs", "+1 All Combat Masteries", /\+200% XP/, "+1 All Combat Masteries", "Gloves of the Damned", "Rune Saviour"];
  const columns = ["The Dogsword", "Emperor Ring", "+1 All Combat Masteries", /\+200% XP/, "+1 All Combat Masteries", "Sunlight Spear & Sunlit Bracers", "Thousand-Dragon Ward"];
  for (const [index, expected] of [...rows, ...columns].entries()) {
    const line = grid.lines[index];
    assert.equal(line.slot, index);
    assert.equal(line.tiles.length, 7);
    const [name] = rewardNames(line.slot);
    if (expected instanceof RegExp) assert.match(name, expected, line.label);
    else assert.equal(name, expected, line.label);
  }
  assert.deepEqual(grid.lines[1].tiles, [7, 8, 9, 10, 11, 12, 13]);
  assert.deepEqual(grid.lines[8].tiles, [1, 8, 15, 22, 29, 36, 43]);
});

test("every tile is on exactly one row and one column, and no slot is shared", () => {
  for (const tile of grid.tiles) assert.equal(grid.lines.filter((line) => line.tiles.includes(tile.id)).length, 2, tile.name);
  assert.equal(new Set(grid.tiles.map((tile) => tile.slot)).size, 49);
  assert.ok(grid.tiles.every((tile) => tile.slot >= 16 && tile.slot < 96));
  assert.deepEqual([grid.slots[14], grid.slots[15]], [[], []], "no diagonal rewards");
});

test("the client's variables have room: completion bits, progress varbits and reward bits", () => {
  assert.equal(CacheDefinitions.getVarpId("bingo_challenge_complete_var_1") - CacheDefinitions.getVarpId("bingo_challenge_complete_var_0"), 1);
  assert.equal(CacheDefinitions.getVarpId("bingo_rewards_perm_5") - CacheDefinitions.getVarpId("bingo_rewards_perm_0"), 5);
  assert.equal(CacheDefinitions.getVarbitId("bingo_challenge_progress_48") - CacheDefinitions.getVarbitId("bingo_challenge_progress_0"), 48);
  for (const tile of grid.tiles) {
    const varbit = CacheDefinitions.getVarbit(CacheDefinitions.getVarbitId(`bingo_challenge_progress_${tile.id}`));
    const room = tile.bitcount ? varbit.endBit - varbit.startBit + 1 : (1 << (varbit.endBit - varbit.startBit + 1)) - 1;
    assert.ok(tile.count <= room, `${tile.name}: ${tile.count}`);
  }
});

test("a free-to-play Grid Master world keeps the mode and what it is built on, each a real plugin", () => {
  const plugin = require("../plugins/modes/GridMaster.plugin");
  const kept = plugin.freeWorldPlugins((key) => key === "GridMaster:enabled");
  const real = ["modes/GridMaster", "modes/LeagueMode", "achievements/AchievementDiaries", "items/StorageItems"]
    .map((file) => require(`../plugins/${file}.plugin`).name);
  assert.deepEqual(kept, real);
  assert.deepEqual(plugin.freeWorldPlugins(() => false), []);
});
