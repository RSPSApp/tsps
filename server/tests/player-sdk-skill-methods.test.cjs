"use strict";
// sdk.data.server.skillMethods: the skill catalogue read from TSPS's own skill tables, and npcClusters("options"): NPCs by what they offer.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const SKILLS = ["attack", "strength", "defence", "ranged", "prayer", "magic", "runecrafting", "construction", "hitpoints", "agility",
  "herblore", "thieving", "crafting", "fletching", "slayer", "hunter", "mining", "smithing", "fishing", "cooking", "firemaking",
  "woodcutting", "farming", "sailing"];

test("skillMethods: all 24 skills have methods, each named, with what to use and make", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  // The scenario world has no spawn table: one man in it, so the combat skills have a monster (the world's own spawns otherwise).
  const { NpcSpawnDefinition } = bot.core, spawnsOf = NpcSpawnDefinition.all;
  NpcSpawnDefinition.all = () => [...spawnsOf.call(NpcSpawnDefinition), { getId: () => 3106 }];
  t.after(() => { NpcSpawnDefinition.all = spawnsOf; });
  // Reduced inside the run: a run's result keeps the first 500 entries of a list, and the list is lowest level first.
  const { result } = await bot.run(async (sdk) => {
    const all = sdk.data.server.skillMethods();
    return { skills: [...new Set(all.flatMap((m) => [m.skill, ...(m.trains ?? [])]))], attack: sdk.data.server.skillMethods({ skill: "attack" }),
      nameless: all.filter((m) => !m.name || m.inputs.some((i) => !i.name) || m.outputs.some((o) => !o)).map((m) => `${m.skill}:${m.name}`) };
  }, { maxTicks: 10 });
  assert.equal(SKILLS.length, 24);
  for (const skill of SKILLS) assert.ok(result.skills.includes(skill), `${skill} has methods`);
  assert.ok(result.attack.some((m) => m.kind === "fight" && m.name === "Man"), "attack trains on the man");
  assert.deepEqual(result.nameless, []);
});

test("skillMethods: the facts are the game's own (oak, bronze bar, shrimps, a bronze dagger at the anvil)", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const { result } = await bot.run(async (sdk) => {
    const all = sdk.data.server.skillMethods();
    return {
      oak: all.find((m) => m.skill === "woodcutting" && m.outputs.includes("Oak logs")),
      bar: all.find((m) => m.at?.option === "Smelt" && m.name === "Bronze bar"),
      shrimps: all.find((m) => m.skill === "fishing" && m.name === "Raw shrimps"),
      dagger: all.find((m) => m.name === "Bronze dagger"),
      cook: all.find((m) => m.skill === "cooking" && m.name === "Shrimps"),
    };
  }, { maxTicks: 10 });
  assert.equal(result.oak.level, 15);
  assert.equal(result.oak.xp, 37.5);
  assert.ok(result.oak.tools[0].includes("Bronze axe"));
  assert.equal(result.oak.at.option.toLowerCase().replace("-", " "), "chop down");
  assert.deepEqual(result.bar.inputs.map((i) => i.name).sort(), ["Copper ore", "Tin ore"]);
  assert.ok(result.bar.at.locs.includes("Furnace"));
  assert.equal(result.shrimps.level, 1);
  assert.deepEqual(result.shrimps.tools, [["Small fishing net"]]);
  assert.deepEqual(result.dagger.inputs, [{ name: "Bronze bar", count: 1 }]);
  assert.deepEqual(result.dagger.tools, [["Hammer"]]);
  assert.deepEqual(result.cook.inputs, [{ name: "Raw shrimps", count: 1 }]);
});

test("skillMethods: one skill, only what a level allows, lowest first", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const { result } = await bot.run(async (sdk) => sdk.data.server.skillMethods({ skill: "mining", level: 15 }), { maxTicks: 10 });
  assert.ok(result.length > 0);
  assert.ok(result.every((m) => m.skill === "mining" && m.level <= 15));
  assert.ok(result.some((m) => m.outputs.includes("Iron ore")));
  assert.ok(!result.some((m) => m.outputs.includes("Coal")), "coal needs 30");
  assert.deepEqual(result.map((m) => m.level), [...result.map((m) => m.level)].sort((a, b) => a - b));
});

test("npcClusters(\"options\"): NPCs by what they offer: bankers whatever their name (Arnold Lydspor, Jade)", async (t) => {
  const bot = await scenario(t, { at: [2331, 3689, 0] });
  // The scenario world spawns no NPCs of its own: these two, at their own tiles (npc-spawns.json), before the clusters are built.
  for (const [id, x, y] of [[4293, 2330, 3691], [2472, 2841, 3543]]) {
    const npc = bot.core.PluginManager.spawnNpc({ id, x, y, z: 0, wanderRadius: 0 }, "SkillMethodsTest");
    t.after(() => npc?.isRegistered?.() && bot.core.PluginManager.removeNpc(npc));
  }
  const { result } = await bot.run(async (sdk) => ({
    bank: sdk.data.server.npcClusters("options", ["bank"], { x: 2331, y: 3689, z: 0 }),
    keys: sdk.data.server.npcClusterKeys("options"),
  }), { maxTicks: 10 });
  assert.ok(result.keys.includes("bank"), result.keys.join(", "));
  assert.equal(result.bank.length, 2, JSON.stringify(result.bank));
  assert.ok(result.bank[0].distance < 5, "the nearest is Arnold Lydspor");
});

test("skillMethods: an NPC inside another player's private instance is not listed (Vorkath spawned in an instance)", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const before = (await bot.run(async (sdk) => sdk.data.server.skillMethods({ skill: "attack" }).map((m) => m.name), { maxTicks: 5 })).result;
  const vorkath = bot.core.PluginManager.spawnNpc({ id: 8061, x: 2272, y: 4065, z: 0, wanderRadius: 0 }, "SkillMethodsTest");
  t.after(() => vorkath?.isRegistered?.() && bot.core.PluginManager.removeNpc(vorkath));
  vorkath.getPrivateArea = () => ({ isDestroyed: () => false });
  const after = (await bot.run(async (sdk) => sdk.data.server.skillMethods({ skill: "attack" }).map((m) => m.name), { maxTicks: 5 })).result;
  assert.ok(!before.includes("Vorkath"));
  assert.deepEqual(after, before);
});

