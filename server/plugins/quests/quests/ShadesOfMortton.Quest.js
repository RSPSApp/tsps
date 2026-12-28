/**
 * Shades of Mort'ton (members).
 *
 * This file has the stages, the shade kills, the temple with its altar and oils, and the items; its units are in
 * ../shadesofmortton/: Talk (every conversation), Cure (who is afflicted, and the serums), Journal and Diary. The
 * funeral pyres are the minigame's (minigames/ShadesOfMortton.plugin.js), which tells the quest of the logs placed and
 * the fire for its stages 75 and 80. docs/quests/shades-of-mortton/README.md says what comes from which recording.
 *
 * Stages (varp 339, LostCity "morttonquest"): 5 read the diary, 10 made serum
 * 207, 15 accepted Razmire's shade hunt, 20/25/30/35/40 one..five shades
 * killed, 45 gave remains to Razmire, 47 showed them to Ulsquire, 50 temple
 * discussed, 55 temple repair begun, 60 altar can be lit, 65 sacred oil made,
 * 70 pyre logs made, 75 logs on the pyre, 80 shade cremated, 85 complete.
 * The rev-227 capture also writes temple varps 343 (repair %) and 345
 * (sanctity). Varp 340 is a bitfield: the cache names made_perm_serum (bit 7),
 * pyre_loc (9-13) and temple_resources (14-27); the cures' bits are in
 * Cure.ShadesOfMortton.js. Bit 7 matches the cache's
 * made_perm_serum and is set at the altar. The capture's 207 cure values are
 * 12 for Razmire (bits 2+3) and 15 for both priests (adds bits 0+1).
 *
 * Sources: OSRS Wiki quick guide, Quest Helper pinned route, and RSProx rev-227
 * capture 1846. Legacy LostCityRS scripts (quest_mortton/game_mortton, pinned
 * in issue #196) remain the starting point for the minigame state.
 *
 * The temple follows the OSRS Wiki minigame page: interface 171 shows repair
 * (varp 343, shared), resources (varp 344, the player's own pool: +5.3% for each
 * set of 1 limestone brick, 1 timber beam or plank and 5 swamp paste) and
 * sanctity (varp 345, the player's own, -1% a minute and gone on logout). Building
 * is timed as recorded (rsprox.com ea2716803db74e4eaff10031ee015b01 t20-t118,
 * 5da7a0577277491b8173df00b3aa4767 t26-t231); each successful build takes one set of
 * materials while there are any and the pool is under 100% (see RESOURCE_UNITS_MOST) and spends
 * a rolled part of it (buildUnits), which decides its Crafting XP, sanctity and repair
 * (REPAIR_UNITS_PER_PERCENT); walls show the repair state (cache locs 4068-4078 and
 * corners 4079-4089) and the cache's broken altar
 * (4092) becomes the unlit (4091) and lit (4090) fire altar. Sacred oil needs 10%
 * sanctity and costs 0.9% a dose; serum 208 needs 20% and costs 5% a dose.
 *
 * Open: the repair for what is spent rests on one Leagues recording. No public recording: a plain
 * hammer's chance, how fast idle repair decays and the altar's repair thresholds. Those are the TUNABLE
 * constants below.
 */
const { holdsHammer } = require("../../items/Hammers");

