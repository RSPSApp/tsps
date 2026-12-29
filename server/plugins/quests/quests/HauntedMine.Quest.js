const { settleAtShutdown } = require("../QuestShutdown");
const { landing } = require("../../world/Landing");
const { hasKey } = require("../../items/KeyAvailability");
const { ownsAnywhere } = require("../OwnedItems.Quests");
const CHATHEADS = require("../data/haunted-mine-chatheads.json");
/**
 * Haunted Mine (members).
 *
 * The words come from the "Haunted Mine" transcript page; this plugin supplies the
 * variant selector for the Zealot, the start hook, the prose-condition answers, the
 * Zealot's-key pickpocket, the glowing-fungus mine-cart transport, the water valve and
 * the mischievous ghost, the water-powered lift, the Treus Dayth fight, the
 * crystal-mine key and the crystal outcrop that completes the quest.
 *
 * Stages live on varp 382 ("hauntedmine" in the cache varp dump; the quest's sibling state is varp 383
 * "hauntedmine_bits"), as recorded:
 *   1 started, 3 crawled through the cart tunnel past the cart (4913; the other tunnels leave it at 1), 5 lift down,
 *   7 Dayth room, 8 Treus appeared, 9 Treus killed, 10 large door opened with the crystal-mine key, 11 shard
 *   cut/complete. Legacy saves (old mapping 1-8) are migrated once on login under "haunted-mine:schema".
 * The lever/cart/lift sub-state is persisted in the "quest.haunted_mine.bits" attribute and mirrored to the cache
 * varbits in varp 383 (pointspuzzlestarted 2384, levers 2385-2392, liftpoweredonce 2393, liftpowerednow 2394,
 * begincart_fungus 2395, endcart_fungus 2396, heardaboutkey 2397). The track itself is Track.HauntedMine.js, Treus's
 * fight Encounter.HauntedMine.js, and Talk.HauntedMine.js ends a talk whose player has left it.
 *
 * Rewards per the OSRS Wiki: 2 Quest points, 22,000 Strength XP, a salve shard cut from the outcrop, and the ability
 * to make the Salve amulet.
 *
 * The recordings followed are in docs/quests/haunted-mine/README.md, with what none of them shows.
 *
 * Gaps:
 * - The flooded chamber is walked across normally (recorded route). The cache clips the one crossing tile;
 *   installFloodedChannelFix clears only that BLOCKED_TILE after each region load, leaving every other terrain flag
 *   and object unchanged.
 * - A few system lines have no wiki transcript and are authored: the unpowered lift, the Agility 15 /
 *   Crafting 35 requirements and the full-pack refusal at the cart.
 * - Damp tinderboxes never dry out, and the level-4 chisel crate (4975) has no placement in this cache, so the chisel
 *   must be brought.
 */
