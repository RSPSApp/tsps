const { Skill } = require("../../src/main/typescript/elvarg/game/model/Skill");
const { Equipment } = require("../../src/main/typescript/elvarg/game/model/container/impl/Equipment");
const { Animation } = require("../../src/main/typescript/elvarg/game/model/Animation");
const { Task } = require("../../src/main/typescript/elvarg/game/task/Task");
const { MapObjects } = require("../../src/main/typescript/elvarg/game/entity/impl/object/MapObjects");
const { GameObject } = require("../../src/main/typescript/elvarg/game/entity/impl/object/GameObject");
const WorldDefinition = require("../../src/main/typescript/elvarg/game/definition/WorldDefinition");
const { CacheDefinitions } = require("../../src/main/typescript/elvarg/game/cache/CacheDefinitions");
const { ItemIds, ObjectIds } = require("../../src/main/typescript/elvarg/util/IdEnums");
const { ItemIdentifiers } = require("../../src/main/typescript/elvarg/util/ItemIdentifiers");
const { ObjectIdentifiers } = require("../../src/main/typescript/elvarg/util/ObjectIdentifiers");
const InfernalPickaxe = require("./mining/InfernalPickaxe.Mining");
const Storage = require("../items/storage/Common.StorageItems");
const CrystalPickaxe = require("./mining/CrystalPickaxe.Mining");
const ClueGeodes = require("./mining/ClueGeodes.Mining");
const CalcifiedWater = require("./mining/CalcifiedWater.Mining");
const Saltpetre = require("./mining/Saltpetre.Mining");
const VarrockArmour = require("./mining/VarrockArmour.Mining");
const ProspectorOutfit = require("./mining/ProspectorOutfit.Mining");
const AncientEssence = require("./mining/AncientEssence.Mining");
const DaeyaltEssence = require("./mining/DaeyaltEssence.Mining");
const DenseRunestone = require("./mining/DenseRunestone.Mining");
const InfernalShaleDeposit = require("./mining/InfernalShaleDeposit.Mining");
const RubiumDeposit = require("./mining/RubiumDeposit.Mining");
const { pauseForLevelUp, modalPause, scaledTicks, actionInterval, actionExperience, giveBonusItem, recipeItemFacts, recipeOutput, recipeGranted, giveRecipeBonus } = require("./SkillActions");
const SkillingTimer = require("./SkillingTimer");

// rsprox recordings: a mined-out rock becomes "rocks1"/"rocks2" (the digit of the rock's own gameval,
// copperrock2 -> rocks2) and the miner is sent a respawn timer by the cache's add_overlaytimer_loc.
// The Sailing rocks have their own "<gameval>_empty" loc (leadrock1 -> leadrock1_empty, named "Rocks").
const DEPLETED_ROCK_NAME = "rocks";
const EMPTY_ROCK_SUFFIX = "_empty";
// Mined-out locs named "<rock>_empty", or "_empty" and the rock's variant (varlamore_mining_rock_empty02).
const EMPTY_ROCK_PATTERN = /_empty\d*$/;
const DEFAULT_DEPLETED_ROCK = `${DEPLETED_ROCK_NAME}1`;
const ROCK_VARIANT_PATTERN = /rock_?(\d)$/;
const RESPAWN_TIMER_SCRIPT = 5474; // add_overlaytimer_loc: coord, loc, shape, timer id, ticks, colour, 0
const RESPAWN_TIMER_ID = 1;
const RESPAWN_TIMER_COLOUR = 16765184;
const NO_ORE_MESSAGE = "There is currently no ore available in this rock.";
// rsprox captures 3139 (rev 232): Mine on a mined-out rock stops the swing and plays this sound.
const NO_ORE_SOUND = 2661;
// Mined-out locs by gameval that still offer Mine. The map places rocks3 ("Rocks") mined-out at 18 spots, and
// limestone_rock_noore ("Pile of rock") is a limestone rock mined out (cache 243): ours, they answer as rocks1 does.
const EMPTY_ROCK_GAMEVALS = [
  `${DEPLETED_ROCK_NAME}1`, `${DEPLETED_ROCK_NAME}2`, `${DEPLETED_ROCK_NAME}3`,
  "punishrocks_no_ore", // the Desert Mining Camp's prison rocks
  "limestone_rock_noore",
];
// Mined-out locs by name that still offer Mine: amethyst's wall, and the ash pile's fossil_ashpile_empty
// (Ours: no capture clicks an empty ash pile, so it answers as the rocks do).
const EMPTY_ROCK_NAMES = ["Empty wall", "Wall", "Empty ash pile"];
// Hooked by name only: its gameval (above) says that this "Pile of rock" is a mined-out rock.
const EMPTY_LIMESTONE_NAME = "Pile of rock";
const SWING_MESSAGE = "You swing your pick at the rock.";
const NO_PICKAXE_MESSAGE = "You need a pickaxe to mine this rock. You do not have a pickaxe which you have the Mining level to use.";
const MINING_SUCCESS_SOUND = 3600;
const SMELT_SOUND = 2725;
const SMOKEPUFF_GRAPHIC = 86;
const SMOKEPUFF_HEIGHT = 150;
const ORE_MINED_VARP = "tracking_ore_mined";
const ORE_MINED_ATTRIBUTE = "mining:ores-mined";
// rsprox recordings 3139 and 3182: with the skilling timer clear, the first roll lands the tick
// after the swing (+2 after arrival; 33 of 34 iron attempts); later rolls follow the pickaxe.
// Each roll replays the swing (rsprox captures 1636, 3162, 3165, 468: the sequence is resent on
// every roll tick, at the pickaxe's interval), and the ore that empties the rock resets it.
const FIRST_ROLL_DELAY_TICKS = 2;
// Wiki "Skilling success rate": (1 + floor(low * (99 - L) / 98 + high * (L - 1) / 98 + 0.5)) / 256,
// with the visible level capped at 99 and invisible boosts added on top.
const SUCCESS_ROLL_SIDES = 256;
const MAX_VISIBLE_LEVEL = 99;
// Wiki "Template:MiningPreGemDropTable": a 1/256 gem roll before each ore roll (a charged glory adds a
// 3/256 roll when it fails); a hit gives a gem or nothing, never the ore, no XP, and the rock stays.
const GEM_ROLL_FACES = 1;
const GLORY_GEM_ROLL_FACES = 3;
const CHARGED_GLORY_PATTERN = /^Amulet of (glory ?\(t?[1-6]\)|eternal glory)$/;
const GEM_TABLE = [
  { name: null, weight: 70 },
  { name: "UNCUT_SAPPHIRE", weight: 32 },
  { name: "UNCUT_EMERALD", weight: 16 },
  { name: "UNCUT_RUBY", weight: 8 },
  { name: "UNCUT_DIAMOND", weight: 2 },
];
let miningTick = 0;

// Wiki Pickaxe "Ticks between rolls": the pickaxe sets how often the game rolls, never the chance.
// `key` names its wall swings: human_mining_<key>_pickaxe_wall, sang_mining_wall_<key>_pickaxe.
// Dragon and infernal: 3 ticks, 1/6 chance of 2; crystal: 3 ticks, 1/4 chance of 2 (members worlds only).
// `standard`: the plain tools, bronze to dragon, as Woodcutting marks its axes (bots wield only these).
const PICKAXES = [
  { id: ItemIds.BRONZE_PICKAXE, key: "bronze", standard: true, requiredLevel: 1, attemptIntervalTicks: 8, animation: new Animation(625) },
  { id: ItemIds.IRON_PICKAXE, key: "iron", standard: true, requiredLevel: 1, attemptIntervalTicks: 7, animation: new Animation(626) },
  { id: ItemIds.STEEL_PICKAXE, key: "steel", standard: true, requiredLevel: 6, attemptIntervalTicks: 6, animation: new Animation(627) },
  { id: ItemIds.BLACK_PICKAXE, key: "black", standard: true, requiredLevel: 11, attemptIntervalTicks: 5, animation: new Animation(3873) },
  { id: ItemIds.MITHRIL_PICKAXE, key: "mithril", standard: true, requiredLevel: 21, attemptIntervalTicks: 5, animation: new Animation(629) },
  { id: ItemIds.ADAMANT_PICKAXE, key: "adamant", standard: true, requiredLevel: 31, attemptIntervalTicks: 4, animation: new Animation(628) },
  { id: ItemIds.RUNE_PICKAXE, key: "rune", standard: true, requiredLevel: 41, attemptIntervalTicks: 3, animation: new Animation(624) },
  { id: ItemIds.DRAGON_PICKAXE, key: "dragon", standard: true, requiredLevel: 61, attemptIntervalTicks: 3, fastRollChance: 1 / 6, animation: new Animation(7139) },
  { id: ItemIds.CRYSTAL_PICKAXE, key: "crystal", requiredLevel: 71, requiredAgility: 50, attemptIntervalTicks: 3, fastRollChance: 1 / 4, animation: new Animation(8347) },
  { id: ItemIds.INFERNAL_PICKAXE, key: "infernal", requiredLevel: 61, attemptIntervalTicks: 3, fastRollChance: 1 / 6, animation: new Animation(4482) },
  // Cosmetic and uncharged variants mine as their base tool; `key` and `animation` are each one's own cache
  // sequences (human_mining_<key>_pickaxe*). `walls` names the wall swings where the cache orders the words differently.
  { id: ItemIds.GILDED_PICKAXE, key: "gilded", requiredLevel: 41, attemptIntervalTicks: 3, animation: new Animation(8313) },
  {
    id: ItemIds.DRAGON_PICKAXE_3, key: "dragon_pretty", requiredLevel: 61, attemptIntervalTicks: 3, fastRollChance: 1 / 6, animation: new Animation(642),
    walls: { wall: "human_mining_dragon_pickaxe_pretty_wall", sang: "sang_mining_wall_dragon_pickaxe_pretty" },
  },
  { id: ItemIds._3RD_AGE_PICKAXE, key: "3a", requiredLevel: 61, attemptIntervalTicks: 3, fastRollChance: 1 / 6, animation: new Animation(7283) },
  { id: ItemIds.DRAGON_PICKAXE_OR_, key: "zalcano", requiredLevel: 61, attemptIntervalTicks: 3, fastRollChance: 1 / 6, animation: new Animation(8346) },
  {
    id: ItemIds.DRAGON_PICKAXE_OR__3, key: "trailblazer_no_infernal", requiredLevel: 61, attemptIntervalTicks: 3, fastRollChance: 1 / 6, animation: new Animation(8887),
    walls: { wall: "human_mining_trailblazer_pickaxe_no_infernal_wall", sang: "sang_mining_wall_trailblazer_pickaxe_no_infernal" },
  },
  {
    id: ItemIds.DRAGON_PICKAXE_OR__5, key: "trailblazer_reloaded_no_infernal", requiredLevel: 61, attemptIntervalTicks: 3, fastRollChance: 1 / 6, animation: new Animation(11833),
    walls: { wall: "human_mining_trailblazer_reloaded_pickaxe_no_infernal_wall", sang: "sang_mining_wall_trailblazer_reloaded_pickaxe_no_infernal" },
  },
  { id: ItemIds.INFERNAL_PICKAXE_OR_, key: "trailblazer", requiredLevel: 61, attemptIntervalTicks: 3, fastRollChance: 1 / 6, animation: new Animation(11831) },
  { id: ItemIds.INFERNAL_PICKAXE_OR__3, key: "trailblazer_reloaded", requiredLevel: 61, attemptIntervalTicks: 3, fastRollChance: 1 / 6, animation: new Animation(11832) },
  // Out of charges, the infernal and crystal pickaxes mine like a dragon pickaxe.
  { id: ItemIds.INFERNAL_PICKAXE_UNCHARGED_, key: "infernal", requiredLevel: 61, attemptIntervalTicks: 3, fastRollChance: 1 / 6, animation: new Animation(4482) },
  { id: ItemIds.INFERNAL_PICKAXE_UNCHARGED__2, key: "trailblazer", requiredLevel: 61, attemptIntervalTicks: 3, fastRollChance: 1 / 6, animation: new Animation(11831) },
  { id: ItemIds.INFERNAL_PICKAXE_UNCHARGED__4, key: "trailblazer_reloaded", requiredLevel: 61, attemptIntervalTicks: 3, fastRollChance: 1 / 6, animation: new Animation(11832) },
  // The cache's param_23 is 71, as for the charged one (Wiki: "It requires 71 Mining ... to create and use"); it
  // ranks with the dragon pickaxe it mines like.
  { id: ItemIds.CRYSTAL_PICKAXE_INACTIVE_, key: "crystal", requiredLevel: 71, rank: 61, requiredAgility: 50, attemptIntervalTicks: 3, fastRollChance: 1 / 6, animation: new Animation(8347) },
  // The league's Echo pickaxe (Wiki): a crystal pickaxe with no requirement that always rolls every 2 ticks; `rank` places it above the crystal one.
  { id: ItemIds.ECHO_PICKAXE, key: "crystal", requiredLevel: 1, rank: 72, attemptIntervalTicks: 2, animation: new Animation(8347) },
  // Trailblazer Reloaded's Infernal Gathering pickaxe (custom item 50004, Wiki): a crystal pickaxe, no requirement, a tick quicker.
  { id: 50004, key: "crystal", requiredLevel: 1, rank: 72, attemptIntervalTicks: 2, animation: new Animation(8347) },
];

