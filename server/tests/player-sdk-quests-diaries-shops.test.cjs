"use strict";
// sdk.client.queries.questStates / questPoints / diaryStates: the quest list and the diary tab as the client was sent them (the
// quests' vars, quest points varp 101, the diary tier varbits), against the cache's quest rows and the diary data.
// sdk.data.db.shops and npcClusters("shops"): the game's own shop list, and where its keepers stand. sdk.data.db.drops: the wiki's drop tables.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

test("questStates: the quest list's state and the overview's requirements, from the vars the client was sent", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0], quests: { "Cook's Assistant": "complete", "Dragon Slayer I": 2 } });
  bot.sdk.client.read.getPlayer(); // the client mirror starts here: the login's quest vars, sent again as at login
  require("../plugins/quests/QuestRuntime").sendQuestVarps({ player: bot.player });
  const { result } = await bot.run(async (sdk) => ({
    all: sdk.client.queries.questStates(),
    complete: sdk.client.queries.questStates({ state: "complete" }).map((quest) => quest.name),
    rfd: sdk.client.queries.questStates({ name: "Recipe for Disaster" })[0],
    dragon: sdk.client.queries.questStates({ name: "Dragon Slayer I" })[0],
    points: sdk.client.queries.questPoints(),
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

test("questStates: Defence levels are left out on the permanent Deadman world only, by the world flags sent (scripts 5992, 6942)", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  bot.sdk.client.read.getPlayer();
  const FOUR = { "Between a Rock...": 30, "King's Ransom": 65, "Lunar Diplomacy": 40, "Rag and Bone Man II": 20 };
  const worlds = [
    ["permanent Deadman (rsprox 241/911399)", 536870913, false],
    ["Annihilation's world type bits (rsprox 236/03915)", 0x24000000, true],
    ["a seasonal Deadman world", 0x60000001, true],
    ["an event world with the Deadman bit", (1 << 29) | (1 << 25) | (1 << 4), true],
    ["a league (rsprox 227/00070)", 1073741825, true],
    ["an ordinary members world", 1, true],
    ["no flags", 0, true],
  ];
  for (const [world, flags, asked] of worlds) {
    bot.player.getPacketSender().sendConfig(3717, flags);
    const quests = bot.sdk.client.queries.questStates();
    const defence = Object.fromEntries(quests.filter((quest) => quest.requirements.skills.defence).map((quest) => [quest.name, quest.requirements.skills.defence]));
    assert.deepEqual(defence, asked ? FOUR : {}, world);
    const between = quests.find((quest) => quest.name === "Between a Rock...").requirements.skills;
    assert.deepEqual([between.smithing, between.mining], [50, 40], world);
  }
});

test("openQuestJournal: the quest list's Read journal, by the quest's name, until its words are on screen", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0], quests: { "Cook's Assistant": 1 } });
  const { result } = await bot.run(async (sdk) => {
    const journal = sdk.data.cache.interface("questjournal");
    const opened = await sdk.client.actions.openQuestJournal("Cook's Assistant");
    const open = sdk.client.read.isInterfaceOpen(journal);
    const unknown = await sdk.client.actions.openQuestJournal("Cook's Holiday");
    return { opened, open, unknown };
  }, { maxTicks: 20 });
  assert.equal(result.opened.success, true, JSON.stringify(result.opened));
  assert.equal(result.open, true);
  assert.ok(result.opened.lines.some((line) => /flour|milk|egg/i.test(line)), JSON.stringify(result.opened.lines));
  assert.ok(result.opened.lines.every((line) => !/[<>]/.test(line)), "the words without their colours");
  assert.equal(result.unknown.reason, "not_found");
});

test("openQuestJournal: a quest not started opens its overview, which is told apart and out of the way of the next", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0], quests: { "Cook's Assistant": 1 } });
  const { result } = await bot.run(async (sdk) => {
    const { read, actions } = sdk.client;
    const overview = sdk.data.cache.interface("questjournal_overview");
    const from = read.tick();
    const first = await actions.openQuestJournal("Romeo & Juliet");
    const took = read.tick() - from, shown = read.isInterfaceOpen(overview);
    const started = await actions.openQuestJournal("Cook's Assistant");
    const after = read.isInterfaceOpen(overview);
    const again = await actions.openQuestJournal("Romeo & Juliet");
    return { first, took, shown, started, after, again };
  }, { maxTicks: 30 });
  assert.equal(result.first.reason, "not_started", JSON.stringify(result.first));
  assert.ok(result.took <= 2, `${result.took} ticks`);
  assert.equal(result.shown, true);
  assert.equal(result.started.success, true, JSON.stringify(result.started));
  assert.ok(result.started.lines.some((line) => /flour|milk|egg/i.test(line)), JSON.stringify(result.started.lines));
  assert.equal(result.after, false);
  assert.equal(result.again.reason, "not_started");
});