test("skillMethods: a gated skill names its quest, as TSPS gates it (Herblore: Druidic Ritual)", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const { result } = await bot.run(async (sdk) => ({ herb: sdk.data.server.skillMethods({ skill: "herblore" }), wc: sdk.data.server.skillMethods({ skill: "woodcutting" }) }), { maxTicks: 10 });
  assert.ok(result.herb.length > 0);
  assert.ok(result.herb.every((m) => m.quests?.[0] === "Druidic Ritual"), "every Herblore method needs Druidic Ritual first");
  // A recipe's own quest too, as Mixing.chooseRecipe refuses it (herblore.json quest / questKey + questStage).
  const questsOf = (name) => result.herb.find((m) => m.name === name)?.quests;
  assert.deepEqual(questsOf("Sanfew serum(4)"), ["Druidic Ritual", "Zogre Flesh Eaters"]);
  assert.deepEqual(questsOf("Extended super antifire(4)"), ["Druidic Ritual", "Dragon Slayer II"]);
  assert.deepEqual(questsOf("Divine super attack potion(4)"), ["Druidic Ritual", "Song of the Elves"]);
  assert.deepEqual(questsOf("Attack potion(3)"), ["Druidic Ritual"], "an ungated recipe has only the skill's quest");
  assert.ok(result.wc.every((m) => m.quests === undefined), "an ungated skill has no quests field");
  // The gate is TSPS's own: canUseHerblore checks druidic_ritual. If that changes, SKILL_QUESTS must change with it.
  const src = require("node:fs").readFileSync(require("node:path").join(__dirname, "../plugins/skills/herblore/Common.Herblore.js"), "utf8");
  assert.match(src, /function canUseHerblore\(player\) \{\s*if \(questDone\(player, "druidic_ritual"\)\)/);
});

test("skillMethods: a Herblore recipe lists the tool Mixing.hasTool asks for", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const herb = bot.sdk.data.server.skillMethods({ skill: "herblore" });
  const salt = herb.find((m) => m.name === "Anti-odour salt");
  assert.deepEqual(salt.tools, [["Pestle and mortar"]]);
  const withTool = require("../plugins/skills/data/herblore.json").recipes.filter((r) => r.tool).length;
  assert.equal(herb.filter((m) => m.tools.length > 0).length, withTool);
});

test("skillMethods: a recipe that makes more than one at a time says how many", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const rows = (skill) => bot.sdk.data.server.skillMethods({ skill });
  const makes = (skill, name) => rows(skill).filter((m) => m.name === name && m.makes).map((m) => m.makes);
  assert.deepEqual(makes("herblore", "Anti-odour salt"), [15]);
  assert.deepEqual(makes("cooking", "Soda ash"), [6]);
  assert.deepEqual(makes("fletching", "Arrow shaft"), [15, 30, 45, 60, 75, 90, 105], "a better log makes more");
  assert.deepEqual([makes("smithing", "Bronze nails"), makes("smithing", "Bronze dart tip"), makes("smithing", "Bronze dagger")], [[15], [10], []]);
  // Every row of each skill's own data that makes more than one, and no other.
  const many = (list, amount) => list.map(amount).filter((n) => n > 1).sort((a, b) => a - b);
  const listed = (skill, keep = () => true) => rows(skill).filter((m) => m.makes && keep(m)).map((m) => m.makes).sort((a, b) => a - b);
  const fletching = require("../plugins/skills/data/fletching.json").recipes;
  assert.deepEqual(listed("fletching"), many(fletching, (r) => r.amount));
  assert.deepEqual(listed("herblore"), many(require("../plugins/skills/data/herblore.json").recipes, (r) => r.amount));
  assert.deepEqual(listed("cooking"), many(require("../plugins/skills/data/cooking.json").cookables, (r) => r.cookedAmount));
  const Smithing = require("../plugins/skills/smithing/Data.Smithing");
  assert.deepEqual(listed("smithing", (m) => m.at.locs.includes("Anvil")), many(Smithing.anvilBars().flatMap((bar) => Smithing.productsFor(bar)), (p) => p.amount));
  // A random number: the least and the most (fletching.json amountMax).
  const random = rows("fletching").filter((m) => m.makesMax).map((m) => [m.name, m.makes, m.makesMax]);
  assert.deepEqual(random, [["Ogre arrow shaft", 2, 6], ["Wolfbone arrowtips", 2, 6]]);
});

test("skillMethods: a fletching recipe names the quest TSPS gates it on (fletching.json quest: ogre arrows, brutal arrows)", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const fletch = bot.sdk.data.server.skillMethods({ skill: "fletching" });
  const questsOf = (name) => fletch.find((m) => m.name === name)?.quests;
  assert.deepEqual(questsOf("Ogre arrow shaft"), ["Big Chompy Bird Hunting"]);
  assert.deepEqual(questsOf("Flighted ogre arrow"), ["Big Chompy Bird Hunting"]);
  assert.deepEqual(questsOf("Bronze brutal"), ["Zogre Flesh Eaters"]);
  assert.equal(questsOf("Arrow shaft"), undefined, "an ungated recipe has no quests field");
  // The gate is TSPS's own: Shared.Fletching refuses a recipe whose quest state the player lacks.
  const src = require("node:fs").readFileSync(require("node:path").join(__dirname, "../plugins/skills/fletching/Shared.Fletching.js"), "utf8");
  assert.match(src, /if \(recipe\.quest && !questState\(player, recipe\.quest\)\) return false;/);
});

test("skillMethods: a fletching recipe lists the tools Shared.Fletching wants held (a hammer for crossbows and brutal arrows)", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const fletch = bot.sdk.data.server.skillMethods({ skill: "fletching" });
  const tools = (name) => fletch.find((m) => m.name === name)?.tools;
  // fletching.json groups.crossbows.held; the game answers "You'll need a hammer to do that." without one.
  assert.deepEqual(tools("Bronze crossbow (u)"), [["Hammer"]]);
  // A recipe's own held, in a group with none.
  assert.deepEqual(tools("Bronze brutal"), [["Hammer"]]);
  assert.deepEqual(tools("Arrow shaft"), [["Knife", "Fletching knife"]], "a group's cutting tool is as before");
  assert.deepEqual(tools("Bronze crossbow"), [], "stringing needs none");
});

test("skillMethods: every method and what it makes has the item's name (opal, pearl and barbed bolts were \"null\")", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const all = bot.sdk.data.server.skillMethods();
  const nameless = all.filter((m) => [m.name, ...m.outputs, ...m.inputs.map((i) => i.name), ...m.tools.flat()].includes("null"));
  assert.deepEqual(nameless.map((m) => `${m.skill} ${m.name} from ${m.inputs.map((i) => i.name).join(" and ")}`), []);
  // The ids Shared.Fletching makes (fletching.json OPAL_BOLTS, PEARL_BOLTS, BARBED_BOLTS).
  const made = (tips) => all.find((m) => m.skill === "fletching" && m.level < 60 && m.inputs.some((i) => i.name === tips) && m.makes === 10)?.outputs;
  assert.deepEqual([made("Opal bolt tips"), made("Pearl bolt tips"), made("Barb bolttips")], [["Opal bolts"], ["Pearl bolts"], ["Barbed bolts"]]);
});

