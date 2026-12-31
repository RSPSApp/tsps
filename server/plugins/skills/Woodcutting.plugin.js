const { rollBoost } = require("./RollBoost");
const { Skill } = require("../../src/main/typescript/elvarg/game/model/Skill");
const { Equipment } = require("../../src/main/typescript/elvarg/game/model/container/impl/Equipment");
const { Animation } = require("../../src/main/typescript/elvarg/game/model/Animation");
const { Task } = require("../../src/main/typescript/elvarg/game/task/Task");
const { MapObjects } = require("../../src/main/typescript/elvarg/game/entity/impl/object/MapObjects");
const { GameObject } = require("../../src/main/typescript/elvarg/game/entity/impl/object/GameObject");
const { Item } = require("../../src/main/typescript/elvarg/game/model/Item");
const { Sound } = require("../../src/main/typescript/elvarg/game/Sound");
const { Sounds } = require("../../src/main/typescript/elvarg/game/Sounds");
const { ItemIds, ObjectIds } = require("../../src/main/typescript/elvarg/util/IdEnums");
const Guild = require("./woodcutting/Guild.Woodcutting");
const Storage = require("../items/storage/Common.StorageItems");
const ClueNests = require("./woodcutting/ClueNests.Woodcutting");
const InfernalAxe = require("./woodcutting/InfernalAxe.Woodcutting");
const CrystalAxe = require("./woodcutting/CrystalAxe.Woodcutting");
const EntTrunk = require("./woodcutting/EntTrunk.Woodcutting");
const ThickVines = require("./woodcutting/ThickVines.Woodcutting");
const Shrine = require("./woodcutting/Shrine.Woodcutting");
const SplitLogs = require("./woodcutting/SplitLogs.Woodcutting");
const Sulliuscep = require("./woodcutting/Sulliuscep.Woodcutting");
const InfectedRoots = require("./woodcutting/InfectedRoots.Woodcutting");
const Bloodwood = require("./woodcutting/Bloodwood.Woodcutting");
const EngorgedBloodwood = require("./woodcutting/EngorgedBloodwood.Woodcutting");
const KandarinHeadgear = require("./woodcutting/KandarinHeadgear.Woodcutting");
const FellingAxe = require("./woodcutting/FellingAxe.Woodcutting");
const SecateursAttachment = require("./woodcutting/SecateursAttachment.Woodcutting");
const NatureOfferings = require("./woodcutting/NatureOfferings.Woodcutting");
const TwitchersGloves = require("./woodcutting/TwitchersGloves.Woodcutting");
const EntSeeds = require("./woodcutting/EntSeeds.Woodcutting");
const FarmedRedwood = require("./farming/Redwood.Farming");
const { pauseForLevelUp, modalPause, scaledTicks, actionInterval, actionExperience, giveBonusItem } = require("./SkillActions");
const SkillingTimer = require("./SkillingTimer");

const DEFAULT_TREE_STUMP_ID = ObjectIds.TREE_STUMP_2;
// Older trees share models but not stumps, and some sit next to an unrelated stump id; key their
// stump by the tree's model.
const NORMAL_TREE_STUMP_BY_MODEL = new Map([
  [1570, ObjectIds.TREE_STUMP_2],
  [1637, ObjectIds.TREE_STUMP_2],
  [1667, ObjectIds.TREE_STUMP_2],
  [1715, ObjectIds.TREE_STUMP_7],
  [1716, ObjectIds.TREE_STUMP_11],
  [1718, ObjectIds.TREE_STUMP_14],
  [1719, ObjectIds.TREE_STUMP_18],
  [1700, ObjectIds.TREE_STUMP_19],
  [23908, ObjectIds.TREE_STUMP_50],
  [1611, ObjectIds.TREE_STUMP_15],
  [1614, ObjectIds.TREE_STUMP_15],
  [1688, ObjectIds.TREE_STUMP_15],
  [1681, ObjectIds.TREE_STUMP_17],
  [1682, ObjectIds.TREE_STUMP_17],
  [1683, ObjectIds.TREE_STUMP_17],
  [14747, ObjectIds.DYING_TREE_STUMP],
  [3944, ObjectIds.TREE_STUMP_22],
  [4146, ObjectIds.TREE_STUMP_20],
  [4144, ObjectIds.TREE_STUMP_24],
  [16293, ObjectIds.TREE_STUMP_49],
  [33650, ObjectIds.DEAD_TREE_STUMP],
  [33625, ObjectIds.DEAD_TREE_STUMP_2],
  // willow_tree2/3/4 fall to willow_tree2or3or4_stump (rsprox recording 293).
  [5528, ObjectIds.TREE_STUMP_33],
  [5530, ObjectIds.TREE_STUMP_33],
]);
const stumpIdByTreeId = new Map();
// rsprox captures (oak 1297, willow 293, maple/yew 1850): the swing animates, the first roll and
// animation follow 2 ticks later, then both repeat every 4 ticks.
const WOODCUTTING_ACTION_INTERVAL_TICKS = 4;
const CHOP_ANIMATION_INTERVAL_TICKS = 4;
const FIRST_ROLL_DELAY_TICKS = 2;
const BUSY_VARBIT = 12393;
const SWING_MESSAGE = "You swing your axe at the tree.";
const NO_AXE_MESSAGE = "You need an axe to chop down this tree.<br>You do not have an axe which you have the woodcutting level to use.";
/** The chop lines name the sulliuscep as such (rsprox recording 711); every other row is a "tree". */
const namedLine = (line, tree) => (tree.noun ? line.replace("tree.", `${tree.noun}.`) : line);
const levelMessage = (tree) => namedLine(`You need a Woodcutting level of ${tree.requiredLevel} to chop down this tree.`, tree);
const INVENTORY_FULL_SOUND = 2277;
// The client draws a depleted tree's respawn countdown over its stump (cache script add_overlaytimer_loc).
const RESPAWN_TIMER_SCRIPT = 5474; // coord, loc, shape, timer id, ticks, colour, 0
const RESPAWN_TIMER_ID = 2;
const RESPAWN_TIMER_COLOUR = 16765184;
// Every log gained counts towards the client's logs-chopped tracker.
const LOGS_CHOPPED_VARP = "tracking_logs_chopped";
const LOGS_CHOPPED_ATTRIBUTE = "woodcutting:logs-chopped";
// Fallback for multi-log trees without a known Forestry despawn timer: 1/8 per log.
const MULTI_TREE_DEPLETION_ROLL_MAX = 15;
const MULTI_TREE_DEPLETION_THRESHOLD = 2;
// OSRS Forestry: a tree's despawn timer counts down one per tick while anyone is chopping it
// and regenerates one per tick while nobody is; it falls on the first log after reaching 0.
const treeDespawnTimers = new Map();
const BIRD_NEST_DROP_CHANCE = 256;
let woodcuttingTick = 0;
let activeSessionsRef = null;
let pluginApi;

/** A full inventory stops chopping unless an open log basket has room ("storage:room"). */
function inventoryBlocks(player, tree) {
  if (!player.getInventory().isFull()) return false;
  if (tree.storage === false) return true;
  const logId = tree.logId;
  // `skill`: the skill gathering it, so content storing one skill's resources answers only for those.
  const request = { player, itemId: logId, skill: pluginApi.core.Skill.WOODCUTTING, room: false };
  pluginApi.emitCustomEvent("storage:room", request);
  return !request.room;
}

/** Storage takes the logs first; retain an unstored yield until the pet opportunity resolves. */
function prepareLog(player, logId, xp = 0, amount = 1, storage = true, after = undefined) {
  if (!storage) return { pendingLog: new Item(logId, amount), bonusAmount: 0 };
  const request = { player, itemId: logId, amount, stored: 0, skill: Skill.WOODCUTTING, xp, after };
  pluginApi.emitCustomEvent("storage:gather", request);
  return {
    pendingLog: request.stored < amount ? new Item(logId, amount - request.stored) : null,
    bonusAmount: request.bonusAmount ?? 0,
  };
}

function deliverLog(player, log) {
  if (!log) return;
  const fits = Math.min(player.getInventory().getAddableAmount(log), log.getAmount());
  if (fits > 0) player.getInventory().add(new Item(log.getId(), fits), true);
  if (fits < log.getAmount()) ItemOnGroundManager.registers(player, new Item(log.getId(), log.getAmount() - fits));
}

const BIRD_NESTS = Object.freeze({
  RED_EGG_NEST: ItemIds.BIRD_NEST,
  GREEN_EGG_NEST: ItemIds.BIRD_NEST_2,
  BLUE_EGG_NEST: ItemIds.BIRD_NEST_3,
  // bird_nest_seeds_jan2019: trees drop the 2019 seed nest (rsprox captures 293, 1098, 1723).
  SEED_NEST: ItemIds.BIRD_NEST_10,
  // bird_nest_seeds: the pre-2019 nest, still searchable where one is kept.
  LEGACY_SEED_NEST: ItemIds.BIRD_NEST_4,
  RING_NEST: ItemIds.BIRD_NEST_5,
  EMPTY_NEST: ItemIds.BIRD_NEST_6,
  // bird_nest_decentseeds_jan2019: Wyson the gardener's seed nest (plugins/npcs/Wyson.plugin.js),
  // its own seed table (rsprox capture local 1000323).
  WYSON_SEED_NEST: ItemIds.BIRD_NEST_12,
});

const SEED_NEST_IDS = new Set([BIRD_NESTS.SEED_NEST, BIRD_NESTS.LEGACY_SEED_NEST, BIRD_NESTS.WYSON_SEED_NEST]);

const SEARCHABLE_NEST_IDS = new Set([
  BIRD_NESTS.RED_EGG_NEST,
  BIRD_NESTS.GREEN_EGG_NEST,
  BIRD_NESTS.BLUE_EGG_NEST,
  ...SEED_NEST_IDS,
  BIRD_NESTS.RING_NEST,
]);

// The nest's fall, with its red line (rsprox captures 293, 1098).
const NEST_FALL_SOUND = 1516;
const NEST_FULL_MESSAGE = "Your inventory is too full to take anything out of the bird's nest.";

const WOODCUTTING_CAPE_NEST_MULTIPLIER = 1.1;

const LUMBERJACK_OUTFIT = [
  { slot: Equipment.HEAD_SLOT, itemIds: [ItemIds.LUMBERJACK_HAT, ItemIds.FORESTRY_HAT], bonus: 0.004 },
  { slot: Equipment.BODY_SLOT, itemIds: [ItemIds.LUMBERJACK_TOP, ItemIds.FORESTRY_TOP], bonus: 0.008 },
  { slot: Equipment.LEG_SLOT, itemIds: [ItemIds.LUMBERJACK_LEGS, ItemIds.FORESTRY_LEGS], bonus: 0.006 },
  { slot: Equipment.FEET_SLOT, itemIds: [ItemIds.LUMBERJACK_BOOTS, ItemIds.FORESTRY_BOOTS], bonus: 0.002 },
];
const LUMBERJACK_SET_BONUS = 0.005;
/** The full Lumberjack outfit in the equipment effects panel (enum 3047). */
const LUMBERJACK_SET_TEXT = 17;

// OSRS Wiki (Woodcutting, Maple tree): the Kandarin Diary medium reward makes the maples in Seers'
// Village give 110 XP per log; the Lumberjack outfit bonus applies on top. The box is the diary's
// own Seers' Village region (plugins/achievements/diaries/KandarinDiaryFinish.AchievementDiaries.js)
// cut off west of x 2700: the Maple tree page's Seers' Village maples are at x 2720-2749, and the
// four at x 2679-2684 belong to its "Woods west of Sinclair Mansion", which pay 100.
const SEERS_VILLAGE = { minX: 2700, maxX: 2780, minY: 3430, maxY: 3530, z: 0 };

// OSRS Wiki seed nest table (1,011 slots). `text` is the seed as the search line names it (rsprox
// captures 549, 552, 1723 and others; the magic seed's capital letters are rsprox capture 1002026
// tick 31877); mahogany and redwood are unrecorded and follow the teak and yew lines.
const NEST_SEEDS = [
  { id: ItemIds.ACORN, text: "an acorn", weight: 214 },
  { id: ItemIds.APPLE_TREE_SEED, text: "an apple tree seed", weight: 170 },
  { id: ItemIds.WILLOW_SEED, text: "a willow tree seed", weight: 135 },
  { id: ItemIds.BANANA_TREE_SEED, text: "a banana tree seed", weight: 108 },
  { id: ItemIds.ORANGE_TREE_SEED, text: "an orange tree seed", weight: 85 },
  { id: ItemIds.CURRY_TREE_SEED, text: "a curry tree seed", weight: 68 },
  { id: ItemIds.MAPLE_SEED, text: "a maple tree seed", weight: 54 },
  { id: ItemIds.PINEAPPLE_SEED, text: "a pineapple plant seed", weight: 42 },
  { id: ItemIds.PAPAYA_TREE_SEED, text: "a papaya tree seed", weight: 34 },
  { id: ItemIds.YEW_SEED, text: "a yew tree seed", weight: 27 },
  { id: ItemIds.PALM_TREE_SEED, text: "a palm tree seed", weight: 22 },
  { id: ItemIds.CALQUAT_TREE_SEED, text: "a calquat tree seed", weight: 17 },
  { id: ItemIds.SPIRIT_SEED, text: "a Spirit Tree seed", weight: 11 },
  { id: ItemIds.DRAGONFRUIT_TREE_SEED, text: "a dragonfruit tree seed", weight: 6 },
  { id: ItemIds.MAGIC_SEED, text: "a Magic Tree seed", weight: 5 },
  { id: ItemIds.TEAK_SEED, text: "a teak seed", weight: 4 },
  { id: ItemIds.MAHOGANY_SEED, text: "a mahogany seed", weight: 4 },
  { id: ItemIds.CELASTRUS_SEED, text: "a celastrus tree seed", weight: 3 },
  { id: ItemIds.REDWOOD_TREE_SEED, text: "a redwood tree seed", weight: 2 },
];

