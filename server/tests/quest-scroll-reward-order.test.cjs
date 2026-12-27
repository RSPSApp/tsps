// node --test tests/quest-scroll-reward-order.test.cjs
// The completion scroll's reward lines in each quest's recorded order.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const path = require("node:path");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { PluginManager } = require("../dist/plugins/PluginManager");
const runtime = require("../plugins/quests/QuestRuntime");

const QUESTS = {
  the_red_reef: "RedReef",
  shadows_of_custodia: "ShadowsOfCustodia",
  troubled_tortugans: "TroubledTortugans",
  scrambled: "Scrambled",
  "The Blood Moon Rises": "TheBloodMoonRises",
  "The Final Dawn": "TheFinalDawn",
  "Perilous Moons": "PerilousMoons",
  "The Fremennik Exiles": "TheFremennikExiles",
  "Secrets of the North": "SecretsOfTheNorth",
  "Defender of Varrock": "DefenderOfVarrock",
  "While Guthix Sleeps": "WhileGuthixSleeps",
  "A Night at the Theatre": "ANightAtTheTheatre",
};

before(async () => {
  const { CachePipeline } = require("../dist/game/cache/CachePipeline");
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  for (const file of Object.values(QUESTS)) require(`../plugins/quests/quests/${file}.Quest`)(PluginManager.createApi(`${file}ScrollTest`));
});

const scroll = (key) => runtime.rewardLines(runtime.getRegisteredQuests()
  .findLast((quest) => quest.key === key || quest.name === key)).slice(1);

test("Red Reef: the access on two lines, the schematic, then XP (rsprox 238/04152.txt:62418-62423)", () => {
  assert.deepEqual(scroll("the_red_reef"), ["2 Quest Points", "Great Conch Sacred Grove", "Access", "Bosun's Workbench Schematic",
    "15,000 Sailing XP", "5,000 Smithing XP"]);
});

test("Shadows of Custodia: the den, then XP (rsprox 238/04190.txt:32757-32763)", () => {
  assert.deepEqual(scroll("shadows_of_custodia"), ["2 Quest Points", "Stalker Den Access", "10,000 Slayer XP", "4,000 Hunter XP",
    "3,000 Fishing XP", "3,000 Construction XP"]);
});

test("Troubled Tortugans: the conch, then XP (rsprox 235/03456.txt)", () => {
  assert.deepEqual(scroll("troubled_tortugans"), ["1 Quest Point", "Great Conch Access", "10,000 Sailing XP", "8,000 Slayer XP"]);
});

test("Scrambled keeps the usual order: XP before the item", () => {
  const lines = scroll("scrambled");
  assert.equal(lines[0], "1 Quest Point");
  assert.ok(lines.indexOf("Your very own egg") > lines.findLastIndex((line) => line.endsWith(" XP")));
});

test("The Blood Moon Rises: the Sunspear, Vampyrium, then the tome (rsprox_transcripts/239/4272.txt tick 131392-131395)", () => {
  assert.deepEqual(scroll("The Blood Moon Rises"), ["4 Quest Points", "The Sunspear", "Access to Vampyrium", "A Tome of Experience"]);
});

test("The Final Dawn: the blade, Mokhaiotl and the lamp, then XP (leagues-vi 237/1162.txt tick 136488-136494)", () => {
  assert.deepEqual(scroll("The Final Dawn"), ["3 Quest Points", "The Arkan Blade", "Access to Mokhaiotl", "55,000 Combat XP Lamp",
    "55,000 Thieving XP", "25,000 Fletching XP", "25,000 Runecrafting XP"]);
});

test("Perilous Moons: Neypotzli, then XP (rsprox_transcripts/226/1693.txt tick 55584)", () => {
  assert.deepEqual(scroll("Perilous Moons"), ["2 Quest Points", "Access to Neypotzli", "40,000 Slayer XP", "5,000 Runecraft XP",
    "5,000 Hunter XP", "5,000 Fishing XP"]);
});

test("The Fremennik Exiles: XP, then only V's Shield (leagues-v 227/1768.txt tick 75844)", () => {
  assert.deepEqual(scroll("The Fremennik Exiles"), ["2 Quest Points", "50,000 Slayer XP", "50,000 Crafting XP", "30,000 Runecraft XP",
    "V's Shield"]);
});

test("Secrets of the North: Ghorrock, then XP (rsprox_transcripts/226/1694.txt tick 120072)", () => {
  assert.deepEqual(scroll("Secrets of the North"), ["2 Quest Points", "Ghorrock Dungeon Access", "60,000 Agility XP", "50,000 Thieving XP",
    "40,000 Hunter XP"]);
});

test("Defender of Varrock: Zemouregal's base, then XP, no Kudos line (rsprox_transcripts/226/1636.txt tick 57277)", () => {
  assert.deepEqual(scroll("Defender of Varrock"), ["2 Quest Points", "Zemouregal's Base Access", "15,000 Smithing XP", "15,000 Hunter XP"]);
});

test("While Guthix Sleeps: the temple access on two lines, then XP (rsprox_transcripts/226/1696.txt tick 64736)", () => {
  assert.deepEqual(scroll("While Guthix Sleeps"), ["5 Quest Points", "Ancient Guthixian Temple", "Access", "80,000 Thieving XP",
    "75,000 Farming XP", "75,000 Herblore XP", "50,000 Hunter XP"]);
});

test("A Night at the Theatre: the lamps after the points (leagues-v 227/101.txt tick 644090)", () => {
  assert.deepEqual(scroll("A Night at the Theatre"), ["2 Quest Points", "4 Antique Lamps"]);
});

test("registerQuest refuses rewardLines, which the scroll never reads", () => {
  assert.throws(() => runtime.registerQuest(PluginManager.createApi("RewardLinesTest"), { key: "reward_lines_test", name: "Reward lines test",
    rewardLines: ["Never shown"] }), /rewardLines/);
});