test("skillMethods: a smelted bar or anvil product names the quest TSPS gates it on (Blurite, Lunar, dart tips, claws)", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const smithing = bot.sdk.data.server.skillMethods({ skill: "smithing" });
  const questsOf = (name) => smithing.find((m) => m.name === name && m.at?.option === "Smelt")?.quests;
  assert.deepEqual(questsOf("Blurite bar"), ["The Knight's Sword"], "smithing.json quest, as Smelting refuses it");
  assert.deepEqual(questsOf("Lunar bar"), ["Lunar Diplomacy"], "the quest's own furnace handler refuses lunar ore before the staff");
  assert.equal(questsOf("Bronze bar"), undefined);
  // An anvil product's quest too, as Anvil.Smithing refuses it (Data.Smithing products' quest).
  const anvil = (name) => smithing.find((m) => m.name === name && m.at?.locs?.includes("Anvil"))?.quests;
  assert.deepEqual(anvil("Bronze dart tip"), ["The Tourist Trap"]);
  assert.deepEqual(anvil("Iron claws"), ["Death Plateau"]);
  assert.equal(anvil("Bronze dagger"), undefined);
  const anvilSrc = require("node:fs").readFileSync(require("node:path").join(__dirname, "../plugins/skills/smithing/Anvil.Smithing.js"), "utf8");
  assert.match(anvilSrc, /if \(product\.quest && !Core\.questComplete\(player, product\.quest\)\)/);
  const lunar = require("node:fs").readFileSync(require("node:path").join(__dirname, "../plugins/quests/quests/LunarDiplomacy.Quest.js"), "utf8");
  assert.match(lunar, /itemId === LUNAR_ORE && ObjectDefinition\.forId\(objectId\)\?\.getName\?\.\(\) === "Furnace"[\s\S]{0,300}You are not ready to work lunar ore yet/);
});

test("skillMethods: a pottery row names the label its make menu shows (the wheel's Set of cups is an Unfired cup)", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const crafting = bot.sdk.data.server.skillMethods({ skill: "crafting" });
  const menuOf = (name) => crafting.find((m) => m.name === name)?.at?.menu;
  assert.equal(menuOf("Unfired cup"), "Set of cups", "the wheel shows the recipe's shapeLabel");
  assert.equal(menuOf("Unfired pot"), "Pot", "else the recipe's name, capitalised");
  assert.equal(menuOf("Empty cup"), "Cup", "the oven shows the recipe's name");
  // The labels are Pottery.Crafting's own: if its make menu changes, this must change with it.
  const src = require("node:fs").readFileSync(require("node:path").join(__dirname, "../plugins/skills/crafting/Pottery.Crafting.js"), "utf8");
  assert.match(src, /label: \(!firing && recipe\.shapeLabel\) \|\| recipe\.name\[0\]\.toUpperCase\(\) \+ recipe\.name\.slice\(1\)/);
});

test("skillMethods: a bone too big for the backpack is buried where it lies (bones.json groundOnly: bull and giant bones)", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const prayer = bot.sdk.data.server.skillMethods({ skill: "prayer" });
  const bury = (name) => prayer.find((m) => m.kind === "use" && m.name === name);
  assert.deepEqual([bury("Bull bones").option, bury("Bull bones").at], ["Bury", { ground: true }]);
  assert.deepEqual(bury("Giant bones").at, { ground: true });
  assert.equal(bury("Bones").at, null, "an ordinary bone is buried from the inventory");
  // A free world refuses a members bone, so its row says so, by the item (review #10171).
  assert.deepEqual(["Bones", "Big bones", "Bleached bones", "Jogre bones"].map((name) => bury(name).members), [false, false, true, true]);
  for (const name of ["Pasty jogre bones", "Marinated j' bones"]) {
    assert.deepEqual(prayer.filter((m) => m.option === "Bury" && m.name === name).map((m) => m.members), Array(name.startsWith("Pasty") ? 4 : 2).fill(true), name);
  }
  // TSPS's own rule: Prayer.plugin refuses to pick them up and buries them from the ground item's option.
  const src = require("node:fs").readFileSync(require("node:path").join(__dirname, "../plugins/skills/Prayer.plugin.js"), "utf8");
  assert.match(src, /api\.onGroundItemClick\(itemId, 3, buryGroundOnlyBone\)/);
  assert.match(src, /I don't think those will fit in my backpack/);
});

test("skillMethods: a recipe taught outside a quest names its unlock, as the game asks for it (barbarian mixes, super antifire, broad arrows)", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const herb = bot.sdk.data.server.skillMethods({ skill: "herblore" });
  const fletch = bot.sdk.data.server.skillMethods({ skill: "fletching" });
  const unlocksOf = (rows, name) => rows.filter((m) => m.name === name).map((m) => m.unlocks);
  // Mixing.chooseRecipe asks "herblore:unlocked" with herblore.json's unlock: BarbarianTraining answers the attack mix once Otto has
  // asked for it (":started") and every other mix once he has taught them; the Myths' Guild answers super antifire.
  assert.deepEqual(unlocksOf(herb, "Attack mix(2)")[0], ["barbarian_herblore:started"]);
  assert.deepEqual(unlocksOf(herb, "Antipoison mix(2)")[0], ["barbarian_herblore"]);
  assert.deepEqual(unlocksOf(herb, "Super antifire potion(4)")[0], ["super_antifire"]);
  assert.deepEqual(unlocksOf(herb, "Attack potion(3)"), [undefined], "an untaught recipe has no unlocks field");
  // Shared.Fletching asks "slayer:has-unlock" with fletching.json's unlock: broad arrows need the Slayer reward.
  assert.deepEqual(unlocksOf(fletch, "Broad arrows")[0], ["Broader Fletching"]);
  // Every recipe with an unlock in the data has a row that names it, and no row names one the data does not have.
  const herbData = require("../plugins/skills/data/herblore.json").recipes.filter((r) => r.unlock);
  const fletchData = require("../plugins/skills/data/fletching.json").recipes.filter((r) => r.unlock);
  assert.equal(new Set(herb.filter((m) => m.unlocks).map((m) => m.unlocks[0])).size, new Set(herbData.map((r) => r.unlock)).size);
  assert.equal(fletch.filter((m) => m.unlocks).length, fletchData.length);
  // The keys are the ones the answering plugins read.
  const src = (file) => require("node:fs").readFileSync(require("node:path").join(__dirname, "../plugins", file), "utf8");
  assert.match(src("npcs/BarbarianTraining.plugin.js"), /key !== "barbarian_herblore"/);
  assert.match(src("areas/MythsGuild.plugin.js"), /super_antifire/);
});