/** Best first: by the level they need, a `rank` standing in for a tool whose requirement understates it. */
const PICKAXES_DESC = [...PICKAXES].sort((a, b) => (b.rank ?? b.requiredLevel) - (a.rank ?? a.requiredLevel)
  || a.attemptIntervalTicks - b.attemptIntervalTicks);

// Wiki rock pages: level, XP, respawn, and each rock's skilling success chart (`chance`: its low and
// high values). Rocks with `gems` roll the mining gem table before each ore roll.
const ROCKS = [
  { objectName: "Clay rocks", objectIds: [9711, 9712, 9713, 15503, 15504, 15505], level: 1, xp: 5, oreId: ItemIds.CLAY, petBase: 741600, chance: [128, 400], gems: true, respawnTicks: 2 },
  { objectName: "Copper rocks", objectIds: [7453,7484], level: 1, xp: 17.5, oreId: ItemIds.COPPER_ORE, petBase: 741600, chance: [100, 350], gems: true, respawnTicks: 4 },
  { objectName: "Tin rocks", objectIds: [7485, 7486], level: 1, xp: 17.5, oreId: ItemIds.TIN_ORE, petBase: 741600, chance: [100, 350], gems: true, respawnTicks: 4 },
  { objectName: "Blurite rocks", objectIds: [ObjectIds.BLURITE_ROCKS, ObjectIds.BLURITE_ROCKS_2], level: 10, xp: 17.5, oreId: ItemIds.BLURITE_ORE, chance: [90, 350], gems: true, respawnTicks: 42 },
  { objectName: "Iron rocks", objectIds: [7455, 7488], level: 15, xp: 35, oreId: ItemIds.IRON_ORE, petBase: 741600, chance: [96, 350], gems: true, respawnTicks: 9 },
  // Wiki Barronite rocks: level 14, 1-minute respawn; each success is 76% shards (4-6, 16xp)
  // or 24% deposit (1, 32xp). The rock depletes 20 seconds after it starts being mined, not on an
  // ore. rsprox capture 1636 (rev 226): wall swings, three ores off one rock that stays standing,
  // and a vein that runs out goes to its "_empty" loc with area sound 2661 (delay 10, range 1).
  {
    objectName: "Barronite rocks",
    objectIds: [41547, 41548, 41549, 41550],
    level: 14, xp: 32, oreId: ItemIds.BARRONITE_DEPOSIT,
    chance: [80, 100], gems: true, respawnTicks: 100, swing: "wall",
    depletionTicks: 33, depletionSound: { id: 2661, delay: 10, radius: 1 },
    outcomes: [
      { itemId: ItemIds.BARRONITE_SHARDS, min: 4, max: 6, weight: 76, xp: 16, message: "You manage to mine some barronite shards." },
      { itemId: ItemIds.BARRONITE_DEPOSIT, min: 1, max: 1, weight: 24, xp: 32, message: "You manage to mine a barronite deposit." },
    ],
  },
  // Wiki Calcified rocks (Cam Torum mine): level 41, 33 XP for 1-3 blessed bone shards (74/75) or 36 for a
  // calcified deposit (1/75), the gem pre-roll, a 30 s respawn, and no mining enhancers (outcomes never ask).
  // The rock runs out on a timer, "around 70 seconds" of being mined (117 ticks); rsprox capture 1105
  // (rev 237, a Leagues world) has it go with the first ore after it (`depletesOnOre`), 121-127 ticks into
  // mining, with area sound 2661 (delay 10, range 1), and each shard counted in tracking_ore_mined
  // (`countEach`). Recorded: wall swings, "You manage to chip off some bone shards." / "... a calcified
  // deposit.". The Wiki has no success chart: [20, 200] is an estimate (51% at 61, near the capture's
  // 46%, and the Wiki training rates). Oozing water is CalcifiedWater.Mining.js.
  {
    objectName: "Calcified rocks",
    level: 41, xp: 33, oreId: ItemIdentifiers.CALCIFIED_DEPOSIT, petBase: 741600,
    chance: [20, 200], gems: true, respawnTicks: 50, swing: "wall",
    depletionTicks: 117, depletesOnOre: true, countEach: true, depletionSound: { id: 2661, delay: 10, radius: 1 },
    depletedRocks: {
      varlamore_mining_rock: "varlamore_mining_rock_empty",
      varlamore_mining_rock02: "varlamore_mining_rock_empty02",
      varlamore_mining_rock03: "varlamore_mining_rock_empty03",
      varlamore_mining_rock04: "varlamore_mining_rock_empty04",
    },
    outcomes: [
      { itemId: ItemIdentifiers.BLESSED_BONE_SHARDS, min: 1, max: 3, weight: 74, xp: 33, message: "You manage to chip off some bone shards." },
      { itemId: ItemIdentifiers.CALCIFIED_DEPOSIT, min: 1, max: 1, weight: 1, xp: 36, message: "You manage to mine a calcified deposit." },
    ],
  },
  // Wiki Sandstone rocks / Granite rocks: one piece per success, then the rock is "rocks1" for 9 ticks
  // (5.4 s; recorded add_overlaytimer_loc 9). The charts cascade: the biggest piece is rolled first and
  // each failed roll falls through to the next size; failing them all gives nothing. No gem pre-roll.
  // Recorded (232/03162): "You manage to quarry some sandstone."
  {
    objectName: "Sandstone rocks",
    objectIds: [11386],
    level: 35, xp: 30, oreId: 6971, petBase: 741600, // Wiki (Rock golem, Clue geode)
    respawnTicks: 9,
    cascade: [
      { itemId: 6977, chance: [4, 50], xp: 60, message: "You manage to quarry some sandstone." },
      { itemId: 6975, chance: [8, 75], xp: 50, message: "You manage to quarry some sandstone." },
      { itemId: 6973, chance: [16, 100], xp: 40, message: "You manage to quarry some sandstone." },
      { itemId: 6971, chance: [25, 200], xp: 30, message: "You manage to quarry some sandstone." },
    ],
  },
  {
    objectName: "Granite rocks",
    objectIds: [11387],
    depletedRock: "rocks2", // recorded (227/01757, 234/03285)
    level: 45, xp: 50, oreId: 6979, petBase: 741600,
    respawnTicks: 9,
    cascade: [
      { itemId: 6983, chance: [6, 64], xp: 75, message: "You manage to quarry some granite." },
      { itemId: 6981, chance: [8, 75], xp: 60, message: "You manage to quarry some granite." },
      { itemId: 6979, chance: [16, 100], xp: 50, message: "You manage to quarry some granite." },
    ],
  },
  { objectName: "Silver rocks", objectIds: [7457], level: 20, xp: 40, oreId: ItemIds.SILVER_ORE, petBase: 741600, chance: [25, 200], gems: true, respawnTicks: 100 },
  { objectName: "Coal rocks", objectIds: [7456], level: 30, xp: 50, oreId: ItemIds.COAL, petBase: 290640, chance: [16, 100], gems: true, respawnTicks: 50 },
  { objectName: "Gold rocks", objectIds: [7491, 9720, 9721, 9722, 11951, 11183, 11184, 11185, 2099, ObjectIds.GOLD_ROCKS_2], level: 40, xp: 65, oreId: ItemIds.GOLD_ORE, petBase: 296640, chance: [7, 75], gems: true, respawnTicks: 100 },
  // The Arzinian mine's gold veins (Between a Rock...): the user's rsprox capture BetweenARock (rev 242.1) mines
  // them with the wall swing, 65 XP and a gold ore each, going to dwarf_gold_depleted for 9 ticks (3389-3398,
  // 3415-3424, 3786-3795). Ours: gold rocks' chance chart and gem roll.
  { objectName: "Gold vein", members: true, level: 40, xp: 65, oreId: ItemIds.GOLD_ORE, petBase: 296640, chance: [7, 75], gems: true, respawnTicks: 9, swing: "wall", depletedRock: "dwarf_gold_depleted" },
  { objectName: "Mithril rocks", objectIds: [7492, 7459], level: 55, xp: 80, oreId: ItemIds.MITHRIL_ORE, petBase: 148320, chance: [4, 50], gems: true, respawnTicks: 200 },
  { objectName: "Adamantite rocks", objectIds: [7460], level: 70, xp: 95, oreId: ItemIds.ADAMANTITE_ORE, petBase: 59328, chance: [2, 25], gems: true, respawnTicks: 400 },
  { objectName: "Runite rocks", objectIds: [14859, 4860, 2106, 2107, 7461], level: 85, xp: 125, oreId: ItemIds.RUNITE_ORE, petBase: 42377, chance: [1, 18], gems: true, respawnTicks: 1200 },
  // Wiki Soft clay rocks: success is certain long before 70, so clay's chart; 1.2 s respawn.
  { objectName: "Soft clay rocks", members: true, level: 70, xp: 5, oreId: ItemIdentifiers.SOFT_CLAY, petBase: 741600, chance: [128, 400], gems: true, respawnTicks: 2, oreMessage: "You manage to mine some soft clay." },
  // Wiki Lead rocks (Mod Ash's chart); 6 s respawn. Mined out as leadrock1_empty.
  { objectName: "Lead rocks", level: 25, xp: 40.5, oreId: ItemIdentifiers.LEAD_ORE, petBase: 741600, chance: [112, 278], gems: true, respawnTicks: 10 },
  // Wiki Lovakite rocks: 35 s respawn. No published chart: coal's is an estimate.
  { objectName: "Lovakite rocks", level: 65, xp: 60, oreId: ItemIdentifiers.LOVAKITE_ORE, petBase: 245562, chance: [16, 100], gems: true, respawnTicks: 58 },
  // Wiki Volcanic sulphur: 42 Mining, 35 XP, 25.2 s respawn. The Wiki chart gives low 100, high 220
  // (0.39453125 at level 1, 0.58984375 at 42, 0.86328125 at 99). A breathing filter must be worn.
  // No depleted loc of its own is published, so the shared fallback ("rocks1") is used.
  { objectName: "Volcanic sulphur", objectIds: [28496, 28497, 28498], level: 42, xp: 35, oreId: ItemIdentifiers.VOLCANIC_SULPHUR, petBase: 710000, chance: [100, 220], gems: true, respawnTicks: 42, requiresBreathingFilter: true, oreMessage: "You manage to mine some volcanic sulphur." },
  // Wiki Ash pile / Volcanic ash: level 22, 10 XP a success whatever it gives, volcanic ash 19/20 (one at 22 and
  // one more every 15 levels, six from 97, by the boosted level) or one soda ash 1/20, a 1/4 chance on each
  // success that the pile goes, gems, clue geodes and the rock golem (741,600) but no mining enhancers or gloves.
  // rsprox captures AshPile-MithrilPickaxe and AshPile-DragonPickaxe (rev 242, Mining 73, 750 successes):
  // "You manage to mine some volcanic ash." / "... soda ash." (spam), sound 3600, four ash (tracking_ore_mined +4)
  // or one soda ash, fossil_ashpile -> fossil_ashpile_empty only on a success (181 of 750), back after 49 ticks
  // with a 49-tick timer every time. The first roll comes a full pickaxe interval after arrival, the previous
  // pile's timer never carrying over (`freshRollTimer`: mithril +4 after the swing in 76 of 76, dragon +2 or +1).
  // The Wiki has no success chart: [206, 255] is an estimate fitted to the captures' 95% at 73 (750 of 789 rolls).
  // Ours: a soda ash with no free slot (a full inventory still mines on, as the ash stacks) falls to the floor.
  {
    objectName: "Ash pile",
    level: 22, xp: 10, oreId: ItemIdentifiers.VOLCANIC_ASH, petBase: 741600,
    chance: [206, 255], gems: true, respawnTicks: 49, yield: { min: 1, chance: 1 / 4 }, countEach: true, freshRollTimer: true,
    outcomes: [
      { itemId: ItemIdentifiers.VOLCANIC_ASH, weight: 19, xp: 10, levelSteps: { from: 22, every: 15, max: 6 }, message: "You manage to mine some volcanic ash." },
      { itemId: ItemIdentifiers.SODA_ASH, min: 1, max: 1, weight: 1, xp: 10, message: "You manage to mine some soda ash." },
    ],
  },
  // The Weiss salt mine (Wiki Te salt, Efh salt, Urt salt, Basalt): level 72, a flat 1/7 chance a mine that the
  // rock goes ("No modifiers apply"), and "Mining enhancers do not work here" (outcomes never ask). Salt comes in
  // chunks by level: 2-4 at 72-80, 3-5 at 81-89, 4-6 at 90-98, 5-7 at 99; basalt one at a time.
  // rsprox recording 1634 (rev 226, Mining 99, infernal pickaxe, 23 successes over all four rocks): "You manage to
  // mine some Urt salt." (Efh salt, Te salt, Basalt; spam), sound 3600, 5 Mining XP a success however many salt it
  // gives (+5, +6, +7 salt each 5 XP; the Wiki's "5 experience per salt" is not what was sent), the rock going
  // to my2arm_saltrock_empty with sound 2661 and a 9-tick timer, back after 9 ticks. Rolls came every 4 ticks
  // (28 of 28, never the infernal's 3 or 2), the first 3 ticks after the swing with the skilling timer clear.
  // No petBase: "Players cannot obtain the rock golem from mining salts in the salt mine" (Wiki Rock golem).
  // Ours: basalt has no rock golem either (the Wiki names no rate). No Wiki success chart: [100, 201] is fitted
  // to the capture's 23 of 29 rolls at 99. A pickaxe slower than 4 ticks keeps its own interval (only an infernal
  // pickaxe was recorded). No gem pre-roll: the Wiki rock pages (Te salt rocks, ...) carry no gem table, and no gem
  // came in the capture's 29 rolls.
  ...[
    ["Te salt rocks", ItemIdentifiers.TE_SALT, "Te salt"],
    ["Efh salt rocks", ItemIdentifiers.EFH_SALT, "Efh salt"],
    ["Urt salt rocks", ItemIdentifiers.URT_SALT, "Urt salt"],
    ["Basalt rocks", ItemIdentifiers.BASALT, "Basalt"],
  ].map(([objectName, itemId, name]) => ({
    objectName,
    level: 72, xp: 5, oreId: itemId,
    chance: [100, 201], respawnTicks: 9, rollTicks: 4,
    yield: { min: 1, chance: 1 / 7 }, depletedRock: "my2arm_saltrock_empty", minerDepletionSound: 2661,
    outcomes: [itemId === ItemIdentifiers.BASALT
      ? { itemId, min: 1, max: 1, weight: 1, xp: 5, message: "You manage to mine some Basalt." }
      : { itemId, weight: 1, xp: 5, levelSteps: { from: 72, every: 9, base: 2, max: 5, spread: 2 }, message: `You manage to mine some ${name}.` }],
  })),
  // Wiki Nickel rocks: 2-16 ores before the rock goes, 2 min respawn; only Varrock armour 4 adds ore
  // (the cape and celestial ring stop below level 74). No published chart: mithril's is an estimate.
  { objectName: "Nickel rocks", level: 74, xp: 80.5, oreId: ItemIdentifiers.NICKEL_ORE, petBase: 247200, chance: [4, 50], gems: true, respawnTicks: 200, yield: { min: 2, max: 16 } },
  // Wiki Rubium rocks: stackable splinters, two a success from 72; at least two before the rock goes,
  // then a 1/6 chance on each. 35.4 s respawn. The chart is an estimate from the Wiki's splinter rates.
  { objectName: "Rubium rocks", level: 48, xp: 30, oreId: ItemIdentifiers.RUBIUM_SPLINTERS, chance: [107, 230], gems: true, respawnTicks: 59, yield: { min: 2, chance: 1 / 6 }, doubleFromLevel: 72, oreMessage: "You manage to mine some rubium splinters." },
  // Wiki Sunstone rocks: 5.4 s respawn. A success starts momentum for 5 ticks. A later success
  // inside that window pays 28 Mining XP and has a 20% chance of one more sunstone. The success
  // chart stays the Wiki's momentum rate (75% at 53, 100% at 80); that curve is marked unconfirmed.
  // No gem pre-roll on the Wiki page.
  { objectName: "Sunstone rocks", level: 53, xp: 23, oreId: ItemIdentifiers.SUNSTONE, petBase: 741600, chance: [69, 301], respawnTicks: 9 },
  // Wiki Sunstone monolith: 53 Mining, 15 XP, never depletes, no momentum, and Mining enhancers
  // apply. Its success chart is unpublished ("Needs skilling success chart"); [20, 70] is an
  // estimate fitted to the only recorded data point (one success in four rolls at level 86 in
  // recording 1002257), rolled at the pickaxe's interval and with its recorded swing line.
  // Clue geodes and the rock golem use the Wiki's 741,600 base.
  { objectName: "Sunstone monolith", objectIds: [ObjectIdentifiers.SUNSTONE_MONOLITH], level: 53, xp: 15, oreId: ItemIdentifiers.SUNSTONE, petBase: 741600, chance: [20, 70], respawnTicks: 0, infinite: true, momentum: false, enhancers: true, swingMessage: "You swing your pick at the monolith." },
  // Wiki Infernal shale rocks: one of ten XP values per shale, 9-tick respawn, no mining enhancers.
  // "Between iron and coal" to mine: the chart is an estimate.
  {
    objectName: "Infernal shale rocks",
    level: 78, xp: 13.2, oreId: ItemIdentifiers.INFERNAL_SHALE,
    chance: [60, 180], gems: true, respawnTicks: 9,
    outcomes: [13.2, 19.6, 21.7, 27.5, 30, 32.5, 38.3, 40.4, 46.8, 100].map((xp) => (
      { itemId: ItemIdentifiers.INFERNAL_SHALE, weight: 1, xp, message: "You manage to mine some infernal shale." }
    )),
  },
  // Wiki Gem rocks: 99-tick respawn, a charged glory triples the chart, no mining enhancers.
  // Recorded (227/1846, 1858, Leagues): "You just mined an Opal!", sound 2655, gemrock -> rocks2, gemrock1 -> rocks1.
  {
    objectName: "Gem rocks",
    level: 40, xp: 65, oreId: ItemIdentifiers.UNCUT_OPAL, petBase: 211886,
    chance: [28, 70], gloryChance: [84, 210], respawnTicks: 99, sound: 2655,
    depletedRocks: { gemrock: "rocks2" },
    outcomes: [
      { itemId: ItemIdentifiers.UNCUT_OPAL, weight: 60, xp: 65, message: "You just mined an Opal!" },
      { itemId: ItemIdentifiers.UNCUT_JADE, weight: 30, xp: 65, message: "You just mined a piece of Jade!" },
      { itemId: ItemIdentifiers.UNCUT_RED_TOPAZ, weight: 15, xp: 65, message: "You just mined a Red Topaz!" },
      { itemId: ItemIdentifiers.UNCUT_SAPPHIRE, weight: 9, xp: 65, message: "You just mined a Sapphire!" },
      { itemId: ItemIdentifiers.UNCUT_EMERALD, weight: 5, xp: 65, message: "You just mined an Emerald!" },
      { itemId: ItemIdentifiers.UNCUT_RUBY, weight: 5, xp: 65, message: "You just mined a Ruby!" },
      { itemId: ItemIdentifiers.UNCUT_DIAMOND, weight: 4, xp: 65, message: "You just mined a Diamond!" },
    ],
  },
  // Wiki Amethyst crystals (Mod Ash's chart): 2-3 amethyst before the wall empties, 75 s respawn.
  // Recorded (233-234, Leagues): wall swings, "You manage to mine some amethyst.", amethystrock_empty.
  { objectName: "Amethyst crystals", level: 92, xp: 240, oreId: ItemIdentifiers.AMETHYST, petBase: 46350, chance: [-18, 10], gems: true, respawnTicks: 125, yield: { min: 2, max: 3 }, swing: "wall", depletedRock: "amethystrock_empty" },
  // Wiki Limestone rock (revision 15372447): 10 Mining, 26.5 XP, the gem pre-roll, its chart (low 95, high 350) and the
  // 741,600 golem base. Each limestone steps the rock down a stage (limestone_rock1 -> 2 -> 3), and the third leaves
  // limestone_rock_noore ("Pile of rock"). The page's times: "5.4 seconds if fully depleted, 11.4 seconds if two limestones
  // depleted, 23.4 seconds if one limestone depleted": 9 ticks back whole when mined out, and a rock left with one or two
  // gone grows back whole 39 or 19 ticks after its last limestone (`stageRegrowTicks`; ours: how the page's times read).
  // Varrock armour, the Mining cape and the celestial ring add limestone; mining gloves do not. No recording mines it: the
  // swing and "You manage to mine some limestone." are the other rocks' lines.
  {
    objectName: "Limestone rock",
    level: 10, xp: 26.5, oreId: ItemIdentifiers.LIMESTONE, petBase: 741600,
    chance: [95, 350], gems: true, respawnTicks: 9,
    stages: ["limestone_rock1", "limestone_rock2", "limestone_rock3"],
    depletedRock: "limestone_rock_noore",
    stageRegrowTicks: { limestone_rock2: 39, limestone_rock3: 19 },
  },
  // Wiki Infernal shale deposit (revision 15312931), the Chasm of Fire's two deposits: 78 Mining, one infernal shale a
  // success, the gem pre-roll, and an XP of 13.2, 19.6, 21.7, 27.5, 30, 32.5, 38.3, 40.4 or 46.8 (1/11 each) or 100 (2/11).
  // One deposit is minable at a time and the other is its depleted loc, swapping every 4.5-5 minutes
  // (InfernalShaleDeposit.Mining.js); mining never depletes it. No recording: the chart is an estimate fitted to the page's
  // "140-200 infernal shale per hour" (6.6% a roll at 78 and 9.4% at 99, a dragon pickaxe rolling ~2,100 times an hour),
  // and the line is the shale rocks'.
  {
    objectName: "Infernal shale deposit",
    level: 78, xp: 13.2, oreId: ItemIdentifiers.INFERNAL_SHALE,
    chance: [-9, 23], gems: true, respawnTicks: 0, infinite: true,
    outcomes: [[13.2, 1], [19.6, 1], [21.7, 1], [27.5, 1], [30, 1], [32.5, 1], [38.3, 1], [40.4, 1], [46.8, 1], [100, 2]].map(([xp, weight]) => (
      { itemId: ItemIdentifiers.INFERNAL_SHALE, min: 1, max: 1, weight, xp, message: "You manage to mine some infernal shale." }
    )),
  },
  // Wiki Rubium deposit (revision 15370108), the Charred Dungeon's two deposits: 68 Mining, one rubium geode a success with
  // 10, 16.7, 18.9, 20.8, 26, 32.5, 38.3, 40, 56.8, 80 or 100 XP (equally likely), the gem pre-roll, and Varrock armour 2,
  // the Mining cape and the celestial ring adding geodes (`enhancers`). "Only one of the two deposits is active at a time;
  // the moment one depletes, the other replenishes. Once a player starts mining a rock, it lasts between 4 and 5 minutes,
  // after which the next geode gathered will cause it to deplete": 400-500 ticks of being mined, as calcified rocks count
  // theirs, then rubiumdeposit1_empty ("Rocks") until the other runs out (`respawnTicks: null`, RubiumDeposit.Mining.js).
  // No recording: the chart is an estimate fitted to the page's training table with a dragon pickaxe (about 80 geodes an
  // hour at 76 and 220 at 99 before the extras), and the line follows the recorded barronite and calcified deposit lines
  // (ours). The rock golem is in its drop table without a rate, so there is no pet roll.
  {
    objectName: "Rubium deposit",
    level: 68, xp: 40, oreId: ItemIdentifiers.RUBIUM_GEODE,
    chance: [-47, 26], gems: true, respawnTicks: null, enhancers: true,
    depletionTicks: { min: 400, max: 500 }, depletesOnOre: true,
    outcomes: [10, 16.7, 18.9, 20.8, 26, 32.5, 38.3, 40, 56.8, 80, 100].map((xp) => (
      { itemId: ItemIdentifiers.RUBIUM_GEODE, min: 1, max: 1, weight: 1, xp, message: "You manage to mine a rubium geode." }
    )),
  },
  // Wiki Daeyalt rocks: 17.5 XP, 28 s respawn. Recorded (226-231): sang wall swings, sound 2998,
  // "You manage to mine some ore." and the face steps down a stage per ore, _01 -> _02 -> _03,
  // then _04 with "This rock face is now empty.". Ore came on every roll: iron's chart is an estimate.
  {
    objectName: "Daeyalt rocks",
    level: 20, xp: 17.5, oreId: ItemIdentifiers.DAEYALT_ORE,
    chance: [96, 350], respawnTicks: 47, swing: "sang", sound: 2998, oreMessage: "You manage to mine some ore.", gameMessage: true,
    // rsprox_transcripts/226/01637.txt:75573: "Your inventory is too full to hold any more ore."
    fullName: "ore",
    stages: ["area_sanguine_mine_minerocks_01", "area_sanguine_mine_minerocks_02", "area_sanguine_mine_minerocks_03"],
    depletedRock: "area_sanguine_mine_minerocks_04", emptyMessage: "This rock face is now empty.",
  },
];

