/**
 * Recipe for Disaster: the Cook's banquet, eight independent rescues and the
 * Culinaromancer finale. Dialogue and action ids are the OSRS Wiki transcripts.
 */
module.exports = function registerRecipeForDisasterQuest(api) {
  const { CombatType, ItemIdentifiers, NpcIdentifiers, ObjectIdentifiers, Skill } = api.core;
  const { registerQuest, QUEST_POINTS_ATTRIBUTE, refreshQuestList, loadTranscripts, questStartMessage, restoreAtCompletion } = require("../QuestRuntime");
  const CameraShake = require("../../interface/CameraShake.plugin");

  const PAGE = "Recipe for Disaster/Another Cook's Quest";
  const QUEST = "recipe_for_disaster";
  const FEAST_PENDING_ATTRIBUTE = "recipe-for-disaster:feast-pending";
  const FEAST_SEEN_ATTRIBUTE = "recipe-for-disaster:feast-seen";
  const FLAGS_ATTRIBUTE = "recipe-for-disaster:rescues";
  const PIRATE_ATTRIBUTE = "recipe-for-disaster:pirate-state";
  const PIRATE_HIDES_ATTRIBUTE = "recipe-for-disaster:pirate-hides-given";
  const PIRATE_STAGE_ATTRIBUTE = "recipe-for-disaster:pirate-stage";
  const PIRATE_FIRST_DIVE_ATTRIBUTE = "recipe-for-disaster:pirate-first-dive";
  const GOBLIN_STATE_ATTRIBUTE = "recipe-for-disaster:goblin-state";
  const GOBLIN_STAGE_ATTRIBUTE = "recipe-for-disaster:goblin-stage";
  const GOBLIN_SLOP_RECEIVED = 4;
  const DWARF_STATE_ATTRIBUTE = "recipe-for-disaster:dwarf-state";
  const DWARF_STAGE_ATTRIBUTE = "recipe-for-disaster:dwarf-stage";
  // Mountain Dwarf state bits beside the ale count (bits 0-2): 16 the barmaid's secret is known,
  // 0x100 Rohak's first talk is over, 0x200/0x400/0x800 the fee agreed/paid/cake made.
  const DWARF_BEER_KNOWN = 16;
  const DWARF_DAD_MET = 0x100;
  /** After "Several beers later....": Rohak sits drunk at his table (multi_dad 2) until the fee is agreed. */
  const DWARF_DRUNK_AT_TABLE = 0x1000;
  /**
   * Rohak sobers a step every 100 ticks, counted from his first ale; a step that falls due while a chat or window is
   * open waits for it to close (RFD-MountainDwarf: ale at 976, steps at 1089, 1189, 1290 and 1392; recordings 1003072
   * and 1003172 alike). It runs before the deal too (Wiki: "Quickly give them to him to get him drunk, or he will sober
   * up and you will need to get more Asgoldian ales again"); every recording is quicker than that.
   */
  const DWARF_SOBER_TICKS = 100;
  /**
   * The interfaces that still answer during his scenes: none of them ends one, but for DWARF_HELD_BUTTONS,
   * and the client changes some of their settings itself (attack style, special attack),
   * which a dropped click would leave out of step.
   */
  const DWARF_OPEN_INTERFACES = [
    "orbs", "orbs_nomap", "orbs_osm", "orbs_osm_nomap", "combat_interface", "settings_side", "settings", "logout",
    "chatbox", "toplevel", "toplevel_osrs_stretch", "toplevel_pre_eoc", "toplevel_osm",
  ];
  /** All Settings' close button and the settings tab's House Options: they close the talk, as Esc would. */
  const DWARF_HELD_BUTTONS = ["settings:close", "settings_side:houseoptions"];
  let dwarfOpenGroups;
  /** An item's Examine. */
  const EXAMINE_OP = 10;
  /** Ours: how near his table a player sees him sober up. */
  const DWARF_SEEN_WITHIN = 15;
  /** Players held while Rohak drinks the rest of his beers or bakes. */
  const DWARF_HELD = new WeakMap();
  /** Rohak's latest bake, which keeps him at his fire. */
  const DWARF_BAKES = new WeakMap();
  /** Rohak's table, where his hot rock cake is put down (capture ticks 1129, 1576). */
  const DWARF_CAKE_TABLE = { x: 2867, y: 9875, z: 0 };
  /** Where he bakes, and the fire he turns to (ticks 1108-1111, 1555-1558; recordings 1003072 and 1003172 alike). */
  const DWARF_OVEN = { x: 2866, y: 9875, z: 0 };
  const DWARF_FIRE = { x: 2865, y: 9875, z: 0 };
  /** The capture's ground timers for that cake: the quest's first one, then a bought one. */
  const DWARF_CAKE_DESPAWN = 50;
  const DWARF_BOUGHT_CAKE_DESPAWN = 500;
  /** Rohak bakes for 21 ticks after the hand-over box is continued (ticks 1108-1129, 1555-1576). */
  const DWARF_BAKE_TICKS = 21;
  const DWARF_JUGGLE_TICKS = 11;
  // Hot cakes being taken: a second click in the tick before one is removed does nothing.
  const DWARF_CAKES_TAKEN = new WeakSet();
  const DWARF_SOBER_TIMERS = new WeakMap();
  /** What follows a subquest's completion scroll (a rescue's Aris line, the Cook's feast prompt), held until it closes. */
  const RESCUE_SCROLL_PENDING = new WeakMap();
  // Players whose completion scroll is open: the tally (1852) counts the new rescue once it is closed (tick 1309).
  const RESCUE_TALLY_HELD = new WeakSet();
  const GUIDE_STATE_ATTRIBUTE = "recipe-for-disaster:guide-state";
  const GUIDE_STAGE_ATTRIBUTE = "recipe-for-disaster:guide-stage";
  /** Traiborn's quiz: its count and last picks (1900-1903), kept between talks as live keeps them. */
  const GUIDE_QUIZ_ATTRIBUTE = "recipe-for-disaster:guide-quiz";
  const GUIDE_VISION_EXIT_ATTRIBUTE = "recipe-for-disaster:guide-vision-exit";
  const DAVE_STATE_ATTRIBUTE = "recipe-for-disaster:evil-dave-state";
  const DAVE_STAGE_ATTRIBUTE = "recipe-for-disaster:evil-dave-stage";
  const DAVE_RECIPE_ATTRIBUTE = "recipe-for-disaster:evil-dave-recipe";
  const DAVE_STEW_ATTRIBUTE = "recipe-for-disaster:evil-dave-stew";
  const SKRACH_STATE_ATTRIBUTE = "recipe-for-disaster:skrach-state";
  const SKRACH_STAGE_ATTRIBUTE = "recipe-for-disaster:skrach-stage";
  /** Skrach's progress in the capture's values (varbit 1904). Older saves keep main's own values in skrach-stage. */
  const SKRACH_PROGRESS_ATTRIBUTE = "recipe-for-disaster:skrach-progress";
  /**
   * Main's skrach-stage values (before the RFD-SkrachUglogwee parity pass) as capture values, each the last step
   * the save surely reached: 20/30/40 agreed and talking, 50 trimmed, 60/70 hollowed, 80 chompy cooked (main had
   * already brought the boat and offered the free ride then, so 100), 90/100 on
   * Feldip, 110-130 gas and toads (bellows, bloated toad, rock), 140 a balloon toad, 150 bait out or a burnt bird.
   */
  const SKRACH_OLD_STAGES = new Map([[10, 10], [20, 30], [30, 30], [40, 30], [50, 60], [60, 70], [70, 70], [80, 100],
    [90, 100], [100, 100], [110, 110], [120, 110], [130, 110], [140, 120], [150, 130], [160, 160], [170, 170]]);
  /**
   * Rantz's spit-roast at 2630,2990 is this multiloc (6895, varbit ogre_spit_roaster); a use on it names the
   * parent, never the 3372-12563 child shown. No generated ObjectIdentifiers entry.
   */
  const CHOMPY_SPIT_ROAST_MULTILOC = "multi_chompybird_spitroast_entity";
  const AWOWOGEI_STATE_ATTRIBUTE = "recipe-for-disaster:awowogei-state";
  const AWOWOGEI_STAGE_ATTRIBUTE = "recipe-for-disaster:awowogei-stage";
  /** The raw stuffed snake is on the hot rock (the 4 ticks after the use): a logout gives it back. */
  const AWOWOGEI_COOKING_ATTRIBUTE = "recipe-for-disaster:awowogei-cooking";
  /** Aris's all-freed scene is playing: a logout or a crash puts the player at its exit on login. */
  const ALL_FREED_EXIT_ATTRIBUTE = "recipe-for-disaster:all-freed-exit";
  /** Retired: the snake is stuffed in one go now (RFD-KingAwowogei tick 4253); old saves clear it. */
  const AWOWOGEI_STUFFING_ATTRIBUTE = "recipe-for-disaster:awowogei-stuffing";
  const AWOWOGEI_PAGE = "Recipe for Disaster/Freeing King Awowogei";
  const AMIK_STATE_ATTRIBUTE = "recipe-for-disaster:amik-state";
  const AMIK_STAGE_ATTRIBUTE = "recipe-for-disaster:amik-stage";
  const AMIK_DRAGON_DROP_ATTRIBUTE = "recipe-for-disaster:amik-dragon-drop";
  const AMIK_CHICKEN_DEAD_ATTRIBUTE = "recipe-for-disaster:amik-chicken-dead";
  /** chickenquest_wom_warning (1919): 1 once the Wise Old Man warned of the lair, 2 once the shrine was used. */
  const AMIK_WOM_BRIEFED_ATTRIBUTE = "recipe-for-disaster:amik-wom-briefed";
  /** chickenquest_things_done (1911): the furthest brulee step made, 1 the milky mixture to 6 the brulee supreme. */
  const AMIK_THINGS_DONE_ATTRIBUTE = "recipe-for-disaster:amik-things-done";
  /** human_herbing_vial and human_herbing_grind: the brulee mixes and the dramen grind (RFD-SirAmikVarze 1599, 1820, 2107, 2116, 2907). */
  const HERBING_VIAL_ANIMATION = 363;
  const HERBING_GRIND_ANIMATION = 364;
  const SLICE_BREAD_ANIMATION = 1248;
  // One Small Favour's Rantz stages, Tindel's ask to the comfy mattress (110-135 on varp 416).
  const OSF_RANTZ_STAGES = new Set([110, 115, 120, 125, 130, 135]);
  const TCHIKI_COURSE_SWUNG = 256;
  const TCHIKI_CAVE_ENTERED = 512;
  const SKRACH_FREE_RIDE_TAKEN = 512;
  const AWOWOGEI_SNAKE_FOUND = 128;
  const AWOWOGEI_RED_TREE_FOUND = 2048;
  /** The wise monkeys' first conversation (the surprise-party recipe briefing) has been shown. */
  const AWOWOGEI_MONKEYS_BRIEFED = 4096;
  /** Tchiki nuts picked from the bush (hundred_ilm_nuts 20, RFD-KingAwowogei tick 4213). */
  const AWOWOGEI_TCHIKI_TAKEN = 8192;
  /** Using the rope on the red banana tree, until the banana is down. */
  const AWOWOGEI_PICKING = new WeakSet();
  /** South-west of the tree (15580 at 2696,2785, two wide), where it is pulled down. */
  const RED_BANANA_TREE_PULL_TILE = [2696, 2784];
  const ORDINARY_BANANAS = [ItemIdentifiers.BANANA, ItemIdentifiers.BANANA_2];
  const ORDINARY_NUTS = [ItemIdentifiers.MONKEY_NUTS, ItemIdentifiers.MONKEY_NUTS_2];
  const START_HOOK = "quest:recipe-for-disaster:start";
  const VARP_RFD = 678;
  const VARBIT_RFD = 1850;
  const SUBQUESTS_COMPLETED_VARBIT = 13987; // native subquests_completed_count
  const VARBIT_OGRE_BOAT = 1908;
  const RESCUE_QUEST_VARBITS = new Map([
    [1, [1892, 60]], // Mountain Dwarf
    [2, [1867, 40]], // Goblin generals
    [4, [1895, 110]], // Pirate Pete
    [8, [1896, 5]], // Lumbridge Guide
    [16, [1878, 5]], // Evil Dave
    [32, [1904, 170]], // Skrach Uglogwee
    [64, [1910, 20]], // Sir Amik Varze
    [128, [1914, 50]], // King Awowogei
  ]);
  const COOK_IDS = new Set([
    NpcIdentifiers.COOK, NpcIdentifiers.COOK_2, NpcIdentifiers.COOK_3,
    NpcIdentifiers.COOK_4, NpcIdentifiers.COOK_5, NpcIdentifiers.COOK_6,
    NpcIdentifiers.COOK_7, NpcIdentifiers.COOK_8,
  ]);
  // The public Varrock Aris starts Demon Slayer; these are her banquet forms.
  const BANQUET_ARIS_IDS = new Set([NpcIdentifiers.ARIS_2, NpcIdentifiers.ARIS_3]);
  /**
   * The frozen-room Aris: the cache's multinpc 4847 on varbit 1850, Aris 11890 while 1850 is 3 or 4 and
   * hidden otherwise (RFD-Start capture tick 744). Clicks reach her handlers as 11890 through
   * NPC.getContentId, and her chat heads name 11890, the form the client draws for live's head 4847.
   * The feast's casting Aris stays the plain 11891, as live spawns it.
   */
  const FROZEN_ARIS = 4847;
  // `ids`: the council's own forms only. The Lumbridge Guide in Lumbridge (306) and Sir Amik in Falador (4771) aren't frozen.
  const RESCUES = [
    { name: "the Mountain Dwarf", page: "Recipe for Disaster/Freeing the Mountain Dwarf", ids: [NpcIdentifiers.MOUNTAIN_DWARF], item: ItemIdentifiers.DWARVEN_ROCK_CAKE_2, flag: 1, variant: "starting-out-inspecting-the-dwarf", finish: "finishing-up-freeing-the-dwarf",
      // RFD-MountainDwarf tick 1301: the subquest's own scroll (hot cake model at 78,128); Aris speaks once it closes.
      scroll: { title: "You have freed the Mountain Dwarf!", model: ItemIdentifiers.DWARVEN_ROCK_CAKE, position: [78, 128],
        lines: ["1 Quest Point", "1,000 Cooking XP", "1,000 Slayer XP", "Increased Culinaromancer's", "Chest Access"] } },
    { name: "the goblin generals", page: "Recipe for Disaster/Freeing the Goblin generals", ids: [NpcIdentifiers.GENERAL_WARTFACE_5, NpcIdentifiers.GENERAL_BENTNOZE_5], item: ItemIdentifiers.SLOP_OF_COMPROMISE, flag: 2, variant: "starting-out-inspecting-the-goblin-generals", finish: "finishing-up-freeing-the-goblin-generals",
      // RFD-GoblinGenerals tick 1431: the slop at zoom 400, opened two ticks after the hand-in; Aris speaks once it closes (1439).
      scroll: { title: "You have freed the Goblin Generals!", model: ItemIdentifiers.SLOP_OF_COMPROMISE, zoom: 400, position: [78, 128],
        lines: ["1 Quest Point", "1,000 Cooking XP", "1,000 Crafting XP", "1,000 Farming XP", "Increased Culinaromancer's", "Chest Access"] } },
    { name: "Pirate Pete", page: "Recipe for Disaster/Freeing Pirate Pete", ids: [NpcIdentifiers.PIRATE_PETE_3], item: ItemIdentifiers.COOKED_FISHCAKE, flag: 4, variant: "starting-out-inspecting-pirate-pete", finish: "finishing-up-using-the-fishcake-on-pirate-pete",
      // RFD-PiratePete tick 1843: the diving backpack (7535) at zoom 400 and 78,128; Aris speaks at 1850, once it closes.
      scroll: { title: "You have freed Pirate Pete!", model: ItemIdentifiers.DIVING_APPARATUS, zoom: 400, position: [78, 128],
        lines: ["1 Quest Point", "1,000 Cooking XP", "1,000 Fishing XP", "1,000 Smithing XP", "1,000 Crafting XP", "Increased Culinaromancer's", "Chest Access"] } },
    { name: "the Lumbridge Guide", page: "Recipe for Disaster/Freeing the Lumbridge Guide", ids: [NpcIdentifiers.LUMBRIDGE_GUIDE_4], item: ItemIdentifiers.CAKE_OF_GUIDANCE, flag: 8, variant: "starting-out-inspecting-the-lumbridge-guide", finish: "finishing-up-freeing-the-lumbridge-guide",
      // RFD-LumbridgeGuide tick 2403: the cake at zoom 400, opened on the hand-in; Aris speaks once it closes (2407).
      scroll: { title: "You have freed the Lumbridge Guide!", model: ItemIdentifiers.CAKE_OF_GUIDANCE, zoom: 400, position: [78, 128],
        lines: ["1 Quest Point", "2,500 Cooking XP", "2,500 Magic XP", "Increased Culinaromancer's", "Chest Access"] } },
    { name: "Evil Dave", page: "Recipe for Disaster/Freeing Evil Dave", ids: [NpcIdentifiers.EVIL_DAVE_3], item: ItemIdentifiers.SPICY_STEW, flag: 16, variant: "starting-out-inspecting-evil-dave", finish: "saving-dave-giving-dave-the-right-stew",
      // RFD-EvilDave tick 3562: the stew model at zoom 400; the scroll opens after Dave's lines, before Aris's.
      scroll: { title: "You have freed Evil Dave!", model: ItemIdentifiers.SPICY_STEW, zoom: 400, position: [78, 128], before: "Aris",
        lines: ["1 Quest Point", "7,000 Cooking XP", "Ability to make Spicy Stew", "Ability to own a Hell-Cat", "Increased Culinaromancer's", "Chest Access"] } },
    { name: "Skrach Uglogwee", page: "Recipe for Disaster/Freeing Skrach Uglogwee", ids: [NpcIdentifiers.SKRACH_UGLOGWEE], item: ItemIdentifiers.COOKED_JUBBLY, flag: 32, variant: "starting-off-inspecting-skrach-uglogwee", finish: "jubbly-hunt-freeing-skrach-uglogwee",
      // RFD-SkrachUglogwee tick 1868.
      scroll: { title: "You have freed Skrach 'Bone Crusher' Uglogwee!", model: ItemIdentifiers.COOKED_JUBBLY, zoom: 400, position: [78, 128],
        lines: ["1 Quest Point", "1,500 Cooking XP", "1,500 Woodcutting XP", "1,500 Ranged XP", "1,500 Crafting XP", "Increased Culinaromancer's", "Chest Access"] } },
    { name: "Sir Amik Varze", page: "Recipe for Disaster/Freeing Sir Amik Varze", ids: [NpcIdentifiers.SIR_AMIK_VARZE_3], item: ItemIdentifiers.BRULEE_SUPREME, flag: 64, variant: "starting-out-inspecting-sir-amik-varze", finish: "finishing-up-using-the-brulee-supreme-on-sir-amik-varze",
      // RFD-SirAmikVarze tick 3145: the Evil Chicken's egg at zoom 400, opened on the hand-in; Aris speaks once it closes (3149).
      scroll: { title: "You have freed Sir Amik Varze!", model: ItemIdentifiers.EVIL_CHICKENS_EGG, zoom: 400, position: [78, 128],
        lines: ["1 Quest Point", "4,000 Cooking XP", "4,000 Hitpoints XP", "Increased Culinaromancer's", "Chest Access"] } },
    { name: "King Awowogei", page: "Recipe for Disaster/Freeing King Awowogei", ids: [NpcIdentifiers.AWOWOGEI], item: ItemIdentifiers.STUFFED_SNAKE, flag: 128, variant: "starting-out-inspecting-king-awowogei", finish: "finishing-up-feeding-king-awowogei",
      // RFD-KingAwowogei tick 4526: the scroll (red banana, zoom 400) opens after the King's last line, before Aris.
      scroll: { title: "You have freed King Awowogei!", model: ItemIdentifiers.RED_BANANA, zoom: 400, position: [78, 128], before: "Aris",
        lines: ["1 Quest Point", "10,000 Cooking XP", "10,000 Agility XP", "The Ape Atoll Teleport Spell", "Increased Culinaromancer's", "Chest Access"] } },
  ];
  const COUNCIL_IDS = new Set(RESCUES.flatMap(({ ids }) => ids));
  // The frozen guests are locs, not the seated NPCs used while the feast plays. Read their
  // exact type/face/seat from the same cached room as its time bubble (+24 tiles below).
  const COUNCIL_LOC_FLAGS = new Map([
    [ObjectIdentifiers.DWARF_2, 1],
    [ObjectIdentifiers.GENERAL_WARTFACE_2, 2], [ObjectIdentifiers.GENERAL_BENTNOZE_2, 2],
    [ObjectIdentifiers.PIRATE_PETE_2, 4], [ObjectIdentifiers.LUMBRIDGE_GUIDE_2, 8],
    [ObjectIdentifiers.EVIL_DAVE_2, 16], [ObjectIdentifiers.SKRACH_UGLOGWEE_2, 32],
    [ObjectIdentifiers.SIR_AMIK_VARZE_2, 64], [ObjectIdentifiers.AWOWOGEI_3, 128],
  ]);
  // A freed guest leaves an empty chair where they sat, on the tile and facing of their loc (loc_add of 12318, and 12319
  // for Skrach, in the eight rescue recordings, on the hand-in and each entry). The generals leave one between them: they
  // hold up the chair they fight over (12335), which live swaps for an empty one (RFD-GoblinGenerals tick 1430).
  const EMPTY_CHAIR = ObjectIdentifiers.CHAIR_55; // empty_chair
  const EMPTY_CHAIR_OGRE = ObjectIdentifiers.CHAIR_56; // empty_chair_ogre
  const GENERALS_CHAIR = 12335; // hundred_goblin_chair, no display name so no ObjectIdentifiers entry
  const GENERALS_FLAG = 2;

  const STAGE_STARTED = 1;
  const STAGE_OPENING_COMPLETE = 4;
  const STAGE_COMPLETE = 5;
  const ALL_RESCUES = 255;
  const FINAL_FIGHT_ATTRIBUTE = "recipe-for-disaster:culinaromancer-wave";
  const FINAL_BOSS_DEFEATED_ATTRIBUTE = "recipe-for-disaster:culinaromancer-defeated";
  // rsprox 232/00424 (normal world) ticks 214 and 608: the shrine sets the player down at the lair's south end.
  const EVIL_CHICKEN_LAIR_ENTRY = { x: 2461, y: 4356, z: 0 };
  const EVIL_CHICKEN_LAIR_BOSS = { x: 2455, y: 4399, z: 0 };
  const EVIL_CHICKEN_LAIR_ZONE = { minX: 2430, maxX: 2492, minY: 4355, maxY: 4407, z: 0 };
  const AWOWOGEI_SNAKE_HOLE = { minX: 3019, maxX: 3028, minY: 5484, maxY: 5492, z: 0 };
  const AWOWOGEI_HOT_COAL_ROOM = { minX: 3054, maxX: 3069, minY: 5478, maxY: 5491, z: 0 };
  const COAL_WALL = 3550; // the inviswall across the coals (x3063, x3064)
  const LAMP_PENDING = new WeakMap();
  const COUNCIL_BY_PLAYER = new WeakMap();
  let pirateRockPilesInstalled = false;
  // The frozen Lumbridge dining room (the Culinaromancer's dimension) and its guests' seats,
  // the cache's own npc-spawns for them; Aris has no cache spawn, so she stands by the table.
  const DINING_DIMENSION = { minX: 1855, maxX: 1870, minY: 5338, maxY: 5358, z: 0 };
  // Lumbridge's two ways into the dining room: the large doors from the hall and the door from
  // the kitchen (hundred_lumbridge_door*). The dimension has the same pair: castledoubledoorl/r
  // and elfdoor. Each leads to the matching doorway on the other side.
  const DINING_LARGE_DOORS = new Set([ObjectIdentifiers.LARGE_DOOR_41, ObjectIdentifiers.LARGE_DOOR_42]);
  const DINING_KITCHEN_DOOR = ObjectIdentifiers.DOOR_302;
  const DIMENSION_LARGE_DOORS = new Set([ObjectIdentifiers.LARGE_DOOR_15, ObjectIdentifiers.LARGE_DOOR_17]);
  const DIMENSION_KITCHEN_DOOR = ObjectIdentifiers.DOOR_30;
  // Live lands a large-door entrant on 1866,5323 in the cache's frozen copy of the room (the
  // Shortest Path transport in plugins/agent/data/transports.json): just inside the barrier.
  // This room is that copy 24 tiles north, so the same tile is 1866,5347.
  const COUNCIL_ENTRY = { x: 1866, y: 5347, z: 0 };
  const COUNCIL_KITCHEN_ENTRY = { x: 1861, y: 5341, z: 0 };
  const DINING_EXIT = { x: 3214, y: 3221, z: 0 };
  const KITCHEN_EXIT = { x: 3207, y: 3217, z: 0 };
  // The cache's frozen copy of the dining room (y 5314-5334) carries Aris's time bubble: the
  // white walls round the room (100_bubble*), a barrier in each doorway (hundred_portal_door1-3)
  // and the rings on the Culinaromancer's seat (100_rings_froze). The council room shows them
  // for its owner, read from that copy, 24 tiles further north.
  const FROZEN_ROOM_SOURCE = { minX: 1860, maxX: 1867, minY: 5316, maxY: 5331, z: 0 };
  const FROZEN_ROOM_OFFSET_Y = 24;
  const FROZEN_ROOM_LOCS = ["100_bubble3", "100_bubbleb3", "hundred_portal_door1", "hundred_portal_door2",
    "hundred_portal_door3", "100_rings_froze"];
  const DINING_BARRIERS = new Set([ObjectIdentifiers.BARRIER_3, ObjectIdentifiers.BARRIER_4, ObjectIdentifiers.BARRIER_5]);
  const DINING_KITCHEN_BARRIER = ObjectIdentifiers.BARRIER_3;
  const FROZEN_ROOM_BY_PLAYER = new WeakMap();
  let frozenRoomLayout = null;
  const CULINAROMANCER_CHEST_CELLAR = 12308;
  const CULINAROMANCER_CHEST_SIDE = { x: 3218, y: 9623, z: 0 };
  const COUNCIL_SPAWNS = [
    { id: NpcIdentifiers.MOUNTAIN_DWARF, x: 1862, y: 5345 },
    { id: NpcIdentifiers.GENERAL_WARTFACE_5, x: 1862, y: 5351 },
    { id: NpcIdentifiers.GENERAL_BENTNOZE_5, x: 1862, y: 5349 },
    { id: NpcIdentifiers.PIRATE_PETE_3, x: 1862, y: 5347 },
    { id: NpcIdentifiers.LUMBRIDGE_GUIDE_4, x: 1865, y: 5349 },
    { id: NpcIdentifiers.EVIL_DAVE_3, x: 1865, y: 5347 },
    { id: NpcIdentifiers.SKRACH_UGLOGWEE, x: 1863, y: 5352 },
    { id: NpcIdentifiers.SIR_AMIK_VARZE_3, x: 1865, y: 5345 },
    { id: NpcIdentifiers.AWOWOGEI, x: 1865, y: 5343 },
    { id: FROZEN_ARIS, x: 1866, y: 5351 },
  ];
  // These are the cache's own per-model seated/frozen rigs, not human animations
  // applied to the dwarf, ogre, goblins or monkey.
  const FEAST_POSES = new Map([
    [NpcIdentifiers.MOUNTAIN_DWARF, "dwarf"], [NpcIdentifiers.PIRATE_PETE_3, "pirate"],
    [NpcIdentifiers.GENERAL_WARTFACE_5, "gobtwo"], [NpcIdentifiers.GENERAL_BENTNOZE_5, "gob"],
    [NpcIdentifiers.LUMBRIDGE_GUIDE_4, "guide"], [NpcIdentifiers.EVIL_DAVE_3, "dave"],
    [NpcIdentifiers.SIR_AMIK_VARZE_3, "sir"], [NpcIdentifiers.AWOWOGEI, "monkey"],
    [NpcIdentifiers.SKRACH_UGLOGWEE, "ogre"], [NpcIdentifiers.CULINAROMANCER, "cul"],
  ]);
  const FEAST_HEAD = [1863, 5341, 0];
  // The feast plays as live's timed cutscene (RFD-Start capture, ticks 402-748): no Continue, and
  // each line, camera move, spawn and sound on the capture's tick.
  const FEAST_FIRST_TICK = 405;
  const FEAST_STARTING = new WeakSet();
  /** Where the feast leaves the player: live's 1866,5324 in the cache's frozen copy, 24 tiles south. */
  const FEAST_LANDING = { x: 1866, y: 5348, z: 0 };
  /** 100_mm_awowogei_cutscene_player: the player plays the late king until he is kicked to his seat. */
  const FEAST_AWOWOGEI_FORM = 5264;
  /** desert_treasure_invisible_npc: says the monkey's "Ikik..." from behind him. */
  const FEAST_INVISIBLE_NPC = 716;
  const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping";
  const FEAST_SILENCE = 147;
  const FEAST_JINGLE = 4; // "100th banquest cutscene"
  /** 100dwarfvisible ... 100monkeyvisible (varp 679 bits 0-7) and the rescue each follows. */
  const GUEST_VISIBLE_VARBITS = [[1858, 1], [1859, 2], [1860, 4], [1861, 8], [1862, 16], [1863, 32], [1864, 64], [1865, 128]];
  const CULINAROMANCER_VISIBLE_VARBIT = 1866;
  /** hundred_timebubble_exposition (varp 678 bit 22): the Cook's time-bubble talk has played. */
  const TIMEBUBBLE_EXPOSITION_VARBIT = 1854;
  const TIMEBUBBLE_ATTRIBUTE = "recipe-for-disaster:timebubble-exposition";
  const { createQuestScenes } = require("../QuestScenes");
  const { refuseTelegrab } = require("../../items/NoTelegrab");
  const { died } = require("../../world/Landing");
  const Feast = createQuestScenes(api, { onEnd: feastEnded });
  // RFD-KingAwowogei ticks 4532-4632: the scene after the last council member is freed.
  const AllFreed = createQuestScenes(api, { onEnd: (player, scene, logout) => allFreedEnded(player, scene, logout) });
  const KKlik = require("./KKlik.RecipeForDisaster")(api, {
    wearsIceGloves: (player) => equipmentId(player, api.core.Equipment.HANDS_SLOT) === ItemIdentifiers.ICE_GLOVES,
    // Every shield the dragons count against dragonfire (anti-dragon, dragonfire shield and ward, ancient wyvern).
    wearsAntiDragonShield: (player) => api.core.CombatEquipment.hasDragonProtectionGear(player),
    flambe: (player) => {
      if (stage(player) >= STAGE_OPENING_COMPLETE && !hasFlag(player, 64)
        && has(player, ItemIdentifiers.DRAGON_TOKEN) && has(player, ItemIdentifiers.BRULEE_3)) finishFlambe(player);
    },
  });
  // RFD-Finish: the portal, the Culinaromancer's dimension and the quest's end.
  const Culinaromancer = require("./Culinaromancer.RecipeForDisaster")(api, {
    canBegin: (player) => canBeginFinale(player),
    allFreed: (player) => stage(player) >= STAGE_OPENING_COMPLETE && flags(player) === ALL_RESCUES,
    isComplete: (player) => quest.isComplete(player),
    complete: (player) => quest.complete(player),
    waveAttribute: FINAL_FIGHT_ATTRIBUTE,
    defeatedAttribute: FINAL_BOSS_DEFEATED_ATTRIBUTE,
    sync: (player) => syncRescueQuestVarbits(player),
  });
  const Skrach = require("./Skrach.RecipeForDisaster")(api, {
    progress: (player) => skrachQuestStage(player),
    setProgress: (player, value) => setSkrachStage(player, value),
    setBit: (player, bit) => setSkrachBit(player, bit),
    active: (player) => skrachActive(player),
    freeRideTaken: (player) => (skrachState(player) & SKRACH_FREE_RIDE_TAKEN) !== 0,
    FREE_RIDE_BIT: SKRACH_FREE_RIDE_TAKEN,
    isSpitRoast: (objectId) => isSpitRoast(objectId),
    rantzFree: (player) => completedQuest(player, "big_chompy_bird_hunting") && !oneSmallFavourAtRantz(player),
  });
  const GoblinCook = require("./GoblinCook.RecipeForDisaster")(api, {
    exploded: (player) => (goblinState(player) & 2) !== 0 || hasFlag(player, 2) || quest.isComplete(player),
    // RFD-GoblinGenerals tick 864: the charcoal goes and 100goblin is 15 as the scene starts.
    onCharcoal: (player) => {
      const charcoal = charcoalHeld(player);
      if (charcoal !== null) player.getInventory().deleteNumber(charcoal, 1);
      setGoblinStage(player, 15);
      // Saved now, so a logout during the scene comes back after the explosion; 1868 goes out at tick 919.
      player.setAttribute(GOBLIN_STATE_ATTRIBUTE, goblinState(player) | 2);
    },
    onExplosion: (player) => syncGoblinQuestVarbits(player, true),
  });
  function ensureOgreBoatTalkActions() {
    try {
      for (const id of [4858, 4859, 6260, 6261]) {
        const actions = api.core.NpcDefinition.forId(id)?.getActions?.();
        if (Array.isArray(actions) && !actions.includes("Board")) actions[0] = "Board";
      }
    } catch (error) {
      if (!String(error?.message).includes("Cache pipeline has not been initialized")) throw error;
    }
  }
  const PIRATE_PAGE = "Recipe for Disaster/Freeing Pirate Pete";
  /** Rocks in the player's pocket underwater (varbit 1869), and whether they stand on the sea bed (1871). */
  const PIRATE_ROCKS_ATTRIBUTE = "recipe-for-disaster:pirate-rocks";
  const PIRATE_FLOOR_ATTRIBUTE = "recipe-for-disaster:pirate-on-floor";
  /** Restores a player saved inside a boat scene at Murphy's dock. */
  // Pirate state bits beside 1/2/8 (crab talk over, gear made, needle and wire given) and 16 (Aris asked):
  // the pen guards have let the player in, and the Cook's four answers already given.
  const PIRATE_GUARDS_SPOKEN = 32;
  const PIRATE_INTRO_VARBITS = [[64, 1877], [128, 1873], [256, 1874], [512, 1876]]; // cod, meat, kelp, crumbs
  const PIRATE_INTRO_MASK = 64 | 128 | 256 | 512;
  const PIRATE_COOK_INTROS = [
    ["Well, if you use a pestle and mortar on a raw cod that will grind it up nicely.", 64],
    // Capture tick 140: the kelp answer sets the meat intro as well; the meat answer repeats both.
    ["There are apparently some kelp patches off the coast near Rimmington. Murphy knows more about that.", 128 | 256],
    ["Well, Murphy used to bring in Giant Crabs occasionally. He hasn't had any of them in for a while though.", 128 | 256],
    ["That's easy, all you do is use a knife to slice the bread up into tiny, tiny chunks.", 512],
  ];
  /**
   * The sea bed's rocks: ground items taken into the pocket, back 7 ticks after each is taken (all ten of
   * RFD-PiratePete's del/add pairs: 769-776, 786-793, ..., 1566-1573).
   */
  const PIRATE_ROCK_TILES = [[2948, 9508], [2948, 9510], [2949, 9513], [2950, 9508], [2952, 9508], [2952, 9514],
    [2953, 9510], [2953, 9512], [2974, 9522], [2980, 9507], [2983, 9513], [2985, 9519], [2986, 9520]];
  const PIRATE_ROCK_RESPAWN_TICKS = 7;
  const PIRATE_SWIM_PICKUP_ANIMATION = 3420; // human_real_swimming_pickup_floor
  const PIRATE_UNDERWATER_PICK_SOUND = 1006;
  const PIRATE_SWIM_TO_FLOOR_ANIMATION = 3416;
  const PIRATE_FLOOR_TO_SWIM_ANIMATION = 3417;
  const PIRATE_UNDERWATER_OVERLAY = 169; // underwater_shallow
  const INVENTORY_TAB = 3;
  const GIANT_CRAB_IDS = new Set([NpcIdentifiers.CRAB_3, NpcIdentifiers.CRAB_4]);
  // RFD-PiratePete boat scenes (ticks 556-591 out, 1341-1372 back).
  const PIRATE_BOAT_TILE = [1887, 4827, 1];
  const PIRATE_DOCK_TILE = [2669, 3162, 0];
  const PIRATE_SEA_ARRIVAL = [2964, 9478, 1];
  const PIRATE_DIVE_ANIMATION = 3423;
  const PIRATE_DIVE_SOUND = 1002;
  const PIRATE_SWIM_DIVE_ANIMATION = 3422;
  const PIRATE_CLIMB_ANCHOR_ANIMATION = 3421;
  const PIRATE_SEA_FADE_COLOUR = 5929862;
  const PIRATE_BOAT_JINGLE = 1;
  // A logout on the boat saves at its exit (the dock); no recovery attribute, so the quest keeps one login hook.
  const PirateBoat = createQuestScenes(api, { onEnd: pirateBoatEnded });
  const Swimming = require("./Swimming.RecipeForDisaster")(api);
  const GOBLIN_PAGE = "Recipe for Disaster/Freeing the Goblin generals";
  const DWARF_PAGE = "Recipe for Disaster/Freeing the Mountain Dwarf";
  const MURPHY_IDS = new Set([NpcIdentifiers.MURPHY, NpcIdentifiers.MURPHY_2, NpcIdentifiers.MURPHY_3, NpcIdentifiers.MURPHY_4]);
  /** The Murphy on the Port Khazard docks (5607); 5608-5610 are his trawler and wreck copies. */
  const PORT_MURPHY_ID = NpcIdentifiers.MURPHY;
  const NUNG_IDS = new Set([NpcIdentifiers.NUNG]);
  const GOBLIN_COOK_IDS = new Set([NpcIdentifiers.GOBLIN_COOK, NpcIdentifiers.GOBLIN_COOK_2, NpcIdentifiers.GOBLIN_COOK_3]);
  const OGRE_BOAT_IDS = new Set([4858, 4859, 6260, 6261]);
  const EVIL_CHICKEN_IDS = new Set([NpcIdentifiers.EVIL_CHICKEN, NpcIdentifiers.EVIL_CHICKEN_2,
    NpcIdentifiers.EVIL_CHICKEN_3, NpcIdentifiers.EVIL_CHICKEN_HARD_]);
  const BLACK_DRAGON_IDS = new Set([NpcIdentifiers.BLACK_DRAGON, NpcIdentifiers.BLACK_DRAGON_2,
    NpcIdentifiers.BLACK_DRAGON_3, NpcIdentifiers.BLACK_DRAGON_4, NpcIdentifiers.BLACK_DRAGON_5,
    NpcIdentifiers.BLACK_DRAGON_6, NpcIdentifiers.BLACK_DRAGON_7, NpcIdentifiers.BLACK_DRAGON_8,
    NpcIdentifiers.BLACK_DRAGON_9, NpcIdentifiers.BLACK_DRAGON_10, NpcIdentifiers.BLACK_DRAGON_11,
    NpcIdentifiers.BLACK_DRAGON_12, NpcIdentifiers.BLACK_DRAGON_13, NpcIdentifiers.BLACK_DRAGON_14,
    NpcIdentifiers.BLACK_DRAGON_15]);
  const GORILLA_GREEGREE_IDS = [ItemIdentifiers.GORILLA_GREEGREE, ItemIdentifiers.BEARDED_GORILLA_GREEGREE,
    ItemIdentifiers.ANCIENT_GORILLA_GREEGREE, ItemIdentifiers.GORILLA_GREEGREE_2,
    ItemIdentifiers.BEARDED_GORILLA_GREEGREE_2, ItemIdentifiers.ANCIENT_GORILLA_GREEGREE_2];
  const NINJA_GREEGREE_IDS = [ItemIdentifiers.NINJA_MONKEY_GREEGREE, ItemIdentifiers.NINJA_MONKEY_GREEGREE_2,
    ItemIdentifiers.NINJA_MONKEY_GREEGREE_3, ItemIdentifiers.NINJA_MONKEY_GREEGREE_4];
  const ZOMBIE_GREEGREE_IDS = [ItemIdentifiers.ZOMBIE_MONKEY_GREEGREE, ItemIdentifiers.ZOMBIE_MONKEY_GREEGREE_2,
    ItemIdentifiers.ZOMBIE_MONKEY_GREEGREE_3, ItemIdentifiers.ZOMBIE_MONKEY_GREEGREE_4];
  const EVIL_CHICKEN_BY_PLAYER = new WeakMap();
  const OLD_DWARF_IDS = new Set([NpcIdentifiers.OLD_DWARF, 4810, 6254, 6255]);
  // Rohak under all his names: the multi NPC shows as 4810-4812 by quest progress, and a talk reports that id.
  const ROHAK_IDS = new Set([...OLD_DWARF_IDS, NpcIdentifiers.ROHAK, NpcIdentifiers.ROHAK_2]);
  const DWARF_NPCS = new Set([...ROHAK_IDS,
    NpcIdentifiers.EMILY, NpcIdentifiers.KAYLEE, NpcIdentifiers.TINA, NpcIdentifiers.TINA_2]);
  const TRAIBORN_IDS = new Set([NpcIdentifiers.WIZARD_TRAIBORN, NpcIdentifiers.WIZARD_TRAIBORN_2]);
  const DORIS_IDS = new Set([NpcIdentifiers.DORIS]);
  const WISE_OLD_MAN_IDS = new Set([
    NpcIdentifiers.WISE_OLD_MAN, 2109, NpcIdentifiers.WISE_OLD_MAN_2, NpcIdentifiers.WISE_OLD_MAN_3,
    NpcIdentifiers.WISE_OLD_MAN_4, NpcIdentifiers.WISE_OLD_MAN_5, NpcIdentifiers.WISE_OLD_MAN_6,
    NpcIdentifiers.WISE_OLD_MAN_7, NpcIdentifiers.WISE_OLD_MAN_8, NpcIdentifiers.WISE_OLD_MAN_9,
    NpcIdentifiers.WISE_OLD_MAN_10, NpcIdentifiers.WISE_OLD_MAN_11, NpcIdentifiers.WISE_OLD_MAN_12,
    NpcIdentifiers.WISE_OLD_MAN_13, NpcIdentifiers.WISE_OLD_MAN_14, NpcIdentifiers.WISE_OLD_MAN_15,
  ]);
  const WISE_MONKEY_BITS = new Map([[NpcIdentifiers.MIZARU, 1], [NpcIdentifiers.KIKAZARU, 2], [NpcIdentifiers.IWAZARU, 4]]);
  const TCHIKI_BUSH_IDS = new Set([ObjectIdentifiers.TCHIKI_MONKEY_NUT_BUSH, 16059]);
  const EVIL_DAVE_IDS = new Set([NpcIdentifiers.EVIL_DAVE, NpcIdentifiers.EVIL_DAVE_2,
    NpcIdentifiers.EVIL_DAVE_3, NpcIdentifiers.EVIL_DAVE_4, NpcIdentifiers.EVIL_DAVE_5]);
  const UNDERWATER_ZONE = { minX: 2938, maxX: 3002, minY: 9470, maxY: 9540, z: 1 };
  const MUDSKIPPER_CAVE = { minX: 2943, maxX: 2957, minY: 9518, maxY: 9535, z: 1 };
  const CRAB_PEN = { minX: 2970, maxX: 2988, minY: 9515, maxY: 9526, z: 1 };
  /** Shadow of the Storm's Uzer ruins: its Evil Dave is the same cache id 902, not the Edgeville rescue. */
  const SHADOW_UZER_DAVE_AREA = { minX: 2700, maxX: 2745, minY: 4875, maxY: 4925, levels: [0, 2] };
  const DAVE_SPICES = [
    { color: "red", ids: [ItemIdentifiers.RED_SPICE_4_, ItemIdentifiers.RED_SPICE_3_, ItemIdentifiers.RED_SPICE_2_, ItemIdentifiers.RED_SPICE_1_] },
    { color: "orange", ids: [ItemIdentifiers.ORANGE_SPICE_4_, ItemIdentifiers.ORANGE_SPICE_3_, ItemIdentifiers.ORANGE_SPICE_2_, ItemIdentifiers.ORANGE_SPICE_1_] },
    { color: "brown", ids: [ItemIdentifiers.BROWN_SPICE_4_, ItemIdentifiers.BROWN_SPICE_3_, ItemIdentifiers.BROWN_SPICE_2_, ItemIdentifiers.BROWN_SPICE_1_] },
    { color: "yellow", ids: [ItemIdentifiers.YELLOW_SPICE_4_, ItemIdentifiers.YELLOW_SPICE_3_, ItemIdentifiers.YELLOW_SPICE_2_, ItemIdentifiers.YELLOW_SPICE_1_] },
  ];

  let quest;

  function stage(player) { return quest.getStage(player); }
  function flags(player) { return Number(player.getAttribute(FLAGS_ATTRIBUTE)) || 0; }
  function recoverOpeningFeast(player) {
    if (stage(player) !== STAGE_OPENING_COMPLETE) return false;
    if (quest.isComplete(player) || player.getAttribute(FEAST_SEEN_ATTRIBUTE)
      || player.getAttribute(FEAST_PENDING_ATTRIBUTE) || flags(player) !== 0) return false;
    if ([pirateQuestStage, goblinQuestStage, dwarfQuestStage, guideQuestStage,
      daveQuestStage, skrachQuestStage, amikQuestStage, awowogeiQuestStage].some(read => read(player) > 0)) return false;
    // Older saves can record a briefing or recipe before their numeric subquest stage.
    if ([PIRATE_ATTRIBUTE, GOBLIN_STATE_ATTRIBUTE, DWARF_STATE_ATTRIBUTE, GUIDE_STATE_ATTRIBUTE,
      DAVE_STATE_ATTRIBUTE, SKRACH_STATE_ATTRIBUTE, SKRACH_STAGE_ATTRIBUTE, SKRACH_PROGRESS_ATTRIBUTE, AMIK_STATE_ATTRIBUTE, AWOWOGEI_STATE_ATTRIBUTE,
      PIRATE_HIDES_ATTRIBUTE, PIRATE_FIRST_DIVE_ATTRIBUTE, DAVE_RECIPE_ATTRIBUTE, DAVE_STEW_ATTRIBUTE,
      AMIK_DRAGON_DROP_ATTRIBUTE, AMIK_CHICKEN_DEAD_ATTRIBUTE, AMIK_WOM_BRIEFED_ATTRIBUTE,
      FINAL_FIGHT_ATTRIBUTE, FINAL_BOSS_DEFEATED_ATTRIBUTE].some(key => player.getAttribute(key))) return false;
    player.setAttribute(FEAST_PENDING_ATTRIBUTE, true);
    return true;
  }
  // Wiki (Ground charcoal): "It can also be used ... when Mudknuckles asks for charcoal." The charcoal
  // goes first when both are carried.
  const MUDKNUCKLES_CHARCOAL = [ItemIdentifiers.CHARCOAL, ItemIdentifiers.GROUND_CHARCOAL];
  function charcoalHeld(player) {
    return MUDKNUCKLES_CHARCOAL.find((id) => has(player, id)) ?? null;
  }

  function has(player, itemId, amount = 1) {
    return player.getInventory().getAmount(itemId) >= amount;
  }
  /** Carried or banked (bank tabs only: the search tab repeats them, placeholders hold 0). */
  function owns(player, itemId) {
    return has(player, itemId) || (player.getBanks?.() ?? []).some((bank, tab) =>
      tab !== api.core.Bank.BANK_SEARCH_TAB_INDEX && Number(bank?.getAmount?.(itemId) ?? 0) > 0);
  }
  function hasSpace(player, count = 1) {
    return player.getInventory().getFreeSlots() >= count;
  }
  function setFlag(player, flag) {
    player.setAttribute(FLAGS_ATTRIBUTE, flags(player) | flag);
  }
  function syncRescueQuestVarbits(player) {
    player.getPacketSender().sendVarbit(VARBIT_RFD, mainQuestValue(stage(player), player));
    syncDwarfQuestVarbits(player);
    syncGoblinQuestVarbits(player);
    syncDaveQuestVarbits(player);
    syncGuideQuestVarbits(player);
    syncPirateQuestVarbits(player);
    syncSkrachQuestVarbits(player);
    syncAmikQuestVarbits(player);
    syncAwowogeiQuestVarbits(player);
    const sender = player.getPacketSender();
    const main = mainQuestValue(stage(player), player);
    // The guests' 100*visible varbits (varp 679): all on as the feast starts, each off once its guest is
    // freed (RFD captures). The Culinaromancer's stays on until the quest is done.
    const council = stage(player) >= STAGE_OPENING_COMPLETE && !quest.isComplete(player)
      && !player.getAttribute(FEAST_PENDING_ATTRIBUTE);
    for (const [varbitId, flag] of GUEST_VISIBLE_VARBITS) sender.sendVarbit(varbitId, council && !hasFlag(player, flag) ? 1 : 0);
    sender.sendVarbit(CULINAROMANCER_VISIBLE_VARBIT, council ? 1 : 0);
    sender.sendVarbit(TIMEBUBBLE_EXPOSITION_VARBIT, player.getAttribute(TIMEBUBBLE_ATTRIBUTE) ? 1 : 0);
    Culinaromancer.syncVarbits(player);
    const completedRescues = [...RESCUE_QUEST_VARBITS.values()]
      .filter(([varbitId, completedValue]) => (sender.getVarbit?.(varbitId) ?? 0) >= completedValue).length;
    // hundred_subquest_tally: the freed council members alone (RFD-MountainDwarf: 1 with Evil Dave, 2 after the dwarf).
    sender.sendVarbit(1852, Math.max(0, completedRescues - (RESCUE_TALLY_HELD.has(player) ? 1 : 0)));
    // Native RFD children include Another Cook's Quest (state 2) and the final battle (5).
    sender.sendVarbit(SUBQUESTS_COMPLETED_VARBIT, completedRescues + (main >= 2 ? 1 : 0) + (main >= STAGE_COMPLETE ? 1 : 0));
  }
  function pirateQuestStage(player) {
    if (quest.isComplete(player) || hasFlag(player, 4)) return 110;
    const state = pirateState(player);
    const legacy = state & 8 ? 70 : state & 4 ? 40 : state & 2 ? 30 : state & 1 ? 10 : 0;
    return Math.max(Number(player.getAttribute(PIRATE_STAGE_ATTRIBUTE)) || 0, legacy);
  }
  function pirateRocks(player) { return Number(player.getAttribute(PIRATE_ROCKS_ATTRIBUTE)) || 0; }
  function pirateOnFloor(player) { return !!player.getAttribute(PIRATE_FLOOR_ATTRIBUTE); }
  function syncPirateQuestVarbits(player) {
    const sender = player.getPacketSender();
    const state = pirateState(player);
    sender.sendVarbit(1895, pirateQuestStage(player));
    // RFD-PiratePete: the rocks are a count in a pocket (hundred_pirate_rocks), not inventory items.
    sender.sendVarbit(1869, Math.min(5, pirateRocks(player)));
    sender.sendVarbit(1870, state & PIRATE_GUARDS_SPOKEN ? 1 : 0);
    sender.sendVarbit(1871, pirateOnFloor(player) ? 1 : 0);
    sender.sendVarbit(1872, player.getAttribute(PIRATE_FIRST_DIVE_ATTRIBUTE) ? 1 : 0);
    sender.sendVarbit(1875, Math.min(5, Number(player.getAttribute(PIRATE_HIDES_ATTRIBUTE)) || 0));
    // The Cook's answers already given (hundred_pirate_cod/meat/kelp/crumb_intro, capture ticks 132-160).
    for (const [bit, varbit] of PIRATE_INTRO_VARBITS) sender.sendVarbit(varbit, state & bit ? 1 : 0);
  }
  function setPirateStage(player, value) {
    const next = Math.max(Number(player.getAttribute(PIRATE_STAGE_ATTRIBUTE)) || 0, value);
    player.setAttribute(PIRATE_STAGE_ATTRIBUTE, next);
    syncPirateQuestVarbits(player);
  }
  function setPirateBits(player, bits) {
    setPirateState(player, pirateState(player) | bits);
    syncPirateQuestVarbits(player);
  }
  /**
   * The stage changes on the Cook's and Murphy's lines, at the tick the capture's varbit 1895 moves:
   * 20 with the Cook's recipe (tick 129), 30 when Murphy's crab talk is continued past its last line (502).
   */
  function handlePirateMilestoneLine(event) {
    const { player, npcId, text, pages } = event;
    if (hasFlag(player, 4) || stage(player) < STAGE_OPENING_COMPLETE) return;
    // Live sets 10 on the Continue after this last line of Aris's inspect (RFD-Start ticks 1015 -> 1016, varbit
    // 1895 0 -> 10); it is set as the line shows, one click early, so closing the chat here still gives the stage.
    if (BANQUET_ARIS_IDS.has(npcId) && text === "Ooooh yeah... I'll be right back!"
      && pages?.some(({ page, variants }) => page === PIRATE_PAGE && variants?.includes("starting-out-inspecting-pirate-pete"))) {
      setPirateStage(player, 10);
      return;
    }
    if (COOK_IDS.has(npcId)) {
      if (text === "Apparently you need Ground Cod, Ground Kelp, Ground Giant Crab Meat and Breadcrumbs.") {
        event.after = chainAfter(event.after, () => setPirateStage(player, 20));
      }
      const intro = PIRATE_COOK_INTROS.find(([line]) => text === line);
      if (intro) event.after = chainAfter(event.after, () => setPirateBits(player, intro[1]));
      if (text === "It's pretty simple actually. All you have to do is use the ingredients on each other and then cook the fishcakes on a range.") {
        event.after = chainAfter(event.after, () => setPirateStage(player, 100));
      }
      return;
    }
    if (npcId !== PORT_MURPHY_ID) return;
    if (text === "Well, I guess some people will do anything for a bit of fresh seafood.") {
      event.after = chainAfter(event.after, () => {
        setPirateState(player, pirateState(player) | 1);
        setPirateStage(player, 30);
      });
    }
  }
  function chainAfter(previous, next) {
    return typeof previous === "function" ? () => { previous(); next(); } : next;
  }
  /**
   * Nung's milestones (RFD-PiratePete): 50 once his first talk ends (tick 736); the hides change hands on his
   * "Gimme!" (1102, stage 60); 70 when the needle talk ends (1143); the needle and wire on his second "Gimme!" (1153, 80).
   */
  function handlePirateNungMilestoneLine(event) {
    const { player, npcId, text } = event;
    if (!NUNG_IDS.has(npcId) || hasFlag(player, 4) || stage(player) < STAGE_OPENING_COMPLETE) return;
    if (text === "You do dis, den maybe Nung let you swaps da big crunchy claws.") {
      event.after = chainAfter(event.after, () => setPirateStage(player, 50));
    } else if (text === "Silly round head fishy done good!  Gimme!") {
      event.after = chainAfter(event.after, () => handOverHides(player));
    } else if (text === "Nung thinks this is a useful fishy he finds. Gimme!") {
      event.after = chainAfter(event.after, () => handOverNeedleAndWire(player));
    }
  }
  function handlePirateSpokenMilestone(event) {
    const { player, npcId, text } = event;
    if (!NUNG_IDS.has(npcId) || hasFlag(player, 4) || stage(player) < STAGE_OPENING_COMPLETE) return;
    if (text === "Yeah, sounds it.") event.after = chainAfter(event.after, () => setPirateStage(player, 70));
  }
  /** "You hand over all the mudskipper hides." (tick 1102): every hide carried goes at once. */
  function handOverHides(player) {
    const carried = player.getInventory().getAmount(ItemIdentifiers.MUDSKIPPER_HIDE);
    if (carried <= 0) return;
    player.getInventory().deleteNumber(ItemIdentifiers.MUDSKIPPER_HIDE, carried);
    const given = Math.min(5, (Number(player.getAttribute(PIRATE_HIDES_ATTRIBUTE)) || 0) + carried);
    player.setAttribute(PIRATE_HIDES_ATTRIBUTE, given);
    player.sendMessage("You hand over all the mudskipper hides.");
    if (given >= 5) setPirateStage(player, 60);
    else syncPirateQuestVarbits(player);
  }
  function handOverNeedleAndWire(player) {
    if (!has(player, ItemIdentifiers.NEEDLE) || !has(player, ItemIdentifiers.BRONZE_WIRE, 3)) return;
    player.getInventory().deleteNumber(ItemIdentifiers.NEEDLE, 1);
    player.getInventory().deleteNumber(ItemIdentifiers.BRONZE_WIRE, 3);
    setPirateState(player, pirateState(player) | 8);
    setPirateStage(player, 80);
  }
  function handleAmikMilestoneLine(request) {
    const { player, npcId, text } = request;
    if (stage(player) < STAGE_OPENING_COMPLETE || hasFlag(player, 64)) return;
    // Line events fire as the chain is built, so the stage goes out as the line is shown (`before`) or passed (`after`).
    if (BANQUET_ARIS_IDS.has(npcId)
      && text?.includes("To protect this noble knight from the magic of the culinaromancer")) {
      request.before = () => setAmikStage(player, 5);
    } else if (COOK_IDS.has(npcId)
      && text === "Oh yes. You were quite adamant about it. Specifically black dragons. Specifically near the Evil Chicken's lair.") {
      // RFD-SirAmikVarze tick 599: chickenquest goes to 10 as "Oh yeah... I remember now..." shows.
      request.after = () => setAmikStage(player, 10);
    }
  }
  /**
   * RFD-KingAwowogei's milestones, each on its line: 1914 is 10 once the King's "NO! Now go away..."
   * is continued (tick 562) and 20 as Mizaru says where the ingredients are (701); the banana and
   * tree clues come as Iwazaru points west (726), the nut clue as he points south (906).
   */
  function handleAwowogeiMilestoneLine(request) {
    const { player, playing, npcId, pages } = request;
    const text = String(request.text ?? "").trim();
    if (stage(player) < STAGE_OPENING_COMPLETE || hasFlag(player, 128)) return;
    // Live sets 5 on the Continue after Aris's last inspect line (RFD-Start ticks 991 -> 992, varbit 1914 0 -> 5);
    // it is set as the line shows, one click early, so closing the chat here still gives the stage. The king's own line too.
    if ((npcId === NpcIdentifiers.AWOWOGEI && text === "What? No. Definitely not.")
      || (BANQUET_ARIS_IDS.has(npcId) && text === "Yes, of course."
        && pages?.some(({ page, variants }) => page === "Recipe for Disaster/Freeing King Awowogei"
          && variants?.includes("starting-out-inspecting-king-awowogei")))) {
      setAwowogeiStage(player, 5);
      return;
    }
    if (playing?.page !== AWOWOGEI_PAGE) return;
    if (text === "NO! Now go away and leave me in peace.") {
      request.after = () => {
        player.setAttribute(AWOWOGEI_STATE_ATTRIBUTE, awowogeiState(player) | 8 | 64);
        setAwowogeiStage(player, 10);
      };
    } else if (text.startsWith("Every monkey knows where to get hold of nuts and bananas")) {
      request.before = () => {
        player.setAttribute(AWOWOGEI_STATE_ATTRIBUTE, awowogeiState(player) | AWOWOGEI_MONKEYS_BRIEFED);
        setAwowogeiStage(player, 20);
      };
    } else if (text === "(Iwazaru nods enthusiastically and points West)") {
      request.before = () => setAwowogeiBits(player, 16);
    } else if (text === "(Iwazaru nods enthusiastically and points South)") {
      request.before = () => setAwowogeiBits(player, 32);
    }
  }
  function guideQuestStage(player) {
    if (quest.isComplete(player) || hasFlag(player, 8)) return 5;
    const state = Number(player.getAttribute(GUIDE_STATE_ATTRIBUTE)) || 0;
    const legacy = (state & 7) === 7 ? 3 : state !== 0 ? 2 : 0;
    return Math.max(Number(player.getAttribute(GUIDE_STAGE_ATTRIBUTE)) || 0, legacy);
  }
  function syncGuideQuestVarbits(player) {
    // The hand-in clears the quiz varbits with the rescue (RFD-LumbridgeGuide tick 2403).
    const freed = hasFlag(player, 8);
    const state = freed ? 0 : Number(player.getAttribute(GUIDE_STATE_ATTRIBUTE)) || 0;
    const quiz = (!freed && player.getAttribute(GUIDE_QUIZ_ATTRIBUTE)) || {};
    const sender = player.getPacketSender();
    sender.sendVarbit(1896, guideQuestStage(player));
    sender.sendVarbit(1894, state & 1 ? 1 : 0);
    sender.sendVarbit(1897, state & 4 ? 1 : 0);
    sender.sendVarbit(1898, state & 2 ? 1 : 0);
    sender.sendVarbit(1899, state & 8 ? 1 : 0);
    sender.sendVarbit(1900, Number(quiz.q1) || 0);
    sender.sendVarbit(1901, Number(quiz.q2) || 0);
    sender.sendVarbit(1902, Number(quiz.tot) || 0);
    sender.sendVarbit(1903, Number(quiz.last) || 0);
  }
  function setGuideStage(player, value) {
    const next = Math.max(Number(player.getAttribute(GUIDE_STAGE_ATTRIBUTE)) || 0, value);
    player.setAttribute(GUIDE_STAGE_ATTRIBUTE, next);
    syncGuideQuestVarbits(player);
  }
  function handleGuideMilestoneLine({ player, npcId, text, pages }) {
    if (stage(player) < STAGE_OPENING_COMPLETE || hasFlag(player, 8)) return;
    // Live sets 1 as the player accepts (RFD-Start capture, varbit 1896 0 -> 1 on this line).
    if (BANQUET_ARIS_IDS.has(npcId) && text === "Yes, I'm sure I can make a cake."
      && pages?.some(({ page, variants }) => page === "Recipe for Disaster/Freeing the Lumbridge Guide"
        && variants?.includes("starting-out-inspecting-the-lumbridge-guide"))) {
      setGuideStage(player, 1);
    }
  }
  function dwarfQuestStage(player) {
    if (quest.isComplete(player) || hasFlag(player, 1)) return 60;
    const saved = Number(player.getAttribute(DWARF_STAGE_ATTRIBUTE)) || 0;
    const state = dwarfState(player);
    const legacy = state & 0x800 ? 50 : state & 0x400 ? 40 : state & 0x200 ? 30
      : (state & 7) > 0 || state & DWARF_DAD_MET ? 20 : 0;
    return Math.max(saved, legacy);
  }
  /** Rohak has told his name (his first talk), or later: anything he did since implies it. */
  function dwarfDadMet(player) {
    return (dwarfState(player) & (DWARF_DAD_MET | 7 | 0xE00)) !== 0 || hasFlag(player, 1) || quest.isComplete(player);
  }
  /**
   * The capture's varbits (RFD-MountainDwarf): hundred_dwarf_quest 1892 is the stage; hundred_dwarf_beer 1891 is
   * the barmaid's secret (tick 464); hundred_dwarf_multi_dad 1890 picks Rohak's form, 0 "An old Dwarf", 1 Rohak,
   * 2 drunk Rohak at his table (npc 6255), from the "Several beers later" box (1015) until the fee is agreed (1046), then again
   * from his first sobering step on (1089, paid or not: recordings 1003072 and 1003172 have it before the fee, and still
   * after the rescue); hundred_dwarf_drunk 1893 counts the ales and sobers down (DWARF_SOBER_TICKS).
   */
  function syncDwarfQuestVarbits(player) {
    const state = dwarfState(player);
    const progress = dwarfQuestStage(player);
    const sender = player.getPacketSender();
    sender.sendVarbit(1892, progress);
    sender.sendVarbit(1891, state & DWARF_BEER_KNOWN || progress >= 60 ? 1 : 0);
    sender.sendVarbit(1890, progress >= 50 ? 2 : progress >= 30 ? ((state & 7) < 4 ? 2 : 1) : state & DWARF_DRUNK_AT_TABLE ? 2 : dwarfDadMet(player) ? 1 : 0);
    sender.sendVarbit(1893, state & 7);
    // 100dwarfvisible: the frozen dwarf still sits at the banquet (cleared on the rescue, tick 1301).
    sender.sendVarbit(1858, stage(player) >= STAGE_OPENING_COMPLETE && progress < 60 ? 1 : 0);
  }
  /**
   * Rohak sobers from his first ale on (DWARF_SOBER_TICKS). Ours: sobering below four ales before the deal, he is up from
   * his table and needs another ale, as the Wiki has it but no recording shows.
   */
  function startDwarfSobering(player) {
    if (DWARF_SOBER_TIMERS.has(player) || (dwarfState(player) & 7) === 0) return;
    const { Task, TaskManager, World } = api.core;
    let due = World.getProcessCycle() + DWARF_SOBER_TICKS;
    const task = new (class extends Task {
      constructor() { super(1, {}); }
      execute() {
        const count = dwarfState(player) & 7;
        if (player.isRegistered?.() === false || count === 0) return this.stop();
        if (World.getProcessCycle() < due || DWARF_HELD.has(player) || player.hasBlockingInterface?.()) return;
        // Saves from before the stage was stored know his first talk only by the ales, so it is kept as they wear off.
        player.setAttribute(DWARF_STATE_ATTRIBUTE,
          (dwarfState(player) & ~(7 | DWARF_DRUNK_AT_TABLE)) | DWARF_DAD_MET | (count - 1));
        syncDwarfQuestVarbits(player);
        // 1003172 tick 855, by his table. 4 to 3 is silent there (755), and so are the steps of players elsewhere; no
        // recording has a player near him for the last two.
        const table = new api.core.Location(DWARF_CAKE_TABLE.x, DWARF_CAKE_TABLE.y, DWARF_CAKE_TABLE.z);
        if (count === 3 && player.getLocation().isWithinDistance(table, DWARF_SEEN_WITHIN)) {
          player.sendMessage("Rohak the dwarf looks a little more sober.");
        }
        due = World.getProcessCycle() + DWARF_SOBER_TICKS;
      }
      stop() {
        super.stop();
        if (DWARF_SOBER_TIMERS.get(player) === this) DWARF_SOBER_TIMERS.delete(player);
      }
    })();
    DWARF_SOBER_TIMERS.set(player, task);
    TaskManager.submit(task);
  }
  function goblinQuestStage(player) {
    if (quest.isComplete(player) || hasFlag(player, 2)) return 40;
    const saved = Number(player.getAttribute(GOBLIN_STAGE_ATTRIBUTE)) || 0;
    const state = goblinState(player);
    const legacy = state & GOBLIN_SLOP_RECEIVED ? 35 : state & 2 ? 15 : 0;
    return Math.max(saved, legacy);
  }
  function syncGoblinQuestVarbits(player, exploding = false) {
    const state = goblinState(player);
    player.getPacketSender().sendVarbit(1867, goblinQuestStage(player));
    // 100goblin_explosion: 2 once the cauldron has gone up (RFD-GoblinGenerals tick 919).
    player.getPacketSender().sendVarbit(1868, (state & 2) !== 0 && (exploding || !GoblinCook.playing(player)) ? 2 : 0);
  }
  function setGoblinStage(player, value) {
    const next = Math.max(Number(player.getAttribute(GOBLIN_STAGE_ATTRIBUTE)) || 0, value);
    player.setAttribute(GOBLIN_STAGE_ATTRIBUTE, next);
    syncGoblinQuestVarbits(player);
  }
  function daveQuestStage(player) {
    if (quest.isComplete(player) || hasFlag(player, 16)) return 5;
    const saved = Number(player.getAttribute(DAVE_STAGE_ATTRIBUTE)) || 0;
    const state = Number(player.getAttribute(DAVE_STATE_ATTRIBUTE)) || 0;
    const legacy = state & 4 ? 4 : state & 2 ? 2 : state & 1 ? 1 : 0;
    return Math.max(saved, legacy);
  }
  function syncDaveQuestVarbits(player) {
    const recipe = player.getAttribute(DAVE_RECIPE_ATTRIBUTE) ?? {};
    const stew = player.getAttribute(DAVE_STEW_ATTRIBUTE)?.doses ?? {};
    player.getPacketSender().sendVarbit(1878, daveQuestStage(player));
    for (const [color, currentVarbit, targetVarbit] of [
      ["red", 1879, 1883], ["yellow", 1880, 1884],
      ["brown", 1881, 1885], ["orange", 1882, 1886],
    ]) {
      player.getPacketSender().sendVarbit(currentVarbit, Number(stew[color]) || 0);
      player.getPacketSender().sendVarbit(targetVarbit, Number(recipe[color]) || 0);
    }
  }
  function setDaveStage(player, value) {
    const next = Math.max(Number(player.getAttribute(DAVE_STAGE_ATTRIBUTE)) || 0, value);
    player.setAttribute(DAVE_STAGE_ATTRIBUTE, next);
    syncDaveQuestVarbits(player);
  }
  function handleDaveMilestoneLine(event) {
    const { player, npcId, text } = event;
    if (stage(player) < STAGE_OPENING_COMPLETE || hasFlag(player, 16)) return;
    // Live sets 1 on this line (RFD-Start capture, varbit 1878 0 -> 1).
    if (BANQUET_ARIS_IDS.has(npcId) && text === "Yes. He lives in Edgeville.") {
      setDaveStage(player, 1);
      return;
    }
    if (EVIL_DAVE_IDS.has(npcId)
      && text?.includes("Well it tasted like the stews my mum makes. She puts these spices in them.")) {
      player.setAttribute(DAVE_STATE_ATTRIBUTE, (Number(player.getAttribute(DAVE_STATE_ATTRIBUTE)) || 0) | 1);
      if (!player.getAttribute(DAVE_RECIPE_ATTRIBUTE)) {
        const recipe = Object.fromEntries(DAVE_SPICES.map(({ color }) => [color, 1 + Math.floor(Math.random() * 3)]));
        player.setAttribute(DAVE_RECIPE_ATTRIBUTE, recipe);
      }
      // Capture tick 840: varbit 1878 goes to 2 as the player continues past this line.
      event.after = () => setDaveStage(player, 2);
      return;
    }
    if (DORIS_IDS.has(npcId) && text?.includes("I'd better go and kill some hell-rats then.")) {
      player.setAttribute(DAVE_STATE_ATTRIBUTE, (Number(player.getAttribute(DAVE_STATE_ATTRIBUTE)) || 0) | 2);
      setDaveStage(player, 3);
    }
  }
  function handleGoblinMilestoneLine(event) {
    const { player, npcId, text } = event;
    if (stage(player) < STAGE_OPENING_COMPLETE || hasFlag(player, 2)) return;
    if (BANQUET_ARIS_IDS.has(npcId) && text?.includes("Well you could try asking some of the other goblins")) {
      setGoblinStage(player, 5);
      return;
    }
    if (!GOBLIN_COOK_IDS.has(npcId)) return;
    // RFD-GoblinGenerals tick 814: 100goblin is 10 as the cook names the charcoal.
    if (text?.includes("Is called charcoal.")) setGoblinStage(player, 10);
    else if (text?.includes("Bring 'em all to me and Mudknuckles will make suitable dish.")) setGoblinStage(player, 30);
  }
  function setDwarfStage(player, value) {
    const next = Math.max(Number(player.getAttribute(DWARF_STAGE_ATTRIBUTE)) || 0, value);
    player.setAttribute(DWARF_STAGE_ATTRIBUTE, next);
    syncDwarfQuestVarbits(player);
  }
  function handleDwarfMilestoneLine(event) {
    const { player, npcId, text } = event;
    if (stage(player) < STAGE_OPENING_COMPLETE || hasFlag(player, 1)) return;
    if (BANQUET_ARIS_IDS.has(npcId)
      // Live sets 10 on Aris's first line (RFD-Start capture, varbit 1892 0 -> 10).
      && text?.startsWith("To protect our short angry friend from the culinaromancer's magics")) {
      setDwarfStage(player, 10);
      return;
    }
    if ([NpcIdentifiers.EMILY, NpcIdentifiers.KAYLEE, NpcIdentifiers.TINA, NpcIdentifiers.TINA_2].includes(npcId)
      && text?.startsWith("Mmmmm... the secret is in the gold.")) {
      // Only hundred_dwarf_beer: the stage stays 10 until Rohak's first talk (capture tick 464).
      player.setAttribute(DWARF_STATE_ATTRIBUTE, dwarfState(player) | DWARF_BEER_KNOWN);
      syncDwarfQuestVarbits(player);
      return;
    }
    if (!DWARF_NPCS.has(npcId)) return;
    // Rohak's own steps land as the line shows, not when the talk is laid out.
    if (text?.startsWith("You're delusional. Never would old Rohak give away his special recipe")) {
      // Capture tick 839: stage 20 and Rohak's name (multi_dad 1) as he says it.
      event.before = () => {
        player.setAttribute(DWARF_STATE_ATTRIBUTE, dwarfState(player) | DWARF_DAD_MET);
        setDwarfStage(player, 20);
      };
    } else if (text === "Fer you! Anyfin'! Fer a price of course!") {
      // Tick 1046: he stands up for the deal, until his next sobering step.
      event.before = () => {
        player.setAttribute(DWARF_STATE_ATTRIBUTE, dwarfState(player) | 0x200);
        setDwarfStage(player, 30);
      };
    } else if (text?.startsWith("You didn't say I'd have to run around... but ok!")) {
      // Stage 40 on the line after the fee's box (tick 1086).
      event.before = () => {
        player.setAttribute(DWARF_STATE_ATTRIBUTE, dwarfState(player) | 0x400);
        setDwarfStage(player, 40);
      };
    }
  }
  /**
   * Live sets hundred_timebubble_exposition on "So... I don't suppose..." (RFD-Start capture tick 1248, varp
   * 678 bit 22), the line after the first-time talk. The imported transcript ends that talk one line early
   * (its "end" after "Gah!..."), so its last line sets it too.
   */
  const TIMEBUBBLE_LINES = new Set(["So... I don't suppose you can remember exactly how I defeated him can you?",
    "Gah! This time travel stuff makes my head hurt!"]);
  /**
   * Another Cook's Quest's own scroll, on the hand-in's tick (RFD-Start tick 354), before the feast. The Cook
   * goes on once it is closed (tick 364).
   */
  const OPENING_SCROLL = { title: "You have assisted the Lumbridge Cook... again!", model: ItemIdentifiers.CHEFS_HAT,
    zoom: 400, position: [78, 128],
    lines: ["1 Quest Point", "An invitation to the most", "amazing feast you will ever", "see!"] };
  /** RFD-Start capture tick 364: the game message arrives with the Cook's first line after the hand-in. */
  const FEAST_PROMPT_LINE = "You absolutely MUST go through into the dining room just there and see the feast I have prepared.";
  function handleFeastPromptLine(event) {
    if (!COOK_IDS.has(event.npcId) || event.text !== FEAST_PROMPT_LINE) return;
    const before = event.before;
    event.before = () => {
      before?.();
      event.player.sendMessage("Honestly, you must go and look at the amazing feast that's been prepared!");
    };
  }

  function handleTimebubbleLine({ player, npcId, text }) {
    if (!COOK_IDS.has(npcId) || stage(player) < STAGE_OPENING_COMPLETE || player.getAttribute(TIMEBUBBLE_ATTRIBUTE)
      || !TIMEBUBBLE_LINES.has(text)) return;
    player.setAttribute(TIMEBUBBLE_ATTRIBUTE, true);
    player.getPacketSender().sendVarbit(TIMEBUBBLE_EXPOSITION_VARBIT, 1);
  }
  function handleRescueStatusQuery(event) {
    const { player, rescue } = event;
    const flag = {
      "mountain-dwarf": 1,
      goblins: 2,
      "pirate-pete": 4,
      "lumbridge-guide": 8,
      "evil-dave": 16,
      "skrach-uglogwee": 32,
      "sir-amik": 64,
      "king-awowogei": 128,
    }[rescue];
    // A finished quest means every rescue, as the subquest stage readers above already treat it.
    if (player && flag !== undefined) event.complete = quest.isComplete(player) || hasFlag(player, flag);
    // `stage`: the rescue's own stage, as its journal reads it (Pirate Pete: 80 once Nung opens the crab pen, 110 freed).
    const read = journalStages.get({
      "mountain-dwarf": "Mountain Dwarf", goblins: "Wartface & Bentnoze", "pirate-pete": "Pirate Pete",
      "lumbridge-guide": "Lumbridge Guide", "evil-dave": "Evil Dave", "skrach-uglogwee": "Skrach Uglogwee",
      "sir-amik": "Sir Amik Varze", "king-awowogei": "King Awowogei",
    }[rescue]);
    if (player && read) event.stage = read(player);
  }
  /**
   * A rescue by its Wiki name: "Recipe for Disaster/Freeing Pirate Pete", "Freeing Pirate Pete", or
   * the Shattered Relics /Unlocks table's "Freeing Awowogei" for King Awowogei's.
   */
  function rescueNamed(name) {
    const wanted = String(name ?? "").replace(/^Recipe for Disaster\//, "");
    return RESCUES.find(({ page }) => {
      const own = page.replace(/^Recipe for Disaster\//, "");
      return own === wanted || own.replace("Freeing King ", "Freeing ") === wanted;
    }) ?? null;
  }
  /**
   * `recipe-for-disaster:complete-rescue` { player, name } -> { known, completed }: a league completes a
   * rescue as part of a quest pack or area (Shattered Relics /Unlocks: "Completes part of Recipe for
   * Disaster"): the rescue's flag, its quest list entry and its quest point, with none of the
   * rescue's own XP or item handover. `known` is false for a name that is no rescue.
   */
  function handleCompleteRescue(event) {
    const rescue = event?.player ? rescueNamed(event.name) : null;
    event.known = rescue !== null;
    if (!rescue) return;
    event.completed = completed(event.player, rescue.flag);
  }
  function hasFlag(player, flag) { return (flags(player) & flag) !== 0; }
  function atShadowUzerDave(player) {
    const location = player.getLocation?.();
    return !!location && SHADOW_UZER_DAVE_AREA.levels.includes(location.getZ()) &&
      location.getX() >= SHADOW_UZER_DAVE_AREA.minX && location.getX() <= SHADOW_UZER_DAVE_AREA.maxX &&
      location.getY() >= SHADOW_UZER_DAVE_AREA.minY && location.getY() <= SHADOW_UZER_DAVE_AREA.maxY;
  }
  function frozenRoomFromCache() {
    if (frozenRoomLayout) return frozenRoomLayout;
    const { CacheDefinitions, Location, MapObjects } = api.core;
    // The room's own empty chair, by the Culinaromancer, and the generals' stand only in the frozen copy.
    const ids = new Set([...FROZEN_ROOM_LOCS.map((name) => CacheDefinitions.getLocId(name)), ...COUNCIL_LOC_FLAGS.keys(),
      GENERALS_CHAIR, EMPTY_CHAIR]);
    const { minX, maxX, minY, maxY, z } = FROZEN_ROOM_SOURCE;
    const layout = [];
    for (let x = minX; x <= maxX; x++) {
      for (let y = minY; y <= maxY; y++) {
        for (const object of MapObjects.getObjectsAt(new Location(x, y, z), null)) {
          if (!ids.has(object.getId())) continue;
          layout.push({ id: object.getId(), x, y: y + FROZEN_ROOM_OFFSET_Y, z, type: object.getType(), face: object.getFace() });
        }
      }
    }
    return frozenRoomLayout = layout;
  }
  /** What a loc of the frozen room is for this player: itself, a freed guest's empty chair, or nothing. */
  function frozenRoomLoc(player, loc) {
    const flag = loc.id === GENERALS_CHAIR ? GENERALS_FLAG : COUNCIL_LOC_FLAGS.get(loc.id) ?? 0;
    if (!hasFlag(player, flag) && !(flag && quest.isComplete(player))) return loc;
    // The two generals go; the chair between them is the one that stays.
    if (flag === GENERALS_FLAG && loc.id !== GENERALS_CHAIR) return null;
    return { ...loc, id: loc.id === ObjectIdentifiers.SKRACH_UGLOGWEE_2 ? EMPTY_CHAIR_OGRE : EMPTY_CHAIR };
  }
  function emptyChairs(player) {
    return frozenRoomFromCache().map((loc) => frozenRoomLoc(player, loc))
      .filter((loc) => loc?.id === EMPTY_CHAIR || loc?.id === EMPTY_CHAIR_OGRE);
  }
  function showFrozenRoom(player, wanted = frozenRoomFromCache().map((loc) => frozenRoomLoc(player, loc)).filter(Boolean)) {
    const { GameObject, Location, ObjectManager } = api.core;
    const previous = FROZEN_ROOM_BY_PLAYER.get(player) ?? [];
    const current = previous.filter(object => {
      if (wanted.some(({ id, x, y, z }) => object.getId() === id
        && object.getLocation().equals(new Location(x, y, z)))) return true;
      ObjectManager.deregister(object, true);
      return false;
    });
    for (const { id, x, y, z, type, face } of wanted) {
      const location = new Location(x, y, z);
      if (current.some(object => object.getId() === id && object.getLocation().equals(location))) continue;
      const object = new GameObject(id, location, type, face, null).setOwner(player);
      ObjectManager.register(object, true);
      current.push(object);
    }
    FROZEN_ROOM_BY_PLAYER.set(player, current);
  }
  function hideFrozenRoom(player) {
    for (const object of FROZEN_ROOM_BY_PLAYER.get(player) ?? []) api.core.ObjectManager.deregister(object, true);
    FROZEN_ROOM_BY_PLAYER.delete(player);
  }
  function spawnCouncil(player) {
    if (AllFreed.get(player)) return;
    if (stage(player) < STAGE_OPENING_COMPLETE || quest.isComplete(player)
      || player.getAttribute(FEAST_PENDING_ATTRIBUTE) || Feast.get(player)) {
      // Ours: the large doors still lead here after the quest. Nobody is frozen then, but the map's own chair for the
      // feast's squabbling generals (100_goblin_vibrating_chair) would hang in the air, so the empty ones stay.
      if (quest.isComplete(player) && inZone(player, DINING_DIMENSION)) showFrozenRoom(player, emptyChairs(player));
      else hideFrozenRoom(player);
      return;
    }
    if (inZone(player, DINING_DIMENSION)) showFrozenRoom(player);
    else hideFrozenRoom(player);
    const spawns = [...COUNCIL_SPAWNS, { id: NpcIdentifiers.CULINAROMANCER_2, x: FEAST_HEAD[0], y: FEAST_HEAD[1] }].filter(({ id }) => {
      const rescue = RESCUES.find((entry) => entry.ids.includes(id));
      return !rescue;
    });
    const existing = COUNCIL_BY_PLAYER.get(player);
    if (existing?.length === spawns.length && existing.every((npc) => npc?.isRegistered?.() !== false)) return;
    for (const npc of existing ?? []) api.removeNpc?.(npc);
    COUNCIL_BY_PLAYER.set(player, spawns.map((spawn) => {
      const npc = api.spawnNpc({ ...spawn, z: 0, wanderRadius: 0, owner: player, ownerOnly: true });
      const prefix = FEAST_POSES.get(spawn.id);
      if (npc && prefix) frozenPose(npc, prefix);
      return npc;
    }).filter(Boolean));
  }
  function completed(player, flag) {
    if (hasFlag(player, flag)) return false;
    setFlag(player, flag);
    syncRescueQuestVarbits(player);
    awardPoint(player);
    spawnCouncil(player);
    return true;
  }
  function awardPoint(player) {
    const points = (Number(player.getAttribute(QUEST_POINTS_ATTRIBUTE)) || 0) + 1;
    player.setAttribute(QUEST_POINTS_ATTRIBUTE, points);
    player.getPacketSender().sendConfig(101, points);
    refreshQuestList(player);
  }
  function level(player, skill) {
    return player.getSkillManager().getCurrentLevel(skill);
  }
  function skrachState(player) { return Number(player.getAttribute(SKRACH_STATE_ATTRIBUTE)) || 0; }
  function skrachQuestStage(player) {
    if (quest.isComplete(player) || hasFlag(player, 32)) return 170;
    const state = skrachState(player);
    // Saves from before the capture's values: the steps the state bits record.
    // Main's bits: 8 on Feldip, 16 chompy cooked (the boat had come: 100), 256 the arrow, 4 hollowed, 2 trimmed, 128 the tree pushed, 1 agreed.
    const legacy = state & 8 ? 100 : state & 16 ? 100 : state & 256 ? 80 : state & 4 ? 70 : state & 2 ? 60
      : state & 128 ? 50 : state & 1 ? 30 : 0;
    const old = SKRACH_OLD_STAGES.get(Number(player.getAttribute(SKRACH_STAGE_ATTRIBUTE)) || 0) ?? 0;
    return Math.max(Number(player.getAttribute(SKRACH_PROGRESS_ATTRIBUTE)) || 0, old, legacy);
  }
  /**
   * Varp 684 from the progress (RFD-SkrachUglogwee): Rantz by the tree (1905) from 30 until Skrach is free, the tree
   * (1906) kicked over at 50, trimmed at 60, hollowed at 70 and gone with the boat at 90, the arrow (1907) from 80,
   * the boat (1908) from 100 and the free ride (1909) once taken.
   */
  function syncSkrachQuestVarbits(player) {
    const state = skrachState(player);
    const progress = skrachQuestStage(player);
    const sender = player.getPacketSender();
    sender.sendVarbit(1904, progress);
    sender.sendVarbit(1905, progress >= 30 && progress < 170 ? 1 : 0);
    sender.sendVarbit(1906, progress >= 90 ? 5 : progress >= 70 ? 4 : progress >= 60 ? 3 : progress >= 50 ? 2 : 0);
    sender.sendVarbit(1907, progress >= 80 ? 1 : 0);
    sender.sendVarbit(VARBIT_OGRE_BOAT, progress >= 100 ? 1 : 0);
    sender.sendVarbit(1909, state & SKRACH_FREE_RIDE_TAKEN ? 1 : 0);
  }
  function setSkrachStage(player, value) {
    player.setAttribute(SKRACH_PROGRESS_ATTRIBUTE, Math.max(skrachQuestStage(player), value));
    syncSkrachQuestVarbits(player);
  }
  function setSkrachBit(player, bit) {
    player.setAttribute(SKRACH_STATE_ATTRIBUTE, skrachState(player) | bit);
    syncSkrachQuestVarbits(player);
  }
  function completedQuest(player, key) {
    return require("../QuestRuntime").getRegisteredQuests()
      .find((entry) => entry.key === key)?.isComplete(player) === true;
  }
  function oneSmallFavourAtRantz(player) {
    const osf = require("../QuestRuntime").getRegisteredQuests()
      .find((entry) => entry.key === "one_small_favour");
    return osf ? OSF_RANTZ_STAGES.has(osf.getStage(player)) : false;
  }
  function hasKharaziAccess(player) {
    const quests = require("../QuestRuntime").getRegisteredQuests();
    const legends = quests.find((entry) => entry.key === "legends_quest");
    return ["family_crest", "heroes_quest", "lost_city", "merlins_crystal", "shield_of_arrav",
      "dragon_slayer_i", "shilo_village", "jungle_potion", "druidic_ritual", "underground_pass",
      "biohazard", "plague_city", "waterfall_quest"]
      .every((key) => completedQuest(player, key)) && legends?.isStarted(player) === true;
  }
  function rescueRequirement(player, flag) {
    const all = (keys) => keys.every((key) => completedQuest(player, key));
    const checks = {
      1: [completedQuest(player, "fishing_contest")],
      2: [completedQuest(player, "goblin_diplomacy")],
      4: [level(player, Skill.COOKING) >= 31],
      8: [level(player, Skill.COOKING) >= 40, all(["big_chompy_bird_hunting", "biohazard", "demon_slayer",
        "murder_mystery", "nature_spirit", "witchs_house"])],
      16: [level(player, Skill.COOKING) >= 25, all(["gertrudes_cat", "shadow_of_the_storm"])],
      32: [level(player, Skill.COOKING) >= 41, level(player, Skill.FIREMAKING) >= 20,
        completedQuest(player, "big_chompy_bird_hunting")],
      64: [(Number(player.getAttribute(QUEST_POINTS_ATTRIBUTE)) || 0) >= 107, hasKharaziAccess(player)],
      128: [level(player, Skill.COOKING) >= 70, level(player, Skill.AGILITY) >= 48,
        completedQuest(player, "monkey_madness_i")],
    }[flag] ?? [];
    return checks.every(Boolean);
  }
  function rescueRequirementText(flag) {
    return ({
      1: "You need to complete Fishing Contest before helping the Mountain Dwarf.",
      2: "You need to complete Goblin Diplomacy before helping the goblin generals.",
      4: "You need level 31 Cooking before helping Pirate Pete.",
      8: "You need level 40 Cooking, Big Chompy Bird Hunting, Biohazard, Demon Slayer, Murder Mystery, Nature Spirit and Witch's House before helping the Lumbridge Guide.",
      16: "You need level 25 Cooking, Gertrude's Cat and Shadow of the Storm before helping Evil Dave.",
      32: "You need level 41 Cooking, level 20 Firemaking and completion of Big Chompy Bird Hunting before helping Skrach.",
      64: "You need 107 quest points, the Legends' Quest prerequisites and access to the Kharazi Jungle before helping Sir Amik.",
      128: "You need level 70 Cooking, level 48 Agility and Monkey Madness I before helping King Awowogei.",
    })[flag];
  }
  function pirateState(player) { return Number(player.getAttribute(PIRATE_ATTRIBUTE)) || 0; }
  function setPirateState(player, value) { player.setAttribute(PIRATE_ATTRIBUTE, value | 0); }
  function goblinState(player) { return Number(player.getAttribute(GOBLIN_STATE_ATTRIBUTE)) || 0; }
  function dwarfState(player) { return Number(player.getAttribute(DWARF_STATE_ATTRIBUTE)) || 0; }
  function inZone(player, zone) {
    const loc = player.getLocation?.();
    return !!loc && loc.getZ() === zone.z && loc.getX() >= zone.minX && loc.getX() <= zone.maxX
      && loc.getY() >= zone.minY && loc.getY() <= zone.maxY;
  }
  function moveTo(player, x, y, z) {
    player.moveTo(new api.core.Location(x, y, z));
  }
  function addItem(player, itemId, amount = 1) {
    if (hasSpace(player)) player.getInventory().adds(itemId, amount);
    else player.sendMessage("You need some inventory space first.");
  }
  function equipmentId(player, slot) { return player.getEquipment().get(slot)?.getId?.(); }
  function hasOrEquipped(player, itemId, slot) {
    return has(player, itemId) || equipmentId(player, slot) === itemId;
  }
  /** Wiki (Mogre Camp, oldid=15434803): the Medallion of the Deep on the neck stands in for the fishbowl helmet and the diving apparatus. */
  function wearsMedallion(player) {
    return equipmentId(player, api.core.Equipment.AMULET_SLOT) === ItemIdentifiers.MEDALLION_OF_THE_DEEP;
  }
  function dressedToDive(player) {
    const { HEAD_SLOT, CAPE_SLOT } = api.core.Equipment;
    return wearsMedallion(player) || (equipmentId(player, HEAD_SLOT) === ItemIdentifiers.FISHBOWL_HELMET
      && equipmentId(player, CAPE_SLOT) === ItemIdentifiers.DIVING_APPARATUS);
  }
  /** Ours: Murphy has no spare to hand a player who wears the medallion instead. */
  function lostDivingGear(player, itemId, slot) {
    return !wearsMedallion(player) && !hasOrEquipped(player, itemId, slot);
  }
  function carriedWeight(player) {
    let weight = 0;
    for (const container of [player.getInventory(), player.getEquipment()]) {
      const items = container.getItems?.() ?? [];
      for (const item of items) {
        if (item?.getId?.() > 0 && item.getAmount?.() > 0) {
          weight += Number(item.getDefinition?.().getWeight?.()) || 0;
        }
      }
    }
    return weight;
  }
  /** A cat in the inventory, as the pet system knows them (a catspeak amulet is none). */
  function hasPetCarried(player) {
    const request = { player, cats: [] };
    api.emitCustomEvent("pets:cats", request);
    return request.cats.some((cat) => cat.itemId);
  }
  function follower(player) {
    const npc = player.getAttribute("pets:current");
    return npc?.isRegistered?.() ? npc : null;
  }
  function followerIsCat(player) {
    const npc = follower(player);
    if (!npc) return false;
    const name = api.core.NpcDefinition.forId(npc.getId())?.getName?.() ?? "";
    return /(?:kitten|cat|hellcat|wily cat)/i.test(name);
  }
  function hasCookAssistant(player) {
    return require("../QuestRuntime").getRegisteredQuests()
      .find((entry) => entry.key === "cooks_assistant")?.isComplete(player) === true;
  }
  function meetsOpeningRequirements(player) {
    return hasCookAssistant(player) && level(player, Skill.COOKING) >= 10;
  }

  /** Demon Slayer's lamp claim on Varrock Aris still outstanding (its selector's decision, mirrored). */
  function demonSlayerLampsOutstanding(player) {
    const request = { player, key: "demon_slayer", complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    if (request.complete !== true) return true;
    const ds = require("../QuestRuntime").getRegisteredQuests().find((entry) => entry.key === "demon_slayer");
    if (ds?.experienceWithheld?.(player)) return false;
    const used = Math.max(0, Math.min(2, Math.floor(Number(player.getAttribute("demon-slayer:lamps-used")) || 0)));
    if (used >= 2) return false;
    const lampId = require("../../items/QuestRewardLamps.plugin").LAMP_IDS.DEMON_SLAYER;
    const banked = player.getBanks().reduce((count, bank, index) =>
      count + (index === api.core.Bank.BANK_SEARCH_TAB_INDEX ? 0 : (bank?.getAmount(lampId) ?? 0)), 0);
    return 2 - used - player.getInventory().getAmount(lampId) - banked > 0;
  }

  function selectVariant({ npcId, player, pages }) {
    if (!player || !pages?.length) return null;
    const page = pages.find((entry) => entry.page === PAGE);
    const amik = RESCUES.find((entry) => entry.flag === 64);
    if (amik && WISE_OLD_MAN_IDS.has(npcId) && stage(player) >= STAGE_OPENING_COMPLETE
      && !hasFlag(player, 64) && Number(player.getAttribute(AMIK_STATE_ATTRIBUTE)) === 1
      && !(Number(player.getAttribute(AMIK_WOM_BRIEFED_ATTRIBUTE)) >= 1)
      && pages.some((entry) => entry.page === amik.page)) {
      return { page: amik.page, variant: "finding-the-lair-talking-to-the-wise-old-man" };
    }
    if (COOK_IDS.has(npcId) && page) {
      // After the feast the Lumbridge Cook gives his standard after-RfD talk; without this the
      // pick falls through to his pre-quest greetings.
      if (quest.isComplete(player) && pages.some((entry) => entry.page === "Cook (Lumbridge)")) {
        return { page: "Cook (Lumbridge)", variant: "standard-dialogue-after-recipe-for-disaster" };
      }
      if (recoverOpeningFeast(player)) syncRescueQuestVarbits(player);
      if (stage(player) === 0 && hasCookAssistant(player)) return { page: PAGE, variant: "starting-out" };
      if (stage(player) === STAGE_STARTED) {
        const all = [ItemIdentifiers.EYE_OF_NEWT, ItemIdentifiers.GREENMANS_ALE,
          ItemIdentifiers.ROTTEN_TOMATO, ItemIdentifiers.DIRTY_BLAST].every((id) => has(player, id));
        return { page: PAGE, variant: all
          ? "d-j-vu-talking-to-the-cook-with-all-of-the-ingredients"
          : "d-j-vu-talking-to-the-cook-without-all-of-the-ingredients" };
      }
      if (stage(player) >= STAGE_OPENING_COMPLETE && !quest.isComplete(player)) {
        return { page: PAGE, variant: player.getAttribute(FEAST_PENDING_ATTRIBUTE)
          ? "d-j-vu-talking-to-the-cook-again" : "recipe-for-success" };
      }
    }
    // After the feast Varrock's Aris tells of the culinaromancer instead of her usual greeting,
    // unless Demon Slayer's lamp claim still stands between her and the player.
    if (npcId === NpcIdentifiers.ARIS && quest.isComplete(player) && pages.some((entry) => entry.page === "Aris")) {
      return demonSlayerLampsOutstanding(player) ? null : { page: "Aris", variant: "after-recipe-for-disater" };
    }
    if (BANQUET_ARIS_IDS.has(npcId)) {
      // RFD-Finish tick 96: with all eight freed, Aris in the dining room (hundred_aris2) hurries the player on.
      if (stage(player) >= STAGE_OPENING_COMPLETE && flags(player) === ALL_RESCUES && !quest.isComplete(player)) {
        const finalPage = "Recipe for Disaster/Defeating the Culinaromancer";
        if (pages.some((entry) => entry.page === finalPage)) return { page: finalPage, variant: "starting-off-talking-to-aris-again" };
      }
      // Talk-to in the frozen room is her own conversation (RFD-Start capture: "Hi." / "Hello there
      // adventurer. How can I assist you?"); each rescue starts from Inspect on its guest.
      const arisPage = pages.find((entry) => entry.page === PAGE);
      if (arisPage) return { page: arisPage.page, variant: "chef-surprise-talking-to-aris" };
    }
    if (DWARF_NPCS.has(npcId) && stage(player) >= STAGE_OPENING_COMPLETE && !hasFlag(player, 1)
      && pages.some((entry) => entry.page === DWARF_PAGE)) {
      return { page: DWARF_PAGE, variant: dwarfNpcVariant(player, npcId) };
    }
    if (DORIS_IDS.has(npcId) && pages.some((entry) => entry.page === "Recipe for Disaster/Freeing Evil Dave")) {
      const state = Number(player.getAttribute(DAVE_STATE_ATTRIBUTE)) || 0;
      return { page: "Recipe for Disaster/Freeing Evil Dave", variant: state & 2
        ? "getting-the-recipe-from-doris-talking-to-doris-again" : "talking-to-doris" };
    }
    if (EVIL_DAVE_IDS.has(npcId) && !atShadowUzerDave(player) &&
      pages.some((entry) => entry.page === "Recipe for Disaster/Freeing Evil Dave")) {
      const state = Number(player.getAttribute(DAVE_STATE_ATTRIBUTE)) || 0;
      return { page: "Recipe for Disaster/Freeing Evil Dave", variant: state & 1
        ? "talking-to-evil-dave-talking-to-evil-dave-again-after-getting-him-to-tell-you-what-he-ate"
        : "talking-to-evil-dave" };
    }
    if (npcId === PORT_MURPHY_ID && pages.some((entry) => entry.page === PIRATE_PAGE)) {
      const state = pirateState(player);
      const variant = state & 2 ? "asking-about-giant-crabs-talking-to-murphy-again-again"
        : state & 1 ? "asking-about-giant-crabs-talking-to-murphy-again"
          : "asking-about-giant-crabs-talking-to-murphy";
      return { page: PIRATE_PAGE, variant };
    }
    if (GOBLIN_COOK_IDS.has(npcId) && pages.some((entry) => entry.page === GOBLIN_PAGE)) {
      return { page: GOBLIN_PAGE, variant: selectGoblinCookVariant(player) };
    }
    if (NUNG_IDS.has(npcId) && pages.some((entry) => entry.page === PIRATE_PAGE)) {
      return { page: PIRATE_PAGE, variant: nungVariant(player) };
    }
    if (COUNCIL_IDS.has(npcId) && inZone(player, DINING_DIMENSION)
      && stage(player) >= STAGE_OPENING_COMPLETE) {
      const rescue = RESCUES.find(({ ids }) => ids.includes(npcId));
      if (rescue && pages.some((entry) => entry.page === rescue.page)) {
        if (!hasFlag(player, rescue.flag)) {
          if (rescue.flag === 8 && has(player, ItemIdentifiers.CAKE_OF_GUIDANCE)) {
            return { page: rescue.page, variant: "finishing-up-inspecting-the-lumbridge-guide-after-baking-the-cake" };
          }
          return { page: rescue.page, variant: rescue.variant };
        }
        return { page: rescue.page, variant: "starting-out-talking-to-the-cook" };
      }
    }
    return null;
  }

  /** The first talk goes on to its menu (rsprox.com bc569379cf424414a50ea90176dae961, ticks 832-844); the Wiki's copy ends after "Gah!". */
  const pastTimebubble = new WeakSet();
  function noteTimebubbleEnd({ player, npcId, text }) {
    if (!player || !COOK_IDS.has(npcId)) return;
    if (text === "Gah! This time travel stuff makes my head hurt!") pastTimebubble.add(player);
    else pastTimebubble.delete(player);
  }
  function goOnPastTimebubble(action) {
    if (action.step?.type !== "end" || !COOK_IDS.has(action.npcId) || !pastTimebubble.delete(action.player)) return;
    action.handled = true;
  }

  /**
   * The Cook's one menu serves the whole quest (rsprox.com c6cf251c9fa64c5181db7ffb1577348e and bc569379cf424414a50ea90176dae961: the same four options with
   * Pete's varbit 1895 at 10 and at 90; RFD-PiratePete ticks 129 and 1776). The pirate's own page writes only his
   * option, so it answers that one until he is freed: the recipe, then "I have all the ingredients for fishcakes!".
   */
  function adviseOnPirate(choice) {
    const { player, npcId, option, playing } = choice;
    if (!COOK_IDS.has(npcId) || playing?.page !== PAGE || playing.variant !== "recipe-for-success"
      || option !== "Protecting the Pirate" || hasFlag(player, 4) || !(pirateState(player) & 16)) return;
    const ingredients = [ItemIdentifiers.GROUND_COD, ItemIdentifiers.GROUND_KELP,
      ItemIdentifiers.GROUND_GIANT_CRAB_MEAT, ItemIdentifiers.BREADCRUMBS].every((id) => has(player, id));
    const talk = loadTranscripts(api)?.[PIRATE_PAGE]?.variants?.[ingredients ? "finishing-up-talking-to-the-cook" : "starting-out-talking-to-the-cook"];
    const steps = talk?.find((step) => step.type === "choice")?.options?.find(({ text }) => text === option)?.steps;
    if (steps) choice.steps = [...steps, { type: "end" }];
  }

  function answerCondition({ npcId, player, stepId, text, pages }) {
    const value = String(text || "").toLowerCase();
    const pageNames = (pages ?? []).map(entry => String(entry?.page ?? ""));
    const ownPage = pageNames.some(page => page.startsWith("Recipe for Disaster"));
    // The castle Cook's shared menu is the only non-RFD page RFD answers.
    const ownCondition = ownPage || (COOK_IDS.has(npcId) && pageNames.includes("Cook (Lumbridge)"));
    // After the feast his "any other quests?" menu answers with the no-quests line, not the
    // members'-world jump into Another Cook's Quest.
    if (COOK_IDS.has(npcId) && quest.isComplete(player)) {
      if (stepId === "NMPUpC") return true;
      if (stepId === "r1C5xz") return false;
    }
    if (ROHAK_IDS.has(npcId)) {
      const cake = [ItemIdentifiers.DWARVEN_ROCK_CAKE, ItemIdentifiers.DWARVEN_ROCK_CAKE_2];
      // Rohak's talk once the dwarf is freed (Transcript:Rohak), and the quest's lost-cake check.
      if (pageNames.includes("Rohak")) {
        if (stepId === "9LEXSe") return cake.some((id) => has(player, id));
        if (stepId === "RCICmB") return !has(player, ItemIdentifiers.COINS, 100);
        if (stepId === "BY_3gG") return has(player, ItemIdentifiers.COINS, 100);
      }
      if (stepId === "NYvt8V") return cake.some((id) => owns(player, id));
      if (stepId === "Gznnkq") return !cake.some((id) => owns(player, id));
    }
    if (OGRE_BOAT_IDS.has(npcId)) {
      const inventory = player.getInventory();
      const chompies = [ItemIdentifiers.RAW_CHOMPY, ItemIdentifiers.RAW_CHOMPY_2,
        ItemIdentifiers.COOKED_CHOMPY, ItemIdentifiers.COOKED_CHOMPY_2,
        ItemIdentifiers.COOKED_CHOMPY_3, ItemIdentifiers.COOKED_CHOMPY_4,
        ItemIdentifiers.COOKED_CHOMPY_5, ItemIdentifiers.COOKED_CHOMPY_6];
      const herbs = [ItemIdentifiers.SNAKE_WEED, ItemIdentifiers.SNAKE_WEED_2,
        ItemIdentifiers.ROGUES_PURSE, ItemIdentifiers.ROGUES_PURSE_2];
      const chompyCount = chompies.reduce((count, id) => count + inventory.getAmount(id), 0);
      const herbCount = herbs.reduce((count, id) => count + inventory.getAmount(id), 0);
      if (stepId === "n8xiFU" || value.includes("does not have two chompies")) return chompyCount < 2;
      if (stepId === "OFh9AH" || value.includes("carrying any karamjan rum")) {
        return [ItemIdentifiers.KARAMJAN_RUM, ItemIdentifiers.KARAMJAN_RUM_2,
          ItemIdentifiers.KARAMJAN_RUM_3, ItemIdentifiers.KARAMJAN_RUM_4,
          ItemIdentifiers.KARAMJAN_RUM_5, ItemIdentifiers.KARAMJAN_RUM_6]
          .some((id) => has(player, id));
      }
      if (stepId === "jx9b44" || value.includes("does not have two snake weed")) return herbCount < 2;
      if (stepId === "7ke2SD" || stepId === "SN91cd" || value.includes("has sufficient payment")) {
        return npcId === 6261 || npcId === 4858 ? herbCount >= 2 : chompyCount >= 2;
      }
    }
    // The Cook's "Protecting Sir Amik Varze": his recipe once Aris has briefed the player (1910 5), as at RFD-SirAmikVarze
    // ticks 584-598; Aris's time-paradox warning before that.
    if (COOK_IDS.has(npcId) && value.includes("inspected sir amik varze")) {
      return value.includes("has not inspected") ? amikQuestStage(player) < 5 : amikQuestStage(player) >= 5;
    }
    // The Cook's "Protecting King Awowogei": inspected once Aris has given 1914 its 5 (RFD-Start ticks 991-992).
    if (COOK_IDS.has(npcId) && value.includes("inspected king awowogei")) {
      return value.includes("has not inspected") ? awowogeiQuestStage(player) < 5 : awowogeiQuestStage(player) >= 5;
    }
    if (npcId === NpcIdentifiers.KKLIK && value.includes("holding the brulee")) return has(player, ItemIdentifiers.BRULEE_3);
    if (npcId === NpcIdentifiers.KKLIK && value.includes("not wearing ice gloves")) {
      return equipmentId(player, api.core.Equipment.HANDS_SLOT) !== ItemIdentifiers.ICE_GLOVES;
    }
    if (npcId === NpcIdentifiers.KKLIK && value.includes("wearing an anti-dragon shield")) {
      return api.core.CombatEquipment.hasDragonProtectionGear(player);
    }
    // The castle Cook's shared post-Cook's Assistant menu guards the quest link
    // behind the world membership check. Leaving this unanswered falls through
    // to the F2P line on a members world and makes RFD appear unavailable.
    if (ownCondition && value.includes("free-to-play world")) return false;
    if (ownCondition && value.includes("members' world")) return true;
    // hundred_timebubble_exposition: the Cook's time-bubble talk plays once.
    if (ownPage && COOK_IDS.has(npcId) && value === "when talking to the cook for the first time:") {
      return !player.getAttribute(TIMEBUBBLE_ATTRIBUTE);
    }
    if (ownPage && stepId === "2hoQn_") return !completedQuest(player, "beneath_cursed_sands");
    if (ownPage && stepId === "thzrOu") return completedQuest(player, "beneath_cursed_sands");
    if (ownCondition && (value.includes("does not meet the requirements") || value.includes("doesn't meet the requirements"))) {
      return !meetsOpeningRequirements(player);
    }
    if (ownPage && value.includes("still has all the ingredients")) {
      return [ItemIdentifiers.ENCHANTED_EGG, ItemIdentifiers.ENCHANTED_MILK, ItemIdentifiers.ENCHANTED_FLOUR]
        .every((id) => has(player, id));
    }
    if (ownPage && value.includes("lost the enchanted egg")) {
      return (Number(player.getAttribute(GUIDE_STATE_ATTRIBUTE)) & 1) !== 0 && !has(player, ItemIdentifiers.ENCHANTED_EGG);
    }
    if (ownPage && value.includes("lost the enchanted flour")) {
      return (Number(player.getAttribute(GUIDE_STATE_ATTRIBUTE)) & 4) !== 0 && !has(player, ItemIdentifiers.ENCHANTED_FLOUR);
    }
    if (ownPage && value.includes("lost the enchanted milk")) {
      return (Number(player.getAttribute(GUIDE_STATE_ATTRIBUTE)) & 2) !== 0 && !has(player, ItemIdentifiers.ENCHANTED_MILK);
    }
    // Aris on Inspect once the cake is baked (RFD-LumbridgeGuide ticks 2023, 2390).
    if (ownPage && value.includes("still has the cake")) return has(player, ItemIdentifiers.CAKE_OF_GUIDANCE);
    if (ownPage && value.includes("has lost the cake")) return !has(player, ItemIdentifiers.CAKE_OF_GUIDANCE);
    if (ownPage && value.includes("still has the slop of compromise")) return has(player, ItemIdentifiers.SLOP_OF_COMPROMISE);
    if (ownPage && value.includes("lost the slop of compromise")) return !has(player, ItemIdentifiers.SLOP_OF_COMPROMISE);
    if ((ownCondition && value.includes("meets the requirements")) ||
      (COOK_IDS.has(npcId) && value.includes("has completed cook's assistant"))) {
      return meetsOpeningRequirements(player);
    }
    const ingredients = [ItemIdentifiers.EYE_OF_NEWT, ItemIdentifiers.GREENMANS_ALE,
      ItemIdentifiers.ROTTEN_TOMATO, ItemIdentifiers.DIRTY_BLAST];
    const count = ingredients.filter((id) => has(player, id)).length;
    const counts = { v58oc_: count === 0, UHRblb: count > 0 && count < 4,
      "1obKVD": count === 1, XWxiAx: count === 2,
      V02anF: !has(player, ItemIdentifiers.EYE_OF_NEWT) && ingredients.filter((id) => id !== ItemIdentifiers.EYE_OF_NEWT).every((id) => has(player, id)),
      ciFlfn: !has(player, ItemIdentifiers.ROTTEN_TOMATO) && ingredients.filter((id) => id !== ItemIdentifiers.ROTTEN_TOMATO).every((id) => has(player, id)),
      mejHA0: !has(player, ItemIdentifiers.GREENMANS_ALE) && ingredients.filter((id) => id !== ItemIdentifiers.GREENMANS_ALE).every((id) => has(player, id)),
      "5Ks1A9": !has(player, ItemIdentifiers.DIRTY_BLAST) && ingredients.filter((id) => id !== ItemIdentifiers.DIRTY_BLAST).every((id) => has(player, id)) };
    if (Object.prototype.hasOwnProperty.call(counts, stepId)) return counts[stepId];
    if (stepId === "2hAlI1" || stepId === "0EUWB6"
      || (ownPage && value.includes("has a full inventory"))) return !hasSpace(player);
    if (ownPage && value.includes("doesn't have a fishbowl")) return !has(player, ItemIdentifiers.EMPTY_FISHBOWL);
    if (ownPage && value.includes("has a fishbowl")) return has(player, ItemIdentifiers.EMPTY_FISHBOWL);
    if (ownPage && value.includes("lost their diving helmet")) return lostDivingGear(player, ItemIdentifiers.FISHBOWL_HELMET, api.core.Equipment.HEAD_SLOT);
    if (ownPage && value.includes("lost their diving apparatus")) return lostDivingGear(player, ItemIdentifiers.DIVING_APPARATUS, api.core.Equipment.CAPE_SLOT);
    if (ownPage && value.includes("all their equipment")) return !lostDivingGear(player, ItemIdentifiers.FISHBOWL_HELMET, api.core.Equipment.HEAD_SLOT)
      && !lostDivingGear(player, ItemIdentifiers.DIVING_APPARATUS, api.core.Equipment.CAPE_SLOT);
    if (ownPage && value.includes("doesn't have the diving equipment on")) return !dressedToDive(player);
    if (stepId === "bPnGSr") return !!follower(player) && !followerIsCat(player);
    if (stepId === "V2XqCw") return !!follower(player) && followerIsCat(player);
    if (stepId === "gnpYPb") return hasPetCarried(player);
    if (ownPage && value.includes("weighs more than 27kg")) return carriedWeight(player) >= 28_000;
    if (ownPage && value.includes("properly equipped")) return dressedToDive(player) && carriedWeight(player) < 28_000;
    if (DWARF_NPCS.has(npcId)) {
      const ingredients = [ItemIdentifiers.BOWL_OF_WATER, ItemIdentifiers.EGG,
        ItemIdentifiers.POT_OF_FLOUR, ItemIdentifiers.BUCKET_OF_MILK];
      const count = ingredients.filter((id) => has(player, id)).length;
      if (value.includes("has none of the items")) return count === 0;
      if (value.includes("only has some of the items")) return count > 0 && count < ingredients.length;
      if (value.includes("has all the items")) return count === ingredients.length;
      if (ROHAK_IDS.has(npcId) && value.includes("doesn't have enough money")) return !has(player, ItemIdentifiers.COINS, 100);
      if (ROHAK_IDS.has(npcId) && value.includes("has enough money")) return has(player, ItemIdentifiers.COINS, 100);
      // The barmaids' ale menu (3 coins a drink).
      if (value.includes("does not have 3 or more coins")) return !has(player, ItemIdentifiers.COINS, 3);
      if (value.includes("has 3 or more coins")) return has(player, ItemIdentifiers.COINS, 3);
    }
    if (stepId === "WmehZl") return pirateRocks(player) < 5;
    if (stepId === "-Rkyte") return pirateRocks(player) >= 5;
    if (stepId === "C6CK1v") return (Number(player.getAttribute(PIRATE_HIDES_ATTRIBUTE)) || 0) < 5;
    if (stepId === "UGb69y") return (Number(player.getAttribute(PIRATE_HIDES_ATTRIBUTE)) || 0) >= 5;
    if (stepId === "WVCcz4") return pirateRocks(player) < 5;
    if (stepId === "DiCCHX") return pirateRocks(player) >= 5;
    if (stepId === "EqX7Md") return !(pirateState(player) & 8) || pirateRocks(player) < 5;
    if (stepId === "vcTNGD" || stepId === "YW0eOW") return (pirateState(player) & PIRATE_INTRO_MASK) !== 0;
    if (DWARF_NPCS.has(npcId)) {
      if (value.includes("does not have a chocolate bar or a plain pizza")) {
        return !has(player, ItemIdentifiers.CHOCOLATE_BAR) && !has(player, ItemIdentifiers.PLAIN_PIZZA);
      }
      if (value.includes("has a chocolate bar")) return has(player, ItemIdentifiers.CHOCOLATE_BAR);
      if (value.includes("has a plain pizza")) return has(player, ItemIdentifiers.PLAIN_PIZZA);
      if (stepId === "Oumq6n") return !has(player, ItemIdentifiers.COINS, 50);
      if (stepId === "n-wCQS") return has(player, ItemIdentifiers.COINS, 50);
      if (stepId === "CgPHnG") return !has(player, ItemIdentifiers.COINS, 100);
      if (stepId === "cb-Mx3") return has(player, ItemIdentifiers.COINS, 100);
      // The secret for coins alone: 200, or 150 with the Ring of Charos(a) on.
      const charmed = equipmentId(player, api.core.Equipment.RING_SLOT) === ItemIdentifiers.RING_OF_CHAROS_A_;
      if (stepId === "3_RhO9") return !has(player, ItemIdentifiers.COINS, charmed ? 150 : 200);
      if (stepId === "YI4hrK") return !charmed && has(player, ItemIdentifiers.COINS, 200);
      if (stepId === "_2PKzo") return charmed && has(player, ItemIdentifiers.COINS, 150);
      if (stepId === "y_RHZl") return charmed; // "(Persuade)": recordings without the ring do not list it
    }
    return null;
  }

  /**
   * The transcript's start hook comes with "Yes.", but live starts the quest later. At RFD-Start capture
   * tick 218, varp 678 = 1 and "You've started a new quest" arrive as the Cook's 100-coins line shows,
   * after he has listed the ingredients. A player who closes the chat before then has not started it.
   */
  const START_ACCEPTED = new WeakSet();
  const START_LINE = "I have given you 100 coins to cover any expenses you may incur, feel free to keep the change.";
  function handleHook({ player, npcId, hook }) {
    if (!COOK_IDS.has(npcId) || hook !== START_HOOK || stage(player) !== 0) return;
    START_ACCEPTED.add(player);
  }

  function handleStartLine(event) {
    const { player, npcId, text } = event;
    if (!COOK_IDS.has(npcId) || text !== START_LINE || !START_ACCEPTED.has(player)) return;
    const before = event.before;
    event.before = () => {
      before?.();
      if (!START_ACCEPTED.delete(player) || stage(player) !== 0) return;
      quest.setStage(player, STAGE_STARTED);
      player.sendMessage(questStartMessage(player, "Recipe for Disaster"));
      player.getInventory().adds(ItemIdentifiers.COINS, 100);
    };
  }

  function handleMurphy(event) {
    const { player, npcId } = event;
    // Only the Port Khazard Murphy talks about the quest; the copies on the trawler at sea and in
    // the wreck keep their own dialogue (the at-sea one is how the crew bails out).
    if (npcId !== PORT_MURPHY_ID) return false;
    if (!MURPHY_IDS.has(npcId) || stage(player) < STAGE_OPENING_COMPLETE || hasFlag(player, 4)) return false;
    const option = event.definition?.getActions?.()?.[event.clickType - 1];
    if (option !== "Talk-to") return false;
    event.handled = true;
    const { startTranscript } = require("../QuestRuntime");
    const state = pirateState(player);
    const variant = state & 2 ? "asking-about-giant-crabs-talking-to-murphy-again-again"
      : state & 1 ? "asking-about-giant-crabs-talking-to-murphy-again"
        : "asking-about-giant-crabs-talking-to-murphy";
    startTranscript(api, player, npcId, PIRATE_PAGE, variant);
    return true;
  }

  /** Nung's talk by progress (RFD-PiratePete ticks 668, 738, 1092, 1151, 1160). */
  function nungVariant(player) {
    const hides = Number(player.getAttribute(PIRATE_HIDES_ATTRIBUTE)) || 0;
    if (hides >= 5) {
      if (pirateState(player) & 8) return "underwater-talking-to-nung-again-2";
      return has(player, ItemIdentifiers.NEEDLE) && has(player, ItemIdentifiers.BRONZE_WIRE, 3)
        ? "underwater-talking-to-nung-with-the-wire-and-needle" : "underwater-talking-to-nung-without-the-wire-and-needle";
    }
    if (has(player, ItemIdentifiers.MUDSKIPPER_HIDE) && pirateQuestStage(player) >= 50) return "underwater-bringing-nung-the-mudskipper-hides";
    return pirateQuestStage(player) >= 50 ? "underwater-talking-to-nung-again" : "underwater-talking-to-nung";
  }

  /** A hide, the needle or the wire used on Nung starts the same talk as Talk-to. */
  function handleNungItem(event) {
    const { player, npcId, itemId } = event;
    if (!NUNG_IDS.has(npcId) || !inZone(player, UNDERWATER_ZONE) || hasFlag(player, 4)) return;
    if (![ItemIdentifiers.MUDSKIPPER_HIDE, ItemIdentifiers.NEEDLE, ItemIdentifiers.BRONZE_WIRE].includes(itemId)) return;
    event.handled = true;
    require("../QuestRuntime").startTranscript(api, player, npcId, PIRATE_PAGE, nungVariant(player), null, event.npc ?? null);
  }

  function setPirateRocks(player, count) {
    player.setAttribute(PIRATE_ROCKS_ATTRIBUTE, count);
    syncPirateQuestVarbits(player);
  }
  /** Each landing or kick-off; a delayed step from an earlier one does nothing (a quick out-and-in). */
  const PIRATE_FLOOR_MOVES = new WeakMap();
  function setPirateFloor(player, onFloor) {
    PIRATE_FLOOR_MOVES.set(player, (PIRATE_FLOOR_MOVES.get(player) ?? 0) + 1);
    player.setAttribute(PIRATE_FLOOR_ATTRIBUTE, onFloor);
    syncPirateQuestVarbits(player);
  }
  /**
   * Swimming leaves no hand free: arriving underwater (tick 588) and kicking off the sea bed (1048, 1300) put the
   * weapon and shield in the pack.
   */
  function swimUnequip(player) {
    const { EquipPacketListener, Equipment } = api.core;
    for (const slot of [Equipment.WEAPON_SLOT, Equipment.SHIELD_SLOT]) {
      if (equipmentId(player, slot) > 0) EquipPacketListener.unequip(player, slot);
    }
  }
  /** Whether the pack takes both hands' items, so that swimUnequip leaves nothing worn. */
  function roomForHands(player) {
    const { EquipPacketListener, Equipment } = api.core;
    const inventory = player.getInventory();
    let slotsNeeded = 0;
    for (const slot of [Equipment.WEAPON_SLOT, Equipment.SHIELD_SLOT]) {
      if (!(equipmentId(player, slot) > 0)) continue;
      const item = player.getEquipment().getItems()[slot];
      const joinsStack = item.getDefinition().isStackable()
        && inventory.getItems().some((held) => EquipPacketListener.sameStack(held, item));
      if (!joinsStack) slotsNeeded++;
      // A full stack takes no more, and unequip never starts a second one beside it.
      else if (inventory.getAddableAmount(item) < item.getAmount()) return false;
    }
    return slotsNeeded === 0 || inventory.getFreeSlots() >= slotsNeeded;
  }
  /** Ours: no recording leaves the sea bed with a full pack. The player stays there, where the inventory is open. */
  function handsStuck(player) {
    if (roomForHands(player)) return false;
    player.sendMessage(api.core.EquipPacketListener.UNEQUIP_NO_SPACE_MESSAGE);
    return true;
  }
  /** Whether the floor change `move` is still the player's latest one, and they are still under the sea. */
  function pirateFloorMoveCurrent(player, move) {
    return PIRATE_FLOOR_MOVES.get(player) === move && inZone(player, UNDERWATER_ZONE);
  }
  /** Players going through a sea-bed door: the movement hold they are under. */
  const PIRATE_DOOR_HOLDS = new WeakMap();
  const atSeaBedDoor = (player) => PIRATE_DOOR_HOLDS.has(player);
  /** Live's busy: from a sea-bed door the player is held `ticks` ticks, and walks clicked meanwhile do nothing (1301-1303). */
  function holdAtDoor(player, ticks) {
    const queue = player.getMovementQueue();
    queue.reset().setBlockMovement(true);
    const hold = queue.getBlockMovementGeneration();
    PIRATE_DOOR_HOLDS.set(player, hold);
    PirateBoat.later(player, ticks, () => { if (PIRATE_DOOR_HOLDS.get(player) === hold) releaseAtDoor(player); });
  }
  /** Ours: nothing is worn under a door's hold or while swimming, though the inventory tab closes only as the swimming starts. */
  function refuseWearingAtSea(event) {
    if (atSeaBedDoor(event.player) || Swimming.swimming(event.player)) event.allow = false;
  }
  /** Ours: the diving gear stays on under the sea, also on the sea bed, or its wearer could swim out bareheaded. */
  function keepDivingGearOn(event) {
    const { Equipment } = api.core;
    const gear = event.slot === Equipment.HEAD_SLOT ? ItemIdentifiers.FISHBOWL_HELMET
      : event.slot === Equipment.CAPE_SLOT ? ItemIdentifiers.DIVING_APPARATUS : null;
    if (gear !== null && event.item?.getId() === gear && inZone(event.player, UNDERWATER_ZONE)) event.allow = false;
  }
  function releaseAtDoor(player) {
    const hold = PIRATE_DOOR_HOLDS.get(player);
    if (hold === undefined) return;
    PIRATE_DOOR_HOLDS.delete(player);
    const queue = player.getMovementQueue();
    if (queue.getBlockMovementGeneration() === hold) queue.setBlockMovement(false);
  }
  /**
   * `held`: the ticks from the door until the player can move, 6 at the cave (1045-1051) and 5 at the pen (1298-1303). The
   * kick-off is three ticks before that at both (1048, 1300). `back`: the sea-bed tile they left, for a pack that filled up
   * after the door.
   */
  function kickOff(player, message, held, back) {
    setPirateFloor(player, false);
    holdAtDoor(player, held);
    const move = PIRATE_FLOOR_MOVES.get(player);
    PirateBoat.later(player, held - 3, () => {
      if (!pirateFloorMoveCurrent(player, move)) return;
      if (handsStuck(player)) {
        moveTo(player, ...back);
        setPirateFloor(player, true);
        releaseAtDoor(player);
        return;
      }
      player.sendMessage(message);
      player.performAnimation(new api.core.Animation(PIRATE_FLOOR_TO_SWIM_ANIMATION));
      swimUnequip(player);
      // Ticks 1049, 1301: swimming a tick after the kick-off.
      PirateBoat.later(player, 1, () => {
        if (!pirateFloorMoveCurrent(player, move)) return;
        Swimming.swim(player, { kickOff: true });
      });
    });
  }
  function landOnFloor(player, ticks, messages) {
    setPirateFloor(player, true);
    holdAtDoor(player, ticks + 4); // 916-921, 1172-1178
    const move = PIRATE_FLOOR_MOVES.get(player);
    PirateBoat.later(player, ticks, () => {
      if (!pirateFloorMoveCurrent(player, move)) return;
      for (const line of messages) player.sendMessage(line);
      player.performAnimation(new api.core.Animation(PIRATE_SWIM_TO_FLOOR_ANIMATION));
      Swimming.land(player);
      // Ticks 921, 1178, 1582: the tabs four ticks after the landing.
      PirateBoat.later(player, 4, () => { if (pirateFloorMoveCurrent(player, move)) Swimming.openTabs(player); });
    });
  }
  function showUnderwaterOverlay(player) {
    player.getPacketSender().mountSubInterface((161 << 16) | 1, PIRATE_UNDERWATER_OVERLAY, 1);
  }

  /** The sea bed's rocks are world ground items; Take puts one in the pocket count (ticks 767-769). */
  function installPirateRocks() {
    if (pirateRockPilesInstalled) return;
    pirateRockPilesInstalled = true;
    const { GroundItemState, Item, ItemOnGround, ItemOnGroundManager, Location } = api.core;
    for (const [x, y] of PIRATE_ROCK_TILES) {
      ItemOnGroundManager.register(new ItemOnGround(GroundItemState.SEEN_BY_EVERYONE, undefined, new Location(x, y, 1),
        new Item(ItemIdentifiers.ROCK_7, 1), false, PIRATE_ROCK_RESPAWN_TICKS, null, true));
    }
  }
  function takePirateRock(event) {
    const { player, groundItem, groundItemId } = event;
    if (groundItemId !== ItemIdentifiers.ROCK_7 || !inZone(player, UNDERWATER_ZONE)) return;
    if (event.casting && pirateRocks(player) < 5) return;
    event.handled = true;
    if (pirateRocks(player) >= 5) {
      player.sendMessage("You have enough rocks to stand on the sea bed if you need to.");
      return;
    }
    if (event.source !== "telegrab") player.performAnimation(new api.core.Animation(PIRATE_SWIM_PICKUP_ANIMATION));
    player.getPacketSender().sendSound(PIRATE_UNDERWATER_PICK_SOUND, 1, 0);
    PirateBoat.later(player, 2, () => {
      const { ItemOnGroundManager, World } = api.core;
      if (!World.getItems().includes(groundItem) || groundItem.isPendingRemoval?.() || pirateRocks(player) >= 5) return;
      ItemOnGroundManager.deregister(groundItem);
      player.sendMessage("You pick up a rock and put it in your pocket.");
      setPirateRocks(player, pirateRocks(player) + 1);
    });
  }

  function handlePirateObjects(event) {
    const { player, objectId } = event;
    const { ObjectIdentifiers } = api.core;
    if (!inZone(player, UNDERWATER_ZONE) || event.clickType !== 1) return;
    if (atSeaBedDoor(player)) {
      event.handled = true;
      return;
    }
    if ([ObjectIdentifiers.KELP, ObjectIdentifiers.KELP_2].includes(objectId)) {
      // Ticks 620-622: the pick animation and sound, then the kelp and its spam line two ticks on.
      event.handled = true;
      player.performAnimation(new api.core.Animation(PIRATE_SWIM_PICKUP_ANIMATION));
      player.getPacketSender().sendSound(PIRATE_UNDERWATER_PICK_SOUND, 1, 0);
      PirateBoat.later(player, 2, () => {
        if (!hasSpace(player)) return player.sendMessage("You need some inventory space first.");
        player.getInventory().adds(ItemIdentifiers.KELP, 1);
        player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, "You take some Kelp.");
      });
      return;
    }
    const caveEntrances = [ObjectIdentifiers.UNDERWATER_CAVERN_ENTRANCE, ObjectIdentifiers.UNDERWATER_CAVERN_ENTRANCE_2];
    const caveExits = [ObjectIdentifiers.UNDERWATER_CAVERN_ENTRANCE_3, ObjectIdentifiers.UNDERWATER_CAVERN_ENTRANCE_4];
    if (caveExits.includes(objectId) || (caveEntrances.includes(objectId) && inZone(player, MUDSKIPPER_CAVE))) {
      // Tick 1045: out through the mouth (five tiles south), then the kick-off three ticks later.
      event.handled = true;
      if (handsStuck(player)) return;
      const at = player.getLocation().clone();
      player.sendMessage("You exit the cave.");
      moveTo(player, at.getX(), 9515, 1);
      kickOff(player, "You kick off the sea bed and begin swimming again.", 6, [at.getX(), at.getY(), 1]);
      return;
    }
    if (caveEntrances.includes(objectId)) {
      event.handled = true;
      if (pirateQuestStage(player) < 50) {
        player.sendMessage("You have no idea what is in there, best leave it for the time being.");
        return;
      }
      if (pirateRocks(player) < 5) {
        // Tick 1471: both lines, the second the pen's own.
        player.sendMessage("You cannot fight in there while swimming.");
        player.sendMessage("You need to collect 5 rocks to get into the pen.");
        return;
      }
      // Tick 916: five tiles north into the cave, on the sea bed.
      player.sendMessage("You enter the cave...");
      moveTo(player, player.getLocation().getX(), 9520, 1);
      landOnFloor(player, 1, []);
      return;
    }
    if ([ObjectIdentifiers.PEN_DOOR, ObjectIdentifiers.PEN_DOOR_2].includes(objectId)) {
      event.handled = true;
      const doorX = objectId === ObjectIdentifiers.PEN_DOOR ? 2974 : 2975;
      if (player.getLocation().getY() >= 9515) {
        // Tick 1298: a step out of the pen, then the kick-off.
        if (handsStuck(player)) return;
        moveTo(player, doorX, 9514, 1);
        kickOff(player, "You kick off from the sea bed and begin swimming again.", 5, [doorX, 9515, 1]);
        return;
      }
      const { startTranscript } = require("../QuestRuntime");
      if (pirateQuestStage(player) < 80) {
        startTranscript(api, player, NpcIdentifiers.MOGRE_GUARD, PIRATE_PAGE, "underwater-trying-to-open-the-pen-door-early");
        return;
      }
      if (!(pirateState(player) & PIRATE_GUARDS_SPOKEN)) {
        // Ticks 1166-1172: the guard's three lines, then the pen as below.
        startTranscript(api, player, NpcIdentifiers.MOGRE_GUARD, PIRATE_PAGE, "underwater-trying-to-enter-the-crab-pen",
          (steps) => steps.filter((step) => step.type === "line" || typeof step.player === "string"));
        return;
      }
      enterCrabPen(player, doorX);
    }
  }
  function enterCrabPen(player, doorX) {
    if (pirateRocks(player) < 5) {
      player.sendMessage("You try to enter the pen, but the current is too strong.");
      player.sendMessage("You need to collect 5 rocks to get into the pen.");
      return;
    }
    // Ticks 1172-1174: a step in, on the sea bed, and the two lines two ticks later.
    moveTo(player, doorX, 9515, 1);
    landOnFloor(player, 2, ["With the rocks in your pocket you can quite easily land on the sea bed.",
      "It is a little slippery, but you should be able to fight normally."]);
  }
  function handlePenGuardLine(event) {
    const { player, npcId, text } = event;
    if (npcId !== NpcIdentifiers.MOGRE_GUARD || text !== "Well...if Nung say it ok, den go ahead.") return;
    event.after = chainAfter(event.after, () => {
      setPirateBits(player, PIRATE_GUARDS_SPOKEN);
      PirateBoat.later(player, 1, () => enterCrabPen(player, player.getLocation().getX() >= 2975 ? 2975 : 2974));
    });
  }
  /** Giant crab meat from the pen's crabs moves the stage to 90 (tick 1195, the first kill). */
  function handlePirateCrabDeath(event) {
    const player = event?.killer?.isPlayer?.() ? event.killer : null;
    if (!player || !GIANT_CRAB_IDS.has(event.npcId) || hasFlag(player, 4) || pirateQuestStage(player) < 80) return;
    setPirateStage(player, 90);
  }
  /**
   * RFD-PiratePete ticks 1832-1838: eating a cooked fishcake before Pete is freed asks first (an item box, then
   * a menu); "I think I'll leave it." keeps it.
   */
  function confirmFishcakeEat(request) {
    const { player, itemId } = request;
    if (itemId !== ItemIdentifiers.COOKED_FISHCAKE || hasFlag(player, 4) || stage(player) < STAGE_OPENING_COMPLETE) return;
    request.held = true;
    const { ActionDialogue, DialogueChainBuilder, ItemStatementDialogue } = api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder()
      .add(new ItemStatementDialogue(0, ItemIdentifiers.COOKED_FISHCAKE,
        "Tasty as that looks, are you sure you want to eat it and not save it for Pirate Pete?"))
      .add(new ActionDialogue(1, { execute: () => api.sendMultiChatboxPrompt(player, "Select an option",
        "Yes, I'm hungry!", () => request.eat(),
        "I think I'll leave it.", () => player.sendMessage("You leave the fishcake for now.")) })));
  }
  /**
   * Wiki transcript (Freeing King Awowogei, "Eating stuffed snake"): Eat asks first; No just closes. It names no
   * stage, so it always asks, as the cooked jubbly's recorded prompt does.
   */
  function confirmSnakeEat(request) {
    if (request.itemId !== ItemIdentifiers.STUFFED_SNAKE) return;
    request.held = true;
    api.sendMultiChatboxPrompt(request.player, "Are you sure you want to eat the cooked snake?",
      "Yes", () => request.eat(),
      "No", () => {});
  }
  /**
   * Hides only come from the sea bed, and the Wiki says they "will disappear" on surfacing (no recording
   * surfaces with any). Main's line is kept for the message.
   */
  function loseSurfacedHides(player) {
    const carried = player.getInventory().getAmount(ItemIdentifiers.MUDSKIPPER_HIDE);
    if (carried <= 0) return;
    player.getInventory().deleteNumber(ItemIdentifiers.MUDSKIPPER_HIDE, carried);
    player.sendMessage("The mudskipper hides slip away in the water. Nung wanted them before you surfaced.");
  }
  /**
   * Leaving the sea any other way (a teleport, tick 1590) loses the rocks. A death does too, and the hides go
   * as they do on surfacing; no recording dies underwater, so that part is inferred.
   */
  function checkLeftSea(player) {
    if (inZone(player, UNDERWATER_ZONE) || PirateBoat.get(player)) return;
    releaseAtDoor(player);
    loseSurfacedHides(player);
    if (pirateRocks(player) > 0) player.sendMessage("You have lost all of the rocks you had collected.");
    if (pirateRocks(player) > 0 || pirateOnFloor(player) || Swimming.active(player)) {
      player.setAttribute(PIRATE_ROCKS_ATTRIBUTE, 0);
      setPirateFloor(player, false);
      Swimming.leave(player);
      player.getPacketSender().closeSubInterface((161 << 16) | 1);
    }
  }
  /**
   * A login in the sea carries on swimming or standing on the sea bed. Every gameframe mount (the login's, then Play's on
   * the welcome screen) opens all the tabs, so this runs after each. No recording logs in there: this part is ours.
   */
  function handlePirateLogin({ player }) {
    PIRATE_CLIMBERS.delete(player);
    releaseAtDoor(player);
    if (!inZone(player, UNDERWATER_ZONE)) return checkLeftSea(player);
    if (pirateOnFloor(player)) Swimming.land(player);
    else {
      swimUnequip(player); // a logout between the pen door and the kick-off
      Swimming.swim(player, { kickOff: true });
    }
    showUnderwaterOverlay(player);
  }
  /** Any other way out of the sea (a move that is no teleport): the swimming never follows the player ashore. */
  function handlePirateSquareChange({ player }) {
    if (Swimming.active(player)) checkLeftSea(player);
  }
  function handlePirateTeleported({ player }) {
    if (player) PirateBoat.later(player, 1, () => checkLeftSea(player));
  }
  /** player:died comes before the respawn move, so the check waits a tick. */
  function handlePirateDied({ player }) {
    if (player && (inZone(player, UNDERWATER_ZONE) || pirateRocks(player) > 0 || pirateOnFloor(player))) {
      PirateBoat.later(player, 1, () => checkLeftSea(player));
    }
  }

  /**
   * A boat-scene line: live shows it with no Continue and moves on by itself, and logs it to the chat history
   * (RFD-PiratePete ticks 565, 568, 1348-1354).
   */
  function pirateChat(player, speaker, text, anim) {
    const { ActionDialogue, DialogueChainBuilder, NpcDialogue } = api.core;
    const isPlayer = speaker === "player";
    const name = isPlayer ? player.getDisplayName() : "Murphy";
    const group = isPlayer ? 217 : 231;
    const uid = (component) => (group << 16) | component;
    const show = () => {
      NpcDialogue.sendDialogueChatLine(player, name, text);
      const sender = player.getPacketSender();
      sender.sendChatboxInterface(group);
      if (isPlayer) sender.sendPlayerHeadOnInterface(uid(2));
      else sender.sendNpcHeadOnInterface(PORT_MURPHY_ID, uid(2));
      sender.sendInterfaceAnimation(uid(2), anim);
      sender.sendString(name, uid(4)).sendString(text, uid(6))
        .sendClientScript(600, 1, 1, NpcDialogue.chatLineHeight(text), uid(6))
        .sendString("", uid(5)).sendInterfaceFlagsRange(uid(5), -1, -1, 0);
    };
    const line = new ActionDialogue(0, { execute: show }, true);
    line.getText = () => text;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(line));
  }
  function closePirateChat(player) {
    player.getDialogueManager().reset?.();
    player.getPacketSender().sendInterfaceRemoval();
  }
  /**
   * Murphy's trawler at anchor: an instance of 1872-1903, 4816-4839 (both trips, ticks 559 and 1345). The way out has no
   * side tabs until the sea; the way back opens them all as the boat appears (`tabs`).
   */
  function openPirateBoat(player, { tabs = false } = {}) {
    const scene = PirateBoat.open(player, "pirate-boat", [[1872, 1903, 4816, 4839, 1]], {},
      { instance: { sourceChunk: [234, 602], size: [4, 3] }, at: PIRATE_BOAT_TILE, exit: PIRATE_DOCK_TILE });
    PirateBoat.controls(player, true, true);
    if (tabs) {
      PirateBoat.restoreTabs(player);
      player.getPacketSender().sendTab(INVENTORY_TAB);
    } else PirateBoat.hideTabs(player);
    return scene;
  }
  function boatShot(player) {
    const sender = player.getPacketSender();
    PirateBoat.camera(player, [1886, 4821, 900], [1886, 4827, 100], { rate: 232, rate2: 232 });
    CameraShake.send(sender, "atmospheric", 1, 0, 5, 5);
    PirateBoat.fade(player, false);
    sender.sendJingle(PIRATE_BOAT_JINGLE);
  }
  /**
   * Out to the dive (ticks 556-591, keyed from the Continue on "Ok, let's be off then."): fade, the boat at
   * +3, Murphy and the rocking camera at +6, two timed lines, the dive at +18 and the sea at +24. The controls
   * and the underwater overlay come back at +32 and +35; the screen stays dark between.
   */
  function startPirateDive(player) {
    PirateBoat.fade(player, true);
    PirateBoat.later(player, 3, () => {
      const scene = openPirateBoat(player);
      const at = (ticks, run) => PirateBoat.later(scene, ticks, run);
      at(3, () => {
        PirateBoat.actor(scene, PORT_MURPHY_ID, [1885, 4827, 1], [1887, 4827]);
        PirateBoat.face(player, [1885, 4827]);
        boatShot(player);
      });
      at(6, () => pirateChat(player, "player", "Ok, see you soon Murphy!", 588));
      at(9, () => pirateChat(player, "murphy", "Good luck, I'll weigh anchor. Climb up the chain to get<br>aboard.", 589));
      at(12, () => { PirateBoat.face(player, [1887, 4828]); CameraShake.send(player.getPacketSender(), "atmospheric", 1, 0, 5, 5); });
      at(14, () => { closePirateChat(player); PirateBoat.fade(player, true); });
      at(15, () => {
        // The dive: a slide off the deck north-west (exactmove 28-50 cycles, facing north) with the bomb-dive.
        const { ForceMovement, ForceMovementTask, Location, TaskManager } = api.core;
        const from = PirateBoat.tileFor(player, [1887, 4827, 1]);
        TaskManager.submit(new ForceMovementTask(player, 2,
          new ForceMovement(from, new Location(-1, 1, 0), 28, 50, 0, PIRATE_DIVE_ANIMATION)));
        player.getPacketSender().sendSound(PIRATE_DIVE_SOUND, 1, 0);
      });
      at(19, () => player.getPacketSender().sendCameraReset());
      at(21, () => {
        PirateBoat.end(player, false, { release: false });
        moveTo(player, ...PIRATE_SEA_ARRIVAL);
        PirateBoat.later(player, 8, () => arriveUnderwater(player));
      });
    });
  }
  function arriveUnderwater(player) {
    PirateBoat.controls(player, false);
    PirateBoat.restoreTabs(player);
    if (!inZone(player, UNDERWATER_ZONE)) {
      // Moved away in the dark: no swimming ashore.
      player.getPacketSender().sendCameraReset();
      PirateBoat.closeFade(player);
      return;
    }
    player.setAttribute(PIRATE_FIRST_DIVE_ATTRIBUTE, true);
    swimUnequip(player);
    Swimming.swim(player, { kickOff: false });
    player.performAnimation(new api.core.Animation(PIRATE_SWIM_DIVE_ANIMATION));
    PirateBoat.camera(player, [2963, 9487, 1000], [2963, 9477, 200], { rate: 100, rate2: 100 });
    syncPirateQuestVarbits(player);
    PirateBoat.later(player, 3, () => {
      player.getPacketSender().sendCameraReset();
      showUnderwaterOverlay(player);
    });
  }
  /** Players on the chain, whose further clicks on it do nothing. */
  const PIRATE_CLIMBERS = new WeakSet();
  /**
   * Back up the anchor chain (ticks 1341-1372): the rocks go, the climb and a blue dim, the boat at +4 with
   * Murphy's three timed lines, the dock at +26 and "You return to port." at +31.
   */
  function climbPirateAnchor(player) {
    if (pirateRocks(player) > 0) {
      player.sendMessage("You have to drop all of your rocks to surface.");
      player.setAttribute(PIRATE_ROCKS_ATTRIBUTE, 0);
    }
    loseSurfacedHides(player);
    setPirateFloor(player, false);
    PirateBoat.controls(player, true);
    player.performAnimation(new api.core.Animation(PIRATE_CLIMB_ANCHOR_ANIMATION));
    PirateBoat.camera(player, [2963, 9487, 1000], [2963, 9477, 200], { rate: 100, rate2: 100 });
    // Tick 1342: a blue dim, sent as captured ([5929862, 140, 0, 0, 50]).
    PirateBoat.later(player, 1, () => player.getPacketSender().mountSubInterface((161 << 16) | 1, 174, 1, {
      postScripts: [{ scriptId: 948, args: [PIRATE_SEA_FADE_COLOUR, 140, 0, 0, 50] }] }));
    PirateBoat.later(player, 4, () => {
      PIRATE_CLIMBERS.delete(player);
      if (died(player) || !inZone(player, UNDERWATER_ZONE)) {
        PirateBoat.controls(player, false);
        player.getPacketSender().sendCameraReset();
        PirateBoat.fade(player, false);
        return;
      }
      Swimming.leave(player);
      const scene = openPirateBoat(player, { tabs: true });
      PirateBoat.face(player, [1887, 4826]);
      const at = (ticks, run) => PirateBoat.later(scene, ticks, run);
      at(1, () => { PirateBoat.actor(scene, PORT_MURPHY_ID, [1885, 4827, 1], [1887, 4827]); boatShot(player); });
      at(3, () => pirateChat(player, "murphy", "How did it go?", 554));
      at(6, () => pirateChat(player, "player", "Not too bad.", 588));
      at(9, () => pirateChat(player, "murphy", "Great, I'll take us back in.", 588));
      at(15, () => closePirateChat(player));
      at(18, () => PirateBoat.fade(player, true));
      at(22, () => {
        PirateBoat.end(player, false);
        moveTo(player, ...PIRATE_DOCK_TILE);
        PirateBoat.controls(player, true);
        PirateBoat.later(player, 2, () => PirateBoat.fade(player, false));
        PirateBoat.later(player, 5, () => {
          PirateBoat.controls(player, false);
          player.sendMessage("You return to port.");
        });
      });
    });
  }
  function pirateBoatEnded(player, scene, logout) {
    if (!logout) return;
    // A logout on the boat or mid-dive saves at the dock; nothing about the dive is kept.
    player.setAttribute(PIRATE_ROCKS_ATTRIBUTE, 0);
    player.setAttribute(PIRATE_FLOOR_ATTRIBUTE, false);
  }
  function handlePirateAnchor(event) {
    const { player, objectId } = event;
    const { ObjectIdentifiers } = api.core;
    if (event.clickType !== 1 || !inZone(player, UNDERWATER_ZONE)
      || ![ObjectIdentifiers.ANCHOR_4, ObjectIdentifiers.ANCHOR_5, ObjectIdentifiers.ANCHOR_6, ObjectIdentifiers.ANCHOR_7].includes(objectId)) return;
    event.handled = true;
    if (PirateBoat.get(player) || PIRATE_CLIMBERS.has(player)) return;
    // Ticks 1339-1341: the last step, the turn to the anchor, then the climb. Started with the turn, the climb plays while
    // the client is still drawing the last step, off the chain.
    const from = player.getLocation().clone();
    PirateBoat.later(player, 1, () => {
      if (PIRATE_CLIMBERS.has(player) || died(player) || !player.getLocation().equals(from)) return;
      PIRATE_CLIMBERS.add(player);
      climbPirateAnchor(player);
    });
  }

  // Use the two clicked slots. Extra ingredients (Pirate Pete's fishcake) have no selected slot.
  function takeIngredient(event, id) {
    const inventory = event.player.getInventory();
    const slot = event.usedItemId === id ? event.usedItemSlot : event.usedWithItemId === id ? event.usedWithItemSlot : undefined;
    if (slot === undefined) inventory.deleteNumber(id, 1);
    else inventory.deleteAtSlot(slot, 1);
  }

  function isItemPair(event, first, second) {
    return (event.usedItemId === first && event.usedWithItemId === second)
      || (event.usedItemId === second && event.usedWithItemId === first);
  }

  /**
   * "recipe-for-disaster:breadcrumbs" { player, available }: whether a knife on bread can make
   * breadcrumbs, which only Pirate Pete's fishcake needs. Below Ice Mountain's steak sandwich
   * shares the knife and bread and only offers the choice while this is true (rsprox 1636, mid-way
   * through Pirate Pete, gets the make menu; local 1001343, with no Recipe for Disaster, doesn't).
   */
  function handleBreadcrumbsQuery(request) {
    const now = stage(request.player);
    if (now >= STAGE_OPENING_COMPLETE && now < STAGE_COMPLETE && !hasFlag(request.player, 4)) request.available = true;
  }

  function handlePirateFoodItems(event) {
    const { player } = event;
    if (stage(player) < STAGE_OPENING_COMPLETE || stage(player) >= STAGE_COMPLETE || hasFlag(player, 4)) return;
    const inventory = player.getInventory();
    // Someone who knows the steak sandwich is asked which to make, by Below Ice Mountain (rsprox 1636). Bread used on the
    // knife is still the breadcrumbs' own, with Murphy's line.
    if (event.usedItemId === ItemIdentifiers.KNIFE && isItemPair(event, ItemIdentifiers.BREAD, ItemIdentifiers.KNIFE)) {
      const sandwich = { player, known: false };
      api.emitCustomEvent("below-ice-mountain:knows-sandwich", sandwich);
      if (sandwich.known) return;
    }
    // rsprox c6cf251c t26375, t26382, t27478, t27484: a spam line, the animation and, for the pestle, its sound.
    const recipes = [
      [ItemIdentifiers.RAW_COD, ItemIdentifiers.PESTLE_AND_MORTAR, ItemIdentifiers.GROUND_COD, "You grind the Cod into a paste."],
      [ItemIdentifiers.GIANT_CRAB_MEAT, ItemIdentifiers.PESTLE_AND_MORTAR, ItemIdentifiers.GROUND_GIANT_CRAB_MEAT, "You grind the giant crab meat into a paste."],
      [ItemIdentifiers.KELP, ItemIdentifiers.PESTLE_AND_MORTAR, ItemIdentifiers.GROUND_KELP, "You grind the Kelp into flakes."],
      [ItemIdentifiers.BREAD, ItemIdentifiers.KNIFE, ItemIdentifiers.BREADCRUMBS, "You slice the bread into breadcrumbs."],
    ];
    for (const [ingredient, tool, output, line] of recipes) {
      if (!isItemPair(event, ingredient, tool)) continue;
      event.handled = true;
      takeIngredient(event, ingredient);
      inventory.adds(output, 1);
      const grinding = tool === ItemIdentifiers.PESTLE_AND_MORTAR;
      player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, line);
      if (grinding) player.getPacketSender().sendSoundEffect(2608, 1, 0, 255);
      player.performAnimation(new api.core.Animation(grinding ? HERBING_GRIND_ANIMATION : SLICE_BREAD_ANIMATION));
      return;
    }
    const pieces = [ItemIdentifiers.GROUND_COD, ItemIdentifiers.GROUND_KELP,
      ItemIdentifiers.GROUND_GIANT_CRAB_MEAT, ItemIdentifiers.BREADCRUMBS];
    if (pieces.includes(event.usedItemId) && pieces.includes(event.usedWithItemId)) {
      event.handled = true;
      if (pirateQuestStage(player) < 100) {
        require("../QuestRuntime").startTranscript(api, player, NpcIdentifiers.COOK, PIRATE_PAGE, "finishing-up-trying-to-combine-the-ingredients-early");
        return;
      }
      if (!pieces.every((id) => has(player, id))) {
        player.sendMessage("The recipe calls for ground cod, ground kelp, ground giant crab meat and breadcrumbs.");
        return;
      }
      for (const id of pieces) takeIngredient(event, id);
      inventory.adds(ItemIdentifiers.RAW_FISHCAKE, 1);
      const { startTranscript } = require("../QuestRuntime");
      startTranscript(api, player, NpcIdentifiers.COOK, PIRATE_PAGE, "finishing-up-combining-the-ingredients");
    }
  }

  function handleAction(event) {
    const { player, stepId, action } = event;
    if (event.handled || stage(player) === 0) return;
    // "You both gather around the cauldron": live ends the conversation here and plays the explosion as a scene.
    if (GOBLIN_COOK_IDS.has(event.npcId) && stepId === "fASNA-") {
      if (charcoalHeld(player) === null) return;
      event.handled = true;
      event.end = true;
      GoblinCook.play(player);
      return;
    }
    // The slop is handed over as its item box opens (RFD-GoblinGenerals ticks 1167, 1193).
    if (GOBLIN_COOK_IDS.has(event.npcId) && stepId === "PfpaeX") {
      const parts = [ItemIdentifiers.DYED_ORANGE, ItemIdentifiers.SOGGY_BREAD, ItemIdentifiers.SPICY_MAGGOTS];
      if (!parts.every((id) => has(player, id))) return;
      for (const id of parts) player.getInventory().deleteNumber(id, 1);
      player.getInventory().adds(ItemIdentifiers.SLOP_OF_COMPROMISE, 1);
      player.setAttribute(GOBLIN_STATE_ATTRIBUTE, goblinState(player) | GOBLIN_SLOP_RECEIVED);
      setGoblinStage(player, 35);
      event.handled = true;
      event.box = { items: [ItemIdentifiers.SLOP_OF_COMPROMISE] };
      return;
    }
    if (GOBLIN_COOK_IDS.has(event.npcId) && stepId === "oV__ZZ") {
      if (has(player, ItemIdentifiers.SLOP_OF_COMPROMISE) || !hasSpace(player)) return;
      player.getInventory().adds(ItemIdentifiers.SLOP_OF_COMPROMISE, 1);
      player.setAttribute(GOBLIN_STATE_ATTRIBUTE, goblinState(player) | GOBLIN_SLOP_RECEIVED);
      setGoblinStage(player, 35);
      event.handled = true;
      event.box = { items: [ItemIdentifiers.SLOP_OF_COMPROMISE] };
      return;
    }
    // Their "receive" markers come after the box, which already gave the slop.
    if (GOBLIN_COOK_IDS.has(event.npcId) && (stepId === "n9iLpk" || stepId === "jKFpD-")) {
      event.handled = true;
      return;
    }
    if (DWARF_NPCS.has(event.npcId) && event.pages?.some(({ page }) => page === DWARF_PAGE)
      && handleDwarfStep(event)) return;
    if (ROHAK_IDS.has(event.npcId) && event.pages?.some(({ page }) => page === "Rohak")
      && handleRohakCakeStep(event)) return;
    if (event.npcId === NpcIdentifiers.MURPHY && event.pages?.some(({ page }) => page === PIRATE_PAGE)
      && stepId === "FY6rCP") {
      if (!has(player, ItemIdentifiers.EMPTY_FISHBOWL) || !hasSpace(player)) {
        player.sendMessage("Make room and bring Murphy a fishbowl before he prepares your diving gear.");
        event.handled = true;
        event.end = true;
        return;
      }
      player.getInventory().deleteNumber(ItemIdentifiers.EMPTY_FISHBOWL, 1);
      player.getInventory().adds(ItemIdentifiers.DIVING_APPARATUS, 1);
      player.getInventory().adds(ItemIdentifiers.FISHBOWL_HELMET, 1);
      setPirateState(player, pirateState(player) | 2);
      // RFD-PiratePete tick 511: the gear box (the helmet beside the line) moves the quest to 40.
      setPirateStage(player, 40);
      event.box = { items: [ItemIdentifiers.FISHBOWL_HELMET] };
      return;
    }
    if (stepId === "azBBMr") {
      if (!dressedToDive(player)
        || carriedWeight(player) >= 28_000 || player.getInventory().getFreeSlots() < 7
        || player.getAttribute("pets:current")?.isRegistered?.() || hasPetCarried(player)) {
        player.sendMessage("To dive, wear the fishbowl helmet and diving apparatus, weigh less than 28 kg, leave seven inventory slots free, and put away any pet.");
        event.handled = true;
        event.end = true;
        return;
      }
      setPirateState(player, pirateState(player) | 4);
      event.handled = true;
      event.end = true;
      startPirateDive(player);
      return;
    }
    if (stepId === "9cK8iY" && NUNG_IDS.has(event.npcId)) {
      // RFD-PiratePete ticks 731-735: the camera shows the cave mouth for four ticks, then the talk goes on.
      event.wait = (resume) => {
        PirateBoat.camera(player, [2952, 9509, 500], [2950, 9515, 200], { rate: 232, rate2: 232 });
        PirateBoat.later(player, 4, () => {
          player.getPacketSender().sendCameraReset();
          resume();
        });
      };
      return;
    }
    if (stepId === "5j7eiW" && stage(player) === STAGE_STARTED) {
      const ingredients = [ItemIdentifiers.EYE_OF_NEWT, ItemIdentifiers.GREENMANS_ALE,
        ItemIdentifiers.ROTTEN_TOMATO, ItemIdentifiers.DIRTY_BLAST];
      if (!ingredients.every((id) => has(player, id))) return;
      for (const id of ingredients) player.getInventory().deleteNumber(id, 1);
      player.setAttribute(FEAST_SEEN_ATTRIBUTE, false);
      player.setAttribute(FEAST_PENDING_ATTRIBUTE, true);
      quest.setStage(player, STAGE_OPENING_COMPLETE);
      awardPoint(player);
      spawnCouncil(player);
      event.handled = true;
      event.wait = (resume) => {
        openRescueScroll(player, OPENING_SCROLL);
        RESCUE_SCROLL_PENDING.set(player, resume);
      };
      return;
    }
  }

  /** RFD-SirAmikVarze tick 3090: the token goes, the brulee becomes the supreme in its slot and 1911 is 6. */
  function finishFlambe(player) {
    player.getInventory().deleteNumber(ItemIdentifiers.DRAGON_TOKEN, 1);
    player.getInventory().deleteNumber(ItemIdentifiers.BRULEE_3, 1);
    player.getInventory().adds(ItemIdentifiers.BRULEE_SUPREME, 1);
    setAmikThingsDone(player, 6);
    player.sendMessage("The dragon's token has vanished from your backpack.");
  }

  /**
   * Dave's first-visit menus as live has them (capture ticks 567-640): "Nice basement!", "Weren't you
   * going to give up evil?" and "What did you eat at the secret council meeting?" first; after a
   * story the menu leaves that story out, "So have you had any luck with the demon-summoning?" comes
   * only after "Nice basement!", and "See you later." is added. The lines are the Wiki's.
   */
  function daveFirstMenus(steps) {
    const choice = steps.find((step) => step.type === "choice");
    if (!choice) return steps;
    const option = (start) => choice.options.find((entry) => entry.text.startsWith(start));
    const lines = (entry) => (entry?.steps ?? []).filter((step) => step.type !== "jump");
    const nice = option("Nice basement"), evil = option("Weren't you"), ate = option("What did you eat");
    const demon = option("So have you had any luck"), bye = option("See you later");
    if (![nice, evil, ate, demon, bye].every(Boolean)) return steps;
    const menu = (options) => ({ type: "choice", options });
    // Unrolled, not cyclic (the dialogue runner walks step trees); past the last level the Wiki's own menu carries on.
    const pick = (entry, next) => ({ text: entry.text, steps: next ? [...lines(entry), next] : entry.steps });
    const after = (story, depth) => {
      if (depth <= 0) return choice;
      if (story === "nice") return menu([pick(demon, after("demon", depth - 1)), pick(evil, after("evil", depth - 1)), pick(ate), pick(bye)]);
      if (story === "demon") return menu([pick(evil, after("evil", depth - 1)), pick(ate), pick(bye)]);
      return menu([pick(nice, after("nice", depth - 1)), pick(ate), pick(bye)]);
    };
    const afterNice = after("nice", 8), afterEvil = after("evil", 8);
    return steps.map((step) => step === choice ? menu([pick(nice, afterNice), pick(evil, afterEvil), pick(ate)]) : step);
  }
  /**
   * After "I can't not, I already have!", "There will be a temporal paradox..." and "I don't know",
   * live goes back to the five time-travel explanations (capture ticks 754, 773, 784), the menu that
   * opened them; the imported "shows other options" replays the three answers instead.
   */
  function daveFoodAnswersGoBack(raw) {
    const branches = loadTranscripts(api)?.["Recipe for Disaster/Freeing Evil Dave"]?.branches ?? {};
    const answers = (step) => step?.type === "choice" && step.options?.some((entry) => entry.text === "I can't not, I already have!");
    const holds = (steps, seen = new Set()) => (steps ?? []).some((step) => answers(step)
      || (step?.type === "call" && !seen.has(step.branch) && (seen.add(step.branch), holds(branches[step.branch], seen)))
      || holds(step?.steps, seen) || (step?.options ?? []).some((entry) => holds(entry.steps, seen)));
    const fix = (steps, inlined = new Set()) => (steps ?? []).map((step) => {
      if (answers(step)) {
        return { ...step, options: step.options.map((entry) => ({ ...entry, steps: (entry.steps ?? []).map((inner, i, all) =>
          i === all.length - 1 && inner.type === "jump" && inner.reference === "other" ? { ...inner, reference: "previous" } : inner) })) };
      }
      if (step?.type === "call" && !inlined.has(step.branch) && holds(branches[step.branch])) {
        return { type: "jump", steps: fix(branches[step.branch], new Set([...inlined, step.branch])) };
      }
      const out = { ...step };
      if (Array.isArray(step?.steps)) out.steps = fix(step.steps, inlined);
      if (Array.isArray(step?.options)) out.options = step.options.map((entry) => ({ ...entry, steps: fix(entry.steps, inlined) }));
      return out;
    });
    return fix(raw);
  }
  /**
   * Whether the player's follower is a hellcat of any stage (hellkitten, hellcat, overgrown, wily, lazy),
   * as the Pets plugin's cat stages say: its "pets:rat-pits-cat" answer gives the following cat's stage.
   */
  function followedByHellcat(player) {
    const request = { player, cat: null };
    api.emitCustomEvent("pets:rat-pits-cat", request);
    return String(request.cat?.stage ?? "").includes("hell");
  }
  /**
   * Talk-to Dave (RFD-EvilDave capture). After "Welcome", a hellcat following the player draws
   * "Woah, that's one totally evil cat!" (ticks 1596-3274). Holding a spicy stew before Dave has
   * approved one, the player asks him to taste it at once, with no menu (ticks 1346, 1491, 1595);
   * once he has, "Could you taste this stew please?" is the fourth option (ticks 3260, 3275).
   */
  function handleDaveTalk(event) {
    if (!EVIL_DAVE_IDS.has(event.npcId) || stage(event.player) < STAGE_OPENING_COMPLETE || hasFlag(event.player, 16)) return false;
    if (atShadowUzerDave(event.player)) return false;
    const option = event.definition?.getActions?.()?.[event.clickType - 1];
    if (option !== "Talk-to") return false;
    event.handled = true;
    const { player, npcId } = event;
    const state = Number(player.getAttribute(DAVE_STATE_ATTRIBUTE)) || 0;
    if (!(state & 1)) {
      if (!player.getAttribute(DAVE_RECIPE_ATTRIBUTE)) {
        const recipe = Object.fromEntries(DAVE_SPICES.map(({ color }) => [color, 1 + Math.floor(Math.random() * 3)]));
        player.setAttribute(DAVE_RECIPE_ATTRIBUTE, recipe);
      }
      syncDaveQuestVarbits(player);
    }
    const page = "Recipe for Disaster/Freeing Evil Dave";
    const variant = state & 1
      ? "talking-to-evil-dave-talking-to-evil-dave-again-after-getting-him-to-tell-you-what-he-ate"
      : "talking-to-evil-dave";
    const catLine = followedByHellcat(player)
      ? [{ type: "line", speaker: "Evil Dave", text: "Woah, that's one totally evil cat! It looks way more evil than you!" }] : [];
    const stewSlot = state & 2 ? player.getInventory().getSlotForItemId(ItemIdentifiers.SPICY_STEW) : -1;
    const tasting = stewSlot >= 0 ? daveTastingSteps(player, stewSlot) : null;
    require("../QuestRuntime").startTranscript(api, player, npcId, page, variant, (raw) => {
      const [welcome, ...wiki] = daveFoodAnswersGoBack(raw);
      const rest = state & 1 ? wiki : daveFirstMenus(wiki);
      if (!tasting) return [welcome, ...catLine, ...rest];
      if (!(state & 4)) return [welcome, ...catLine, ...tasting];
      return [welcome, ...catLine, ...rest.map((step) => step.type === "choice"
        ? { ...step, options: [...step.options, { text: "Could you taste this stew please?", steps: tasting }] } : step)];
    });
    return true;
  }

  function handleDorisTalk(event) {
    if (!DORIS_IDS.has(event.npcId) || stage(event.player) < STAGE_OPENING_COMPLETE || hasFlag(event.player, 16)) return false;
    const option = event.definition?.getActions?.()?.[event.clickType - 1];
    if (option !== "Talk-to") return false;
    event.handled = true;
    const state = Number(event.player.getAttribute(DAVE_STATE_ATTRIBUTE)) || 0;
    const tasted = (state & 4) !== 0;
    const variant = tasted ? "getting-the-recipe-from-doris-stew-tasting-with-evil-dave-talking-to-doris-again"
      : state & 2 ? "getting-the-recipe-from-doris-talking-to-doris-again"
      : state & 1 ? "getting-the-recipe-from-doris" : "talking-to-doris";
    require("../QuestRuntime").startTranscript(api, event.player, event.npcId,
      "Recipe for Disaster/Freeing Evil Dave", variant, state & 2 ? dorisAgainSteps : undefined);
    return true;
  }
  /**
   * Doris once the spices are promised (RFD-EvilDave capture). Before Dave approves a stew the Wiki's
   * "How did Dave come to be evil?" has no lines, though live plays the four lines the later variant
   * lists (ticks 925-951), so they are taken from there. After he approves one the menu is Yes / the
   * wilderness / how Dave came to be evil (tick 3300); the Wiki's "What's happened to my cat?" turns a
   * following hellcat back, which tsps does not do yet, so that option is left out.
   */
  function dorisAgainSteps(raw) {
    const later = loadTranscripts(api)?.["Recipe for Disaster/Freeing Evil Dave"]?.variants?.["getting-the-recipe-from-doris-stew-tasting-with-evil-dave-talking-to-doris-again"];
    const evilSteps = later?.find(step => step?.type === "choice")?.options
      ?.find(option => option.text === "How did Dave come to be evil?")?.steps ?? [];
    return raw.map(step => step?.type !== "choice" ? step : {
      ...step,
      options: step.options
        .filter(option => option.text !== "What's happened to my cat?")
        .map(option => option.text === "How did Dave come to be evil?" && !(option.steps?.length) ? { ...option, steps: evilSteps } : option),
    });
  }

  // RFD-EvilDave capture (2026-12-16, ticks 1232-3160): every hell-rat the cat catches leaves its ashes
  // (others see them after 100 ticks) and one spice of 1-4 doses, owner-only, both for 200 ticks, with
  // no game message. Wiki (Hell-Rat): before Doris has been spoken to it leaves only the ashes.
  function dropDaveSpice({ player, vermin, verminName, location }) {
    if (verminName !== "Hell-Rat" || !location) return;
    const area = vermin?.getPrivateArea?.() ?? null; // the rat's, wherever the cat's owner is by now
    api.getItemOnGroundManager().registerLocation(player, new api.core.Item(ItemIdentifiers.ASHES, 1), location.clone(),
      area, { despawnDelay: 200 });
    if (stage(player) < STAGE_OPENING_COMPLETE || !(Number(player.getAttribute(DAVE_STATE_ATTRIBUTE)) & 2)) return;
    const spice = DAVE_SPICES[Math.floor(Math.random() * DAVE_SPICES.length)];
    const dose = 1 + Math.floor(Math.random() * spice.ids.length);
    const { Item, Location } = api.core;
    api.getItemOnGroundManager().registerLocation(player, new Item(spice.ids[spice.ids.length - dose], 1),
      new Location(location.getX(), location.getY(), location.getZ()), area,
      { goesGlobal: false, despawnDelay: 200 });
  }

  function spiceForItem(itemId) {
    for (const spice of DAVE_SPICES) {
      const index = spice.ids.indexOf(itemId);
      if (index >= 0) return { color: spice.color, ids: spice.ids, doses: spice.ids.length - index };
    }
    if (itemId === ItemIdentifiers.EMPTY_SPICE_SHAKER) return { color: null, ids: null, doses: 0 };
    return null;
  }
  /** A shaker holding `doses` of a colour's spice, or the empty shaker. */
  function spiceShaker(spice, doses) {
    return doses > 0 ? spice.ids[spice.ids.length - doses] : ItemIdentifiers.EMPTY_SPICE_SHAKER;
  }
  function setInventorySlot(player, slot, itemId) {
    player.getInventory().setItem(slot, new api.core.Item(itemId, itemId < 0 ? 0 : 1)).refreshItems();
  }

  /**
   * Same-colour shakers pour together like potion doses (capture ticks 1481, 1658, 2498): the
   * shaker used on gets up to four doses, the one used keeps the rest or empties. Different
   * colours are left to the engine's "Nothing interesting happens." (tick 1653).
   */
  function handleDaveSpiceCombine(event) {
    const { player, usedItemId, usedWithItemId, usedItemSlot, usedWithItemSlot } = event;
    const used = spiceForItem(usedItemId), target = spiceForItem(usedWithItemId);
    if (!used || !target || !used.color || used.color !== target.color || usedItemSlot === usedWithItemSlot) return;
    event.handled = true;
    const total = used.doses + target.doses;
    const into = Math.min(4, total);
    if (into === target.doses) return;
    setInventorySlot(player, usedWithItemSlot, spiceShaker(target, into));
    setInventorySlot(player, usedItemSlot, spiceShaker(used, total - into));
  }

  /**
   * One dose per use (capture ticks 1286-3230): the shaker steps down a dose, its last dose leaves
   * the empty shaker, and the stew in that slot becomes the spicy stew. A plain stew starts over:
   * the stew's dose varbits 1879-1882 go to zero and the new colour to one (ticks 1333, 1487).
   */
  function handleDaveStewMix(event) {
    const { player, usedItemId, usedWithItemId, usedItemSlot, usedWithItemSlot } = event;
    if (stage(player) < STAGE_OPENING_COMPLETE || hasFlag(player, 16)
      || !(Number(player.getAttribute(DAVE_STATE_ATTRIBUTE)) & 2)) return;
    const stews = [ItemIdentifiers.STEW, ItemIdentifiers.STEW_2, ItemIdentifiers.STEW_3, ItemIdentifiers.SPICY_STEW];
    const stewSlot = stews.includes(usedWithItemId) ? usedWithItemSlot : stews.includes(usedItemId) ? usedItemSlot : -1;
    const spiceSlot = stewSlot === usedWithItemSlot ? usedItemSlot : usedWithItemSlot;
    const stewId = stewSlot === usedWithItemSlot ? usedWithItemId : usedItemId;
    const spice = spiceForItem(stewSlot === usedWithItemSlot ? usedItemId : usedWithItemId);
    if (stewSlot < 0 || !spice?.color) return;
    event.handled = true;
    const plain = stewId !== ItemIdentifiers.SPICY_STEW;
    const doses = plain ? {} : { ...(player.getAttribute(DAVE_STEW_ATTRIBUTE)?.doses ?? {}) };
    // Ours: no recording adds a fourth dose of a colour. The recipe and the stew's smell stop at three.
    if ((doses[spice.color] || 0) >= 3) {
      player.sendMessage("That stew already has too much of that spice.");
      return;
    }
    doses[spice.color] = (doses[spice.color] || 0) + 1;
    setInventorySlot(player, spiceSlot, spiceShaker(spice, spice.doses - 1));
    if (plain) setInventorySlot(player, stewSlot, ItemIdentifiers.SPICY_STEW);
    player.setAttribute(DAVE_STEW_ATTRIBUTE, { doses });
    syncDaveQuestVarbits(player);
    player.sendMessage(`You add some ${spice.color} spice to the stew.`);
  }

  /** Smell (capture ticks 1296, 3478): a box naming the stew's red, yellow, orange and brown doses. */
  const DAVE_SMELL_WORDS = ["No", "A little", "Some", "A lot"];
  function handleDaveStewSmell(event) {
    const { player } = event;
    if (stage(player) < STAGE_OPENING_COMPLETE || hasFlag(player, 16)) return false;
    const doses = player.getAttribute(DAVE_STEW_ATTRIBUTE)?.doses ?? {};
    const parts = ["red", "yellow", "orange", "brown"]
      .map((color) => `${DAVE_SMELL_WORDS[Math.min(3, Number(doses[color]) || 0)]} ${color} spice`);
    const { DialogueChainBuilder, StatementDialogue } = api.core;
    const chain = new DialogueChainBuilder();
    chain.add(new StatementDialogue(0, `The stew smells like it contains: ${parts.join(" ")}.`));
    player.getDialogueManager().startDialogues(chain);
    return true;
  }

  // Dave's answer to a stew he eats: the bowl comes back with his eating animation and sound on
  // that line, two ticks after the player's question (capture ticks 1321-1323).
  const DAVE_TASTING = new WeakMap();
  const DAVE_EATS_LINES = new Set([
    "That stew doesn't have any spices in it at all! That can't be right!",
    "That's nothing like the stew I tasted. All the spices are wrong.",
    "Hmm... I think you've got the amount of one spice right, but the others are wrong.",
    "You've got the amount of two of the spices right, but two of them are wrong.",
    "That stew is pretty evil! But I think one of the spices is still a bit wrong.",
  ]);
  function handleDaveTastingLine(event) {
    const { player, text } = event;
    const pending = DAVE_TASTING.get(player);
    if (!pending || !EVIL_DAVE_IDS.has(event.npcId)) return;
    if (text === "Now I just have to go back in time and give it to your earlier self!") {
      // Capture tick 3246: stage 4 once the player has said it, and the stew is kept ("Don't eat it all!").
      DAVE_TASTING.delete(player);
      event.after = () => {
        player.setAttribute(DAVE_STATE_ATTRIBUTE, (Number(player.getAttribute(DAVE_STATE_ATTRIBUTE)) || 0) | 4);
        setDaveStage(player, 4);
      };
      return;
    }
    if (!DAVE_EATS_LINES.has(text)) return;
    DAVE_TASTING.delete(player);
    const npc = event.npc ?? pending.npc;
    event.before = () => {
      if (player.getInventory().get(pending.slot)?.getId?.() === pending.itemId) {
        setInventorySlot(player, pending.slot, ItemIdentifiers.BOWL);
      }
      npc?.performAnimation?.(new api.core.Animation(829));
      player.getPacketSender().sendSound(2393, 1, 0);
    };
  }

  function handleDaveStewTaste(event) {
    const { player, npcId, itemId } = event;
    if (!EVIL_DAVE_IDS.has(npcId) || atShadowUzerDave(player)
      || ![ItemIdentifiers.SPICY_STEW, ItemIdentifiers.STEW, ItemIdentifiers.STEW_2, ItemIdentifiers.STEW_3].includes(itemId)
      || stage(player) < STAGE_OPENING_COMPLETE || hasFlag(player, 16)) return;
    event.handled = true;
    tasteDaveStew(player, npcId, event.target, event.slot, itemId);
  }
  /** The tasting variant for the stew in `slot`, with Dave's eating armed for that stew. */
  function daveTastingVariant(player, itemId) {
    const recipe = player.getAttribute(DAVE_RECIPE_ATTRIBUTE);
    const stew = player.getAttribute(DAVE_STEW_ATTRIBUTE);
    const plain = itemId !== ItemIdentifiers.SPICY_STEW;
    const matching = !plain && recipe && stew ? DAVE_SPICES.filter(({ color }) => Number(recipe[color]) === Number(stew.doses?.[color])).length : 0;
    return plain ? "getting-the-recipe-from-doris-stew-tasting-with-evil-dave-plain-stew"
      : matching === 4 ? "getting-the-recipe-from-doris-stew-tasting-with-evil-dave-correct-spicy-stew"
      : matching === 3 ? "getting-the-recipe-from-doris-stew-tasting-with-evil-dave-three-spices-correct"
        : matching === 2 ? "getting-the-recipe-from-doris-stew-tasting-with-evil-dave-two-spices-correct"
          : matching === 1 ? "getting-the-recipe-from-doris-stew-tasting-with-evil-dave-one-spice-correct"
            : "getting-the-recipe-from-doris-stew-tasting-with-evil-dave-completely-wrong-spicy-stew";
  }
  function daveTastingSteps(player, slot) {
    const itemId = player.getInventory().get(slot)?.getId?.();
    const steps = loadTranscripts(api)?.["Recipe for Disaster/Freeing Evil Dave"]?.variants?.[daveTastingVariant(player, itemId)];
    if (!Array.isArray(steps)) return null;
    DAVE_TASTING.set(player, { slot, itemId });
    return steps;
  }
  function tasteDaveStew(player, npcId, npc, slot, itemId) {
    DAVE_TASTING.set(player, { slot, itemId, npc });
    require("../QuestRuntime").startTranscript(api, player, npcId, "Recipe for Disaster/Freeing Evil Dave", daveTastingVariant(player, itemId));
  }


  function handleLampRub(event) {
    if (event.itemId !== ItemIdentifiers.ANTIQUE_LAMP_3 || !quest.isComplete(event.player)) return false;
    const { player, item, slot } = event;
    LAMP_PENDING.set(player, { item, slot });
    api.emitCustomEvent("xpreward:open", {
      player,
      title: "Choose the stat you wish to be advanced!",
      minLevel: 50,
      onConfirm: (skill, name) => {
        if (LAMP_PENDING.get(player)?.item !== item || player.getInventory().get(slot) !== item) return null;
        LAMP_PENDING.delete(player);
        if (player.getSkillManager().getMaxLevel(skill) < 50) {
          return `You need level 50 ${name ?? skill.getName()} to use this lamp.`;
        }
        const before = player.getSkillManager().getExperience(skill);
        player.getSkillManager().addExperience(skill, 20_000, true);
        if (player.getSkillManager().getExperience(skill) === before) return null;
        player.getInventory().deleteAtSlot(slot, 1);
        return `You have been awarded 20,000 ${name ?? skill.getName()} XP!`;
      },
    });
    return true;
  }

  function rescueByItem(event) {
    const { player, npcId, itemId } = event;
    if (stage(player) < STAGE_OPENING_COMPLETE) return;
    const rescue = RESCUES.find((entry) => entry.ids.includes(npcId));
    if (!rescue || itemId !== rescue.item || hasFlag(player, rescue.flag)) return;
    event.handled = true;
    if (!rescueRequirement(player, rescue.flag)) {
      player.sendMessage(rescueRequirementText(rescue.flag));
      return;
    }
    if (rescue.flag === 128 && !hasMonkeySpeech(player)) {
      player.sendMessage("You need an M'speak amulet to give King Awowogei the stuffed snake.");
      return;
    }
    if (rescue.flag === 16) {
      const recipe = player.getAttribute(DAVE_RECIPE_ATTRIBUTE);
      const stew = player.getAttribute(DAVE_STEW_ATTRIBUTE);
      const state = Number(player.getAttribute(DAVE_STATE_ATTRIBUTE)) || 0;
      const rightRecipe = recipe && stew && DAVE_SPICES.every(({ color }) => Number(recipe[color]) === Number(stew.doses?.[color]));
      if (!(state & 4) || !rightRecipe) {
        // The Wiki transcript's two refusals: a stew Dave has not approved yet, and a wrong one.
        require("../QuestRuntime").startTranscript(api, player, NpcIdentifiers.ARIS_3, rescue.page, !(state & 4)
          ? "saving-dave-using-a-spicy-stew-on-dave-before-confirming-what-stew-is-correct"
          : "saving-dave-using-the-wrong-spicy-spew-on-dave");
        return;
      }
    }
    if (flags(player) !== ALL_RESCUES && (flags(player) | rescue.flag) === ALL_RESCUES && !hasSpace(player)) {
      player.sendMessage("You need an empty inventory slot before freeing the last council member.");
      return;
    }
    player.getInventory().deleteNumber(rescue.item, 1);
    if (rescue.scroll) RESCUE_TALLY_HELD.add(player);
    completed(player, rescue.flag);
    if (rescue.flag === 4) {
      const skills = player.getSkillManager();
      for (const skill of [Skill.COOKING, Skill.CRAFTING, Skill.FISHING, Skill.SMITHING]) skills.addExperiences(skill, 1000);
    } else {
      const rewards = {
        1: [[Skill.COOKING, 1000], [Skill.SLAYER, 1000]],
        2: [[Skill.COOKING, 1000], [Skill.CRAFTING, 1000], [Skill.FARMING, 1000]],
        8: [[Skill.COOKING, 2500], [Skill.MAGIC, 2500]],
        16: [[Skill.COOKING, 7000]],
        32: [[Skill.WOODCUTTING, 1500], [Skill.COOKING, 1500], [Skill.CRAFTING, 1500], [Skill.RANGED, 1500]],
        64: [[Skill.COOKING, 4000], [Skill.HITPOINTS, 4000]],
        128: [[Skill.COOKING, 10000], [Skill.AGILITY, 10000]],
      }[rescue.flag] ?? [];
      for (const [skill, amount] of rewards) player.getSkillManager().addExperiences(skill, amount);
    }
    const { startTranscript } = require("../QuestRuntime");
    // Aris's "[number] council members left" (capture tick 1309: 6 left after the second rescue).
    const left = RESCUES.filter((entry) => !hasFlag(player, entry.flag)).length;
    // With one left Aris says "one council member" (RFD-SirAmikVarze tick 3149).
    const count = (text) => text.replaceAll("[number] council members", left === 1 ? "one council member" : `${left} council members`)
      .replaceAll("[number]", String(left));
    // The last rescue, whoever it is: nobody is left to count, and Aris restarts time (as finishAroundScroll does).
    const finish = left === 0 ? () => startAllFreed(player) : () => startTranscript(api, player, npcId, rescue.page, rescue.finish,
      (steps) => JSON.parse(count(JSON.stringify(steps))));
    if (rescue.scroll?.before) {
      finishAroundScroll(player, npcId, rescue, left);
      return;
    }
    if (rescue.scroll) {
      openRescueScroll(player, rescue.scroll);
      RESCUE_SCROLL_PENDING.set(player, finish);
      return;
    }
    finish();
    player.sendMessage(`You have freed ${rescue.name}.`);
  }

  /** A subquest's completion scroll, as live sends it (RFD-MountainDwarf tick 1301). */
  function openRescueScroll(player, scroll) {
    const sender = player.getPacketSender();
    const uid = (child) => (153 << 16) | child;
    restoreAtCompletion(api, player);
    sender.sendJingle(152, 0); // quest complete 1
    sender.sendInterfaceRemoval();
    sender.sendInterfaceScript(2524, [-1, -1]);
    sender.sendInterface(153);
    sender.sendInterfaceFlagsRange(uid(16), -1, -1, 1 << 1);
    sender.sendString(scroll.title, uid(4));
    // `zoom`: the model's recorded zoom (RFD-EvilDave tick 3562, RFD-GoblinGenerals tick 1431: 400).
    sender.sendItemOnInterfaces(uid(5), scroll.model, scroll.zoom ?? 1);
    sender.sendInterfacePosition?.(uid(5), scroll.position[0], scroll.position[1]);
    for (let i = 0; i < 7; i++) sender.sendString(scroll.lines[i] ?? "", uid(9 + i));
  }

  /**
   * The reward's level-ups wait for the rescue's scroll and what Aris says after it (RFD-MountainDwarf: the scroll at
   * 1301, her line continued at 1314, the Slayer level at 1316). Her talk holds them itself once it is open.
   */
  function holdRescueLevelUps(request) {
    if (request?.player && RESCUE_TALLY_HELD.has(request.player)) request.hold = true;
  }

  function rescueScrollClosed({ player, interfaceId }) {
    if (interfaceId !== undefined && interfaceId !== 153) return;
    const finish = RESCUE_SCROLL_PENDING.get(player);
    if (!finish) return;
    RESCUE_SCROLL_PENDING.delete(player);
    RESCUE_TALLY_HELD.delete(player);
    syncRescueQuestVarbits(player);
    finish();
  }

  function councilObjectRescue(event) {
    const { player, object } = event;
    if (!player || !object || !inZone(player, DINING_DIMENSION)
      || stage(player) < STAGE_OPENING_COMPLETE || quest.isComplete(player)
      || player.getAttribute(FEAST_PENDING_ATTRIBUTE) || Feast.get(player)
      || object.getOwner() !== player || object.getPrivateArea() !== player.getPrivateArea()
      || !FROZEN_ROOM_BY_PLAYER.get(player)?.includes(object)) return null;
    const flag = COUNCIL_LOC_FLAGS.get(event.definition?.id);
    return RESCUES.find(entry => entry.flag === flag && !hasFlag(player, flag)) ?? null;
  }

  function inspectCouncil(event) {
    const rescue = councilObjectRescue(event);
    if (!rescue || event.definition.getActions()?.[event.clickType - 1] !== "Inspect") return;
    event.handled = true;
    const { player } = event;
    if (!rescueRequirement(player, rescue.flag)) {
      player.sendMessage(rescueRequirementText(rescue.flag));
      return;
    }
    if (rescue.flag === 16 && inspectDave(player, rescue)) return;
    startRescue(player, rescue);
  }

  /**
   * Inspect on the frozen Dave (RFD-EvilDave capture). Once briefed, Aris repeats her reminder
   * (tick 282). Holding the stew Dave approved, Inspect frees him (tick 3543); the Wiki has
   * "use the stew on Dave" for that, which still works through feedCouncil.
   */
  function inspectDave(player, rescue) {
    const stage = daveQuestStage(player);
    if (stage >= 4 && player.getInventory().contains(ItemIdentifiers.SPICY_STEW)) {
      rescueByItem({ player, npcId: rescue.ids[0], itemId: ItemIdentifiers.SPICY_STEW, handled: false });
      return true;
    }
    if (stage < 1) return false;
    // Once Dave has approved a stew, the Wiki's "Saving Dave" section has its own Inspect row; before
    // that Aris repeats her reminder, as the capture shows at stage 1.
    require("../QuestRuntime").startTranscript(api, player, NpcIdentifiers.ARIS_3, rescue.page,
      stage >= 4 ? "saving-dave-inspecting-dave" : "starting-out-talking-to-aris-again");
    return true;
  }

  const RESCUE_SCROLL_MID = new WeakMap();
  /**
   * A rescue whose scroll comes in the middle of its finish (RFD-EvilDave ticks 3545-3574): the
   * stew goes and the ice gate sounds on the tick of the hand-in, the freed guest's lines play,
   * then the chat closes for the scroll; the `before` speaker (Aris) talks once it is closed.
   */
  function finishAroundScroll(player, npcId, rescue, left) {
    if (rescue.flag === 16) player.getPacketSender().sendSound(1860, 1, 0);
    const { startTranscript } = require("../QuestRuntime");
    // Evil Dave's and King Awowogei's pages write the count as "[X] council member[s]"; with one left
    // Aris says "one council member" (RFD-SirAmikVarze tick 3149).
    const counted = (raw) => JSON.parse(JSON.stringify(raw).replaceAll("[number]", String(left))
      .replaceAll("[X] council member[s]", left === 1 ? "one council member" : `${left} council members`));
    const split = (steps) => Math.max(0, steps.findIndex((step) => step.speaker === rescue.scroll.before));
    // What follows the scroll: the `before` speaker's lines, played once it is closed.
    // The last rescue: no count; Aris restarts time instead (RFD-KingAwowogei ticks 4532-4632).
    const tail = left === 0 ? () => startAllFreed(player) : () => startTranscript(api, player, npcId, rescue.page, rescue.finish, (raw) => {
      const steps = counted(raw);
      return steps.slice(split(steps));
    });
    const mid = { scroll: rescue.scroll, tail };
    RESCUE_SCROLL_MID.set(player, mid);
    startTranscript(api, player, npcId, rescue.page, rescue.finish, (raw) => {
      const steps = counted(raw);
      const at = steps.findIndex((step) => step.speaker === rescue.scroll.before);
      if (at < 0) return steps;
      const after = left === 0 ? [{ type: "action", action: "recipe-for-disaster:all-freed" }] : steps.slice(at);
      return [...steps.slice(0, at), { type: "action", action: "recipe-for-disaster:rescue-scroll" }, ...after];
    });
    watchScrollMid(player, mid);
  }
  /**
   * The freed guest's lines can be cut short (Escape, walking off, a teleport, another chat) before the
   * scroll's step is reached. The reward is already given, so the scroll still opens once the chat is
   * gone and the `before` speaker follows its close, which also lets the tally (1852) count the rescue.
   */
  function watchScrollMid(player, mid) {
    // Keyed on the record, not the player, so nothing that cancels the player's own tasks drops it.
    api.core.TaskManager.submit(new api.core.CountdownTask(mid, 1, () => {
      if (RESCUE_SCROLL_MID.get(player) !== mid || player.isRegistered?.() === false) return;
      // A chain or a chatbox menu (a transcript's or an item's options) is still up: wait for it.
      if (player.getDialogueManager().isActive() || api.core.MultiChatboxPrompt?.getPending?.(player)) {
        watchScrollMid(player, mid);
        return;
      }
      openMidScroll(player, mid, mid.tail);
    }));
  }
  function openMidScroll(player, mid, then) {
    RESCUE_SCROLL_MID.delete(player);
    openRescueScroll(player, mid.scroll);
    RESCUE_SCROLL_PENDING.set(player, then);
  }
  function handleDaveScrollAction(action) {
    // "*Dave shudders*" is a message box (capture tick 614), not a chat line.
    if (action.kind === "message" && action.text === "*Dave shudders*"
      && action.playing?.page === "Recipe for Disaster/Freeing Evil Dave") {
      action.box = { statement: true };
      return;
    }
    const mid = action.player && RESCUE_SCROLL_MID.get(action.player);
    if (action.action !== "recipe-for-disaster:rescue-scroll" || !mid) return;
    action.handled = true;
    action.wait = (resume) => openMidScroll(action.player, mid, resume);
  }

  function feedCouncil(event) {
    const rescue = councilObjectRescue(event);
    if (rescue?.flag === 1 && event.itemId === ItemIdentifiers.DWARVEN_ROCK_CAKE) {
      refuseHotCake({ ...event, npcId: NpcIdentifiers.MOUNTAIN_DWARF });
      event.handled = true;
      return;
    }
    if (!rescue || event.itemId !== rescue.item) return;
    const handover = { ...event, npcId: rescue.ids[0] };
    rescueByItem(handover);
    event.handled = handover.handled;
  }

  function startRescue(player, rescue) {
    if (rescue.flag === 4) {
      // RFD-PiratePete: later inspects have their own variants; the first one's last line sets 10
      // (handlePirateMilestoneLine).
      const variant = has(player, ItemIdentifiers.COOKED_FISHCAKE) ? "finishing-up-inspecting-pirate-pete-while-holding-fishcakes"
        : pirateQuestStage(player) >= 10 ? "starting-out-inspecting-pirate-pete-again" : rescue.variant;
      setPirateState(player, pirateState(player) | 16);
      require("../QuestRuntime").startTranscript(api, player, NpcIdentifiers.ARIS_2, rescue.page, variant);
      return;
    }
    if (rescue.flag === 64 && !Number(player.getAttribute(AMIK_STATE_ATTRIBUTE))) player.setAttribute(AMIK_STATE_ATTRIBUTE, 1);
    if (rescue.flag === 64 && amikQuestStage(player) >= 5) {
      // RFD-SirAmikVarze ticks 288-302, 3126-3140: asked again, Aris gives the whole first briefing after
      // "Certainly, forgetful hero." (the "again" variant, osrsreboxed-db#214).
      require("../QuestRuntime").startTranscript(api, player, NpcIdentifiers.ARIS_2, rescue.page,
        "starting-out-inspecting-sir-amik-varze-again");
      return;
    }
    // Skrach's rescue under way: Aris's reminder instead of the whole introduction (capture).
    if (rescue.flag === 32 && skrachQuestStage(player) >= 10) {
      require("../QuestRuntime").startTranscript(api, player, NpcIdentifiers.ARIS_2, rescue.page,
        "starting-off-inspecting-skrach-uglogwee-again");
      return;
    }
    // The frozen Aris speaks, in the form varbit 1850 shows her (FROZEN_ARIS).
    const variant = rescue.flag === 8 ? Guide.inspectVariant(player, rescue.variant) : rescue.variant;
    require("../QuestRuntime").startTranscript(api, player, NpcIdentifiers.ARIS_2, rescue.page, variant);
  }

  function handleAmikWiseOldMan(event) {
    const { player, npcId, clickType, definition } = event;
    if (!player) return false;
    if (!WISE_OLD_MAN_IDS.has(npcId) || stage(player) < STAGE_OPENING_COMPLETE
      || hasFlag(player, 64) || Number(player.getAttribute(AMIK_STATE_ATTRIBUTE)) !== 1) return false;
    if (definition?.getActions?.()?.[clickType - 1] !== "Talk-to") return false;
    if (Number(player.getAttribute(AMIK_WOM_BRIEFED_ATTRIBUTE)) >= 1) return false;
    event.handled = true;
    require("../QuestRuntime").startTranscript(api, player, npcId,
      "Recipe for Disaster/Freeing Sir Amik Varze", "finding-the-lair-talking-to-the-wise-old-man");
    return true;
  }

  function handleAmikWiseOldManBriefing(request) {
    const { player, npcId, pages, text } = request;
    // RFD-SirAmikVarze tick 771: chickenquest_wom_warning goes to 1 as this line is shown. The line is only in the
    // transcript's Evil Chicken branch, so the page check is enough: no flag carried from Talk-to (the chat box's own
    // interface:closed cleared that one before the first choice).
    if (!player || !WISE_OLD_MAN_IDS.has(npcId)
      || Number(player.getAttribute(AMIK_STATE_ATTRIBUTE)) !== 1
      || hasFlag(player, 64) || !text?.replace(/\s+/g, " ").startsWith("I would start in the lands of the fairies, possibly there is some truth in the rumours of summoning the chicken there.")
      || !pages?.some(({ page, variants }) => page === "Recipe for Disaster/Freeing Sir Amik Varze"
        && variants?.includes("finding-the-lair-talking-to-the-wise-old-man"))) return;
    request.before = () => {
      if (Number(player.getAttribute(AMIK_WOM_BRIEFED_ATTRIBUTE)) >= 1) return;
      player.setAttribute(AMIK_WOM_BRIEFED_ATTRIBUTE, 1);
      syncAmikQuestVarbits(player);
    };
  }

  function handleMurphyGearReceipt(event) {
    const { player, npcId, pages, text } = event;
    if (npcId !== NpcIdentifiers.MURPHY || !pages?.some(({ page }) => page === PIRATE_PAGE)) return;
    const helmet = text === "Sure, here you go. Try not to lose this one, I'm not a very good glassblower.";
    const apparatus = text === "Here, have this one. Only dropped once!";
    if (!helmet && !apparatus) return;
    const item = helmet ? ItemIdentifiers.FISHBOWL_HELMET : ItemIdentifiers.DIVING_APPARATUS;
    const slot = helmet ? api.core.Equipment.HEAD_SLOT : api.core.Equipment.CAPE_SLOT;
    if (hasOrEquipped(player, item, slot)) return;
    if (!hasSpace(player)) {
      player.sendMessage(`Murphy needs you to have a spare inventory slot for the diving ${helmet ? "helmet" : "apparatus"}.`);
      event.skip = true;
      return;
    }
    player.getInventory().adds(item, 1);
  }

  function handleWiseMonkey(event) {
    const { player, npcId } = event;
    if (!WISE_MONKEY_BITS.has(npcId)
      || stage(player) < STAGE_OPENING_COMPLETE || hasFlag(player, 128)) return false;
    const option = event.definition?.getActions?.()?.[event.clickType - 1];
    if (option !== "Talk-to") return false;
    event.handled = true;
    player.setAttribute(AWOWOGEI_STATE_ATTRIBUTE,
      awowogeiState(player) | WISE_MONKEY_BITS.get(npcId));
    if (!hasMonkeySpeech(player)) {
      require("../QuestRuntime").startTranscript(api, player, npcId,
        "Recipe for Disaster/Freeing King Awowogei", "ape-atoll-talking-to-the-wise-monkeys-without-an-amulet");
      return true;
    }
    const state = awowogeiState(player);
    const { startTranscript } = require("../QuestRuntime");
    const carries = (ids) => ids.some((id) => has(player, id));
    let select;
    // RFD-KingAwowogei: before the recipe is told, the first conversation (636-701); then a Talk-to
    // while carrying an ordinary banana or monkey nuts not yet shown plays that showing (706), and
    // once shown, the reminder of where to look (734, 746).
    const variant = has(player, ItemIdentifiers.STUFFED_SNAKE)
      ? "finishing-up-talking-to-wise-monkeys-with-cooked-snake"
      : has(player, ItemIdentifiers.RAW_STUFFED_SNAKE)
        ? "ape-atoll-talking-to-the-monkeys-with-a-stuffed-snake"
        : has(player, ItemIdentifiers.SNAKE_CORPSE)
          ? "ape-atoll-talking-to-the-wise-monkeys-with-a-snake"
          : awowogeiQuestStage(player) < 20
            ? "ape-atoll-talking-to-the-three-wise-monkeys"
            : !(state & 16) && carries(ORDINARY_BANANAS)
              ? "ape-atoll-showing-the-wise-monkeys-the-wrong-ingredients-banana"
              : !(state & 32) && carries(ORDINARY_NUTS)
                ? "ape-atoll-showing-the-wise-monkeys-the-wrong-ingredients-monkey-nuts"
                : (state & 16) && !(state & AWOWOGEI_RED_TREE_FOUND)
                  ? "ape-atoll-showing-the-wise-monkeys-the-wrong-ingredients-talking-to-them-again"
                  : (state & 32) && !(state & AWOWOGEI_TCHIKI_TAKEN)
                    ? "ape-atoll-showing-the-wise-monkeys-the-wrong-ingredients-talking-to-them-again"
                    : "ape-atoll-talking-to-the-monkeys-again-without-bananas-or-nuts";
    if (variant.endsWith("-talking-to-them-again") && (state & 16) && !(state & AWOWOGEI_RED_TREE_FOUND)) {
      // Ticks 734-748: the page has only the nut bush's reminder; the tree's is recorded.
      select = () => [
        { player: "Where's this red banana tree again?" },
        { type: "line", speaker: "Mizaru", text: "Iwazaru says that there is a tree in the West of the Island.", speaker_ids: [NpcIdentifiers.MIZARU] },
        { player: "Thanks." },
      ];
    }
    startTranscript(api, player, npcId, AWOWOGEI_PAGE, variant, select);
    return true;
  }

  // Traiborn's quizzes, the ingredients and the cake: LumbridgeGuide.RecipeForDisaster.js.
  const Guide = require("./LumbridgeGuide.RecipeForDisaster")(api, {
    stage, STAGE_OPENING_COMPLETE, hasFlag, has, hasSpace, guideQuestStage, setGuideStage, syncGuideQuestVarbits, TRAIBORN_IDS,
    QUIZ_ATTRIBUTE: GUIDE_QUIZ_ATTRIBUTE,
    VISION_EXIT_ATTRIBUTE: GUIDE_VISION_EXIT_ATTRIBUTE,
    guideState: (player) => Number(player.getAttribute(GUIDE_STATE_ATTRIBUTE)) || 0,
    setGuideState: (player, value) => {
      player.setAttribute(GUIDE_STATE_ATTRIBUTE, value);
      syncGuideQuestVarbits(player);
    },
  });

  function canBeginFinale(player) {
    return stage(player) >= STAGE_OPENING_COMPLETE && flags(player) === ALL_RESCUES
      && (Number(player.getAttribute(QUEST_POINTS_ATTRIBUTE)) || 0) >= 175
      && completedQuest(player, "desert_treasure_i")
      && completedQuest(player, "horror_from_the_deep")
      && !quest.isComplete(player);
  }

  // The Culinaromancer and his five minions (Culinaromancer.RecipeForDisaster.js runs the fights).
  const FINAL_NPCS = new Set([
    NpcIdentifiers.AGRITH_NA_NA, NpcIdentifiers.FLAMBEED, NpcIdentifiers.KARAMEL, NpcIdentifiers.DESSOURT,
    ...Culinaromancer.MOTHER_FORMS, NpcIdentifiers.CULINAROMANCER_9,
  ]);

  /** Wiki (Defeating the Culinaromancer): "Prayer cannot be used". Inside the dimension it stays off. */
  function disableFinalRoomPrayers(event) {
    if (!Culinaromancer.inDimension(event.player)) return;
    event.disabled = true;
    event.message = "You cannot use Prayer in the Culinaromancer's dimension.";
  }

  function enforceFlambeedIceGloves(event) {
    const { attacker, target, allow } = event;
    if (!attacker?.isPlayer?.() || !target?.isNpc?.() || allow === false
      || target.getId?.() !== NpcIdentifiers.FLAMBEED || Culinaromancer.minionOf(attacker) !== target
      || equipmentId(attacker, api.core.Equipment.HANDS_SLOT) === ItemIdentifiers.ICE_GLOVES) return;
    const weapon = equipmentId(attacker, api.core.Equipment.WEAPON_SLOT);
    if (weapon < 0) return;
    event.allow = false;
    if (api.core.EquipPacketListener.unequip(attacker, api.core.Equipment.WEAPON_SLOT)) {
      attacker.sendMessage("Flambeed's heat burns your hand; you need ice gloves to wield a weapon against him.");
    }
  }

  function handleFruitBlast(event) {
    const { player, usedItemId, usedWithItemId } = event;
    if (stage(player) !== STAGE_STARTED) return;
    if ([usedItemId, usedWithItemId].includes(ItemIdentifiers.FRUIT_BLAST)
      && [usedItemId, usedWithItemId].includes(ItemIdentifiers.ASHES)) {
      event.handled = true;
      const { startTranscript } = require("../QuestRuntime");
      // Normal worlds 2a1242bd t224 and eccb0e89 t3365: the lower input slot holds
      // the drink while the player is speaking, whichever ingredient was there.
      const { usedItemSlot, usedWithItemSlot } = event;
      const inventory = player.getInventory();
      if (inventory.get(usedItemSlot)?.getId() !== usedItemId
        || inventory.get(usedWithItemSlot)?.getId() !== usedWithItemId) return;
      inventory.setItem(Math.min(usedItemSlot, usedWithItemSlot), new api.core.Item(ItemIdentifiers.DIRTY_BLAST, 1))
        .setItem(Math.max(usedItemSlot, usedWithItemSlot), new api.core.Item(-1, 0)).refreshItems();
      startTranscript(api, player, NpcIdentifiers.COOK, PAGE, "d-j-vu-using-ashes-on-a-fruit-blast",
        steps => steps.filter(step => step.id !== "kMq9sJ"));
      return;
    }
    // Leave knife use to Gnome Cooking so players still choose how to cut the fruit.
    const shaker = ItemIdentifiers.COCKTAIL_SHAKER;
    if (![usedItemId, usedWithItemId].includes(shaker)) return;
    event.handled = true;
    const ingredients = [ItemIdentifiers.PINEAPPLE_CHUNKS, ItemIdentifiers.LEMON_SLICES, ItemIdentifiers.ORANGE_SLICES];
    if (!ingredients.every((id) => has(player, id)) || !hasSpace(player)) {
      player.sendMessage("You need a cocktail shaker, pineapple, lemon and orange slices to make a fruit blast.");
      return;
    }
    for (const id of ingredients) takeIngredient(event, id);
    player.getInventory().adds(ItemIdentifiers.FRUIT_BLAST, 1);
    player.sendMessage("You shake the ingredients together to make a fruit blast.");
  }

  function selectGoblinCookVariant(player) {
    if (goblinState(player) & 2) {
      if (goblinState(player) & GOBLIN_SLOP_RECEIVED) {
        return "finishing-up-talking-to-the-burnt-goblin-cook-after-receiving-the-slop-of-compromise";
      }
      if (goblinQuestStage(player) < 30) return "discovering-the-recipe-talking-to-the-burnt-goblin-cook";
      const ingredients = [ItemIdentifiers.DYED_ORANGE, ItemIdentifiers.SOGGY_BREAD, ItemIdentifiers.SPICY_MAGGOTS];
      return ingredients.every((id) => has(player, id))
        ? "finishing-up-talking-to-the-burnt-goblin-cook-with-all-three-ingredients-in-inventory"
        : "discovering-the-recipe-talking-to-the-burnt-goblin-cook-again";
    }
    return charcoalHeld(player) !== null
      ? "asking-around-goblin-village-talking-to-the-goblin-cook-again-with-charcoal-in-inventory"
      : "asking-around-goblin-village-talking-to-the-goblin-cook";
  }

  function handleGoblinCook(event) {
    const { player, npcId } = event;
    if (!GOBLIN_COOK_IDS.has(npcId) || stage(player) < STAGE_OPENING_COMPLETE || hasFlag(player, 2)) return false;
    const option = event.definition?.getActions?.()?.[event.clickType - 1];
    if (option !== "Talk-to") return false;
    event.handled = true;
    require("../QuestRuntime").startTranscript(api, player, npcId, GOBLIN_PAGE, selectGoblinCookVariant(player));
    return true;
  }

  // The Goblin Village ladder and Mudknuckles's two kitchens (GoblinCook.RecipeForDisaster.js).
  function handleGoblinLadder(event) {
    if (stage(event.player) < STAGE_OPENING_COMPLETE) return false;
    return GoblinCook.ladder(event, event.definition?.getActions?.()?.[event.clickType - 1]);
  }

  /**
   * The generals and their village's goblins while the goblin generals are cursed (RFD-GoblinGenerals ticks
   * 549-622 and 694-715). "So how is life for the goblins?" is on the first menu, as live (osrsreboxed-db#212), and
   * the transcript has nothing under it: it plays the general's standard dialogue, as live does (tick 583).
   */
  const GENERAL_PAGES = new Map([[NpcIdentifiers.GENERAL_WARTFACE, "General Wartface"], [NpcIdentifiers.GENERAL_BENTNOZE, "General Bentnoze"]]);
  const VILLAGE_GOBLINS = { minId: 655, maxId: 668, minX: 2940, maxX: 2975, minY: 3485, maxY: 3525 };
  function goblinsAsking(player) {
    return stage(player) >= STAGE_OPENING_COMPLETE && !hasFlag(player, 2) && !quest.isComplete(player)
      && goblinQuestStage(player) >= 5 && completedQuest(player, "goblin_diplomacy");
  }
  function handleGoblinVillageTalk(event) {
    const { player, npcId } = event;
    if (!goblinsAsking(player) || event.definition?.getActions?.()?.[event.clickType - 1] !== "Talk-to") return false;
    const { startTranscript } = require("../QuestRuntime");
    if (GENERAL_PAGES.has(npcId)) {
      event.handled = true;
      return startTranscript(api, player, npcId, GOBLIN_PAGE, "asking-around-goblin-village-talking-to-the-generals", null, event.npc);
    }
    const tile = event.npc?.getLocation?.();
    if (npcId < VILLAGE_GOBLINS.minId || npcId > VILLAGE_GOBLINS.maxId || !tile
      || tile.getX() < VILLAGE_GOBLINS.minX || tile.getX() > VILLAGE_GOBLINS.maxX
      || tile.getY() < VILLAGE_GOBLINS.minY || tile.getY() > VILLAGE_GOBLINS.maxY) return false;
    event.handled = true;
    return startTranscript(api, player, npcId, GOBLIN_PAGE, "asking-around-goblin-village-talking-to-a-goblin-village-goblin", null, event.npc);
  }
  function handleGeneralsLifeChoice(event) {
    const page = GENERAL_PAGES.get(event.npcId);
    if (!page || event.option !== "So how is life for the goblins?" || event.playing?.page !== GOBLIN_PAGE) return;
    event.end = true;
    const { startTranscript } = require("../QuestRuntime");
    startTranscript(api, event.player, event.npcId, page, "standard-dialogue-talking-to-general-bentnoze-or-general-wartface",
      (steps) => [{ player: "So how is life for the goblins?" }, ...steps], event.npc);
  }

  function handleGoblinIngredients(event) {
    const { player } = event;
    if (stage(player) < STAGE_OPENING_COMPLETE || hasFlag(player, 2)) return;
    const { ObjectIdentifiers, Item } = api.core;
    const inventory = player.getInventory();
    const slotOf = (id) => (event.usedItemId === id ? event.usedItemSlot : event.usedWithItemId === id ? event.usedWithItemSlot : -1);
    // RFD-GoblinGenerals ticks 1125-1143: each result takes its ingredient's slot, and the water's
    // container comes back in the water's own slot.
    const replace = (slot, id) => {
      if (Number.isInteger(slot) && slot >= 0 && inventory.get(slot)) inventory.setItem(slot, new Item(id, 1));
      else return false;
      return true;
    };
    const orangeDyes = [ItemIdentifiers.BLUE_DYE, ItemIdentifiers.BLACK_DYE,
      ItemIdentifiers.GREEN_DYE, ItemIdentifiers.PURPLE_DYE];
    const dye = [event.usedItemId, event.usedWithItemId].find((id) => orangeDyes.includes(id));
    if (isItemPair(event, ItemIdentifiers.ORANGE_SLICES, dye)) {
      event.handled = true;
      const dyeSlot = slotOf(dye);
      if (!replace(slotOf(ItemIdentifiers.ORANGE_SLICES), ItemIdentifiers.DYED_ORANGE)) return;
      inventory.setItem(dyeSlot, new Item(-1, 0)).refreshItems();
      player.sendMessage("You add the dye to the oranges. They turn an appealing greyish brown colour.");
      return;
    }
    const spice = [ItemIdentifiers.SPICE, ItemIdentifiers.GNOME_SPICE];
    const bait = [event.usedItemId, event.usedWithItemId].includes(ItemIdentifiers.FISHING_BAIT);
    const baitSpice = [event.usedItemId, event.usedWithItemId].find((id) => spice.includes(id));
    if (bait && baitSpice) {
      event.handled = true;
      // The spice is a tool: the Wiki's creation table and the capture keep it (only one bait goes).
      const lastBait = inventory.getAmount(ItemIdentifiers.FISHING_BAIT) === 1;
      if (!lastBait && !hasSpace(player)) {
        player.sendMessage("You need some inventory space first.");
        return;
      }
      inventory.deleteNumber(ItemIdentifiers.FISHING_BAIT, 1);
      inventory.adds(ItemIdentifiers.SPICY_MAGGOTS, 1);
      // Live sends the reward line first (tick 1143).
      player.sendMessage("Your reward is: <col=ff0000>1</col> x <col=ff0000>Spicy maggots</col>.");
      player.sendMessage("You add a light dusting of spices to the maggots.");
      return;
    }
    // Knife on an orange is Gnome.Cooking's make-x ("How would you like to cut the orange?"), as live.
    const water = [ItemIdentifiers.BUCKET_OF_WATER, ItemIdentifiers.JUG_OF_WATER].find((id) => isItemPair(event, ItemIdentifiers.BREAD, id));
    if (water) {
      event.handled = true;
      const waterSlot = slotOf(water);
      if (!replace(slotOf(ItemIdentifiers.BREAD), ItemIdentifiers.SOGGY_BREAD)) return;
      replace(waterSlot, water === ItemIdentifiers.JUG_OF_WATER ? ItemIdentifiers.JUG : ItemIdentifiers.BUCKET);
      inventory.refreshItems();
      player.sendMessage("You soak the nice crispy bread until it becomes slimy to the touch.");
      return;
    }
    const usedCharcoal = MUDKNUCKLES_CHARCOAL.find((id) => [event.usedItemId, event.usedWithItemId, event.itemId].includes(id));
    if (usedCharcoal !== undefined
      && [ObjectIdentifiers.CAULDRON, ObjectIdentifiers.CAULDRON_2].includes(event.objectId)) {
      event.handled = true;
      player.getInventory().deleteNumber(usedCharcoal, 1);
      player.setAttribute(GOBLIN_STATE_ATTRIBUTE, goblinState(player) | 2);
      setGoblinStage(player, 15);
    }
  }

  function dwarfNpcVariant(player, npcId) {
    // "An old Dwarf" until his first talk ends, even with Asgoldian ale in the pack (capture tick 809).
    if (OLD_DWARF_IDS.has(npcId) && !dwarfDadMet(player)) {
      return "below-white-wolf-mountain-talking-to-an-old-dwarf";
    }
    if ([NpcIdentifiers.EMILY, NpcIdentifiers.KAYLEE, NpcIdentifiers.TINA, NpcIdentifiers.TINA_2].includes(npcId)) {
      const names = new Map([[NpcIdentifiers.EMILY, "emily"], [NpcIdentifiers.KAYLEE, "kaylee"],
        [NpcIdentifiers.TINA, "tina"], [NpcIdentifiers.TINA_2, "tina"]]);
      const name = names.get(npcId);
      return `the-golden-nectar-talking-to-${name}${dwarfState(player) & DWARF_BEER_KNOWN ? "-again" : ""}`;
    }
    const ales = dwarfState(player) & 7;
    if (dwarfState(player) & 0x800) return "getting-the-recipe-talking-to-rohak-after-he-has-made-the-rock-cake";
    if (dwarfState(player) & 0x400) return "getting-the-recipe-talking-to-rohak-again";
    if (dwarfState(player) & 0x200) return "getting-the-recipe-talking-to-a-sober-rohak";
    if (ales >= 4) return "getting-the-recipe-talking-to-rohak-again-once-he-is-sufficiently-drunk";
    if (has(player, ItemIdentifiers.ASGOLDIAN_ALE)) {
      if (ales === 0) return "getting-the-recipe-talking-to-rohak-with-asgoldian-ale-in-inventory";
      if (ales === 1) return "getting-the-recipe-talking-to-rohak-with-a-second-asgoldian-ale-in-inventory";
      if (ales === 2) return "getting-the-recipe-talking-to-rohak-with-a-third-asgoldian-ale-in-inventory";
      if (ales === 3) return "getting-the-recipe-talking-to-rohak-with-a-fourth-asgoldian-ale-in-inventory";
    }
    return "below-white-wolf-mountain-talking-to-rohak-again";
  }

  /** Rohak's hot rock cake on his table, the player's own (capture: obj_add_specific, ownership self). */
  function placeDwarfCake(player, despawnDelay) {
    const { Item, Location } = api.core;
    api.core.ItemOnGroundManager.registerLocation(player, new Item(ItemIdentifiers.DWARVEN_ROCK_CAKE, 1),
      new Location(DWARF_CAKE_TABLE.x, DWARF_CAKE_TABLE.y, DWARF_CAKE_TABLE.z), player.getPrivateArea(),
      { goesGlobal: false, despawnDelay });
    player.getPacketSender().sendSound(1014, 1, 0); // 100_drop_rockcake
  }

  /**
   * Holds the player for `ticks` while a scene with Rohak plays: walks and clicks are dropped, as live ignored them
   * during the bake (RFD-MountainDwarf tick 1113; recording 1003172 ticks 815 and 820).
   */
  function holdForDwarf(player, ticks) {
    const held = {};
    DWARF_HELD.set(player, held);
    player.getCombat().holdFullStall(true);
    player.delayFor(ticks);
    api.core.TaskManager.submit(new api.core.CountdownTask(held, ticks, () => {
      if (DWARF_HELD.get(player) !== held) return;
      DWARF_HELD.delete(player);
      player.getCombat().releaseFullStall();
    }));
  }
  /** Esc has nothing to close while the player is held: it would drop the talk, and the cake with it. */
  function keepDwarfScene(event) {
    if (event?.player && DWARF_HELD.has(event.player)) event.handled = true;
  }

  /**
   * Rohak bakes: he is moved to his fire at once, cooks (seq dwarf_mountain_dad_cooking, sound 100_dwarf_cooking) 3 ticks
   * later, and turns to the table as the cake is done. He stays at the fire meanwhile, as at RFD-MountainDwarf 1555-1577
   * and 1003072 ticks 1229-1252 (at 1108 and in 1003172 he wanders off as he cooks). Players share him: the latest bake
   * holds him.
   */
  function startDwarfBaking(player, npc) {
    const { Animation, CacheDefinitions, CountdownTask, Location, TaskManager } = api.core;
    const tile = ({ x, y, z }) => new Location(x, y, z);
    holdForDwarf(player, DWARF_BAKE_TICKS);
    const bake = {};
    if (npc) {
      DWARF_BAKES.set(npc, bake);
      npc.setMobileInteraction(null);
      npc.getMovementQueue().reset().setBlockMovement(true);
      npc.teleportInView(tile(DWARF_OVEN));
      TaskManager.submit(new CountdownTask(bake, DWARF_BAKE_TICKS, () => {
        if (DWARF_BAKES.get(npc) !== bake) return;
        DWARF_BAKES.delete(npc);
        npc.getMovementQueue().setBlockMovement(false);
      }));
    }
    TaskManager.submit(new CountdownTask({}, 3, () => {
      const sequence = CacheDefinitions.getSeqId("dwarf_mountain_dad_cooking");
      if (npc && sequence != null && sequence >= 0) {
        npc.faceTile(tile(DWARF_FIRE));
        npc.performAnimation(new Animation(sequence));
      }
      if (player.isRegistered?.() !== false) player.getPacketSender().sendSound(1017, 1, 0);
    }));
    if (npc) TaskManager.submit(new CountdownTask({}, DWARF_BAKE_TICKS - 1, () => npc.faceTile(tile(DWARF_CAKE_TABLE))));
  }

  /**
   * The rest of Rohak's beers (RFD-MountainDwarf ticks 1009-1018; recordings 1003072 and 1003172 alike): the screen fades
   * out, "Several beers later...." shows 2 ticks later without a continue, drunk Rohak is there as the screen fades back
   * in at 6, and at 9 the box closes with "looks very drunk".
   */
  function startDwarfBeers(player) {
    const { CountdownTask, TaskManager } = api.core;
    const at = (ticks, run) => TaskManager.submit(new CountdownTask({}, ticks, () => {
      if (player.isRegistered?.() !== false) run();
    }));
    holdForDwarf(player, 9);
    Feast.fade(player, true);
    at(6, () => {
      seatDrunkDwarf(player);
      syncDwarfQuestVarbits(player);
      Feast.fade(player, false);
    });
    at(9, () => player.sendMessage("Rohak the dwarf looks very drunk."));
  }
  function seatDrunkDwarf(player) {
    player.setAttribute(DWARF_STATE_ATTRIBUTE, dwarfState(player) | DWARF_DRUNK_AT_TABLE);
  }
  /** Catches up on a talk closed, or a logout, between the fourth ale and his table. */
  function resumeDwarf(player) {
    const state = dwarfState(player);
    if ((state & 7) >= 4 && dwarfQuestStage(player) < 30 && !DWARF_HELD.has(player)) seatDrunkDwarf(player);
  }
  /**
   * Worn items can't be taken off in his scenes: clicks at ticks 1017 (beers) and 1123 (bake) did nothing. Ours: every
   * other tab's clicks do nothing either (an item dropped, a spell, a quest list row), as many close the talk and lose the
   * cake. Examine and DWARF_OPEN_INTERFACES answer.
   */
  function holdDwarfClicks(event) {
    if (!event?.player || !DWARF_HELD.has(event.player) || event.packet?.type !== "widget_action") return;
    dwarfOpenGroups ??= new Set(DWARF_OPEN_INTERFACES.map((name) => api.core.CacheDefinitions.getInterfaceId(name)));
    const { groupId, widgetId, buttonNum } = event.packet;
    if (buttonNum === EXAMINE_OP) return;
    if (!dwarfOpenGroups.has(groupId) || DWARF_HELD_BUTTONS.some((name) => api.core.CacheDefinitions.getComponentId(name) === widgetId)) event.handled = true;
  }
  /** Ours: no teleport starts in his scenes, wherever it was clicked (the Grouping tab's, say). */
  function keepAtDwarfTable(event) {
    if (event?.player && DWARF_HELD.has(event.player)) event.allow = false;
  }

  function dwarfIngredients() {
    return [ItemIdentifiers.BOWL_OF_WATER, ItemIdentifiers.EGG, ItemIdentifiers.POT_OF_FLOUR, ItemIdentifiers.BUCKET_OF_MILK];
  }

  /** The Rising Sun's three ales at 3 coins, sold in the talk itself (capture ticks 524-525). */
  const DWARF_BAR_SALES = {
    sDOJm1: [ItemIdentifiers.ASGARNIAN_ALE, "You buy an Asgarnian Ale."],
    // rsprox 240/911352 ticks 907 and 917 (Emily, normal world): the Rising Sun's other two sale messages.
    HdmZhe: [ItemIdentifiers.WIZARDS_MIND_BOMB, "You buy a Wizard's Mind Bomb."],
    "6PAoLg": [ItemIdentifiers.DWARVEN_STOUT, "You buy a Dwarven Stout."],
  };

  /**
   * The Mountain Dwarf transcript's message and action steps, as RFD-MountainDwarf shows them: hand-overs are item
   * boxes, the cake is baked over 21 ticks and put on Rohak's table. True when the step was the dwarf's.
   */
  function handleDwarfStep(event) {
    const { player, stepId } = event;
    const coinBox = { items: [ItemIdentifiers.COINS] };
    const aleBox = { items: [ItemIdentifiers.ASGOLDIAN_ALE] };
    const sale = DWARF_BAR_SALES[stepId];
    if (sale) {
      event.handled = true;
      if (!has(player, ItemIdentifiers.COINS, 3)) return true;
      if (!hasSpace(player) && player.getInventory().getAmount(ItemIdentifiers.COINS) !== 3) {
        player.sendMessage("You don't have enough inventory space.");
        return true;
      }
      player.getInventory().deleteNumber(ItemIdentifiers.COINS, 3);
      player.getInventory().adds(sale[0], 1);
      player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, sale[1]);
      return true;
    }
    switch (stepId) {
      case "QrDkgJ": case "nEtD3S": case CHOCOLATE_PAID: case PIZZA_PAID: {
        const cost = { [CHOCOLATE_PAID]: 50, [PIZZA_PAID]: 100, QrDkgJ: 200, nEtD3S: 150 }[stepId];
        player.getInventory().deleteNumber(ItemIdentifiers.COINS, cost);
        if (stepId === CHOCOLATE_PAID) player.getInventory().deleteNumber(ItemIdentifiers.CHOCOLATE_BAR, 1);
        if (stepId === PIZZA_PAID) player.getInventory().deleteNumber(ItemIdentifiers.PLAIN_PIZZA, 1);
        // "You hand over 200 gold." is a coins box (tick 462).
        if (stepId === "QrDkgJ" || stepId === "nEtD3S") event.box = coinBox;
        return true;
      }
      case "dqFo5Y":
        // The first ale (tick 976): an ale box, and hundred_dwarf_drunk 1 as it opens.
        if ((dwarfState(player) & 7) === 0 && has(player, ItemIdentifiers.ASGOLDIAN_ALE)) {
          player.getInventory().deleteNumber(ItemIdentifiers.ASGOLDIAN_ALE, 1);
          player.setAttribute(DWARF_STATE_ATTRIBUTE, (dwarfState(player) & ~7) | 1);
          syncDwarfQuestVarbits(player);
          startDwarfSobering(player);
        }
        event.box = aleBox;
        return true;
      case "OH0YOi":
        event.box = aleBox;
        return true;
      case "mP-U6j":
        event.box = { statement: true, delayTicks: 2, holdTicks: 7, advance: true };
        startDwarfBeers(player);
        return true;
      case "f9I7o9":
        player.getInventory().deleteNumber(ItemIdentifiers.COINS, 100);
        // Paid with the coins: a talk closed on this box is not charged again. The stage follows on the next line.
        player.setAttribute(DWARF_STATE_ATTRIBUTE, dwarfState(player) | 0x400);
        event.box = coinBox;
        return true;
      case "v6k1zE": case "ALTCu0":
        // An egg box (1106); once continued the chat closes while Rohak bakes (1108-1129).
        event.box = { items: [ItemIdentifiers.EGG], pauseTicks: DWARF_BAKE_TICKS };
        event.after = () => startDwarfBaking(player, event.npc);
        return true;
      case "wpCexm":
        // Tick 1129: the ingredients go, the hot cake is on the table, a game message and the same words in a box.
        for (const id of dwarfIngredients()) player.getInventory().deleteNumber(id, 1);
        placeDwarfCake(player, DWARF_CAKE_DESPAWN);
        player.sendMessage("Rohak places the cake on the table.");
        player.setAttribute(DWARF_STATE_ATTRIBUTE, dwarfState(player) | 0x800);
        setDwarfStage(player, 50);
        event.box = { statement: true };
        return true;
      default:
        return false;
    }
  }

  /**
   * The second to fourth ales: drunk as Rohak's "Don't mind if I do!" shows (ticks 994, 1004, 1008); the second and
   * third are remarked on once it is continued (995, 1005).
   */
  function handleDwarfAleLine(event) {
    const { player, npcId, text, playing } = event;
    if (!DWARF_NPCS.has(npcId) || playing?.page !== DWARF_PAGE || text !== "Don't mind if I do!"
      || stage(player) < STAGE_OPENING_COMPLETE || hasFlag(player, 1)) return;
    const count = dwarfState(player) & 7;
    if (count < 1 || count >= 4) return;
    let drank = false;
    event.before = () => {
      if ((dwarfState(player) & 7) !== count || !has(player, ItemIdentifiers.ASGOLDIAN_ALE)) return;
      drank = true;
      player.getInventory().deleteNumber(ItemIdentifiers.ASGOLDIAN_ALE, 1);
      player.setAttribute(DWARF_STATE_ATTRIBUTE, (dwarfState(player) & ~7) | (count + 1));
      syncDwarfQuestVarbits(player);
    };
    const said = { 1: "Rohak the dwarf looks a bit drunk.", 2: "Rohak the dwarf looks a little more drunk." }[count];
    if (said) event.after = () => { if (drank) player.sendMessage(said); };
  }

  /**
   * Taking Rohak's hot cake (Wiki: Dwarven rock cake). On the pickup tick the player reaches down (human_pickupfloor,
   * sound 1014). The cake is taken a tick later (rsprox 3250 ticks 6483-6484, 7266-7267, 7285-7286; RFD-MountainDwarf
   * 1152-1153). Ice gloves or Smiths gloves (i) cool it, and other gloves take it hot with a sizzle. Bare hands juggle it
   * for 11 ticks, held where they stand (a walk click at 7277 is ignored). Then they are burnt for 2 above 3 Hitpoints
   * and drop it on that tile (7278).
   */
  function takeDwarfCake(event) {
    const { player, groundItem } = event;
    // The table or wherever a juggled cake was dropped (rsprox 3250 tick 7285 takes it from the floor).
    // Wiki (Dwarven rock cake): Telekinetic Grab brings a hot one as gloves do.
    if (event.groundItemId !== ItemIdentifiers.DWARVEN_ROCK_CAKE || event.source === "telegrab") return;
    const hands = equipmentId(player, api.core.Equipment.HANDS_SLOT);
    const gloved = hands != null && hands >= 0;
    if (gloved && !hasSpace(player)) return;
    event.handled = true;
    if (DWARF_CAKES_TAKEN.has(groundItem)) return;
    DWARF_CAKES_TAKEN.add(groundItem);
    const sender = player.getPacketSender();
    const reach = api.core.CacheDefinitions.getSeqId("human_pickupfloor");
    player.performAnimation(new api.core.Animation(reach != null && reach >= 0 ? reach : 827));
    sender.sendSound(1014, 1, 0); // 100_drop_rockcake
    const juggleTile = player.getLocation();
    const dropAt = new api.core.Location(juggleTile.getX(), juggleTile.getY(), juggleTile.getZ());
    if (!gloved) {
      // Held for the reach and the juggle: clicks are dropped and the player stays on the tile the cake falls to.
      player.getCombat().holdFullStall(true);
      player.delayFor(1 + DWARF_JUGGLE_TICKS);
    }
    api.core.TaskManager.submit(new api.core.CountdownTask(player, 1, () => {
      if (player.isRegistered?.() === false || groundItem.isPendingRemoval?.()) {
        if (!gloved) player.getCombat().releaseFullStall();
        return;
      }
      // Gloves and space are asked again: the rest of the pickup tick may have filled the pack or taken the gloves off.
      // Then the cake stays where it is and can be taken again.
      const handsNow = equipmentId(player, api.core.Equipment.HANDS_SLOT);
      if (gloved && (handsNow == null || handsNow < 0 || !hasSpace(player))) {
        DWARF_CAKES_TAKEN.delete(groundItem);
        return;
      }
      api.core.ItemOnGroundManager.deregister(groundItem);
      if (gloved) {
        const cools = handsNow === ItemIdentifiers.ICE_GLOVES || handsNow === ItemIdentifiers.SMITHS_GLOVES_I_;
        player.getInventory().adds(cools ? ItemIdentifiers.DWARVEN_ROCK_CAKE_2 : ItemIdentifiers.DWARVEN_ROCK_CAKE, 1);
        player.sendMessage(cools ? "Your ice gloves cool the hot rock cake as you pick it up."
          : "Your gloves sizzle with the heat from the hot rock cake.");
        sender.sendSound(1019, 1, 0); // 100_sizzle_gloves
        return;
      }
      const juggle = api.core.CacheDefinitions.getSeqId("hot_cake_juggle");
      player.performAnimation(new api.core.Animation(juggle != null && juggle >= 0 ? juggle : 3399));
      sender.sendSound(1016, 1, 0);
      api.core.TaskManager.submit(new api.core.CountdownTask(player, DWARF_JUGGLE_TICKS, () => {
        player.getCombat().releaseFullStall();
        if (player.isRegistered?.() === false) return;
        if ((player.getHitpointsAfterPendingDamage?.() ?? player.getHitpoints?.() ?? 0) > 3) {
          player.getCombat().getHitQueue().addPendingDamage([new api.core.HitDamage(2, api.core.HitMask.RED)]);
        }
        player.sendMessage("Ow! Ow! That's hot!<br>You burn your hands on the hot rock cake then drop it.");
        player.getPacketSender().sendSound(521, 1, 20); // human_hit
        api.core.ItemOnGroundManager.registerLocation(player, new api.core.Item(ItemIdentifiers.DWARVEN_ROCK_CAKE, 1),
          dropAt, player.getPrivateArea(), { goesGlobal: false, despawnDelay: DWARF_CAKE_DESPAWN });
      }));
    }));
  }

  /**
   * Another rock cake from Rohak once the dwarf is freed (Transcript:Rohak; RFD-MountainDwarf ticks 1551-1582): the
   * 100 coins go with the choice, he bakes for 21 ticks with the chat closed, then the cake is on his table with a
   * cake-and-coins box.
   */
  function handleRohakCakeStep(event) {
    const { player, stepId } = event;
    if (stepId === "XpQQHh") {
      event.handled = true;
      player.getInventory().deleteNumber(ItemIdentifiers.COINS, 100);
      return true;
    }
    if (stepId === "90AKbB") {
      event.handled = true;
      startDwarfBaking(player, event.npc);
      event.wait = (resume) => api.core.TaskManager.submit(new api.core.CountdownTask(player, DWARF_BAKE_TICKS, () => {
        if (player.isRegistered?.() === false) return;
        placeDwarfCake(player, DWARF_BOUGHT_CAKE_DESPAWN);
        resume();
      }));
      return true;
    }
    if (stepId === "WKEEcw") {
      event.box = { items: [ItemIdentifiers.DWARVEN_ROCK_CAKE, 1001] }; // coins_100
      return true;
    }
    return false;
  }

  /** Rohak's own talk after the rescue (Transcript:Rohak "After the Recipe for Disaster subquest"). */
  function handleRohakAfterRescue(event) {
    const { player, npcId } = event;
    if (!ROHAK_IDS.has(npcId) || !(hasFlag(player, 1) || quest.isComplete(player))) return false;
    if (event.definition?.getActions?.()?.[event.clickType - 1] !== "Talk-to") return false;
    event.handled = true;
    require("../QuestRuntime").startTranscript(api, player, npcId, "Rohak", "after-the-recipe-for-disaster-subquest",
      undefined, event.npc ?? null);
    return true;
  }

  /** Emily's messages as she is paid: "You hand over the chocolate and money.", "You hand over the pizza and money." */
  const CHOCOLATE_PAID = "47j4vt", PIZZA_PAID = "jgX9Nd";
  function fillDwarfBartenderJump(steps, npcId, variant, speaker) {
    const sourceVariant = variant.endsWith("-again")
      ? "the-golden-nectar-talking-to-emily-again" : "the-golden-nectar-talking-to-emily";
    const source = loadTranscripts(api)?.[DWARF_PAGE]?.variants?.[sourceVariant];
    const sourceOption = source?.find((step) => step.type === "choice")?.options
      ?.find((option) => option.text === "What can you tell me about dwarves and ale?");
    if (!sourceOption?.steps) return steps;
    const secretTalk = sourceOption.steps;
    const replaceSpeaker = (value) => {
      if (Array.isArray(value)) return value.map(replaceSpeaker);
      if (!value || typeof value !== "object") return value;
      return Object.fromEntries(Object.entries(value).map(([key, nested]) => [
        key,
        key === "speaker" && nested === "Emily" ? speaker : replaceSpeaker(nested),
      ]));
    };
    // Emily's Wiki variant leaves "What ales are you serving?" empty: her sisters' ale menu, in her name.
    const alesOption = loadTranscripts(api)?.[DWARF_PAGE]?.variants?.["the-golden-nectar-talking-to-kaylee"]
      ?.find((step) => step.type === "choice")?.options?.find((option) => option.text === "What ales are you serving?");
    const asSpeaker = (value) => {
      if (Array.isArray(value)) return value.map(asSpeaker);
      if (!value || typeof value !== "object") return value;
      return Object.fromEntries(Object.entries(value).map(([key, nested]) => [
        key, key === "speaker" && nested === "Kaylee" ? speaker : asSpeaker(nested)]));
    };
    const fill = (list) => (list ?? []).map((step) => {
      if (!step || typeof step !== "object") return step;
      if (step.type === "choice") {
        const options = (step.options ?? []).map((option) =>
          option.text === "What can you tell me about dwarves and ale?"
            && (option.steps ?? []).some((entry) => entry?.type === "jump")
            ? { ...option, steps: replaceSpeaker(secretTalk) }
            : option.text === "What ales are you serving?" && !(option.steps ?? []).length && alesOption?.steps
              ? { ...option, steps: fill(asSpeaker(alesOption.steps)) }
              : { ...option, steps: fill(option.steps) });
        // Live's ale menu ends with the dwarves question too (RFD-MountainDwarf tick 488); the Wiki's lists four.
        if (options.some((option) => option.text === "One Asgarnian Ale, please.")
          && !options.some((option) => option.text === "What can you tell me about dwarves and ale?")) {
          options.push({ text: "What can you tell me about dwarves and ale?", steps: replaceSpeaker(secretTalk) });
        }
        return { ...step, options };
      }
      return { ...step, ...(Array.isArray(step.steps) ? { steps: fill(step.steps) } : {}) };
    });
    return fill(steps);
  }

  const DWARF_REMAKE_VARIANT = "getting-the-recipe-talking-to-rohak-after-he-has-made-the-rock-cake";
  /**
   * A lost cake baked again: the Wiki's remake ends on "same as above" (GHjqha), a jump into the first bake in
   * another variant, which the dialogue runner cannot follow. Play that bake's end (the cake on the table, wpCexm,
   * and Rohak's line) there instead.
   */
  function fillDwarfRemakeJump(steps) {
    const first = loadTranscripts(api)?.[DWARF_PAGE]?.variants?.["getting-the-recipe-talking-to-rohak-again"];
    const find = (list) => {
      for (const step of list ?? []) {
        if (!step || typeof step !== "object") continue;
        const at = Array.isArray(step.steps) ? step.steps.findIndex((entry) => entry?.id === "wpCexm") : -1;
        if (at >= 0) return step.steps.slice(at);
        const nested = find(step.steps) ?? (step.options ?? []).map((option) => find(option.steps)).find(Boolean);
        if (nested) return nested;
      }
      return null;
    };
    const end = find(first);
    if (!end) return steps;
    const fill = (list) => (list ?? []).flatMap((step) => {
      if (!step || typeof step !== "object") return [step];
      if (step.type === "jump" && step.id === "GHjqha") return end;
      return [{ ...step,
        ...(Array.isArray(step.steps) ? { steps: fill(step.steps) } : {}),
        ...(Array.isArray(step.options) ? { options: step.options.map((option) => ({ ...option, steps: fill(option.steps) })) } : {}) }];
    });
    return fill(steps);
  }

  /**
   * The barmaid's answer to "What can you tell me about dwarves and ale?", from her Golden Nectar talk's "again"
   * variant.
   */
  function startDwarvesTalk(player, npcId) {
    const { startTranscript } = require("../QuestRuntime");
    const first = dwarfNpcVariant(player, npcId);
    const variant = first.endsWith("-again") ? first : `${first}-again`;
    const speaker = api.core.NpcDefinition.forId(npcId)?.getName?.();
    return startTranscript(api, player, npcId, DWARF_PAGE, variant, (steps) => {
      const filled = fillDwarfBartenderJump(steps, npcId, variant, speaker);
      const menu = filled?.find((step) => step?.type === "choice");
      return menu?.options?.find((option) => option.text === "What can you tell me about dwarves and ale?")?.steps ?? null;
    });
  }

  /**
   * Whether the barmaid's Talk-to is the Golden Nectar talk: Alfred Grimhand's Barcrawl then adds its option to that
   * menu, as the Wiki's Barcrawl transcript shows the two together. Once the Mountain Dwarf is freed the barmaids
   * still offer "What can you tell me about dwarves and ale?" (rsprox 3241, 1636); `again` plays the talk's "again"
   * variant for the Barcrawl's menu.
   */
  function answerDwarfTalk(query) {
    if (!DWARF_NPCS.has(query.npcId) || stage(query.player) < STAGE_OPENING_COMPLETE) return;
    if (!hasFlag(query.player, 1)) query.applies = true;
    else query.again = () => startDwarvesTalk(query.player, query.npcId);
  }

  function handleDwarfNpc(event) {
    const { player, npcId } = event;
    if (!DWARF_NPCS.has(npcId) || stage(player) < STAGE_OPENING_COMPLETE || hasFlag(player, 1)) return false;
    const option = event.definition?.getActions?.()?.[event.clickType - 1];
    if (option !== "Talk-to") return false;
    event.handled = true;
    const { startTranscript } = require("../QuestRuntime");
    if (ROHAK_IDS.has(npcId)) resumeDwarf(player);
    const variant = dwarfNpcVariant(player, npcId);
    const speaker = event.definition?.getName?.() ?? api.core.NpcDefinition.forId(npcId)?.getName?.();
    const select = [NpcIdentifiers.EMILY, NpcIdentifiers.KAYLEE, NpcIdentifiers.KAYLEE_2,
      NpcIdentifiers.TINA, NpcIdentifiers.TINA_2].includes(npcId)
      ? (steps) => fillDwarfBartenderJump(steps, npcId, variant, speaker)
      : variant === DWARF_REMAKE_VARIANT ? fillDwarfRemakeJump : undefined;
    // The ales are handed over on their own lines (handleAction's dqFo5Y, handleDwarfAleLine), as live
    // counts them (capture ticks 976, 994, 1004, 1008), not when the talk starts.
    startTranscript(api, player, npcId, DWARF_PAGE, variant, select, event.npc ?? null);
    syncDwarfQuestVarbits(player);
    return true;
  }

  function handleDwarfItems(event) {
    const { player } = event;
    if (stage(player) < STAGE_OPENING_COMPLETE || hasFlag(player, 1)) return;
    if (isItemPair(event, ItemIdentifiers.COINS, ItemIdentifiers.ASGARNIAN_ALE)) {
      event.handled = true;
      // The ale turns golden in its own slot, one coin goes (capture ticks 530-537).
      const aleSlot = event.usedItemId === ItemIdentifiers.ASGARNIAN_ALE ? event.usedItemSlot : event.usedWithItemSlot;
      const inventory = player.getInventory();
      inventory.deleteNumber(ItemIdentifiers.COINS, 1);
      if (inventory.get?.(aleSlot)?.getId?.() === ItemIdentifiers.ASGARNIAN_ALE) {
        inventory.setItem(aleSlot, new api.core.Item(ItemIdentifiers.ASGOLDIAN_ALE, 1)).refreshItems();
      } else {
        inventory.deleteNumber(ItemIdentifiers.ASGARNIAN_ALE, 1);
        inventory.adds(ItemIdentifiers.ASGOLDIAN_ALE, 1);
      }
      player.getPacketSender().sendSound(1015, 1, 0); // 100_drop_coin
      // The recordings send "a coin" (rsprox 243/923291, 923752, 930088); the Wiki's Trivia has "the coin".
      player.sendMessage("You drop a coin into the ale and watch it dissolve.");
      return;
    }
  }

  /** Asgoldian ale's Drink (capture tick 632; Wiki: Asgoldian ale). */
  function refuseAsgoldianAle({ player }) {
    player.sendMessage("I don't think I'd like gold in beer thanks. Leave it for the dwarves.");
  }

  function routeOgreBoat(event) {
    if (!OGRE_BOAT_IDS.has(event.npcId) || stage(event.player) < STAGE_OPENING_COMPLETE
      || skrachQuestStage(event.player) < 100) return;
    if (event.definition?.getActions?.()?.[event.clickType - 1] === "Board") event.range = 5;
  }

  const SPIT_ROASTS = () => [ObjectIdentifiers.OGRE_SPIT_ROAST, ObjectIdentifiers.OGRE_SPIT_ROAST_2,
    ObjectIdentifiers.OGRE_SPIT_ROAST_3, ObjectIdentifiers.OGRE_SPIT_ROAST_4,
    ObjectIdentifiers.OGRE_SPIT_ROAST_5, ObjectIdentifiers.OGRE_SPIT_ROAST_6,
    ObjectIdentifiers.OGRE_SPIT_ROAST_7, ObjectIdentifiers.OGRE_SPIT_ROAST_8,
    ObjectIdentifiers.OGRE_SPIT_ROAST_9, api.core.CacheDefinitions.getLocId(CHOMPY_SPIT_ROAST_MULTILOC)];
  function isSpitRoast(objectId) { return SPIT_ROASTS().includes(objectId); }

  /** A skewered chompy on an ogre spit-roast cooks at once, the spit coming back. */
  function handleSkewerOnSpitRoast(event) {
    const { player, objectId, itemId } = event;
    if (itemId !== ItemIdentifiers.SKEWERED_CHOMPY || !isSpitRoast(objectId) || !skrachActive(player)) return;
    event.handled = true;
    player.getInventory().deleteNumber(ItemIdentifiers.SKEWERED_CHOMPY, 1);
    player.getInventory().adds(Math.random() < Math.max(0, (41 - level(player, Skill.COOKING)) * 0.02)
      ? ItemIdentifiers.BURNT_CHOMPY : ItemIdentifiers.COOKED_CHOMPY, 1);
    player.getInventory().forceAdd(player, new api.core.Item(ItemIdentifiers.IRON_SPIT, 1));
  }

  function skrachActive(player) {
    return stage(player) >= STAGE_OPENING_COMPLETE && !hasFlag(player, 32);
  }

  /**
   * The brulee, as RFD-SirAmikVarze makes it (ticks 1599, 1820, 2107, 2116, 2903, 2907): both ingredients go, the
   * cornflour step gives the bucket back, then the result; each step has its message and sound and raises
   * chickenquest_things_done (1911). Only the cinnamon's line is a game message, the rest are filtered. Each mix plays
   * human_herbing_vial and the dramen grind human_herbing_grind with its result (recording 1003233, the same run).
   */
  function handleAmikItems(event) {
    const { player } = event;
    if (stage(player) < STAGE_OPENING_COMPLETE || hasFlag(player, 64)) return;
    const recipes = [
      [ItemIdentifiers.BUCKET_OF_MILK, ItemIdentifiers.POT_OF_CREAM, [ItemIdentifiers.MILKY_MIXTURE], 1, 2611,
        "You mix the pot of cream and the milk together."],
      [ItemIdentifiers.POT_OF_CORNFLOUR, ItemIdentifiers.MILKY_MIXTURE, [ItemIdentifiers.BUCKET, ItemIdentifiers.CORNFLOUR_MIXTURE], 2, 2608,
        "You mix the cornflour into the milk and cream mixture."],
      [ItemIdentifiers.VANILLA_POD, ItemIdentifiers.CORNFLOUR_MIXTURE, [ItemIdentifiers.BRULEE], 3, 2608,
        "You add the vanilla pod to the brulee mixture."],
      [ItemIdentifiers.EVIL_CHICKENS_EGG, ItemIdentifiers.BRULEE, [ItemIdentifiers.BRULEE_2], 4, 2612,
        "You mix in the Evil Chicken's egg."],
      [ItemIdentifiers.CINNAMON, ItemIdentifiers.BRULEE_2, [ItemIdentifiers.BRULEE_3], 5, 2608,
        "You sprinkle cinnamon on top of the brulee mixture. Now it just needs flambeing.", true],
    ];
    for (const [first, second, results, done, sound, message, game] of recipes) {
      if (!isItemPair(event, first, second)) continue;
      event.handled = true;
      takeIngredient(event, first);
      takeIngredient(event, second);
      for (const result of results) player.getInventory().adds(result, 1);
      setAmikThingsDone(player, done);
      if (game) player.sendMessage(message);
      else player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, message);
      player.getPacketSender().sendSoundEffect(sound, 1, 0, 255);
      player.performAnimation(new api.core.Animation(HERBING_VIAL_ANIMATION));
      return;
    }
    if (isItemPair(event, ItemIdentifiers.DRAMEN_BRANCH, ItemIdentifiers.PESTLE_AND_MORTAR)) {
      event.handled = true;
      takeIngredient(event, ItemIdentifiers.DRAMEN_BRANCH);
      player.getInventory().adds(ItemIdentifiers.CINNAMON, 1);
      player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, "You grind the branch into powder.");
      player.getPacketSender().sendSoundEffect(2608, 1, 0, 255);
      player.performAnimation(new api.core.Animation(HERBING_GRIND_ANIMATION));
    }
  }

  function handleAmikObjects(event) {
    const { player, objectId } = event;
    if (stage(player) < STAGE_OPENING_COMPLETE || hasFlag(player, 64)) return;
    const { ObjectIdentifiers } = api.core;
    const option = event.definition?.getActions?.()?.[event.clickType - 1];
    if (objectId === ObjectIdentifiers.VANILLA_PLANT) {
      if (option !== "Pick" && option !== "Search") return;
      event.handled = true;
      if (!hasSpace(player)) return player.sendMessage("You need an empty inventory slot to pick the vanilla pod.");
      player.getInventory().adds(ItemIdentifiers.VANILLA_POD, 1);
    }
  }

  function handleEvilChickenShrine(event) {
    const { player, objectId, itemId } = event;
    if (objectId !== api.core.ObjectIdentifiers.CHICKEN_SHRINE || itemId !== ItemIdentifiers.RAW_CHICKEN
      || stage(player) < STAGE_OPENING_COMPLETE) return;
    // Wiki (Evil Chicken's Lair): the lair is open during and after Freeing Sir Amik Varze. Once he is
    // freed the Evil Chicken's egg is no longer needed, so the shrine only lets the player in.
    if (hasFlag(player, 64)) {
      event.handled = true;
      enterEvilChickenLair(player);
      return;
    }
    if (Number(player.getAttribute(AMIK_STATE_ATTRIBUTE)) !== 1) return;
    event.handled = true;
    let npc = EVIL_CHICKEN_BY_PLAYER.get(player);
    if (npc?.isRegistered?.() === false) {
      EVIL_CHICKEN_BY_PLAYER.delete(player);
      npc = null;
    }
    npc ??= api.spawnNpc({ id: NpcIdentifiers.EVIL_CHICKEN, ...EVIL_CHICKEN_LAIR_BOSS,
      wanderRadius: 0, owner: player, ownerOnly: true });
    if (!npc || typeof npc !== "object") {
      player.sendMessage("The shrine's magic falters. Your raw chicken is unharmed; try again shortly.");
      return;
    }
    // RFD-SirAmikVarze tick 1121: chickenquest_wom_warning is 2 from the first offering.
    player.setAttribute(AMIK_WOM_BRIEFED_ATTRIBUTE, 2);
    syncAmikQuestVarbits(player);
    EVIL_CHICKEN_BY_PLAYER.set(player, npc);
    enterEvilChickenLair(player);
  }

  /**
   * The offering itself (rsprox 232/00424, normal world, ticks 213-214 and 607-608): on the use tick the player,
   * already turned to the shrine, plays human_fairy_vanish with synth 1010 and the raw chicken leaves the pack; the
   * next tick moves them into the lair. They are held for that tick.
   */
  function enterEvilChickenLair(player) {
    player.getInventory().deleteNumber(ItemIdentifiers.RAW_CHICKEN, 1);
    const vanish = api.core.CacheDefinitions.getSeqId("human_fairy_vanish");
    player.performAnimation(new api.core.Animation(vanish != null && vanish >= 0 ? vanish : 3265));
    player.getPacketSender().sendSoundEffect(1010, 1, 0, 255);
    player.delayFor?.(1);
    api.core.TaskManager.submit(new api.core.CountdownTask(player, 1, () => {
      if (player.isRegistered?.() === false || died(player)) return;
      moveTo(player, EVIL_CHICKEN_LAIR_ENTRY.x, EVIL_CHICKEN_LAIR_ENTRY.y, EVIL_CHICKEN_LAIR_ENTRY.z);
    }));
  }

  function handleDragonToken(event) {
    const { player, option } = event;
    if (option !== "Rub" || event.itemId !== ItemIdentifiers.DRAGON_TOKEN
      || stage(player) < STAGE_OPENING_COMPLETE || hasFlag(player, 64)) return;
    event.handled = true;
    const location = player.getLocation();
    const lumbridge = location.getX() >= 3200 && location.getX() <= 3260
      && location.getY() >= 3170 && location.getY() <= 3260;
    const zanaris = location.getX() >= 2350 && location.getX() <= 2470
      && location.getY() >= 4300 && location.getY() <= 4500;
    if (!lumbridge && !zanaris) {
      require("../QuestRuntime").startTranscript(api, player, NpcIdentifiers.SIR_AMIK_VARZE_3,
        "Recipe for Disaster/Freeing Sir Amik Varze",
        "finding-the-lair-rubbing-dragon-token-while-not-in-zanaris-or-lumbridge");
      return;
    }
    KKlik.summon(player);
  }

  function handleAmikCombatDrop(event) {
    const player = event?.killer?.isPlayer?.() ? event.killer : null;
    if (!player || stage(player) < STAGE_OPENING_COMPLETE || hasFlag(player, 64)) return;
    if (EVIL_CHICKEN_BY_PLAYER.get(player) === event.npc && EVIL_CHICKEN_IDS.has(event.npcId)) {
      EVIL_CHICKEN_BY_PLAYER.delete(player);
    }
  }

  /**
   * The egg and the token are rows of the Evil Chicken's and the shared `black_dragon` tables, so they land with the rest
   * of the loot and its "Untradeable drop" line (RFD-SirAmikVarze ticks 1349, 1493). Taverley's dragons use the lair's
   * ids, so the token is answered here: only in the Evil Chicken's Lair, during the subquest, to a player who owns none.
   * The egg likewise only drops during the subquest.
   */
  function handleAmikQuestItemDrop(event) {
    if (event?.itemId !== ItemIdentifiers.DRAGON_TOKEN && event?.itemId !== ItemIdentifiers.EVIL_CHICKENS_EGG) return;
    const player = event.player;
    const active = typeof player?.getAttribute === "function" && typeof player.getLocation === "function"
      && stage(player) >= STAGE_OPENING_COMPLETE && !hasFlag(player, 64)
      && Number(player.getAttribute(AMIK_STATE_ATTRIBUTE)) === 1;
    if (event.itemId === ItemIdentifiers.EVIL_CHICKENS_EGG) {
      event.allowed = active;
      return;
    }
    event.allowed = active && inZone(player, EVIL_CHICKEN_LAIR_ZONE) && !owns(player, ItemIdentifiers.DRAGON_TOKEN);
  }

  /** chickenquest_chicken_dead (1913) and chickenquest_dragon_drop (1912) are set as the egg and token are picked up (ticks 1354, 1499). */
  function handleAmikPickup(event) {
    const { player, groundItemId } = event;
    if (!player || event.handled || stage(player) < STAGE_OPENING_COMPLETE || hasFlag(player, 64)) return;
    const attribute = groundItemId === ItemIdentifiers.EVIL_CHICKENS_EGG ? AMIK_CHICKEN_DEAD_ATTRIBUTE
      : groundItemId === ItemIdentifiers.DRAGON_TOKEN ? AMIK_DRAGON_DROP_ATTRIBUTE : null;
    if (!attribute || player.getAttribute(attribute) || !hasSpace(player)) return;
    player.setAttribute(attribute, true);
    syncAmikQuestVarbits(player);
  }

  function equippedMonkey(player, choices) {
    return choices.includes(equipmentId(player, api.core.Equipment.WEAPON_SLOT));
  }

  function amikQuestStage(player) {
    if (quest.isComplete(player) || hasFlag(player, 64)) return 20;
    return Number(player.getAttribute(AMIK_STAGE_ATTRIBUTE)) || 0;
  }
  function syncAmikQuestVarbits(player) {
    player.getPacketSender().sendVarbit(1910, amikQuestStage(player));
    player.getPacketSender().sendVarbit(1912, player.getAttribute(AMIK_DRAGON_DROP_ATTRIBUTE) ? 1 : 0);
    player.getPacketSender().sendVarbit(1913, player.getAttribute(AMIK_CHICKEN_DEAD_ATTRIBUTE) ? 1 : 0);
    // chickenquest_things_done (1911) is 0 again from the hand-in (RFD-SirAmikVarze tick 3145).
    const freed = quest.isComplete(player) || hasFlag(player, 64);
    player.getPacketSender().sendVarbit(1911, freed ? 0 : Number(player.getAttribute(AMIK_THINGS_DONE_ATTRIBUTE)) || 0);
    player.getPacketSender().sendVarbit(1919, Number(player.getAttribute(AMIK_WOM_BRIEFED_ATTRIBUTE)) || 0);
  }
  /**
   * Saves from before 1911 and 1919 were kept: 1911 is the furthest brulee carried or banked, 1919 is 2 once the Evil
   * Chicken is dead (the shrine came first), and any of that progress means the Cook's recap (10) was heard, as live
   * orders it. Values only go up, so a save already past these is unchanged.
   */
  function migrateAmikSave(player) {
    if (stage(player) < STAGE_OPENING_COMPLETE || hasFlag(player, 64)
      || Number(player.getAttribute(AMIK_STATE_ATTRIBUTE)) !== 1 || !player.getInventory?.()) return;
    const brulees = [[ItemIdentifiers.BRULEE_SUPREME, 6], [ItemIdentifiers.BRULEE_3, 5], [ItemIdentifiers.BRULEE_2, 4],
      [ItemIdentifiers.BRULEE, 3], [ItemIdentifiers.CORNFLOUR_MIXTURE, 2], [ItemIdentifiers.MILKY_MIXTURE, 1]];
    const made = brulees.find(([id]) => owns(player, id))?.[1] ?? 0;
    if (made > (Number(player.getAttribute(AMIK_THINGS_DONE_ATTRIBUTE)) || 0)) player.setAttribute(AMIK_THINGS_DONE_ATTRIBUTE, made);
    const chickenDead = !!player.getAttribute(AMIK_CHICKEN_DEAD_ATTRIBUTE);
    if (chickenDead && (Number(player.getAttribute(AMIK_WOM_BRIEFED_ATTRIBUTE)) || 0) < 2) player.setAttribute(AMIK_WOM_BRIEFED_ATTRIBUTE, 2);
    if (made > 0 || chickenDead || player.getAttribute(AMIK_DRAGON_DROP_ATTRIBUTE)
      || (Number(player.getAttribute(AMIK_WOM_BRIEFED_ATTRIBUTE)) || 0) > 0) {
      player.setAttribute(AMIK_STAGE_ATTRIBUTE, Math.max(10, Number(player.getAttribute(AMIK_STAGE_ATTRIBUTE)) || 0));
    }
  }
  function setAmikThingsDone(player, value) {
    if ((Number(player.getAttribute(AMIK_THINGS_DONE_ATTRIBUTE)) || 0) >= value) return;
    player.setAttribute(AMIK_THINGS_DONE_ATTRIBUTE, value);
    syncAmikQuestVarbits(player);
  }
  function setAmikStage(player, value) {
    const next = Math.max(Number(player.getAttribute(AMIK_STAGE_ATTRIBUTE)) || 0, value);
    player.setAttribute(AMIK_STAGE_ATTRIBUTE, next);
    syncAmikQuestVarbits(player);
  }

  /**
   * hundred_ilm_quest (1914), as RFD-KingAwowogei sets it: 5 from Aris's inspect, 10 once the King has
   * refused (tick 562), 20 once the wise monkeys have told the recipe (701), 30 stuffed (4253), 40
   * cooked (4441), 50 freed (4491).
   */
  function awowogeiQuestStage(player) {
    if (quest.isComplete(player) || hasFlag(player, 128)) return 50;
    const state = awowogeiState(player);
    // Saves from before the live values: 15 (both ordinary ingredients shown) is 20 now, and the
    // briefing and King bits stand for 20 and 10. One clue bit alone is not the briefing: in the
    // recording both showings come after it (1914 20 at tick 701, the showings at 706 and 892).
    const saved = Number(player.getAttribute(AWOWOGEI_STAGE_ATTRIBUTE)) || 0;
    const briefed = (state & AWOWOGEI_MONKEYS_BRIEFED) || (state & 48) === 48 || saved === 15;
    const derived = briefed ? 20 : state & 64 ? 10 : 0;
    return Math.max(saved === 15 ? 20 : saved, derived);
  }
  function syncAwowogeiQuestVarbits(player, pulling = false) {
    const state = awowogeiState(player);
    const freed = awowogeiQuestStage(player) >= 50;
    const sender = player.getPacketSender();
    sender.sendVarbit(1914, awowogeiQuestStage(player));
    // hundred_ilm_banana / _nuts: 10 once the ordinary one is shown (ticks 726, 906), 20 once the red
    // banana / Tchiki nuts are picked (4084, 4213); hundred_ilm_snake: 10 from the first snake corpse
    // (3884). All three go back to 0 on the hand-in (4491).
    sender.sendVarbit(1915, freed ? 0 : state & AWOWOGEI_RED_TREE_FOUND ? 20 : state & 16 ? 10 : 0);
    sender.sendVarbit(1916, freed ? 0 : state & AWOWOGEI_TCHIKI_TAKEN ? 20 : state & 32 ? 10 : 0);
    sender.sendVarbit(1917, freed ? 0 : state & AWOWOGEI_SNAKE_FOUND ? 10 : 0);
    // hundred_ilm_red_banana_tree: 1 once told of the tree (726), 2 while a banana is pulled down,
    // 3 once one has been (4081-4084, 4098-4101); it stays 3 after the hand-in.
    sender.sendVarbit(1918, pulling ? 2
      : state & AWOWOGEI_RED_TREE_FOUND ? 3 : state & 16 ? 1 : 0);
  }
  function setAwowogeiStage(player, value) {
    const next = Math.max(Number(player.getAttribute(AWOWOGEI_STAGE_ATTRIBUTE)) || 0, value);
    player.setAttribute(AWOWOGEI_STAGE_ATTRIBUTE, next);
    syncAwowogeiQuestVarbits(player);
  }
  function setAwowogeiBits(player, bits) {
    player.setAttribute(AWOWOGEI_STATE_ATTRIBUTE, awowogeiState(player) | bits);
    syncAwowogeiQuestVarbits(player);
  }

  function hasMonkeySpeech(player) {
    return hasOrEquipped(player, ItemIdentifiers.MSPEAK_AMULET, api.core.Equipment.AMULET_SLOT)
      || hasOrEquipped(player, ItemIdentifiers.MSPEAK_AMULET_2, api.core.Equipment.AMULET_SLOT)
      || hasOrEquipped(player, ItemIdentifiers.MSPEAK_AMULET_3, api.core.Equipment.AMULET_SLOT)
      || hasOrEquipped(player, ItemIdentifiers.MSPEAK_AMULET_4, api.core.Equipment.AMULET_SLOT);
  }

  function awowogeiState(player) {
    return Number(player.getAttribute(AWOWOGEI_STATE_ATTRIBUTE)) || 0;
  }

  /** The Ape Atoll course's rope (Agility.plugin.js) swung during the quest opens the hole beside it. */
  function handleTchikiRopeSwung({ player, objectId }) {
    if (objectId !== api.core.ObjectIdentifiers.ROPE_20 || stage(player) < STAGE_OPENING_COMPLETE || hasFlag(player, 128)) return;
    player.setAttribute(AWOWOGEI_STATE_ATTRIBUTE, awowogeiState(player) | TCHIKI_COURSE_SWUNG);
  }

  /**
   * The vine-choked hole (15491) by the course's last tree: RFD-KingAwowogei ticks 4204-4207. The
   * player arrives, is in the cave at 3024,5457 a tick later, and the two lines follow a tick apart.
   */
  function handleTchikiCourse(event) {
    const { player, objectId } = event;
    const option = event.definition?.getActions?.()?.[event.clickType - 1];
    const { ObjectIdentifiers } = api.core;
    if (objectId === ObjectIdentifiers.HOLE_18 && option === "Enter"
      && stage(player) >= STAGE_OPENING_COMPLETE && !hasFlag(player, 128)) {
      event.handled = true;
      if (!(awowogeiState(player) & TCHIKI_COURSE_SWUNG)) {
        player.sendMessage("You need to swing across the rope before entering the hole."); // ours
        return;
      }
      if (!(awowogeiState(player) & 32)) {
        player.sendMessage("The three wise monkeys have not yet told you about the Tchiki nuts."); // ours
        return;
      }
      player.setAttribute(AWOWOGEI_STATE_ATTRIBUTE, awowogeiState(player) | TCHIKI_CAVE_ENTERED);
      const later = (ticks, run) => api.core.TaskManager.submit(new api.core.CountdownTask(player, ticks, () => {
        if (player.isRegistered?.() !== false) run();
      }));
      later(1, () => !died(player) && moveTo(player, 3024, 5457, 0));
      later(2, () => player.sendMessage("You scamper through the vine choked hole..."));
      later(3, () => player.sendMessage("...and find yourself in front of a magnificent Monkey Nut bush."));
    }
  }

  function handleTchikiCaveObject(event) {
    const { player, objectId } = event;
    const option = event.definition?.getActions?.()?.[event.clickType - 1];
    if (objectId === 16060 && option === "Climb-up"
      && inZone(player, { minX: 3018, maxX: 3027, minY: 5454, maxY: 5460, z: 0 })) {
      event.handled = true;
      // RFD-KingAwowogei tick 4263: out on the tick of the click, beside the hole.
      moveTo(player, 2758, 2730, 0);
      player.sendMessage("You climb back out of the cavern.");
      return;
    }
    if (!TCHIKI_BUSH_IDS.has(objectId) || option !== "Pick"
      || !inZone(player, { minX: 3018, maxX: 3027, minY: 5454, maxY: 5460, z: 0 })) return;
    event.handled = true;
    if (stage(player) < STAGE_OPENING_COMPLETE || hasFlag(player, 128)) return;
    if (!(awowogeiState(player) & TCHIKI_CAVE_ENTERED) || !(awowogeiState(player) & 32)) {
      player.sendMessage("The three wise monkeys have not yet revealed the way to the Tchiki nuts."); // ours
      return;
    }
    if (!equippedMonkey(player, NINJA_GREEGREE_IDS)) {
      player.sendMessage("You need to wear a ninja monkey greegree to pick the Tchiki nuts."); // ours
      return;
    }
    if (follower(player) || hasPetCarried(player)) {
      player.sendMessage("You cannot bring a pet or follower through the agility course."); // ours
      return;
    }
    // Ticks 4213-4221: game messages, not boxes.
    if (has(player, ItemIdentifiers.TCHIKI_MONKEY_NUTS)) {
      player.sendMessage("You already have one Tchiki Monkey Nut, better not take another.");
      return;
    }
    if (!hasSpace(player)) {
      player.sendMessage("You do not have space in your inventory for that item.");
      return;
    }
    addItem(player, ItemIdentifiers.TCHIKI_MONKEY_NUTS);
    player.getPacketSender().sendSound(2581, 1, 0);
    player.sendMessage("You take some Tchiki Nuts from the bush.");
    setAwowogeiBits(player, AWOWOGEI_TCHIKI_TAKEN);
  }

  /**
   * The King on his throne (4771): RFD-KingAwowogei ticks 423-562. Monkey Madness's greeting and his
   * topic menu; the dish answer follows the choice with no line of the player's, and 1914 is 10 once
   * its last line is continued (handleAwowogeiMilestoneLine).
   */
  function handleAwowogeiKing(event) {
    const { player, objectId } = event;
    const { ObjectIdentifiers } = api.core;
    if (![ObjectIdentifiers.AWOWOGEI, ObjectIdentifiers.AWOWOGEI_2, ObjectIdentifiers.AWOWOGEI_3].includes(objectId)
      || inZone(player, DINING_DIMENSION)
      || stage(player) < STAGE_OPENING_COMPLETE || hasFlag(player, 128)
      || !completedQuest(player, "monkey_madness_i")) return;
    const option = event.definition?.getActions?.()?.[event.clickType - 1];
    if (option !== "Talk-to" && option !== "Inspect") return;
    event.handled = true;
    if (!hasMonkeySpeech(player)) {
      player.sendMessage("You need an M'speak amulet to understand King Awowogei."); // ours
      return;
    }
    const { startTranscript } = require("../QuestRuntime");
    if (awowogeiState(player) & 64) {
      startTranscript(api, player, NpcIdentifiers.KING_AWOWOGEI, AWOWOGEI_PAGE, "ape-atoll-talking-to-awowogei-again");
      return;
    }
    startTranscript(api, player, NpcIdentifiers.KING_AWOWOGEI, AWOWOGEI_PAGE, "ape-atoll-king-awowogei", (steps) => {
      const king = (text) => ({ type: "line", speaker: "King Awowogei", text });
      // The page's "Hello stranger" and the player's question give way to the recorded greeting and menu.
      const dish = steps.slice(steps.findIndex((step) => step.text === "What? No. Definitely not."));
      return [king("Hello ambassador, what can I do for you?"), {
        type: "choice", prompt: "What do you want to talk to the King about?", options: [
          { text: "About the treaty with the Karamjan Monkeys...",
            steps: [king("We are still pondering your proposition...We will let you know when we have an answer...")] },
          { text: "Do you have a favourite dish?", steps: dish },
        ],
      }];
    });
  }

  /** An ordinary banana or monkey nuts used on a wise monkey: the showing plays again each time (ticks 752, 892). */
  function handleAwowogeiOffer(event) {
    const { player, npcId, itemId } = event;
    if (!WISE_MONKEY_BITS.has(npcId) || stage(player) < STAGE_OPENING_COMPLETE || hasFlag(player, 128)) return;
    const banana = ORDINARY_BANANAS.includes(itemId);
    if (!banana && !ORDINARY_NUTS.includes(itemId)) return;
    event.handled = true;
    const { startTranscript } = require("../QuestRuntime");
    if (!hasMonkeySpeech(player)) {
      startTranscript(api, player, npcId, AWOWOGEI_PAGE, "ape-atoll-talking-to-the-wise-monkeys-without-an-amulet");
      return;
    }
    // Before the briefing the monkeys play their first conversation, as Talk-to does: the showings
    // come after the recipe (RFD-KingAwowogei ticks 701, 706).
    if (awowogeiQuestStage(player) < 20) {
      handleWiseMonkey({ player, npcId, clickType: 1, definition: { getActions: () => ["Talk-to"] } });
      return;
    }
    // The item is kept (no inventory change at 726 or 906); the line marks the clue (handleAwowogeiMilestoneLine).
    startTranscript(api, player, npcId, AWOWOGEI_PAGE, banana
      ? "ape-atoll-showing-the-wise-monkeys-the-wrong-ingredients-banana"
      : "ape-atoll-showing-the-wise-monkeys-the-wrong-ingredients-monkey-nuts");
  }

  function handleAwowogeiItems(event) {
    const { player } = event;
    if (stage(player) < STAGE_OPENING_COMPLETE || hasFlag(player, 128)) return;
    if (isItemPair(event, ItemIdentifiers.KNIFE, ItemIdentifiers.RED_BANANA)) {
      event.handled = true;
      takeIngredient(event, ItemIdentifiers.RED_BANANA);
      player.getInventory().adds(ItemIdentifiers.SLICED_RED_BANANA, 1);
      // RFD-KingAwowogei ticks 4242, 4250: one slice per use.
      player.getPacketSender().sendSound(1261, 1, 0);
      player.sendMessage("You deftly chop the red banana into slices.");
      return;
    }
    if (isItemPair(event, ItemIdentifiers.PESTLE_AND_MORTAR, ItemIdentifiers.TCHIKI_MONKEY_NUTS)) {
      event.handled = true;
      grindTchikiNuts(player, event);
      return;
    }
    // Ticks 4253, 4260: the corpse used on the sliced banana, with the paste carried, is stuffed in one
    // go: the banana and paste go and the corpse becomes the raw stuffed snake.
    // Saves from the one-filling-at-a-time stuffing keep what is already in their corpse
    // (recipe-for-disaster:awowogei-stuffing: 1 the banana, 2 the paste).
    const inCorpse = Number(player.getAttribute(AWOWOGEI_STUFFING_ATTRIBUTE)) || 0;
    const fillings = [[ItemIdentifiers.SLICED_RED_BANANA, 1], [ItemIdentifiers.TCHIKI_NUT_PASTE, 2]];
    const needed = fillings.filter(([, bit]) => !(inCorpse & bit)).map(([id]) => id);
    const used = [event.usedItemId, event.usedWithItemId];
    if (used.includes(ItemIdentifiers.SNAKE_CORPSE) && used.some((id) => fillings.some(([filling]) => filling === id))) {
      event.handled = true;
      if (!needed.every((id) => has(player, id)) || !has(player, ItemIdentifiers.SNAKE_CORPSE)) {
        player.sendMessage("Nothing interesting happens."); // no capture of a half-filled snake
        return;
      }
      for (const id of [ItemIdentifiers.SNAKE_CORPSE, ...needed]) takeIngredient(event, id);
      player.setAttribute(AWOWOGEI_STUFFING_ATTRIBUTE, 0);
      player.getInventory().adds(ItemIdentifiers.RAW_STUFFED_SNAKE, 1);
      player.sendMessage("You carefully stuff the ingredients into the snake corpse. Ewww!");
      setAwowogeiStage(player, 30);
    }
  }

  /** Ticks 4237-4239: one use grinds every Tchiki nut carried, one each two ticks, the clicked one first. */
  function grindTchikiNuts(player, event = { player }) {
    if (!has(player, ItemIdentifiers.TCHIKI_MONKEY_NUTS) || !has(player, ItemIdentifiers.PESTLE_AND_MORTAR)) return;
    takeIngredient(event, ItemIdentifiers.TCHIKI_MONKEY_NUTS);
    player.getInventory().adds(ItemIdentifiers.TCHIKI_NUT_PASTE, 1);
    player.getPacketSender().sendSound(2608, 1, 0);
    player.sendMessage("You grind the tchiki monkey nuts into a smooth sticky paste.");
    if (!has(player, ItemIdentifiers.TCHIKI_MONKEY_NUTS)) return;
    const at = player.getLocation();
    api.core.TaskManager.submit(new api.core.CountdownTask(player, 2, () => {
      if (player.isRegistered?.() === false || !player.getLocation().equals(at)) return;
      grindTchikiNuts(player);
    }));
  }

  function handleAwowogeiObjects(event) {
    const { player, objectId, itemId } = event;
    if (stage(player) < STAGE_OPENING_COMPLETE || hasFlag(player, 128)) return;
    const { ObjectIdentifiers } = api.core;
    // The client map currently places the multiloc banana tree (15580) as
    // the live fruiting object; 15578/15579 remain the generated constants
    // for its dialogue-state variants.
    if ([ObjectIdentifiers.RED_BANANA_TREE, ObjectIdentifiers.RED_BANANA_TREE_2, 15580].includes(objectId)
      && itemId === ItemIdentifiers.ROPE) {
      event.handled = true;
      if (!(awowogeiState(player) & 16)) {
        player.sendMessage("The three wise monkeys have not yet told you about the red banana tree."); // ours
        return;
      }
      if (!equippedMonkey(player, GORILLA_GREEGREE_IDS)) {
        require("../QuestRuntime").startTranscript(api, player, NpcIdentifiers.AWOWOGEI,
          AWOWOGEI_PAGE, "ape-atoll-red-banana-tree-using-rope-on-it-as-a-non-gorilla-monkey");
        return;
      }
      if (AWOWOGEI_PICKING.has(player)) return;
      // Tick 4089: a game message.
      if (has(player, ItemIdentifiers.RED_BANANA)) {
        player.sendMessage("You already have one Red Banana, better not take another.");
        return;
      }
      if (!hasSpace(player)) return player.sendMessage("You do not have space in your inventory for that item.");
      pullRedBananaTree(player, event.object);
      return;
    }
    const objectDefinition = event.object?.getDefinition?.();
    const objectName = String(objectDefinition?.getName?.() || "").toLowerCase();
    const objectExamine = String(objectDefinition?.getExamine?.() || "").toLowerCase();
    const hotRockIds = new Set([16077, 16078, 16079, 16080, 26175]);
    const snakes = [ItemIdentifiers.RAW_STUFFED_SNAKE, ItemIdentifiers.ODD_STUFFED_SNAKE];
    if (snakes.includes(itemId)
      && (hotRockIds.has(objectId) || objectName.includes("rock") || objectExamine.includes("hot rock"))) {
      event.handled = true;
      if (itemId === ItemIdentifiers.ODD_STUFFED_SNAKE) {
        player.sendMessage("The snake isn't ready for cooking yet."); // Wiki (Rock (snake cooker))
        return;
      }
      if (level(player, Skill.COOKING) < 70) {
        player.sendMessage("You need level 70 Cooking to roast the stuffed snake on the hot rocks."); // ours
        return;
      }
      if (!equippedMonkey(player, ZOMBIE_GREEGREE_IDS)) {
        require("../QuestRuntime").startTranscript(api, player, NpcIdentifiers.AWOWOGEI, AWOWOGEI_PAGE,
          "ape-atoll-entering-exiting-the-cave-to-cook-the-snake-standing-on-the-rockets-without-being-a-zombie-monkey");
        return;
      }
      const at = player.getLocation();
      if (at.getX() < 3050 || at.getX() > 3062 || at.getY() < 5478 || at.getY() > 5492) {
        player.sendMessage("The snake must be cooked on the hot rocks in the Ape Atoll dungeon."); // ours
        return;
      }
      cookStuffedSnake(player);
    }
  }

  /**
   * The gorilla pulls the tree down (RFD-KingAwowogei ticks 4080-4084 and 4097-4101; rsprox.com 545344de ticks
   * 1459-1463): a tick after the use they step to the tree's south-west and it bends with them (seq 3478 on the tree,
   * 3479 on the player, rope and all) while hundred_ilm_red_banana_tree is 2; the banana comes three ticks later.
   */
  function pullRedBananaTree(player, tree) {
    const { Animation, CountdownTask, Location, TaskManager } = api.core;
    const queue = player.getMovementQueue();
    const [x, y] = RED_BANANA_TREE_PULL_TILE;
    AWOWOGEI_PICKING.add(player);
    // Released only while the hold is still ours: a death or another scene may have taken its own since.
    const hold = queue.reset().setBlockMovement(true).getBlockMovementGeneration();
    const serial = player.getTeleportSerial();
    const stays = () => player.isRegistered() && player.getHitpoints() > 0 && player.getTeleportSerial() === serial;
    const letGo = () => {
      AWOWOGEI_PICKING.delete(player);
      if (queue.getBlockMovementGeneration() === hold) queue.setBlockMovement(false);
      syncAwowogeiQuestVarbits(player);
    };
    TaskManager.submit(new CountdownTask(player, 1, () => {
      if (!stays()) return letGo();
      const at = player.getLocation();
      if (at.getY() === y && at.getX() === x + 1) queue.stepWhileHeld(-1, 0);
      player.setPositionToFace(new Location(x, y + 1, 0));
      syncAwowogeiQuestVarbits(player, true);
      player.performAnimation(new Animation(3479));
      player.getPacketSender().sendObjectAnimation(tree, new Animation(3478)).sendSound(1032, 1, 0);
      TaskManager.submit(new CountdownTask(player, 3, () => {
        if (stays() && equippedMonkey(player, GORILLA_GREEGREE_IDS) && hasSpace(player) && !has(player, ItemIdentifiers.RED_BANANA)) {
          player.getInventory().adds(ItemIdentifiers.RED_BANANA, 1);
          player.setAttribute(AWOWOGEI_STATE_ATTRIBUTE, awowogeiState(player) | AWOWOGEI_RED_TREE_FOUND);
        }
        letGo();
      }));
    }));
  }

  /**
   * RFD-KingAwowogei ticks 4429-4441: the snake goes on the use (sound 2577) and the rock's
   * 100_ilm_cooking_snake_state (1857) is 1; two ticks on it is 2 for a burn or 3 for a cook, and two
   * more on it is 0 and the snake comes back with an item box. The Wiki's chance: about 70.7% at 70
   * Cooking, rising to every time at 99.
   */
  function cookStuffedSnake(player) {
    const sender = player.getPacketSender();
    if (player.getAttribute(AWOWOGEI_COOKING_ATTRIBUTE)) return; // one snake on the rock at a time
    player.getInventory().deleteNumber(ItemIdentifiers.RAW_STUFFED_SNAKE, 1);
    player.setAttribute(AWOWOGEI_COOKING_ATTRIBUTE, true);
    sender.sendSound(2577, 1, 0);
    sender.sendVarbit(1857, 1);
    const cooked = Math.random() < Math.min(1, 0.707 + (level(player, Skill.COOKING) - 70) * (0.293 / 29));
    // Keyed on its own record: a logout cancels the player's tasks, and the snake then comes back on login.
    const record = {};
    const later = (ticks, run) => api.core.TaskManager.submit(new api.core.CountdownTask(record, ticks, () => {
      if (player.isRegistered?.() !== false) run();
    }));
    later(2, () => sender.sendVarbit(1857, cooked ? 3 : 2));
    later(4, () => {
      sender.sendVarbit(1857, 0);
      player.setAttribute(AWOWOGEI_COOKING_ATTRIBUTE, null);
      const result = cooked ? ItemIdentifiers.STUFFED_SNAKE : ItemIdentifiers.SNAKE_OVER_COOKED;
      if (hasSpace(player)) player.getInventory().adds(result, 1);
      else api.core.ItemOnGroundManager.registerLocation(player, new api.core.Item(result, 1), player.getLocation());
      if (cooked) setAwowogeiStage(player, 40);
      const { DialogueChainBuilder, ItemStatementDialogue } = api.core;
      player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, result,
        cooked ? "You cook the stuffed snake to perfection." : "You burn the stuffed snake.")));
    });
  }

  function routeRedBananaTree(event) {
    const { ObjectIdentifiers } = api.core;
    const hotRockIds = [16077, 16078, 16079, 16080, 26175];
    const isBananaTree = [ObjectIdentifiers.RED_BANANA_TREE, ObjectIdentifiers.RED_BANANA_TREE_2, 15580].includes(event.objectId);
    const isHotRock = hotRockIds.includes(event.objectId);
    if (!isBananaTree && !isHotRock) return;
    const playerLocation = event.player.getLocation();
    const objectLocation = event.object?.getLocation?.();
    if (!objectLocation) return;
    if (isBananaTree) {
      // Only the two tiles south of it are walkable. Live ends on 2697,2784 from the east and from the north
      // (545344de ticks 1455-1458), and uses the pull tile itself from there (RFD-KingAwowogei tick 4096).
      const [x, y] = RED_BANANA_TREE_PULL_TILE;
      const south = playerLocation.getX() <= x && playerLocation.getY() <= y;
      event.destination = { x: south ? x : x + 1, y, z: 0 };
      return;
    }
    const definition = event.object.getDefinition?.();
    const size = Math.max(definition?.getSizeX?.() ?? 1, definition?.getSizeY?.() ?? 1);
    const reach = Math.max(
      objectLocation.getX() - playerLocation.getX(),
      playerLocation.getX() - (objectLocation.getX() + size - 1),
      objectLocation.getY() - playerLocation.getY(),
      playerLocation.getY() - (objectLocation.getY() + size - 1),
      0
    );
    // The rock is used from the tile the player has come to beside it.
    if (reach <= 2) event.destination = { x: playerLocation.getX(), y: playerLocation.getY(), z: playerLocation.getZ() };
  }

  function mainQuestValue(value, player) {
    if (value !== STAGE_OPENING_COMPLETE) return value;
    if (player.getAttribute(FEAST_PENDING_ATTRIBUTE)) return 2;
    // hundred_ilm_main: 4 once the last scroll is closed (RFD-KingAwowogei tick 4532), with the tally.
    return flags(player) === ALL_RESCUES && !RESCUE_TALLY_HELD.has(player) ? 4 : 3;
  }

  function frozenPose(npc, prefix) {
    const idle = api.core.CacheDefinitions.getSeqId(`100_${prefix}_froze`);
    if (idle !== null) npc.setBaseAnimations?.({ idle, walk: idle });
  }

  /** Each speaker's chat-head name and the NPC whose head the box shows (Selim or Osman is the scene's spy). */
  const FEAST_SPEAKERS = {
    duke: "Duke Horacio", guide: "Lumbridge Guide", dave: "Evil Dave", amik: "Sir Amik Varze",
    skrach: "Skrach Uglogwee", dwarf: "Mountain Dwarf", pirate: "Pirate Pete", bentnoze: "General Bentnoze",
    wartface: "General Wartface", cul: "Culinaromancer", aris: "Aris",
  };

  /**
   * A feast line: live shows each in a chat box with its Continue held back and moves the scene on by
   * itself. Only the Duke's introductions, the Culinaromancer's "MUAHAHAHA!" and Aris's last line go to
   * the chat history (`logged`); the rest are on screen only (RFD-Start capture, ticks 409-733).
   */
  function feastChat(scene, speaker, text, anim, logged = false) {
    const player = scene.owner;
    const { ActionDialogue, DialogueChainBuilder, NpcDialogue } = api.core;
    const isPlayer = speaker === "player";
    const name = isPlayer ? player.getDisplayName() : speaker === "spy" ? scene.spy : FEAST_SPEAKERS[speaker];
    const headId = isPlayer ? -1 : speaker === "spy" ? scene.spyId : scene.cast.get(speaker)?.getId();
    const group = isPlayer ? 217 : 231;
    const uid = (component) => (group << 16) | component;
    let historyWritten = !logged;
    const show = () => {
      if (!historyWritten) NpcDialogue.sendDialogueChatLine(player, name, text);
      historyWritten = true;
      const sender = player.getPacketSender();
      sender.sendChatboxInterface(group);
      if (isPlayer) sender.sendPlayerHeadOnInterface(uid(2));
      else sender.sendNpcHeadOnInterface(headId, uid(2));
      sender.sendInterfaceAnimation(uid(2), anim);
      sender.sendString(name, uid(4)).sendString(text, uid(6))
        .sendClientScript(600, 1, 1, NpcDialogue.chatLineHeight(text), uid(6))
        .sendString("", uid(5)).sendInterfaceFlagsRange(uid(5), -1, -1, 0);
    };
    const line = new ActionDialogue(0, { execute: show }, true);
    line.getText = () => text.replace(/<br>/g, " ");
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(line));
    scene.holdDialogue = player.getDialogueManager().getCurrent();
  }

  /**
   * The feast, tick by tick as the RFD-Start capture plays it (ticks 402-748, keyed by capture tick):
   * the player watches as Awowogei, late, is kicked to his seat; walks in as themselves; and the
   * Culinaromancer freezes the council until Aris stops time.
   */
  function feastTimeline(scene) {
    const { Animation, ForceMovement, Graphic, Location } = api.core;
    const player = scene.owner;
    const out = () => player.getPacketSender();
    const who = (name) => (name === "player" ? player : scene.cast.get(name));
    const say = (name, text) => who(name)?.forceChat(text);
    const chat = (name, text, anim, logged) => feastChat(scene, name, text, anim, logged);
    const face = (name, [x, y]) => { const mobile = who(name); if (mobile) Feast.face(mobile, [x, y]); };
    const cut = { rate: 232, rate2: 232 };
    const rates = (rate, rate2 = rate) => ({ rate, rate2 });
    const move = ([x, y, h], motion = cut) => out().sendCameraMoveTo(x, y, h, motion);
    const look = ([x, y, h], motion = cut) => out().sendCameraLookAt(x, y, h, motion);
    const shot = (from, to) => { move(from); look(to); };
    const seq = (name, id, delay = 0) => who(name)?.performAnimation(new Animation(id, delay));
    const spot = (name, id, height, delay = 0) => who(name)?.performGraphic(Graphic.atHeight(id, height, delay));
    const mapAnim = (id, height, [x, y]) => out().sendGraphic(Graphic.atHeight(id, height), new Location(x, y, 0));
    const smoke = (tile) => mapAnim(86, 124, tile);
    const sound = (id, loops = 1, delay = 0) => out().sendSoundEffect(id, loops, delay, 255);
    const step = (name, [x, y]) => who(name)?.getMovementQueue().reset().addSteps(new Location(x, y, 0));
    const add = (name, id, tile, faceTile, direction) => {
      const npc = Feast.actor(scene, id, [...tile, 0], faceTile, { direction: direction?.getId?.() });
      if (npc) scene.cast.set(name, npc);
    };
    const remove = (name) => {
      const npc = scene.cast.get(name);
      scene.cast.delete(name);
      if (npc) Feast.removeActor(scene, npc);
    };
    const place = ([x, y]) => player.moveTo(new Location(x, y, 0));
    const walk = (tile, run) => feastWalk(scene, tile, run);
    const wind = ([x, y]) => out().sendProjectile(new Location(x, y, 0), new Location(x, 5354, 0), 0, 500, 159,
      114 / 4, 114 / 4, null, 30, 0, 0);
    const { Direction } = api.core;
    const selim = scene.spy === "Selim";
    const timeline = new Map();
    const at = (tick, run) => timeline.set(tick, [...(timeline.get(tick) ?? []), run]);

    at(405, () => {
      Feast.controls(player, true, true);
      Feast.hideTabs(player);
      out().sendVarbit(VARBIT_RFD, 3);
      for (const [varbitId] of GUEST_VISIBLE_VARBITS) out().sendVarbit(varbitId, 1);
      out().sendVarbit(CULINAROMANCER_VISIBLE_VARBIT, 1);
    });
    at(406, () => {
      // The player is the late Awowogei until he is kicked to his seat.
      player.setNpcTransformationId(FEAST_AWOWOGEI_FORM);
      player.getUpdateFlag().flag(api.core.Flag.APPEARANCE);
      add("guide", NpcIdentifiers.LUMBRIDGE_GUIDE_4, [1865, 5349], [1864, 5349]);
      add("dave", NpcIdentifiers.EVIL_DAVE_3, [1865, 5347], [1864, 5347]);
      add("amik", NpcIdentifiers.SIR_AMIK_VARZE_3, [1865, 5345], [1864, 5345]);
      add("duke", NpcIdentifiers.DUKE_HORACIO, [1867, 5348], [1866, 5348]);
      add("skrach", NpcIdentifiers.SKRACH_UGLOGWEE, [1863, 5352], null, Direction.SOUTH);
      add("dwarf", NpcIdentifiers.MOUNTAIN_DWARF, [1862, 5345], [1863, 5345]);
      add("pirate", NpcIdentifiers.PIRATE_PETE_3, [1862, 5347], [1863, 5347]);
      add("bentnoze", NpcIdentifiers.GENERAL_BENTNOZE_5, [1862, 5349], [1862, 5350]);
      add("wartface", NpcIdentifiers.GENERAL_WARTFACE_5, [1862, 5351], null, Direction.SOUTH);
      add("monkey", NpcIdentifiers.AWOWOGEI_2, [1860, 5351], null, Direction.SOUTH);
      add("spy", scene.spyId, [1862, 5343], [1863, 5343]);
    });
    at(407, () => {
      shot([1861, 5348, 275], [1867, 5348, 250]);
      Feast.fade(player, false);
      feastMusic(player);
    });
    at(409, () => {
      say("duke", "Welcome, gentlemen,");
      move([1864, 5348, 275], rates(1));
      chat("duke", "Welcome, gentlemen, to Lumbridge Castle.", 568);
    });
    at(414, () => say("duke", "to Lumbridge Castle."));
    at(419, () => {
      shot([1865, 5345, 275], [1862, 5343, 250]);
      chat("duke", selim ? "I welcome Selim, Acting Spymaster<br>for the Emir of Al Kharid."
        : "I welcome Osman, Spymaster<br>for the Emir of Al Kharid.", 568, true);
    });
    at(426, () => { say("spy", "I thank you for your"); chat("spy", "I thank you for your hospitality.", 593); });
    at(431, () => say("spy", "hospitality."));
    at(436, () => {
      look([1862, 5345, 250], rates(2));
      chat("duke", "I welcome the chief guard of<br>the White Wolf Mountain dwarves.", 568, true);
    });
    at(444, () => { say("dwarf", "The beer's good!"); chat("dwarf", "The beer's good!", 567); });
    at(448, () => { look([1862, 5347, 250], rates(2)); chat("duke", "I welcome Pirate Pete<br>from Braindeath Island.", 568, true); });
    at(456, () => { say("pirate", "Your rum's got no flavour!"); chat("pirate", "Your rum's got no flavour!", 600); });
    at(461, () => { shot([1865, 5350, 250], [1862, 5350, 250]); chat("duke", "I welcome the chief<br>of the Goblin Village.", 568, true); });
    at(469, () => { say("bentnoze", "That me!"); chat("bentnoze", "That me! Give me chair!", 615); });
    at(472, () => say("bentnoze", "Give me chair!"));
    at(475, () => { say("wartface", "No, it me!"); chat("wartface", "No, it me! Chair mine!", 615); });
    at(478, () => say("wartface", "Chair mine!"));
    at(481, () => {
      face("duke", [1863, 5352]);
      shot([1866, 5350, 325], [1864, 5352, 250]);
      chat("duke", "I welcome Skrach Uglogwee<br>of the Feldip Hills ogres.", 568, true);
    });
    // A monkey wanders behind the goblins through the welcomes (the capture's steps), then goes.
    for (const [tick, x, y] of [[427, 1859, 5350], [434, 1860, 5351], [438, 1860, 5352], [446, 1861, 5351],
      [447, 1861, 5350], [448, 1861, 5351], [449, 1861, 5352], [450, 1860, 5351], [451, 1860, 5350],
      [452, 1859, 5351], [464, 1860, 5350], [471, 1859, 5350], [472, 1860, 5351], [473, 1861, 5351],
      [474, 1861, 5350]]) at(tick, () => step("monkey", [x, y]));
    at(474, () => say("monkey", "Eeek scrtch squee?"));
    at(486, () => remove("monkey"));
    at(489, () => {
      say("skrach", "Der ogres, dey call me");
      face("skrach", [1867, 5348]);
      chat("skrach", "Der ogres, dey call me Bone Cruncher.", 563);
    });
    at(494, () => say("skrach", "Bone Cruncher."));
    at(499, () => {
      face("duke", [1865, 5349]);
      face("skrach", [1863, 5351]);
      shot([1862, 5347, 250], [1865, 5349, 250]);
      chat("duke", "I welcome my neighbour,<br>Phileas the Lumbridge Guide.", 568, true);
    });
    at(507, () => { say("guide", "I didn't have far to travel!"); chat("guide", "I didn't have far to travel!", 605); });
    at(512, () => {
      face("duke", [1865, 5347]);
      look([1865, 5347, 250], rates(2));
      chat("duke", "From the town of Edgeville,<br>I welcome Evil Dave.", 568, true);
    });
    at(520, () => { say("dave", "These secret meetings are"); chat("dave", "These secret meetings are SOOO EVIL!", 606); });
    at(525, () => say("dave", "SOOO EVIL!"));
    at(530, () => {
      face("duke", [1865, 5345]);
      look([1865, 5345, 250], rates(2));
      chat("duke", "A hearty welcome to Sir Amik Varze,<br>leader of the White Knights...", 568, true);
    });
    at(538, () => { place([1865, 5352]); say("amik", "Do get a move on!"); chat("amik", "Do get a move on!", 562); });
    at(543, () => {
      face("player", [1867, 5348]);
      face("duke", [1865, 5343]);
      shot([1862, 5343, 250], [1865, 5343, 250]);
      chat("duke", "... and finally, I welcome the<br>ruler of Ape Atoll, Awowogei.", 568, true);
    });
    at(548, () => shot([1864, 5348, 275], [1867, 5348, 250]));
    at(551, () => { say("duke", "Awowogei?"); face("duke", [1864, 5347]); chat("duke", "Awowogei?", 575); });
    at(555, () => { walk([1866, 5350], true); shot([1865, 5346, 250], [1867, 5349, 200]); });
    at(556, () => { walk([1866, 5349], false); face("duke", [1866, 5349]); });
    at(557, () => { face("player", [1867, 5348]); say("duke", "Please sit down!"); chat("duke", "Please sit down!", 610); });
    // The monkey's "Ikik..." comes from an invisible NPC behind him, as live does it.
    at(561, () => add("ikik", FEAST_INVISIBLE_NPC, [1867, 5352], null, Direction.SOUTH));
    at(563, () => { say("ikik", "Ikik..."); sound(630); });
    at(564, () => {
      // The kick: two tiles back, sliding (exactmove 15-25 cycles, facing south) as he blocks.
      const from = new Location(1866, 5349, 0);
      place([1866, 5351]);
      const slide = new ForceMovement(from, new Location(0, 2, 0), 15, 25, 2, -1);
      player.setForceMovement(slide);
      player.performAnimation(new Animation(1393, 10));
      Feast.later(scene, 1, () => { if (player.getForceMovement() === slide) player.setForceMovement(null); });
      say("duke", "SIT DOWN!");
      seq("duke", 423);
      remove("ikik");
      sound(2565);
      sound(634, 1, 15);
      chat("duke", "SIT DOWN!", 614);
    });
    at(568, () => {
      face("duke", [1865, 5343]);
      add("awowogei", NpcIdentifiers.AWOWOGEI, [1865, 5343], [1864, 5343]);
      sound(632, 3);
      walk([1866, 5345], true);
    });
    at(571, () => place([1861, 5339]));
    at(573, () => {
      player.setNpcTransformationId(-1);
      player.getUpdateFlag().flag(api.core.Flag.APPEARANCE);
      say("guide", "I think he's lost his");
      face("duke", [1865, 5349]);
      shot([1862, 5351, 300], [1865, 5349, 250]);
      chat("guide", "I think he's lost his Amulet of humanspeak.", 606);
    });
    at(578, () => say("guide", "Amulet of humanspeak."));
    at(583, () => { say("duke", "Aris seems"); move([1864, 5349, 300], rates(1, 0)); chat("duke", "Aris seems to be late...", 589); });
    at(587, () => say("duke", "to be late..."));
    at(591, () => {
      face("duke", [1867, 5349]);
      add("oldman", NpcIdentifiers.MYSTERIOUS_OLD_MAN_2, [1867, 5349], [1867, 5348]);
      say("oldman", "Greetings, Horacio!");
      seq("oldman", 858, 10);
      smoke([1867, 5349]);
      sound(1930);
    });
    at(592, () => { say("duke", "Oh, what now?"); smoke([1867, 5349]); chat("duke", "Oh, what now?", 614); });
    at(596, () => say("oldman", "Here you go Horacio, it's all yours!"));
    at(598, () => {
      say("duke", "Excuse me while I");
      face("duke", [1866, 5348]);
      remove("oldman");
      smoke([1867, 5349]);
      sound(1930);
      chat("duke", "Excuse me while I deal with this...", 563);
    });
    at(599, () => smoke([1867, 5349]));
    at(602, () => say("duke", "deal with this..."));
    at(607, () => step("duke", [1868, 5348]));
    at(608, () => shot([1865, 5345, 275], [1862, 5343, 250]));
    at(609, () => {
      remove("duke");
      say("spy", "We should do something");
      sound(62);
      chat("spy", "We should do something about that old man.", 593);
    });
    at(614, () => say("spy", "about that old man."));
    at(619, () => { say("dwarf", "Agreed."); look([1862, 5345, 250], rates(2)); chat("dwarf", "Agreed.", 567); });
    at(623, () => look([1862, 5343, 250], rates(3)));
    at(624, () => {
      add("bob", NpcIdentifiers.EVIL_BOB, [1862, 5342], [1862, 5343]);
      say("bob", "Meoooooow!");
      smoke([1862, 5342]);
      sound(1930);
      sound(339);
    });
    at(625, () => smoke([1862, 5342]));
    at(626, () => { say("spy", "Nooooooooooooo!"); chat("spy", "Nooooooooooooo!", 571); });
    at(629, () => { spot("spy", 111, 92); seq("spy", 714); sound(200); });
    at(630, () => remove("bob"));
    at(631, () => smoke([1862, 5342]));
    at(632, () => { remove("spy"); smoke([1862, 5342]); sound(1930); look([1862, 5345, 250], rates(2)); });
    at(634, () => { say("dwarf", "Wow - another one!"); chat("dwarf", "Wow - another one!", 575); });
    at(638, () => { shot([1867, 5346, 325], [1861, 5340, 250]); sound(62); walk([1861, 5342], false); });
    at(639, () => { say("player", "Ooh - nice food!"); sound(60); chat("player", "Ooh - nice food!", 567); });
    at(644, () => {
      say("skrach", "You come here.");
      face("skrach", [1861, 5342]);
      shot([1863, 5342, 400], [1864, 5350, 375]);
      chat("skrach", "You come here.", 567);
      walk([1861, 5351], false);
    });
    at(648, () => { say("player", "Hello?"); chat("player", "Hello?", 554); });
    at(652, () => {
      say("skrach", "Is you my dinner?");
      say("bentnoze", "Let go!");
      chat("skrach", "Is you my dinner?", 554);
    });
    at(653, () => face("player", [1863, 5352]));
    at(656, () => {
      say("player", "No, I'm not!");
      face("skrach", [1861, 5351]);
      chat("player", "No, I'm not!", 614);
      walk([1862, 5352], false);
    });
    at(660, () => shot([1864, 5350, 400], [1863, 5342, 375]));
    at(661, () => {
      place([1864, 5354]);
      face("skrach", [1863, 5341]);
      add("cul", NpcIdentifiers.CULINAROMANCER, [1863, 5341], [1863, 5346]);
      say("cul", "Ahah! I'm BACK!");
      seq("cul", 715);
      mapAnim(601, 30, [1863, 5341]);
      move([1863, 5346, 375], rates(1, 0));
      sound(1595, 3);
      sound(201);
      chat("cul", "Ahah! I'm BACK!", 605);
    });
    at(665, () => say("awowogei", "Ek uhuh!"));
    at(666, () => { say("amik", "Did we invite you?"); shot([1862, 5347, 300], [1865, 5345, 250]); chat("amik", "Did we invite you?", 554); });
    at(667, () => step("cul", [1864, 5341]));
    at(668, () => step("cul", [1865, 5341]));
    at(669, () => face("cul", [1865, 5343]));
    at(671, () => {
      say("cul", "Hah! Your chef did!");
      look([1865, 5342, 275], rates(3));
      chat("cul", "Hah! Your chef did! And now I'll kill you!", 615);
    });
    at(672, () => step("cul", [1865, 5342]));
    at(675, () => say("cul", "And now I'll kill you!"));
    // A wind wave down each side of the table; each guest freezes as it passes.
    at(679, () => { spot("cul", 158, 92); seq("cul", 727); wind([1865, 5342]); sound(222); });
    at(680, () => {
      seq("awowogei", 3392);
      shot([1860, 5353, 350], [1865, 5342, 200]);
      chat("cul", "MUAHAHAHA!", 605, true);
    });
    at(682, () => { seq("amik", 3370); look([1865, 5345, 200], rates(1)); sound(518, 1, 10); });
    at(683, () => step("cul", [1864, 5342]));
    at(684, () => { seq("dave", 3367); step("cul", [1863, 5342]); look([1865, 5347, 200], rates(1)); sound(519, 1, 10); });
    at(685, () => step("cul", [1862, 5342]));
    at(686, () => { seq("guide", 3361); face("cul", [1862, 5343]); look([1865, 5349, 200], rates(1)); sound(520, 1, 10); });
    at(688, () => { seq("skrach", 3380); look([1865, 5351, 200], rates(1)); sound(451, 1, 20); });
    at(691, () => {
      spot("cul", 158, 92);
      seq("cul", 727);
      wind([1862, 5342]);
      shot([1866, 5350, 275], [1862, 5343, 200]);
      sound(222);
    });
    at(694, () => { seq("dwarf", 3376); look([1862, 5345, 200], rates(2, 3)); sound(419, 1, 10); });
    at(696, () => { seq("pirate", 3373, 10); look([1862, 5347, 200], rates(2, 3)); sound(521, 1, 10); });
    at(697, () => step("cul", [1863, 5342]));
    at(698, () => { seq("bentnoze", 3384); face("cul", [1867, 5347]); look([1862, 5349, 200], rates(2, 3)); sound(472, 1, 10); });
    at(699, () => { seq("wartface", 3388); look([1862, 5351, 200], rates(3)); sound(472, 1, 20); });
    at(701, () => { add("aris", NpcIdentifiers.ARIS_3, [1868, 5347], null, Direction.SOUTH); shot([1861, 5355, 375], [1866, 5345, 250]); });
    at(703, () => { step("aris", [1867, 5347]); say("aris", "Sorry I'm late..."); sound(45); chat("aris", "Sorry I'm late...", 567); });
    at(704, () => face("aris", [1866, 5347]));
    at(708, () => {
      say("cul", "I remember you...");
      seq("cul", 2891, 10);
      face("aris", [1863, 5342]);
      shot([1863, 5347, 375], [1863, 5342, 300]);
      chat("cul", "I remember you...", 575);
    });
    at(713, () => { say("aris", "Aaargh!"); seq("aris", 2105, 10); look([1867, 5347, 300], rates(20)); chat("aris", "Aaargh!", 571); });
    at(717, () => {
      say("cul", "Muahahaha!");
      spot("cul", 158, 92, 30);
      seq("cul", 727, 30);
      look([1863, 5342, 300], rates(20));
      chat("cul", "Muahahaha!", 605);
    });
    at(719, () => {
      say("aris", "TEMPUS CESSIT!");
      seq("aris", 710, 30);
      shot([1866, 5344, 275], [1867, 5347, 225]);
      sound(1036);
      chat("aris", "TEMPUS CESSIT!", 614);
    });
    at(722, () => Feast.fade(player, true, 15, 255, 0xffffff));
    at(726, () => seq("cul", 3364));
    at(729, () => { shot([1862, 5355, 375], [1866, 5342, 325]); Feast.fade(player, false, 50, 255, 0xffffff); sound(1039); });
    at(733, () => {
      face("aris", [1864, 5354]);
      move([1858, 5346, 375], rates(2, 1));
      chat("aris", `${player.getDisplayName()}, you must help me defeat this evil!`, 610, true);
    });
    at(741, () => Feast.fade(player, true));
    at(744, () => finishFeast(scene));
    return timeline;
  }

  /** The feast's own music: silence, then its jingle (100th banquest cutscene). */
  function feastMusic(player) {
    Feast.song(player, FEAST_SILENCE);
    player.getPacketSender().sendJingle(FEAST_JINGLE);
  }

  /**
   * A scripted walk or run for the held player, in the capture's straight line; it goes through the
   * shut kitchen door, which live opens and closes as the player passes (door sounds 62 and 60).
   * The hold comes back once they arrive.
   */
  function feastWalk(scene, [x, y], run) {
    const player = scene.owner;
    const queue = player.getMovementQueue();
    queue.setBlockMovement(false);
    queue.setClickRunOverride(run);
    queue.reset();
    player.setFlag(IGNORE_CLIPPING_FLAG, true);
    queue.addSteps(new api.core.Location(x, y, 0));
    scene.walkingTo = [x, y];
  }

  /** Ends the walk once the player arrives, or at once (`abandon`) when the scene ends. */
  function settleFeastWalk(scene, abandon = false) {
    const target = scene.walkingTo;
    const player = scene.owner;
    const at = player.getLocation();
    if (!target || (!abandon && (at.getX() !== target[0] || at.getY() !== target[1]))) return;
    scene.walkingTo = null;
    player.removeFlag(IGNORE_CLIPPING_FLAG);
    const queue = player.getMovementQueue();
    queue.endClickRunOverride();
    if (abandon) queue.reset();
    else queue.reset().setBlockMovement(true);
  }

  /**
   * `player:world-input`: live ignores clicks on the world for the whole feast (RFD-Start: `busy` 1 and
   * minimap state 2 from tick 403/405 to 748). Movement is unblocked during the scripted walks, so a walk
   * click would otherwise close the held chat box and end the scene.
   */
  function holdFeastWorldInput(event) {
    if (Feast.get(event.player) || FEAST_STARTING.has(event.player)) event.handled = true;
  }

  function canContinueFeast(scene) {
    const player = scene.owner;
    return player.isRegistered() && player.getHitpoints() > 0 && !player.isDying
      && stage(player) === STAGE_OPENING_COMPLETE && player.getAttribute(FEAST_PENDING_ATTRIBUTE)
      && player.getPrivateArea() === scene.area;
  }

  /** Capture tick 402, the tick after the door click: the screen fades out; the room is entered at 405. */
  function startFeast(player) {
    if (Feast.get(player) || FEAST_STARTING.has(player)) return;
    FEAST_STARTING.add(player);
    for (const npc of COUNCIL_BY_PLAYER.get(player) ?? []) api.removeNpc(npc);
    COUNCIL_BY_PLAYER.delete(player);
    hideFrozenRoom(player);
    player.getMovementQueue().reset().setBlockMovement(true);
    Feast.fade(player, true);
    Feast.later(player, FEAST_FIRST_TICK - 402, () => {
      if (!FEAST_STARTING.delete(player)) return;
      if (player.getHitpoints() > 0 && !player.isDying && player.getAttribute(FEAST_PENDING_ATTRIBUTE)
        && stage(player) === STAGE_OPENING_COMPLETE) return openFeast(player);
      player.getMovementQueue().setBlockMovement(false);
      Feast.closeFade(player);
    });
  }

  function openFeast(player) {
    const scene = Feast.open(player, "recipe-for-disaster-feast", [[1855, 1870, 5338, 5358, 0]], {
      musicTrack: FEAST_SILENCE,
      process(mobile) {
        // Closing the chat box (or anything else taking it over) stops the scene, as a death or logout does.
        if (mobile === player && !scene.finished && (!canContinueFeast(scene)
          || player.getDialogueManager().getCurrent() !== scene.holdDialogue)) Feast.end(player, false);
      },
    }, { at: [1869, 5348, 0] });
    scene.cast = new Map();
    scene.finished = false;
    const selim = completedQuest(player, "beneath_cursed_sands");
    scene.spy = selim ? "Selim" : "Osman";
    scene.spyId = selim ? NpcIdentifiers.SELIM_2 : NpcIdentifiers.OSMAN_4;
    Feast.hold(player);
    scene.holdDialogue = player.getDialogueManager().getCurrent();
    const timeline = feastTimeline(scene);
    let tick = FEAST_FIRST_TICK;
    const play = () => {
      if (Feast.get(player) !== scene || scene.finished) return;
      if (!canContinueFeast(scene)) return Feast.end(player, false);
      settleFeastWalk(scene);
      for (const run of timeline.get(tick) ?? []) {
        run();
        if (Feast.get(player) !== scene || scene.finished) return;
      }
      tick++;
      Feast.later(scene, 1, play);
    };
    play();
  }

  function feastEnded(player, scene) {
    const manager = player.getDialogueManager();
    if (manager.getCurrent() === scene.holdDialogue) {
      player.getPacketSender().sendInterfaceRemoval();
      if (manager.getCurrent() === scene.holdDialogue) manager.reset();
    }
    if (player.getNpcTransformationId?.() === FEAST_AWOWOGEI_FORM) {
      player.setNpcTransformationId(-1);
      player.getUpdateFlag().flag(api.core.Flag.APPEARANCE);
    }
    if (player.getForceMovement?.()) player.setForceMovement(null);
    settleFeastWalk(scene, true);
    if (scene.finished) return;
    Feast.closeFade(player);
    Feast.restoreTabs(player);
    syncRescueQuestVarbits(player);
    moveTo(player, DINING_EXIT.x, DINING_EXIT.y, DINING_EXIT.z);
  }

  /**
   * Capture tick 744: the player lands in the frozen room (live rebuilds to the cache's copy; this room
   * is that copy 24 tiles north), the screen fades in a tick later and the cutscene lets go at 748.
   */
  function finishFeast(scene) {
    const player = scene.owner;
    scene.finished = true;
    player.setAttribute(FEAST_SEEN_ATTRIBUTE, true);
    player.setAttribute(FEAST_PENDING_ATTRIBUTE, false);
    Feast.end(player, false, { release: false });
    moveTo(player, FEAST_LANDING.x, FEAST_LANDING.y, FEAST_LANDING.z);
    player.getPacketSender().sendCameraReset();
    syncRescueQuestVarbits(player);
    spawnCouncil(player);
    Feast.later(player, 1, () => Feast.fade(player, false));
    Feast.later(player, 4, () => {
      Feast.controls(player, false);
      Feast.restoreTabs(player);
    });
  }

  // Recover unmarked opening-only saves; recorded rescue progress keeps its access.
  function handleDiningDoors(event) {
    if (event.handled) return;
    const { player, objectId } = event;
    if (Feast.get(player)) return;
    const kitchen = objectId === DINING_KITCHEN_DOOR || objectId === DIMENSION_KITCHEN_DOOR;
    const inside = (DIMENSION_LARGE_DOORS.has(objectId) || objectId === DIMENSION_KITCHEN_DOOR)
      && inZone(player, DINING_DIMENSION);
    // The kitchen door leads into the dimension only from the kitchen; from the real dining room
    // it is still the way into the kitchen.
    const fromKitchen = (player.getLocation()?.getY() ?? 0) <= KITCHEN_EXIT.y;
    // After the quest the kitchen door is an ordinary door again; only the large doors keep the way in.
    const lumbridgeDoor = DINING_LARGE_DOORS.has(objectId)
      || (objectId === DINING_KITCHEN_DOOR && fromKitchen && !quest.isComplete(player));
    if (!inside && !(lumbridgeDoor && stage(player) >= STAGE_OPENING_COMPLETE)) return;
    // RFD-Finish: with all eight freed, time runs again and the doors lead into the real dining room, where Aris
    // waits by the portal.
    if (!inside && flags(player) === ALL_RESCUES && !quest.isComplete(player)) return;
    if (recoverOpeningFeast(player)) syncRescueQuestVarbits(player);
    event.handled = true;
    if (inside) return leaveDiningDimension(player, kitchen);
    if (player.getAttribute(FEAST_PENDING_ATTRIBUTE)) return startFeast(player);
    const to = kitchen ? COUNCIL_KITCHEN_ENTRY : COUNCIL_ENTRY;
    moveTo(player, to.x, to.y, to.z);
    spawnCouncil(player);
  }
  function leaveDiningDimension(player, kitchen) {
    hideFrozenRoom(player);
    const to = kitchen ? KITCHEN_EXIT : DINING_EXIT;
    moveTo(player, to.x, to.y, to.z);
  }
  /** The doorway barriers lead out the same way as the doors behind them. */
  function passDiningBarrier({ player, objectId }) {
    if (!DINING_BARRIERS.has(objectId) || !inZone(player, DINING_DIMENSION) || Feast.get(player)) return false;
    leaveDiningDimension(player, objectId === DINING_KITCHEN_BARRIER);
    return true;
  }
  // The chest sits against the cellar's east wall, so no tile on its cache access side can be
  // stood on; it is operated from the floor beside it.
  function routeCulinaromancerChest(event) {
    if (event.objectId !== CULINAROMANCER_CHEST_CELLAR) return;
    event.destination = { ...CULINAROMANCER_CHEST_SIDE };
  }
  const CHEST_SHOP = "Culinaromancer's Chest";
  const CHEST_ITEM_VARIANTS = ["Full", "Elite Diary", ...Array.from({ length: 9 }, (_, count) => `${count} Subquest${count === 1 ? "" : "s"}`)];
  const CHEST_FOOD_VARIANTS = ["food, full", "food, full, diary", ...Array.from({ length: 9 }, (_, count) => `food, ${count} Subquest${count === 1 ? "" : "s"}`)];
  const CHEST_SHOP_NAMES = new Set([...CHEST_ITEM_VARIANTS, ...CHEST_FOOD_VARIANTS].map(variant => `${CHEST_SHOP} (${variant})`));

  function chestDiscount(player) {
    if (!quest.isComplete(player)) return false;
    const request = { player, diary: "lumbridge", tier: "elite", claimed: false };
    api.emitCustomEvent("diary:is-reward-claimed", request);
    return request.claimed === true;
  }

  /** The council members freed: the subquests the chest's stock and its weapons count (Wiki: Culinaromancer's Chest). */
  const rescueCount = (player) => (flags(player) & ALL_RESCUES).toString(2).replaceAll("0", "").length;

  /** "recipe-for-disaster:subquests" { player, count }: 0 to 8; a finished quest means every rescue. */
  function answerSubquests(request) {
    if (request?.player) request.count = quest.isComplete(request.player) ? 8 : rescueCount(request.player);
  }

  function chestShopName(player, food) {
    const variants = food ? CHEST_FOOD_VARIANTS : CHEST_ITEM_VARIANTS;
    if (quest.isComplete(player)) return `${CHEST_SHOP} (${variants[chestDiscount(player) ? 1 : 0]})`;
    return `${CHEST_SHOP} (${variants[rescueCount(player) + 2]})`;
  }

  // Apply the canonical full-stock coefficients before rounding. Stock-dependent
  // pricing remains the shared shop engine's policy.
  function priceCulinaromancerChest(event) {
    if (!event.player || event.currency !== "COINS" || !CHEST_SHOP_NAMES.has(event.shopName) || event.price <= 0) return;
    const stock = api.core.ShopDefinition.forId(event.shopId)?.getOriginalStock().find(item => item.id === event.itemId);
    const base = stock?.price > 0 ? stock.price : api.core.ItemDefinition.forId(event.itemId).getValue();
    // Earlier hooks may already have set a free or otherwise customized price.
    if (event.price !== base) return;
    event.price = Math.floor(base * (chestDiscount(event.player) ? 104 : 130) / 100);
  }

  function buybackCulinaromancerChest(event) {
    if (event.currency !== "COINS" || !CHEST_SHOP_NAMES.has(event.shopName) || event.price <= 0) return;
    event.price = Math.floor(event.buyPrice * 40 / 100);
  }

  function handleCulinaromancerChest(event) {
    if (event.objectId !== CULINAROMANCER_CHEST_CELLAR) return false;
    const option = event.definition?.getActions?.()?.[event.clickType - 1];
    if (option === "Bank") {
      event.handled = true;
      event.player.getBank(event.player.getCurrentBankTab()).open();
      return true;
    }
    if (option !== "Buy-food" && option !== "Buy-items") return false;
    event.handled = true;
    const player = event.player;
    if (stage(player) < STAGE_OPENING_COMPLETE) {
      player.sendMessage("You must help the Cook prepare the banquet before using this shop.");
      return true;
    }
    const name = chestShopName(player, option === "Buy-food");
    const shop = api.core.ShopDefinition.all().find(definition => definition.getName() === name);
    if (!shop || !api.core.ShopManager.open(player, shop.getId())) {
      player.sendMessage("This shop is currently unavailable.");
    }
    return true;
  }
  function blockStaticDiningGuests(event) {
    const x = event.location?.getX?.() ?? event.location?.x;
    const y = event.location?.getY?.() ?? event.location?.y;
    if (x >= DINING_DIMENSION.minX && x <= DINING_DIMENSION.maxX && y >= DINING_DIMENSION.minY
      && y <= DINING_DIMENSION.maxY && COUNCIL_SPAWNS.some(({ id }) => id === event.npcId)) event.allow = false;
  }

  function handleAwowogeiDungeon(event) {
    const { player, objectId } = event;
    const option = event.definition?.getActions?.()?.[event.clickType - 1];
    if (objectId === 16061 && option === "Enter" && stage(player) >= STAGE_OPENING_COMPLETE && !hasFlag(player, 128)) {
      event.handled = true;
      if (!equippedMonkey(player, ZOMBIE_GREEGREE_IDS)) {
        require("../QuestRuntime").startTranscript(api, player, NpcIdentifiers.AWOWOGEI,
          "Recipe for Disaster/Freeing King Awowogei",
          "ape-atoll-entering-exiting-the-cave-to-cook-the-snake-standing-on-the-rockets-without-being-a-zombie-monkey");
        return;
      }
      player.setAttribute(AWOWOGEI_STATE_ATTRIBUTE, awowogeiState(player) | 1024);
      // RFD-KingAwowogei tick 4408: through on the click, at the coals' east end, with a box.
      moveTo(player, 3068, 5485, 0);
      player.getPacketSender().sendSound(2489, 1, 0);
      statementBox(player, "You squeeze through the gap.");
      return;
    }
    if (objectId === ObjectIdentifiers.EXIT_15 && option === "Enter" && (awowogeiState(player) & 1024)) {
      event.handled = true;
      if (!isAwowogeiDungeonExit(event) || !inZone(player, AWOWOGEI_HOT_COAL_ROOM)) return;
      if (!equippedMonkey(player, ZOMBIE_GREEGREE_IDS)) {
        require("../QuestRuntime").startTranscript(api, player, NpcIdentifiers.AWOWOGEI,
          "Recipe for Disaster/Freeing King Awowogei",
          "ape-atoll-entering-exiting-the-cave-to-cook-the-snake-standing-on-the-rockets-without-being-a-zombie-monkey");
        return;
      }
      moveTo(player, 2808, 9200, 0);
      player.sendMessage("You squeeze back through the crack into the temple dungeon.");
    }
  }

  function isAwowogeiDungeonExit(event) {
    const at = event.object?.getLocation();
    return event.objectId === ObjectIdentifiers.EXIT_15 && at?.getX() === 3069 && at.getY() === 5485 && at.getZ() === 0;
  }

  function routeAwowogeiDungeonExit(event) {
    const from = event.sourceLocation;
    if (!isAwowogeiDungeonExit(event) || !from || from.x > 3062 || !inZone(event.player, AWOWOGEI_HOT_COAL_ROOM)
      || !(awowogeiState(event.player) & 1024) || !equippedMonkey(event.player, ZOMBIE_GREEGREE_IDS)) return;
    // Cache inviswalls at x3063 block the coals; walk to their edge, then use the existing scripted exit.
    event.destination = { x: 3062, y: 5485, z: 0 };
  }

  /**
   * The inviswalls across the coals (loc 3550 on x3063 and x3064): RFD-KingAwowogei ticks 4416-4421. A zombie
   * walking in from the gap stops on 3064, then is walked four tiles on to 3060, a tile a tick, before the
   * controls come back. The walls stand aside for that player alone while it happens.
   */
  const COAL_WALLS = [3063, 3064].flatMap((x) => [5484, 5485, 5486].map((y) => [x, y]));
  const COAL_CROSSING = new WeakSet();
  function crossAwowogeiCoals({ player, previous, location }) {
    if (!previous || !location || COAL_CROSSING.has(player) || location.getZ() !== 0 || location.getX() !== 3064
      || previous.getX() !== 3065 || location.getY() < 5484 || location.getY() > 5486
      || !inZone(player, AWOWOGEI_HOT_COAL_ROOM) || !(awowogeiState(player) & 1024)
      || !equippedMonkey(player, ZOMBIE_GREEGREE_IDS)) return;
    const { Location, ObjectManager, TaskManager, CountdownTask } = api.core;
    const walls = COAL_WALLS.map(([x, y]) => new Location(x, y, 0));
    COAL_CROSSING.add(player);
    for (const at of walls) ObjectManager.hideMapObjectFor(player, COAL_WALL, at);
    const movement = player.getMovementQueue();
    movement.reset().setBlockMovement(true);
    const release = () => {
      for (const at of walls) ObjectManager.showMapObjectFor(player, COAL_WALL, at);
      movement.setBlockMovement(false);
      COAL_CROSSING.delete(player);
    };
    let steps = 0;
    const step = () => {
      if (player.isRegistered?.() === false || !inZone(player, AWOWOGEI_HOT_COAL_ROOM)) return release();
      if (steps++ === 4) return release();
      movement.stepWhileHeld(-1, 0);
      TaskManager.submit(new CountdownTask(walls, 1, step));
    };
    step();
  }

  function handleAwowogeiSnakePit(event) {
    const { player, objectId } = event;
    if (stage(player) < STAGE_OPENING_COMPLETE || hasFlag(player, 128)) return false;
    const option = event.definition?.getActions?.()?.[event.clickType - 1];
    if (objectId === ObjectIdentifiers.PIT_3 && option === "Enter") {
      event.handled = true;
      // RFD-KingAwowogei ticks 3817-3821: the warning menu, then the pit at 3023,5488.
      require("../QuestRuntime").startTranscript(api, player, NpcIdentifiers.BIG_SNAKE, AWOWOGEI_PAGE, "ape-atoll-snake-dungeon",
        (steps) => JSON.parse(JSON.stringify(steps).replace(/\{"type":"action","text":"The player enters the dungeon\.","id":"4To5Fe"\}/,
          '{"type":"action","action":"recipe-for-disaster:awowogei-snake-pit"}')));
      return true;
    }
    if (objectId === ObjectIdentifiers.ROPE_21 && ["Climb", "Climb-up"].includes(option)
      && inZone(player, AWOWOGEI_SNAKE_HOLE)) {
      event.handled = true;
      // Ladders' rope climb: the climb-up animation, then the move a cycle later.
      // Tick 3960: out on the click, at 2922,2720, with a box.
      api.emitCustomEvent("ladders:climbUp", {
        player,
        destination: new api.core.Location(2922, 2720, 0),
        onArrival: () => statementBox(player, "You climb up the rope and out of the pit."),
      });
      return true;
    }
    return false;
  }

  /**
   * Ladders.plugin.js owns every "Rope" + "Climb" click and registers before the quests, so it
   * claimed the snake pit's exit rope and never reached handleAwowogeiSnakePit. It asks
   * "ladders:climb" whether anyone owns the object first; the pit rope answers with the same handler.
   */
  function claimSnakePitRope(request) {
    if (request.handled || request.objectId !== ObjectIdentifiers.ROPE_21) return;
    const event = { player: request.player, objectId: request.objectId, clickType: request.clickType,
      definition: request.object?.getDefinition?.(), handled: false };
    if (handleAwowogeiSnakePit(event)) request.handled = true;
  }
  /** "Yes, I'm as hard as nails.": into the pit (tick 3821). */
  function handleAwowogeiAction(action) {
    if (action.action !== "recipe-for-disaster:awowogei-snake-pit" || !action.player) return;
    action.handled = true;
    moveTo(action.player, 3023, 5488, 0);
  }

  /**
   * The finish's stage direction "The screen fades to black." (RFD-KingAwowogei ticks 4509-4516):
   * the fade goes out on the continue, comes back in 3 ticks later and the next line shows 3 ticks
   * after that. Message steps show as boxes.
   */
  function handleAwowogeiFinishAction(action) {
    const player = action.player;
    const onPage = action.playing?.page === AWOWOGEI_PAGE || action.pages?.some?.(({ page }) => page === AWOWOGEI_PAGE);
    if (!player || !onPage) return;
    // Every message step on the page is a box live (ticks 641-686, 4496), not a chat line.
    if (action.kind === "message" && !action.box) {
      action.box = { statement: true };
      return;
    }
    if (action.stepId !== "76GU7H") return;
    action.handled = true;
    action.wait = (resume) => {
      AllFreed.fade(player, true);
      AllFreed.later(player, 3, () => {
        AllFreed.fade(player, false);
        AllFreed.later(player, 3, resume);
      });
    };
  }

  /** Lines the all-freed scene holds in the chatbox, with no "Click here to continue". */
  function allFreedHeld(player, show) {
    const { ActionDialogue, DialogueChainBuilder } = api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, { execute: show }, true)));
  }
  function allFreedNpcLine(scene, npc, npcId, name, text, expression, overheads = []) {
    allFreedHeld(scene.owner, () => new api.core.NpcDialogue(0, npcId, text, name, expression).sendHeld(scene.owner));
    overheads.forEach((words, index) => index === 0 ? npc?.forceChat(words) : AllFreed.later(scene, index * 5, () => npc?.forceChat(words)));
  }
  function allFreedPlayerLine(player, text, expression) {
    allFreedHeld(player, () => {
      api.core.PlayerDialogue.send(player, text, expression);
      const continueUid = (217 << 16) | 5;
      player.getPacketSender().sendString("", continueUid).sendInterfaceFlagsRange(continueUid, -1, -1, 0);
    });
  }
  function allFreedCamera(player, move, look, rate, lookRate = rate) {
    const sender = player.getPacketSender();
    if (move) sender.sendCameraMoveTo(move[0], move[1], move[2], { rate, rate2: rate });
    if (look) sender.sendCameraLookAt(look[0], look[1], look[2], { rate: lookRate, rate2: lookRate });
  }
  function allFreedAnim(mobile, id, delay = 0) {
    mobile?.performAnimation(new api.core.Animation(id, delay));
  }

  /**
   * The last council member's scroll closes on Aris restarting time (RFD-KingAwowogei ticks 4532-4632,
   * the eighth rescue): the Culinaromancer wakes, opens his portal and leaves, and the player is put in
   * Lumbridge Castle. Ticks below count from the scroll's close (4532). The first half plays in the
   * frozen copy of the room (this room 24 tiles north), the second in the cache's own room (the same
   * tiles here).
   */
  const ALL_FREED_EXIT = { x: 3211, y: 3223, z: 0 };
  const ALL_FREED_STARTING = new WeakSet();
  function handleAllFreedAction(action) {
    if (action.action !== "recipe-for-disaster:all-freed" || !action.player) return;
    action.handled = true;
    action.end = true;
    startAllFreed(action.player);
  }
  function startAllFreed(player) {
    if (AllFreed.get(player) || ALL_FREED_STARTING.has(player)) return;
    const sender = player.getPacketSender();
    ALL_FREED_STARTING.add(player);
    player.setAttribute(ALL_FREED_EXIT_ATTRIBUTE, [ALL_FREED_EXIT.x, ALL_FREED_EXIT.y, ALL_FREED_EXIT.z]);
    AllFreed.controls(player, true, true);
    AllFreed.hold(player);
    AllFreed.fade(player, true);
    AllFreed.later(player, 3, () => {
      ALL_FREED_STARTING.delete(player);
      if (!inZone(player, DINING_DIMENSION)) {
        // Moved on before the scene opened (a teleport, a death): hand everything back where they are.
        player.setAttribute(ALL_FREED_EXIT_ATTRIBUTE, null);
        AllFreed.fade(player, false);
        AllFreed.controls(player, false);
        closeAllFreedChat(player);
        return;
      }
      for (const npc of COUNCIL_BY_PLAYER.get(player) ?? []) api.removeNpc(npc);
      COUNCIL_BY_PLAYER.delete(player);
      // A window opened over the scroll (Equipment stats) would cover the whole scene; `hold` below puts the chat back.
      sender.sendInterfaceRemoval();
      const scene = AllFreed.open(player, "recipe-for-disaster-all-freed", [[1855, 1870, 5338, 5358, 0]]);
      scene.finished = false;
      AllFreed.controls(player, true, true);
      AllFreed.hideTabs(player);
      AllFreed.hold(player);
      moveTo(player, 1866, 5349, 0);
      let aris = AllFreed.actor(scene, NpcIdentifiers.ARIS_3, [1866, 5351, 0], [1866, 5350]);
      const frozen = AllFreed.actor(scene, NpcIdentifiers.CULINAROMANCER_2, [FEAST_HEAD[0], FEAST_HEAD[1], 0], [1863, 5342]);
      let culinaromancer = null;
      const at = (tick, run) => AllFreed.later(scene, tick - 3, run);
      at(4, () => allFreedCamera(player, [1862, 5346, 300], [1866, 5350, 300], 232));
      at(5, () => {
        AllFreed.fade(player, false);
        allFreedCamera(player, [1861, 5350, 300], null, 1);
        allFreedNpcLine(scene, aris, NpcIdentifiers.ARIS_3, "Aris",
          "Now you've freed them all, I'll restart time so you can<br>deal with the culinaromancer.", 591,
          ["Now you've freed them all,", "I'll restart time so you can", "deal with the", "culinaromancer."]);
      });
      at(25, () => {
        allFreedPlayerLine(player, "If you're sure...", 592);
        player.forceChat("If you're sure...");
      });
      at(29, () => AllFreed.walk(aris, [1865, 5350, 0]));
      at(30, () => allFreedCamera(player, [1863, 5353, 375], [1863, 5341, 300], 232));
      at(31, () => {
        aris?.forceChat("TEMPUS PROCEDIT!");
        allFreedAnim(aris, 710);
        sender.sendSound(152, 1, 0);
      });
      at(32, () => {
        allFreedNpcLine(scene, aris, NpcIdentifiers.ARIS_3, "Aris", "TEMPUS PROCEDIT!", 614);
        allFreedCamera(player, [1863, 5345, 375], null, 4);
      });
      at(35, () => {
        AllFreed.hold(player);
        AllFreed.fade(player, true, 15, 255, 0xffffff);
        sender.sendSound(1039, 1, 0);
      });
      at(37, () => {
        moveTo(player, 1866, 5349, 0);
        AllFreed.removeActor(scene, aris);
        AllFreed.removeActor(scene, frozen);
        hideFrozenRoom(player);
        aris = AllFreed.actor(scene, NpcIdentifiers.ARIS_3, [1865, 5344, 0], [1864, 5343]);
        culinaromancer = AllFreed.actor(scene, NpcIdentifiers.CULINAROMANCER, [FEAST_HEAD[0], FEAST_HEAD[1], 0], [1863, 5342]);
        allFreedAnim(culinaromancer, 3364);
        // Every guest's empty chair, as live places them for this half too (RFD-KingAwowogei ticks 4535 and 4569).
        for (const chair of emptyChairs(player)) AllFreed.loc(scene, chair, 0);
        sender.sendCameraReset();
      });
      at(38, () => allFreedCamera(player, [1863, 5345, 300], [1863, 5341, 300], 232));
      at(39, () => {
        AllFreed.fade(player, false, 50, 255, 0xffffff);
        sender.sendSound(1039, 1, 0);
      });
      at(41, () => {
        culinaromancer?.performGraphic(new api.core.Graphic(245, 0, 124));
        allFreedAnim(culinaromancer, 3366);
        sender.sendSound(2727, 1, 0);
      });
      at(42, () => allFreedNpcLine(scene, culinaromancer, NpcIdentifiers.CULINAROMANCER, "Culinaromancer", "What was that?", 575, ["What was that?"]));
      at(46, () => {
        allFreedNpcLine(scene, aris, NpcIdentifiers.ARIS_3, "Aris", "We have broken your feeble spell! Begone!", 606,
          ["We have broken your", "feeble spell! Begone!"]);
        allFreedAnim(culinaromancer, -1);
        allFreedCamera(player, [1862, 5347, 300], [1865, 5343, 300], 232);
      });
      at(56, () => {
        allFreedNpcLine(scene, culinaromancer, NpcIdentifiers.CULINAROMANCER, "Culinaromancer", "You DARED to meddle?", 614, ["You DARED to meddle?"]);
        allFreedAnim(culinaromancer, 859, 30);
        allFreedCamera(player, null, [1863, 5345, 300], 3);
      });
      at(61, () => allFreedNpcLine(scene, culinaromancer, NpcIdentifiers.CULINAROMANCER, "Culinaromancer",
        "But you cannot defeat me! I'LL BE BACK!", 606, ["But you cannot defeat me!", "I'LL BE BACK!"]));
      at(71, () => {
        allFreedAnim(culinaromancer, 714);
        AllFreed.loc(scene, { id: ObjectIdentifiers.PORTAL_37, x: FEAST_HEAD[0], y: FEAST_HEAD[1] }, 0);
        allFreedCamera(player, [1862, 5344, 300], null, 2);
        sender.sendSoundEffect(1595, 3, 0, 1);
      });
      at(72, () => AllFreed.walk(aris, [1866, 5347, 0]));
      at(74, () => {
        AllFreed.removeActor(scene, culinaromancer);
        allFreedCamera(player, [1862, 5348, 300], [1866, 5348, 300], 232);
        allFreedPlayerLine(player, "Hooray - he's gone!", 567);
      });
      at(78, () => allFreedNpcLine(scene, aris, NpcIdentifiers.ARIS_3, "Aris",
        "One day he'll return. You must go through the portal<br>and finish him off.", 612,
        ["One day he'll return. You", "must go through the portal", "and finish him off."]));
      at(93, () => {
        AllFreed.hold(player);
        AllFreed.fade(player, true);
      });
      at(96, () => {
        scene.finished = true;
        player.setAttribute(ALL_FREED_EXIT_ATTRIBUTE, null);
        AllFreed.end(player, false, { release: false });
        moveTo(player, ALL_FREED_EXIT.x, ALL_FREED_EXIT.y, ALL_FREED_EXIT.z);
        AllFreed.hold(player);
        AllFreed.later(player, 4, () => {
          AllFreed.fade(player, false);
          AllFreed.controls(player, false);
          sender.sendCameraReset();
          AllFreed.restoreTabs(player);
          closeAllFreedChat(player);
        });
      });
    });
  }
  function closeAllFreedChat(player) {
    player.getPacketSender().sendInterfaceRemoval();
    player.getDialogueManager().reset();
  }
  /** A scene cut short (a logout, a death) still leaves the player where the scene ends. */
  function allFreedEnded(player, scene, logout) {
    if (scene.finished) return;
    AllFreed.closeFade(player);
    AllFreed.restoreTabs(player);
    // A logout keeps the exit attribute: the login puts the player there (recoverAwowogei).
    if (logout) return;
    player.setAttribute(ALL_FREED_EXIT_ATTRIBUTE, null);
    closeAllFreedChat(player);
    moveTo(player, ALL_FREED_EXIT.x, ALL_FREED_EXIT.y, ALL_FREED_EXIT.z);
  }
  /**
   * On login: a snake left on the hot rock by a logout comes back raw, and a player saved during the
   * all-freed scene (a logout, or the server stopping) stands at its exit.
   */
  function recoverAwowogei(player) {
    if (player.getAttribute(AWOWOGEI_COOKING_ATTRIBUTE)) {
      player.setAttribute(AWOWOGEI_COOKING_ATTRIBUTE, null);
      const { Item, ItemOnGroundManager } = api.core;
      if (hasSpace(player)) player.getInventory().adds(ItemIdentifiers.RAW_STUFFED_SNAKE, 1);
      else ItemOnGroundManager.registerLocation(player, new Item(ItemIdentifiers.RAW_STUFFED_SNAKE, 1), player.getLocation());
    }
    const exit = player.getAttribute(ALL_FREED_EXIT_ATTRIBUTE);
    if (Array.isArray(exit) && !AllFreed.get(player)) {
      player.setAttribute(ALL_FREED_EXIT_ATTRIBUTE, null);
      player.moveTo(new api.core.Location(...exit));
    }
  }

  function statementBox(player, text) {
    const { DialogueChainBuilder, StatementDialogue } = api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)));
  }


  /**
   * RFD-KingAwowogei ticks 3884, 3956: once the monkeys have told the recipe, every big snake killed
   * drops a snake corpse at its feet, and the first sets hundred_ilm_snake. Before, bones only (Wiki).
   */
  function handleBigSnakeDeath(event) {
    const player = event?.killer?.isPlayer?.() ? event.killer : null;
    if (!player || event.npcId !== NpcIdentifiers.BIG_SNAKE || stage(player) < STAGE_OPENING_COMPLETE
      || hasFlag(player, 128) || awowogeiQuestStage(player) < 20) return;
    // An old save's half-stuffed corpse that is gone no longer counts its filling (see the stuffing).
    if (!owns(player, ItemIdentifiers.SNAKE_CORPSE)) player.setAttribute(AWOWOGEI_STUFFING_ATTRIBUTE, 0);
    setAwowogeiBits(player, AWOWOGEI_SNAKE_FOUND);
    const { ItemOnGroundManager, Item } = api.core;
    const at = event.npc?.getLocation?.() ?? player.getLocation();
    ItemOnGroundManager.registerLocation(player, new Item(ItemIdentifiers.SNAKE_CORPSE, 1), at, event.npc?.getPrivateArea?.());
  }

  /** The drop table's "Always" corpse is the one handleBigSnakeDeath gives; left in, a kill drops two (#8321). */
  function stripBigSnakeCorpse({ npcId, drops }) {
    if (npcId !== NpcIdentifiers.BIG_SNAKE) return;
    const index = drops.findIndex((drop) => drop.itemId === ItemIdentifiers.SNAKE_CORPSE);
    if (index >= 0) drops.splice(index, 1);
  }

  function refuseHotCake(event) {
    if (event.npcId !== NpcIdentifiers.MOUNTAIN_DWARF
      || event.itemId !== ItemIdentifiers.DWARVEN_ROCK_CAKE || stage(event.player) < STAGE_OPENING_COMPLETE) return;
    event.handled = true;
    // Ice gloves cool the cake as it is taken from Rohak's table (takeDwarfCake), not here.
    require("../QuestRuntime").startTranscript(api, event.player, NpcIdentifiers.ARIS_3, DWARF_PAGE,
      "getting-the-recipe-attempting-to-free-the-dwarf-with-a-hot-rock-cake");
  }

  function coolCakeAfterIcefiend(event) {
    const { killer, npcId } = event;
    if (!killer?.isPlayer?.() || ![NpcIdentifiers.ICEFIEND, NpcIdentifiers.ICEFIEND_2, NpcIdentifiers.ICEFIEND_3].includes(npcId)
      || !has(killer, ItemIdentifiers.DWARVEN_ROCK_CAKE)) return;
    killer.getInventory().deleteNumber(ItemIdentifiers.DWARVEN_ROCK_CAKE, 1);
    addItem(killer, ItemIdentifiers.DWARVEN_ROCK_CAKE_2);
    require("../QuestRuntime").startTranscript(api, killer, npcId, DWARF_PAGE,
      "getting-the-recipe-cooling-the-rock-cake-by-killing-an-icefiend");
  }

  function handleStageChanged({ player, key }) {
    if (key === QUEST) {
      syncRescueQuestVarbits(player);
    }
  }

  function handleLogout({ player }) {
    if (player) {
      FEAST_STARTING.delete(player);
      Feast.end(player, true);
      Feast.cancel(player);
      hideFrozenRoom(player);
      for (const npc of [...(COUNCIL_BY_PLAYER.get(player) ?? []), EVIL_CHICKEN_BY_PLAYER.get(player)]) if (npc) api.removeNpc(npc);
      COUNCIL_BY_PLAYER.delete(player);
      EVIL_CHICKEN_BY_PLAYER.delete(player);
      KKlik.logout(player);
      Culinaromancer.logout(player);
    }
  }

  // Native child display names are supplied by the shared journal runtime. The
  // existing stage readers also recover legacy saves and completed rescue flags.
  const rescueJournals = require("../data/recipe-for-disaster-journals");
  const journalStages = new Map([
    ["Mountain Dwarf", dwarfQuestStage], ["Wartface & Bentnoze", goblinQuestStage],
    ["Pirate Pete", pirateQuestStage], ["Lumbridge Guide", guideQuestStage],
    ["Evil Dave", player => Math.max(daveQuestStage(player), (Number(player.getAttribute(DAVE_STATE_ATTRIBUTE)) & 2) ? 3 : 0)], ["Skrach Uglogwee", skrachQuestStage],
    ["Sir Amik Varze", amikQuestStage], ["King Awowogei", awowogeiQuestStage],
  ]);

  // Authored summary: https://oldschool.runescape.wiki/w/Special:PermanentLink/15263687
  function openingJournal(player) {
    if (stage(player) >= STAGE_OPENING_COMPLETE) {
      return ["<str>I helped the Cook prepare the banquet for the Lumbridge council.</str>", "", "<col=ff0000>QUEST COMPLETE!</col>"];
    }
    if (stage(player) < STAGE_STARTED) {
      return ["I can start this quest by talking to the Cook in the kitchen of Lumbridge Castle."];
    }
    const ingredients = [
      [ItemIdentifiers.EYE_OF_NEWT, "an eye of newt"],
      [ItemIdentifiers.GREENMANS_ALE, "a glass of greenman's ale"],
      [ItemIdentifiers.ROTTEN_TOMATO, "a rotten tomato"],
      [ItemIdentifiers.DIRTY_BLAST, "a Dirty Blast, made from a freshly mixed fruit blast and ashes"],
    ];
    const lines = ["The Cook is preparing a banquet for the Lumbridge council.", "I need to bring him:"];
    for (const [id, name] of ingredients) lines.push(has(player, id) ? `<str>${name}</str>` : `<col=800000>${name}</col>`);
    if (ingredients.every(([id]) => has(player, id))) lines.push("", "I have all the ingredients. I should return to the Cook.");
    return lines;
  }

  // Aris's portal direction: https://oldschool.runescape.wiki/w/Special:PermanentLink/15354817
  function finaleJournal(player) {
    if (quest.isComplete(player)) return ["<str>I freed the Lumbridge council and defeated the Culinaromancer.</str>", "", "<col=ff0000>QUEST COMPLETE!</col>"];
    if (stage(player) < STAGE_OPENING_COMPLETE) return ["I must help the Cook prepare the banquet before I can face the Culinaromancer."];
    if (player.getAttribute(FEAST_PENDING_ATTRIBUTE)) return ["I should enter the dining room in Lumbridge Castle to attend the banquet."];
    if (flags(player) !== ALL_RESCUES) {
      const remaining = [...journalStages.keys()].filter((name) => !councilMemberFreed(player, name)).length;
      if (remaining === 0) {
        // Old saves can have completed numeric child stages without rescue flags.
        // Report those journals honestly without opening a mechanically gated portal.
        return ["All eight council members' rescue journals are complete.", "", "I still need to finish the council's rescue at the banquet before I can follow the Culinaromancer through the portal."];
      }
      return ["Aris has protected the council from the Culinaromancer by freezing time.", "", `I still need to free ${remaining} council member${remaining === 1 ? "" : "s"}. I should inspect the guests in the dining room to learn how to help them.`];
    }
    if (canBeginFinale(player)) return portalJournal();
    const lines = ["<str>I freed all eight members of the Lumbridge council.</str>", ""];
    if (!canBeginFinale(player)) {
      lines.push("Before I can follow the Culinaromancer through the portal, I need:");
      if ((Number(player.getAttribute(QUEST_POINTS_ATTRIBUTE)) || 0) < 175) lines.push("<col=800000>175 quest points</col>");
      if (!completedQuest(player, "desert_treasure_i")) lines.push("<col=800000>Desert Treasure I completed</col>");
      if (!completedQuest(player, "horror_from_the_deep")) lines.push("<col=800000>Horror from the Deep completed</col>");
      return lines;
    }
    return lines;
  }

  /** RFD-Finish tick 354: the journal as live writes it from the council's rescue until the quest is done. */
  function portalJournal() {
    return Object.assign([
      "<str>I spoke to the Cook in Lumbridge, who asked for my help again",
      "<str>in preparing a feast for some very important visitors to the",
      "<str>castle.",
      "<str>He needed a 'Dirty Blast', some greenman's ale, a rotten",
      "<str>tomato and an eye of newt for the feast.",
      "<str>I brought all of the ingredients to him, and he rewarded me",
      "<str>with some cooking experience!",
      "<str>Intrigued by his description of the Centennial feast, I entered",
      "<str>the dining room, where an evil magician from the past",
      "<str>appeared, and threatened to kill the entire council!",
      "",
      "<str>Luckily, Aris from Varrock showed up in the nick of time, and",
      "<str>cast a spell to freeze him in his tracks, giving me the time to",
      "<str>hunt down some special recipes that would protect the council",
      "<str>members from his magic.",
      "<str>With the council members immune to his magic, Aris removed",
      "<str>her time spell, so that I could defeat the Culinaromancer once",
      "<str>and for all.",
      "<str>Before I could attack him though, he jumped into a magic",
      "<str>portal and escaped!",
      "@qj_normal@I should follow the @qj_highlight@Culinaromancer@qj_normal@ into the @qj_highlight@portal@qj_normal@ and put an",
      "@qj_highlight@@qj_normal@end to his schemes once and for all!",
    ], { wrapped: true });
  }

  /** recipe_for_disaster_subquests: draws the eight portraits, named by enum 1540, in journalStages' order. */
  const SCRIPT_COUNCIL_PORTRAITS = 3757;
  function councilMemberFreed(player, name) {
    const steps = rescueJournals[name];
    return journalStages.get(name)(player) >= steps[steps.length - 1][0];
  }
  /**
   * From the feast until the last guest is freed, the quest's own row opens the council's portraits and a click
   * opens that guest's journal (RFD-Start ticks 1022-1056 and 1186-1216, RFD-MountainDwarf ticks 296-310). With all
   * eight freed it is text again (RFD-Finish tick 63).
   */
  function councilSelector(player, _quest, { row }) {
    if (row.displayname?.[0] !== "Recipe for Disaster") return null;
    if (stage(player) < STAGE_OPENING_COMPLETE || quest.isComplete(player)
      || player.getAttribute(FEAST_PENDING_ATTRIBUTE)) return null;
    const names = [...journalStages.keys()];
    if (names.every((name) => councilMemberFreed(player, name))) return null;
    return { script: SCRIPT_COUNCIL_PORTRAITS, rows: names.map((name) => `Recipe for Disaster - ${name}`) };
  }

  /** Between the hand-in and the feast (rsprox 241/911429 tick 249). */
  function feastJournal() {
    return Object.assign([
      "<str>I spoke to the Cook in Lumbridge, who asked for my help again",
      "<str>in preparing a feast for some very important visitors to the",
      "<str>castle.",
      "<str>He needed a 'Dirty Blast', a greenman's ale, a rotten tomato",
      "<str>and an eye of newt for the feast.",
      "<str>I brought all of the ingredients to him and he rewarded me with",
      "<str>some cooking experience!",
      "@qj_normal@I should go into the @qj_highlight@Dining Room@qj_normal@ next to the kitchen and see",
      "@qj_normal@what this @qj_highlight@Feast@qj_normal@ he was telling me about is like!",
    ], { wrapped: true });
  }

  function councilJournal(player) {
    if (flags(player) === ALL_RESCUES && canBeginFinale(player)) return portalJournal();
    if (player.getAttribute(FEAST_PENDING_ATTRIBUTE) && !quest.isComplete(player)) return feastJournal();
    const guidance = finaleJournal(player);
    // Ours, once every guest is freed but the finale can't begin yet; until then the journal is live's
    // portraits (councilSelector). Use the same completion as each child and the remaining count.
    const members = [...journalStages.keys()].map((name) => {
      const complete = councilMemberFreed(player, name);
      const label = name === "Wartface & Bentnoze" ? "Goblin generals (Wartface & Bentnoze)" : name;
      const line = `${label}: ${complete ? "rescue complete" : "still needs rescuing"}.`;
      return complete ? `<str>${line}</str>` : line;
    });
    return ["Council members:", ...members, "", ...guidance];
  }

  // Like Vampyre Slayer's journal, prose is split across the native fixed-height
  // line widgets. Whole-line colour/strike tags are repeated on continuation lines.
  function wrapJournalLine(text) {
    const match = /^(<(?:str|col=[^>]+)>)(.*)(<\/(?:str|col)>)$/.exec(text);
    const plain = match ? match[2] : text;
    const lines = [];
    let line = "";
    for (const word of plain.split(" ")) {
      if (line && line.length + 1 + word.length > 58) { lines.push(line); line = word; }
      else line = line ? `${line} ${word}` : word;
    }
    lines.push(line);
    return match ? lines.map(value => `${match[1]}${value}${match[3]}`) : lines;
  }

  /**
   * The Mountain Dwarf's journal as live writes it (RFD-MountainDwarf tick 1097, at stage 40): each step done is a
   * struck line, the ingredients are listed, then the next thing to do. Live's lines for the other stages' next
   * step were not recorded, so those (marked) are ours.
   */
  function dwarfJournal(player) {
    const progress = dwarfQuestStage(player);
    const done = progress >= 60;
    const strike = (text) => `<str>${text}</str>`;
    const lines = [];
    const todo = (...next) => lines.push(...next.map((text) => `<col=000080>${text}`));
    const intro = ["I have to free the Mountain Dwarf!", "I should inspect his frozen self in the Lumbridge Castle Dining room."];
    if (progress < 10) {
      todo(intro[0], "I should inspect his frozen self in the Lumbridge Castle", "Dining room.");
      return lines;
    }
    lines.push(...intro.map(strike), strike("I have completed the Fishing Contest quest!"));
    if (progress >= 20) lines.push(strike("I have spoken to the dwarf's Dad in the tunnel under the mountain."));
    if (dwarfState(player) & DWARF_BEER_KNOWN || done) lines.push(strike("I know how to make Golden Asgarnian Ale."));
    if (progress >= 30) lines.push(strike("Rohak has agreed to make the rock cake for a fee."));
    if (progress >= 40) {
      lines.push(strike("I have paid Rohak his fee and need to gather ingredients for the rock cake."));
      for (const [id, name] of [[ItemIdentifiers.POT_OF_FLOUR, "Pot of flour"], [ItemIdentifiers.EGG, "Egg"],
        [ItemIdentifiers.BOWL_OF_WATER, "Bowl of water"], [ItemIdentifiers.BUCKET_OF_MILK, "Bucket of milk"]]) {
        lines.push(progress >= 50 || has(player, id) ? strike(name) : `<col=800000>${name}`);
      }
    }
    if (done) {
      lines.push(strike("Rohak baked me a rock cake and I used it to free the Mountain Dwarf."), "", "<col=ff0000>QUEST COMPLETE!</col>"); // ours
    } else if (progress >= 50) {
      todo("I need to cool Rohak's hot rock cake, then use it", "on the Mountain Dwarf in the dining room."); // ours
    } else if (progress >= 40) {
      lines.push("<col=000080>I should take the ingredients to", "<col=800000>Rohak<col=000080> beneath the mountain.");
    } else if (progress >= 30) {
      todo("I should ask Rohak how much he wants for the rock cake."); // ours
    } else if (progress >= 20) {
      todo("I need to get Rohak drunk enough to bake me his rock cakes."); // ours
    } else {
      todo("I should find the dwarf's father in the tunnel under", "White Wolf Mountain."); // ours
    }
    return lines;
  }

  /**
   * King Awowogei's journal as live writes it (RFD-KingAwowogei tick 4229, at stage 20 with all three
   * ingredients found): each step done is struck, then the recipe and its ingredients. Live's lines for
   * the other stages were not recorded, so those (marked) are ours.
   */
  function awowogeiJournal(player) {
    const progress = awowogeiQuestStage(player);
    const state = awowogeiState(player);
    const lines = [];
    // Live writes @qj_normal@ / @qj_highlight@; they are sent as the navy and dark red they stand for.
    const step = (done, ...text) => lines.push(...text.map((value) => done ? `<str>${value}` : value));
    if (progress < 5) {
      step(false, "I need to inspect King Awowogei in the Lumbridge Castle", "Dining room."); // ours
      return lines;
    }
    step(progress >= 10, "Aris has told me to find the King Awowogei and find out his", "favourite food.");
    if (progress >= 10) step(progress >= 20, "King Awowogei will not tell me his favourite food. He mentioned", "that three Monkeys know.");
    if (progress >= 20) {
      lines.push("<col=800000>Mizaru, Kikazaru & Iwazaru</col> said I need to prepare a Giant",
        "Snake, stuffed with a Banana and Monkey nut paste.", "The ingredients I need are:");
      const got = progress >= 30;
      for (const [flag, name] of [[AWOWOGEI_RED_TREE_FOUND, "1 Red Banana"], [AWOWOGEI_TCHIKI_TAKEN, "Tchiki Monkey Nuts"],
        [AWOWOGEI_SNAKE_FOUND, "Giant Snake"]]) {
        lines.push(got || state & flag ? `<str>${name}` : `<col=800000>${name}`); // unstruck colour ours
      }
    }
    if (progress >= 50) lines.push("<str>I freed King Awowogei with a roasted stuffed snake.", "", "<col=ff0000>QUEST COMPLETE!</col>"); // ours
    else if (progress >= 40) step(false, "I need to use the cooked stuffed snake on King", "Awowogei in the dining room."); // ours
    else if (progress >= 30 && !owns(player, ItemIdentifiers.RAW_STUFFED_SNAKE) && !player.getAttribute(AWOWOGEI_COOKING_ATTRIBUTE)) {
      // After a burn (or a lost snake) with none left to cook: another has to be stuffed. Ours.
      step(false, "I need to stuff another Giant Snake with a sliced Red", "Banana and Tchiki Monkey nut paste.");
    } else if (progress >= 30) step(false, "I need to cook the stuffed snake on the hot rocks in", "the Ape Atoll dungeon."); // ours
    return lines;
  }

  function amikJournalDetails(player) {
    if (has(player, ItemIdentifiers.BRULEE_SUPREME)) return ["I need to use the creme brulee supreme on Sir Amik Varze in the dining room."];
    if (has(player, ItemIdentifiers.BRULEE_3)) return ["My brulee is ready to flambe. I need to rub a dragon token and ask the dragon to help."];
    const lines = [];
    if (!player.getAttribute(AMIK_WOM_BRIEFED_ATTRIBUTE)) lines.push("I should ask the Wise Old Man about the Evil Chicken.");
    else if (!player.getAttribute(AMIK_CHICKEN_DEAD_ATTRIBUTE)) lines.push("I should offer raw chicken at the chicken shrine in Zanaris and defeat the Evil Chicken for its egg.");
    else lines.push("<str>I defeated the Evil Chicken.</str>");
    if (player.getAttribute(AMIK_DRAGON_DROP_ATTRIBUTE)) lines.push("I obtained a dragon token. I can use it to summon a dragon to flambe the prepared brulee.");
    else lines.push("I need to kill a black dragon in the Evil Chicken's Lair to obtain a dragon token.");
    return lines;
  }

  /**
   * The Lumbridge Guide's own journal, laid out as live sends it (RFD-LumbridgeGuide ticks 1624, 1920, 2017);
   * already split into lines. Stage 1, a quiz still owed for the egg or milk, and stage 5 are ours, in the
   * same form (not recorded).
   */
  function guideJournal(player) {
    const progress = guideQuestStage(player);
    const state = Number(player.getAttribute(GUIDE_STATE_ATTRIBUTE)) || 0;
    const lines = progress >= 2 ? ["<str>I agreed to make a Cake of Guidance for the Lumbridge Guide.",
      "<str>Traiborn told me I need to enchant ingredients with knowledge", "<str>to make the cake."]
      : ["<str>I agreed to make a Cake of Guidance for the Lumbridge Guide.",
        "@qj_normal@I should speak to @qj_highlight@Traiborn @qj_normal@in the @qj_highlight@Wizards' Tower@qj_normal@."];
    if (progress === 2) {
      const done = { 1: "an egg", 2: "the milk", 4: "the flour" };
      for (const bit of [1, 2, 4]) {
        if (state & bit) lines.push(`<str>I successfully enchanted ${done[bit]} (Traiborn is looking after it`, "<str>for me).");
      }
      const owed = { 1: "an @qj_highlight@egg.", 2: "a @qj_highlight@bucket of milk.", 4: "a @qj_highlight@pot of flour." };
      for (const bit of [1, 2, 4]) {
        if (!(state & bit)) lines.push(`@qj_normal@I must bring @qj_highlight@Traiborn @qj_normal@${owed[bit]}`);
      }
    }
    if (progress >= 3) {
      lines.push("<str>I successfully enchanted the three ingredients. (Traiborn is", "<str>looking after them for me)");
    }
    if (progress === 3) {
      lines.push("@qj_normal@I have got the @qj_highlight@enchanted ingredients @qj_normal@from @qj_highlight@Traiborn @qj_normal@and must",
        "@qj_highlight@@qj_normal@make a @qj_highlight@Cake of Guidance @qj_normal@with them.");
    }
    if (progress >= 4) lines.push("<str>I made the Cake of Guidance.");
    if (progress === 4) {
      lines.push("@qj_normal@I must give the Cake of Guidance to the @qj_highlight@Lumbridge Guide @qj_normal@ in",
        "@qj_normal@@qj_highlight@@qj_highlight@Lumbridge Castle.");
    }
    if (progress >= 5) lines.push("<str>I freed the Lumbridge Guide with a Cake of Guidance.", "", "<col=ff0000>QUEST COMPLETE!</col>");
    return Object.assign(lines, { wrapped: true });
  }

  function journalProgress(player, context) {
    const name = context?.row?.displayname?.[0];
    const child = name?.startsWith("Recipe for Disaster - ") ? name.slice("Recipe for Disaster - ".length) : null;
    if (stage(player) === 0 && child && journalStages.has(child)) {
      return [`I can start this quest by inspecting ${child === "Wartface & Bentnoze" ? "the goblin generals" : child} in the Lumbridge Castle dining room after helping the Cook prepare the banquet.`];
    }
    if (stage(player) === 0 && child === "Culinaromancer") {
      return ["I can start this quest by helping the Cook in Lumbridge Castle, then freeing all eight council members before facing the Culinaromancer."];
    }
    if (child === "Another Cook's Quest") return openingJournal(player);
    const readStage = journalStages.get(child);
    if (readStage) {
      if (stage(player) < STAGE_OPENING_COMPLETE) return ["I must help the Cook prepare the banquet before I can rescue the council members."];
      if (player.getAttribute(FEAST_PENDING_ATTRIBUTE)) return ["I should enter the dining room in Lumbridge Castle to attend the banquet."];
      if (child === "Mountain Dwarf") return dwarfJournal(player);
      if (child === "King Awowogei") return awowogeiJournal(player);
      const progress = readStage(player);
      if (child === "Lumbridge Guide" && progress >= 1) return guideJournal(player);
      const steps = rescueJournals[child];
      if (child === "Skrach Uglogwee") return skrachJournal(progress, steps);
      const current = steps.filter(([value]) => value <= progress).pop() ?? steps[0];
      const complete = progress >= steps[steps.length - 1][0];
      // Supply-gathering stages can advance independently: lower numbers do not
      // prove that every earlier objective was completed.
      const lines = [complete ? `<str>${current[1]}</str>` : current[1]];
      if (!complete && child === "Sir Amik Varze" && progress >= 10) lines.push("", ...amikJournalDetails(player));
      if (complete) lines.push("", "<col=ff0000>QUEST COMPLETE!</col>");
      return lines;
    }
    if (child === "Culinaromancer") return finaleJournal(player);
    if (stage(player) >= STAGE_OPENING_COMPLETE) return councilJournal(player);
    return openingJournal(player);
  }

  /**
   * Skrach's journal is a log (RFD-SkrachUglogwee): every step's line so far, the latest ones as they are and the
   * earlier ones struck through. An entry's `until` drops it from that step on; `struck` always strikes it.
   */
  function skrachJournal(progress, steps) {
    const complete = progress >= steps[steps.length - 1][0];
    const shown = steps.filter(([value, , options]) => value <= progress && !(options?.until <= progress));
    const latest = shown.length ? shown[shown.length - 1][0] : 0;
    const lines = shown.map(([value, text, options]) =>
      complete || value < latest || options?.struck ? `<str>${text}</str>` : text);
    if (complete) lines.push("", "<col=ff0000>QUEST COMPLETE!</col>");
    return lines;
  }

  function buildJournal(player, _quest, context) {
    const lines = journalProgress(player, context);
    return lines.wrapped ? lines : lines.flatMap(wrapJournalLine);
  }

  function syncQuestState({ player }) {
    recoverOpeningFeast(player);
    Guide.recover(player);
    GoblinCook.recover(player);
    KKlik.recover(player);
    migrateAmikSave(player);
    recoverAwowogei(player);
    if (player.getAttribute(FEAST_PENDING_ATTRIBUTE) && inZone(player, DINING_DIMENSION) && !Feast.get(player)) {
      moveTo(player, DINING_EXIT.x, DINING_EXIT.y, DINING_EXIT.z);
    }
    ensureOgreBoatTalkActions();
    handlePirateLogin({ player });
    syncRescueQuestVarbits(player);
    resumeDwarf(player);
    syncDwarfQuestVarbits(player);
    startDwarfSobering(player);
    spawnCouncil(player);
    Culinaromancer.recover(player);
  }

  api.persistAttribute(FLAGS_ATTRIBUTE);
  api.persistAttribute(FEAST_PENDING_ATTRIBUTE, false);
  api.persistAttribute(FEAST_SEEN_ATTRIBUTE, false);
  api.persistAttribute(TIMEBUBBLE_ATTRIBUTE, false);
  api.persistAttribute(PIRATE_ATTRIBUTE);
  api.persistAttribute(PIRATE_HIDES_ATTRIBUTE);
  api.persistAttribute(PIRATE_STAGE_ATTRIBUTE, 0);
  api.persistAttribute(PIRATE_FIRST_DIVE_ATTRIBUTE, false);
  api.persistAttribute(PIRATE_ROCKS_ATTRIBUTE, 0);
  api.persistAttribute(PIRATE_FLOOR_ATTRIBUTE, false);
  api.persistAttribute(GOBLIN_STATE_ATTRIBUTE);
  api.persistAttribute(GOBLIN_STAGE_ATTRIBUTE, 0);
  api.persistAttribute(DWARF_STATE_ATTRIBUTE);
  api.persistAttribute(DWARF_STAGE_ATTRIBUTE, 0);
  api.persistAttribute(GUIDE_STATE_ATTRIBUTE);
  api.persistAttribute(GUIDE_STAGE_ATTRIBUTE, 0);
  api.persistAttribute(GUIDE_QUIZ_ATTRIBUTE, null);
  api.persistAttribute(GUIDE_VISION_EXIT_ATTRIBUTE, null, { boundToPlace: true });
  api.persistAttribute(DAVE_STATE_ATTRIBUTE);
  api.persistAttribute(DAVE_STAGE_ATTRIBUTE, 0);
  api.persistAttribute(DAVE_RECIPE_ATTRIBUTE);
  api.persistAttribute(DAVE_STEW_ATTRIBUTE);
  api.persistAttribute(SKRACH_STATE_ATTRIBUTE);
  api.persistAttribute(SKRACH_STAGE_ATTRIBUTE, 0);
  api.persistAttribute(SKRACH_PROGRESS_ATTRIBUTE, 0);
  api.persistAttribute(AWOWOGEI_STATE_ATTRIBUTE);
  api.persistAttribute(AWOWOGEI_STAGE_ATTRIBUTE, 0);
  api.persistAttribute(AWOWOGEI_COOKING_ATTRIBUTE, null);
  api.persistAttribute(ALL_FREED_EXIT_ATTRIBUTE, null, { boundToPlace: true });
  api.persistAttribute(AWOWOGEI_STUFFING_ATTRIBUTE, 0);
  api.persistAttribute(AMIK_STATE_ATTRIBUTE);
  api.persistAttribute(AMIK_STAGE_ATTRIBUTE, 0);
  api.persistAttribute(AMIK_DRAGON_DROP_ATTRIBUTE, false);
  api.persistAttribute(AMIK_CHICKEN_DEAD_ATTRIBUTE, false);
  api.persistAttribute(AMIK_WOM_BRIEFED_ATTRIBUTE, 0);
  api.persistAttribute(AMIK_THINGS_DONE_ATTRIBUTE, 0);
  api.persistAttribute(FINAL_FIGHT_ATTRIBUTE);
  api.persistAttribute(FINAL_BOSS_DEFEATED_ATTRIBUTE);
  quest = registerQuest(api, {
    combatNpcIds: () => [...FINAL_NPCS, NpcIdentifiers.JUBBLY_BIRD, NpcIdentifiers.EVIL_CHICKEN],
    key: QUEST,
    name: "Recipe for Disaster",
    varpId: VARP_RFD,
    varbitId: VARBIT_RFD,
    varbitValue: mainQuestValue,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    xpRewards: [],
    rewardItemId: ItemIdentifiers.ANTIQUE_LAMP_3,
    rewardItemLabel: "Antique lamp (20,000 XP in a skill of level 50 or higher)",
    otherRewards: ["Access to the Culinaromancer's Chest", "Ability to buy Barrows gloves"],
    // RFD-Finish tick 2378: the lamp at zoom 400 and 77,128, and live's four lines.
    rewardText: ["1 Quest Point", "An Antique Lamp", "Full Culinaromancer's", "Chest Access"],
    scrollItemZoom: 400,
    scrollItemPosition: [77, 128],
    buildJournal,
    journalSelector: councilSelector,
  });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("recipe-for-disaster:subquests", answerSubquests);
  api.onCustomEvent("npc-dialogue:hook", handleHook);
  api.onCustomEvent("npc-dialogue:line", handleStartLine);
  api.onCustomEvent("recipe-for-disaster:rescue-status", handleRescueStatusQuery);
  api.onCustomEvent("recipe-for-disaster:breadcrumbs", handleBreadcrumbsQuery);
  api.onCustomEvent("recipe-for-disaster:complete-rescue", handleCompleteRescue);
  api.onCustomEvent("npc-drops:quest-item", handleAmikQuestItemDrop);
  api.onCustomEvent("npc-dialogue:action", KKlik.handleAction);
  api.onCustomEvent("npc-dialogue:action", handleDaveScrollAction);
  api.onCustomEvent("npc-dialogue:action", handleAwowogeiAction);
  api.onCustomEvent("npc-dialogue:action", handleAwowogeiFinishAction);
  api.onCustomEvent("npc-dialogue:action", handleAllFreedAction);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:line", KKlik.handleLine);
  api.onCustomEvent("gravestones:grave-location", KKlik.graveAtRubTile);
  api.onCustomEvent("npc-dialogue:line", handleDwarfMilestoneLine);
  api.onCustomEvent("npc-dialogue:line", handleGoblinMilestoneLine);
  api.onCustomEvent("npc-dialogue:line", handleDaveMilestoneLine);
  api.onCustomEvent("npc-dialogue:line", handleDaveTastingLine);
  api.onCustomEvent("npc-dialogue:line", handleGuideMilestoneLine);
  api.onCustomEvent("npc-dialogue:line", handleAmikWiseOldManBriefing);
  api.onCustomEvent("npc-dialogue:line", handleMurphyGearReceipt);
  api.onCustomEvent("npc-dialogue:line", handlePirateMilestoneLine);
  api.onCustomEvent("npc-dialogue:line", handleTimebubbleLine);
  api.onCustomEvent("npc-dialogue:line", noteTimebubbleEnd);
  api.onCustomEvent("npc-dialogue:choice", adviseOnPirate);
  api.onCustomEvent("npc-dialogue:action", goOnPastTimebubble);
  api.onCustomEvent("npc-dialogue:line", handleFeastPromptLine);
  api.onCustomEvent("npc-dialogue:line", handlePirateNungMilestoneLine);
  api.onCustomEvent("npc-dialogue:line", handlePirateSpokenMilestone);
  api.onCustomEvent("npc-dialogue:line", handlePenGuardLine);
  api.onCustomEvent("npc-dialogue:line", handleAmikMilestoneLine);
  api.onCustomEvent("npc-dialogue:line", handleAwowogeiMilestoneLine);
  api.onCustomEvent("pets:vermin-killed", dropDaveSpice);
  api.onItemOnItem(handleFruitBlast, { noted: false });
  api.onItemOnItem(handleGoblinIngredients, { noted: false });
  api.onItemOnItem(handleDwarfItems, { noted: false });
  api.onItemOnItem(handleAmikItems, { noted: false });
  api.onItemOnItem(handleAwowogeiItems, { noted: false });
  api.onItemOnItem(Guide.handleMix, { noted: false });
  api.onItemOnItem(handleDaveStewMix, { noted: false });
  api.onItemOnItem(handleDaveSpiceCombine, { noted: false });
  api.onItemOnNpc(rescueByItem);
  api.onItemOnObject(feedCouncil, { noted: false });
  api.onItemOnNpc(handleDaveStewTaste);
  api.onItemOnNpc(refuseHotCake);
  api.onItemOnNpc(handleNungItem);
  api.onItemOnNpc(handleAwowogeiOffer);
  api.onItemOnObject(handleGoblinIngredients, { noted: false });
  api.onItemOnObject(handleEvilChickenShrine, { noted: false });
  api.onItemOnObject(handleAwowogeiObjects, { noted: false });
  api.onItemOnItem(handlePirateFoodItems, { noted: false });
  api.onItemOnObject(Guide.handleRangeItem, { noted: false });
  api.onBeforeObjectInteraction(Guide.handleRangeOp);
  api.onInterfaceActionClick(Guide.handleDisplayButton);
  api.onCustomEvent("interface:closed", Guide.handleClosed);
  api.onItemAction("Antique lamp", { Rub: handleLampRub });
  api.onItemAction("Dragon token", { Rub: handleDragonToken });
  api.onItemAction("Spicy stew", { Smell: handleDaveStewSmell });
  api.onNpcDeath(handlePirateCrabDeath);
  api.onCustomEvent("food:confirm", confirmFishcakeEat);
  api.onCustomEvent("food:confirm", confirmSnakeEat);
  api.onCustomEvent("player:died", handlePirateDied);
  api.onNpcDeath(handleAmikCombatDrop);
  api.onGroundItemPickup(handleAmikPickup);
  api.onNpcDeath(handleBigSnakeDeath);
  api.onCustomEvent("npc-drops:roll", stripBigSnakeCorpse);
  api.onCanAttack(enforceFlambeedIceGloves);
  api.onPrayerDisabled(disableFinalRoomPrayers);
  api.onNpcDeath(coolCakeAfterIcefiend);
  api.onNpcInteraction("Murphy", { "Talk-to": handleMurphy });
  api.onNpcInteraction("Goblin Cook", { "Talk-to": handleGoblinCook });
  for (const name of ["General Wartface", "General Bentnoze", "Goblin"]) api.onNpcInteraction(name, { "Talk-to": handleGoblinVillageTalk });
  api.onCustomEvent("npc-dialogue:choice", handleGeneralsLifeChoice);
  api.onObjectInteraction("Ladder", { "Climb-down": handleGoblinLadder, "Climb-up": handleGoblinLadder });
  api.onNpcInteraction("Old dwarf", { "Talk-to": handleDwarfNpc });
  api.onNpcInteraction(handleDwarfNpc);
  api.onNpcInteraction("Rohak", { "Talk-to": handleDwarfNpc });
  api.onNpcInteraction(handleRohakAfterRescue);
  api.onNpcInteraction("Rohak", { "Talk-to": handleRohakAfterRescue });
  api.onGroundItemPickup(takeDwarfCake);
  api.onItemAction("Asgoldian ale", { Drink: refuseAsgoldianAle });
  api.onCustomEvent("npc-dialogue:line", handleDwarfAleLine);
  api.onCustomEvent("quest:completed-scroll-closed", rescueScrollClosed);
  api.onCustomEvent("skill-level-up:hold", holdRescueLevelUps);
  api.onCustomEvent("interface:close", keepDwarfScene);
  api.onCustomEvent("player:widget-action", holdDwarfClicks);
  api.onCustomEvent("teleport:can-start", keepAtDwarfTable);
  api.onCustomEvent("interface:closed", rescueScrollClosed);
  api.onNpcInteraction("Emily", { "Talk-to": handleDwarfNpc });
  api.onNpcInteraction("Kaylee", { "Talk-to": handleDwarfNpc });
  api.onNpcInteraction("Tina", { "Talk-to": handleDwarfNpc });
  api.onCustomEvent("recipe-for-disaster:dwarf-talk", answerDwarfTalk);
  api.onNpcRoute(routeOgreBoat);
  api.onItemOnObject(handleSkewerOnSpitRoast, { noted: false });
  api.onNpcInteraction("Wizard Traiborn", { "Talk-to": Guide.handleTraiborn });
  api.onNpcInteraction(handleDaveTalk);
  api.onNpcInteraction("Doris", { "Talk-to": handleDorisTalk });
  api.onNpcInteraction("Wise Old Man", { "Talk-to": handleAmikWiseOldMan });
  api.onNpcInteraction("Mizaru", { "Talk-to": handleWiseMonkey });
  api.onNpcInteraction("Kikazaru", { "Talk-to": handleWiseMonkey });
  api.onNpcInteraction("Iwazaru", { "Talk-to": handleWiseMonkey });
  api.onObjectInteraction(handlePirateObjects);
  api.onObjectInteraction(handlePirateAnchor);
  api.onGroundItemPickup(takePirateRock, { atCast: true });
  refuseTelegrab(api, (_player, groundItem) => groundItem.getItem().getId() === ItemIdentifiers.DRAGON_TOKEN); // Wiki
  api.onServerStartup(installPirateRocks);
  api.onCustomEvent("teleport:landed", handlePirateTeleported);
  api.onCanEquip(refuseWearingAtSea);
  api.onCanUnequip(keepDivingGearOn);
  api.onPlayerMapSquareChange(handlePirateSquareChange);
  api.onCustomEvent("gameframe:ready", handlePirateLogin);
  api.onCustomEvent("spell:teleport-arrival", handlePirateTeleported);
  api.onObjectInteraction(handleAmikObjects);
  api.onObjectInteraction(handleTchikiCourse);
  api.onObjectInteraction(handleTchikiCaveObject);
  api.onCustomEvent("agility:obstacle", handleTchikiRopeSwung);
  api.onObjectInteraction(handleAwowogeiObjects);
  api.onObjectInteraction(handleAwowogeiDungeon);
  api.onObjectInteraction(handleAwowogeiSnakePit);
  api.onCustomEvent("ladders:climb", claimSnakePitRope);
  api.onObjectRoute(routeRedBananaTree);
  api.onObjectRoute(routeAwowogeiDungeonExit);
  api.onPlayerLocationChange(crossAwowogeiCoals);
  api.onObjectRoute(routeCulinaromancerChest);
  api.onCustomEvent("door:toggle", handleDiningDoors);
  api.onCustomEvent("player:world-input", holdFeastWorldInput);
  api.onObjectInteraction("Barrier", { "Pass-through": passDiningBarrier });
  api.onObjectInteraction(handleCulinaromancerChest);
  api.onCustomEvent("shop:buy-price", priceCulinaromancerChest);
  api.onCustomEvent("shop:sell-price", buybackCulinaromancerChest);
  api.onCanSpawnNpc(blockStaticDiningGuests);
  api.onObjectInteraction(handleAwowogeiKing);
  api.onCustomEvent("quest:stage-changed", handleStageChanged);
  api.onPlayerLogin(syncQuestState);
  api.onPlayerLogout(handleLogout);
  api.onCustomEvent("player:bootstrap-complete", syncQuestState);
  api.onObjectInteraction(inspectCouncil);
  ensureOgreBoatTalkActions();
};
