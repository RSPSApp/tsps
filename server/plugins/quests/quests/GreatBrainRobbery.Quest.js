/**
 * The Great Brain Robbery (members).
 *
 * The whole quest follows one live playthrough, RSProx 20261225T122747-4522a0d (revision 243, a normal members' world,
 * ticks 1057-3704); a bare tick below is its. The words come from the "The Great Brain Robbery" transcript page, and from
 * the recording where the two differ. This file picks the talk for each quest NPC and has the items, the objects and the
 * reward; beside it are Building (a nail a tick), Door (the gunpowder), Gas, Scenes (the two cutscenes), Hold (what may
 * interrupt those), Monastery and MiGor (the player's own copy and the bodyguard's entrance), Barrelchest (the fight) and
 * StoryVarbits, all .GreatBrainRobbery.js.
 *
 * Stages (varp 980 "brain_quest_var", confirmed with
 * `./node_modules/.bin/ts-node scripts/lookup-gameval.ts varp brain`):
 *   0 not started
 *   1 accepted; teleported to Harmony Island
 *   2 overheard Mi-Gor through the peephole
 *   3 reported back; sent for the book of prayers (back at Mos Le'Harmless)
 *   4 prayer book obtained
 *   5 back on Harmony in the gas; recite the prayer
 *   6 gas warded off
 *   7 sent to fetch Dr Fenkenstrain
 *   8 Dr Fenkenstrain told about Rufus
 *   9 Rufus arranged the meat shipment (crate parts + wolf whistle)
 *  10 crate built
 *  11 false bottom built
 *  12 crate filled with wooden cats
 *  13 shipping order received from Rufus
 *  14 shipping order used; the doctor is shipped to Harmony
 *  15 at Harmony; Dr Fenkenstrain lists the surgical equipment
 *  16 temple door blown open
 *  17 the operation is done
 *  18 told to deal with Mi-Gor (the monks can bless you)
 *  19 Barrelchest defeated
 *  20 complete
 *
 * Source: OSRS Wiki (https://oldschool.runescape.wiki/w/The_Great_Brain_Robbery
 * and the Transcript page).
 *
 * The tunnel is the map's own (cache): the statue at 3795,2844 (multiloc 22355, varbit 3401), the stairs
 * down into the water at 3788,9254, the stairs at the tunnel's far end at 3829,9254,1 (multiloc 22370,
 * varbit 3385), and the ladder at 3831,9254 up to the library (22164 at 3819,2843). The recorded crossings
 * of the stairs are loc-teleports.json's.
 *
 * Ours, as neither the recording nor the Wiki settles it (more in docs/quests/great-brain-robbery/README.md):
 * - the plugin registers the peephole (22097) on the map's own (multiloc 22102) on login;
 * - no nail bends while building;
 * - each Sorebones killed drops the next thing the doctor still misses (clamp, tongs, 3 bell jars, 30 staples);
 * - the holy symbol (1718) stands in for the Wiki's "blessed symbol of Saradomin".
 *
 * What the client and the Quest Helper guide read beside varp 980 is StoryVarbits.GreatBrainRobbery.js's, but for the
 * monastery's door and its fuses (showDoor).
 *
 * After the quest Brother Tranquility carries the player between Mos Le'Harmless and
 * Harmony Island, by Transport or at the end of his talk:
 * - Transport at Mos Le'Harmless casts the tick after the player arrives, with no talk
 *   (rsprox 3032 ticks 91-97, revision 231, normal world);
 * - his talk offers Harmony at Mos Le'Harmless and the way back on Harmony (rsprox 3030
 *   ticks 5055-5144 and 5199-5297, revision 231, normal world); the cast is a tick after
 *   the chat closes;
 * - both cast 714 (delay 10), spotanim 111 and area sound 200, and land five ticks later on
 *   3785,2826 or 3678,2963. Varbit busy is 1 meanwhile (rsprox 1134 ticks 10307-10312,
 *   revision 237, a Leagues world; the older recordings have no such varbit);
 * - with no anchor in the inventory or bank he first hands over a broken one (Transcript:Brother Tranquility
 *   15255919, rsprox 3030 tick 4859). Ours: a worn one counts, and a full inventory puts it on the floor.
 * Smith repairs the broken anchor for 230,000 coins (Wiki: Barrelchest anchor 15419327).
 * - The hand-over line differs from the Wiki in punctuation only: the recording (rsprox 3030 tick 4859, revision 231,
 *   world 367) has "This washed up on the beach earlier, I thought you could get it fixed by Smithing Smith in
 *   Mos Le'Harmless." with a comma where the Wiki transcript (and so the generated dialogue data) has a period after
 *   "earlier". Recorded wording wins (sources.md); the data is generated, so the period stays until it is regenerated.
 * - Transport works from the doctor's arrival on Harmony (3450, before the quest is complete). Ours: before that it is
 *   Talk-to, as he then has only the quest's own trips to offer, and on Harmony it skips the talk too.
 */
const attachBarrelchestCombat = require("./Barrelchest.GreatBrainRobbery");
const { defineMonastery, INSTANCES_FROM_X } = require("./Monastery.GreatBrainRobbery");
const StoryVarbits = require("./StoryVarbits.GreatBrainRobbery");
const createBuilding = require("./Building.GreatBrainRobbery");
const createDoor = require("./Door.GreatBrainRobbery");
const createGas = require("./Gas.GreatBrainRobbery");
const createMiGor = require("./MiGor.GreatBrainRobbery");
const createScenes = require("./Scenes.GreatBrainRobbery");
const { ownsAnywhere } = require("../OwnedItems.Quests");
const { holdSceneClicks } = require("../QuestScenes");
const { rewardSlot } = require("../../interface/RewardItem");