// The essence mine rocks are infinite and have no level requirement. Every roll succeeds (Wiki
// Pure essence, Mod Ash: "it's like everyone gets a 100% chance at any level"), so no `chance`.
// rsprox captures 70 (rev 227) and 3027 (rev 231): each essence plays sound 3600 and counts in
// tracking_ore_mined, with no chat line.
const ESSENCE_ROCKS = [
  // `runeEssence`: Wiki (Rune Essence mine): "Free players, or members with less than level 30 Mining, will mine rune
  // essence from the outcrops"; members at 30 or higher mine pure essence.
  { objectName: "Rune Essence", objectIds: [ObjectIds.RUNE_ESSENCE_3], level: 1, xp: 5, oreId: ItemIds.PURE_ESSENCE, runeEssence: true, respawnTicks: 0, infinite: true, silent: true },
  { objectName: "Rune essence", objectIds: [ObjectIds.RUNE_ESSENCE, ObjectIds.RUNE_ESSENCE_2], level: 1, xp: 5, oreId: ItemIds.PURE_ESSENCE, runeEssence: true, respawnTicks: 0, infinite: true, silent: true },
  // Wiki Ancient essence crystals: 75 Mining, 13.5 XP, 1-4 essence by level, never mined out (the active
  // spot moves instead, see AncientEssence.Mining), no pet. No published chart: every roll lands.
  { objectName: "Ancient essence crystals", level: 75, xp: 13.5, oreId: ItemIdentifiers.ANCIENT_ESSENCE, gems: true, respawnTicks: 0, infinite: true, essenceByLevel: true, oreMessage: "You manage to mine some ancient essence." },
  // Wiki Daeyalt essence mine: 60 Mining, 2-3 shards and 5 XP a success, a gem roll first; the active rock moves
  // (see DaeyaltEssence.Mining). "Mining level does not" change the rate. No chance: every roll lands, as
  // recording 1002462 shows (62 rolls in a row, 2-3 ticks apart, dragon pickaxe); the Wiki's 4,000 an hour includes
  // the walks to the moving rock. rsprox 1862: sound 3600, no success line.
  {
    objectName: "Daeyalt Essence", level: 60, xp: 5, oreId: ItemIdentifiers.DAEYALT_SHARD, gems: true,
    respawnTicks: 0, infinite: true, silent: true,
    outcomes: [{ itemId: ItemIdentifiers.DAEYALT_SHARD, min: 2, max: 3, weight: 1, xp: 5 }],
  },
];

