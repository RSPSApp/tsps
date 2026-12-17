"use strict";
// sdk.queries.questStates / questPoints / diaryStates: the quest list and the diary tab as the client was sent them (the
// quests' vars, quest points varp 101, the diary tier varbits), against the cache's quest rows and the diary data.
// sdk.read.shops and npcClusters("shops"): the game's own shop list, and where its keepers stand. sdk.read.drops: the wiki's drop tables.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

test("questStates: the quest list's state and the overview's requirements, from the vars the client was sent", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0], quests: { "Cook's Assistant": "complete", "Dragon Slayer I": 2 } });
  bot.sdk.read.getPlayer(); // the client mirror starts here: the login's quest vars, sent again as at login
  require("../plugins/quests/QuestRuntime").sendQuestVarps({ player: bot.player });
  const { result } = await bot.run(async (sdk) => ({
    all: sdk.queries.questStates(),
    complete: sdk.queries.questStates({ state: "complete" }).map((quest) => quest.name),
    rfd: sdk.queries.questStates({ name: "Recipe for Disaster" })[0],
    dragon: sdk.queries.questStates({ name: "Dragon Slayer I" })[0],
    points: sdk.queries.questPoints(),
  }), { maxTicks: 5 });
  assert.ok(result.all.length > 100, `${result.all.length} quests`);
  assert.deepEqual(result.complete, ["Cook's Assistant"]);
  assert.equal(result.dragon.state, "in_progress");
  assert.equal(result.dragon.requirements.questPoints, 32);
  assert.equal(result.all.find((quest) => quest.name === "Sheep Shearer").state, "not_started");
  assert.deepEqual(result.rfd.requirements.skills, { cooking: 10 });
  assert.deepEqual(result.rfd.requirements.quests, ["Cook's Assistant"], "row ids resolved to quest names");
  assert.equal(result.rfd.members, true);
  assert.equal(result.rfd.startNpc.name, "Cook");
  assert.deepEqual(result.rfd.start, { x: 3207, y: 3214, z: 0 }, "the Lumbridge kitchen, as Show on Map marks it");
  assert.equal(result.points, 1, "Cook's Assistant's quest point");
});

test("diaryStates: tier counts, complete and claimed from the diary varbits; the journal's task texts", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  bot.sdk.read.getPlayer();
  const Progress = require("../plugins/achievements/diaries/Progress.AchievementDiaries");
  const { BY_KEY } = require("../plugins/achievements/diaries/Data.AchievementDiaries");
  const karamja = BY_KEY.get("karamja");
  const [first, second] = karamja.tiers.easy.tasks;
  Progress.completeTask(bot.player, karamja, first.key, { silent: true });
  Progress.completeTask(bot.player, karamja, second.key, { silent: true });
  const { result } = await bot.run(async (sdk) => ({
    easy: sdk.queries.diaryStates({ diary: "karamja", tier: "easy" }),
    all: sdk.queries.diaryStates(),
  }), { maxTicks: 5 });
  assert.equal(result.easy.length, 1);
  const [tier] = result.easy;
  assert.equal(tier.done, 2);
  assert.equal(tier.total, karamja.tiers.easy.tasks.length);
  assert.equal(tier.complete, false);
  assert.equal(tier.claimed, false);
  assert.match(tier.tasks[0], /Pick 5 bananas/);
  assert.equal(result.all.length, 12 * 4, "twelve diaries, four tiers");
  assert.ok(result.all.filter((each) => each.diary !== "karamja").every((each) => each.done === 0));
});

test("shops: what a shop stocks and who keeps it; npcClusters('shops') finds the keeper", async (t) => {
  const bot = await scenario(t, { at: [3229, 3203, 0] });
  // The scenario world spawns no NPCs: Bob at his axe shop in Lumbridge, before the clusters are read.
  const bob = bot.core.PluginManager.spawnNpc({ id: 10619, x: 3230, y: 3203, z: 0, wanderRadius: 0 }, "ShopsTest");
  t.after(() => bob?.isRegistered?.() && bot.core.PluginManager.removeNpc(bob));
  const { result } = await bot.run(async (sdk) => {
    const axes = sdk.read.shops({ name: "Bob's Brilliant Axes." })[0];
    return {
      axes,
      bronzeAxe: sdk.read.shops({ item: "Bronze axe" }).map((shop) => shop.name),
      byId: sdk.read.shops({ item: 1351 }).length,
      keeper: sdk.read.npcClusters("shops", [axes.name.toLowerCase()], { x: 3229, y: 3203, z: 0 })[0],
    };
  }, { maxTicks: 5 });
  assert.equal(result.axes.currency, "coins");
  assert.deepEqual(result.axes.keepers.map((keeper) => keeper.id), [10619]);
  assert.ok(result.axes.stock.some((item) => item.name === "Bronze axe" && item.amount === 10));
  assert.ok(result.bronzeAxe.includes("Bob's Brilliant Axes."));
  assert.equal(result.byId, result.bronzeAxe.length, "by id or by name, the same shops");
  assert.ok(result.keeper && Math.abs(result.keeper.x - 3230) <= 2 && Math.abs(result.keeper.y - 3203) <= 2, JSON.stringify(result.keeper));
});

test("drops: what a monster drops and who drops an item, as the wiki lists them (shared tables counted)", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const { result } = await bot.run(async (sdk) => ({
    druid: sdk.read.drops({ npc: "Chaos druid" }),
    byId: sdk.read.drops({ npc: 520 }).length,
    guam: sdk.read.drops({ item: "Grimy guam leaf" }).slice(0, 50),
    guamCount: sdk.read.drops({ item: "Grimy guam leaf" }).length,
    guamById: sdk.read.drops({ item: 199 }).length,
    druidDropsGuam: sdk.read.drops({ item: "Grimy guam leaf" }).some((row) => row.npc.name === "Chaos druid"),
    nobody: sdk.read.drops({ item: "No such item" }),
    none: sdk.read.drops(),
  }), { maxTicks: 5 });
  // The chaos druid's herb table (46/128) times guam's share of it (32/128).
  const guam = result.druid.find((item) => item.name === "Grimy guam leaf");
  assert.ok(guam && Math.abs(guam.rarity - (46 / 128) * (32 / 128)) < 1e-9, JSON.stringify(guam));
  assert.equal(result.byId, result.druid.length, "by id or by name, the same NPC");
  assert.ok(result.druidDropsGuam, "the druid drops guam");
  assert.ok(result.guam.every((row, i, all) => i === 0 || (all[i - 1].rarity ?? -1) >= (row.rarity ?? -1)), "likeliest first");
  assert.equal(result.guamById, result.guamCount, "by id or by name, the same sources");
  assert.deepEqual([result.nobody, result.none], [[], []]);
});