const seedText = (table, itemId) => table.find((seed) => seed.id === itemId).text;

// OSRS Wiki "Bird nest (Wyson)" seed table (684 slots), with its quantities. The sweetcorn and
// cadantine lines are rsprox capture local 1000323; the tree seeds read as in the nest above.
// Ours: the other allotment and herb seed lines are unrecorded and follow the sweetcorn and
// cadantine lines.
const WYSON_NEST_SEEDS = [
  { id: ItemIds.ACORN, amount: 1, text: seedText(NEST_SEEDS, ItemIds.ACORN), weight: 80 },
  { id: ItemIds.SWEETCORN_SEED, amount: 6, text: "6 sweetcorn seeds", weight: 102 },
  { id: ItemIds.STRAWBERRY_SEED, amount: 6, text: "6 strawberry seeds", weight: 100 },
  { id: ItemIds.LIMPWURT_SEED, amount: 2, text: "2 limpwurt seeds", weight: 80 },
  { id: ItemIds.WATERMELON_SEED, amount: 2, text: "2 watermelon seeds", weight: 70 },
  { id: ItemIds.SNAPE_GRASS_SEED, amount: 2, text: "2 snape grass seeds", weight: 40 },
  { id: ItemIds.WILLOW_SEED, amount: 1, text: seedText(NEST_SEEDS, ItemIds.WILLOW_SEED), weight: 16 },
  { id: ItemIds.MAPLE_SEED, amount: 1, text: seedText(NEST_SEEDS, ItemIds.MAPLE_SEED), weight: 6 },
  { id: ItemIds.PINEAPPLE_SEED, amount: 1, text: seedText(NEST_SEEDS, ItemIds.PINEAPPLE_SEED), weight: 16 },
  { id: ItemIds.CADANTINE_SEED, amount: 1, text: "a cadantine seed", weight: 24 },
  { id: ItemIds.LANTADYME_SEED, amount: 1, text: "a lantadyme seed", weight: 30 },
  { id: ItemIds.DWARF_WEED_SEED, amount: 1, text: "a dwarf weed seed", weight: 30 },
  { id: ItemIds.TEAK_SEED, amount: 1, text: seedText(NEST_SEEDS, ItemIds.TEAK_SEED), weight: 20 },
  { id: ItemIds.MAHOGANY_SEED, amount: 1, text: seedText(NEST_SEEDS, ItemIds.MAHOGANY_SEED), weight: 20 },
  { id: ItemIds.TORSTOL_SEED, amount: 1, text: "a torstol seed", weight: 4 },
  { id: ItemIds.CALQUAT_TREE_SEED, amount: 1, text: seedText(NEST_SEEDS, ItemIds.CALQUAT_TREE_SEED), weight: 12 },
  { id: ItemIds.PAPAYA_TREE_SEED, amount: 1, text: seedText(NEST_SEEDS, ItemIds.PAPAYA_TREE_SEED), weight: 10 },
  { id: ItemIds.PALM_TREE_SEED, amount: 1, text: seedText(NEST_SEEDS, ItemIds.PALM_TREE_SEED), weight: 2 },
  { id: ItemIds.DRAGONFRUIT_TREE_SEED, amount: 1, text: seedText(NEST_SEEDS, ItemIds.DRAGONFRUIT_TREE_SEED), weight: 2 },
  { id: ItemIds.RANARR_SEED, amount: 1, text: "a ranarr seed", weight: 4 },
  { id: ItemIds.SNAPDRAGON_SEED, amount: 1, text: "a snapdragon seed", weight: 4 },
  { id: ItemIds.YEW_SEED, amount: 1, text: seedText(NEST_SEEDS, ItemIds.YEW_SEED), weight: 4 },
  { id: ItemIds.MAGIC_SEED, amount: 1, text: seedText(NEST_SEEDS, ItemIds.MAGIC_SEED), weight: 2 },
  { id: ItemIds.SPIRIT_SEED, amount: 1, text: seedText(NEST_SEEDS, ItemIds.SPIRIT_SEED), weight: 4 },
  { id: ItemIds.CELASTRUS_SEED, amount: 1, text: seedText(NEST_SEEDS, ItemIds.CELASTRUS_SEED), weight: 1 },
  { id: ItemIds.REDWOOD_TREE_SEED, amount: 1, text: seedText(NEST_SEEDS, ItemIds.REDWOOD_TREE_SEED), weight: 1 },
];

// OSRS Wiki ring nest table.
const NEST_RINGS = [
  { id: ItemIds.GOLD_RING, name: "gold", weight: 35 },
  { id: ItemIds.SAPPHIRE_RING, name: "sapphire", weight: 40 },
  { id: ItemIds.EMERALD_RING, name: "emerald", weight: 15 },
  { id: ItemIds.RUBY_RING, name: "ruby", weight: 9 },
  { id: ItemIds.DIAMOND_RING, name: "diamond", weight: 1 },
];

// Wintertodt's own supply roll reads `speed`; it follows the axe's cut-chance tier.
const AXE_SPEED_BY_TIER = [0.03, 0.05, 0.09, 0.11, 0.13, 0.16, 0.19, 0.25];

function axe(id, requiredLevel, tier, animationId, extra = {}) {
  return { id, requiredLevel, tier, speed: AXE_SPEED_BY_TIER[tier], animationId, ...extra };
}

// OSRS Wiki axe list. `tier` indexes the CUT_CHANCE rows: 3rd age, crystal and infernal axes cut
// like dragon and gilded like rune. Felling axes cut like their standard counterpart; Forester's
// rations enable their extra XP and reduced log yield. Animation ids are the swings that hold each
// axe (the cache's human_woodcutting_*); one out of charges holds its charged self.
// Listed worst to best: a player uses the last axe here they hold and can use.
const AXES = [
  axe(ItemIds.BRONZE_FELLING_AXE, 1, 0, 10064, { felling: true }),
  axe(ItemIds.BRONZE_AXE, 1, 0, 879, { standard: true }),
  axe(ItemIds.IRON_FELLING_AXE, 1, 1, 10065, { felling: true }),
  axe(ItemIds.IRON_AXE, 1, 1, 877, { standard: true }),
  axe(ItemIds.STEEL_FELLING_AXE, 6, 2, 10066, { felling: true }),
  axe(ItemIds.STEEL_AXE, 6, 2, 875, { standard: true }),
  axe(ItemIds.BLACK_FELLING_AXE, 11, 3, 10067, { felling: true }),
  axe(ItemIds.BLACK_AXE, 11, 3, 873, { standard: true }),
  // No blessed axe: it "does not retain the functionality of the mithril axe used to create it" and only chops the
  // undead trees (Wiki: Blessed axe), which Animal Magnetism handles with its own check.
  axe(ItemIds.MITHRIL_FELLING_AXE, 21, 4, 10068, { felling: true }),
  axe(ItemIds.MITHRIL_AXE, 21, 4, 871, { standard: true }),
  axe(ItemIds.ADAMANT_FELLING_AXE, 31, 5, 10069, { felling: true }),
  axe(ItemIds.ADAMANT_AXE, 31, 5, 869, { standard: true }),
  axe(ItemIds.GILDED_AXE, 41, 6, 8303),
  axe(ItemIds.RUNE_FELLING_AXE, 41, 6, 10070, { felling: true }),
  axe(ItemIds.RUNE_AXE, 41, 6, 867, { standard: true }),
  axe(ItemIds._3RD_AGE_FELLING_AXE, 61, 7, 10074, { felling: true }),
  axe(ItemIds.DRAGON_FELLING_AXE, 61, 7, 10071, { felling: true }),
  axe(ItemIds._3RD_AGE_AXE, 61, 7, 7264),
  axe(ItemIds.DRAGON_AXE, 61, 7, 2846, { standard: true }),
  axe(ItemIds.DRAGON_AXE_OR_, 61, 7, 24), // human_woodcutting_trailblazer_axe_no_infernal
  axe(ItemIds.DRAGON_AXE_OR__3, 61, 7, 11940), // human_woodcutting_trailblazer_reloaded_axe_no_infernal
  axe(ItemIds.INFERNAL_AXE_UNCHARGED_, 61, 7, 2117, { requiredFiremaking: 85 }),
  axe(ItemIds.INFERNAL_AXE_UNCHARGED__2, 61, 7, 12026, { requiredFiremaking: 85 }), // human_woodcutting_trailblazer_axe
  axe(ItemIds.INFERNAL_AXE_UNCHARGED__4, 61, 7, 11939, { requiredFiremaking: 85 }), // human_woodcutting_trailblazer_reloaded_axe
  axe(ItemIds.CRYSTAL_AXE_INACTIVE_, 71, 7, 8324, { requiredAgility: 50 }),
  axe(ItemIds.CRYSTAL_FELLING_AXE_INACTIVE_, 71, 7, 10072, { requiredAgility: 50, felling: true }),
  axe(ItemIds.CRYSTAL_FELLING_AXE, 71, 7, 10072, { requiredAgility: 50, felling: true }),
  axe(ItemIds.CRYSTAL_AXE, 71, 7, 8324, { requiredAgility: 50 }),
  axe(ItemIds.INFERNAL_AXE, 61, 7, 2117, { requiredFiremaking: 85, speed: 0.3 }),
  axe(ItemIds.INFERNAL_AXE_OR_, 61, 7, 12026, { requiredFiremaking: 85, speed: 0.3 }),
  axe(ItemIds.INFERNAL_AXE_OR__3, 61, 7, 11939, { requiredFiremaking: 85, speed: 0.3 }),
  // The league's Echo axe (Wiki): a crystal axe with no requirement.
  axe(ItemIds.ECHO_AXE, 1, 7, 8324),
  // Trailblazer Reloaded's Infernal Gathering axe (custom item 50003, Wiki): the same, with no requirement.
  axe(50003, 1, 7, 8324),
];

// OSRS Wiki "cut chance" charts: [low, high] per axe tier (bronze, iron, steel, black, mithril,
// adamant, rune, dragon). A log is rolled every 4 ticks with chance
// (1 + floor(low * (99 - L) / 98) + floor(high * (L - 1) / 98)) / 256.
// Achey, burnt, dramen and juniper trees use the normal tree chart; arctic pine and jatoba share
// maple's. Blisterwood only lists bronze and dragon, so missing tiers scale off the normal chart.
const CUT_CHANCE = Object.freeze({
  normal: [[64, 200], [96, 300], [128, 400], [144, 450], [160, 500], [192, 600], [224, 700], [240, 750]],
  oak: [[32, 100], [48, 150], [64, 200], [72, 225], [80, 250], [96, 300], [112, 350], [120, 375]],
  willow: [[16, 50], [24, 75], [32, 100], [36, 112], [40, 125], [48, 150], [56, 175], [60, 187]],
  teak: [[15, 46], [23, 70], [31, 93], [35, 102], [39, 117], [47, 140], [55, 164], [60, 190]],
  maple: [[8, 25], [12, 37], [16, 50], [18, 56], [20, 62], [24, 75], [28, 87], [30, 93]],
  mahogany: [[8, 25], [12, 38], [16, 50], [18, 54], [20, 63], [25, 75], [29, 88], [34, 94]],
  yew: [[4, 12], [6, 19], [8, 25], [9, 28], [10, 31], [12, 37], [14, 44], [15, 47]],
  magic: [[2, 6], [3, 9], [4, 12], [5, 13], [5, 15], [6, 18], [7, 21], [7, 22]],
  redwood: [[2, 6], [3, 9], [4, 12], [4, 14], [5, 15], [6, 18], [7, 21], [7, 30]],
  hollow: [[18, 26], [28, 40], [36, 54], [42, 57], [46, 68], [59, 81], [64, 94], [67, 101]],
  blisterwood: [[15, 50], null, null, null, null, null, null, [61, 186]],
  // The Wiki lists black as 17/71, above adamant; kept as published.
  camphor: [[8, 23], [11, 36], [15, 47], [17, 71], [19, 59], [23, 71], [27, 83], [32, 89]],
  ironwood: [[6, 21], [10, 38], [13, 42], [15, 46], [17, 53], [21, 63], [24, 75], [29, 80]],
  rosewood: [[6, 18], [9, 28], [12, 37], [13, 40], [15, 47], [18, 56], [21, 66], [25, 70]],
});

const AXES_BEST_FIRST = [...AXES].reverse();

const INFECTED_ROOT_TREE = InfectedRoots.buildTree(ItemIds, ObjectIds);