test("skillMethods: pottery carries the menus' own gates (pot lid: One Small Favour; cups and lid: members)", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const crafting = bot.sdk.data.server.skillMethods({ skill: "crafting" });
  const row = (name) => crafting.find((m) => m.name === name);
  // Pottery.Crafting recipeUnlocked leaves the pot lid out of both menus until One Small Favour (crafting.json unlock), and
  // Shared.Crafting available leaves members recipes out on a free world: a script must see both before it walks to the wheel.
  for (const name of ["Unfired pot lid", "Pot lid"]) assert.deepEqual([row(name)?.quests, row(name)?.members], [["One Small Favour"], true], name);
  for (const name of ["Unfired cup", "Empty cup"]) {
    assert.ok(row(name), name);
    assert.deepEqual([row(name).quests, row(name).members], [undefined, true], name);
  }
  for (const name of ["Unfired pot", "Pot", "Unfired bowl", "Bowl"]) assert.deepEqual([row(name)?.quests, row(name)?.members], [undefined, false], name);
  const pottery = require("../plugins/skills/data/crafting.json").pottery.recipes;
  assert.deepEqual(pottery.filter((r) => r.unlock).map((r) => [r.name, r.unlock.quest]), [["pot lid", "one_small_favour"]], "the only unlocked recipe");
});

test("skillMethods: a pickpocket row names its quest, the NPC ids it claims, and a name no other target has", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const rows = bot.sdk.data.server.skillMethods({ skill: "thieving" }).filter((m) => m.at?.option === "Pickpocket");
  const row = (name) => rows.find((m) => m.name === name);
  // Pickpocket.Thieving refuses a target until its quest is done: the Digsite student (The Dig Site, for the Teddy), the elves.
  assert.deepEqual(row("student")?.quests, ["The Dig Site"]);
  assert.deepEqual(row("elf prifddinas")?.quests, ["Song of the Elves"]);
  assert.deepEqual(row("elf lletya")?.quests, ["Mourning's End Part I"]);
  assert.equal(row("man")?.quests, undefined, "an ungated target has no quests field");
  // The level-20 "Guard" is the H.A.M. storeroom's (ids 4522-4526), not every Guard: its row says which NPCs count.
  assert.deepEqual([row("ham storeroom guard")?.level, row("ham storeroom guard")?.at.npcIds], [20, [4522, 4523, 4524, 4525, 4526]]);
  assert.deepEqual([row("guard")?.level, row("guard")?.at.npcIds], [40, undefined]);
  // Two targets are stolen from by another option of their menu (pickpocketing.json `option`): neither has a Pickpocket to click.
  const data = require("../plugins/skills/data/pickpocketing.json").targets.filter((d) => !d.option);
  const thieving = bot.sdk.data.server.skillMethods({ skill: "thieving" });
  const option = (name) => thieving.find((m) => m.kind === "gather" && m.at?.npcs?.includes(name))?.at.option;
  assert.deepEqual([option("Digsite workman"), option("Desert Phoenix")], ["Steal-from", "Grab-feather"]);
  // A row's name is its identity: no two pickpocket rows share one, and every target in the data has its row.
  assert.equal(new Set(rows.map((m) => m.name)).size, rows.length);
  assert.equal(rows.length, data.length);
  assert.equal(rows.filter((m) => m.quests).length, data.filter((d) => d.quest).length);
  // The gate is the one Pickpocket.Thieving checks, by the target's quest.
  const src = require("node:fs").readFileSync(require("node:path").join(__dirname, "../plugins/skills/thieving/Pickpocket.Thieving.js"), "utf8");
  assert.match(src, /if \(target\.quest && !questComplete\(player, target\.quest\.key\)\)/);
});

test("skillMethods: Prayer lists the altar offerings and the Ectofuntus chain from TSPS's own data, not only burying", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const prayer = bot.sdk.data.server.skillMethods({ skill: "prayer" });
  const bones = require("../plugins/skills/data/bones.json");
  const altar = require("../plugins/skills/data/bone-altars.json").altars[0];
  const buryXp = bones.bones.find((b) => b.obj === "bones").xp;
  // The Chaos altar (BoneAltars): the bone used on it for xpScale times its burying XP, on the altar's own tile, members.
  const offer = prayer.find((m) => m.kind === "offer" && m.name === "Bones on the Chaos altar");
  assert.ok(offer, "an offer row per bone and altar");
  // The XP the game awards: SkillManager floors to tenths (bone-altars.test.cjs pins bones at 15.7, bat bones at 18.5).
  assert.equal(offer.xp, Math.floor(buryXp * altar.xpScale * 10 + 1e-6) / 10);
  assert.equal(offer.xp, 15.7);
  assert.equal(prayer.find((m) => m.kind === "offer" && m.name === "Bat bones on the Chaos altar").xp, 18.5);
  for (const row of prayer.filter((m) => m.xp != null)) assert.equal(row.xp, Math.floor(row.xp * 10 + 1e-6) / 10, `${row.name}: XP in tenths`);
  assert.deepEqual(offer.at, { locs: ["Chaos altar"], npcs: [], use: "Bones", tile: { x: altar.x, y: altar.y, z: altar.z } });
  assert.deepEqual([offer.inputs, offer.outputs, offer.spareChance, offer.members], [[{ name: "Bones", count: 1 }], [], altar.spareChance, true]);
  // A bone's Prayer level (bones.json `level`) gates burying and offering it alike: superior dragon bones at 70.
  const superior = bones.bones.find((b) => b.obj === "dragon_bones_superior");
  assert.deepEqual(prayer.filter((m) => m.inputs[0]?.name === "Superior dragon bones" && m.kind !== "make").map((m) => [m.kind, m.level]), [["use", superior.level], ["offer", superior.level]]);
  // Bones handled only on the ground are never offered (bones.json groundOnly).
  const groundOnly = bones.bones.filter((b) => b.groundOnly).length;
  assert.ok(groundOnly > 0);
  assert.equal(prayer.filter((m) => m.kind === "offer").length, bones.bones.length - groundOnly);
  // The Ectofuntus: bone + pot at the loader makes bonemeal, a bucket at the pool fills with slime, both used on the Ectofuntus worship.
  const grind = prayer.find((m) => m.name === "Bonemeal" && m.kind === "make");
  assert.deepEqual([grind.inputs.map((i) => i.name), grind.outputs, grind.at.locs, grind.at.use, grind.xp], [["Bones", "Pot"], ["Bonemeal"], ["Loader"], "Bones", 0]);
  const slime = prayer.find((m) => m.name === "Bucket of slime");
  assert.deepEqual([slime.inputs.map((i) => i.name), slime.outputs, slime.at.locs], [["Bucket"], ["Bucket of slime"], ["Pool of Slime"]]);
  const worship = prayer.find((m) => m.name === "Worship with Bonemeal");
  assert.equal(worship.xp, bones.bonemeal.find((b) => b.obj === "pot_bonemeal").xp);
  assert.deepEqual([worship.inputs.map((i) => i.name), worship.outputs, worship.at.locs, worship.members], [["Bonemeal", "Bucket of slime"], ["Pot", "Bucket"], ["Ectofuntus"], true]);
  // The catalogue's locs are placed on the map, so a script finds them with read.objectSites.
  for (const name of ["Loader", "Pool of Slime", "Ectofuntus"]) assert.ok(bot.sdk.data.cache.objectSites({ name, limit: 1 }).length, name + " is on the map");
  assert.ok(bot.sdk.data.cache.objectSites({ name: "Chaos altar", near: altar, radius: 2 }).length, "the offering altar is at its tile");
});