module.exports = function registerHauntedMineQuest(api) {
  const {
    Animation,
    Area,
    Boundary,
    CacheDefinitions,
    CountdownTask,
    Flag,
    ForceMovement,
    ForceMovementTask,
    GameObject,
    ObjectDefinition,
    Item,
    ItemIdentifiers,
    Location,
    NpcIdentifiers,
    ObjectIdentifiers,
    Skill,
    Sound,
    Sounds,
    ObjectManager,
    RegionManager,
    TaskManager,
    World,
  } = api.core;
  const { registerQuest, refreshQuestList, loadTranscripts, questStartMessage } = require("../QuestRuntime");
  const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");
  const { cartOutcome, LEVER_JUNCTION_VARBITS, PANEL_ROUTES } = require("../hauntedmine/Track.HauntedMine");
  const Scenes = createQuestScenes(api);
  const talks = require("../hauntedmine/Talk.HauntedMine")({ api, pages: new Set(["Haunted Mine", "Zealot"]) });

  const ZEALOT_NPC_ID = NpcIdentifiers.ZEALOT; // 3611
  const TREUS_DAYTH_NPC_ID = NpcIdentifiers.TREUS_DAYTH; // 3616
  const INNOCENT_LOOKING_KEY_NPC_ID = NpcIdentifiers.INNOCENT_LOOKING_KEY; // 3619
  const MISCHIEVOUS_GHOST_NPC_ID = NpcIdentifiers.MISCHIEVOUS_GHOST; // 3627
  const MINE_CART_NPC_ID = 3610; // the capture's moving mine-cart actor

  const ZEALOTS_KEY_ITEM_ID = ItemIdentifiers.ZEALOTS_KEY; // 4078
  const PICKPOCKET_ANIMATION = 881; // human_pickpocket
  const ZEALOT_PICKPOCKET_MESSAGE = "You pick the zealot's pocket and retrieve a small silvery key.";
  const ZEALOT_ALREADY_PICKED_MESSAGE = "I've already picked his pockets.";
  const GLOWING_FUNGUS_ITEM_ID = ItemIdentifiers.GLOWING_FUNGUS; // 4075
  const CRYSTAL_MINE_KEY_ITEM_ID = ItemIdentifiers.CRYSTAL_MINE_KEY; // 4077
  const SALVE_SHARD_ITEM_ID = ItemIdentifiers.SALVE_SHARD; // 4082
  const SALVE_AMULET_ITEM_ID = ItemIdentifiers.SALVE_AMULET; // 4081
  const CHISEL_ITEM_ID = ItemIdentifiers.CHISEL; // 1755
  const TINDERBOX_ITEM_ID = ItemIdentifiers.TINDERBOX; // 590
  const DAMP_TINDERBOX_ITEM_ID = ItemIdentifiers.DAMP_TINDERBOX; // 4073
  const ASHES_ITEM_ID = ItemIdentifiers.ASHES; // 592

  const CART_TUNNEL_OBJECT_IDS = new Set([
    CacheDefinitions.getLocId("lotr_back_entrance1_inside"), // 15830, the southern tunnel's way out
    ObjectIdentifiers.CART_TUNNEL, // 4913
    ObjectIdentifiers.CART_TUNNEL_2, // 4914
    ObjectIdentifiers.CART_TUNNEL_3, // 4915
    ObjectIdentifiers.CART_TUNNEL_4, // 4920
    ObjectIdentifiers.CART_TUNNEL_5, // 4921
    ObjectIdentifiers.CART_TUNNEL_6, // 4922
    ObjectIdentifiers.CART_TUNNEL_10, // 29332
    ObjectIdentifiers.CART_TUNNEL_11, // 29333
  ]);
  // Ways out of the mine into the daylight: the cart tunnels and the main stairs.
  const MINE_EXIT_OBJECT_IDS = new Set([
    ObjectIdentifiers.CART_TUNNEL_4, // 4920
    ObjectIdentifiers.CART_TUNNEL_5, // 4921
    ObjectIdentifiers.CART_TUNNEL_6, // 4922
    ObjectIdentifiers.CART_TUNNEL_11, // 29333
    ObjectIdentifiers.STAIRS_28, // 4923
  ]);
  const CRYSTAL_SHORTCUT_EXIT_OBJECT_ID = ObjectIdentifiers.CART_TUNNEL_11; // 29333
  // Ways into the mine: the three cart tunnels and the main entrance stairs.
  const MINE_ENTRANCE_IDS = new Set([
    ObjectIdentifiers.CART_TUNNEL, // 4913
    ObjectIdentifiers.CART_TUNNEL_2, // 4914
    ObjectIdentifiers.CART_TUNNEL_3, // 4915
    ObjectIdentifiers.STAIRS_27, // 4919
  ]);
  // Captured: only crawling in past the cart here sets stage 3 (4914/4915 leave it at 1).
  const SECOND_ENTRANCE_TUNNEL_ID = ObjectIdentifiers.CART_TUNNEL; // 4913 at 3440,3232
  const CLIMB_OVER_CART_OBJECT_ID = ObjectIdentifiers.MINE_CART_3; // 4918
  const GLOWING_FUNGUS_OBJECT_IDS = new Set([
    ObjectIdentifiers.GLOWING_FUNGUS_4, // 4932
    ObjectIdentifiers.GLOWING_FUNGUS_5, // 4933
  ]);
  const CRYSTAL_OUTCROP_OBJECT_IDS = new Set([
    ObjectIdentifiers.CRYSTAL_OUTCROP, // 4926
    ObjectIdentifiers.CRYSTAL_OUTCROP_2, // 4927
    ObjectIdentifiers.CRYSTAL_OUTCROP_3, // 4928
  ]);
  const WATER_VALVE_OBJECT_ID = ObjectIdentifiers.WATER_VALVE; // 4924
  const DAYTH_STAIRS_OBJECT_ID = ObjectIdentifiers.STAIRS_29; // 4971, flooded chamber down to Treus Dayth
  const LIFT_DOWN_OBJECT_IDS = new Set([
    ObjectIdentifiers.LIFT, // 4937
    ObjectIdentifiers.LIFT_2, // 4938
    ObjectIdentifiers.LIFT_3, // 4940
  ]);
  const SEARCHABLE_MINE_CART_OBJECT_ID = ObjectIdentifiers.MINE_CART_6; // 4974
  const POINTS_SETTINGS_OBJECT_ID = ObjectIdentifiers.POINTS_SETTINGS; // 4949
  const LEVER_OBJECT_IDS = new Set([
    ObjectIdentifiers.LEVER_26, // 4950
    ObjectIdentifiers.LEVER_27, // 4951
    ObjectIdentifiers.LEVER_28, // 4952
    ObjectIdentifiers.LEVER_29, // 4953
    ObjectIdentifiers.LEVER_30, // 4954
    ObjectIdentifiers.LEVER_31, // 4955
    ObjectIdentifiers.LEVER_32, // 4956
    ObjectIdentifiers.LEVER_33, // 4957
    ObjectIdentifiers.LEVER_35, // 4959
    ObjectIdentifiers.LEVER_36, // 4960
    ObjectIdentifiers.LEVER_37, // 4961
  ]);
  // The large doors by the crystals (2772,4450); the level-2 pair (2789,4593) shares the ids.
  const CRYSTAL_DOOR_MAX_Y = 4480;
  const LARGE_DOOR_OBJECT_IDS = new Set([
    ObjectIdentifiers.LARGE_DOOR_38, // 4963
    ObjectIdentifiers.LARGE_DOOR_39, // 4964
  ]);

  // The two searchable level-4 carts: the central start cart by the fungus pool and the
  // northern cart by Ladder 10 that the fungus is sent to.
  const CART_END_TILE = { x: 2774, y: 4537 };
  const LEVEL_6_LIGHT_LEVEL = 0;
  const FLOODED_CHANNEL_TILE = { x: 2725, y: 4453 };
  const FLOODED_CHANNEL_REGION = 10821;

  // Captured cart run (interface 144) and its cart actors/cameras.
  const CART_CAMERA_START = [[2777, 4511, 400], [2778, 4506, 100]];
  const CART_CAMERA_SLOW = [[2777, 4514, 400], [2778, 4509, 100]];
  const CART_CAMERA_END = [[2776, 4539, 400], [2779, 4535, 100]];
  const CART_CAMERA_END_SLOW = [[2776, 4539, 400], [2776, 4535, 100]];
  const CART_ONE_START = { x: 2778, y: 4507 };
  const CART_TWO_START = { x: 2779, y: 4535 };
  const TREUS_CAMERA = [[2788, 4454, 400], [2788, 4458, 80]];
  const TREUS_CAMERA_WIDE = [[2782, 4455, 800], [2788, 4455, 80]];
  const TREUS_TILE = { x: 2788, y: 4458 };
  /** The key scene, recorded: the camera turns to the key as it hops off the crate, and four ticks later the player speaks. */
  const KEY_CAMERA = [[2792, 4456, 400], [2788, 4455, 80]];
  const KEY_LINE_TICKS = 4;
  const KEY_GRAB_ANIMATION = 832; // human_pickuptable
  const KEY_GRAB_ANIMATION_DELAY = 10;
  const KEY_FLOAT_SOUND = 432; // ghast_appear
  const VOICE_TEXT = "You hear a disembodied voice laughing at you....<col=800000>Poor puny mortal.<br><col=800000>I'm going to have fun with you.";
  const GHOST_START = { x: 2802, y: 4516 };
  const GHOST_VALVE = { x: 2807, y: 4496 };
  const GHOST_PATH = (() => {
    // Captured 93377-93575: 15 tiles north, then 5 diagonal steps to the valve.
    const path = [];
    const diagonalStartY = GHOST_VALVE.y + 5;
    for (let y = GHOST_START.y - 1; y >= diagonalStartY; y--) path.push({ x: GHOST_START.x, y });
    for (let step = 1; step <= 5; step++) path.push({ x: GHOST_START.x + step, y: diagonalStartY - step });
    return path;
  })();


  /**
   * The ghost appears when the player steps into these rows of the corridor while the water runs
   * (the captures' three ghosts all appeared as the player reached 2802,4515). Two rows deep, as
   * a running player covers two tiles a tick and Areas see only the tile they end on.
   */
  const GHOST_TRIGGER = { minX: 2800, maxX: 2804, minY: 4514, maxY: 4515 };

  const AGILITY_CART_REQUIREMENT = 15;
  const CRAFTING_SHARD_REQUIREMENT = 35;
  /** Captured: the ghost reaches the valve on its last move and turns it the next tick. */
  /**
   * The ghost's run, in ticks from its spawn (rev 243 run): a tile a tick as teleports without
   * the jump flag, fading out and in on the way; it reaches the valve at +20, faces it at +21,
   * the valve squeaks shut at +24, the ghost fades at +26 and is gone at +28.
   */
  const GHOST_SUMMON_ANIMATION = 5478; // ghost_summon2
  const GHOST_FADE_OUT_ANIMATION = 5794; // ghost_update_fade_out_normal
  const GHOST_FADE_IN_ANIMATION = 5795; // ghost_update_fade_in_normal
  const GHOST_FADES = Object.freeze({
    3: GHOST_FADE_OUT_ANIMATION, 9: GHOST_FADE_IN_ANIMATION, 11: GHOST_FADE_OUT_ANIMATION,
    13: GHOST_FADE_IN_ANIMATION, 16: GHOST_FADE_OUT_ANIMATION, 18: GHOST_FADE_IN_ANIMATION,
    26: GHOST_FADE_OUT_ANIMATION,
  });
  const GHOST_FACE_TICKS = GHOST_PATH.length + 1;
  const GHOST_CLOSE_TICKS = 24;
  /** Recorded twice: a tick later for a player who has caught the lift, with nothing to hear. */
  const GHOST_CLOSE_UNSEEN_TICKS = 25;
  const GHOST_LEAVE_TICKS = 28;
  /**
   * The lift's descent, recorded in ticks from the move: the second line at +2, as the player starts to swim off it, a tile
   * a tick south, and lands at +5.
   */
  const LIFT_LINE_TICKS = 2;
  const LIFT_LANDED_TICKS = 5;
  const LIFT_FIRST_LINE = "You get in the lift. Now powered, the lift descends further into the mines...";
  const LIFT_AGAIN_LINE = "The lift descends further into the mines...";
  // The transcript drops "chamber" ("middle of a flooded with water").
  const LIFT_SECOND_LINE = "...plunging you straight into the middle of a chamber flooded with water.";
  // rsprox 1768: get-in t5810, plunge t5812, this line t5815 (the landing tick). Both recordings
  // that show it (1768, and normal-world 3063) carry a lit sapphire lantern; the rev 243 descents
  // (fungus only) land silently, so the line is gated on a lit flame light source.
  const LIFT_DRY_LINE = "It's unlikely any of your light sources will dry off until you leave this dank cave.";
  const LIT_FLAME_LIGHT_SOURCES = new Set([
    ItemIdentifiers.LIT_CANDLE, // 33
    ItemIdentifiers.LIT_TORCH, // 594
    ItemIdentifiers.BULLSEYE_LANTERN_3, // 4550 bullseye_lantern_lit
    ItemIdentifiers.SAPPHIRE_LANTERN_3, // 4702 tog_sapphire_lantern_lit
    9065, // bullseye_lantern_lit_lunar_quest
  ]);
  const LIFT_LANDING = { x: 2725, y: 4456 };
  const LIFT_SOUND = 1610;
  /** The swim's 777 and 776: stand, turn, walk, turn180, turn90cw, turn90ccw, run. */
  const SWIM_ANIMATIONS = Object.freeze([777, 777, 776, 777, 777, 777, -1]);

  // Captured sounds and animations (rev 243 run unless noted).
  const POINTS_CHANGE_SOUND = 1612; // points_change, every lever pull
  const CART_AWAY_SOUND = 1602; // cart_away, each leg of the cart's run
  const CART_SINK_SOUND = 1658; // capture 1846 (Leagues V), cart sinking
  const SQUEAKY_VALVE_SOUND = 1541; // squeaky_valve, opened and closed
  const FUNGUS_PICK_SOUND = 2581;
  const CRYSTAL_CUT_ANIMATION = 9401; // human_pickuptable_walkmerge
  const CRYSTAL_CUT_SOUND = 3220; // mine1
  const CRYSTAL_CUT_DELAY = 5;
  const CLIMB_CART_ANIMATION = 840; // human_walk_crumbledwall
  const CLIMB_CART_SOUND = 2453; // climb_wall
  const CLIMB_CART_ANIMATION_DELAY = 30;
  const CLIMB_CART_SOUND_DELAY = 40;
  const CLIMB_CART_EXACT_MOVE = { start: 30, end: 100 };
  const CLIMB_CART_TICKS = 3;
  const INACTIVE_LEVER_LOC_ID = CacheDefinitions.getLocId("hauntedmine_point_lever_inactive"); // 4958
  const FLOODED_CART_LOC_ID = CacheDefinitions.getLocId("mine_cart_flooded"); // 4945
  const CENTREPIECE = 10;

  const VARP_HAUNTED_MINE = 382; // "hauntedmine"
  const BANK_INTERFACE_ID = 12;
  const VARBIT_BUSY = 12393; // busy
  const VARBIT_PUZZLE_STARTED = 2384; // hauntedmine_pointspuzzlestarted (varp 383 bit 0)
  const VARBIT_ANIMATE_START = 2518; // hauntedmine_animate_start (bit 13)
  const VARBIT_ANIMATE_SUCCESS = 2519; // hauntedmine_animate_success (bit 14)
  const VARBIT_ANIMATE_RETURNED = 2525; // hauntedmine_animate_returned (bit 20)
  const VARBIT_LIFT_POWERED_ONCE = 2393; // hauntedmine_liftpoweredonce (varp 383 bits 9)
  const VARBIT_LIFT_POWERED_NOW = 2394; // hauntedmine_liftpowerednow (varp 383 bits 10)
  const VARBIT_BEGINCART_FUNGUS = 2395; // hauntedmine_begincart_fungus (varp 383 bits 11)
  const VARBIT_ENDCART_FUNGUS = 2396; // hauntedmine_endcart_fungus (varp 383 bits 12)
  const VARBIT_HEARD_ABOUT_KEY = 2397; // hauntedmine_heardaboutkey (varp 383 bit 21)

  // Captured 1768.bin and the rev 243 run: start 1, crawled past the cart 3, lift down 5,
  // Dayth room 7, key attempt 8, Dayth killed 9, large door unlocked 10, crystal cut/complete 11.
  const STAGE_STARTED = 1;
  const STAGE_SECOND_ENTRANCE = 3;
  const STAGE_LIFT_DOWN = 5;
  const STAGE_TREUS_ROOM = 7;
  const STAGE_TREUS_ENCOUNTERED = 8;
  const STAGE_TREUS_DEAD = 9;
  const STAGE_DOOR_UNLOCKED = 10;
  const STAGE_COMPLETE = 11;

  const BITS_ATTRIBUTE = "quest.haunted_mine.bits";
  const BIT_FUNGUS_IN_CART_START = 1 << 0;
  const BIT_FUNGUS_IN_CART_END = 1 << 1;
  const BIT_VALVE_KEY_USED = 1 << 2;
  const BIT_VALVE_OPEN = 1 << 3;
  const BIT_LIFT_POWERED_ONCE = 1 << 4;
  const BIT_REACHED_DEPTHS = 1 << 5;
  const BIT_GHOST_SEEN = 1 << 6;
  const BIT_PUZZLE_STARTED = 1 << 7;
  // 1 << 8 was the old cart-tutorial flag; left unused so old saves keep their meaning.
  const BIT_KEY_RETURNED = 1 << 9;
  /** The Zealot has told of his key (varbit 2397): only then is there anything to steal. */
  const BIT_HEARD_ABOUT_KEY = 1 << 10;
  /** The player has found the valve locked, which the Zealot's talk asks for. */
  const BIT_VALVE_TRIED = 1 << 11;

  const SCHEMA_ATTRIBUTE = "haunted-mine:schema";
  /** 1: the recorded stage values; 2: heardaboutkey is its own bit. */
  const SCHEMA_VERSION = 2;
  const LEVERS_ATTRIBUTE = "haunted-mine:levers";

  // Interface 144 is the points/track panel. Component 155 is its Start button.
  const POINTS_SETTINGS_GROUP = 144;
  // The mounted modern main modal; 164:16 is the classic root and is ignored on the default layout.
  const POINTS_SETTINGS_TARGET_UID = CacheDefinitions.getComponentId("toplevel_osrs_stretch:mainmodal") ?? ((161 << 16) | 16);
  const POINTS_SETTINGS_START_BUTTON = (POINTS_SETTINGS_GROUP << 16) | 155;
  /** toplevel_mainmodal_open with no backdrop, sent before the panel. */
  const MAIN_MODAL_SCRIPT = 2524;
  /** The panel's layers, one per outcome, each drawing the way the cart went; all hidden until a run ends. */
  const PANEL_ROUTE_LAYERS = new Map(PANEL_ROUTES.map((route) => [route, CacheDefinitions.getComponentId(`hauntedmine_controls:${route}`)]));

  // Levers A-H each toggle the captured cache varbit for that junction. The physical A and B
  // levers are crossed in the cache: object A drives varbit HAUNTEDMINE_LEVER_B (2385) and
  // object B drives HAUNTEDMINE_LEVER_A (2386), as Quest Helper's leverA/leverB conditions do.
  const LEVER_VARBIT_BY_OBJECT = new Map([
    [ObjectIdentifiers.LEVER_26, 2385], // A (varbit B)
    [ObjectIdentifiers.LEVER_27, 2386], // B (varbit A)
    [ObjectIdentifiers.LEVER_28, 2387], // C
    [ObjectIdentifiers.LEVER_29, 2388], // D
    [ObjectIdentifiers.LEVER_30, 2389], // E
    [ObjectIdentifiers.LEVER_31, 2390], // I
    [ObjectIdentifiers.LEVER_32, 2391], // J
    [ObjectIdentifiers.LEVER_33, 2392], // K
  ]);
  // Quest Helper's lever route: A, B, E and I on; C, D, J and K off.
  /**
   * Haunted Mine's levels are separate z0 map areas, so ClimbLinks cannot pair them. A ladder takes the player from the
   * tile they climb it on to the same tile of the next level (recorded): the shift between the levels, by ladder.
   */
  const LADDER_ANIMATION = 828;
  const LADDER_SHIFTS = new Map([
    [ObjectIdentifiers.LADDER_48, [-640, -5056]], // 4965, level 1 down to 2
    [ObjectIdentifiers.LADDER_49, [640, 5056]], // 4966, up again
    [ObjectIdentifiers.LADDER_52, [-64, -64]], // 4969, level 2 down to 3
    [ObjectIdentifiers.LADDER_53, [64, 64]], // 4970
    [ObjectIdentifiers.LADDER_50, [64, 0]], // 4967, level 3 down to 4
    [ObjectIdentifiers.LADDER_51, [-64, 0]], // 4968
  ]);

  // Captured stair transitions missing from LocTeleports (4971 Walk-down).
  const HAUNTED_STAIR_LINKS = new Map([
    ['4971:2746,4436', { down: { x: 2811, y: 4454 } }],
    ['4971:2692,4436', { down: { x: 2758, y: 4454 } }],
    ['4973:2812,4452', { up: { x: 2750, y: 4437 } }],
  ]);

  const LEVER_SOLUTION = new Map([
    [2386, 1], [2385, 1], [2387, 0], [2388, 0],
    [2389, 1], [2390, 1], [2391, 0], [2392, 0],
  ]);

  const PAGE = "Haunted Mine";
  const ZEALOT_PAGE = "Zealot";
  const START_HOOK = "quest:haunted-mine:start";

  // "Zealot" page: after the quest, and the pickpocket refusals.
  const V_ZEALOT_AFTER = "after-haunted-mine";
  const V_ZEALOT_PICKPOCKET_BEFORE = "attempting-to-pickpocket-before-haunted-mine";
  const V_ZEALOT_PICKPOCKET_KEY_BACK = "after-haunted-mine-attempting-to-pickpocket-the-zealot-after-giving-him-the-key-back";
  const C_KEY_NOT_RETURNED = "eDRuoT";
  const C_KEY_RETURNED = "qbV8vW";
  const A_RETURN_KEY = "BKMZks"; // give: Zealot's key

  // Zealot variants.
  const V_START = "starting-out";
  const V_TALK_AGAIN = "starting-out-talking-to-the-zealot-again";
  const V_SECOND_ENTRANCE = "starting-out-talking-to-the-zealot-after-finding-the-second-entrance";
  const V_MET_TREUS = "starting-out-talking-to-the-zealot-after-encountering-treus-dayth";
  const V_KILLED_TREUS = "starting-out-talking-to-the-zealot-after-killing-treus-dayth";
  // Inside-the-mine action variants.
  const V_FUNGUS_PICK = "inside-the-mine-picking-the-glowing-fungus";
  const V_FUNGUS_DROP = "inside-the-mine-dropping-the-glowing-fungus";
  const V_FUNGUS_EXIT = "inside-the-mine-exiting-the-mine-via-the-cart-tunnel-with-the-glowing-fungus";
  const V_FUNGUS_TELEPORT = "inside-the-mine-teleporting-out-with-the-glowing-fungus";
  const V_LEVER = "inside-the-mine-pulling-track-levers";
  const V_CART_MOVED = "inside-the-mine-after-moving-the-cart-with-glowing-fungus-to-the-correct-position";
  const V_LARGE_DOOR = "inside-the-mine-attempting-to-open-the-large-door";
  const V_RETRIEVE = "inside-the-mine-retrieving-the-glowing-fungus";
  const V_PLACE_BACK = "inside-the-mine-retrieving-the-glowing-fungus-attempting-to-place-the-fungus-back-in-the-minecart";
  const V_VALVE = "inside-the-mine-turning-the-water-valve";
  const V_GHOST_WINS = "inside-the-mine-mischievous-ghost-appearing-losing-the-race-to-the-ghost";
  const V_LIFT_TINDERBOX = "inside-the-mine-taking-the-lift-if-the-player-has-a-tinderbox-in-their-inventory";
  const V_LIFT_NO_FUNGUS = "inside-the-mine-taking-the-lift-going-down-to-the-sixth-level-without-the-fungus";
  const V_TAKE_KEY = "inside-the-mine-attempting-to-take-the-innocent-looking-key";
  const V_KEY_WHILE_TREUS = "inside-the-mine-attempting-to-take-the-innocent-looking-key-trying-to-take-the-key-while-treus-dayth-is-present";
  const V_TREUS_KILLED = "inside-the-mine-upon-killing-treus-dayth";
  const V_TAKE_CRYSTAL_KEY = "inside-the-mine-taking-the-crystal-mine-key";
  const V_KEY_AGAIN = "inside-the-mine-taking-the-crystal-mine-key-trying-to-take-the-key-again";
  const V_LEAVE_BEFORE_SHARD = "inside-the-mine-taking-the-crystal-mine-key-trying-to-leave-through-the-cart-tunnel-before-cutting-a-shard";
  const V_CUT = "inside-the-mine-chiseling-a-crystal-outcrop";

  // Lines that change something, by how they begin.
  const LAST_HISTORY_LINE = "Further, Zamorak's then ruler upon the land";
  const KEY_LINES = ["Further, I have come into possession of a key", "Indeed? My own inquiries have led me into possession of a key"];
  /** The transcript opens the first talk with two greetings; live says the second one. */
  const UNSAID_GREETING = "Hello there. What are you doing here?";

  // Condition step ids on the "Haunted Mine" page.
  const C_BEFORE_SIXTH_LEVEL = "ZMc1L2";
  const C_AFTER_SIXTH_LEVEL = "qfcjFk";
  const C_AFTER_VALVE = "1XvLbS";
  const C_VALVE_LOCKED = "9rwlRu";
  const C_VALVE_UNLOCKED = "u2Bebu";
  const C_VALVE_CLOSED = "Pqa1M3";
  const C_BEFORE_ASKING = "tAqKN7";
  const C_AFTER_ASKING = "QJchG1";
  const C_NO_LIGHT = "6VVRI1";
  const C_HAS_LIGHT = "cq3L1v";
  const MY_CONDITION_IDS = new Set([
    C_BEFORE_SIXTH_LEVEL,
    C_AFTER_SIXTH_LEVEL,
    C_AFTER_VALVE,
    C_VALVE_LOCKED,
    C_VALVE_UNLOCKED,
    C_VALVE_CLOSED,
    C_BEFORE_ASKING,
    C_AFTER_ASKING,
    C_NO_LIGHT,
    C_HAS_LIGHT,
    C_KEY_NOT_RETURNED,
    C_KEY_RETURNED,
  ]);

  // Action/message step ids on the "Haunted Mine" page.
  const A_RECEIVE_FUNGUS = "Rx786B"; // receive glowing fungus
  const A_KEY_FLOATS = "gGSELk";
  const M_DISEMBODIED_VOICE = "y31713";
  const A_TREUS_APPEARS = "jQG-HE";
  const M_TREUS_KILLED = "GQhnoa";
  const M_KEY_TAKEN = "Csacl-";
  const M_VALVE_LOCKED = "PDqlbO";
  const M_VALVE_UNLOCKED = "Ri-oE-";
  const M_VALVE_OPENED = "TbCdkn"; // "You open the valve. Water begins to flow..."

  let quest;

  /** Live owner-only spawns/timers per player, never persisted. */
  const liveTreus = new WeakMap();
  const treusEncounter = require("../hauntedmine/Encounter.HauntedMine").createTreusEncounter(api, {
    onRetire: player => liveTreus.delete(player),
  });
  const liveGhost = new WeakMap();
  const ghostTimer = new WeakMap();
  const liveCarts = new WeakMap();
  /** The cart run in progress, by player: { here, held, route, sink, sunk } (see startPointsPuzzle). */
  const liveRuns = new WeakMap();
  /** The cart whose fungus the player is asked about, by player: the bit that holds it. */
  const searchedCart = new WeakMap();

  function bits(player) {
    return Number(player.getAttribute(BITS_ATTRIBUTE)) || 0;
  }

  function hasBit(player, bit) {
    return (bits(player) & bit) !== 0;
  }

  function setBit(player, bit) {
    player.setAttribute(BITS_ATTRIBUTE, bits(player) | bit);
  }

  function clearBit(player, bit) {
    player.setAttribute(BITS_ATTRIBUTE, bits(player) & ~bit);
  }

  function levers(player) {
    return Number(player.getAttribute(LEVERS_ATTRIBUTE)) || 0;
  }

  function leverOn(player, varbitId) {
    return (levers(player) & (1 << (varbitId - 2385))) !== 0;
  }

  function toggleLever(player, varbitId) {
    const bit = 1 << (varbitId - 2385);
    player.setAttribute(LEVERS_ATTRIBUTE, levers(player) ^ bit);
    player.getPacketSender().sendVarbit(varbitId, leverOn(player, varbitId) ? 1 : 0);
  }

  /**
   * Captured: the first lever pull sets pointspuzzlestarted and scrambles all eight levers before
   * toggling the one pulled. Opening the panel first scrambles them the same way, so it never
   * draws the cache's all-straight default.
   */
  function ensurePuzzleStarted(player) {
    if (hasBit(player, BIT_PUZZLE_STARTED)) return;
    let scrambled = 0;
    for (let bit = 0; bit < LEVER_SOLUTION.size; bit++) {
      if (Math.random() < 0.5) scrambled |= 1 << bit;
    }
    player.setAttribute(LEVERS_ATTRIBUTE, scrambled);
    setBit(player, BIT_PUZZLE_STARTED);
    sendStateVarps(player);
  }

  /** The track's setting at a lever junction: 1 branch, 0 straight. */
  function junctionSetting(player) {
    return (junction) => (leverOn(player, LEVER_JUNCTION_VARBITS[junction]) ? 1 : 0);
  }

  /** Old saves used 1-8 with different meanings; map them before any reward can run. */
  const LEGACY_STAGE = new Map([[1, 1], [2, 1], [3, 3], [4, 3], [5, 8], [6, 9], [7, 10], [8, 11]]);

  function migrateSave(player) {
    if ((Number(player.getAttribute(SCHEMA_ATTRIBUTE)) || 0) >= SCHEMA_VERSION) return;
    const stage = quest.getStage(player);
    if ((Number(player.getAttribute(SCHEMA_ATTRIBUTE)) || 0) < 1) {
      const migrated = LEGACY_STAGE.get(stage);
      if (migrated !== undefined && migrated !== stage) quest.setStage(player, migrated);
    }
    // Before schema 2 the key could be stolen from the start on: a quest under way or done keeps that.
    if (stage >= STAGE_STARTED) setBit(player, BIT_HEARD_ABOUT_KEY);
    player.setAttribute(SCHEMA_ATTRIBUTE, SCHEMA_VERSION);
  }

  function hearAboutKey(player) {
    setBit(player, BIT_HEARD_ABOUT_KEY);
    sendStateVarps(player);
  }

  function markNewSave(player) {
    player.setAttribute(SCHEMA_ATTRIBUTE, SCHEMA_VERSION);
  }

  const held = (player, itemId) => player.getInventory().getAmount(itemId) > 0;

  const hasFungus = (player) => held(player, GLOWING_FUNGUS_ITEM_ID);
  const hasPortableLight = (player) => held(player, TINDERBOX_ITEM_ID);

  function liftPowered(player) {
    return hasBit(player, BIT_VALVE_OPEN) || hasBit(player, BIT_LIFT_POWERED_ONCE);
  }

  /** heardaboutkey: from the Zealot's line about it until the key goes back to him. */
  function heardAboutKey(player) {
    return hasBit(player, BIT_HEARD_ABOUT_KEY) && !hasBit(player, BIT_KEY_RETURNED);
  }

  function atTile(location, tile) {
    return location?.getX?.() === tile.x && location?.getY?.() === tile.y;
  }

  /** Adds one item, dropping it on the player's tile when there is no space. */
  function giveItem(player, itemId) {
    const inventory = player.getInventory();
    if (inventory.getFreeSlots() > 0) {
      inventory.adds(itemId, 1);
      return;
    }
    const location = player.getLocation();
    api
      .getItemOnGroundManager()
      .registerLocation(
        player,
        new Item(itemId, 1),
        new Location(location.getX(), location.getY(), location.getZ())
      );
    player.sendMessage("You don't have enough inventory space, so it drops to the ground.");
  }

  /** The words of a game message on the transcript: a variant's first, or the one with `stepId`. */
  function messageText(variant, stepId = null, page = PAGE) {
    const find = (steps) => {
      for (const step of steps ?? []) {
        if (step.type === "message" && (stepId === null || step.id === stepId)) return step.text;
        const inner = find(step.steps);
        if (inner) return inner;
      }
      return null;
    };
    return find(loadTranscripts(api)?.[page]?.variants?.[variant]);
  }

  /** Says one of the page's game messages, leaving whatever window is up alone. */
  const tell = (player, ...message) => player.sendMessage(messageText(...message));

  /** Runs `then` in `ticks` ticks; `stay` is asked on each of them, and once it fails `left` runs instead, at once. */
  function wait(player, ticks, stay, then, left = null) {
    Scenes.later(player, 1, () => {
      if (!stay()) return void left?.();
      if (ticks <= 1) return void then();
      wait(player, ticks - 1, stay, then, left);
    });
  }

  /**
   * The scenes that hold the player, recorded with varbit busy: the key and the summon, a cart's run and the lift's swim.
   * A click on the world, a tab, the run orb or Escape does nothing meanwhile (recorded for the key, clicked again twice).
   * Each lets go the moment its player is taken out of it.
   */
  const holds = new WeakMap();

  const isHeld = (player) => holds.has(player);

  /** Holds the player still. The varbit follows a tick later; the points panel, a busy modal, keeps its own (`busy: false`). */
  function hold(player, { busy = true } = {}) {
    const movement = player.getMovementQueue();
    movement.setBlockMovement(true).reset();
    const held = { generation: movement.getBlockMovementGeneration(), sentBusy: false };
    holds.set(player, held);
    if (busy) Scenes.later(player, 1, () => {
      if (holds.get(player) !== held || otherWindow(player) || player.getPacketSender().isBusyModal() || player.isTeleportingReturn()) return;
      player.getPacketSender().sendVarbit(VARBIT_BUSY, 1);
      held.sentBusy = true;
    });
    return held;
  }

  function letGo(player, held = holds.get(player)) {
    if (!held || holds.get(player) !== held) return;
    holds.delete(player);
    const movement = player.getMovementQueue();
    if (movement.getBlockMovementGeneration() === held.generation) movement.setBlockMovement(false);
    const sender = player.getPacketSender();
    if (held.sentBusy && !sender.isBusyModal() && player.getInterfaceId() !== BANK_INTERFACE_ID && !player.isTeleportingReturn()) {
      sender.sendVarbit(VARBIT_BUSY, 0);
    }
  }

  /** `talks.here`, with the player still on the tile they are on now and no other window or chat up. */
  function stands(player) {
    const here = talks.here(player), from = player.getLocation(), sender = player.getPacketSender();
    return () => here() && atTile(player.getLocation(), { x: from.getX(), y: from.getY() })
      && !otherWindow(player) && !sender.isBusyModal();
  }

  /** Mirrors the persisted sub-state to the cache's hauntedmine_bits varbits. */
  function sendStateVarps(player) {
    const packet = player.getPacketSender();
    packet.sendVarbit(VARBIT_PUZZLE_STARTED, hasBit(player, BIT_PUZZLE_STARTED) ? 1 : 0);
    // Captured: liftpoweredonce is set by the key turning the valve, not by the first descent.
    packet.sendVarbit(VARBIT_LIFT_POWERED_ONCE, hasBit(player, BIT_VALVE_KEY_USED) ? 1 : 0);
    packet.sendVarbit(VARBIT_LIFT_POWERED_NOW, hasBit(player, BIT_VALVE_OPEN) ? 1 : 0);
    packet.sendVarbit(VARBIT_BEGINCART_FUNGUS, hasBit(player, BIT_FUNGUS_IN_CART_START) ? 1 : 0);
    packet.sendVarbit(VARBIT_ENDCART_FUNGUS, hasBit(player, BIT_FUNGUS_IN_CART_END) ? 1 : 0);
    packet.sendVarbit(VARBIT_HEARD_ABOUT_KEY, heardAboutKey(player) ? 1 : 0);
    for (const varbitId of LEVER_SOLUTION.keys()) {
      packet.sendVarbit(varbitId, leverOn(player, varbitId) ? 1 : 0);
    }
  }

  // ==========================================================================
  // Zealot dialogue
  // ==========================================================================

  /** Which transcript variant the Zealot plays, by quest stage. */
  function selectVariant({ npcId, player }) {
    if (npcId !== ZEALOT_NPC_ID) return null;
    const stage = quest.getStage(player);
    if (stage >= STAGE_STARTED) sendStateVarps(player);
    if (quest.isComplete(player)) return { page: ZEALOT_PAGE, variant: V_ZEALOT_AFTER };
    if (stage >= STAGE_TREUS_DEAD) return V_KILLED_TREUS;
    if (stage >= STAGE_TREUS_ENCOUNTERED) return V_MET_TREUS;
    if (stage >= STAGE_SECOND_ENTRANCE) return V_SECOND_ENTRANCE;
    if (stage >= STAGE_STARTED) return V_TALK_AGAIN;
    return V_START;
  }

  /** Talk-to: the quest's own playback of what `selectVariant` picks, so that the talk has an owner. */
  function talkTo({ player, npc, npcId }) {
    const picked = selectVariant({ npcId, player });
    if (!picked) return false;
    return talks.play(player, npcId, typeof picked === "string" ? { page: PAGE, variant: picked } : picked, undefined, npc);
  }

  /** The repeat question in the talk-again menus, answered {{tact|above}} on the Wiki transcript. */
  const HISTORY_AGAIN_OPTION = "Can you explain the history of these mines again?";
  /** The first line of the history the Zealot tells in the starting-out conversation. */
  const HISTORY_FIRST_LINE = "Well, below the very ground you stand upon";

  /** The starting-out history, from its first line to the menu after it, or null if the page lost it. */
  function historySteps(steps) {
    for (const step of steps ?? []) {
      const nested = [step.steps, ...(step.options ?? []).map((option) => option.steps)];
      for (const list of nested) {
        if (!Array.isArray(list)) continue;
        const at = list.findIndex((entry) => entry?.type === "line" && String(entry.text ?? "").startsWith(HISTORY_FIRST_LINE));
        if (at >= 0) return list.slice(at);
        const found = historySteps(list);
        if (found) return found;
      }
    }
    return null;
  }

  /**
   * "Can you explain the history of these mines again?" is "(same as above)" on the Wiki: the Zealot tells the
   * starting-out history again, then its menu. The dump keeps only an unresolvable jump (lZ-7gL), so the chat
   * ended after the player's line; play the question and the starting-out history instead.
   */
  function handleZealotChoice(event) {
    const { player, npc, npcId, option } = event;
    if (npcId !== ZEALOT_NPC_ID || option !== HISTORY_AGAIN_OPTION) return;
    event.end = true;
    talks.play(player, npcId, { page: PAGE, variant: V_START }, (steps) => {
      const history = historySteps(steps);
      return history ? [{ player: HISTORY_AGAIN_OPTION }, ...history] : [];
    }, npc);
  }

  /** Answers the page's gameplay conditions; other pages get null. */
  function answerCondition({ player, stepId }) {
    if (!MY_CONDITION_IDS.has(stepId)) return null;
    if (stepId === C_BEFORE_SIXTH_LEVEL) return !hasBit(player, BIT_REACHED_DEPTHS);
    if (stepId === C_AFTER_SIXTH_LEVEL) return hasBit(player, BIT_REACHED_DEPTHS);
    if (stepId === C_AFTER_VALVE) {
      // The player's line there is that they need a key: the valve has been tried, and found locked.
      return hasBit(player, BIT_VALVE_TRIED) && !hasBit(player, BIT_VALVE_KEY_USED);
    }
    if (stepId === C_VALVE_LOCKED) return !hasBit(player, BIT_VALVE_KEY_USED);
    if (stepId === C_VALVE_UNLOCKED) return hasBit(player, BIT_VALVE_KEY_USED);
    if (stepId === C_VALVE_CLOSED) return false;
    if (stepId === C_BEFORE_ASKING) return !hasBit(player, BIT_HEARD_ABOUT_KEY);
    if (stepId === C_AFTER_ASKING) return hasBit(player, BIT_HEARD_ABOUT_KEY);
    if (stepId === C_NO_LIGHT) return !hasPortableLight(player);
    if (stepId === C_HAS_LIGHT) return hasPortableLight(player);
    if (stepId === C_KEY_NOT_RETURNED) return !hasBit(player, BIT_KEY_RETURNED);
    if (stepId === C_KEY_RETURNED) return hasBit(player, BIT_KEY_RETURNED);
    return null;
  }

  function questIsComplete(player, key) {
    const request = { player, key, complete: undefined };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  /** "Yes." is for those who have done Priest in Peril; the Wiki asks for its Crafting level only at the outcrop. */
  function handleStartHook(event) {
    const { player, npcId, hook } = event;
    if (npcId !== ZEALOT_NPC_ID || hook !== START_HOOK || quest.getStage(player) > 0 || questIsComplete(player, "priest_in_peril")) return;
    event.end = true;
    player.sendMessage("You must complete Priest in Peril to start this quest.");
  }

  function startQuest(player) {
    if (quest.getStage(player) !== 0 || !questIsComplete(player, "priest_in_peril")) return;
    quest.setStage(player, STAGE_STARTED);
    markNewSave(player);
    sendStateVarps(player);
    player.sendMessage(questStartMessage(player, PAGE));
  }

  function andThen(event, action) {
    const previous = event.after;
    event.after = () => { previous?.(); action(); };
  }

  /** The talks' recorded words and heads, and the lines that change something once they are continued. */
  function handleLine(event) {
    const { player, step, playing } = event;
    if (playing?.page !== PAGE && playing?.page !== ZEALOT_PAGE) return;
    const speaker = typeof step?.player === "string" ? "player" : "Zealot", words = step?.player ?? step?.text ?? step?.npc;
    if (words === UNSAID_GREETING) {
      event.skip = true;
      return;
    }
    event.expression = CHATHEADS[speaker][words] ?? event.expression;
    // Live writes the river's name with a capital; the Wiki's transcript doesn't.
    event.text = String(event.text ?? "").replace("the river Salve", "the River Salve");
    if (speaker === "player") return;
    // The quest starts as the history has been told, with the menu that follows it.
    if (words.startsWith(LAST_HISTORY_LINE)) andThen(event, () => startQuest(player));
    if (KEY_LINES.some((line) => words.startsWith(line)) && !hasBit(player, BIT_HEARD_ABOUT_KEY)) andThen(event, () => hearAboutKey(player));
  }

  // ==========================================================================
  // Treus Dayth and the mischievous ghost
  // ==========================================================================

  const TREUS_SUMMON_SOUND = 1595;

  function spawnTreus(player) {
    const existing = liveTreus.get(player);
    if (existing?.isRegistered?.()) return;
    // Others in the room see him too (recorded: 8904ca58 t18386, another player's); only his own fighter can hit him.
    const treus = api.spawnNpc({
      id: TREUS_DAYTH_NPC_ID,
      x: TREUS_TILE.x,
      y: TREUS_TILE.y,
      z: LEVEL_6_LIGHT_LEVEL,
      wanderRadius: 0,
      owner: player,
      ownerOnly: false,
    });
    if (!treus) return;
    liveTreus.set(player, treus);
    treus.performAnimation?.(new Animation(CacheDefinitions.getSeqId("bossghost_summon")));
    player.getPacketSender().sendSoundEffect(TREUS_SUMMON_SOUND);
    treusEncounter.start(player, treus);
    Scenes.camera(player, TREUS_CAMERA[0], TREUS_CAMERA[1], { rate: 0, rate2: 100 });
    const here = talks.here(player), held = holds.get(player) ?? hold(player);
    held.summoned = true;
    const over = () => {
      player.getPacketSender().sendCameraReset();
      letGo(player, held);
    };
    wait(player, 2, here, () => {
      Scenes.camera(player, TREUS_CAMERA_WIDE[0], TREUS_CAMERA_WIDE[1], { rate: 1, rate2: 50 });
      wait(player, 5, here, over, over);
    }, over);
  }

  function removeTreus(player) {
    treusEncounter.stop(player);
    const treus = liveTreus.get(player);
    if (treus) api.removeNpc(treus);
    liveTreus.delete(player);
    player.getPacketSender().sendCameraReset();
  }

  function stopGhost(player) {
    ghostTimer.get(player)?.task.stop();
    ghostTimer.delete(player);
    // The ghost's queued moves check liveGhost, so they lapse without cancelling other scenes.
    const ghost = liveGhost.get(player);
    if (ghost) api.removeNpc(ghost);
    liveGhost.delete(player);
  }

  function spawnGhost(player) {
    const ghost = api.spawnNpc({
      id: MISCHIEVOUS_GHOST_NPC_ID,
      x: GHOST_START.x,
      y: GHOST_START.y,
      z: 0,
      wanderRadius: 0,
      owner: player,
      ownerOnly: true,
    });
    if (!ghost) return;
    liveGhost.set(player, ghost);
    ghost.forceChat?.("Ooooo Wooooo Woo");
    ghost.performAnimation?.(new Animation(GHOST_SUMMON_ANIMATION));
    const mine = () => liveGhost.get(player) === ghost && ghost.isRegistered();
    // A plain moveTo takes the ghost out of view and adds it again each tick: only its spawn
    // tick was ever drawn. Without the jump flag the client walks it from tile to tile.
    GHOST_PATH.forEach((tile, index) => {
      Scenes.later(player, index + 1, () => {
        if (mine()) ghost.teleportInView(new Location(tile.x, tile.y, 0));
      });
    });
    for (const [tick, animation] of Object.entries(GHOST_FADES)) {
      Scenes.later(player, Number(tick), () => {
        if (mine()) ghost.performAnimation(new Animation(animation));
      });
    }
    Scenes.later(player, GHOST_FACE_TICKS, () => {
      if (mine()) ghost.setPositionToFace(new Location(GHOST_VALVE.x + 1, GHOST_VALVE.y, 0));
    });
    Scenes.later(player, GHOST_LEAVE_TICKS, () => {
      if (!mine()) return;
      api.removeNpc(ghost);
      liveGhost.delete(player);
    });
  }

  /** Starts the valve race: the ghost appears and shuts the water off when it reaches the valve. */
  function scheduleGhost(player) {
    stopGhost(player);
    spawnGhost(player);
    if (!liveGhost.get(player)) return;
    setBit(player, BIT_GHOST_SEEN);
    turnBack(player, GHOST_CLOSE_TICKS, World.getProcessCycle());
  }

  /** The ghost, who appeared on `since`, shuts the valve in `ticks`. */
  function turnBack(player, ticks, since) {
    const task = new CountdownTask(player, ticks, () => closeValve(player));
    ghostTimer.set(player, { task, since });
    TaskManager.submit(task);
  }

  /** The player gets away on the lift: the ghost goes on to the valve without them. */
  function outrunGhost(player) {
    const since = ghostTimer.get(player)?.since;
    stopGhost(player);
    if (since !== undefined) turnBack(player, Math.max(1, since + GHOST_CLOSE_UNSEEN_TICKS - World.getProcessCycle()), since);
  }

  /**
   * Captured: three ticks after the ghost faces the valve it squeaks shut with the message and
   * liftpowerednow clears. The ghost leaves on its own schedule (spawnGhost).
   */
  function closeValve(player) {
    ghostTimer.delete(player);
    if (player.isRegistered?.() === false) return;
    if (!hasBit(player, BIT_VALVE_OPEN)) return;
    clearBit(player, BIT_VALVE_OPEN);
    sendStateVarps(player);
    if (!onCartLevel(player.getLocation())) return;
    player.getPacketSender().sendSound(SQUEAKY_VALVE_SOUND, 1, 0);
    tell(player, V_GHOST_WINS);
  }

  /** The corridor rows the ghost waits for while the water runs (captured at 2802,4515). */
  class GhostCorridor extends Area {
    constructor() {
      super([new Boundary(GHOST_TRIGGER.minX, GHOST_TRIGGER.maxX, GHOST_TRIGGER.minY, GHOST_TRIGGER.maxY, 0)]);
    }

    postEnter(mobile) {
      if (!mobile?.isPlayer?.()) return;
      const player = mobile.getAsPlayer();
      // Wiki (Mischievous ghost) and capture 3063 (a finished account runs the corridor with the
      // water on): once the lift has been used the ghost never comes back.
      if (!hasBit(player, BIT_VALVE_OPEN) || hasBit(player, BIT_REACHED_DEPTHS) || liveGhost.get(player)) return;
      scheduleGhost(player);
    }
  }

  /** His death plays on the killing hit's own tick, and the machinery falls silent with it. */
  function treusFalls(event) {
    const { npc } = event, owner = npc?.getOwner?.();
    if (npc?.getId?.() !== TREUS_DAYTH_NPC_ID || liveTreus.get(owner) !== npc) return;
    // Settle this owner-only fight before NPCDeathTask snapshots the damage map.
    const combat = npc.getCombat();
    for (const damager of combat.getRecentDamagers()) if (damager !== owner) combat.removeDamager(damager);
    event.animateNow = true;
  }

  /** The kill is his own fighter's, however he fell: nobody else can hit him. */
  function treusFell({ npc }) {
    const player = npc.getOwner?.();
    if (!player || liveTreus.get(player) !== npc) return;
    liveTreus.delete(player);
    treusEncounter.fall(player);
    if (quest.getStage(player) < STAGE_TREUS_DEAD) quest.setStage(player, STAGE_TREUS_DEAD);
    if (talks.here(player)()) talks.play(player, TREUS_DAYTH_NPC_ID, { page: PAGE, variant: V_TREUS_KILLED });
  }

  // ==========================================================================
  // NPC interactions
  // ==========================================================================

  /**
   * Steals the Zealot's key once he has told of it. rsprox captures (rec 3063 ticks
   * 6202/6206, Leagues rec 1768 tick 5020): the steal plays human_pickpocket and sound 2581 with
   * the key message and the key on the tick the player reaches him, and no Thieving XP; with the
   * key already held he only gets the "already picked" line (no animation or sound).
   */
  function pickpocketZealot(event) {
    const { player, npcId } = event;
    if (npcId !== ZEALOT_NPC_ID) return false;
    // "Zealot" transcript page: before he has told of the key (Wiki, Zealot: "before learning about the key"), and once it
    // has gone back to him.
    if (!hasBit(player, BIT_HEARD_ABOUT_KEY)) {
      tell(player, V_ZEALOT_PICKPOCKET_BEFORE, null, ZEALOT_PAGE);
      return;
    }
    if (hasBit(player, BIT_KEY_RETURNED)) {
      tell(player, V_ZEALOT_PICKPOCKET_KEY_BACK, null, ZEALOT_PAGE);
      return;
    }
    // Ours: a key that lies in the bank, a grave or on the ground (full inventory) counts as picked; the recordings hold it.
    if (ownsAnywhere(api, player, ZEALOTS_KEY_ITEM_ID)) {
      player.sendMessage(ZEALOT_ALREADY_PICKED_MESSAGE);
      return;
    }
    player.performAnimation(new Animation(PICKPOCKET_ANIMATION));
    Sounds.sendSound(player, Sound.THIEVING_PICKPOCKET);
    player.sendMessage(ZEALOT_PICKPOCKET_MESSAGE);
    giveItem(player, ZEALOTS_KEY_ITEM_ID);
  }

  /** The player reaches for the key, which hops a tile north off the crate and is back on it the tick after (recorded). */
  function keyFloats(player, key) {
    player.performAnimation(new Animation(KEY_GRAB_ANIMATION, KEY_GRAB_ANIMATION_DELAY));
    player.getPacketSender().sendSound(KEY_FLOAT_SOUND, 1, 0);
    Scenes.camera(player, KEY_CAMERA[0], KEY_CAMERA[1], { rate: 0, rate2: 100 });
    if (!key?.isRegistered?.()) return;
    const rest = key.getSpawnPosition().clone();
    key.teleportInView(new Location(rest.getX(), rest.getY() + 1, rest.getZ()));
    // The key is everyone's: its way back must not depend on this player staying logged in.
    TaskManager.submit(new CountdownTask(key, 1, () => {
      if (key.isRegistered()) key.teleportInView(rest);
    }));
  }

  /** The first reach wakes Treus. Ours: a player taken elsewhere before he comes has the key to reach for again. */
  function reachForKey(player, key) {
    const held = hold(player);
    keyFloats(player, key);
    const reset = () => player.getPacketSender().sendCameraReset();
    wait(player, KEY_LINE_TICKS, stands(player), () => {
      reset();
      talks.play(player, INNOCENT_LOOKING_KEY_NPC_ID, { page: PAGE, variant: V_TAKE_KEY },
        (steps) => steps.filter((step) => step.id !== A_KEY_FLOATS), key, () => { if (!held.summoned) letGo(player, held); });
    }, () => {
      reset();
      letGo(player, held);
    });
  }

  /** With Treus gone the key comes along: its box a tick after it is in the pack, while the crate is empty for a tick. */
  function takeCrystalKey(player, key) {
    // Recorded: taking the key leaves the stage at 9; the large door sets 10.
    player.performAnimation(new Animation(KEY_GRAB_ANIMATION, KEY_GRAB_ANIMATION_DELAY));
    giveItem(player, CRYSTAL_MINE_KEY_ITEM_ID);
    wait(player, 1, stands(player), () => talks.play(player, INNOCENT_LOOKING_KEY_NPC_ID, { page: PAGE, variant: V_TAKE_CRYSTAL_KEY }, undefined, key));
    if (!key?.isRegistered?.()) return;
    TaskManager.submit(new CountdownTask(key, 1, () => key.setVisible(false)));
    TaskManager.submit(new CountdownTask(key, 2, () => key.setVisible(true)));
  }

  /** Take on the innocent-looking key. Wiki (Crystal-mine key): one lost is taken again here, also after the quest. */
  function takeInnocentKey(event) {
    const { player, npcId, npc } = event;
    if (npcId !== INNOCENT_LOOKING_KEY_NPC_ID) return false;
    if (isHeld(player)) return;
    if (hasKey(api, player, CRYSTAL_MINE_KEY_ITEM_ID) || ownsAnywhere(api, player, CRYSTAL_MINE_KEY_ITEM_ID)) return void tell(player, V_KEY_AGAIN);
    if (liveTreus.get(player)?.isRegistered?.()) return void tell(player, V_KEY_WHILE_TREUS);
    if (quest.getStage(player) >= STAGE_TREUS_DEAD) return void takeCrystalKey(player, npc);
    // Ours: before the quest the crate has nothing to say.
    if (quest.isStarted(player)) reachForKey(player, npc);
  }

  // ==========================================================================
  // Transcript action/message steps
  // ==========================================================================

  function handleDialogueAction(event) {
    const { player, stepId } = event;
    if (event.kind === "message") {
      // Recorded: click-through boxes (229), and one with the key (193). Treus appears when the voice's is continued.
      if (stepId === M_DISEMBODIED_VOICE) event.text = VOICE_TEXT;
      if (stepId === M_DISEMBODIED_VOICE || stepId === M_TREUS_KILLED) event.box = { statement: true };
      if (stepId === M_KEY_TAKEN) event.box = { items: [CRYSTAL_MINE_KEY_ITEM_ID] };
      return;
    }
    if (stepId === A_RETURN_KEY) {
      // Captured: the key leaves the inventory and heardaboutkey clears (varp 383 = 615).
      event.handled = true;
      player.getInventory().deleteNumber(ZEALOTS_KEY_ITEM_ID, 1);
      setBit(player, BIT_KEY_RETURNED);
      sendStateVarps(player);
      return;
    }
    if (stepId === A_RECEIVE_FUNGUS) {
      event.handled = true;
      takeCartFungus(player);
      return;
    }
    if (stepId === A_TREUS_APPEARS) {
      event.handled = true;
      spawnTreus(player);
      if (quest.getStage(player) < STAGE_TREUS_ENCOUNTERED) {
        quest.setStage(player, STAGE_TREUS_ENCOUNTERED);
      }
      return;
    }
  }

  // ==========================================================================
  // Objects
  // ==========================================================================

  /**
   * Climb-over on the cart by the tunnel (4918). Captured: an exact move two tiles across
   * (start 30, end 100 cycles) with human_walk_crumbledwall at 30 and climb_wall at 40.
   */
  function climbOverCart(event) {
    const { player } = event;
    // The event's own `location` is not a tile; the climb threw here before (issue 6075).
    const location = event.object?.getLocation?.();
    if (!location) return;
    event.handled = true;
    if (player.getSkillManager().getCurrentLevel(Skill.AGILITY) < AGILITY_CART_REQUIREMENT) {
      player.sendMessage("You need an Agility level of 15 to climb over this cart.");
      return;
    }
    const from = player.getLocation();
    const dx = from.getX() - location.getX();
    const dy = from.getY() - location.getY();
    const alongX = Math.abs(dx) >= Math.abs(dy);
    const step = alongX ? (dx >= 0 ? -2 : 2) : (dy >= 0 ? -2 : 2);
    const delta = alongX ? new Location(step, 0) : new Location(0, step);
    // ForceMovement directions: 0 north, 1 east, 2 south, 3 west.
    const direction = alongX ? (step > 0 ? 1 : 3) : (step > 0 ? 0 : 2);
    player.performAnimation(new Animation(CLIMB_CART_ANIMATION, CLIMB_CART_ANIMATION_DELAY));
    player.getPacketSender().sendSound(CLIMB_CART_SOUND, 1, CLIMB_CART_SOUND_DELAY);
    player.getMovementQueue().setBlockMovement(true).reset();
    TaskManager.submit(landing(new ForceMovementTask(player, 1, new ForceMovement(from.clone(), delta,
      CLIMB_CART_EXACT_MOVE.start, CLIMB_CART_EXACT_MOVE.end, direction, -1)), player));
    Scenes.later(player, CLIMB_CART_TICKS, () => player.getMovementQueue().setBlockMovement(false));
  }

  /** Captured: the fungus loc goes for a tick (the player's view) as it is picked, with sound 2581. */
  function pickFungus(event) {
    const { player, object } = event;
    event.handled = true;
    if (player.getInventory().getFreeSlots() < 1) {
      player.sendMessage("You don't have enough inventory space to hold the fungus.");
      return;
    }
    player.getInventory().adds(GLOWING_FUNGUS_ITEM_ID, 1);
    keepFromSunlight(player);
    player.getPacketSender().sendSound(FUNGUS_PICK_SOUND, 1, 0);
    if (object) {
      player.getPacketSender().sendObjectRemoval(object);
      Scenes.later(player, 1, () => player.getPacketSender().sendObject(object));
    }
    tell(player, V_FUNGUS_PICK);
  }

  /**
   * Chisel on the outcrop. Captured: human_pickuptable_walkmerge and mine1, both delayed 5, and a
   * shard; the first cut also says "You cut a shard from the crystal." and completes the quest,
   * later cuts are silent.
   */
  /**
   * Past the crystal door. Stage 10 is set by unlocking it, but a stage-9 player with the key can
   * also slip through while someone else's opening stands (the door is a pass-through gate).
   */
  function mayCutCrystal(player) {
    if (quest.isComplete(player) || quest.getStage(player) >= STAGE_DOOR_UNLOCKED) return true;
    return quest.getStage(player) === STAGE_TREUS_DEAD && hasKey(api, player, CRYSTAL_MINE_KEY_ITEM_ID);
  }

  function cutCrystal(event) {
    const { player } = event;
    event.handled = true;
    if (!mayCutCrystal(player)) return;
    if (quest.getStage(player) === STAGE_TREUS_DEAD) quest.setStage(player, STAGE_DOOR_UNLOCKED);
    if (!held(player, CHISEL_ITEM_ID)) {
      player.sendMessage("You don't have anything suitable for cutting the crystals.");
      return;
    }
    if (player.getSkillManager().getCurrentLevel(Skill.CRAFTING) < CRAFTING_SHARD_REQUIREMENT) {
      player.sendMessage("You need a Crafting level of 35 to cut a shard from the crystal.");
      return;
    }
    if (player.getInventory().getFreeSlots() < 1) {
      player.sendMessage("You don't have enough inventory space to hold the crystal.");
      return;
    }
    player.performAnimation(new Animation(CRYSTAL_CUT_ANIMATION, CRYSTAL_CUT_DELAY));
    player.getPacketSender().sendSound(CRYSTAL_CUT_SOUND, 1, CRYSTAL_CUT_DELAY);
    player.getInventory().adds(SALVE_SHARD_ITEM_ID, 1);
    if (quest.isComplete(player)) return;
    tell(player, V_CUT);
    quest.complete(player);
  }

  /**
   * A track lever. Captured: the lever swaps to the inactive lever loc for a tick, points_change
   * plays, the player faces it, and the junction's varbit flips. Levers work at any stage (the
   * Wiki notes they may be needed again after a death below).
   */
  function pullLever(event) {
    const { player, objectId, object } = event;
    const varbitId = LEVER_VARBIT_BY_OBJECT.get(objectId);
    if (varbitId === undefined) return;
    if (!quest.isStarted(player)) return;
    event.handled = true;
    ensurePuzzleStarted(player);
    toggleLever(player, varbitId);
    const packet = player.getPacketSender();
    packet.sendSound(POINTS_CHANGE_SOUND, 1, 0);
    if (object) {
      player.setPositionToFace(object.getLocation());
      packet.sendObject(new GameObject(INACTIVE_LEVER_LOC_ID, object.getLocation().clone(), object.getType(), object.getFace(), null));
      Scenes.later(player, 1, () => player.getPacketSender().sendObject(object));
    }
    tell(player, V_LEVER);
  }

  /** The panel, a busy modal, with the way the last run went drawn on it (`route`, a layer of the panel) as it comes back. */
  function openPointsPanel(player, route = null) {
    const packet = player.getPacketSender();
    packet.sendInterfaceScript(MAIN_MODAL_SCRIPT, [-1, -1]);
    packet.sendSubInterface(POINTS_SETTINGS_TARGET_UID, POINTS_SETTINGS_GROUP, 0);
    packet.setBusyModal(true);
    if (route !== null) packet.sendInterfaceDisplayState(PANEL_ROUTE_LAYERS.get(route), false);
  }

  /** The panel closes and opens in a run, which stays busy. */
  function closePointsPanel(player) {
    const packet = player.getPacketSender();
    packet.holdBusyModal(() => packet.closeInterface(POINTS_SETTINGS_GROUP));
  }

  function hideRoutes(player) {
    for (const layer of PANEL_ROUTE_LAYERS.values()) player.getPacketSender().sendInterfaceDisplayState(layer, true);
  }

  function otherWindow(player) {
    return player.getInterfaceId() > 0 || player.getPacketSender().hasModalInterface(POINTS_SETTINGS_GROUP);
  }

  function releasePanel(player) {
    const sender = player.getPacketSender();
    if (sender.getSubInterfaceAt(POINTS_SETTINGS_TARGET_UID)?.groupId === POINTS_SETTINGS_GROUP) return;
    // Main screens and teleports can take over busy. A chatbox or a bare sub-interface cannot.
    if (player.getInterfaceId() > 0 || player.isTeleportingReturn()) return;
    sender.setBusyModal(false);
  }

  function interruptRun({ player, type, groupId }) {
    const run = liveRuns.get(player);
    if (run && groupId !== POINTS_SETTINGS_GROUP && (type === 0 || type === 3)) abortRun(player, run);
  }

  function panelClosed({ player, interfaceId }) {
    if (interfaceId !== POINTS_SETTINGS_GROUP) return;
    hideRoutes(player);
    releasePanel(player);
  }

  /** Opens the cache's points-settings panel (interface 144). */
  function checkPointsSettings(event) {
    const { player } = event;
    if (!quest.isStarted(player)) return;
    event.handled = true;
    ensurePuzzleStarted(player);
    openPointsPanel(player);
  }

  function spawnCart(player, tile, facing) {
    const cart = api.spawnNpc({
      id: MINE_CART_NPC_ID,
      x: tile.x,
      y: tile.y,
      z: 0,
      wanderRadius: 0,
      owner: player,
      ownerOnly: true,
    });
    if (cart) {
      cart.setPositionToFace?.(new Location(facing.x, facing.y, 0));
      const carts = liveCarts.get(player) ?? [];
      carts.push(cart);
      liveCarts.set(player, carts);
    }
    return cart;
  }

  function removeCarts(player) {
    for (const cart of liveCarts.get(player) ?? []) {
      if (cart?.isRegistered?.()) api.removeNpc(cart);
    }
    liveCarts.delete(player);
  }

  function walkCart(cart, tile) {
    cart?.getMovementQueue?.().addCheckpoint(new Location(tile.x, tile.y, 0));
  }

  const slow = { rate: 1, rate2: 10 };
  const snap = { rate: 0, rate2: 100 };

  /**
   * Start on the points panel sends the start cart down the track as the levers stand. Captured
   * (rev 243 success, capture 1846 (Leagues V) sinking): animate_start for a tick while the cart actor rolls
   * north out of the start, then the panel reopens on the outcome's varbit while the camera cuts
   * to where it ends: rolling into the end cart, sinking into the flooded track, or (Wiki) back at
   * the start.
   */
  function startPointsPuzzle(event) {
    const { player } = event;
    if (!quest.isStarted(player) || liveRuns.has(player)) return;
    ensurePuzzleStarted(player);
    const outcome = cartOutcome(junctionSetting(player));
    const packet = player.getPacketSender();
    const run = { here: talks.here(player), held: hold(player, { busy: false }), route: outcome.route, sink: null, sunk: null };
    liveRuns.set(player, run);
    watchRun(player, run);
    packet.sendVarbit(VARBIT_ANIMATE_START, 1);
    const first = spawnCart(player, CART_ONE_START, { x: CART_ONE_START.x, y: CART_ONE_START.y + 1 });
    hideRoutes(player);
    Scenes.camera(player, CART_CAMERA_START[0], CART_CAMERA_START[1], snap);
    runLater(player, run, 1, () => {
      packet.sendVarbit(VARBIT_ANIMATE_START, 0);
      closePointsPanel(player);
      packet.sendSound(CART_AWAY_SOUND, 1, 0);
      Scenes.camera(player, CART_CAMERA_SLOW[0], CART_CAMERA_SLOW[1], slow);
      walkCart(first, { x: CART_ONE_START.x, y: CART_ONE_START.y + 3 });
    });
    runLater(player, run, 4, () => {
      removeCarts(player);
      if (outcome.kind === "success") cartArrives(player, run);
      else if (outcome.kind === "sink") cartSinks(player, run, outcome.sink);
      else cartReturns(player, run);
    });
  }

  /** A run step: dropped once the run has ended, and ends the run if its player has died or been taken away. */
  function runLater(player, run, ticks, callback) {
    Scenes.later(player, ticks, () => {
      if (liveRuns.get(player) !== run) return;
      if (!run.here() || otherWindow(player)) {
        abortRun(player, run);
        return;
      }
      callback();
    });
  }

  /** Checks every tick, so a player taken away between steps keeps no mine camera or panel. */
  function watchRun(player, run) {
    runLater(player, run, 1, () => watchRun(player, run));
  }

  /**
   * Not captured: leaving mid-run. The outcome is dropped with the visuals, so the fungus stays
   * where it was and the run can be repeated; carts, panel, varbits and camera are cleaned up.
   */
  function abortRun(player, run) {
    const packet = player.getPacketSender();
    for (const varbit of [VARBIT_ANIMATE_START, VARBIT_ANIMATE_SUCCESS, VARBIT_ANIMATE_RETURNED]) {
      packet.sendVarbit(varbit, 0);
    }
    if (run.sink) packet.sendVarbit(run.sink.varbit, 0);
    if (run.sunk) packet.sendObjectRemoval(run.sunk);
    if (packet.getSubInterfaceAt(POINTS_SETTINGS_TARGET_UID)?.groupId === POINTS_SETTINGS_GROUP) {
      packet.closeInterface(POINTS_SETTINGS_GROUP);
    }
    releasePanel(player);
    endRun(player);
  }

  function endRun(player) {
    letGo(player, liveRuns.get(player)?.held);
    liveRuns.delete(player);
    removeCarts(player);
    player.getPacketSender().sendCameraReset();
  }

  /** Captured success: the second cart rolls west into the end cart, carrying any fungus over. */
  function cartArrives(player, run) {
    const packet = player.getPacketSender();
    packet.sendVarbit(VARBIT_ANIMATE_SUCCESS, 1);
    openPointsPanel(player, run.route);
    Scenes.camera(player, CART_CAMERA_END[0], CART_CAMERA_END[1], snap);
    let second = null;
    runLater(player, run, 1, () => {
      second = spawnCart(player, CART_TWO_START, { x: CART_TWO_START.x, y: CART_TWO_START.y - 1 });
    });
    runLater(player, run, 2, () => {
      packet.sendVarbit(VARBIT_ANIMATE_SUCCESS, 0);
      closePointsPanel(player);
      packet.sendSound(CART_AWAY_SOUND, 1, 0);
      Scenes.camera(player, CART_CAMERA_END_SLOW[0], CART_CAMERA_END_SLOW[1], slow);
      walkCart(second, { x: CART_TWO_START.x - 3, y: CART_TWO_START.y });
    });
    runLater(player, run, 7, () => {
      endRun(player);
      if (!hasBit(player, BIT_FUNGUS_IN_CART_START)) {
        openPointsPanel(player, run.route);
        return;
      }
      clearBit(player, BIT_FUNGUS_IN_CART_START);
      setBit(player, BIT_FUNGUS_IN_CART_END);
      sendStateVarps(player);
      // 73c0ea1a t1019: the panel returns on Continue, while busy stays set.
      let reopened = false;
      talks.play(player, ZEALOT_NPC_ID, { page: PAGE, variant: V_CART_MOVED }, (steps) => [...steps, { type: "play", play: () => {
        if (run.here()) {
          reopened = true;
          openPointsPanel(player, run.route);
        }
        return [];
      } }], null, () => { if (!reopened) releasePanel(player); });
    });
  }

  /** Capture 1846 (Leagues V): the cart drops into the flooded track at its sink, taking any fungus with it. */
  function cartSinks(player, run, sink) {
    const packet = player.getPacketSender();
    packet.sendVarbit(sink.varbit, 1);
    openPointsPanel(player, run.route);
    Scenes.camera(player, [sink.x, sink.y + 4, 400], [sink.x - 1, sink.y, 100], snap);
    const sunk = new GameObject(FLOODED_CART_LOC_ID, new Location(sink.x, sink.y, 0), CENTREPIECE, 1, null);
    run.sink = sink;
    runLater(player, run, 2, () => {
      run.sunk = sunk;
      packet.sendVarbit(sink.varbit, 0);
      closePointsPanel(player);
      packet.sendObject(sunk);
      Scenes.camera(player, [sink.x + 1, sink.y + 4, 400], [sink.x, sink.y, 100], slow);
      packet.sendSound(CART_SINK_SOUND, 1, 0);
      if (hasBit(player, BIT_FUNGUS_IN_CART_START)) {
        clearBit(player, BIT_FUNGUS_IN_CART_START);
        sendStateVarps(player);
      }
    });
    runLater(player, run, 5, () => {
      player.sendMessage("Oh dear, the mine cart seems to have sunk.");
      packet.sendObjectRemoval(sunk);
      endRun(player);
      openPointsPanel(player, run.route);
    });
  }

  /**
   * The cart comes back round to the start. Not captured: the Wiki's message, with the
   * animate_returned varbit and the captured start-cart camera; any fungus stays in the cart.
   */
  function cartReturns(player, run) {
    const packet = player.getPacketSender();
    packet.sendVarbit(VARBIT_ANIMATE_RETURNED, 1);
    openPointsPanel(player, run.route);
    Scenes.camera(player, CART_CAMERA_START[0], CART_CAMERA_START[1], snap);
    runLater(player, run, 2, () => {
      packet.sendVarbit(VARBIT_ANIMATE_RETURNED, 0);
      closePointsPanel(player);
      packet.sendSound(CART_AWAY_SOUND, 1, 0);
    });
    runLater(player, run, 5, () => {
      player.sendMessage("How useful, it's come right back to where it started.");
      endRun(player);
      openPointsPanel(player, run.route);
    });
  }

  /**
   * Search on a cart holding the fungus. Captured: straight to "There's a glowing fungus I placed
   * in here earlier." (the variant's opening line belongs to the cart arriving, not the search).
   */
  function searchCart(event) {
    const { player, object } = event;
    const atEnd = atTile(object?.getLocation?.(), CART_END_TILE);
    const laden = atEnd ? hasBit(player, BIT_FUNGUS_IN_CART_END) : hasBit(player, BIT_FUNGUS_IN_CART_START);
    event.handled = true;
    if (!laden) {
      // Captured (1768 ticks 5235, 5240; 3062).
      player.sendMessage("The cart is empty.");
      return;
    }
    searchedCart.set(player, atEnd ? BIT_FUNGUS_IN_CART_END : BIT_FUNGUS_IN_CART_START);
    talks.play(player, ZEALOT_NPC_ID, { page: PAGE, variant: V_RETRIEVE }, (steps) => steps.filter((step) => step.type === "choice"));
  }

  /** "Take it.": the fungus of the cart that was searched, if it is still there. */
  function takeCartFungus(player) {
    const cart = searchedCart.get(player);
    searchedCart.delete(player);
    if (cart === undefined || !hasBit(player, cart)) return;
    if (player.getInventory().getFreeSlots() < 1) {
      player.sendMessage("You don't have enough inventory space to take the fungus.");
      return;
    }
    clearBit(player, cart);
    sendStateVarps(player);
    player.getInventory().adds(GLOWING_FUNGUS_ITEM_ID, 1);
    keepFromSunlight(player);
  }

  /**
   * Turn on the valve. Recorded: once the key has been used on it a turn reopens it with only "You open the valve..." and
   * the squeak, and a turn while it is open gets "The valve is already open." with no sound or varbit (rsprox.net 3063).
   */
  function turnValve(event) {
    const { player } = event;
    event.handled = true;
    if (!hasBit(player, BIT_VALVE_KEY_USED)) {
      setBit(player, BIT_VALVE_TRIED);
      tell(player, V_VALVE, M_VALVE_LOCKED);
      return;
    }
    if (hasBit(player, BIT_VALVE_OPEN)) {
      player.sendMessage("The valve is already open.");
      return;
    }
    openValve(player);
  }

  /** squeaky_valve with the line, liftpowerednow on. The ghost waits for the player to walk up the corridor (GhostCorridor). */
  function openValve(player) {
    tell(player, V_VALVE, M_VALVE_OPENED);
    setBit(player, BIT_VALVE_OPEN);
    sendStateVarps(player);
    player.getPacketSender().sendSound(SQUEAKY_VALVE_SOUND, 1, 0);
  }

  /** The Zealot's key on the valve. Recorded: the key unlocks it, stays in the inventory, and the valve opens with it. */
  function useKeyOnValve(event) {
    const { player } = event;
    event.handled = true;
    if (hasBit(player, BIT_VALVE_KEY_USED)) {
      turnValve(event);
      return;
    }
    tell(player, V_VALVE, M_VALVE_UNLOCKED);
    setBit(player, BIT_VALVE_KEY_USED);
    openValve(player);
  }

  /** Players whose descent has yet to soak their tinderbox (a logout or a server stop soaks it at once). */
  const pendingDamp = new WeakSet();

  function dampTinderbox(player) {
    if (!pendingDamp.delete(player) || !held(player, TINDERBOX_ITEM_ID)) return false;
    player.getInventory().deleteNumber(TINDERBOX_ITEM_ID, 1);
    player.getInventory().adds(DAMP_TINDERBOX_ITEM_ID, 1);
    return true;
  }

  function swim(player, swimming) {
    player.setRenderAnimations(swimming ? SWIM_ANIMATIONS : null);
    player.getUpdateFlag().flag(Flag.APPEARANCE);
  }

  /** Off the lift, a tile a tick south as a swim, held until the shallows. */
  function swimAshore(player) {
    const movement = player.getMovementQueue(), held = hold(player), here = talks.here(player);
    swim(player, true);
    const land = (arrived = false) => {
      pendingDamp.delete(player);
      // On +5 the final stroke is still queued for this tick's movement pass.
      if (!arrived) movement.clearHeldStep();
      letGo(player, held);
      if (player.getRenderAnimations() === SWIM_ANIMATIONS) swim(player, false);
    };
    const stroke = (tick) => {
      if (tick === LIFT_LINE_TICKS) player.sendMessage(LIFT_SECOND_LINE);
      if (tick === LIFT_LINE_TICKS + 1 && dampTinderbox(player)) tell(player, V_LIFT_TINDERBOX);
      if (tick === LIFT_LINE_TICKS + 3 && [...LIT_FLAME_LIGHT_SOURCES].some((id) => player.getInventory().getAmount(id) > 0)) player.sendMessage(LIFT_DRY_LINE);
      if (tick >= LIFT_LINE_TICKS) movement.stepWhileHeld(0, -1);
      if (tick === LIFT_LANDED_TICKS) return land(true);
      wait(player, 1, here, () => stroke(tick + 1), land);
    };
    wait(player, 1, here, () => stroke(1), land);
  }

  /** Takes the water-powered lift down to the flooded level. The first descent also sets stage 5. */
  function takeLiftDown(event) {
    const { player } = event;
    event.handled = true;
    if (player.getMovementQueue().isMovementBlocked()) return;
    if (!liftPowered(player)) {
      player.sendMessage("The lift doesn't seem to be working. Water must need to flow through the mechanism.");
      return;
    }
    const first = !hasBit(player, BIT_REACHED_DEPTHS);
    outrunGhost(player);
    setBit(player, BIT_REACHED_DEPTHS);
    setBit(player, BIT_LIFT_POWERED_ONCE);
    if (quest.getStage(player) < STAGE_LIFT_DOWN) quest.setStage(player, STAGE_LIFT_DOWN);
    player.sendMessage(first ? LIFT_FIRST_LINE : LIFT_AGAIN_LINE);
    player.moveTo(new Location(LIFT_LANDING.x, LIFT_LANDING.y, 0));
    player.getPacketSender().sendSound(LIFT_SOUND, 1, 0);
    pendingDamp.add(player);
    swimAshore(player);
  }

  /**
   * Cart tunnels and the main entrance: crawling in past the cart (4913) is the stage-3 entrance
   * (the other tunnels leave the stage at 1, as captured), and the player is refused leaving before cutting a
   * shard; then LocTeleports moves the player, and the daylight does for a carried fungus as they come out.
   */
  function handleCartTunnel(event) {
    const { player, objectId } = event;
    if (
      !CART_TUNNEL_OBJECT_IDS.has(objectId) &&
      !MINE_ENTRANCE_IDS.has(objectId) &&
      !MINE_EXIT_OBJECT_IDS.has(objectId)
    ) {
      return;
    }
    const stage = quest.getStage(player);
    if (objectId === SECOND_ENTRANCE_TUNNEL_ID && stage >= STAGE_STARTED && stage < STAGE_SECOND_ENTRANCE) {
      quest.setStage(player, STAGE_SECOND_ENTRANCE);
    }
    if (!MINE_EXIT_OBJECT_IDS.has(objectId)) return;
    if (
      objectId === CRYSTAL_SHORTCUT_EXIT_OBJECT_ID &&
      quest.getStage(player) >= STAGE_DOOR_UNLOCKED &&
      !quest.isComplete(player)
    ) {
      event.handled = true;
      tell(player, V_LEAVE_BEFORE_SHARD);
    }
  }

  /** Captured: walking down the stairs (4971) to Treus Dayth's level sets stage 7. */
  function reachTreusRoom(player) {
    const stage = quest.getStage(player);
    if (hasBit(player, BIT_REACHED_DEPTHS) && stage >= STAGE_LIFT_DOWN && stage < STAGE_TREUS_ROOM) {
      quest.setStage(player, STAGE_TREUS_ROOM);
    }
  }

  /** Claims Haunted's same-plane ladders before ClimbLinks guesses. */
  function claimHauntedLadder(event) {
    const object = event?.object;
    const location = object?.getLocation?.();
    if (!location) return;
    const actions = ObjectDefinition.forId(event.objectId)?.getInteractions?.() ?? [];
    const down = actions.some((action) => /down/i.test(action || ""));
    const stair = HAUNTED_STAIR_LINKS.get(`${event.objectId}:${location.getX()},${location.getY()}`);
    const shift = isInsideMine(location) && LADDER_SHIFTS.get(event.objectId), from = event.player.getLocation();
    const destination = shift ? { x: from.getX() + shift[0], y: from.getY() + shift[1] } : down ? stair?.down : stair?.up;
    if (!destination) return;
    event.handled = true;
    if (event.objectId === DAYTH_STAIRS_OBJECT_ID && down) {
      if (!hasFungus(event.player)) {
        talks.play(event.player, ZEALOT_NPC_ID, { page: PAGE, variant: V_LIFT_NO_FUNGUS });
        return;
      }
      reachTreusRoom(event.player);
    }
    api.emitCustomEvent(down ? "ladders:climbDown" : "ladders:climbUp", {
      player: event.player,
      object,
      ...(shift ? { animation: LADDER_ANIMATION } : {}),
      destination: new Location(destination.x, destination.y, 0),
    });
  }

  function handleObjectInteraction(event) {
    const { objectId } = event;
    if (objectId === CLIMB_OVER_CART_OBJECT_ID) {
      climbOverCart(event);
      return;
    }
    if (GLOWING_FUNGUS_OBJECT_IDS.has(objectId)) {
      pickFungus(event);
      return;
    }
    if (CRYSTAL_OUTCROP_OBJECT_IDS.has(objectId)) {
      cutCrystal(event);
      return;
    }
    if (objectId === WATER_VALVE_OBJECT_ID) {
      turnValve(event);
      return;
    }
    if (LIFT_DOWN_OBJECT_IDS.has(objectId)) {
      takeLiftDown(event);
      return;
    }
    if (objectId === SEARCHABLE_MINE_CART_OBJECT_ID) {
      searchCart(event);
      return;
    }
    if (objectId === POINTS_SETTINGS_OBJECT_ID) {
      checkPointsSettings(event);
      return;
    }
    if (LEVER_OBJECT_IDS.has(objectId)) {
      pullLever(event);
      return;
    }
    handleCartTunnel(event);
  }

  function handleItemOnObject(event) {
    const { player, itemId, objectId, object } = event;
    if (itemId === CHISEL_ITEM_ID && CRYSTAL_OUTCROP_OBJECT_IDS.has(objectId)) return cutCrystal(event);
    if (itemId === ZEALOTS_KEY_ITEM_ID && objectId === WATER_VALVE_OBJECT_ID) {
      useKeyOnValve(event);
      return;
    }
    if (itemId !== GLOWING_FUNGUS_ITEM_ID || objectId !== SEARCHABLE_MINE_CART_OBJECT_ID) return;
    event.handled = true;
    if (atTile(object?.getLocation?.(), CART_END_TILE) || hasBit(player, BIT_FUNGUS_IN_CART_END)) {
      tell(player, V_PLACE_BACK);
      return;
    }
    if (hasBit(player, BIT_FUNGUS_IN_CART_START)) return;
    // Captured: the message, begincart_fungus on, and the player turns to the cart.
    const inventory = player.getInventory();
    if (inventory.getItems()[event.itemSlot]?.getId() !== GLOWING_FUNGUS_ITEM_ID) return;
    inventory.deleteAtSlot(event.itemSlot, 1);
    setBit(player, BIT_FUNGUS_IN_CART_START);
    sendStateVarps(player);
    if (object) player.setPositionToFace(object.getLocation());
    player.sendMessage("You place the glowing fungus in the mine cart.");
  }

  /**
   * Quest state on shared doors: the crystal-mine key unlocks the large doors, and the
   * boss room's east door has no open/close variant in the cache so it is swung out of
   * the way here. Runs before the generic Doors plugin, which reads `handled`.
   */
  function handleDoorToggle(request) {
    if (request.handled) return;
    const { player, objectId, object } = request;
    if (LARGE_DOOR_OBJECT_IDS.has(objectId)) {
      if (hasKey(api, player, CRYSTAL_MINE_KEY_ITEM_ID)) {
        // Captured: unlocking the large door with the key is what sets stage 10.
        const at = object?.getLocation?.();
        if (at && at.getY() < CRYSTAL_DOOR_MAX_Y && quest.getStage(player) === STAGE_TREUS_DEAD) {
          quest.setStage(player, STAGE_DOOR_UNLOCKED);
        }
        return; // let Doors open the leaf normally
      }
      request.handled = true;
      tell(player, V_LARGE_DOOR);
      return;
    }
  }

  // ==========================================================================
  // Items
  // ==========================================================================

  /** Drop, on the fungus clicked. Ours: its ashes stay in the pack, as recorded in the daylight (the Wiki doesn't say where they go). */
  function dropFungus({ player, slot }) {
    const inventory = player.getInventory();
    if (inventory.getItems()[slot]?.getId() !== GLOWING_FUNGUS_ITEM_ID) return;
    inventory.deleteAtSlot(slot, 1);
    inventory.adds(ASHES_ITEM_ID, 1);
    tell(player, V_FUNGUS_DROP);
  }

  /** Every fungus carried crumbles to ashes in the pack, with the page's line for where (recorded on landing outside). */
  function crumble(player, variant) {
    const inventory = player.getInventory(), amount = inventory.getAmount(GLOWING_FUNGUS_ITEM_ID);
    if (amount < 1) return;
    inventory.deleteNumber(GLOWING_FUNGUS_ITEM_ID, amount);
    inventory.adds(ASHES_ITEM_ID, amount);
    tell(player, variant);
  }

  /** Level 4 of the mine: the carts, the levers and the valve. */
  function onCartLevel(location) {
    const x = location.getX(), y = location.getY();
    return x >= 2756 && x <= 2820 && y >= 4480 && y <= 4543;
  }

  function isInsideMine(location) {
    const x = location.getX(), y = location.getY();
    // The upper tunnels are in 53_150. The five lower floors occupy 42/43_69..71.
    return location.getZ() === 0 && ((x >> 6) === 53 && (y >> 6) === 150
      || x >= 2688 && x < 2816 && y >= 4416 && y < 4608);
  }

  /** Out of the mine by a teleport, on the tick it lands. */
  function crumbleOutside({ player }) {
    if (player && hasFungus(player) && !isInsideMine(player.getLocation())) crumble(player, V_FUNGUS_TELEPORT);
  }

  /** Out by a cart tunnel, which has a line of its own. */
  function crumbleAtTunnel({ player, objectId }) {
    if ((MINE_EXIT_OBJECT_IDS.has(objectId) || CART_TUNNEL_OBJECT_IDS.has(objectId)) && hasFungus(player) && !isInsideMine(player.getLocation())) crumble(player, V_FUNGUS_EXIT);
  }

  /** Players whose fungus is looked at each tick, for whatever else takes it out of the mine. */
  const carrying = new WeakSet();

  function keepFromSunlight(player) {
    if (carrying.has(player)) return;
    carrying.add(player);
    const look = () => {
      crumbleOutside({ player });
      if (hasFungus(player)) Scenes.later(player, 1, look);
      else carrying.delete(player);
    };
    Scenes.later(player, 1, look);
  }

  // ==========================================================================
  // Lifecycle
  // ==========================================================================

  // Bank withdrawals and death reclaims can give the player fungus without a mine click.
  // Sorted graves restore the original slot directly, bypassing inventory:acquired.
  function regainFungus({ player, itemId, reason }) {
    if (itemId !== undefined && itemId !== GLOWING_FUNGUS_ITEM_ID) return;
    if (reason !== undefined && reason !== "grave-storage") return;
    if (hasFungus(player)) keepFromSunlight(player);
  }

  function handleLogin({ player }) {
    migrateSave(player);
    refreshQuestList(player);
    sendStateVarps(player);
    if (hasFungus(player)) keepFromSunlight(player);
  }

  /** Death closes the panel; nothing of a cart run may follow it. */
  function handleDying({ player }) {
    if (!player) return;
    const run = liveRuns.get(player);
    if (run) abortRun(player, run);
  }

  function handleLogout({ player }) {
    dampTinderbox(player); // the descent soaked it, even if its line never got to play
    Scenes.cancel(player);
    liveRuns.delete(player);
    holds.delete(player);
    removeCarts(player);
    stopGhost(player);
    removeTreus(player);
    player.getPacketSender().sendCameraReset();
  }

  // ==========================================================================
  // Journal / rewards
  // ==========================================================================

  // Captured journal lines (rev 243 run at stages 1, 7 and 9); @qj_normal@ is dark blue and
  // @qj_highlight@ dark red, as other journals write them.
  const N = "<col=000080>";
  const H = "<col=800000>";
  const JOURNAL_MET_ZEALOT = [
    "I met a fanatic Saradominist just outside the Morytanian",
    "mines.  He told me that the mines had been sealed, but",
    "contained within them crystals of a great power over evil.",
  ];
  const JOURNAL_GOT_IN = [
    "I managed to get into the mines via a thin tunnel high up in the",
    "mountains.",
    "Now I must reach the lower levels where apparently the",
    "crystals can be found.",
  ];
  const JOURNAL_LIFT = [
    "I managed to start the lift which allowed me to get to the lower",
    "levels.",
    "Now I can continue my search for the crystals.",
  ];
  const JOURNAL_FUNGUS = [
    "The lower levels of the mine were too dark to navigate.",
    "I had to use a glowing fungus from the upper levels to light",
    "the way.",
  ];
  const JOURNAL_KEY = [
    "I found a key in the lower levels.  I had to fight a powerful",
    "ghost who tried to prevent me taking it.",
  ];

  /**
   * Stages 1, 7 and 9 are captured. Stage 3 and 5 reuse the captured struck lines up to that
   * point with a current line of ours; 10 strikes the stage-9 line, and completion adds the
   * usual QUEST COMPLETE! line.
   */
  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    const struck = (lines) => lines.map((line) => `<str>${line}</str>`);
    if (stage < STAGE_STARTED) {
      return [
        `${N}I can start this quest by talking to the ${H}Zealot${N} outside`,
        `${N}the ${H}Abandoned Mine${N}, south of the Mort Myre swamp.`,
      ];
    }
    const lines = struck(JOURNAL_MET_ZEALOT);
    if (stage < STAGE_SECOND_ENTRANCE) {
      lines.push(`${N}I need to find ${H}some way${N}, other than the sealed main entrance,`);
      lines.push(`${H}to get into the mines${N}.`);
      return lines;
    }
    lines.push(...struck(JOURNAL_GOT_IN));
    if (stage < STAGE_LIFT_DOWN) {
      lines.push(`${N}Now I must reach the ${H}lower levels${N} where apparently the`);
      lines.push(`${H}crystals${N} can be found.`);
      return lines;
    }
    lines.push(...struck(JOURNAL_LIFT), ...struck(JOURNAL_FUNGUS));
    if (stage < STAGE_TREUS_DEAD) {
      lines.push(`${N}Now I can continue my ${H}search${N} for the ${H}crystals${N}.`);
      return lines;
    }
    lines.push(...struck(JOURNAL_KEY));
    if (stage < STAGE_DOOR_UNLOCKED) {
      lines.push(`${N}I should now find where to use this ${H}key${N}.`);
      return lines;
    }
    lines.push("<str>I should now find where to use this key.</str>");
    if (stage < STAGE_COMPLETE) {
      lines.push(`${N}I should cut a shard from the ${H}crystals${N} with a ${H}chisel${N}.`);
      return lines;
    }
    lines.push("", "<col=ff0000>QUEST COMPLETE!</col>");
    return lines;
  }

  function grantReward(player) {
    player.getSkillManager().addExperiences(Skill.STRENGTH, 22000);
  }

  /** Capture 1768 crosses 2725,4453 after the lift; cache 241 clips that one tile. */
  function installFloodedChannelFix({ regionId } = {}) {
    if (regionId !== FLOODED_CHANNEL_REGION) return;
    RegionManager.removeClipping(
      FLOODED_CHANNEL_TILE.x,
      FLOODED_CHANNEL_TILE.y,
      0,
      RegionManager.BLOCKED_TILE,
      null
    );
  }

  api.persistAttribute(BITS_ATTRIBUTE);
  api.persistAttribute(LEVERS_ATTRIBUTE, 0);
  api.persistAttribute(SCHEMA_ATTRIBUTE, 0);

  quest = registerQuest(api, {
    combatNpcIds: () => [TREUS_DAYTH_NPC_ID],
    key: "haunted_mine",
    name: "Haunted Mine",
    varpId: VARP_HAUNTED_MINE,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    completionJingleId: 152,
    completionJingleLengthMs: 6325,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    questPoints: 2,
    xpRewards: [{ skillId: Skill.STRENGTH.getIndex(), amount: 22000, label: "Strength" }],
    scrollItemId: SALVE_AMULET_ITEM_ID,
    otherRewards: ["Access to Tarn's Lair"],
    buildJournal,
    onReward: grantReward,
  });

  api.registerArea(new GhostCorridor());
  require("../hauntedmine/Carts.HauntedMine").createMineCarts(api);
  api.onRegionLoaded(installFloodedChannelFix);
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  talks.listen("npc-dialogue:hook", handleStartHook);
  talks.listen("npc-dialogue:choice", handleZealotChoice);
  talks.listen("npc-dialogue:action", handleDialogueAction);
  talks.listen("npc-dialogue:line", handleLine);
  talks.holdAll();
  holdSceneClicks(api, isHeld);
  api.onCustomEvent("interface:opened", interruptRun);
  api.onCustomEvent("interface:closed", panelClosed);
  api.onCustomEvent("door:toggle", handleDoorToggle);
  api.onCustomEvent("ladders:climb", claimHauntedLadder);
  api.onObjectInteraction(handleObjectInteraction);
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onInterfaceActionButton(POINTS_SETTINGS_START_BUTTON, startPointsPuzzle);
  api.onItemAction("Glowing fungus", { Drop: dropFungus });
  api.onNpcInteraction("Zealot", { "Talk-to": talkTo, Pickpocket: pickpocketZealot });
  api.onNpcInteraction("Innocent-looking key", { Take: takeInnocentKey });
  api.onNpcBeforeDeath(treusFalls);
  api.onNpcDeathAnimation(treusFell);
  api.onCustomEvent("inventory:acquired", regainFungus);
  api.onCustomEvent("bank:withdrawn-items", regainFungus);
  api.onCustomEvent("persistence:save", regainFungus);
  api.onCustomEvent("teleport:landed", crumbleOutside);
  api.onCustomEvent("loc-teleports:arrived", crumbleAtTunnel);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
  settleAtShutdown(api, dampTinderbox);
  api.onCustomEvent("player:death-held", handleDying);
};