const TREES = [
  {
    // Trouble Brewing's placement/team handler requests this through woodcutting:chop.
    name: "scrapey tree",
    objectNames: [],
    requiredLevel: 1,
    xpReward: 25,
    logId: ItemIds.SCRAPEY_TREE_LOGS,
    // Wiki's rounded success chart endpoints, bronze through dragon (revision 15240304).
    cutChance: [[23, 75], [36, 113], [49, 151], [55, 159], [62, 191], [76, 226], [85, 264], [90, 286]],
    roundedCutChance: true,
    respawnTicks: 24,
    stumpId: ObjectIds.SCRAPEY_TREE_2,
    multi: true,
    depleteChance: 8,
  },
  {
    name: "normal tree",
    // "Jungle tree" is the Feldip, Ape Atoll and Crash Island kind with a Chop-down option. The decorative
    // ones have no option, and Trouble Brewing's (Cut-Down) is handled by its own minigame plugin.
    objectNames: ["Tree", "Dead tree", "Evergreen tree", "Dying tree", "Jungle tree"],
    action: ["Chop down", "Chop-down"],
    requiredLevel: 1,
    xpReward: 25,
    logId: ItemIds.LOGS, petBase: 317647,
    objectIds: [
      ObjectIds.EVERGREEN_TREE,
      ObjectIds.EVERGREEN_TREE_2,
      ObjectIds.EVERGREEN_TREE_3,
      ObjectIds.EVERGREEN_TREE_4,
      ObjectIds.EVERGREEN_TREE_5,
      ObjectIds.EVERGREEN_TREE_6,
      ObjectIds.EVERGREEN_TREE_7,
      ObjectIds.EVERGREEN_TREE_8,
      ObjectIds.EVERGREEN_TREE_9,
      ObjectIds.JUNGLE_TREE_3,
      ObjectIds.TREE,
      ObjectIds.TREE_2,
      ObjectIds.TREE_3,
      ObjectIds.TREE_4,
      ObjectIds.TREE_5,
      ObjectIds.DEAD_TREE,
      ObjectIds.DEAD_TREE_2,
      ObjectIds.DEAD_TREE_3,
      ObjectIds.DEAD_TREE_4,
      ObjectIds.DEAD_TREE_5,
      ObjectIds.DEAD_TREE_8,
      ObjectIds.DEAD_TREE_9,
      ObjectIds.DEAD_TREE_10,
      ObjectIds.TREE_9,
      ObjectIds.TREE_10,
      ObjectIds.TREE_11,
      ObjectIds.DEAD_TREE_12,
      ObjectIds.DEAD_TREE_13,
      ObjectIds.DEAD_TREE_14,
      ObjectIds.TREE_16,
      ObjectIds.TREE_17,
      ObjectIds.TREE_18,
      ObjectIds.DEAD_TREE_18,
      ObjectIds.DEAD_TREE_19,
      ObjectIds.DEAD_TREE_20,
    ],
    cutChance: CUT_CHANCE.normal,
    respawnTicks: 59,
    respawnTicksMax: 98,
    stumpId: ObjectIds.TREE_STUMP_2,
    multi: false,
    // Regular and achey trees give clue nests, never the other kinds of bird nest (Wiki: Tree).
    birdNests: false,
  },
  {
    name: "achey tree",
    objectNames: ["Achey Tree"],
    action: "Chop",
    requiredLevel: 1,
    xpReward: 25,
    logId: ItemIds.ACHEY_TREE_LOGS, petBase: 317647,
    objectIds: [ObjectIds.ACHEY_TREE],
    cutChance: CUT_CHANCE.normal,
    respawnTicks: 59,
    respawnTicksMax: 98,
    stumpId: ObjectIds.ACHEY_TREE_STUMP,
    multi: false,
    birdNests: false,
  },
  {
    name: "oak",
    objectNames: ["Oak tree"],
    action: "Chop down",
    requiredLevel: 15,
    xpReward: 37.5,
    logId: ItemIds.OAK_LOGS, petBase: 361146,
    leavesId: ItemIds.OAK_LEAVES,
    objectIds: [
      ObjectIds.OAK_TREE, ObjectIds.OAK_TREE_2, ObjectIds.OAK_TREE_3, ObjectIds.OAK_TREE_4,
      ObjectIds.OAK_TREE_5, ObjectIds.OAK_TREE_6, ObjectIds.OAK_TREE_7, ObjectIds.OAK_TREE_8,
      ObjectIds.OAK_TREE_9, ObjectIds.OAK_TREE_10, ObjectIds.OAK_TREE_11, ObjectIds.OAK_TREE_12,
      ObjectIds.OAK_TREE_13, ObjectIds.OAK_TREE_14, ObjectIds.OAK_TREE_15, ObjectIds.OAK_TREE_16,
      ObjectIds.OAK_TREE_17, ObjectIds.OAK_TREE_18,
    ],
    cutChance: CUT_CHANCE.oak,
    respawnTicks: 14,
    stumpId: ObjectIds.TREE_STUMP_16,
    multi: true,
    despawnTicks: 45,
  },
  {
    name: "willow",
    objectNames: ["Willow tree"],
    action: "Chop down",
    requiredLevel: 30,
    xpReward: 67.5,
    logId: ItemIds.WILLOW_LOGS, petBase: 289286,
    leavesId: ItemIds.WILLOW_LEAVES,
    objectIds: [
      ObjectIds.WILLOW_TREE, ObjectIds.WILLOW_TREE_2, ObjectIds.WILLOW_TREE_3, ObjectIds.WILLOW_TREE_4,
      ObjectIds.WILLOW_TREE_5, ObjectIds.WILLOW_TREE_6, ObjectIds.WILLOW_TREE_7, ObjectIds.WILLOW_TREE_8,
      ObjectIds.WILLOW_TREE_9, ObjectIds.WILLOW_TREE_10, ObjectIds.WILLOW_TREE_11, ObjectIds.WILLOW_TREE_12,
      ObjectIds.WILLOW_TREE_13, ObjectIds.WILLOW_TREE_14,
    ],
    cutChance: CUT_CHANCE.willow,
    respawnTicks: 14,
    stumpId: ObjectIds.TREE_STUMP_35,
    multi: true,
    despawnTicks: 50,
  },
  {
    name: "teak",
    objectNames: ["Teak tree"],
    action: "Chop down",
    requiredLevel: 35,
    xpReward: 85,
    logId: ItemIds.TEAK_LOGS, petBase: 264336,
    objectIds: [
      ObjectIds.TEAK_TREE, ObjectIds.TEAK_TREE_2, ObjectIds.TEAK_TREE_3, ObjectIds.TEAK_TREE_4,
      ObjectIds.TEAK_TREE_5, ObjectIds.TEAK_TREE_6, ObjectIds.TEAK_TREE_7, ObjectIds.TEAK_TREE_8,
      ObjectIds.TEAK_TREE_9, ObjectIds.TEAK_TREE_10, ObjectIds.TEAK_TREE_11, ObjectIds.TEAK_TREE_12,
      ObjectIds.TEAK_TREE_13,
    ],
    cutChance: CUT_CHANCE.teak,
    respawnTicks: 15,
    stumpId: ObjectIds.TREE_STUMP_32,
    multi: true,
    despawnTicks: 50,
  },
  {
    name: "dramen",
    objectNames: ["Dramen tree"],
    action: "Chop down",
    requiredLevel: 36,
    xpReward: 0,
    logMessage: "You cut a branch from the Dramen tree.",
    // RSProx 105426/106212/106217: no swing line, the branch line is a game message (type 0)
    // and each click cuts one branch, then the player stops.
    // rsprox.com: every one of 19 clicks (nine recordings) gives a branch two ticks after the swing, however soon after
    // the last branch it comes (577cff7c3c554709a8a85bb1017992dc t2599-2613). The busy varbit is up on the tick between
    // (f4478f73c7bc4581a3e045833ec148e6 t930-932).
    surelyCuts: true,
    birdNests: false,
    swingLine: false,
    logLineGame: true,
    singleYield: true,
    logId: ItemIds.DRAMEN_BRANCH,
    objectIds: [ObjectIds.DRAMEN_TREE],
    cutChance: CUT_CHANCE.normal,
    respawnTicks: 17,
    multi: true,
    depletes: false,
  },
  {
    name: "maple",
    objectNames: ["Maple tree"],
    action: "Chop down",
    requiredLevel: 45,
    xpReward: 100,
    diaryXp: { diary: "kandarin", tier: "medium", percent: 10, region: SEERS_VILLAGE },
    logId: ItemIds.MAPLE_LOGS, petBase: 221918,
    leavesId: ItemIds.MAPLE_LEAVES,
    objectIds: [
      ObjectIds.MAPLE_TREE, ObjectIds.MAPLE_TREE_2, ObjectIds.MAPLE_TREE_3, ObjectIds.MAPLE_TREE_4,
      ObjectIds.MAPLE_TREE_5, ObjectIds.MAPLE_TREE_6, ObjectIds.MAPLE_TREE_7, ObjectIds.MAPLE_TREE_8,
      ObjectIds.MAPLE_TREE_9, ObjectIds.MAPLE_TREE_10, ObjectIds.MAPLE_TREE_11, ObjectIds.MAPLE_TREE_12,
      ObjectIds.MAPLE_TREE_13, ObjectIds.MAPLE_TREE_14, ObjectIds.MAPLE_TREE_15, ObjectIds.MAPLE_TREE_16,
      ObjectIds.MAPLE_TREE_17, ObjectIds.MAPLE_TREE_18,
    ],
    cutChance: CUT_CHANCE.maple,
    respawnTicks: 59,
    stumpId: ObjectIds.TREE_STUMP_36,
    multi: true,
    despawnTicks: 100,
  },
  {
    name: "mahogany",
    objectNames: ["Mahogany tree"],
    action: "Chop down",
    requiredLevel: 50,
    xpReward: 125,
    logId: ItemIds.MAHOGANY_LOGS, petBase: 220623,
    objectIds: [
      ObjectIds.MAHOGANY_TREE, ObjectIds.MAHOGANY_TREE_2, ObjectIds.MAHOGANY_TREE_3, ObjectIds.MAHOGANY_TREE_4,
      ObjectIds.MAHOGANY_TREE_5, ObjectIds.MAHOGANY_TREE_6, ObjectIds.MAHOGANY_TREE_7, ObjectIds.MAHOGANY_TREE_8,
      ObjectIds.MAHOGANY_TREE_9, ObjectIds.MAHOGANY_TREE_10, ObjectIds.MAHOGANY_TREE_11, ObjectIds.MAHOGANY_TREE_12,
      ObjectIds.MAHOGANY_TREE_13, ObjectIds.MAHOGANY_TREE_14,
    ],
    cutChance: CUT_CHANCE.mahogany,
    respawnTicks: 14,
    stumpId: ObjectIds.TREE_STUMP_31,
    multi: true,
    despawnTicks: 100,
  },
  {
    name: "yew",
    objectNames: ["Yew tree"],
    action: "Chop down",
    requiredLevel: 60,
    xpReward: 175,
    logId: ItemIds.YEW_LOGS, petBase: 145013,
    leavesId: ItemIds.YEW_LEAVES,
    objectIds: [
      ObjectIds.YEW_TREE, ObjectIds.YEW_TREE_2, ObjectIds.YEW_TREE_3, ObjectIds.YEW_TREE_4,
      ObjectIds.YEW_TREE_5, ObjectIds.YEW_TREE_6, ObjectIds.YEW_TREE_7, ObjectIds.YEW_TREE_8,
      ObjectIds.YEW_TREE_9, ObjectIds.YEW_TREE_10, ObjectIds.YEW_TREE_11, ObjectIds.YEW_TREE_12,
      ObjectIds.YEW_TREE_13, ObjectIds.YEW_TREE_14, ObjectIds.YEW_TREE_15, ObjectIds.YEW_TREE_16,
      ObjectIds.YEW_TREE_17, ObjectIds.YEW_TREE_18, ObjectIds.YEW_TREE_19,
    ],
    cutChance: CUT_CHANCE.yew,
    respawnTicks: 99,
    stumpId: ObjectIds.TREE_STUMP_38,
    multi: true,
    despawnTicks: 190,
  },
  {
    name: "magic",
    objectNames: ["Magic tree"],
    action: "Chop down",
    requiredLevel: 75,
    xpReward: 250,
    logId: ItemIds.MAGIC_LOGS, petBase: 72321,
    leavesId: ItemIds.MAGIC_LEAVES,
    objectIds: [
      ObjectIds.MAGIC_TREE, ObjectIds.MAGIC_TREE_2, ObjectIds.MAGIC_TREE_3, ObjectIds.MAGIC_TREE_4,
      ObjectIds.MAGIC_TREE_5, ObjectIds.MAGIC_TREE_6, ObjectIds.MAGIC_TREE_7, ObjectIds.MAGIC_TREE_8,
      ObjectIds.MAGIC_TREE_9, ObjectIds.MAGIC_TREE_10, ObjectIds.MAGIC_TREE_11, ObjectIds.MAGIC_TREE_12,
      ObjectIds.MAGIC_TREE_13, ObjectIds.MAGIC_TREE_14, ObjectIds.MAGIC_TREE_15, ObjectIds.MAGIC_TREE_16,
      ObjectIds.MAGIC_TREE_17, ObjectIds.MAGIC_TREE_18,
    ],
    cutChance: CUT_CHANCE.magic,
    respawnTicks: 199,
    stumpId: ObjectIds.TREE_STUMP_37,
    multi: true,
    despawnTicks: 390,
  },
  {
    name: "redwood",
    objectNames: ["Redwood tree"],
    action: "Cut",
    requiredLevel: 90,
    xpReward: 380,
    logId: ItemIds.REDWOOD_LOGS, petBase: 72321,
    objectIds: [
      ObjectIds.REDWOOD_TREE, ObjectIds.REDWOOD_TREE_2, ObjectIds.REDWOOD_TREE_3, ObjectIds.REDWOOD_TREE_4,
      ObjectIds.REDWOOD_TREE_5, ObjectIds.REDWOOD_TREE_6, ObjectIds.REDWOOD_TREE_7, ObjectIds.REDWOOD_TREE_8,
      ObjectIds.REDWOOD_TREE_9, ObjectIds.REDWOOD_TREE_10, ObjectIds.REDWOOD_TREE_11, ObjectIds.REDWOOD_TREE_12,
      ObjectIds.REDWOOD_TREE_13, ObjectIds.REDWOOD_TREE_14, ObjectIds.REDWOOD_TREE_15, ObjectIds.REDWOOD_TREE_16,
      ObjectIds.REDWOOD_TREE_17, ObjectIds.REDWOOD_TREE_18, ObjectIds.REDWOOD_TREE_19, ObjectIds.REDWOOD_TREE_20,
      ObjectIds.REDWOOD_TREE_21, ObjectIds.REDWOOD_TREE_22, ObjectIds.REDWOOD_TREE_23, ObjectIds.REDWOOD_TREE_24,
      ObjectIds.REDWOOD_TREE_25, ObjectIds.REDWOOD_TREE_26, ObjectIds.REDWOOD_TREE_27, ObjectIds.REDWOOD_TREE_28,
      ObjectIds.REDWOOD_TREE_29, ObjectIds.REDWOOD_TREE_30, ObjectIds.REDWOOD_TREE_31, ObjectIds.REDWOOD_TREE_32,
      ObjectIds.REDWOOD_TREE_33, ObjectIds.REDWOOD_TREE_34, ObjectIds.REDWOOD_TREE_35, ObjectIds.REDWOOD_TREE_36,
      ObjectIds.REDWOOD_TREE_37, ObjectIds.REDWOOD_TREE_38, ObjectIds.REDWOOD_TREE_39, ObjectIds.REDWOOD_TREE_40,
      ObjectIds.REDWOOD_TREE_41, ObjectIds.REDWOOD_TREE_42, ObjectIds.REDWOOD_TREE_43, ObjectIds.REDWOOD_TREE_44,
      ObjectIds.REDWOOD_TREE_45, ObjectIds.REDWOOD_TREE_46, ObjectIds.REDWOOD_TREE_47, ObjectIds.REDWOOD_TREE_48,
      ObjectIds.REDWOOD_TREE_49, ObjectIds.REDWOOD_TREE_50, ObjectIds.REDWOOD_TREE_51, ObjectIds.REDWOOD_TREE_52,
      ObjectIds.REDWOOD_TREE_53, ObjectIds.REDWOOD_TREE_54, ObjectIds.REDWOOD_TREE_55, ObjectIds.REDWOOD_TREE_56,
      ObjectIds.REDWOOD_TREE_57, ObjectIds.REDWOOD_TREE_58, ObjectIds.REDWOOD_TREE_59, ObjectIds.REDWOOD_TREE_60,
      ObjectIds.REDWOOD_TREE_61, ObjectIds.REDWOOD_TREE_62, ObjectIds.REDWOOD_TREE_63, ObjectIds.REDWOOD_TREE_64,
      ObjectIds.REDWOOD_TREE_65, ObjectIds.REDWOOD_TREE_66, ObjectIds.REDWOOD_TREE_67, ObjectIds.REDWOOD_TREE_68,
      ObjectIds.REDWOOD_TREE_69, ObjectIds.REDWOOD_TREE_70, ObjectIds.REDWOOD_TREE_71, ObjectIds.REDWOOD_TREE_72,
      ObjectIds.REDWOOD_TREE_73, ObjectIds.REDWOOD_TREE_74, ObjectIds.REDWOOD_TREE_75, ObjectIds.REDWOOD_TREE_76,
      ObjectIds.REDWOOD_TREE_77, ObjectIds.REDWOOD_TREE_78, ObjectIds.REDWOOD_TREE_79, ObjectIds.REDWOOD_TREE_80,
      ObjectIds.REDWOOD_TREE_81, ObjectIds.REDWOOD_TREE_82, ObjectIds.REDWOOD_TREE_83, ObjectIds.REDWOOD_TREE_84,
      ObjectIds.REDWOOD_TREE_85, ObjectIds.REDWOOD_TREE_86, ObjectIds.REDWOOD_TREE_87, ObjectIds.REDWOOD_TREE_88,
      ObjectIds.REDWOOD_TREE_89, ObjectIds.REDWOOD_TREE_90, ObjectIds.REDWOOD_TREE_91, ObjectIds.REDWOOD_TREE_92,
      ObjectIds.REDWOOD_TREE_93, ObjectIds.REDWOOD_TREE_94, ObjectIds.REDWOOD_TREE_95, ObjectIds.REDWOOD_TREE_96,
      ObjectIds.REDWOOD_TREE_97, ObjectIds.REDWOOD_TREE_98, ObjectIds.REDWOOD_TREE_99, ObjectIds.REDWOOD_TREE_100,
      ObjectIds.REDWOOD_TREE_101, ObjectIds.REDWOOD_TREE_102, ObjectIds.REDWOOD_TREE_103, ObjectIds.REDWOOD_TREE_104,
      ObjectIds.REDWOOD_TREE_105, ObjectIds.REDWOOD_TREE_106, ObjectIds.REDWOOD_TREE_107, ObjectIds.REDWOOD_TREE_108,
      ObjectIds.REDWOOD_TREE_109, ObjectIds.REDWOOD_TREE_110, ObjectIds.REDWOOD_TREE_111, ObjectIds.REDWOOD_TREE_112,
      ObjectIds.REDWOOD_TREE_113, ObjectIds.REDWOOD_TREE_114, ObjectIds.REDWOOD_TREE_115, ObjectIds.REDWOOD_TREE_116,
      ObjectIds.REDWOOD_TREE_117, ObjectIds.REDWOOD_TREE_118, ObjectIds.REDWOOD_TREE_119, ObjectIds.REDWOOD_TREE_120,
      ObjectIds.REDWOOD_TREE_121,
    ],
    cutChance: CUT_CHANCE.redwood,
    respawnTicks: 199,
    multi: true,
    despawnTicks: 440,
    // Redwoods give clue nests but no regular bird nests (Wiki: Woodcutting), farmed ones too.
    birdNests: false,
  },
  {
    name: "hollow",
    objectNames: ["Hollow tree"],
    action: "Chop down",
    requiredLevel: 45,
    xpReward: 82.5,
    logId: ItemIds.BARK, petBase: 214367,
    cutChance: CUT_CHANCE.hollow,
    respawnTicks: 43,
    multi: true,
    despawnTicks: 60,
  },
  {
    name: "arctic pine",
    objectNames: ["Arctic pine tree"],
    objectIds: [ObjectIds.ARCTIC_PINE_TREE],
    action: "Cut down",
    requiredLevel: 54,
    xpReward: 40,
    logId: ItemIds.ARCTIC_PINE_LOGS, petBase: 145758,
    cutChance: CUT_CHANCE.maple,
    respawnTicks: 14,
    stumpId: ObjectIds.TREE_STUMP_49,
    multi: true,
    despawnTicks: 140,
  },
  {
    name: "mature juniper",
    objectNames: ["Mature juniper tree"],
    action: "Chop down",
    requiredLevel: 42,
    xpReward: 35,
    logId: ItemIds.JUNIPER_LOGS, petBase: 360000,
    cutChance: CUT_CHANCE.normal,
    respawnTicks: 13,
    multi: true,
    depleteChance: 16,
  },
  {
    name: "jatoba",
    objectNames: ["Jatoba tree"],
    action: "Chop down",
    requiredLevel: 40,
    xpReward: 92,
    logId: ItemIds.JATOBA_LOGS, petBase: 264336,
    cutChance: CUT_CHANCE.maple,
    respawnTicks: 14,
    multi: true,
    depletes: false,
  },
  {
    name: "blisterwood",
    objectNames: ["Blisterwood tree"],
    action: "Chop",
    requiredLevel: 62,
    xpReward: 76,
    logId: ItemIds.BLISTERWOOD_LOGS, petBase: 289286,
    cutChance: CUT_CHANCE.blisterwood,
    respawnTicks: 0,
    multi: true,
    depleteChance: 10,
    // OSRS: a spider jumps out instead of the tree falling; the player just has to click again.
    // rsprox recording 1637: the player steps back with sound 3604 on the log's tick.
    interruptMessage: "A small spider jumps at you from the log you just cut.",
    interruptAnimation: "tbw_cleanup_player_surprise_stepback",
    interruptSound: 3604,
  },
  {
    name: "burnt tree",
    members: true,
    objectNames: ["Burnt tree"],
    action: "Chop down",
    requiredLevel: 1,
    xpReward: 25,
    logId: ItemIds.CHARCOAL,
    cutChance: CUT_CHANCE.normal,
    respawnTicks: 59,
    respawnTicksMax: 98,
    multi: false,
  },
  {
    name: "camphor",
    objectNames: ["Camphor tree"],
    action: "Chop down",
    requiredLevel: 66,
    xpReward: 143.5,
    logId: ItemIds.CAMPHOR_LOGS, petBase: 145013,
    cutChance: CUT_CHANCE.camphor,
    respawnTicks: 99,
    multi: true,
    despawnTicks: 200,
  },
  {
    name: "ironwood",
    objectNames: ["Ironwood tree"],
    action: "Chop down",
    requiredLevel: 80,
    xpReward: 175,
    logId: ItemIds.IRONWOOD_LOGS, petBase: 72321,
    cutChance: CUT_CHANCE.ironwood,
    respawnTicks: 199,
    multi: true,
    despawnTicks: 400,
  },
  INFECTED_ROOT_TREE,
  {
    name: "rosewood",
    objectNames: ["Rosewood tree"],
    action: "Chop down",
    requiredLevel: 92,
    xpReward: 212.5,
    logId: ItemIds.ROSEWOOD_LOGS, petBase: 72321,
    cutChance: CUT_CHANCE.rosewood,
    respawnTicks: 205,
    multi: true,
    despawnTicks: 458,
  },
];

