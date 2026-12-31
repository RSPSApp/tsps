/**
 * Monkey Madness I (members).
 *
 * The words come from the "Monkey Madness I" transcript page (plus the character
 * pages for the post-quest variants); this plugin supplies the variant selector
 * for every quest NPC, the prose-condition answers, the chapter 1 travel chain
 * (shipyard -> Daero -> hangar puzzle -> Crash Island), the Ape Atoll jail and
 * chapter 2 (Garkor/Zooknock, amulet of monkeyspeak, monkey talisman, greegree),
 * chapter 3 (disguise, Kruk, Awowogei, Ardougne Zoo) and chapter 4 (sigil, Jungle
 * Demon, reporting back to Narnode).
 *
 * Stages (varp 365, "mm_main"; the cache has no varbit on it, the quest-list CS2
 * 4024 reads the whole varp):
 *   1  started - Narnode handed over a Royal Seal
 *   2  spoke to G.L.O. Caranock at the shipyard
 *   3  returned to Narnode, received Narnode's orders
 *   4  orders delivered to Daero (hangar unlocked)
 *   5  reinitialisation complete (panel solved or Glough paid)
 *   6  landed on Crash Island
 *   7  on Ape Atoll - chapter 2 (jail, 10th squad, amulet/talisman work)
 *   8  greegree made - chapters 3 and 4 (disguise, Awowogei, sigil, demon)
 *   9  reported to King Narnode - quest complete
 *   10 post-quest Daero training claimed
 *
 * These are saved stages. The wire value of mm_main (varpValue) follows the
 * live scale Quest Helper keys on: 1-2 chapter 1, 3 chapter 2 (on Ape Atoll),
 * 4 chapter 3 (greegree made), 5 once Awowogei has the monkey, 6 once the
 * Jungle Demon is dead, then 9 complete and 10 trained. Saved stage 1 and 2
 * keep their value; 3-6 send 2 (where live mm_main moves to 2 inside chapter
 * 1 is not recorded).
 *
 * Stage evidence: cache dbTable 0 row 95 ("Monkey Madness I") column 19 stores 9,
 * the same column Cold War reads its completion 135 from, and CS2 1901/2664 test
 * `get_varp 365 >= 9`; CS2 9104 gates an Ape Atoll unlock on `>= 2`. The finer
 * boundaries (3-8) are this plugin's ordering. Related cache state: varp 372
 * "mm_gnomes" holds the bitfields mm_narnode/caranock/daero/waydar/lumdo/garkor/
 * zooknock/karam/lumo (varbits 121-129); the NPC spawn placeholders 2020 (Daero),
 * 2021 (Waydar) and 2022 (Lumdo) resolve through varbits 123/124/125, so those
 * three are kept in sync (mm_daero 1/5/6/7 and mm_lumdo 3 follow Quest Helper's
 * VarbitID.MM_* reads; the 1444->1445 and 1453->1454 transform flips sit at 4 and
 * 3 respectively). Post-quest Daero training is "365 9->10" per Quest Helper.
 *
 * Units (../monkeymadnessi): Scenes (trips, gliders, cutscenes), Progress (the mm_gnomes varbits and
 * what a line changes), Jail (the cell, its door and the guards' patrol), Guards (the ninjas who answer
 * a spotted human), Village (the aunt, the warehouse, the banana trees, the backpack monkey), Dungeon
 * (falling rocks and traps) and Battle (the sigil, the squad and the Jungle Demon). Zooknock's
 * talisman exchanges are Greegrees.MonkeyMadnessI.js, the hangar panel Puzzle.MonkeyMadnessI.js.
 *
 * Sources: rsprox capture local 1003132 (rev 243), one run from the King to the reward: scenes,
 * timing, sounds, landing tiles, wording and variable order. OSRS Wiki "Monkey Madness I", its Quick
 * guide and Transcript page for the branches the capture did not take; the cache for every id and
 * placement (CS2 disassembly, dump:loc, varbit lookup); Quest Helper's MonkeyMadnessI helper for the
 * zones and the training values.
 *
 * Ours (no source gives the value): the strength of the arrows' and spikes' poison, the squad's hit
 * chance, the guards' strolls off duty and the words for a second training claim; each is marked at
 * its constant.
 *
 * Notes:
 *  - "Monkey form" is the Karamjan monkey greegree equipped in the weapon slot (item 4031), checked
 *    live; the transformation itself is the Greegrees item plugin's.
 *  - A human in Marim is caught: the archers' arrows and the patrolling guards knock the player out
 *    into the cell, every time, and each catch is counted for Lumo's lines and the one-time stuffed
 *    monkey. The posted archers shoot from their posts (Jail). The cell door opens by picking its lock.
 *  - The start requires The Grand Tree and Tree Gnome Village (the Wiki's requirement list); the quest
 *    has no skill requirement, so none is enforced.
 *  - The zoo monkey cannot be newly deposited in a bank (Wiki, Monkey, rev 15381016). Legacy banked
 *    copies may still be withdrawn; this does not migrate or delete saved bank history.
 *  - A landed teleport ("teleport:landed") removes the zoo monkey (Wiki, Monkey); quest travel (Daero,
 *    Waydar, Lumdo) is not a teleport. Plugin-owned moves that never emit it (a portal nexus, escape
 *    crystals) keep the monkey.
 *  - Daero (npc 2020) is an existing Grand Tree first-floor spawn; this plugin only re-sends its
 *    mm_daero transform varbit, it does not spawn a duplicate.
 *  - The quest owns its climbs (the temple trapdoor, the two underground ropes, the watchtower's top
 *    ladder and both ends of the south-east bridge ladder, which skips plane 1). Each claim is scoped
 *    to the object's placement and the direction its option names; the climb itself is handed to the
 *    Ladders plugin with an explicit destination, which sends the recorded climb messages.
 *  - The 10,000 coins and the three diamonds go through the engine's reward overflow path, so a full
 *    bag drops them at the player's feet instead of losing them.
 *  - The throne object (4771) stays with this plugin until Monkey Madness II claims it through
 *    "monkey-madness-ii:awowogei-ownership" (from its Garkor briefing on); then this plugin yields
 *    the throne Talk-to and MM2 answers it itself, including its post-quest page.
 *
 * Not covered: the plank over the dungeon's rock trap and Tutab selling talismans after the first
 * greegree (Wiki; not recorded), the 1/256 banana clue, and the King's words for a lost seal (the
 * Wiki's section is missing: he hands the seal over with the start page's box).
 */
