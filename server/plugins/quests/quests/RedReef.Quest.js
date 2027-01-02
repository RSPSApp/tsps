/**
 * The Red Reef (members).
 *
 * The words come from the "The Red Reef" transcript page (npc-dialogues.json); this plugin
 * supplies the variant for every quest NPC, the stage each line sets, the boxes, fades and
 * item hand-overs around them, the Last Light/Zenith/seabed scenes and the reward. Stage
 * changes, messages and timings follow RSProx 238/4152 (one full run of the quest).
 *
 * Stages (varbit 18335 "trr", varp 4962 bits 0-5), each with the moment the recording sets it:
 *   0  not started
 *   2  "Yes." to Elder Raley
 *   4  "Sounds like a plan. I'll get to it." (ask around town)
 *   6  a townsperson said Floopa went to the Sacred Grove (not recorded: the run went
 *      straight to Elder Katt, who sets 6 and 8 on one tick)
 *   8  Elder Katt: "...you may head on in."
 *   10 Floopa: "Good luck, [player name], and... thank you." (sail to Red Rock)
 *   12 docked at Red Rock (floopa_conch_vis becomes 2 with it)
 *   14 "I'll do just that. Thank you." to the receptionist (inspect the display cases)
 *   16 the fourth display case
 *   18 Paxton: "Yes. Do well here and I might have more work for you..."
 *   20 both pirate boats sunk
 *   22 disembarked at Last Light (six pirates)
 *   24 the sixth pirate dead (climb to Black Eye Bethel)
 *   26 Black Eye Bethel dead (trr_parrot becomes 1; freeing the parrot makes it 2)
 *   28 Paxton: "I'll let him be the one to tell you that..." (the Zenith)
 *   30 Spencer: "Excellent! I have some diving gear here..." (stays 30 through the dive)
 *   32 "Spencer fixes the coral dredger before moving on to the next one."
 *   34 the giant lobster dead
 *   36 the northern dredger repaired
 *   38 back on the Zenith
 *   40 "Thank you. I'd best be on my way." (return to the Great Conch)
 *   42 complete
 *
 * Sibling varbits on the same varp (lookup-gameval): trr_start_ready 18336, floopa_conch_vis
 * 18337, trr_display_case_1-4 18338-18341, trr_parrot 18342. The cache's multinpcs follow trr:
 * grove Floopa 15011 shows at 6-10, Paxton 15014 at 0-28, deck Spencer 15016 at 28-40, the
 * diving Spencers 15018 at 30 and 15019 at 32-36, and loc 58497 has its "Repair" at 32-34.
 *
 * Source: OSRS Wiki (https://oldschool.runescape.wiki/w/The_Red_Reef,
 * /w/Transcript:The_Red_Reef and /w/Transcript:The_Red_Reef/Journal).
 * Rewards per the wiki: 2 Quest points, 15,000 Sailing XP, 5,000 Smithing XP, the
 * Bosun's workbench schematic (33423) and access to the Sacred Grove.
 *
 * Not as live:
 * - Last Light and the Zenith's surroundings are instances on live; here the pirates, Bethel
 *   and the ships are private to their player on the real map.
 * - The repo has no NPC-boat hull/cannon model, so the two pirate boats use generic ship combat.
 * - Black Eye Bethel's attack rolls are the Wiki's description, not a decoded script.
 * - The underwater tint fades (interface 940, script 7057) around Spencer's two repairs are
 *   not sent; the boxes are held for the recorded ticks without them.
 * The grove's eight camphor trees stay uncut until the quest is finished (Wiki: The Sacred Grove).
 * A chop before then plays Elder Katt's captured line, "Excuse me! You don't have permission to
 * touch those trees!" The trees outside the grove are not those eight tiles.
 */
const { died } = require("../../world/Landing");

const STRAY_BOAT_TICKS = 5;