/**
 * The Abandoned Mine's ore veins (lotr_mine_wall_<ore>_<l|r|mid|single>, "Coal ore vein" and the rest): wall rocks
 * mined as their ore's rocks are, going to the matching lotr_mine_wall_depleted_<pos>. Recorded:
 * rsprox_transcripts/231/03063.txt:16924-17021 (a normal world): the wall swing, "You manage to mine some coal.",
 * lotr_mine_wall_depleted_mid with coal's timer, and the depleted vein's "There is no ore currently available in this
 * vein." (spam).
 */
// Every ore has all four positions in the cache (lotr_mine_wall_<ore>_l/_r/_mid/_single).
const VEIN_POSITIONS = ["l", "r", "mid", "single"];
const ORE_VEINS = [
  ["Tin ore vein", "Tin rocks", "tin"],
  ["Copper ore vein", "Copper rocks", "copper"],
  ["Clay ore vein", "Clay rocks", "clay"],
  ["Coal ore vein", "Coal rocks", "coal"],
  ["Iron ore vein", "Iron rocks", "iron"],
  ["Mithril ore vein", "Mithril rocks", "mithril"],
  ["Adamant ore vein", "Adamantite rocks", "adamant", "You manage to mine some adamantite."],
].map(([objectName, base, ore, oreMessage]) => {
  const positions = VEIN_POSITIONS;
  const rock = ROCKS.find((candidate) => candidate.objectName === base);
  const { objectIds, ...stats } = rock;
  return {
    ...stats, objectName, swing: "wall",
    ...(oreMessage ? { oreMessage } : {}),
    depletedRocks: Object.fromEntries(positions.map((pos) => [`lotr_mine_wall_${ore}_${pos}`, `lotr_mine_wall_depleted_${pos}`])),
  };
});
const DEPLETED_VEIN = "Depleted vein";
const NO_ORE_IN_VEIN = "There is no ore currently available in this vein.";

const ALL_ROCKS = [...ROCKS, ...ORE_VEINS, ...ESSENCE_ROCKS];

const ROCK_BY_NAME = new Map(ALL_ROCKS.map((rock) => [rock.objectName, rock]));
let activeSessions;
const ACTIVE_MINERS = new Set();
/** player -> consecutive successful rolls on one rock type in one mine ("mining:streak"); it outlives a rock running dry, so five gem rocks (one gem each) can add up. */
const ROLL_STREAKS = new Map();
const MINE_SPAN = 64;

/**
 * Two rocks in one mine: within MINE_SPAN tiles, a dungeon tile (y 6400 up) folded onto the surface
 * above it, so Shilo Village's surface and underground gem rocks are one mine and Lunar Isle's are
 * another ("Mine 5 gem rocks in a row without failing in Shilo Village").
 */
function sameMine(a, b) {
  const fold = (y) => (y >= 6400 ? y - 6400 : y);
  return Math.abs(a.x - b.x) <= MINE_SPAN && Math.abs(fold(a.y) - fold(b.y)) <= MINE_SPAN;
}
// Ore taken so far from rocks that give several before going (`yield`), by the standing rock.
const ROCK_YIELDS = new WeakMap();
// Saves belong to the standing rock and are cleared when it is exhausted. Tracking the
// saves already used also bounds the effect if miners change gloves or share a rock.
const ROCK_GLOVE_SAVES = new WeakMap();
const ROCK_DEPLETION_SAVES = new WeakSet();
const GLOVE_STANDARD_ROCKS = new Set([
  "Copper rocks", "Tin rocks", "Iron rocks", "Silver rocks", "Lead rocks", "Coal rocks", "Gold rocks",
]);
const GLOVE_SUPERIOR_ROCKS = new Set(["Mithril rocks", "Adamantite rocks"]);
const GLOVE_EXPERT_ROCKS = new Set(["Sandstone rocks", "Sunstone rocks", "Runite rocks", "Amethyst crystals"]);
// Ticks left on a rock that runs out on a timer (`depletionTicks`), by the standing rock; it counts
// down on the ticks someone mines it.
const ROCK_TIMERS = new WeakMap();
const SWING_SEQUENCES = { wall: (key) => `human_mining_${key}_pickaxe_wall`, sang: (key) => `sang_mining_wall_${key}_pickaxe` };
const swingAnimations = new Map();

/** The pickaxe's swing at this rock: its own, or its wall swing at a wall rock (`swing`). */
function swingAnimation(pickaxe, rock) {
  const sequence = rock.swing && (pickaxe.walls?.[rock.swing] ?? SWING_SEQUENCES[rock.swing](pickaxe.key));
  if (!sequence) return pickaxe.animation;
  if (!swingAnimations.has(sequence)) {
    const id = pluginApi.core.CacheDefinitions.getSeqId(sequence);
    swingAnimations.set(sequence, id == null ? pickaxe.animation : new Animation(id));
  }
  return swingAnimations.get(sequence);
}

/**
 * Whether a rock with a `yield` still stands after this ore: a fixed count drawn the first time
 * (`min`-`max`), or past `min` ores a `chance` each ore that it goes.
 */
function rockHolds(rockObject, rock) {
  const { yield: rockYield } = rock;
  if (!rockYield) return false;
  const taken = ROCK_YIELDS.get(rockObject) ?? {
    mined: 0,
    total: rockYield.max === undefined ? Infinity : rockYield.min + Math.floor(Math.random() * (rockYield.max - rockYield.min + 1)),
  };
  taken.mined++;
  const holds = rockYield.chance === undefined
    ? taken.mined < taken.total
    : !(taken.mined >= rockYield.min && Math.random() < rockYield.chance);
  if (holds) ROCK_YIELDS.set(rockObject, taken);
  else ROCK_YIELDS.delete(rockObject);
  return holds;
}

/** Extra successful gathers allowed by the gloves actually worn at this rock. */
function gloveSaves(player, rock) {
  if (!pluginApi.core.WorldDefinition.isMembersWorld()) return 0;
  const hands = player.getEquipment().getItems()[Equipment.HANDS_SLOT];
  const tier = hands?.getId() === ItemIdentifiers.MINING_GLOVES ? 1
    : hands?.getId() === ItemIdentifiers.SUPERIOR_MINING_GLOVES ? 2
      : hands?.getId() === ItemIdentifiers.EXPERT_MINING_GLOVES ? 3 : 0;
  if (GLOVE_STANDARD_ROCKS.has(rock.objectName)) return tier;
  if (GLOVE_SUPERIOR_ROCKS.has(rock.objectName)) return Math.max(0, tier - 1);
  return tier === 3 && GLOVE_EXPERT_ROCKS.has(rock.objectName) ? 1 : 0;
}

/** Spend one save only after the rock's ordinary yield has run out. */
function gloveHolds(player, rockObject, rock) {
  const saved = ROCK_GLOVE_SAVES.get(rockObject) ?? { used: 0, baseExhausted: false };
  if (saved.used >= gloveSaves(player, rock)) return false;
  saved.used++;
  saved.baseExhausted = true;
  ROCK_GLOVE_SAVES.set(rockObject, saved);
  return true;
}

class RockRespawnTask extends Task {
  constructor(delayTicks, originalRockObject, depletedObject) {
    super(Math.max(1, delayTicks));
    this.originalRockObject = originalRockObject;
    this.depletedObject = depletedObject;
  }

  execute() {
    const existingDepleted = MapObjects.get(
      this.depletedObject.getId(),
      this.depletedObject.getLocation(),
      this.depletedObject.getPrivateArea()
    );
    if (existingDepleted) {
      ObjectManager.deregister(existingDepleted, true);
    }
    ObjectManager.register(this.originalRockObject, true);
    this.stop();
  }
}

function getMiningLevel(player) {
  return player.getSkillManager().getCurrentLevel(Skill.MINING);
}

/**
 * The level the success rolls use: the visible level, capped at 99, plus invisible boosts other plugins
 * add ("mining:level-boost", the celestial ring's +4, the Mining Guild's +7), which do count past 99 (Wiki "Skilling success
 * rate", Boosts over 99). Requirements still read the visible level.
 */
function getRollMiningLevel(player) {
  const request = { player, boost: 0 };
  pluginApi.emitCustomEvent("mining:level-boost", request);
  return Math.min(MAX_VISIBLE_LEVEL, getMiningLevel(player)) + Math.max(0, Number(request.boost) || 0);
}

/** The Wiki skilling success numerator out of 256 for a chart's [low, high] at this level. */
function successNumerator([low, high], level) {
  const numerator = 1 + Math.floor((low * (99 - level)) / 98 + (high * (level - 1)) / 98 + 0.5);
  return Math.max(0, Math.min(SUCCESS_ROLL_SIDES, numerator));
}

function rollSucceeds(chance, level) {
  return Math.floor(Math.random() * SUCCESS_ROLL_SIDES) < successNumerator(chance, level);
}

/** Ticks to the next roll: the pickaxe's interval, one less on a dragon/infernal/crystal speed-up (members only), held to a rock's `rollTicks`. */
function rollInterval(pickaxe, rock) {
  const fast = pickaxe.fastRollChance && pluginApi.core.WorldDefinition.isMembersWorld() && Math.random() < pickaxe.fastRollChance;
  const ticks = pickaxe.attemptIntervalTicks - (fast ? 1 : 0);
  // A rock with `rollTicks` (Weiss salt) is never rolled faster than that, whatever the pickaxe.
  return rock?.rollTicks ? Math.max(rock.rollTicks, ticks) : ticks;
}