test("openQuestJournal: after Recipe for Disaster's list of parts, an overlay, the next quest's own words, without colour markers", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0], quests: { "Recipe for Disaster": 4, "Romeo & Juliet": 10 } });
  const { result } = await bot.run(async (sdk) => {
    const parts = await sdk.client.actions.openQuestJournal("Recipe for Disaster");
    return { parts, next: await sdk.client.actions.openQuestJournal("Romeo & Juliet") };
  }, { maxTicks: 30 });
  assert.deepEqual(result.parts.lines, ["Recipe for Disaster"]);
  assert.equal(result.next.success, true, JSON.stringify(result.next));
  assert.equal(result.next.lines[0], "Romeo & Juliet");
  assert.match(result.next.lines.join(" "), /Juliet\. I can find her/);
  assert.ok(result.next.lines.every((line) => !/@|[<>]/.test(line)), JSON.stringify(result.next.lines));
});

test("openQuestJournal: a chat box a scene holds stays, though a journal is closed for the next", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0], quests: { "Cook's Assistant": 1, "Romeo & Juliet": 10 } });
  const { result } = await bot.run(async (sdk) => {
    await sdk.client.actions.openQuestJournal("Cook's Assistant");
    const { StatementDialogue, DialogueChainBuilder } = bot.core;
    bot.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, "A scene speaks.")));
    bot.player.getPacketSender().sendInterfaceFlagsRange(sdk.data.cache.component("messagebox:continue"), -1, -1, 0);
    const held = bot.player.getPacketSender().isChatboxHeld() && sdk.client.read.isInterfaceOpen(sdk.data.cache.interface("questjournal"));
    const next = await sdk.client.actions.openQuestJournal("Romeo & Juliet");
    return { held, next, stillHeld: bot.player.getPacketSender().isChatboxHeld(), line: bot.player.getDialogueManager().getCurrent()?.getText?.() };
  }, { maxTicks: 30 });
  assert.equal(result.held, true, "both are open");
  assert.equal(result.stillHeld, true);
  assert.equal(result.next.reason, "timeout");
  assert.equal(result.line, "A scene speaks.");
});

test("diaryStates: tier counts, complete and claimed from the diary varbits; the journal's task texts", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  bot.sdk.client.read.getPlayer();
  const Progress = require("../plugins/achievements/diaries/Progress.AchievementDiaries");
  const { BY_KEY } = require("../plugins/achievements/diaries/Data.AchievementDiaries");
  const karamja = BY_KEY.get("karamja");
  const [first, second] = karamja.tiers.easy.tasks;
  Progress.completeTask(bot.player, karamja, first.key, { silent: true });
  Progress.completeTask(bot.player, karamja, second.key, { silent: true });
  const { result } = await bot.run(async (sdk) => ({
    easy: sdk.client.queries.diaryStates({ diary: "karamja", tier: "easy" }),
    all: sdk.client.queries.diaryStates(),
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
    const axes = sdk.data.db.shops({ name: "Bob's Brilliant Axes." })[0];
    return {
      axes,
      bronzeAxe: sdk.data.db.shops({ item: "Bronze axe" }).map((shop) => shop.name),
      byId: sdk.data.db.shops({ item: 1351 }).length,
      keeper: sdk.data.server.npcClusters("shops", [axes.name.toLowerCase()], { x: 3229, y: 3203, z: 0 })[0],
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
    druid: sdk.data.db.drops({ npc: "Chaos druid" }),
    byId: sdk.data.db.drops({ npc: 520 }).length,
    guam: sdk.data.db.drops({ item: "Grimy guam leaf" }).slice(0, 50),
    guamCount: sdk.data.db.drops({ item: "Grimy guam leaf" }).length,
    guamById: sdk.data.db.drops({ item: 199 }).length,
    druidDropsGuam: sdk.data.db.drops({ item: "Grimy guam leaf" }).some((row) => row.npc.name === "Chaos druid"),
    nobody: sdk.data.db.drops({ item: "No such item" }),
    none: sdk.data.db.drops(),
    head: sdk.data.db.drops({ item: "Ensouled chaos druid head" }).filter((row) => row.npc.name === "Chaos druid"),
    dragon: sdk.data.db.drops({ npc: "Black dragon" }),
    dragonVariants: [252, 253, 254, 255, 256, 257, 258, 259, 7861, 7862, 7863, 8084, 8085]
      .map((id) => sdk.data.db.drops({ npc: id })).filter((items) => items.length > 0),
    crawler: sdk.data.db.drops({ npc: 2498 }),
    elite: sdk.data.db.drops({ npc: "Cerberus" }).find((item) => item.name === "Clue scroll (elite)"),
  }), { maxTicks: 5 });
  // An NPC's tables are alternatives: the Flesh Crawler's Body rune is 10/100 on members' worlds, 19/100 on free-to-play ones, never
  // both; its Coins rows on one table still add up (free-to-play: 4/100 + 7/100).
  const rune = result.crawler.find((item) => item.name === "Body rune"), coins = result.crawler.find((item) => item.name === "Coins");
  assert.ok(rune && Math.abs(rune.rarity - 0.19) < 1e-9, JSON.stringify(rune));
  assert.ok(coins && Math.abs(coins.rarity - 0.11) < 1e-9, JSON.stringify(coins));
  // Cerberus's two elite clue rows are alternatives too: the "Always" one keeps its condition.
  assert.ok(result.elite?.tertiary && result.elite.rarity === 1, JSON.stringify(result.elite));
  assert.ok(result.elite.notes.some((note) => /only dropped when completing/i.test(note)), JSON.stringify(result.elite.notes));
  // "Always" rows count as certain, not unknown.
  assert.equal(result.druid.find((item) => item.name === "Bones")?.rarity, 1, "bones are always dropped");
  // Tertiary rows (ensouled heads, clue scrolls) are listed and marked.
  assert.ok(result.druid.some((item) => item.name === "Ensouled chaos druid head" && item.tertiary), "the head is a tertiary drop");
  assert.ok(result.head.length > 0 && result.head.every((row) => row.tertiary), JSON.stringify(result.head));
  // A name covers every NPC of that name: each variant's items are in it, at no lower a chance.
  assert.ok(result.dragonVariants.length > 1, "several black dragon variants");
  for (const items of result.dragonVariants) {
    for (const item of items) {
      const merged = result.dragon.find((row) => row.id === item.id);
      assert.ok(merged && (merged.rarity ?? -1) >= (item.rarity ?? -1), `${item.name} in the merged list`);
    }
  }
  // The chaos druid's herb table (46/128) times guam's share of it (32/128).
  const guam = result.druid.find((item) => item.name === "Grimy guam leaf");
  assert.ok(guam && Math.abs(guam.rarity - (46 / 128) * (32 / 128)) < 1e-9, JSON.stringify(guam));
  assert.equal(result.byId, result.druid.length, "by id or by name, the same NPC");
  assert.ok(result.druidDropsGuam, "the druid drops guam");
  assert.ok(result.guam.every((row, i, all) => i === 0 || (all[i - 1].rarity ?? -1) >= (row.rarity ?? -1)), "likeliest first");
  assert.equal(result.guamById, result.guamCount, "by id or by name, the same sources");
  assert.deepEqual([result.nobody, result.none], [[], []]);
});