const TREES_BY_NAME = new Map(TREES.flatMap((tree) => tree.objectNames.map((name) => [name, tree])));
// Pest Control's island trees chop and fall as normal trees, but say nothing when the log comes, show no stump
// countdown and leave the logs-chopped count alone. Kept out of TREES, so bots don't look for them.
const PEST_CONTROL_TREE = Object.freeze({
  ...TREES.find((tree) => tree.name === "normal tree"),
  name: "pest control tree",
  objectNames: [],
  objectIds: [ObjectIds.TREE_59, ObjectIds.TREE_60],
  logLine: false,
  countsLogs: false,
  respawnTimer: false,
});
// The Tar Swamp's mushrooms give no logs: kept out of TREES, which bots and Forestry read as log trees.
const SULLIUSCEP = Sulliuscep.buildTree(ItemIds);
const TREES_BY_OBJECT_ID = new Map([
  ...PEST_CONTROL_TREE.objectIds.map((id) => [id, PEST_CONTROL_TREE]),
  ...INFECTED_ROOT_TREE.objectIds.map((id) => [id, INFECTED_ROOT_TREE]),
]);
// The Kharazi Jungle's wall of trees (every placement of these two ids, in a line at y 2935-2942) is not a regular
// chop: rsprox 230/02951 ticks 985-1005 walk the player through the tree for 100 xp and a 7 tick respawn. Left out
// of the "Jungle tree" name hook until that passage exists (Legends' Quest).
const KHARAZI_WALL_TREE_IDS = new Set([ObjectIds.JUNGLE_TREE_2, ObjectIds.JUNGLE_TREE_3]);
// Mountain Daughter's two dead trees by the Kendal's cave are a passage, not a tree: rsprox 105827
// (rev 242) t23477-t23491 splinters them with no logs or experience and steps the player past;
// the quest plugin handles them.
const PASSAGE_TREE_IDS = new Set([...KHARAZI_WALL_TREE_IDS, ObjectIds.DEAD_TREE_20]);
// Farmed sailing hardwoods chop like the wild trees but regrow on farming's own patch timer.
const FARMED_HARDWOODS = ["camphor", "ironwood", "rosewood"].map((name) => ({
  ...TREES.find((tree) => tree.name === name),
  respawnTicks: 150,
}));
const FARMED_TREES = [...FARMED_HARDWOODS, {
  ...TREES.find((tree) => tree.name === "redwood"),
  despawnTicks: 0,
  depleteChance: FarmedRedwood.DEPLETION_ROLL,
  respawnTicks: FarmedRedwood.REGROW_TICKS,
}];



const TREE_LOG_IDS = Object.freeze(
  // Only the bot-tracked trees (those with objectIds); bots also burn these, so no bark/charcoal.
  Array.from(new Set(TREES.filter((tree) => tree.objectIds).map((tree) => tree.logId)))
);