module.exports = function registerShadesOfMorttonQuest(api) {
  const {
    Skill,
    Location,
    GameObject,
    Graphic,
    ChatType,
    ObjectManager,
    ItemIdentifiers,
    NpcIdentifiers,
    ObjectIdentifiers,
    Equipment,
    Animation,
    CountdownTask,
    TaskManager,
  } = api.core;
  const { bookPagesFromSpreads, registerQuest, refreshQuestList, openBook, questStartMessage } = require("../QuestRuntime");
  const Diary = require("../shadesofmortton/Diary.ShadesOfMortton");
  const { journal } = require("../shadesofmortton/Journal.ShadesOfMortton");
  const { OWED_ATTRIBUTE, createCure } = require("../shadesofmortton/Cure.ShadesOfMortton");
  const { BUILDERS, GENERAL, createTalk } = require("../shadesofmortton/Talk.ShadesOfMortton");
  const DIARY_PAGES = bookPagesFromSpreads(Diary.SPREADS);
  const Herblore = require("../../skills/herblore/Common.Herblore");
  const { isCasting } = require("../../combat/HomeTeleportSequence");

  // Razmire's stores (shops.json ids). shops.json binds both to one option, so neither opened.
  const RAZMIRE_GENERAL_STORE = 1294;
  const RAZMIRE_BUILDERS_STORE = 1293;

  const SHADE_NPC_IDS = new Set([
    NpcIdentifiers.LOAR_SHADOW,
    NpcIdentifiers.LOAR_SHADE,
    NpcIdentifiers.PHRIN_SHADOW,
    NpcIdentifiers.PHRIN_SHADE,
    NpcIdentifiers.RIYL_SHADOW,
    NpcIdentifiers.RIYL_SHADE,
    NpcIdentifiers.ASYN_SHADOW,
    NpcIdentifiers.ASYN_SHADE,
    NpcIdentifiers.FIYR_SHADOW,
    NpcIdentifiers.FIYR_SHADE,
  ]);

  const VARP_SHADES_OF_MORTTON = 339;
  const VARP_MORTTON_MULTI = 340;
  const VARP_TEMPLE_REPAIRED = 343;
  const VARP_TEMPLE_RESOURCES = 344;
  const VARP_TEMPLE_SANCTITY = 345;
  // Interface 171 is the temple HUD (clientscript 947 reads varps 343-345).
  const TEMPLE_HUD_INTERFACE = 171;
  const OVERLAY_HUD_UID = (161 << 16) | 8;
  // Varp 340, per player: cured now and ever cured (Cure.ShadesOfMortton.js), cured for good, made_perm_serum, told where
  // the Shade Lair is (local 1003264 t1251) and trained by the Apothecary (t1701). The rest of it is others'.
  const MULTI_ULSQUIRE_MET = 1 << 0;
  const MULTI_ULSQUIRE_CURED = 1 << 1;
  const MULTI_RAZMIRE_MET = 1 << 2;
  const MULTI_RAZMIRE_CURED = 1 << 3;
  const MULTI_ULSQUIRE_PERMANENT = 1 << 5;
  const MULTI_RAZMIRE_PERMANENT = 1 << 6;
  const MULTI_PERM_SERUM = 1 << 7;
  const MULTI_TOLD_LAIR = 1 << 29;
  const MULTI_APOTHECARY = 1 << 30;
  // temple_fullpool_warning (varbit 10970): the full pool has been told, until a set goes in again (rsprox 1846 t9163, t9231).
  const MULTI_FULL_POOL_WARNING = 1 << 31;
  // Wiki (Flamtaer bracelet): 80 charges, about 75% more sanctity. rsprox 1846 from t9074: it helps with, and takes a
  // charge for, 130 of 173 builds, and those give twice the sanctity (t9086-t9095: 67 units, 60 to 64%).
  const FLAMTAER_BRACELET_CHARGES = 80;
  const FLAMTAER_BRACELET_CHANCE = 0.75;
  const FLAMTAER_BRACELET_SANCTITY = 2;
  // Mod Ash (Wiki, Flamtaer hammer): an invisible +40 Crafting while building.
  const FLAMTAER_HAMMER_BOOST = 40;
  const REPAIR_CRAFTING_LEVEL = 20;

  // Building (the recordings of the header): the animation on every tick, the first attempt 3 ticks on and one
  // every 4 after it; 101 ticks and 25 attempts from the click it ends by itself.
  const BUILD_ANIMATION = 832;
  const BUILD_ANIMATION_DELAY = 30;
  const BUILD_FIRST_ATTEMPT = 3;
  const BUILD_ATTEMPT_TICKS = 4;
  const BUILD_LASTS = 101;
  /** A shade's hit does not turn the builder on it (ea271680 t42-t110, auto-retaliate on). */
  const NO_RETALIATE_FLAG = "combat:no-retaliate";
  // Recorded: 222 of 268 attempts build, at Crafting 61, 72 and 84 alike, each with a Flamtaer hammer (5da7a057 42 of 50,
  // ea271680 26 of 33, rsprox 1846 154 of 185). Ours: the same with a plain hammer.
  const BUILD_CHANCE = 0.83;
  // Recorded: the pool in live's units (varbit 11, temple_resources: varp 340 from bit 14): 150 are the HUD's 1%, a set
  // adds 800 (ea271680 t23, 5da7a057 t29).
  const RESOURCE_UNITS_PER_PERCENT = 150;
  const RESOURCE_UNITS_PER_SET = 800;
  const RESOURCE_UNITS_FULL = 100 * RESOURCE_UNITS_PER_PERCENT;
  // Recorded (rsprox 1846 t9159, t9231, t9374): a set goes in while the pool is under 100%, from 14644, 14986 and 14992
  // to 15444, 15786 and 15792, and the status shows 102 (t9161); at 15432, 15775 and 15759 it is full (t9163, t9239,
  // t9378). So the pool holds up to one set past 100%.
  const RESOURCE_UNITS_MOST = RESOURCE_UNITS_FULL + RESOURCE_UNITS_PER_SET - 1;
  const RESOURCE_UNITS_SHIFT = 14;
  // What a build spends: an even roll from 0 to half of the Crafting level with the Flamtaer hammer's 40, raised to at
  // least 7. Recorded: 7 to 62 units at Crafting 84 (rsprox 1846, a Leagues world, 187 builds, 18 of them 7), to 56 at 72
  // (ea271680) and to 50 at 61 (5da7a057). Half the units are the Crafting experience (tip.it: about 76 for 1% of the
  // supplies), and 28 give 1% sanctity (Wiki: about 5% for 1%). Ours: a last build spends what is left.
  const BUILD_UNITS_LEAST = 7;
  const BUILD_UNITS_PER_SANCTITY_PERCENT = 28;
  // TUNABLE, ours: the units all builders spend for 1% repair, rounded from one recording (rsprox 1846, a Leagues world).
  // t9074-t9957: 5037 units from 0% to 100%; t7528-t7890, before the bracelet: 441 units for 9%. Both count what the
  // temple lost in between. It is no even rate there: the wall pieces fill one by one, and from t10082 lightly worn walls
  // bring it from 22% back to 100% for 404 units. A Flamtaer bracelet gives no more repair here.
  const REPAIR_UNITS_PER_PERCENT = 50;
  const REPAIR_IDLE_DECAY_TICKS = 100; // -1% a minute once nobody has built for a minute
  const SANCTITY_DECAY_TICKS = 100; // Wiki: -1% per minute
  const SHADE_KILL_SANCTITY_TENTHS = 20; // Wiki: 2% per shade killed near the temple
  const OIL_MIN_SANCTITY_TENTHS = 100; // Wiki: 10%
  const OIL_COST_TENTHS_PER_DOSE = 9; // Wiki: 0.9% per dose
  const SERUM_MIN_SANCTITY_TENTHS = 200; // Wiki: 20%
  const SERUM_COST_TENTHS_PER_DOSE = 50; // Wiki: 5% per dose
  const KILL_MIN_SANCTITY_TENTHS = 200; // a shade's death unlocks the altar from 20% sanctity on
  const ALTAR_BREAKS_BELOW = 50; // the restored altar crumbles again below this repair
  const ALTAR_GOES_OUT_BELOW = 90; // the flame goes out below this repair
  // rsprox.com 5da7a0577277491b8173df00b3aa4767 t236-t240, ea2716803db74e4eaff10031ee015b01 t173-t177.
  const SANCTIFY_TICKS = 4;
  const SANCTIFY_ANIMATION = 832;
  const OIL_POUR_SOUND = 1772;
  const SERUM_SANCTIFIED_MESSAGE = "You sanctify serum 207 in the sacred flame and rename it to serum 208.";
  // rsprox 227/1000574 t71.
  const OIL_SANCTITY_MESSAGE = "You need to increase your sanctity to at least 10% before you can use the sacred flame. Using the sacred flame reduces your sanctity.";
  const SERUM_SANCTITY_MESSAGE = "You need to increase your sanctity to at least 20% before you can use the sacred flame for this purpose. Using the sacred flame reduces your sanctity.";
  // rsprox.com ea2716803db74e4eaff10031ee015b01 t20-t230 and 5da7a0577277491b8173df00b3aa4767 t26-t243: the status is
  // sent what changed one tick after it opens and every 4 ticks from there; one due while a box is open waits for
  // the box to close (t219-t226), and the next comes 4 ticks after it.
  const STATUS_REFRESH_TICKS = 4;
  // The temple island, where the HUD shows and shade kills count.
  const TEMPLE_AREA = { minX: 3496, maxX: 3516, minY: 3306, maxY: 3326 };

  // rsprox.com ea2716803db74e4eaff10031ee015b01 t61-t160 and 5da7a0577277491b8173df00b3aa4767 t60-t159: the lit
  // altar burns for 99 ticks, then is broken (4092) until the walls are worked on again.
  const ALTAR_FLAME_TICKS = 99;
  const ALTAR_RESTORED_MESSAGE = "The holy fire altar appears sanctified. It can now be lit!";
  const ALTAR_SMOKE_GRAPHIC = 188;
  const ALTAR_SMOKE_DELAY = 30;
  /** [sound, delay, radius]: a puff of smoke and a placed stone; the light. */
  const ALTAR_RESTORED_SOUNDS = [[1930, 0, 3], [1703, 10, 3]];
  const ALTAR_LIT_SOUND = [2594, 0, 2];
  // Other players lighting it (ea271680 t58-t61, t163-t166; 5da7a057 t57-t60): the animation, and the flame 3 ticks
  // later. Open: on live an attempt can fail (5da7a057 t50 and t54 lit nothing). No public recording or Wiki page gives
  // the chance, so here every attempt lights it.
  const ALTAR_LIGHT_ANIMATION = 832;
  const ALTAR_LIGHT_ANIMATION_DELAY = 30;
  const ALTAR_LIGHT_TICKS = 3;
  // Wiki, Fire altar (Flamtaer), "Firemaking info": "Fire altar", xp 100, no level. No public recording shows it. The
  // minigame's page says "the fire altar may need to be relit several times" and names no limit on the experience.
  const ALTAR_LIGHT_XP = 100;

  const STAGE_NOT_STARTED = 0;
  const STAGE_READ_DIARY = 5;
  const STAGE_MADE_SERUM = 10;
  const STAGE_KILL_SHADES = 15;
  const STAGE_KILLED_1 = 20;
  const STAGE_SHADES_TO_RAZMIRE = 45;
  const STAGE_ULSQUIRE_TEMPLE = 50;
  const STAGE_REBUILD_TEMPLE = 55;
  const STAGE_CAN_LIGHT_ALTAR = 60;
  const STAGE_CREATED_SACRED_OIL = 65;
  const STAGE_CREATED_PYRE_LOGS = 70;
  const STAGE_LOGS_ON_PYRE = 75;
  const STAGE_LIT_PYRE = 80;
  const STAGE_COMPLETE = 85;

  const DIARY_ITEM_ID = ItemIdentifiers.DIARY_2;
  const REMAINS_ITEM_IDS = [
    ItemIdentifiers.LOAR_REMAINS,
    ItemIdentifiers.PHRIN_REMAINS,
    ItemIdentifiers.RIYL_REMAINS,
    ItemIdentifiers.ASYN_REMAINS,
    ItemIdentifiers.FIYR_REMAINS,
  ];
  const SERUM_207_LEVEL = 15;
  const SERUM_207_XP = 50;
  const SERUM_207_SOUND = 2608;
  const SERUM_207_ITEM_IDS = [
    ItemIdentifiers.SERUM_207_4_,
    ItemIdentifiers.SERUM_207_3_,
    ItemIdentifiers.SERUM_207_2_,
    ItemIdentifiers.SERUM_207_1_,
  ];
  const OLIVE_OIL_ITEM_IDS = [
    ItemIdentifiers.OLIVE_OIL_4_,
    ItemIdentifiers.OLIVE_OIL_3_,
    ItemIdentifiers.OLIVE_OIL_2_,
    ItemIdentifiers.OLIVE_OIL_1_,
  ];
  const SACRED_OIL_ITEM_IDS = [
    ItemIdentifiers.SACRED_OIL_4_,
    ItemIdentifiers.SACRED_OIL_3_,
    ItemIdentifiers.SACRED_OIL_2_,
    ItemIdentifiers.SACRED_OIL_1_,
  ];

  const SHELF_OBJECT_ID = ObjectIdentifiers.SHELF_9;
  const SMASHED_TABLE_OBJECT_ID = ObjectIdentifiers.SMASHED_TABLE_2;
  const ALTAR_OBJECT_IDS = new Set([
    ObjectIdentifiers.FLAMING_FIRE_ALTAR,
    ObjectIdentifiers.FIRE_ALTAR,
    ObjectIdentifiers.BROKEN_FIRE_ALTAR,
  ]);
  // The cache places the broken fire altar (4092, type 10, rotation 0) at the temple centre.
  const FIRE_ALTAR_LOCATION = new Location(3506, 3316, 0);
  const FIRE_ALTAR_OBJECT_TYPE = 10;
  // Cache map region 54_51: the temple's wall locs (type 10) and their rotations. A wall
  // shows repair/10 steps past its broken form: 4068 -> 4069..4077 -> 4078 ("Reinforce"),
  // corners 4079 -> 4080..4088 -> 4089.
  const WALL_BASE_ID = ObjectIdentifiers.BROKEN_WALL;
  const CORNER_BASE_ID = ObjectIdentifiers.BROKEN_WALL_2;
  const TEMPLE_WALLS = [
    [3504, 3315, 0, false], [3504, 3316, 0, false], [3504, 3317, 0, false],
    [3505, 3314, 3, false], [3505, 3318, 1, false], [3506, 3318, 1, false],
    [3507, 3314, 3, false], [3507, 3318, 1, false],
    [3508, 3315, 2, false], [3508, 3316, 2, false], [3508, 3317, 2, false],
    [3504, 3314, 3, true], [3504, 3318, 0, true], [3508, 3314, 2, true], [3508, 3318, 1, true],
  ].map(([x, y, rotation, corner]) => ({ x, y, rotation, corner }));
  const FLAMTAER_REGION_ID = ((FIRE_ALTAR_LOCATION.getX() >> 6) << 8) | (FIRE_ALTAR_LOCATION.getY() >> 6);
  const TEMPLE_WALL_OBJECT_IDS = new Set([
    ObjectIdentifiers.BROKEN_WALL,
    ObjectIdentifiers.TEMPLE_WALL,
    ObjectIdentifiers.TEMPLE_WALL_2,
    ObjectIdentifiers.TEMPLE_WALL_3,
    ObjectIdentifiers.TEMPLE_WALL_4,
    ObjectIdentifiers.TEMPLE_WALL_5,
    ObjectIdentifiers.TEMPLE_WALL_6,
    ObjectIdentifiers.TEMPLE_WALL_7,
    ObjectIdentifiers.TEMPLE_WALL_8,
    ObjectIdentifiers.TEMPLE_WALL_9,
    ObjectIdentifiers.TEMPLE_WALL_10,
    ObjectIdentifiers.BROKEN_WALL_2,
    ObjectIdentifiers.TEMPLE_WALL_11,
    ObjectIdentifiers.TEMPLE_WALL_12,
    ObjectIdentifiers.TEMPLE_WALL_13,
    ObjectIdentifiers.TEMPLE_WALL_14,
    ObjectIdentifiers.TEMPLE_WALL_15,
    ObjectIdentifiers.TEMPLE_WALL_16,
    ObjectIdentifiers.TEMPLE_WALL_17,
    ObjectIdentifiers.TEMPLE_WALL_18,
    ObjectIdentifiers.TEMPLE_WALL_19,
    ObjectIdentifiers.TEMPLE_WALL_20,
  ]);

  /** Serum 207 placed in the sacred flame becomes permanent serum 208. */
  const SERUM_207_TO_208 = new Map([
    [ItemIdentifiers.SERUM_207_4_, ItemIdentifiers.SERUM_208_4_],
    [ItemIdentifiers.SERUM_207_3_, ItemIdentifiers.SERUM_208_3_],
    [ItemIdentifiers.SERUM_207_2_, ItemIdentifiers.SERUM_208_2_],
    [ItemIdentifiers.SERUM_207_1_, ItemIdentifiers.SERUM_208_1_],
  ]);

  /** One dose of olive oil sanctifies into the same-dose sacred oil. */
  const OLIVE_TO_SACRED = new Map([
    [ItemIdentifiers.OLIVE_OIL_4_, ItemIdentifiers.SACRED_OIL_4_],
    [ItemIdentifiers.OLIVE_OIL_3_, ItemIdentifiers.SACRED_OIL_3_],
    [ItemIdentifiers.OLIVE_OIL_2_, ItemIdentifiers.SACRED_OIL_2_],
    [ItemIdentifiers.OLIVE_OIL_1_, ItemIdentifiers.SACRED_OIL_1_],
  ]);

  /**
   * Logs -> pyre logs and the sacred-oil doses each takes. Wiki (Pyre logs): regular, oak and arctic pine 2; willow,
   * teak, maple and mahogany 3; yew, camphor, magic, ironwood, redwood and rosewood 4; making them gives "a flat rate
   * of 5 experience per dose of oil used" in Firemaking. Every one burns on the funeral pyres (shades-of-mortton.json).
   */
  const PYRE_XP_PER_DOSE = 5;
  const PYRE_LOG_TICKS = 4;
  const SERUM_207_TICKS = 3;
  /** The cycle each player's next pyre logs, serum or sanctified vial may be made, so asking again and again makes them no faster. */
  const nextMake = new WeakMap();
  /** The cycle of each player's last attempt to build. */
  const lastAttempt = new WeakMap();
  const PYRE_LOG_RECIPES = new Map([
    [ItemIdentifiers.LOGS, { product: ItemIdentifiers.PYRE_LOGS, doses: 2 }],
    [ItemIdentifiers.OAK_LOGS, { product: ItemIdentifiers.OAK_PYRE_LOGS, doses: 2 }],
    [ItemIdentifiers.ARCTIC_PINE_LOGS, { product: ItemIdentifiers.ARCTIC_PYRE_LOGS, doses: 2 }],
    [ItemIdentifiers.WILLOW_LOGS, { product: ItemIdentifiers.WILLOW_PYRE_LOGS, doses: 3 }],
    [ItemIdentifiers.TEAK_LOGS, { product: ItemIdentifiers.TEAK_PYRE_LOGS, doses: 3 }],
    [ItemIdentifiers.MAPLE_LOGS, { product: ItemIdentifiers.MAPLE_PYRE_LOGS, doses: 3 }],
    [ItemIdentifiers.MAHOGANY_LOGS, { product: ItemIdentifiers.MAHOGANY_PYRE_LOGS, doses: 3 }],
    [ItemIdentifiers.YEW_LOGS, { product: ItemIdentifiers.YEW_PYRE_LOGS, doses: 4 }],
    [ItemIdentifiers.CAMPHOR_LOGS, { product: ItemIdentifiers.CAMPHOR_PYRE_LOGS, doses: 4 }],
    [ItemIdentifiers.MAGIC_LOGS, { product: ItemIdentifiers.MAGIC_PYRE_LOGS, doses: 4 }],
    [ItemIdentifiers.IRONWOOD_LOGS, { product: ItemIdentifiers.IRONWOOD_PYRE_LOGS, doses: 4 }],
    [ItemIdentifiers.REDWOOD_LOGS, { product: ItemIdentifiers.REDWOOD_PYRE_LOGS, doses: 4 }],
    [ItemIdentifiers.ROSEWOOD_LOGS, { product: ItemIdentifiers.ROSEWOOD_PYRE_LOGS, doses: 4 }],
  ]);

  const KILLS_ATTRIBUTE = "quest.shades_of_mortton.shade_kills";
  const MET_ULSQUIRE_ATTRIBUTE = "quest.shades_of_mortton.met_ulsquire";
  const MET_RAZMIRE_ATTRIBUTE = "quest.shades_of_mortton.met_razmire";
  const OLIVE_OIL_ATTRIBUTE = "quest.shades_of_mortton.olive_oil";
  const TABLE_SEARCHED_ATTRIBUTE = "quest.shades_of_mortton.table_searched";
  const TEMPLE_REPAIRED_ATTRIBUTE = "shades-of-mortton:temple-repaired";
  const TEMPLE_SANCTITY_ATTRIBUTE = "shades-of-mortton:temple-sanctity";
  // Sanctity in tenths of a percent; deliberately not persisted (Wiki: lost on logout).
  const SANCTITY_TENTHS_ATTRIBUTE = "shades-of-mortton:sanctity-tenths";
  const TEMPLE_RESOURCES_ATTRIBUTE = "shades-of-mortton:temple-resources";
  const BRACELET_CHARGES_ATTRIBUTE = "shades-of-mortton:flamtaer-bracelet-charges";
  // A running build or sanctify loop, so a new click or a step away ends the old one.
  const ACTION_ATTRIBUTE = "shades-of-mortton:action";
  const ACTION_REPAIR = "repair";
  const ACTION_SANCTIFY = "sanctify";
  // Cured for now: this session only, so not saved.
  const CURED_ULSQUIRE_ATTRIBUTE = "shades-of-mortton:cured-ulsquire";
  const CURED_RAZMIRE_ATTRIBUTE = "shades-of-mortton:cured-razmire";
  const TOLD_LAIR_ATTRIBUTE = "shades-of-mortton:told-lair";
  const APOTHECARY_ATTRIBUTE = "shades-of-mortton:apothecary-trained";
  const PERM_ULSQUIRE_ATTRIBUTE = "shades-of-mortton:perm-ulsquire";
  const PERM_RAZMIRE_ATTRIBUTE = "shades-of-mortton:perm-razmire";
  const MULTI_ATTRIBUTE = "shades-of-mortton:multi";
  const MADE_PERM_SERUM_ATTRIBUTE = "shades-of-mortton:made-perm-serum";
  const FULL_POOL_WARNED_ATTRIBUTE = "shades-of-mortton:full-pool-warned";

  const REPAIR_MATERIALS_MESSAGE =
    "~ Repairing the temple ~To repair the temple you need to increase your material resource pool by bringing limestone bricks, timber beams (or wooden planks) and swamp paste, either in your inventory or in a Flamtaer bag.";
  // rsprox 1846 t9163: a game message, on the first build that finds the pool full.
  const FULL_POOL_MESSAGE = "Your temple repair resource pool is full.";

  let quest;
  // One quest registration belongs to one server World, like the altar below.
  const world = api.getWorld();
  // Shared by everyone on the world, as on live; it starts at 0 after a restart.
  let templeRepaired = 0;
  /** Units spent towards the next 1%. The world's, as the repair itself: every builder adds to it, and a restart clears both. */
  let repairUnits = 0;
  let lastBuildTick = 0;
  let templeTicks = 0;
  let templeTaskStarted = false;
  let templeRegionLoaded = false;
  // The Flamtaer altar is one world object: broken (4092), unlit (4091) or lit (4090).
  let altarObject = null;
  let altarRestored = false;
  let altarLit = false;
  /** The flame now burning: a new light replaces it, so an older one's end is not this one's. */
  let altarFlame = null;
  // The wall loc each temple wall currently shows (null until first swapped from the cache's).
  const wallObjects = TEMPLE_WALLS.map(() => null);
  let wallStep = 0;
  // Players who have the temple HUD open -> the temple tick its numbers are next sent on.
  const hudShown = new Map();

  const held = (player, itemId, amount = 1) =>
    player.getInventory().getAmount(itemId) >= amount;

  function freeSlots(player) {
    const inventory = player.getInventory();
    return typeof inventory.getFreeSlots === "function"
      ? inventory.getFreeSlots()
      : inventory.isFull()
        ? 0
        : 28;
  }

  function later(ticks, action) {
    TaskManager.submit(new CountdownTask(null, Math.max(1, ticks), action));
  }

  function isOnline(player) {
    return player && player.isRegistered?.() !== false;
  }

  function inTempleArea(player) {
    const location = player.getLocation();
    return location.getZ() === 0 &&
      location.getX() >= TEMPLE_AREA.minX && location.getX() <= TEMPLE_AREA.maxX &&
      location.getY() >= TEMPLE_AREA.minY && location.getY() <= TEMPLE_AREA.maxY;
  }

  /** The player's sanctity in tenths of a percent (0..1000). Not saved: logging out loses it. */
  function sanctityOf(player) {
    return Math.max(0, Math.min(1000, Number(player.getAttribute(SANCTITY_TENTHS_ATTRIBUTE)) || 0));
  }

  function setSanctity(player, tenths) {
    const before = sanctityOf(player);
    player.setAttribute(SANCTITY_TENTHS_ATTRIBUTE, Math.max(0, Math.min(1000, Math.round(tenths * 100) / 100)));
    // "shades-of-mortton:full-sanctity" { player }: sanctity just reached 100% (rsprox 1846 t9256).
    if (before < 1000 && sanctityOf(player) === 1000) api.emitCustomEvent("shades-of-mortton:full-sanctity", { player });
    if (!hudShown.has(player)) syncTemple(player);
  }

  /** The player's own building resources in live's units, 0..15799. Saved (as a percentage), unlike sanctity. */
  function unitsOf(player) {
    const percent = Number(player.getAttribute(TEMPLE_RESOURCES_ATTRIBUTE)) || 0;
    return Math.max(0, Math.min(RESOURCE_UNITS_MOST, Math.round(percent * RESOURCE_UNITS_PER_PERCENT)));
  }

  /** The same as the status shows it: whole percents. */
  function resourcesOf(player) {
    return Math.floor(unitsOf(player) / RESOURCE_UNITS_PER_PERCENT);
  }

  function setResources(player, value) {
    player.setAttribute(TEMPLE_RESOURCES_ATTRIBUTE, Math.max(0, Math.min(RESOURCE_UNITS_MOST / RESOURCE_UNITS_PER_PERCENT, value)));
    if (!hudShown.has(player)) syncTemple(player);
  }

  /** Varp 340 has the new amount at once (ea271680 t23, 5da7a057 t29); the status waits for its refresh. */
  function setUnits(player, units) {
    setResources(player, units / RESOURCE_UNITS_PER_PERCENT);
    setMulti(player);
  }

  function syncTemple(player, onlyChanged = false) {
    const packet = player.getPacketSender();
    for (const [varp, value] of [
      [VARP_TEMPLE_REPAIRED, templeRepaired],
      [VARP_TEMPLE_RESOURCES, resourcesOf(player)],
      [VARP_TEMPLE_SANCTITY, Math.floor(sanctityOf(player) / 10)],
    ]) {
      if (!onlyChanged || packet.getVarp(varp) !== value) packet.sendConfig(varp, value);
    }
  }

  /** The open status is sent its numbers here and nowhere else. */
  function refreshStatus(player) {
    if (!(templeTicks >= hudShown.get(player)) || player.hasBlockingInterface?.() === true) return;
    hudShown.set(player, templeTicks + STATUS_REFRESH_TICKS);
    syncTemple(player, true);
  }

  function syncTempleRepairOthers(actor) {
    for (const player of world.getPlayers()) {
      if (player && player !== actor) player.getPacketSender().sendConfig(VARP_TEMPLE_REPAIRED, templeRepaired);
    }
  }

  /**
   * A repair's first tick (rsprox.com ea2716803db74e4eaff10031ee015b01 t20, 5da7a0577277491b8173df00b3aa4767 t26) or a
   * shade's remains dropping opens it, from stage 50 on; walking in does not. After a first repair that is the maintainers'
   * reading of rsprox 1846, a Leagues world: repairs at 7869, 9152, 9664 and 10081, kills at 7631 and 9070, and a visit
   * at 9984 that only used the altar and had none.
   */
  function showHud(player) {
    if (hudShown.has(player)) return;
    hudShown.set(player, templeTicks + 1);
    player.getPacketSender().sendSubInterface(OVERLAY_HUD_UID, TEMPLE_HUD_INTERFACE, 1);
  }

  function hideHud(player) {
    if (!hudShown.delete(player)) return;
    if (isOnline(player)) player.getPacketSender().closeSubInterface(OVERLAY_HUD_UID);
  }

  function makeLoc(id, x, y, rotation) {
    return new GameObject(id, new Location(x, y, 0), FIRE_ALTAR_OBJECT_TYPE, rotation, null);
  }

  /** Swaps a temple loc for its next form in the same tile and shape slot. */
  function swapLoc(outgoing, incoming) {
    if (typeof ObjectManager.replaceInPlace === "function") {
      ObjectManager.replaceInPlace(outgoing, incoming);
    } else {
      ObjectManager.deregister(outgoing, true);
      ObjectManager.register(incoming, true);
    }
  }

  /** Walls show the shared repair state in eleven steps. */
  function refreshWalls() {
    if (!templeRegionLoaded) return;
    const step = Math.max(0, Math.min(10, Math.floor(templeRepaired / 10)));
    if (step === wallStep) return;
    wallStep = step;
    TEMPLE_WALLS.forEach((wall, index) => {
      const base = wall.corner ? CORNER_BASE_ID : WALL_BASE_ID;
      const outgoing = wallObjects[index] ?? makeLoc(base, wall.x, wall.y, wall.rotation);
      const incoming = makeLoc(base + step, wall.x, wall.y, wall.rotation);
      swapLoc(outgoing, incoming);
      wallObjects[index] = incoming;
    });
  }

  function altarIdFor() {
    if (!altarRestored) return ObjectIdentifiers.BROKEN_FIRE_ALTAR;
    return altarLit ? ObjectIdentifiers.FLAMING_FIRE_ALTAR : ObjectIdentifiers.FIRE_ALTAR;
  }

  function altarSounds(sounds) {
    const [x, y, z] = [FIRE_ALTAR_LOCATION.getX(), FIRE_ALTAR_LOCATION.getY(), FIRE_ALTAR_LOCATION.getZ()];
    for (const player of world.getPlayers()) {
      if (!player || !FIRE_ALTAR_LOCATION.isViewableFrom(player.getLocation())) continue;
      for (const [sound, delay, radius] of sounds) player.getPacketSender().sendAreaSound(sound, x, y, z, 1, delay, radius);
    }
  }

  /** A build on the fully repaired temple brings a broken altar back, and everyone at the temple is told. */
  function restoreAltar() {
    if (altarRestored || templeRepaired < 100) return;
    altarRestored = true;
    refreshAltar();
    const smoke = Graphic.delayed(ALTAR_SMOKE_GRAPHIC, ALTAR_SMOKE_DELAY);
    for (const player of world.getPlayers()) {
      if (!player || !FIRE_ALTAR_LOCATION.isViewableFrom(player.getLocation())) continue;
      if (inTempleArea(player)) player.getPacketSender().sendTypedMessage(ChatType.SPAM, ALTAR_RESTORED_MESSAGE);
      player.getPacketSender().sendGraphic(smoke, FIRE_ALTAR_LOCATION);
    }
    altarSounds(ALTAR_RESTORED_SOUNDS);
  }

  function burnOut(flame) {
    if (altarFlame !== flame || !altarLit) return;
    altarRestored = false;
    refreshAltar();
  }

  /** The altar goes out and crumbles as repair falls. */
  function refreshAltar() {
    if (templeRepaired < ALTAR_BREAKS_BELOW) altarRestored = false;
    if (!altarRestored || templeRepaired < ALTAR_GOES_OUT_BELOW) altarLit = false;
    if (!templeRegionLoaded) return;
    const id = altarIdFor();
    const outgoing = altarObject ?? makeLoc(ObjectIdentifiers.BROKEN_FIRE_ALTAR,
      FIRE_ALTAR_LOCATION.getX(), FIRE_ALTAR_LOCATION.getY(), 0);
    if (outgoing.getId() === id) return;
    const incoming = makeLoc(id, FIRE_ALTAR_LOCATION.getX(), FIRE_ALTAR_LOCATION.getY(), 0);
    swapLoc(outgoing, incoming);
    altarObject = incoming;
  }

  function setTempleRepaired(value) {
    const next = Math.max(0, Math.min(100, value));
    if (next === templeRepaired) {
      if (value > next) restoreAltar();
      return;
    }
    templeRepaired = next;
    for (const player of world.getPlayers()) {
      if (player && !hudShown.has(player)) player.getPacketSender().sendConfig(VARP_TEMPLE_REPAIRED, templeRepaired);
    }
    refreshWalls();
    refreshAltar();
    restoreAltar();
  }

  /** What a build spends goes to the repair; on a fully repaired temple any build still brings the altar back. */
  function addRepair(units) {
    repairUnits = templeRepaired >= 100 ? REPAIR_UNITS_PER_PERCENT : repairUnits + units;
    const percents = Math.floor(repairUnits / REPAIR_UNITS_PER_PERCENT);
    if (percents === 0) return;
    repairUnits = templeRepaired + percents >= 100 ? 0 : repairUnits % REPAIR_UNITS_PER_PERCENT;
    setTempleRepaired(templeRepaired + percents);
  }

  /**
   * In a player's own turn: a refresh a box held back comes on the tick the box closes (ea271680 t226). The temple lies
   * in Nature Spirit's swamp area, which passes on its players' turns. That area starts at y 3310: in the temple's four
   * rows south of it (3306-3309) the refresh comes one tick later, from templeTick.
   */
  function duringTurn({ player }) {
    if (hudShown.has(player)) refreshStatus(player);
  }

  /** Once a tick: the HUD of those who left closes, idle repair decay and sanctity decay. */
  function templeTick() {
    templeTicks++;
    for (const player of [...hudShown.keys()]) {
      if (!isOnline(player) || !inTempleArea(player)) hideHud(player);
    }
    for (const player of world.getPlayers()) {
      if (!player) continue;
      if (templeTicks % SANCTITY_DECAY_TICKS === 0 && sanctityOf(player) > 0) {
        setSanctity(player, sanctityOf(player) - 10);
      }
    }
    if (templeRepaired > 0 && templeTicks - lastBuildTick >= REPAIR_IDLE_DECAY_TICKS &&
        templeTicks % REPAIR_IDLE_DECAY_TICKS === 0) {
      setTempleRepaired(templeRepaired - 1);
    }
    for (const player of hudShown.keys()) refreshStatus(player);
  }

  function startTempleTask() {
    if (templeTaskStarted) return;
    templeTaskStarted = true;
    const { Task } = api.core;
    TaskManager.submit(new (class extends Task {
      constructor() {
        super(1, null, false);
      }
      execute() {
        try {
          templeTick();
        } catch (error) {
          console.error("[ShadesOfMortton] temple tick failed", error);
        }
      }
    })());
  }

  function curedMultiValue(player) {
    let value = 0;
    for (const [attribute, bit] of [
      [MET_ULSQUIRE_ATTRIBUTE, MULTI_ULSQUIRE_MET],
      [CURED_ULSQUIRE_ATTRIBUTE, MULTI_ULSQUIRE_CURED],
      [MET_RAZMIRE_ATTRIBUTE, MULTI_RAZMIRE_MET],
      [CURED_RAZMIRE_ATTRIBUTE, MULTI_RAZMIRE_CURED],
      [PERM_ULSQUIRE_ATTRIBUTE, MULTI_ULSQUIRE_PERMANENT],
      [PERM_RAZMIRE_ATTRIBUTE, MULTI_RAZMIRE_PERMANENT],
      [MADE_PERM_SERUM_ATTRIBUTE, MULTI_PERM_SERUM],
      [TOLD_LAIR_ATTRIBUTE, MULTI_TOLD_LAIR],
      [APOTHECARY_ATTRIBUTE, MULTI_APOTHECARY],
      [FULL_POOL_WARNED_ATTRIBUTE, MULTI_FULL_POOL_WARNING],
    ]) {
      if (player.getAttribute(attribute)) value |= bit;
    }
    return value;
  }

  const MULTI_OWN_BITS = MULTI_ULSQUIRE_MET | MULTI_ULSQUIRE_CURED | MULTI_RAZMIRE_MET | MULTI_RAZMIRE_CURED
    | MULTI_ULSQUIRE_PERMANENT | MULTI_RAZMIRE_PERMANENT | MULTI_PERM_SERUM | MULTI_TOLD_LAIR | MULTI_APOTHECARY | MULTI_FULL_POOL_WARNING
    | (0x3fff << RESOURCE_UNITS_SHIFT); // temple_resources

  /** The quest's bits of varp 340; the minigame's pyre (pyre_loc) keeps its own. */
  function setMulti(player) {
    const value = curedMultiValue(player);
    player.setAttribute(MULTI_ATTRIBUTE, value);
    const packet = player.getPacketSender();
    const own = value | (unitsOf(player) << RESOURCE_UNITS_SHIFT);
    packet.sendConfig(VARP_MORTTON_MULTI, (packet.getVarp(VARP_MORTTON_MULTI) & ~MULTI_OWN_BITS) | own);
  }

  function remainingCount(player) {
    return REMAINS_ITEM_IDS.reduce(
      (total, itemId) => total + player.getInventory().getAmount(itemId),
      0
    );
  }

  function removeRemains(player, count) {
    let left = count;
    for (const itemId of REMAINS_ITEM_IDS) {
      if (left <= 0) break;
      const have = player.getInventory().getAmount(itemId);
      const take = Math.min(have, left);
      if (take > 0) {
        player.getInventory().deleteNumber(itemId, take);
        left -= take;
      }
    }
    return left === 0;
  }

  function buildJournal(player, questHandle) {
    return journal(questHandle.getStage(player), {
      met: Boolean(player.getAttribute(MET_ULSQUIRE_ATTRIBUTE) || player.getAttribute(MET_RAZMIRE_ATTRIBUTE)),
      kills: Math.min(5, Number(player.getAttribute(KILLS_ATTRIBUTE)) || 0),
    });
  }

  function grantReward(player) {
    player.getSkillManager().addExperiences(Skill.CRAFTING, 2000);
    player.getSkillManager().addExperiences(Skill.HERBLORE, 2000);
  }


  function questIsComplete(player, key) {
    const request = { player, key, complete: undefined };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  /**
   * "Yes." to the Diary's question. The Wiki has the three skills as not required to start (each is asked for where it
   * is used), only Priest in Peril. The book opens a tick on, once the conversation has closed its interface.
   */
  function startFromDiary(player) {
    if (quest.getStage(player) < STAGE_READ_DIARY) {
      if (!questIsComplete(player, "priest_in_peril")) {
        player.sendMessage("You must complete Priest in Peril to start this quest.");
        return;
      }
      quest.setStage(player, STAGE_READ_DIARY);
      player.sendMessage(questStartMessage(player, quest.name));
    }
    TaskManager.submit(new CountdownTask(player, 1, () => {
      if (player.isRegistered() && !player.busy()) openBook(player, Diary.TITLE, DIARY_PAGES);
    }));
  }

  /** Count the shades killed for Razmire and narrate each kill. */
  function handleNpcDeath({ killer, npcId }) {
    if (!killer || !SHADE_NPC_IDS.has(npcId)) return;
    // Wiki: killing the shades around the temple gives 2% sanctity.
    if (inTempleArea(killer) && quest.getStage(killer) >= STAGE_ULSQUIRE_TEMPLE) {
      showHud(killer);
      setSanctity(killer, sanctityOf(killer) + SHADE_KILL_SANCTITY_TENTHS);
      if (sanctityOf(killer) >= KILL_MIN_SANCTITY_TENTHS) checkAltarUnlock(killer);
    }
    const stage = quest.getStage(killer);
    if (stage < STAGE_KILL_SHADES || stage >= STAGE_SHADES_TO_RAZMIRE) return;
    const kills = Math.min(5, (Number(killer.getAttribute(KILLS_ATTRIBUTE)) || 0) + 1);
    killer.setAttribute(KILLS_ATTRIBUTE, kills);
    const message = [
      "",
      "That's one Shade!",
      "That's two Shades!",
      "That's three Shades!",
      "That's four Shades!",
    ][kills];
    if (message) killer.sendMessage(message);
    if (kills === 5) killer.sendMessage("That's all five Shades!");
    quest.setStage(killer, STAGE_KILLED_1 + (kills - 1) * 5);
  }

  /** Reading the diary: first read offers the quest-start branch. */
  function handleItemAction(event) {
    if (event.itemId !== DIARY_ITEM_ID) return;
    if (!String(event.option ?? "").toLowerCase().includes("read")) return;
    event.handled = true;
    const { player } = event;
    if (quest.getStage(player) === STAGE_NOT_STARTED) {
      // Asked again on every read until it is Yes. (local 1003264 t60, t74).
      talk.play(player, null, NpcIdentifiers.ULSQUIRE_SHAUNCY, [
        talk.menu([talk.option("Yes.", talk.run(startFromDiary)), talk.option("No.")], "Start the Shades of Mort'ton quest?"),
      ]);
      return;
    }
    openBook(player, Diary.TITLE, DIARY_PAGES);
  }

  /** One Serum 207 (3): the ashes of `ashesSlot` into the tarromin vial of `vialSlot`, which becomes the serum. */
  function makeSerum207(player, vialSlot, ashesSlot) {
    const inventory = player.getInventory();
    inventory.deleteAtSlot(ashesSlot, 1, false);
    inventory.setItem(vialSlot, new api.core.Item(ItemIdentifiers.SERUM_207_3_, 1));
    inventory.refreshItems();
    player.getSkillManager().addExperiences(Skill.HERBLORE, SERUM_207_XP);
    player.performAnimation(new api.core.Animation(api.core.CacheDefinitions.getSeqId("human_herbing_vial")));
    player.getPacketSender().sendSound(SERUM_207_SOUND, 1, 0);
    player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, "You make serum 207.");
    nextMake.set(player, api.core.World.getProcessCycle() + SERUM_207_TICKS);
    if (quest.getStage(player) === STAGE_READ_DIARY) {
      quest.setStage(player, STAGE_MADE_SERUM);
    }
  }

  /** Pyre logs, serum 207 and sanctifying: a new use of any ends the one still running. */
  function endMaking(player) {
    TaskManager.cancelTasks(player.getIndex());
    if (player.getAttribute(ACTION_ATTRIBUTE)?.kind === ACTION_SANCTIFY) player.setAttribute(ACTION_ATTRIBUTE, null);
  }

  /** Ashes finish serum 207; sacred oil turns logs into pyre logs. */
  function handleItemOnItem(event) {
    const { player } = event;
    const used = event.usedItemId;
    const withId = event.usedWithItemId;
    const pair = [used, withId];

    if (
      pair.includes(ItemIdentifiers.ASHES) &&
      pair.includes(ItemIdentifiers.TARROMIN_POTION_UNF_)
    ) {
      if (quest.getStage(player) < STAGE_READ_DIARY) return;
      event.handled = true;
      // Wiki (Serum 207): level 15 Herblore (boostable), 50 XP, a 3-dose serum. rsprox_transcripts/227/01846.txt:
      // ashes on the tarromin vial in slot 9 -> "You make serum 207." (spam), mort_serum3 in slot 9, the ashes' slot
      // emptied, human_herbing_vial, synth 2608 and a Herblore XP drop.
      if (player.getSkillManager().getCurrentLevel(Skill.HERBLORE) < SERUM_207_LEVEL) {
        // The Herblore skill's combine refusal: a messagebox with its mesbox chat line.
        Herblore.mesbox(player, `You need a Herblore level of ${SERUM_207_LEVEL} to combine those.`);
        return;
      }
      const inventory = player.getInventory();
      const slotOf = (id, clicked) => (inventory.forSlot(clicked)?.getId?.() === id ? clicked : inventory.getSlotForItemId(id));
      const vialSlot = slotOf(ItemIdentifiers.TARROMIN_POTION_UNF_, used === ItemIdentifiers.TARROMIN_POTION_UNF_ ? event.usedItemSlot : event.usedWithItemSlot);
      const ashesSlot = slotOf(ItemIdentifiers.ASHES, used === ItemIdentifiers.ASHES ? event.usedItemSlot : event.usedWithItemSlot);
      endMaking(player);
      // One at a time: used again while the last one is being made, it goes on every 3 ticks from that one.
      const wait = (nextMake.get(player) ?? -1) - api.core.World.getProcessCycle();
      if (wait <= 0) makeSerum207(player, vialSlot, ashesSlot);
      // Wiki (Serum 207): no Make-X, it carries on until the vials or ashes run out, 0 then 2 then every 3 ticks
      // (rsprox 227/01846: the second "You make serum 207." two ticks on, into vial slot 10 with the ashes of slot 12).
      // A player-keyed task, so a walk or another use stops it.
      let tick = 0;
      let next = wait > 0 ? wait : wait === 0 ? SERUM_207_TICKS : 2;
      api.core.TaskManager.submit(new (class extends api.core.Task {
        constructor() { super(1, player.getIndex(), false); }
        execute() {
          if (!player.isRegistered() || player.getHitpoints() <= 0) { this.stop(); return; }
          if (++tick < next) return;
          next += SERUM_207_TICKS;
          const vial = inventory.getSlotForItemId(ItemIdentifiers.TARROMIN_POTION_UNF_);
          const ashes = inventory.getSlotForItemId(ItemIdentifiers.ASHES);
          if (vial < 0 || ashes < 0 || player.getSkillManager().getCurrentLevel(Skill.HERBLORE) < SERUM_207_LEVEL) {
            this.stop();
            return;
          }
          makeSerum207(player, vial, ashes);
        }
      })());
      return;
    }

    const oilFirst = SACRED_OIL_ITEM_IDS.includes(used);
    const oilId = oilFirst ? used : withId;
    const logId = oilFirst ? withId : used;
    const recipe = PYRE_LOG_RECIPES.get(logId);
    if (!recipe || !SACRED_OIL_ITEM_IDS.includes(oilId)) return;

    const inventory = player.getInventory();
    const oil = oilFirst ? event.usedItem : event.usedWithItem;
    const log = oilFirst ? event.usedWithItem : event.usedItem;
    const oilSlot = oilFirst ? event.usedItemSlot : event.usedWithItemSlot;
    const logSlot = oilFirst ? event.usedWithItemSlot : event.usedItemSlot;
    if (inventory.forSlot(oilSlot) !== oil || inventory.forSlot(logSlot) !== log) return;
    if (oil.getId() !== oilId || log.getId() !== logId || oil.getAmount() !== 1 || log.getAmount() !== 1) return;

    event.handled = true;
    endMaking(player);
    if (quest.getStage(player) < STAGE_CREATED_SACRED_OIL) {
      player.sendMessage("This sacred oil doesn't seem fresh. You should make your own.");
      return;
    }
    if (doseCount(oilId, SACRED_OIL_ITEM_IDS) < recipe.doses) {
      player.sendMessage(`This needs ${recipe.doses} doses of sacred oil.`);
      return;
    }
    const most = makeablePyreLogs(player, logId, recipe);
    if (most <= 1) {
      makeAllPyreLogs(player, logId, recipe, 1, oilSlot, logSlot);
      return;
    }
    player.getPacketSender().sendCreationMenu(new api.core.CreationMenu("How many would you like to make?", [recipe.product], {
      execute: (itemId, amount) => makeAllPyreLogs(player, logId, recipe, Math.min(amount, most), oilSlot, logSlot),
    }, { maxAmount: most }));
  }

  /** The slots of the vials with enough oil for one of these logs; a log never takes from two vials (ours). */
  function oilSlots(player, recipe) {
    return player.getInventory().getItems().flatMap((item, slot) => item && SACRED_OIL_ITEM_IDS.includes(item.getId())
      && doseCount(item.getId(), SACRED_OIL_ITEM_IDS) >= recipe.doses ? [slot] : []);
  }

  function makeablePyreLogs(player, logId, recipe) {
    const inventory = player.getInventory();
    const fromOil = oilSlots(player, recipe)
      .reduce((sum, slot) => sum + Math.floor(doseCount(inventory.forSlot(slot).getId(), SACRED_OIL_ITEM_IDS) / recipe.doses), 0);
    return Math.min(inventory.getAmount(logId), fromOil);
  }

  /**
   * The menu's amount, one every 4 ticks (Wiki, Sacred oil; the menu is from 31 July 2024). The clicked vial and logs go
   * first. No recording shows the menu, so the first coming with its answer is ours, as a single one comes with the click;
   * either waits only when the last log was made less than 4 ticks ago.
   */
  function makeAllPyreLogs(player, logId, recipe, amount, firstOil, firstLog) {
    const inventory = player.getInventory();
    // Keyed to the player's action: a walk or another use of the oil stops it.
    const goOn = (ticks, left, oilAt, logAt) => api.core.TaskManager.submit(new api.core.CountdownTask(player.getIndex(), ticks, () => {
      if (player.isRegistered() && player.getHitpoints() > 0) make(left, oilAt, logAt);
    }));
    const make = (left, oilAt, logAt) => {
      const vials = oilSlots(player, recipe);
      const oilSlot = vials.includes(oilAt) ? oilAt : vials[0];
      const logSlot = inventory.forSlot(logAt)?.getId() === logId ? logAt : inventory.getSlotForItemId(logId);
      if (oilSlot === undefined || logSlot < 0) return;
      makePyreLogs(player, oilSlot, logSlot, recipe);
      nextMake.set(player, api.core.World.getProcessCycle() + PYRE_LOG_TICKS);
      if (left > 1) goOn(PYRE_LOG_TICKS, left - 1, oilSlot, logSlot);
    };
    endMaking(player);
    const wait = (nextMake.get(player) ?? 0) - api.core.World.getProcessCycle();
    if (wait > 0) goOn(wait, amount, firstOil, firstLog);
    else make(amount, firstOil, firstLog);
  }

  function makePyreLogs(player, oilSlot, logSlot, recipe) {
    const inventory = player.getInventory();
    const oil = inventory.forSlot(oilSlot);
    const log = inventory.forSlot(logSlot);
    const remaining = doseCount(oil.getId(), SACRED_OIL_ITEM_IDS) - recipe.doses;
    const logName = log.getDefinition().getName().toLowerCase();
    oil.setId(SACRED_OIL_ITEM_IDS[SACRED_OIL_ITEM_IDS.length - remaining] ?? ItemIdentifiers.VIAL);
    inventory.deleteAtSlot(logSlot, 1, false);
    inventory.add(new api.core.Item(recipe.product, 1, log.getMeta()), true);
    player.getSkillManager().addExperiences(Skill.FIREMAKING, recipe.doses * PYRE_XP_PER_DOSE);
    player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, `You use the sacred oil on the ${logName} and get ${logName.replace(/logs$/, "pyre logs")}.`);
    player.getPacketSender().sendSound(OIL_POUR_SOUND, 1, 0);
    if (quest.getStage(player) < STAGE_CREATED_PYRE_LOGS) {
      quest.setStage(player, STAGE_CREATED_PYRE_LOGS);
    }
  }

  /** Materials repair the temple; sacred flame oil; logs and remains on the pyre. */
  function handleItemOnObject(event) {
    const { player, itemId, objectId } = event;
    if (TEMPLE_WALL_OBJECT_IDS.has(objectId)) {
      event.handled = true;
      repairTemple(player);
      return;
    }
    if (ALTAR_OBJECT_IDS.has(objectId) && OLIVE_TO_SACRED.has(itemId)) {
      event.handled = true;
      sanctifyOil(player);
      return;
    }
    if (ALTAR_OBJECT_IDS.has(objectId) && itemId === ItemIdentifiers.TINDERBOX) {
      event.handled = true;
      lightAltar(player);
      return;
    }
    if (ALTAR_OBJECT_IDS.has(objectId) && SERUM_207_ITEM_IDS.includes(itemId)) {
      event.handled = true;
      sanctifySerum(player);
    }
  }

  /**
   * Runs `step` every `ticks` until it returns false, the player walks away or logs out, or
   * another loop replaces it. The first one waits out what is left of the last thing made.
   */
  function repeatAction(player, ticks, step, kind) {
    const token = { kind, start: player.getLocation().clone() };
    player.setAttribute(ACTION_ATTRIBUTE, token);
    const run = () => {
      if (!isOnline(player) || player.getAttribute(ACTION_ATTRIBUTE) !== token) return;
      // The dying neither build nor sanctify.
      if (player.getHitpoints?.() <= 0) {
        player.setAttribute(ACTION_ATTRIBUTE, null);
        return;
      }
      if (!player.getLocation().equals(token.start)) {
        player.setAttribute(ACTION_ATTRIBUTE, null);
        return;
      }
      const cycle = api.core.World.getProcessCycle();
      const wait = (nextMake.get(player) ?? 0) - cycle;
      if (wait > 0) {
        later(wait, run);
        return;
      }
      if (step() === false) {
        player.setAttribute(ACTION_ATTRIBUTE, null);
        return;
      }
      nextMake.set(player, cycle + ticks);
      later(ticks, run);
    };
    run();
  }

  function hammerBoost(player) {
    if (held(player, ItemIdentifiers.FLAMTAER_HAMMER)) return FLAMTAER_HAMMER_BOOST;
    if (holdsHammer(api.core, player)) return 0;
    return null;
  }

  function wearingBracelet(player) {
    return player.getEquipment?.()?.get?.(Equipment.HANDS_SLOT)?.getId?.() ===
      ItemIdentifiers.FLAMTAER_BRACELET;
  }

  function braceletCharges(player) {
    const saved = Number(player.getAttribute(BRACELET_CHARGES_ATTRIBUTE));
    return Number.isInteger(saved) && saved > 0 && saved <= FLAMTAER_BRACELET_CHARGES ? saved : FLAMTAER_BRACELET_CHARGES;
  }

  /**
   * One bracelet charge for a build it helps with; Wiki: it disappears after 80. Capture 1846 words each:
   * spam down to 2 left, then a red game message for the last charge and the crumble.
   */
  function useBraceletCharge(player) {
    const left = braceletCharges(player) - 1;
    const prefix = "Your Flamtaer bracelet helps you build the temple quicker.";
    if (left > 1) {
      player.setAttribute(BRACELET_CHARGES_ATTRIBUTE, left);
      player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, `${prefix} It has ${left} charges left.`);
      return;
    }
    if (left === 1) {
      player.setAttribute(BRACELET_CHARGES_ATTRIBUTE, left);
      player.sendMessage(`${prefix} <col=ff0000>It has 1 charge left.</col>`);
      return;
    }
    player.setAttribute(BRACELET_CHARGES_ATTRIBUTE, FLAMTAER_BRACELET_CHARGES);
    const equipment = player.getEquipment();
    equipment.set?.(Equipment.HANDS_SLOT, new api.core.Item(-1));
    equipment.refreshItems?.();
    player.sendMessage(`${prefix} <col=ff0000>It then crumbles to dust.</col>`);
  }

  /** Check, carried or worn: capture 1846's line, lower-case name included. */
  function checkBracelet({ player, item }) {
    if (item?.getId?.() !== ItemIdentifiers.FLAMTAER_BRACELET) return false;
    const left = braceletCharges(player);
    player.sendMessage(`Your flamtaer bracelet has ${left} charge${left === 1 ? "" : "s"} left.`);
  }

  function showBraceletStatement(player, text) {
    const { DialogueChainBuilder, ItemStatementDialogue } = api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new ItemStatementDialogue(0, ItemIdentifiers.FLAMTAER_BRACELET, text),
    ));
  }

  /** Confirmed Break: the bracelet is looked up again, since the menu may have stayed open. */
  function shatterBracelet(player, bracelet) {
    const inventory = player.getInventory();
    const slot = inventory.getItems().indexOf(bracelet);
    if (slot < 0 || inventory.getItems()[slot]?.getId?.() !== ItemIdentifiers.FLAMTAER_BRACELET) return;
    inventory.deleteAtSlot(slot, 1);
    player.setAttribute(BRACELET_CHARGES_ATTRIBUTE, FLAMTAER_BRACELET_CHARGES);
    showBraceletStatement(player,
      `The bracelet shatters. Your next flamtaer bracelet will start afresh from ${FLAMTAER_BRACELET_CHARGES} charges.`);
  }

  /**
   * Inventory Break (Wiki options): a full bracelet is refused; a used one asks, then shatters. No
   * recording has it: the flow is the recorded ring of recoil's (1001536) and amulet of chemistry's (4211).
   */
  function breakBracelet({ player, item, interfaceId }) {
    if (item?.getId?.() !== ItemIdentifiers.FLAMTAER_BRACELET || interfaceId === Equipment.INVENTORY_INTERFACE_ID) return false;
    const left = braceletCharges(player);
    if (left >= FLAMTAER_BRACELET_CHARGES) {
      showBraceletStatement(player, "The bracelet is fully charged. There would be no point in breaking it.");
      return;
    }
    const { DialogueChainBuilder, OptionDialogue } = api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new OptionDialogue(0, {
        executeOption(option) {
          player.getPacketSender().sendInterfaceRemoval();
          if (Number(option) === 1) shatterBracelet(player, item);
        },
      }, "Break the bracelet.", "Cancel.").setTitle(`Status: ${left} charge${left === 1 ? "" : "s"} left.`),
    ));
  }

  function materialAmount(player, itemId) {
    const request = { player, itemId, amount: player.getInventory().getAmount(itemId) };
    api.emitCustomEvent("storage:amount", request);
    return request.amount;
  }

  /** Takes the inventory's share first, then a carried Flamtaer bag's (Wiki: used in place). */
  function takeMaterial(player, itemId, amount, containers = true) {
    const inventory = player.getInventory();
    const fromInventory = Math.min(amount, inventory.getAmount(itemId));
    if (fromInventory > 0) inventory.deleteNumber(itemId, fromInventory);
    const left = amount - fromInventory;
    if (left <= 0) return true;
    if (!containers) return false;
    const request = { player, itemId, amount: left, taken: 0 };
    api.emitCustomEvent("storage:take", request);
    return request.taken >= left;
  }

  function setsInInventory(player) {
    // Only the bag stores building materials; planks count from the inventory (Wiki: the bag
    // takes timber beams, not planks).
    const timber = materialAmount(player, ItemIdentifiers.TIMBER_BEAM) +
      player.getInventory().getAmount(ItemIdentifiers.PLANK);
    return Math.min(
      materialAmount(player, ItemIdentifiers.LIMESTONE_BRICK),
      timber,
      Math.floor(materialAmount(player, ItemIdentifiers.SWAMP_PASTE) / 5)
    );
  }

  const canAddSet = (player) => unitsOf(player) < RESOURCE_UNITS_FULL && setsInInventory(player) > 0;

  /** One set of materials into the pool. */
  function addSet(player) {
    const inventory = player.getInventory();
    const timberId = inventory.getAmount(ItemIdentifiers.TIMBER_BEAM) > 0
      ? ItemIdentifiers.TIMBER_BEAM
      : inventory.getAmount(ItemIdentifiers.PLANK) > 0
        ? ItemIdentifiers.PLANK
        : ItemIdentifiers.TIMBER_BEAM;
    if (takeMaterial(player, ItemIdentifiers.LIMESTONE_BRICK, 1)
      && takeMaterial(player, timberId, 1, timberId !== ItemIdentifiers.PLANK)
      && takeMaterial(player, ItemIdentifiers.SWAMP_PASTE, 5)) {
      player.setAttribute(FULL_POOL_WARNED_ATTRIBUTE, false);
      setUnits(player, unitsOf(player) + RESOURCE_UNITS_PER_SET);
    }
  }

  /** A build on the fully repaired temple is enough, whatever the sanctity (ea271680 t23, 5da7a057 t29: at 0%). */
  function checkAltarUnlock(player) {
    if (
      templeRepaired >= 100 &&
      quest.getStage(player) >= STAGE_REBUILD_TEMPLE &&
      quest.getStage(player) < STAGE_CAN_LIGHT_ALTAR
    ) {
      quest.setStage(player, STAGE_CAN_LIGHT_ALTAR);
      player.sendMessage("You are now allowed to light the holy fire altar.");
    }
  }

  /** What a build takes of the pool. */
  function buildUnits(player, boost) {
    const most = Math.floor((player.getSkillManager().getCurrentLevel(Skill.CRAFTING) + boost) / 2);
    return Math.min(unitsOf(player), Math.max(BUILD_UNITS_LEAST, Math.floor(Math.random() * (most + 1))));
  }

  /** One attempt; false ends the building. */
  function attemptBuild(player) {
    lastBuildTick = templeTicks;
    lastAttempt.set(player, api.core.World.getProcessCycle());
    const boost = hammerBoost(player);
    if (boost === null) {
      player.sendMessage("You need a hammer to repair this temple.");
      return false;
    }
    const adding = canAddSet(player);
    if (unitsOf(player) < BUILD_UNITS_LEAST && !adding) {
      player.sendMessage("You have run out of building resources.");
      return false;
    }
    if (Math.random() >= BUILD_CHANCE) return true;
    // Only a build takes a set, and the first one moves the quest, not the click (ea271680 t20-t23, 5da7a057 t26-t29).
    // A full pool takes no set and says so once, then nothing until a set goes in again; a failed attempt says nothing
    // (rsprox 1846 t9163, t9235, t9239). Ours: only with a set to put in (the recorded builder had them).
    if (adding) addSet(player);
    else if (setsInInventory(player) > 0 && !player.getAttribute(FULL_POOL_WARNED_ATTRIBUTE)) {
      player.sendMessage(FULL_POOL_MESSAGE);
      player.setAttribute(FULL_POOL_WARNED_ATTRIBUTE, true);
    }
    if (unitsOf(player) < BUILD_UNITS_LEAST) return true;
    if (quest.getStage(player) < STAGE_REBUILD_TEMPLE) quest.setStage(player, STAGE_REBUILD_TEMPLE);
    const units = buildUnits(player, boost);
    setUnits(player, unitsOf(player) - units);
    addRepair(units);
    player.getSkillManager().addExperiences(Skill.CRAFTING, units / 2);
    let gain = units * 10 / BUILD_UNITS_PER_SANCTITY_PERCENT;
    if (wearingBracelet(player) && Math.random() < FLAMTAER_BRACELET_CHANCE) {
      gain *= FLAMTAER_BRACELET_SANCTITY;
      useBraceletCharge(player);
    }
    setSanctity(player, sanctityOf(player) + gain);
    checkAltarUnlock(player);
    return true;
  }

  /** Nobody builds on the way out: the Ectophial's pour only holds movement, and the home teleport's cast not even that. */
  function mayBuild(player, start) {
    return isOnline(player) && !(player.getHitpoints?.() <= 0) && !player.isTeleportingReturn?.()
      && !player.getMovementQueue?.()?.isMovementBlocked?.() && !isCasting(player)
      && player.getLocation().equals(start);
  }

  /** A tick of building. The task is the player's own, so a walk or another click stops it. */
  function buildTick(player, token) {
    if (player.getAttribute(ACTION_ATTRIBUTE) !== token) return;
    if (!mayBuild(player, token.start)) {
      player.setAttribute(ACTION_ATTRIBUTE, null);
      return;
    }
    const attempt = token.ticks >= BUILD_FIRST_ATTEMPT && (token.ticks - BUILD_FIRST_ATTEMPT) % BUILD_ATTEMPT_TICKS === 0;
    if (token.ticks >= BUILD_LASTS || (attempt && !attemptBuild(player))) {
      player.setAttribute(ACTION_ATTRIBUTE, null);
      player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
      return;
    }
    player.performAnimation(new Animation(BUILD_ANIMATION, BUILD_ANIMATION_DELAY));
    token.ticks++;
    token.cycle = api.core.World.getProcessCycle();
    nextBuildTick(player, token);
  }

  /** Whatever stops the building's last task (a walk, a click, its end) lets the player fight back again. */
  class BuildTask extends CountdownTask {
    stop() {
      super.stop();
      this.stopped();
    }
  }

  /** Only the last one asked for runs, so a second click in the same tick does not build twice as fast. */
  function nextBuildTick(player, token) {
    const next = new BuildTask(player.getIndex(), 1, () => {
      if (token.next === next) buildTick(player, token);
    });
    next.stopped = () => {
      if (token.next === next) player.setFlag?.(NO_RETALIATE_FLAG, false);
    };
    token.next = next;
    player.setFlag?.(NO_RETALIATE_FLAG);
    TaskManager.submit(next);
  }

  /** An item, an attack or a full stop (View equipment stats) ends the building: a click after it starts afresh. */
  function interactionCleared({ player }) {
    if (player.getAttribute(ACTION_ATTRIBUTE)?.kind === ACTION_REPAIR) player.setAttribute(ACTION_ATTRIBUTE, null);
  }

  /** Repair or Reinforce: builds until the time or the resources are up, or the player does something else. */
  function repairTemple(player) {
    if (quest.getStage(player) < STAGE_ULSQUIRE_TEMPLE) {
      player.sendMessage("You're not sure how you would go about fixing this.");
      return;
    }
    if (hammerBoost(player) === null) {
      player.sendMessage("You need a hammer to repair this temple.");
      return;
    }
    if (player.getSkillManager().getCurrentLevel(Skill.CRAFTING) < REPAIR_CRAFTING_LEVEL) {
      player.sendMessage(`You need a Crafting level of ${REPAIR_CRAFTING_LEVEL} to repair this temple.`);
      return;
    }
    if (unitsOf(player) < BUILD_UNITS_LEAST && !canAddSet(player)) {
      player.sendMessage(REPAIR_MATERIALS_MESSAGE);
      return;
    }
    if (!mayBuild(player, player.getLocation())) return;
    showHud(player);
    const active = player.getAttribute(ACTION_ATTRIBUTE);
    if (active?.kind === ACTION_REPAIR && player.getLocation().equals(active.start)
        && api.core.World.getProcessCycle() - active.cycle <= 1) {
      // A wall clicked again while building must not roll sooner: the attempts keep their pace, and the time starts over.
      if (active.ticks > BUILD_FIRST_ATTEMPT) {
        active.ticks = BUILD_FIRST_ATTEMPT + ((active.ticks - BUILD_FIRST_ATTEMPT) % BUILD_ATTEMPT_TICKS);
      }
      nextBuildTick(player, active);
      return;
    }
    // Started afresh on the tick of an attempt, the next one still comes 4 ticks after it.
    const ticks = lastAttempt.get(player) === api.core.World.getProcessCycle() ? BUILD_FIRST_ATTEMPT - BUILD_ATTEMPT_TICKS : 0;
    const token = { kind: ACTION_REPAIR, start: player.getLocation().clone(), ticks, cycle: 0 };
    player.setAttribute(ACTION_ATTRIBUTE, token);
    buildTick(player, token);
  }

  function sanctifyGate(player, item) {
    if (quest.getStage(player) < STAGE_CAN_LIGHT_ALTAR) {
      player.sendMessage(
        "You need to have repaired or reinforced the walls of the temple before you can use the sacred flame."
      );
      return false;
    }
    if (!altarLit) {
      player.sendMessage(`The fire altar needs to be lit before you can sanctify ${item}.`);
      return false;
    }
    return true;
  }

  /** Every vial put in the flame: the reach and the pour. */
  function pour(player) {
    player.performAnimation(new api.core.Animation(SANCTIFY_ANIMATION));
    player.getPacketSender().sendSound(OIL_POUR_SOUND, 1, 0);
  }

  function showBox(player, box) {
    player.getDialogueManager().startDialogues(new api.core.DialogueChainBuilder().add(box));
  }

  const doseCount = (itemId, chain) => 4 - chain.indexOf(itemId);

  /** Serum 207 placed in the sacred flame becomes serum 208: 20% needed, 5% a dose. */
  function sanctifySerumOnce(player) {
    const inventory = player.getInventory();
    for (const [serumId, permanentId] of SERUM_207_TO_208) {
      const slot = inventory.getSlotForItemId(serumId);
      if (slot < 0) continue;
      // Wiki (Serum 208): 15 Herblore, boostable. The words are ours.
      if (player.getSkillManager().getCurrentLevel(Skill.HERBLORE) < SERUM_207_LEVEL) {
        player.sendMessage(`You need a Herblore level of ${SERUM_207_LEVEL} to make serum 208.`);
        return "refused";
      }
      const cost = doseCount(serumId, SERUM_207_ITEM_IDS) * SERUM_COST_TENTHS_PER_DOSE;
      if (sanctityOf(player) < Math.max(SERUM_MIN_SANCTITY_TENTHS, cost)) {
        showBox(player, new api.core.StatementDialogue(0, SERUM_SANCTITY_MESSAGE));
        return "refused";
      }
      inventory.setItem(slot, new api.core.Item(permanentId, 1)).refreshItems();
      setSanctity(player, sanctityOf(player) - cost);
      player.setAttribute(MADE_PERM_SERUM_ATTRIBUTE, true);
      setMulti(player);
      pour(player);
      // Live's box shows the 3-dose serum 207 whatever the vial's doses (two of them in ea271680 t219).
      showBox(player, new api.core.ItemStatementDialogue(0, ItemIdentifiers.SERUM_207_3_, SERUM_SANCTIFIED_MESSAGE));
      return "done";
    }
    return "none";
  }

  /** Olive oil becomes sacred oil: 10% needed, 0.9% a dose. */
  function sanctifyOilOnce(player) {
    const inventory = player.getInventory();
    for (const [oilId, sacredId] of OLIVE_TO_SACRED) {
      const slot = inventory.getSlotForItemId(oilId);
      if (slot < 0) continue;
      const cost = doseCount(oilId, OLIVE_OIL_ITEM_IDS) * OIL_COST_TENTHS_PER_DOSE;
      if (sanctityOf(player) < Math.max(OIL_MIN_SANCTITY_TENTHS, cost)) return "sanctity";
      inventory.setItem(slot, new api.core.Item(sacredId, 1)).refreshItems();
      setSanctity(player, sanctityOf(player) - cost);
      pour(player);
      player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, "You carefully sanctify the oil in the sacred flame.");
      if (quest.getStage(player) < STAGE_CREATED_SACRED_OIL) {
        quest.setStage(player, STAGE_CREATED_SACRED_OIL);
      }
      return "done";
    }
    return "none";
  }

  /** Wiki (31 July 2024): sanctifying carries on through the rest of the vials. */
  function sanctifyLoop(player, steps) {
    endMaking(player);
    const vials = steps.includes(sanctifyOilOnce) ? [...OLIVE_TO_SACRED.keys(), ...SERUM_207_ITEM_IDS] : SERUM_207_ITEM_IDS;
    if (!vials.some((id) => held(player, id))) {
      player.sendMessage("You have nothing to sanctify.");
      return;
    }
    repeatAction(player, SANCTIFY_TICKS, () => {
      if (!altarLit) return false;
      for (const step of steps) {
        const result = step(player);
        if (result === "done") return true;
        if (result === "refused") return false;
        if (result === "sanctity") {
          showBox(player, new api.core.StatementDialogue(0, OIL_SANCTITY_MESSAGE));
          return false;
        }
      }
      return false;
    }, ACTION_SANCTIFY);
  }

  function sanctifySerum(player) {
    if (sanctifyGate(player, "the serum")) sanctifyLoop(player, [sanctifySerumOnce]);
  }

  /** Olive oil on the flame: all the oil, then on to the serum 207 (both recordings). */
  function sanctifyOil(player) {
    if (sanctifyGate(player, "oil")) sanctifyLoop(player, [sanctifyOilOnce, sanctifySerumOnce]);
  }

  /** The lit altar's left-click Use: olive oil first, then serum 207. */
  function useAltar(player) {
    if (sanctifyGate(player, "anything")) sanctifyLoop(player, [sanctifyOilOnce, sanctifySerumOnce]);
  }

  function installAltar({ regionId }) {
    if (regionId !== FLAMTAER_REGION_ID || templeRegionLoaded) return;
    templeRegionLoaded = true;
    startTempleTask();
    wallStep = 0;
    refreshWalls();
    refreshAltar();
  }

  function lightAltar(player) {
    if (quest.getStage(player) < STAGE_CAN_LIGHT_ALTAR) {
      player.sendMessage(
        "You need to have repaired or reinforced the walls of the temple before you can light the sacred flame."
      );
      return;
    }
    if (!altarHoldsFlame()) {
      player.sendMessage("The temple needs to be repaired before the fire altar can be lit.");
      return;
    }
    if (!held(player, ItemIdentifiers.TINDERBOX)) {
      player.sendMessage("You need a tinderbox to light the fire altar.");
      return;
    }
    if (altarLit) {
      player.sendMessage("The fire altar is already lit.");
      return;
    }
    // A build or a sanctify loop ends here.
    player.setAttribute(ACTION_ATTRIBUTE, null);
    player.getPacketSender().sendTypedMessage(ChatType.SPAM, "You attempt to light the fire altar.");
    attemptAltarLight(player, player.getLocation().clone());
  }

  /** Below 90% repair a flame would go out at once, so it cannot be lit. */
  function altarHoldsFlame() {
    return altarRestored && templeRepaired >= ALTAR_GOES_OUT_BELOW;
  }

  function mayLightAltar(player, start) {
    return isOnline(player) && player.getLocation().equals(start) && !(player.getHitpoints?.() <= 0)
      && !player.isTeleportingReturn?.() && altarHoldsFlame() && !altarLit && held(player, ItemIdentifiers.TINDERBOX);
  }

  /** The task is the player's own, so another click, a step or a fight ends the attempt. */
  function attemptAltarLight(player, start) {
    player.performAnimation(new Animation(ALTAR_LIGHT_ANIMATION, ALTAR_LIGHT_ANIMATION_DELAY));
    TaskManager.submit(new CountdownTask(player.getIndex(), ALTAR_LIGHT_TICKS, () => {
      if (mayLightAltar(player, start)) igniteAltar(player);
    }));
  }

  /** The one whose flame it is gets the experience: once a flame, and only for one that burns. */
  function igniteAltar(player) {
    altarLit = true;
    refreshAltar();
    altarSounds([ALTAR_LIT_SOUND]);
    const flame = {};
    altarFlame = flame;
    later(ALTAR_FLAME_TICKS, () => burnOut(flame));
    player.sendMessage("You light the temple fire.");
    player.getSkillManager().addExperiences(Skill.FIREMAKING, ALTAR_LIGHT_XP);
  }

  /** The minigame's funeral pyres (minigames/ShadesOfMortton.plugin.js) bring the quest's two steps. */
  function pyreLogsPlaced({ player }) {
    const stage = player ? quest.getStage(player) : 0;
    if (stage >= STAGE_CREATED_PYRE_LOGS && stage < STAGE_LOGS_ON_PYRE) quest.setStage(player, STAGE_LOGS_ON_PYRE);
  }

  /** At the fire, 4 ticks before the reward (rsprox.com ea2716803db74e4eaff10031ee015b01 t273). */
  function cremated({ player }) {
    const stage = player ? quest.getStage(player) : 0;
    if (stage >= STAGE_CREATED_PYRE_LOGS && stage < STAGE_LIT_PYRE) quest.setStage(player, STAGE_LIT_PYRE);
  }

  /** The diary shelf and the smashed table of Herbi Flax's house. */
  function handleObjectInteraction(event) {
    const { player, objectId } = event;
    if (objectId === ObjectIdentifiers.FIRE_ALTAR && event.clickType === 1) {
      event.handled = true;
      lightAltar(player);
      return;
    }
    if (objectId === ObjectIdentifiers.FLAMING_FIRE_ALTAR && event.clickType === 1) {
      event.handled = true;
      useAltar(player);
      return;
    }
    if (TEMPLE_WALL_OBJECT_IDS.has(objectId) && event.clickType === 1) {
      event.handled = true;
      repairTemple(player);
      return;
    }
    if (objectId === SHELF_OBJECT_ID) {
      event.handled = true;
      if (held(player, DIARY_ITEM_ID)) {
        player.sendMessage("You find nothing useful here.");
        return;
      }
      if (freeSlots(player) < 1) {
        player.sendMessage("There's a book on the shelf but you don't have room to take it.");
        return;
      }
      player.getInventory().adds(DIARY_ITEM_ID, 1);
      showBox(player, new api.core.ItemStatementDialogue(0, DIARY_ITEM_ID, "You find an interesting looking book on the shelf."));
      return;
    }
    if (objectId === SMASHED_TABLE_OBJECT_ID) {
      event.handled = true;
      if (player.getAttribute(TABLE_SEARCHED_ATTRIBUTE)) {
        player.sendMessage("You search the table but find nothing.");
        return;
      }
      if (freeSlots(player) < 3) {
        player.sendMessage(
          "You see three herbs inside, but you don't have enough inventory space to take them."
        );
        return;
      }
      player.setAttribute(TABLE_SEARCHED_ATTRIBUTE, true);
      player.getInventory().adds(ItemIdentifiers.GRIMY_TARROMIN, 2);
      player.getInventory().adds(ItemIdentifiers.GRIMY_ROGUES_PURSE, 1);
      showBox(player, new api.core.DoubleItemStatementDialogue(0, ItemIdentifiers.GRIMY_TARROMIN, ItemIdentifiers.GRIMY_ROGUES_PURSE,
        "You find a selection of herbs."));
    }
  }

  function handleLogin({ player }) {
    // The old completion value was 100; native rev-227 uses 85.
    if (quest.getStage(player) > STAGE_COMPLETE) quest.setStage(player, STAGE_COMPLETE);
    refreshQuestList(player);
    // Wiki: sanctity is lost on logout.
    player.setAttribute(SANCTITY_TENTHS_ATTRIBUTE, 0);
    // Flags are saved: a save made in the middle of a repair has it.
    player.setFlag?.(NO_RETALIATE_FLAG, false);
    hudShown.delete(player);
    syncTemple(player);
    cure.login(player);
    setMulti(player);
    startTempleTask();
  }

  api.persistAttribute(KILLS_ATTRIBUTE);
  api.persistAttribute(MET_ULSQUIRE_ATTRIBUTE);
  api.persistAttribute(MET_RAZMIRE_ATTRIBUTE);
  api.persistAttribute(OLIVE_OIL_ATTRIBUTE);
  api.persistAttribute(TABLE_SEARCHED_ATTRIBUTE);
  // Retired keys from older saves (temple repair is world-wide and sanctity is not saved).
  api.persistAttribute(TEMPLE_REPAIRED_ATTRIBUTE, 0);
  api.persistAttribute(TEMPLE_SANCTITY_ATTRIBUTE, 0);
  api.persistAttribute(TEMPLE_RESOURCES_ATTRIBUTE, 0);
  api.persistAttribute(BRACELET_CHARGES_ATTRIBUTE, FLAMTAER_BRACELET_CHARGES);
  api.persistAttribute(PERM_ULSQUIRE_ATTRIBUTE, false);
  api.persistAttribute(PERM_RAZMIRE_ATTRIBUTE, false);
  api.persistAttribute(MULTI_ATTRIBUTE);
  api.persistAttribute(TOLD_LAIR_ATTRIBUTE, false);
  api.persistAttribute(APOTHECARY_ATTRIBUTE, false);
  api.persistAttribute(FULL_POOL_WARNED_ATTRIBUTE, false);
  api.persistAttribute(OWED_ATTRIBUTE, null);
  api.persistAttribute(MADE_PERM_SERUM_ATTRIBUTE, false);

  quest = registerQuest(api, {
    key: "shades_of_mortton",
    name: "Shades of Mort'ton",
    varpId: VARP_SHADES_OF_MORTTON,
    startedValue: STAGE_READ_DIARY,
    completionValue: STAGE_COMPLETE,
    questPoints: 3,
    xpRewards: [
      { skillId: Skill.CRAFTING.getIndex(), amount: 2000, label: "Crafting" },
      { skillId: Skill.HERBLORE.getIndex(), amount: 2000, label: "Herblore" },
    ],
    // The scroll and jingle: local 1003264 t1218; also rsprox.com ea271680 t407 and 9e40ac5d t149, which have the key's place.
    scrollItemId: ItemIdentifiers.SILVER_KEY_PURPLE,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    completionJingleId: 154,
    completionJingleLengthMs: 5869,
    buildJournal,
    onReward: grantReward,
  });

  const attributes = {
    metRazmire: MET_RAZMIRE_ATTRIBUTE, curedRazmire: CURED_RAZMIRE_ATTRIBUTE, permRazmire: PERM_RAZMIRE_ATTRIBUTE,
    metUlsquire: MET_ULSQUIRE_ATTRIBUTE, curedUlsquire: CURED_ULSQUIRE_ATTRIBUTE, permUlsquire: PERM_ULSQUIRE_ATTRIBUTE,
    oliveOil: OLIVE_OIL_ATTRIBUTE, toldLair: TOLD_LAIR_ATTRIBUTE, apothecaryTrained: APOTHECARY_ATTRIBUTE,
  };
  const cure = createCure(api, { stage: (player) => quest.getStage(player), setMulti, STAGE_READ_DIARY, STAGE_MADE_SERUM, attributes });
  const talk = createTalk(api, {
    quest: () => quest, cure, setMulti, attributes, countRemains: remainingCount, takeRemains: removeRemains,
    store: (player, which) => api.core.ShopManager.open(player, which === GENERAL ? RAZMIRE_GENERAL_STORE : RAZMIRE_BUILDERS_STORE, true),
  });
  api.onPlayerLogout(({ player }) => { cure.logout(player); });
  for (const person of cure.PEOPLE) {
    api.onNpcInteraction(person.name, { "Talk-to": talk.talkTo });
    api.onNpcInteraction(person.afflictedName, { "Talk-to": talk.talkTo });
  }
  api.onNpcInteraction("Razmire Keelgan", {
    "Trade-General-Store": talk.tradeWith(GENERAL),
    "Trade-Builders-Store": talk.tradeWith(BUILDERS),
  });
  for (const name of ["Mort'ton Local", "Mort'ton local"]) api.onNpcInteraction(name, { "Talk-to": talk.talkToVillager });
  api.onCustomEvent("npc-dialogue:action", talk.dialogueAction);
  api.onItemAction(handleItemAction);
  api.onItemAction("Flamtaer bracelet", { Check: checkBracelet, Break: breakBracelet });
  api.onItemOnItem(handleItemOnItem);
  api.onItemOnNpc((event) => cure.useSerum(event, talk));
  api.onItemOnNpc(talk.showDiary, { noted: false });
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onObjectInteraction(handleObjectInteraction);
  api.onNpcDeath(handleNpcDeath);
  api.onCustomEvent("shades-of-mortton:pyre-logs", pyreLogsPlaced);
  api.onCustomEvent("shades-of-mortton:burning", cremated);
  api.onRegionLoaded(installAltar);
  api.onPlayerLogin(handleLogin);
  api.onCustomEvent("mort-myre:process", duringTurn);
  api.onCustomEvent("player:interaction-cleared", interactionCleared);
};