test("skillMethods: Magic casts list their runes, and the spellbook teleports are there with where they land", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const { result } = await bot.run(async (sdk) => sdk.data.server.skillMethods({ skill: "magic" }).filter((m) => m.kind === "cast"), { maxTicks: 10 });
  const named = (name) => result.find((m) => m.name === name);
  // Wind Strike: 1 Air rune and 1 Mind rune (the game's spell table).
  assert.deepEqual(named("Wind Strike").inputs.map((i) => `${i.count} ${i.name}`).sort(), ["1 Air rune", "1 Mind rune"]);
  assert.deepEqual(result.filter((m) => !m.inputs.length).map((m) => m.name), [], "every cast takes runes");
  // The hardest a spell hits (Wiki: Wind Strike 2, Fire Bolt 12, Ice Barrage 30); one that only curses, and a teleport, has none.
  assert.deepEqual(["Wind Strike", "Fire Bolt", "Ice Barrage", "Confuse", "Varrock Teleport"].map((n) => named(n).maxHit), [2, 12, 30, undefined, undefined]);
  // It grows with the Magic level (Wiki: a strike hits as hard as the best strike the caster has the level for; Magic Dart 10 + a tenth).
  const hitAt = (n, level) => (named(n).maxHits ?? [{ level: 1, maxHit: named(n).maxHit }]).filter((s) => s.level <= level).at(-1).maxHit;
  assert.deepEqual(["Wind Strike", "Wind Bolt", "Wind Blast", "Wind Wave", "Wind Surge", "Fire Strike", "Ice Barrage"].map((n) => hitAt(n, 99)), [8, 12, 16, 20, 24, 8, 30]);
  assert.deepEqual([hitAt("Wind Strike", 12), hitAt("Wind Strike", 13), hitAt("Magic Dart", 50), hitAt("Magic Dart", 99)], [6, 8, 15, 19]);
  assert.deepEqual(["Fire Blast", "Smoke Rush", "Ghostly Grasp"].map((n) => named(n).at.spellbook), ["normal", "ancient", "arceuus"], "the book each is cast from");
  // The staff a cast cannot do without, and a spell only some targets take (Wiki: Iban Blast, Saradomin Strike; Crumble Undead).
  for (const [name, some] of [["Iban Blast", ["Iban's staff", "Iban's staff (u)"]], ["Saradomin Strike", ["Saradomin staff", "Staff of Light"]],
    ["Claws Of Guthix", ["Guthix staff", "Staff of Balance", "Void knight mace"]], ["Flames Of Zamorak", ["Staff of the Dead", "Zamorak staff"]], ["Magic Dart", ["Slayer's staff", "Slayer's staff (e)", "Staff of the Dead"]]]) {
    for (const staff of some) assert.ok(named(name).staves?.includes(staff), `${name}: ${staff} in ${named(name).staves}`);
    assert.ok(!named(name).staves.includes("Staff of fire"), name);
  }
  assert.equal(named("Fire Blast").staves, undefined);
  assert.deepEqual(result.filter((m) => m.limitedTargets).map((m) => m.name).sort(), ["Crumble Undead", "Dark Demonbane", "Inferior Demonbane", "Superior Demonbane"]);
  // Varrock Teleport: level 25, 35 XP, 1 Law, 3 Air, 1 Fire, landing in Varrock's square.
  const varrock = named("Varrock Teleport");
  assert.equal(varrock.level, 25);
  assert.equal(varrock.xp, 35);
  assert.deepEqual(varrock.inputs.map((i) => `${i.count} ${i.name}`).sort(), ["1 Fire rune", "1 Law rune", "3 Air rune"]);
  assert.deepEqual(varrock.at, { spell: "Varrock Teleport", spellbook: "normal", teleport: { x: 3213, y: 3424, z: 0 } });
  assert.equal(named("Teleport to House")?.at.spellbook, "normal");
  assert.equal(named("Teleport to House").at.teleport, null, "it lands in or outside the player's own house, not one tile");
  assert.equal(named("Lassar Teleport")?.at.spellbook, "ancient");
  // Wiki: Varrock, Lumbridge and Falador are the free teleports; the rest, and Wind Strike's members-only cousins, are members.
  assert.deepEqual(result.filter((m) => m.at.teleport !== undefined && !m.members).map((m) => m.name).sort(),
    ["Falador Teleport", "Lumbridge Teleport", "Varrock Teleport"]);
  assert.equal(named("Wind Strike").members, false);
  // Combat spells: the free ones of the normal book are free (Bind and Snare, as standard-binding-spells pins, and Tele Block, free-to-play
  // since 6 June 2019 per the Wiki); every Ancient and Arceuus spell is members (Wiki), and so are the waves.
  assert.deepEqual(["Fire Blast", "Crumble Undead", "Bind", "Snare", "Teleblock"].map((n) => named(n).members), [false, false, false, false, false]);
  assert.deepEqual(["Wind Wave", "Ice Barrage", "Smoke Rush", "Ghostly Grasp", "Dark Lure"].map((n) => named(n).members), [true, true, true, true, true]);
  assert.equal(varrock.quests, undefined, "an ungated cast names no quest");
  // The quests the game checks before the cast (SpellTeleports' QUEST_LOCKED_SPELLS, Watchtower, Ape Atoll, the Ancient book).
  assert.deepEqual(named("Ardougne Teleport").quests, ["Plague City"]);
  assert.deepEqual(named("Kourend Castle Teleport").quests, ["Client of Kourend"]);
  assert.deepEqual(named("Trollheim Teleport").quests, ["Eadgar's Ruse"]);
  assert.deepEqual(named("Watchtower Teleport").quests, ["Watchtower"]);
  assert.deepEqual(named("Ape Atoll Teleport").quests, ["Recipe for Disaster"]);
  assert.deepEqual(named("Lassar Teleport").quests, ["Desert Treasure I"]);
  assert.equal(named("Lassar Teleport").members, true);
});

