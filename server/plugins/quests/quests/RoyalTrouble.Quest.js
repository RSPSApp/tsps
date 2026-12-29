/**
 * Royal Trouble (members). The sequel to Throne of Miscellania.
 *
 * The words come from the "Royal Trouble" transcript page; this plugin supplies
 * the variant selector for King Vargas, Queen Sigrid, Prince Brand, Princess
 * Astrid, Advisor Ghrim, the Miscellanian workers, the Etceterian citizens, the
 * Sailor, the dungeon guard and the Etceterian hole guard, the start hook, the
 * theft investigation, the dungeon access/scroll, the lift repair, the burnt
 * diary, the meddling kids, the Giant Sea Snake, the heavy box/letter hand-ins
 * and the completion reward.
 *
 * Stages: the quest's progress lives on varp 730 ("royal_questvarbits"); the
 * journal varbit is 2140 royal_quest (bits 0-9), started 10, complete 30. The
 * cache splits the same varp into royal_misc (2141, bits 10-19) and royal_etc
 * (2142, bits 20-29), so setStage writes varbit 2140 only and the investigation
 * sub-progress is mirrored to 2141/2142 - writing the whole varp would clobber
 * the sibling bits. Values 10 (Ghrim start -> partner) and 20 (partner informed)
 * on ROYAL_QUEST, and 10/20/30/40/50/60/80/110/120 on ROYAL_MISC and
 * 10/20/40 on ROYAL_ETC are pinned by Quest Helper's RoyalTrouble guide (the
 * only published stage map; 70 is skipped there). Quest Helper tracks quest
 * completion separately, so the completion value 30 is this plugin's choice,
 * following the 10/20/30 convention.
 *
 * Side state is also mirrored to the cache's own bits: 2143
 * royal_misc_villagers_aboutthefts, 2144 royal_etc_villagers_aboutthefts,
 * 2145 royal_misc_usedminingprop, 2146 royal_liftstage (0-7 build, 9 = lift at
 * top), 2147 royal_misc_ropeloc, 2148 royal_misc_numberofchapters, 2149-2153
 * royal_misc_diarychapterNread, 2154 royal_noticed_fires, 2155
 * royal_lift_platformattop, 2156 royal_coalinengine, 2157
 * royal_meddlingkids_cutscene. The cache's own multilocs read 2146/2147/2141
 * (15238-15242 engine platform/lift platform/side scaffold/top scaffold/lift at
 * top, 15252 ropeswing, 15200/15203 exit rock/hole, 15193 light exit), so
 * sending those varbits makes the client redraw the repaired lift and the exit
 * rope.
 *
 * ToM cross-quest reads: the relationship greetings and the diary's
 * "[daughter/son]" depend on Throne of Miscellania's persisted keys
 * "throne-of-miscellania:partner" (0 = Astrid, 1 = Brand) and
 * "throne-of-miscellania:married"; those constants are declared in that file.
 * The start hook requires Throne of Miscellania complete (quest:is-complete).
 *
 * Source: OSRS Wiki "Royal Trouble" + "Transcript:Royal Trouble"; object/item
 * ids from the cache (lookup-gameval/dump:loc) and Object/ItemIdentifiers.
 *
 * Gaps / approximations:
 *  - No instance engine: the Giant Sea Snake is an owner-only spawn in the
 *    shared boss room rather than an instance (killing it despawns it). The
 *    meddling-kids scene plays the captured transcript with its camera move and
 *    returns the player to (2580, 10268); the snake room itself has no camera.
 *    The quest start's throne-room conversation is staged in a copy with its
 *    captured camera (capture 91 ticks 20604-20783).
 *  - The ropeswing plays capture 91's glide (t21471-21474): a step onto the
 *    rope's tile, then seq 751 with the exact move over the gap (client cycles
 *    45-70), the rope's loc anim and its sound; a logout mid-swing lands the
 *    player across. Ours: the player is held as on an Agility obstacle (clicks
 *    dropped), as the BUSY varbit the capture sets suggests, and the rope that
 *    always hangs on the far side (15216) swings back the same way, mirrored,
 *    as no recording crosses back.
 *  - Doors 15204 are the dungeon's plain doors, which Doors.plugin.js already
 *    pairs with their open form 15205. Steam vents hit 9 a tick as the Wiki
 *    says; a rockfall is a chance per step under it, 9 on a hit (Hazards
 *    .RoyalTrouble.js). Ours: that chance is 1 in 3, no source giving a rate;
 *    capture 91 ends ticks under two rockfalls unhurt. The lift manual (7972)
 *    opens its captured two-page book from the floor spawn or inventory.
 *  - The lift's second crossbeam and its rope send capture 91's lines (t21373,
 *    t21379): the transcript has only the first crossbeam's "plank" line and
 *    gives the rope the top beam's line.
 *  - "the burnt diary" Read opens book 392 "Armod's Burnt Diary" with the
 *    Wiki transcript's text (Transcript:Burnt diary), laid out as Leagues V
 *    recording 227/910508 t6353-6360 shows all five spreads (to a Brand
 *    partner; capture 91 t21560 has the same first spread): the cover alone on
 *    page 1, lines wrapped at 200 pixels in font 497, the entries running on
 *    from page to page except day 89, the second day 95 and day 98, which start
 *    a page. Only the first "daughter/son" of day 93 follows the marriage.
 *    Ours: the layout for an Astrid partner is not recorded; the title and
 *    every entry show for any number of pages found (the Wiki's other titles
 *    and what fewer pages show are not recorded). Reading with all five
 *    chapters advances the recorded stage to 100.
 *  - The "(Continues with Changing heirs dialogue.)"/relationship continuation
 *    markers close the chat instead of replaying Throne of Miscellania's page.
 *  - Fisherman Frodi has no Royal Trouble transcript variant in the pack, so
 *    only Gunnhild, Leif and Magnus advance the theft investigation.
 *  - The 20,000 coins are handed over by Queen Sigrid's transcript action
 *    (oTxB6D), matching OSRS; the completion scroll lists them as a reward line.
 *  - Leaving the snake's lair through the crack is the recorded squeeze: "As you
 *    squeeze through the crack in the wall, rocks tumble behind you." with seq
 *    2594 and sound 2489, then a tick later the player is on 2617,10271 with seq
 *    2595 and sound 2490, and after the kill the guard calls down ("Hello down
 *    there! Are you all right?"; the Wiki's "I've thrown down a rope - you
 *    sounded like you were trapped"). Leagues V recording 91 (t21893-t21894) has
 *    all of it, as main-game 243/975876 (t4317-t4319) does. Before the kill no
 *    recording leaves this way: ours plays the way in's "You squeeze through the
 *    crack in the wall." (91 t21862) in place of the rocks line.
 *  - The other crevices and the tunnel play their recorded line, animation, squeeze_in (2489) and squeeze_out (2490), as
 *    243/975876 has them (t3543, t3686-t3687, t3895, t4243-t4244), and the quest plays them after its end too.
 *  - The rope up is a climb in every state from the kill on, finished quest
 *    included: "You climb up the rope." with seq 828, landing on 2620,3864
 *    (91 t21900; 243/975876 t4339-t4340).
 */
const royalTroubleCombat = require("./Combat.RoyalTrouble");
const { createHazards } = require("./Hazards.RoyalTrouble");
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");

