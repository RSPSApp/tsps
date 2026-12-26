/**
 * The Great Brain Robbery (members).
 *
 * The words come from the "The Great Brain Robbery" transcript page
 * (research pack /tmp/tsps-quest-dumps/GreatBrainRobbery.page.json); this plugin
 * supplies the variant selection for the quest NPCs, the prose-condition
 * answers, the missing map objects, the item/object interactions and the reward.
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
 *  17 implements handed over; the operation is done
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
 * Gaps:
 * - the statue goes straight from Pull to Climb-down: 22352, the state between, is never shown.
 *   The library ladder's two ends are inferred from the map, not checked against a recording;
 * - the plugin registers the peephole (22097) on the map's own (multiloc 22102) on login;
 * - crate building consumes fixed materials (6 parts + 20 nails; false bottom
 *   4 planks + 8 nails) instead of the wiki's bend rolls;
 * - Sorebones drops are deterministic (clamp, tongs, 3 bell jars, 30 staples);
 * - the anchor drops where the Barrelchest dies (his attacks are Barrelchest.GreatBrainRobbery.js, the player's own
 *   copy of the monastery is Monastery.GreatBrainRobbery.js);
 * - the holy symbol (1718) stands in for the wiki's "blessed symbol of Saradomin".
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
 * - Ours: no recording shows Transport on Harmony or before the quest is complete. It skips
 *   the talk on Harmony too, as at Mos Le'Harmless, and is Talk-to before completion, as he
 *   then has only the quest's own trips to offer.
 */
const attachBarrelchestCombat = require("./Barrelchest.GreatBrainRobbery");
const { defineMonastery, INSTANCES_FROM_X } = require("./Monastery.GreatBrainRobbery");
const StoryVarbits = require("./StoryVarbits.GreatBrainRobbery");