test("skillMethods: Crafting lists soft clay, clay softened with a container of water, as Pottery.Crafting.js makes it", async (t) => {
  // A potter's soft clay came only from soft clay rocks (Mining 70), so a script with clay and a bucket of water knew no way to it.
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const soft = bot.sdk.data.server.skillMethods({ skill: "crafting" }).find((m) => m.name === "Soft clay" && m.kind === "make");
  assert.ok(soft, "a soft clay row");
  const waters = require("../plugins/skills/data/crafting.json").pottery.waterContainers;
  assert.deepEqual([soft.level, soft.xp, soft.at, soft.tools], [1, 0, null, []]);
  assert.deepEqual(soft.inputs[0], { name: "Clay", count: 1 });
  assert.equal(soft.inputs[1].count, 1);
  assert.equal(soft.inputs[1].any.length, waters.length, "every container Pottery.Crafting.js accepts");
  assert.ok(soft.inputs[1].any.includes("Bucket of water") && soft.inputs[1].any.includes(soft.inputs[1].name));
  assert.deepEqual(soft.outputs, ["Soft clay"]);
});

test("skillMethods: a combat row says the Slayer gear its monster asks for, from TSPS's slayer-gear and slayer-finishers data", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const { NpcSpawnDefinition, NpcDefinition } = bot.core, spawnsOf = NpcSpawnDefinition.all;
  // The first attackable NPC of each name in the cache (the scenario world spawns none of them).
  const wanted = ["Harpie Bug Swarm", "Banshee", "Kurask", "Gargoyle", "Rockslug", "Wall beast", "Zygomite", "Sourhog", "Cave horror", "Killerwatt", "Warped Tortoise", "Man"], found = new Map();
  for (let id = 0; id < 16000 && found.size < wanted.length; id++) {
    const d = NpcDefinition.forId(id), name = d?.getName?.();
    if (wanted.includes(name) && !found.has(name) && d.isAttackable?.() === true && (d.getCombatLevel?.() ?? 0) > 0) found.set(name, id);
  }
  const ids = wanted.map((n) => found.get(n));
  assert.deepEqual(wanted.filter((n) => !Number.isInteger(found.get(n))), [], "an attackable NPC of each name in the cache");
  NpcSpawnDefinition.all = () => [...spawnsOf.call(NpcSpawnDefinition), ...ids.map((id) => ({ getId: () => id }))];
  t.after(() => { NpcSpawnDefinition.all = spawnsOf; });
  const { result } = await bot.run(async (sdk) => {
    const fights = sdk.data.server.skillMethods({ skill: "attack" });
    const of = (name) => fights.find((m) => m.name === name)?.needs ?? null;
    return { harpie: of("Harpie Bug Swarm"), banshee: of("Banshee"), kurask: of("Kurask"), gargoyle: of("Gargoyle"), rockslug: of("Rockslug"), wall: of("Wall beast"), man: of("Man"),
      zygomite: of("Zygomite"), sourhog: of("Sourhog"), caveHorror: of("Cave horror"), killerwatt: of("Killerwatt"), warped: of("Warped Tortoise"),
      masters: sdk.data.server.skillMethods({ skill: "slayer" }).filter((m) => m.kind === "task").map((m) => [m.name, m.replacesTasks]) };
  }, { maxTicks: 10 });
  assert.deepEqual(result.harpie, { harmWorn: ["Lit bug lantern"] });
  assert.deepEqual(result.warped, { harmCarried: ["Crystal chime"] });
  assert.deepEqual(result.banshee.protect, ["Earmuffs", "Slayer helmet"]);
  assert.deepEqual(result.kurask.harmWith, { weapons: ["Leaf-bladed"], ammo: ["broad"], spells: ["Magic Dart"] });
  assert.deepEqual([result.gargoyle.finish.threshold, result.gargoyle.finish.items.includes("Rock hammer")], [8, true]);
  assert.deepEqual(result.rockslug.finish.consumed, ["Bag of salt"]);
  assert.deepEqual(result.rockslug.finish.weapons, ["Brine sabre"], "a brine sabre wielded lets it die outright");
  // Every charge of the spray finishes a zygomite (Finishers.Slayer accepts each), not only a full one.
  assert.equal(result.zygomite.finish.sprays.length, 10);
  assert.ok(result.zygomite.finish.sprays.includes("Fungicide spray 1") && result.zygomite.finish.sprays.includes("Fungicide spray 10"));
  // A helmet protects from a sourhog only after A Porcine of Interest (Equipment.Slayer gogglesGiven).
  assert.deepEqual(result.sourhog.protectQuests, { "Slayer helmet": ["A Porcine of Interest"] });
  assert.equal(result.banshee.protectQuests, undefined);
  assert.equal(result.wall.grab, true);
  // CaveHorror.Slayer: without the witchwood icon every attack is the unblockable scream.
  assert.deepEqual(result.caveHorror, { protect: ["Witchwood icon"] });
  // Killerwatt.plugin: without insulated boots both its attacks reach 15, not 6.
  assert.deepEqual(result.killerwatt, { protect: ["Insulated boots"] });
  assert.equal(result.man, null, "an ordinary monster asks nothing");
  assert.deepEqual(result.masters.find(([n]) => n === "Turael"), ["Turael", true]);
  assert.deepEqual(result.masters.find(([n]) => n === "Vannaka"), ["Vannaka", false]);
  assert.deepEqual(result.masters.find(([n]) => n === "Spria"), ["Spria", false], "as slayer-masters.json has it (Masters.Slayer refuses)");
});