/** player -> where they are in a rock's `pace`, kept between clicks so that a new click does not start it over. */
const PACE_STEPS = new WeakMap();

/** Ticks to a session's next roll: a rock's own `pace` (ticks, cycled through), whatever the pickaxe, else the pickaxe's. */
function nextRollInterval(player, state) {
  const { pace } = state.rock;
  if (!pace) return rollInterval(state.pickaxe, state.rock);
  const step = ((PACE_STEPS.get(player) ?? -1) + 1) % pace.length;
  PACE_STEPS.set(player, step);
  return pace[step];
}

function wearsChargedGlory(player) {
  const amulet = player.getEquipment().getItems()[Equipment.AMULET_SLOT];
  if (!amulet || amulet.getId() <= 0) return false;
  return CHARGED_GLORY_PATTERN.test(pluginApi.core.CacheDefinitions.getItem(amulet.getId())?.name ?? "");
}

/** The gem pre-roll hits on the top face(s) of a 256 roll: 1/256, and 3/256 more with a charged glory. */
function rollGemTable(player) {
  const hit = (faces) => Math.floor(Math.random() * SUCCESS_ROLL_SIDES) >= SUCCESS_ROLL_SIDES - faces;
  if (!hit(GEM_ROLL_FACES) && !(wearsChargedGlory(player) && hit(GLORY_GEM_ROLL_FACES))) {
    return false;
  }
  const total = GEM_TABLE.reduce((sum, row) => sum + row.weight, 0);
  let roll = Math.random() * total;
  const row = GEM_TABLE.find((entry) => (roll -= entry.weight) < 0) ?? GEM_TABLE[0];
  return { itemId: row.name ? pluginApi.core.ItemIdentifiers[row.name] : null };
}

/** "You just found a Sapphire!" / "an Emerald!" (all four gems use spam on normal worlds, see docs/mining.md). */
function gemMessage(itemId) {
  const gem = pluginApi.core.CacheDefinitions.getItem(itemId).name.replace(/^Uncut /, "");
  const name = gem.charAt(0).toUpperCase() + gem.slice(1);
  return `You just found ${/^[AEIOU]/.test(name) ? "an" : "a"} ${name}!`;
}

/** A cascading chart (sandstone, granite): the first size whose roll succeeds, else nothing. */
function rollCascade(rock, level) {
  return rock.cascade.find((outcome) => rollSucceeds(outcome.chance, level)) ?? null;
}

/** "mining:best-pickaxe": the best pickaxe the player can use, for other mining content (stars). */
function answerBestPickaxe(request) {
  if (request && request.player && request.pickaxe == null) {
    request.pickaxe = findBestPickaxe(request.player);
  }
}

/** "mining:pickaxe": the pickaxe `itemId` is (Mining's own list), or null; no level check, only "is it a pickaxe". */
function answerPickaxe(request) {
  if (request && request.itemId != null && request.pickaxe == null) {
    request.pickaxe = PICKAXES.find((pickaxe) => pickaxe.id === request.itemId) ?? null;
  }
}

/** "mining:roll-interval": ticks to the next roll with `pickaxe`, for other mining content (stars, GotR, Volcanic Mine). */
function answerRollInterval(request) {
  if (request && request.pickaxe && request.ticks == null) {
    request.ticks = rollInterval(request.pickaxe);
  }
}

/**
 * The best pickaxe the player can use. Content may swap the row ("mining:pickaxe-row" { player, pickaxe }: a
 * league relic whose pickaxe mines at another pace), so every caller, whatever loop it paces, sees one row.
 */
function findBestPickaxe(player) {
  const pickaxe = bestOwnedPickaxe(player);
  if (!pickaxe) return pickaxe;
  const request = { player, pickaxe };
  pluginApi?.emitCustomEvent("mining:pickaxe-row", request);
  return request.pickaxe;
}

function bestOwnedPickaxe(player) {
  const miningLevel = getMiningLevel(player);
  const weapon = player.getEquipment().getItems()[Equipment.WEAPON_SLOT];
  const weaponId = weapon ? weapon.getId() : -1;

  for (const pickaxe of PICKAXES_DESC) {
    if (miningLevel < pickaxe.requiredLevel) {
      continue;
    }
    // Wiki (Crystal pickaxe): "50 Agility … required to wield it", as the crystal axe (Woodcutting) checks.
    if (player.getSkillManager().getCurrentLevel(Skill.AGILITY) < (pickaxe.requiredAgility ?? 1)) {
      continue;
    }
    if (weaponId === pickaxe.id || player.getInventory().contains(pickaxe.id)) {
      if (!WorldDefinition.isMembersWorld() && CacheDefinitions.getItem(pickaxe.id)?.isMembers === true) continue;
      return pickaxe;
    }
  }
  // Content may stand in for the pickaxe ("mining:tool", a league relic's bare hands).
  const request = { player, pickaxes: PICKAXES_DESC, pickaxe: null };
  pluginApi?.emitCustomEvent("mining:tool", request);
  return request.pickaxe;
}

function stopMining(activeSessions, player, resetAnim = true) {
  if (!activeSessions.has(player)) {
    return;
  }
  activeSessions.delete(player);
  ACTIVE_MINERS.delete(player);
  if (resetAnim) {
    player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
  }
}

/**
 * The mined-out loc for a rock: its own (granite's rocks2, gemrock's rocks2), else its gameval's
 * "_empty" loc (leadrock1_empty), else "rocks" plus the digit its gameval ends in (copperrock2 -> rocks2).
 */
function depletedRockId(rockId, rock) {
  const { CacheDefinitions } = pluginApi.core;
  const gameval = CacheDefinitions.getLocNames().get(rockId) ?? "";
  const own = rock?.depletedRocks?.[gameval] ?? rock?.depletedRock;
  if (own) return CacheDefinitions.getLocId(own);
  const empty = CacheDefinitions.getLocId(`${gameval}${EMPTY_ROCK_SUFFIX}`);
  if (gameval && empty != null) return empty;
  const variant = ROCK_VARIANT_PATTERN.exec(gameval)?.[1];
  return CacheDefinitions.getLocId(variant ? `${DEPLETED_ROCK_NAME}${variant}` : DEFAULT_DEPLETED_ROCK);
}

/** The respawn timer the client draws over a depleted rock (cache script add_overlaytimer_loc), with the loc's own shape (0 for amethyst's wall). */
function sendRespawnTimer(player, depleted, ticks) {
  const location = depleted.getLocation();
  const coordinate = (location.getZ() << 28) | (location.getX() << 14) | location.getY();
  player
    .getPacketSender()
    .sendClientScript(RESPAWN_TIMER_SCRIPT, coordinate, depleted.getId(), depleted.getType(), RESPAWN_TIMER_ID, ticks, RESPAWN_TIMER_COLOUR, 0);
}

/** Another loc in the rock's place (a staged rock's next stage, or its mined-out loc). */
function replaceRock(rockObject, locId) {
  const replacement = new GameObject(
    locId,
    rockObject.getLocation().clone(),
    rockObject.getType(),
    rockObject.getFace(),
    rockObject.getPrivateArea()
  );
  ObjectManager.deregister(rockObject, true);
  ObjectManager.register(replacement, true);
  return replacement;
}

/** A staged rock's next stage after this ore (Daeyalt _01 -> _02 -> _03), or null on its last. */
function nextStageId(rockObject, rock) {
  if (!rock.stages) return null;
  const { CacheDefinitions } = pluginApi.core;
  const stage = rock.stages.indexOf(CacheDefinitions.getLocNames().get(rockObject.getId()));
  return stage >= 0 && stage < rock.stages.length - 1 ? CacheDefinitions.getLocId(rock.stages[stage + 1]) : null;
}

/**
 * A part-mined staged rock that grows back whole (`stageRegrowTicks`, by the stage's gameval: limestone): the stage
 * left standing is replaced by the rock's first stage after its ticks, unless it was mined on or out by then. Whoever is
 * mining it carries on at the whole rock.
 */
function regrowLater(stage, rock) {
  const gameval = pluginApi.core.CacheDefinitions.getLocNames().get(stage.getId());
  const ticks = rock.stageRegrowTicks?.[gameval];
  if (!ticks) return;
  TaskManager.submit(new (class RockRegrowTask extends Task {
    constructor() {
      super(ticks);
    }
    execute() {
      this.stop();
      if (MapObjects.get(stage.getId(), stage.getLocation(), stage.getPrivateArea()) !== stage) return;
      const whole = replaceRock(stage, pluginApi.core.CacheDefinitions.getLocId(rock.stages[0]));
      for (const state of activeSessions?.values() ?? []) {
        if (state.objectId === stage.getId() && state.location.equals(stage.getLocation())) state.objectId = whole.getId();
      }
    }
  })());
}

/** Depletes the rock unless content keeps it standing ("mining:deplete-rock", a league relic's four ores a rock); true when it went. */
function depleteRock(player, rockObject, rock, heldByGloves = false, mayPreserve = false) {
  // Preserve existing finite-yield/staged behavior until its relic interaction is established.
  const gloveSaveAdditive = heldByGloves && !rock.yield && !rock.stages;
  const event = { player, object: rockObject, rock: rock.objectName, handled: heldByGloves, gloveSaveAdditive };
  pluginApi.emitCustomEvent("mining:deplete-rock", event);
  if (event.handled) return false;
  if (mayPreserve && !ROCK_DEPLETION_SAVES.has(rockObject)) {
    const request = { player, object: rockObject, oreId: rock.oreId, preserve: false };
    pluginApi.emitCustomEvent("mining:rock-preservation", request);
    if (request.preserve === true) {
      ROCK_DEPLETION_SAVES.add(rockObject);
      spam(player, "The rock remains intact.");
      return false;
    }
  }
  // A staged rock grows back whole, from whichever stage it was mined out.
  const whole = rock.stages ? new GameObject(
    pluginApi.core.CacheDefinitions.getLocId(rock.stages[0]),
    rockObject.getLocation().clone(),
    rockObject.getType(),
    rockObject.getFace(),
    rockObject.getPrivateArea()
  ) : rockObject;
  exhaustRock(rockObject, rock, [player], whole);
  if (rock.emptyMessage) player.sendMessage(rock.emptyMessage);
  return true;
}

/**
 * Whether content keeps a rock standing for the players mining it ("mining:deplete-rock", Demonic Pacts'
 * Endless Harvest), asked for the oozing water that stops, which mines its wet rocks out whoever is there.
 */
function minersKeepStanding(rockObject, rock) {
  for (const [player, state] of activeSessions ?? []) {
    if (state.objectId !== rockObject.getId() || !state.location.equals(rockObject.getLocation())) continue;
    // `water`: this is not an ore depleting the rock, so counts of ores (Power Miner's four) do not move.
    const event = { player, object: rockObject, rock: rock.objectName, handled: false, water: true };
    pluginApi.emitCustomEvent("mining:deplete-rock", event);
    if (event.handled) return true;
  }
  return false;
}

/**
 * Mines a rock out with nothing to keep it standing (the water that stops on a calcified rock): its
 * mined-out loc, depletion sound and respawn, and the respawn timer for each of `viewers`.
 */
function exhaustRock(rockObject, rock, viewers, whole = rockObject) {
  ROCK_TIMERS.delete(rockObject);
  ROCK_YIELDS.delete(rockObject);
  ROCK_GLOVE_SAVES.delete(rockObject);
  ROCK_DEPLETION_SAVES.delete(rockObject);
  const depleted = replaceRock(rockObject, depletedRockId(rockObject.getId(), rock));
  // `minerDepletionSound` (a sound id) is the miner's own sound as the rock goes (Weiss salt, rsprox recording 1634:
  // synth 2661 with the timer); `depletionSound` ({ id, delay, radius }) is an area sound for everyone near.
  if (rock.minerDepletionSound) for (const viewer of viewers) viewer.getPacketSender().sendSoundEffect(rock.minerDepletionSound, 1, 0, 1);
  if (rock.depletionSound) {
    const at = depleted.getLocation();
    const { id, delay, radius } = rock.depletionSound;
    pluginApi.core.Sounds.playAreaSound({ soundId: id, delay, radius, x: at.getX(), y: at.getY(), level: at.getZ() });
  }
  // "mining:rock-exhausted" { rock, depleted, whole }: a rock went. One with `respawnTicks: null` is brought back by its
  // content (a rubium deposit when the other one goes), so it gets no respawn and no timer.
  pluginApi.emitCustomEvent("mining:rock-exhausted", { rock: rock.objectName, depleted, whole });
  if (rock.respawnTicks == null) return depleted;
  const respawnTicks = respawnTicksFor(rockObject, rock);
  TaskManager.submit(new RockRespawnTask(respawnTicks, whole, depleted));
  for (const viewer of viewers) sendRespawnTimer(viewer, depleted, respawnTicks);
  return depleted;
}