module.exports = function registerRoyalTroubleQuest(api) {
  const {
    ChatTextLayout,
    Item,
    ItemIdentifiers,
    Location,
    NpcIdentifiers,
    ObjectIdentifiers,
    Skill,
  } = api.core;
  const { openBook, registerQuest, refreshQuestList, startTranscript } = require("../QuestRuntime");
  const { ownsAnywhere } = require("../OwnedItems.Quests");
  const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");
  const Scenes = createQuestScenes(api, { onEnd: handleThroneSceneEnd, recoveryAttribute: "royal-trouble:throne-recovery" });

  const PAGE = "Royal Trouble";

  const KING_VARGAS_NPC_ID = NpcIdentifiers.KING_VARGAS; // 3668
  const QUEEN_SIGRID_NPC_ID = NpcIdentifiers.QUEEN_SIGRID; // 765
  const PRINCE_BRAND_NPC_IDS = new Set([
    NpcIdentifiers.PRINCE_BRAND, // 3666
    NpcIdentifiers.PRINCE_BRAND_2, // 3918
  ]);
  const PRINCESS_ASTRID_NPC_IDS = new Set([
    NpcIdentifiers.PRINCESS_ASTRID, // 3667
    NpcIdentifiers.PRINCESS_ASTRID_2, // 3919
  ]);
  const ADVISOR_GHRIM_NPC_IDS = new Set([
    NpcIdentifiers.ADVISOR_GHRIM, // 5447
    NpcIdentifiers.ADVISOR_GHRIM_2, // 5448
  ]);
  const DUNGEON_GUARD_NPC_ID = NpcIdentifiers.GUARD_14; // 1099, dungeon ladder guard
  const HOLE_GUARD_NPC_ID = NpcIdentifiers.GUARD_15; // 1100, Etceteria cave-exit guard
  const DONAL_NPC_ID = NpcIdentifiers.DONAL; // 1096
  const ARMOD_NPC_ID = NpcIdentifiers.ARMOD; // 1088
  const GIANT_SEA_SNAKE_NPC_ID = NpcIdentifiers.GIANT_SEA_SNAKE; // 1101
  const MISC_WORKER_NPC_IDS = new Set([
    NpcIdentifiers.GARDENER_GUNNHILD, // 3656
    NpcIdentifiers.LUMBERJACK_LEIF, // 3653
    NpcIdentifiers.MINER_MAGNUS, // 3654
  ]);
  const ETC_VILLAGER_NPC_IDS = new Set([
    NpcIdentifiers.MATILDA, // 771
    NpcIdentifiers.HELGA, // 770
    NpcIdentifiers.ASHILD, // 772
    NpcIdentifiers.MOLDOF, // 769
    NpcIdentifiers.ARNOR, // 767
    NpcIdentifiers.HAMING, // 768
  ]);
  const SAILOR_NPC_IDS = new Set([
    NpcIdentifiers.SAILOR, // 3680
    NpcIdentifiers.SAILOR_2, // 3936
  ]);
  const KID_NPC_IDS = new Set([
    NpcIdentifiers.SIGNY, // 1086
    NpcIdentifiers.HILD, // 1087
    ARMOD_NPC_ID,
    NpcIdentifiers.BEIGARTH, // 1089
    NpcIdentifiers.REINN, // 1090
  ]);

  const VARBIT_ROYAL_QUEST = 2140; // royal_quest, varp 730 bits 0-9
  const VARBIT_ROYAL_MISC = 2141; // royal_misc, bits 10-19
  const VARBIT_ROYAL_ETC = 2142; // royal_etc, bits 20-29
  const VARBIT_MISC_VILLAGERS = 2143; // royal_misc_villagers_aboutthefts
  const VARBIT_ETC_VILLAGERS = 2144; // royal_etc_villagers_aboutthefts
  const VARBIT_USED_MINING_PROP = 2145; // royal_misc_usedminingprop
  const VARBIT_LIFT_STAGE = 2146; // royal_liftstage bits 3-6
  const VARBIT_ROPELOC = 2147; // royal_misc_ropeloc
  const VARBIT_CHAPTERS = 2148; // royal_misc_numberofchapters bits 8-12
  const VARBIT_DIARY_READ_1 = 2149; // royal_misc_diarychapter1read
  const VARBIT_NOTICED_FIRES = 2154; // royal_noticed_fires
  const VARBIT_PLATFORM_AT_TOP = 2155; // royal_lift_platformattop
  const VARBIT_COAL = 2156; // royal_coalinengine bits 20-22
  const VARBIT_KIDS_CUTSCENE = 2157; // royal_meddlingkids_cutscene
  const VARBIT_ETC_ITEMS_RETURNED = 2158; // royal_etc_totalitemsreturned, bits 24-27
  const VARBIT_MISC_KNOW_TEENS = 2161; // royal_misc_knowaboutteens

  const STAGE_STARTED = 10;
  const STAGE_PARTNER = 20;
  const STAGE_COMPLETE = 30;

  const MISC_INVESTIGATE = 10;
  const MISC_REPORTED = 20;
  const MISC_GHRIM = 30;
  const MISC_SAILOR = 40;
  const MISC_SCROLL = 50;
  const MISC_DUNGEON = 60;
  const MISC_DONAL = 80;
  const MISC_LIFT = 90;
  const MISC_DIARY = 100;
  const MISC_KIDS = 110;
  const MISC_BOSS = 120;
  const MISC_COMPLETE = 130;

  const ETC_SIGRID = 10;
  const ETC_REPORTED = 20;
  const ETC_BOX = 40;

  const LIFT_PULLEY_1 = 1;
  const LIFT_LONGER_PULLEY = 2;
  const LIFT_PULLEY_2 = 3;
  const LIFT_ROPE = 4;
  const LIFT_BEAM = 5;
  const LIFT_ENGINE = 6;
  const LIFT_DONE = 7;
  const LIFT_AT_TOP = 9;

  const MISC_ATTRIBUTE = "royal-trouble:royal-misc";
  const ETC_ATTRIBUTE = "royal-trouble:royal-etc";
  const MISC_VILLAGERS_ATTRIBUTE = "royal-trouble:misc-villagers";
  const ETC_VILLAGERS_ATTRIBUTE = "royal-trouble:etc-villagers";
  const USED_PROP_ATTRIBUTE = "royal-trouble:used-mining-prop";
  const LIFT_ATTRIBUTE = "royal-trouble:lift-stage";
  const ROPELOC_ATTRIBUTE = "royal-trouble:ropeloc";
  const CHAPTERS_ATTRIBUTE = "royal-trouble:chapters";
  const FIRE_BITS_ATTRIBUTE = "royal-trouble:fire-bits";
  const DIARY_READ_ATTRIBUTE = "royal-trouble:diary-read";
  const DIARY_CHAPTERS_ATTRIBUTE = "royal-trouble:diary-chapters";
  const PLATFORM_TOP_ATTRIBUTE = "royal-trouble:platform-at-top";
  const COAL_ATTRIBUTE = "royal-trouble:coal-in-engine";
  const CUTSCENE_ATTRIBUTE = "royal-trouble:kids-cutscene";
  const COINS_ATTRIBUTE = "royal-trouble:coins-given";
  const ITEMS_RETURNED_ATTRIBUTE = "royal-trouble:etc-items-returned";
  const KNOW_TEENS_ATTRIBUTE = "royal-trouble:knows-teens";
  // Capture 91 hands all six stolen items back to Sigrid with the heavy box.
  const ETC_STOLEN_ITEMS_RETURNED = 6;

  // Throne of Miscellania's persisted keys (module constants in that file).
  const THRONE_PARTNER_ATTRIBUTE = "throne-of-miscellania:partner";
  const THRONE_MARRIED_ATTRIBUTE = "throne-of-miscellania:married";
  const THRONE_PARTNER_BRAND = 1;

  const START_HOOK = "quest:royal-trouble:start";

  const MINING_PROP_ITEM_ID = ItemIdentifiers.MINING_PROP; // 7958
  const HEAVY_BOX_ITEM_ID = ItemIdentifiers.HEAVY_BOX; // 7959
  const BURNT_DIARY_ITEM_IDS = [
    ItemIdentifiers.BURNT_DIARY, // 7961
    ItemIdentifiers.BURNT_DIARY_2, // 7962
    ItemIdentifiers.BURNT_DIARY_3, // 7963
    ItemIdentifiers.BURNT_DIARY_4, // 7964
    ItemIdentifiers.BURNT_DIARY_5, // 7965
  ];
  const LETTER_ITEM_ID = ItemIdentifiers.LETTER_6; // 7966
  const ENGINE_ITEM_ID = ItemIdentifiers.ENGINE; // 7967
  const LIFT_MANUAL_ITEM_ID = ItemIdentifiers.LIFT_MANUAL; // 7972
  const SCROLL_ITEM_ID = ItemIdentifiers.SCROLL_2; // 7968
  const PULLEY_BEAM_ITEM_ID = ItemIdentifiers.PULLEY_BEAM; // 7969
  const LONG_PULLEY_BEAM_ITEM_ID = ItemIdentifiers.LONG_PULLEY_BEAM; // 7970
  const LONGER_PULLEY_BEAM_ITEM_ID = ItemIdentifiers.LONGER_PULLEY_BEAM; // 7971
  const BEAM_ITEM_ID = ItemIdentifiers.BEAM; // 7973
  const COAL_ITEM_ID = ItemIdentifiers.COAL; // 453
  const ROPE_ITEM_ID = ItemIdentifiers.ROPE; // 954
  const PLANK_ITEM_ID = ItemIdentifiers.PLANK; // 960
  const BRONZE_PICKAXE_ITEM_ID = ItemIdentifiers.BRONZE_PICKAXE; // 1265
  const COINS_ITEM_ID = ItemIdentifiers.COINS; // 995
  const PULLEY_ITEMS = new Set([
    PULLEY_BEAM_ITEM_ID,
    LONG_PULLEY_BEAM_ITEM_ID,
    LONGER_PULLEY_BEAM_ITEM_ID,
  ]);
  const LIFT_ITEM_IDS = new Set([
    ENGINE_ITEM_ID,
    PULLEY_BEAM_ITEM_ID,
    LONG_PULLEY_BEAM_ITEM_ID,
    LONGER_PULLEY_BEAM_ITEM_ID,
    BEAM_ITEM_ID,
    COAL_ITEM_ID,
    ROPE_ITEM_ID,
  ]);

  const CRACK_IN_OBJECT_ID = ObjectIdentifiers.CREVICE_10; // 15186 crack outside
  const CRACK_OUT_OBJECT_ID = ObjectIdentifiers.CREVICE_11; // 15187 crack lift-room side
  const TUNNEL_IN_OBJECT_ID = ObjectIdentifiers.TUNNEL_15; // 15188 tunnel from plank room
  const TUNNEL_OUT_OBJECT_ID = ObjectIdentifiers.TUNNEL_16; // 15189 tunnel from caves
  const FREMENNIK_CRACK_IN_OBJECT_ID = ObjectIdentifiers.CREVICE_12; // 15194 kids' crevice in
  const FREMENNIK_CRACK_OUT_OBJECT_ID = ObjectIdentifiers.CREVICE_13; // 15195 kids' crevice out
  const SNAKE_CRACK_IN_OBJECT_ID = ObjectIdentifiers.CREVICE_14; // 15196 boss crevice in
  const SNAKE_CRACK_OUT_OBJECT_ID = ObjectIdentifiers.CREVICE_15; // 15197 boss crevice out
  const FIRE_REMAINS_OBJECT_IDS = [
    ObjectIdentifiers.FIRE_REMAINS_3, // 15206
    ObjectIdentifiers.FIRE_REMAINS_4, // 15207
    ObjectIdentifiers.FIRE_REMAINS_5, // 15208
    ObjectIdentifiers.FIRE_REMAINS_6, // 15209
    ObjectIdentifiers.FIRE_REMAINS_7, // 15210
  ];
  const SLIPPERY_ROCKS_OBJECT_ID = ObjectIdentifiers.ROCKS_70; // 15213
  const ROPESWING_OBJECT_ID = ObjectIdentifiers.ROPESWING; // 15216 (resolved from 15252)
  // Nameless cache multilocs (no identifier exists; named here like
  // ElementalWorkshopI's BELLOWS_BASE and RibbitingTale's multilocs).
  const ENGINE_PLATFORM_MULTILOC_ID = 15238; // -> 15226/15227/15228/15229 by 2146
  const LIFT_PLATFORM_MULTILOC_ID = 15239; // -> 15222-15225 by 2146
  const SIDE_SCAFFOLD_MULTILOC_ID = 15240; // -> 15230-15232 by 2146
  const TOP_SCAFFOLD_MULTILOC_ID = 15241; // -> 15233-15236 by 2146
  const LIFT_TOP_MULTILOC_ID = 15242; // -> 15237 by 2146
  const ROPESWING_MULTILOC_ID = 15252; // -> 15217/15216 by 2147
  const LIGHT_EXIT_MULTILOC_ID = 15193; // -> 15190/15191 by 2141
  const ETCETERIA_HOLE_OBJECT_ID = 15203;
  const PICKAXE_ROCK_OBJECT_ID = ObjectIdentifiers.ROCKS_68; // 15127 Take-pickaxe
  const CRATE_BEAM_OBJECT_ID = ObjectIdentifiers.CRATE_116; // 15243 Take-Beam
  const CRATE_PULLEY_OBJECT_ID = ObjectIdentifiers.CRATE_117; // 15244 Take-Pulley-Beam
  const CRATE_ROPE_OBJECT_ID = ObjectIdentifiers.CRATE_118; // 15245 Take-Rope
  const LADDER_DOWN_OBJECT_ID = ObjectIdentifiers.LADDER_184; // 15116 Climb-down

  /** The ways deeper in once the quest is done; during it each has its own conditions. */
  const WAYS_IN = new Map([
    [CRACK_IN_OBJECT_ID, { x: 2505, y: 10283, z: 0 }],
    [FREMENNIK_CRACK_IN_OBJECT_ID, { x: 2585, y: 10262, z: 0 }],
  ]);
  const WAYS_OUT = new Map([
    [CRACK_OUT_OBJECT_ID, { x: 2505, y: 10280, z: 0 }],
    [TUNNEL_OUT_OBJECT_ID, { x: 2510, y: 10287, z: 1 }],
    [FREMENNIK_CRACK_OUT_OBJECT_ID, { x: 2585, y: 10259, z: 0 }],
  ]);
  // Capture 91's swing over the gap (t21471-21474): the BUSY varbit on and a step onto the rope's tile, then seq 751
  // (delay 20) with an exact move 4 tiles east over client cycles 45-70 and the rope's loc anim 497, then sound 2494
  // a tick later with BUSY off.
  const ROPESWING = { animation: 751, animationDelay: 20, cycles: [45, 70], locAnimation: 497, sound: 2494 };
  const ROPESWING_ACROSS = { from: [2539, 10299], to: [2543, 10299], dir: "east" };
  // Ours: no recording swings back; the rope on the far side (15216 over 2539-2540,10296) mirrors the swing across.
  const ROPESWING_BACK = { from: [2540, 10296], to: [2536, 10296], dir: "west" };
  // Capture 91 (t21477-21482): with no diary page yet, Search on the first fire remains clicked 10 tiles off plays the
  // player's line at once and closes it the next tick, and the player walks on to search the remains.
  const FIRE_APPROACH_RANGE = 10;
  // Capture 91's lift repair where the transcript differs: the second crossbeam is "the beam" (t21373; the transcript's
  // one crossbeam line says "the plank", as the first does at t21345), and the rope winds through the pulleys (t21379;
  // the transcript repeats the top beam's line there).
  const SECOND_CROSSBEAM_MESSAGE = "You add the beam to the scaffold as a crossbeam.";
  const LIFT_ROPE_MESSAGES = ["You wind the rope through the pulleys.", "The lift seems to be almost fixed now."];
  // Capture 91's repair sounds: each beam on the scaffold 1750 (t21345, t21365, t21373), the rope 1749 (t21379) and each
  // coal 1049 (t21422-21430); the platform's beam and the engine play none (t21390, t21437).
  const SCAFFOLD_BEAM_SOUND = 1750;
  const SCAFFOLD_ROPE_SOUND = 1749;
  const COAL_SOUND = 1049;
  const DUNGEON_ZONE = { minX: 2494, maxX: 2625, minY: 10240, maxY: 10304, levels: [0, 1, 2] };
  const BOSS_ROOM_ZONE = { minX: 2608, maxX: 2622, minY: 10272, maxY: 10290, levels: [0] };
  // The snake is 5x5 and spawns by its south-west tile: from 2615,10280 it stands wholly in the
  // water, out of melee reach. From here its south row lies along the fight ledge.
  const BOSS_TILE = { x: 2613, y: 10278 };
  // Capture 91 drops the heavy box on the walkable fight ledge, not the boss island.
  const HEAVY_BOX_TILE = { x: 2613, y: 10278 };
  const HEAVY_BOX_LIFETIME = 500; // despawn=500, neverturnpublic=true (rsprox 227/910409 t7121, 227/910508)
  const LIFT_ROOM_ZONE = { minX: 2501, maxX: 2509, minY: 10282, maxY: 10291, levels: [0] }; // QH's lift room
  const LIFT_BOTTOM_TILE = { x: 2508, y: 10288, z: 0 };
  const LIFT_TOP_TILE = { x: 2508, y: 10288, z: 1 };
  const CAVE_EXIT_TILE = { x: 2620, y: 3864, z: 0 };
  const ROPE_CLIMB_ANIMATION = 828, ROPE_CLIMB_MESSAGE = "You climb up the rope.";
  // The crevices: agility_shortcut_crack_enter/_leave and squeeze_in/_out (91 t21862-t21863, t21893-t21894); the tunnel's
  // human_longcrawl at both ends (91 t21451-t21452).
  const SNAKE_LAIR_ENTRY_TILE = { x: 2616, y: 10274, z: 0 }; // 91 t21863, 243/975876 t4244
  const SNAKE_LAIR_EXIT_TILE = { x: 2617, y: 10271, z: 0 };
  const CRACK_ENTER_ANIMATION = 2594, CRACK_LEAVE_ANIMATION = 2595, CRAWL_ANIMATION = 2796;
  const SQUEEZE_IN_SOUND = 2489, SQUEEZE_OUT_SOUND = 2490;
  const SNAKE_CRACK_OUT_MESSAGE = "As you squeeze through the crack in the wall, rocks tumble behind you.";
  const CRACK_SQUEEZE_MESSAGE = "You squeeze through the crack in the wall.";
  const TUNNEL_SQUEEZE_MESSAGE = "You squeeze through the small hole in the wall.";
  // Capture 91's meddling-kids scene: camera over the kids, then the player
  // returns to the path at (2580, 10268).
  const KIDS_SCENE_TILE = { x: 2571, y: 10276, z: 0 };
  const MEDDLING_KIDS = 508; // music track
  const KIDS_EXIT_TILE = { x: 2580, y: 10268, z: 0 };
  const KIDS_CAMERA_MOVE = { x: 2571, y: 10273, height: 350, rate: 100 };
  const KIDS_CAMERA_LOOK = { x: 2571, y: 10277, height: 300, rate: 100 };
  // Capture 91 sends a second, faster reveal toward the kids before resetting.
  const KIDS_REVEAL_MOVE = { x: 2567, y: 10274, height: 400, rate: 13 };
  const KIDS_REVEAL_LOOK = { x: 2582, y: 10270, height: 300, rate: 13 };
  const KIDS_REVEAL_RETARGET = { x: 2571, y: 10277, height: 300, rate: 2 };
  const CUTSCENE_END_ACTION = "P_Qf1k";
  // Capture 91 ticks 20604-20783: the throne-room cutscene fades out, restages the room in a copy
  // (player to (2501, 3861, 1), Brand 3918 and Astrid 3919 beside the throne facing them), holds
  // the camera at (2506, 3862, 475) looking at (2501, 3860, 300), and ends back on the same tile.
  const THRONE_SCENE_NAME = "Royal Trouble throne room";
  const THRONE_SOURCE_CHUNK = [312, 482];
  const THRONE_BOUNDS = [[2496, 2599, 3856, 3959, 1]];
  const THRONE_PLAYER_TILE = [2501, 3861, 1];
  const THRONE_EXIT = [2501, 3861, 1];
  const THRONE_OPEN_TICKS = 2;
  const THRONE_CAST_TICKS = 6;
  const THRONE_CAMERA_TICKS = 7;
  const THRONE_FADE_IN_TICKS = 8;
  const THRONE_RESUME_TICKS = 11;
  const THRONE_END_TICKS = 2;
  const THRONE_BACKSTOP_TICKS = 900;
  const THRONE_CAMERA = [[2506, 3862, 475], [2501, 3860, 300]];
  const THRONE_CAMERA_RATES = { rate: 50, rate2: 0 };
  const THRONE_MUSIC = 147;
  const THRONE_JINGLE = 170;
  const THRONE_PLAYERS = new WeakSet();

  const MANUAL_TITLE = "AMCE Lift-In-A-Box User Manual";
  // Capture 91 opens this book from the manual on the lift-room floor (item 7972).
  function manualPage(left, right = []) {
    const page = {};
    left.forEach((text, line) => { page[44 + line] = text; });
    right.forEach((text, line) => { page[60 + line] = text; });
    return page;
  }
  const LIFT_MANUAL_PAGES = [
    manualPage(
      ["Troubleshooting your AMCE", "Lift-In-A-Box", "", "<col=800000>'My lift doesn't work!'<col=000080>", "",
        "1. Have you added the", "pulleys? Make sure you have", "a long top beam with a", "pulley, and pulleys on the",
        "two crossbeams. We", "recommend AMCE Pulley-", "Beams-In-A-Box.", "", "2. Have you attached a", "rope? Wind one of your"],
      ["AMCE Ropes-In-A-Box", "through the pulleys.", "", "3. Is the platform broken?", "Repair it with one of your",
        "AMCE Beams-In-A-Box.", "", "4. Have you added the", "engine? The AMCE Lift-In-", "A-Box does not include an",
        "engine.", "", "5. Have you added coal to", "the engine? All compatible", "coal engines have a maximum"]
    ),
    manualPage(
      ["load of five chunks of coal.", "", "(AMCE Lift-In-A-Box,", "Pulley-Beams-In-A-Box,", "Beams-In-A-Box and Ropes-",
        "In-A-Box are all registered", "trademarks of Ali Morrisane", "Commercial Enterprises", "(AMCE) Ltd.)"]
    ),
  ];

  const FIRE_BITS = new Map([
    [FIRE_REMAINS_OBJECT_IDS[0], 1 << 0],
    [FIRE_REMAINS_OBJECT_IDS[1], 1 << 1],
    [FIRE_REMAINS_OBJECT_IDS[2], 1 << 2],
    [FIRE_REMAINS_OBJECT_IDS[3], 1 << 3],
    [FIRE_REMAINS_OBJECT_IDS[4], 1 << 4],
  ]);

  // ==========================================================================
  // Transcript variants
  // ==========================================================================

  // Advisor Ghrim.
  const GHRIM_PAGE = "Advisor Ghrim";
  const V_GHRIM_MAIN = "getting-started-talking-to-advisor-ghrim";
  const V_GHRIM_WAIT = "getting-started-talking-to-advisor-ghrim-after-starting-the-quest";
  const V_GHRIM_DUNGEON = "to-the-dungeon-with-you-talking-to-advisor-ghrim";
  const V_GHRIM_DUNGEON_2 = "to-the-dungeon-with-you-talking-to-advisor-ghrim-2";
  const V_GHRIM_POST = "standard-dialogue-after-completing-royal-trouble";

  // King Vargas.
  const V_VARGAS_AFTER_START = "getting-started-talking-to-king-vargas-after-starting-the-quest";
  const V_VARGAS_SPEAK = "getting-started-speaking-to-king-vargas";
  const V_VARGAS_REPORT = "investigating-the-stolen-goods-talking-to-king-vargas";
  const V_VARGAS_DUNGEON = "to-the-dungeon-with-you-talking-to-king-vargas";
  const V_VARGAS_ASK = "to-the-dungeon-with-you-asking-king-vargas-for-permission-to-enter-the-dungeon";
  const V_VARGAS_SCROLL_AGAIN = "to-the-dungeon-with-you-talking-to-king-vargas-again";
  const V_VARGAS_AT_PEACE = "at-peace-once-again-returning-to-king-vargas";
  const V_VARGAS_POST = "post-quest-talking-to-king-vargas";

  // Queen Sigrid.
  const V_SIGRID_FIRST = "investigating-the-stolen-goods-talking-to-queen-sigrid";
  const V_SIGRID_SEARCH = "investigating-the-stolen-goods-talking-to-queen-sigrid-again";
  const V_SIGRID_RETURN = "investigating-the-stolen-goods-returning-to-queen-sigrid";
  const V_SIGRID_BOX = "those-meddling-kids-talking-to-queen-sigrid-with-the-heavy-box";
  const V_SIGRID_AGAIN = "those-meddling-kids-talking-to-sigrid-again";
  const V_SIGRID_POST = "post-quest-talking-to-queen-sigrid";

  // Prince Brand / Princess Astrid.
  const V_BRAND_START = "getting-started-talking-to-prince-brand";
  const V_BRAND_INVESTIGATE = "investigating-the-stolen-goods-talking-to-prince-brand";
  const V_BRAND_POST = "post-quest-talking-to-prince-brand";
  const V_ASTRID_START = "getting-started-talking-to-princess-astrid";
  const V_ASTRID_INVESTIGATE = "investigating-the-stolen-goods-talking-to-princess-astrid";
  const V_ASTRID_POST = "post-quest-talking-to-princess-astrid";

  // Investigation speakers.
  const GUNNHILD_PAGE = "Gardener Gunnhild";
  const LEIF_PAGE = "Lumberjack Leif";
  const MAGNUS_PAGE = "Miner Magnus";
  const V_GUNNHILD = "investigating-the-stolen-goods-talking-to-gardener-gunhild";
  const V_LEIF = "investigating-the-stolen-goods-talking-to-lumberjack-leif";
  const V_MAGNUS = "investigating-the-stolen-goods-talking-to-miner-magnus";
  const V_GUNNHILD_AFTER_THRONE = "standard-dialogue-after-completion-of-throne-of-miscellania";
  const V_LEIF_AFTER_THRONE = "standard-dialogue-after-throne-of-miscellania";
  const V_MAGNUS_AFTER_THRONE = "standard-dialogue-after-throne-of-miscellania";
  const V_MATILDA = "investigating-the-stolen-goods-talking-to-matilda";
  const V_HELGA = "investigating-the-stolen-goods-talking-to-helga";
  const V_ASHILD = "investigating-the-stolen-goods-talking-to-ashild";
  const V_MOLDOF = "investigating-the-stolen-goods-talking-to-moldof";
  const V_ARNOR = "investigating-the-stolen-goods-talking-to-arnor";
  const V_SAILOR = "to-the-dungeon-with-you-talking-to-the-sailor";

  // Guards / Donal / kids / boss.
  const GUARD_PAGE = "Guard (Miscellania)";
  const V_GUARD_POST = "standard-dialogue-after-completing-royal-trouble";
  const V_GUARD_NO_SCROLL = "to-the-dungeon-with-you-attempting-to-enter-the-dungeon-without-the-scroll";
  const V_GUARD_SCROLL = "to-the-dungeon-with-you-entering-the-dungeon-with-the-scroll";
  const V_GUARD_LAIR = "those-meddling-kids-leaving-the-giant-sea-snake-s-lair";
  const V_GUARD_HOLE = "those-meddling-kids-talking-to-the-guard-near-the-hole";
  const V_GUARD_BACK = "those-meddling-kids-trying-to-go-back-into-the-hole";
  const V_DONAL = "to-the-dungeon-with-you-talking-to-donal";
  const V_DONAL_AGAIN = "to-the-dungeon-with-you-talking-to-donal-again";
  const V_KIDS = "those-meddling-kids-squeezing-through-the-crevice";
  const V_BOSS_DEAD = "those-meddling-kids-upon-killing-the-giant-sea-snake";

  // Lift repair / diary messages.
  const V_PROP_REFUSE = "repairing-the-lift-attempting-to-squeeze-through-the-crevice-before-adding-the-mining-prop";
  const V_PROP_POSITION = "repairing-the-lift-putting-the-prop-in-position";
  const V_TAKE_PULLEY = "repairing-the-lift-taking-a-pulley-beam";
  const V_TAKE_BEAM = "repairing-the-lift-taking-a-beam";
  const V_TAKE_ROPE = "repairing-the-lift-taking-some-rope";
  const V_LONG_BEAM = "repairing-the-lift-creating-a-long-pulley-beam";
  const V_LONGER_BEAM = "repairing-the-lift-creating-a-longer-pulley-beam";
  const V_LIFT_PULLEY = "repairing-the-lift-adding-the-pulley-beam";
  const V_LIFT_LONGER = "repairing-the-lift-adding-the-longer-pulley-beam";
  const V_LIFT_BEAM = "repairing-the-lift-adding-a-beam-to-the-platform";
  const V_LIFT_COAL = "repairing-the-lift-adding-coal-to-the-engine";
  const V_LIFT_COAL_FULL = "repairing-the-lift-attempting-to-overfill-the-engine";
  const V_LIFT_ENGINE = "repairing-the-lift-adding-the-engine";
  const V_LIFT_UP = "repairing-the-lift-taking-the-lift-up";
  const V_LIFT_DOWN = "repairing-the-lift-taking-the-lift-down";
  const V_LIFT_DONE = "repairing-the-lift-using-items-on-the-lift-after-repairing-it-fully";
  const V_TUNNEL_BEAMS = "the-burnt-diary-entering-the-tunnel-with-beams-or-pulley-beams";
  const V_ROCK_ROPE = "the-burnt-diary-using-a-rope-on-the-rock-formation";
  const V_FIRE_APPROACH = "the-burnt-diary-approaching-the-first-fire-remains";
  const V_FIRE_FIRST = "the-burnt-diary-searching-the-first-fire-remains";
  const V_FIRE_MORE = "the-burnt-diary-searching-the-second-third-fourth-and-fifth-fire-remains";
  const V_FIRE_NONE = "the-burnt-diary-searching-fire-remains-you-ve-already-collected-the-pages-from";
  const V_STEAM_VENT = "the-burnt-diary-getting-hit-by-steam-vents";
  const V_ROCKFALL = "the-burnt-diary-getting-hit-by-rocks";
  const V_ROCKS_LOOK = "the-burnt-diary-look-at-rocks";
  const V_ROCKS_PLANK = "the-burnt-diary-using-a-plank-on-the-rocks";
  const V_CREVICE_LOCKED = "those-meddling-kids-trying-to-enter-the-crevice-without-all-the-diary-pages";
  const V_LETTER_READ = "at-peace-once-again-reading-the-letter-queen-sigrid-gives-the-player";

  // Condition step ids.
  const COND_ASTRID_RELATION = "M-wG2E";
  const COND_BRAND_RELATION = "9MWtFf";
  const COND_BRAND_RELATION_2 = "1wOLkM";
  const COND_ASTRID_RELATION_2 = "dgjUcS";
  const COND_GHRIM_ASTRID = "R2NoGA";
  const COND_GHRIM_BRAND = "j4Z8Ra";
  const COND_HAS_SCROLL = "Uuwe8a";
  const COND_LOST_SCROLL = "iq_pN-";
  const COND_LOST_PROP = "j11h8I";
  const COND_MARRIED = "7feX1P";
  const COND_NOT_MARRIED = "SLFNsR";
  const COND_HAS_BOX_GUARD = "-af_uQ";
  const COND_LOST_BOX_GUARD = "lAKjBl";
  const COND_LOST_BOX_SIGRID = "X7NF6M";
  const COND_HAS_BOX_SIGRID = "Bez4o-";
  const COND_HAS_LETTER_SIGRID = "ymQa_q";
  const COND_LOST_LETTER_SIGRID = "gXkW0W";
  const COND_LOST_LETTER_VARGAS = "6lWgHj";
  const COND_HAS_LETTER_VARGAS = "yDRo8A";
  const OWN_CONDITION_IDS = new Set([
    COND_ASTRID_RELATION, COND_BRAND_RELATION, COND_BRAND_RELATION_2, COND_ASTRID_RELATION_2,
    COND_GHRIM_ASTRID, COND_GHRIM_BRAND, COND_HAS_SCROLL, COND_LOST_SCROLL, COND_LOST_PROP,
    COND_MARRIED, COND_NOT_MARRIED, COND_HAS_BOX_GUARD, COND_LOST_BOX_GUARD,
    COND_LOST_BOX_SIGRID, COND_HAS_BOX_SIGRID, COND_HAS_LETTER_SIGRID, COND_LOST_LETTER_SIGRID,
    COND_LOST_LETTER_VARGAS, COND_HAS_LETTER_VARGAS,
  ]);

  // Action step ids.
  const ACTION_CUTSCENE_BRAND = "kIbgqV";
  const ACTION_CUTSCENE_ASTRID = "SQJNBj";
  const ACTION_CUTSCENE_END_BRAND = "bSl0-S";
  const ACTION_CUTSCENE_END_ASTRID = "1XAyvr";
  const ACTION_RECEIVE_SCROLL = "CUZcng";
  const ACTION_RECEIVE_PROP = "KriJ8h";
  const ACTION_DONAL_CONTINUE = "UhPyoe";
  const ACTION_RECEIVE_LETTER = "ARzdfn";
  const ACTION_RECEIVE_COINS = "oTxB6D";
  const ACTION_COMPLETE = "2rSWNl";
  const ACTION_RELATION_BRAND = "P2OA_C";
  const ACTION_RELATION_ASTRID = "uKqDn7";
  // "(Continues with Changing heirs dialogue.)" markers on this page.
  const ACTION_CONTINUE_CHANGE_HEIRS = new Set([
    "umbqUh", "FtS4yX", "mS8Qly", "z94pTN", "clSfQu",
    "xfoPx0", "YeaEfW", "9yuFB5", "VrAN6W",
  ]);
  const ACTION_SEND_TO_CITIZENS = "mS8Qly";
  const ACTION_ASK_GHRIM = "clSfQu";
  const GHRIM_NAMES_SAILOR = "The sailor who brought you here from the mainland would be the first to see any suspicious visitors.";
  const ACTION_SCROLL_CONTINUE = "YeaEfW";
  const OWN_ACTION_IDS = new Set([
    ACTION_CUTSCENE_BRAND, ACTION_CUTSCENE_ASTRID, ACTION_CUTSCENE_END_BRAND, ACTION_CUTSCENE_END_ASTRID,
    ACTION_RECEIVE_SCROLL, ACTION_RECEIVE_PROP, ACTION_DONAL_CONTINUE, ACTION_RECEIVE_LETTER,
    ACTION_RECEIVE_COINS, ACTION_COMPLETE, ACTION_RELATION_BRAND, ACTION_RELATION_ASTRID,
    ...ACTION_CONTINUE_CHANGE_HEIRS,
  ]);

  const bosses = new Map();
  /** A fire-remains click's approach (see `routeFireRemains`): its line still to play, or the walk on after it. */
  const fireApproach = new WeakMap();
  const FIRE_APPROACHING = 1;
  const FIRE_REWALK = 2;

  let quest;

  const held = (player, itemId, amount = 1) => player.getInventory().getAmount(itemId) >= amount;

  function royalMisc(player) {
    return Number(player.getAttribute(MISC_ATTRIBUTE)) || 0;
  }

  function setRoyalMisc(player, value) {
    player.setAttribute(MISC_ATTRIBUTE, value | 0);
    player.getPacketSender().sendVarbit(VARBIT_ROYAL_MISC, value | 0);
  }

  function advanceMisc(player, value) {
    if (royalMisc(player) < value) setRoyalMisc(player, value);
  }

  function royalEtc(player) {
    return Number(player.getAttribute(ETC_ATTRIBUTE)) || 0;
  }

  function setRoyalEtc(player, value) {
    player.setAttribute(ETC_ATTRIBUTE, value | 0);
    player.getPacketSender().sendVarbit(VARBIT_ROYAL_ETC, value | 0);
  }

  function advanceEtc(player, value) {
    if (royalEtc(player) < value) setRoyalEtc(player, value);
  }

  function hasAttribute(player, key) {
    return (Number(player.getAttribute(key)) || 0) === 1;
  }

  function setAttributeFlag(player, key, value) {
    player.setAttribute(key, value ? 1 : 0);
  }

  function liftStage(player) {
    return Math.max(0, Number(player.getAttribute(LIFT_ATTRIBUTE)) || 0);
  }

  function setLiftStage(player, value) {
    player.setAttribute(LIFT_ATTRIBUTE, value | 0);
    player.getPacketSender().sendVarbit(VARBIT_LIFT_STAGE, value | 0);
  }

  function coalInEngine(player) {
    return Math.max(0, Number(player.getAttribute(COAL_ATTRIBUTE)) || 0);
  }

  function setCoalInEngine(player, value) {
    player.setAttribute(COAL_ATTRIBUTE, value | 0);
    player.getPacketSender().sendVarbit(VARBIT_COAL, value | 0);
  }

  function itemsReturned(player) {
    return Math.max(0, Number(player.getAttribute(ITEMS_RETURNED_ATTRIBUTE)) || 0);
  }

  function setItemsReturned(player, value) {
    player.setAttribute(ITEMS_RETURNED_ATTRIBUTE, value | 0);
    player.getPacketSender().sendVarbit(VARBIT_ETC_ITEMS_RETURNED, value | 0);
  }

  function chapters(player) {
    return Math.max(0, Number(player.getAttribute(CHAPTERS_ATTRIBUTE)) || 0);
  }

  function diaryRead(player) {
    return hasAttribute(player, DIARY_READ_ATTRIBUTE);
  }

  function diaryChapters(player) {
    return Math.max(0, Number(player.getAttribute(DIARY_CHAPTERS_ATTRIBUTE)) || 0) & 0x1f;
  }

  /** rsprox 243/975876 tick 3881: one Read marks all five chapters together. */
  function readDiaryChapters(player, itemId) {
    const mask = diaryChapters(player);
    const available = (1 << (BURNT_DIARY_ITEM_IDS.indexOf(itemId) + 1)) - 1;
    player.setAttribute(DIARY_CHAPTERS_ATTRIBUTE, mask | available);
    for (let bit = 0; bit < 5; bit++) {
      if ((available & (1 << bit)) !== 0 && (mask & (1 << bit)) === 0) {
        player.getPacketSender().sendVarbit(VARBIT_DIARY_READ_1 + bit, 1);
      }
    }
  }

  function married(player) {
    return hasAttribute(player, THRONE_MARRIED_ATTRIBUTE);
  }

  function partnerIsBrand(player) {
    return Number(player.getAttribute(THRONE_PARTNER_ATTRIBUTE)) === THRONE_PARTNER_BRAND;
  }

  function diaryKinship(player) {
    return partnerIsBrand(player) ? "son" : "daughter";
  }

  function questComplete(player, key) {
    const request = { player, key, complete: null };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  /**
   * The ::quest command resets the registered stage but not this plugin's side
   * attributes; clear them the next time the quest is seen unstarted.
   */
  function syncResetSideState(player) {
    if (quest.getStage(player) !== 0) return;
    const dirty =
      royalMisc(player) !== 0 || royalEtc(player) !== 0 ||
      liftStage(player) !== 0 || coalInEngine(player) !== 0 || chapters(player) !== 0 ||
      (Number(player.getAttribute(ROPELOC_ATTRIBUTE)) || 0) !== 0 ||
      (Number(player.getAttribute(FIRE_BITS_ATTRIBUTE)) || 0) !== 0 ||
      hasAttribute(player, MISC_VILLAGERS_ATTRIBUTE) || hasAttribute(player, ETC_VILLAGERS_ATTRIBUTE) ||
      hasAttribute(player, USED_PROP_ATTRIBUTE) || hasAttribute(player, DIARY_READ_ATTRIBUTE) ||
      diaryChapters(player) !== 0 || itemsReturned(player) !== 0 || hasAttribute(player, KNOW_TEENS_ATTRIBUTE) ||
      hasAttribute(player, PLATFORM_TOP_ATTRIBUTE) || hasAttribute(player, CUTSCENE_ATTRIBUTE) ||
      hasAttribute(player, COINS_ATTRIBUTE);
    if (!dirty) return;
    for (const key of [
      MISC_ATTRIBUTE, ETC_ATTRIBUTE, MISC_VILLAGERS_ATTRIBUTE, ETC_VILLAGERS_ATTRIBUTE,
      USED_PROP_ATTRIBUTE, LIFT_ATTRIBUTE, ROPELOC_ATTRIBUTE, CHAPTERS_ATTRIBUTE,
      FIRE_BITS_ATTRIBUTE, DIARY_READ_ATTRIBUTE, PLATFORM_TOP_ATTRIBUTE, COAL_ATTRIBUTE,
      CUTSCENE_ATTRIBUTE, COINS_ATTRIBUTE, DIARY_CHAPTERS_ATTRIBUTE,
      ITEMS_RETURNED_ATTRIBUTE, KNOW_TEENS_ATTRIBUTE,
    ]) {
      player.setAttribute(key, 0);
    }
    sendSideVarbits(player);
  }

  /**
   * A quest completed for the player (the ::quest command, a quest pack) never set the values its dungeon
   * reads: the hole in Etceteria, the lift and the ropeswing. What a played quest leaves behind (capture 91, t22002).
   */
  function settleCompletedState(player) {
    if (!quest.isComplete(player) || royalMisc(player) >= MISC_COMPLETE) return;
    player.setAttribute(MISC_ATTRIBUTE, MISC_COMPLETE);
    player.setAttribute(ETC_ATTRIBUTE, ETC_BOX);
    player.setAttribute(LIFT_ATTRIBUTE, Math.max(liftStage(player), LIFT_DONE));
    player.setAttribute(ROPELOC_ATTRIBUTE, 1);
    player.setAttribute(CHAPTERS_ATTRIBUTE, 5);
    player.setAttribute(COAL_ATTRIBUTE, 0);
    for (const key of [USED_PROP_ATTRIBUTE, CUTSCENE_ATTRIBUTE, KNOW_TEENS_ATTRIBUTE]) setAttributeFlag(player, key, true);
    sendSideVarbits(player);
  }

  function handleStageChanged({ player, key }) {
    if (key === "royal_trouble") settleCompletedState(player);
  }

  function questActive(player) {
    return quest.getStage(player) >= STAGE_STARTED && !quest.isComplete(player);
  }

  function sendSideVarbits(player) {
    const sender = player.getPacketSender();
    sender.sendVarbit(VARBIT_ROYAL_MISC, royalMisc(player));
    sender.sendVarbit(VARBIT_ROYAL_ETC, royalEtc(player));
    sender.sendVarbit(VARBIT_MISC_VILLAGERS, hasAttribute(player, MISC_VILLAGERS_ATTRIBUTE) ? 1 : 0);
    sender.sendVarbit(VARBIT_ETC_VILLAGERS, hasAttribute(player, ETC_VILLAGERS_ATTRIBUTE) ? 1 : 0);
    sender.sendVarbit(VARBIT_USED_MINING_PROP, hasAttribute(player, USED_PROP_ATTRIBUTE) ? 1 : 0);
    sender.sendVarbit(VARBIT_LIFT_STAGE, liftStage(player));
    sender.sendVarbit(VARBIT_ROPELOC, Number(player.getAttribute(ROPELOC_ATTRIBUTE)) || 0);
    sender.sendVarbit(VARBIT_CHAPTERS, chapters(player));
    const diary = diaryChapters(player);
    for (let bit = 0; bit < 5; bit++) {
      sender.sendVarbit(VARBIT_DIARY_READ_1 + bit, (diary >> bit) & 1);
    }
    sender.sendVarbit(VARBIT_NOTICED_FIRES, chapters(player) > 0 ? 1 : 0);
    sender.sendVarbit(VARBIT_PLATFORM_AT_TOP, hasAttribute(player, PLATFORM_TOP_ATTRIBUTE) ? 1 : 0);
    sender.sendVarbit(VARBIT_COAL, coalInEngine(player));
    sender.sendVarbit(VARBIT_KIDS_CUTSCENE, hasAttribute(player, CUTSCENE_ATTRIBUTE) ? 1 : 0);
    sender.sendVarbit(VARBIT_ETC_ITEMS_RETURNED, itemsReturned(player));
    sender.sendVarbit(VARBIT_MISC_KNOW_TEENS, hasAttribute(player, KNOW_TEENS_ATTRIBUTE) ? 1 : 0);
  }

  function movePlayer(player, tile) {
    player.moveTo(new Location(tile.x, tile.y, tile.z ?? player.getLocation().getZ()));
  }

  /** Plays a named variant through NpcDialogues; falls back to the runtime replay. */
  function playVariant(player, npcId, variant, select) {
    const request = { player, npcId, variant, select, handled: false };
    api.emitCustomEvent("npc-dialogue:start", request);
    if (!request.handled) startTranscript(api, player, npcId, PAGE, variant, select);
  }

  /** A message-only variant (repair messages, fire remains); no chathead is used. `select` picks its steps. */
  function playMessages(player, variant, select) {
    startTranscript(api, player, DONAL_NPC_ID, PAGE, variant, select);
  }

  /**
   * Runs on the next tick's task phase, before that tick's movement. The owner is no player's, so a walk this tick's own
   * click goes on to queue does not cancel it. Delay 1: a countdown steps down then runs, so 1 fires on its first tick.
   */
  function nextTick(action) {
    const { CountdownTask, TaskManager } = api.core;
    TaskManager.submit(new CountdownTask({}, 1, () => action()));
  }

  function replayNextTick(player, action) {
    const { CountdownTask, TaskManager } = api.core;
    if (!CountdownTask || !TaskManager) {
      action();
      return;
    }
    TaskManager.submit(
      new CountdownTask({}, 1, () => {
        if (player.isRegistered?.() === false) return;
        action();
      })
    );
  }

  /** A real client player (a stub player's packets cannot carry a scene). */
  const realPlayer = (player) => typeof player?.getSession === "function";

  function handleThroneSceneEnd(player, scene) {
    if (scene?.name !== THRONE_SCENE_NAME) return;
    THRONE_PLAYERS.delete(player);
    Scenes.closeFade(player);
  }

  /**
   * The quest-start cutscene (actions SQJNBj/kIbgqV): fade out under cutscene controls, restage the
   * throne room in a copy, bring Brand and Astrid in facing the player, hold the captured camera
   * while their conversation auto-plays, and land back at (2501, 3861, 1) at its end (ticks
   * 20604-20783). An interruption before the end action leaves the stage at 10, as today.
   */
  function startThroneCutscene(player, event) {
    if (!realPlayer(player) || THRONE_PLAYERS.has(player)) return false;
    THRONE_PLAYERS.add(player);
    Scenes.fade(player, true);
    Scenes.controls(player, true, true);
    event.wait = (resume) => {
      Scenes.later(player, THRONE_OPEN_TICKS, () => openThroneScene(player));
      Scenes.later(player, THRONE_CAST_TICKS, () => spawnThroneCast(player));
      Scenes.later(player, THRONE_CAMERA_TICKS, () => {
        if (Scenes.get(player)?.name === THRONE_SCENE_NAME) {
          Scenes.camera(player, THRONE_CAMERA[0], THRONE_CAMERA[1], THRONE_CAMERA_RATES);
        }
      });
      Scenes.later(player, THRONE_FADE_IN_TICKS, () => Scenes.fade(player, false));
      Scenes.later(player, THRONE_RESUME_TICKS, () => {
        const sender = player.getPacketSender();
        sender.sendSong(THRONE_MUSIC);
        if (typeof sender.sendJingle === "function") sender.sendJingle(THRONE_JINGLE);
        resume();
      });
    };
    return true;
  }

  function openThroneScene(player) {
    Scenes.open(player, THRONE_SCENE_NAME, THRONE_BOUNDS, {}, {
      instance: { sourceChunk: THRONE_SOURCE_CHUNK, size: 13 },
      at: THRONE_PLAYER_TILE,
      exit: THRONE_EXIT,
    });
    Scenes.later(player, THRONE_BACKSTOP_TICKS, () => endThroneCutscene(player, true));
  }

  function spawnThroneCast(player) {
    const scene = Scenes.get(player);
    if (scene?.name !== THRONE_SCENE_NAME) return;
    Scenes.actor(scene, NpcIdentifiers.PRINCE_BRAND_2, [2502, 3859, 1], [2501, 3861]);
    Scenes.actor(scene, NpcIdentifiers.PRINCESS_ASTRID_2, [2501, 3859, 1], [2501, 3861]);
  }

  /** Fade out, drop the copy at the player's throne tile; the end action's stage turn is the caller's. */
  function endThroneCutscene(player, backstop = false) {
    if (!THRONE_PLAYERS.delete(player)) return;
    Scenes.fade(player, true);
    Scenes.later(player, THRONE_END_TICKS, () => {
      if (Scenes.get(player)?.name === THRONE_SCENE_NAME) Scenes.end(player, false);
      if (!backstop && quest.getStage(player) < STAGE_PARTNER) quest.setStage(player, STAGE_PARTNER);
      Scenes.fade(player, false);
    });
  }

  function giveItem(player, itemId, amount = 1) {
    player.getInventory().adds(itemId, amount);
  }

  function takeItem(player, itemId, amount = 1) {
    player.getInventory().deleteNumber(itemId, amount);
  }

  // ==========================================================================
  // Variant selection
  // ==========================================================================

  function selectVariant({ npcId, player }) {
    if (!player) return null;
    syncResetSideState(player);
    if (npcId === KING_VARGAS_NPC_ID) return selectVargas(player);
    if (npcId === QUEEN_SIGRID_NPC_ID) return selectSigrid(player);
    if (PRINCE_BRAND_NPC_IDS.has(npcId)) return selectBrand(player);
    if (PRINCESS_ASTRID_NPC_IDS.has(npcId)) return selectAstrid(player);
    if (ADVISOR_GHRIM_NPC_IDS.has(npcId)) return selectGhrim(player);
    if (MISC_WORKER_NPC_IDS.has(npcId)) return selectMiscWorker(player, npcId);
    if (ETC_VILLAGER_NPC_IDS.has(npcId)) return selectEtcVillager(player, npcId);
    if (SAILOR_NPC_IDS.has(npcId)) return selectSailor(player);
    if (npcId === DUNGEON_GUARD_NPC_ID) return selectDungeonGuard(player);
    if (npcId === DONAL_NPC_ID) return selectDonal(player);
    return null;
  }

  function variant(page, name) {
    return { page, variant: name };
  }

  /**
   * rsprox 227/00091 ticks through the whole investigation: a Miscellanian's story opens Queen Sigrid (royal_etc 10), an
   * Etceterian's then King Vargas, who names Ghrim (royal_misc 20), who names the sailor (30). Reporting to Vargas before
   * Sigrid and going back to her after her citizens are both allowed and change nothing live needs.
   */
  const heardMiscellanians = (player) => royalMisc(player) >= MISC_REPORTED
    || (royalMisc(player) >= MISC_INVESTIGATE && hasAttribute(player, MISC_VILLAGERS_ATTRIBUTE));
  const heardBoth = (player) => heardMiscellanians(player)
    && (hasAttribute(player, ETC_VILLAGERS_ATTRIBUTE) || royalEtc(player) >= ETC_REPORTED);

  function selectGhrim(player) {
    const stage = quest.getStage(player);
    if (!questComplete(player, "throne_of_miscellania")) return null;
    if (stage >= STAGE_COMPLETE) return variant(GHRIM_PAGE, V_GHRIM_POST);
    if (royalMisc(player) >= MISC_SCROLL) return variant(PAGE, V_GHRIM_DUNGEON_2);
    if (royalMisc(player) >= MISC_GHRIM || (royalMisc(player) >= MISC_REPORTED && heardBoth(player))) return variant(PAGE, V_GHRIM_DUNGEON);
    if (stage === STAGE_STARTED) return variant(PAGE, V_GHRIM_WAIT);
    return variant(PAGE, V_GHRIM_MAIN);
  }

  function selectVargas(player) {
    const stage = quest.getStage(player);
    if (stage === 0) return null; // Throne of Miscellania's post-quest Vargas
    if (stage >= STAGE_COMPLETE) return variant(PAGE, V_VARGAS_POST);
    if (stage === STAGE_STARTED) return variant(PAGE, V_VARGAS_AFTER_START);
    const misc = royalMisc(player);
    if (royalEtc(player) >= ETC_BOX) return variant(PAGE, V_VARGAS_AT_PEACE);
    if (misc >= MISC_SCROLL) return variant(PAGE, V_VARGAS_SCROLL_AGAIN);
    if (misc >= MISC_SAILOR) return variant(PAGE, V_VARGAS_ASK);
    if (misc >= MISC_GHRIM) return variant(PAGE, V_VARGAS_DUNGEON);
    if (heardBoth(player)) return variant(PAGE, V_VARGAS_DUNGEON);
    return variant(PAGE, heardMiscellanians(player) ? V_VARGAS_REPORT : V_VARGAS_SPEAK);
  }

  function selectSigrid(player) {
    const stage = quest.getStage(player);
    if (stage === 0) return null; // Throne of Miscellania's post-quest Sigrid
    if (stage >= STAGE_COMPLETE) return variant(PAGE, V_SIGRID_POST);
    if (royalEtc(player) >= ETC_BOX) return variant(PAGE, V_SIGRID_AGAIN);
    if (royalEtc(player) >= ETC_SIGRID && (held(player, HEAVY_BOX_ITEM_ID) || royalMisc(player) >= MISC_BOSS)) {
      return variant(PAGE, V_SIGRID_BOX);
    }
    if (royalEtc(player) >= ETC_REPORTED) return variant(PAGE, V_SIGRID_AGAIN);
    if (royalEtc(player) >= ETC_SIGRID) {
      return hasAttribute(player, ETC_VILLAGERS_ATTRIBUTE)
        ? variant(PAGE, V_SIGRID_RETURN)
        : variant(PAGE, V_SIGRID_SEARCH);
    }
    if (heardMiscellanians(player)) return variant(PAGE, V_SIGRID_FIRST);
    return null;
  }

  function selectBrand(player) {
    const stage = quest.getStage(player);
    if (stage === 0) return null; // Throne of Miscellania's post-quest Brand
    if (stage >= STAGE_COMPLETE) return variant(PAGE, V_BRAND_POST);
    if (stage === STAGE_STARTED) return variant(PAGE, V_BRAND_START);
    return variant(PAGE, V_BRAND_INVESTIGATE);
  }

  function selectAstrid(player) {
    const stage = quest.getStage(player);
    if (stage === 0) return null; // Throne of Miscellania's post-quest Astrid
    if (stage >= STAGE_COMPLETE) return variant(PAGE, V_ASTRID_POST);
    if (stage === STAGE_STARTED) return variant(PAGE, V_ASTRID_START);
    return variant(PAGE, V_ASTRID_INVESTIGATE);
  }

  function selectMiscWorker(player, npcId) {
    const misc = royalMisc(player);
    if (misc < MISC_INVESTIGATE || misc >= MISC_GHRIM) {
      if (!questComplete(player, "throne_of_miscellania")) return null;
      if (npcId === NpcIdentifiers.GARDENER_GUNNHILD) return variant(GUNNHILD_PAGE, V_GUNNHILD_AFTER_THRONE);
      if (npcId === NpcIdentifiers.LUMBERJACK_LEIF) return variant(LEIF_PAGE, V_LEIF_AFTER_THRONE);
      return variant(MAGNUS_PAGE, V_MAGNUS_AFTER_THRONE);
    }
    if (!hasAttribute(player, MISC_VILLAGERS_ATTRIBUTE)) {
      setAttributeFlag(player, MISC_VILLAGERS_ATTRIBUTE, true);
      player.getPacketSender().sendVarbit(VARBIT_MISC_VILLAGERS, 1);
    }
    if (npcId === NpcIdentifiers.GARDENER_GUNNHILD) return variant(PAGE, V_GUNNHILD);
    if (npcId === NpcIdentifiers.LUMBERJACK_LEIF) return variant(PAGE, V_LEIF);
    return variant(PAGE, V_MAGNUS);
  }

  function selectEtcVillager(player, npcId) {
    if (quest.isComplete(player)) {
      if (npcId === NpcIdentifiers.MATILDA) return variant("Matilda", "standard-dialogue-after-completing-royal-trouble");
      if (npcId === NpcIdentifiers.HELGA) return variant("Helga", "standard-dialogue-after-royal-trouble");
      if (npcId === NpcIdentifiers.ASHILD) return variant("Ashild", "standard-dialogue-after-royal-trouble");
      if (npcId === NpcIdentifiers.MOLDOF) return variant("Moldof", "standard-dialogue-after-royal-trouble");
      if (npcId === NpcIdentifiers.HAMING) return variant("Haming", "standard-dialogue-after-royal-trouble");
      return variant("Arnor", "after-royal-trouble");
    }
    if (npcId === NpcIdentifiers.HAMING) return null; // his own before-variant carries the investigation menu
    if (royalEtc(player) !== ETC_SIGRID) return null;
    if (!hasAttribute(player, ETC_VILLAGERS_ATTRIBUTE)) {
      setAttributeFlag(player, ETC_VILLAGERS_ATTRIBUTE, true);
      player.getPacketSender().sendVarbit(VARBIT_ETC_VILLAGERS, 1);
    }
    if (npcId === NpcIdentifiers.MATILDA) return variant(PAGE, V_MATILDA);
    if (npcId === NpcIdentifiers.HELGA) return variant(PAGE, V_HELGA);
    if (npcId === NpcIdentifiers.ASHILD) return variant(PAGE, V_ASHILD);
    if (npcId === NpcIdentifiers.MOLDOF) return variant(PAGE, V_MOLDOF);
    return variant(PAGE, V_ARNOR);
  }

  function selectSailor(player) {
    if (royalMisc(player) !== MISC_GHRIM) return null;
    return variant(PAGE, V_SAILOR);
  }

  function selectDungeonGuard(player) {
    const stage = quest.getStage(player);
    if (stage === 0) return null;
    if (quest.isComplete(player)) return variant(GUARD_PAGE, V_GUARD_POST);
    const misc = royalMisc(player);
    if (misc < MISC_SCROLL) return variant(PAGE, V_GUARD_NO_SCROLL);
    if (misc === MISC_SCROLL) return variant(PAGE, V_GUARD_SCROLL);
    return null;
  }

  function selectDonal(player) {
    const stage = quest.getStage(player);
    if (stage === 0) return null;
    const misc = royalMisc(player);
    if (misc >= MISC_DONAL) return variant(PAGE, V_DONAL_AGAIN);
    if (misc >= MISC_DUNGEON) return variant(PAGE, V_DONAL);
    return null;
  }

  // ==========================================================================
  // Conditions
  // ==========================================================================

  function answerCondition({ npcId, player, stepId }) {
    if (!player || !OWN_CONDITION_IDS.has(stepId)) return null;
    switch (stepId) {
      case COND_ASTRID_RELATION:
      case COND_ASTRID_RELATION_2:
      case COND_GHRIM_ASTRID:
        return !partnerIsBrand(player);
      case COND_BRAND_RELATION:
      case COND_BRAND_RELATION_2:
      case COND_GHRIM_BRAND:
        return partnerIsBrand(player);
      case COND_MARRIED:
        return married(player);
      case COND_NOT_MARRIED:
        return !married(player);
      case COND_HAS_SCROLL:
        return held(player, SCROLL_ITEM_ID);
      case COND_LOST_SCROLL:
        return royalMisc(player) >= MISC_SAILOR && !held(player, SCROLL_ITEM_ID);
      case COND_LOST_PROP:
        return royalMisc(player) >= MISC_DONAL && !held(player, MINING_PROP_ITEM_ID);
      case COND_HAS_BOX_GUARD:
      case COND_HAS_BOX_SIGRID:
        return held(player, HEAVY_BOX_ITEM_ID);
      case COND_LOST_BOX_GUARD:
      case COND_LOST_BOX_SIGRID:
        return royalMisc(player) >= MISC_BOSS && !ownsHeavyBox(player);
      case COND_HAS_LETTER_SIGRID:
      case COND_HAS_LETTER_VARGAS:
        return held(player, LETTER_ITEM_ID);
      case COND_LOST_LETTER_SIGRID:
      case COND_LOST_LETTER_VARGAS:
        return royalEtc(player) >= ETC_BOX && !held(player, LETTER_ITEM_ID);
      default:
        return null;
    }
  }

  /** Side effects for a condition branch the runtime actually played. */
  function handleConditionChosen(event) {
    const { player, stepId } = event;
    if (!player || !OWN_CONDITION_IDS.has(stepId)) return;
    switch (stepId) {
      case COND_LOST_SCROLL:
        if (!held(player, SCROLL_ITEM_ID)) giveItem(player, SCROLL_ITEM_ID);
        advanceMisc(player, MISC_SCROLL);
        break;
      case COND_LOST_PROP:
        if (!held(player, MINING_PROP_ITEM_ID)) giveItem(player, MINING_PROP_ITEM_ID);
        break;
      case COND_LOST_BOX_GUARD:
        if (!ownsHeavyBox(player)) giveItem(player, HEAVY_BOX_ITEM_ID);
        break;
      case COND_HAS_BOX_SIGRID:
        if (held(player, HEAVY_BOX_ITEM_ID)) takeItem(player, HEAVY_BOX_ITEM_ID);
        break;
      case COND_LOST_LETTER_SIGRID:
        if (!held(player, LETTER_ITEM_ID)) giveItem(player, LETTER_ITEM_ID);
        break;
      case COND_HAS_LETTER_VARGAS:
        if (held(player, LETTER_ITEM_ID)) takeItem(player, LETTER_ITEM_ID);
        break;
      default:
        break;
    }
  }

  // ==========================================================================
  // Hooks, choices, lines, actions
  // ==========================================================================

  function handleStartHook(event) {
    const { player, npcId, hook } = event;
    if (!player || hook !== START_HOOK || !ADVISOR_GHRIM_NPC_IDS.has(npcId)) return;
    if (quest.getStage(player) !== 0) return;
    if (!questComplete(player, "throne_of_miscellania")) {
      player.sendMessage("You must complete Throne of Miscellania before you can help with this.");
      return;
    }
    quest.setStage(player, STAGE_STARTED);
    sendSideVarbits(player);
  }

  function handleChoice(event) {
    const { player, npcId, option } = event;
    if (!player || typeof option !== "string") return;
    if (npcId === KING_VARGAS_NPC_ID && royalMisc(player) === 0 && quest.getStage(player) === STAGE_PARTNER) {
      if (option === "Right away, your Majesty." || option === "I'm sorry, I have some other things to do.") {
        setRoyalMisc(player, MISC_INVESTIGATE);
      }
      return;
    }
    if (SAILOR_NPC_IDS.has(npcId) && option === "I'm looking for a sailor..." && royalMisc(player) === MISC_GHRIM) {
      setRoyalMisc(player, MISC_SAILOR);
      return;
    }
    if (npcId === QUEEN_SIGRID_NPC_ID) {
      if (royalEtc(player) === 0 && heardMiscellanians(player)) {
        if (option === "Of course, it's my duty." || option === "Of course not, it's not my fault.") {
          setRoyalEtc(player, ETC_SIGRID);
        }
        return;
      }
      if (royalEtc(player) === ETC_SIGRID && hasAttribute(player, ETC_VILLAGERS_ATTRIBUTE)) {
        if (option === "I suppose so..." || option === "Me?") {
          setRoyalEtc(player, ETC_REPORTED);
        }
      }
    }
  }

  /** The Fremennik name from The Fremennik Trials (its "fremennik-trials:name" event), else the display name. */
  function fremennikName(player) {
    const request = { player, name: null };
    api.emitCustomEvent("fremennik-trials:name", request);
    return request.name ?? player.getDisplayName?.() ?? "";
  }

  function handleDialogueLine(event) {
    const { player, text } = event;
    if (!player || typeof text !== "string") return;
    // 227/00091: royal_misc turns 30 as this line is continued.
    if (ADVISOR_GHRIM_NPC_IDS.has(event.npcId) && text === GHRIM_NAMES_SAILOR) {
      event.after = () => advanceMisc(player, MISC_GHRIM);
    }
    // Signy: the player's heir, whoever the player is ("The one who married the princess.", RSProx 975876 tick 4102).
    event.text = event.text.replace(/^(So you're the adventurer .* the )\[prince\/princess\]/, `$1${partnerIsBrand(player) ? "prince" : "princess"}`);
    // Inside the throne-room cutscene every line is spoken and moves on by itself (no continue):
    // held roughly as long as the capture takes to say it.
    if (Scenes.get(player)?.name === THRONE_SCENE_NAME) {
      event.holdTicks = 3 + Math.ceil(text.length / 16);
      event.advance = true;
    }
    if (!event.text.includes("[Fremennik name]") && !event.text.includes("Dalkar") &&
      !event.text.includes("[dear/dear friend]") && !event.text.includes("[dear/[Fremennik name]]")) {
      return;
    }
    const name = fremennikName(player);
    let line = event.text.split("[dear/[Fremennik name]]").join(married(player) ? "dear" : name);
    line = line.split("[Fremennik name]").join(name);
    line = line.split("[dear/dear friend]").join(married(player) ? "dear" : "dear friend");
    line = line.split("Dalkar").join(name);
    event.text = line;
  }

  function handleAction(event) {
    const { player, stepId } = event;
    if (!player) return;
    if (stepId === CUTSCENE_END_ACTION) {
      const sender = player.getPacketSender();
      sender.sendCameraMoveTo(KIDS_REVEAL_MOVE.x, KIDS_REVEAL_MOVE.y, KIDS_REVEAL_MOVE.height,
        { rate: KIDS_REVEAL_MOVE.rate, rate2: 0 });
      sender.sendCameraLookAt(KIDS_REVEAL_LOOK.x, KIDS_REVEAL_LOOK.y, KIDS_REVEAL_LOOK.height,
        { rate: KIDS_REVEAL_LOOK.rate, rate2: 0 });
      sender.sendCameraLookAt(KIDS_REVEAL_RETARGET.x, KIDS_REVEAL_RETARGET.y, KIDS_REVEAL_RETARGET.height,
        { rate: KIDS_REVEAL_RETARGET.rate, rate2: 0 });
      replayNextTick(player, () => {
        player.getPacketSender().sendCameraReset();
        player.getPacketSender().sendVarbit(VARBIT_KIDS_CUTSCENE, 1);
        movePlayer(player, KIDS_EXIT_TILE);
      });
      return;
    }
    if (!OWN_ACTION_IDS.has(stepId)) return;
    if (ACTION_CONTINUE_CHANGE_HEIRS.has(stepId)) {
      if (stepId === ACTION_SEND_TO_CITIZENS) advanceMisc(player, MISC_INVESTIGATE);
      if (stepId === ACTION_ASK_GHRIM) advanceMisc(player, MISC_REPORTED);
      if (stepId === ACTION_SCROLL_CONTINUE) advanceMisc(player, MISC_SCROLL);
      event.handled = true;
      event.end = true;
      return;
    }
    if (stepId === ACTION_CUTSCENE_BRAND || stepId === ACTION_CUTSCENE_ASTRID) {
      if (!startThroneCutscene(player, event)) event.handled = true; // a stub player keeps the plain talk
      return;
    }
    if (stepId === ACTION_CUTSCENE_END_BRAND || stepId === ACTION_CUTSCENE_END_ASTRID) {
      event.handled = true;
      event.end = true;
      if (THRONE_PLAYERS.has(player)) {
        endThroneCutscene(player); // fades out and turns the stage as the copy drops (tick 20781)
      } else if (quest.getStage(player) < STAGE_PARTNER) {
        quest.setStage(player, STAGE_PARTNER);
      }
      return;
    }
    if (stepId === ACTION_RECEIVE_SCROLL) {
      event.handled = true;
      if (!held(player, SCROLL_ITEM_ID)) giveItem(player, SCROLL_ITEM_ID);
      advanceMisc(player, MISC_SCROLL);
      return;
    }
    if (stepId === ACTION_RECEIVE_PROP) {
      event.handled = true;
      if (!held(player, MINING_PROP_ITEM_ID)) giveItem(player, MINING_PROP_ITEM_ID);
      advanceMisc(player, MISC_DONAL);
      return;
    }
    if (stepId === ACTION_DONAL_CONTINUE) {
      event.handled = true;
      if (!held(player, MINING_PROP_ITEM_ID)) giveItem(player, MINING_PROP_ITEM_ID);
      advanceMisc(player, MISC_DONAL);
      return;
    }
    if (stepId === ACTION_RECEIVE_LETTER) {
      event.handled = true;
      if (!held(player, LETTER_ITEM_ID)) giveItem(player, LETTER_ITEM_ID);
      advanceEtc(player, ETC_BOX);
      setItemsReturned(player, ETC_STOLEN_ITEMS_RETURNED);
      return;
    }
    if (stepId === ACTION_RECEIVE_COINS) {
      event.handled = true;
      if (!hasAttribute(player, COINS_ATTRIBUTE)) {
        setAttributeFlag(player, COINS_ATTRIBUTE, true);
        if (held(player, COINS_ITEM_ID) || player.getInventory().getFreeSlots() > 0) {
          giveItem(player, COINS_ITEM_ID, 20000);
        } else {
          api.getItemOnGroundManager().registerLocation(
            player,
            new Item(COINS_ITEM_ID, 20000),
            player.getLocation()
          );
        }
      }
      return;
    }
    if (stepId === ACTION_COMPLETE) {
      event.handled = true;
      event.end = true;
      if (!quest.isComplete(player) && royalEtc(player) >= ETC_BOX) {
        setRoyalMisc(player, MISC_COMPLETE);
        setAttributeFlag(player, MISC_VILLAGERS_ATTRIBUTE, false);
        setAttributeFlag(player, ETC_VILLAGERS_ATTRIBUTE, false);
        setAttributeFlag(player, DIARY_READ_ATTRIBUTE, false);
        player.setAttribute(DIARY_CHAPTERS_ATTRIBUTE, 0);
        setAttributeFlag(player, KNOW_TEENS_ATTRIBUTE, true);
        setItemsReturned(player, 0);
        setCoalInEngine(player, 0);
        sendSideVarbits(player);
        quest.complete(player);
      }
      return;
    }
    if (stepId === ACTION_RELATION_BRAND || stepId === ACTION_RELATION_ASTRID) {
      event.handled = true;
      event.end = true;
    }
  }

  // ==========================================================================
  // NPC interactions the transcript index cannot select (sliced variants)
  // ==========================================================================

  function sliceCutscene(steps) {
    const end = steps.findIndex((step) => step?.id === "P_Qf1k");
    return end === -1 ? steps : steps.slice(0, end + 1);
  }

  function sliceKidsTalk(steps) {
    const end = steps.findIndex((step) => step?.id === "P_Qf1k");
    return end === -1 ? steps : steps.slice(end + 1);
  }

  function handleNpcInteraction(event) {
    const { player, npcId, clickType } = event;
    if (!player || !Number.isInteger(clickType)) return;
    const option = event.definition?.getActions?.()[clickType - 1];
    if (option !== "Talk-to") return;
    if (!KID_NPC_IDS.has(npcId)) return;
    if (!questActive(player) || royalMisc(player) < MISC_DUNGEON) return;
    event.handled = true;
    if (royalMisc(player) < MISC_KIDS) advanceMisc(player, MISC_KIDS);
    playVariant(player, ARMOD_NPC_ID, V_KIDS, sliceKidsTalk);
  }

  function handleHoleGuardTalk(event) {
    const { player, npcId } = event;
    if (npcId !== HOLE_GUARD_NPC_ID) return false;
    if (quest.isComplete(player)) {
      startTranscript(api, player, HOLE_GUARD_NPC_ID, "Guard (Etceteria)", "standard-dialogue-after-royal-trouble");
      return true;
    }
    if (!questActive(player) || royalMisc(player) < MISC_BOSS) return false;
    // npc 1100's index has no Royal Trouble page (only 1099's does), so the
    // index cannot pick the variant; play it straight from the page instead.
    const variant = royalEtc(player) >= ETC_BOX ? V_GUARD_BACK : V_GUARD_HOLE;
    startTranscript(api, player, HOLE_GUARD_NPC_ID, PAGE, variant);
    return true;
  }

  // ==========================================================================
  // Objects
  // ==========================================================================

  function handleObjectInteraction(event) {
    const { player, objectId, clickType } = event;
    if (!player || clickType !== 1) return;
    if (quest.isComplete(player) && WAYS_IN.has(objectId)) {
      event.handled = true;
      if (!canEnterDeeper(player)) return;
      squeezeCrack(player, WAYS_IN.get(objectId));
      if (objectId === CRACK_IN_OBJECT_ID) bringLift(player, false);
      awardPassageExperience(player);
      return;
    }
    if (objectId === TUNNEL_OUT_OBJECT_ID) {
      event.handled = true;
      crawlTunnel(player, WAYS_OUT.get(objectId), () => bringLift(player, true));
      return;
    }
    if (WAYS_OUT.has(objectId)) {
      event.handled = true;
      squeezeCrack(player, WAYS_OUT.get(objectId));
      return;
    }
    if (objectId === CRACK_IN_OBJECT_ID) {
      event.handled = true;
      squeezeMiningCrack(player);
      return;
    }
    if (objectId === TUNNEL_IN_OBJECT_ID) {
      event.handled = true;
      enterTunnelFromPlankRoom(player);
      return;
    }
    if (objectId === FREMENNIK_CRACK_IN_OBJECT_ID) {
      event.handled = true;
      squeezeFremennikCrack(player);
      return;
    }
    if (objectId === SNAKE_CRACK_IN_OBJECT_ID || objectId === SNAKE_CRACK_OUT_OBJECT_ID) {
      event.handled = true;
      squeezeSnakeCrack(player, objectId);
      return;
    }
    if (objectId === LIGHT_EXIT_MULTILOC_ID) {
      event.handled = true;
      climbCaveExit(player);
      return;
    }
    if (objectId === ETCETERIA_HOLE_OBJECT_ID) {
      // The cache shows the hole from the snake's death on, and it opens with the quest's end (Wiki, Hole (Etceteria)).
      if (!questActive(player) || royalMisc(player) < MISC_BOSS) return;
      event.handled = true;
      startTranscript(api, player, HOLE_GUARD_NPC_ID, PAGE, V_GUARD_BACK);
      return;
    }
    if (objectId === PICKAXE_ROCK_OBJECT_ID) {
      event.handled = true;
      if (!held(player, BRONZE_PICKAXE_ITEM_ID)) giveItem(player, BRONZE_PICKAXE_ITEM_ID);
      return;
    }
    if (objectId === CRATE_BEAM_OBJECT_ID) {
      event.handled = true;
      giveItem(player, BEAM_ITEM_ID);
      playMessages(player, V_TAKE_BEAM);
      return;
    }
    if (objectId === CRATE_PULLEY_OBJECT_ID) {
      event.handled = true;
      giveItem(player, PULLEY_BEAM_ITEM_ID);
      playMessages(player, V_TAKE_PULLEY);
      return;
    }
    if (objectId === CRATE_ROPE_OBJECT_ID) {
      event.handled = true;
      giveItem(player, ROPE_ITEM_ID);
      playMessages(player, V_TAKE_ROPE);
      return;
    }
    if (FIRE_BITS.has(objectId)) {
      event.handled = true;
      if (fireApproach.get(player) === FIRE_APPROACHING) noticeFire(player, event.object);
      else searchFireRemains(player, objectId);
      return;
    }
    if (objectId === SLIPPERY_ROCKS_OBJECT_ID) {
      event.handled = true;
      playMessages(player, V_ROCKS_LOOK);
      return;
    }
    if (objectId === ROPESWING_MULTILOC_ID || objectId === ROPESWING_OBJECT_ID) {
      event.handled = true;
      useRopeswing(player, objectId, event.object);
      return;
    }
    if (objectId === LIFT_PLATFORM_MULTILOC_ID) {
      event.handled = true;
      useLift(player, false);
      return;
    }
    if (objectId === LIFT_TOP_MULTILOC_ID) {
      event.handled = true;
      useLift(player, true);
    }
  }

  function canEnterDeeper(player) {
    if (player.getSkillManager().getCurrentLevel(Skill.AGILITY) >= 40) return true;
    player.sendMessage("You need an Agility level of 40 to go further into the dungeon.");
    return false;
  }

  function awardPassageExperience(player) {
    player.getSkillManager().addExperiences(Skill.AGILITY, 1);
  }

  function squeezeMiningCrack(player) {
    if (!questActive(player)) return;
    if (!hasAttribute(player, USED_PROP_ATTRIBUTE)) {
      playVariant(player, ARMOD_NPC_ID, V_PROP_REFUSE);
      return;
    }
    if (!canEnterDeeper(player)) return;
    squeezeCrack(player, WAYS_IN.get(CRACK_IN_OBJECT_ID));
    bringLift(player, false);
    awardPassageExperience(player);
  }

  /**
   * A crevice crossed in one tick: the line, the move, seq 2595 and both sounds together (91 t21336, 243/975876 t3543,
   * the first crevice inwards). Ours: the ways out and the second crevice, none recorded but into the scene, play the same.
   */
  function squeezeCrack(player, to) {
    player.sendMessage(CRACK_SQUEEZE_MESSAGE);
    movePlayer(player, to);
    player.performAnimation(new api.core.Animation(CRACK_LEAVE_ANIMATION));
    player.getPacketSender().sendSound(SQUEEZE_IN_SOUND, 1, 0);
    player.getPacketSender().sendSound(SQUEEZE_OUT_SOUND, 1, 0);
  }

  /** A crossing of two ticks: the line, `enter` and squeeze_in, then a tick later the move, `leave` and squeeze_out. */
  function squeezeThrough(player, { message, enter, leave, to, arrived }) {
    player.sendMessage(message);
    player.performAnimation(new api.core.Animation(enter));
    player.getPacketSender().sendSound(SQUEEZE_IN_SOUND, 1, 0);
    const session = player.getSession();
    const from = player.getLocation();
    const [x, y, z] = [from.getX(), from.getY(), from.getZ()];
    nextTick(() => {
      // Through only if still here: not logged out, dead, or taken elsewhere meanwhile.
      if (player.getSession() !== session || player.isRegistered?.() === false || player.getHitpoints() <= 0) return;
      const at = player.getLocation();
      if (at.getX() !== x || at.getY() !== y || at.getZ() !== z) return;
      movePlayer(player, to);
      player.performAnimation(new api.core.Animation(leave));
      player.getPacketSender().sendSound(SQUEEZE_OUT_SOUND, 1, 0);
      arrived?.();
    });
  }

  function crawlTunnel(player, to, arrived) {
    squeezeThrough(player, { message: TUNNEL_SQUEEZE_MESSAGE, enter: CRAWL_ANIMATION, leave: CRAWL_ANIMATION, to, arrived });
  }

  /**
   * Capture 91's lift stays at the top (stage 9) after its one ride, quest done or not, and a lift that is
   * up shows the bottom no platform to use. No recording has a second visit, so this is ours: a lift that
   * has been ridden waits at the end its player arrives at.
   */
  function bringLift(player, toTop) {
    if (liftStage(player) < LIFT_DONE) return;
    setLiftStage(player, toTop ? LIFT_AT_TOP : LIFT_DONE);
    setAttributeFlag(player, PLATFORM_TOP_ATTRIBUTE, toTop);
    player.getPacketSender().sendVarbit(VARBIT_PLATFORM_AT_TOP, toTop ? 1 : 0);
  }

  function enterTunnelFromPlankRoom(player) {
    if (!canEnterDeeper(player)) return;
    if ([...PULLEY_ITEMS].some((id) => held(player, id))) {
      for (const id of PULLEY_ITEMS) {
        if (held(player, id)) takeItem(player, id, player.getInventory().getAmount(id));
      }
      playMessages(player, V_TUNNEL_BEAMS);
    }
    // Capture 91 tunnels from (2510,10287,1) to the walkable ledge at (2514,10291,0).
    crawlTunnel(player, { x: 2514, y: 10291, z: 0 }, () => awardPassageExperience(player));
  }

  function squeezeFremennikCrack(player) {
    if (!questActive(player)) return;
    const watched = hasAttribute(player, CUTSCENE_ATTRIBUTE);
    // Older completed reads can have only the first chapter flag. The milestone survives login.
    if (chapters(player) < 5 || !diaryRead(player) || (!watched && royalMisc(player) < MISC_DIARY)) {
      playVariant(player, ARMOD_NPC_ID, V_CREVICE_LOCKED);
      return;
    }
    if (!canEnterDeeper(player)) return;
    if (!watched) {
      setAttributeFlag(player, CUTSCENE_ATTRIBUTE, true);
      const sender = player.getPacketSender();
      // Into the scene: the line, the move, seq 2594 and squeeze_in alone (91 t21570, 243/975876 t3895).
      player.sendMessage(CRACK_SQUEEZE_MESSAGE);
      movePlayer(player, KIDS_SCENE_TILE);
      player.performAnimation(new api.core.Animation(CRACK_ENTER_ANIMATION));
      sender.sendSound(SQUEEZE_IN_SOUND, 1, 0);
      awardPassageExperience(player);
      // Live starts it as the teenagers appear, six ticks after the move (227/00091 ticks 21570-21576); ours are there at once.
      sender.sendSong(MEDDLING_KIDS);
      sender.sendCameraMoveTo(KIDS_CAMERA_MOVE.x, KIDS_CAMERA_MOVE.y, KIDS_CAMERA_MOVE.height,
        { rate: KIDS_CAMERA_MOVE.rate, rate2: 0 });
      sender.sendCameraLookAt(KIDS_CAMERA_LOOK.x, KIDS_CAMERA_LOOK.y, KIDS_CAMERA_LOOK.height,
        { rate: KIDS_CAMERA_LOOK.rate, rate2: 0 });
      playVariant(player, ARMOD_NPC_ID, V_KIDS, sliceCutscene);
      return;
    }
    squeezeCrack(player, KIDS_EXIT_TILE);
    awardPassageExperience(player);
  }

  function squeezeSnakeCrack(player, objectId) {
    if (!questActive(player)) return;
    if (objectId === SNAKE_CRACK_IN_OBJECT_ID) {
      if (!canEnterDeeper(player)) return;
      squeezeThrough(player, {
        message: CRACK_SQUEEZE_MESSAGE, enter: CRACK_ENTER_ANIMATION, leave: CRACK_LEAVE_ANIMATION, to: SNAKE_LAIR_ENTRY_TILE,
        arrived: () => awardPassageExperience(player),
      });
      return;
    }
    const killed = royalMisc(player) >= MISC_BOSS;
    squeezeThrough(player, {
      message: killed ? SNAKE_CRACK_OUT_MESSAGE : CRACK_SQUEEZE_MESSAGE,
      enter: CRACK_ENTER_ANIMATION, leave: CRACK_LEAVE_ANIMATION, to: SNAKE_LAIR_EXIT_TILE,
      arrived: () => { if (killed) startTranscript(api, player, HOLE_GUARD_NPC_ID, PAGE, V_GUARD_LAIR); },
    });
  }

  function searchFireRemains(player, objectId) {
    const bit = FIRE_BITS.get(objectId);
    let bits = Number(player.getAttribute(FIRE_BITS_ATTRIBUTE)) || 0;
    if ((bits & bit) !== 0) {
      playMessages(player, V_FIRE_NONE);
      return;
    }
    const found = chapters(player);
    if (found >= 5) {
      playMessages(player, V_FIRE_NONE);
      return;
    }
    const inventory = player.getInventory();
    const plan = new api.core.Inventory(player).setItems(inventory.getCopiedItems());
    if (found > 0) {
      for (const id of BURNT_DIARY_ITEM_IDS) plan.deleted(id, plan.getAmount(id), false);
    }
    if (plan.getAddableAmount(new api.core.Item(BURNT_DIARY_ITEM_IDS[found], 1)) !== 1) {
      inventory.full();
      return;
    }
    if (found === 0) {
      giveItem(player, BURNT_DIARY_ITEM_IDS[0]);
      playMessages(player, V_FIRE_FIRST);
    } else {
      for (const id of BURNT_DIARY_ITEM_IDS) {
        if (held(player, id)) takeItem(player, id, player.getInventory().getAmount(id));
      }
      giveItem(player, BURNT_DIARY_ITEM_IDS[found]);
      playMessages(player, V_FIRE_MORE);
    }
    player.setAttribute(FIRE_BITS_ATTRIBUTE, bits | bit);
    player.setAttribute(CHAPTERS_ATTRIBUTE, found + 1);
    const sender = player.getPacketSender();
    sender.sendVarbit(VARBIT_CHAPTERS, found + 1);
    sender.sendVarbit(VARBIT_NOTICED_FIRES, 1);
  }

  /**
   * With no diary page yet, Search on fire remains is an approach op (capture 91, t21477): it answers as the player comes
   * within FIRE_APPROACH_RANGE of the remains in sight (`noticeFire`), and the walk on to them is an ordinary one. A click
   * already within that range answers where the player stands, so the line also plays from beside the remains; capture 91
   * only shows the 10-tile click, so that is Ours.
   */
  function routeFireRemains(event) {
    const { player, objectId } = event;
    if (!FIRE_BITS.has(objectId)) return;
    const rewalk = fireApproach.get(player) === FIRE_REWALK;
    fireApproach.delete(player);
    if (rewalk || event.clickType !== 1 || chapters(player) > 0) return;
    fireApproach.set(player, FIRE_APPROACHING);
    event.approachRange = FIRE_APPROACH_RANGE;
  }

  /**
   * The player's line (t21477), closed as live closes it the next tick (t21478). The walk on is queued at once, as the
   * click's own route, so a later click (a walk elsewhere, or a second Search) replaces it as any newer click does.
   */
  function noticeFire(player, object) {
    fireApproach.set(player, FIRE_REWALK);
    player.getMovementQueue().walkToObject(object, { execute: () => searchApproachedFire(player, object) }, 1);
    startTranscript(api, player, DONAL_NPC_ID, PAGE, V_FIRE_APPROACH);
    const line = player.getDialogueManager().getCurrent();
    const session = player.getSession();
    nextTick(() => {
      // The ownerless task outlives a logout only as a no-op: a relogin is a new session object.
      if (player.getSession() !== session || player.isRegistered?.() === false) return;
      if (line != null && player.getDialogueManager().getCurrent() === line) player.getPacketSender().sendInterfaceRemoval();
    });
  }

  function searchApproachedFire(player, object) {
    // As a clicked loc's op: nothing once the player has died or something else holds them.
    if (player.getHitpoints() <= 0 || player.busy()) return;
    searchFireRemains(player, object.getId());
  }

  function useRopeswing(player, objectId, object) {
    if (Number(player.getAttribute(ROPELOC_ATTRIBUTE)) !== 1 || ObstacleRunner.isBusy(player)) return;
    // Over the gap by the rope the player tied, back by the one that always hangs there.
    const { from, to, dir } = objectId === ROPESWING_MULTILOC_ID ? ROPESWING_ACROSS : ROPESWING_BACK;
    ObstacleRunner.run({ player, object }, [
      { walk: [from] },
      { move: to, from, anim: ROPESWING.animation, delay: ROPESWING.animationDelay, speed: ROPESWING.cycles, dir, ticks: 0 },
      { tele: to, preserveForceMovement: true },
      { objAnim: ROPESWING.locAnimation },
      { wait: 1 },
      { sound: ROPESWING.sound },
    ], { busyVarbit: true, agility: true, keepAnimation: true });
  }

  function crossSlipperyRocks(player) {
    const location = player.getLocation();
    const destination = location.getX() >= 2544 ? { x: 2538, y: 10287, z: 0 } : { x: 2549, y: 10287, z: 0 };
    movePlayer(player, destination);
  }

  function climbCaveExit(player) {
    if (!quest.isComplete(player) && (quest.getStage(player) === 0 || royalMisc(player) < MISC_BOSS)) return;
    player.performAnimation(new api.core.Animation(ROPE_CLIMB_ANIMATION));
    player.sendMessage(ROPE_CLIMB_MESSAGE);
    movePlayer(player, CAVE_EXIT_TILE);
  }

  function useLift(player, fromTop) {
    const stage = liftStage(player);
    if (fromTop) {
      if (stage !== LIFT_AT_TOP) return;
      setLiftStage(player, LIFT_DONE);
      setAttributeFlag(player, PLATFORM_TOP_ATTRIBUTE, false);
      player.getPacketSender().sendVarbit(VARBIT_PLATFORM_AT_TOP, 0);
      playMessages(player, V_LIFT_DOWN);
      movePlayer(player, LIFT_BOTTOM_TILE);
      return;
    }
    // Completion empties the engine (capture 91, t22002) and leaves the lift repaired.
    if (stage < LIFT_DONE || (coalInEngine(player) < 5 && !quest.isComplete(player))) return;
    setLiftStage(player, LIFT_AT_TOP);
    setAttributeFlag(player, PLATFORM_TOP_ATTRIBUTE, true);
    player.getPacketSender().sendVarbit(VARBIT_PLATFORM_AT_TOP, 1);
    playMessages(player, V_LIFT_UP);
    movePlayer(player, LIFT_TOP_TILE);
  }

  // ==========================================================================
  // The lift repair (items)
  // ==========================================================================

  function handleItemOnObject(event) {
    const { player, itemId, objectId } = event;
    if (!player) return;
    const liftObject =
      objectId === LIFT_PLATFORM_MULTILOC_ID || objectId === ENGINE_PLATFORM_MULTILOC_ID ||
      objectId === SIDE_SCAFFOLD_MULTILOC_ID || objectId === TOP_SCAFFOLD_MULTILOC_ID ||
      objectId === LIFT_TOP_MULTILOC_ID;
    if (liftObject && LIFT_ITEM_IDS.has(itemId) && liftStage(player) >= LIFT_DONE) {
      event.handled = true;
      playMessages(player, V_LIFT_DONE);
      return;
    }
    if ((itemId === MINING_PROP_ITEM_ID) && (objectId === CRACK_IN_OBJECT_ID || objectId === CRACK_OUT_OBJECT_ID)) {
      event.handled = true;
      if (!questActive(player) || hasAttribute(player, USED_PROP_ATTRIBUTE)) return;
      takeItem(player, MINING_PROP_ITEM_ID);
      setAttributeFlag(player, USED_PROP_ATTRIBUTE, true);
      player.getPacketSender().sendVarbit(VARBIT_USED_MINING_PROP, 1);
      playMessages(player, V_PROP_POSITION);
      return;
    }
    if (objectId === ROPESWING_MULTILOC_ID && itemId === ROPE_ITEM_ID) {
      event.handled = true;
      if (Number(player.getAttribute(ROPELOC_ATTRIBUTE)) === 1) return;
      takeItem(player, ROPE_ITEM_ID);
      player.setAttribute(ROPELOC_ATTRIBUTE, 1);
      player.getPacketSender().sendVarbit(VARBIT_ROPELOC, 1);
      playMessages(player, V_ROCK_ROPE);
      return;
    }
    if (objectId === SLIPPERY_ROCKS_OBJECT_ID && itemId === PLANK_ITEM_ID) {
      event.handled = true;
      playMessages(player, V_ROCKS_PLANK);
      crossSlipperyRocks(player);
      return;
    }
    if (objectId === SIDE_SCAFFOLD_MULTILOC_ID) {
      handleScaffoldItem(player, event, itemId);
      return;
    }
    if (objectId === LIFT_PLATFORM_MULTILOC_ID && itemId === BEAM_ITEM_ID) {
      event.handled = true;
      if (liftStage(player) !== LIFT_ROPE) return;
      takeItem(player, BEAM_ITEM_ID);
      setLiftStage(player, LIFT_BEAM);
      playMessages(player, V_LIFT_BEAM);
      return;
    }
    if (objectId === ENGINE_PLATFORM_MULTILOC_ID) {
      handleEnginePlatformItem(player, event, itemId);
    }
  }

  function handleScaffoldItem(player, event, itemId) {
    const stage = liftStage(player);
    if (itemId === PULLEY_BEAM_ITEM_ID) {
      event.handled = true;
      if (stage === 0) {
        takeItem(player, PULLEY_BEAM_ITEM_ID);
        setLiftStage(player, LIFT_PULLEY_1);
        playMessages(player, V_LIFT_PULLEY);
        player.getPacketSender().sendSound(SCAFFOLD_BEAM_SOUND, 1, 0);
        return;
      }
      if (stage === LIFT_LONGER_PULLEY) {
        takeItem(player, PULLEY_BEAM_ITEM_ID);
        setLiftStage(player, LIFT_PULLEY_2);
        player.sendMessage(SECOND_CROSSBEAM_MESSAGE);
        playMessages(player, V_LIFT_PULLEY, (steps) => steps.slice(1));
        player.getPacketSender().sendSound(SCAFFOLD_BEAM_SOUND, 1, 0);
      }
      return;
    }
    if (itemId === LONGER_PULLEY_BEAM_ITEM_ID) {
      event.handled = true;
      if (stage !== LIFT_PULLEY_1) return;
      takeItem(player, LONGER_PULLEY_BEAM_ITEM_ID);
      setLiftStage(player, LIFT_LONGER_PULLEY);
      playMessages(player, V_LIFT_LONGER);
      player.getPacketSender().sendSound(SCAFFOLD_BEAM_SOUND, 1, 0);
      return;
    }
    if (itemId === ROPE_ITEM_ID) {
      event.handled = true;
      if (stage !== LIFT_PULLEY_2) return;
      takeItem(player, ROPE_ITEM_ID);
      setLiftStage(player, LIFT_ROPE);
      for (const message of LIFT_ROPE_MESSAGES) player.sendMessage(message);
      player.getPacketSender().sendSound(SCAFFOLD_ROPE_SOUND, 1, 0);
    }
  }

  function handleEnginePlatformItem(player, event, itemId) {
    const stage = liftStage(player);
    if (itemId === ENGINE_ITEM_ID && stage === LIFT_BEAM) {
      event.handled = true;
      takeItem(player, ENGINE_ITEM_ID);
      const complete = coalInEngine(player) >= 5;
      setLiftStage(player, complete ? LIFT_DONE : LIFT_ENGINE);
      if (complete) advanceMisc(player, MISC_LIFT);
      playMessages(player, V_LIFT_ENGINE);
      return;
    }
    if (itemId === COAL_ITEM_ID) {
      event.handled = true;
      if (stage < LIFT_ENGINE) return;
      addCoal(player);
    }
  }

  function addCoal(player) {
    if (coalInEngine(player) >= 5) {
      playMessages(player, V_LIFT_COAL_FULL);
      return;
    }
    takeItem(player, COAL_ITEM_ID);
    setCoalInEngine(player, coalInEngine(player) + 1);
    if (liftStage(player) >= LIFT_ENGINE && coalInEngine(player) >= 5) {
      setLiftStage(player, LIFT_DONE);
      advanceMisc(player, MISC_LIFT);
    }
    playMessages(player, V_LIFT_COAL);
    player.getPacketSender().sendSound(COAL_SOUND, 1, 0);
  }

  function handleItemOnItem(event) {
    const { player, usedItemId, usedWithItemId } = event;
    if (!player) return;
    const pair = (a, b) =>
      (usedItemId === a && usedWithItemId === b) || (usedItemId === b && usedWithItemId === a);
    if (pair(COAL_ITEM_ID, ENGINE_ITEM_ID)) {
      event.handled = true;
      if (liftStage(player) >= LIFT_ENGINE) return;
      addCoal(player);
      return;
    }
    if (pair(BEAM_ITEM_ID, PULLEY_BEAM_ITEM_ID)) {
      event.handled = true;
      takeItem(player, BEAM_ITEM_ID);
      takeItem(player, PULLEY_BEAM_ITEM_ID);
      giveItem(player, LONG_PULLEY_BEAM_ITEM_ID);
      playMessages(player, V_LONG_BEAM);
      return;
    }
    if (pair(BEAM_ITEM_ID, LONG_PULLEY_BEAM_ITEM_ID)) {
      event.handled = true;
      takeItem(player, BEAM_ITEM_ID);
      takeItem(player, LONG_PULLEY_BEAM_ITEM_ID);
      giveItem(player, LONGER_PULLEY_BEAM_ITEM_ID);
      playMessages(player, V_LONGER_BEAM);
    }
  }

  // ==========================================================================
  // Items (diary, letter)
  // ==========================================================================

  function handleItemAction(event) {
    const { player, itemId, option } = event;
    if (!player || String(option ?? "").toLowerCase() !== "read") return;
    if (BURNT_DIARY_ITEM_IDS.includes(itemId)) {
      event.handled = true;
      setAttributeFlag(player, DIARY_READ_ATTRIBUTE, true);
      readDiaryChapters(player, itemId);
      if (itemId === ItemIdentifiers.BURNT_DIARY_5 && chapters(player) >= 5) advanceMisc(player, MISC_DIARY);
      openDiary(player);
      return;
    }
    if (itemId === LIFT_MANUAL_ITEM_ID) {
      event.handled = true;
      openBook(player, MANUAL_TITLE, LIFT_MANUAL_PAGES);
      return;
    }
    if (itemId === LETTER_ITEM_ID) {
      event.handled = true;
      playVariant(player, QUEEN_SIGRID_NPC_ID, V_LETTER_READ);
    }
  }

  function handleGroundItemClick(event) {
    const { player, groundItemId } = event;
    if (!player || groundItemId !== LIFT_MANUAL_ITEM_ID) return;
    event.handled = true;
    openBook(player, MANUAL_TITLE, LIFT_MANUAL_PAGES);
  }

  const DIARY_TITLE = "Armod's Burnt Diary";
  // Capture 91 t21560: the cover's lines as sent, the red warning reset to black after it.
  const DIARY_COVER = ["Property of Armod", "Brundtson", "", "<col=800000>Read at your peril!<col=000000>", "",
    "If you steal this book, my", "dad will beat you up!"];
  /**
   * Book 392's lines are font q8_full (497), and live breaks them at 200 pixels: every break in capture 91's first
   * spread and in Ghrim's book (the same capture, t19979) falls there ("so that they may deliver" fits, "... them" does
   * not).
   */
  const DIARY_LINE_WIDTH = 200;
  const DIARY_PAGE_LINES = 15;

  function openDiary(player) {
    openBook(player, DIARY_TITLE, diaryPages(player));
  }

  /**
   * The cover alone on page 1, then each entry: its day, a blank line and its paragraphs, a blank line between
   * paragraphs and between entries, kept at a page's top (recording 227/910508's page 3 opens on it). An entry marked
   * `newPage` starts a page instead. Two pages a spread.
   */
  function diaryPages(player) {
    const pages = [DIARY_COVER];
    let page = null;
    for (const { day, paragraphs, newPage } of diaryEntries(player)) {
      const lines = [];
      if (newPage) page = null;
      else if (page) lines.push("");
      lines.push(day, "");
      paragraphs.forEach((paragraph, index) => {
        if (index) lines.push("");
        for (const text of [].concat(paragraph)) {
          lines.push(...ChatTextLayout.colouredLines(text, DIARY_LINE_WIDTH, ChatTextLayout.FONT_ID));
        }
      });
      for (const line of lines) {
        if (!page || page.length === DIARY_PAGE_LINES) pages.push(page = []);
        page.push(line);
      }
    }
    const spreads = [];
    for (let index = 0; index < pages.length; index += 2) spreads.push(manualPage(pages[index], pages[index + 1]));
    return spreads;
  }

  /**
   * Text from the OSRS Wiki "Transcript:Burnt diary", pages as recording 227/910508 breaks them. A paragraph given as
   * an array runs its parts on without a blank line (day 93). Day 93's first "daughter/son" follows the player's
   * marriage; the last is always "daughter", as live sends it to a Brand partner (Armod speaks of himself).
   */
  function diaryEntries(player) {
    const kin = diaryKinship(player);
    return [
      { day: "Year 3 of trials, day 20", paragraphs: ["We're doing really badly at the trials. Beigarth broke his lyre for the fifth time, Hild got lost in the maze again, and Reinn and Signy were both sick all over Manni. When are we going to finish these trials and become adults? My father keeps telling me to improve, saying that I should try harder to become a proper Fremennik adult."] },
      { day: "Year 4 of trials, day 144", paragraphs: ["The trials aren't going well. I broke my arm while fighting a cow, and Beigarth almost fell into the furnace. Luckily, my father saved him and Signy from spilling molten iron all over the adults. Askeladden's already become an adult and keeps making fun of us. He really annoys me."] },
      { day: "Year 5 of trials, day 78", paragraphs: ["It's not fair! Father said that me and my friends might never pass our trials. They don't want us helping other people with their trials, either. And now he says we have to leave Rellekka! How can they exile us?"] },
      { day: "Year 5 of trials, day 89", newPage: true, paragraphs: ["Signy said she heard about two island kingdoms that had been at war for hundreds of years. If we go there and make peace, will my father finally agree that we're true Fremennik adults?"] },
      { day: "Year 5 of trials, day 93", paragraphs: [["Life's not fair!", "We got to the island kingdoms and they said that an adventurer had recently made peace, by promising to marry the " + kin + " of the king! Why does this always happen to us? If we'd just been a little earlier, I could have married the king's daughter."]] },
      { day: "Year 5 of trials, day 95", paragraphs: ["Beigarth says that just because they're at peace now doesn't mean they always will be. He says he has a plan."] },
      { day: "Year 5 of trials, day 95", newPage: true, paragraphs: ["Beigarth's plan is great! Now all we have to do is find the right armour, and a place in one of the caves. Father's going to be so impressed with me..."] },
      { day: "Year 5 of trials, day 98", newPage: true, paragraphs: ["The plan's worked! The kingdoms are at war again, and no-one knows we were those soldiers. All we need to do is make peace, and the council at home will be so impressed that they'll make us adults right away!"] },
      { day: "Year 5 of trials, day 99", paragraphs: ["Why did it go so wrong? We were just about to get the goods back, but there are MONSTERS in there! I'm not going anywhere near that giant snake, and I think the others agree with me. We're cold and hungry and can't go back to the town, because we got drunk in the inn and then couldn't pay. It's so bad that we've had to burn bits of my diary to keep warm.", "Someone, please help us..."] },
    ];
  }

  // ==========================================================================
  // Ladders, zones, boss
  // ==========================================================================

  function handleClimb(request) {
    if (!request || request.handled || !request.player) return;
    const { player } = request;
    if (request.objectId === LIGHT_EXIT_MULTILOC_ID) {
      if (!quest.isComplete(player) && (quest.getStage(player) === 0 || royalMisc(player) < MISC_BOSS)) return;
      request.handled = true;
      climbCaveExit(player);
      return;
    }
    if (request.objectId !== LADDER_DOWN_OBJECT_ID) return;
    if (quest.isComplete(player)) return; // the regent may visit the dungeon freely
    if (quest.getStage(player) === 0 || royalMisc(player) < MISC_SCROLL || !held(player, SCROLL_ITEM_ID)) {
      request.handled = true;
      playVariant(player, DUNGEON_GUARD_NPC_ID, V_GUARD_NO_SCROLL);
      return;
    }
    if (royalMisc(player) === MISC_SCROLL) {
      playVariant(player, DUNGEON_GUARD_NPC_ID, V_GUARD_SCROLL);
    }
  }

  function handleZoneEnter({ player, zone }) {
    if (!player || quest.getStage(player) === 0) return;
    if (zone === DUNGEON_ZONE) {
      if (royalMisc(player) >= MISC_SCROLL && royalMisc(player) < MISC_DUNGEON) {
        setRoyalMisc(player, MISC_DUNGEON);
      }
      return;
    }
    if (zone === LIFT_ROOM_ZONE) {
      // Below a lift left up top: the player died or teleported out, and nothing else brings it down.
      if (liftStage(player) === LIFT_AT_TOP) bringLift(player, false);
      return;
    }
    if (zone === BOSS_ROOM_ZONE) {
      ensureBoss(player);
      recoverHeavyBox(player);
    }
  }

  function handleBossRoomExit({ player }) {
    if (player) clearBoss(player);
  }

  const ownsHeavyBox = (player) => ownsAnywhere(api, player, HEAVY_BOX_ITEM_ID);

  /** A single reachable copy: death, expiry, relog and re-entry all use the captured tile. */
  function dropHeavyBox(player) {
    if (!player || ownsHeavyBox(player)) return false;
    const groundItems = api.getItemOnGroundManager?.();
    if (!groundItems) return false;
    groundItems.registerLocation(
      player,
      new Item(HEAVY_BOX_ITEM_ID, 1),
      new Location(HEAVY_BOX_TILE.x, HEAVY_BOX_TILE.y, 0),
      undefined,
      { goesGlobal: false, despawnDelay: HEAVY_BOX_LIFETIME }
    );
    return true;
  }

  function recoverHeavyBox(player) {
    if (!player || quest.getStage(player) === 0 || quest.isComplete(player)) return;
    if (royalMisc(player) < MISC_BOSS) return;
    dropHeavyBox(player);
  }

  function ensureBoss(player) {
    if (!player) return;
    const misc = royalMisc(player);
    if (misc < MISC_KIDS || misc >= MISC_BOSS || quest.isComplete(player)) return;
    if (bosses.has(player)) return;
    const npc = api.spawnNpc({
      id: GIANT_SEA_SNAKE_NPC_ID,
      x: BOSS_TILE.x,
      y: BOSS_TILE.y,
      z: 0,
      wanderRadius: 0,
      owner: player,
      ownerOnly: true,
    });
    if (!npc) return;
    bosses.set(player, npc);
    royalTroubleCombat.rise(npc);
  }

  function clearBoss(player) {
    const npc = bosses.get(player);
    if (!npc) return;
    api.removeNpc(npc);
    bosses.delete(player);
  }

  function handleNpcDeath(event) {
    const { killer, npc, npcId } = event;
    if (npcId !== GIANT_SEA_SNAKE_NPC_ID || !killer || !npc) return;
    if (bosses.get(killer) !== npc) return;
    bosses.delete(killer);
    if (quest.getStage(killer) === 0) return;
    if (royalMisc(killer) < MISC_BOSS) setRoyalMisc(killer, MISC_BOSS);
    dropHeavyBox(killer);
    playMessages(killer, V_BOSS_DEAD);
  }

  // ==========================================================================
  // Journal / rewards / lifecycle
  // ==========================================================================

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>Advisor Ghrim sent me to investigate the quarrel between King</str>",
        "<str>Vargas and Queen Sigrid.</str>",
        "<str>I repaired the dungeon lift and found the burnt diary of Armod,</str>",
        "<str>one of five Rellekkan teenagers hiding in the caves.</str>",
        "<str>I killed the giant sea snake and returned the stolen goods.</str>",
        "<str>Queen Sigrid's letter of apology brought peace once again.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_PARTNER) {
      const misc = royalMisc(player);
      const lines = [];
      if (misc >= MISC_BOSS) {
        lines.push("I should take the heavy box to <col=800000>Queen Sigrid</col> in Etceteria.");
      } else if (misc >= MISC_KIDS) {
        lines.push("I must kill the <col=800000>giant sea snake</col> in the caves and take back the stolen goods.");
      } else if (misc >= MISC_DIARY) {
        lines.push("I have the full diary. I should squeeze through the crevice and deal with the snake.");
      } else if (misc >= MISC_LIFT) {
        lines.push("The lift is working. I should explore the caves and find the burnt diary pages.");
      } else if (misc >= MISC_DONAL) {
        lines.push("Donal gave me a mining prop. I should explore the caves the dwarves uncovered,");
        lines.push("collect the burnt diary pages and find the monster.");
      } else if (misc >= MISC_SCROLL) {
        lines.push("The King gave me a scroll. I should enter the dungeons beneath the castle.");
      } else if (misc >= MISC_SAILOR) {
        lines.push("The sailor says the only visitors were some teenagers. I should ask");
        lines.push("<col=800000>King Vargas</col> for permission to enter the dungeons.");
      } else if (misc >= MISC_GHRIM) {
        lines.push("I should ask the <col=800000>Sailor</col> about recent arrivals to the island.");
      } else if (misc >= MISC_REPORTED && heardBoth(player)) {
        lines.push("I should ask <col=800000>Advisor Ghrim</col> about the suspicious soldiers.");
      } else if (heardBoth(player)) {
        lines.push("I should report back to <col=800000>King Vargas</col>.");
      } else if (royalEtc(player) >= ETC_SIGRID) {
        lines.push("I should ask the citizens of Etceteria about the thefts.");
      } else if (heardMiscellanians(player)) {
        lines.push("I should speak to <col=800000>Queen Sigrid</col> in Etceteria.");
      } else if (misc >= MISC_INVESTIGATE) {
        lines.push("I should ask the citizens of Miscellania about the thefts,");
        lines.push("then report back to <col=800000>King Vargas</col>.");
      } else {
        lines.push("I should speak to <col=800000>King Vargas</col> about the kingdom.");
      }
      if (royalEtc(player) >= ETC_BOX) {
        lines.length = 0;
        lines.push("I should deliver <col=800000>Queen Sigrid's letter</col> to King Vargas.");
      }
      return lines;
    }
    if (stage >= STAGE_STARTED) {
      return [
        "Advisor Ghrim says King Vargas and Queen Sigrid are quarrelling again.",
        "I should talk to <col=800000>Prince Brand</col> or <col=800000>Princess Astrid</col>.",
      ];
    }
    return [
      "I can start this quest by talking to <col=800000>Advisor Ghrim</col> in",
      "Miscellania Castle. It requires <col=800000>Throne of Miscellania</col>.",
    ];
  }

  function grantReward(player) {
    const skills = player.getSkillManager();
    skills.addExperiences(Skill.AGILITY, 5000);
    skills.addExperiences(Skill.SLAYER, 5000);
    skills.addExperiences(Skill.HITPOINTS, 5000);
  }

  function handleLogin({ player }) {
    // Saves from before the per-chapter mask only knew "read at least once".
    if (diaryRead(player) && diaryChapters(player) === 0) {
      player.setAttribute(DIARY_CHAPTERS_ATTRIBUTE, 1);
    }
    refreshQuestList(player);
    settleCompletedState(player);
    sendSideVarbits(player);
    recoverHeavyBox(player);
  }

  function handleLogout({ player }) {
    clearBoss(player);
    // A logout inside the throne-room copy ends it at the exit tile; the stage stays 10 and the
    // talk can be replayed, as an interrupted cutscene leaves it.
    if (Scenes.get(player)?.name === THRONE_SCENE_NAME) Scenes.end(player, true);
    THRONE_PLAYERS.delete(player);
    Scenes.cancel(player);
    Scenes.closeFade(player);
    Scenes.controls(player, false);
    player?.getPacketSender?.().sendCameraReset();
  }

  function handlePlayerDeath({ player }) {
    clearBoss(player);
    if (Scenes.get(player)?.name === THRONE_SCENE_NAME) Scenes.end(player, false);
    player?.getPacketSender?.().sendCameraReset();
  }

  function handleBootstrapComplete({ player }) {
    sendSideVarbits(player);
  }

  function steamVentMessage(player) {
    playMessages(player, V_STEAM_VENT);
  }

  function rockfallMessage(player) {
    playMessages(player, V_ROCKFALL);
  }

  api.persistAttribute(MISC_ATTRIBUTE);
  api.persistAttribute(ETC_ATTRIBUTE);
  api.persistAttribute(MISC_VILLAGERS_ATTRIBUTE);
  api.persistAttribute(ETC_VILLAGERS_ATTRIBUTE);
  api.persistAttribute(USED_PROP_ATTRIBUTE);
  api.persistAttribute(LIFT_ATTRIBUTE);
  api.persistAttribute(ROPELOC_ATTRIBUTE);
  api.persistAttribute(CHAPTERS_ATTRIBUTE);
  api.persistAttribute(FIRE_BITS_ATTRIBUTE);
  api.persistAttribute(DIARY_READ_ATTRIBUTE);
  api.persistAttribute(DIARY_CHAPTERS_ATTRIBUTE);
  api.persistAttribute(PLATFORM_TOP_ATTRIBUTE);
  api.persistAttribute(COAL_ATTRIBUTE);
  api.persistAttribute(CUTSCENE_ATTRIBUTE);
  api.persistAttribute(COINS_ATTRIBUTE);
  api.persistAttribute(ITEMS_RETURNED_ATTRIBUTE);
  api.persistAttribute(KNOW_TEENS_ATTRIBUTE);

  quest = registerQuest(api, {
    combatNpcIds: () => [GIANT_SEA_SNAKE_NPC_ID],
    key: "royal_trouble",
    name: "Royal Trouble",
    varpId: 730,
    varbitId: VARBIT_ROYAL_QUEST,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    completionJingleId: 152,
    completionJingleLengthMs: 6325,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    questPoints: 1,
    xpRewards: [
      { skillId: Skill.AGILITY.getIndex(), amount: 5000, label: "Agility" },
      { skillId: Skill.SLAYER.getIndex(), amount: 5000, label: "Slayer" },
      { skillId: Skill.HITPOINTS.getIndex(), amount: 5000, label: "Hitpoints" },
    ],
    rewardItemLabel: "20,000 Coins",
    scrollItemId: HEAVY_BOX_ITEM_ID,
    otherRewards: ["Increased Miscellania", "Resources"],
    buildJournal,
    onReward: grantReward,
  });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:condition", handleConditionChosen);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  // The throne talk goes on only from its lines, so no click may close one mid-scene.
  holdSceneClicks(api, (player) => THRONE_PLAYERS.has(player), (player) => THRONE_PLAYERS.delete(player));
  api.onNpcInteraction("Guard", { "Talk-to": handleHoleGuardTalk });
  api.onNpcInteraction(handleNpcInteraction);
  api.onObjectInteraction(handleObjectInteraction);
  api.onObjectRoute(routeFireRemains);
  api.onItemOnObject(handleItemOnObject);
  api.onItemOnItem(handleItemOnItem);
  api.onItemAction(handleItemAction);
  api.onGroundItemClick([LIFT_MANUAL_ITEM_ID], 3, handleGroundItemClick);
  api.onCustomEvent("ladders:climb", handleClimb);
  api.onCustomEvent("quest:stage-changed", handleStageChanged);
  royalTroubleCombat.init(api);
  royalTroubleCombat.attach(api);
  ObstacleRunner.init(api);
  api.registerArea(createHazards(api, { onVent: steamVentMessage, onRockfall: rockfallMessage }));
  api.onNpcDeath(handleNpcDeath);
  api.onZoneEnter(DUNGEON_ZONE, handleZoneEnter);
  api.onZoneEnter(LIFT_ROOM_ZONE, handleZoneEnter);
  api.onZoneEnter(BOSS_ROOM_ZONE, handleZoneEnter);
  api.onZoneExit(BOSS_ROOM_ZONE, handleBossRoomExit);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
  api.onPlayerDeath(handlePlayerDeath);
  api.onCustomEvent("player:bootstrap-complete", handleBootstrapComplete);
};