module.exports = function registerGreatBrainRobberyQuest(api) {
  const {
    Animation,
    ChatType,
    CountdownTask,
    DialogueChainBuilder,
    DoubleItemStatementDialogue,
    Equipment,
    GameObject,
    Graphic,
    Item,
    ItemIdentifiers,
    ItemStatementDialogue,
    Location,
    NpcIdentifiers,
    ObjectIdentifiers,
    ObjectDefinition,
    ObjectManager,
    RegionManager,
    Skill,
    TaskManager,
    TeleportHandler,
  } = api.core;
  const { registerQuest, refreshQuestList, startTranscript, loadTranscripts, giveReward, openBook, bookPagesFromSpreads } = require("../QuestRuntime");
  const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
  const { talkMaySetOff } = require("../../world/LastClick");
  ObstacleRunner.init(api);
  const doorWalks = new WeakMap();

  const PAGE = "The Great Brain Robbery";

  // Chathead ids (the indexed transcript pages), used for every replay.
  const TRANQUILITY_CHAT_ID = NpcIdentifiers.BROTHER_TRANQUILITY; // 550
  const FENKENSTRAIN_CHAT_ID = NpcIdentifiers.DR_FENKENSTRAIN; // 1269
  const RUFUS_CHAT_ID = NpcIdentifiers.RUFUS_2; // 6478
  const MIGOR_CHAT_ID = NpcIdentifiers.MI_GOR; // 547
  const MONK_CHAT_ID = NpcIdentifiers.MONK; // 542

  // Spawned quest NPCs whose cache definitions are called "null", so no generated
  // identifier exists; confirmed against data/definitions/npc-spawns.json.
  const TRANQUILITY_MOS_NPC_ID = 1953; // Mos Le'Harmless dock
  const TRANQUILITY_HARMONY_NPC_ID = 1954; // Harmony Island windmill
  const FENKENSTRAIN_HARMONY_NPC_ID = 1955; // Harmony Island mill basement

  const TRANQUILITY_NPC_IDS = new Set([
    NpcIdentifiers.BROTHER_TRANQUILITY,
    NpcIdentifiers.BROTHER_TRANQUILITY_2,
    TRANQUILITY_MOS_NPC_ID,
    TRANQUILITY_HARMONY_NPC_ID,
  ]);
  /** 552, his own body without a brain in the mill basement, which the cache (1964) shows until the operation. */
  const TRANQUILITY_BODY_NPC_ID = NpcIdentifiers.BROTHER_TRANQUILITY_3;
  const RUFUS_NPC_IDS = new Set([NpcIdentifiers.RUFUS, RUFUS_CHAT_ID]);
  const FENKENSTRAIN_NPC_IDS = new Set([FENKENSTRAIN_CHAT_ID, FENKENSTRAIN_HARMONY_NPC_ID]);
  const MIGOR_NPC_IDS = new Set([MIGOR_CHAT_ID]);
  const MONK_NPC_IDS = new Set([
    NpcIdentifiers.MONK,
    NpcIdentifiers.MONK_2,
    NpcIdentifiers.MONK_3,
    NpcIdentifiers.MONK_4,
    NpcIdentifiers.ZOMBIE_MONK,
    NpcIdentifiers.ZOMBIE_MONK_2,
    NpcIdentifiers.ZOMBIE_MONK_3,
    NpcIdentifiers.ZOMBIE_MONK_4,
    1956, // Harmony mill spawns, cache name "null"
    1957,
    1958,
    1959,
  ]);
  const SOREBONES_NPC_IDS = new Set([NpcIdentifiers.SOREBONES, NpcIdentifiers.SOREBONES_2]);
  const BARRELCHEST_NPC_ID = NpcIdentifiers.BARRELCHEST; // 600

  const VARP_GREAT_BRAIN_ROBBERY = 980; // "brain_quest_var"

  const STAGE_STARTED = 1;
  const STAGE_SPIED = 2;
  const STAGE_REPORTED = 3;
  const STAGE_BOOK = 4;
  const STAGE_GAS = 5;
  const STAGE_WARDED = 6;
  const STAGE_DOCTOR_TASK = 7;
  const STAGE_DOCTOR_TOLD = 8;
  const STAGE_RUFUS = 9;
  const STAGE_CRATE_BUILT = 10;
  const STAGE_BOTTOM_BUILT = 11;
  const STAGE_CATS_FILLED = 12;
  const STAGE_ORDER = 13;
  const STAGE_DOCTOR_SENT = 14;
  const STAGE_LIST = 15;
  const STAGE_DOOR_BLOWN = 16;
  const STAGE_OPERATION = 17;
  const STAGE_BOSS = 18;
  const STAGE_BOSS_KILLED = 19;
  const STAGE_COMPLETE = 20;

  const FUSE_ITEM_ID = ItemIdentifiers.FUSE_2; // 10884
  // The ship's deck shows one keg (brain_deck_gun_powder_barrel); taking it gives another (brain_inv_gun_powder_barrel).
  const KEG_ITEM_ID = ItemIdentifiers.KEG; // 10885
  const PACK_KEG_ITEM_ID = ItemIdentifiers.KEG_2; // 10898
  /** A deck keg in the pack works as well: the quest gave that one before, and it can be taken outside the quest. */
  const KEG_ITEM_IDS = [PACK_KEG_ITEM_ID, KEG_ITEM_ID];
  const PRAYER_BOOK_ITEM_ID = ItemIdentifiers.PRAYER_BOOK_2; // 10890 (Read/Recite-prayer)
  const WOODEN_CAT_ITEM_ID = ItemIdentifiers.WOODEN_CAT; // 10891
  const WOODEN_CAT_NOTED_ITEM_ID = ItemIdentifiers.WOODEN_CAT_2; // 10892
  const CRANIAL_CLAMP_ITEM_ID = ItemIdentifiers.CRANIAL_CLAMP; // 10893
  const BRAIN_TONGS_ITEM_ID = ItemIdentifiers.BRAIN_TONGS; // 10894
  const BELL_JAR_ITEM_ID = ItemIdentifiers.BELL_JAR; // 10895
  const WOLF_WHISTLE_ITEM_ID = ItemIdentifiers.WOLF_WHISTLE; // 10896
  const SHIPPING_ORDER_ITEM_ID = ItemIdentifiers.SHIPPING_ORDER; // 10897
  const CRATE_PART_ITEM_ID = ItemIdentifiers.CRATE_PART; // 10899
  const SKULL_STAPLE_ITEM_ID = ItemIdentifiers.SKULL_STAPLE; // 10904
  const BARRELCHEST_ANCHOR_ITEM_ID = ItemIdentifiers.BARRELCHEST_ANCHOR; // 10887
  const BROKEN_ANCHOR_ITEM_ID = ItemIdentifiers.BARRELCHEST_ANCHOR_2; // 10888 brain_broken_anchor
  const ANY_ANCHOR_ITEM_IDS = [BARRELCHEST_ANCHOR_ITEM_ID, BROKEN_ANCHOR_ITEM_ID,
    ItemIdentifiers.BARRELCHEST_ANCHOR_BH_, ItemIdentifiers.BARRELCHEST_ANCHOR_BH__2];
  const COINS_ITEM_ID = ItemIdentifiers.COINS; // 995
  const ANCHOR_REPAIR_COST = 230000;
  const SMITH_NPC_ID = NpcIdentifiers.SMITH; // 4018
  /** The "does not have a barrelchest anchor" hand-over on page "Brother Tranquility". */
  const ANCHOR_HANDOVER_CONDITION_ID = "bu9ECc";
  const ANCHOR_RECEIVE_ID = "md-l9X";
  /** Smith's "I have this anchor, can you fix it?" option. */
  const ANCHOR_REPAIR_CONDITION_ID = "vSjF_-";
  const ANCHOR_TOO_POOR_CONDITION_ID = "NRjQzR";
  const ANCHOR_CAN_PAY_CONDITION_ID = "49cfrS";
  const BLESSED_LAMP_ITEM_ID = ItemIdentifiers.BLESSED_LAMP; // 10889
  const HAMMER_ITEM_ID = ItemIdentifiers.HAMMER; // 2347
  const PLANK_ITEM_ID = ItemIdentifiers.PLANK; // 960
  const TINDERBOX_ITEM_IDS = [ItemIdentifiers.TINDERBOX, ItemIdentifiers.TINDERBOX_3]; // 590, and 7156 (fever_tinderbox) from the ship's deck
  const SHIP_TINDERBOX = { x: 3806, y: 2873, z: 1, respawnTicks: 20 }; // on the crashed ship's deck (rsprox 231/03032); the 20 ticks are ours
  const FISHBOWL_HELMET_ITEM_ID = ItemIdentifiers.FISHBOWL_HELMET; // 7534
  const DIVING_APPARATUS_ITEM_ID = ItemIdentifiers.DIVING_APPARATUS; // 7535
  const MEDALLION_OF_THE_DEEP_ITEM_ID = ItemIdentifiers.MEDALLION_OF_THE_DEEP;
  const HOLY_SYMBOL_ITEM_ID = ItemIdentifiers.HOLY_SYMBOL; // 1718
  const HALLOWED_SYMBOL_ITEM_ID = ItemIdentifiers.HALLOWED_SYMBOL;
  const RING_OF_CHAROS_ITEM_ID = ItemIdentifiers.RING_OF_CHAROS; // 4202
  const RING_OF_CHAROS_A_ITEM_ID = ItemIdentifiers.RING_OF_CHAROS_A_; // 6465

  const NAIL_ITEM_IDS = [
    ItemIdentifiers.BRONZE_NAILS, // 4819
    ItemIdentifiers.IRON_NAILS, // 4820
    ItemIdentifiers.STEEL_NAILS, // 1539
    ItemIdentifiers.BLACK_NAILS, // 4821
    ItemIdentifiers.MITHRIL_NAILS, // 4822
    ItemIdentifiers.ADAMANTITE_NAILS, // 4823
    ItemIdentifiers.RUNE_NAILS, // 4824
  ];

  const STATUE_OBJECT_ID = ObjectIdentifiers.STATUE_76; // 22353, Pull
  const STATUE_PULLED_OBJECT_ID = ObjectIdentifiers.STATUE_77; // 22354, Climb-down
  const PEEPHOLE_OBJECT_ID = ObjectIdentifiers.PEEPHOLE; // 22097
  const TUNNEL_LADDER_OBJECT_ID = 22372; // 3831,9254, Climb
  const LIBRARY_LADDER_OBJECT_ID = 22164; // 3819,2843, Climb-down
  const LOCKER_OBJECT_ID = ObjectIdentifiers.LOCKER_5; // 22298, Open
  const LOCKER_SEARCHED_OBJECT_ID = ObjectIdentifiers.LOCKER_6; // 22299, Search
  const WEST_STAIRS_OBJECT_ID = 22367; // 3785,9254,1, Climb
  const BROKEN_STAIRS_OBJECT_ID = ObjectIdentifiers.STAIRS_101; // 22368, Repair/Climb
  const CRATE_MULTILOC_ID = 22489; // brain_fenk_crate, the map's own at 3550,3554,2 (varbit 3390)
  const CRATE_HOTSPOT_OBJECT_ID = ObjectIdentifiers.CRATE_202; // 22457, Build
  const CRATE_BOTTOMLESS_OBJECT_ID = ObjectIdentifiers.CRATE_198; // 22453, Add-bottom
  const CRATE_EMPTY_OBJECT_ID = ObjectIdentifiers.CRATE_199; // 22454, Fill
  const CRATE_FILLED_OBJECT_ID = ObjectIdentifiers.CRATE_200; // 22455
  const CRATE_CLOSED_OBJECT_ID = ObjectIdentifiers.CRATE_228; // 31943, Check
  const EDGEVILLE_BOOKCASE_OBJECT_ID = ObjectIdentifiers.BOOKCASE_4; // 380 at (3049,3483)
  const MONASTERY_ENTRANCE_OBJECT_ID = 22119; // Open; cache transforms on varbit 3393
  const MONASTERY_ENTRANCE_TILE = new Location(3805, 2844, 0);
  const WINDMILL_DOOR_OBJECT_IDS = new Set([22435, 22437]); // 3786,2822 and 3787,2822, Open
  const SENT_AWAY_LINE = "You are suddenly, mysteriously and instantly teleported away from Harmony.";
  const FUSE_OBJECT_IDS = new Set([22491, 22492]); // 3804,2844 and 3803,2844
  const CRATE_OBJECT_IDS = new Set([
    CRATE_MULTILOC_ID,
    CRATE_HOTSPOT_OBJECT_ID,
    CRATE_BOTTOMLESS_OBJECT_ID,
    CRATE_EMPTY_OBJECT_ID,
    CRATE_FILLED_OBJECT_ID,
    CRATE_CLOSED_OBJECT_ID,
  ]);

  const PEEPHOLE_TILE = new Location(3817, 2844, 0);
  const BOOKCASE_TILE = new Location(3049, 3483, 0);
  const TUNNEL_TILE = new Location(3787, 9254, 0);
  /**
   * The statue's hole, without an animation (rsprox 3032): the player arrives beside the statue (tick 6423), walks round it
   * to the hole from the second tick on (6425-6427), and lands three ticks later (6430).
   */
  const HOLE_PATH = [[3794, 2843], [3795, 2843], [3796, 2843]];
  const HOLE_LANDING = [3785, 9254, 0];
  const HOLE_LINE = "You climb down into a dank, cramped cavern.";
  const FLOODED_LINE = "It seems this area is flooded. Good job you have your diving equipment!";
  const BRING_GEAR_LINE = "The tunnel is flooded! You will need to bring your diving gear to go further.";
  /** The statue: the player pulls it for eight ticks, and it moves halfway (VARBIT_STATUE 1) and then away (2). */
  const VARBIT_STATUE = 3401; // brain_statue_pushed
  const PULL_STATUE = 5860, STATUE_MOVES = 5861; // brain_robbery_player_pull_statue, great_brain_robbery_statue_pulling
  const PULL_STATUE_SOUND = 3458; // brain_pull_statue
  const SECRET_ROOM_TILE = new Location(3819, 2844, 0);
  const TUNNEL_LADDER_TILE = new Location(3830, 9254, 0);
  const MOS_TILE = new Location(3681, 2963, 0);
  // Where Brother Tranquility's trips land, in the quest and after it.
  const HARMONY_LANDING_TILE = new Location(3785, 2826, 0);
  const MOS_LANDING_TILE = new Location(3678, 2963, 0);
  /** Where he puts somebody on Harmony who has not heard him out. */
  const MOS_UNHEARD_TILE = new Location(3679, 2961, 0);
  const TRANSPORT_LAND_TICK = 5;
  /** His talk on the other island begins this long after the landing (ticks 1137-1139, 1606-1608). */
  const TALK_AFTER_LANDING = 2;
  // Either side of the monastery's west door.
  const MONASTERY_OUTSIDE_TILE = new Location(3804, 2844, 0);
  const MONASTERY_INSIDE_TILE = new Location(3806, 2844, 0);

  // The world's Dr Fenkenstrain (1955), whom the cache shows while varp 980 is 70-130: from stage 14 on.
  const HARMONY_DOCTOR_TILE = new Location(3784, 9225, 0);
  const CRATE_TILE = new Location(3550, 3554, 2);

  const ATTRIBUTE_PREFIX = "quest.great_brain_robbery";
  const PEEPHOLE_ATTRIBUTE = `${ATTRIBUTE_PREFIX}.peephole`;
  const BOOK_READ_ATTRIBUTE = `${ATTRIBUTE_PREFIX}.book-read`;
  const STAIRS_FIXED_ATTRIBUTE = `${ATTRIBUTE_PREFIX}.stairs-fixed`;
  const RUFUS_ATTRIBUTE = `${ATTRIBUTE_PREFIX}.rufus`;
  const DOCTOR_TOLD_ATTRIBUTE = `${ATTRIBUTE_PREFIX}.doctor-told`;
  const DOCTOR_LIST_ATTRIBUTE = `${ATTRIBUTE_PREFIX}.doctor-list`;
  const CATS_ATTRIBUTE = `${ATTRIBUTE_PREFIX}.cats`;
  /** What stands at the monastery door: SETUP.KEG or SETUP.FUSE (Door.GreatBrainRobbery.js). */
  const DOOR_ATTRIBUTE = `${ATTRIBUTE_PREFIX}.door`;
  const GIVEN_ATTRIBUTE = `${ATTRIBUTE_PREFIX}.implements-given`;
  const IN_MONASTERY_ATTRIBUTE = `${ATTRIBUTE_PREFIX}.in-monastery`;
  /** How much of his first talk Brother Tranquility has told: 1 of the pirates, 2 that the player will help. */
  const INTRO_ATTRIBUTE = `${ATTRIBUTE_PREFIX}.intro`;
  const FLOOD_ATTRIBUTE = `${ATTRIBUTE_PREFIX}.flood`;
  const WORDS_ATTRIBUTE = `${ATTRIBUTE_PREFIX}.words`;
  const DOCTOR_ASKED_ATTRIBUTE = `${ATTRIBUTE_PREFIX}.doctor-asked`;
  const DOOR_MESSAGE_ATTRIBUTE = `${ATTRIBUTE_PREFIX}.door-message`;
  const BARRELCHEST_SEEN_ATTRIBUTE = `${ATTRIBUTE_PREFIX}.barrelchest-seen`;
  const LAMP_GIVEN_ATTRIBUTE = `${ATTRIBUTE_PREFIX}.lamp-given`;
  const LAMP_USED_ATTRIBUTE = `${ATTRIBUTE_PREFIX}.lamp-used`;
  const SCENE_ATTRIBUTE = `${ATTRIBUTE_PREFIX}.scene`;
  const PENDING_LAMP_REWARD_ATTRIBUTE = "great-brain-robbery:pending-lamp-reward";

  const CAT_TARGET = 10;
  const CRATE_PART_COUNT = 6;
  const CRATE_NAILS = 20;
  const BOTTOM_PLANKS = 4;
  const BOTTOM_NAILS = 8;
  const STAIRS_PLANKS = 4;
  const STAIRS_NAILS = 10;
  const STAPLES_REQUIRED = 30;

  /**
   * What Dr Fenkenstrain asks for, in the order he takes it (ticks 3383-3392) and the Sorebones drop the first four of it
   * (3201-3333). GIVEN_ATTRIBUTE keeps how many of each he has, `bits` wide from `shift`; `page` ends the name of the talk
   * that hands it over, and `drop` is what the chat calls it as a Sorebones drops it.
   */
  const IMPLEMENTS = [
    { name: "clamp", id: CRANIAL_CLAMP_ITEM_ID, amount: 1, shift: 6, bits: 1, page: "cranial-clamp", drop: "Cranial clamp" },
    { name: "hammer", id: HAMMER_ITEM_ID, amount: 1, shift: 0, bits: 1, page: "hammer" },
    { name: "tongs", id: BRAIN_TONGS_ITEM_ID, amount: 1, shift: 7, bits: 1, page: "brain-tongs", drop: "Brain tongs" },
    { name: "jars", id: BELL_JAR_ITEM_ID, amount: 3, shift: 8, bits: 2, page: "bell-jar", drop: "Bell jar" },
    { name: "staples", id: SKULL_STAPLE_ITEM_ID, amount: STAPLES_REQUIRED, shift: 1, bits: 5, page: "skull-staples", drop: "Skull staple" },
  ];
  const HAND_IN_PAGE = "retrieving-the-items-for-dr-fenkenstrain-retrieving-the-items-for-dr-fenkenstrain";

  function given(player, { shift, bits }) {
    return ((Number(player.getAttribute(GIVEN_ATTRIBUTE)) || 0) >> shift) & ((1 << bits) - 1);
  }

  /** How many of an implement the doctor still needs. */
  function wanted(player, implement) {
    return implement.amount - given(player, implement);
  }

  function nextSorebonesDrop(player) {
    const missing = IMPLEMENTS.find((entry) => entry.drop && player.getInventory().getAmount(entry.id) < wanted(player, entry));
    return missing ? { id: missing.id, amount: wanted(player, missing), name: missing.drop } : null;
  }

  const QUEST_CHATHEADS = new Set([
    TRANQUILITY_CHAT_ID,
    NpcIdentifiers.BROTHER_TRANQUILITY_2,
    FENKENSTRAIN_CHAT_ID,
    RUFUS_CHAT_ID,
    MIGOR_CHAT_ID,
    MONK_CHAT_ID,
  ]);

  const bookAction = new WeakMap();
  const stairsAction = new WeakMap();
  /** Whose operation is on the screen. */
  const operating = new WeakSet();
  const respawning = new WeakSet();
  const lampPending = new WeakMap();
  const XP_REWARD_INTERFACE_ID = 240;
  /** Each player's monastery while they are at the fight, and who is in it (MiGor.GreatBrainRobbery.js). */
  const npcsByPlayer = new Map();
  /** Who pulled the statue since they logged in: until the peephole it closes again at login. */
  const statuePulled = new WeakSet();
  const Monastery = defineMonastery(api.core);

  let quest;

  const build = createBuilding(api, { takeNail: (player) => deleteNails(player, 1) });
  const Cinema = createScenes(api, {
    recoveryAttribute: SCENE_ATTRIBUTE,
    play: (player, steps, then) => startTranscript(api, player, RUFUS_CHAT_ID, PAGE, "talking-to-rufus",
      () => [...steps, { type: "play", play: () => { then(); return []; } }]),
    catSteps,
    catsPlanned: (player) => {
      setFlag(player, RUFUS_ATTRIBUTE);
      advance(player, STAGE_RUFUS);
    },
    handOver: (player) => {
      takeEverywhere(player, WOLF_WHISTLE_ITEM_ID);
      if (!held(player, SHIPPING_ORDER_ITEM_ID)) giveReward(player, SHIPPING_ORDER_ITEM_ID);
    },
    inspected: (player) => advance(player, STAGE_ORDER),
  });
  const Gas = createGas(api, Cinema.Scenes, {
    gassed: (player) => quest.getStage(player) >= STAGE_GAS && !quest.isComplete(player),
    safe: hasDivingGear,
    mapTile: (player) => mapTile(player, player.getLocation()),
    wake: (player) => startTranscript(api, player, TRANQUILITY_CHAT_ID, PAGE, FAINTED, () => stepsAfter(FAINTED, "l0AWhd")),
  });
  const Door = createDoor(api, ObstacleRunner, {
    setup: doorSetup,
    save: (player, value) => player.setAttribute(DOOR_ATTRIBUTE, value),
    show: showDoor,
    blown: (player) => {
      player.setAttribute(DOOR_ATTRIBUTE, 0);
      if (quest.getStage(player) === STAGE_LIST) quest.setStage(player, STAGE_DOOR_BLOWN);
      showDoor(player);
    },
  });
  const MiGor = createMiGor(api, {
    entryOf: (player) => npcsByPlayer.get(player),
    spawn: spawnFoe,
    changed: sendStory,
    seen: (player) => setFlag(player, BARRELCHEST_SEEN_ATTRIBUTE),
    fight: removeExplosives, // Wiki, Keg (The Great Brain Robbery): the fight takes both
  });
  holdSceneClicks(api, (player) => operating.has(player), endOperation);

  function flag(player, key) {
    return player.getAttribute(key) === true;
  }

  function setFlag(player, key) {
    player.setAttribute(key, true);
  }

  function held(player, itemId, amount = 1) {
    return player.getInventory().getAmount(itemId) >= amount;
  }

  function heldKeg(player) {
    return KEG_ITEM_IDS.find((itemId) => held(player, itemId));
  }

  /** Every one the player carries or has banked goes. The bank's search tab is a view of the others. */
  function takeEverywhere(player, itemId) {
    const { Bank } = api.core;
    const inventory = player.getInventory();
    inventory.deleteNumber(itemId, inventory.getAmount(itemId));
    for (const [tab, bank] of (player.getBanks?.() ?? []).entries()) {
      if (!bank || tab === Bank.BANK_SEARCH_TAB_INDEX) continue;
      for (const [slot, item] of bank.getItems().entries()) {
        if (item?.getId() !== itemId || item.getAmount() < 1) continue;
        const gone = new Item(itemId, item.getAmount());
        bank.deleteItemContainer(gone, slot, false, inventory);
        if (player.isSearchingBank?.()) Bank.removeFromBankSearch(player, gone, false);
      }
    }
  }

  /** The steps of a talk after the step `id`, wherever it branches off to; with `from` that step as well. */
  function stepsAfter(variant, id, { from = false } = {}) {
    const search = (steps) => {
      const at = steps.findIndex((step) => step.id === id);
      if (at >= 0) return steps.slice(from ? at : at + 1);
      for (const step of steps) {
        for (const branch of [step.steps, ...(step.options ?? []).map((option) => option.steps)]) {
          const found = branch && search(branch);
          if (found) return found;
        }
      }
      return null;
    };
    return search(loadTranscripts(api)?.[PAGE]?.variants?.[variant] ?? []) ?? [];
  }

  function spam(player, text) {
    player.getPacketSender().sendTypedMessage(ChatType.SPAM, text);
  }

  function equipped(player, slot, itemId) {
    const item = player.getEquipment().get(slot);
    return item?.getId?.() === itemId;
  }

  function wearingDivingGear(player) {
    return (
      equipped(player, Equipment.HEAD_SLOT, FISHBOWL_HELMET_ITEM_ID) &&
      equipped(player, Equipment.CAPE_SLOT, DIVING_APPARATUS_ITEM_ID)
    );
  }

  function hasDivingGear(player) {
    return (
      wearingDivingGear(player) ||
      equipped(player, Equipment.AMULET_SLOT, MEDALLION_OF_THE_DEEP_ITEM_ID)
    );
  }

  function wearingFishbowlHelmet(player) {
    return equipped(player, Equipment.HEAD_SLOT, FISHBOWL_HELMET_ITEM_ID);
  }

  function wearingHolySymbol(player) {
    return equipped(player, Equipment.AMULET_SLOT, HOLY_SYMBOL_ITEM_ID) ||
      equipped(player, Equipment.AMULET_SLOT, HALLOWED_SYMBOL_ITEM_ID);
  }

  /** The talk about going back to the gas takes one that is carried; the prayer itself needs it worn. */
  function hasHolySymbol(player) {
    return wearingHolySymbol(player) || held(player, HOLY_SYMBOL_ITEM_ID) || held(player, HALLOWED_SYMBOL_ITEM_ID);
  }

  function afflicted(player) {
    return player.isPoisoned() || player.isVenomed();
  }

  function cureWithPrayerBook(player) {
    if (!held(player, PRAYER_BOOK_ITEM_ID) || !flag(player, BOOK_READ_ATTRIBUTE) ||
        !wearingHolySymbol(player) || !afflicted(player)) return;
    const skills = player.getSkillManager();
    const prayer = skills.getCurrentLevel(Skill.PRAYER);
    if (prayer <= 0) return;
    const severity = player.getPoisonDamage();
    if (!Number.isFinite(severity) || severity <= 0) return;
    if (player.isVenomed()) {
      // Saves predating last-hit tracking (and venom before its first hit) have
      // no historical damage. Retain their current damage rather than invent it.
      const lastHit = player.getLastVenomDamage() ?? severity;
      skills.setCurrentLevel(Skill.PRAYER, Math.max(0, prayer - 50), true);
      // The same conversion as an antipoison's: 5 x last hit - 4 (rsprox_transcripts/234/03280.txt:69820).
      player.setPoisonDamage(Math.max(0, lastHit * 5 - 4));
      player.setVenomed(false);
      player.sendMessage("Your venom has been reduced to poison.");
      return;
    }
    const damage = api.core.CombatPoisonEffect.damageFromSeverity(severity);
    const cost = Math.max(0, Math.floor((damage - 1) / 2));
    const spent = Math.min(prayer, cost);
    skills.setCurrentLevel(Skill.PRAYER, prayer - spent, true);
    player.setPoisonDamage(prayer >= cost ? 0 : Math.max(0, severity - spent * 10));
    player.sendMessage(player.isPoisoned()
      ? "...and the power of Saradomin weakens the poison."
      : "...and the power of Saradomin cures you of poison.");
  }

  function reciteFromHealthOrb(event) {
    if (event.handled || !held(event.player, PRAYER_BOOK_ITEM_ID)) return;
    event.handled = recitePrayerBook({ player: event.player, itemId: PRAYER_BOOK_ITEM_ID });
  }

  function wearingCharos(player) {
    return (
      equipped(player, Equipment.RING_SLOT, RING_OF_CHAROS_ITEM_ID) ||
      equipped(player, Equipment.RING_SLOT, RING_OF_CHAROS_A_ITEM_ID)
    );
  }

  function isQuestComplete(player, key) {
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function isRescueComplete(player, rescue) {
    const request = { player, rescue, complete: false };
    api.emitCustomEvent("recipe-for-disaster:rescue-status", request);
    return request.complete === true;
  }

  function hasStartRequirements(player) {
    const skills = player.getSkillManager();
    return skills.getMaxLevel(Skill.CRAFTING) >= 16 &&
      skills.getMaxLevel(Skill.CONSTRUCTION) >= 30 &&
      skills.getMaxLevel(Skill.PRAYER) >= 50 &&
      isQuestComplete(player, "creature_of_fenkenstrain") &&
      isQuestComplete(player, "cabin_fever") &&
      isRescueComplete(player, "pirate-pete");
  }

  function totalNails(player) {
    return NAIL_ITEM_IDS.reduce((sum, id) => sum + player.getInventory().getAmount(id), 0);
  }

  function deleteNails(player, count) {
    let left = count;
    for (const id of NAIL_ITEM_IDS) {
      if (left <= 0) return;
      const take = Math.min(player.getInventory().getAmount(id), left);
      if (take > 0) {
        player.getInventory().deleteNumber(id, take);
        left -= take;
      }
    }
  }

  function giveItem(player, itemId, amount = 1) {
    const inventory = player.getInventory();
    if (inventory.getFreeSlots() <= 0 && inventory.getAmount(itemId) <= 0) {
      player.sendMessage("You do not have enough free inventory space.");
      return false;
    }
    inventory.adds(itemId, amount);
    return true;
  }

  function locationOf(value) {
    if (!value) return null;
    if (typeof value.getX === "function") {
      return new Location(value.getX(), value.getY(), value.getZ());
    }
    return new Location(value.x, value.y, value.z ?? 0);
  }

  function nearLocation(value, tile, radius) {
    const location = locationOf(value);
    if (!location) return false;
    return (
      Math.abs(location.getX() - tile.getX()) <= radius &&
      Math.abs(location.getY() - tile.getY()) <= radius &&
      location.getZ() === tile.getZ()
    );
  }

  function objectAction(event) {
    const definition = event.definition ?? event.object?.getDefinition?.();
    const actions = definition?.getInteractions?.() ?? [];
    return String(actions[event.clickType - 1] ?? "");
  }

  function questObjectAt(player, tile, ids) {
    const objects = ObjectManager.objectsAt(tile) ?? [];
    return objects.find((candidate) => candidate.getOwner?.() === player && ids.has(candidate.getId?.()));
  }

  function cloneLocation(location) {
    return new Location(location.getX(), location.getY(), location.getZ());
  }

  function catCount(player) {
    return Number(player.getAttribute(CATS_ATTRIBUTE)) || 0;
  }

  function canBuildCrate(player, nails = CRATE_NAILS) {
    return held(player, HAMMER_ITEM_ID) && totalNails(player) >= nails && held(player, CRATE_PART_ITEM_ID, CRATE_PART_COUNT);
  }

  function canBuildBottom(player, nails = BOTTOM_NAILS) {
    return held(player, HAMMER_ITEM_ID) && totalNails(player) >= nails && held(player, PLANK_ITEM_ID, BOTTOM_PLANKS);
  }

  function hasStairsMaterials(player, nails = STAIRS_NAILS) {
    return held(player, HAMMER_ITEM_ID) && totalNails(player) >= nails && held(player, PLANK_ITEM_ID, STAIRS_PLANKS);
  }

  function hasAllImplements(player) {
    return IMPLEMENTS.every((entry) => wanted(player, entry) <= 0);
  }

  /**
   * The lines that hand over what the player carries of what the doctor still needs (Transcript: a talk for each implement,
   * and another for more bell jars than one). He takes each with his answer to it: `handsIn` tells `onLine` which.
   */
  function handInLines(player) {
    return IMPLEMENTS.flatMap((entry) => {
      const amount = Math.min(player.getInventory().getAmount(entry.id), wanted(player, entry));
      if (amount <= 0) return [];
      const talks = loadTranscripts(api)?.[PAGE]?.variants?.[`${HAND_IN_PAGE}-${entry.page}`] ?? [];
      const talk = amount > 1 ? talks.at(-1) : talks[0];
      return (talk?.steps ?? []).filter((step) => step.type !== "jump")
        .map((step) => (step.type === "line" ? { ...step, handsIn: entry.name }
          // The transcript has the clamp's line for the tongs as well (tick 3387).
          : entry.name === "tongs" ? { ...step, player: "I have some brain tongs for you, doctor." } : step));
    });
  }

  function handIn(player, name) {
    const entry = IMPLEMENTS.find((each) => each.name === name);
    const amount = Math.min(player.getInventory().getAmount(entry.id), wanted(player, entry));
    if (amount <= 0) return;
    player.getInventory().deleteNumber(entry.id, amount);
    player.setAttribute(GIVEN_ATTRIBUTE, (Number(player.getAttribute(GIVEN_ATTRIBUTE)) || 0) + (amount << entry.shift));
    sendStory(player);
  }

  function selectCondition(steps, conditionId) {
    const step = steps.find((entry) => entry?.type === "condition" && entry.id === conditionId);
    return step ? [step] : steps;
  }

  /** The crate at the top of the castle's tower, from Rufus's crate parts until it is shipped. */
  function crateState(stage) {
    if (stage < STAGE_RUFUS || stage >= STAGE_DOCTOR_SENT) return 0;
    return stage - STAGE_RUFUS + 1;
  }

  /** How far the doctor's way out is. */
  function fenkState(player, stage) {
    if (stage >= STAGE_ORDER) return 5;
    if (stage >= STAGE_CRATE_BUILT) return 4;
    if (stage >= STAGE_RUFUS) return 3;
    if (stage >= STAGE_DOCTOR_TOLD) return 2;
    return stage === STAGE_DOCTOR_TASK && flag(player, DOCTOR_ASKED_ATTRIBUTE) ? 1 : 0;
  }

  /** How much of his first talk the player has heard; somebody who started before this was kept has heard it all. */
  function introState(player) {
    return quest.isStarted(player) ? 2 : Number(player.getAttribute(INTRO_ATTRIBUTE)) || 0;
  }

  function hear(player, intro) {
    if (introState(player) >= intro) return;
    player.setAttribute(INTRO_ATTRIBUTE, intro);
    sendStory(player);
  }

  /** Sends the side varbits the player's saved progress comes to (StoryVarbits.GreatBrainRobbery.js). */
  function sendStory(player) {
    const stage = quest.getStage(player);
    const complete = stage >= STAGE_COMPLETE;
    const state = {
      intro: complete ? 0 : introState(player),
      flood: !complete && flag(player, FLOOD_ATTRIBUTE),
      words: !complete && flag(player, WORDS_ATTRIBUTE),
      steps: stairsFixed(player),
      // The prayer cannot be recited unread.
      prayers: flag(player, BOOK_READ_ATTRIBUTE) || stage >= STAGE_WARDED,
      fenk: fenkState(player, stage),
      doorMessage: complete || flag(player, DOOR_MESSAGE_ATTRIBUTE),
      crate: crateState(stage),
      harmlessCrate: stage >= STAGE_DOCTOR_SENT,
      cats: 0,
      statue: stage >= STAGE_SPIED || statuePulled.has(player) ? 2 : 0,
      wall: stage >= STAGE_BOSS_KILLED ? 2 : npcsByPlayer.get(player)?.wall ?? 0,
      monks: stage >= STAGE_OPERATION,
      operation: !complete && stage >= STAGE_OPERATION,
      wallbreaker: stage === STAGE_BOSS_KILLED || (stage === STAGE_BOSS && flag(player, BARRELCHEST_SEEN_ATTRIBUTE)),
      lampUsed: flag(player, LAMP_USED_ATTRIBUTE),
    };
    if (stage === STAGE_BOTTOM_BUILT) state.cats = Math.min(CAT_TARGET, catCount(player));
    else if (stage > STAGE_BOTTOM_BUILT && !complete) state.cats = CAT_TARGET;
    // He keeps them until the quest is over; an operation before this was saved had all of them.
    for (const entry of IMPLEMENTS) {
      state[entry.name] = complete ? 0 : stage >= STAGE_OPERATION ? entry.amount : given(player, entry);
    }
    StoryVarbits.send(player, state);
  }

  /** The main varp again, where it moves with something other than the stage (wireValue). */
  function sendQuestVarp(player) {
    player.getPacketSender().sendConfig(VARP_GREAT_BRAIN_ROBBERY, wireValue(quest.getStage(player), player));
  }

  /** The quest-only map object: the peephole. */
  function ensureQuestObjects(player) {
    if (!questObjectAt(player, PEEPHOLE_TILE, new Set([PEEPHOLE_OBJECT_ID]))) {
      ObjectManager.register(new GameObject(PEEPHOLE_OBJECT_ID, PEEPHOLE_TILE, 10, 0, null).setOwner(player), true);
    }
  }

  function stairsFixed(player) {
    return flag(player, STAIRS_FIXED_ATTRIBUTE) || quest.isComplete(player);
  }

  function monasteryOf(player) {
    const area = player.getPrivateArea?.();
    return area instanceof Monastery ? area : null;
  }

  /** Where a tile of the player's scene is on the real map: the monastery's copy is far away from it. */
  function mapTile(player, location) {
    const area = monasteryOf(player);
    return area ? area.toMap(location) : location;
  }

  /** Mi-Gor or the Barrelchest in the player's copy, at a tile of the real map. */
  function spawnFoe(player, id, [x, y, z]) {
    const area = monasteryOf(player);
    const tile = area.fromMap(new Location(x, y, z));
    const npc = api.spawnNpc({ id, x: tile.getX(), y: tile.getY(), z: tile.getZ(), owner: player, ownerOnly: true, wanderRadius: 0 });
    if (npc) area.enter(npc);
    return npc;
  }

  /**
   * Into the player's own monastery at stage 18, to a tile of the real one: with only Mi-Gor in it, or the fight they left.
   * One left before the fight began starts over.
   */
  function enterMonastery(player, tile) {
    let entry = npcsByPlayer.get(player);
    if (!entry) {
      entry = {};
      npcsByPlayer.set(player, entry);
      entry.area = new Monastery({
        owner: player,
        fighting: () => Boolean(entry.barrelchest) && entry.leaving === true,
        ready: () => entry.fighting === true,
        left: (logout) => {
          // The area is left before the logout's save, which must not keep a tile of a copy that closes now.
          if (logout) player.setLocation(cloneLocation(MONASTERY_OUTSIDE_TILE));
          player.setAttribute(IN_MONASTERY_ATTRIBUTE, false);
          entry.release?.();
          if (entry.release && !entry.leaving) player.getPacketSender().sendCameraReset();
        },
        closed: () => {
          if (npcsByPlayer.get(player) === entry) npcsByPlayer.delete(player);
          if (player.isRegistered()) sendStory(player);
        },
      });
    }
    player.setAttribute(IN_MONASTERY_ATTRIBUTE, true);
    player.moveTo(entry.area.fromMap(tile));
    entry.area.enter(player);
    if (!entry.migor && !entry.barrelchest) entry.migor = MiGor.place(player);
  }

  /** Out of the copy, to `location` on the real map. */
  function leaveMonastery(player, location, logout = false) {
    const area = monasteryOf(player);
    if (!area) return;
    area.leave(player, logout);
    player.moveTo(cloneLocation(location));
  }

  /** Ours, as other instances have it: what a death in the copy leaves is before its door. */
  function graveOutsideMonastery(event) {
    if (!event.player || !monasteryOf(event.player)) return;
    event.tile = { x: MONASTERY_OUTSIDE_TILE.getX(), y: MONASTERY_OUTSIDE_TILE.getY(), z: 0 };
  }

  /** A save made in the copy (the world went down) comes back before its door. */
  function restoreFromMonastery(player) {
    if (player.getAttribute(IN_MONASTERY_ATTRIBUTE) !== true) return;
    player.setAttribute(IN_MONASTERY_ATTRIBUTE, false);
    if (player.getLocation().getX() >= INSTANCES_FROM_X) player.moveTo(cloneLocation(MONASTERY_OUTSIDE_TILE));
  }

  function clearNpcs(player) {
    const entry = npcsByPlayer.get(player);
    if (!entry) return;
    npcsByPlayer.delete(player);
    for (const npc of [entry.migor, entry.barrelchest]) if (npc) api.removeNpc(npc);
    entry.area.destroy();
  }

  // ==========================================================================
  // NPCs
  // ==========================================================================

  function atMosLeHarmless(player) {
    return nearLocation(player.getLocation(), MOS_TILE, 10);
  }

  /**
   * The post-quest "Yes, please." is a wiki {{tact|above}} jump, which a direct
   * startTranscript cannot resolve; surface it as the action the handler runs.
   * The Wiki has this talk on Harmony only; at Mos Le'Harmless the last question and the
   * refusing option are the recorded ones (rsprox 3030 ticks 5055-5144).
   */
  function resolvePostQuestTransport(steps, atMos) {
    return steps.map((step) => {
      if (atMos && step.text === "Do you want me to take you back to Mos Le'Harmless?") {
        return { ...step, text: TO_HARMONY_QUESTION };
      }
      if (step.type !== "choice" || !step.options) return step;
      return {
        ...step,
        options: step.options.map((option) => {
          const transport = (option.steps ?? []).find((entry) => entry.id === "F6MVz8");
          if (!transport) return atMos ? { ...option, text: "Not at the moment, thanks." } : option;
          return { ...option, steps: [{ type: "action", action: "teleport", id: transport.id, text: "The player is teleported to the other island." }] };
        }),
      };
    });
  }

  let transportTeleport = null;

  function transportType() {
    if (transportTeleport) return transportTeleport;
    const { Priority, TeleportType } = api.core;
    const animation = new Animation(714, 10); // human_castteleport
    animation.priority = Priority.HIGH;
    transportTeleport = new TeleportType(TRANSPORT_LAND_TICK, animation, null, Animation.DEFAULT_RESET_ANIMATION,
      new Graphic(111, 0, 92), null, null, { busy: true, areaSoundRange: 10 });
    return transportTeleport;
  }

  /** A tick after the answer the player may have died, logged out or started another teleport. */
  function canBeCarried(player) {
    return player.isRegistered() && player.getHitpoints() > 0 && !player.isDyingReturn() && !player.isTeleportingReturn();
  }

  /**
   * Brother Tranquility's trip to the other island, or to `to`; `landed` runs as the player arrives. The same cast in the
   * quest (ticks 1092-1097, 1132-1137, 1375-1380 and the later ones) and after it.
   */
  function carryAcross(player, { to = atMosLeHarmless(player) ? HARMONY_LANDING_TILE : MOS_LANDING_TILE, landed } = {}) {
    TeleportHandler.teleport(player, cloneLocation(to), transportType(), false, landed);
  }

  /** The cast comes a tick after the chat closes. */
  function carrySoon(player, trip) {
    TaskManager.submit(new CountdownTask(player, 1, () => {
      if (canBeCarried(player)) carryAcross(player, trip);
    }));
  }

  /**
   * A trip his talk ends in. `harmony` is where it goes, by default the other island. The quest moves on to `stage` as the
   * player lands, and the `rest` of the talk is had there. Ours: somebody who is on the right island already has the rest
   * at once.
   */
  function takeTrip(event, { harmony = null, stage = 0, rest = [] } = {}) {
    event.handled = event.end = true;
    if (!talkMaySetOff(event)) return;
    const { player, npcId } = event;
    const landed = () => {
      if (stage) advance(player, stage);
      if (rest.length === 0) return;
      TaskManager.submit(new CountdownTask(player, TALK_AFTER_LANDING, () => {
        if (player.isRegistered() && player.getHitpoints() > 0) startTranscript(api, player, npcId, PAGE, "starting-off", () => rest);
      }));
    };
    if (harmony !== null && harmony !== atMosLeHarmless(player)) landed();
    else carrySoon(player, { landed });
  }

  const TO_HARMONY_QUESTION = "Would you like me to take you to Harmony?";
  /** His first talk again, for a player who had not said yes. */
  const HEARD_OF_PIRATES = "starting-off-talking-to-brother-tranquility-again-before-being-teleported-to-harmony-island";
  const FAINTED = "at-harmony-island-cursed-with-poison-gas-going-outside-of-the-granary";
  // The recording's own words, which the Wiki's transcript has not.
  const NOT_LISTENING = "Well, if you aren't going to listen to what I have to say, you can come back when you have learned about patience!"; // tick 1100
  const SENT_BACK = "It seems that Brother Tranquility wants you to hear the full story before you move around the island."; // 1107
  const READY_TO_GO = ["Hello there, all ready to go to the island?", "I'll just transport us there now."]; // 1113-1114

  const tranquility = (text) => ({ type: "line", speaker: "Brother Tranquility", text });

  /** Before the quest starts, and for a player who went back to port before spying on Mi-Gor. */
  function firstTalk(player, npcId) {
    const started = quest.isStarted(player);
    if (!atMosLeHarmless(player)) {
      if (introState(player) < 2 && !started) return void startTranscript(api, player, npcId, PAGE, "starting-off");
      if (!started) return void turnAway(player, npcId);
      startTranscript(api, player, npcId, PAGE, "starting-off-talking-to-brother-tranquility-again-after-being-teleported-to-harmony-island");
      return;
    }
    if (introState(player) < 2) {
      startTranscript(api, player, npcId, PAGE, introState(player) === 1 ? HEARD_OF_PIRATES : "starting-off");
      return;
    }
    const setOff = stepsAfter("starting-off", started ? "rsYDSe" : "8mPY7H", { from: true });
    startTranscript(api, player, npcId, PAGE, "starting-off",
      () => [...READY_TO_GO.map(tranquility), ...(started ? setOff.slice(0, 1) : setOff)]);
  }

  /** Somebody who walked off from his story on Harmony goes back to port, to hear it from the start of the trip. */
  function turnAway(player, npcId) {
    const back = () => carrySoon(player, { to: MOS_UNHEARD_TILE, landed: () => player.sendMessage(SENT_BACK) });
    startTranscript(api, player, npcId, PAGE, "starting-off", () => [tranquility(NOT_LISTENING), { type: "play", play: () => { back(); return []; } }]);
  }

  /**
   * The lamp is his to give once, and again to a player who lost it unused (Wiki: Blessed lamp). Only the ones given since
   * this was kept count as lost: an older account's may be used up.
   */
  function giveLamp(player) {
    const owed = flag(player, PENDING_LAMP_REWARD_ATTRIBUTE) || !flag(player, LAMP_GIVEN_ATTRIBUTE)
      || (!flag(player, LAMP_USED_ATTRIBUTE) && !ownsAnywhere(api, player, BLESSED_LAMP_ITEM_ID));
    if (!owed) return;
    setFlag(player, LAMP_GIVEN_ATTRIBUTE);
    const inventory = player.getInventory();
    const room = inventory.getFreeSlots() > 0;
    if (room) inventory.adds(BLESSED_LAMP_ITEM_ID, 1);
    player.setAttribute(PENDING_LAMP_REWARD_ATTRIBUTE, !room);
  }

  /** `npcId` is the form the player clicked, whose head the chat shows: the healed monk's from the operation on. */
  function talkToTranquility(player, npcId) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE && (flag(player, PENDING_LAMP_REWARD_ATTRIBUTE) || flag(player, LAMP_GIVEN_ATTRIBUTE))) giveLamp(player);
    if (stage < STAGE_SPIED) return firstTalk(player, npcId);
    let variant;
    if (stage >= STAGE_COMPLETE) {
      variant = "post-quest-dialogue-talking-to-brother-tranquility";
    } else if (stage >= STAGE_BOSS_KILLED) {
      variant = "talking-to-brother-tranquility";
    } else if (stage >= STAGE_OPERATION) {
      variant = "giving-brother-tranquility-the-good-news";
    } else if (stage >= STAGE_LIST) {
      variant = atMosLeHarmless(player)
        ? "talking-to-brother-tranquility-at-mos-le-harmless"
        : "talking-to-brother-tranquility-at-harmony-island";
    } else if (stage >= STAGE_DOCTOR_SENT) {
      variant = "talking-to-brother-tranquility-at-mos-le-harmless";
    } else if (stage >= STAGE_DOCTOR_TASK) {
      variant = "at-harmony-island-cursed-with-poison-gas-talking-to-brother-tranquility-after-reciting-the-prayer-talking-to-brother-tranquility-again";
    } else if (stage === STAGE_WARDED) {
      variant = "at-harmony-island-cursed-with-poison-gas-talking-to-brother-tranquility-after-reciting-the-prayer";
    } else if (stage === STAGE_GAS && !atMosLeHarmless(player)) {
      variant = "at-harmony-island-cursed-with-poison-gas-talking-to-brother-tranquility";
    } else if (stage >= STAGE_REPORTED) {
      // Ours: at stage 5 too, for a player who left Harmony before the prayer. It belongs in the granary, and no source
      // shows him at port then.
      variant = BOOK_TALK;
    } else {
      variant = "reporting-back-to-brother-tranquility";
    }
    startTranscript(api, player, npcId, PAGE, variant,
      stage >= STAGE_COMPLETE
        ? (steps) => handOverAnchor(player, resolvePostQuestTransport(steps, atMosLeHarmless(player)))
        : undefined);
  }

  const BOOK_TALK = "reporting-back-to-brother-tranquility-talking-to-brother-tranquility-at-mos-le-harmless";

  function ownsAnchor(player) {
    const containers = [player.getInventory(), player.getEquipment(), ...(player.getBanks?.() ?? [])];
    return ANY_ANCHOR_ITEM_IDS.some((id) => containers.some((c) => (c?.getAmount?.(id) ?? 0) > 0));
  }

  /**
   * With no anchor, the Wiki's hand-over takes the place of "Not really..." and his answer to it. The receive step
   * goes before his line, so the anchor arrives on the tick the line shows (rsprox 3030 tick 4859).
   */
  function handOverAnchor(player, steps) {
    if (ownsAnchor(player)) return steps;
    const page = loadTranscripts(api)?.["Brother Tranquility"]?.variants?.["standard-dialogue-after-completing-the-great-brain-robbery"];
    const handover = page?.find((step) => step.id === ANCHOR_HANDOVER_CONDITION_ID)?.steps;
    if (!handover) return steps;
    const [line, receive, thanks] = handover;
    return [...steps.slice(0, 2), receive, line, thanks, ...steps.slice(4)];
  }

  function handleAnchorReceive(event) {
    if (event.stepId !== ANCHOR_RECEIVE_ID || !TRANQUILITY_NPC_IDS.has(event.npcId)) return;
    event.handled = true;
    if (!ownsAnchor(event.player)) giveReward(event.player, BROKEN_ANCHOR_ITEM_ID);
  }

  function answerRepairCondition(event) {
    if (event.npcId !== SMITH_NPC_ID) return null;
    const { player, stepId } = event;
    if (stepId === ANCHOR_REPAIR_CONDITION_ID) return held(player, BROKEN_ANCHOR_ITEM_ID);
    if (stepId === ANCHOR_TOO_POOR_CONDITION_ID) return !held(player, COINS_ITEM_ID, ANCHOR_REPAIR_COST);
    if (stepId === ANCHOR_CAN_PAY_CONDITION_ID) return held(player, COINS_ITEM_ID, ANCHOR_REPAIR_COST);
    return null;
  }

  /** Smith's "Yes please." to the 230,000 coins; the anchor's slot takes the repaired one. */
  function repairAnchor({ player, npcId, option }) {
    if (npcId !== SMITH_NPC_ID || option !== "Yes please.") return;
    if (!held(player, BROKEN_ANCHOR_ITEM_ID) || !held(player, COINS_ITEM_ID, ANCHOR_REPAIR_COST)) return;
    const inventory = player.getInventory();
    const slot = inventory.getSlotForItemId(BROKEN_ANCHOR_ITEM_ID);
    inventory.deleteNumber(COINS_ITEM_ID, ANCHOR_REPAIR_COST);
    inventory.setItem(slot, new Item(BARRELCHEST_ANCHOR_ITEM_ID, 1));
    inventory.refreshItems();
  }

  /**
   * His brainless body only babbles, and never moves the quest. The Wiki has one talk for it and the monks beside it
   * and calls the speaker "Monk" there; ours: the babble comes from the body that was clicked.
   */
  function talkToTranquilityBody(player) {
    const asBody = (step) => (step.type === "line" ? { ...step, speaker: "Brother Tranquility" } : step);
    startTranscript(api, player, TRANQUILITY_BODY_NPC_ID, PAGE,
      "starting-off-talking-to-the-monks-inside-the-mill-talking-to-the-monks-or-brother-tranquility-below-the-mill",
      (steps) => steps.map((step) => (step.type !== "random" ? step
        : { ...step, options: step.options.map((option) => ({ ...option, steps: option.steps.map(asBody) })) })));
  }

  function talkToRufus(player) {
    const stage = quest.getStage(player);
    // The shipping order is droppable; the pinned helper notes Rufus replaces a
    // lost one, so hand it back before the "again" conversation.
    if (stage >= STAGE_ORDER && stage < STAGE_DOCTOR_SENT && !held(player, SHIPPING_ORDER_ITEM_ID)) {
      giveItem(player, SHIPPING_ORDER_ITEM_ID, 1);
    }
    const variant = stage >= STAGE_RUFUS ? "talking-to-rufus-talking-to-rufus-again" : "talking-to-rufus";
    startTranscript(api, player, RUFUS_CHAT_ID, PAGE, variant);
  }

  /** What the player says to themselves outside the shop, and who walks by, for the cutscene. */
  function catSteps() {
    const steps = stepsAfter("talking-to-rufus", "gxfU1O");
    const passing = steps.findIndex((step) => step.id === "ubN0Yb"), box = steps.findIndex((step) => step.id === "WQEzfV");
    return {
      thoughts: steps.slice(0, passing),
      passing: steps.slice(passing + 1, passing + 3).map((step) => step.text),
      idea: steps.slice(passing + 3, box),
      box: steps[box].text,
    };
  }

  function talkToFenkenstrainAtHarmony(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      startTranscript(api, player, FENKENSTRAIN_CHAT_ID, PAGE, "post-quest-dialogue-talking-to-dr-fenkenstrain");
      return;
    }
    if (stage >= STAGE_OPERATION) {
      startTranscript(api, player, FENKENSTRAIN_CHAT_ID, PAGE, "retrieving-the-items-for-dr-fenkenstrain-talking-to-dr-fenkenstrain-again");
      return;
    }
    if (!flag(player, DOCTOR_LIST_ATTRIBUTE)) {
      startTranscript(api, player, FENKENSTRAIN_CHAT_ID, PAGE, "talking-to-dr-fenkenstrain-at-harmony-island");
      return;
    }
    const lines = handInLines(player);
    const all = IMPLEMENTS.every((entry) => player.getInventory().getAmount(entry.id) >= wanted(player, entry));
    if (lines.length > 0 || all) {
      // Chosen now: he has nothing of it yet as the talk begins.
      startTranscript(api, player, FENKENSTRAIN_CHAT_ID, PAGE, CHECKING,
        (steps) => [...lines, ...steps.find((step) => step.id === (all ? "5XpYrd" : "oVNz0H")).steps]);
      return;
    }
    startTranscript(api, player, FENKENSTRAIN_CHAT_ID, PAGE, "talking-to-dr-fenkenstrain-at-harmony-island-talking-to-dr-fenkenstrain-again");
  }

  const CHECKING = `${HAND_IN_PAGE}-checking-the-requirements`;
  /** The operation: "..." and a curtain for six ticks, with its jingle (3397-3403). */
  const OPERATION = { ticks: 6, uid: (161 << 16) | 1, overlay: 514, jingle: 244 }; // brain_cat_overlay, brain_op_jingle

  function endOperation(player) {
    if (!operating.delete(player)) return false;
    player.getPacketSender().closeSubInterface(OPERATION.uid);
    return true;
  }

  function operate(event) {
    const { player } = event;
    // Something he was to be handed has gone in the meantime.
    if (!hasAllImplements(player)) {
      event.handled = event.end = true;
      return;
    }
    operating.add(player);
    event.box = { statement: true, holdTicks: OPERATION.ticks, advance: true };
    player.getPacketSender().sendSubInterface(OPERATION.uid, OPERATION.overlay, 1);
    player.getPacketSender().sendJingle(OPERATION.jingle, 0);
    // Its own key and not the box's: whatever ends the talk, the curtain goes.
    TaskManager.submit(new CountdownTask({}, OPERATION.ticks, () => {
      if (endOperation(player) && player.isRegistered()) advance(player, STAGE_OPERATION);
    }));
  }

  function talkToFenkenstrainAtCastle(player) {
    const stage = quest.getStage(player);
    if (!flag(player, DOCTOR_TOLD_ATTRIBUTE)) {
      startTranscript(api, player, FENKENSTRAIN_CHAT_ID, PAGE, "talking-to-dr-fenkenstrain");
      return;
    }
    if (stage <= STAGE_RUFUS) {
      startTranscript(api, player, FENKENSTRAIN_CHAT_ID, PAGE, "talking-to-rufus-talking-to-dr-fenkenstrain-before-building-the-crate");
      return;
    }
    if (stage === STAGE_CRATE_BUILT) {
      startTranscript(api, player, FENKENSTRAIN_CHAT_ID, PAGE, "building-the-crate-talking-to-dr-fenkenstrain-before-building-the-false-bottom");
      return;
    }
    if (stage === STAGE_BOTTOM_BUILT) {
      startTranscript(api, player, FENKENSTRAIN_CHAT_ID, PAGE, "building-the-crate-building-the-false-bottom-talking-to-dr-fenkenstrain-after-building-the-false-bottom");
      return;
    }
    startTranscript(api, player, FENKENSTRAIN_CHAT_ID, PAGE, "building-the-crate-storing-the-mechanical-cats-talking-to-dr-fenkenstrain-after-filling-up-the-crate-with-mechanical-cats");
  }

  function talkToMonk(player, event) {
    const stage = quest.getStage(player);
    if (stage < STAGE_BOSS || stage > STAGE_BOSS_KILLED) return false;
    event.handled = true;
    const skills = player.getSkillManager();
    const full = skills.getCurrentLevel(Skill.PRAYER) >= skills.getMaxLevel(Skill.PRAYER);
    startTranscript(
      api,
      player,
      MONK_CHAT_ID,
      PAGE,
      full ? "talking-to-the-cured-monks-with-full-prayer-points" : "talking-to-the-cured-monks-with-partial-prayer-points"
    );
    return true;
  }

  function handleNpcInteraction(event) {
    const { player, npcId } = event;
    const action = String(event.definition?.getActions?.()?.[event.clickType - 1] ?? "");
    if (MIGOR_NPC_IDS.has(npcId)) {
      if (action !== "Confront" && action !== "Talk-to") return;
      if (quest.getStage(player) !== STAGE_BOSS) return;
      event.handled = true;
      if (npcsByPlayer.get(player)?.barrelchest) return;
      startTranscript(api, player, MIGOR_CHAT_ID, PAGE, "confronting-mi-gor");
      return;
    }
    if (TRANQUILITY_NPC_IDS.has(npcId) && (action === "Talk-to" || action === "Transport")) {
      event.handled = true;
      // From the doctor's arrival on it needs no talk (tick 3450, at stage 18); before that he has only the quest's own trips.
      if (action === "Transport" && quest.getStage(player) >= STAGE_LIST) carryAcross(player);
      else talkToTranquility(player, npcId);
      return;
    }
    if (action !== "Talk-to") return;
    if (npcId === TRANQUILITY_BODY_NPC_ID) {
      event.handled = true;
      talkToTranquilityBody(player);
      return;
    }
    if (RUFUS_NPC_IDS.has(npcId)) {
      if (quest.getStage(player) < STAGE_DOCTOR_TASK) return;
      event.handled = true;
      talkToRufus(player);
      return;
    }
    if (FENKENSTRAIN_NPC_IDS.has(npcId)) {
      if (nearLocation(event.location, HARMONY_DOCTOR_TILE, 12)) {
        if (quest.getStage(player) < STAGE_LIST) return;
        event.handled = true;
        talkToFenkenstrainAtHarmony(player);
        return;
      }
      if (quest.getStage(player) < STAGE_DOCTOR_TASK) return;
      event.handled = true;
      talkToFenkenstrainAtCastle(player);
      return;
    }
    if (MONK_NPC_IDS.has(npcId)) {
      talkToMonk(player, event);
    }
  }

  function handleNpcDeath(event) {
    const player = event.killer?.isPlayer?.() ? event.killer : null;
    if (event.npcId === BARRELCHEST_NPC_ID) {
      const entry = player ? npcsByPlayer.get(player) : null;
      if (entry?.barrelchest) delete entry.barrelchest;
      if (!player) return;
      // It lies under his middle.
      if (event.location) {
        const location = locationOf(event.location);
        drop(player, new Item(BROKEN_ANCHOR_ITEM_ID, 1), new Location(location.getX() + 1, location.getY() + 1, location.getZ()), "Barrelchest anchor");
      }
      if (quest.getStage(player) === STAGE_BOSS) {
        quest.setStage(player, STAGE_BOSS_KILLED);
        const box = new DialogueChainBuilder();
        box.add(new ItemStatementDialogue(0, BROKEN_ANCHOR_ITEM_ID, stepsAfter("confronting-mi-gor", "5NBaCF", { from: true })[0].text));
        player.getDialogueManager().startDialogues(box);
      }
      return;
    }
    if (!SOREBONES_NPC_IDS.has(event.npcId) || !player || !event.location) return;
    if (quest.getStage(player) !== STAGE_DOOR_BLOWN) return;
    // Each new kill targets the first missing implement. If the last drop was
    // left on the floor, the next kill duplicates it as the Wiki walkthrough warns.
    const next = nextSorebonesDrop(player);
    if (next) drop(player, new Item(next.id, next.amount), locationOf(event.location), next.name, event.npc?.getPrivateArea?.());
  }

  /** A quest drop, with the line the chat has for one (ticks 3201, 3275 and 3619). */
  function drop(player, item, location, name, area) {
    api.getItemOnGroundManager().registerLocation(player, item, location, area);
    player.sendMessage(`<col=ef1020>Untradeable drop: ${item.getAmount() > 1 ? `${item.getAmount()} x ` : ""}${name}</col>`);
  }

  // ==========================================================================
  // Objects and items
  // ==========================================================================

  /** Somebody on Harmony who never started the quest, trying the windmill or the statue (the Wiki's Harmony Island page; rsprox 234/808 tick 3876). */
  function sendAway(player) {
    if (quest.isStarted(player)) return false;
    player.sendMessage(SENT_AWAY_LINE);
    player.moveTo(cloneLocation(MOS_LANDING_TILE));
    return true;
  }

  /** Eight ticks of pulling (1185-1193): the statue moves at the fourth and has uncovered the hole at the eighth. */
  function pullStatue(event) {
    event.handled = true;
    const { player, object } = event;
    if (sendAway(player) || quest.isComplete(player)) return;
    if (ObstacleRunner.isBusy(player) || !player.getMovementQueue().getMobility().canMove()) return;
    ObstacleRunner.run({ player, object }, [
      { anim: PULL_STATUE }, { areaSound: PULL_STATUE_SOUND, at: [3794, 2844, 0], radius: 10 }, { wait: 4 },
      { varbit: [VARBIT_STATUE, 1] }, { objAnim: STATUE_MOVES }, { wait: 4 },
      { run: () => statuePulled.add(player) }, { msg: "You pull the statue, revealing the hole underneath..." },
    ], { onFinish: () => sendStory(player) });
  }

  /**
   * Down the hole into the tunnel's dry end, with or without the diving gear (rsprox 3032 tick 6430, a finished account
   * without it). During the quest a box there tells the player to bring the gear (1203), or that it is a good job they did.
   */
  function climbDownStatue(event) {
    event.handled = true;
    const player = event.player;
    if (sendAway(player) || ObstacleRunner.isBusy(player) || !player.getMovementQueue().getMobility().canMove()) return;
    ObstacleRunner.run({ player }, [
      { wait: 1 }, { walk: HOLE_PATH, arrive: true }, { wait: 3 }, { tele: HOLE_LANDING }, { run: () => tellOfHole(player) },
    ]);
  }

  function tellOfHole(player) {
    player.sendMessage(HOLE_LINE);
    const complete = quest.isComplete(player);
    if (!complete) {
      setFlag(player, FLOOD_ATTRIBUTE);
      sendStory(player);
    }
    if (complete && !hasDivingGear(player)) return;
    const box = new DialogueChainBuilder();
    box.add(new DoubleItemStatementDialogue(0, ItemIdentifiers.DIVING_APPARATUS, ItemIdentifiers.FISHBOWL_HELMET,
      hasDivingGear(player) ? FLOODED_LINE : BRING_GEAR_LINE));
    player.getDialogueManager().startDialogues(box);
  }

  function peerThroughPeephole(event) {
    event.handled = true;
    const player = event.player;
    if (!quest.isStarted(player) || quest.isComplete(player)) {
      player.sendMessage("You do not think there will be anything interesting to see through that.");
      return;
    }
    startTranscript(
      api,
      player,
      TRANQUILITY_CHAT_ID,
      PAGE,
      "starting-off-sneaking-past-the-tunnel-into-the-library",
      (steps) => selectCondition(steps, flag(player, PEEPHOLE_ATTRIBUTE) ? "v0Tj_f" : "MRxv-w")
    );
  }

  function handleBrokenStairs(event, action) {
    if (action !== "Repair" && action !== "Climb") return;
    event.handled = true;
    const player = event.player;
    if (!quest.isStarted(player) || quest.isComplete(player)) return;
    const tell = () => {
      stairsAction.set(player, action === "Repair" ? "repair" : "climb");
      startTranscript(api, player, TRANQUILITY_CHAT_ID, PAGE,
        "starting-off-exploring-the-island-before-investigating-the-statue-interacting-with-the-stairs-while-underwater");
    };
    if (action === "Repair" && !stairsFixed(player)) {
      build(player, {
        nails: STAIRS_NAILS,
        missing: tell,
        ready: (nails) => !stairsFixed(player) && hasStairsMaterials(player, nails),
        finish: () => {
          player.getInventory().deleteNumber(PLANK_ITEM_ID, STAIRS_PLANKS);
          setFlag(player, STAIRS_FIXED_ATTRIBUTE);
          sendStory(player);
          player.sendMessage("You repair the steps.");
        },
      });
      return;
    }
    tell();
  }

  /** The Wiki's item spawns, which ground-items.json is imported from, do not list it. */
  function placeShipTinderbox() {
    const { GroundItemState, Item, ItemOnGround, ItemOnGroundManager, Location } = api.core;
    ItemOnGroundManager.register(new ItemOnGround(GroundItemState.SEEN_BY_EVERYONE, undefined, new Location(SHIP_TINDERBOX.x, SHIP_TINDERBOX.y, SHIP_TINDERBOX.z),
      new Item(ItemIdentifiers.TINDERBOX_3), false, SHIP_TINDERBOX.respawnTicks, null, true));
  }

  /**
   * The map's multiloc reaches Ladders' named hook or the recorded stairs (LocTeleports) with its own
   * id, so broken stairs are claimed through ladders:climb as well. Fixed stairs go on to the recorded
   * crossing.
   */
  function claimStairsClimb(request) {
    const { object, player } = request;
    if (climbLibraryLadder(request)) return;
    const definition = object && ObjectDefinition.forPlayer(object.getId(), player);
    // The water is the plane above the dry tunnel, so "up" from it is plane 0, on the same tile (tick 1338).
    if (definition?.id === WEST_STAIRS_OBJECT_ID && player.getLocation().getZ() === 1) {
      request.handled = true;
      api.emitCustomEvent("ladders:climbUp", { player, object, destination: cloneLocation(TUNNEL_TILE) });
      return;
    }
    if (definition?.id !== BROKEN_STAIRS_OBJECT_ID) return;
    handleBrokenStairs(request, objectAction({ definition, clickType: request.clickType }));
  }

  /** The ladder between the tunnel's dry end and the library. */
  function climbLibraryLadder(event) {
    const up = event.objectId === TUNNEL_LADDER_OBJECT_ID;
    if (!up && event.objectId !== LIBRARY_LADDER_OBJECT_ID) return false;
    event.handled = true;
    api.emitCustomEvent(up ? "ladders:climbUp" : "ladders:climbDown", {
      player: event.player,
      object: event.object,
      destination: cloneLocation(up ? SECRET_ROOM_TILE : TUNNEL_LADDER_TILE),
      // The library is in the monastery, so this way in leads to the fight as the west door does.
      onArrival: () => { if (up && quest.getStage(event.player) === STAGE_BOSS) enterMonastery(event.player, SECRET_ROOM_TILE); },
    });
    return true;
  }

  /**
   * The ship's locker is one object for every player: Open and Close are loc-swaps.json rows (rsprox
   * 3032 ticks 6082-6386), so it shuts by itself for the next player. Only its Search is the quest's.
   */
  function searchLocker(event) {
    event.handled = true;
    const player = event.player;
    if (quest.getStage(player) < STAGE_LIST || quest.isComplete(player)) {
      player.sendMessage("You do not need some fuse from there right now.");
      return;
    }
    startTranscript(api, player, FENKENSTRAIN_CHAT_ID, PAGE, "retrieving-the-items-for-dr-fenkenstrain-zombie-ship-taking-the-fuse");
  }

  /**
   * The locker sits in the ship's hull with only its own tile and the tile to the
   * east walkable, so the generic approach lands on the object itself. Route the
   * click to the nearest free adjacent tile instead.
   */
  function routeLocker(event) {
    if (event.objectId !== LOCKER_OBJECT_ID && event.objectId !== LOCKER_SEARCHED_OBJECT_ID) return;
    const tile = event.object?.getLocation?.();
    if (!tile) return;
    const position = event.player.getLocation();
    const privateArea = event.player.getPrivateArea?.() ?? null;
    let best = null;
    for (const [x, y] of [
      [tile.getX() + 1, tile.getY()],
      [tile.getX() - 1, tile.getY()],
      [tile.getX(), tile.getY() + 1],
      [tile.getX(), tile.getY() - 1],
    ]) {
      const stand = new Location(x, y, tile.getZ());
      if (RegionManager.blocked(stand, privateArea)) continue;
      const distance = Math.max(Math.abs(x - position.getX()), Math.abs(y - position.getY()));
      if (!best || distance < best.distance) best = { x, y, distance };
    }
    if (!best) return;
    event.destination = { x: best.x, y: best.y, z: tile.getZ() };
  }

  function searchBookcase(event) {
    if (!nearLocation(event.location, BOOKCASE_TILE, 2)) return;
    event.handled = true;
    const player = event.player;
    if (quest.getStage(player) < STAGE_REPORTED || quest.isComplete(player)) {
      player.sendMessage("You search the books...");
      player.sendMessage("You find nothing to interest you.");
      return;
    }
    startTranscript(api, player, TRANQUILITY_CHAT_ID, PAGE, "finding-the-book-of-prayers");
  }

  /** The crate's parts and its false bottom (ticks 2226-2259); without what it takes the player is told what is missing. */
  function buildCrate(event) {
    event.handled = true;
    const player = event.player;
    if (quest.getStage(player) !== STAGE_RUFUS) return;
    build(player, {
      nails: CRATE_NAILS,
      missing: () => startTranscript(api, player, FENKENSTRAIN_CHAT_ID, PAGE, "building-the-crate", (steps) => selectCondition(steps, "GeClIU")),
      ready: (nails) => quest.getStage(player) === STAGE_RUFUS && canBuildCrate(player, nails),
      finish: () => {
        player.getInventory().deleteNumber(CRATE_PART_ITEM_ID, CRATE_PART_COUNT);
        player.setAttribute(CATS_ATTRIBUTE, 0);
        quest.setStage(player, STAGE_CRATE_BUILT);
        spam(player, "You build the crate.");
      },
    });
  }

  function buildFalseBottom(event) {
    event.handled = true;
    const player = event.player;
    if (quest.getStage(player) !== STAGE_CRATE_BUILT) return;
    build(player, {
      nails: BOTTOM_NAILS,
      missing: () => startTranscript(api, player, FENKENSTRAIN_CHAT_ID, PAGE, "building-the-crate-building-the-false-bottom",
        (steps) => selectCondition(steps, "thuAxc")),
      ready: (nails) => quest.getStage(player) === STAGE_CRATE_BUILT && canBuildBottom(player, nails),
      finish: () => {
        player.getInventory().deleteNumber(PLANK_ITEM_ID, BOTTOM_PLANKS);
        quest.setStage(player, STAGE_BOTTOM_BUILT);
        spam(player, "You build a false bottom into the crate.");
      },
    });
  }

  /**
   * Cats into the crate: every one held of `itemIds`, up to the ten it takes ("You add a few fake cats to the crate",
   * and the guide notes varbit 3392 going 0 to 10).
   */
  function storeCats(player, itemIds) {
    const missing = CAT_TARGET - catCount(player);
    let stored = 0;
    for (const id of itemIds) {
      const amount = Math.min(player.getInventory().getAmount(id), missing - stored);
      if (amount <= 0) continue;
      player.getInventory().deleteNumber(id, amount);
      stored += amount;
    }
    if (stored === 0 && missing > 0) {
      player.sendMessage("Nothing interesting happens.");
      return;
    }
    player.setAttribute(CATS_ATTRIBUTE, catCount(player) + stored);
    if (catCount(player) >= CAT_TARGET) {
      advance(player, STAGE_CATS_FILLED);
      spam(player, "You fill the crate with fake cats.");
      return;
    }
    sendStory(player);
    startTranscript(api, player, FENKENSTRAIN_CHAT_ID, PAGE, "building-the-crate-storing-the-mechanical-cats",
      (steps) => selectCondition(steps, "YSxZaM"));
  }

  /**
   * "Check" on the crate with the doctor in it (ticks 2673-2679). It gives a lost shipping order again as well (Wiki: Shipping
   * order; it needs no Ring of Charos).
   */
  function checkCrate(event) {
    event.handled = true;
    const { player } = event;
    if (quest.getStage(player) !== STAGE_ORDER) return;
    if (!held(player, SHIPPING_ORDER_ITEM_ID)) giveItem(player, SHIPPING_ORDER_ITEM_ID);
    startTranscript(api, player, FENKENSTRAIN_CHAT_ID, PAGE, "building-the-crate", () => [
      { player: "Are you alright?" },
      { type: "line", speaker: "Fenkenstrain in a box", text: "I'm in a box of fake cats! How could I possibly be alright? Hurry up, so I can get out." },
      { player: "I'm on it." },
    ]);
  }

  function handleObjectInteraction(event) {
    // A map multiloc is clicked by its own id and shows the child its varbit picks.
    const objectId = event.definition?.id ?? event.objectId;
    if (climbLibraryLadder(event)) return;
    if (objectId === STATUE_OBJECT_ID) {
      if (objectAction(event) === "Pull") pullStatue(event);
      return;
    }
    if (objectId === STATUE_PULLED_OBJECT_ID) {
      if (objectAction(event) === "Climb-down") climbDownStatue(event);
      return;
    }
    if (objectId === PEEPHOLE_OBJECT_ID) {
      if (objectAction(event) === "Peer-through") peerThroughPeephole(event);
      return;
    }
    if (objectId === BROKEN_STAIRS_OBJECT_ID) {
      handleBrokenStairs(event, objectAction(event));
      return;
    }
    if (objectId === LOCKER_SEARCHED_OBJECT_ID) {
      if (objectAction(event) === "Search") searchLocker(event);
      return;
    }
    if (objectId === EDGEVILLE_BOOKCASE_OBJECT_ID) {
      if (objectAction(event) === "Search") searchBookcase(event);
      return;
    }
    if (objectId === CRATE_HOTSPOT_OBJECT_ID) {
      if (objectAction(event) === "Build") buildCrate(event);
      return;
    }
    if (objectId === CRATE_BOTTOMLESS_OBJECT_ID) {
      if (objectAction(event) === "Add-bottom") buildFalseBottom(event);
      return;
    }
    if (objectId === CRATE_EMPTY_OBJECT_ID) {
      if (objectAction(event) !== "Fill" || quest.getStage(event.player) !== STAGE_BOTTOM_BUILT) return;
      event.handled = true;
      storeCats(event.player, [WOODEN_CAT_ITEM_ID, WOODEN_CAT_NOTED_ITEM_ID]);
      return;
    }
    if (objectId === CRATE_CLOSED_OBJECT_ID && objectAction(event) === "Check") checkCrate(event);
  }

  function handleItemOnObject(event) {
    const { player, itemId } = event;
    // The door and the fuses are known by the map's own id, the crate by the child it shows.
    const door = event.objectId === MONASTERY_ENTRANCE_OBJECT_ID || FUSE_OBJECT_IDS.has(event.objectId);
    const objectId = door ? event.objectId : event.definition?.id ?? event.objectId;
    if (
      itemId === SHIPPING_ORDER_ITEM_ID &&
      (objectId === CRATE_FILLED_OBJECT_ID || objectId === CRATE_CLOSED_OBJECT_ID)
    ) {
      event.handled = true;
      if (quest.getStage(player) !== STAGE_ORDER) return;
      startTranscript(
        api,
        player,
        FENKENSTRAIN_CHAT_ID,
        PAGE,
        "smuggling-dr-fenkenstrain-out-of-the-castle-sending-dr-fenkenstrain-to-harmony-island"
      );
      return;
    }
    if (
      (itemId === WOODEN_CAT_ITEM_ID || itemId === WOODEN_CAT_NOTED_ITEM_ID) &&
      objectId === CRATE_EMPTY_OBJECT_ID
    ) {
      event.handled = true;
      if (quest.getStage(player) !== STAGE_BOTTOM_BUILT) return;
      storeCats(player, [itemId]);
      return;
    }
    if (objectId === MONASTERY_ENTRANCE_OBJECT_ID && quest.getStage(player) === STAGE_LIST) {
      const placed = Door.hasKeg(player);
      if (KEG_ITEM_IDS.includes(itemId) && !placed) {
        event.handled = true;
        Door.placeKeg(player, itemId);
      } else if (itemId === FUSE_ITEM_ID && doorSetup(player) !== createDoor.SETUP.FUSE) {
        event.handled = true;
        if (placed) Door.placeFuse(player, itemId);
        else refuseFuse(player);
      }
      return;
    }
    if (FUSE_OBJECT_IDS.has(objectId) && TINDERBOX_ITEM_IDS.includes(itemId)) {
      if (quest.getStage(player) !== STAGE_LIST || doorSetup(player) !== createDoor.SETUP.FUSE) return;
      event.handled = true;
      Door.light(player);
      return;
    }
    if (CRATE_OBJECT_IDS.has(objectId)) {
      if (quest.getStage(player) < STAGE_RUFUS) return;
      event.handled = true;
      player.sendMessage("Nothing interesting happens.");
    }
  }

  function doorSetup(player) {
    return Number(player.getAttribute(DOOR_ATTRIBUTE)) || 0;
  }

  /** The door, boarded up from the doctor's shipment on (2691), and the fuse before it, as the player left them. */
  function showDoor(player) {
    const { BOARDED, BLOWN } = createDoor.SETUP;
    const stage = quest.getStage(player);
    if (stage >= STAGE_DOOR_BLOWN) Door.send(player, BLOWN);
    else if (stage < STAGE_DOCTOR_SENT) Door.send(player, 0);
    else Door.send(player, (stage === STAGE_LIST && doorSetup(player)) || BOARDED);
  }

  /** Harmony Island with its ship, and the cellars and tunnel under it; the player's own monastery is there too. */
  function onHarmony(player, tile) {
    const area = npcsByPlayer.get(player)?.area;
    const location = area?.holds(tile) ? area.toMap(tile) : tile;
    const x = location.getX(), y = location.getY();
    return x >= 3771 && x <= 3840 && ((y >= 2813 && y <= 2881) || (y >= 9213 && y <= 9281));
  }

  /**
   * Wiki transcript, "Teleporting away": the gunpowder and the fuse stay on the island. Ours: a death there takes both
   * as well, without the line, as its respawn is no teleport.
   */
  function leaveExplosives(player, target) {
    if (!player.isPlayer?.() || player.getHitpoints() <= 0 || !onHarmony(player, player.getLocation()) || onHarmony(player, target)) return;
    const keg = held(player, PACK_KEG_ITEM_ID);
    if (!keg && !held(player, FUSE_ITEM_ID)) return;
    removeExplosives(player);
    if (respawning.has(player)) return;
    player.sendMessage(`For the sake of safety, you have to leave the ${keg ? "gunpowder" : "fuse"} behind when you teleport.`);
  }

  function removeExplosives(player) {
    for (const itemId of [PACK_KEG_ITEM_ID, FUSE_ITEM_ID]) {
      const amount = player.getInventory().getAmount(itemId);
      if (amount > 0) player.getInventory().deleteNumber(itemId, amount);
    }
  }

  function handleItemOnItem(event) {
    const ids = [event.usedItemId, event.usedWithItemId];
    if (!ids.includes(FUSE_ITEM_ID) || !KEG_ITEM_IDS.some((itemId) => ids.includes(itemId))) return;
    event.handled = true;
    if (quest.getStage(event.player) === STAGE_LIST) refuseFuse(event.player);
  }

  /** The Wiki's line for the fuse with no keg at the door yet. */
  function refuseFuse(player) {
    startTranscript(api, player, FENKENSTRAIN_CHAT_ID, PAGE, "retrieving-the-items-for-dr-fenkenstrain-lighting-the-fuse",
      (steps) => selectCondition(steps, "tX9fK6"));
  }

  /** The kegs on the crashed ship are endless stock for the quest (Wiki, Keg (dummy item)): the spell gets this line. */
  function refuseKegTelegrab(request) {
    const { player, groundItem } = request;
    if (request.allow === false || groundItem?.isStaticSpawn?.() !== true || groundItem.getItem().getId() !== KEG_ITEM_ID) return;
    request.allow = false;
    player.sendMessage("The barrel is too unstable to telegrab.");
  }

  function handleGroundItemPickup(event) {
    const { player, groundItemId } = event;
    if (groundItemId !== KEG_ITEM_ID) return;
    if (quest.getStage(player) < STAGE_LIST || quest.isComplete(player)) return;
    event.handled = true;
    if (heldKeg(player)) {
      player.sendMessage("You already have a barrel of gunpowder. You do not need another.");
      return;
    }
    if (player.getInventory().getFreeSlots() < 1) {
      player.sendMessage("You do not have enough free inventory space to take that.");
      return;
    }
    startTranscript(
      api,
      player,
      FENKENSTRAIN_CHAT_ID,
      PAGE,
      "retrieving-the-items-for-dr-fenkenstrain-zombie-ship-taking-the-keg-of-gunpowder"
    );
  }

  /** Whether a lectern (any, a player-owned house's too) stands within this many tiles of the player. */
  const LECTERN_RADIUS = 5;
  function nearLectern(player) {
    const { MapObjects, ObjectDefinition, Location } = api.core;
    const at = player.getLocation();
    for (let dx = -LECTERN_RADIUS; dx <= LECTERN_RADIUS; dx++) {
      for (let dy = -LECTERN_RADIUS; dy <= LECTERN_RADIUS; dy++) {
        const tile = new Location(at.getX() + dx, at.getY() + dy, at.getZ());
        for (const object of MapObjects.getObjectsAt(tile, player.getPrivateArea?.() ?? null)) {
          if (/lectern/i.test(ObjectDefinition.forId(object.getId())?.getName?.() ?? "")) return true;
        }
      }
    }
    return false;
  }

  function readPrayerBook(event) {
    const player = event.player;
    if (event.itemId !== PRAYER_BOOK_ITEM_ID) return false;
    // `prayer-book:read` { player, nearLectern }: Leagues' "Read a prayer book near a lectern" (ours: within 5 tiles).
    api.emitCustomEvent("prayer-book:read", { player, nearLectern: nearLectern(player) });
    setFlag(player, BOOK_READ_ATTRIBUTE);
    sendStory(player);
    openBook(player, BOOK_TITLE, BOOK_PAGES);
    player.sendMessage(stepsAfter("finding-the-book-of-prayers-interacting-with-the-book-of-prayers", "5zdfR6", { from: true })[0].text);
    return true;
  }

  // Its four pages as the recording has them (ticks 1513 and 1516).
  const BOOK_TITLE = "  Prayer of Deliverance from Poisons.";
  const BOOK_PAGES = bookPagesFromSpreads([
    [[
      "  Prayer of Deliverance", "from Poisons.", "", "", "  Being the full and proper", "prayer against morbidities of",
      "the flesh caused by venoms", "and potions of both a natural", "and mystical origin.", "", "", "  Take up your blessed",
      "symbol of Saradomin, cast in", "silver. Hang it about thy", "neck, where all may see it",
    ], [
      "and thus know of your", "devotion.", "", "  Pray in a loud, clear voice", "to Saradomin for relief from", "that which ails you.",
      "Appropriate calls for aid", "should be accompanied by a", "sacrifice of Prayer energy,", "with deadlier venoms",
      "requiring a greater sacrifice.", "", "  Should the supplicant lack", "piety, they will not be cured.",
    ]],
    [[
      "  Should they possess a", "measure of piety equal or", "even greater than that which", "assails them, the poison will be",
      "reduced or even cured, while", "a like amount of Prayer", "energy will be taken to do", "this.", "", "  Be wary: should the",
      "supplicant only partially", "remove the venom through", "the application of prayer, their", "body must still bear the",
      "brunt of its wickedness.",
    ], [
      "", "  Also... (The rest of the book", "seems to have been", "vandalised, charred and", "slightly bled upon.)",
    ]],
  ]);

  function recitePrayerBook(event) {
    const player = event.player;
    if (event.itemId !== PRAYER_BOOK_ITEM_ID) return false;
    if (!flag(player, BOOK_READ_ATTRIBUTE)) {
      bookAction.set(player, "recite");
      startTranscript(
        api,
        player,
        TRANQUILITY_CHAT_ID,
        PAGE,
        "finding-the-book-of-prayers-interacting-with-the-book-of-prayers",
        (steps) => selectCondition(steps, "hP9pnH")
      );
      return true;
    }
    if (quest.getStage(player) === STAGE_GAS && createGas.inGranary(player.getLocation())) {
      wardGranary(player);
      return true;
    }
    bookAction.set(player, "recite");
    startTranscript(
      api,
      player,
      TRANQUILITY_CHAT_ID,
      PAGE,
      "finding-the-book-of-prayers-interacting-with-the-book-of-prayers",
      (steps) => selectCondition(steps, wearingHolySymbol(player) ? "5a53gY" : "Geotyj")
    );
    return true;
  }

  /** The prayer with the monks in the granary (1619 without the symbol on, 1627-1629 with it). */
  function wardGranary(player) {
    const talk = (id) => stepsAfter(GAS_TALK, id, { from: true })[0].text;
    if (!wearingHolySymbol(player)) {
      player.sendMessage(talk("Pfkymw"));
      return;
    }
    player.performAnimation(new Animation(RECITE));
    player.sendMessage(talk("UifW84"));
    advance(player, STAGE_WARDED);
    TaskManager.submit(new CountdownTask(player, 2, () => {
      if (player.isRegistered()) player.sendMessage(talk("9qzrXT"));
    }));
  }

  const GAS_TALK = "at-harmony-island-cursed-with-poison-gas-talking-to-brother-tranquility";
  const RECITE = 5864; // brain_player_pray
  const NOT_AT_CRATE = "You are nowhere near the crate; how do you expect Rufus to inspect it?"; // tick 2522

  function blowWolfWhistle(event) {
    const player = event.player;
    if (event.itemId !== WOLF_WHISTLE_ITEM_ID) return false;
    if (quest.getStage(player) !== STAGE_CATS_FILLED) return false;
    // Ours: the top of the tower counts as near it.
    if (!nearLocation(player.getLocation(), CRATE_TILE, 5)) {
      player.sendMessage(NOT_AT_CRATE);
      return true;
    }
    startTranscript(
      api,
      player,
      RUFUS_CHAT_ID,
      PAGE,
      "smuggling-dr-fenkenstrain-out-of-the-castle-summoning-rufus"
    );
    return true;
  }

  /** The blessed lamp's cache action is "Pray-over"; the reward is 5,000 XP (min level 30). */
  function prayOverLamp(event) {
    if (event.itemId !== BLESSED_LAMP_ITEM_ID) return false;
    const { player, item } = event;
    if (!held(player, BLESSED_LAMP_ITEM_ID) || flag(player, LAMP_USED_ATTRIBUTE)) return false;
    if (lampPending.get(player) === item) return false;
    lampPending.set(player, item);
    api.emitCustomEvent("xpreward:open", {
      player,
      minLevel: 30,
      title: "Choose the stat you wish to be advanced!",
      onConfirm: (skill, name) => confirmLamp(player, item, skill, name),
    });
    return true;
  }

  function confirmLamp(player, item, skill, name) {
    if (lampPending.get(player) !== item) return null;
    lampPending.delete(player);
    const inventory = player.getInventory();
    const slot = rewardSlot(player, item, BLESSED_LAMP_ITEM_ID);
    if (slot < 0) return null;
    const skills = player.getSkillManager();
    const before = skills.getExperience(skill);
    skills.addExperience(skill, 5000, true);
    if (skills.getExperience(skill) === before) return null;
    inventory.deleteAtSlot(slot, 1);
    setFlag(player, LAMP_USED_ATTRIBUTE);
    sendStory(player);
    return `Your prayer has been answered!<br>You have been awarded 5,000 experience in ${name ?? skill.getName()}!`; // tick 3704
  }

  function cancelLampChoice({ player, interfaceId }) {
    if (interfaceId === XP_REWARD_INTERFACE_ID) lampPending.delete(player);
  }

  function handleDoorToggle(request) {
    const player = request.player;
    if (WINDMILL_DOOR_OBJECT_IDS.has(request.objectId)) {
      if (player && sendAway(player)) request.handled = true;
      return;
    }
    if (request.objectId !== MONASTERY_ENTRANCE_OBJECT_ID) return;
    if (!player || !nearLocation(mapTile(player, locationOf(request.location)), MONASTERY_ENTRANCE_TILE, 1)) return;
    if (!quest.isStarted(player)) return;
    request.handled = true;
    if (quest.getStage(player) < STAGE_DOOR_BLOWN) {
      player.sendMessage("You cannot go in there now; it would probably give away the monks' plan.");
      return;
    }
    const at = mapTile(player, player.getLocation());
    if (at.getY() !== MONASTERY_ENTRANCE_TILE.getY() || at.getZ() !== 0
      || ![3804, 3806].includes(at.getX()) || doorWalks.has(player)
      || ObstacleRunner.isBusy(player) || !player.getMovementQueue().getMobility().canMove()) return;
    // The first time only, and the player goes through all the same (3155).
    if (!quest.isComplete(player) && !flag(player, DOOR_MESSAGE_ATTRIBUTE)) {
      setFlag(player, DOOR_MESSAGE_ATTRIBUTE);
      sendStory(player);
      player.sendMessage(HOLE_IN_DOOR);
    }
    // To and from the player's own monastery the door puts them on the other side at once (3479, 3499 and 3501).
    if (monasteryOf(player)) {
      leaveMonastery(player, MONASTERY_OUTSIDE_TILE);
      return;
    }
    const inwards = at.getX() === MONASTERY_OUTSIDE_TILE.getX();
    if (inwards && quest.getStage(player) === STAGE_BOSS) {
      enterMonastery(player, MONASTERY_INSIDE_TILE);
      return;
    }
    // rsprox 3032: a pause facing the unchanged blown door, then two walked tiles, silently.
    const task = ObstacleRunner.run({ player }, [
      { face: [3805, 2844] }, { wait: 2 },
      { walk: [[3805, 2844], [inwards ? 3806 : 3804, 2844]], arrive: true },
    ], { onFinish: () => doorWalks.delete(player) });
    doorWalks.set(player, task);
  }

  const HOLE_IN_DOOR = "You can't open these doors any further without destroying the front of the building. "
    + "However, you can walk through the hole quite easily.";

  function stopDoorWalk({ player }) {
    doorWalks.get(player)?.stop();
  }

  function interruptDoorWalk(mobile) {
    stopDoorWalk({ player: mobile });
  }

  // ==========================================================================
  // Transcript conditions, hooks and actions
  // ==========================================================================

  const CONDITION_ANSWERS = new Map([
    ["zsGywr", (player) => !hasStartRequirements(player)],
    ["jfYyLX", hasStartRequirements],
    ["STglHL", (player) => hasDivingGear(player)],
    ["0wZEHp", (player) => !hasDivingGear(player)],
    ["znLFz8", (player) => !hasDivingGear(player)],
    ["ZTi5gG", (player) => hasDivingGear(player)],
    ["k9SY56", (player) => stairsAction.get(player) === "repair" && !hasStairsMaterials(player)],
    ["lwrLNw", (player) => stairsAction.get(player) === "climb" && !flag(player, STAIRS_FIXED_ATTRIBUTE)],
    ["ifiDXn", () => false], // the work itself is Building.GreatBrainRobbery.js's
    ["dhS1ko", () => false],
    ["MRxv-w", (player) => !flag(player, PEEPHOLE_ATTRIBUTE)],
    ["v0Tj_f", (player) => flag(player, PEEPHOLE_ATTRIBUTE)],
    ["lIgCfE", () => false],
    ["xbT4_u", (player) => !held(player, PRAYER_BOOK_ITEM_ID)],
    ["KgNSpr", (player) => held(player, PRAYER_BOOK_ITEM_ID)],
    ["2NXPy8", (player) => !held(player, PRAYER_BOOK_ITEM_ID)],
    ["ozy2bM", () => false],
    ["Dd20UD", (player) => held(player, PRAYER_BOOK_ITEM_ID)],
    ["pQtKI-", (player) => !flag(player, BOOK_READ_ATTRIBUTE)],
    ["2fPj_D", (player) => flag(player, BOOK_READ_ATTRIBUTE)],
    ["nxxcZ1", (player) => !hasHolySymbol(player)],
    ["XVf9lp", hasHolySymbol],
    ["hP9pnH", (player) => !flag(player, BOOK_READ_ATTRIBUTE)],
    ["Geotyj", (player) => bookAction.get(player) === "recite" && !wearingHolySymbol(player)],
    ["5a53gY", (player) => bookAction.get(player) === "recite" && wearingHolySymbol(player)],
    ["LWjR89", (player) => !afflicted(player)],
    ["gyOFgt", (player) => afflicted(player)],
    ["Dd9_bz", (player) => player.getSkillManager().getCurrentLevel(Skill.PRAYER) <= 0],
    ["1JqdZv", (player) => player.getSkillManager().getCurrentLevel(Skill.PRAYER) > 0],
    ["66qPLS", (player) => !wearingCharos(player)],
    ["K5nAIL", (player) => wearingCharos(player)],
    ["ahKuot", (player) => player.getInventory().getFreeSlots() < 1],
    ["VqdO2N", (player) => player.getInventory().getFreeSlots() >= 1],
    ["jEEuzO", (player) => player.getInventory().getFreeSlots() < 1],
    ["zAYiRc", (player) => player.getInventory().getFreeSlots() >= 1],
    ["n0yk8i", (player) => quest.getStage(player) < STAGE_ORDER && !held(player, WOLF_WHISTLE_ITEM_ID)],
    ["K70N9u", (player) => player.getInventory().getFreeSlots() < 1],
    ["qNgtxQ", (player) => player.getInventory().getFreeSlots() >= 1],
    ["nN85zm", (player) => quest.getStage(player) === STAGE_RUFUS && !held(player, CRATE_PART_ITEM_ID)],
    ["9ilwOr", (player) => player.getInventory().getFreeSlots() < 1],
    ["tEPhpt", (player) => player.getInventory().getFreeSlots() >= 1],
    ["iOHuTD", (player) => !flag(player, RUFUS_ATTRIBUTE)],
    ["gG96j4", (player) => flag(player, RUFUS_ATTRIBUTE)],
    ["GeClIU", (player) => !canBuildCrate(player)],
    ["thuAxc", (player) => !canBuildBottom(player)],
    ["YSxZaM", (player) => catCount(player) < CAT_TARGET],
    ["luP6Sa", (player) => wearingFishbowlHelmet(player)],
    ["FbFkPO", (player) => !wearingCharos(player)],
    ["rUSl3k", (player) => wearingCharos(player) && !wearingFishbowlHelmet(player)],
    ["yHzx5k", () => true],
    ["YR9f06", () => true],
    ["UWnXBQ", (player) => held(player, FUSE_ITEM_ID)],
    ["oqr6vd", (player) => player.getInventory().getFreeSlots() < 1],
    ["zfNp3_", (player) => player.getInventory().getFreeSlots() >= 1],
    ["7Ork37", () => true],
    ["jaDawz", (player) => heldKeg(player) !== undefined],
    ["Ic7we3", (player) => player.getInventory().getFreeSlots() < 1],
    ["NlnahY", (player) => player.getInventory().getFreeSlots() >= 1],
    ["-sgLFX", () => false],
    ["Tuzetx", () => false],
    ["tX9fK6", () => true],
    ["-6aApd", () => false],
    ["6j_tbb", () => true],
    ["xsj1t-", (player) => quest.getStage(player) >= STAGE_BOSS_KILLED],
  ]);

  const CONDITION_EFFECTS = new Map([
    ["VqdO2N", (player) => { if (!held(player, CRATE_PART_ITEM_ID)) giveItem(player, CRATE_PART_ITEM_ID, CRATE_PART_COUNT); }],
    ["zAYiRc", (player) => { if (!held(player, WOLF_WHISTLE_ITEM_ID)) giveItem(player, WOLF_WHISTLE_ITEM_ID, 1); }],
  ]);

  function handleDialogueConditionAnswer(event) {
    if (!QUEST_CHATHEADS.has(event.npcId)) return null;
    const answer = CONDITION_ANSWERS.get(event.stepId);
    return answer ? answer(event.player) : null;
  }

  function handleDialogueCondition(event) {
    if (!QUEST_CHATHEADS.has(event.npcId)) return;
    const effect = CONDITION_EFFECTS.get(event.stepId);
    if (effect) effect(event.player);
  }

  /** What the lines do, by their first words. `before` goes with the line, `after` once the player has continued it. */
  const LINES = [
    ["Well, all I can say is that I am from a small", { after: (player) => hear(player, 1) }], // 1076
    ["Oh, you'll help? Wonderful!", { before: (player) => hear(player, 2) }],
    ["Sleeping gas! I have to tell the monks", { before: spiedOnMiGor }], // 1303
    ["Now, back to business.", { after: (player) => { setFlag(player, WORDS_ATTRIBUTE); sendStory(player); } }], // 1594
    ["Want me to take you back to Mos Le'harmless?", { before: (player) => { if (quest.getStage(player) === STAGE_WARDED) advance(player, STAGE_DOCTOR_TASK); } }], // 1656
    ["I accept, but you'll have to get me past", { before: (player) => { setFlag(player, DOCTOR_ASKED_ATTRIBUTE); sendStory(player); } }], // 1871
    ["Okay, that seems sensible. I'll be right back.", { before: (player) => { setFlag(player, DOCTOR_TOLD_ATTRIBUTE); advance(player, STAGE_DOCTOR_TOLD); } }], // 1875
    // His list and the last of what it asks for move the varp on, not our stage (wireValue).
    ["Then I'll storm on board, grab some gunpowder", { before: (player) => { setFlag(player, DOCTOR_LIST_ATTRIBUTE); sendQuestVarp(player); } }], // 2976
    ["Well, that's all of the items I'll need", { before: sendQuestVarp }], // 3393
    ["D-do you want me to take you back to the island?", { before: (player) => { if (quest.getStage(player) === STAGE_OPERATION) advance(player, STAGE_BOSS); } }], // 3431
    // The locusts he was told the words against, twice (3658-3666).
    ["Here is a lamp blessed by Saradomin.", { before: giveLampAtEnd, after: (player) => locusts(player, 1), pauseTicks: 1 }],
    ["Hear what?", { after: (player) => locusts(player, 2), pauseTicks: 2 }],
    ["Er, time for me to be off, I think.", { after: (player) => { if (quest.getStage(player) === STAGE_BOSS_KILLED) quest.complete(player); } }], // 3670
  ];
  const LOCUSTS_SOUND = 818; // swarm_appear

  /** Where the recording's words are not the Wiki transcript's. */
  const RECORDED_LINES = new Map([
    ["Surrre! Here you go.", "Sure! Herrre you go."],
    ["Rufus, can I have a wolf whistle?", "Rufus, can I have another wolf whistle?"],
    ["Want me to take you back to Mos Le'harmless?", "Want me to take you back to Mos Le'Harmless?"],
    ["That's pretty big talk for someone who can't even breathe properly!}}", "That's pretty big talk for someone who can't even breathe properly!"],
  ]);

  function locusts(player, loops) {
    player.getPacketSender().sendSoundEffect(LOCUSTS_SOUND, loops, 0);
  }

  function spiedOnMiGor(player) {
    setFlag(player, PEEPHOLE_ATTRIBUTE);
    if (quest.getStage(player) === STAGE_STARTED) quest.setStage(player, STAGE_SPIED);
  }

  function giveLampAtEnd(player) {
    if (quest.getStage(player) === STAGE_BOSS_KILLED) giveLamp(player);
  }

  function onLine(event) {
    if (event.playing?.page !== PAGE) return;
    const { player, step, text } = event;
    event.text = RECORDED_LINES.get(text) ?? text;
    if (step.speaker === "Brother Tranquillity") event.speakerName = "Brother Tranquility"; // one of the transcript's lines
    // He asks this wherever he is.
    if (/^Want me to take you back to Mos Le'Harmless\?$/.test(event.text) && atMosLeHarmless(player)) event.text = TO_HARMONY_QUESTION;
    if (step.handsIn) event.before = () => handIn(player, step.handsIn);
    // Mi-Gor says it over his head, as he goes (MiGor.GreatBrainRobbery.js).
    if (text === "*Wheeze* And now I will take my leave.") event.skip = true;
    if (text === "Of course!" && step.player && event.playing.variant === "starting-off") {
      event.after = () => { if (!quest.isStarted(player)) quest.setStage(player, STAGE_STARTED); }; // 1158
      return;
    }
    if (text.startsWith("Come talk to me when you have some frrree space") && event.playing.variant === "talking-to-rufus") {
      event.after = () => Cinema.cats(player);
      return;
    }
    const line = LINES.find(([words]) => text.startsWith(words))?.[1];
    if (!line) return;
    if (line.before) event.before = () => line.before(player);
    if (line.after) event.after = () => line.after(player);
    if (line.pauseTicks) event.pauseTicks = line.pauseTicks;
  }

  /** Moves the quest on, never back: his later talks end in the trips of the earlier ones. */
  function advance(player, stage) {
    if (quest.getStage(player) < stage) quest.setStage(player, stage);
  }

  function handleDialogueAction(event) {
    if (!QUEST_CHATHEADS.has(event.npcId)) return;
    if (Cinema.onAction(event)) return;
    const player = event.player;
    switch (event.stepId) {
      case "rsYDSe": // to Harmony, where the zombie monks meet a player who is new there
        takeTrip(event, { harmony: true, rest: quest.isStarted(player) ? [] : stepsAfter("starting-off", "rsYDSe") });
        return;
      case "tfWNLf":
        takeTrip(event, { harmony: false });
        return;
      case "F6MVz8":
        if (!talkMaySetOff(event)) return;
        event.handled = true;
        carrySoon(player);
        return;
      case "HRJL7U":
        takeTrip(event, { harmony: false, stage: STAGE_REPORTED });
        return;
      case "RzcjDw":
        takeTrip(event, { harmony: true, stage: STAGE_GAS, rest: stepsAfter(BOOK_TALK, "RzcjDw") });
        return;
      case "UoQUsd": // his later talks end in this one too
        takeTrip(event, { stage: STAGE_DOCTOR_TASK });
        return;
      case "JfLzr7": // with the doctor there he also offers the way back
        takeTrip(event, { harmony: quest.getStage(player) >= STAGE_LIST ? null : true, stage: STAGE_LIST });
        return;
      case "8mPY7H": // the quiver emote, a tick before the player's words (1081)
        event.handled = true;
        event.wait = (resume) => {
          player.performAnimation(new Animation(TERRIFIED_EMOTE));
          TaskManager.submit(new CountdownTask(player, 1, resume));
        };
        return;
      case "DjDfxn":
        giveItem(player, PRAYER_BOOK_ITEM_ID, 1);
        advance(player, STAGE_BOOK);
        return;
      case "5iPKK_":
        event.handled = true;
        if (giveItem(player, FUSE_ITEM_ID, 1)) player.sendMessage("You take some fuse. It is in remarkably good shape."); // 3056
        return;
      case "I3miMQ":
        event.handled = true;
        player.performAnimation(new Animation(PICK_UP)); // 3084
        player.getPacketSender().sendSoundEffect(PICK_UP_SOUND, 1, 0);
        giveItem(player, PACK_KEG_ITEM_ID, 1);
        return;
      case "7ypfDH":
        event.handled = true;
        giveItem(player, WOLF_WHISTLE_ITEM_ID, 1);
        return;
      case "yEM6vg":
        event.handled = true;
        giveItem(player, CRATE_PART_ITEM_ID, CRATE_PART_COUNT);
        return;
      case "gxfU1O": // outside Rufus' shop the player wonders where to get the cats
        event.handled = event.end = true;
        Cinema.cats(player);
        return;
      case "A61QHe":
        pasteOrder(player);
        return;
      case "95z_Qu":
        event.handled = true;
        player.getSkillManager().setCurrentLevel(Skill.PRAYER, player.getSkillManager().getMaxLevel(Skill.PRAYER), true);
        return;
      case "tMiAlp":
        event.handled = true;
        player.sendMessage(`You think ${Math.max(0, CAT_TARGET - catCount(player))} more will cover it.`);
        return;
      case "0ayRsR": // the Barrelchest comes through the wall behind Mi-Gor
        event.handled = true;
        event.wait = (resume) => MiGor.rise(player, resume);
        return;
      case "ib-nyK":
        event.handled = event.end = true;
        MiGor.leave(player);
        return;
      case "2RbSIk":
        operate(event);
        return;
      case "U4A2aa":
        event.box = { statement: true };
        return;
      case "hnbBxH":
        event.handled = true;
        cureWithPrayerBook(player);
        return;
      case "gtjBNw": // the monk's blessing. Ours: nothing is seen of it, as no recording has one
      case "61sNa3": // the operation is the curtain before this
      case "rCFhoj": // hnbBxH tells what the prayer did
      case "vPCEhg":
        event.handled = true;
        return;
      default:
        return;
    }
  }

  const TERRIFIED_EMOTE = 2836;
  const PICK_UP = 827, PICK_UP_SOUND = 2581; // human_pickupfloor, pick
  const PASTE = 832; // human_pickuptable
  const CRATE_SMOKE = { graphic: 86, height: 12, sound: 1930 }; // smokepuff

  /** The crate goes in smoke with every shipping order the player has (Wiki: Shipping order), and is on Harmony (2691). */
  function pasteOrder(player) {
    if (quest.getStage(player) !== STAGE_ORDER) return;
    player.performAnimation(new Animation(PASTE));
    player.getPacketSender().sendGlobalGraphic(Graphic.atHeight(CRATE_SMOKE.graphic, CRATE_SMOKE.height), cloneLocation(CRATE_TILE));
    player.getPacketSender().sendSoundEffect(CRATE_SMOKE.sound, 1, 0);
    takeEverywhere(player, SHIPPING_ORDER_ITEM_ID);
    advance(player, STAGE_DOCTOR_SENT);
  }

  // ==========================================================================
  // Lifecycle
  // ==========================================================================

  function handleStageChanged(event) {
    if (event?.key !== "great_brain_robbery" || !event.player) return;
    sendStory(event.player);
    showDoor(event.player);
    Gas.refresh(event.player);
  }

  function handleLogin({ player }) {
    restoreFromMonastery(player);
    ensureQuestObjects(player);
    sendStory(player);
    showDoor(player);
    Gas.refresh(player);
    refreshQuestList(player);
  }

  /** The doctor has left his castle for good (Creature of Fenkenstrain's own state). */
  function tellDoctorLeft(request) {
    if (quest.getStage(request.player) >= STAGE_ORDER) request.left = true;
  }

  function handleLogout({ player }) {
    stopDoorWalk({ player });
    leaveMonastery(player, MONASTERY_OUTSIDE_TILE, true);
    for (const object of ObjectManager.objectsAt(PEEPHOLE_TILE) ?? []) {
      if (object.getOwner?.() === player && object.getId?.() === PEEPHOLE_OBJECT_ID) ObjectManager.deregister(object, true);
    }
    clearNpcs(player);
  }

  function grantRewards(player) {
    player.getSkillManager().addExperiences(Skill.PRAYER, 6000);
    player.getSkillManager().addExperiences(Skill.CRAFTING, 3000);
    player.getSkillManager().addExperiences(Skill.CONSTRUCTION, 2000);
    // He has given it already, unless the quest was completed some other way.
    if (!flag(player, LAMP_GIVEN_ATTRIBUTE)) giveLamp(player);
  }

  /**
   * Varp 980 on live for each of our stages, which saves keep; it is 130 on a finished account. Ours has more of them: the
   * book found (4) is still 30, and the doctor told, Rufus and the crate (8-13) are 60.
   */
  const VARP_VALUES = [
    0, 10, 20, 30, 30, 40, 50, 60, 60, 60, 60, 60, 60, 60, 70, 80, 90, 100, 110, 120, 130,
  ];

  /**
   * Live moves twice within a stage of ours: 80 comes with the doctor's list (tick 2976), so the trip there is still 70,
   * and 90 once he has everything on it (3393), so the blown door is still 80.
   */
  function wireValue(stage, player) {
    if (stage === STAGE_LIST && !flag(player, DOCTOR_LIST_ATTRIBUTE)) return VARP_VALUES[STAGE_DOCTOR_SENT];
    if (stage === STAGE_DOOR_BLOWN && !hasAllImplements(player)) return VARP_VALUES[STAGE_LIST];
    return VARP_VALUES[Math.max(0, Math.min(STAGE_COMPLETE, stage | 0))];
  }

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>Brother Tranquility asked me to help the monks of Harmony</str>",
        "<str>Island, whose brains had been swapped into zombie pirates.</str>",
        "<str>I spied on Mi-Gor, warded the granary against the gas and</str>",
        "<str>brought Dr Fenkenstrain to reverse the operations.</str>",
        "<str>I defeated Mi-Gor's Barrelchest, and the monks rewarded me.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_BOSS_KILLED) {
      return ["I defeated the Barrelchest. I should report back to", "<col=800000>Brother Tranquility</col> for my reward."];
    }
    if (stage >= STAGE_BOSS) {
      return [
        "Dr Fenkenstrain has finished the operations.",
        "I must deal with <col=800000>Mi-Gor</col> in the monastery; the",
        "cured monks can bless me before I go.",
      ];
    }
    if (stage >= STAGE_OPERATION) {
      return ["The operation is done. I should speak to", "<col=800000>Brother Tranquility</col>."];
    }
    if (stage >= STAGE_LIST) {
      return [
        "Dr Fenkenstrain needs a cranial clamp, brain tongs, three bell",
        "jars, thirty skull staples and a hammer.",
        "The implements are held by the <col=800000>Sorebones</col> in the",
        "monastery; the fuse is in the ship's locker and the gunpowder keg",
        "on its upper deck. I must blow the temple door open.",
      ];
    }
    if (stage >= STAGE_DOCTOR_SENT) {
      return ["The crate was shipped. I should speak to", "<col=800000>Brother Tranquility</col> at Mos Le'Harmless", "for transport back to Harmony."];
    }
    if (stage >= STAGE_RUFUS) {
      return [
        "I need to build Rufus' meat crate in Fenkenstrain's castle,",
        "add a false bottom, fill it with ten wooden cats and blow the",
        "<col=800000>wolf whistle</col> so he inspects the shipment.",
      ];
    }
    if (stage >= STAGE_DOCTOR_TASK) {
      return ["I must ask <col=800000>Dr Fenkenstrain</col> in his castle to", "help the monks, and arrange transport to Harmony Island."];
    }
    if (stage >= STAGE_WARDED) {
      return [
        "The granary is warded against the pirates' gas.",
        "I should speak to <col=800000>Brother Tranquility</col> about",
        "getting the monks' brains put back in the right bodies.",
      ];
    }
    if (stage >= STAGE_GAS) {
      return [
        "The pirates have released the gas! I must wear my holy symbol",
        "and recite the <col=800000>prayer from the book</col> inside the",
        "granary to ward it off.",
      ];
    }
    if (stage >= STAGE_BOOK) {
      return [
        "I have the book of prayers. I should read it, wear a",
        "<col=800000>holy symbol</col> and speak to",
        "<col=800000>Brother Tranquility</col> at Mos Le'Harmless",
        "for transport back to Harmony Island.",
      ];
    }
    if (stage >= STAGE_SPIED) {
      return [
        "I overheard Mi-Gor planning to knock the monks out with",
        "sleeping gas. I must warn <col=800000>Brother Tranquility</col>.",
      ];
    }
    if (stage >= STAGE_STARTED) {
      return [
        "Brother Tranquility took me to Harmony Island, where zombie",
        "pirates have overrun the monastery.",
        "The secret tunnel is under the <col=800000>Saradomin statue</col>",
        "in the garden; I need my diving apparatus and fishbowl helmet",
        "to swim the flooded tunnel.",
      ];
    }
    return [
      "I can start this quest by talking to",
      "<col=800000>Brother Tranquility</col> at Mos Le'Harmless.",
    ];
  }

  api.persistAttribute(PEEPHOLE_ATTRIBUTE);
  api.persistAttribute(BOOK_READ_ATTRIBUTE);
  api.persistAttribute(STAIRS_FIXED_ATTRIBUTE);
  api.persistAttribute(RUFUS_ATTRIBUTE);
  api.persistAttribute(DOCTOR_TOLD_ATTRIBUTE);
  api.persistAttribute(DOCTOR_LIST_ATTRIBUTE);
  api.persistAttribute(CATS_ATTRIBUTE);
  api.persistAttribute(DOOR_ATTRIBUTE);
  api.persistAttribute(GIVEN_ATTRIBUTE, 0);
  api.persistAttribute(IN_MONASTERY_ATTRIBUTE, false);
  api.persistAttribute(PENDING_LAMP_REWARD_ATTRIBUTE, false);
  api.persistAttribute(INTRO_ATTRIBUTE, 0);
  for (const key of [FLOOD_ATTRIBUTE, WORDS_ATTRIBUTE, DOCTOR_ASKED_ATTRIBUTE, DOOR_MESSAGE_ATTRIBUTE, BARRELCHEST_SEEN_ATTRIBUTE,
    LAMP_GIVEN_ATTRIBUTE, LAMP_USED_ATTRIBUTE]) api.persistAttribute(key, false);

  quest = registerQuest(api, {
    combatNpcIds: () => [BARRELCHEST_NPC_ID],
    key: "great_brain_robbery",
    name: "The Great Brain Robbery",
    varpId: VARP_GREAT_BRAIN_ROBBERY,
    varpValue: wireValue,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 2,
    xpRewards: [
      { skillId: Skill.PRAYER.getIndex(), amount: 6000, label: "Prayer" },
      { skillId: Skill.CRAFTING.getIndex(), amount: 3000, label: "Crafting" },
      { skillId: Skill.CONSTRUCTION.getIndex(), amount: 2000, label: "Construction" },
    ],
    // The scroll as the recording has it (tick 3670).
    scrollItemId: BARRELCHEST_ANCHOR_ITEM_ID,
    scrollItemZoom: 400,
    scrollItemPosition: [76, 129],
    rewardText: ["2 Quest Points", "6,000 Prayer XP", "3,000 Crafting XP", "2,000 Construction XP", "A Barrelchest Anchor",
      "A Blessed Lamp", "A Prayer Book"],
    buildJournal,
    onReward: grantRewards,
  });

  api.onNpcInteraction(handleNpcInteraction);
  api.onNpcDeath(handleNpcDeath);
  attachBarrelchestCombat(api);
  api.onObjectInteraction(handleObjectInteraction);
  api.onObjectRoute(routeLocker);
  api.onItemOnObject(handleItemOnObject);
  api.onItemOnItem(handleItemOnItem);
  api.onItemAction("Prayer book", { Read: readPrayerBook, "Recite-prayer": recitePrayerBook });
  api.onCustomEvent("poison:cure-from-orb", reciteFromHealthOrb);
  api.onItemAction("Wolf whistle", { Blow: blowWolfWhistle });
  api.onItemAction("Blessed lamp", { "Pray-over": prayOverLamp });
  api.onCustomEvent("interface:closed", cancelLampChoice);
  api.onGroundItemPickup(handleGroundItemPickup);
  api.onCustomEvent("magic:can-telekinetic-grab", refuseKegTelegrab);
  api.onNpcDialogueCondition(handleDialogueConditionAnswer);
  api.onCustomEvent("npc-dialogue:line", onLine);
  api.onCustomEvent("npc-dialogue:condition", handleDialogueCondition);
  api.onCustomEvent("npc-dialogue:action", handleDialogueAction);
  api.onCustomEvent("npc-dialogue:action", handleAnchorReceive);
  api.onNpcDialogueCondition(answerRepairCondition);
  api.onCustomEvent("npc-dialogue:choice", repairAnchor);
  api.onCustomEvent("door:toggle", handleDoorToggle);
  api.onServerStartup(placeShipTinderbox);
  api.onCustomEvent("ladders:climb", claimStairsClimb);
  api.onCustomEvent("quest:stage-changed", handleStageChanged);
  api.onCustomEvent("fenkenstrain:doctor-left", tellDoctorLeft);
  api.onCustomEvent("gravestones:grave-location", graveOutsideMonastery);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
  api.onPlayerDeath(stopDoorWalk);
  api.core.Mobile.onBeforeTeleport(interruptDoorWalk);
  api.core.Mobile.onBeforeTeleport(leaveExplosives);
  // A death's respawn, on both its ways out, lies between these two.
  api.onCustomEvent("player:death-announce", ({ player }) => respawning.add(player));
  api.onCustomEvent("window-items:return", ({ player }) => respawning.delete(player));
};