test("skillMethods: cannonballs are a smithing row: a steel bar used on a furnace with an ammo mould, after Dwarf Cannon", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const ball = bot.sdk.data.server.skillMethods({ skill: "smithing" }).find((m) => m.name === "Steel cannonball");
  assert.deepEqual([ball.inputs, ball.tools, ball.makes, ball.quests, ball.members, ball.at.use, ball.at.menu],
    [[{ name: "Steel bar", count: 1 }], [["Ammo mould", "Double ammo mould"]], 4, ["Dwarf Cannon"], true, "Steel bar", "Steel cannonball"]);
  assert.ok(ball.at.locs.includes("Furnace"));
});

test("skillMethods: a trap set on the map names its loc, option and what setting it takes (deadfall, net, pit, monkey)", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const rows = bot.sdk.data.server.skillMethods({ skill: "hunter" });
  const row = (name) => rows.find((m) => m.name === name);
  const kebbit = row("Wild kebbit");
  assert.deepEqual([kebbit.tools, kebbit.inputs[0].name, kebbit.at.locs, kebbit.at.option], [[["Knife"]], "Logs", ["Boulder"], "Set-trap"]);
  const swamp = row("Swamp lizard");
  assert.deepEqual([swamp.inputs, swamp.at.locs, swamp.at.bait], [[{ name: "Net trap", count: 1 }], ["Young tree"], "Guam tar"]);
  assert.equal(row("Spined larupia").at.tease, true);
  assert.ok(row("Spined larupia").at.locIds.length > 0, "the pits are on the map");
  assert.deepEqual(row("Maniacal monkey").inputs, [{ name: "Banana", count: 1 }]);
  assert.deepEqual(row("Net trap").inputs.map((i) => i.name), ["Rope", "Small fishing net"]);
  assert.equal(row("Net trap").level, 29, "Traps.Hunter combineNet asks 29 (review #9198)");
  const fishing = bot.sdk.data.server.skillMethods({ skill: "fishing" });
  const fish = (name) => fishing.find((m) => m.name === name);
  assert.deepEqual([fish("Raw monkfish").quests, fish("Raw shrimps").quests], [["Swan Song"], undefined]);
  // Spots whose options mean other fish than elsewhere (Fishing.plugin SPOT_TOOLS_BY_NPC) name the NPCs that give theirs.
  const special = ["Raw monkfish", "Raw anglerfish", "Raw karambwan", "Raw karambwanji", "Raw lava eel", "Infernal eel", "Sacred eel", "Raw cave eel", "Frog spawn", "Minnow", "Raw guppy", "Raw catfish"];
  assert.deepEqual(special.filter((name) => !fish(name)?.at.npcIds?.length), []);
  assert.deepEqual([fish("Raw monkfish").level, fish("Raw monkfish").tools, fish("Raw monkfish").at.option], [62, [["Small fishing net"]], "Net"]);
  assert.deepEqual(fish("Raw karambwan").inputs, [{ name: "Raw karambwanji", count: 1 }]);
  assert.ok(fish("Infernal eel").at.wear.includes("Ice gloves"));
  // The name its spots are found by.
  assert.deepEqual([fish("Raw monkfish").at.tool, fish("Raw lobster").at.tool, fishing.find((m) => m.name === "Raw pike" && !m.at.share).at.tool], ["MONKFISH_NET", "LOBSTER_POT", "PIKE_ROD"]);
  assert.deepEqual(["Raw monkfish", "Raw karambwan", "Raw jumbo squid", "Raw guppy"].map((name) => fish(name).members), [true, true, true, false], "as the cache marks the fish");
  for (const name of ["Raw swordtip squid", "Raw jumbo squid"]) {
    const [harpoon, lanterns] = fish(name).tools;
    assert.deepEqual(harpoon, ["Harpoon"]);
    assert.ok(["Bullseye lantern", "Sapphire lantern", "Lit bug lantern"].every((lit) => lanterns.includes(lit)), `${name}: ${lanterns}`);
    assert.deepEqual(fish(name).at.lanternIds, [...require("../plugins/skills/Fishing.plugin").LIT_LANTERNS]);
  }
  assert.equal(fish("Raw shrimps").at.npcIds, undefined, "a spot that goes by its options needs no ids");
  // The spots fished from a boat say so, with the boat they need, and come after the shore's row for the same fish.
  const { BOAT_SPOTS } = require("../plugins/skills/Fishing.plugin");
  const boats = fishing.filter((m) => m.at.boat);
  assert.deepEqual([...new Set(boats.flatMap((m) => m.at.npcIds))].sort(), [...BOAT_SPOTS.keys()].sort());
  assert.ok(fishing.every((m) => m.at.boat || !(m.at.npcIds ?? []).some((id) => BOAT_SPOTS.has(id))));
  assert.deepEqual(["Raw shrimps", "Raw sardine", "Raw karambwan", "Raw anglerfish", "Raw monkfish"].map((name) => [fish(name).at.boat, boats.find((m) => m.name === name)?.at.boat]),
    [[undefined, "raft"], [undefined, "any"], [undefined, "raft"], [undefined, "any"], [undefined, "raft"]]);
  assert.equal(boats.find((m) => m.name === "Raw shrimps").at.option, "Small net", "the option as the boat spot spells it");
  // A spot that lands one item off a table a catch: a row an item, with how often it is that one.
  const share = (tool, name) => fishing.find((m) => m.at.tool === tool && m.name === name)?.at.share;
  assert.deepEqual([share("PARK_NET", "Jade"), share("PARK_NET", "Broken glass"), share("STRANGLEWOOD_ROD", "Loop half of key")], [0.01, 0.2964, 0.001515]);
  for (const tool of ["PARK_NET", "STRANGLEWOOD_ROD"]) {
    const one = fishing.filter((m) => m.at.tool === tool && m.name !== "Loop half of key").reduce((sum, m) => sum + m.at.share, 0);
    assert.ok(Math.abs(one - 1) < 0.001, `${tool}: every catch is one of its items (${one})`);
  }
  // The quests the traps are learned in: Traps.Hunter refuses a box trap or a maniacal monkey's without them.
  assert.deepEqual([row("Ferret").quests, row("Maniacal monkey").quests, row("Wild kebbit").quests], [["Eagles' Peak"], ["Monkey Madness II"], undefined]);
  // Every trap row now says what it takes: no empty tool group.
  assert.deepEqual(rows.filter((m) => (m.tools ?? []).some((g) => !g.length)).map((m) => m.name), []);
});