module.exports = function registerMonkeyMadnessIQuest(api) {
  const {
    ActionDialogue,
    Animation,
    CountdownTask,
    DialogueChainBuilder,
    Equipment,
    HitDamage,
    HitMask,
    Item,
    ItemDefinition,
    ItemIdentifiers,
    Location,
    NpcDialogue,
    NpcIdentifiers,
    ObjectIdentifiers,
    Skill,
    TaskManager,
  } = api.core;
  const { loadTranscripts, registerQuest, questStartMessage, startTranscript } = require("../QuestRuntime");
  const { maySetOff, talkMaySetOff, placeOf } = require("../../world/LastClick");

  // ==========================================================================
  // Ids and constants
  // ==========================================================================

  const PAGE = "Monkey Madness I";

  const VARP_MM_MAIN = 365; // "mm_main"

  const STAGE_STARTED = 1;
  const STAGE_SHIPYARD = 2;
  const STAGE_ORDERS = 3;
  const STAGE_DAERO = 4;
  const STAGE_REINITIALISED = 5;
  const STAGE_CRASH_ISLAND = 6;
  const STAGE_ATOLL = 7;
  const STAGE_CHAPTERS = 8;
  const STAGE_COMPLETE = 9;
  const STAGE_TRAINING = 10;

  const NARNODE_IDS = new Set([
    NpcIdentifiers.KING_NARNODE_SHAREEN, // 8019
    NpcIdentifiers.KING_NARNODE_SHAREEN_2, // 8020
  ]);
  const FOREMAN_IDS = new Set([NpcIdentifiers.FOREMAN]); // 1429
  const SHIPYARD_WORKER_IDS = new Set([
    NpcIdentifiers.SHIPYARD_WORKER, // 1430
    NpcIdentifiers.SHIPYARD_WORKER_2, // 3904
    NpcIdentifiers.SHIPYARD_WORKER_3, // 3905
    NpcIdentifiers.SHIPYARD_WORKER_4, // 5457
    NpcIdentifiers.SHIPYARD_WORKER_5, // 5729
  ]);
  const CARANOCK_IDS = new Set([NpcIdentifiers.G_L_O_CARANOCK]); // 1460
  const DAERO_IDS = new Set([
    NpcIdentifiers.DAERO, // 1444, one option
    NpcIdentifiers.DAERO_2, // 1445, with Travel
  ]);
  const WAYDAR_IDS = new Set([
    NpcIdentifiers.WAYDAR, // 1446, with Travel
    NpcIdentifiers.WAYDAR_2, // 6675, before the first flight
  ]);
  const LUMDO_IDS = new Set([
    NpcIdentifiers.LUMDO_2, // 1453, no Travel
    NpcIdentifiers.LUMDO_3, // 1454, with Travel
  ]);
  const GARKOR_IDS = new Set([
    NpcIdentifiers.GARKOR, // 1434
    NpcIdentifiers.GARKOR_2, // 7111
    NpcIdentifiers.GARKOR_3, // 7158
    NpcIdentifiers.GARKOR_4, // 7159
  ]);
  const LUMO_IDS = new Set([
    NpcIdentifiers.LUMO, // 1435
    NpcIdentifiers.LUMO_2, // 7112
    NpcIdentifiers.LUMO_3, // 7160
    NpcIdentifiers.LUMO_4, // 7161
  ]);
  const ZOOKNOCK_IDS = new Set([
    NpcIdentifiers.ZOOKNOCK, // 1442
    NpcIdentifiers.ZOOKNOCK_2, // 7113
    NpcIdentifiers.ZOOKNOCK_3, // 7170
    NpcIdentifiers.ZOOKNOCK_4, // 7171
  ]);
  const KARAM_IDS = new Set([
    NpcIdentifiers.KARAM, // 1439
    NpcIdentifiers.KARAM_2, // 7172
    NpcIdentifiers.KARAM_3, // 7173
    NpcIdentifiers.KARAM_4, // 7174
  ]);
  const KRUK_IDS = new Set([
    NpcIdentifiers.KRUK, // 5257
    NpcIdentifiers.KRUK_2, // 6804
    NpcIdentifiers.KRUK_4, // 7099
  ]);
  const ELDER_GUARD_IDS = new Set([
    NpcIdentifiers.ELDER_GUARD, // 5277
    NpcIdentifiers.ELDER_GUARD_2, // 5278
  ]);
  const MONKEY_CHILD_IDS = new Set([NpcIdentifiers.MONKEY_CHILD]); // 5268
  const MONKEY_MINDER_IDS = new Set([NpcIdentifiers.MONKEY_MINDER]); // 5235
  const ZOO_MONKEY_IDS = new Set([
    NpcIdentifiers.MONKEY_7, // 5279
    NpcIdentifiers.MONKEY_8, // 5280
  ]);
  const WAYMOTTIN_IDS = new Set([
    NpcIdentifiers.WAYMOTTIN, // 1441
    NpcIdentifiers.WAYMOTTIN_2, // 7168
    NpcIdentifiers.WAYMOTTIN_3, // 7169
  ]);
  const BUNKWICKET_IDS = new Set([
    NpcIdentifiers.BUNKWICKET, // 1440
    NpcIdentifiers.BUNKWICKET_2, // 7166
    NpcIdentifiers.BUNKWICKET_3, // 7167
  ]);
  const MURUWOI_IDS = new Set([NpcIdentifiers.MURUWOI]); // 5266
  const GLOUGH_IDS = new Set([
    NpcIdentifiers.GLOUGH, // 1425
    NpcIdentifiers.GLOUGH_2, // 2061
    NpcIdentifiers.GLOUGH_3, // 7100
    NpcIdentifiers.GLOUGH_7, // 7115
  ]);
  const BONZARA_IDS = new Set([NpcIdentifiers.BONZARA]); // 5284
  const CARADO_IDS = new Set([1437, 7164, 7165, 7187, 7188]); // final-battle and aa/gs forms, and their parents
  // The MM1 Awowogei is an object (4771) whose Talk-to is driven by this plugin;
  // 5264 is the matching "Awowogei" NPC definition, used as the chathead.
  const AWOWOGEI_OBJECT_ID = ObjectIdentifiers.AWOWOGEI; // 4771
  const AWOWOGEI_CHATHEAD_ID = NpcIdentifiers.AWOWOGEI_3; // 5264

  // The wiki's requirement list: The Grand Tree and Tree Gnome Village must be
  // finished before Narnode asks for help. The quest has no skill requirement.
  const PREREQUISITE_QUESTS = ["grand_tree", "tree_gnome_village"];

  // Transcript chatheads passed to startTranscript for object/item-driven pages.
  const CRATE_CHATHEAD_ID = NpcIdentifiers.DAERO; // 1444, never speaks in those pages
  const DUNGEON_CHATHEAD_ID = NpcIdentifiers.ZOOKNOCK; // 1442
  const GARKOR_CHATHEAD_ID = NpcIdentifiers.GARKOR; // 1434

  // Every npc id whose transcript events this quest answers.
  const DIALOGUE_NPC_IDS = new Set([
    ...NARNODE_IDS, ...FOREMAN_IDS, ...SHIPYARD_WORKER_IDS, ...CARANOCK_IDS,
    ...DAERO_IDS, ...WAYDAR_IDS, ...LUMDO_IDS, ...GARKOR_IDS, ...LUMO_IDS,
    ...ZOOKNOCK_IDS, ...KARAM_IDS, ...KRUK_IDS, ...ELDER_GUARD_IDS,
    ...MONKEY_CHILD_IDS, ...MONKEY_MINDER_IDS, ...ZOO_MONKEY_IDS,
    ...WAYMOTTIN_IDS, ...BUNKWICKET_IDS, ...MURUWOI_IDS, ...GLOUGH_IDS, ...BONZARA_IDS,
    CRATE_CHATHEAD_ID, DUNGEON_CHATHEAD_ID, AWOWOGEI_CHATHEAD_ID,
  ]);

  const GNOME_ROYAL_SEAL_ITEM = ItemIdentifiers.GNOME_ROYAL_SEAL; // 4004
  const NARNODES_ORDERS_ITEM = ItemIdentifiers.NARNODES_ORDERS; // 4005
  const SPARE_CONTROLS_ITEM = ItemIdentifiers.SPARE_CONTROLS; // 4002
  const MAMULET_MOULD_ITEM = ItemIdentifiers.MAMULET_MOULD; // 4020
  const MONKEY_DENTURES_ITEM = ItemIdentifiers.MONKEY_DENTURES; // 4006
  const ENCHANTED_BAR_ITEM = ItemIdentifiers.ENCHANTED_BAR; // 4007
  const MSPEAK_AMULET_ITEM = ItemIdentifiers.MSPEAK_AMULET; // 4021, strung
  const MSPEAK_AMULET_UNSTRUNG_ITEM = ItemIdentifiers.MSPEAK_AMULET_2; // 4022
  const MONKEY_TALISMAN_ITEM = ItemIdentifiers.MONKEY_TALISMAN; // 4023
  const KARAMJAN_GREEGREE_ITEM = ItemIdentifiers.KARAMJAN_MONKEY_GREEGREE; // 4031
  const SQUAD_SIGIL_ITEM = ItemIdentifiers._10TH_SQUAD_SIGIL; // 4035
  const MONKEY_ITEM = ItemIdentifiers.MONKEY; // 4033, the zoo monkey in the backpack

  const BANANA_ITEM = ItemIdentifiers.BANANA; // 1963
  const GOLD_BAR_ITEM = ItemIdentifiers.GOLD_BAR; // 2357
  const BALL_OF_WOOL_ITEM = ItemIdentifiers.BALL_OF_WOOL; // 1759
  const COINS_ITEM = ItemIdentifiers.COINS; // 995
  const DIAMOND_ITEM = ItemIdentifiers.DIAMOND; // 1601
  const STUFFED_MONKEY_ITEM = ItemIdentifiers.STUFFED_MONKEY; // 3169, Lumo's 100-catches prize
  const DRAGON_SQ_SHIELD_ITEM = ItemIdentifiers.DRAGON_SQ_SHIELD; // 1187
  const GLOUGH_PRICE = 200000;

  const SHIPYARD_GATE_IDS = new Set([
    ObjectIdentifiers.GATE_55, // 2438
    ObjectIdentifiers.GATE_56, // 2439
  ]);
  const SPARE_CONTROLS_CRATE_ID = ObjectIdentifiers.CRATE_56; // 4746
  const HOLE_CRATE_ID = ObjectIdentifiers.CRATE_42; // 4714
  const DENTURES_CRATE_ID = ObjectIdentifiers.CRATE_43; // 4715
  const BANANA_CRATE_IDS = new Set([
    ObjectIdentifiers.CRATE_50, // 4722
    ObjectIdentifiers.CRATE_51, // 4723
  ]);
  const MOULD_CRATE_ID = ObjectIdentifiers.CRATE_52; // 4724
  const BANANA_TREE_IDS = new Set([
    ObjectIdentifiers.BANANA_TREE_7, // 4749
    ObjectIdentifiers.BANANA_TREE_8, // 4750
    ObjectIdentifiers.BANANA_TREE_9, // 4751
    ObjectIdentifiers.BANANA_TREE_10, // 4752
    ObjectIdentifiers.BANANA_TREE_11, // 4753
    ObjectIdentifiers.BANANA_TREE_12, // 4754
  ]);
  const WALL_OF_FLAME_IDS = new Set([
    ObjectIdentifiers.WALL_OF_FLAME, // 4765
    ObjectIdentifiers.WALL_OF_FLAME_2, // 4766
  ]);
  const BAMBOO_GATE_IDS = new Set([
    ObjectIdentifiers.BAMBOO_GATE, // 4787
    ObjectIdentifiers.BAMBOO_GATE_2, // 4788
  ]);
  const JAIL_DOOR_IDS = new Set([
    ObjectIdentifiers.JAIL_DOOR, // 4799
    ObjectIdentifiers.JAIL_DOOR_2, // 4800
  ]);
  const REINITIALISATION_PANEL_ID = ObjectIdentifiers.REINITIALISATION_PANEL; // 4871
  // The denture building's south doorway at 2764,2764; its open leaf (4711) is
  // nameless, so the shared Doors plugin can't pair it.
  const DENTURE_DOORWAY_ID = ObjectIdentifiers.DOORWAY_7; // 4710
  const TEMPLE_TRAPDOOR_IDS = new Set([
    ObjectIdentifiers.TRAPDOOR_20, // 4879
    ObjectIdentifiers.TRAPDOOR_21, // 4880
  ]);
  const TEMPLE_ROPE_ID = ObjectIdentifiers.CLIMBING_ROPE_7; // 4881
  const MOULD_ROOM_ROPE_ID = ObjectIdentifiers.CLIMBING_ROPE_8; // 4889, at 2764,9165
  const HOLE_ROPE_ID = ObjectIdentifiers.CLIMBING_ROPE_6; // 4728, where the hole under the crate comes out
  // The south-east bridge ladder climbs from the ground straight to plane 2,
  // where Ladders (one plane at a time) finds nothing above it.
  const BRIDGE_LADDER_BOTTOM_ID = ObjectIdentifiers.BAMBOO_LADDER; // 4743
  const BRIDGE_LADDER_TOP_ID = ObjectIdentifiers.BAMBOO_LADDER_2; // 4744
  const END_OF_BRIDGE_ID = ObjectIdentifiers.END_OF_BRIDGE; // 4745, "Jump off"
  // The hangar's exit pad: the device and the floor and corner pieces of its 3x3.
  const TELEPORTATION_DEVICE_IDS = new Set([
    ObjectIdentifiers.TELEPORTATION_DEVICE, // 4868
    ObjectIdentifiers.TELEPORTATION_DEVICE_2, // 4869
    ObjectIdentifiers.TELEPORTATION_DEVICE_3, // 4870
  ]);

  // Where those objects stand in the cache, so a claim only fires for the
  // object the player actually clicked and only from the plane it stands on.
  const TEMPLE_TRAPDOOR_TILE = new Location(2807, 2785, 0);
  const DENTURE_DOORWAY_TILE = new Location(2764, 2764, 0);
  // The Bamboo Gate's two 2x1 leaves; live opens both and walks the monkey up x 2721.
  const BAMBOO_GATE_Y = 2766;
  const BAMBOO_GATE_X = 2721;
  const BAMBOO_GATE_CLOSED = [[4788, 2721, 2766, 10, 2], [4787, 2719, 2766, 10, 0]];
  const BAMBOO_GATE_OPEN = [[4790, 2722, 2766, 10, 2], [4789, 2719, 2766, 10, 0]];
  const BAMBOO_GATE_TICKS = 4;
  const BAMBOO_GATE_SOUND = 1684;
  const GATE_KRUK = NpcIdentifiers.KRUK; // 5257
  const GATE_LINE = "Open the gates! A monkey wishes to pass!";
  // The shipyard's double gate: the west side of x 2945.
  const SHIPYARD_GATE_X = 2945;
  const SHIPYARD_GATE_CLOSED = [[2438, 2945, 3041, 0, 0], [2439, 2945, 3042, 0, 0]];
  const SHIPYARD_GATE_OPEN = [[38848, 2945, 3041, 0, 0], [1566, 2944, 3041, 0, 3], [38848, 2945, 3042, 0, 0], [1565, 2943, 3041, 0, 3]];
  const SHIPYARD_GATE_TICKS = 2;
  const SHIPYARD_GATE_SOUND = 67;
  const TRAPDOOR_CLOSED = [[4879, 2807, 2785, 22, 2]];
  const TRAPDOOR_OPEN = [[4880, 2807, 2785, 22, 2]];
  const TRAPDOOR_TICKS = 100; // Ours: the recording left through it at once.
  const TRAPDOOR_SOUND = 62; // door_open
  const CRATE_SEARCH_TICKS = 3;
  const BLINDFOLD_ITEM = ItemIdentifiers.RIGHT_EYE_PATCH; // 1025, what live's box shows
  const CATLIKE_LANDING_ANIMATION = 1407;
  const LAUGH_ANIMATION = 861;
  const NO_ANIMATION = 856;
  const FURNACE_ANIMATION = 899;
  const FURNACE_SOUND = 2725;
  const AMULET_SPELL_LINE_END = "Now give me a moment.";
  const OOKS_SOUND = 1679;
  /**
   * The dentures' and the mould's crates (rsprox.com 317dacf489ae4a2db13f59e894d3a491 ticks 2130 and 2182, the mould's
   * also c083e0bca0444119b7e065a14d8b64d3 tick 2294); neither recording takes the spare controls.
   */
  const CRATE_SOUND = 2582;
  const ARROW_ITEM = ItemIdentifiers.IRON_ARROW_P_; // 885
  const COINS_PILE_ITEM = 1004; // the reward box's heap of coins
  const HOLE_TICKS = 8;
  const FALL_TEXT = "... and fall to the bottom of a very deep cavern!"; // Wiki, Transcript: Crate
  const ZOO_RELEASE_TICKS = 9;
  const CRATE_HOLE = Object.freeze({ low: 20, high: 190, share: 1 / 3 }); // Wiki: Crate (Temple of Marimbo Dungeon entrance)
  const TEMPLE_ROPE_TILE = new Location(2808, 9201, 0);
  const MOULD_ROOM_ROPE_TILE = new Location(2764, 9165, 0);
  const HOLE_ROPE_TILE = new Location(2798, 9169, 0);
  const WATCHTOWER_Y = 2766;
  const BRIDGE_LADDER_BOTTOM_TILE = new Location(2803, 2734, 0);
  const BRIDGE_LADDER_TOP_TILE = new Location(2803, 2734, 2);

  const JUNGLE_DEMON_NPC_ID = NpcIdentifiers.JUNGLE_DEMON; // 1443

  // Tiles (Quest Helper walkthrough; each checked walkable in the cache collision map).
  const HANGAR_LANDING = new Location(2393, 9892, 0);
  // Once the gliders have unfolded the hangar is another place on the map.
  const OPENED_HANGAR_LANDING = new Location(2649, 4516, 0);
  const PUZZLE_LANDING = new Location(2649, 4507, 0);
  const STRONGHOLD_LANDING = new Location(2395, 3500, 0);
  const CRASH_ISLAND_LANDING = new Location(2893, 2727, 0);
  const ATOLL_LANDING = new Location(2802, 2707, 0);
  const THRONE_ROOM = new Location(2802, 2762, 0);
  /** The entrance guard's doorway at 2801-2802,2757-2758, walked through along x 2802. */
  const THRONE_DOORWAY = Object.freeze({ x: 2802, inside: 2759, outside: 2756 });
  const ELDER_GUARD_PAGE = "Elder Guard";
  const MOULD_ROOM_LANDING = new Location(2802, 9167, 0);
  /**
   * Beside the trapdoor of the western and of the eastern building, whose tiles LostCity's 2004 rebuild lands on
   * (quest_mm.rs2). The cache names the ropes for them: mm_climbing_rope_bottom_western_warehouse and _eastern_warehouse.
   */
  const MOULD_HOUSE_LANDING = new Location(2749, 2767, 0);
  const HOLE_HOUSE_LANDING = new Location(2764, 2768, 0);
  const TEMPLE_DUNGEON_LANDING = new Location(2807, 9201, 0);
  const TEMPLE_SURFACE_LANDING = new Location(2807, 2784, 0);
  /**
   * Zooknock's and Bonzara's teleport out of the plantation: the Wiki (Bonzara) puts it in the north-west of the atoll,
   * in the jungle near snakes and spiders. Ours: no recording has it, so the tile is one amid that jungle's spawns.
   */
  const ATOLL_SURFACE_LANDING = new Location(2712, 2777, 0);
  const ZOO_PEN = new Location(2604, 3281, 0);
  const ZOO_OUTSIDE = new Location(2612, 3284, 0);
  /** The watchtower's two ladders at y 2766 climb past the middle plane. */
  const WATCHTOWER_LADDERS = new Map([
    [ObjectIdentifiers.BAMBOO_LADDER_5, { direction: "up", x: 2729, to: new Location(2730, 2766, 2) }], // 4774
    [ObjectIdentifiers.BAMBOO_LADDER_6, { direction: "up", x: 2713, to: new Location(2712, 2766, 2) }], // 4775
    [ObjectIdentifiers.BAMBOO_LADDER_7, { direction: "down", x: 2729, to: new Location(2730, 2766, 0) }], // 4776
    [ObjectIdentifiers.BAMBOO_LADDER_8, { direction: "down", x: 2713, to: new Location(2712, 2766, 0) }], // 4777
  ]);
  // Shortest Path's transport rows for the ladder, the bridge and the hangar exit.
  const BRIDGE_TOP_LANDING = new Location(2803, 2733, 2);
  const BRIDGE_BOTTOM_LANDING = new Location(2803, 2735, 0);
  const BRIDGE_JUMP_LANDING = new Location(2806, 2724, 0);
  // The wiki: "teleports player south of the Gnome Ball field between two bushes".
  const HANGAR_EXIT_LANDING = new Location(2393, 3466, 0);

  const ZOO_IDS = { minX: 2594, maxX: 2612, minY: 3272, maxY: 3286 };
  /** The floor of the monkeys' pen, which the zoo's visitors can't reach. */
  const ZOO_PEN_ZONES = [
    { minX: 2600, maxX: 2606, minY: 3278, maxY: 3282, levels: [0] },
    { minX: 2600, maxX: 2601, minY: 3275, maxY: 3277, levels: [0] },
  ];
  const WEST_VALLEY_ZONE = { minX: 2687, maxX: 2737, minY: 2745, maxY: 2766, levels: [0] };
  const HANGAR_ZONES = [
    { minX: 2380, maxX: 2406, minY: 9869, maxY: 9913, levels: [0] },
    { minX: 2635, maxX: 2662, minY: 4492, maxY: 4533, levels: [0] },
  ];

  // The minders walk outside the pen's fence, which has no gate; a caged player
  // talks to them through it.
  const MINDER_TALK_RANGE = 3;

  // The catch count each of Lumo's "after getting caught N times" lines plays at.
  const JAIL_COUNT_LINES = new Map([
    [5, "rDup8m"], [10, "rpSCo_"], [15, "2JIjG3"], [20, "KVGnoh"], [50, "k9jVap"], [100, "YoHOAf"],
  ]);

  const CHILD_WAIT_MS = 30000; // "enough time has passed" approximation
  const CHILD_CRYING_MS = 60000; // the recorded child cried for about 100 ticks
  const BANANAS_FOR_CHILD = 5;

  // The cache's option spellings for each climb direction. A bare "Climb" is
  // the ropes' only option and only leads up, so it counts as climbing up.
  const CLIMB_UP_OPTIONS = new Set([
    "climb-up", "climb up", "climb", "walk-up", "ascend", "top-floor",
  ]);
  const CLIMB_DOWN_OPTIONS = new Set([
    "climb-down", "climb down", "walk-down", "descend", "bottom-floor",
  ]);

  // ==========================================================================
  // Persisted attributes
  // ==========================================================================

  const DECLINED_ATTRIBUTE = "quest.monkey_madness_i.declined";
  const FOREMAN_MET_ATTRIBUTE = "quest.monkey_madness_i.foreman-met";
  const WAYDAR_CRASH_TALK_ATTRIBUTE = "quest.monkey_madness_i.waydar-crash";
  const LUMDO_TALKS_ATTRIBUTE = "quest.monkey_madness_i.lumdo-talks";
  const JAIL_STATE_ATTRIBUTE = "quest.monkey_madness_i.jail"; // 0 never, 1 jailed, 2 escaped
  const JAIL_COUNT_ATTRIBUTE = "quest.monkey_madness_i.jail-count"; // times caught
  const GARKOR_MET_ATTRIBUTE = "quest.monkey_madness_i.garkor-met";
  const GARKOR_ASKED_ATTRIBUTE = "quest.monkey_madness_i.garkor-asked";
  const GARKOR_DISGUISED_ATTRIBUTE = "quest.monkey_madness_i.garkor-disguised";
  const CHAPTER4_SEEN_ATTRIBUTE = "quest.monkey_madness_i.chapter4-seen";
  const SIGIL_GIVEN_ATTRIBUTE = "quest.monkey_madness_i.sigil-given";
  const SIGIL_USED_ATTRIBUTE = "quest.monkey_madness_i.sigil-used";
  const SHIPYARD_ENTERED_ATTRIBUTE = "monkey-madness-i:shipyard-entered";
  /** mm_main on the way through the report to Narnode: 7 once he believes it, 8 with the reward. */
  const REPORT_ATTRIBUTE = "monkey-madness-i:report";
  const KRUK_PERMISSION_ATTRIBUTE = "monkey-madness-i:kruk-permission";
  const DEMON_KILLED_ATTRIBUTE = "quest.monkey_madness_i.demon-killed";
  const ZOOKNOCK_MET_ATTRIBUTE = "quest.monkey_madness_i.zooknock-met";
  const MOULD_GIVEN_ATTRIBUTE = "quest.monkey_madness_i.mould-given";
  const DENTURES_GIVEN_ATTRIBUTE = "quest.monkey_madness_i.dentures-given";
  const BAR_GIVEN_ATTRIBUTE = "quest.monkey_madness_i.bar-given";
  const TALISMAN_GIVEN_ATTRIBUTE = "quest.monkey_madness_i.talisman-given";
  const REMAINS_GIVEN_ATTRIBUTE = "quest.monkey_madness_i.remains-given";
  const CHILD_TALKS_ATTRIBUTE = "quest.monkey_madness_i.child-talks";
  const CHILD_UNCLE_ATTRIBUTE = "quest.monkey_madness_i.child-uncle";
  const CHILD_WANTED_ATTRIBUTE = "quest.monkey_madness_i.child-wanted";
  const CHILD_BANANAS_AT_ATTRIBUTE = "quest.monkey_madness_i.child-bananas-at";
  const CHILD_TOY_GIVEN_ATTRIBUTE = "quest.monkey_madness_i.child-toy";
  const CHILD_TOY_LOST_AT_ATTRIBUTE = "quest.monkey_madness_i.child-toy-lost-at";
  const LUMO_TALKS_ATTRIBUTE = "quest.monkey_madness_i.lumo-talks";
  const MONKEY_CAPTURED_ATTRIBUTE = "quest.monkey_madness_i.monkey-captured";
  // Where the player stood when the Minder's capture started, until the cage is placed after his last line.
  const MINDER_CAGE_FROM_ATTRIBUTE = "quest.monkey_madness_i.minder-cage-from";
  const MINDER_TALKED_ATTRIBUTE = "quest.monkey_madness_i.minder-talked";
  // The transcript's last Minder line, the cage threat ends with it: the pen placement follows it (no action step exists).
  const MINDER_PAGE = "Monkey minder";
  /** The minder's answer in his introduction, which makes the next talk open on the menu. */
  const MINDER_INTRODUCED_LINE = "Yes, you wouldn't have.";
  const MINDER_LAST_LINE = "I must be imagining things ... monkeys can't talk.";
  const AWOWOGEI_MET_ATTRIBUTE = "quest.monkey_madness_i.awowogei-met";
  const MONKEY_DELIVERED_ATTRIBUTE = "quest.monkey_madness_i.monkey-delivered";
  const TRAINING_CLAIMED_ATTRIBUTE = "quest.monkey_madness_i.training-claimed";

  /**
   * What Zooknock's amulet is made of: the transcript's hand-over, and how he asks for what is missing, in
   * his order (Wiki, Transcript: Monkey Madness I; rsprox capture local 1003132, ticks 3131 and 3150).
   */
  const AMULET_PARTS = new Map([
    [GOLD_BAR_ITEM, {
      given: BAR_GIVEN_ATTRIBUTE, step: "FYkajk", text: "You hand Zooknock the gold bar.", order: 1, wanted: "the gold bar",
      variant: "chapter-2-monkey-amulet-using-the-gold-bar-on-zooknock",
    }],
    [MAMULET_MOULD_ITEM, {
      given: MOULD_GIVEN_ATTRIBUTE, step: "1f0YD3", text: "You hand Zooknock the monkey amulet mould.", order: 2, wanted: "the monkey amulet mould",
      variant: "chapter-2-monkey-amulet-using-the-monkey-amulet-mould-on-zooknock",
    }],
    [MONKEY_DENTURES_ITEM, {
      given: DENTURES_GIVEN_ATTRIBUTE, step: "2VHtUj", text: "You hand Zooknock the magical monkey dentures.", order: 3,
      wanted: "something to do with monkey speech",
      variant: "chapter-2-monkey-amulet-using-the-monkey-dentures-on-zooknock",
    }],
  ]);

  const PERSISTED_ATTRIBUTES = [
    DECLINED_ATTRIBUTE, FOREMAN_MET_ATTRIBUTE, WAYDAR_CRASH_TALK_ATTRIBUTE, LUMDO_TALKS_ATTRIBUTE,
    SHIPYARD_ENTERED_ATTRIBUTE, REPORT_ATTRIBUTE, KRUK_PERMISSION_ATTRIBUTE,
    JAIL_STATE_ATTRIBUTE, GARKOR_MET_ATTRIBUTE, GARKOR_ASKED_ATTRIBUTE,
    GARKOR_DISGUISED_ATTRIBUTE, CHAPTER4_SEEN_ATTRIBUTE, SIGIL_GIVEN_ATTRIBUTE,
    SIGIL_USED_ATTRIBUTE, DEMON_KILLED_ATTRIBUTE, ZOOKNOCK_MET_ATTRIBUTE,
    MOULD_GIVEN_ATTRIBUTE, DENTURES_GIVEN_ATTRIBUTE, BAR_GIVEN_ATTRIBUTE,
    TALISMAN_GIVEN_ATTRIBUTE, REMAINS_GIVEN_ATTRIBUTE,
    CHILD_TALKS_ATTRIBUTE, CHILD_UNCLE_ATTRIBUTE, CHILD_WANTED_ATTRIBUTE,
    CHILD_BANANAS_AT_ATTRIBUTE, CHILD_TOY_GIVEN_ATTRIBUTE, CHILD_TOY_LOST_AT_ATTRIBUTE,
    LUMO_TALKS_ATTRIBUTE, MONKEY_CAPTURED_ATTRIBUTE, AWOWOGEI_MET_ATTRIBUTE,
    MONKEY_DELIVERED_ATTRIBUTE, TRAINING_CLAIMED_ATTRIBUTE, MINDER_TALKED_ATTRIBUTE,
  ];

  /** Players whose first chapter plaque is due: Narnode's last line shows it. */
  const starting = new WeakSet();

  let quest;
  const DIRECTORY = "../monkeymadnessi";
  const { journalLines } = require(`${DIRECTORY}/Journal.MonkeyMadnessI`);
  const progress = require(`${DIRECTORY}/Progress.MonkeyMadnessI`)(api, gnomeOf);
  const scenes = require(`${DIRECTORY}/Scenes.MonkeyMadnessI`)(api, { hangar: PUZZLE_LANDING });
  const common = require(`${DIRECTORY}/Common.MonkeyMadnessI`)(api, { stageOf, atollStage: STAGE_ATOLL, questComplete });
  const spell = require(`${DIRECTORY}/Spell.MonkeyMadnessI`)(api, common);
  const exchanges = require("./Greegrees.MonkeyMadnessI")(api, {
    stageOf, setStage, startTranscript, talismanGiven: TALISMAN_GIVEN_ATTRIBUTE,
    remainsGiven: REMAINS_GIVEN_ATTRIBUTE, garkorAsked: player => flag(player, GARKOR_ASKED_ATTRIBUTE),
    chapterThree, spell,
  });
  const jail = require(`${DIRECTORY}/Jail.MonkeyMadnessI`)(api, common, { scenes: scenes.Scenes, woken });
  const guards = require(`${DIRECTORY}/Guards.MonkeyMadnessI`)(api, common, jail);
  const village = require(`${DIRECTORY}/Village.MonkeyMadnessI`)(api, common, {
    guards, jail, startTranscript, monkeyItem: MONKEY_ITEM, bananaItem: BANANA_ITEM,
  });
  require(`${DIRECTORY}/Dungeon.MonkeyMadnessI`)(api, common);
  const battle = require(`${DIRECTORY}/Battle.MonkeyMadnessI`)(api, common, {
    scenes, beaten: demonBeaten, dead: player => flag(player, DEMON_KILLED_ATTRIBUTE),
  });
  const usePlantationWay = require(`${DIRECTORY}/Plantation.MonkeyMadnessI`)(api, common, { scenes, returned: backOnPlatform });

  // ==========================================================================
  // Small state helpers
  // ==========================================================================

  function stageOf(player) {
    return quest.getStage(player);
  }

  function setStage(player, value) {
    if (quest.getStage(player) !== value) quest.setStage(player, value);
  }

  /** The live mm_main value for a saved stage (see the header). */
  function wireStage(stage, player) {
    if (stage >= STAGE_COMPLETE || stage === 0) return stage;
    if (stage === STAGE_STARTED) return flag(player, SHIPYARD_ENTERED_ATTRIBUTE) ? 2 : 1;
    if (stage < STAGE_ATOLL) return 2;
    if (stage === STAGE_ATOLL) return 3;
    if (flag(player, DEMON_KILLED_ATTRIBUTE)) return Math.max(6, attribute(player, REPORT_ATTRIBUTE));
    return flag(player, CHAPTER4_SEEN_ATTRIBUTE) ? 5 : 4;
  }

  /** Re-sends mm_main after a flag its wire value reads has changed. */
  function sendWireStage(player) {
    player.getPacketSender().sendConfig(VARP_MM_MAIN, quest.varpValue(stageOf(player), player));
  }

  /** Asks QuestRuntime whether another registered quest has completed. */
  function questComplete(player, key) {
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function otherQuestStage(player, key) {
    const request = { player, key, stage: null };
    api.emitCustomEvent("quest:get-stage", request);
    return Number.isFinite(request.stage) ? request.stage | 0 : 0;
  }

  function hasItem(player, itemId, amount = 1) {
    return player.getInventory().getAmount(itemId) >= amount;
  }

  function addItem(player, itemId, amount = 1) {
    player.getInventory().adds(itemId, amount);
  }

  function attribute(player, key) {
    return Number(player.getAttribute(key)) || 0;
  }

  function flag(player, key) {
    return player.getAttribute(key) === true;
  }

  function optionOf(event) {
    const actions = event.definition?.getActions?.() ?? [];
    return actions[event.clickType - 1] ?? null;
  }

  function monkeyForm(player) {
    return player.getEquipment().get(Equipment.WEAPON_SLOT)?.getId?.() === KARAMJAN_GREEGREE_ITEM;
  }

  function wearingSpeakAmulet(player) {
    return player.getEquipment().get(Equipment.AMULET_SLOT)?.getId?.() === MSPEAK_AMULET_ITEM;
  }

  function inZone(location, zone) {
    if (!location) return false;
    const z = location.getZ?.() ?? location.z ?? 0;
    if (zone.levels && !zone.levels.includes(z)) return false;
    return location.getX() >= zone.minX && location.getX() <= zone.maxX
      && location.getY() >= zone.minY && location.getY() <= zone.maxY;
  }

  function inHangar(player) {
    return HANGAR_ZONES.some((zone) => inZone(player.getLocation(), zone));
  }

  /** Caught by the minder and still in the pen: a teleport or a death gets a player out without him. */
  function isCaged(player) {
    return flag(player, MONKEY_CAPTURED_ATTRIBUTE) && ZOO_PEN_ZONES.some((zone) => inZone(player.getLocation(), zone));
  }

  function inArena(player) {
    return battle.isFighting(player) && battle.inRoom(player);
  }

  function onCrashIsland(player) {
    return player.getLocation().getX() >= 2850;
  }

  function gnomeOf(npcId) {
    if (NARNODE_IDS.has(npcId)) return "narnode";
    if (CARANOCK_IDS.has(npcId)) return "caranock";
    if (DAERO_IDS.has(npcId)) return "daero";
    if (WAYDAR_IDS.has(npcId)) return "waydar";
    if (LUMDO_IDS.has(npcId)) return "lumdo";
    if (GARKOR_IDS.has(npcId)) return "garkor";
    return ZOOKNOCK_IDS.has(npcId) ? "zooknock" : null;
  }

  function roomFor(player, message = "You don't have enough inventory space.") {
    if (player.getInventory().getFreeSlots() > 0) return true;
    player.sendMessage(message);
    return false;
  }

  // ==========================================================================
  // Variant selectors
  // ==========================================================================

  function selectNarnodeVariant({ npcId, player }) {
    if (!NARNODE_IDS.has(npcId)) return null;
    const stage = stageOf(player);
    // Monkey Madness II owns Narnode once it has started: yield so its later
    // selector can choose the active quest's transcript. (A startable MM2 is
    // offered by MM2's own Talk-to handler before any variant is chosen.)
    if (stage >= STAGE_COMPLETE && otherQuestStage(player, "monkey_madness_ii") > 0) return null;
    if (stage >= STAGE_COMPLETE) return { page: "King Narnode Shareen", variant: "after-monkey-madness-i" };
    if (stage >= STAGE_CHAPTERS) {
      return flag(player, DEMON_KILLED_ATTRIBUTE)
        ? "chapter-4-returning-to-king-narnode"
        : "chapter-1-talking-to-king-narnode-after-starting-the-quest";
    }
    if (stage >= STAGE_STARTED && !hasItem(player, GNOME_ROYAL_SEAL_ITEM)) {
      // The Wiki's section has no words ("missing", jVSc3d): its gap is the start page's seal box (lostSealSteps).
      return "chapter-1-talking-to-king-narnode-after-losing-the-royal-seal";
    }
    if (stage === 0) {
      return flag(player, DECLINED_ATTRIBUTE)
        ? "chapter-1-talking-to-king-narnode-again-after-previously-declining-to-help"
        : "chapter-1-talking-to-king-narnode-shareen";
    }
    if (stage === STAGE_SHIPYARD) {
      return "chapter-1-returning-to-king-narnode";
    }
    if (stage >= STAGE_DAERO) return "chapter-1-talking-to-king-narnode-after-starting-the-quest";
    return "chapter-1-talking-to-king-narnode-after-starting-the-quest";
  }

  function selectForemanVariant({ npcId }) {
    if (!FOREMAN_IDS.has(npcId)) return null;
    return "chapter-1-talking-to-the-foreman";
  }

  function selectShipyardWorkerVariant({ npcId, player }) {
    if (!SHIPYARD_WORKER_IDS.has(npcId)) return null;
    if (stageOf(player) === 0) return null; // gate-guard-during-the-grand-tree
    return { page: PAGE, variant: "chapter-1-trying-to-enter-the-ship-yard" };
  }

  function selectCaranockVariant({ npcId, player }) {
    if (!CARANOCK_IDS.has(npcId)) return null;
    const stage = stageOf(player);
    if (stage >= STAGE_COMPLETE) return { page: "G.L.O. Caranock", variant: "after-monkey-madness-i" };
    if (stage === STAGE_STARTED) {
      return "chapter-1-talking-to-g-l-o-caranock";
    }
    if (stage >= STAGE_SHIPYARD) return "chapter-1-talking-to-caranock-again";
    return null;
  }

  function selectDaeroVariant({ npcId, player }) {
    if (!DAERO_IDS.has(npcId)) return null;
    const stage = stageOf(player);
    if (stage >= STAGE_COMPLETE) return "post-quest-daero";
    const state = progress.at(player, "daero");
    if (stage >= STAGE_REINITIALISED && inHangar(player)) {
      if (state < 7) {
        return "chapter-1-the-underground-hangar-speaking-to-daero-in-the-underground-hangar-after-the-puzzle-is-complete";
      }
      return "chapter-1-speaking-to-waydar-after-solving-the-puzzle-talking-to-daero-again";
    }
    if (stage >= STAGE_REINITIALISED) {
      return "chapter-1-the-underground-hangar-talking-to-daero-outside-of-the-bunker";
    }
    if (stage >= STAGE_DAERO) {
      if (inHangar(player)) {
        if (state < 5) return "chapter-1-the-underground-hangar-speaking-to-daero-in-the-underground-hangar";
        return "chapter-1-the-underground-hangar-talking-to-daero-in-the-hangar-before-completing-the-puzzle";
      }
      return "chapter-1-the-underground-hangar-talking-to-daero-outside-of-the-bunker";
    }
    if (stage === STAGE_ORDERS) return "chapter-1-speaking-to-daero";
    return null;
  }

  function selectWaydarVariant({ npcId, player }) {
    if (!WAYDAR_IDS.has(npcId)) return null;
    const stage = stageOf(player);
    if (stage >= STAGE_COMPLETE) return { page: "Waydar", variant: inHangar(player) ? "standard-dialogue-after-travelling-to-crash-island-once" : "after-monkey-madness-i" };
    if (stage >= STAGE_REINITIALISED) {
      if (onCrashIsland(player)) {
        if (stage >= STAGE_ATOLL) return "chapter-2-talking-to-waydar-on-crash-island";
        if (!flag(player, WAYDAR_CRASH_TALK_ATTRIBUTE)) {
          return "chapter-1-landing-on-crash-island-speaking-to-waydar-on-crash-island";
        }
        return "chapter-1-landing-on-crash-island-returning-to-waydar-on-crash-island";
      }
      if (inHangar(player)) {
        if (stage >= STAGE_CRASH_ISLAND) return "chapter-2-talking-to-waydar-in-the-bunker";
        return progress.at(player, "daero") >= 7
          ? "chapter-1-speaking-to-waydar-after-solving-the-puzzle-travelling-with-waydar"
          : "chapter-1-speaking-to-waydar-after-solving-the-puzzle";
      }
      return null;
    }
    if (stage >= STAGE_DAERO) {
      if (inHangar(player)) {
        return progress.at(player, "daero") >= 5
          ? "chapter-1-the-underground-hangar-talking-to-waydar-before-completing-the-puzzle"
          : "chapter-1-the-underground-hangar-talking-to-waydar-before-daero";
      }
      return null;
    }
    return null;
  }

  function selectLumdoVariant({ npcId, player }) {
    if (!LUMDO_IDS.has(npcId)) return null;
    const stage = stageOf(player);
    if (stage >= STAGE_COMPLETE) {
      // Lumdo's own page has the post-quest boat ride; Travel and Talk-to both come here.
      return { page: "Lumdo", variant: onCrashIsland(player) ? "on-crash-island" : "on-ape-atoll" };
    }
    if (stage >= STAGE_ATOLL) {
      return onCrashIsland(player)
        ? "chapter-2-talking-to-lumbo-on-crash-island"
        : "chapter-2-talking-to-lumbo-on-ape-atoll";
    }
    if (stage >= STAGE_CRASH_ISLAND) {
      if (progress.at(player, "lumdo") < 3) {
        return progress.at(player, "lumdo") < 2 && attribute(player, LUMDO_TALKS_ATTRIBUTE) === 0
          ? "chapter-1-landing-on-crash-island-speaking-to-lumdo"
          : "chapter-1-landing-on-crash-island-talking-to-lumbo-again";
      }
      return "chapter-2-talking-to-lumbo-on-crash-island";
    }
    return null;
  }

  function selectGarkorVariant({ npcId, player }) {
    if (!GARKOR_IDS.has(npcId)) return null;
    const stage = stageOf(player);
    if (stage >= STAGE_COMPLETE) return { page: "Garkor", variant: "standard-dialogue-after-monkey-madness-i" };
    if (stage < STAGE_ATOLL) return null;
    if (flag(player, DEMON_KILLED_ATTRIBUTE)) return "chapter-4-talking-to-garkor-after-killing-the-jungle-demon";
    if (inArena(player)) return "chapter-4-talking-to-garkor-or-zooknock-during-the-final-battle";
    if (stage >= STAGE_CHAPTERS) {
      if (flag(player, SIGIL_GIVEN_ATTRIBUTE)) return "chapter-4-talking-to-garkor-again";
      if (flag(player, CHAPTER4_SEEN_ATTRIBUTE)) return "chapter-4";
      if (flag(player, MONKEY_DELIVERED_ATTRIBUTE)) {
        return "chapter-3-returning-to-garkor";
      }
      if (flag(player, GARKOR_DISGUISED_ATTRIBUTE)) {
        return "chapter-3-talking-to-garkor-again-after-showing-him-a-karamjam-monkey-disguise";
      }
      if (!flag(player, GARKOR_ASKED_ATTRIBUTE)) return "chapter-2-talking-to-garkor-again";
      if (monkeyForm(player)) {
        return "chapter-3-talking-to-garkor-while-disguised";
      }
      return "chapter-3-talking-to-garkor-while-not-disguised";
    }
    if (!flag(player, GARKOR_MET_ATTRIBUTE)) {
      return "chapter-2-talking-to-garkor";
    }
    if (!flag(player, GARKOR_ASKED_ATTRIBUTE)) return "chapter-2-talking-to-garkor-again";
    if (monkeyForm(player)) {
      return "chapter-3-talking-to-garkor-while-disguised";
    }
    return "chapter-2-talking-to-garkor-again";
  }

  function selectLumoVariant({ npcId, player }) {
    if (!LUMO_IDS.has(npcId)) return null;
    const stage = stageOf(player);
    if (stage >= STAGE_COMPLETE) return "post-quest-lumo";
    if (stage < STAGE_ATOLL) return null;
    const talks = attribute(player, LUMO_TALKS_ATTRIBUTE);
    player.setAttribute(LUMO_TALKS_ATTRIBUTE, talks + 1);
    return talks === 0 ? "chapter-2-talking-to-lumo" : "chapter-2-talking-to-lumo-again";
  }

  function selectZooknockVariant({ npcId, player }) {
    if (!ZOOKNOCK_IDS.has(npcId)) return null;
    if (exchanges.owns({ player, npcId }) && stageOf(player) >= STAGE_CHAPTERS) return "chapter-3-talking-to-zooknock";
    const stage = stageOf(player);
    if (stage >= STAGE_CHAPTERS) {
      if (flag(player, DEMON_KILLED_ATTRIBUTE)) return "chapter-4-talking-to-zooknock";
      if (inArena(player)) return "chapter-4-talking-to-garkor-or-zooknock-during-the-final-battle";
      return "chapter-3-talking-to-zooknock";
    }
    if (stage < STAGE_ATOLL) return null;
    if (!flag(player, ZOOKNOCK_MET_ATTRIBUTE)) {
      return "chapter-2-talking-to-zooknock";
    }
    if (!flag(player, GARKOR_ASKED_ATTRIBUTE)) {
      return "chapter-2-talking-to-zooknock-talking-to-zooknock-again-while-having-not-yet-talked-to-garkor";
    }
    return "chapter-2-talking-to-zooknock-talking-to-zooknock-again-after-talking-to-garkor";
  }

  function selectKaramVariant({ npcId, player }) {
    if (!KARAM_IDS.has(npcId)) return null;
    const stage = stageOf(player);
    if (stage >= STAGE_COMPLETE) return "post-quest-karam";
    if (stage >= STAGE_ATOLL) return "chapter-2-talking-to-karam";
    return null;
  }

  function selectKrukVariant({ npcId, player }) {
    if (!KRUK_IDS.has(npcId)) return null;
    if (flag(player, SIGIL_GIVEN_ATTRIBUTE)) return "chapter-3-talking-to-kruk-2";
    // The transcript answers the wrong monkey itself.
    if (stageOf(player) >= STAGE_CHAPTERS && flag(player, GARKOR_DISGUISED_ATTRIBUTE) && common.form(player)) {
      return "chapter-3-talking-to-kruk";
    }
    return "chapter-3-talking-to-kruk-early";
  }

  function selectElderGuardVariant({ npcId, player }) {
    if (!ELDER_GUARD_IDS.has(npcId)) return null;
    return stageOf(player) >= STAGE_CHAPTERS && monkeyForm(player)
      ? "chapter-3-talking-to-an-elder-guard"
      : "chapter-3-talking-to-an-elder-guard-early";
  }

  function childBananasTakenAt(player) {
    return attribute(player, CHILD_BANANAS_AT_ATTRIBUTE);
  }

  function childToyLostAt(player) {
    return attribute(player, CHILD_TOY_LOST_AT_ATTRIBUTE);
  }

  function selectMonkeyChildVariant({ npcId, player }) {
    if (!MONKEY_CHILD_IDS.has(npcId)) return null;
    if (stageOf(player) < STAGE_ATOLL) return null;
    if (!wearingSpeakAmulet(player)) return "chapter-2-monkey-talisman-talking-to-the-monkey-child-without-a-m-speak-amulet";
    if (!flag(player, CHILD_UNCLE_ATTRIBUTE)) {
      const talks = attribute(player, CHILD_TALKS_ATTRIBUTE);
      player.setAttribute(CHILD_TALKS_ATTRIBUTE, talks + 1);
      if (talks === 0) return "chapter-2-monkey-talisman-talking-to-the-monkey-child";
      return talks === 1
        ? "chapter-2-monkey-talisman-talking-to-the-monkey-child-again"
        : "chapter-2-monkey-talisman-talking-to-the-monkey-child-again-without-selecting-the-uncle-option";
    }
    if (!flag(player, CHILD_WANTED_ATTRIBUTE)) {
      return "chapter-2-monkey-talisman-talking-to-the-monkey-child-again-after-selecting-the-uncle-option";
    }
    const bananasAt = childBananasTakenAt(player);
    if (bananasAt === 0) {
      const bananas = player.getInventory().getAmount(BANANA_ITEM);
      if (bananas >= BANANAS_FOR_CHILD) return "chapter-2-monkey-talisman-talking-to-the-monkey-child-with-at-least-five-bananas";
      if (bananas > 0) return "chapter-2-monkey-talisman-talking-to-the-monkey-child-with-less-than-five-bananas";
      return "chapter-2-monkey-talisman-talking-to-the-monkey-child-without-any-bananas";
    }
    if (!flag(player, CHILD_TOY_GIVEN_ATTRIBUTE)) {
      return Date.now() - bananasAt < CHILD_WAIT_MS
        ? "chapter-2-monkey-talisman-talking-to-the-monkey-child-before-he-receives-the-toy"
        : "chapter-2-monkey-talisman-talking-to-the-monkey-child-after-he-receives-the-toy";
    }
    const lostAt = childToyLostAt(player);
    if (lostAt > 0 && Date.now() - lostAt < CHILD_CRYING_MS) {
      return "chapter-2-monkey-talisman-trying-to-talk-to-the-child-while-they-are-crying";
    }
    if (lostAt > 0) {
      return "chapter-2-monkey-talisman-if-enough-time-has-passed-or-the-player-has-logged-in-and-out-after-taking-the-toy";
    }
    return "chapter-2-monkey-talisman-if-the-player-has-previously-taken-a-toy-from-the-monkey-child";
  }

  function selectZooMonkeyVariant({ npcId, player }) {
    if (!ZOO_MONKEY_IDS.has(npcId)) return null;
    if (stageOf(player) < STAGE_CHAPTERS) return null;
    if (!isCaged(player)) return null;
    if (hasItem(player, MONKEY_ITEM)) return null;
    return "chapter-3-talking-to-a-monkey-in-the-cage";
  }

  function wasPutInZooCage(player, from) {
    if (player.isRegistered?.() !== true || player.getHitpoints?.() <= 0 || player.isDyingReturn?.()) return false;
    if (player.getPrivateArea?.()) return false;
    const current = player.getLocation?.();
    return current?.getX() === ZOO_PEN.getX() && current?.getY() === ZOO_PEN.getY()
      && current?.getZ() === ZOO_PEN.getZ()
      && (current.getX() !== from?.getX() || current.getY() !== from?.getY() || current.getZ() !== from?.getZ());
  }

  /**
   * Bunkwicket and Waymottin while the squad is on the atoll: the Wiki's chapter 2 lines ("Can't you see I'm busy?"),
   * not their pages' post-quest ones. Not in the recording, which never spoke to them.
   */
  function selectSquadVariant({ npcId, player }) {
    const waymottin = WAYMOTTIN_IDS.has(npcId);
    if (!waymottin && !BUNKWICKET_IDS.has(npcId)) return null;
    const stage = stageOf(player);
    if (stage < STAGE_ATOLL || stage >= STAGE_COMPLETE) return null;
    if (waymottin && stage >= STAGE_CHAPTERS && flag(player, SIGIL_GIVEN_ATTRIBUTE) && !hasItem(player, SQUAD_SIGIL_ITEM)) {
      return "chapter-4-talking-to-waymottin-without-a-sigil";
    }
    return "chapter-2-talking-to-bunkwicket-or-waymottin";
  }

  /** Muruwoi praises the visitor only once the captive monkey is delivered (the Wiki's two chapter 3 talks). */
  /**
   * A human at the zoo: the Monkey minder page's introduction the first time, its menu after that. The Wiki no longer
   * lists a during-quest menu (its two extra options, both refusals, were taken off the page) and no recording shows
   * one, so the quest plays the same menu. Greegree and cage talks are the quest's own (talkTo).
   */
  function selectMinderVariant({ npcId, player }) {
    if (!MONKEY_MINDER_IDS.has(npcId) || monkeyForm(player) || isCaged(player)) return null;
    if (!flag(player, MINDER_TALKED_ATTRIBUTE)) {
      return { page: MINDER_PAGE, variant: "standard-dialogue-if-the-player-has-not-talked-to-a-monkey-minder-before" };
    }
    return { page: MINDER_PAGE, variant: "standard-dialogue-if-the-player-has-talked-with-a-monkey-minder-before" };
  }

  function selectMuruwoiVariant({ npcId, player }) {
    if (!MURUWOI_IDS.has(npcId)) return null;
    if (stageOf(player) !== STAGE_CHAPTERS) return null;
    return flag(player, MONKEY_DELIVERED_ATTRIBUTE)
      ? "chapter-3-talking-to-muruwoi-after-bringing-awowogei-a-monkey"
      : "chapter-3-talking-to-muruwoi";
  }

  function selectGloughVariant({ npcId, player }) {
    if (!GLOUGH_IDS.has(npcId)) return null;
    const stage = stageOf(player);
    if (stage >= STAGE_COMPLETE) return "post-quest-glough";
    // He stands in his house in the Stronghold: once Daero has told of the panel, he sells the way round it (Wiki).
    if (stage === STAGE_DAERO && progress.at(player, "daero") >= 5) return "chapter-1-the-underground-hangar-talking-to-glough";
    return null;
  }

  function selectBonzaraVariant({ npcId }) {
    if (!BONZARA_IDS.has(npcId)) return null;
    return "chapter-4-talking-to-bonzara";
  }

  function selectCaradoVariant({ npcId, player }) {
    if (!CARADO_IDS.has(npcId)) return null;
    if (stageOf(player) < STAGE_COMPLETE) return null;
    // Monkey Madness II owns Carado once it has started, as with Narnode.
    if (otherQuestStage(player, "monkey_madness_ii") > 0) return null;
    return { page: PAGE, variant: "post-quest-carado" };
  }

  /** One selector so register() stays one line per hook. */
  function selectVariant(event) {
    return (
      selectNarnodeVariant(event)
      ?? selectForemanVariant(event)
      ?? selectShipyardWorkerVariant(event)
      ?? selectCaranockVariant(event)
      ?? selectDaeroVariant(event)
      ?? selectWaydarVariant(event)
      ?? selectLumdoVariant(event)
      ?? selectGarkorVariant(event)
      ?? selectLumoVariant(event)
      ?? selectZooknockVariant(event)
      ?? selectKaramVariant(event)
      ?? selectKrukVariant(event)
      ?? selectElderGuardVariant(event)
      ?? selectMonkeyChildVariant(event)
      ?? selectZooMonkeyVariant(event)
      ?? selectSquadVariant(event)
      ?? selectMuruwoiVariant(event)
      ?? selectMinderVariant(event)
      ?? selectGloughVariant(event)
      ?? selectBonzaraVariant(event)
      ?? selectCaradoVariant(event)
      ?? null
    );
  }

  // ==========================================================================
  // Condition answers
  // ==========================================================================

  function answerCondition(event) {
    const { player, stepId } = event;
    if (!DIALOGUE_NPC_IDS.has(event.npcId)) return null;
    switch (stepId) {
      case "--UmOz": // shipyard worker: no royal seal
      case "1_PS2g": // Lumdo: otherwise (no seal)
        return !hasItem(player, GNOME_ROYAL_SEAL_ITEM);
      case "hzCMP2": // shipyard worker: has the royal seal
      case "hVcRIB": // Lumdo: still has the royal seal
        return hasItem(player, GNOME_ROYAL_SEAL_ITEM);
      case "zRu1bI": { // foreman, first time (set on first resolution)
        if (flag(player, FOREMAN_MET_ATTRIBUTE)) return false;
        player.setAttribute(FOREMAN_MET_ATTRIBUTE, true);
        return true;
      }
      case "URAAQm": // Narnode: still has the orders
        return hasItem(player, NARNODES_ORDERS_ITEM);
      case "xEU-at": // Narnode: lost the orders
        return !hasItem(player, NARNODES_ORDERS_ITEM);
      case "o78CFE": // Daero: no orders
        return !hasItem(player, NARNODES_ORDERS_ITEM);
      case "ZHBiez": // Daero: has the orders
        return hasItem(player, NARNODES_ORDERS_ITEM);
      case "g8q_br": // Glough: under 200,000 coins
        return !hasItem(player, COINS_ITEM, GLOUGH_PRICE);
      case "LE1sym": // Glough: at least 200,000 coins
        return hasItem(player, COINS_ITEM, GLOUGH_PRICE);
      case "_hsne3": // Lumo: first time talking again
        return attribute(player, LUMO_TALKS_ATTRIBUTE) <= 2; // this talk is counted already
      case "OJ0Xrw": // Lumo: subsequent times
        return attribute(player, LUMO_TALKS_ATTRIBUTE) > 2;
      case "TRv5Yg": // Garkor: "I've lost the sigil.", offered only without one
        return !hasItem(player, SQUAD_SIGIL_ITEM);
      case "rDup8m": // caught 5/10/15/20/50/100 times (the sent-back page picks them)
      case "rpSCo_":
      case "2JIjG3":
      case "KVGnoh":
      case "k9jVap":
      case "YoHOAf":
        return JAIL_COUNT_LINES.get(attribute(player, JAIL_COUNT_ATTRIBUTE)) === stepId;
      case "FWuuCv": // Lumo's bingo: no dragon sq shield worn
        return player.getEquipment().get(Equipment.SHIELD_SLOT)?.getId?.() !== DRAGON_SQ_SHIELD_ITEM;
      case "AiCWc7": // Lumo's bingo: a dragon sq shield worn
        return player.getEquipment().get(Equipment.SHIELD_SLOT)?.getId?.() === DRAGON_SQ_SHIELD_ITEM;
      case "rcHC7i": // Zooknock: before talking to Garkor
        return !flag(player, GARKOR_ASKED_ATTRIBUTE);
      case "1hF4h6": // Zooknock: after talking to Garkor
        return flag(player, GARKOR_ASKED_ATTRIBUTE);
      case "aH18LQ": // Zooknock: has all monkeyspeak amulet items
        return flag(player, MOULD_GIVEN_ATTRIBUTE)
          && flag(player, DENTURES_GIVEN_ATTRIBUTE)
          && flag(player, BAR_GIVEN_ATTRIBUTE);
      case "KQRiu4": // Garkor: not transformed into a Karamjan monkey
      case "tcp8pc": // Kruk: transformed into the wrong monkey
        return !monkeyForm(player);
      case "CdRyEO": // Garkor: transformed into a Karamjan monkey
      case "XCc1uo": // Kruk: transformed into a Karamjan monkey
      case "0Uwg_-": // Awowogei: as a Karamjan monkey
        return monkeyForm(player);
      case "VcMNHp": { // sigil: first time (recorded here: the shake message comes before it)
        const first = !flag(player, SIGIL_USED_ATTRIBUTE);
        player.setAttribute(SIGIL_USED_ATTRIBUTE, true);
        return first;
      }
      case "pgN5Sw": // sigil: subsequent times
        return flag(player, SIGIL_USED_ATTRIBUTE);
      case "AYjoK1": // the player is male
        return player.getAppearance?.().isMale?.() !== false;
      case "c39yGh": // the player is female
        return player.getAppearance?.().isMale?.() === false;
      default:
        return null;
    }
  }

  // ==========================================================================
  // Transcript action handler
  // ==========================================================================

  // Message steps keep `handled` false so the transcript's own message still shows
  // (setting it suppresses the default sendMessage); action steps set it so the
  // runtime continues in one place.
  function handleAction(event) {
    const { player, stepId } = event;
    // The transcript's `end` after a cutscene's last line: the screen goes back to the player.
    if (event.step?.type === "end" && scenes.isPlaying(player)) scenes.finish(player);
    if (exchanges.action(event)) return;
    if (!DIALOGUE_NPC_IDS.has(event.npcId)) return;
    switch (stepId) {
      case "jVSc3d": // the lost seal's missing words: only the start page's box, nothing invented
        event.steps = lostSealSteps();
        return;
      case "AT80aC": // Narnode hands over a copy of the Royal Seal
        // The start was refused (a prerequisite quest is unfinished), so no seal.
        if (stageOf(player) < STAGE_STARTED) {
          event.handled = true;
          event.end = true;
          return;
        }
        progress.raise(player, "narnode", 3);
        if (hasItem(player, GNOME_ROYAL_SEAL_ITEM)) return;
        if (!roomFor(player)) {
          event.handled = true;
          event.end = true;
          return;
        }
        addItem(player, GNOME_ROYAL_SEAL_ITEM);
        event.box = { items: [GNOME_ROYAL_SEAL_ITEM] };
        return;
      case "hqZtM5": // the shipyard worker sees the seal
        event.box = { items: [GNOME_ROYAL_SEAL_ITEM] };
        return;
      case "JlE7Dh": // so does Lumdo
        event.box = { items: [GNOME_ROYAL_SEAL_ITEM] };
        return;
      case "69IlCI": // Narnode writes the orders
        progress.raise(player, "narnode", 7);
        return;
      case "1b-5vN": // Narnode hands over the handwritten orders
      case "g-Kuxc":
        if (!hasItem(player, NARNODES_ORDERS_ITEM)) {
          // Nothing moves on without them: the report can be given again (#4101).
          if (!roomFor(player, "You don't have enough inventory space to take the orders.")) {
            event.handled = true;
            event.end = true;
            return;
          }
          addItem(player, NARNODES_ORDERS_ITEM);
        }
        event.box = { items: [NARNODES_ORDERS_ITEM] };
        if (stageOf(player) === STAGE_SHIPYARD) setStage(player, STAGE_ORDERS);
        return;
      case "S_fRY7": // orders handed to Daero
        player.getInventory().deleteNumber(NARNODES_ORDERS_ITEM, 1);
        setStage(player, Math.max(STAGE_DAERO, stageOf(player)));
        progress.raise(player, "daero", 2);
        event.box = { items: [NARNODES_ORDERS_ITEM] };
        return;
      case "OG6tPM": // the blindfold
      case "Pe12xT":
      case "eVEcCN":
      case "bzFkUl":
        event.box = { items: [BLINDFOLD_ITEM] };
        return;
      case "XnjEtK": // blindfolded, transported to the hangar
      case "OnuJ6p":
      case "JSK0NB":
      case "ggX5ck": {
        event.handled = true;
        progress.raise(player, "daero", 4);
        const opened = stageOf(player) >= STAGE_REINITIALISED;
        trip(event, opened ? OPENED_HANGAR_LANDING : HANGAR_LANDING, opened ? { fadeInTicks: 5 } : {});
        return;
      }
      case "Jo0stw": // the crates
        event.box = { items: [SPARE_CONTROLS_ITEM] };
        return;
      // The crates ask "Do you wish to take one?" with the box's own No and Yes buttons (ticks 2126 and 2177).
      case "qzNzbK":
        event.box = { items: [MONKEY_DENTURES_ITEM], buttons: true };
        return;
      case "kRBNSq":
        event.box = { items: [MAMULET_MOULD_ITEM], buttons: true };
        return;
      case "wkgbIS":
        event.handled = true;
        takeOne(player, SPARE_CONTROLS_ITEM);
        return;
      case "K1x01y": // Yes on the mould crate
        event.handled = true;
        takeOne(player, MAMULET_MOULD_ITEM);
        return;
      case "7qrIPj": // Yes on the denture crate
        event.handled = true;
        takeOne(player, MONKEY_DENTURES_ITEM);
        return;
      case "7EU-SF": // "Meanwhile, far away in Karamja..."
        cutscene(event, "karamja", () => {
          if (stageOf(player) < STAGE_ATOLL) setStage(player, STAGE_ATOLL);
          progress.raise(player, "lumdo", 3);
        });
        return;
      case "LVBPKN": // the chapters' plaques come with the end of their cutscenes
      case "gHU3up":
      case "YejCF1":
      case "nkouBX": // and Waydar's flight with his last word
        event.handled = true;
        return;
      case "NP0anE": // "Somewhere far below the Ape Atoll..."
        cutscene(event, "alliance", () => {
          player.setAttribute(CHAPTER4_SEEN_ATTRIBUTE, true);
          sendWireStage(player);
        }, () => progress.raise(player, "garkor", 5));
        return;
      case "aogNZK": // Waydar flies the player back to the stronghold
        if (!talkMaySetOff(event)) return;
        event.handled = true;
        trip(event, STRONGHOLD_LANDING);
        return;
      case "MOs3FO": // after the quest, Waydar on Crash Island drops the player off near the Gnomeball pitch
        if (onCrashIsland(player) && talkMaySetOff(event)) scenes.travel(player, STRONGHOLD_LANDING);
        return;
      case "aWGUt5": // the archers' arrows
        event.box = { items: [ARROW_ITEM] };
        return;
      case "bMU8zc":
      case "Qqo-Tv":
      case "DnJPCU":
      case "-T1dZk":
        event.box = { statement: true };
        return;
      // Game messages live, not boxes (capture local 1003132: the child's crying, and the string, a filtered one).
      case "jZpa3c":
        player.setAttribute(CHILD_TOY_LOST_AT_ATTRIBUTE, Date.now());
        return;
      case "PBHrhE":
      case "z7Z7B0":
        return;
      case "D5FkX-": // into the hole under the crate
        event.box = { statement: true };
        event.after = () => dropIntoHole(player);
        return;
      case "bJv66b": // on all fours, or not
        event.box = { statement: true, delayTicks: HOLE_TICKS };
        if (fallen.has(player)) {
          event.text = FALL_TEXT;
        }
        return;
      case "1f0YD3": // hand Zooknock the mould
        handOver(player, MAMULET_MOULD_ITEM, MOULD_GIVEN_ATTRIBUTE);
        event.box = { items: [MAMULET_MOULD_ITEM] };
        return;
      case "2VHtUj": // the dentures
        handOver(player, MONKEY_DENTURES_ITEM, DENTURES_GIVEN_ATTRIBUTE);
        event.box = { items: [MONKEY_DENTURES_ITEM] };
        return;
      case "FYkajk": // the gold bar
        handOver(player, GOLD_BAR_ITEM, BAR_GIVEN_ATTRIBUTE);
        event.box = { items: [GOLD_BAR_ITEM] };
        return;
      case "URF9yW": // Zooknock returns the enchanted bar and the mould
        if (spell.justGiven(player)) event.box = { items: spell.justGiven(player) };
        else event.handled = true;
        return;
      case "RO3XS3": // "Uncle!"
        event.handled = true;
        player.performAnimation(new Animation(LAUGH_ANIMATION));
        return;
      case "QOZti5": // the child takes the bananas
        player.getInventory().deleteNumber(BANANA_ITEM, BANANAS_FOR_CHILD);
        player.setAttribute(CHILD_BANANAS_AT_ATTRIBUTE, Date.now());
        event.box = { items: [BANANA_ITEM] };
        return;
      case "795Rk5": // the child gives you a talisman
        if (!roomFor(player)) {
          event.handled = true;
          event.end = true;
          return;
        }
        player.setAttribute(CHILD_TOY_GIVEN_ATTRIBUTE, true);
        addItem(player, MONKEY_TALISMAN_ITEM);
        event.box = { items: [MONKEY_TALISMAN_ITEM] };
        return;
      case "VHxVxt": // another one, once he has been given another
        event.handled = true;
        if (!roomFor(player)) {
          event.end = true;
          return;
        }
        player.setAttribute(CHILD_TOY_LOST_AT_ATTRIBUTE, 0);
        player.setAttribute(CHILD_TOY_GIVEN_ATTRIBUTE, true);
        addItem(player, MONKEY_TALISMAN_ITEM);
        return;
      case "gcBtKl":
        event.box = { items: [MONKEY_TALISMAN_ITEM] };
        return;
      case "AhUbiz": // Kruk takes the envoy to Awowogei's throne room
        event.handled = true;
        player.setAttribute(KRUK_PERMISSION_ATTRIBUTE, true);
        trip(event, THRONE_ROOM, { arrived: () => player.sendMessage("Kruk escorts you to Awowogei.") });
        return;
      case "1ZViOR": // Garkor hands over the squad sigil
      case "5DPD9f": // and Waymottin another
        if (!hasItem(player, SQUAD_SIGIL_ITEM)) {
          if (!roomFor(player)) {
            event.handled = true;
            event.end = true;
            return;
          }
          addItem(player, SQUAD_SIGIL_ITEM);
        }
        player.setAttribute(SIGIL_GIVEN_ATTRIBUTE, true);
        event.box = { items: [SQUAD_SIGIL_ITEM] };
        return;
      case "vEetSW": // Yes to the sigil: a walk may have gone on while its question was open
        if (!sigilTeleports(player)) event.handled = event.end = true;
        return;
      case "HCYL75": // the sigil's teleport, the statue and the squad
        event.handled = true;
        event.wait = resume => battle.summon(player, resume);
        return;
      case "owLeUo": // Bonzara teleports the player to the surface
      case "44E_SM": // Zooknock teleports the player out of the plantation
        event.handled = true;
        trip(event, ATOLL_SURFACE_LANDING, { landed: () => battle.clear(player) });
        return;
      case "rB_S-V": // Lumo throws a seaweed stuffed monkey corpse (100 catches)
        giveReward(player, STUFFED_MONKEY_ITEM, 1);
        event.box = { items: [STUFFED_MONKEY_ITEM] };
        return;
      case "ofPN__": // Narnode sees the sigil
        event.box = { items: [SQUAD_SIGIL_ITEM] };
        return;
      case "sFrP6Y": // the coins and the diamonds
        setReport(player, 8);
        event.box = { items: [DIAMOND_ITEM, COINS_PILE_ITEM] };
        return;
      case "iKXnuQ": // "Congratulations! Quest complete!"
        event.handled = true;
        if (!quest.isComplete(player)) quest.complete(player);
        return;
      case "KpGxV1": // Daero training: strength and stamina
      case "2R3K5Y": // Daero training: attack and defence
        event.handled = true;
        grantTraining(player, stepId);
        return;
      default:
        return;
    }
  }

  /** Holds the conversation for a faded trip. */
  function trip(event, to, options = {}) {
    event.wait = (resume) => {
      const arrived = () => {
        options.arrived?.();
        resume();
      };
      if (!scenes.travel(event.player, to, { ...options, arrived })) resume();
    };
  }

  /** Holds the conversation until a cutscene's curtain is up; it lands the player where they stood. */
  function cutscene(event, name, landed, plaqued) {
    event.handled = true;
    const to = event.player.getLocation().clone();
    event.wait = (resume) => {
      if (!scenes.play(event.player, name, { to, resume, landed, plaqued })) resume();
    };
  }

  /** The second cutscene, from Zooknock's exchange: the first greegree opens chapter 3. */
  function chapterThree(event, landed) {
    const { player } = event;
    cutscene(event, "waydar", () => {
      landed();
      if (stageOf(player) < STAGE_CHAPTERS) setStage(player, STAGE_CHAPTERS);
      progress.raise(player, "zooknock", 6);
    });
  }

  function setReport(player, value) {
    if (attribute(player, REPORT_ATTRIBUTE) >= value) return;
    player.setAttribute(REPORT_ATTRIBUTE, value);
    sendWireStage(player);
  }

  /** One of each from the quest's crates (#6614). */
  function takeOne(player, itemId) {
    if (hasItem(player, itemId) || !roomFor(player)) return;
    addItem(player, itemId);
    if (itemId !== SPARE_CONTROLS_ITEM) common.sound(player, CRATE_SOUND);
  }

  function handOver(player, itemId, givenAttribute) {
    if (flag(player, givenAttribute) || !hasItem(player, itemId)) return;
    player.getInventory().deleteNumber(itemId, 1);
    player.setAttribute(givenAttribute, true);
  }

  function allGiven(player) {
    return flag(player, MOULD_GIVEN_ATTRIBUTE) && flag(player, DENTURES_GIVEN_ATTRIBUTE) && flag(player, BAR_GIVEN_ATTRIBUTE);
  }

  /** What the amulet's spell gives for the three parts. A player who logs out without the room gets it another time. */
  function giveEnchantedBar(player, leaving) {
    const items = [ENCHANTED_BAR_ITEM, MAMULET_MOULD_ITEM];
    if (!allGiven(player) || (leaving && player.getInventory().getFreeSlots() < items.length)) return null;
    for (const { given } of AMULET_PARTS.values()) player.setAttribute(given, false);
    for (const id of items) giveReward(player, id, 1);
    return items;
  }

  /**
   * Ours: a player who left before the amulet's spell, with all three parts handed over, gets it at the next talk or
   * the next part used on Zooknock.
   */
  function resumeAmuletSpell(event) {
    const { player, npcId } = event;
    if (event.handled || !allGiven(player) || !exchanges.owns(event)) return false;
    event.handled = true;
    startTranscript(api, player, npcId, PAGE, AMULET_PARTS.get(GOLD_BAR_ITEM).variant,
      (steps) => steps.filter(({ type }) => type === "condition"), event.npc ?? event.target);
    return true;
  }

  /** Players the drop hurt: their landing has no catlike words. */
  const fallen = new WeakSet();

  /** Through the crate's hole: safe by Agility, else a third of the current hitpoints (Wiki). */
  function dropIntoHole(player) {
    const { low, high, share } = CRATE_HOLE;
    const level = player.getSkillManager().getCurrentLevel(Skill.AGILITY);
    const chance = (Math.floor(low + (high - low) * (level - 1) / 98) + 1) / 256;
    const safe = Math.random() < chance;
    if (safe) fallen.delete(player);
    else fallen.add(player);
    scenes.travel(player, MOULD_ROOM_LANDING, { arrived: () => {
      if (safe) {
        // It repeats for over a minute by itself; live ends it two ticks in (rsprox.com
        // 317dacf489ae4a2db13f59e894d3a491, ticks 2160 to 2162).
        const landing = new Animation(CATLIKE_LANDING_ANIMATION);
        player.performAnimation(landing);
        TaskManager.submit(new CountdownTask(player, 2, () => player.cancelOwnedAnimation(landing)));
        return;
      }
      const damage = Math.floor(player.getHitpoints() * share);
      if (damage > 0) player.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, HitMask.RED)]);
    } });
  }

  function grantTraining(player, stepId) {
    if (stageOf(player) < STAGE_COMPLETE) return;
    if (flag(player, TRAINING_CLAIMED_ATTRIBUTE)) {
      // Ours: the Wiki keeps the option on Daero's menu and gives no words for a second claim.
      player.sendMessage("Daero has already trained you.");
      return;
    }
    player.setAttribute(TRAINING_CLAIMED_ATTRIBUTE, true);
    const skills = player.getSkillManager();
    // Completed without experience (a league quest pack): the training happens but pays nothing.
    if (quest.experienceWithheld(player)) {
      player.sendMessage("Several hours later...");
      setStage(player, STAGE_TRAINING);
      return;
    }
    if (stepId === "KpGxV1") {
      skills.addExperiences(Skill.STRENGTH, 35000);
      skills.addExperiences(Skill.HITPOINTS, 35000);
      skills.addExperiences(Skill.ATTACK, 20000);
      skills.addExperiences(Skill.DEFENCE, 20000);
    } else {
      skills.addExperiences(Skill.ATTACK, 35000);
      skills.addExperiences(Skill.DEFENCE, 35000);
      skills.addExperiences(Skill.STRENGTH, 20000);
      skills.addExperiences(Skill.HITPOINTS, 20000);
    }
    player.sendMessage("Several hours later...");
    setStage(player, STAGE_TRAINING);
  }

  // ==========================================================================
  // Choice / line handlers
  // ==========================================================================

  /** The start page's "Narnode hands you a copy of the Royal Seal." box (AT80aC). */
  function lostSealSteps() {
    const find = (steps) => {
      for (const step of steps ?? []) {
        if (step?.id === "AT80aC") return step;
        const inner = find(step?.steps) ?? (step?.options ?? []).map((option) => find(option.steps)).find(Boolean);
        if (inner) return inner;
      }
      return null;
    };
    const step = find(loadTranscripts(api)?.[PAGE]?.variants?.["chapter-1-talking-to-king-narnode-shareen"]);
    return step ? [step] : [];
  }

  /** The steps of the Monkey minder's usual menu option `text`, or null. */
  function minderAnswer(text) {
    const menu = loadTranscripts(api)?.[MINDER_PAGE]?.variants?.["standard-dialogue-if-the-player-has-talked-with-a-monkey-minder-before"];
    const options = menu?.find((step) => step?.type === "choice")?.options ?? [];
    const steps = options.find((option) => option.text === text)?.steps;
    return Array.isArray(steps) && steps.length ? steps : null;
  }

  function handleChoice(event) {
    exchanges.choice(event);
    const { player, npcId, option } = event;
    if (!DIALOGUE_NPC_IDS.has(npcId) && npcId !== AWOWOGEI_CHATHEAD_ID) return;
    if (MONKEY_MINDER_IDS.has(npcId)) {
      // The quest-time menu repeats his two usual questions without their answers: they are the minder page's own.
      const usual = minderAnswer(option);
      if (usual) event.steps = usual;
      return;
    }
    if (NARNODE_IDS.has(npcId) && option === "No.") {
      player.setAttribute(DECLINED_ATTRIBUTE, true);
      return;
    }
    if (GLOUGH_IDS.has(npcId) && option === "Ok then. You win again, Glough.") {
      if (!hasItem(player, COINS_ITEM, GLOUGH_PRICE)) return;
      player.getInventory().deleteNumber(COINS_ITEM, GLOUGH_PRICE);
      if (stageOf(player) < STAGE_REINITIALISED) setStage(player, STAGE_REINITIALISED);
      progress.raise(player, "daero", 6);
      player.sendMessage("Glough takes your coins and remotely reinitialises the hangar.");
      return;
    }
    if (!MONKEY_CHILD_IDS.has(npcId)) return;
    if (option === "Well I'll be a monkey's uncle!") player.setAttribute(CHILD_UNCLE_ATTRIBUTE, true);
    if (option === "How many bananas did Aunty want?") player.setAttribute(CHILD_WANTED_ATTRIBUTE, true);
  }

  /** The pen placement, once the capture conversation is over: the diary task as before, if the cage took. */
  function placeInCage(player, from) {
    player.setAttribute(MINDER_CAGE_FROM_ATTRIBUTE, null);
    player.performAnimation(new Animation(NO_ANIMATION));
    scenes.travel(player, ZOO_PEN, { fadeInTicks: 1, landed: () => {
      player.setAttribute(MONKEY_CAPTURED_ATTRIBUTE, true);
      if (!wasPutInZooCage(player, from)) return;
      api.emitCustomEvent("diary:task", {
        player,
        diary: "ardougne",
        task: "have-a-zookeeper-put-you-in-ardougne-zoo-s-monke",
      });
    } });
  }

  /** What happens as the player continues past a line; the conversation varbits are Progress's. */
  const LINE_EFFECTS = [
    { npcs: NARNODE_IDS, start: "Please report to me as soon as", run: (player) => {
      if (starting.delete(player)) scenes.plaque(player, 1);
    } },
    { npcs: NARNODE_IDS, start: "Well, now. It appears I cannot argue", run: (player) => setReport(player, 7) },
    { npcs: SHIPYARD_WORKER_IDS, start: "Tough.", run: (player) => {
      if (stageOf(player) !== STAGE_STARTED || !hasItem(player, GNOME_ROYAL_SEAL_ITEM)) return;
      player.setAttribute(SHIPYARD_ENTERED_ATTRIBUTE, true);
      sendWireStage(player);
    } },
    { npcs: SHIPYARD_WORKER_IDS, start: "Anyway. Please step inside", run: (player) => {
      player.setAttribute(SHIPYARD_ENTERED_ATTRIBUTE, true);
      if (player.getLocation().getX() < SHIPYARD_GATE_X) passShipyardGate(player);
    } },
    { npcs: CARANOCK_IDS, start: "I shall see personally to the decommission.", run: (player) => {
      if (stageOf(player) === STAGE_STARTED) setStage(player, STAGE_SHIPYARD);
    } },
    { npcs: WAYDAR_IDS, start: "I am not sure. We appear to have landed", run: (player) => {
      player.setAttribute(WAYDAR_CRASH_TALK_ATTRIBUTE, true);
    } },
    { npcs: WAYDAR_IDS, start: "As you wish.", run: (player, event) => {
      if (!maySetOff(player, placeOf(event))) return;
      if (onCrashIsland(player)) {
        if (stageOf(player) >= STAGE_ATOLL) scenes.travel(player, STRONGHOLD_LANDING);
        return;
      }
      if (!inHangar(player)) return;
      scenes.fly(player, CRASH_ISLAND_LANDING, { landed: () => {
        if (stageOf(player) < STAGE_CRASH_ISLAND) setStage(player, STAGE_CRASH_ISLAND);
      } });
    } },
    // Lumdo rows to whichever island the player is not on.
    { npcs: LUMDO_IDS, start: "As you wish.", run: (player, event) => {
      if (!maySetOff(player, placeOf(event))) return;
      scenes.travel(player, onCrashIsland(player) ? ATOLL_LANDING : CRASH_ISLAND_LANDING);
    } },
    { npcs: GARKOR_IDS, start: "Just go and find my squad mage, human.", run: (player) => {
      player.setAttribute(GARKOR_MET_ATTRIBUTE, true);
      player.setAttribute(GARKOR_ASKED_ATTRIBUTE, true);
    } },
    { npcs: GARKOR_IDS, start: "I need you now to seek audience with Awowogei.", run: (player) => {
      if (monkeyForm(player)) player.setAttribute(GARKOR_DISGUISED_ATTRIBUTE, true);
    } },
    { npcs: GARKOR_IDS, start: "Ready yourself, human", run: (player) => {
      player.setAttribute(SIGIL_USED_ATTRIBUTE, true);
      battle.unleash(player);
    } },
    { npcs: ZOOKNOCK_IDS, start: "I am Zooknock, the 10th squad mage.", run: (player) => {
      player.setAttribute(ZOOKNOCK_MET_ATTRIBUTE, true);
    } },
    { npcs: ZOO_MONKEY_IDS, start: "Ook!", run: (player) => {
      if (hasItem(player, MONKEY_ITEM) || !roomFor(player)) return;
      addItem(player, MONKEY_ITEM);
      common.sound(player, OOKS_SOUND);
      village.carry(player);
    } },
    { npcs: ELDER_GUARD_IDS, start: "As you wish.", run: passElderGuard },
    { npcs: new Set([AWOWOGEI_CHATHEAD_ID]), start: "Very well. I will be back later, with one", run: (player) => {
      player.setAttribute(AWOWOGEI_MET_ATTRIBUTE, true);
    } },
    { npcs: new Set([AWOWOGEI_CHATHEAD_ID]), start: "Yes, I have.", run: (player) => {
      if (!hasItem(player, MONKEY_ITEM)) return;
      player.getInventory().deleteNumber(MONKEY_ITEM, 1);
      player.setAttribute(MONKEY_DELIVERED_ATTRIBUTE, true);
    } },
  ];

  function handleLine(event) {
    exchanges.line(event);
    const { player, npcId, text } = event;
    if (!DIALOGUE_NPC_IDS.has(npcId) && npcId !== AWOWOGEI_CHATHEAD_ID && !SHIPYARD_WORKER_IDS.has(npcId)) return;
    const effect = LINE_EFFECTS.find(({ npcs, start }) => npcs.has(npcId) && text.startsWith(start));
    if (effect) progress.afterLine(event, () => effect.run(player, event));
    progress.line(event);
    if (MONKEY_MINDER_IDS.has(npcId)) handleMinderLine(event);
    if (ZOOKNOCK_IDS.has(npcId) && text.endsWith(AMULET_SPELL_LINE_END)) {
      event.pauseTicks = spell.ticks;
      progress.afterLine(event, () => spell.begin(player, event.npc, giveEnchantedBar));
    }
  }

  /** The cage comes after the Minder's last word, and the way out before the player's thanks. */
  function handleMinderLine(event) {
    const { player, text } = event;
    const from = player.getAttribute(MINDER_CAGE_FROM_ATTRIBUTE);
    if (text.startsWith(MINDER_INTRODUCED_LINE)) player.setAttribute(MINDER_TALKED_ATTRIBUTE, true);
    if (text === MINDER_LAST_LINE && from) progress.afterLine(event, () => placeInCage(player, from));
    if (!text.startsWith("Well, don't worry. We'll have you out of there") || !isCaged(player)) return;
    event.pauseTicks = ZOO_RELEASE_TICKS;
    progress.afterLine(event, () => {
      scenes.travel(player, ZOO_OUTSIDE, { fadeInTicks: 1, landed: () => player.setAttribute(MONKEY_CAPTURED_ATTRIBUTE, false) });
    });
  }

  function handleHook({ player, npcId, hook }) {
    if (hook !== "quest:monkey-madness-i:start") return;
    if (!NARNODE_IDS.has(npcId)) return;
    if (quest.getStage(player) !== 0) return;
    // The wiki's requirement list: Narnode only asks a player who has finished
    // The Grand Tree and Tree Gnome Village.
    if (!PREREQUISITE_QUESTS.every((key) => questComplete(player, key))) {
      player.sendMessage("You need to have completed The Grand Tree and Tree Gnome Village before Narnode can ask for your help.");
      return;
    }
    quest.setStage(player, STAGE_STARTED);
    // With mm_main 0 -> 1 (capture local 1003132, tick 319).
    player.sendMessage(questStartMessage(player, PAGE));
    starting.add(player);
  }

  // ==========================================================================
  // Items
  // ==========================================================================

  /** The banana reaction, cut before the handover line and the "Here you go." that claims it. */
  function bananaReactionSteps(steps) {
    const handover = steps.findIndex((step) => step.text === "You give the banana to King Awowogei.");
    return handover > 0 ? steps.slice(0, handover - 1) : steps;
  }

  function handleItemOnNpc(event) {
    const { player, npcId, itemId } = event;
    if (event.handled) return;
    // Showing Awowogei the big banana earns his fascinated tale (Transcript:Awowogei).
    // Reaction only: the transcript ends with him taking the banana (a Tombs of
    // Amascut exchange), which this does not do, so the talk stops before the handover.
    if ((npcId === NpcIdentifiers.AWOWOGEI || npcId === AWOWOGEI_CHATHEAD_ID) && itemId === ItemIdentifiers.BIG_BANANA) {
      event.handled = startTranscript(api, player, npcId, "Awowogei", "using-a-big-banana-on-him", bananaReactionSteps, event.target) !== false;
      return;
    }
    if (!exchanges.owns(event)) return;
    if (exchanges.item(event)) return;
    if (!flag(player, GARKOR_ASKED_ATTRIBUTE)) return;
    const part = AMULET_PARTS.get(itemId);
    if (!part || resumeAmuletSpell(event)) return;
    event.handled = true;
    // In any order (#6614): the last of the three is followed by the spell, whichever it is.
    const others = [...AMULET_PARTS.values()].filter(({ given }) => given !== part.given && !flag(player, given));
    const last = others.length === 0;
    startTranscript(api, player, npcId, PAGE, last ? AMULET_PARTS.get(GOLD_BAR_ITEM).variant : part.variant, (steps) => {
      if (last) return [{ type: "message", id: part.step, text: part.text }, ...steps.slice(1)];
      // The gold bar's page names nothing: it is handed over last there.
      const spoken = steps.filter((step) => step.type !== "condition" && step.text !== undefined && !step.text.startsWith("We still need"));
      const wanted = others.sort((a, b) => a.order - b.order).map(({ wanted: name }) => name).join(" and ");
      return [...spoken, { npc: `We still need ${wanted}.` }];
    }, event.target);
  }

  /** The Monkey Child has no use for anything but his toy. */
  function handleItemOnChild(event) {
    const { player, npcId, itemId } = event;
    if (event.handled || !MONKEY_CHILD_IDS.has(npcId) || !flag(player, CHILD_UNCLE_ATTRIBUTE) || !wearingSpeakAmulet(player)) return;
    event.handled = true;
    const toy = itemId === MONKEY_TALISMAN_ITEM && flag(player, CHILD_TOY_GIVEN_ATTRIBUTE);
    if (toy) player.getInventory().deleteNumber(MONKEY_TALISMAN_ITEM, 1);
    startTranscript(api, player, npcId, PAGE, toy
      ? "chapter-2-monkey-talisman-using-the-toy-on-the-monkey-child"
      : "chapter-2-monkey-talisman-using-an-item-on-the-monkey-child", undefined, event.target);
  }

  function handleItemOnObject(event) {
    const { player, itemId, objectId } = event;
    // The throne object is how Awowogei is talked to here; showing the big banana works on it too.
    if (objectId === AWOWOGEI_OBJECT_ID && itemId === ItemIdentifiers.BIG_BANANA) {
      event.handled = startTranscript(api, player, AWOWOGEI_CHATHEAD_ID, "Awowogei", "using-a-big-banana-on-him", bananaReactionSteps, null) !== false;
      return;
    }
    if (itemId !== ENCHANTED_BAR_ITEM || !WALL_OF_FLAME_IDS.has(objectId)) return;
    event.handled = true;
    if (!hasItem(player, ENCHANTED_BAR_ITEM)) return;
    if (!hasItem(player, MAMULET_MOULD_ITEM)) {
      player.sendMessage("You need the monkey amulet mould to shape the gold."); // Ours
      return;
    }
    player.getInventory().deleteNumber(ENCHANTED_BAR_ITEM, 1);
    addItem(player, MSPEAK_AMULET_UNSTRUNG_ITEM);
    player.performAnimation(new Animation(FURNACE_ANIMATION));
    common.sound(player, FURNACE_SOUND);
    player.sendMessage("You smith the enchanted gold into an amulet.");
  }

  function handleItemOnItem(event) {
    const { player, usedItemId, usedWithItemId } = event;
    const isWool = usedItemId === BALL_OF_WOOL_ITEM && usedWithItemId === MSPEAK_AMULET_UNSTRUNG_ITEM;
    const isWoolReversed = usedWithItemId === BALL_OF_WOOL_ITEM && usedItemId === MSPEAK_AMULET_UNSTRUNG_ITEM;
    if (!isWool && !isWoolReversed) return;
    event.handled = true;
    if (!hasItem(player, BALL_OF_WOOL_ITEM) || !hasItem(player, MSPEAK_AMULET_UNSTRUNG_ITEM)) return;
    player.getInventory().deleteNumber(BALL_OF_WOOL_ITEM, 1);
    player.getInventory().deleteNumber(MSPEAK_AMULET_UNSTRUNG_ITEM, 1);
    addItem(player, MSPEAK_AMULET_ITEM);
    startTranscript(api, player, AWOWOGEI_CHATHEAD_ID, PAGE, "chapter-2-monkey-amulet-stringing-the-monkeyspeak-amulet");
  }

  /**
   * Core equips the sigil on a "Wear" before any item-action event fires, so the
   * prompt is driven from the equip gate instead: block the equip, play the
   * shake/teleport transcript (its "Yes." path spawns the demon and moves the
   * player). After the demon is dead the sigil no longer teleports, so the wear
   * goes through. Left-click/first-action wear still arrives via handleItemAction.
   */
  /** Wiki Monkey (Monkey Madness I), rev15381016: the zoo monkey cannot be banked.
   * Deposit-only: legacy banked monkeys may still be withdrawn; no saved history is changed.
   */
  function refuseMonkeyBanking(event) {
    if (event.item?.getId?.() !== MONKEY_ITEM) return;
    event.allow = false;
    if (event.quiet) return;
    const items = event.bulk && Number.isInteger(event.slot) ? event.container?.getItems?.() : null;
    if (items?.slice(0, event.slot).some((item) => item?.getId?.() === MONKEY_ITEM)) return;
    // Ours: the existing generic unbankable-item refusal, not a recorded Monkey-specific line.
    event.player.sendMessage("A magical force prevents you from banking this item!");
  }

  /** Wiki Monkey (Monkey Madness I): "Using any form of teleportation will cause the monkey to
   * vanish." The zoo monkeys hand out another while the quest still needs one. */
  function loseMonkeyOnTeleport({ player }) {
    const inventory = player.getInventory();
    const carried = inventory.getAmount(MONKEY_ITEM);
    if (carried > 0) inventory.deleteNumber(MONKEY_ITEM, carried);
  }

  function handleCanEquip(event) {
    if (event.item?.getId?.() !== SQUAD_SIGIL_ITEM || flag(event.player, DEMON_KILLED_ATTRIBUTE)) return;
    event.allow = false;
    wearSigil(event.player);
  }

  function handleItemAction(event) {
    const { player, itemId, option } = event;
    if (itemId === MONKEY_ITEM && village.monkeyOption(player, option)) {
      event.handled = true;
      return;
    }
    if (itemId !== SQUAD_SIGIL_ITEM || option !== "Wear" || flag(player, DEMON_KILLED_ATTRIBUTE)) return;
    event.handled = true;
    wearSigil(player);
  }

  /**
   * Whether the sigil may take the player from where they stand; a refusal is told. It is a teleport the player
   * chooses, so the teleport rules hold. Wiki (10th squad sigil): anywhere in the Wilderness it only answers with
   * its own line. That is the Wilderness itself: on a PvP world the rest of the map is attackable too.
   */
  function sigilTeleports(player) {
    if (scenes.isPlaying(player) || battle.isFighting(player) || jail.isCaught(player)) return false;
    if (api.core.Wilderness.isGeographicPvp(player.getLocation())) {
      player.sendMessage("You cannot teleport out of the Wilderness using the sigil.");
      return false;
    }
    return api.core.TeleportHandler.checkReqs(player, battle.landing);
  }

  /** The sigil stays in the pack and calls the squad (Wiki). */
  function wearSigil(player) {
    if (stageOf(player) < STAGE_CHAPTERS || !flag(player, SIGIL_GIVEN_ATTRIBUTE)) {
      player.sendMessage("You are not ready to use the sigil.");
      return;
    }
    if (!sigilTeleports(player)) return;
    api.core.TeleportHandler.confirm(player, battle.landing,
      () => startTranscript(api, player, GARKOR_CHATHEAD_ID, PAGE, "chapter-4-equipping-the-sigil"));
  }

  // ==========================================================================
  // Objects
  // ==========================================================================

  function handleObjectInteraction(event) {
    const { player } = event;
    const objectId = event.objectId;
    const option = optionOf(event);

    if (objectId === AWOWOGEI_OBJECT_ID && option === "Talk-to") {
      // Monkey Madness II says when it owns the throne talk; yield without
      // claiming it so MM2's object handler answers.
      const request = { player, owned: false };
      api.emitCustomEvent("monkey-madness-ii:awowogei-ownership", request);
      if (request.owned) return;
      event.handled = true;
      talkAwowogei(player);
      return;
    }
    if (usePlantationWay(player, objectId, event.location)) {
      event.handled = true;
      return;
    }
    if (JAIL_DOOR_IDS.has(objectId) && option === "Pick-lock") {
      event.handled = true;
      jail.pickLock(player, event.location);
      return;
    }
    if (objectId === REINITIALISATION_PANEL_ID && option === "Operate") {
      event.handled = true;
      if (stageOf(player) < STAGE_DAERO) return;
      if (progress.at(player, "daero") < 5) {
        startTranscript(api, player, CRATE_CHATHEAD_ID, PAGE, "chapter-1-the-underground-hangar-interacting-with-the-panel-before-being-tasked-with-aligning-it");
        return;
      }
      if (stageOf(player) >= STAGE_REINITIALISED) {
        player.sendMessage("The reinitialisation has already been completed.");
        return;
      }
      puzzle.operate(player);
      return;
    }
    if (objectId === SPARE_CONTROLS_CRATE_ID && option === "Search") {
      event.handled = true;
      searchCrate(player, CRATE_CHATHEAD_ID, "chapter-1-the-underground-hangar-searching-the-crate-of-spare-controls");
      return;
    }
    if (objectId === DENTURES_CRATE_ID && option === "Search") {
      event.handled = true;
      searchCrate(player, DUNGEON_CHATHEAD_ID, "chapter-2-monkey-amulet-searching-the-denture-crate");
      return;
    }
    if (objectId === HOLE_CRATE_ID && option === "Search") {
      event.handled = true;
      searchCrate(player, DUNGEON_CHATHEAD_ID, "chapter-2-monkey-amulet-searching-the-crate-leading-to-the-area-with-the-mould");
      return;
    }
    if (objectId === MOULD_CRATE_ID && option === "Search") {
      event.handled = true;
      searchCrate(player, DUNGEON_CHATHEAD_ID, "chapter-2-monkey-amulet-searching-the-mould-crate");
      return;
    }
    if (BANANA_CRATE_IDS.has(objectId) && option === "Search") {
      event.handled = true;
      if (!roomFor(player)) return;
      addItem(player, BANANA_ITEM);
      player.sendMessage("You take a banana from the crate.");
      return;
    }
    if (BANANA_TREE_IDS.has(objectId) && option === "Search") {
      event.handled = true;
      village.pickBanana(player, objectId, event.location);
      return;
    }
    if (SHIPYARD_GATE_IDS.has(objectId) && option === "Open") {
      event.handled = true;
      enterShipyard(player);
      return;
    }
    if (BAMBOO_GATE_IDS.has(objectId) && option === "Open") {
      event.handled = true;
      passBambooGate(player);
      return;
    }
    if (objectId === END_OF_BRIDGE_ID && option === "Jump off") {
      event.handled = true;
      // A one-way drop from the bridge to the south-east of the island (wiki, End of bridge).
      player.moveTo(BRIDGE_JUMP_LANDING);
      return;
    }
    if (TELEPORTATION_DEVICE_IDS.has(objectId) && option === "Operate") {
      event.handled = true;
      // The hangar's exit (wiki, Teleportation Device).
      player.moveTo(HANGAR_EXIT_LANDING);
      return;
    }
    if (TEMPLE_TRAPDOOR_IDS.has(objectId) && (option === "Open" || option === "Climb-down")) {
      event.handled = true;
      useTrapdoor(player, objectId);
      return;
    }
    if (objectId === TEMPLE_ROPE_ID && option === "Climb") {
      event.handled = true;
      // The rope in the temple dungeon only leads up to the surface.
      climbTo({ player, object: event.object }, "ladders:climbUp", TEMPLE_SURFACE_LANDING);
      return;
    }
  }

  /** Every crate of the quest says it is searched and shows what it holds three ticks later. */
  function searchCrate(player, npcId, variant) {
    const from = player.getLocation().clone();
    player.sendMessage("You search the crate.");
    TaskManager.submit(new CountdownTask(player, CRATE_SEARCH_TICKS, () => {
      if (player.getLocation().equals(from)) startTranscript(api, player, npcId, PAGE, variant);
    }));
  }

  /** The archers leave a monkey alone and Kruk has the gates opened; they shoot a human down (Wiki). */
  function passBambooGate(player) {
    if (common.hunted(player)) {
      jail.knockOut(player);
      return;
    }
    const through = () => TaskManager.submit(new CountdownTask(player, 1, () => {
      const up = player.getLocation().getY() < BAMBOO_GATE_Y;
      common.openDoor("bamboo-gate", BAMBOO_GATE_CLOSED, BAMBOO_GATE_OPEN, BAMBOO_GATE_TICKS);
      common.sound(player, BAMBOO_GATE_SOUND);
      const step = up ? 1 : -1;
      const rows = [BAMBOO_GATE_Y - step, BAMBOO_GATE_Y, BAMBOO_GATE_Y + step].map(y => [BAMBOO_GATE_X, y]);
      const at = player.getLocation();
      common.walkHeld(player, at.getX() === BAMBOO_GATE_X ? rows.slice(1) : rows);
    }));
    // After the quest's sequel a human passes without Kruk's word for a monkey.
    if (!common.form(player)) return through();
    player.getDialogueManager().startDialogues(new DialogueChainBuilder()
      .add(new NpcDialogue(0, GATE_KRUK, GATE_LINE))
      .add(new ActionDialogue(1, { execute: () => {
        player.getPacketSender().sendInterfaceRemoval();
        through();
      } })));
  }

  /** The trapdoor opens first; then the way down is a faded trip. */
  function useTrapdoor(player, objectId) {
    if (objectId === TRAPDOOR_CLOSED[0][0]) {
      common.openDoor("temple-trapdoor", TRAPDOOR_CLOSED, TRAPDOOR_OPEN, TRAPDOOR_TICKS);
      common.sound(player, TRAPDOOR_SOUND);
      return;
    }
    scenes.travel(player, TEMPLE_DUNGEON_LANDING, { teleportTicks: 2 });
  }

  /**
   * Ladders asks who owns a climb before guessing. These objects have no
   * ladder at their far end (a trapdoor over a ledge, a rope to the surface, a
   * ladder whose plane below is solid, a ladder that skips a plane), so the
   * quest owns the click. The claim
   * is scoped to the object's own placement and to the direction the clicked
   * option names, and the climb itself is handed to the Ladders plugin with an
   * explicit destination, so it animates and walks the collision map.
   */
  function claimQuestClimb(request) {
    const { player, object } = request;
    const location = object?.getLocation?.();
    if (!player || !location) return;
    const direction = climbDirection(request);
    if (!direction) return;
    if (TEMPLE_TRAPDOOR_IDS.has(request.objectId) && atTile(location, TEMPLE_TRAPDOOR_TILE)) {
      if (direction !== "down") return;
      request.handled = true;
      useTrapdoor(player, request.objectId);
      return;
    }
    if (request.objectId === TEMPLE_ROPE_ID && atTile(location, TEMPLE_ROPE_TILE)) {
      if (direction !== "up") return;
      request.handled = true;
      climbTo(request, "ladders:climbUp", TEMPLE_SURFACE_LANDING);
      return;
    }
    if (request.objectId === MOULD_ROOM_ROPE_ID && atTile(location, MOULD_ROOM_ROPE_TILE)) {
      if (direction !== "up") return;
      request.handled = true;
      climbTo(request, "ladders:climbUp", MOULD_HOUSE_LANDING);
      return;
    }
    if (request.objectId === HOLE_ROPE_ID && atTile(location, HOLE_ROPE_TILE)) {
      if (direction !== "up") return;
      request.handled = true;
      climbTo(request, "ladders:climbUp", HOLE_HOUSE_LANDING);
      return;
    }
    const tower = WATCHTOWER_LADDERS.get(request.objectId);
    if (tower && location.getX() === tower.x && location.getY() === WATCHTOWER_Y) {
      if (direction !== tower.direction) return;
      request.handled = true;
      climbTo(request, direction === "up" ? "ladders:climbUp" : "ladders:climbDown", tower.to);
      return;
    }
    if (request.objectId === BRIDGE_LADDER_BOTTOM_ID && atTile(location, BRIDGE_LADDER_BOTTOM_TILE)) {
      if (direction !== "up") return;
      request.handled = true;
      climbTo(request, "ladders:climbUp", BRIDGE_TOP_LANDING);
      return;
    }
    if (request.objectId === BRIDGE_LADDER_TOP_ID && atTile(location, BRIDGE_LADDER_TOP_TILE)) {
      if (direction !== "down") return;
      request.handled = true;
      climbTo(request, "ladders:climbDown", BRIDGE_BOTTOM_LANDING);
    }
  }

  /** True when the clicked object stands on exactly this tile. */
  function atTile(location, tile) {
    return location.getX() === tile.getX()
      && location.getY() === tile.getY()
      && location.getZ() === tile.getZ();
  }

  /** The direction the clicked option names, read from the object's own options. */
  function climbDirection(request) {
    const actions = api.core.CacheDefinitions.getObject(request.objectId)?.actions ?? [];
    const option = String(actions[request.clickType - 1] ?? "").toLowerCase();
    if (CLIMB_DOWN_OPTIONS.has(option)) return "down";
    if (CLIMB_UP_OPTIONS.has(option)) return "up";
    return null;
  }

  /** Hands the climb to the Ladders plugin with the quest's destination. */
  function climbTo(request, event, destination) {
    api.emitCustomEvent(event, {
      player: request.player,
      object: request.object,
      destination,
    });
  }

  /** The Awowogei object's Talk-to, from the wiki page's chapter 3 variants. */
  function talkAwowogei(player) {
    if (stageOf(player) < STAGE_CHAPTERS) return;
    if (!flag(player, AWOWOGEI_MET_ATTRIBUTE)) {
      startTranscript(api, player, AWOWOGEI_CHATHEAD_ID, PAGE, "chapter-3-talking-to-awowogei");
      return;
    }
    if (flag(player, MONKEY_DELIVERED_ATTRIBUTE)) {
      startTranscript(api, player, AWOWOGEI_CHATHEAD_ID, PAGE, "chapter-3-talking-to-awowogei-again");
      return;
    }
    if (hasItem(player, MONKEY_ITEM)) {
      startTranscript(api, player, AWOWOGEI_CHATHEAD_ID, PAGE, "chapter-3-bringing-awowogei-a-monkey");
      return;
    }
    startTranscript(api, player, AWOWOGEI_CHATHEAD_ID, PAGE, "chapter-3-talking-to-awowogei-again-before-freeing-a-monkey");
  }

  // ==========================================================================
  // NPC interactions this quest owns (capture, re-issued orders)
  // ==========================================================================

  /** Drops the top-level `end` that splits Narnode's lost-orders conditions. */
  function dropTopLevelEnd(steps) {
    if (!Array.isArray(steps)) return steps;
    return steps.filter((step) => step?.type !== "end");
  }

  function handleNpcInteraction(event) {
    const { player, npcId } = event;
    const option = optionOf(event);
    if (option === "Travel"
      && (DAERO_IDS.has(npcId) || WAYDAR_IDS.has(npcId) || LUMDO_IDS.has(npcId))) {
      event.handled = true;
      // Daero's Travel in the hangar is only the "how do I leave" quip; in the
      // Grand Tree it, like Waydar's and Lumdo's, reuses the talk transcript,
      // whose "Yes" / "Yes, let's go." / "As you wish." lines do the moving.
      const choice = DAERO_IDS.has(npcId) && inHangar(player)
        ? "chapter-1-the-underground-hangar-selecting-travel-at-daero-when-in-the-hangar"
        : selectVariant({ player, npcId, npc: event.npc });
      const variant = typeof choice === "string" ? choice : choice?.variant;
      if (variant) {
        api.emitCustomEvent("npc-dialogue:start", { player, npc: event.npc, npcId, variant, handled: false });
      }
      return true;
    }
    if (option !== "Talk-to") return false;
    if (exchanges.talk(event) || resumeAmuletSpell(event)) return true;
    if (village.talk(event)) return true;
    if (ELDER_GUARD_IDS.has(npcId) && mayEnterThroneRoom(player)) {
      event.handled = true;
      if (npcId !== NpcIdentifiers.ELDER_GUARD_2) {
        startTranscript(api, player, npcId, ELDER_GUARD_PAGE, "standard-dialogue-corner-guard-at-awowogei");
        return true;
      }
      const way = inThroneRoom(player) ? "leave" : "enter";
      startTranscript(api, player, npcId, ELDER_GUARD_PAGE, "standard-dialogue-entrance-guard-at-awowogei",
        (steps) => steps.find(({ text }) => text?.includes(`wishes to ${way}`)).steps.filter(({ type }) => type !== "action"));
      return true;
    }

    if (NARNODE_IDS.has(npcId) && stageOf(player) === STAGE_ORDERS) {
      // The dump splits "still have the orders" / "lost the orders" with an END
      // between them; drop it so the lost-orders branch is reachable.
      event.handled = true;
      startTranscript(api, player, npcId, PAGE, "chapter-1-talking-to-king-narnode-again", dropTopLevelEnd);
      return true;
    }

    if (MONKEY_MINDER_IDS.has(npcId)) {
      // Any Minder talk starts from a clean slate: a capture abandoned before its last line leaves no pending placement.
      player.setAttribute(MINDER_CAGE_FROM_ATTRIBUTE, null);
      if (monkeyForm(player) && stageOf(player) >= STAGE_CHAPTERS
        && !isCaged(player) && inZone(player.getLocation(), ZOO_IDS)) {
        event.handled = true;
        // The captured flag is set when the player is placed in the pen (placeInCage), so an abandoned capture can be retried.
        // The cage comes after the Minder's last line (handleMinderCageLine), not before his speech.
        player.setAttribute(MINDER_CAGE_FROM_ATTRIBUTE, player.getLocation());
        startTranscript(api, player, npcId, PAGE, "chapter-3-getting-captured-by-the-monkey-minder");
        return true;
      }
      if (!monkeyForm(player) && isCaged(player)) {
        event.handled = true;
        startTranscript(api, player, npcId, PAGE, "chapter-3-escaping-the-cage");
        return true;
      }
    }
    return false;
  }

  /** Kruk's word gets an envoy past the Elder Guard from then on (Wiki, Elder Guard). */
  function mayEnterThroneRoom(player) {
    // After Monkey Madness II anybody may (Wiki); before it, a monkey with Kruk's word. A finished Monkey Madness I
    // stands for that word: one completed for the player (a league pack, ::quest) never had the talks that set it.
    if (questComplete(player, "monkey_madness_ii")) return true;
    return Boolean(common.form(player)) && wearingSpeakAmulet(player)
      && (flag(player, KRUK_PERMISSION_ATTRIBUTE) || flag(player, AWOWOGEI_MET_ATTRIBUTE) || questComplete(player, "monkey_madness_i"));
  }

  function inThroneRoom(player) {
    return player.getLocation().getY() >= THRONE_DOORWAY.inside;
  }

  /** The guard stands in the doorway; the player walks through it, one tile a tick. */
  function passElderGuard(player) {
    const { x, inside, outside } = THRONE_DOORWAY;
    const step = inThroneRoom(player) ? -1 : 1;
    const rows = step < 0 ? [inside, inside - 1, inside - 2, outside] : [outside, outside + 1, outside + 2, inside];
    const at = player.getLocation();
    const tiles = rows.map((y) => [x, y]);
    common.walkHeld(player, at.getX() === x && at.getY() === rows[0] ? tiles.slice(1) : tiles);
  }

  /** From inside the zoo pen the Monkey minder is reached across the fence. */
  function routeMinderTalk(request) {
    const { player, npcId } = request;
    if (!MONKEY_MINDER_IDS.has(npcId) || !isCaged(player)) return;
    request.range = Math.max(request.range ?? 1, MINDER_TALK_RANGE);
    request.ignoreProjectileClip = true;
  }

  // ==========================================================================
  // Doors, zones, death, login
  // ==========================================================================

  /** The gate guard's conversation; his last line lets the player in. Inside the yard it just opens. */
  function enterShipyard(player) {
    if (player.getLocation().getX() >= SHIPYARD_GATE_X || flag(player, SHIPYARD_ENTERED_ATTRIBUTE)) {
      passShipyardGate(player);
      return;
    }
    startTranscript(api, player, NpcIdentifiers.SHIPYARD_WORKER, PAGE, "chapter-1-trying-to-enter-the-ship-yard");
  }

  function passShipyardGate(player) {
    const at = player.getLocation();
    const inside = at.getX() >= SHIPYARD_GATE_X;
    const row = Math.min(3042, Math.max(3041, at.getY()));
    const near = [inside ? SHIPYARD_GATE_X : SHIPYARD_GATE_X - 1, row];
    const far = [inside ? SHIPYARD_GATE_X - 1 : SHIPYARD_GATE_X, row];
    common.openDoor("shipyard", SHIPYARD_GATE_CLOSED, SHIPYARD_GATE_OPEN, SHIPYARD_GATE_TICKS);
    common.sound(player, SHIPYARD_GATE_SOUND);
    common.walkHeld(player, at.getX() === near[0] && at.getY() === near[1] ? [far] : [near, far]);
  }

  function isAt(location, tile) {
    return location?.x === tile.getX() && location?.y === tile.getY() && (location?.z ?? 0) === tile.getZ();
  }

  function handleDoorToggle(request) {
    const { player, objectId, location } = request;
    if (usePlantationWay(player, objectId, location)) {
      request.handled = true;
      return;
    }
    // Doors treats every "Trapdoor" as a door leaf and would swap in the open
    // trapdoor a tile off, out of reach; the plugin's own Open drops the player
    // into the temple dungeon instead.
    if (TEMPLE_TRAPDOOR_IDS.has(objectId) && isAt(location, TEMPLE_TRAPDOOR_TILE)) {
      request.handled = true;
      useTrapdoor(player, objectId);
      return;
    }
    // The live doorway opens both ways (Shortest Path's transport row for 4710).
    if (objectId === DENTURE_DOORWAY_ID && isAt(location, DENTURE_DOORWAY_TILE)) {
      request.handled = true;
      village.passDoor(player);
      return;
    }
    if (!SHIPYARD_GATE_IDS.has(objectId)) return;
    // The shared Doors plugin may or may not pair these gate leaves; this plugin
    // owns the conversation and the passage either way.
    enterShipyard(player);
    request.handled = true;
  }

  /**
   * The sent-back page's random block ends every option, so its "after getting
   * caught N times" conditions are never reached as exported: play the matching
   * count's condition on its own, otherwise the random block.
   */
  function sentBackSteps(player) {
    const countStep = JAIL_COUNT_LINES.get(attribute(player, JAIL_COUNT_ATTRIBUTE));
    return (steps) => steps.filter((step) => (countStep ? step.id === countStep : step.type === "random"));
  }

  /** In the cell, awake: what hit them, and the gnomes' welcome the first time or their chatter after. */
  function woken(player, blow) {
    // Saves from before the count record their one jailing in the jail state only.
    const before = attribute(player, JAIL_COUNT_ATTRIBUTE) || (attribute(player, JAIL_STATE_ATTRIBUTE) > 0 ? 1 : 0);
    const caught = before + 1;
    player.setAttribute(JAIL_COUNT_ATTRIBUTE, caught);
    if (blow?.poison) jail.poison(player);
    const box = !blow ? []
      : [{ type: "message", id: blow.item ? "aWGUt5" : "bMU8zc", text: blow.text }];
    // The squad's three are gone once the sigil has called them out.
    if (flag(player, DEMON_KILLED_ATTRIBUTE) && box.length === 0) return;
    if (flag(player, DEMON_KILLED_ATTRIBUTE)) {
      startTranscript(api, player, NpcIdentifiers.LUMO_3, PAGE, "chapter-2-approaching-the-bamboo-gate", () => box);
      return;
    }
    if (caught === 1) {
      startTranscript(api, player, NpcIdentifiers.LUMO_3, PAGE, "chapter-2-approaching-the-bamboo-gate",
        (steps) => [...box, ...steps.filter((step) => step.type !== "message")]);
      return;
    }
    const chatter = sentBackSteps(player);
    startTranscript(api, player, NpcIdentifiers.LUMO_3, PAGE, "chapter-2-getting-sent-back-to-jail",
      (steps) => [...box, ...chatter(steps)]);
  }

  function handleJailZone({ player }) {
    if (common.hunted(player) && !scenes.isPlaying(player)) jail.knockOut(player);
  }

  function demonBeaten(player) {
    if (stageOf(player) >= STAGE_COMPLETE) return;
    player.setAttribute(DEMON_KILLED_ATTRIBUTE, true);
    sendWireStage(player);
  }

  function handleLogin({ player }) {
    // Saves from before the varbits followed the conversations.
    const stage = stageOf(player);
    if (stage >= STAGE_REINITIALISED) progress.raise(player, "daero", 6);
    if (stage >= STAGE_ATOLL) progress.raise(player, "lumdo", 3);
    if (flag(player, SIGIL_GIVEN_ATTRIBUTE)) progress.raise(player, "garkor", 6);
    progress.sync(player);
    // The child has cheered up by the time anyone logs in again.
    if (childToyLostAt(player) > 0) player.setAttribute(CHILD_TOY_LOST_AT_ATTRIBUTE, 1);
    // Owner-only NPCs don't outlive a logout: back in the arena, the squad (and the demon, if it
    // lives) are summoned again, so Zooknock can still send the player out.
    if (stage === STAGE_CHAPTERS && flag(player, SIGIL_USED_ATTRIBUTE)) battle.resume(player);
    // Completed by a game mode from inside the arena, which has no way out of its own: where Zooknock would send them.
    if (stage >= STAGE_COMPLETE && battle.inRoom(player)) player.moveTo(ATOLL_SURFACE_LANDING.clone());
  }

  /** Back on the platform from below: a demon still alive is fought on; after it, the gnomes are gone (Wiki, Bonzara). */
  function backOnPlatform(player) {
    if (stageOf(player) !== STAGE_CHAPTERS || !flag(player, SIGIL_USED_ATTRIBUTE)) return;
    if (!flag(player, DEMON_KILLED_ATTRIBUTE)) battle.resume(player);
  }

  function handleBootstrap({ player }) {
    progress.sync(player);
  }

  // ==========================================================================
  // Rewards
  // ==========================================================================

  /**
   * Reward extras use the engine's drop-at-reward-tile overflow, never a
   * pending bag: a full inventory drops them at the player's feet instead of
   * swallowing them (the same pattern Waterfall Quest uses).
   */
  function giveReward(player, itemId, amount) {
    const inventory = player.getInventory();
    if (ItemDefinition.forId(itemId)?.isStackable?.()) {
      inventory.forceAdd(player, new Item(itemId, amount));
      return;
    }
    for (let i = 0; i < amount; i++) inventory.forceAdd(player, new Item(itemId, 1));
  }

  function grantReward(player) {
    // registerQuest adds the rewardItemId coin; top the stack up to 10,000 and
    // add the three diamonds the transcript mentions.
    giveReward(player, COINS_ITEM, 9999);
    giveReward(player, DIAMOND_ITEM, 3);
  }

  function buildJournal(player, handle) {
    const given = exchanges.given(player);
    return journalLines({
      stage: handle.getStage(player),
      garkorMet: flag(player, GARKOR_MET_ATTRIBUTE),
      zooknockMet: flag(player, ZOOKNOCK_MET_ATTRIBUTE),
      barGiven: flag(player, BAR_GIVEN_ATTRIBUTE),
      mouldGiven: flag(player, MOULD_GIVEN_ATTRIBUTE),
      denturesGiven: flag(player, DENTURES_GIVEN_ATTRIBUTE),
      enchantedBar: hasItem(player, ENCHANTED_BAR_ITEM),
      unstrungAmulet: hasItem(player, MSPEAK_AMULET_UNSTRUNG_ITEM),
      amulet: wearingSpeakAmulet(player) || hasItem(player, MSPEAK_AMULET_ITEM),
      talisman: hasItem(player, MONKEY_TALISMAN_ITEM),
      talismanGiven: given.talisman,
      remainsGiven: given.remains,
      jailed: attribute(player, JAIL_STATE_ATTRIBUTE) === 1,
      garkorDisguised: flag(player, GARKOR_DISGUISED_ATTRIBUTE),
      awowogeiMet: flag(player, AWOWOGEI_MET_ATTRIBUTE),
      monkeyCarried: hasItem(player, MONKEY_ITEM),
      monkeyDelivered: flag(player, MONKEY_DELIVERED_ATTRIBUTE),
      sigilGiven: flag(player, SIGIL_GIVEN_ATTRIBUTE),
      demonSlain: flag(player, DEMON_KILLED_ATTRIBUTE),
    });
  }

  // ==========================================================================
  // Wiring
  // ==========================================================================

  for (const attributeKey of PERSISTED_ATTRIBUTES) api.persistAttribute(attributeKey);
  api.persistAttribute(JAIL_COUNT_ATTRIBUTE, 0);

  quest = registerQuest(api, {
    combatNpcIds: () => [JUNGLE_DEMON_NPC_ID],
    key: "monkey_madness_i",
    name: "Monkey Madness I",
    varpId: VARP_MM_MAIN,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    varpValue: wireStage,
    questPoints: 3,
    xpRewards: [],
    rewardItemId: COINS_ITEM,
    // The scroll as both whole-quest recordings have it (rsprox.com 317dacf489ae4a2db13f59e894d3a491 tick 9350 and
    // c083e0bca0444119b7e065a14d8b64d3 tick 9760).
    scrollItemId: MONKEY_ITEM,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    rewardText: ["3 Quest Points", "Access to Ape Atoll", "10,000 Coins", "3 Diamonds", "Access to Daero's Training"],
    buildJournal,
    journalAsSent: true,
    onReward: grantReward,
  });

  /** The last piece slid home: the gliders unfold and the player is left in the opened hangar. */
  function puzzleSolved(player) {
    if (stageOf(player) < STAGE_REINITIALISED) setStage(player, STAGE_REINITIALISED);
    if (!scenes.unfoldGliders(player, () => progress.raise(player, "daero", 6))) progress.raise(player, "daero", 6);
  }
  const puzzle = require("./Puzzle.MonkeyMadnessI")(api, { onSolved: puzzleSolved, isActive: player => stageOf(player) < STAGE_REINITIALISED });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:hook", handleHook);
  api.onCustomEvent("door:toggle", handleDoorToggle);
  api.onCustomEvent("ladders:climb", claimQuestClimb);
  api.onItemOnNpc(handleItemOnNpc);
  api.onItemOnNpc(handleItemOnChild);
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onItemOnItem(handleItemOnItem);
  api.onItemAction(handleItemAction);
  api.onCanEquip(handleCanEquip);
  api.onCanBankItem(refuseMonkeyBanking);
  api.onCustomEvent("teleport:landed", loseMonkeyOnTeleport);
  api.onObjectInteraction(handleObjectInteraction);
  api.onNpcInteraction(handleNpcInteraction);
  api.onNpcRoute(routeMinderTalk);
  api.onZoneEnter(WEST_VALLEY_ZONE, handleJailZone);
  api.onPlayerLogin(handleLogin);
  api.onCustomEvent("player:bootstrap-complete", handleBootstrap);
};