/**
 * How long a mined-out rock stays empty: the Wiki rock page's time, which content may shorten
 * ("mining:respawn-ticks" { object, rock, ticks }, the Mining Guild's members' area).
 */
function respawnTicksFor(rockObject, rock) {
  const request = { object: rockObject, rock: rock.objectName, ticks: rock.respawnTicks };
  pluginApi.emitCustomEvent("mining:respawn-ticks", request);
  return Number.isFinite(request.ticks) ? Math.max(1, request.ticks) : rock.respawnTicks;
}

/** Failures are message boxes in live OSRS (rsprox recordings). */
function messageBox(player, text) {
  const { DialogueChainBuilder, StatementDialogue } = pluginApi.core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)));
}

/** "...any more iron ore."; a rock's own `fullName` where live names it otherwise (Daeyalt: "ore"). */
function inventoryFull(player, oreId, rock = null) {
  const name = rock?.fullName ?? pluginApi.core.CacheDefinitions.getItem(oreId).name.toLowerCase();
  messageBox(player, `Your inventory is too full to hold any more ${name}.`);
}

/** "You manage to mine some iron." - the first word of the rock's name, as recorded for each ore. */
function oreMessage(rock) {
  return `You manage to mine some ${rock.objectName.split(" ")[0].toLowerCase()}.`;
}

const BREATHING_FILTER_PATTERN = /gas mask|facemask|slayer helmet/i;
const NO_BREATHING_FILTER = "You'll choke on the fumes if you try to mine without protection.";

/** Whether the worn head slot is a breathing filter: a gas mask, facemask or slayer helmet (Wiki Sulphur mine). */
function wearsBreathingFilter(player) {
  const head = player.getEquipment().get(Equipment.HEAD_SLOT);
  if (head && head.getId() > 0 && BREATHING_FILTER_PATTERN.test(pluginApi.core.CacheDefinitions.getItem(head.getId())?.name ?? "")) return true;
  const helmet = { player, worn: null }; // a league relic's helmet, unworn
  pluginApi.emitCustomEvent("slayer:helmet", helmet);
  return helmet.worn !== null;
}

const PURE_ESSENCE_LEVEL = 30;

function gatheringKey(rock) {
  return `mining:rock:${rock.oreId}`;
}

function canResolveOre(rock) {
  return rock.oreId > 0 && !rock.runeEssence && !rock.outcomes;
}

function collectGatheringRecipes({ recipes }) {
  for (const rock of ROCKS) {
    if (!canResolveOre(rock)) continue;
    const facts = recipeItemFacts(pluginApi, rock.oreId);
    if (!facts) continue;
    recipes.push({
      ...facts, key: gatheringKey(rock), itemId: rock.oreId, level: rock.level, skill: "mining",
      source: "rock", label: rock.objectName, amount: 1, category: "gathering",
    });
  }
}

/** The essence mine's outcrops give rune essence on a free world or below 30 Mining: this session's copy of the rock. */
function forMiner(player, rock) {
  if (!rock.runeEssence) return rock;
  const pure = pluginApi.core.WorldDefinition.isMembersWorld() && getMiningLevel(player) >= PURE_ESSENCE_LEVEL;
  return pure ? rock : { ...rock, oreId: ItemIds.RUNE_ESSENCE };
}

function startMining(player, rockObject, rock, activeSessions, npcRock = null) {
  rock = forMiner(player, rock);
  if (rock.requiresBreathingFilter && !wearsBreathingFilter(player)) {
    player.sendMessage(NO_BREATHING_FILTER);
    return false;
  }
  const pickaxe = findBestPickaxe(player);
  if (!pickaxe) {
    messageBox(player, NO_PICKAXE_MESSAGE);
    return false;
  }

  const miningLevel = getMiningLevel(player);
  if (miningLevel < rock.level) {
    messageBox(player, `You need a Mining level of ${rock.level} to mine this rock.`);
    return false;
  }
  const itemKey = !npcRock && canResolveOre(rock) ? gatheringKey(rock) : null;
  const outputId = itemKey ? recipeOutput(pluginApi, player, itemKey, rock.oreId, 1) : rock.oreId;
  if (inventoryBlocks(player, outputId)) {
    inventoryFull(player, outputId, rock);
    return false;
  }

  stopMining(activeSessions, player, false);
  activeSessions.set(player, {
    rock,
    pickaxe,
    npcRock,
    itemKey,
    objectId: rockObject.getId(),
    location: rockObject.getLocation().clone(),
    privateArea: rockObject.getPrivateArea(),
    swingTick: miningTick + 1,
    nextRollTick: firstRollTick(player, pickaxe, rock),
  });
  ACTIVE_MINERS.add(player);
  return true;
}

/**
 * The tick of a new session's first roll. The skilling timer carries over between rocks: a roll waits for the last
 * one's interval. A rock with a `freshRollTimer` (ash piles) starts its own: the first roll is a full pickaxe
 * interval after arrival, one less than that after the swing, however recently the last pile was mined.
 */
function firstRollTick(player, pickaxe, rock) {
  if (rock.freshRollTimer) return miningTick + actionInterval(pluginApi, player, Skill.MINING, "mine", rollInterval(pickaxe, rock));
  const ready = SkillingTimer.readyAt(player, miningTick) ?? 0;
  // Weiss salt (rsprox recording 1634): with the timer clear the first roll is a full `rollTicks` after arrival
  // (3 after the swing); a running timer is waited out as elsewhere (a roll 2 ticks after the next click).
  if (rock.rollTicks && ready <= miningTick) return miningTick + scaledTicks(pluginApi, "Mining", rock.rollTicks);
  return Math.max(miningTick + scaledTicks(pluginApi, "Mining", FIRST_ROLL_DELAY_TICKS), ready);
}

/** Mining's chat lines are spam (rsprox captures), except where a rock was recorded otherwise. */
function spam(player, text) {
  player.getPacketSender().sendTypedMessage(pluginApi.core.ChatType.SPAM, text);
}

/** The first swing lands the tick after the click (rsprox recordings: message and animation at +1). */
function swing(player, state) {
  state.swingTick = undefined;
  // A restart after a busy modal swings without the line (rsprox 227/00562 t179, a star).
  const silent = state.silentSwing === true;
  state.silentSwing = false;
  if (!silent) spam(player, state.rock.swingMessage ?? SWING_MESSAGE);
  player.performAnimation(swingAnimation(state.pickaxe, state.rock));
}

/** A depletion timer's length: a rock's fixed `depletionTicks`, or one drawn from its `{ min, max }` (rubium deposits). */
function depletionLength(rock, random = Math.random) {
  const ticks = rock.depletionTicks;
  return typeof ticks === "number" ? ticks : ticks.min + Math.floor(random() * (ticks.max - ticks.min + 1));
}

/**
 * A rock on a depletion timer (barronite) loses a tick on each tick someone mines it; true once it
 * has run out.
 */
function rockTimerRanOut(rockObject, rock) {
  if (!rock.depletionTicks) return false;
  const timer = ROCK_TIMERS.get(rockObject) ?? { left: depletionLength(rock), tick: -1 };
  if (timer.tick !== miningTick) {
    timer.tick = miningTick;
    timer.left--;
  }
  ROCK_TIMERS.set(rockObject, timer);
  return timer.left <= 0;
}

/** The line for an ore, with " and give it to <taker>" when someone takes it off the player. */
function successLine(rock, outcome, taker) {
  const line = outcome?.message ?? rock.oreMessage ?? oreMessage(rock);
  return taker ? line.replace(/\.$/, `, and give it to ${taker}.`) : line;
}

/** Which of a successful roll's weighted outcomes (barronite shards or a deposit) the player gets. */
function rollOutcome(rock) {
  const { outcomes } = rock;
  const total = outcomes.reduce((sum, outcome) => sum + outcome.weight, 0);
  let roll = Math.random() * total;
  return outcomes.find((outcome) => (roll -= outcome.weight) < 0) ?? outcomes[outcomes.length - 1];
}

/** The chart a rock's ore roll uses: a charged glory has gem rocks roll their own, better one (Wiki Gem rocks). */
function rockChart(player, rock) {
  return rock.gloryChance && wearsChargedGlory(player) ? rock.gloryChance : rock.chance;
}

/** The chance (0-1) that an ore roll on this rock succeeds, for "mining:attempt": 1 with no chart, null for a cascade. */
function rollChance(player, rock) {
  if (rock.cascade) return null;
  const chart = rockChart(player, rock);
  return chart ? successNumerator(chart, getRollMiningLevel(player)) / SUCCESS_ROLL_SIDES : 1;
}

/** One roll's result: a gem-table hit, the ore outcome, or null for a miss. */
function rollAttempt(player, rock) {
  if (rock.gems) {
    const gem = rollGemTable(player);
    if (gem) return { gem };
  }
  const level = getRollMiningLevel(player);
  if (rock.cascade) {
    const outcome = rollCascade(rock, level);
    return outcome ? { outcome } : null;
  }
  const chance = rockChart(player, rock);
  if (chance && !rollSucceeds(chance, level)) {
    return null;
  }
  return { outcome: rock.outcomes ? rollOutcome(rock) : null };
}

/**
 * A gem-table hit: the gem (or nothing), no XP, and the rock is left as it was. The find line comes
 * before an open gem bag's own line (Wiki Transcript:Gem bag).
 */
function giveGem(player, { itemId }) {
  if (itemId == null) return;
  // "mining:gem" { player, itemId }: the gem pre-roll's find, for a league's "Obtain a Gem While Mining".
  pluginApi.emitCustomEvent("mining:gem", { player, itemId });
  spam(player, gemMessage(itemId));
  // The find line is the only message. With no room in the inventory or an open gem bag, the gem is dropped.
  const { pendingOre } = prepareOre(player, itemId, 1, 0);
  deliverOre(player, pendingOre);
  pluginApi.emitCustomEvent("mining:gem-delivered", { player, itemId });
}

/**
 * "mining:gem-roll" `{ player, gem }`: the gem pre-roll for content mining its own rocks (the Motherlode Mine's ore
 * veins; Wiki, Ore vein: "The mining gem drop table has a 1/256 chance to roll on every mining attempt", 1/64.2 with a
 * charged glory, and "in either case can not receive an ore"). On a hit, the gem (or nothing) is given and `gem` is set.
 */
function answerGemRoll(request) {
  if (!request?.player) return;
  const gem = rollGemTable(request.player);
  if (!gem) return;
  giveGem(request.player, gem);
  request.gem = true;
}

/**
 * How many of an outcome a success gives: `min`-`max`, or one (`base`) from `levelSteps.from` and one more every
 * `every` levels up to `max`, by the current (boosted) level (Wiki Volcanic ash: "Boosts can be used"), plus
 * 0-`spread` more at random (Wiki Te salt: "chunks of 2-7 scaling with the player's level").
 */
function outcomeAmount(player, outcome) {
  const steps = outcome.levelSteps;
  if (steps) {
    const least = Math.min(steps.max, (steps.base ?? 1) + Math.floor(Math.max(0, getMiningLevel(player) - steps.from) / steps.every));
    return least + (steps.spread ? Math.floor(Math.random() * (steps.spread + 1)) : 0);
  }
  return outcome.min + Math.floor(Math.random() * (outcome.max - outcome.min + 1));
}

/**
 * One ore a success, or two from a rock's `doubleFromLevel` (rubium splinters at 72, the visible level). A rock with
 * `amountByLevel` (`{ from, min, max }` bands, best first) gives that many, never more than the free slots.
 */
function oreAmount(player, rock) {
  if (rock.essenceByLevel) return AncientEssence.essenceAmount(getMiningLevel(player));
  if (rock.amountByLevel) {
    const level = getMiningLevel(player);
    const { min, max } = rock.amountByLevel.find(({ from }) => level >= from) ?? rock.amountByLevel.at(-1);
    return Math.max(1, Math.min(player.getInventory().getFreeSlots(), min + Math.floor(Math.random() * (max - min + 1))));
  }
  return rock.doubleFromLevel !== undefined && getMiningLevel(player) >= rock.doubleFromLevel ? 2 : 1;
}