test("monsters: a monster's wiki facts (combat level, aggressive, poisonous), by id or by name, as a player looks them up", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const { result } = await bot.run(async (sdk) => ({
    rat: sdk.data.db.monsters({ npc: 2510 }),
    rats: sdk.data.db.monsters({ npc: "Giant rat" }),
    cow: sdk.data.db.monsters({ npc: "Cow" })[0],
    giant: sdk.data.db.monsters({ npc: 2098 })[0],
    nobody: sdk.data.db.monsters({ npc: "No such monster" }),
    none: sdk.data.db.monsters(),
  }), { maxTicks: 5 });
  const { size, hitpoints, attackTypes, levels, bonuses, elementalWeakness, ...facts } = result.rat[0];
  assert.deepEqual([result.rat.length, facts], [1, { id: 2510, name: "Giant rat", combatLevel: 26, aggressive: true, poisonous: false, maxHit: 3, attackSpeed: 4, members: false }]);
  // The stat block of its wiki page, enough to compare weapons and styles against it.
  const dump = require("../data/definitions/monsters-complete.json")["2510"];
  assert.deepEqual([size, hitpoints, attackTypes], [dump.size, dump.hitpoints, dump.attack_type]);
  assert.deepEqual(levels, { attack: dump.attack_level, strength: dump.strength_level, defence: dump.defence_level, magic: dump.magic_level, ranged: dump.ranged_level });
  assert.deepEqual(bonuses, {
    attack: dump.attack_bonus, strength: dump.strength_bonus, magic: dump.attack_magic, magicDamage: dump.magic_bonus, ranged: dump.attack_ranged, rangedStrength: dump.ranged_bonus,
    defence: { stab: dump.defence_stab, slash: dump.defence_slash, crush: dump.defence_crush, magic: dump.defence_magic, light: dump.defence_ranged_light, standard: dump.defence_ranged_standard, heavy: dump.defence_ranged_heavy },
  });
  assert.equal(elementalWeakness, null);
  assert.deepEqual(result.giant.elementalWeakness, { element: "earth", percent: 25 });
  assert.ok(result.rats.length > 1 && result.rats.every((m) => m.name === "Giant rat"), "a name covers every level of it");
  assert.equal(result.cow.aggressive, false);
  assert.deepEqual(result.nobody, []);
  assert.deepEqual(result.none, []);
});