module.exports = function registerRedReefQuest(api) {
  const { Equipment, ItemIdentifiers, Location, NpcIdentifiers, ObjectIdentifiers, Skill } = api.core;
  const { registerQuest, questClosed, refreshQuestList, startTranscript, questStartMessage } = require("../QuestRuntime");
  const StaticShips = require("../../skills/sailing/StaticShips.Sailing");
  const { crossingFor } = require("../../objects/WallDoor.Doors");
  const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
  const { createQuestScenes } = require("../QuestScenes");
  const { journalLines } = require("../redreef/Journal.RedReef");
  const Scenes = createQuestScenes(api);

  // ==========================================================================
  // Ids
  // ==========================================================================

  const ELDER_RALEY_NPC_ID = NpcIdentifiers.ELDER_RALEY; // 15002
  const ELDER_KATT_NPC_ID = NpcIdentifiers.ELDER_KATT; // 14846
  const GUPPA_NPC_ID = NpcIdentifiers.GUPPA; // 15064
  // The multinpc parents are nameless in NpcIdentifiers; a click reports the child the player sees.
  const FLOOPA_GROVE_PARENT_NPC_ID = 15011; // trr_floopa: 15012 at trr 6-10 (world spawn)
  const FLOOPA_GROVE_NPC_IDS = new Set([FLOOPA_GROVE_PARENT_NPC_ID, NpcIdentifiers.FLOOPA_4]); // 15012
  // Raley's house: 14989 shows 14993/14994 by floopa_conch_vis (world spawn, Troubled Tortugans).
  const FLOOPA_HOUSE_NPC_IDS = new Set([14989, NpcIdentifiers.FLOOPA_2, NpcIdentifiers.FLOOPA_3]);
  const RECEPTIONIST_NPC_ID = NpcIdentifiers.RECEPTIONIST; // 15013
  const THEODORE_PAXTON_NPC_ID = NpcIdentifiers.THEODORE_PAXTON; // 15015
  const PAXTON_NPC_IDS = new Set([15014, THEODORE_PAXTON_NPC_ID]);
  const SPENCER_DECK_PARENT_NPC_ID = 15016; // 15017 at trr 28-40 (recorded on the Zenith's deck)
  const SPENCER_BRENTWOOD_NPC_ID = NpcIdentifiers.SPENCER_BRENTWOOD; // 15017
  const SPENCER_DECK_NPC_IDS = new Set([SPENCER_DECK_PARENT_NPC_ID, SPENCER_BRENTWOOD_NPC_ID]);
  const SPENCER_DIVING_A_NPC_ID = 15018; // by the first dredger: 15020 at trr 30 only
  const SPENCER_DIVING_B_NPC_ID = 15019; // at the eastern dredger: 15020 at trr 32-36
  const SPENCER_DIVING_NPC_IDS = new Set([SPENCER_DIVING_A_NPC_ID, SPENCER_DIVING_B_NPC_ID, NpcIdentifiers.SPENCER_BRENTWOOD_2]); // 15020
  const BLACK_EYE_BETHEL_NPC_ID = NpcIdentifiers.BLACK_EYE_BETHEL; // 15025
  const GIANT_LOBSTER_NPC_ID = NpcIdentifiers.GIANT_LOBSTER_4; // 15034
  const PARROT_NPC_IDS = new Set([15045, 15047]); // trr_parrot's parent and its "Free" child
  // The captured static ships (data/static-ships.json): the Zenith and two pirate boats.
  const ZENITH_SHIP_ID = "the_zenith";
  const PIRATE_SHIP_IDS = ["red_reef_pirate_1", "red_reef_pirate_2"];
  const PIRATE_SHIPS_VARBIT = 13219;
  const PIRATE_SHIPS_ATTRIBUTE = "the-red-reef:pirate-ships";
  const PIRATE_SUNK_ATTRIBUTE = "the-red-reef:pirate-sunks";
  const SPENCER_DECK_X = 8;
  const SPENCER_DECK_Y = 13;
  const NAVAL_STARTED_ATTRIBUTE = "the-red-reef:naval-started";
  const VERSION_ATTRIBUTE = "the-red-reef:version";
  const VERSION = 3;
  const OLD_STAGE_MAP = new Map([[16, 18], [20, 22], [22, 24], [24, 26], [26, 28], [28, 30], [30, 32]]);
  // The Wiki: she draws a rune scimitar below 70% of her health and a dragon one below 40%.
  const BETHEL_RUNE_RATIO = 0.7;
  const BETHEL_DRAGON_RATIO = 0.4;
  const BETHEL_CHARGE_ANIM = 13131;
  const BETHEL_RAMPAGE_ANIM = 1056;
  const BETHEL_DRAGON_SPECIAL_ANIM = 1872;
  const BETHEL_DRAGON_SPECIAL_GFX = 347;
  const BETHEL_RUNE_GLOW = 3495;
  const BETHEL_DRAGON_GLOW = 246;
  const BETHEL_SWEEP_LINES = ["Dodge this!", "It's slashin' time!", "You're done!"];
  const BETHEL_SPECIAL_LINES = [
    "No god can save you from me!",
    "Fight me properly, coward!",
    "Even praying won't help you now!",
  ];
  const BETHEL_ZONE = { minX: 2855, maxX: 2870, minY: 2318, maxY: 2332, level: 2 };

  /** The tortugans that tell you Floopa went to the Sacred Grove (page variants). */
  const FLOOPA_SEARCH_VARIANTS = new Map([
    [NpcIdentifiers.ELDER_COCO, "the-search-for-floopa-talking-to-elder-coco"], // 14828
    [NpcIdentifiers.ELDER_COCO_2, "the-search-for-floopa-talking-to-elder-coco"], // 14829
    [NpcIdentifiers.ELDER_STROM, "the-search-for-floopa-talking-to-elder-strom"], // 14831
    [NpcIdentifiers.ELDER_STROM_2, "the-search-for-floopa-talking-to-elder-strom"], // 14832
    [NpcIdentifiers.ELDER_KRILL, "the-search-for-floopa-talking-to-elder-krill"], // 14834
    [NpcIdentifiers.ELDER_KRILL_2, "the-search-for-floopa-talking-to-elder-krill"], // 14835
    [NpcIdentifiers.ELDER_BLUNN, "the-search-for-floopa-talking-to-elder-blunn"], // 14837
    [NpcIdentifiers.ELDER_BLUNN_2, "the-search-for-floopa-talking-to-elder-blunn"], // 14838
    [NpcIdentifiers.MAG, "the-search-for-floopa-talking-to-mag"], // 14840
    [NpcIdentifiers.MAG_2, "the-search-for-floopa-talking-to-mag"], // 14841
    [NpcIdentifiers.ELDER_TORGAN, "the-search-for-floopa-talking-to-elder-torgan"], // 14845
    [NpcIdentifiers.LEFF, "the-search-for-floopa-talking-to-leff"], // 14848
    [NpcIdentifiers.DALNA, "the-search-for-floopa-talking-to-dalna"], // 14849
    [NpcIdentifiers.FINN_2, "the-search-for-floopa-talking-to-finn"], // 14850
    [NpcIdentifiers.AMMA, "the-search-for-floopa-talking-to-amma"], // 14851
    [GUPPA_NPC_ID, "the-search-for-floopa-talking-to-guppa"],
  ]);

  const DEEP_SEA_HELMET_ITEM_ID = ItemIdentifiers.DEEP_SEA_HELMET_4; // 31401
  const DEEP_SEA_APPARATUS_ITEM_ID = ItemIdentifiers.DEEP_SEA_APPARATUS_4; // 31403
  const MEDALLION_OF_THE_DEEP_ITEM_ID = ItemIdentifiers.MEDALLION_OF_THE_DEEP; // 32386
  const BOSUNS_WORKBENCH_SCHEMATIC_ITEM_ID = ItemIdentifiers.BOSUNS_WORKBENCH_SCHEMATIC; // 33423
  const RED_CORAL_SCROLL_ITEM_ID = 31405; // TRR_RED_CORAL, the completed-quest scroll icon (capture 4152)
  const DRAGON_SCIMITAR_ITEM_ID = ItemIdentifiers.DRAGON_SCIMITAR; // 4587

  /** Deep-sea gear and the medallion all satisfy the wiki's diving conditions. */
  const DIVING_ITEM_IDS = new Set([
    DEEP_SEA_HELMET_ITEM_ID,
    DEEP_SEA_APPARATUS_ITEM_ID,
    MEDALLION_OF_THE_DEEP_ITEM_ID,
  ]);

  /** Display case interiors: object, varbit, interface 400 script 8565 payload (capture 4152). */
  const DISPLAY_CASES = [
    {
      objectId: ObjectIdentifiers.DISPLAY, // 58491
      varbit: 18338,
      title: "The Brentwood Trading Company",
      model: 58824,
      height: 150,
      prose: "In the year 144 of the Fifth Age, the young Spencer Brentwood set out to redefine the relationship between humans and the sea. With nothing to his name apart from an unparalleled drive for success, along with a small loan of one million gold from his father, he founded the Brentwood Trading Company, the first step in a journey to greatness.",
    },
    {
      objectId: ObjectIdentifiers.DISPLAY_2, // 58492
      varbit: 18339,
      title: "Brentwood Diving Bell",
      model: 58825,
      height: 140,
      prose: "As an innovator, Spencer Brentwood has been personally responsible for the development of many new seafaring technologies, with the Brentwood Diving Bell being his defining achievement. This creation unlocked the exploration of the depths in a way never before seen, bringing new benefits to all of humanity.",
    },
    {
      objectId: ObjectIdentifiers.DISPLAY_3, // 58493
      varbit: 18340,
      title: "Red Coral",
      model: 58826,
      height: 150,
      prose: "In the year 152 of the Fifth Age, Spencer Brentwood was personally responsible for a discovery that changed everything. While engaging in a philanthropic research dive, Brentwood discovered red coral. Testing quickly showed that when refined correctly, burning this coral granted powerful divinational abilities. Red coral quickly became the most important substance traded by the Brentwood Trading Company, leading to a new name for the organisation: The Red Reef Trading Company.",
    },
    {
      objectId: ObjectIdentifiers.DISPLAY_4, // 58494
      varbit: 18341,
      title: "The Red Reef",
      model: 58827,
      height: 130,
      prose: "Under the guidance of Spencer Brentwood, the Red Reef Trading Company has grown to become one of the largest seafaring organisations around. Brentwood's approach sees profits come second to innovation and discovery, with the company's work in the Red Reef being the finest example of this. There, red coral is sustainably gathered and refined before being distributed across the world, with its divinational properties benefiting humanity in new ways each and every day.",
    },
  ];
  const DISPLAY_CASE_VARBITS = new Map(DISPLAY_CASES.map((entry) => [entry.objectId, entry.varbit]));
  const CORAL_DREDGER_REPAIR_OBJECT_ID = ObjectIdentifiers.CORAL_DREDGER_2; // 58500
  const CORAL_DREDGER_BASE_OBJECT_ID = 58497; // raw placed parent; transforms to 58500 at 32-34
  // Last Light's lighthouse doorway, as captured (transcripts/RedReefDiscord capture 4152,
  // ticks 1345-1347 and the reverse at 1474-1478): the normal Open click swaps the closed
  // leaf 60018 for the inactive doorway 60019 and the invisible wall 38848 in the SAME tile
  // (both shape 0 / face 0), walks the player one tile through the clipped edge, and puts
  // 60018 back two ticks later. The crossing is scripted per player, not a global open door.
  const LAST_LIGHT_DOORWAY_OBJECT_ID = 60018; // last_light_doorway, Open
  const LAST_LIGHT_DOORWAY_OPEN_OBJECT_ID = 60019; // last_light_doorway_inactive
  const LAST_LIGHT_INVISWALL_OBJECT_ID = 38848; // inviswall shown in the open doorway
  const LAST_LIGHT_DOOR_TILE = { x: 2858, y: 2323, z: 0 };
  const LAST_LIGHT_DOOR_OPEN_TICKS = 2; // capture 1345 open -> 1347 closed; same on exit
  /** player -> { key, destination } while their scripted threshold crossing is in flight. */
  const lastLightDoorCrossings = new WeakMap();
  const DISPLAY_CASE_ATTRIBUTE = "the-red-reef:display-cases";
  const DISPLAY_CASE_IDS = [...DISPLAY_CASE_VARBITS.keys()];

  // ==========================================================================
  // Stages, page and step ids
  // ==========================================================================

  const VARBIT_THE_RED_REEF = 18335; // "trr"
  const VARP_THE_RED_REEF = 4962;

  const VARBIT_START_READY = 18336; // trr_start_ready: 1 in the recording from login on
  const VARBIT_FLOOPA_HOUSE = 18337; // floopa_conch_vis: 2 from the Red Rock docking on
  const VARBIT_PARROT = 18342; // trr_parrot: 1 once Bethel is dead, 2 once the parrot is freed
  const FLOOPA_HOUSE_SHOWN = 2;
  const PARROT_CAGED = 1;
  const PARROT_FREED = 2;

  const STAGE_STARTED = 2;
  const STAGE_ASK_AROUND = 4;
  const STAGE_GROVE_KNOWN = 6;
  const STAGE_GROVE_ACCESS = 8;
  const STAGE_SAIL_TO_RED_ROCK = 10;
  const STAGE_RED_ROCK = 12;
  const RED_ROCK_DOCK = "red_rock";
  const STAGE_MEETING_ARRANGED = 14;
  const STAGE_DISPLAYS = 16;
  const STAGE_PAXTON_TASKED = 18;
  const STAGE_SHIPS_SUNK = 20;
  const STAGE_KILL_PIRATES = 22;
  const STAGE_PIRATES_DEAD = 24;
  const STAGE_BETHEL_DEAD = 26;
  const STAGE_ZENITH_KNOWN = 28;
  const STAGE_DIVE_OFFERED = 30;
  const STAGE_FIXING_DREDGER = 32;
  const STAGE_DREDGER_AGAIN = 34;
  const STAGE_REPORT_EAST = 36;
  const STAGE_SURFACE_PLAN = 38;
  const STAGE_RETURN_FLOOPA = 40;
  const STAGE_COMPLETE = 42;

  const SAILING_REQUIREMENT = 52;
  const SMITHING_REQUIREMENT = 48;
  const SAILING_XP = 15000;
  const SMITHING_XP = 5000;

  const PAGE = "The Red Reef";
  const GROVE_CHOP_VARIANT = "the-search-for-floopa-attempting-to-chop-down-a-camphor-tree-in-the-grove";
  /** Wiki object table for Camphor tree, Sacred Grove only. */
  const GROVE_CAMPHOR = new Set([
    "3189,2481", "3205,2484", "3201,2488", "3200,2474",
    "3196,2480", "3194,2484", "3193,2473", "3191,2488",
  ]);
  const START_HOOK = "quest:the-red-reef:start";

  // Condition step ids (research pack).
  const NO_DIVING_GEAR_CONDITION_IDS = new Set(["x3HLXd", "BOlODW", "VE5dY_"]);
  const HAS_DIVING_GEAR_CONDITION_IDS = new Set(["tBtk3j", "_LVHD3"]);
  const GEAR_IN_INVENTORY_CONDITION_ID = "UAR3gf";
  const WEARING_GEAR_CONDITION_ID = "x_TGNS";
  const NO_GEAR_NO_SPACE_CONDITION_IDS = new Set(["wBzwEY", "SPJpPe"]);
  const FINALE_NO_SPACE_CONDITION_ID = "HJgzIM";
  const NO_DRAGON_SCIMITAR_CONDITION_ID = "OkLA-m";
  const HAS_DRAGON_SCIMITAR_CONDITION_ID = "cfTVSP";

  // Action/message step ids (research pack).
  const GIVE_DIVING_GEAR_ACTION_IDS = new Set(["Wq1UDW", "pHjCEB"]);
  const REPAIR_DREDGER_MESSAGE_ID = "A1Ua7w";
  const SURFACE_RETURN_MESSAGE_ID = "NpiI3y";
  const SHIPS_SUNK_MESSAGE_ID = "58k-ri";
  const APPROACH_MESSAGE_ID = "o-1DMZ";
  const RED_CORAL_MESSAGE_ID = "Q5AAWJ";
  const FIRST_REPAIR_MESSAGE_ID = "XpLPqf";
  const PARROT_MESSAGE_ID = "iXOMAU";
  const NO_REBOARD_MESSAGE_ID = "3_x0ji";
  const COMPLETE_ACTION_ID = "vNjARR";

  const APPROACHING_LAST_LIGHT_VARIANT = "the-pirates-of-last-light-when-approaching-the-island";
  const SHIPS_SUNK_VARIANT = "the-pirates-of-last-light-after-sinking-the-pirate-ships";
  const LIGHTHOUSE_TOP_VARIANT = "the-pirates-of-last-light-when-reaching-the-top-of-the-lighthouse";
  const PARROT_VARIANT = "the-pirates-of-last-light-freeing-the-parrot";
  const DISPLAYS_SEEN_VARIANT = "on-red-rock-after-looking-at-all-four-display-cases";
  const ZENITH_FIRST_VARIANT = "aboard-the-zenith-talking-to-spencer-brentwood";
  const UNDERWATER_VARIANT = "underwater-talking-to-spencer";
  const REPAIR_DREDGER_VARIANT = "underwater-repairing-the-dredger";
  const SURFACE_VARIANT = "back-on-the-surface-talking-to-spencer";
  const REDIVE_VARIANT = "aboard-the-zenith-talking-to-spencer-again-after-going-underwater";
  const SPENCER_AGAIN_VARIANT = "aboard-the-zenith-talking-to-spencer-again";
  const REDIVE_LINE = "Shall we return to the seabed?";
  const NO_REBOARD_VARIANT = "back-on-the-surface-attempting-to-board-the-zenith-again";
  const SURFACE_PLAN_LAST_LINE = "Thank you. I'd best be on my way.";
  const FINALE_GIFT_LINE = "Now, before you go I had something to give you that you might find useful.";
  const DIVE_CONFIRM_LINE = "Let's go.";
  const ZENITH_DISEMBARK_OPTION = "Actually, I'd like to disembark.";
  const PLAYER_DIVING_VARBIT = 19526;
  const DISPLAY_INTERFACE_ID = 400;

  // Recorded timings (ticks) and sounds.
  const BOARD_FADE_CYCLES = 15; // 1751 out, 1752 "You board the Zenith.", 1753 in, 1754 Spencer
  const DIVE_TICKS = 4; // 1827 fade out, 1831 on the seabed, 1833 Spencer's first line
  const DIVE_TALK_TICKS = 6;
  const REPAIR_HOLD_TICKS = 4; // 1887 box, 1888 sound, 1890 trr 32, 1891 its continue
  const SURFACE_HOLD_TICKS = 5; // 2033 box, 2034 sound, 2037 trr 38 and the deck, 2038 its continue
  const PARROT_HOLD_TICKS = 4; // 1479 box and fade out, 1482 trr_parrot 2, 1483 fade in and continue
  const REPAIR_ANIM = 832; // the player's, as the northern dredger is put right
  const REPAIR_SOUND = 8989;
  const LOBSTER_SOUND = 4601;
  const PARROT_SOUND = 4739;
  const PARROT_SOUND_DELAYS = [50, 65, 100];
  const PIRATES_TOTAL = 6;

  // ==========================================================================
  // Zones and spawn points
  // ==========================================================================

  const RED_ROCK_ZONE = { minX: 2780, maxX: 2815, minY: 2497, maxY: 2535, levels: [0] };
  const LAST_LIGHT_ZONE = { minX: 2845, maxX: 2872, minY: 2316, maxY: 2336, levels: [0, 1, 2] };
  // The boat sailing south from Red Rock got the "pirate boats circling" box as it passed about
  // 2820,2382 (tick 695); the box's other sides are ours.
  const LAST_LIGHT_APPROACH = { minX: 2790, maxX: 2910, minY: 2280, maxY: 2383 };

  const SPENCER_SURFACE_TILE = { x: 2878, y: 2505, z: 0 };
  // Capture 4152: the dive puts the player on 2837,8922 beside Spencer (15018) on 2836,8922, who
  // talks at once and is gone the tick trr becomes 32; the other Spencer (15019) waits at the
  // eastern dredger from then on.
  const SPENCER_DIVING_A_TILE = { x: 2836, y: 8922, z: 1 };
  const SPENCER_DIVING_B_TILE = { x: 2857, y: 8915, z: 1 };
  const SEABED_DIVE_TILE = { x: 2837, y: 8922, z: 1 };
  const BETHEL_TILE = { x: 2865, y: 2324, z: 2 }; // captured add 15025, open tile
  const LOBSTER_TILE = { x: 2847, y: 8938, z: 1 }; // captured add 15034, reachable
  // The quest seabed around the dive tile: player_diving on login, and no running.
  const RED_REEF_SEABED_ZONE = { minX: 2820, maxX: 2900, minY: 8880, maxY: 8980, levels: [1] };
  const SEABED_WALK_SOURCE = "the-red-reef:seabed";
  const RUN_VARP = 173; // option_run
  const SEABED_NO_RUN_MESSAGE = "The water prevents you from moving too fast.";
  // The six pirates as the recording adds them (its instance tiles less 9056,4896).
  const PIRATES = [
    { id: NpcIdentifiers.PIRATE_53, x: 2849, y: 2323 }, // 15021
    { id: NpcIdentifiers.PIRATE_54, x: 2855, y: 2322 }, // 15022
    { id: NpcIdentifiers.PIRATE_56, x: 2854, y: 2326 }, // 15024
    { id: NpcIdentifiers.PIRATE_53, x: 2860, y: 2325 },
    { id: NpcIdentifiers.PIRATE_55, x: 2858, y: 2330 }, // 15023
    { id: NpcIdentifiers.PIRATE_54, x: 2865, y: 2322 },
  ];
  const PARROT_FREED_ATTRIBUTE = "the-red-reef:parrot-freed";

  let quest;
  /** Per-player quest NPCs (owner-only spawns, resynced on stage changes/login). */
  const questSpawns = new Map();
  /**
   * The finale's reward is an action step after the wiki's `end` marker: the
   * runtime closes on `end` before reaching it, so completion is armed by Raley's
   * gift line (only with a free slot) and fired on that end step.
   */
  const finaleRewardPending = new WeakSet();
  /** Players whose open display case is the one that finished the set. */
  const displaysJustSeen = new WeakSet();

  // ==========================================================================
  // Helpers
  // ==========================================================================

  const held = (player, itemId) => player.getInventory().getAmount(itemId) > 0;
  const freeSlots = (player) => player.getInventory().getFreeSlots();

  function inRedReefSeabed(player) {
    const location = player.getLocation?.();
    return !!location
      && RED_REEF_SEABED_ZONE.levels.includes(location.getZ())
      && location.getX() >= RED_REEF_SEABED_ZONE.minX
      && location.getX() <= RED_REEF_SEABED_ZONE.maxX
      && location.getY() >= RED_REEF_SEABED_ZONE.minY
      && location.getY() <= RED_REEF_SEABED_ZONE.maxY;
  }

  function sendDiving(player, value) {
    player.getPacketSender().sendVarbit(PLAYER_DIVING_VARBIT, value);
  }

  /**
   * The run orb on the seabed: refused with a line and the orb stays off. rsprox 241/900144 (the
   * reviewer's reading): orb click and the line in the same tick at 4815, 4820 and 4822, at 2846,8941,1.
   */
  function refuseRunOnSeabed(event) {
    if (event.varpId !== RUN_VARP || event.handled || event.value === 0 || !inRedReefSeabed(event.player)) return;
    event.handled = true;
    event.player.sendMessage(SEABED_NO_RUN_MESSAGE);
    event.player.getPacketSender().sendRunStatus();
  }

  function stopRunning(player) {
    if (!player.isRunningReturn()) return;
    player.setRunning(false);
    player.getPacketSender().sendRunStatus();
  }

  /** Every step on the seabed is a walk, whatever a Ctrl-click asks for or the player logged in with. */
  function handleSeabedEnter({ player }) {
    player.setWalkOnly(SEABED_WALK_SOURCE, true);
    stopRunning(player);
  }

  function handleSeabedExit({ player }) {
    player.setWalkOnly(SEABED_WALK_SOURCE, false);
  }

  /** Restore the client's diving bit from this player's actual quest location and stage. */
  function syncDivingState(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_DIVE_OFFERED && stage < STAGE_SURFACE_PLAN) {
      sendDiving(player, inRedReefSeabed(player) ? 1 : 0);
    } else if (stage === STAGE_SURFACE_PLAN || stage === STAGE_RETURN_FLOOPA) {
      sendDiving(player, 0);
    }
  }

  /** A line on the chatbox's spam channel, as the recording sends the boarding and docking lines. */
  function spam(player, message) {
    player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, message);
  }

  const parrotValue = (player, stage) =>
    stage < STAGE_BETHEL_DEAD ? 0 : player.getAttribute(PARROT_FREED_ATTRIBUTE) ? PARROT_FREED : PARROT_CAGED;

  /** The quest's other varbits, which show Floopa at Raley's house and the parrot in its cage. */
  function syncVarbits(player) {
    const stage = quest.getStage(player);
    const sender = player.getPacketSender();
    if (stage > 0 || meetsRequirements(player)) sender.sendVarbit(VARBIT_START_READY, 1);
    if (stage >= STAGE_RED_ROCK) sender.sendVarbit(VARBIT_FLOOPA_HOUSE, FLOOPA_HOUSE_SHOWN);
    sender.sendVarbit(VARBIT_PARROT, parrotValue(player, stage));
  }

  /** Troubled Tortugans owns floopa_conch_vis until this quest brings Floopa home. */
  function answerFloopaHouse(request) {
    if (request?.player && quest.getStage(request.player) >= STAGE_RED_ROCK) request.value = FLOOPA_HOUSE_SHOWN;
  }

  /** Spencer's own helmet and apparatus go back to him at the surface (worn slots emptied at tick 2037). */
  function takeDivingEquipment(player) {
    for (const itemId of [DEEP_SEA_HELMET_ITEM_ID, DEEP_SEA_APPARATUS_ITEM_ID]) {
      player.getEquipment().deleteNumber(itemId, 1);
      if (held(player, itemId)) player.getInventory().deleteNumber(itemId, 1);
    }
  }

  function wearing(player, itemIds) {
    for (const item of player.getEquipment().getItems()) {
      if (item && itemIds.has(item.getId())) return true;
    }
    return false;
  }

  const wearingDivingGear = (player) => wearing(player, DIVING_ITEM_IDS);
  const carryingDivingGear = (player) =>
    [...DIVING_ITEM_IDS].some((itemId) => held(player, itemId));
  const hasDivingGear = (player) => wearingDivingGear(player) || carryingDivingGear(player);

  function wearingDragonScimitar(player) {
    return player.getEquipment().get(Equipment.WEAPON_SLOT)?.getId?.() === DRAGON_SCIMITAR_ITEM_ID;
  }

  function meetsRequirements(player) {
    if (questClosed(api, player, "the_red_reef")) return false;
    const skills = player.getSkillManager();
    if (skills.getMaxLevel(Skill.SAILING) < SAILING_REQUIREMENT) return false;
    if (skills.getMaxLevel(Skill.SMITHING) < SMITHING_REQUIREMENT) return false;
    const request = { player, key: "troubled_tortugans", complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function grantDivingEquipment(player) {
    if (freeSlots(player) < 2) return;
    player.getInventory().adds(DEEP_SEA_HELMET_ITEM_ID, 1);
    player.getInventory().adds(DEEP_SEA_APPARATUS_ITEM_ID, 1);
  }

  function displayCaseMask(player) {
    return Number(player.getAttribute(DISPLAY_CASE_ATTRIBUTE)) || 0;
  }

  function displayCasesDone(player) {
    return displayCaseMask(player) === (1 << DISPLAY_CASE_IDS.length) - 1;
  }

  function markDisplayCase(player, index) {
    const mask = displayCaseMask(player) | (1 << index);
    player.setAttribute(DISPLAY_CASE_ATTRIBUTE, mask);
    player.getPacketSender().sendVarbit(DISPLAY_CASE_VARBITS.get(DISPLAY_CASE_IDS[index]), 1);
  }

  function sendDisplayCaseVarps(player) {
    const sender = player.getPacketSender();
    const complete = quest.getStage(player) >= STAGE_DISPLAYS;
    DISPLAY_CASE_IDS.forEach((id, index) => {
      if (complete || (displayCaseMask(player) & (1 << index)) !== 0) {
        sender.sendVarbit(DISPLAY_CASE_VARBITS.get(id), 1);
      }
    });
  }

  // ==========================================================================
  // Spawns
  // ==========================================================================

  function matchesSpawn(npc, spec) {
    const location = npc?.getLocation?.();
    return (
      npc?.getId?.() === spec.id &&
      location?.getX?.() === spec.x &&
      location?.getY?.() === spec.y &&
      location?.getZ?.() === spec.z
    );
  }

  function syncSpawn(player, state, key, spec) {
    const current = state[key];
    if (!spec) {
      if (current) api.removeNpc(current);
      state[key] = null;
      return;
    }
    if (current && matchesSpawn(current, spec)) return;
    if (current) api.removeNpc(current);
    state[key] = api.spawnNpc({ ...spec, wanderRadius: 0, owner: player, ownerOnly: true }) ?? null;
  }

  const playerShips = new WeakMap();

  function ownedShips(player) {
    let ships = playerShips.get(player);
    if (!ships) {
      ships = new Map();
      playerShips.set(player, ships);
    }
    return ships;
  }

  function aboardShip(player, ship) {
    return !!ship && player.getArea?.()?.boat === ship.boat;
  }

  function spawnOwnedShip(player, id) {
    const ships = ownedShips(player);
    const current = ships.get(id);
    if (current && StaticShips.get(current.boat.entityIndex)) return current;
    const ship = StaticShips.spawn(id, { owner: player, ownerOnly: true });
    if (ship) ships.set(id, ship);
    return ship;
  }

  function disposeOwnedShip(player, id) {
    const ships = ownedShips(player);
    const ship = ships.get(id);
    if (!ship) return;
    if (aboardShip(player, ship)) return;
    StaticShips.dispose(ship);
    ships.delete(id);
  }

  function disposeAllOwnedShips(player) {
    for (const id of [ZENITH_SHIP_ID, ...PIRATE_SHIP_IDS]) {
      const ship = ownedShips(player).get(id);
      if (ship && !aboardShip(player, ship)) {
        StaticShips.dispose(ship);
        ownedShips(player).delete(id);
      }
    }
  }

  function popcount(value) {
    let count = 0;
    for (let bits = value | 0; bits; bits &= bits - 1) count++;
    return count;
  }

  function sunkMask(player) {
    return Number(player.getAttribute(PIRATE_SUNK_ATTRIBUTE)) || 0;
  }

  function pirateShips(player) {
    return popcount(sunkMask(player));
  }

  function setSunkMask(player, mask) {
    player.setAttribute(PIRATE_SUNK_ATTRIBUTE, mask | 0);
    player.getPacketSender().sendVarbit(PIRATE_SHIPS_VARBIT, popcount(mask));
  }

  function syncPirateShips(player, stage) {
    const mask = sunkMask(player);
    for (let index = 0; index < PIRATE_SHIP_IDS.length; index++) {
      const wanted = stage === STAGE_PAXTON_TASKED && (mask & (1 << index)) === 0;
      if (wanted) spawnOwnedShip(player, PIRATE_SHIP_IDS[index]);
      else disposeOwnedShip(player, PIRATE_SHIP_IDS[index]);
    }
  }

  function syncZenith(player, stage) {
    if (stage >= STAGE_ZENITH_KNOWN && stage < STAGE_COMPLETE) {
      spawnOwnedShip(player, ZENITH_SHIP_ID);
    } else {
      disposeOwnedShip(player, ZENITH_SHIP_ID);
    }
  }

  const aboardZenith = (player) => aboardShip(player, ownedShips(player).get(ZENITH_SHIP_ID));

  /** Spencer's deck multinpc shows him from 28 to 40. */
  function syncDeckSpencer(player, state, stage, zenith) {
    const wanted = !!zenith && stage >= STAGE_ZENITH_KNOWN && stage < STAGE_COMPLETE;
    if (!wanted) {
      if (state.spencerDeck) api.removeNpc(state.spencerDeck);
      state.spencerDeck = null;
      return;
    }
    const location = StaticShips.deckLocation(zenith, SPENCER_DECK_X, SPENCER_DECK_Y);
    const current = state.spencerDeck;
    if (
      current &&
      current.isRegistered?.() &&
      current.getId?.() === SPENCER_DECK_PARENT_NPC_ID &&
      current.getLocation().getX() === location.getX() &&
      current.getLocation().getY() === location.getY()
    ) {
      return;
    }
    if (current) api.removeNpc(current);
    state.spencerDeck = StaticShips.addDeckNpc(
      zenith, SPENCER_DECK_PARENT_NPC_ID, SPENCER_DECK_X, SPENCER_DECK_Y, player
    ) ?? null;
  }

  /** All six stand again for a player who comes back (a login, a death) with the job unfinished. */
  function syncPirates(player, state, stage) {
    const wanted = stage >= STAGE_KILL_PIRATES && stage < STAGE_PIRATES_DEAD;
    if (!wanted) {
      for (const npc of state.pirates) api.removeNpc(npc);
      state.pirates = [];
      state.piratesUp = false;
      return;
    }
    if (state.piratesUp) return;
    state.piratesUp = true;
    state.pirates = PIRATES.map((pirate) =>
      api.spawnNpc({ ...pirate, z: 0, wanderRadius: 0, owner: player, ownerOnly: true })
    ).filter(Boolean);
  }

  /** Keeps each player's quest NPCs in step with their stage (call on change/login). */
  function ensureSpawns(player) {
    if (!player || !quest) return;
    const stage = quest.getStage(player);
    const state = questSpawns.get(player) ?? {
      spencer: null,
      spencerDeck: null,
      pirates: [],
      piratesUp: false,
      bethel: null,
      lobster: null,
    };
    questSpawns.set(player, state);

    syncPirateShips(player, stage);
    syncZenith(player, stage);
    const zenith = ownedShips(player).get(ZENITH_SHIP_ID);

    // Both Floopas and the parrot are world spawns the client shows by varbit; the diving
    // Spencers belong to the player's own dive.
    let spencer = null;
    if (stage === STAGE_DIVE_OFFERED && inRedReefSeabed(player)) {
      spencer = { id: SPENCER_DIVING_A_NPC_ID, ...SPENCER_DIVING_A_TILE };
    } else if (stage >= STAGE_FIXING_DREDGER && stage < STAGE_SURFACE_PLAN) {
      spencer = { id: SPENCER_DIVING_B_NPC_ID, ...SPENCER_DIVING_B_TILE };
    }
    syncSpawn(player, state, "spencer", spencer);
    syncDeckSpencer(player, state, stage, zenith);

    syncPirates(player, state, stage);

    const bethel =
      stage >= STAGE_PIRATES_DEAD && stage < STAGE_BETHEL_DEAD
        ? { id: BLACK_EYE_BETHEL_NPC_ID, ...BETHEL_TILE }
        : null;
    syncSpawn(player, state, "bethel", bethel);
  }

  function spawnLobster(player) {
    const state = questSpawns.get(player);
    if (!state || state.lobster) return;
    state.lobster = api.spawnNpc({
      id: GIANT_LOBSTER_NPC_ID,
      x: LOBSTER_TILE.x,
      y: LOBSTER_TILE.y,
      z: LOBSTER_TILE.z,
      wanderRadius: 0,
      owner: player,
      ownerOnly: true,
    });
    // Recorded with the message: sound 4601 and a hint arrow over the lobster.
    const sender = player.getPacketSender();
    sender.sendSoundEffect(LOBSTER_SOUND, 1, 0, 0);
    if (state.lobster) sender.sendEntityHint(state.lobster);
  }

  function clearSpawns(player) {
    const state = questSpawns.get(player);
    if (state) {
      for (const key of ["spencer", "spencerDeck", "bethel", "lobster"]) {
        if (state[key]) api.removeNpc(state[key]);
      }
      for (const npc of state.pirates) api.removeNpc(npc);
      questSpawns.delete(player);
    }
    disposeAllOwnedShips(player);
  }

  // ==========================================================================
  // Variant selection
  // ==========================================================================

  function raleyVariant(player) {
    const stage = quest.getStage(player);
    if (stage <= 0) {
      return meetsRequirements(player) ? "starting-out-talking-to-elder-raley" : null;
    }
    if (stage < STAGE_SAIL_TO_RED_ROCK) return "the-search-for-floopa-talking-to-elder-raley-again";
    if (stage >= STAGE_RETURN_FLOOPA && stage < STAGE_COMPLETE) {
      return "back-on-the-great-conch-talking-to-floopa-and-elder-raley";
    }
    if (stage < STAGE_COMPLETE) return "the-search-for-floopa-talking-to-elder-raley-after-finding-floopa";
    return null; // post-quest: the Elder Raley page's standard dialogue
  }

  /** The grove's Floopa is only there at 6-10 (her multinpc). */
  function groveFloopaVariant(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_GROVE_KNOWN && stage < STAGE_SAIL_TO_RED_ROCK) return "the-search-for-floopa-talking-to-floopa";
    if (stage === STAGE_SAIL_TO_RED_ROCK) return "the-search-for-floopa-talking-to-floopa-again";
    return null;
  }

  function receptionistVariant(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE_SAIL_TO_RED_ROCK || stage >= STAGE_COMPLETE) return null;
    if (stage < STAGE_MEETING_ARRANGED) return "on-red-rock-talking-to-the-receptionist";
    if (stage < STAGE_DISPLAYS) return "on-red-rock-before-looking-at-all-four-display-cases";
    return DISPLAYS_SEEN_VARIANT;
  }

  function paxtonVariant(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE_DISPLAYS || stage >= STAGE_COMPLETE) {
      // Theodore owns this dismissal at every pre-meeting stage, and the page has no
      // post-quest variant; returning null here would make NpcDialogues fall back to
      // the page's first variant, where Elder Raley speaks instead.
      return "on-red-rock-talking-to-theodore-paxton-before-talking-to-the-receptionist";
    }
    if (stage === STAGE_DISPLAYS) return "on-red-rock-talking-to-theodore-paxton";
    if (stage < STAGE_BETHEL_DEAD) return "on-red-rock-talking-to-theodore-paxton-again";
    if (stage < STAGE_ZENITH_KNOWN) return "back-on-red-rock-talking-to-theodore-paxton";
    // Live's Paxton leaves his office from 30 on (his multinpc); ours stays and repeats himself.
    return "back-on-red-rock-talking-to-theodore-paxton-again";
  }

  function spencerVariant(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_ZENITH_KNOWN && stage < STAGE_DIVE_OFFERED) return ZENITH_FIRST_VARIANT;
    if (stage === STAGE_SURFACE_PLAN) return SURFACE_VARIANT;
    // A player who left the seabed mid-repair is asked "Shall we return to the seabed?".
    if (stage > STAGE_DIVE_OFFERED && stage <= STAGE_REPORT_EAST) return REDIVE_VARIANT;
    // After the surface talk Spencer's aboard variant still offers the way off the ship.
    if (stage >= STAGE_DIVE_OFFERED && stage < STAGE_COMPLETE) return SPENCER_AGAIN_VARIANT;
    return null;
  }

  function divingSpencerVariant(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE_DIVE_OFFERED || stage >= STAGE_SURFACE_PLAN) return null;
    if (stage < STAGE_FIXING_DREDGER) return UNDERWATER_VARIANT;
    if (stage < STAGE_REPORT_EAST) return "underwater-talking-to-spencer-again-before-fixing-the-dredger";
    return "underwater-returning-to-spencer";
  }

  function selectVariant({ npcId, player }) {
    if (npcId === ELDER_RALEY_NPC_ID) return raleyVariant(player);
    if (npcId === ELDER_KATT_NPC_ID) {
      if (quest.isComplete(player)) return { page: "Elder Katt", variant: "standard-dialogue-after-the-red-reef" };
      // The recording reached her at 4, without asking around, and she let the player in.
      const stage = quest.getStage(player);
      return stage >= STAGE_STARTED && stage < STAGE_GROVE_ACCESS ? "the-search-for-floopa-talking-to-elder-katt" : null;
    }
    if (FLOOPA_GROVE_NPC_IDS.has(npcId)) return groveFloopaVariant(player);
    if (FLOOPA_HOUSE_NPC_IDS.has(npcId)) {
      return quest.getStage(player) === STAGE_RETURN_FLOOPA ? "back-on-the-great-conch-talking-to-floopa-and-elder-raley" : null;
    }
    if (npcId === RECEPTIONIST_NPC_ID) return receptionistVariant(player);
    if (PAXTON_NPC_IDS.has(npcId)) return paxtonVariant(player);
    if (SPENCER_DECK_NPC_IDS.has(npcId)) return spencerVariant(player);
    if (SPENCER_DIVING_NPC_IDS.has(npcId)) return divingSpencerVariant(player);
    if (FLOOPA_SEARCH_VARIANTS.has(npcId)) {
      const stage = quest.getStage(player);
      return stage >= STAGE_STARTED && stage < STAGE_GROVE_KNOWN ? FLOOPA_SEARCH_VARIANTS.get(npcId) : null;
    }
    return null;
  }

  // ==========================================================================
  // Prose conditions
  // ==========================================================================

  function answerCondition(event) {
    const { player, stepId, pages } = event;
    if (Array.isArray(pages) && pages.length > 0 && !pages.some((entry) => entry.page === PAGE)) {
      return null;
    }
    if (NO_DIVING_GEAR_CONDITION_IDS.has(stepId)) {
      // BOlODW/VE5dY_ give the equipment: only when there is room for both items.
      if (stepId === "x3HLXd") return !hasDivingGear(player);
      return !hasDivingGear(player) && freeSlots(player) >= 2;
    }
    if (HAS_DIVING_GEAR_CONDITION_IDS.has(stepId)) return hasDivingGear(player);
    if (stepId === GEAR_IN_INVENTORY_CONDITION_ID) {
      return carryingDivingGear(player) && !wearingDivingGear(player);
    }
    if (stepId === WEARING_GEAR_CONDITION_ID) return wearingDivingGear(player);
    if (NO_GEAR_NO_SPACE_CONDITION_IDS.has(stepId)) {
      if (!hasDivingGear(player) && freeSlots(player) < 2) {
        player.sendMessage("You need two free inventory slots to take the diving equipment.");
      }
      return false;
    }
    if (stepId === FINALE_NO_SPACE_CONDITION_ID) return freeSlots(player) < 1;
    if (stepId === NO_DRAGON_SCIMITAR_CONDITION_ID) return !wearingDragonScimitar(player);
    if (stepId === HAS_DRAGON_SCIMITAR_CONDITION_ID) return wearingDragonScimitar(player);
    return null;
  }

  // ==========================================================================
  // Dialogue events
  // ==========================================================================

  function handleStartHook({ player, npcId, hook }) {
    if (npcId !== ELDER_RALEY_NPC_ID || hook !== START_HOOK) return;
    if (quest.getStage(player) !== 0) return;
    if (!meetsRequirements(player)) {
      player.sendMessage(
        "You need level 52 Sailing, level 48 Smithing and completion of Troubled Tortugans to start this quest."
      );
      return;
    }
    quest.setStage(player, STAGE_STARTED);
    player.sendMessage(questStartMessage(player, "The Red Reef"));
  }

  /**
   * "Shall we return to the seabed?" continues ({{tact|above}}) into the whole "Talking to Spencer
   * again" section, whose conditions hand over the gear, ask for it to be put on, or ask if the
   * player is ready. The runtime resolves "above" to the first menu before it ("Will do."), which
   * skips the gear for a player who no longer has it, so the section is played from its start.
   */
  const rediveContinues = new WeakSet();

  function handleMenu(notice) {
    if (!SPENCER_DECK_NPC_IDS.has(notice.npcId) || !rediveContinues.has(notice.player)) return;
    rediveContinues.delete(notice.player);
    const stage = quest.getStage(notice.player);
    if (stage <= STAGE_DIVE_OFFERED || stage > STAGE_REPORT_EAST) return;
    notice.handled = true;
    const player = notice.player;
    Scenes.later(player, 1, () => {
      if (!aboardZenith(player)) return;
      startTranscript(api, player, notice.npcId, PAGE, SPENCER_AGAIN_VARIANT, undefined, questSpawns.get(player)?.spencerDeck ?? null);
    });
  }

  function handleChoice(event) {
    if (!SPENCER_DECK_NPC_IDS.has(event.npcId)) return;
    const { player } = event;
    if (String(event.option ?? "").trim() !== ZENITH_DISEMBARK_OPTION) return;
    const stage = quest.getStage(player);
    if (stage < STAGE_ZENITH_KNOWN || stage >= STAGE_COMPLETE) return;
    if (!aboardZenith(player)) return;
    sendDiving(player, 0);
    StaticShips.leave(player);
  }

  function canDive(player) {
    const stage = quest.getStage(player);
    return stage >= STAGE_DIVE_OFFERED && stage <= STAGE_REPORT_EAST;
  }

  /**
   * "Let's go.": the screen fades and the player is on the seabed. At 30 Spencer starts talking
   * there; at 32-36 (back down after leaving) he is already at the eastern dredger.
   */
  function dive(player) {
    if (!canDive(player) || !wearingDivingGear(player) || !aboardZenith(player)) return;
    Scenes.fade(player, true);
    Scenes.later(player, DIVE_TICKS, () => {
      if (died(player) || !canDive(player) || !aboardZenith(player)) return Scenes.fade(player, false);
      player.getArea().leave(player, false);
      player.moveTo(new Location(SEABED_DIVE_TILE.x, SEABED_DIVE_TILE.y, SEABED_DIVE_TILE.z));
      sendDiving(player, 1);
      // rsprox 241/900144 tick 4664 (the reviewer's reading): player_diving 0->1 and option_run 1->0
      // together; surfacing (tick 4917) leaves run off until the orb is clicked ashore (tick 5712).
      stopRunning(player);
      ensureSpawns(player);
      Scenes.fade(player, false);
    });
    Scenes.later(player, DIVE_TALK_TICKS, () => {
      if (quest.getStage(player) !== STAGE_DIVE_OFFERED || !inRedReefSeabed(player)) return;
      startTranscript(api, player, SPENCER_DIVING_A_NPC_ID, PAGE, UNDERWATER_VARIANT, undefined, questSpawns.get(player)?.spencer ?? null);
    });
  }

  /** Back on the Zenith: trr 38, the borrowed gear gone, at the boarding tile beside Spencer. */
  function surface(player) {
    if (quest.getStage(player) !== STAGE_REPORT_EAST || !inRedReefSeabed(player)) return;
    const zenith = ownedShips(player).get(ZENITH_SHIP_ID) ?? spawnOwnedShip(player, ZENITH_SHIP_ID);
    if (zenith) {
      api.core.BoatManager.getDeck(zenith.boat)?.enter(player);
      const tile = zenith.spec.boardingTile;
      player.moveTo(StaticShips.deckLocation(zenith, tile.x, tile.y));
    } else {
      player.moveTo(new Location(SPENCER_SURFACE_TILE.x, SPENCER_SURFACE_TILE.y, SPENCER_SURFACE_TILE.z));
    }
    quest.setStage(player, STAGE_SURFACE_PLAN);
    sendDiving(player, 0);
    takeDivingEquipment(player);
  }

  /** Spencer's last word sends the player back to their own boat behind a short fade (2072-2074). */
  function reboardOwnBoat(player) {
    if (!aboardZenith(player)) return;
    Scenes.fade(player, true, BOARD_FADE_CYCLES);
    Scenes.later(player, 1, () => {
      if (!aboardZenith(player)) return;
      StaticShips.leave(player);
      spam(player, "You reboard your boat.");
    });
    Scenes.later(player, 2, () => Scenes.fade(player, false, BOARD_FADE_CYCLES));
  }

  /**
   * The lines that move the quest on, each as its line is shown (`before`), the way the recording
   * changes trr: [stages it applies at, new stage, who is being talked to, the line's opening].
   */
  const TOWNSFOLK_NPC_IDS = new Set(FLOOPA_SEARCH_VARIANTS.keys());
  const LINE_STAGES = [
    [[STAGE_STARTED], STAGE_ASK_AROUND, new Set([ELDER_RALEY_NPC_ID]), "Sounds like a plan. I'll get to it."],
    // Not recorded (the run skipped the townsfolk): set on the player's closing line, as the others are.
    [[STAGE_STARTED, STAGE_ASK_AROUND], STAGE_GROVE_KNOWN, TOWNSFOLK_NPC_IDS, "Perfect, thank you. I'll head over there"],
    [[STAGE_STARTED, STAGE_ASK_AROUND, STAGE_GROVE_KNOWN], STAGE_GROVE_ACCESS, new Set([ELDER_KATT_NPC_ID]), "Thank you, human. In that case, you may head on in."],
    [[STAGE_GROVE_KNOWN, STAGE_GROVE_ACCESS], STAGE_SAIL_TO_RED_ROCK, FLOOPA_GROVE_NPC_IDS, "Good luck, "],
    [[STAGE_SAIL_TO_RED_ROCK, STAGE_RED_ROCK], STAGE_MEETING_ARRANGED, new Set([RECEPTIONIST_NPC_ID]), "I'll do just that. Thank you."],
    [[STAGE_DISPLAYS], STAGE_PAXTON_TASKED, PAXTON_NPC_IDS, "Yes. Do well here and I might have more work for you"],
    [[STAGE_BETHEL_DEAD], STAGE_ZENITH_KNOWN, PAXTON_NPC_IDS, "I'll let him be the one to tell you that."],
    [[STAGE_ZENITH_KNOWN], STAGE_DIVE_OFFERED, SPENCER_DECK_NPC_IDS, "Excellent! I have some diving gear here"],
    [[STAGE_SURFACE_PLAN], STAGE_RETURN_FLOOPA, SPENCER_DECK_NPC_IDS, SURFACE_PLAN_LAST_LINE],
  ];

  function handleDialogueLine(event) {
    const { player, npcId, text } = event;
    if (typeof text !== "string" || !quest || quest.isComplete(player)) return;
    for (const [from, to, npcIds, opening] of LINE_STAGES) {
      if (!npcIds.has(npcId) || !text.startsWith(opening)) continue;
      event.before = () => {
        const stage = quest.getStage(player);
        if (!from.includes(stage)) return;
        // Elder Katt's leave passes through 6 on the way to 8, as recorded.
        if (to === STAGE_GROVE_ACCESS && stage < STAGE_GROVE_KNOWN) quest.setStage(player, STAGE_GROVE_KNOWN);
        quest.setStage(player, to);
      };
      break;
    }
    if (npcId === BLACK_EYE_BETHEL_NPC_ID && bethelGreetings.has(player)) {
      event.after = () => bethelGreetings.delete(player);
      return;
    }
    if (SPENCER_DECK_NPC_IDS.has(npcId)) {
      if (text === SURFACE_PLAN_LAST_LINE) event.after = () => reboardOwnBoat(player);
      if (text === DIVE_CONFIRM_LINE) event.after = () => dive(player);
      if (text === REDIVE_LINE) rediveContinues.add(player);
      return;
    }
    if (text === FINALE_GIFT_LINE && (npcId === ELDER_RALEY_NPC_ID || FLOOPA_HOUSE_NPC_IDS.has(npcId))) {
      event.before = () => {
        if (quest.getStage(player) === STAGE_RETURN_FLOOPA && freeSlots(player) >= 1) finaleRewardPending.add(player);
      };
    }
  }

  /** The Wiki's narration steps are live's message boxes; each scene plays while its box is held. */
  function handleMessage(event) {
    const { player, stepId } = event;
    switch (stepId) {
      case APPROACH_MESSAGE_ID:
      case NO_REBOARD_MESSAGE_ID:
      case REPAIR_DREDGER_MESSAGE_ID:
        event.box = { statement: true };
        return;
      case SHIPS_SUNK_MESSAGE_ID:
        event.box = { statement: true };
        if (quest.getStage(player) === STAGE_PAXTON_TASKED) quest.setStage(player, STAGE_SHIPS_SUNK);
        return;
      case RED_CORAL_MESSAGE_ID:
        event.box = { items: [RED_CORAL_SCROLL_ITEM_ID] };
        return;
      case FIRST_REPAIR_MESSAGE_ID:
        event.box = { statement: true, holdTicks: REPAIR_HOLD_TICKS };
        Scenes.later(player, 1, () => player.getPacketSender().sendSoundEffect(REPAIR_SOUND, 1, 40, 0));
        Scenes.later(player, REPAIR_HOLD_TICKS - 1, () => {
          if (quest.getStage(player) === STAGE_DIVE_OFFERED && inRedReefSeabed(player)) quest.setStage(player, STAGE_FIXING_DREDGER);
        });
        return;
      case SURFACE_RETURN_MESSAGE_ID:
        if (quest.getStage(player) !== STAGE_REPORT_EAST) return;
        event.box = { statement: true, holdTicks: SURFACE_HOLD_TICKS };
        Scenes.later(player, 1, () => player.getPacketSender().sendSoundEffect(REPAIR_SOUND, 1, 40, 0));
        Scenes.later(player, SURFACE_HOLD_TICKS - 2, () => {
          if (inRedReefSeabed(player)) Scenes.fade(player, true, 1);
        });
        Scenes.later(player, SURFACE_HOLD_TICKS - 1, () => surface(player));
        Scenes.later(player, SURFACE_HOLD_TICKS, () => Scenes.fade(player, false));
        // Spencer carries straight on when the box is continued (2041).
        event.after = () => Scenes.later(player, 1, () => {
          if (quest.getStage(player) !== STAGE_SURFACE_PLAN || !aboardZenith(player)) return;
          startTranscript(api, player, SPENCER_BRENTWOOD_NPC_ID, PAGE, SURFACE_VARIANT, undefined, questSpawns.get(player)?.spencerDeck ?? null);
        });
        return;
      case PARROT_MESSAGE_ID:
        event.box = { statement: true, holdTicks: PARROT_HOLD_TICKS };
        for (const delay of PARROT_SOUND_DELAYS) player.getPacketSender().sendSoundEffect(PARROT_SOUND, 1, delay, 0);
        Scenes.fade(player, true);
        Scenes.later(player, PARROT_HOLD_TICKS - 1, () => {
          player.setAttribute(PARROT_FREED_ATTRIBUTE, true);
          syncVarbits(player);
        });
        Scenes.later(player, PARROT_HOLD_TICKS, () => Scenes.fade(player, false));
        return;
      default:
        if (GIVE_DIVING_GEAR_ACTION_IDS.has(stepId)) {
          grantDivingEquipment(player);
          event.box = { items: [DEEP_SEA_HELMET_ITEM_ID, DEEP_SEA_APPARATUS_ITEM_ID] };
        }
    }
  }

  function handleAction(event) {
    const { player, npcId, stepId, step } = event;
    if (!player) return;
    const finaleNpc = npcId === ELDER_RALEY_NPC_ID || FLOOPA_HOUSE_NPC_IDS.has(npcId);
    if (
      step?.type === "end" &&
      finaleRewardPending.has(player) &&
      quest.getStage(player) === STAGE_RETURN_FLOOPA &&
      finaleNpc
    ) {
      finaleRewardPending.delete(player);
      event.handled = true;
      event.end = true;
      completeQuest(player);
      return;
    }
    if (!stepId) return;
    if (event.kind === "message") {
      if (Array.isArray(event.pages) && event.pages.some((entry) => entry.page === PAGE)) handleMessage(event);
      return;
    }
    if (stepId === COMPLETE_ACTION_ID) {
      if (!finaleNpc) return;
      event.handled = true;
      event.end = true;
      completeQuest(player);
    }
  }

  /** Raley's hand-over line, then the runtime's completion (scroll, jingle, rewards). */
  function completeQuest(player) {
    if (quest.isComplete(player)) return;
    player.sendMessage("Elder Raley hands you a schematic.");
    quest.complete(player);
  }

  // ==========================================================================
  // World interactions
  // ==========================================================================

  function atLastLightDoor(location) {
    return !!location
      && location.getX() === LAST_LIGHT_DOOR_TILE.x
      && location.getY() === LAST_LIGHT_DOOR_TILE.y
      && location.getZ() === LAST_LIGHT_DOOR_TILE.z;
  }

  /** The capture's raw client states, in both directions, over normal packets. */
  function sendLastLightDoorState(player, open) {
    const sender = player.getPacketSender();
    const location = new Location(LAST_LIGHT_DOOR_TILE.x, LAST_LIGHT_DOOR_TILE.y, LAST_LIGHT_DOOR_TILE.z);
    const raw = (id) => new api.core.GameObject(id, location.clone(), 0, 0, null);
    if (open) {
      sender.sendObjectRemoval(raw(LAST_LIGHT_DOORWAY_OBJECT_ID));
      sender.sendObject(raw(LAST_LIGHT_INVISWALL_OBJECT_ID));
      sender.sendObject(raw(LAST_LIGHT_DOORWAY_OPEN_OBJECT_ID));
    } else {
      sender.sendObjectRemoval(raw(LAST_LIGHT_INVISWALL_OBJECT_ID));
      sender.sendObjectRemoval(raw(LAST_LIGHT_DOORWAY_OPEN_OBJECT_ID));
      sender.sendObject(raw(LAST_LIGHT_DOORWAY_OBJECT_ID));
    }
  }

  function closeLastLightDoorLater(player, key) {
    const task = new api.core.Task(LAST_LIGHT_DOOR_OPEN_TICKS, key);
    task.execute = () => {
      task.stop();
      sendLastLightDoorState(player, false);
      const state = lastLightDoorCrossings.get(player);
      if (state?.key === key) lastLightDoorCrossings.delete(player);
    };
    api.core.TaskManager.submit(task);
  }

  /**
   * The captured threshold walk, like the AlKharid gate / wall-door helper: claim the click,
   * show the two open locs, then have the agility runner walk the player one tile through the
   * closed leaf's clipping (the client draws a normal walk). The server keeps the wall's
   * clipping, so this permission is scoped to the crossing player and is never a global open.
   */
  function crossLastLightDoor(event) {
    const { player } = event;
    const location = event.object?.getLocation?.() ?? event.location;
    if (!atLastLightDoor(location)) return false;
    const from = player.getLocation();
    if (from.getZ() !== LAST_LIGHT_DOOR_TILE.z) return false;
    if (Math.abs(from.getX() - LAST_LIGHT_DOOR_TILE.x) > 1
      || Math.abs(from.getY() - LAST_LIGHT_DOOR_TILE.y) > 1) return false;
    if (lastLightDoorCrossings.has(player) || ObstacleRunner.isBusy(player)) return true;
    const door = event.object
      ?? api.core.MapObjects.get(
        LAST_LIGHT_DOORWAY_OBJECT_ID,
        new Location(LAST_LIGHT_DOOR_TILE.x, LAST_LIGHT_DOOR_TILE.y, LAST_LIGHT_DOOR_TILE.z),
        player.getPrivateArea?.() ?? null
      );
    const crossing = crossingFor(door, from);
    if (!crossing) return false;
    event.handled = true;
    const key = `red-reef:last-light-door:${player.getIndex()}`;
    lastLightDoorCrossings.set(player, { key, destination: crossing.destination });
    sendLastLightDoorState(player, true);
    closeLastLightDoorLater(player, key);
    // Leading wait: one tile per tick, as the captured walk, and the runner cancels on logout.
    const task = ObstacleRunner.run({ player, object: door }, [{ wait: 1 }, { walk: [[crossing.destination.x, crossing.destination.y]] }], {
      onFinish: () => {
        const state = lastLightDoorCrossings.get(player);
        if (state?.key === key) lastLightDoorCrossings.delete(player);
      },
    });
    const state = lastLightDoorCrossings.get(player);
    if (state?.key === key) state.task = task;
    return true;
  }

  function handleObjectInteraction(event) {
    const { player, objectId } = event;
    if (objectId === LAST_LIGHT_DOORWAY_OBJECT_ID && crossLastLightDoor(event)) return;
    const varbit = DISPLAY_CASE_VARBITS.get(objectId);
    if (varbit !== undefined) {
      event.handled = true;
      const stage = quest.getStage(player);
      if (stage < STAGE_MEETING_ARRANGED || stage >= STAGE_DISPLAYS) return;
      const index = DISPLAY_CASE_IDS.indexOf(objectId);
      if (index < 0) return;
      markDisplayCase(player, index);
      openDisplayCase(player, DISPLAY_CASES[index]);
      if (displayCasesDone(player)) {
        quest.setStage(player, STAGE_DISPLAYS);
        displaysJustSeen.add(player);
      }
      return;
    }
    const currentObjectId = event.definition?.id
      ?? api.core.ObjectDefinition.forPlayer?.(objectId, player)?.getId?.()
      ?? objectId;
    if (objectId !== CORAL_DREDGER_REPAIR_OBJECT_ID
      && objectId !== CORAL_DREDGER_BASE_OBJECT_ID
      && currentObjectId !== CORAL_DREDGER_REPAIR_OBJECT_ID) return;
    event.handled = true;
    const stage = quest.getStage(player);
    if (stage < STAGE_FIXING_DREDGER || stage > STAGE_DREDGER_AGAIN) return;
    if (stage === STAGE_FIXING_DREDGER) {
      if (questSpawns.get(player)?.lobster) return;
      player.sendMessage("A giant lobster attacks you!");
      spawnLobster(player);
      return;
    }
    // Recorded on one tick (1987): trr 36, the player's animation, the sound and the box.
    quest.setStage(player, STAGE_REPORT_EAST);
    player.performAnimation(new api.core.Animation(REPAIR_ANIM));
    player.getPacketSender().sendSoundEffect(REPAIR_SOUND, 1, 25, 0);
    startTranscript(api, player, SPENCER_BRENTWOOD_NPC_ID, PAGE, REPAIR_DREDGER_VARIANT);
  }

  /** The fourth case closed: the receptionist calls the player over without a click (tick 592). */
  function handleInterfaceClosed({ player, interfaceId }) {
    if (interfaceId !== DISPLAY_INTERFACE_ID || !displaysJustSeen.delete(player)) return;
    if (quest.getStage(player) !== STAGE_DISPLAYS) return;
    startTranscript(api, player, RECEPTIONIST_NPC_ID, PAGE, DISPLAYS_SEEN_VARIANT);
  }

  /** The parrot's cage at the top of the lighthouse, once Bethel is dead. */
  function handleNpcInteraction(event) {
    const { player, npcId } = event;
    if (!PARROT_NPC_IDS.has(npcId) || (event.clickType !== undefined && event.clickType !== 1)) return;
    event.handled = true;
    if (parrotValue(player, quest.getStage(player)) !== PARROT_CAGED) return;
    startTranscript(api, player, npcId, PAGE, PARROT_VARIANT);
  }

  /** Boarding the Zenith: its message and fade, Spencer's welcome at 28, and no way back on at 40. */
  function handleShipBoarding(event) {
    const { player, ship } = event;
    if (!ship || ship !== ownedShips(player).get(ZENITH_SHIP_ID)) return;
    if (quest.getStage(player) >= STAGE_RETURN_FLOOPA) {
      event.cancel = true;
      startTranscript(api, player, SPENCER_BRENTWOOD_NPC_ID, PAGE, NO_REBOARD_VARIANT);
      return;
    }
    Scenes.fade(player, true, BOARD_FADE_CYCLES);
  }

  /** Players whose own boat waits beside the Zenith -> ticks they have been neither on a ship nor on the seabed. */
  const leftBoats = new Map();

  /** A death or teleport from the Zenith or the seabed would leave that boat at sea, out of reach until a logout. */
  function dockStrandedBoats() {
    const { BoatManager, Sailing } = api.core;
    for (const [player, ticks] of leftBoats) {
      if (!player.isRegistered() || !Sailing.instanceFor(player) || Sailing.instanceAboard(player)) {
        leftBoats.delete(player);
      } else if (BoatManager.getBoatAboard(player) || inRedReefSeabed(player) || died(player)) {
        leftBoats.set(player, 0);
      } else if (ticks + 1 < STRAY_BOAT_TICKS) {
        // A dive or a boarding passes between the two for a tick or two.
        leftBoats.set(player, ticks + 1);
      } else {
        leftBoats.delete(player);
        if (Sailing.dockLeftBoat(player)) player.sendMessage("Your boat has been taken back to port.");
      }
    }
  }

  function handleShipBoarded({ player, ship }) {
    if (ship?.definition?.id === ZENITH_SHIP_ID && api.core.Sailing.instanceFor(player)) leftBoats.set(player, 0);
    if (!ship || ship !== ownedShips(player).get(ZENITH_SHIP_ID)) return;
    spam(player, "You board the Zenith.");
    player.getPacketSender().clearHintArrow();
    Scenes.later(player, 2, () => Scenes.fade(player, false, BOARD_FADE_CYCLES));
    Scenes.later(player, 3, () => {
      const stage = quest.getStage(player);
      if (!aboardZenith(player) || (stage !== STAGE_ZENITH_KNOWN && stage !== STAGE_SURFACE_PLAN)) return;
      startTranscript(api, player, SPENCER_BRENTWOOD_NPC_ID, PAGE, stage === STAGE_ZENITH_KNOWN ? ZENITH_FIRST_VARIANT : SURFACE_VARIANT,
        undefined, questSpawns.get(player)?.spencerDeck ?? null);
    });
  }

  /** Underwater the borrowed gear stays on (recorded at 1973). */
  function handleCanUnequip(event) {
    const itemId = event.item?.getId?.();
    if (!DIVING_ITEM_IDS.has(itemId) || !inRedReefSeabed(event.player)) return;
    event.allow = false;
    event.player.sendMessage("You can't remove that without drowning.");
  }

  /** Opens the captured display-case interface 400 and runs its 8565 renderer. */
  function openDisplayCase(player, display) {
    if (!display) return;
    const sender = player.getPacketSender();
    sender.sendInterfaceScript(2524, [-1, -1]);
    sender.sendInterface(DISPLAY_INTERFACE_ID);
    sender.sendInterfaceScript(8565, [display.title, display.model, display.prose, -5, display.height, 57, 1938, 0, 320, 0]);
  }

  function handleNpcDeath(event) {
    const { npc, killer } = event;
    if (!npc || !killer || killer.isPlayer?.() !== true) return;
    const state = questSpawns.get(killer);
    if (!state) return;
    if (state.bethel && state.bethel === npc) {
      state.bethel = null;
      bethelFights.delete(killer);
      if (quest.getStage(killer) === STAGE_PIRATES_DEAD) {
        quest.setStage(killer, STAGE_BETHEL_DEAD);
        syncVarbits(killer); // trr_parrot 1 on the same tick: the cage can be opened
      }
      return;
    }
    const index = state.pirates.indexOf(npc);
    if (index !== -1) {
      state.pirates.splice(index, 1);
      if (quest.getStage(killer) !== STAGE_KILL_PIRATES) return;
      killer.sendMessage(`Enemies Defeated: ${PIRATES_TOTAL - state.pirates.length}/${PIRATES_TOTAL}`);
      if (state.pirates.length === 0) {
        quest.setStage(killer, STAGE_PIRATES_DEAD);
        ensureSpawns(killer);
      }
      return;
    }
    if (state.lobster && state.lobster === npc) {
      state.lobster = null;
      killer.getPacketSender().clearHintArrow();
      if (quest.getStage(killer) === STAGE_FIXING_DREDGER) quest.setStage(killer, STAGE_DREDGER_AGAIN);
    }
  }

  /** Owner-private pirate ship sunk by the player's cannon, or with its crew dead (Sailing's event). */
  function handleShipSunk(event) {
    const { player, ship } = event;
    if (!player || !ship || quest.getStage(player) !== STAGE_PAXTON_TASKED) return;
    const index = PIRATE_SHIP_IDS.indexOf(ship.id);
    if (index < 0 || ship.boat?.ownerPlayerId !== player.getIndex()) return;
    const bit = 1 << index;
    const mask = sunkMask(player);
    if ((mask & bit) !== 0) return;
    const next = mask | bit;
    setSunkMask(player, next);
    ownedShips(player).delete(ship.id);
    StaticShips.dispose(ship); // ShipCombat also disposes; this keeps the event self-contained.
    if (next === (1 << PIRATE_SHIP_IDS.length) - 1) {
      startTranscript(api, player, BLACK_EYE_BETHEL_NPC_ID, PAGE, SHIPS_SUNK_VARIANT);
      if (quest.getStage(player) < STAGE_SHIPS_SUNK) quest.setStage(player, STAGE_SHIPS_SUNK);
    }
    ensureSpawns(player);
  }

  function handlePlayerDeath({ player }) {
    if (!player) return;
    // The dead player's own NPCs go with the death, or the return finds a second Bethel.
    const state = questSpawns.get(player);
    if (state) {
      for (const key of ["spencer", "spencerDeck", "bethel", "lobster"]) if (state[key]) api.removeNpc(state[key]);
      for (const npc of state.pirates ?? []) api.removeNpc(npc);
    }
    bethelFights.delete(player);
    bethelGreetings.delete(player);
    StaticShips.forget(player);
    playerShips.delete(player);
    questSpawns.delete(player);
    api.core.TaskManager.submit(new api.core.CountdownTask(player, 1, () => {
      if (player.isRegistered?.() !== false) ensureSpawns(player);
    }));
  }

  // ==========================================================================
  // Bethel: sweep, scimitar switches and the dragon scimitar special
  // ==========================================================================

  const bethelFights = new WeakMap();
  /**
   * Players still reading her greeting, with the ticks left before she stops waiting: the box
   * came up at tick 1374 and her first hit landed at 1378, once it was clicked away.
   */
  const bethelGreetings = new WeakMap();
  const BETHEL_GREETING_PATIENCE_TICKS = 25; // ours: how long a box left open holds her
  // Her sweep: the wind-up (13131) at ticks 1402, 1437 and 1456, one hit three ticks later each
  // time (27, 18, 18). 19 is the gap with no scimitar switch in it; the range is those values.
  const BETHEL_SWEEP_EVERY_TICKS = 19;
  const BETHEL_SWEEP_DELAY_TICKS = 3;
  const BETHEL_SWEEP_MIN_HIT = 18;
  const BETHEL_SWEEP_MAX_HIT = 27;
  // The wave's dust (map_anim 2953) on the three tiles in front of her, delays 3/6/9, and synth
  // 519 (delay 20) with the hit. The Wiki: "you must stand to the left or right of the row of
  // tiles she's facing"; stepping back along it does not help. The hit covers those three tiles.
  const BETHEL_SWEEP_DUST_GFX = 2953;
  const BETHEL_SWEEP_SOUND = 519;
  const BETHEL_SWEEP_SOUND_DELAY = 20;
  const BETHEL_SWEEP_REACH = 3;

  /** Bethel and the player she is greeting leave each other alone until the box is gone. */
  function greetingHoldsTheFight(attacker, target) {
    const player = attacker?.isPlayer?.() ? attacker : target?.isPlayer?.() ? target : null;
    if (!player || !bethelGreetings.has(player)) return null;
    const npc = questSpawns.get(player)?.bethel;
    return npc && (attacker === npc || target === npc) ? false : null;
  }

  /** The three tiles in front of Bethel, toward where the player stood at the wind-up. */
  function sweepRow(from, toward) {
    const dx = Math.sign(toward.getX() - from.getX());
    const dy = Math.sign(toward.getY() - from.getY());
    if (dx === 0 && dy === 0) return [];
    const row = [];
    for (let step = 1; step <= BETHEL_SWEEP_REACH; step++) {
      row.push(new Location(from.getX() + dx * step, from.getY() + dy * step, from.getZ()));
    }
    return row;
  }

  function bethelState(player) {
    let fight = bethelFights.get(player);
    if (!fight) {
      fight = { ticks: 0, phase: 0, specialUsed: false, sweepAt: 0 };
      bethelFights.set(player, fight);
    }
    return fight;
  }

  function handleBethelProcess(player) {
    if (!quest || quest.getStage(player) !== STAGE_PIRATES_DEAD) return;
    const state = questSpawns.get(player);
    const npc = state?.bethel;
    if (!npc || npc.removed || (npc.getHitpoints?.() ?? 0) <= 0) return;
    const patience = bethelGreetings.get(player);
    if (patience !== undefined) {
      if (patience > 1) { bethelGreetings.set(player, patience - 1); return; }
      bethelGreetings.delete(player);
    }
    const fight = bethelState(player);
    fight.ticks++;
    const max = npc.getMaxHitpoints?.() ?? npc.getDefinition?.()?.getHitpoints?.() ?? 180;
    const ratio = (npc.getHitpoints?.() ?? max) / max;
    if (fight.phase === 0 && ratio < BETHEL_RUNE_RATIO) {
      fight.phase = 1;
      npc.forceChat("Let's see if you can handle this!");
      npc.performAnimation(new api.core.Animation(BETHEL_RAMPAGE_ANIM));
      npc.performGraphicInSlot?.(2, new api.core.Graphic(BETHEL_RUNE_GLOW));
      return;
    }
    if (fight.phase === 1 && ratio < BETHEL_DRAGON_RATIO) {
      fight.phase = 2;
      npc.forceChat(wearingDragonScimitar(player) ? "Nice scimitar! I've got one too!" : "I stole this one from a monkey!");
      npc.performAnimation(new api.core.Animation(BETHEL_RAMPAGE_ANIM));
      npc.performGraphicInSlot?.(2, new api.core.Graphic(BETHEL_DRAGON_GLOW));
      return;
    }
    if (fight.phase === 2 && !fight.specialUsed && ratio <= 0.2) {
      fight.specialUsed = true;
      npc.forceChat(BETHEL_SPECIAL_LINES[Math.floor(Math.random() * BETHEL_SPECIAL_LINES.length)]);
      npc.performAnimation(new api.core.Animation(BETHEL_DRAGON_SPECIAL_ANIM));
      npc.performGraphicInSlot?.(2, new api.core.Graphic(BETHEL_DRAGON_SPECIAL_GFX));
      for (const prayer of [
        api.core.PrayerHandler.PROTECT_FROM_MAGIC,
        api.core.PrayerHandler.PROTECT_FROM_MISSILES,
        api.core.PrayerHandler.PROTECT_FROM_MELEE,
      ]) {
        api.core.PrayerHandler.deactivatePrayer(player, prayer);
      }
      player.sendMessage("<col=ff3045>Your protection prayers have been disabled!</col>");
      return;
    }
    if (fight.sweepAt !== 0) return;
    if (fight.ticks % BETHEL_SWEEP_EVERY_TICKS !== 0) return;
    fight.sweepAt = fight.ticks;
    npc.forceChat(BETHEL_SWEEP_LINES[Math.floor(Math.random() * BETHEL_SWEEP_LINES.length)]);
    npc.performAnimation(new api.core.Animation(BETHEL_CHARGE_ANIM));
    const row = sweepRow(npc.getLocation(), player.getLocation());
    api.core.TaskManager.submit(
      new api.core.CountdownTask(player, BETHEL_SWEEP_DELAY_TICKS, () => {
        fight.sweepAt = 0;
        if (!npc.isRegistered?.() || (npc.getHitpoints?.() ?? 0) <= 0) return;
        const sender = player.getPacketSender();
        row.forEach((tile, index) => sender.sendGraphic(new api.core.Graphic(BETHEL_SWEEP_DUST_GFX, (index + 1) * 3), tile));
        sender.sendSoundEffect(BETHEL_SWEEP_SOUND, 1, BETHEL_SWEEP_SOUND_DELAY, 0);
        const at = player.getLocation();
        if (!row.some((tile) => tile.getX() === at.getX() && tile.getY() === at.getY() && tile.getZ() === at.getZ())) return;
        // One hit through prayer: 27, 18 and 18 in the recording.
        const damage = BETHEL_SWEEP_MIN_HIT + Math.floor(Math.random() * (BETHEL_SWEEP_MAX_HIT - BETHEL_SWEEP_MIN_HIT + 1));
        player.getCombat().getHitQueue().addPendingDamage(
          [new api.core.HitDamage(damage, api.core.HitMask.RED).setSource(npc)]
        );
      })
    );
  }

  class BethelArea extends api.core.Area {
    /** Bethel waits, and sweeps every nineteenth tick. */
    runsEveryTurnForBots() { return true; }

    /** Her greeting opens as the player reaches the top of the lighthouse (tick 1374). */
    postEnter(mobile) {
      if (!mobile.isPlayer?.() || !quest || quest.getStage(mobile) !== STAGE_PIRATES_DEAD) return;
      ensureSpawns(mobile);
      const bethel = questSpawns.get(mobile)?.bethel;
      if (!bethel) return;
      bethelGreetings.set(mobile, BETHEL_GREETING_PATIENCE_TICKS);
      startTranscript(api, mobile, BLACK_EYE_BETHEL_NPC_ID, PAGE, LIGHTHOUSE_TOP_VARIANT, undefined, bethel);
    }

    process(mobile) {
      if (mobile.isPlayer?.()) handleBethelProcess(mobile);
    }

    canAttack(attacker, target) {
      return greetingHoldsTheFight(attacker, target);
    }
  }

  /**
   * "sailing:can-land": Red Rock's buoy and gangplank before the quest leads there (rsprox 2010069 t1384 and t1452, not
   * started; 4152 t477 and 1002457 t836 land at 10). Ours: that stages 2 to 8 refuse too; Floopa sends the player at 10.
   */
  function refuseRedRock(event) {
    if (event.dock.id !== RED_ROCK_DOCK || quest.getStage(event.player) >= STAGE_SAIL_TO_RED_ROCK) return;
    event.allow = false;
    event.requirement = true;
    event.reason = `You need to progress through The Red Reef quest to ${event.verb} here.`;
  }

  function handleRedRockEnter({ player }) {
    if (!quest || quest.isComplete(player)) return;
    const stage = quest.getStage(player);
    if (stage === STAGE_SAIL_TO_RED_ROCK) {
      quest.setStage(player, STAGE_RED_ROCK);
      syncVarbits(player); // floopa_conch_vis 2 with it (tick 479)
      player.getPacketSender().clearHintArrow();
    }
  }

  function handleLastLightEnter({ player }) {
    if (!quest || quest.isComplete(player)) return;
    const stage = quest.getStage(player);
    if (stage === STAGE_PAXTON_TASKED && !player.getAttribute(NAVAL_STARTED_ATTRIBUTE)) {
      player.setAttribute(NAVAL_STARTED_ATTRIBUTE, true);
      startTranscript(api, player, BLACK_EYE_BETHEL_NPC_ID, PAGE, APPROACHING_LAST_LIGHT_VARIANT);
    }
    // Stage 20 is "on the boat with the crews beaten": only landing on foot moves on.
    if (stage === STAGE_SHIPS_SUNK && !player.getArea()?.boat) {
      quest.setStage(player, STAGE_KILL_PIRATES);
    }
    ensureSpawns(player);
  }

  /** Players with Paxton's job who haven't had the approach box; only they are looked at. */
  const approachWatch = new Set();

  function watchApproach(player) {
    if (quest.getStage(player) === STAGE_PAXTON_TASKED && !player.getAttribute(NAVAL_STARTED_ATTRIBUTE)) approachWatch.add(player);
    else approachWatch.delete(player);
  }

  /** Sailing into Last Light's waters with Paxton's job starts the sea fight's opening box. */
  function checkApproach(player) {
    if (player.isRegistered?.() === false || quest.getStage(player) !== STAGE_PAXTON_TASKED
      || player.getAttribute(NAVAL_STARTED_ATTRIBUTE)) {
      approachWatch.delete(player);
      return;
    }
    const boat = player.getArea()?.boat;
    if (!boat || boat.tileY > LAST_LIGHT_APPROACH.maxY || boat.tileY < LAST_LIGHT_APPROACH.minY
      || boat.tileX < LAST_LIGHT_APPROACH.minX || boat.tileX > LAST_LIGHT_APPROACH.maxX) return;
    approachWatch.delete(player);
    player.setAttribute(NAVAL_STARTED_ATTRIBUTE, true);
    startTranscript(api, player, BLACK_EYE_BETHEL_NPC_ID, PAGE, APPROACHING_LAST_LIGHT_VARIANT);
  }

  function checkApproaches() {
    for (const player of [...approachWatch]) checkApproach(player);
  }

  function handleMapSquareChange({ player }) {
    if (!quest || quest.isComplete(player)) return;
    const location = player.getLocation();
    if (
      quest.getStage(player) === STAGE_SHIPS_SUNK &&
      !player.getArea()?.boat &&
      location.getX() >= LAST_LIGHT_ZONE.minX && location.getX() <= LAST_LIGHT_ZONE.maxX &&
      location.getY() >= LAST_LIGHT_ZONE.minY && location.getY() <= LAST_LIGHT_ZONE.maxY
    ) {
      quest.setStage(player, STAGE_KILL_PIRATES);
      ensureSpawns(player);
    }
  }

  function handleStageChanged(event) {
    if (!event || event.key !== "the_red_reef" || !event.player) return;
    event.player.setAttribute(VERSION_ATTRIBUTE, VERSION);
    watchApproach(event.player);
    ensureSpawns(event.player);
  }

  function handleLogin({ player }) {
    migrate(player);
    // Old saves stored the sunk count, not the per-ship mask.
    if (!player.getAttribute(PIRATE_SUNK_ATTRIBUTE)) {
      const old = Number(player.getAttribute(PIRATE_SHIPS_ATTRIBUTE)) || 0;
      if (old > 0) player.setAttribute(PIRATE_SUNK_ATTRIBUTE, old >= 2 ? 3 : 1);
    }
    if (quest.getStage(player) === STAGE_PAXTON_TASKED && pirateShips(player) >= 2) {
      quest.setStage(player, STAGE_SHIPS_SUNK);
    }
    player.getPacketSender().sendVarbit(PIRATE_SHIPS_VARBIT, pirateShips(player));
    if (quest.getStage(player) >= STAGE_MEETING_ARRANGED) sendDisplayCaseVarps(player);
    syncVarbits(player);
    ensureSpawns(player);
    refreshQuestList(player);
    syncDivingState(player);
    watchApproach(player);
  }

  /**
   * Old unversioned saves used 16..30 for the same nodes; version 2 saves had 4 for "told about the
   * grove", which the recording shows is 6 (4 is Raley's "ask around town"). The rest already agree.
   */
  function migrate(player) {
    const version = Number(player.getAttribute(VERSION_ATTRIBUTE)) || 0;
    if (version >= VERSION) return;
    const mapped = version < 2 ? OLD_STAGE_MAP.get(quest.getStage(player)) : undefined;
    if (mapped !== undefined) quest.setStage(player, mapped);
    if (quest.getStage(player) === STAGE_ASK_AROUND) quest.setStage(player, STAGE_GROVE_KNOWN);
    player.setAttribute(VERSION_ATTRIBUTE, VERSION);
  }

  function handleLogout({ player }) {
    const doorCrossing = lastLightDoorCrossings.get(player);
    if (doorCrossing) {
      api.core.TaskManager.cancelTasks(doorCrossing.key);
      doorCrossing.task?.stop();
      lastLightDoorCrossings.delete(player);
    }
    finaleRewardPending.delete(player);
    approachWatch.delete(player);
    displaysJustSeen.delete(player);
    clearSpawns(player);
    playerShips.delete(player);
  }

  // ==========================================================================
  // Journal and reward
  // ==========================================================================

  function buildJournal(player, questHandle) {
    return journalLines(questHandle.getStage(player), STAGE_COMPLETE);
  }

  function grantReward(player) {
    const skills = player.getSkillManager();
    skills.addExperiences(Skill.SAILING, SAILING_XP);
    skills.addExperiences(Skill.SMITHING, SMITHING_XP);
  }

  quest = registerQuest(api, {
    key: "the_red_reef",
    name: "The Red Reef",
    varpId: VARP_THE_RED_REEF,
    varbitId: VARBIT_THE_RED_REEF,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 2,
    completionJingleId: 154,
    scrollItemId: RED_CORAL_SCROLL_ITEM_ID,
    xpRewards: [
      { skillId: Skill.SAILING.getIndex(), amount: SAILING_XP, label: "Sailing" },
      { skillId: Skill.SMITHING.getIndex(), amount: SMITHING_XP, label: "Smithing" },
    ],
    rewardItemId: BOSUNS_WORKBENCH_SCHEMATIC_ITEM_ID,
    rewardItemLabel: "Bosun's Workbench Schematic",
    // rsprox 238/04152.txt:62418-62423: the access on two lines, then the schematic, then XP.
    otherRewards: ["Great Conch Sacred Grove", "Access"],
    rewardOrder: ["other", "item", "xp"],
    buildJournal,
    journalAsSent: true,
    onReward: grantReward,
  });

  api.persistAttribute(DISPLAY_CASE_ATTRIBUTE, 0);
  api.persistAttribute(PIRATE_SHIPS_ATTRIBUTE, 0);
  api.persistAttribute(PIRATE_SUNK_ATTRIBUTE, 0);
  api.persistAttribute(NAVAL_STARTED_ATTRIBUTE, false);
  api.persistAttribute(VERSION_ATTRIBUTE, 0);
  api.persistAttribute(PARROT_FREED_ATTRIBUTE, false);

  StaticShips.attach(api);
  ObstacleRunner.init(api);
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:menu", handleMenu);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onCustomEvent("quest:stage-changed", handleStageChanged);
  api.onObjectInteraction(handleObjectInteraction);
  api.onNpcInteraction(handleNpcInteraction);
  api.onCanUnequip(handleCanUnequip);
  api.onCustomEvent("interface:closed", handleInterfaceClosed);
  api.onCustomEvent("sailing:static-ship-boarding", handleShipBoarding);
  api.onCustomEvent("sailing:static-ship-boarded", handleShipBoarded);
  api.onCustomEvent("troubled-tortugans:floopa-house", answerFloopaHouse);
  api.onCustomEvent("player:varp-transmit", refuseRunOnSeabed);
  api.onNpcDeath(handleNpcDeath);
  api.onPlayerDeath(handlePlayerDeath);
  api.onCustomEvent("sailing:ship-sunk", handleShipSunk);
  api.onCustomEvent("sailing:can-land", refuseRedRock);
  api.onZoneEnter(RED_ROCK_ZONE, handleRedRockEnter);
  api.onZoneEnter(LAST_LIGHT_ZONE, handleLastLightEnter);
  api.onZoneEnter(RED_REEF_SEABED_ZONE, handleSeabedEnter);
  api.onZoneExit(RED_REEF_SEABED_ZONE, handleSeabedExit);
  api.onPlayerMapSquareChange(handleMapSquareChange);
  api.core.BoatManager.onAfterTick(checkApproaches);
  api.core.BoatManager.onAfterTick(dockStrandedBoats);
  api.registerArea(new BethelArea([new api.core.Boundary(BETHEL_ZONE.minX, BETHEL_ZONE.maxX, BETHEL_ZONE.minY, BETHEL_ZONE.maxY, BETHEL_ZONE.level)]));
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
  api.onCustomEvent("woodcutting:validate-tree", refuseGroveCamphor);

  /** A grove camphor tree cannot be cut until The Red Reef is finished. */
  function refuseGroveCamphor(request) {
    const player = request?.player;
    const location = request?.object?.getLocation?.();
    if (!player || !location || (location.getZ?.() ?? 0) !== 0) return;
    if (!GROVE_CAMPHOR.has(`${location.getX()},${location.getY()}`)) return;
    if (quest?.isComplete?.(player)) return;
    request.allow = false;
    let katt = null;
    api.core.World.getNpcs().forEach((npc) => {
      if (!katt && npc.getId?.() === ELDER_KATT_NPC_ID && npc.isRegistered?.()) katt = npc;
    });
    startTranscript(api, player, ELDER_KATT_NPC_ID, PAGE, GROVE_CHOP_VARIANT, undefined, katt);
  }
};