module.exports = function registerGreatBrainRobberyQuest(api) {
  const {
    CountdownTask,
    DialogueChainBuilder,
    DoubleItemStatementDialogue,
    Equipment,
    GameObject,
    Item,
    ItemIdentifiers,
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
  const { registerQuest, refreshQuestList, startTranscript, loadTranscripts, giveReward } = require("../QuestRuntime");
  const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
  const { talkMaySetOff } = require("../../world/LastClick");
  ObstacleRunner.init(api);
  const doorWalks = new WeakMap();

  const PAGE = "The Great Brain Robbery";
  const START_HOOK = "quest:the-great-brain-robbery:start";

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
  const VARBIT_MONASTERY_ENTRANCE = 3393;
  const MONASTERY_ENTRANCE_TILE = new Location(3805, 2844, 0);
  const WINDMILL_DOOR_OBJECT_IDS = new Set([22435, 22437]); // 3786,2822 and 3787,2822, Open
  const SENT_AWAY_LINE = "You are suddenly, mysteriously and instantly teleported away from Harmony.";
  // brain_barrel_setup: 0 the door, 2 with the keg against it, 3 with the fuse on the keg, 4 crumbling, 5 the hole.
  const DOOR_WITH_KEG = 2, DOOR_WITH_FUSE = 3, DOOR_CRUMBLING = 4, DOOR_BLOWN = 5;
  // The fuse in front of the door, two map multilocs: 0 nothing, 1 unlit, 2 burning.
  const FUSE_OBJECT_IDS = new Set([22491, 22492]); // 3804,2844 and 3803,2844
  const VARBIT_FUSE_NEAR = 3394, VARBIT_FUSE_FAR = 3395;
  const FUSE_LIGHT_SOUND = 3471, EXPLOSION_SOUND = 3469; // brain_fuse_light, brain_explosion
  /** How long each half of the fuse burns. Ours: no recording shows it. */
  const FUSE_BURN_TICKS = 2;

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
  const TUNNEL_TILE = new Location(3786, 9254, 0);
  /**
   * The statue's hole, without an animation (rsprox 3032): the player arrives beside the statue (tick 6423), walks round it
   * to the hole from the second tick on (6425-6427), and lands three ticks later (6430).
   */
  const HOLE_PATH = [[3794, 2843], [3795, 2843], [3796, 2843]];
  const HOLE_LANDING = [3785, 9254, 0];
  const HOLE_LINE = "You climb down into a dank, cramped cavern.";
  const FLOODED_LINE = "It seems this area is flooded. Good job you have your diving equipment!";
  const SECRET_ROOM_TILE = new Location(3818, 2844, 0);
  const TUNNEL_LADDER_TILE = new Location(3830, 9254, 0);
  const HARMONY_TILE = new Location(3788, 2830, 0);
  const MOS_TILE = new Location(3681, 2963, 0);
  // Where Brother Tranquility's trips land after the quest (rsprox 3030 and 3032, see the header).
  const HARMONY_LANDING_TILE = new Location(3785, 2826, 0);
  const MOS_LANDING_TILE = new Location(3678, 2963, 0);
  const TRANSPORT_LAND_TICK = 5;
  // On the real map; the fight is at the same spots of the player's own copy (Monastery.GreatBrainRobbery.js).
  // Mi-Gor waits in the nave, in the aisle between the pews, and the Barrelchest rises behind him
  // ("When you enter the monastery, only Mi-Gor will be there"). The 3x3 boss needs open floor:
  // east of the nave wall it stood on the study's bookcases (3820, 2843-2845) and never moved.
  const MIGOR_TILE = new Location(3813, 2844, 0);
  const BARRELCHEST_TILE = new Location(3814, 2843, 0);

  const MONASTERY_OUTSIDE_TILE = new Location(3804, 2844, 0); // before the west door

  // The world's Dr Fenkenstrain (1955), whom the cache shows while varp 980 is 70-130: from stage 14 on.
  const HARMONY_DOCTOR_TILE = new Location(3784, 9225, 0);
  const GRANARY_TILE = new Location(3786, 2824, 0);

  const ATTRIBUTE_PREFIX = "quest.great_brain_robbery";
  const PEEPHOLE_ATTRIBUTE = `${ATTRIBUTE_PREFIX}.peephole`;
  const BOOK_READ_ATTRIBUTE = `${ATTRIBUTE_PREFIX}.book-read`;
  const STAIRS_FIXED_ATTRIBUTE = `${ATTRIBUTE_PREFIX}.stairs-fixed`;
  const RUFUS_ATTRIBUTE = `${ATTRIBUTE_PREFIX}.rufus`;
  const DOCTOR_TOLD_ATTRIBUTE = `${ATTRIBUTE_PREFIX}.doctor-told`;
  const DOCTOR_LIST_ATTRIBUTE = `${ATTRIBUTE_PREFIX}.doctor-list`;
  const CATS_ATTRIBUTE = `${ATTRIBUTE_PREFIX}.cats`;
  /** What stands at the monastery door: DOOR_WITH_KEG or DOOR_WITH_FUSE. */
  const DOOR_ATTRIBUTE = `${ATTRIBUTE_PREFIX}.door`;
  const GIVEN_ATTRIBUTE = `${ATTRIBUTE_PREFIX}.implements-given`;
  const IN_MONASTERY_ATTRIBUTE = `${ATTRIBUTE_PREFIX}.in-monastery`;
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
   * What Dr Fenkenstrain asks for, in the order the transcript has him take it. GIVEN_ATTRIBUTE keeps how many of
   * each he has, `bits` wide from `shift`; `page` ends the name of the talk that hands it over.
   */
  const IMPLEMENTS = [
    { name: "hammer", id: HAMMER_ITEM_ID, amount: 1, shift: 0, bits: 1, page: "hammer" },
    { name: "staples", id: SKULL_STAPLE_ITEM_ID, amount: STAPLES_REQUIRED, shift: 1, bits: 5, page: "skull-staples" },
    { name: "clamp", id: CRANIAL_CLAMP_ITEM_ID, amount: 1, shift: 6, bits: 1, page: "cranial-clamp" },
    { name: "tongs", id: BRAIN_TONGS_ITEM_ID, amount: 1, shift: 7, bits: 1, page: "brain-tongs" },
    { name: "jars", id: BELL_JAR_ITEM_ID, amount: 3, shift: 8, bits: 2, page: "bell-jar" },
  ];
  const HAND_IN_PAGE = "retrieving-the-items-for-dr-fenkenstrain-retrieving-the-items-for-dr-fenkenstrain";
  /** The Sorebones' order. */
  const SOREBONES_DROPS = ["clamp", "tongs", "jars", "staples"].map((name) => IMPLEMENTS.find((entry) => entry.name === name));

  function given(player, { shift, bits }) {
    return ((Number(player.getAttribute(GIVEN_ATTRIBUTE)) || 0) >> shift) & ((1 << bits) - 1);
  }

  /** How many of an implement the doctor still needs. */
  function wanted(player, implement) {
    return implement.amount - given(player, implement);
  }

  function nextSorebonesDrop(player) {
    const missing = SOREBONES_DROPS.find((entry) => player.getInventory().getAmount(entry.id) < wanted(player, entry));
    return missing ? { id: missing.id, amount: wanted(player, missing) } : null;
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
  const lightingFuse = new WeakSet();
  const burningFuse = new WeakSet();
  const respawning = new WeakSet();
  const lampPending = new WeakMap();
  const XP_REWARD_INTERFACE_ID = 240;
  /** Each player's { migor, barrelchest, area } while they fight. */
  const npcsByPlayer = new Map();
  /** Who pulled the statue since they logged in: until the peephole it closes again at login. */
  const statuePulled = new WeakSet();
  const Monastery = defineMonastery(api.core);

  let quest;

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

  function teleport(player, tile) {
    player.moveTo(new Location(tile.getX(), tile.getY(), tile.getZ()));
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

  function canBuildCrate(player) {
    return held(player, HAMMER_ITEM_ID) && totalNails(player) >= CRATE_NAILS && held(player, CRATE_PART_ITEM_ID, CRATE_PART_COUNT);
  }

  function canBuildBottom(player) {
    return held(player, HAMMER_ITEM_ID) && totalNails(player) >= BOTTOM_NAILS && held(player, PLANK_ITEM_ID, BOTTOM_PLANKS);
  }

  function hasStairsMaterials(player) {
    return held(player, HAMMER_ITEM_ID) && totalNails(player) >= STAIRS_NAILS && held(player, PLANK_ITEM_ID, STAIRS_PLANKS);
  }

  function hasAllImplements(player) {
    return IMPLEMENTS.every((entry) => wanted(player, entry) <= 0);
  }

  /**
   * Hands over what the player carries of what the doctor still needs, and returns the lines he takes it with
   * (Transcript: a talk for each implement, and for "several or all" of the staples and jars).
   */
  function handOverImplements(player) {
    const lines = [];
    for (const entry of IMPLEMENTS) {
      const amount = Math.min(player.getInventory().getAmount(entry.id), wanted(player, entry));
      if (amount <= 0) continue;
      player.getInventory().deleteNumber(entry.id, amount);
      player.setAttribute(GIVEN_ATTRIBUTE, (Number(player.getAttribute(GIVEN_ATTRIBUTE)) || 0) + (amount << entry.shift));
      const talks = loadTranscripts(api)?.[PAGE]?.variants?.[`${HAND_IN_PAGE}-${entry.page}`] ?? [];
      // The bell jars have two talks: one jar, or more of them.
      const talk = amount > 1 ? talks.at(-1) : talks[0];
      lines.push(...(talk?.steps ?? []).filter((step) => step.type !== "jump"));
    }
    if (lines.length > 0) sendStory(player);
    return lines;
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

  /** How far the doctor's way out is. Ours: 5, the finished accounts' value, from the shipment on; 1 and 4 are never sent. */
  function fenkState(stage) {
    if (stage >= STAGE_DOCTOR_SENT) return 5;
    if (stage >= STAGE_RUFUS) return 3;
    return stage >= STAGE_DOCTOR_TOLD ? 2 : 0;
  }

  /** Sends the side varbits the player's saved progress comes to (StoryVarbits.GreatBrainRobbery.js). */
  function sendStory(player) {
    const stage = quest.getStage(player);
    const state = {
      steps: stairsFixed(player),
      // The prayer cannot be recited unread.
      prayers: flag(player, BOOK_READ_ATTRIBUTE) || stage >= STAGE_WARDED,
      fenk: fenkState(stage),
      doorMessage: stage >= STAGE_COMPLETE, // ours: when it is set on the way is unknown
      crate: crateState(stage),
      harmlessCrate: stage >= STAGE_DOCTOR_SENT, // ours: from the moment it "vanishes"
      cats: 0,
      statue: stage >= STAGE_SPIED || statuePulled.has(player) ? 2 : 0,
      monks: stage >= STAGE_OPERATION,
      wallbreaker: Boolean(npcsByPlayer.get(player)?.barrelchest),
    };
    if (stage === STAGE_BOTTOM_BUILT) state.cats = Math.min(CAT_TARGET, catCount(player));
    else if (stage > STAGE_BOTTOM_BUILT && stage < STAGE_DOCTOR_SENT) state.cats = CAT_TARGET;
    // Finished accounts have none of these: ours, they go with the operation.
    for (const entry of IMPLEMENTS) state[entry.name] = stage >= STAGE_OPERATION ? 0 : given(player, entry);
    StoryVarbits.send(player, state);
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

  /** Mi-Gor or the Barrelchest for the player, at a tile of the real map or its spot in the player's copy. */
  function spawnFoe(player, id, mapLocation) {
    const area = monasteryOf(player);
    const tile = area ? area.fromMap(mapLocation) : mapLocation;
    const npc = api.spawnNpc({ id, x: tile.getX(), y: tile.getY(), z: tile.getZ(), owner: player, ownerOnly: true, wanderRadius: 0 });
    if (area && npc) area.enter(npc);
    return npc;
  }

  /** Through the blown door at stage 18: the player's own monastery, with only Mi-Gor in it or the fight they left. */
  function enterMonastery(player) {
    const at = player.getLocation();
    let entry = npcsByPlayer.get(player);
    if (!entry?.area) {
      entry = {};
      npcsByPlayer.set(player, entry);
      entry.area = new Monastery({
        owner: player,
        fighting: () => Boolean(entry.barrelchest),
        left: () => player.setAttribute(IN_MONASTERY_ATTRIBUTE, false),
        closed: () => {
          if (npcsByPlayer.get(player) === entry) npcsByPlayer.delete(player);
        },
      });
    }
    player.setAttribute(IN_MONASTERY_ATTRIBUTE, true);
    player.moveTo(entry.area.fromMap(at));
    entry.area.enter(player);
    if (!entry.migor && !entry.barrelchest) entry.migor = spawnFoe(player, MIGOR_CHAT_ID, MIGOR_TILE);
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

  function spawnBarrelchest(player) {
    const entry = npcsByPlayer.get(player) ?? {};
    if (!entry.barrelchest) entry.barrelchest = spawnFoe(player, BARRELCHEST_NPC_ID, BARRELCHEST_TILE);
    npcsByPlayer.set(player, entry);
    sendStory(player);
  }

  function removeMiGor(player) {
    const entry = npcsByPlayer.get(player);
    if (entry?.migor) {
      api.removeNpc(entry.migor);
      delete entry.migor;
    }
  }

  function clearNpcs(player) {
    const entry = npcsByPlayer.get(player);
    if (!entry) return;
    npcsByPlayer.delete(player);
    for (const npc of [entry.migor, entry.barrelchest]) if (npc) api.removeNpc(npc);
    entry.area?.destroy();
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
        return { ...step, text: "Would you like me to take you to Harmony?" };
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
    const { Animation, Graphic, Priority, TeleportType } = api.core;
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

  /** Brother Tranquility's trip to the other island, after the quest. */
  function carryAcross(player) {
    const to = atMosLeHarmless(player) ? HARMONY_LANDING_TILE : MOS_LANDING_TILE;
    TeleportHandler.teleport(player, cloneLocation(to), transportType(), false);
  }

  /**
   * His talk for a player at port at stage 1, who went back there with him: on Harmony he only offers the way to port.
   * Ours: the Wiki has this talk for before the first trip, and no source shows him at this point. Its "Yes." leads to
   * Harmony, where the quest goes on.
   */
  const BACK_AT_PORT = "starting-off-talking-to-brother-tranquility-again-before-being-teleported-to-harmony-island";

  /** `npcId` is the form the player clicked, whose head the chat shows: the healed monk's from the operation on. */
  function talkToTranquility(player, npcId) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE && flag(player, PENDING_LAMP_REWARD_ATTRIBUTE)) {
      const inventory = player.getInventory();
      if (inventory.getFreeSlots() > 0 && inventory.adds(BLESSED_LAMP_ITEM_ID, 1)) {
        player.setAttribute(PENDING_LAMP_REWARD_ATTRIBUTE, false);
      }
    }
    let variant;
    if (stage >= STAGE_COMPLETE) {
      variant = "post-quest-dialogue-talking-to-brother-tranquility";
    } else if (stage >= STAGE_BOSS_KILLED) {
      variant = "talking-to-brother-tranquility";
      quest.complete(player);
    } else if (stage >= STAGE_OPERATION) {
      if (stage === STAGE_OPERATION) quest.setStage(player, STAGE_BOSS);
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
      variant = "reporting-back-to-brother-tranquility-talking-to-brother-tranquility-at-mos-le-harmless";
    } else if (stage >= STAGE_SPIED) {
      variant = "reporting-back-to-brother-tranquility";
    } else if (stage >= STAGE_STARTED) {
      variant = atMosLeHarmless(player)
        ? BACK_AT_PORT
        : "starting-off-talking-to-brother-tranquility-again-after-being-teleported-to-harmony-island";
    } else {
      variant = "starting-off";
    }
    startTranscript(api, player, npcId, PAGE, variant,
      stage >= STAGE_COMPLETE
        ? (steps) => handOverAnchor(player, resolvePostQuestTransport(steps, atMosLeHarmless(player)))
        : undefined);
  }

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
    const variant =
      stage >= STAGE_CRATE_BUILT ? "talking-to-rufus-talking-to-rufus-again" : "talking-to-rufus";
    startTranscript(api, player, RUFUS_CHAT_ID, PAGE, variant);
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
      setFlag(player, DOCTOR_LIST_ATTRIBUTE);
      // His list moves the varp on, not our stage (wireValue).
      player.getPacketSender().sendConfig(VARP_GREAT_BRAIN_ROBBERY, wireValue(stage, player));
      startTranscript(api, player, FENKENSTRAIN_CHAT_ID, PAGE, "talking-to-dr-fenkenstrain-at-harmony-island");
      return;
    }
    const lines = handOverImplements(player);
    if (lines.length > 0 || hasAllImplements(player)) {
      startTranscript(api, player, FENKENSTRAIN_CHAT_ID, PAGE, `${HAND_IN_PAGE}-checking-the-requirements`,
        (steps) => [...lines, ...steps]);
      return;
    }
    startTranscript(api, player, FENKENSTRAIN_CHAT_ID, PAGE, "talking-to-dr-fenkenstrain-at-harmony-island-talking-to-dr-fenkenstrain-again");
  }

  function talkToFenkenstrainAtCastle(player) {
    const stage = quest.getStage(player);
    if (!flag(player, DOCTOR_TOLD_ATTRIBUTE)) {
      setFlag(player, DOCTOR_TOLD_ATTRIBUTE);
      if (stage < STAGE_DOCTOR_TOLD) quest.setStage(player, STAGE_DOCTOR_TOLD);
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
      startTranscript(api, player, MIGOR_CHAT_ID, PAGE, "confronting-mi-gor");
      return;
    }
    if (TRANQUILITY_NPC_IDS.has(npcId) && (action === "Talk-to" || action === "Transport")) {
      event.handled = true;
      if (action === "Transport" && quest.isComplete(player)) carryAcross(player);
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
      sendStory(player);
      if (quest.getStage(player) === STAGE_BOSS) {
        quest.setStage(player, STAGE_BOSS_KILLED);
        player.sendMessage("The Barrelchest has dropped its anchor! If you could get it fixed, then it would make a formidable weapon...");
      }
      if (event.location) {
        api
          .getItemOnGroundManager()
          .registerLocation(player, new Item(BROKEN_ANCHOR_ITEM_ID, 1), locationOf(event.location));
      }
      return;
    }
    if (!SOREBONES_NPC_IDS.has(event.npcId) || !player || !event.location) return;
    if (quest.getStage(player) !== STAGE_DOOR_BLOWN) return;
    // Each new kill targets the first missing implement. If the last drop was
    // left on the floor, the next kill duplicates it as the Wiki walkthrough warns.
    const drop = nextSorebonesDrop(player);
    if (!drop) return;
    api
      .getItemOnGroundManager()
      .registerLocation(player, new Item(drop.id, drop.amount), locationOf(event.location));
  }

  // ==========================================================================
  // Objects and items
  // ==========================================================================

  /** Somebody on Harmony who never started the quest, trying the windmill or the statue (the Wiki's Harmony Island page). Ours: where they land. */
  function sendAway(player) {
    if (quest.isStarted(player)) return false;
    player.sendMessage(SENT_AWAY_LINE);
    teleport(player, MOS_LANDING_TILE);
    return true;
  }

  function pullStatue(event) {
    event.handled = true;
    const player = event.player;
    if (sendAway(player) || quest.isComplete(player)) return;
    statuePulled.add(player);
    sendStory(player);
    startTranscript(
      api,
      player,
      TRANQUILITY_CHAT_ID,
      PAGE,
      "starting-off-exploring-the-island-before-investigating-the-statue-pulling-the-saradomin-statue",
      (steps) => steps.slice(0, 2)
    );
  }

  /**
   * Down the hole into the tunnel's dry end, with or without the diving gear (rsprox 3032 tick 6430, a finished account
   * without it). Somebody with the gear on gets the transcript's box about it there.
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
    if (!hasDivingGear(player)) return;
    const box = new DialogueChainBuilder();
    box.add(new DoubleItemStatementDialogue(0, ItemIdentifiers.DIVING_APPARATUS, ItemIdentifiers.FISHBOWL_HELMET, FLOODED_LINE));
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
    stairsAction.set(player, action === "Repair" ? "repair" : "climb");
    startTranscript(
      api,
      player,
      TRANQUILITY_CHAT_ID,
      PAGE,
      "starting-off-exploring-the-island-before-investigating-the-statue-interacting-with-the-stairs-while-underwater"
    );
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
    // The water is the plane above the dry tunnel, so "up" from it is plane 0, on the same tile. The east stairs
    // do that in rsprox 3032 (tick 7152); these, the west ones, have no recording.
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
      onArrival: () => { if (up && quest.getStage(event.player) === STAGE_BOSS) enterMonastery(event.player); },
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

  /**
   * The "building-the-crate" variant lists V6O5Wk and CfTdWV as sibling conditions;
   * NpcDialogues.flatten picks the first true one (V6O5Wk) and its branch does not
   * continue, so the CfTdWV effect (consume 6 parts + 20 nails, swap the crate, set
   * stage 10) never runs. Build the crate here and splice the finished branch in.
   */
  function buildCrate(event) {
    event.handled = true;
    const player = event.player;
    if (quest.getStage(player) < STAGE_RUFUS || quest.isComplete(player)) return;
    const built = canBuildCrate(player);
    if (built) {
      player.getInventory().deleteNumber(CRATE_PART_ITEM_ID, CRATE_PART_COUNT);
      deleteNails(player, CRATE_NAILS);
      player.setAttribute(CATS_ATTRIBUTE, 0);
      if (quest.getStage(player) < STAGE_CRATE_BUILT) quest.setStage(player, STAGE_CRATE_BUILT);
    }
    startTranscript(api, player, FENKENSTRAIN_CHAT_ID, PAGE, "building-the-crate", (steps) => {
      if (!built) return steps;
      const started = steps.find((step) => step.id === "V6O5Wk");
      const finished = steps.find((step) => step.id === "CfTdWV");
      return [...(started?.steps ?? []), ...(finished?.steps ?? [])];
    });
  }

  function buildFalseBottom(event) {
    event.handled = true;
    const player = event.player;
    if (quest.getStage(player) !== STAGE_CRATE_BUILT) return;
    startTranscript(api, player, FENKENSTRAIN_CHAT_ID, PAGE, "building-the-crate-building-the-false-bottom");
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
    sendStory(player);
    startTranscript(api, player, FENKENSTRAIN_CHAT_ID, PAGE, "building-the-crate-storing-the-mechanical-cats");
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
    }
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
      if (KEG_ITEM_IDS.includes(itemId) && doorSetup(player) === 0) {
        event.handled = true;
        player.getInventory().deleteNumber(itemId, 1);
        setDoor(player, DOOR_WITH_KEG);
      } else if (itemId === FUSE_ITEM_ID && doorSetup(player) !== DOOR_WITH_FUSE) {
        event.handled = true;
        if (doorSetup(player) === 0) {
          useFuse(player);
          return;
        }
        player.getInventory().deleteNumber(FUSE_ITEM_ID, 1);
        setDoor(player, DOOR_WITH_FUSE);
      }
      return;
    }
    if (FUSE_OBJECT_IDS.has(objectId) && TINDERBOX_ITEM_IDS.includes(itemId)) {
      if (quest.getStage(player) !== STAGE_LIST || doorSetup(player) !== DOOR_WITH_FUSE) return;
      event.handled = true;
      if (!burningFuse.has(player)) useFuse(player, true);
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

  function setDoor(player, setup) {
    player.setAttribute(DOOR_ATTRIBUTE, setup);
    showDoor(player);
  }

  /** The door and the fuse before it, as the player left them. */
  function showDoor(player) {
    const blown = quest.getStage(player) >= STAGE_DOOR_BLOWN;
    const setup = blown ? DOOR_BLOWN : quest.getStage(player) === STAGE_LIST ? doorSetup(player) : 0;
    const fuse = setup === DOOR_WITH_FUSE ? 1 : 0;
    player.getPacketSender().sendVarbit(VARBIT_MONASTERY_ENTRANCE, setup)
      .sendVarbit(VARBIT_FUSE_NEAR, fuse).sendVarbit(VARBIT_FUSE_FAR, fuse);
  }

  /** The far half of the fuse burns, then the near one, then the door goes. A player who leaves the game first can light it again. */
  function burnFuse(player) {
    if (burningFuse.has(player) || quest.getStage(player) !== STAGE_LIST || doorSetup(player) !== DOOR_WITH_FUSE) return;
    burningFuse.add(player);
    const sender = player.getPacketSender();
    const steps = [
      [FUSE_BURN_TICKS, () => sender.sendVarbit(VARBIT_FUSE_FAR, 0).sendVarbit(VARBIT_FUSE_NEAR, 2)],
      [FUSE_BURN_TICKS, () => sender.sendVarbit(VARBIT_FUSE_NEAR, 0).sendVarbit(VARBIT_MONASTERY_ENTRANCE, DOOR_CRUMBLING)
        .sendSound(EXPLOSION_SOUND, 0, 0)],
      [1, () => {
        burningFuse.delete(player);
        player.setAttribute(DOOR_ATTRIBUTE, 0);
        if (quest.getStage(player) === STAGE_LIST) quest.setStage(player, STAGE_DOOR_BLOWN);
        showDoor(player);
        player.sendMessage("The temple door explodes, leaving a sizeable hole.");
      }],
    ];
    const next = () => {
      const [ticks, action] = steps.shift();
      // Its own key: a move or a new action must not stop the fuse.
      TaskManager.submit(new CountdownTask({}, ticks, () => {
        if (player.isRegistered?.() === false) return;
        action();
        if (steps.length) next();
      }));
    };
    sender.sendVarbit(VARBIT_FUSE_FAR, 2).sendSound(FUSE_LIGHT_SOUND, 0, 0);
    next();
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
    if (quest.getStage(event.player) === STAGE_LIST) useFuse(event.player);
  }

  /** The Wiki's lines for the fuse: with the keg not at the door yet, or lighting it. */
  function useFuse(player, lighting = false) {
    if (lighting) lightingFuse.add(player);
    else lightingFuse.delete(player);
    startTranscript(
      api,
      player,
      FENKENSTRAIN_CHAT_ID,
      PAGE,
      "retrieving-the-items-for-dr-fenkenstrain-lighting-the-fuse"
    );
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
    bookAction.set(player, "read");
    setFlag(player, BOOK_READ_ATTRIBUTE);
    sendStory(player);
    startTranscript(
      api,
      player,
      TRANQUILITY_CHAT_ID,
      PAGE,
      "finding-the-book-of-prayers-interacting-with-the-book-of-prayers",
      (steps) => selectCondition(steps, "HDXjv4")
    );
    return true;
  }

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
    if (quest.getStage(player) === STAGE_GAS) {
      startTranscript(
        api,
        player,
        TRANQUILITY_CHAT_ID,
        PAGE,
        "at-harmony-island-cursed-with-poison-gas-talking-to-brother-tranquility",
        (steps) => selectCondition(steps, wearingHolySymbol(player) ? "x-JYH8" : "5Kh-Fz")
      );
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

  function blowWolfWhistle(event) {
    const player = event.player;
    if (event.itemId !== WOLF_WHISTLE_ITEM_ID) return false;
    if (quest.getStage(player) !== STAGE_CATS_FILLED) return false;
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
    const { player, item, slot } = event;
    if (!held(player, BLESSED_LAMP_ITEM_ID)) return false;
    if (lampPending.get(player)?.item === item) return false;
    lampPending.set(player, { item, slot });
    api.emitCustomEvent("xpreward:open", {
      player,
      minLevel: 30,
      title: "Choose the stat you wish to be advanced!",
      onConfirm: (skill, name) => confirmLamp(player, item, slot, skill, name),
    });
    return true;
  }

  function confirmLamp(player, item, slot, skill, name) {
    if (lampPending.get(player)?.item !== item) return null;
    lampPending.delete(player);
    const inventory = player.getInventory();
    if (inventory.get(slot) !== item) return null;
    const skills = player.getSkillManager();
    const before = skills.getExperience(skill);
    skills.addExperience(skill, 5000, true);
    if (skills.getExperience(skill) === before) return null;
    inventory.deleteAtSlot(slot, 1);
    return `<col=0000ff>Your wish has been granted!</col> You have been awarded 5,000 ${name ?? skill.getName()} experience!`;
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
    // rsprox 3032: a pause facing the unchanged blown door, then two walked tiles, silently.
    const toX = at.getX() === 3804 ? 3806 : 3804;
    const [dx, dy] = [player.getLocation().getX() - at.getX(), player.getLocation().getY() - at.getY()];
    const door = [3805 + dx, 2844 + dy];
    const task = ObstacleRunner.run({ player }, [
      { face: door }, { wait: 2 },
      { walk: [door, [toX + dx, 2844 + dy]], arrive: true },
    ], { onFinish: (completed) => {
      doorWalks.delete(player);
      if (!completed) return;
      if (monasteryOf(player)) {
        if (toX === MONASTERY_OUTSIDE_TILE.getX()) leaveMonastery(player, MONASTERY_OUTSIDE_TILE);
      } else if (toX !== MONASTERY_OUTSIDE_TILE.getX() && quest.getStage(player) === STAGE_BOSS) enterMonastery(player);
    } });
    doorWalks.set(player, task);
  }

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
    ["ifiDXn", (player) => stairsAction.get(player) === "repair" && hasStairsMaterials(player)],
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
    ["nxxcZ1", (player) => !wearingHolySymbol(player)],
    ["XVf9lp", (player) => wearingHolySymbol(player)],
    ["hP9pnH", (player) => !flag(player, BOOK_READ_ATTRIBUTE)],
    ["HDXjv4", (player) => bookAction.get(player) === "read"],
    ["Geotyj", (player) => bookAction.get(player) === "recite" && !wearingHolySymbol(player)],
    ["5a53gY", (player) => bookAction.get(player) === "recite" && wearingHolySymbol(player)],
    ["LWjR89", (player) => !afflicted(player)],
    ["gyOFgt", (player) => afflicted(player)],
    ["Dd9_bz", (player) => player.getSkillManager().getCurrentLevel(Skill.PRAYER) <= 0],
    ["1JqdZv", (player) => player.getSkillManager().getCurrentLevel(Skill.PRAYER) > 0],
    ["5Kh-Fz", (player) => !wearingHolySymbol(player)],
    ["x-JYH8", (player) => wearingHolySymbol(player)],
    ["66qPLS", (player) => !wearingCharos(player)],
    ["K5nAIL", (player) => wearingCharos(player)],
    ["ahKuot", (player) => player.getInventory().getFreeSlots() < 1],
    ["VqdO2N", (player) => player.getInventory().getFreeSlots() >= 1],
    ["jEEuzO", (player) => player.getInventory().getFreeSlots() < 1],
    ["zAYiRc", (player) => player.getInventory().getFreeSlots() >= 1],
    ["n0yk8i", (player) => !held(player, WOLF_WHISTLE_ITEM_ID)],
    ["K70N9u", (player) => player.getInventory().getFreeSlots() < 1],
    ["qNgtxQ", (player) => player.getInventory().getFreeSlots() >= 1],
    ["nN85zm", (player) => !held(player, CRATE_PART_ITEM_ID)],
    ["9ilwOr", (player) => player.getInventory().getFreeSlots() < 1],
    ["tEPhpt", (player) => player.getInventory().getFreeSlots() >= 1],
    ["iOHuTD", (player) => !flag(player, RUFUS_ATTRIBUTE)],
    ["gG96j4", (player) => flag(player, RUFUS_ATTRIBUTE)],
    ["GeClIU", (player) => !canBuildCrate(player)],
    ["V6O5Wk", (player) => canBuildCrate(player)],
    ["TQ_hIy", () => false],
    ["CfTdWV", () => true],
    ["thuAxc", (player) => !canBuildBottom(player)],
    ["7p4CMa", (player) => canBuildBottom(player)],
    ["_NgwsM", () => false],
    ["VDkh8H", () => true],
    ["Olp2wC", () => false],
    ["YSxZaM", (player) => catCount(player) < CAT_TARGET],
    ["1WI7yE", (player) => catCount(player) >= CAT_TARGET],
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
    ["tX9fK6", (player) => !lightingFuse.has(player)],
    ["CnQmqi", (player) => !TINDERBOX_ITEM_IDS.some((id) => held(player, id))],
    ["QgHr_7", (player) => TINDERBOX_ITEM_IDS.some((id) => held(player, id))],
    ["-6aApd", () => false],
    ["6j_tbb", () => true],
    ["oVNz0H", (player) => !hasAllImplements(player)],
    ["5XpYrd", (player) => hasAllImplements(player)],
    ["xsj1t-", (player) => quest.getStage(player) >= STAGE_BOSS_KILLED],
  ]);

  const CONDITION_EFFECTS = new Map([
    [
      "MRxv-w",
      (player) => {
        setFlag(player, PEEPHOLE_ATTRIBUTE);
        if (quest.getStage(player) === STAGE_STARTED) quest.setStage(player, STAGE_SPIED);
      },
    ],
    [
      "ifiDXn",
      (player) => {
        deleteNails(player, STAIRS_NAILS);
        player.getInventory().deleteNumber(PLANK_ITEM_ID, STAIRS_PLANKS);
        setFlag(player, STAIRS_FIXED_ATTRIBUTE);
        sendStory(player);
      },
    ],
    [
      "VqdO2N",
      (player) => {
        setFlag(player, RUFUS_ATTRIBUTE);
        if (!held(player, CRATE_PART_ITEM_ID)) giveItem(player, CRATE_PART_ITEM_ID, CRATE_PART_COUNT);
        if (quest.getStage(player) < STAGE_RUFUS) quest.setStage(player, STAGE_RUFUS);
      },
    ],
    [
      "zAYiRc",
      (player) => {
        setFlag(player, RUFUS_ATTRIBUTE);
        if (!held(player, WOLF_WHISTLE_ITEM_ID)) giveItem(player, WOLF_WHISTLE_ITEM_ID, 1);
        if (quest.getStage(player) < STAGE_RUFUS) quest.setStage(player, STAGE_RUFUS);
      },
    ],
    ["qNgtxQ", (player) => giveItem(player, WOLF_WHISTLE_ITEM_ID, 1)],
    ["tEPhpt", (player) => giveItem(player, CRATE_PART_ITEM_ID, CRATE_PART_COUNT)],
    [
      "VDkh8H",
      (player) => {
        player.getInventory().deleteNumber(PLANK_ITEM_ID, BOTTOM_PLANKS);
        deleteNails(player, BOTTOM_NAILS);
        if (quest.getStage(player) < STAGE_BOTTOM_BUILT) quest.setStage(player, STAGE_BOTTOM_BUILT);
      },
    ],
    [
      "1WI7yE",
      (player) => {
        if (quest.getStage(player) < STAGE_CATS_FILLED) quest.setStage(player, STAGE_CATS_FILLED);
      },
    ],
    [
      "5XpYrd",
      (player) => {
        if (quest.getStage(player) < STAGE_OPERATION) quest.setStage(player, STAGE_OPERATION);
      },
    ],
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

  function handleDialogueHook(event) {
    if (event.hook !== START_HOOK || !TRANQUILITY_NPC_IDS.has(event.npcId)) return;
    if (quest.getStage(event.player) === 0) quest.setStage(event.player, STAGE_STARTED);
  }

  /** Moves the quest on, never back: his later talks end in the trips of the earlier ones. */
  function advance(player, stage) {
    if (quest.getStage(player) < stage) quest.setStage(player, stage);
  }

  function handleDialogueAction(event) {
    if (!QUEST_CHATHEADS.has(event.npcId)) return;
    const player = event.player;
    switch (event.stepId) {
      case "rsYDSe":
        if (!talkMaySetOff(event)) return;
        event.handled = true;
        advance(player, STAGE_STARTED);
        teleport(player, HARMONY_TILE);
        // Ours: the first meeting with the zombie monks follows, which this player has had.
        event.end = event.playing?.variant === BACK_AT_PORT;
        return;
      case "tfWNLf":
        if (!talkMaySetOff(event)) return;
        event.handled = true;
        teleport(player, MOS_TILE);
        return;
      case "F6MVz8":
        if (!talkMaySetOff(event)) return;
        event.handled = true;
        TaskManager.submit(new CountdownTask(player, 1, () => {
          if (canBeCarried(player)) carryAcross(player);
        }));
        return;
      case "HRJL7U":
        if (!talkMaySetOff(event)) return;
        event.handled = true;
        advance(player, STAGE_REPORTED);
        teleport(player, MOS_TILE);
        return;
      case "RzcjDw":
        if (!talkMaySetOff(event)) return;
        event.handled = true;
        advance(player, STAGE_GAS);
        teleport(player, HARMONY_TILE);
        return;
      case "UoQUsd":
        if (!talkMaySetOff(event)) return;
        event.handled = true;
        advance(player, STAGE_DOCTOR_TASK);
        // His later talks end in this trip too, except at stage 14. With the doctor on Harmony, a player at Mos Le'Harmless needs the way back.
        teleport(player, quest.getStage(player) >= STAGE_LIST && atMosLeHarmless(player) ? HARMONY_TILE : MOS_TILE);
        return;
      case "JfLzr7":
        if (!talkMaySetOff(event)) return;
        event.handled = true;
        advance(player, STAGE_LIST);
        teleport(player, HARMONY_TILE);
        return;
      case "DjDfxn":
        giveItem(player, PRAYER_BOOK_ITEM_ID, 1);
        if (quest.getStage(player) < STAGE_BOOK) quest.setStage(player, STAGE_BOOK);
        return;
      case "5iPKK_":
        event.handled = true;
        giveItem(player, FUSE_ITEM_ID, 1);
        return;
      case "I3miMQ":
        event.handled = true;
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
      case "0ckhw5":
        event.handled = true;
        // Rufus takes the whistle first: that slot is what a full bag needs for
        // the order, and the old order (give then delete) lost it when full.
        player.getInventory().deleteNumber(WOLF_WHISTLE_ITEM_ID, 1);
        if (!giveItem(player, SHIPPING_ORDER_ITEM_ID, 1)) {
          giveItem(player, WOLF_WHISTLE_ITEM_ID, 1);
          return;
        }
        if (quest.getStage(player) < STAGE_ORDER) quest.setStage(player, STAGE_ORDER);
        return;
      case "A61QHe":
        player.getInventory().deleteNumber(SHIPPING_ORDER_ITEM_ID, 1);
        if (quest.getStage(player) < STAGE_DOCTOR_SENT) quest.setStage(player, STAGE_DOCTOR_SENT);
        return;
      case "9qzrXT":
        if (quest.getStage(player) < STAGE_WARDED) quest.setStage(player, STAGE_WARDED);
        return;
      case "LvauA0":
        event.handled = true;
        burnFuse(player);
        return;
      case "95z_Qu":
        event.handled = true;
        player.getSkillManager().setCurrentLevel(Skill.PRAYER, player.getSkillManager().getMaxLevel(Skill.PRAYER), true);
        player.sendMessage("The player is restored with full Prayer points.");
        return;
      case "tMiAlp":
        event.handled = true;
        player.sendMessage(`You think ${Math.max(0, CAT_TARGET - catCount(player))} more will cover it.`);
        return;
      case "ib-nyK":
        event.handled = true;
        player.sendMessage("Mi-Gor teleports away and Barrelchest strikes the player with its anchor.");
        removeMiGor(player);
        removeExplosives(player); // Wiki, Keg (The Great Brain Robbery): the fight takes both
        spawnBarrelchest(player);
        return;
      case "0ayRsR":
        event.handled = true;
        player.sendMessage("Barrelchest rises up from the ground behind Mi-Gor.");
        return;
      case "gtjBNw":
        event.handled = true;
        player.sendMessage("The monk blesses the player with a symbol of Saradomin over the player's head.");
        return;
      case "61sNa3":
        event.handled = true;
        player.sendMessage("A redacted cutscene of Dr Fenkenstrain operating on a brain has been replaced with a kitten playing with a ball of string.");
        return;
      case "c9bmGx":
        event.handled = true;
        player.sendMessage("A cutscene begins.");
        return;
      case "C2JcKC":
        event.handled = true;
        player.sendMessage("The cutscene ends.");
        return;
      case "gxfU1O":
        event.handled = true;
        player.sendMessage("A cutscene starts with the player pondering on where to get the cats...");
        return;
      case "ubN0Yb":
        event.handled = true;
        player.sendMessage("Elfinlocks walks by Rufus' store with their mechanical cat.");
        return;
      case "l0AWhd":
        event.handled = true;
        teleport(player, GRANARY_TILE);
        player.sendMessage("The player collapses, and is sent back to the granary.");
        return;
      case "rCFhoj":
        // The following action supplies the actual full/partial/venom outcome.
        event.handled = true;
        return;
      case "hnbBxH":
        event.handled = true;
        cureWithPrayerBook(player);
        return;
      case "vPCEhg":
        event.handled = true;
        player.sendMessage("The player enters water-flooded stairs.");
        return;
      case "734DAl":
        event.handled = true;
        player.sendMessage("The player begins building the crate and may bend a few nails.");
        return;
      default:
        return;
    }
  }

  // ==========================================================================
  // Lifecycle
  // ==========================================================================

  function handleStageChanged(event) {
    if (event?.key !== "great_brain_robbery" || !event.player) return;
    sendStory(event.player);
  }

  function handleLogin({ player }) {
    restoreFromMonastery(player);
    ensureQuestObjects(player);
    sendStory(player);
    showDoor(player);
    refreshQuestList(player);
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
    const inventory = player.getInventory();
    if (inventory.getFreeSlots() > 0) {
      inventory.adds(BLESSED_LAMP_ITEM_ID, 1);
      player.setAttribute(PENDING_LAMP_REWARD_ATTRIBUTE, false);
    } else {
      player.setAttribute(PENDING_LAMP_REWARD_ATTRIBUTE, true);
    }
  }

  /**
   * Client varp 980 uses the quest DB's 10/130 scale (native completion
   * threshold 130), not this plugin's compact 0-20 internal stages. The save
   * attribute stays 0-20, so old saves keep working; only the wire value maps.
   */
  const VARP_VALUES = [
    0, 10, 20, 30, 40, 40, 50, 60, 60, 60, 60, 60, 60, 60, 70, 80, 90, 100, 110, 120, 130,
  ];

  /**
   * The guide has the doctor talked to on Harmony at 70 and his list handed over by 80: our stage 15 starts with
   * the trip there, so it is still 70 until he has given it.
   */
  function wireValue(stage, player) {
    if (stage === STAGE_LIST && !flag(player, DOCTOR_LIST_ATTRIBUTE)) return VARP_VALUES[STAGE_DOCTOR_SENT];
    const index = Math.max(0, Math.min(STAGE_COMPLETE, stage | 0));
    return VARP_VALUES[index];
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
    rewardItemLabel: "Blessed lamp (5,000 XP in a skill of your choice)",
    otherRewards: ["Barrelchest anchor (from the Barrelchest)"],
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
  api.onCustomEvent("npc-dialogue:hook", handleDialogueHook);
  api.onCustomEvent("npc-dialogue:condition", handleDialogueCondition);
  api.onCustomEvent("npc-dialogue:action", handleDialogueAction);
  api.onCustomEvent("npc-dialogue:action", handleAnchorReceive);
  api.onNpcDialogueCondition(answerRepairCondition);
  api.onCustomEvent("npc-dialogue:choice", repairAnchor);
  api.onCustomEvent("door:toggle", handleDoorToggle);
  api.onServerStartup(placeShipTinderbox);
  api.onCustomEvent("ladders:climb", claimStairsClimb);
  api.onCustomEvent("quest:stage-changed", handleStageChanged);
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