function randomIntInclusive(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function getWoodcuttingLevel(player) {
  return player.getSkillManager().getCurrentLevel(Skill.WOODCUTTING);
}

function getEquippedWeaponId(player) {
  const equippedWeapon =
    player.getEquipment().getItems()[Equipment.WEAPON_SLOT];
  return equippedWeapon ? equippedWeapon.getId() : -1;
}

function canUseAxe(player, axe) {
  const skills = player.getSkillManager();
  return (
    getWoodcuttingLevel(player) >= axe.requiredLevel &&
    skills.getCurrentLevel(Skill.AGILITY) >= (axe.requiredAgility ?? 1) &&
    skills.getCurrentLevel(Skill.FIREMAKING) >= (axe.requiredFiremaking ?? 1)
  );
}

/** Whether quest equipment rules let this player use the tool (carried crystal tools still skip without their quest). */
function questUsable(player, item) {
  const request = { player, item, allow: true, messages: [] };
  pluginApi?.emitCustomEvent("quest:can-equip", request);
  return request.allow !== false;
}

function heldItem(player, itemId) {
  const worn = player.getEquipment().getItems()[Equipment.WEAPON_SLOT];
  if (worn?.getId?.() === itemId) return worn;
  return player.getInventory().getItems().find((item) => item?.getId?.() === itemId) ?? null;
}

/** Every axe the player holds or wields and can use, in the order of AXES_BEST_FIRST. */
function usableAxes(player, eligible = choppingAxeEligible) {
  const worn = getEquippedWeaponId(player);
  return AXES_BEST_FIRST.filter((axe) => (worn === axe.id || player.getInventory().contains(axe.id)) && canUseAxe(player, axe) && eligible(axe) && questUsable(player, heldItem(player, axe.id)));
}

// The default skips members axes on free worlds, as every chop does (Forestry's roots, Wintertodt and the Ent
// trunk call it without a filter).
function findBestUsableAxe(player, eligible = choppingAxeEligible) {
  const equippedWeaponId = getEquippedWeaponId(player);
  const inventory = player.getInventory();

  for (const axe of AXES_BEST_FIRST) {
    if ((equippedWeaponId === axe.id || inventory.contains(axe.id)) && canUseAxe(player, axe) && eligible(axe) && questUsable(player, heldItem(player, axe.id))) {
      // An equally strong felling axe may supply its bonus even beside the ordinary axe.
      // Keep Infernal and no-ration priority; never promote a lower or unusable profile.
      if (!axe.felling && !axe.requiredFiremaking) {
        const felling = AXES_BEST_FIRST.find((candidate) => candidate.felling &&
          candidate.tier === axe.tier && candidate.requiredLevel === axe.requiredLevel &&
          (equippedWeaponId === candidate.id || inventory.contains(candidate.id)) && canUseAxe(player, candidate) && eligible(candidate) && questUsable(player, heldItem(player, candidate.id)));
        if (felling && availableFellingRations(player) > 0) return felling;
      }
      return axe;
    }
  }

  // Content may stand in for the axe ("woodcutting:tool", a league relic's bare hands).
  const request = { player, axes: AXES_BEST_FIRST, axe: null };
  pluginApi?.emitCustomEvent("woodcutting:tool", request);
  return request.axe;
}

// Bots only ever get the standard bronze-to-dragon axes.
function findBestUsableAxeByLevel(level, eligible = () => true) {
  for (const axe of AXES_BEST_FIRST) {
    if (axe.standard && level >= axe.requiredLevel && eligible(axe)) {
      return axe;
    }
  }
  return null;
}

function isWoodcuttingActive(player) {
  return !!(activeSessionsRef && player && activeSessionsRef.has(player));
}

function cutChanceRange(tree, axe) {
  const chart = tree.cutChance ?? CUT_CHANCE.normal;
  const crystal = axe.id === ItemIds.CRYSTAL_AXE || axe.id === ItemIds.CRYSTAL_FELLING_AXE;
  const range = (crystal && tree.crystalCutChance) || chart[axe.tier];
  if (range) {
    return range;
  }
  const [baseLow, baseHigh] = chart[0];
  const [normalLow, normalHigh] = CUT_CHANCE.normal[axe.tier];
  const [normalBaseLow, normalBaseHigh] = CUT_CHANCE.normal[0];
  return [Math.round((baseLow * normalLow) / normalBaseLow), Math.round((baseHigh * normalHigh) / normalBaseHigh)];
}

function calculateCutChance(level, tree, axe) {
  const [low, high] = cutChanceRange(tree, axe);
  const successes = tree.roundedCutChance
    ? Math.round((low * (99 - level) + high * (level - 1)) / 98)
    : 1 + Math.floor((low * (99 - level)) / 98) + Math.floor((high * (level - 1)) / 98);
  return Math.min(1, Math.max(0, successes / 256));
}

/** Most players a tree's group bonus counts (Wiki: Forestry, "up to a maximum of +10 with ten players"). */
const GROUP_BONUS_MAX = 10;

/**
 * Wiki (Forestry; Temporary skill boost): "Each player will receive a +1 boost to Woodcutting for each player at the
 * tree, up to a maximum of +10" ("Between +1 and +10", "for each person chopping a tree", the chopper included).
 * Not on a normal tree, in the Woodcutting Guild or on a farmed tree. Trees chopped on another plugin's request
 * (farming patches, Trouble Brewing, Lost City's dramen tree) are left out: none is an ordinary world tree.
 */
/** Everyone (the player included) chopping this state's tree, without the cap. */
function choppersAt(player, state, sessions = activeSessionsRef) {
  if (!state) return 0;
  let chopping = 0;
  for (const [other, session] of sessions ?? []) {
    if (session.requested || session.objectId !== state.objectId || session.privateArea !== state.privateArea) continue;
    if (!session.location?.equals?.(state.location)) continue;
    if (other.isRegistered?.() === false) continue;
    // A level-up dialogue or a busy modal holds the session without chopping: not a chopper meanwhile.
    if ((session.levelUpPaused || other.inBusyModal?.() === true) && other !== player) continue;
    chopping++;
  }
  return chopping;
}

function groupBonus(player, state, sessions = activeSessionsRef) {
  if (!state || state.requested || state.tree?.groupBonus === false || state.tree?.name === "normal tree" || Guild.isInGuild(player)) return 0;
  return Math.min(GROUP_BONUS_MAX, choppersAt(player, state, sessions));
}

/**
 * "woodcutting:group-bonus" ({ player, players }): the players at the tree the player is chopping, for the
 * buff bar's Group Woodcutting Bonus; 0 when they aren't chopping a tree that gives one.
 */
function answerGroupBonus(request) {
  request.players = groupBonus(request.player, activeSessionsRef?.get?.(request.player) ?? null);
}

function rollLog(player, tree, axe, state = null) {
  const level = getWoodcuttingLevel(player) + Guild.invisibleBoost(player) + groupBonus(player, state)
    + rollBoost(pluginApi, player, Skill.WOODCUTTING);
  return Math.random() < calculateCutChance(level, tree, axe);
}

/** The tree's XP per log, with the diary reward a tier-complete player earns at that tree's site. */
function treeBaseXp(player, tree, location) {
  const reward = tree.diaryXp;
  if (!reward) return tree.xpReward;
  const { region } = reward;
  const inRegion =
    location.getZ() === region.z &&
    location.getX() >= region.minX && location.getX() <= region.maxX &&
    location.getY() >= region.minY && location.getY() <= region.maxY;
  if (!inRegion) return tree.xpReward;
  const request = { player, diary: reward.diary, tier: reward.tier, complete: false };
  pluginApi.emitCustomEvent("diary:is-complete", request);
  return request.complete === true ? (tree.xpReward * (100 + reward.percent)) / 100 : tree.xpReward;
}

// OSRS Wiki: hat 0.4%, top 0.8%, legs 0.6%, boots 0.2%, plus 0.5% for all four; forestry pieces count.
// The clothes pouch lets the kit's stored outfit count, and worn and stored pieces may mix.
function lumberjackSlots(player) {
  const slots = new Set(LUMBERJACK_OUTFIT.filter((piece) => isWearing(player, piece.slot, piece.itemIds)).map((piece) => piece.slot));
  const request = { player, slots };
  pluginApi?.emitCustomEvent("forestry-kit:stored-outfit", request);
  for (const slot of request.slots ?? []) slots.add(slot);
  return slots;
}

function lumberjackXpMultiplier(player) {
  const slots = lumberjackSlots(player);
  const bonus = LUMBERJACK_OUTFIT.filter((piece) => slots.has(piece.slot)).reduce((sum, piece) => sum + piece.bonus, 0);
  return 1 + bonus + (slots.size === LUMBERJACK_OUTFIT.length ? LUMBERJACK_SET_BONUS : 0);
}

function addLumberjackSetText(request) {
  const player = request?.player;
  if (player?.getEquipment && lumberjackSlots(player).size === LUMBERJACK_OUTFIT.length) {
    request.setTexts?.push(LUMBERJACK_SET_TEXT);
  }
}

/** A query only: axe selection must not spend the ration before a successful action. */
function availableFellingRations(player) {
  if (!pluginApi.core.WorldDefinition.isMembersWorld()) return 0;
  const request = { player, itemId: ItemIds.FORESTERS_RATION, amount: player.getInventory().getAmount(ItemIds.FORESTERS_RATION) };
  pluginApi.emitCustomEvent("storage:amount", request);
  return request.amount;
}

/** Forester's rations enable the felling-axe bonus only on a successful chop (OSRS Forestry: Part Two).
 * Reuse the carried-container contract already used for bait, coal and planks.
 */
function useFellingRation(player, axe) {
  if (!axe.felling || !pluginApi.core.WorldDefinition.isMembersWorld()) return false;
  const ration = ItemIds.FORESTERS_RATION;
  const inventory = player.getInventory();
  const carried = inventory.contains(ration);
  if (!carried && availableFellingRations(player) < 1) return false;
  const consumption = { player, consume: true };
  pluginApi.emitCustomEvent("woodcutting:ration-consumption", consumption);
  if (consumption.consume === false) {
    sendSpam(player, "You save a Forester's ration.");
    return true;
  }
  if (carried) {
    inventory.deleteNumber(ration, 1);
    return true;
  }
  const request = { player, itemId: ration, amount: 1, taken: 0 };
  pluginApi.emitCustomEvent("storage:take", request);
  return request.taken === 1;
}

/** One-handed axes and felling axes can use a ration for energy on a successful chop.
 * Jagex Forestry Part One specifies 30% and 20 run-energy points; Wiki: Forester's ration
 * specifies the below-90% threshold. Wiki (Forester's ration): "Both regular axes and felling axes can trigger this
 * effect"; a felling axe's chop has already eaten its ration (`fellingRationUsed`), so that ration restores the energy
 * with "The Forester's ration restores some of your energy." and no second one is spent.
 */
function rollForesterRationEnergy(player, axe, fellingRationUsed = false) {
  if (!axe || !AXES.includes(axe) || !pluginApi.core.WorldDefinition.isMembersWorld()) return false;
  if (axe.felling) {
    if (!fellingRationUsed || player.getRunEnergyUnits() >= 9000 || Math.random() >= 0.3) return false;
    player.addRunEnergyUnits(2000);
    player.getPacketSender().sendRunEnergy();
    player.sendMessage("The Forester's ration restores some of your energy.");
    return true;
  }
  if (pluginApi.core.ItemDefinition.forId(axe.id).isDoubleHanded()) return false;
  if (!player.getInventory().contains(axe.id) && getEquippedWeaponId(player) !== axe.id) return false;
  if (player.getRunEnergyUnits() >= 9000 || availableFellingRations(player) < 1) return false;
  if (Math.random() >= 0.3) return false;
  const ration = ItemIds.FORESTERS_RATION;
  if (player.getInventory().contains(ration)) player.getInventory().deleteNumber(ration, 1);
  else {
    const request = { player, itemId: ration, amount: 1, taken: 0 };
    pluginApi.emitCustomEvent("storage:take", request);
    if (request.taken !== 1) return false;
  }
  player.addRunEnergyUnits(2000);
  player.getPacketSender().sendRunEnergy();
  // Wiki (Forester's ration): "a game message in the chatbox will state" this, with a regular axe.
  player.sendMessage("You consume a Forester's ration and feel energised.");
  return true;
}

/** Same cut chance and cadence: a ration changes XP and delivery, not whether the chop succeeds. */
function fellingChop(player, axe) {
  const rationUsed = useFellingRation(player, axe);
  return { bonus: rationUsed, skipLog: rationUsed && Math.random() < 0.2 };
}

function logMessage(tree) {
  if (tree.logMessage) {
    return tree.logMessage;
  }
  const name = pluginApi.core.ItemDefinition.forId(tree.logId).getName().toLowerCase();
  return `You get some ${name}.`;
}

function sendSpam(player, text) {
  player.getPacketSender().sendTypedMessage(pluginApi.core.ChatType.SPAM, text);
}

/**
 * Tree leaves (Wiki: Oak/Willow/Maple/Yew/Magic leaves and the trees' drop tables): one leaf, 1/4 a
 * log, only while a Forestry kit or forestry basket is carried or worn; it goes into the kit.
 * rsprox recording 293 (rev 229, a normal world): 202 lines on 919 willow logs, each sent straight
 * after its log's line; none on a roll that gave no log. Recordings 1098/1104/1108 (Leagues) have
 * the same line for oak, willow, maple, yew and magic. Ours: an infernal axe's burnt log still rolls,
 * as its log line is still sent.
 */
const TREE_LEAVES_CHANCE = 4;

function rollTreeLeaves(player, tree) {
  if (!tree.leavesId || Math.floor(Math.random() * TREE_LEAVES_CHANCE) !== 0) return;
  // No skill on the request: the kit takes it, as Forestry's bark; Leagues resource changes are for logs.
  const request = { player, itemId: tree.leavesId, amount: 1, stored: 0 };
  pluginApi.emitCustomEvent("storage:gather", request);
  if (request.stored < 1) return;
  // Wiki (Secateurs attachment): a successful leaf roll consumes one carried attachment and adds a second leaf.
  if (SecateursAttachment.extraLeaf(player)) {
    const extra = { player, itemId: tree.leavesId, amount: 1, stored: 0 };
    pluginApi.emitCustomEvent("storage:gather", extra);
  }
  const name = pluginApi.core.ItemDefinition.forId(tree.leavesId).getName().toLowerCase();
  sendSpam(player, `Some ${name} fall to the ground and you place them into your Forestry kit.`);
}

/** Live names what didn't fit, with the full-inventory sound (rsprox recordings 293, 1302, 1850). */
function sendInventoryFull(player, tree) {
  const name = tree.yieldName ?? pluginApi.core.ItemDefinition.forId(tree.logId).getName().toLowerCase();
  player.getPacketSender().sendSoundEffect(INVENTORY_FULL_SOUND, 1, 0, 1);
  player.sendMessage(`Your inventory is too full to hold any more ${name}.`);
}

function countLog(player) {
  const chopped = (player.getAttribute(LOGS_CHOPPED_ATTRIBUTE) ?? 0) + 1;
  player.setAttribute(LOGS_CHOPPED_ATTRIBUTE, chopped);
  player.getPacketSender().sendConfig(pluginApi.core.CacheDefinitions.getVarpId(LOGS_CHOPPED_VARP), chopped);
}

/** The counter for whoever shows it ("woodcutting:logs-chopped", the league summary's logs row). */
function answerLogsChopped(query) {
  query.count = query.player?.getAttribute(LOGS_CHOPPED_ATTRIBUTE) ?? 0;
}

function sendLogsChopped({ player }) {
  const chopped = player.getAttribute(LOGS_CHOPPED_ATTRIBUTE);
  if (chopped > 0) {
    player.getPacketSender().sendConfig(pluginApi.core.CacheDefinitions.getVarpId(LOGS_CHOPPED_VARP), chopped);
  }
}

/** The stump's countdown goes to everyone who can see it, not only the chopper (recording 293). */
function sendRespawnTimer(player, stump, ticks) {
  const location = stump.getLocation();
  const coordinate = (location.getZ() << 28) | (location.getX() << 14) | location.getY();
  for (const viewer of [player, ...player.getLocalPlayers()]) {
    viewer
      .getPacketSender()
      .sendClientScript(RESPAWN_TIMER_SCRIPT, coordinate, stump.getId(), stump.getType(), RESPAWN_TIMER_ID, ticks, RESPAWN_TIMER_COLOUR, 0);
  }
}

function treeTimerKey(objectId, location) {
  return `${objectId}:${location.getX()},${location.getY()},${location.getZ()}`;
}

function tickTreeDespawnTimer(state, currentTick) {
  if (!state.tree.despawnTicks) {
    return;
  }
  const key = treeTimerKey(state.objectId, state.location);
  let timer = treeDespawnTimers.get(key);
  if (!timer) {
    timer = { remaining: state.tree.despawnTicks, max: state.tree.despawnTicks, lastChopTick: -1 };
    treeDespawnTimers.set(key, timer);
  }
  // Several players on one tree still only drain it once per tick.
  if (timer.lastChopTick !== currentTick) {
    timer.lastChopTick = currentTick;
    timer.remaining = Math.max(0, timer.remaining - 1);
  }
}

function regenerateTreeDespawnTimers(currentTick) {
  for (const [key, timer] of treeDespawnTimers) {
    if (timer.lastChopTick === currentTick) {
      continue;
    }
    timer.remaining++;
    if (timer.remaining >= timer.max) {
      treeDespawnTimers.delete(key);
    }
  }
}

function shouldDepleteTree(state) {
  const tree = state.tree;
  if (tree.depletes === false) {
    return false;
  }
  if (!tree.multi) {
    return true;
  }
  if (tree.despawnTicks) {
    const timer = treeDespawnTimers.get(treeTimerKey(state.objectId, state.location));
    return !!timer && timer.remaining <= 0;
  }
  if (tree.depleteChance) {
    return randomIntInclusive(1, tree.depleteChance) === 1;
  }
  const roll = randomIntInclusive(0, MULTI_TREE_DEPLETION_ROLL_MAX);
  return roll < MULTI_TREE_DEPLETION_THRESHOLD;
}

function rollWeighted(table) {
  const total = table.reduce((sum, entry) => sum + entry.weight, 0);
  let roll = randomIntInclusive(1, total);
  for (const entry of table) {
    roll -= entry.weight;
    if (roll <= 0) {
      return entry;
    }
  }
  return table[table.length - 1];
}

function isWearing(player, slot, itemIds) {
  const item = player.getEquipment().getItems()[slot];
  return !!item && itemIds.includes(item.getId());
}

// OSRS: 100 slots (seed 65, ring 32, one per egg colour); a strung rabbit foot drops 5 seed slots.
function rollBirdNestId(player) {
  // Wiki (Twitcher's gloves): 20% chance of the chosen type, stacking with the rabbit foot.
  const chosen = TwitchersGloves.birdNestChoice(player);
  if (chosen && Math.random() < TwitchersGloves.CHANCE) {
    if (chosen === "seed") return BIRD_NESTS.SEED_NEST;
    if (chosen === "ring") return BIRD_NESTS.RING_NEST;
    return [BIRD_NESTS.RED_EGG_NEST, BIRD_NESTS.GREEN_EGG_NEST, BIRD_NESTS.BLUE_EGG_NEST][Math.floor(Math.random() * 3)];
  }
  const seedWeight = isWearing(player, Equipment.AMULET_SLOT, [ItemIds.STRUNG_RABBIT_FOOT]) ? 60 : 65;
  return rollWeighted([
    { id: BIRD_NESTS.SEED_NEST, weight: seedWeight },
    { id: BIRD_NESTS.RING_NEST, weight: 32 },
    { id: BIRD_NESTS.RED_EGG_NEST, weight: 1 },
    { id: BIRD_NESTS.GREEN_EGG_NEST, weight: 1 },
    { id: BIRD_NESTS.BLUE_EGG_NEST, weight: 1 },
  ]).id;
}

/** Wiki: a worn Woodcutting cape (or max cape) makes nests 10% likelier; a worn kit with the cape pouch does too. */
function wearsWoodcuttingCape(player) {
  const request = { player, skill: "WOODCUTTING", result: false };
  pluginApi?.emitCustomEvent("skillcape:has-perk", request);
  if (request.result === true) return true;
  const stored = { player, result: false };
  pluginApi?.emitCustomEvent("forestry-kit:stored-cape", stored);
  return stored.result === true;
}

/**
 * Returns true when a nest fell to the ground: under the player at the usual chance, unless the tree has its
 * own `chance` and `position`.
 */
function maybeDropBirdNest(player, { chance: baseChance = 1 / BIRD_NEST_DROP_CHANCE, position = null } = {}) {
  if (!player) {
    return false;
  }
  // Wiki (Bird nest): "Free players won't see them while woodcutting." Members only, as the felling rations are.
  // (A fixture with no core has no world to ask, as choppingAxeEligible allows.)
  const worlds = pluginApi?.core?.WorldDefinition;
  if (worlds && !worlds.isMembersWorld()) return false;
  // Content may make nests commoner ("woodcutting:nest-chance", a league fragment): `multiplier` times.
  const boost = { player, multiplier: 1 };
  pluginApi?.emitCustomEvent("woodcutting:nest-chance", boost);
  const multiplier = Number(boost.multiplier) > 1 ? Number(boost.multiplier) : 1;
  const chance = baseChance * (wearsWoodcuttingCape(player) ? WOODCUTTING_CAPE_NEST_MULTIPLIER : 1) * multiplier;
  if (Math.random() >= chance) {
    return false;
  }

  const nestId = rollBirdNestId(player);
  // Content may take the nest before it falls ("woodcutting:nest-drop", a league fragment's banked nests);
  // the log still comes then, as on Leagues worlds.
  const drop = { player, itemId: nestId, handled: false };
  pluginApi?.emitCustomEvent("woodcutting:nest-drop", drop);
  if (drop.handled) return false;
  ItemOnGroundManager.registerLocation(player, new Item(nestId, 1), position ?? player.getLocation().clone(), undefined,
    { despawnDelay: ClueNests.NEST_DESPAWN_TICKS });
  player.getPacketSender().sendSoundEffect(NEST_FALL_SOUND, 1, 0, 1);
  player.sendMessage("<col=ff0000>A bird's nest falls out of the tree.</col>");
  return true;
}

/** "woodcutting:roll-nest" { player, chance, position }: a nest from a tree cut outside this plugin (undead trees). */
function rollRequestedNest({ player, chance, position }) {
  maybeDropBirdNest(player, { chance, position });
}

function rollNestSeed(nestId) {
  return rollWeighted(nestId === BIRD_NESTS.WYSON_SEED_NEST ? WYSON_NEST_SEEDS : NEST_SEEDS);
}

function rollNestRing() {
  return rollWeighted(NEST_RINGS);
}

// Live: the seed line is spam; rings and eggs arrive without a line (rsprox captures 549, 1098, 1107).
function searchBirdNest(player, nestId) {
  if (!SEARCHABLE_NEST_IDS.has(nestId)) {
    return false;
  }

  const inventory = player.getInventory();
  const freeSlots = inventory.getFreeSlots();
  const seed = freeSlots > 0 && SEED_NEST_IDS.has(nestId) ? rollNestSeed(nestId) : null;
  const amount = seed?.amount ?? 1;
  if (freeSlots <= 0 || (seed && inventory.getAddableAmount(new Item(seed.id, amount)) < amount)) {
    player.getDialogueManager().startDialogues(
      new pluginApi.core.DialogueChainBuilder().add(new pluginApi.core.StatementDialogue(0, NEST_FULL_MESSAGE))
    );
    return true;
  }

  inventory.deleteNumber(nestId, 1);
  inventory.adds(BIRD_NESTS.EMPTY_NEST, 1);

  if (seed) {
    inventory.adds(seed.id, amount);
    // "woodcutting:nest-search" { player, itemId }: the seed taken from the nest, for a league's
    // "Obtain a High level tree seed from a birds nest".
    pluginApi.emitCustomEvent("woodcutting:nest-search", { player, itemId: seed.id });
    sendSpam(player, `You take ${seed.text} out of the bird's nest.`);
    return true;
  }

  if (nestId === BIRD_NESTS.RING_NEST) {
    player.getInventory().adds(rollNestRing().id, 1);
    return true;
  }

  const eggId =
    nestId === BIRD_NESTS.RED_EGG_NEST
      ? ItemIds.BIRDS_EGG
      : nestId === BIRD_NESTS.GREEN_EGG_NEST
        ? ItemIds.BIRDS_EGG_3
        : ItemIds.BIRDS_EGG_2;
  player.getInventory().adds(eggId, 1);
  return true;
}

/** The busy varbit while a sure cut is on its way (`surelyCuts`), sent only when it changes. */
function sendBusy(player, state, busy) {
  if ((state.busy ?? false) === busy) return;
  state.busy = busy;
  player.getPacketSender().sendVarbit(BUSY_VARBIT, busy ? 1 : 0);
}

function stopWoodcutting(activeSessions, player, resetAnimation = true) {
  if (!activeSessions.has(player)) {
    return;
  }
  sendBusy(player, activeSessions.get(player), false);
  activeSessions.delete(player);
  if (resetAnimation) {
    player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
  }
}

function sameMapObject(a, b) {
  return a.getId() === b.getId() && a.getType() === b.getType() && a.getFace() === b.getFace()
    && !a.getPrivateArea() && a.getLocation().equals(b.getLocation());
}

/** The respawns of felled trees that the shared map itself has. */
const mapTreeRespawns = new Set();

class TreeRespawnTask extends Task {
  constructor(delayTicks, originalTreeObject, stumpObject) {
    super(Math.max(1, delayTicks));
    this.originalTreeObject = originalTreeObject;
    this.stumpObject = stumpObject;
    if (originalTreeObject.isBaseMap?.() && !originalTreeObject.getPrivateArea()) mapTreeRespawns.add(this);
  }

  stop() {
    mapTreeRespawns.delete(this);
    super.stop();
  }

  /**
   * A region loaded again from another map (an event's, or the native one after it) may have a different tree on this
   * tile, or none: the stump goes and that map stands as it is.
   */
  forget() {
    const removed = pluginApi.core.World.getRemovedObjects(), location = this.stumpObject.getLocation();
    for (let at = removed.length - 1; at >= 0; at--) if (sameMapObject(removed[at], this.originalTreeObject)) removed.splice(at, 1);
    ObjectManager.deregister(this.stumpObject, true);
    const tile = MapObjects.getHash(location.getX(), location.getY(), location.getZ());
    const current = MapObjects.mapObjects.get(tile)?.find((object) => object.isMapOriginal() && object.getType() === this.stumpObject.getType());
    // Put back over the stump, as a respawn is: the stump's removal cleared the tile's clipping and its picture.
    if (current) ObjectManager.register(current, true);
    this.stop();
  }

  execute() {
    // A private template may have ended while this tree was depleted. Its delayed
    // respawn must not put an object back into the world after area destruction.
    if (this.originalTreeObject.getPrivateArea()?.isDestroyed()) {
      this.stop();
      return;
    }
    const existingStump = MapObjects.get(
      this.stumpObject.getId(),
      this.stumpObject.getLocation(),
      this.stumpObject.getPrivateArea()
    );
    if (existingStump) {
      ObjectManager.deregister(existingStump, true);
    }

    // Always re-register the original tree so clients receive an explicit spawn
    // update, even if cache-backed map objects can still resolve this id/location.
    ObjectManager.register(this.originalTreeObject, true);

    this.stop();
  }
}

function forgetReplacedTrees({ regionId }) {
  const { RegionManager } = pluginApi.core;
  for (const task of [...mapTreeRespawns]) {
    const tree = task.originalTreeObject, at = tree.getLocation();
    if (RegionManager.regionIdForTile(at.getX(), at.getY()) !== regionId) continue;
    if (!RegionManager.wasRemovedOnLoad(tree.getId(), tree.getType(), tree.getFace(), at.getX(), at.getY(), at.getZ())) task.forget();
  }
}

function firstModelId(def) {
  return def?.models?.[0]?.[0];
}

// Newer trees keep their depleted state at the next loc id: an option-less "...stump", or (redwood,
// some Forestry-era maples) an option-less loc with the tree's own name and a different model.
function nextIdStump(treeId, treeDef, allowSameName) {
  const next = pluginApi.core.CacheDefinitions.getObject(treeId + 1);
  if (!next || (next.actions || []).some(Boolean)) {
    return null;
  }
  const isStump = /stump/i.test(next.name || "");
  const isDepletedVariant =
    allowSameName && next.name === treeDef.name && firstModelId(next) !== firstModelId(treeDef);
  return isStump || isDepletedVariant ? treeId + 1 : null;
}

function resolveStumpId(treeId, tree) {
  if (stumpIdByTreeId.has(treeId)) {
    return stumpIdByTreeId.get(treeId);
  }
  const treeDef = pluginApi.core.CacheDefinitions.getObject(treeId);
  const stumpId =
    NORMAL_TREE_STUMP_BY_MODEL.get(firstModelId(treeDef)) ??
    (treeDef && nextIdStump(treeId, treeDef, false)) ??
    (treeDef && nextIdStump(treeId, treeDef, true)) ??
    tree.stumpId ??
    DEFAULT_TREE_STUMP_ID;
  stumpIdByTreeId.set(treeId, stumpId);
  return stumpId;
}

function rollRespawnTicks(tree) {
  return tree.respawnTicksMax
    ? randomIntInclusive(tree.respawnTicks, tree.respawnTicksMax)
    : tree.respawnTicks;
}

/**
 * Fells the tree unless content keeps it standing ("woodcutting:deplete-tree", a league relic's endless trees); true when it fell.
 * Content that fells the tree its own way (a farming patch turning to its stump) sets `handled` and `felled`: the chop
 * still ends with the tree-down sound, as live does for a farmed tree (rsprox local 1000118 tick 600, a willow patch).
 */
function depleteTree(player, treeObject, tree) {
  const respawnTicks = rollRespawnTicks(tree);
  // `respawnTicks` is a wild tree's wait, which content may change; `patchTicks` is a farming patch's, which stays the main game's.
  const event = { player, object: treeObject, tree, respawnTicks, patchTicks: respawnTicks, handled: false, felled: false };
  pluginApi.emitCustomEvent("woodcutting:deplete-tree", event);
  if (event.handled) return event.felled === true;
  // Content may shorten the wait ("woodcutting:deplete-tree" `respawnTicks`): the stump's timer and its return follow.
  const wait = Number.isFinite(event.respawnTicks) ? Math.max(1, event.respawnTicks) : respawnTicks;
  const stump = new GameObject(
    resolveStumpId(treeObject.getId(), tree),
    treeObject.getLocation().clone(),
    treeObject.getType(),
    treeObject.getFace(),
    treeObject.getPrivateArea()
  );
  ObjectManager.deregister(treeObject, true);
  ObjectManager.register(stump, true);
  if (tree.respawnTimer !== false) sendRespawnTimer(player, stump, wait);
  TaskManager.submit(new TreeRespawnTask(wait, treeObject, stump));
  return true;
}

/** Whether this world lets the item through: a free one leaves members' axes and logs alone. */
function usableHere(itemId) {
  // Before register (a fixture calling the helpers directly) there is no world to ask: everything counts.
  if (!pluginApi) return true;
  const { WorldDefinition, CacheDefinitions } = pluginApi.core;
  return WorldDefinition.isMembersWorld() || !(itemId >= 0) || CacheDefinitions.getItem(itemId)?.isMembers !== true;
}

const choppingAxeEligible = (axe) => usableHere(axe.id);

/** The current tree, including an unchanged loc lazily copied into a template scene. */
function treeAt(id, location, privateArea, type, face) {
  if (privateArea?.isDestroyed()) return null;
  const matches = (object) => object && object.getId() === id
    && object.getPrivateArea() === privateArea && object.getLocation().equals(location)
    && object.getType() === type && object.getFace() === face;
  const current = MapObjects.get(id, location, privateArea)
    ?? ObjectManager.objectsAt(location).find(matches);
  if (current) return matches(current) ? current : null;
  if (!privateArea?.usesTemplateMap()) return null;
  const tree = privateArea.resolveObject(id, location);
  if (!matches(tree)) return null;
  // The template index still describes the original map after depletion. A stump,
  // replacement, or remembered removal in that shape slot hides the lazy original.
  const sameSlot = (object) => object.getPrivateArea() === privateArea
    && object.getType() === tree.getType() && object.getLocation().equals(location);
  if (privateArea.getObjects().some(sameSlot)
    || ObjectManager.objectsAt(location).some(sameSlot)
    || pluginApi.core.World.getRemovedObjects().some(sameSlot)) return null;
  return tree;
}

function startWoodcutting(player, treeObject, tree, activeSessions) {
  // Two magic trees stand on free land, by the Mage Training Arena; the Wiki calls them members' too. The words are ours.
  if (!usableHere(tree.logId)) {
    player.sendMessage("You need to be on a members' world to chop down this tree.");
    return false;
  }
  const request = { player, object: treeObject, allow: true };
  pluginApi.emitCustomEvent("woodcutting:validate-tree", request);
  if (!request.allow) return false;
  const axe = findBestUsableAxe(player, choppingAxeEligible);
  if (!axe) {
    player.sendMessage(namedLine(NO_AXE_MESSAGE, tree));
    return false;
  }

  const woodcuttingLevel = getWoodcuttingLevel(player);
  if (woodcuttingLevel < tree.requiredLevel) {
    player.sendMessage(levelMessage(tree));
    return false;
  }

  if (tree.logId >= 0 && inventoryBlocks(player, tree)) {
    sendInventoryFull(player, tree);
    return false;
  }

  const location = treeObject.getLocation().clone();
  const existingTree = treeAt(
    treeObject.getId(),
    location,
    treeObject.getPrivateArea(),
    treeObject.getType(),
    treeObject.getFace()
  );
  if (!existingTree) {
    player.sendMessage("You can't reach that tree right now.");
    return false;
  }

  // A second click while a sure cut is on its way doesn't start it over.
  const current = tree.surelyCuts ? activeSessions.get(player) : null;
  if (current?.objectId === treeObject.getId() && current.location.equals(location)
    && current.privateArea === treeObject.getPrivateArea()) return true;

  player.getSkillManager()?.stopSkillable?.();
  stopWoodcutting(activeSessions, player, false);
  // reset() clears the face the object click set, so face the tree again - forced,
  // because the field can already hold it while the client was turned by walking.
  player.getCombat()?.reset?.();
  if (typeof player.forcePositionToFace === "function") {
    player.forcePositionToFace(treeObject.getLocation());
  } else {
    player.setPositionToFace(treeObject.getLocation());
  }

  activeSessions.set(player, {
    tree,
    axe,
    objectId: treeObject.getId(),
    location,
    privateArea: treeObject.getPrivateArea(),
    objectType: treeObject.getType(),
    objectFace: treeObject.getFace(),
    nextActionTick: firstRollTick(player, tree),
    nextAnimationTick: woodcuttingTick + (tree.firstRollTicks ?? FIRST_ROLL_DELAY_TICKS),
  });

  if (tree.swingLine !== false) sendSpam(player, namedLine(SWING_MESSAGE, tree));
  player.performAnimation(new Animation(axe.animationId));
  // A timer running out on this tick rolls with the swing (the chop task has already run this tick).
  if (activeSessions.get(player).nextActionTick <= woodcuttingTick) processWoodcuttingTick(activeSessions, woodcuttingTick, player);
  return true;
}

/**
 * The tick of a new session's first roll. The skilling timer the last roll left is kept while it runs, on this tree
 * or another: the roll comes when it runs out, on the click's own tick or the next if that is when (rsprox 1540
 * t116-122: an oak clicked every tick still logs every 4; 1540 t118, 4072 t107, 105423 t862: a re-click on the tick
 * it runs out logs with the swing). Once it has run out the first roll is `firstRollTicks` (2) after the swing. A
 * felled tree leaves no timer (clearSkillingTimer): in 363 main-game captures the next tree rolled 2 after its swing.
 */
function firstRollTick(player, tree) {
  const ready = tree.surelyCuts ? undefined : SkillingTimer.readyAt(player, woodcuttingTick);
  if (ready !== undefined && ready >= woodcuttingTick) return ready;
  return woodcuttingTick + scaledTicks(pluginApi, "Woodcutting", tree.firstRollTicks ?? FIRST_ROLL_DELAY_TICKS);
}

/** `only`: a single player's session, rolled outside the task on the tick its timer runs out (startWoodcutting). */
function processWoodcuttingTick(activeSessions, currentTick, only = null) {
  for (const [player, state] of only ? [[only, activeSessions.get(only)]] : activeSessions) {
    if (!player || !player.isRegistered() || player.getHitpoints() <= 0) {
      if (player?.isRegistered()) sendBusy(player, state, false);
      activeSessions.delete(player);
      continue;
    }

    if (player.getForceMovement() != null) {
      continue;
    }

    // The global task runs before player turns; the last step may have drained the route.
    const movement = player.getMovementQueue();
    if (movement?.size?.() > 0 || movement?.isMovings?.()) {
      stopWoodcutting(activeSessions, player);
      continue;
    }
    const pause = modalPause(state, player);
    if (pause === "paused") continue;

    const activeTree = treeAt(
      state.objectId,
      state.location,
      state.privateArea,
      state.objectType,
      state.objectFace
    );
    if (!activeTree) {
      stopWoodcutting(activeSessions, player);
      continue;
    }
    const request = { player, object: activeTree, allow: true };
    pluginApi.emitCustomEvent("woodcutting:validate-tree", request);
    if (!request.allow) {
      stopWoodcutting(activeSessions, player);
      continue;
    }

    if (
      !activeTree.isWithinInteractionDistance(player.getLocation())
    ) {
      stopWoodcutting(activeSessions, player);
      continue;
    }

    const axe = findBestUsableAxe(player, choppingAxeEligible);
    if (!axe) {
      player.sendMessage(namedLine(NO_AXE_MESSAGE, state.tree));
      stopWoodcutting(activeSessions, player);
      continue;
    }

    const woodcuttingLevel = getWoodcuttingLevel(player);
    if (woodcuttingLevel < axe.requiredLevel) {
      player.sendMessage(namedLine(NO_AXE_MESSAGE, state.tree));
      stopWoodcutting(activeSessions, player);
      continue;
    }

    // A tree whose level is checked only when chopping starts (the infected roots) carries on below it.
    if (state.tree.levelAtStart !== true && woodcuttingLevel < state.tree.requiredLevel) {
      player.sendMessage(levelMessage(state.tree));
      stopWoodcutting(activeSessions, player);
      continue;
    }

    state.axe = axe;

    if (state.tree.logId >= 0 && inventoryBlocks(player, state.tree)) {
      // Live keeps the last chop animation running.
      sendInventoryFull(player, state.tree);
      stopWoodcutting(activeSessions, player, false);
      continue;
    }

    if (pause === "restart") {
      // After a busy modal, with the tree still standing, in reach and an axe held: start over as
      // a click on the tree does (startWoodcutting): the swing message and animation, then the
      // first roll (SkillActions.modalPause), on a timer still running if it runs out now.
      state.nextActionTick = firstRollTick(player, state.tree);
      state.nextAnimationTick = currentTick + (state.tree.firstRollTicks ?? FIRST_ROLL_DELAY_TICKS);
      if (state.tree.swingLine !== false) sendSpam(player, namedLine(SWING_MESSAGE, state.tree));
      player.performAnimation(new Animation(state.axe.animationId));
      if (currentTick < state.nextActionTick) continue;
    }

    tickTreeDespawnTimer(state, currentTick);

    if (currentTick >= state.nextAnimationTick) {
      player.performAnimation(new Animation(state.axe.animationId));
      state.nextAnimationTick = currentTick + (state.tree.actionTicks ?? CHOP_ANIMATION_INTERVAL_TICKS);
    }

    if (currentTick < state.nextActionTick) {
      if (state.tree.surelyCuts) sendBusy(player, state, true);
      continue;
    }
    // Content may chop faster ("skills:action-interval", a league relic's 2-tick pace).
    state.nextActionTick = currentTick + actionInterval(pluginApi, player, Skill.WOODCUTTING, "chop", state.tree.actionTicks ?? WOODCUTTING_ACTION_INTERVAL_TICKS);
    SkillingTimer.roll(player, state.nextActionTick, currentTick);
    // Content may turn a miss into a hit ("woodcutting:attempt", a league relic's second chance).
    const attempt = { player, object: activeTree, logId: state.tree.logId, success: state.tree.surelyCuts === true || rollLog(player, state.tree, state.axe, state) };
    pluginApi.emitCustomEvent("woodcutting:attempt", attempt);
    if (!attempt.success) {
      continue;
    }

    // A nest falls instead of that roll's log: no log, line or XP (rsprox capture 293, five nests).
    // Trees without bird nests (birdNests: false) still roll clue nests below. So does a Varlamore
    // tree's ent seed, which also takes the log's place (rsprox 1108 tick 12064).
    if (state.tree.logId >= 0 && !(state.tree.birdNests !== false && maybeDropBirdNest(player))
      && !EntSeeds.maybeGiveEntSeed(player, state.tree, state.location)) {
      // A sure cut never skips its log, though a felling axe still uses its ration.
      // Roots that opt out (`felling: false`) spend no rations and lose no yield to a felling axe.
      const felling = state.tree.felling === false ? { bonus: false, skipLog: false } : fellingChop(player, state.axe);
      if (state.tree.surelyCuts) felling.skipLog = false;
      rollForesterRationEnergy(player, state.axe, felling.bonus);
      // A row may roll what each chop gives: `main` yields have the log's line and count as one, and a
      // yield's own `xp` replaces the row's when it has one.
      const rolled = state.tree.rollYield?.(player) ?? null;
      const baseXp = (rolled?.xp ?? treeBaseXp(player, state.tree, state.location)) * lumberjackXpMultiplier(player);
      const xp = felling.bonus ? baseXp + baseXp / 10 : baseXp;
      const logId = rolled?.itemId ?? state.tree.logId;
      const isLog = rolled?.main !== false;
      // Content may take the log off the player as it is cut ("woodcutting:hand-over", Miscellania's maples go to
      // Lumberjack Leif): no log and no count, only the line naming who took it. The experience is the player's.
      const handOver = { player, object: activeTree, logId, taker: null };
      if (!felling.skipLog && isLog) pluginApi.emitCustomEvent("woodcutting:hand-over", handOver);
      const regularLog = isLog && !handOver.taker && logId === state.tree.logId && state.tree.countsLogs !== false
        && state.tree.petBase > 0 && logId !== ItemIds.BARK;
      const logAmount = rolled?.amount ?? KandarinHeadgear.logsPerChop(player, logId);
      let pendingLog = null;
      let bonusAmount = 0;
      const after = [];
      let burnt = false;
      if (!felling.skipLog && !handOver.taker) {
        burnt = InfernalAxe.tryBurnLog(player, state.axe.id, logId);
        if (!burnt) {
          ({ pendingLog, bonusAmount } = prepareLog(player, logId, xp, logAmount, state.tree.storage !== false, after));
          if (isLog && state.tree.countsLogs !== false) countLog(player);
        }
      }
      // A burnt log still says it was cut (rsprox captures 1637, 3996); a felling skip gives no log.
      if (!felling.skipLog && isLog && state.tree.logLine !== false) {
        const line = handOver.taker ? logMessage(state.tree).replace(/\.$/, ` and give them to ${handOver.taker}.`) : logMessage(state.tree);
        if (state.tree.logLineGame) player.sendMessage(line);
        else sendSpam(player, line);
      }
      if (!felling.skipLog) rollTreeLeaves(player, state.tree);
      // Only the charged crystal axe doing the chopping spends a charge: one carried beside the axe in use (an infernal
      // axe ranked above it, or a dragon axe below the crystal's 50 Agility) is left alone, as Mining's pickaxe.
      if (state.axe?.id === ItemIds.CRYSTAL_AXE || state.axe?.id === ItemIds.CRYSTAL_FELLING_AXE) {
        CrystalAxe.tryUseCharge(player, Math.random, state.axe.id);
      }
      player
        .getSkillManager()
        .addExperiences(Skill.WOODCUTTING, regularLog
          ? actionExperience(pluginApi, player, "WOODCUTTING", logId, xp) : xp);
      // OSRS gives a winning pet the last backpack slot before the resource.
      // Keep storage/XP before this roll and the ordinary success consumers after delivery.
      const petRoll = { player, skill: Skill.WOODCUTTING, petBase: state.tree.petBase, handled: false };
      pluginApi.emitCustomEvent("pets:skilling-roll", petRoll);
      const freeSlots = player.getInventory().getFreeSlots();
      deliverLog(player, pendingLog);
      // A yield may give a second item beside its main one (an infected root's tear beside a log).
      const extraAmount = rolled?.extraItemId ? rolled.extraAmount ?? 1 : 0;
      if (rolled?.extraItemId) {
        const extra = prepareLog(player, rolled.extraItemId, 0, extraAmount, state.tree.storage !== false);
        deliverLog(player, extra.pendingLog);
      }
      if (!felling.skipLog && !burnt && isLog && !handOver.taker) {
        NatureOfferings.extraLog(player, state.tree.name, logId, Math.max(0, choppersAt(player, state) - 1), freeSlots);
      }
      // Production credit follows what the cut actually produced, kept apart from the attempt above:
      // a rolled yield that made nothing (or whose log burnt) reports no item and no amount, and a
      // second item reports its own. Ordinary trees keep their historic report (a burnt or handed-over
      // log still reports one, never the doubled amount; a felling skip reports none).
      const success = (creditId, creditAmount, itemId = creditId) => pluginApi.emitCustomEvent("woodcutting:success", {
        player,
        skill: Skill.WOODCUTTING,
        petBase: state.tree.petBase,
        petRolled: petRoll.handled,
        logId: creditId,
        // The yield by the name deed tasks match (a league's "Chop a Sulliuscep Cap"); none on a felling skip.
        itemId,
        location: state.location,
        logAmount: creditAmount,
        axeId: state.axe?.id ?? null,
      });
      if (rolled) {
        let credited = false;
        if (!felling.skipLog && !handOver.taker && !burnt && logAmount > 0) {
          success(logId, logAmount + bonusAmount);
          credited = true;
        }
        if (rolled.extraItemId) {
          success(rolled.extraItemId, extraAmount);
          credited = true;
        }
        if (!credited) success(logId, 0, null);
      } else if (felling.skipLog) {
        success(logId, 0, null);
      } else {
        // Resource-count consumers distinguish a felling omission from the successful action.
        success(logId, burnt || handOver.taker ? 1 : logAmount + bonusAmount);
      }
      // A relic's "You bank the Logs ..." after "You get some logs." and woodcutting:success's lines.
      Storage.sendAfter(after);
      ClueNests.rollClueNests(player, state.tree);
      if (regularLog && !felling.skipLog && !burnt && giveBonusItem(pluginApi, player, "WOODCUTTING", logId)) {
        sendSpam(player, "You cut an extra log.");
      }
      state.tree.onSuccess?.(player);
      if (state.tree.singleYield) {
        stopWoodcutting(activeSessions, player);
        continue;
      }
    }

    if (shouldDepleteTree(state)) {
      treeDespawnTimers.delete(treeTimerKey(state.objectId, state.location));
      if (state.tree.interruptMessage) {
        player.performAnimation(new Animation(pluginApi.core.CacheDefinitions.getSeqId(state.tree.interruptAnimation)));
        player.getPacketSender().sendSoundEffect(state.tree.interruptSound, 1, 0, 1);
        sendSpam(player, state.tree.interruptMessage);
        stopWoodcutting(activeSessions, player, false);
        continue;
      }
      // A row whose felled state is the player's own (sulliusceps) leaves the world's object alone.
      if (state.tree.onFelled) state.tree.onFelled(player);
      // A tree content keeps standing is chopped on, its despawn timer starting afresh.
      else if (!depleteTree(player, activeTree, state.tree)) continue;
      Sounds.sendSound(player, Sound.WOODCUTTING_TREE_DOWN);
      stopWoodcutting(activeSessions, player);
      // The felling roll leaves no timer: the next tree starts afresh (firstRollTick).
      clearSkillingTimer(player);
      continue;
    }
  }
}

class WoodcuttingTask extends Task {
  constructor(activeSessions) {
    super(1);
    this.activeSessions = activeSessions;
    this.currentTick = 0;
  }

  execute() {
    this.currentTick++;
    woodcuttingTick = this.currentTick;
    SkillingTimer.step("woodcutting");
    processWoodcuttingTick(this.activeSessions, this.currentTick);
    regenerateTreeDespawnTimers(this.currentTick);
  }
}

let TaskManager;
let ObjectManager;
let ItemOnGroundManager;

function handleChop(event) {
  const tree = TREES_BY_OBJECT_ID.get(event.object?.getId?.()) ?? TREES_BY_NAME.get(event.definition.getName());
  if (!tree || PASSAGE_TREE_IDS.has(event.object?.getId?.())) {
    return;
  }

  startWoodcutting(event.player, event.object, tree, activeSessionsRef);

  // Tree clicks are fully handled by this plugin (including fail messages).
  event.handled = true;
}

function requestedChop(event) {
  // Patch hardwoods share log ids with the wild trees but regrow on farming's own timer.
  let tree = [...FARMED_TREES, ...TREES].find(tree => tree.logId === event.logId);
  if (tree && event.removeOnly) tree = { ...tree, logId: -1, xpReward: 0, multi: false };
  if (tree) event.handled = startWoodcutting(event.player, event.object, tree, activeSessionsRef);
  // Another plugin's tree (a farming patch, Trouble Brewing, the dramen tree) takes no Forestry group bonus.
  const session = event.handled ? activeSessionsRef.get(event.player) : null;
  if (session) session.requested = true;
}

function requestedAxe(event) {
  const candidate = event.itemId == null ? null : AXES.find((axe) => axe.id === event.itemId);
  // Free worlds: a members axe answers no request (canoes, vines), as it chops no tree there.
  event.axe = event.itemId == null
    ? findBestUsableAxe(event.player, choppingAxeEligible)
    : candidate && choppingAxeEligible(candidate) && canUseAxe(event.player, candidate)
      && questUsable(event.player, new Item(candidate.id, 1)) ? candidate : null;
}

function countRequestedLog({ player }) {
  if (player) countLog(player);
}

function pauseWoodcutting(event) {
  pauseForLevelUp(event, activeSessionsRef, (player) => stopWoodcutting(activeSessionsRef, player, false));
}

/** An inventory action or an attack (auto-retaliate too) clears the player interaction and ends the chop. */
function interruptForInteraction({ player }) {
  stopWoodcutting(activeSessionsRef, player, false);
}

/** The long home teleport can't be cast mid-chop, and the chop goes on (HomeTeleportSequence). */
function refuseHomeTeleport(cast) {
  if (activeSessionsRef.has(cast.player)) cast.refused = true;
}

/** An accepted emote replaces chopping while keeping the new emote animation. */
function interruptForEmote({ player }) {
  stopWoodcutting(activeSessionsRef, player, false);
}

function clearSkillingTimer(player) {
  SkillingTimer.clear(player);
}

function endWoodcuttingSession({ player }) {
  stopWoodcutting(activeSessionsRef, player, false);
  clearSkillingTimer(player);
}

function sendSwing(player) {
  sendSpam(player, SWING_MESSAGE);
}

function useCrystalCharge(player, axeId) {
  return CrystalAxe.tryUseCharge(player, Math.random, axeId);
}

/** What Vampyrium's bloodwood trees share with the trees here. */
const BLOODWOOD_HELPERS = {
  findBestUsableAxe,
  usableAxes,
  calculateCutChance,
  lumberjackXpMultiplier,
  useFellingRation,
  rollForesterRationEnergy,
  levelMessage,
  noAxeMessage: NO_AXE_MESSAGE,
  sendSwing,
  useCrystalCharge,
};

module.exports = {
  name: "Woodcutting",
  config: {
    "Woodcutting:tickRateMultiplier": require("./SkillActions").tickRateConfig("chopping attempts and splitting logs"),
  },
  AXES_BEST_FIRST,
  TREES,
  description: "Woodcutting: chopping trees with the Forestry despawn timer, stump respawns, the logs-chopped tracker, bird's nest and ring drops, Varlamore's ent seeds, and Vampyrium's bloodwood trees.",
  register(api) {
    api.onCustomEvent("woodcutting:query-tree", answerContent);
    pluginApi = api;
    api.onCustomEvent("woodcutting:chop", requestedChop);
    api.onCustomEvent("woodcutting:axe", requestedAxe);
    api.onCustomEvent("woodcutting:group-bonus", answerGroupBonus);
    TaskManager = api.getTaskManager();
    ObjectManager = api.getObjectManager();
    ItemOnGroundManager = api.getItemOnGroundManager();
    const activeSessions = new Map();
    activeSessionsRef = activeSessions;

    TaskManager.submit(new WoodcuttingTask(activeSessions));
    api.onRegionLoaded(forgetReplacedTrees);
    Guild.attach(api);
    ClueNests.attach(api);
    InfernalAxe.attach(api);
    CrystalAxe.attach(api);
    EntTrunk.attach(api, { findBestUsableAxe, calculateCutChance, lumberjackXpMultiplier, maybeDropBirdNest });
    ThickVines.attach(api, { axesBestFirst: AXES_BEST_FIRST, lumberjackXpMultiplier });
    KandarinHeadgear.attach(api);
    FellingAxe.attach(api);
    SecateursAttachment.attach(api);
    NatureOfferings.attach(api);
    TwitchersGloves.attach(api);
    EntSeeds.attach(api);
    Shrine.attach(api);
    SplitLogs.attach(api, { findBestUsableAxe, lumberjackXpMultiplier });
    InfectedRoots.attach(api);
    Sulliuscep.attach(api, {
      tree: SULLIUSCEP,
      startChopping: (player, object, tree) => startWoodcutting(player, object, tree, activeSessions),
      stopChopping: (player) => stopWoodcutting(activeSessions, player),
    });
    Bloodwood.attach(api, BLOODWOOD_HELPERS);
    EngorgedBloodwood.attach(api, BLOODWOOD_HELPERS);

    api.onPlayerDisconnect(endWoodcuttingSession);
    api.onCustomEvent("skills:delay", SkillingTimer.delay);
    api.onCustomEvent("level-up:popup-opened", pauseWoodcutting);
    api.onCustomEvent("player:emote", interruptForEmote);
    api.onCustomEvent("player:interaction-cleared", interruptForInteraction);
    api.onCustomEvent("home-teleport:cast", refuseHomeTeleport);
    api.persistAttribute(LOGS_CHOPPED_ATTRIBUTE, 0);
    api.onPlayerLogin(sendLogsChopped);
    api.onCustomEvent("woodcutting:logs-chopped", answerLogsChopped);
    // A log cut outside this plugin counts too (Animal Magnetism's undead twigs: tracking_logs_chopped moves with each).
    api.onCustomEvent("woodcutting:count-log", countRequestedLog);
    api.onCustomEvent("woodcutting:roll-nest", rollRequestedNest);
    api.onCustomEvent("equipment:effects", addLumberjackSetText);

    api.onItemFirstAction((event) => {
      if (searchBirdNest(event.player, event.itemId)) {
        event.handled = true;
        return true;
      }
      return false;
    });

    for (const tree of TREES) {
      for (const name of tree.objectNames) {
        for (const action of [].concat(tree.action)) {
          api.onObjectInteraction(name, { [action]: handleChop });
        }
      }
    }

    api.log("registered", {
      treeNames: TREES_BY_NAME.size,
      supportedTrees: TREES.length,
      axes: AXES.length,
    });
  },
  AXES,
  AXES_BEST_FIRST,
  NO_AXE_MESSAGE,
  SWING_MESSAGE,
  TREES,
  TREE_LOG_IDS,
  TREES_BY_NAME,
  TREES_BY_OBJECT_ID,
  findBestUsableAxe,
  findBestUsableAxeByLevel,
  isWoodcuttingActive,
  calculateCutChance,
  /** Stops the player's chopping (a Forestry event spawning beside them). */
  stopWoodcutting: (player) => activeSessionsRef && stopWoodcutting(activeSessionsRef, player),
  _test: { depleteTree, TREES, addLumberjackSetText, maybeDropBirdNest, searchBirdNest, WYSON_NEST_SEEDS, groupBonus, answerGroupBonus, sessions: () => activeSessionsRef, setApi: (api) => { pluginApi = api; ItemOnGroundManager = api.getItemOnGroundManager(); } },
};

function answerContent(request) {
  const tree = TREES_BY_OBJECT_ID.get(request.id) ?? TREES_BY_NAME.get(request.name);
  if (tree) request.tree = { ...tree };
}