test("skillMethods: a tree, fruit tree or bush row carries its health-check XP (checkXp), most of a tree's Farming XP", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const rows = bot.sdk.data.server.skillMethods({ skill: "farming" });
  const oak = rows.find((m) => m.name === "Oak logs");
  assert.ok(oak.checkXp > 400, JSON.stringify(oak));
  assert.ok(rows.find((m) => m.name === "Redberries").checkXp > 0);
  assert.equal(rows.find((m) => m.name === "Potato").checkXp, undefined, "an allotment has no health check");
});

test("skillMethods: a tree row says how its sapling is raised (raise: seed, seedling, plant pots, trowel, watering can)", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const oak = bot.sdk.data.server.skillMethods({ skill: "farming" }).find((m) => m.name === "Oak logs");
  assert.deepEqual([oak.raise.seed, oak.raise.seedling, oak.raise.watered, oak.raise.pot, oak.raise.filled, oak.raise.tools[0]],
    ["Acorn", "Oak seedling", "Oak seedling (w)", "Empty plant pot", "Filled plant pot", ["Gardening trowel"]]);
  assert.ok(oak.raise.tools[1].includes("Watering can(8)"), JSON.stringify(oak.raise.tools[1]));
});

test("skillMethods: a furniture row names its spaces (hotspot loc, rooms, build menu row) and its nails", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const rows = bot.sdk.data.server.skillMethods({ skill: "construction" });
  const chair = rows.find((m) => m.name === "Crude wooden chair");
  const space = chair.at.spaces.find((s) => s.name === "Chair space");
  assert.ok(space, JSON.stringify(chair.at));
  assert.equal(space.slot, 1);
  assert.ok(space.rooms.includes("parlour"), JSON.stringify(space));
  const nails = chair.inputs.find((i) => i.any?.includes("Bronze nails"));
  assert.ok(nails && nails.count > 0, JSON.stringify(chair.inputs));
  const oak = rows.find((m) => m.name === "Oak chair");
  assert.equal(oak.at.spaces.find((s) => s.name === "Chair space")?.slot, 4, "parlour chairs: crude, wooden, rocking, oak");
  assert.ok(rows.filter((m) => m.at?.spaces?.length).length > 300, "most furniture has a space");
  // The second skill the cache asks for: the kitchen's barrels Cooking, the rune cases Runecraft.
  assert.deepEqual([chair.skills, rows.find((m) => m.name === "Beer barrel").skills, rows.find((m) => m.name === "Rune case 1").skills],
    [undefined, { Cooking: 5 }, { Runecrafting: 14 }]);
});

test("skillMethods: rooms (kind room: type id, level, cost in coins) and the sawmill's planks (logs and coins to an operator's Buy-plank)", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const rows = bot.sdk.data.server.skillMethods({ skill: "construction" });
  const kitchen = rows.find((m) => m.kind === "room" && m.name === "kitchen");
  assert.ok(kitchen, rows.filter((m) => m.kind === "room").map((m) => m.name).join(", "));
  assert.deepEqual([kitchen.level, kitchen.xp, kitchen.inputs[0].name, kitchen.at.room.key], [5, 0, "Coins", "KITCHEN"]);
  assert.ok(kitchen.inputs[0].count >= 1000 && Number.isInteger(kitchen.at.room.id));
  assert.equal(rows.filter((m) => m.kind === "room" && m.name === "skill hall").length, 1, "a hall's upstairs half is not a room of its own");
  const plank = rows.find((m) => m.name === "Plank" && m.at?.option === "Buy-plank");
  assert.deepEqual([plank.kind, plank.xp, plank.outputs, plank.at.menu], ["make", 0, ["Plank"], "Wood - 100gp"]);
  // Every plank's `menu` is the line the operator's menu shows, its price with it, not the log's own name.
  const menus = rows.filter((m) => m.at?.option === "Buy-plank").map((m) => m.at.menu);
  assert.ok(menus.includes("Oak - 250gp") && menus.includes("Rosewood - 7,500gp"), menus.join(", "));
  assert.deepEqual(plank.inputs.map((i) => [i.name, i.count]), [["Logs", 1], ["Coins", 100]]);
  assert.ok(plank.at.npcs.includes("Sawmill operator"));
  assert.ok(rows.some((m) => m.name === "Oak plank" && m.at?.option === "Buy-plank"));
  assert.deepEqual(["Plank", "Oak plank", "Teak plank", "Mahogany plank"].map((name) => rows.find((m) => m.name === name && m.at?.option === "Buy-plank")?.members), [true, true, true, true], "a free world's operators don't trade (Wiki, Sawmill operator)");
});

test("skillMethods: a food is cooked where the game cooks it: Camdozaal's fish at its preparation table, a spit roast on a fire", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const food = (name) => bot.sdk.data.server.skillMethods({ skill: "cooking" }).find((m) => m.name === name);
  const Cookers = require("../plugins/skills/data/cooking.json").cookables;
  const table = food("Guppy").at.locs;
  assert.equal(table.length, 1);
  assert.ok(bot.sdk.data.cache.objectSites({ name: table[0], limit: 1 }).length, table[0] + " is on the map");
  assert.equal(Cookers.filter((row) => row.facility).length, 4, "guppy, cavefish, tetra and catfish");
  assert.deepEqual(["Cavefish", "Tetra", "Catfish"].map((name) => food(name).at.locs), [table, table, table]);
  // Cut up with a knife, in the ruins Below Ice Mountain opens.
  for (const name of ["Guppy", "Cavefish", "Tetra", "Catfish"]) assert.deepEqual([food(name).tools, food(name).quests], [[["Knife"]], ["Below Ice Mountain"]], name);
  assert.deepEqual([food("Roast bird meat").at.locs, food("Roast bird meat").skills], [["Fire"], { Firemaking: 20 }]);
  assert.deepEqual(food("Shrimps").at.locs, ["Range", "Cooking range", "Fire"]);
  assert.equal(food("Karambwanji").duringQuest, "Tai Bwo Wannai Trio");
  assert.equal(food("Shrimps").duringQuest, undefined);
  // The better hunter meats: refused until so many Hunters' Rumours are finished.
  assert.deepEqual([food("Cooked kyatt").unlocks, food("Shrimps").unlocks], [["hunter_rumours:25"], undefined]);
  assert.equal(Cookers.filter((row) => row.rumours).length, 6);
  // Poison karambwan until Tinsay has taught the cooking, after the quest.
  const karambwan = food("Cooked karambwan");
  assert.deepEqual([karambwan.quests, karambwan.unlocks], [["Tai Bwo Wannai Trio"], ["cooked_karambwan"]]);
});