class MiningTask extends Task {
  constructor(activeSessions) {
    super(1);
    this.activeSessions = activeSessions;
    this.cycle = 0;
  }

  execute() {
    this.cycle++;
    miningTick = this.cycle;
    SkillingTimer.step("mining");
    for (const [player, state] of this.activeSessions) {
      if (!player || !player.isRegistered() || player.getHitpoints() <= 0) {
        this.activeSessions.delete(player);
        continue;
      }
      // Global tasks precede player turns; the last step may have drained the route.
      const movement = player.getMovementQueue();
      if (movement.size() > 0 || movement.isMovings?.() || player.getForceMovement() != null) {
        stopMining(this.activeSessions, player);
        continue;
      }
      const pause = modalPause(state, player);
      if (pause === "paused") continue;
      if (pause === "restart") {
        // After a busy modal: start over as a click on the rock does (startMining): the swing
        // animation next tick, without its line, then the first roll (SkillActions.modalPause).
        // The rock, pickaxe and inventory checks run on that tick before the swing.
        state.swingTick = miningTick + 1;
        state.silentSwing = true;
        state.nextRollTick = firstRollTick(player, state.pickaxe, state.rock);
        continue;
      }

      const rockObject = state.npcRock ? npcRockTarget(state.npcRock) : MapObjects.get(
        state.objectId,
        state.location,
        state.privateArea
      );
      if (!rockObject) {
        stopMining(this.activeSessions, player);
        continue;
      }

      if (!rockObject.isWithinInteractionDistance(player.getLocation())) {
        stopMining(this.activeSessions, player);
        continue;
      }

      const pickaxe = findBestPickaxe(player);
      if (!pickaxe || getMiningLevel(player) < state.rock.level
        || (state.rock.requiresBreathingFilter && !wearsBreathingFilter(player))) {
        stopMining(this.activeSessions, player);
        continue;
      }

      state.pickaxe = pickaxe;

      // An active mining session can outlast a change to the player's reward rules.
      const rollDue = this.cycle >= state.nextRollTick;
      const ore = state.rock.oreId;
      const currentOutput = state.itemKey && (rollDue || player.getInventory().isFull())
        ? recipeOutput(pluginApi, player, state.itemKey, ore, 1) : ore;
      if (inventoryBlocks(player, currentOutput)) {
        inventoryFull(player, currentOutput, state.rock);
        stopMining(this.activeSessions, player);
        continue;
      }

      if (state.swingTick !== undefined && this.cycle >= state.swingTick) {
        swing(player, state);
      }
      // A rock that `depletesOnOre` waits for the next ore once its countdown has ended.
      const timerRanOut = rockTimerRanOut(rockObject, state.rock);
      if (timerRanOut && !state.rock.depletesOnOre) {
        // The countdown ends with this depletion: the rock that respawns, or one content keeps
        // standing ("mining:deplete-rock"), starts a fresh one.
        ROCK_TIMERS.delete(rockObject);
        if (depleteRock(player, rockObject, state.rock)) {
          stopMining(this.activeSessions, player);
          continue;
        }
      }

      if (!rollDue) {
        continue;
      }
      // Content may mine faster ("skills:action-interval", a league relic's 2-tick pace).
      state.nextRollTick = this.cycle + actionInterval(pluginApi, player, Skill.MINING, "mine", nextRollInterval(player, state));
      SkillingTimer.roll(player, state.nextRollTick, this.cycle);
      player.performAnimation(swingAnimation(state.pickaxe, state.rock));

      const result = rollAttempt(player, state.rock);
      // Content may turn a miss into a hit ("mining:attempt", a league relic's second chance, Cam Torum's
      // oozing water); a gem roll is never a miss. `chance` is the ore roll's own chance of success.
      const attempt = { player, object: rockObject, rock: state.rock.objectName, oreId: state.rock.oreId, success: result !== null, chance: rollChance(player, state.rock) };
      pluginApi.emitCustomEvent("mining:attempt", attempt);
      const landed = result ?? (attempt.success ? { outcome: state.rock.outcomes ? rollOutcome(state.rock) : null } : null);
      // "mining:streak" { player, rock, streak }: rolls landed in a row on one rock type, ended by a miss, a
      // different rock, another mine or logging out; a rock running dry does not end it (a league's "Mine 5 gem
      // rocks in a row without failing in Shilo Village").
      const run = ROLL_STREAKS.get(player);
      const at = { x: rockObject.getLocation().getX(), y: rockObject.getLocation().getY() };
      const streak = landed ? (run?.rock === state.rock.objectName && sameMine(run.at, at) ? run.streak : 0) + 1 : 0;
      if (landed) ROLL_STREAKS.set(player, { rock: state.rock.objectName, streak, at });
      else ROLL_STREAKS.delete(player);
      if (landed) pluginApi.emitCustomEvent("mining:streak", { player, rock: state.rock.objectName, streak });
      if (!landed) continue;
      if (landed.gem) {
        giveGem(player, landed.gem);
        continue;
      }

      const { outcome } = landed;
      let oreId = outcome?.itemId ?? state.rock.oreId;
      let amount = outcome?.min !== undefined || outcome?.levelSteps ? outcomeAmount(player, outcome) : oreAmount(player, state.rock);
      // Content may change what a success yields ("mining:ore-yield": a bracelet of clay softens clay and
      // doubles soft clay). `spend` runs once the ore is really kept, so a charge is not used on an ore
      // that content takes off the player or a pickaxe burns.
      const oreYield = { player, rock: state.rock.objectName, rockObject, oreId, amount, spend: null };
      pluginApi.emitCustomEvent("mining:ore-yield", oreYield);
      ({ oreId, amount } = oreYield);
      // An enhancer's extra ore is the rock's own ore unless the content names another (`extraOreId`).
      const extraOreId = oreYield.extraOreId ?? oreId;
      // Content may take the ore off the player as it is mined ("mining:hand-over", Miscellania's
      // coal goes to Miner Magnus): no ore, no count and no sound, only the line naming who took it.
      const handOver = { player, object: rockObject, itemId: oreId, amount, taker: null };
      pluginApi.emitCustomEvent("mining:hand-over", handOver);
      const outputId = oreId === ore ? currentOutput : oreId;
      const regularOre = !state.npcRock && !state.rock.outcomes && !state.rock.infinite
        && !handOver.taker && CacheDefinitions.getItem(oreId)?.isTradable;
      let pendingOre = null;
      let bonusAmount = 0;
      let kept = false;
      const after = [];
      if (!handOver.taker) {
        if (InfernalPickaxe.tryCombustOre(player, state.pickaxe.id, oreId)) {
          player.performGraphic(new pluginApi.core.Graphic(SMOKEPUFF_GRAPHIC, 0, SMOKEPUFF_HEIGHT));
          player.getPacketSender().sendSoundEffect(SMELT_SOUND, 1, 0, 1);
        } else {
          ({ pendingOre, bonusAmount } = prepareOre(player, outputId, amount, outcome?.xp ?? state.rock.xp, after));
          countOre(player, state.rock.countEach ? amount : 1);
          kept = true;
          oreYield.spend?.();
        }
        player.getPacketSender().sendSoundEffect(state.rock.sound ?? MINING_SUCCESS_SOUND, 1, 0, 1);
      }
      if (!state.rock.silent && (!kept || outputId === oreId)) {
        const line = successLine(state.rock, outcome, handOver.taker);
        if (state.rock.gameMessage) player.sendMessage(line);
        else spam(player, line);
      }
      // Only a charged crystal pickaxe mining spends a charge: one carried beside the pickaxe in use (a rune pickaxe
      // below the crystal's 50 Agility) is left alone.
      if (state.pickaxe?.id === ItemIds.CRYSTAL_PICKAXE) CrystalPickaxe.tryUseCharge(player);
      const xp = (outcome?.xp ?? state.rock.xp) * ProspectorOutfit.xpMultiplier(player);
      player.getSkillManager().addExperiences(Skill.MINING, regularOre
        ? actionExperience(pluginApi, player, "MINING", oreId, xp) : xp);
      // OSRS gives a winning pet the last backpack slot before the resource.
      // Storage and XP retain their order; ordinary success consumers run after delivery.
      const petRoll = { player, skill: Skill.MINING, petBase: state.rock.petBase, handled: false };
      pluginApi.emitCustomEvent("pets:skilling-roll", petRoll);
      deliverOre(player, pendingOre);
      // A rock with `outcomes` takes no enhancers unless it says so (rubium deposits' geodes).
      if (kept && (!state.rock.outcomes || state.rock.enhancers)) mineExtraOre(player, state.rock, outcome, extraOreId === ore ? currentOutput : extraOreId, after);
      const minedNpcRock = state.npcRock;
      pluginApi.emitCustomEvent("mining:success", { player, skill: Skill.MINING, petBase: state.rock.petBase, itemId: oreId, ...(kept && outputId !== oreId ? { outputItemId: outputId } : {}), petRolled: petRoll.handled, amount: kept ? amount + bonusAmount : 0, pickaxeId: state.pickaxe?.id ?? null, objectId: state.objectId, location: state.location, momentum: state.rock.momentum !== false });
      // A relic's "You bank the Steel bar ..." after "You manage to mine some iron." (234/03285).
      Storage.sendAfter(after);
      const regularYield = regularOre && kept && amount === 1 && oreId === state.rock.oreId;
      if (regularYield && giveBonusItem(pluginApi, player, "MINING", outputId)) spam(player, "You mine an extra piece of ore.");
      if (kept && state.itemKey && oreId === state.rock.oreId) {
        recipeGranted(pluginApi, player, state.itemKey, oreId, outputId, amount);
        if (outputId === oreId) giveRecipeBonus(pluginApi, player, state.itemKey, oreId, amount);
      }
      if (minedNpcRock) {
        const { npc } = minedNpcRock;
        const held = gloveHolds(player, npc, state.rock);
        if (!held) stopMining(this.activeSessions, player);
        pluginApi.emitCustomEvent("mining:npc-rock-mined", { player, npc, held });
        continue;
      }
      if (state.rock.depletesOnOre && timerRanOut) {
        ROCK_TIMERS.delete(rockObject);
        if (depleteRock(player, rockObject, state.rock)) {
          stopMining(this.activeSessions, player);
          continue;
        }
      }
      if (state.rock.infinite || state.rock.depletionTicks) {
        if (inventoryBlocks(player, currentOutput)) {
          inventoryFull(player, currentOutput, state.rock);
          stopMining(this.activeSessions, player);
          continue;
        }
        continue;
      }
      // A staged rock steps down and the player mines on; a rock with a `yield` may hold more ore.
      const nextStage = nextStageId(rockObject, state.rock);
      if (nextStage != null) {
        const stepped = replaceRock(rockObject, nextStage);
        state.objectId = stepped.getId();
        regrowLater(stepped, state.rock);
        continue;
      }
      // A saved finite-yield rock has already spent its normal yield; do not draw a
      // fresh Amethyst yield until the rock really depletes and respawns.
      if (!ROCK_GLOVE_SAVES.get(rockObject)?.baseExhausted && rockHolds(rockObject, state.rock)) continue;
      const heldByGloves = gloveHolds(player, rockObject, state.rock);
      const mayPreserve = regularYield && !state.rock.yield && !state.rock.stages && !state.rock.cascade;
      if (!depleteRock(player, rockObject, state.rock, heldByGloves, mayPreserve)) continue;
      stopMining(this.activeSessions, player);
    }
  }
}

let TaskManager;
let ObjectManager;
let pluginApi;

/**
 * A full inventory stops mining unless the ore stacks onto what the player holds (rubium splinters)
 * or an open container (the coal bag) has room for it ("storage:room").
 */
function inventoryBlocks(player, oreId) {
  if (!player.getInventory().isFull()) {
    return false;
  }
  if (pluginApi.core.ItemDefinition.forId(oreId)?.isStackable?.() === true && player.getInventory().contains(oreId)) {
    return false;
  }
  // `skill`: the skill gathering it, so content storing one skill's resources answers only for those.
  const request = { player, itemId: oreId, skill: pluginApi.core.Skill.MINING, room: false };
  pluginApi.emitCustomEvent("storage:room", request);
  return !request.room;
}

/** An open container takes the ore first ("storage:gather"); the rest goes to the inventory. */
function giveOre(player, oreId, amount, xp = 0, after = undefined) {
  const request = { player, itemId: oreId, amount, stored: 0, skill: Skill.MINING, xp: xp * ProspectorOutfit.xpMultiplier(player), after };
  pluginApi.emitCustomEvent("storage:gather", request);
  // `stored` counts requested units even if a listener transforms or doubles output.
  const stored = Number.isFinite(request.stored) ? Math.max(0, Math.min(amount, request.stored)) : 0;
  const remaining = amount - stored;
  if (remaining <= 0) return stored;
  const item = new pluginApi.core.Item(oreId, remaining);
  const accepted = Math.min(remaining, player.getInventory().getAddableAmount(item));
  if (accepted > 0) player.getInventory().add(item.clone().setAmount(accepted), true);
  return stored + accepted;
}

/** Storage resolves first; a winning pet can take room reserved for the remaining ore. `after` holds storage listeners' lines. */
function prepareOre(player, oreId, amount, xp, after = undefined) {
  const request = { player, itemId: oreId, amount, stored: 0, skill: Skill.MINING, xp: xp * ProspectorOutfit.xpMultiplier(player), after };
  pluginApi.emitCustomEvent("storage:gather", request);
  return {
    pendingOre: amount > request.stored ? new pluginApi.core.Item(oreId, amount - request.stored) : null,
    bonusAmount: request.bonusAmount ?? 0,
  };
}

function deliverOre(player, ore) {
  if (!ore) return;
  const amount = ore.getAmount();
  const accepted = player.getInventory().getAddableAmount(ore);
  if (accepted > 0) player.getInventory().add(ore.clone().setAmount(accepted), true);
  if (accepted < amount) pluginApi.getItemOnGroundManager().registers(player, ore.clone().setAmount(amount - accepted));
}

/**
 * "mining:extra-ore": mining enhancers may each grant an extra ore with
 * its experience, and its own `message`. Without room for it, neither is given (Wiki, Mod Ash).
 * A sandstone or granite piece is doubled at its own size (Wiki Sandstone rocks; rsprox capture
 * 3165: "Your cape allows you to mine an additional ore.", two 1kg pieces, two counts).
 */
function mineExtraOre(player, rock, outcome, minedOreId, after = undefined) {
  if ((rock.infinite && !rock.enhancers) || rock.noExtraOre) {
    return;
  }
  // The rock's own ore decides who may add one; `minedOreId` is what that success actually yielded.
  const rockOreId = outcome?.itemId ?? rock.oreId;
  const oreId = minedOreId ?? rockOreId;
  const xp = outcome?.xp ?? rock.xp;
  const request = { player, oreId: rockOreId, rockLevel: rock.level, bonuses: [] };
  pluginApi.emitCustomEvent("mining:extra-ore", request);
  for (const bonus of request.bonuses) {
    if (inventoryBlocks(player, oreId) || giveOre(player, oreId, 1, xp, after) !== 1) break;
    if (bonus.message) spam(player, bonus.message);
    countOre(player);
    player.getSkillManager().addExperiences(Skill.MINING, xp * ProspectorOutfit.xpMultiplier(player));
  }
}

/**
 * tracking_ore_mined counts every ore kept, essence too (rsprox captures 70, 3027), each blessed bone
 * shard (1105: +3 for three) and each stardust (237/01101: +4 for four); the client reads it for the
 * Mining tab and the league summary's ore row. This plugin is its only writer.
 */
function countOre(player, amount = 1) {
  const mined = (player.getAttribute(ORE_MINED_ATTRIBUTE) ?? 0) + amount;
  player.setAttribute(ORE_MINED_ATTRIBUTE, mined);
  player.getPacketSender().sendConfig(pluginApi.core.CacheDefinitions.getVarpId(ORE_MINED_VARP), mined);
}

/** Ore kept outside a rock session ("mining:count-ore", a shooting star's stardust) counts the same. */
function countKeptOre({ player, amount }) {
  if (amount > 0) countOre(player, amount);
}

/** The counter for whoever shows it ("mining:ores-mined", the league summary's ore row). */
function answerOresMined(query) {
  query.count = query.player?.getAttribute(ORE_MINED_ATTRIBUTE) ?? 0;
}

function sendOresMined({ player }) {
  const mined = player.getAttribute(ORE_MINED_ATTRIBUTE);
  if (mined > 0) {
    player.getPacketSender().sendConfig(pluginApi.core.CacheDefinitions.getVarpId(ORE_MINED_VARP), mined);
  }
}

/** A depleted rock ("rocks1"/"rocks2", a Sailing or calcified rock's "_empty" loc, amethyst's empty wall) still offers Mine; it only says it is empty. */
function mineDepletedRock(event) {
  const { CacheDefinitions } = pluginApi.core;
  if (CacheDefinitions.getObject(event.object.getId())?.name === DEPLETED_VEIN) {
    stopMining(activeSessions, event.player, false);
    event.player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
    event.player.getPacketSender().sendSoundEffect(NO_ORE_SOUND, 1, 0, 1);
    spam(event.player, NO_ORE_IN_VEIN);
    event.handled = true;
    return true;
  }
  const gameval = CacheDefinitions.getLocNames().get(event.object.getId()) ?? "";
  const depleted = EMPTY_ROCK_GAMEVALS.includes(gameval) || EMPTY_ROCK_PATTERN.test(gameval)
    || EMPTY_ROCK_NAMES.includes(CacheDefinitions.getObject(event.object.getId())?.name);
  if (!depleted) {
    return false;
  }
  stopMining(activeSessions, event.player, false);
  event.player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
  event.player.getPacketSender().sendSoundEffect(NO_ORE_SOUND, 1, 0, 1);
  event.player.sendMessage(NO_ORE_MESSAGE);
  event.handled = true;
}

function handleMine(event) {
  const rock = ROCK_BY_NAME.get(event.definition.getName());
  if (!rock) {
    return;
  }

  const started = startMining(event.player, event.object, rock, activeSessions);
  if (started) {
    event.handled = true;
  }
}

/**
 * "mining:mine-npc-rock": a rock that is an NPC (a killed Runite Golem's head), mined with the named rock's
 * rules. `stands` says whether it can still be mined; "mining:npc-rock-mined" { player, npc, held } follows the ore, and
 * with `held` the miner's gloves keep the rock for one more.
 */
function mineNpcRock({ player, npc, rockName, stands }) {
  const rock = ROCK_BY_NAME.get(rockName);
  if (!rock) return;
  const target = npcRockTarget({ npc, stands });
  if (target) startMining(player, target, rock, activeSessions, { npc, stands });
}

/**
 * "mining:mine-rock" `{ player, object, rock, handled }`: a rock another plugin owns, mined by the rules it passes (an
 * entry as in ROCKS). For locs whose name says nothing about their ore, as the prison rocks' "Rocks".
 */
function mineOwnedRock(event) {
  if (startMining(event.player, event.object, event.rock, activeSessions)) event.handled = true;
}

/** The loop's view of an NPC rock, as it reads a loc's. */
function npcRockTarget({ npc, stands }) {
  if (!stands()) return null;
  return {
    getId: () => npc.getId(),
    getLocation: () => npc.getLocation(),
    getPrivateArea: () => npc.getPrivateArea?.() ?? null,
    isWithinInteractionDistance: (location) => Math.max(
      Math.abs(location.getX() - npc.getLocation().getX()), Math.abs(location.getY() - npc.getLocation().getY())
    ) <= 1 && location.getZ() === npc.getLocation().getZ(),
  };
}

/** A cleared interaction ends the private mining action, without resetting the shared roll timer. */
function interruptMining({ player }) {
  stopMining(activeSessions, player);
}

/** The long home teleport can't be cast while mining, and the mining goes on (HomeTeleportSequence). */
function refuseHomeTeleport(cast) {
  if (activeSessions.has(cast.player)) cast.refused = true;
}

/** An accepted emote replaces mining while keeping the emote's animation. */
function interruptMiningForEmote({ player }) {
  stopMining(activeSessions, player, false);
}

const SUNSTONE_MOMENTUM = "mining:sunstone-momentum";
const SUNSTONE_MOMENTUM_TICKS = 5;
const SUNSTONE_MOMENTUM_XP = 28;

/** A sunstone success starts 5 ticks of momentum. One already inside that window pays 28 XP and may give another sunstone. */
function sunstoneMomentum(event) {
  if (event.itemId !== ItemIdentifiers.SUNSTONE || !event.player || event.momentum === false) return;
  const player = event.player;
  const now = pluginApi.core.World.getProcessCycle();
  const until = Number(player.getAttribute(SUNSTONE_MOMENTUM)) || 0;
  if (now <= until) {
    player.getSkillManager().addExperiences(Skill.MINING, (SUNSTONE_MOMENTUM_XP - 23) * ProspectorOutfit.xpMultiplier(player));
    if (Math.random() < 0.2 && giveOre(player, ItemIdentifiers.SUNSTONE, 1) === 1) countOre(player);
  }
  player.setAttribute(SUNSTONE_MOMENTUM, now + SUNSTONE_MOMENTUM_TICKS);
}

function endMiningSession({ player }) {
  stopMining(activeSessions, player, false);
  ROLL_STREAKS.delete(player);
  SkillingTimer.clear(player);
}

function pauseMining(event) {
  pauseForLevelUp(event, activeSessions, (player) => stopMining(activeSessions, player, false));
}

module.exports = {
  name: "Mining",
  config: {
    "Mining:tickRateMultiplier": require("./SkillActions").tickRateConfig("mining attempts, including shooting stars, except dense runestone and saltpetre"),
  },
  description: "Mining: rocks and ores with pickaxes, respawn timers and depleted rocks, plus events other content uses for pickaxe and ore checks.",
  PICKAXES,
  PICKAXES_DESC,
  ROCKS,
  ESSENCE_ROCKS,
  PURE_ESSENCE_LEVEL,
  ORE_VEINS,
  findBestPickaxe,
  FIRST_ROLL_DELAY_TICKS,
  swingAnimation,
  wearsBreathingFilter,
  rollOutcome,
  sameMine,
  isMiningActive(player) {
    return ACTIVE_MINERS.has(player);
  },
  register(api) {
    pluginApi = api;
    TaskManager = api.getTaskManager();
    ObjectManager = api.getObjectManager();
    activeSessions = new Map();
    TaskManager.submit(new MiningTask(activeSessions));

    api.onPlayerDisconnect(endMiningSession);
    api.onCustomEvent("player:interaction-cleared", interruptMining);
    api.onCustomEvent("home-teleport:cast", refuseHomeTeleport);
    api.onCustomEvent("player:emote", interruptMiningForEmote);
    api.onCustomEvent("skills:delay", SkillingTimer.delay);
    api.onCustomEvent("level-up:popup-opened", pauseMining);
    api.onCustomEvent("mining:best-pickaxe", answerBestPickaxe);
    api.onCustomEvent("mining:pickaxe", answerPickaxe);
    api.onCustomEvent("mining:roll-interval", answerRollInterval);
    api.onCustomEvent("mining:gem-roll", answerGemRoll);
    api.persistAttribute(ORE_MINED_ATTRIBUTE, 0);
    api.onPlayerLogin(sendOresMined);
    api.onCustomEvent("mining:count-ore", countKeptOre);
    api.onCustomEvent("skilling:recipe-catalog", collectGatheringRecipes);
    api.onCustomEvent("mining:mine-npc-rock", mineNpcRock);
    api.onCustomEvent("mining:mine-rock", mineOwnedRock);
    api.onCustomEvent("mining:ores-mined", answerOresMined);
    api.onCustomEvent("mining:success", sunstoneMomentum);
    api.onObjectInteraction("Rocks", { Mine: mineDepletedRock });
    for (const name of [...EMPTY_ROCK_NAMES, EMPTY_LIMESTONE_NAME]) api.onObjectInteraction(name, { Mine: mineDepletedRock });
    api.onObjectInteraction(DEPLETED_VEIN, { Mine: mineDepletedRock });

    for (const rock of ALL_ROCKS) {
      api.onObjectInteraction(rock.objectName, { Mine: handleMine });
    }

    InfernalPickaxe.attach(api);
    CrystalPickaxe.attach(api);
    ClueGeodes.attach(api);
    CalcifiedWater.attach(api, ROCK_BY_NAME.get(CalcifiedWater.ROCK_NAME), exhaustRock, minersKeepStanding);
    Saltpetre.attach(api);
    VarrockArmour.attach(api);
    ProspectorOutfit.attach(api);
    AncientEssence.attach(api);
    DaeyaltEssence.attach(api);
    DenseRunestone.attach(api, { findBestPickaxe, xpMultiplier: ProspectorOutfit.xpMultiplier });
    InfernalShaleDeposit.attach(api);
    RubiumDeposit.attach(api);

    api.log("registered", {
      rocks: ROCKS.length,
      essenceRocks: ESSENCE_ROCKS.length,
      pickaxes: PICKAXES.length,
    });
  },
};
