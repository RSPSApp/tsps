/**
 * Land of the Goblins (members).
 *
 * The words come from the "Land of the Goblins" transcript page; this plugin supplies
 * the variant selector for the quest NPCs, the start hook, the prose-condition answers
 * (pets, Oldak's teleport materials, Zanik's sphere, the tribe-mail enclave guards,
 * Aggie's coins), the goblin potion / berries / black-dye crafting, the six tribe key
 * pickpockets, the crypt high-priest fights, the 9-4-1 fungus-ring machine and the
 * strange-box cutscene.
 *
 * Stage varbit 13599 "lotg" (varp 3355 "lotg_base", bits 0-8). Evidence: loc 43463
 * (lotg_fairy_ring_machine_setup, 2738,5218) transforms on varbit 13599 - value 50 ->
 * 43101 "Machine" (Adjust), 51 hidden, 52-56 powered noop, 57+ hidden - and loc 43466
 * (lotg_wired_fairy_mushroom_ring) turns wired at 50-56. So 50 and 52/57 are
 * cache-anchored, and the RSProx 1694 capture confirms every transition below.
 * RuneLite Quest Helper pinned 06da90f9 (LandOfTheGoblins.java) follows the same map.
 *
 * Stages (varbit 13599):
 *   0  not started (talk to Grubfoot by the Dorgesh-Kaan mine entrance)
 *   2  agreed to take Grubfoot into the city
 *   4  asked Grubfoot about his new dream in Oldak's lab (the dream cutscene plays)
 *   6  the dream cutscene ended
 *   8  Grubfoot left for Goblin Village (Oldak asks whether the pair is ready to leave)
 *   10 Oldak teleported the player and Zanik to the Goblin Cave (temple entrance)
 *   12 the temple guards refused a human entry
 *   14 the Makeover Mage was asked about becoming a goblin
 *   16 the Makeover Mage explained the goblin potion recipe (can pick berries)
 *   18 drank the potion (goblin form)
 *   20 passed the guards
 *   22 entered the Goblin Temple
 *   24 spoke to Zanik in the Huzamogaarb cell
 *   26 freed Zanik with a Dorgesh-kaan sphere
 *   28 asked High Priest Bighead where Zanik is
 *   30 passed High Priest Bighead's test on the Big High War God
 *   32 learned the crypt holds the old high priests
 *   34 learned the six tribe keys unlock the crypt
 *   36 unlocked the crypt door
 *   38 entered the crypt / disturbed Snothead
 *   40 learned Snailfeet's name
 *   42 learned Mosschin's name
 *   44 learned Redeyes' name
 *   46 learned Strongbones' name
 *   48 Strongbones revealed Yu'biusk is another plane of existence
 *   48 returned to Oldak and Zanik, who ask to meet at the fungus ring
 *   50 the fungus-ring machine can be adjusted (cache-anchored)
 *   52 arrived in Yu'biusk (captured 50->52 on arrival; machine powered)
 *   54 opened the strange box, Zanik was taken (captured)
 *   56 quest complete (captured 54->56; machine gone)
 *
 * Rewards per the OSRS Wiki: 2 Quest points, 8,000 Agility, Fishing, Thieving and
 * Herblore XP, access to the Goblin Temple, Yu'biusk (fairy ring BLQ) and goblin potions.
 *
 * Sources: OSRS Wiki "Land of the Goblins", its Quick guide and Transcript; the cache
 * for every id, varbit and placement (`lookup-gameval`, `dump:loc`).
 *
 * Gaps / approximations:
 *  - The Goblin Cave map exists (the chamber around 2617,9797 and guards at 2580,9852
 *    are walkable), so the cave is entered (loc 2, mcannoncave, played by LocTeleports as
 *    captured) and walked normally. The temple staircase (loc 43261 at 2581,9852) takes a goblin
 *    the guards have named down to 3744,4305 as rsprox 1694 does: step onto 2581,9851, face the
 *    stairs, fade, land four ticks later. The continue on the guards' "You go into temple now"
 *    starts the same descent.
 *  - Goblin form uses the supported player appearance transform
 *    (setNpcTransformationId with the six lotg unarmoured goblins), the type varbit and
 *    transform graphic/animation. It ends with the quest, and with the recorded change back as a high priest rises
 *    (rsprox 1694 tick 1923), as the player attacks something and as they leave the Goblin Cave and the temple: the
 *    Makeover Mage's "direct sunlight or ... fighting" (Transcript) and the Wiki's Goblin potion ("if the player
 *    attacks something"). Ours: the Attack option is the attack, anywhere outside those two places is sunlight (a
 *    goblin logging in out of them is human again), and nothing is said (no recording shows either). The Wiki's potion
 *    is "usable only within the Goblin Cave and Goblin Temple": ours refuses it elsewhere without a message (none is
 *    recorded). The player's own chathead is titled with the goblin name in goblin-form talks in the cave and temple,
 *    the only places live shows it (217:4 "Wormnose": the guards 980, Bighead 1088-1238, the crypt 1920; not with
 *    Zanik at 1037); the head stays the player's own. Putting something on in the temple ends the form at once
 *    and throws the player out three ticks later ("You are caught and thrown out of the Goblin Temple.", 1702 ticks
 *    4552-4558); a teleport is called off and does the same, the form ending with the throw-out (1694 ticks 1279-1285,
 *    a house-portal teleport). Ours: only a player in goblin form is caught (both recordings are); goblin mail is let
 *    on (the enclave guards ask for it); the called-off teleport plays nothing; both boxes stay open for a click (1702
 *    keeps them open; in 1694 each is closed again on the tick it opens, 1282 and 1285, likely by the house teleport's
 *    own interface close). In the crypt, putting something on only ends the form, with no throw-out (Wiki quest page:
 *    "prepare for battle by equipping weapons and armour; you will change from goblin to human"; no recording puts
 *    anything on there); a teleport from the crypt is still caught and thrown out.
 *  - Goblin names (Wiki: Goblin name, a prefix and a body part, 31 x 32): each "Is it [goblin name]?" of the guards
 *    is a new guess, "No. You guess again." guesses again over the same options, and "Yes, me <name>." keeps the
 *    name for every later "[goblin name]" (1694 ticks 977-982: Wormnose). Ours: a player never named (a save from
 *    before) is given one, kept. lotg_goblin_name_a/b (varbits 13613/13614, 3 and 1 for Wormnose) are not sent: the
 *    order of their names is unknown, and no client script reads them. An enclave guard's "[tribe name]" is his tribe.
 *  - Morris's Talk-to is owned by FishingContest, so the whitefish is caught with Bait on the Hemenster fishing spots, or by using a
 *    raw slimy eel on them (FishingContest owns Bait and asks here once the contest is won).
 *  - Grubfoot follows from "Follow me." (rsprox 1694) and joins the player again after a door or a teleport. In the
 *    city outside Oldak's lab his Talk-to is the Wiki's "Entering the city"; led out of the Dorgeshuun mines and
 *    Dorgesh-Kaan he says the Wiki's "If the player walks too far" line and goes back to the mine. Ours: the bounds
 *    of those places (1694 shows neither); the line only while he is still in view (not after a teleport) and where
 *    no other chat is open. The pet-following lines
 *    are not played (pet conditions answer false). A talk to Zanik or Oldak in the lab brings him there too.
 *  - Temple/enclave NPC ids and tiles come from the RSProx 1694 actor adds, cross-checked
 *    against Quest Helper's guard/priest names (the ids are not sequential by tribe).
 *    Each tribe's priest/guard pair stands in its enclave. All of them, Bighead, the Preacher and the caged Zanik are
 *    the player's own and only spawned while the player is in the temple. The Preacher stands at 3744,4319 facing south and says the
 *    Wiki's sermon overhead, a line every 8 ticks and 16 after "Thinkers must die!" and after the last, 200 ticks a
 *    round, in the recorded words where they differ (1694 ticks 1017-1909, 1702 ticks 4543-4775). Ours: the round is
 *    timed by the world's cycle, so every player hears the same line.
 *  - Crypt priests are called by name at their graves (HopespearsWill.Quest.js plays the call),
 *    give up into their Talk-to ghosts instead of dying, and are owned per player.
 *  - The 9-4-1 power distribution uses the real cache interface 738 (Add/Subtract on
 *    widgets 21-26, Confirm 38) and drives varbits 13603-13605. Confirm shows "Oldak activates the fairy ring..."
 *    as he works the machine, and the scene follows four ticks later (1694 ticks 2515-2519).
 */
const { died } = require("../../world/Landing");

module.exports = function registerLandOfTheGoblinsQuest(api) {
  const {
    Equipment,
    ItemIdentifiers,
    Location,
    NpcIdentifiers,
    ObjectIdentifiers,
    Skill,
  } = api.core;
  const { loadTranscripts, registerQuest, refreshQuestList, startTranscript } = require("../QuestRuntime");
  const { talkMaySetOff } = require("../../world/LastClick");
  const { pickBlackMushroom } = require("../BlackMushrooms.Quests");
  const { createQuestScenes } = require("../QuestScenes");

  const PAGE = "Land of the Goblins";
  const START_HOOK = "quest:land-of-the-goblins:start";

  // Varbit 13599 "lotg" of varp 3355 "lotg_base" (cache dump; sibling bits survive).
  const VARBIT_LAND_OF_THE_GOBLINS = 13599;
  // Varbit 13612 lotg_player_is_a_goblin (varp 3355 bit 31).
  const VARBIT_GOBLIN_FORM = 13612;
  const VARBIT_GOBLIN_TYPE = 13615; // lotg_goblin_type (varp 3356 bits 11-13)
  const VARBIT_AUTO_SMASH_VIALS = 5668; // auto_smash_vials
  const VARBIT_KNOWS_WHITEFISH = 13602; // lotg_know_about_fish (varp 3355 bit 11)
  const VARBIT_MACHINE_1 = 13603; // lotg_connectors_1 (varp 3355 bits 12-15)
  const VARBIT_MACHINE_2 = 13604; // lotg_connectors_2
  const VARBIT_MACHINE_3 = 13605; // lotg_connectors_3
  const VARBIT_IN_CRYPT = 13608; // lotg_in_crypt (varp 3355 bit 26)
  const VARBIT_FAIRY_RING_ANIMATING = 13611; // lotg_fairy_ring_animating (varp 3355 bits 29-30)
  const VARBIT_MACHINE_EXPLAINED = 13618; // lotg_machine_explained (varp 3356 bit 20)
  const MACHINE_INTERFACE = 738;
  const MACHINE_FLOATER_UID = (161 << 16) | 16;
  const MACHINE_ADD = new Map([[21, 0], [23, 1], [25, 2]]);
  const MACHINE_SUBTRACT = new Map([[22, 0], [24, 1], [26, 2]]);
  const MACHINE_CONFIRM = 38;
  const MACHINE_TARGET = [9, 4, 1];
  const RING_ACTIVATION_TEXT = "Oldak activates the fairy ring...";
  const OLDAK_ACTIVATES_ANIMATION = 9318; // lotg_oldak_activating_hacking_machine
  const FAIRY_RING_ADJUST_SOUND = 5332; // lotg_fairyring_adjust
  const FAIRY_RING_ADJUST_SOUND_DELAY = 50;
  /** rsprox 1694: Confirm at tick 2515, the screen fading at 2519. */
  const RING_ACTIVATION_TICKS = 4;
  const MACHINE_POWER_ATTRIBUTES = [
    "land-of-the-goblins:machine-1",
    "land-of-the-goblins:machine-2",
    "land-of-the-goblins:machine-3",
  ];
  const GOBLIN_SELECTION_INTERFACE = 739;
  const GOBLIN_SELECT_BUTTONS = new Map([[12, 1], [15, 2], [18, 3], [21, 4], [24, 5], [27, 6]]);
  const GOBLIN_CONFIRM_BUTTON = 30;
  // The cache's six unarmoured lotg goblin appearances (type 1-6).
  const GOBLIN_FORM_NPC_IDS = [
    NpcIdentifiers.GOBLIN_88,
    NpcIdentifiers.GOBLIN_98,
    NpcIdentifiers.GOBLIN_108,
    NpcIdentifiers.GOBLIN_118,
    NpcIdentifiers.GOBLIN_128,
    NpcIdentifiers.GOBLIN_138,
  ];
  // lotg_player_to_goblin_goblin_anim..6, one for each type. Recorded: type 4 (rsprox 1694 ticks 951 and 1661), 3 and 2
  // (1702 ticks 4529 and 4726). Types 1, 5 and 6 are inferred from the order of the ids and their names.
  const GOBLIN_TRANSFORM_GRAPHICS = [2036, 2037, 2038, 2039, 2040, 2041];
  const GOBLIN_TRANSFORM_ANIMATION = 9286;
  const GOBLIN_TRANSFORM_DELAY = 22;
  const GOBLIN_TRANSFORM_TICKS = 6; // rsprox 1694 t951-957, 1702 t4529-4535
  const GOBLIN_TRANSFORM_SOUNDS = [[2266, 0], [2401, 0], [5323, 80]]; // [sound, delay]
  const BERRY_PICK_ANIMATION = 2282; // picking_low
  const BERRY_PICK_TICKS = 2;
  const TAKE_SOUND = 2581;
  const TAKE_SOUND_DELAY = 40;
  const POTION_MIX_ANIMATION = 363; // human_herbing_vial
  const POTION_MIX_SOUND = 2608;
  const POTION_MIX_LEVEL = 47;
  const POTION_MIX_XP = 55;
  const PICKPOCKET_ANIMATION = 9291; // lotg_goblin_pickpocket
  const FISHING_CAST_ANIMATION = 622; // human_fishing_casting
  const WHITEFISH_TICKS = 3;
  const WHITEFISH_LEVEL = 40;
  const WHITEFISH_XP = 70;
  const GOBLIN_TYPE_ATTRIBUTE = "land-of-the-goblins:goblin-type";
  const MIGRATION_ATTRIBUTE = "land-of-the-goblins:migration";
  const MIGRATION_VERSION = 3;
  const GOBLIN_CAVE_TILE = { x: 2617, y: 9797 };

  const STAGE_STARTED = 2;
  const STAGE_CUTSCENE = 4;
  const STAGE_DREAM_OVER = 6;
  const STAGE_GRUBFOOT_LEFT = 8;
  const STAGE_CAVE = 10;
  const STAGE_REFUSED = 12;
  const STAGE_MAGE = 14;
  const STAGE_POTION = 16;
  const STAGE_GOBLIN = 18;
  const STAGE_TEMPLE = 20;
  const STAGE_SPHERE = 22;
  const STAGE_PRISON = 24;
  const STAGE_FREED = 26;
  const STAGE_BIGHEAD = 28;
  const STAGE_TEST = 30;
  const STAGE_CRYPT_KNOWN = 32;
  const STAGE_KEYS = 34;
  const STAGE_CRYPT = 36;
  const STAGE_SNOTHEAD = 38;
  const STAGE_SNAILFEET = 40;
  const STAGE_MOSSCHIN = 42;
  const STAGE_REDEYES = 44;
  const STAGE_STRONGBONES = 46;
  const STAGE_YUBIUSK_KNOWN = 48;
  const STAGE_MACHINE = 50;
  const STAGE_YUBIUSK = 52;
  const STAGE_BOX = 54;
  const STAGE_COMPLETE = 56;

  const BITS_ATTRIBUTE = "quest.land_of_the_goblins.bits";
  const KEYS_ATTRIBUTE = "quest.land_of_the_goblins.keys";

  const BIT_FOLLOWING = 1 << 0;
  // 1 << 1 is set in older saves (the first talk with Zanik): do not reuse it.
  // Grubfoot left; set only in older saves, read by migrateSave.
  const BIT_GRUBFOOT_LEFT = 1 << 2;
  const BIT_GUARDS_REFUSED = 1 << 3;
  const BIT_ASKED_OLDAK = 1 << 4;
  const BIT_MET_BIGHEAD = 1 << 5;
  const BIT_GOBLIN_FORM = 1 << 6;
  const BIT_GOBLIN_NAME = 1 << 7;
  const BIT_FOUND_SPHERE = 1 << 8;
  const BIT_ZANIK_FREED = 1 << 9;
  const BIT_TEST_DONE = 1 << 10;
  const BIT_PRISON_TALK = 1 << 11;
  const BIT_CRYPT_UNLOCKED = 1 << 12;
  const BIT_BOX_OPENED = 1 << 13;
  // Helper-facing dialogue knowledge, persisted with the other quest bits.
  const BIT_KNOWS_WHITEFISH = 1 << 14;
  const BIT_MACHINE_EXPLAINED = 1 << 15;
  // Zanik is out of the cell and High Priest Bighead has not been asked about her yet.
  const BIT_ASK_ABOUT_ZANIK = 1 << 16;

  // NPCs (cache names in NpcIdentifiers.ts).
  const GRUBFOOT_NPC_ID = NpcIdentifiers.GRUBFOOT_8; // 11255, mine entrance / lab
  const GRUBFOOT_POST_NPC_ID = NpcIdentifiers.GRUBFOOT_9; // 11259, Goblin Village after the quest
  const GRUBFOOT_FOLLOWER_NPC_ID = GRUBFOOT_POST_NPC_ID; // lotg_grubfoot_follower
  const GRUBFOOT_NPC_IDS = new Set([GRUBFOOT_NPC_ID, GRUBFOOT_FOLLOWER_NPC_ID]);
  const FOLLOWER_VARP = 447; // follower_npc: id << 16 | index, or -1
  const FOLLOWER_LOST_DISTANCE = 12; // ours: a door or a teleport away
  const NPC_VIEW_DISTANCE = 15; // ours: as far as the client shows NPCs
  const OLDAK_LAB_NPC_ID = NpcIdentifiers.OLDAK_3; // 11384 dorgesh_oldak_there, the world spawn 11398's form
  const OLDAK_CUTSCENE_NPC_ID = NpcIdentifiers.OLDAK; // 11265 lotg_oldak_cutscene (no spawn)
  const OLDAK_RING_NPC_ID = NpcIdentifiers.OLDAK_4; // 11385 dorgesh_oldak_there_1op, without Buy-sphere
  const OLDAK_YUBIUSK_NPC_ID = NpcIdentifiers.OLDAK_2; // 11266 lotg_oldak_yubiusk
  const OLDAK_LAB_NPC_IDS = new Set([OLDAK_LAB_NPC_ID, OLDAK_CUTSCENE_NPC_ID]);
  const ZANIK_LAB_NPC_ID = NpcIdentifiers.ZANIK_17; // 11260
  const ZANIK_CAVE_NPC_ID = NpcIdentifiers.ZANIK_18; // 11261
  const ZANIK_FOLLOWER_NPC_ID = ZANIK_CAVE_NPC_ID; // lotg_zanik_follower
  const ZANIK_PRISON_NPC_ID = NpcIdentifiers.ZANIK_21; // 11264
  const ZANIK_RING_NPC_ID = NpcIdentifiers.ZANIK_6; // 4506
  const ZANIK_YUBIUSK_NPC_ID = NpcIdentifiers.ZANIK_7; // 4508
  const ZANIK_NPC_IDS = new Set([ZANIK_LAB_NPC_ID, ZANIK_CAVE_NPC_ID, ZANIK_PRISON_NPC_ID, ZANIK_RING_NPC_ID, ZANIK_YUBIUSK_NPC_ID]);
  const HIGH_PRIEST_BIGHEAD_NPC_ID = NpcIdentifiers.HIGH_PRIEST_BIGHEAD; // 11267
  const PREACHER_NPC_ID = NpcIdentifiers.PREACHER; // 11382
  const ENTRANCE_GUARD_NPC_IDS = new Set([
    NpcIdentifiers.GOBLIN_GUARD_2, // 11314
    NpcIdentifiers.GOBLIN_GUARD_3, // 11315
  ]);
  const CRYPT_ATTACKER_NPC_IDS = [
    NpcIdentifiers.SNOTHEAD, // 11269
    NpcIdentifiers.SNAILFEET, // 11270
    NpcIdentifiers.MOSSCHIN, // 11271
    NpcIdentifiers.REDEYES, // 11272
    NpcIdentifiers.STRONGBONES, // 11273
  ];
  // lotg_goblin_to_player_goblin_anim..6, one for each type. Recorded: type 4 (rsprox 1694 tick 1923) and 2 (1702 tick
  // 4784). Types 1, 3, 5 and 6 are inferred from the order of the ids and their names.
  const HUMAN_AGAIN_GRAPHICS = [2042, 2043, 2044, 2045, 2046, 2047];
  const HUMAN_AGAIN_ANIMATION = 9285;
  const HUMAN_AGAIN_TICKS = 3; // rsprox 1694 t1923-1926, 1702 t4552-4555
  const HUMAN_AGAIN_SOUND = 5323;
  const HUMAN_AGAIN_SOUND_DELAY = 6;
  const GIVING_UP_ANIMATION = 9312; // lotg_high_priest_giving_up
  const GIVING_UP_SOUND = 5328;
  /** How far from the beaten priest its first words still open. Ours. */
  const GHOST_SPEAKS_DISTANCE = 15;
  const CRYPT_GHOST_NPC_IDS = [
    NpcIdentifiers.SNOTHEAD_2, // 11274
    NpcIdentifiers.SNAILFEET_2, // 11275
    NpcIdentifiers.MOSSCHIN_2, // 11298
    NpcIdentifiers.REDEYES_2, // 11299
    NpcIdentifiers.STRONGBONES_2, // 11300
  ];

  // The six tribes: Saragorgak white/west, Yurkolgokh yellow/north-west, Huzamogaarb
  // black/north-east, Ekeleshuun blue/east, Narogoshuun orange/south-east,
  // Horogothgar purple/south-west (wiki). The ids are NOT sequential by tribe: the
  // capture's actor adds and Quest Helper's guard/priest names put white=11319/11309,
  // yellow=11321/11313, black=11318/11307, blue=11316/11303, orange=11317/11305 and
  // purple=11320/11311. Mail and key arrays below stay in this same tribe order.
  const TRIBE_COUNT = 6;
  const TRIBE_PRIEST_IDS = [
    NpcIdentifiers.PRIEST_12, // 11309, white
    NpcIdentifiers.PRIEST_16, // 11313, yellow
    NpcIdentifiers.PRIEST_10, // 11307, black
    NpcIdentifiers.PRIEST_6, // 11303, blue
    NpcIdentifiers.PRIEST_8, // 11305, orange
    NpcIdentifiers.PRIEST_14, // 11311, purple
  ];
  const TRIBE_GUARD_IDS = [
    NpcIdentifiers.GUARD_155, // 11319, white
    NpcIdentifiers.GUARD_157, // 11321, yellow
    NpcIdentifiers.GUARD_154, // 11318, black
    NpcIdentifiers.GUARD_152, // 11316, blue
    NpcIdentifiers.GUARD_153, // 11317, orange
    NpcIdentifiers.GUARD_156, // 11320, purple
  ];
  const TRIBE_MAIL_IDS = [
    ItemIdentifiers.WHITE_GOBLIN_MAIL, // 26567
    ItemIdentifiers.YELLOW_GOBLIN_MAIL, // 9056
    ItemIdentifiers.BLACK_GOBLIN_MAIL, // 9055
    ItemIdentifiers.BLUE_GOBLIN_MAIL, // 287
    ItemIdentifiers.ORANGE_GOBLIN_MAIL, // 286
    ItemIdentifiers.PURPLE_GOBLIN_MAIL, // 9058
  ];
  const TRIBE_NAMES = ["Saragorgak", "Yurkolgokh", "Huzamogaarb", "Ekeleshuun", "Narogoshuun", "Horogothgar"];
  const TRIBE_KEY_IDS = [
    ItemIdentifiers.SARAGORGAK_KEY, // 26574
    ItemIdentifiers.YURKOLGOKH_KEY, // 26576
    ItemIdentifiers.HUZAMOGAARB_KEY, // 26573
    ItemIdentifiers.EKELESHUUN_KEY, // 26571
    ItemIdentifiers.NAROGOSHUUN_KEY, // 26572
    ItemIdentifiers.HOROGOTHGAR_KEY, // 26575
  ];
  const TRIBE_PRIEST_VARIANTS = [
    "keys-to-the-crypt-talking-to-the-tribe-priests-saragorgak",
    "keys-to-the-crypt-talking-to-the-tribe-priests-yurkolgokh",
    "keys-to-the-crypt-talking-to-the-tribe-priests-huzamogaarb",
    "keys-to-the-crypt-talking-to-the-tribe-priests-ekeleshuun",
    "keys-to-the-crypt-talking-to-the-tribe-priests-narogoshuun",
    "keys-to-the-crypt-talking-to-the-tribe-priests-horogothgar",
  ];
  const PRIEST_TRIBE_BY_ID = new Map(TRIBE_PRIEST_IDS.map((id, index) => [id, index]));
  const GUARD_TRIBE_BY_ID = new Map(TRIBE_GUARD_IDS.map((id, index) => [id, index]));
  const CRYPT_GHOST_VARIANTS = [
    "high-priests-of-ages-past-snothead",
    "high-priests-of-ages-past-snailfeet",
    "high-priests-of-ages-past-mosschin",
    "high-priests-of-ages-past-redeyes",
    "high-priests-of-ages-past-strongbones",
  ];
  const CRYPT_GHOST_VARIANT_BY_ID = new Map(
    CRYPT_GHOST_NPC_IDS.map((id, index) => [id, CRYPT_GHOST_VARIANTS[index]])
  );

  // Items.
  const GOBLIN_MAIL_ITEM_ID = ItemIdentifiers.GOBLIN_MAIL; // 288
  const BLACK_GOBLIN_MAIL_ITEM_ID = ItemIdentifiers.BLACK_GOBLIN_MAIL; // 9055
  const WHITE_GOBLIN_MAIL_ITEM_ID = ItemIdentifiers.WHITE_GOBLIN_MAIL; // 26567
  const PHARMAKOS_BERRIES_ITEM_ID = ItemIdentifiers.PHARMAKOS_BERRIES; // 26569
  const WHITEFISH_ITEM_ID = ItemIdentifiers.WHITEFISH; // 26579
  const GOBLIN_POTION_DOSE_ITEMS = [
    ItemIdentifiers.GOBLIN_POTION_4_, // 26581
    ItemIdentifiers.GOBLIN_POTION_3_, // 26583
    ItemIdentifiers.GOBLIN_POTION_2_, // 26585
    ItemIdentifiers.GOBLIN_POTION_1_, // 26587
  ];
  const TOADFLAX_POTION_UNF_ITEM_ID = ItemIdentifiers.TOADFLAX_POTION_UNF_; // 3002
  const BLACK_MUSHROOM_ITEM_ID = ItemIdentifiers.BLACK_MUSHROOM; // 4620
  const BLACK_DYE_ITEM_ID = ItemIdentifiers.BLACK_DYE; // 4622
  const PESTLE_AND_MORTAR_ITEM_ID = ItemIdentifiers.PESTLE_AND_MORTAR; // 233
  const VIAL_ITEM_ID = ItemIdentifiers.VIAL; // 229
  const DORGESH_KAAN_SPHERE_ITEM_ID = ItemIdentifiers.DORGESH_KAAN_SPHERE; // 10972
  const LAW_RUNE_ITEM_ID = ItemIdentifiers.LAW_RUNE; // 563
  const MOLTEN_GLASS_ITEM_ID = ItemIdentifiers.MOLTEN_GLASS; // 1775
  const NOTED_MOLTEN_GLASS_ITEM_ID = ItemIdentifiers.MOLTEN_GLASS_2; // 1776
  const GOBLIN_VILLAGE_SPHERE_ITEM_ID = ItemIdentifiers.GOBLIN_VILLAGE_SPHERE; // 11060
  const PLAIN_OF_MUD_SPHERE_ITEM_ID = ItemIdentifiers.PLAIN_OF_MUD_SPHERE; // 26577
  const COINS_ITEM_ID = ItemIdentifiers.COINS; // 995
  const FISHING_ROD_ITEM_ID = ItemIdentifiers.FISHING_ROD; // 307
  const RAW_SLIMY_EEL_ITEM_ID = ItemIdentifiers.RAW_SLIMY_EEL; // 3379

  const DYED_MAIL_ITEM_IDS = new Set([
    ItemIdentifiers.YELLOW_GOBLIN_MAIL,
    ItemIdentifiers.BLUE_GOBLIN_MAIL,
    ItemIdentifiers.ORANGE_GOBLIN_MAIL,
    ItemIdentifiers.PURPLE_GOBLIN_MAIL,
    ItemIdentifiers.BLACK_GOBLIN_MAIL,
  ]);

  // Hemenster fishing spots (FishingContest's constants 4079-4082).
  const HEMENSTER_SPOT_NPC_IDS = new Set([
    NpcIdentifiers.FISHING_SPOT_51,
    NpcIdentifiers.FISHING_SPOT_52,
    NpcIdentifiers.FISHING_SPOT_53,
    NpcIdentifiers.FISHING_SPOT_54,
  ]);
  const AGGIE_NPC_IDS = new Set([NpcIdentifiers.AGGIE, NpcIdentifiers.AGGIE_2]); // 120/121
  const MAKEOVER_MAGE_NPC_ID = NpcIdentifiers.MAKEOVER_MAGE_2; // 1307, world spawn

  // Objects (generated identifiers).
  const SPHERE_CRATE_OBJECT_ID = ObjectIdentifiers.CRATE_284; // 43085, Search
  const ARMOUR_CRATE_OBJECT_ID = ObjectIdentifiers.CRATE_285; // 43086, Search
  const TEMPLE_DOOR_OBJECT_ID = ObjectIdentifiers.DOOR_656; // 43087, Open
  const TEMPLE_HUGE_DOOR_OBJECT_ID = ObjectIdentifiers.DOOR_657; // 43088, Open
  const MACHINE_OBJECT_ID = ObjectIdentifiers.MACHINE_20; // 43101, Adjust (varbit 13599 = 50)
  // nameless in the cache: lotg_fairy_ring_machine_setup (4x2 at 2738,5218), transforms
  // to 43101/43102/43103 on varbit 13599.
  const MACHINE_SETUP_OBJECT_ID = 43463;
  const CRYPT_GRAVE_OBJECT_IDS = [
    ObjectIdentifiers.GRAVE_36, // 43122, Snothead (south-west)
    ObjectIdentifiers.GRAVE_37, // 43123, Snailfeet (south-east)
    ObjectIdentifiers.GRAVE_38, // 43124, Mosschin (north-west)
    ObjectIdentifiers.GRAVE_39, // 43125, Redeyes (north-east)
    ObjectIdentifiers.GRAVE_40, // 43126, Strongbones (north)
  ];
  const PHARMAKOS_BUSH_OBJECT_ID = ObjectIdentifiers.PHARMAKOS_BUSH; // 43158, Pick-from
  const BLACK_MUSHROOMS_OBJECT_ID = ObjectIdentifiers.BLACK_MUSHROOMS; // 6311, Pick (black dye)
  const STRANGE_BOX_OBJECT_ID = ObjectIdentifiers.STRANGE_BOX; // 43246, Open
  const CRYPT_GATE_OBJECT_ID = ObjectIdentifiers.GATE_231; // 43278, Open
  /** Goblin Cave staircase down to the Temple of Tribes (rsprox 1694, revision 226, ticks 1649-1672). */
  const TEMPLE_STAIRCASE_OBJECT_ID = ObjectIdentifiers.STAIRS_243; // 43261, Climb-down
  const QUEST_OBJECT_IDS = new Set([
    TEMPLE_STAIRCASE_OBJECT_ID,
    SPHERE_CRATE_OBJECT_ID,
    ARMOUR_CRATE_OBJECT_ID,
    TEMPLE_DOOR_OBJECT_ID,
    TEMPLE_HUGE_DOOR_OBJECT_ID,
    MACHINE_OBJECT_ID,
    MACHINE_SETUP_OBJECT_ID,
    CRYPT_GATE_OBJECT_ID,
    PHARMAKOS_BUSH_OBJECT_ID,
    BLACK_MUSHROOMS_OBJECT_ID,
    STRANGE_BOX_OBJECT_ID,
    ...CRYPT_GRAVE_OBJECT_IDS,
  ]);

  // Condition step ids on the "Land of the Goblins" page.
  const PET_WAITING_CONDITION_ID = "UsJUvB";
  const PET_TEMPLE_CONDITION_IDS = new Set(["dfOF2x", "kjwaIM", "yq72SS"]);
  const OLDAK_NO_MATERIALS_CONDITION_ID = "PwO-Ik";
  const OLDAK_HAS_MATERIALS_CONDITION_ID = "4j8klO";
  const ENCLAVE_WRONG_MAIL_CONDITION_ID = "qgFQDA";
  const ENCLAVE_RIGHT_MAIL_CONDITION_ID = "TTlqPM";
  const ENCLAVE_LEAVE_WRONG_CONDITION_ID = "uDN0yd";
  const ENCLAVE_LEAVE_RIGHT_CONDITION_ID = "grauSe";
  const ZANIK_HAS_SPHERE_CONDITION_IDS = new Set(["P-I4f0", "uR5upd"]);
  const ZANIK_NO_SPHERE_CONDITION_IDS = new Set(["qIdIKL", "aHkp3V"]);
  const AGGIE_ENOUGH_COINS_CONDITION_ID = "cIe6-r";
  const AGGIE_NOT_ENOUGH_COINS_CONDITION_ID = "wKCA-u";
  const FISHING_PASS_CONDITION_ID = "aXZGZT";
  const NO_FISHING_PASS_CONDITION_ID = "oL63RF";
  const ENCLAVE_CONDITION_IDS = new Set([
    ENCLAVE_WRONG_MAIL_CONDITION_ID,
    ENCLAVE_RIGHT_MAIL_CONDITION_ID,
    ENCLAVE_LEAVE_WRONG_CONDITION_ID,
    ENCLAVE_LEAVE_RIGHT_CONDITION_ID,
  ]);

  // Action / message step ids.
  const GRUBFOOT_LEAVES_ACTION_ID = "5Ck1fo";
  const TELEPORT_TO_CAVE_ACTION_ID = "8mebE2";
  const PAID_TELEPORT_ACTION_ID = "6cDx_0";
  const ZANIK_ENTERS_TEMPLE_ACTION_ID = "gge_be";
  const ZANIK_ESCAPES_ACTION_IDS = new Set(["Z18uaI", "EPc9qL"]);
  const CUTSCENE_START_ACTION_ID = "FS_LnE";
  const DREAM_CUTSCENE_START_ACTION_ID = "zSUlVq";
  const DREAM_CUTSCENE_END_ACTION_ID = "YUdQ2P";
  // Ticks from the dream cutscene's end to the player's "So... What's Yu'biusk?" (rsprox 1694 ticks 509-516).
  const DREAM_QUESTION_DELAY = 7;
  const ARRIVE_YUBIUSK_ACTION_ID = "UszKmx";
  const BOX_SUCKED_ACTION_ID = "Eh5lL0";
  const BOX_PLAYER_PORTAL_ACTION_ID = "oeHSHw";
  const QUEST_COMPLETE_ACTION_ID = "dfkFWY";
  const BIGHEAD_TEST_DONE_ACTION_ID = "jarIa4";
  const AGGIE_WHITE_MAIL_ACTION_ID = "vioBcH";
  /** The enclave guard's "You are thrown out of the [tribe name] enclave." message step. */
  const ENCLAVE_THROWN_OUT_MESSAGE_ID = "joOXrn";
  const ACTION_STEP_IDS = new Set([
    GRUBFOOT_LEAVES_ACTION_ID,
    TELEPORT_TO_CAVE_ACTION_ID,
    PAID_TELEPORT_ACTION_ID,
    ZANIK_ENTERS_TEMPLE_ACTION_ID,
    ...ZANIK_ESCAPES_ACTION_IDS,
    CUTSCENE_START_ACTION_ID,
    DREAM_CUTSCENE_START_ACTION_ID,
    DREAM_CUTSCENE_END_ACTION_ID,
    ARRIVE_YUBIUSK_ACTION_ID,
    BOX_SUCKED_ACTION_ID,
    BOX_PLAYER_PORTAL_ACTION_ID,
    QUEST_COMPLETE_ACTION_ID,
    BIGHEAD_TEST_DONE_ACTION_ID,
    AGGIE_WHITE_MAIL_ACTION_ID,
    ENCLAVE_THROWN_OUT_MESSAGE_ID,
  ]);

  // Spawn tiles (cache placements; temple interior from the capture actor adds).
  const GRUBFOOT_MINE_TILE = { x: 3318, y: 9613 };
  const GRUBFOOT_LAB_TILE = { x: 2702, y: 5369 };
  const GRUBFOOT_VILLAGE_TILE = { x: 2957, y: 3514 };
  const ZANIK_LAB_TILE = { x: 2703, y: 5366 };
  /** Where Zanik arrives with the player, facing west (rsprox 1694, revision 226, tick 569). */
  const ZANIK_CAVE_TILE = { x: 2611, y: 9807 };
  const ZANIK_PRISON_TILE = { x: 3755, y: 4340 };
  const ENTRANCE_GUARD_TILES = [
    { x: 2580, y: 9852 },
    { x: 2582, y: 9852 },
  ];
  const CAVE_TELEPORT_TILE = GOBLIN_CAVE_TILE;
  /** Where Oldak's free trip lands (rsprox 1694, revision 226, tick 569). */
  const OLDAK_TRIP_TILE = { x: 2610, y: 9807 };
  const TEMPLE_INSIDE_TILE = { x: 3744, y: 4306 };
  /** The middle of the crypt door, and where it leads (rsprox 1694 ticks 1870 and 1909, 1702 ticks 4755 and 4779). */
  const CRYPT_DOOR_TILE = { x: 3744, y: 4331 };
  const CRYPT_ARRIVAL_TILE = { x: 3742, y: 4382 };
  const UNLOCK_ANIMATION = 9321; // lotg_unlocking_the_crypt_door
  const UNLOCK_SOUND = 2419;
  const UNLOCK_SOUND_DELAYS = [50, 89, 118, 150, 189, 218];
  const CRYPT_DOOR_ANIMATION = 9330; // lotg_door_opening
  const CRYPT_DOOR_SOUNDS = [[5327, 25], [5326, 100], [5325, 200]]; // [sound, delay]
  const SNEAK_ANIMATION = 9315; // lotg_sneak_under_crypt_door
  const SNEAK_CYCLES = [25, 137]; // the forced move's start and end
  /** The staircase walk stops on this tile, facing the stairs to the north (rsprox 1694, ticks 985 and 1669). */
  const TEMPLE_STAIRS_TILE = { x: 2581, y: 9851 };
  /** Where the staircase lands in the temple (rsprox 1694, ticks 988 and 1672). */
  const TEMPLE_ARRIVAL_TILE = { x: 3744, y: 4305 };
  const CRATE_SEARCH_ANIMATION = 9293; // lotg_goblin_searches_crates
  const CRATE_SEARCH_SOUND = 2581;
  const HIGH_PRIEST_TILE = { x: 3744, y: 4328 }; // rsprox 1694 ticks 995 and 1074
  /** rsprox 1694 ticks 988-1909 and 1702: added at 3744,4319 facing south, and never moves. */
  const PREACHER_TILE = { x: 3744, y: 4319 };
  const SERMON_VARIANT = "the-temple-of-tribes-preacher-s-sermon";
  const SERMON_LINE_TICKS = 8;
  const SERMON_BREAK_TICKS = 16;
  const SERMON_BREAK_AFTER = "Thinkers must die!";
  /** The sermon's words where rsprox 1694 has them otherwise than the Wiki (ticks 1225, 1177 and 1185). */
  const SERMON_RECORDED_WORDS = new Map([
    ["This is what Big High War God say:", "This is what Big High War God say!"],
    ["But some day he send new commander!", "But someday he send new commander!"],
    ["New commander leads goblins to victory!", "New commander lead goblins to victory!"],
  ]);
  // Temple spawn tiles are the capture 1694 actor adds (not the Quest Helper
  // interaction points, which are where the player stands). Order matches the tribes.
  const TRIBE_GUARD_TILES = [
    { x: 3732, y: 4320 }, // white
    { x: 3735, y: 4329 }, // yellow
    { x: 3753, y: 4329 }, // black
    { x: 3756, y: 4320 }, // blue
    { x: 3753, y: 4311 }, // orange
    { x: 3735, y: 4311 }, // purple
  ];
  const TRIBE_PRIEST_TILES = [
    { x: 3724, y: 4316 }, // white
    { x: 3724, y: 4332 }, // yellow
    { x: 3757, y: 4340 }, // black
    { x: 3760, y: 4319 }, // blue
    { x: 3761, y: 4307 }, // orange
    { x: 3734, y: 4302 }, // purple
  ];
  // Captured enclave pass: the guard shoves the player across one blocked mouth tile.
  // `from` is the hall side, `to` the enclave side (1694 lines 19275/31040/31912/32582/
  // 33158/33802). This is the only movement that may ignore clipping.
  const TRIBE_GUARD_PASS = [
    { from: { x: 3733, y: 4320 }, to: { x: 3731, y: 4320 } }, // white
    { from: { x: 3736, y: 4328 }, to: { x: 3734, y: 4330 } }, // yellow
    { from: { x: 3752, y: 4328 }, to: { x: 3754, y: 4330 } }, // black
    { from: { x: 3755, y: 4320 }, to: { x: 3757, y: 4320 } }, // blue
    { from: { x: 3752, y: 4312 }, to: { x: 3754, y: 4310 } }, // orange
    { from: { x: 3736, y: 4312 }, to: { x: 3734, y: 4310 } }, // purple
  ];
  const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping";
  // rsprox 1694 (revision 226): at the fungus ring Oldak faces south and Zanik east (ticks 2465 and 2467). In
  // Yu'biusk, once the arrival is over (tick 2568), Oldak stands by the portal facing north-west (from tick 2559)
  // and the player two tiles north of him.
  const RING_OLDAK_TILE = { x: 2741, y: 5220 };
  const RING_ZANIK_TILE = { x: 2737, y: 5220 };
  const YUBIUSK_OLDAK_TILE = { x: 3572, y: 4371 };
  const YUBIUSK_ZANIK_TILE = { x: 3538, y: 4380 };
  const YUBIUSK_TELEPORT_TILE = { x: 3572, y: 4373 };
  const LAB_RETURN_TILE = { x: 2703, y: 5367 };

  const BLACK_MUSHROOM_ZONE = { minX: 2560, maxX: 2630, minY: 9780, maxY: 9870, levels: [0] };
  /** The Goblin Cave's map square: with the temple, where the goblin form holds (Wiki: Goblin potion). */
  const GOBLIN_CAVE_ZONE = { minX: 2560, maxX: 2623, minY: 9792, maxY: 9855, levels: [0] };
  const MINE_ZONE = { minX: 3300, maxX: 3340, minY: 9590, maxY: 9640, levels: [0] };
  /**
   * Dorgesh-Kaan. Its south end is y 5251: the ground floor's south hall runs y 5258-5279 with rooms at y 5260-5265,
   * and the first floor is one walk from y 5372 down to y 5251 (map); the cave walls below start at y 5244.
   */
  const CITY_ZONE = { minX: 2670, maxX: 2780, minY: 5250, maxY: 5440, levels: [0] };
  /** Ours: the Dorgeshuun mines around Grubfoot and the city door (rsprox 1694 ticks 314-354), every plane. */
  const DORGESHUUN_MINES_ZONE = { minX: 3264, maxX: 3340, minY: 9584, maxY: 9663 };
  /** Ours: Oldak's lab, behind its door at 2709,5362 (rsprox 1694 ticks 412-424). */
  const OLDAK_LAB_ZONE = { minX: 2696, maxX: 2708, minY: 5360, maxY: 5375 };
  /** The floor of each tribe's enclave. Walls close it but for the guard's gap, so no hall tile is in one. */
  const TRIBE_ENCLAVE_ZONES = [
    { minX: 3724, maxX: 3731, minY: 4313, maxY: 4322, levels: [0] }, // white
    { minX: 3722, maxX: 3735, minY: 4328, maxY: 4333, levels: [0] }, // yellow
    { minX: 3752, maxX: 3757, minY: 4329, maxY: 4342, levels: [0] }, // black
    { minX: 3757, maxX: 3763, minY: 4315, maxY: 4324, levels: [0] }, // blue
    { minX: 3753, maxX: 3766, minY: 4306, maxY: 4310, levels: [0] }, // orange
    { minX: 3728, maxX: 3735, minY: 4298, maxY: 4311, levels: [0] }, // purple
  ];
  const TEMPLE_ZONE = { minX: 3690, maxX: 3800, minY: 4260, maxY: 4420, levels: [0] };
  const RING_ZONE = { minX: 2710, maxX: 2765, minY: 5200, maxY: 5245, levels: [0] };
  /** The room behind the crypt door. */
  const CRYPT_ZONE = { minX: 3739, maxX: 3745, minY: 4382, maxY: 4392, levels: [0] };
  const YUBIUSK_ZONE = { minX: 3500, maxX: 3900, minY: 4340, maxY: 4420, levels: [0] };

  // Wiki (Goblin name): a prefix and a body part, 31 x 32 names; rsprox 1694 tick 977 guesses "Wormnose".
  const GOBLIN_NAME_PREFIXES = [
    "Beetle", "Bent", "Blob", "Bone", "Dirt", "Drip", "Earth", "Fat", "Foul", "Frog", "Grass", "Grub", "Lump", "Maggot",
    "Moss", "Mud", "Roach", "Slime", "Slug", "Small", "Smelly", "Snail", "Snot", "Stupid", "Thick", "Thin", "Toad",
    "Ugly", "Wart", "Weed", "Worm",
  ];
  const GOBLIN_NAME_BODY_PARTS = [
    "arms", "beard", "blood", "bones", "bottom", "brain", "brains", "chin", "ear", "ears", "eye", "eyes", "face",
    "feet", "finger", "fingers", "fists", "foot", "hair", "hands", "head", "knees", "knuckles", "legs", "nails", "neck",
    "nose", "teeth", "thighs", "thumb", "toes", "tongue",
  ];
  const GOBLIN_NAME_ATTRIBUTE = "land-of-the-goblins:goblin-name";
  const GOBLIN_NAME_PLACEHOLDER = "[goblin name]";
  const TRIBE_NAME_PLACEHOLDER = "[tribe name]";
  const GUESS_LINE = "Is it [goblin name]?";
  const GUESS_AGAIN_OPTION = "No. You guess again.";
  const NAME_TAKEN = /^Yes, me (.+)\.$/;
  const REQUIREMENTS_MESSAGE =
    "You must complete Another Slice of H.A.M. and Fishing Contest, and have 38 Agility, " +
    "40 Fishing, 45 Thieving and 48 Herblore to start this quest.";
  const PHARMAKOS_MESSAGE =
    "You shouldn't just go picking berries from bushes that don't belong to you.";

  /** Transient tribe context for the enclave-guard prose conditions (never persisted). */
  const enclaveTribe = new WeakMap();
  /** Players on their way out of an enclave: a second change of mail does not start it again. */
  const beingThrownOut = new WeakSet();
  /** Scoped ignore-clipping movement for an accepted guard pass. */
  const guardPassMoves = new WeakMap();
  /** Player -> { kind }: the action whose result is still to come; a new one of another kind replaces it. */
  const pendingAction = new WeakMap();
  /** Player -> the first game cycle they can pick berries again. */
  const nextBerryPick = new WeakMap();
  /** Potion showed the makeover interface but has not been confirmed. */
  const pendingGoblinPotion = new WeakMap();
  /** Player -> their use of the crypt door while it lasts: a second click does not start it again. */
  const cryptDoorUse = new WeakMap();
  /** The 9-4-1 relay values while the player is using interface 738. */
  const machinePower = new WeakMap();
  /** High priests beaten and about to become their ghosts. */
  const givingUp = new WeakSet();
  /** Captured machine animation values 1/2 while the Yu'biusk cutscene plays. */
  const fairyRingAnimating = new WeakMap();
  /** The guards' last guess at the player's goblin name, until the player takes one. */
  const guardGuess = new WeakMap();
  /** Player -> the fairy ring's activation while Oldak's box shows. */
  const ringActivation = new WeakMap();
  const Scenes = createQuestScenes(api);
  /** Owner-only quest spawns per player, keyed by a stable key. */
  const trackedNpcs = new WeakMap();

  let quest;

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

  function keysMask(player) {
    return Number(player.getAttribute(KEYS_ATTRIBUTE)) || 0;
  }

  function setKeysMask(player, mask) {
    player.setAttribute(KEYS_ATTRIBUTE, mask | 0);
  }

  function hasKey(player, tribe) {
    return (keysMask(player) & (1 << tribe)) !== 0;
  }

  /** Publish the helper's native Land of the Goblins sub-varbits (bit siblings survive). */
  function syncQuestVarbits(player) {
    const sender = player.getPacketSender();
    sender.sendVarbit(VARBIT_KNOWS_WHITEFISH, hasBit(player, BIT_KNOWS_WHITEFISH) ? 1 : 0);
    sender.sendVarbit(VARBIT_MACHINE_EXPLAINED, hasBit(player, BIT_MACHINE_EXPLAINED) ? 1 : 0);
    sender.sendVarbit(VARBIT_FAIRY_RING_ANIMATING, fairyRingAnimating.get(player) ?? 0);
  }

  function setFairyRingAnimating(player, value) {
    fairyRingAnimating.set(player, value);
    syncQuestVarbits(player);
  }

  function allKeysHeld(player) {
    return keysMask(player) === (1 << TRIBE_COUNT) - 1;
  }

  const held = (player, itemId, amount = 1) => player.getInventory().getAmount(itemId) >= amount;

  /** The powered staves' wording for a preset copy (Presets.PvpMode tags them untradeable, unbankable and preset). */
  const PRESET_TEXT = "Preset items cannot be used for this.";
  const restricted = (item) => !!item && (item.isPresetItem?.() === true || item.isUntradeable?.() === true || item.isUnbankable?.() === true);
  /** Plain copies only: a preset law rune or molten glass never pays Oldak. */
  const plainHeld = (player, itemId) => {
    const items = player.getInventory().getItems?.();
    // A container without slots (a test stand-in) holds no preset copies.
    if (!items) return player.getInventory().getAmount(itemId);
    return items.reduce((total, item) => (item?.getId() === itemId && !restricted(item) ? total + item.getAmount() : total), 0);
  };
  function takePlain(player, itemId, amount) {
    const inventory = player.getInventory();
    if (!inventory.getItems) {
      inventory.deleteNumber(itemId, amount);
      return;
    }
    let left = amount;
    inventory.getItems().forEach((item, slot) => {
      if (left <= 0 || item?.getId() !== itemId || restricted(item)) return;
      const taken = Math.min(left, item.getAmount());
      inventory.deleteAtSlot(slot, taken);
      left -= taken;
    });
  }

  /**
   * Grinds the dye into a held vial: both go and the dye takes the first free slot (rsprox.com
   * 2f3fc822b4a345fd88cc7589a334cd2e tick 16953: mushroom 3 and vial 11 become dye 3; four runs). It is the vial's own
   * copy, so a preset vial gives a preset dye.
   * The clicked vial and mushroom are the ones used; one not clicked (the pestle on the mushroom) is the first held.
   */
  function grindDye(player, clicked = {}) {
    const inventory = player.getInventory();
    if (!inventory.getItems) {
      inventory.deleteNumber(BLACK_MUSHROOM_ITEM_ID, 1);
      inventory.deleteNumber(VIAL_ITEM_ID, 1);
      inventory.adds(BLACK_DYE_ITEM_ID, 1);
      return;
    }
    const items = inventory.getItems();
    const slotOf = (itemId, slot) => (Number.isInteger(slot) && items[slot]?.getId() === itemId
      ? slot : items.findIndex((item) => item?.getId() === itemId));
    const vialSlot = slotOf(VIAL_ITEM_ID, clicked.vialSlot);
    const vial = items[vialSlot];
    const mushroomSlot = slotOf(BLACK_MUSHROOM_ITEM_ID, clicked.mushroomSlot);
    if (!vial || mushroomSlot < 0) return;
    if (restricted(items[mushroomSlot])) {
      player.sendMessage(PRESET_TEXT);
      return;
    }
    const dye = vial.clone();
    dye.setId(BLACK_DYE_ITEM_ID);
    inventory.deleteAtSlot(mushroomSlot, 1, false);
    inventory.deleteAtSlot(vialSlot, 1, false);
    inventory.add(dye);
    // The box's words in all four runs; the Wiki has "You crush the mushroom and pour the juice into a vial."
    const { DialogueChainBuilder, ItemStatementDialogue } = api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder()
      .add(new ItemStatementDialogue(0, BLACK_DYE_ITEM_ID, "You crush the mushroom and create some black dye.")));
  }

  /** Wiki (The Golem transcript): the pestle on the mushroom with no vial spills it. */
  function spillDye(player, mushroomSlot) {
    const inventory = player.getInventory();
    const items = inventory.getItems?.();
    const slot = items && Number.isInteger(mushroomSlot) && items[mushroomSlot]?.getId() === BLACK_MUSHROOM_ITEM_ID
      ? mushroomSlot : items?.findIndex((item) => item?.getId() === BLACK_MUSHROOM_ITEM_ID) ?? -1;
    if (items && restricted(items[slot])) {
      player.sendMessage(PRESET_TEXT);
      return;
    }
    if (slot >= 0) inventory.deleteAtSlot(slot, 1);
    else inventory.deleteNumber(BLACK_MUSHROOM_ITEM_ID, 1);
    const { DialogueChainBuilder, StatementDialogue } = api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder()
      .add(new StatementDialogue(0, "You crush the mushroom, but you have no vial to put the dye in and it goes everywhere!")));
  }

  /** Keys can legitimately be banked; a banked key is owned and must not be duplicated. */
  function bankedAmount(player, itemId) {
    const banks = player.getBanks?.() ?? (player.getBank ? [player.getBank()] : []);
    return banks.reduce((total, bank) => total + Number(bank?.getAmount?.(itemId) ?? 0), 0);
  }

  /**
   * Any copies, noted glass and preset ones too: Oldak's "has the materials" branch then reaches the
   * paid trip, which says "Preset items cannot be used for this." rather than sending the player off
   * to fetch runes and glass they already hold.
   */
  function holdsOldakMaterials(player) {
    const inventory = player.getInventory();
    return held(player, LAW_RUNE_ITEM_ID, 2)
      && inventory.getAmount(MOLTEN_GLASS_ITEM_ID) + inventory.getAmount(NOTED_MOLTEN_GLASS_ITEM_ID) >= 1;
  }

  function wornBodyId(player) {
    const body = player.getEquipment().get(Equipment.BODY_SLOT);
    return body?.getId?.() ?? -1;
  }

  function questActive(player) {
    return quest.getStage(player) > 0 && !quest.isComplete(player);
  }

  function hasQuest(player, key) {
    const request = { player, key, complete: null };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function meetsRequirements(player) {
    const skills = player.getSkillManager();
    if (skills.getMaxLevel(Skill.AGILITY) < 38) return false;
    if (skills.getMaxLevel(Skill.FISHING) < 40) return false;
    if (skills.getMaxLevel(Skill.THIEVING) < 45) return false;
    if (skills.getMaxLevel(Skill.HERBLORE) < 48) return false;
    return hasQuest(player, "another_slice_of_ham") && hasQuest(player, "fishing_contest");
  }

  function setStage(player, value) {
    quest.setStage(player, value);
    syncQuestNpcs(player);
  }

  function teleport(player, tile) {
    player.moveTo(new Location(tile.x, tile.y, player.getLocation().getZ()));
  }

  function tileInZone(location, zone) {
    const x = location?.getX ? location.getX() : location?.x;
    const y = location?.getY ? location.getY() : location?.y;
    const z = location?.getZ ? location.getZ() : (location?.z ?? 0);
    return (
      x >= zone.minX &&
      x <= zone.maxX &&
      y >= zone.minY &&
      y <= zone.maxY &&
      (zone.levels ?? [0]).includes(z)
    );
  }

  function inZone(player, zone) {
    const location = player.getLocation();
    return (
      location.getX() >= zone.minX &&
      location.getX() <= zone.maxX &&
      location.getY() >= zone.minY &&
      location.getY() <= zone.maxY
    );
  }

  // ==========================================================================
  // Owner-only quest spawns
  // ==========================================================================

  function tracked(player) {
    let map = trackedNpcs.get(player);
    if (!map) {
      map = new Map();
      trackedNpcs.set(player, map);
    }
    return map;
  }

  function removeTracked(player, key) {
    const map = trackedNpcs.get(player);
    const npc = map?.get(key);
    if (!npc) return;
    api.removeNpc(npc);
    map.delete(key);
  }

  function trackNpc(player, key, npc) {
    if (npc) tracked(player).set(key, npc);
    return npc;
  }

  function spawnTracked(player, key, npcId, tile, wanderRadius = 0, face) {
    const npc = api.spawnNpc({
      id: npcId,
      x: tile.x,
      y: tile.y,
      z: 0,
      wanderRadius,
      face,
      owner: player,
      ownerOnly: true,
    });
    return trackNpc(player, key, npc);
  }

  function moveTracked(player, key, npcId, tile, wanderRadius = 0, face) {
    const npc = tracked(player).get(key);
    if (!npc) return spawnTracked(player, key, npcId, tile, wanderRadius, face);
    const location = npc.getLocation();
    if (location.getX() !== tile.x || location.getY() !== tile.y || location.getZ() !== 0) {
      npc.moveTo(new Location(tile.x, tile.y, 0));
    }
    return npc;
  }

  function removeAllTracked(player) {
    const map = trackedNpcs.get(player);
    if (!map) return;
    for (const npc of map.values()) api.removeNpc(npc);
    trackedNpcs.delete(player);
  }

  /** Restore any existing ignore-clipping state; never leave free temple walking. */
  function finishGuardPass(player) {
    const state = guardPassMoves.get(player);
    if (!state) return;
    guardPassMoves.delete(player);
    if (state.previous) player.setFlag(IGNORE_CLIPPING_FLAG, true);
    else player.removeFlag(IGNORE_CLIPPING_FLAG);
  }

  /** Ends the scoped flag as soon as the queued pass has no steps left. */
  function pollGuardPass(player, token, ticks) {
    if (guardPassMoves.get(player)?.token !== token) return;
    const queue = player.getMovementQueue();
    if (queue.size() === 0 || ticks <= 0) {
      finishGuardPass(player);
      return;
    }
    Scenes.later(player, 1, () => pollGuardPass(player, token, ticks - 1));
  }

  /** Captured guard shove: only these exact two tiles may ignore clipping. */
  function walkGuardPass(player, destination) {
    finishGuardPass(player);
    const previous = player.hasFlag?.(IGNORE_CLIPPING_FLAG) === true;
    const token = {};
    guardPassMoves.set(player, { previous, token });
    player.setFlag(IGNORE_CLIPPING_FLAG, true);
    const queue = player.getMovementQueue();
    queue.reset();
    queue.addSteps(new Location(destination.x, destination.y, 0));
    pollGuardPass(player, token, 4);
  }

  /**
   * rsprox 1694: the player steps onto the staircase tile (2581,9851), faces the stairs (north,
   * angle 1024), the screen fades (clientscript 948), they land at 3744,4305 four ticks after
   * reaching the tile and the fade-in follows a tick later (ticks 1668 -> 1672 -> 1673; after
   * the guards' chat 983 -> 988 -> 989; 1702 ticks 4536 and 4733 the same). An object handler
   * already runs a tick after the last step, so a player standing on the tile lands three ticks
   * later. The player is held from the tile to the landing; one who is not on the tile by then
   * (walked off, teleported) is not moved.
   */
  function descendToTemple(player) {
    const onStairs = () => {
      const here = player.getLocation();
      return here.getX() === TEMPLE_STAIRS_TILE.x && here.getY() === TEMPLE_STAIRS_TILE.y;
    };
    // `faceAt`/`fadeAt` are ticks after the hold starts: on the stairs 0/0 (1669/1670 from the
    // handler at 1669), after the guards' continue 1/2 (the step at 983, face 985, fade 986).
    const hold = (land, faceAt = 0, fadeAt = 0) => {
      Scenes.controls(player, true);
      const face = () => player.setPositionToFace?.(new Location(TEMPLE_STAIRS_TILE.x, TEMPLE_STAIRS_TILE.y + 1, 0));
      if (faceAt) Scenes.later(player, faceAt, face);
      else face();
      if (fadeAt) Scenes.later(player, fadeAt, () => Scenes.fade(player, true));
      else Scenes.fade(player, true);
      Scenes.later(player, land - 1, () => {
        Scenes.controls(player, false);
        if (died(player) || !onStairs()) {
          Scenes.closeFade(player);
          return;
        }
        teleport(player, TEMPLE_ARRIVAL_TILE);
        Scenes.later(player, 1, () => Scenes.fade(player, false));
      });
    };
    if (onStairs()) {
      Scenes.later(player, 1, () => (onStairs() ? hold(3) : undefined));
      return;
    }
    // From a guard's side the walk is one step: hold on arrival, give up if they went elsewhere.
    walkGuardPass(player, TEMPLE_STAIRS_TILE);
    Scenes.later(player, 1, () => {
      finishGuardPass(player);
      if (onStairs()) hold(5, 1, 2);
    });
  }

  /** The guards' route only descends from beside the stairs (the guards stand at 2580/2582,9852). */
  function besideTempleStairs(player) {
    const here = player.getLocation();
    return here.getZ() === 0
      && Math.max(Math.abs(here.getX() - TEMPLE_STAIRS_TILE.x), Math.abs(here.getY() - TEMPLE_STAIRS_TILE.y)) <= 1;
  }

  /** Climb-down on loc 43261: goblins the guards have let in go down; anyone else is stopped. */
  function climbTempleStairs(player) {
    const stage = quest.getStage(player);
    const complete = quest.isComplete(player);
    const goblin = hasBit(player, BIT_GOBLIN_FORM);
    if (goblin && (complete || stage >= STAGE_TEMPLE)) {
      descendToTemple(player);
      return;
    }
    const guardId = NpcIdentifiers.GOBLIN_GUARD_2;
    if (goblin && questActive(player) && stage >= STAGE_MAGE) {
      // Not named yet: the guards' "What you want?" chat, as talking to them.
      startTranscript(api, player, guardId, PAGE, "the-temple-of-tribes-talking-to-goblin-guards");
      return;
    }
    // rsprox 1694 tick 1654, a human at stage 34: chathead 11314, animation 614.
    const refused = complete || stage >= STAGE_REFUSED || hasBit(player, BIT_GUARDS_REFUSED);
    oldakChat(player, guardId, [["npc", refused
      ? "Go away, human! We already tell you not to come in!"
      : "Humans not allowed! Only goblins allowed!", CHATANGRY1]]);
  }

  /** Any ordinary walk request cancels the scoped pass movement. */
  function cancelGuardPass(event) {
    finishGuardPass(event.player);
    stopFishing(event.player);
  }

  const spam = (player, text) => player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, text);

  /**
   * `finish` runs `ticks` later, unless the player has died, left the game, begun something else or gone more than
   * `tiles` away by then. Ours: the recordings show no interrupted one.
   */
  function finishLater(player, kind, ticks, tiles, finish) {
    const action = { kind };
    const start = player.getLocation().clone();
    pendingAction.set(player, action);
    Scenes.later(player, ticks, () => {
      if (pendingAction.get(player) !== action) return;
      pendingAction.delete(player);
      if (!player.isDyingReturn() && player.getLocation().isWithinDistance(start, tiles)) finish();
    });
  }
  const isDoing = (player, kind) => pendingAction.get(player)?.kind === kind;

  /** follower_npc names `npc` (its id is `id`), or nobody without one. Only that follower is replaced or cleared: a pet keeps the slot it has. */
  function showFollowing(player, id, npc) {
    const sender = player.getPacketSender();
    const current = sender.getVarp(FOLLOWER_VARP) | 0;
    const own = current > 0 && current >>> 16 === id;
    const value = npc ? (id << 16) | (npc.getIndex() & 0xffff) : -1;
    if (current === value || (!own && (!npc || current > 0))) return;
    sender.sendConfig(FOLLOWER_VARP, value);
  }

  function removeGrubfoot(player) {
    removeTracked(player, "grubfoot");
    showFollowing(player, GRUBFOOT_FOLLOWER_NPC_ID, null);
  }

  /** Grubfoot as the player's follower: his follower NPC, and follower_npc naming it (rsprox 1694). */
  function grubfootFollower(player, tile) {
    const npc = tracked(player).get("grubfoot");
    if (npc?.getId() === GRUBFOOT_FOLLOWER_NPC_ID) return npc;
    removeGrubfoot(player);
    const follower = spawnTracked(player, "grubfoot", GRUBFOOT_FOLLOWER_NPC_ID, tile);
    if (follower) showFollowing(player, GRUBFOOT_FOLLOWER_NPC_ID, follower);
    return follower;
  }

  /**
   * Zanik as the player's follower: follower_npc names lotg_zanik_follower (11261) from the arrival in the Goblin Cave until
   * the guards refuse the human (stage 10-12, rsprox 1694 ticks 569-636), and in Yu'biusk (stage 52, ticks 2568-2599, where
   * ours lasts to the box, and she stands at her tile there). She walks after the player to the guards.
   */
  const showZanikFollowing = (player, npc) => showFollowing(player, ZANIK_FOLLOWER_NPC_ID, npc);

  function grubfootInLab(player) {
    grubfootFollower(player, GRUBFOOT_LAB_TILE)?.setFollowing(null);
    moveTracked(player, "grubfoot", GRUBFOOT_FOLLOWER_NPC_ID, GRUBFOOT_LAB_TILE);
  }

  function grubfootFollows(player) {
    const from = tracked(player).get("grubfoot")?.getLocation() ?? player.getLocation();
    follows(player, "grubfoot", grubfootFollower(player, { x: from.getX(), y: from.getY() }), grubfootTurnsBack);
  }

  /**
   * Wiki ("If the player walks too far"): led out of the Dorgeshuun mines and Dorgesh-Kaan, he says so and goes back to
   * the mine to wait. Ours: the bounds, and the line only where no other chat is open.
   */
  function grubfootTurnsBack(player) {
    if (!hasBit(player, BIT_FOLLOWING)) return false;
    if (inZone(player, DORGESHUUN_MINES_ZONE) || inZone(player, CITY_ZONE)) return false;
    // He says it where the player left him: walked out, he is a step behind; after a teleport he is out of view and
    // says nothing. Ours: the view distance, and the line only where no other chat is open.
    const npc = tracked(player).get("grubfoot");
    const here = player.getLocation();
    const inView = !!npc && npc.getLocation().getZ() === here.getZ() && npc.getLocation().isWithinDistance(here, NPC_VIEW_DISTANCE);
    clearBit(player, BIT_FOLLOWING);
    if (inView && !Scenes.chatOpen(player) && !player.isDyingReturn()) {
      startTranscript(api, player, GRUBFOOT_FOLLOWER_NPC_ID, PAGE, GRUBFOOT_ASTRAY_VARIANT);
    }
    syncQuestNpcs(player);
    return true;
  }


  /** Leaving the mines or the city is the Wiki's "walks too far" (also after a teleport). Ours: before the dream. */
  function grubfootTurnsBackOnExit({ player }) {
    if (quest.getStage(player) < STAGE_CUTSCENE) grubfootTurnsBack(player);
  }
  const following = (player, key) => {
    const npc = tracked(player).get(key);
    return npc?.getFollowing?.() === player ? npc : null;
  };
  const inGoblinCave = (tile) => tileInZone(tile, GOBLIN_CAVE_ZONE);

  /** Outside the Goblin Cave she waits at her tile, to be asked "Follow me." again (ours; the guide has the same talk). */
  function zanikFollows(player) {
    const npc = tracked(player).get("zanik-cave")
      ?? spawnTracked(player, "zanik-cave", ZANIK_CAVE_NPC_ID, ZANIK_CAVE_TILE, 0, api.core.Direction.WEST.getId());
    if (inGoblinCave(player.getLocation())) follows(player, "zanik-cave", npc, zanikWaits);
    return npc;
  }

  function zanikWaits(player) {
    if (inGoblinCave(player.getLocation())) return false;
    tracked(player).get("zanik-cave")?.setFollowing(null);
    moveTracked(player, "zanik-cave", ZANIK_CAVE_NPC_ID, ZANIK_CAVE_TILE);
    showZanikFollowing(player, null);
    return true;
  }

  /** The tracked NPC walks after the player, and joins them again when lost; `waits(player)` ends it. */
  function follows(player, key, npc, waits = () => false) {
    if (!npc || npc.getFollowing?.() === player) return;
    npc.setFollowing(player);
    npc.setMobileInteraction(player);
    const keepUp = () => {
      if (tracked(player).get(key) !== npc || npc.getFollowing() !== player || waits(player)) return;
      showFollowing(player, npc.getId(), npc); // Again once a pet that had the slot is picked up.
      const at = player.getLocation();
      const tile = npc.getLocation();
      if (tile.getZ() !== at.getZ() || !tile.isWithinDistance(at, FOLLOWER_LOST_DISTANCE)) npc.moveTo(at.clone());
      Scenes.later(player, 1, keepUp);
    };
    Scenes.later(player, 1, keepUp);
  }

  /** Spawns exactly the NPCs the player's current stage/state calls for. */
  function syncQuestNpcs(player) {
    if (!player) return;
    const stage = quest.getStage(player);
    const complete = quest.isComplete(player);

    const hideGrubfoot = complete || stage >= STAGE_GRUBFOOT_LEFT;
    if (hideGrubfoot) {
      removeGrubfoot(player);
    } else if (stage >= STAGE_CUTSCENE) {
      grubfootInLab(player);
    } else if (stage >= STAGE_STARTED && hasBit(player, BIT_FOLLOWING)) {
      grubfootFollows(player);
    } else {
      if (tracked(player).get("grubfoot")?.getId() !== GRUBFOOT_NPC_ID) removeGrubfoot(player);
      moveTracked(player, "grubfoot", GRUBFOOT_NPC_ID, GRUBFOOT_MINE_TILE);
    }

    const zanikLab =
      (stage >= STAGE_STARTED && stage < STAGE_CAVE) ||
      (stage >= STAGE_FREED && stage < STAGE_MACHINE);
    if (zanikLab) {
      moveTracked(player, "zanik-lab", ZANIK_LAB_NPC_ID, ZANIK_LAB_TILE);
    } else {
      removeTracked(player, "zanik-lab");
    }

    if (questActive(player) && stage >= STAGE_CAVE && stage < STAGE_TEMPLE) {
      if (stage < STAGE_REFUSED) {
        zanikFollows(player);
      } else {
        tracked(player).get("zanik-cave")?.setFollowing?.(null);
        moveTracked(player, "zanik-cave", ZANIK_CAVE_NPC_ID, ZANIK_CAVE_TILE, 0, api.core.Direction.WEST.getId());
      }
      moveTracked(player, "entrance-guard-1", NpcIdentifiers.GOBLIN_GUARD_2, ENTRANCE_GUARD_TILES[0]);
      moveTracked(player, "entrance-guard-2", NpcIdentifiers.GOBLIN_GUARD_3, ENTRANCE_GUARD_TILES[1]);
    } else {
      removeTracked(player, "zanik-cave");
      removeTracked(player, "entrance-guard-1");
      removeTracked(player, "entrance-guard-2");
    }

    // Owner-only, so only while the player is in the temple (zone enter/exit sync them).
    const inTemple = stage >= STAGE_TEMPLE && (stage < STAGE_MACHINE || complete) && tileInZone(player.getLocation(), TEMPLE_ZONE);
    if (inTemple) {
      moveTracked(player, "bighead", HIGH_PRIEST_BIGHEAD_NPC_ID, HIGH_PRIEST_TILE);
      const preaching = tracked(player).has("preacher");
      const preacher = moveTracked(player, "preacher", PREACHER_NPC_ID, PREACHER_TILE, 0, api.core.Direction.SOUTH.getId());
      if (!preaching && preacher) preach(preacher);
      for (let tribe = 0; tribe < TRIBE_COUNT; tribe++) {
        moveTracked(player, `tribe-guard-${tribe}`, TRIBE_GUARD_IDS[tribe], TRIBE_GUARD_TILES[tribe]);
        moveTracked(player, `tribe-priest-${tribe}`, TRIBE_PRIEST_IDS[tribe], TRIBE_PRIEST_TILES[tribe]);
      }
    } else {
      removeTracked(player, "bighead");
      const preacher = tracked(player).get("preacher");
      if (preacher) api.core.TaskManager.cancelTasks(preacher);
      removeTracked(player, "preacher");
      for (let tribe = 0; tribe < TRIBE_COUNT; tribe++) {
        removeTracked(player, `tribe-guard-${tribe}`);
        removeTracked(player, `tribe-priest-${tribe}`);
      }
    }

    if (questActive(player) && stage >= STAGE_TEMPLE && stage < STAGE_FREED && tileInZone(player.getLocation(), TEMPLE_ZONE)) {
      moveTracked(player, "zanik-prison", ZANIK_PRISON_NPC_ID, ZANIK_PRISON_TILE);
    } else {
      removeTracked(player, "zanik-prison");
    }

    if (questActive(player) && stage === STAGE_MACHINE) {
      moveTracked(player, "oldak-ring", OLDAK_RING_NPC_ID, RING_OLDAK_TILE, 0, api.core.Direction.SOUTH.getId());
      moveTracked(player, "zanik-ring", ZANIK_RING_NPC_ID, RING_ZANIK_TILE, 0, api.core.Direction.EAST.getId());
    } else {
      removeTracked(player, "oldak-ring");
      removeTracked(player, "zanik-ring");
    }

    if (questActive(player) && stage >= STAGE_YUBIUSK && stage < STAGE_BOX) {
      moveTracked(player, "oldak-yubiusk", OLDAK_YUBIUSK_NPC_ID, YUBIUSK_OLDAK_TILE, 0, api.core.Direction.NORTH_WEST.getId());
      moveTracked(player, "zanik-yubiusk", ZANIK_YUBIUSK_NPC_ID, YUBIUSK_ZANIK_TILE);
    } else {
      removeTracked(player, "oldak-yubiusk");
      removeTracked(player, "zanik-yubiusk");
    }

    if (complete) {
      moveTracked(player, "grubfoot-post", GRUBFOOT_POST_NPC_ID, GRUBFOOT_VILLAGE_TILE);
    } else {
      removeTracked(player, "grubfoot-post");
    }

    const zanikWith = questActive(player)
      ? (stage >= STAGE_CAVE && stage < STAGE_REFUSED ? following(player, "zanik-cave")
        : stage === STAGE_YUBIUSK ? tracked(player).get("zanik-yubiusk") : null)
      : null;
    showZanikFollowing(player, zanikWith ?? null);
  }

  let sermonRound;

  /** The sermon's lines, the tick of its round each is said on, and the round's length. */
  function sermon() {
    if (sermonRound) return sermonRound;
    const steps = loadTranscripts(api)?.[PAGE]?.variants?.[SERMON_VARIANT] ?? [];
    const lines = steps.filter((step) => step.type === "line").map((step) => SERMON_RECORDED_WORDS.get(step.text) ?? step.text);
    const at = [];
    let tick = 0;
    for (const line of lines) {
      at.push(tick);
      tick += line === SERMON_BREAK_AFTER ? SERMON_BREAK_TICKS : SERMON_LINE_TICKS;
    }
    // The last line has the longer break too, before "You goblins listen!" again (1694 ticks 1201 and 1217).
    sermonRound = { lines, at, length: tick - SERMON_LINE_TICKS + SERMON_BREAK_TICKS };
    return sermonRound;
  }

  /**
   * Says `line` of the sermon over the player's Preacher and waits for the next. On his arrival a line due that tick is
   * said with it (1694 tick 1065), and none before it (1260, 1265).
   */
  function preach(npc, line) {
    const { lines, at, length } = sermon();
    const owner = npc.getOwner?.();
    // A Preacher removed or replaced, or an owner out of the temple, ends the sermon.
    if (!lines.length || !npc.isRegistered?.() || !owner || tracked(owner).get("preacher") !== npc
      || !tileInZone(owner.getLocation(), TEMPLE_ZONE)) return;
    const now = api.core.World.processCycle % length;
    const due = line ?? at.indexOf(now);
    if (due !== -1) npc.forceChat?.(lines[due]);
    const next = at.findIndex((tick) => tick > now);
    const wait = next === -1 ? at[0] + length - now : at[next] - now;
    api.core.TaskManager.submit(new api.core.CountdownTask(npc, wait, () => preach(npc, next === -1 ? 0 : next)));
  }

  // ==========================================================================
  // Variant selection
  // ==========================================================================

  const GRUBFOOT_CITY_VARIANT = "grubfoot-s-dream-walking-with-grubfoot-entering-the-city";
  const GRUBFOOT_ASTRAY_VARIANT = "grubfoot-s-dream-walking-with-grubfoot-if-the-player-walks-too-far";

  function selectGrubfootVariant(player, stage) {
    if (stage >= STAGE_CAVE) return null;
    if (stage >= STAGE_CUTSCENE || inLab(tracked(player).get("grubfoot"))) {
      return "grubfoot-s-dream-walking-with-grubfoot-in-oldak-s-lab";
    }
    if (stage >= STAGE_STARTED) {
      if (!hasBit(player, BIT_FOLLOWING)) return "grubfoot-s-dream-walking-with-grubfoot-waiting-for-the-player";
      return inZone(player, CITY_ZONE) && !inZone(player, OLDAK_LAB_ZONE)
        ? GRUBFOOT_CITY_VARIANT
        : "grubfoot-s-dream-walking-with-grubfoot-whilst-following-the-player";
    }
    return "grubfoot-s-dream-talking-to-grubfoot-mistag";
  }

  function inLab(npc) {
    const location = npc?.getLocation?.();
    return location?.getX() === GRUBFOOT_LAB_TILE.x && location?.getY() === GRUBFOOT_LAB_TILE.y;
  }

  /**
   * The Wiki's "Talking to Zanik/Oldak" sections, from either of them: the first talk (stage 4 comes with the
   * dream), after the cutscene, and after Grubfoot leaves.
   */
  function selectDreamVariant(player, stage) {
    if (stage === STAGE_STARTED) {
      // Grubfoot joins the talk in the lab.
      grubfootInLab(player);
      return "grubfoot-s-dream-talking-to-zanik-oldak";
    }
    if (stage >= STAGE_GRUBFOOT_LEFT) return "grubfoot-s-dream-talking-to-zanik-oldak-after-grubfoot-leaves";
    return "grubfoot-s-dream-talking-to-zanik-oldak-after-the-cutscene";
  }

  function selectZanikVariant(player, stage) {
    if (stage >= STAGE_STARTED && stage < STAGE_CAVE) return selectDreamVariant(player, stage);
    if (stage >= STAGE_FREED && stage < STAGE_YUBIUSK_KNOWN) {
      return "the-temple-of-tribes-talking-to-zanik-in-oldak-s-lab";
    }
    if (stage >= STAGE_YUBIUSK_KNOWN) return "path-to-yu-biusk-returning-to-dorgesh-kaan";
    return null;
  }

  function selectOldakLabVariant(player, stage) {
    if (stage >= STAGE_COMPLETE) return "post-quest-dialogue-oldak";
    if (stage >= STAGE_STARTED && stage < STAGE_CAVE) return selectDreamVariant(player, stage);
    if (stage >= STAGE_CAVE && stage < STAGE_REFUSED) {
      return "grubfoot-s-dream-talking-to-oldak-again-before-entering-the-goblin-temple";
    }
    if (stage === STAGE_REFUSED) {
      return hasBit(player, BIT_ASKED_OLDAK)
        ? "imposter-among-goblins-talking-to-oldak-talking-to-oldak-again"
        : "imposter-among-goblins-talking-to-oldak";
    }
    if (stage === STAGE_MAGE || stage === STAGE_POTION) {
      return "imposter-among-goblins-talking-to-oldak-after-talking-to-the-makeover-mage";
    }
    if (stage >= STAGE_GOBLIN && stage < STAGE_TEST) {
      return "the-temple-of-tribes-talking-to-oldak";
    }
    if (stage >= STAGE_YUBIUSK_KNOWN) {
      return "path-to-yu-biusk-returning-to-dorgesh-kaan";
    }
    if (stage >= STAGE_TEST) {
      return "the-temple-of-tribes-talking-to-oldak-2";
    }
    return null;
  }

  /** Which transcript variant the clicked NPC plays, by quest stage. */
  function selectVariant({ npcId, player }) {
    const stage = quest.getStage(player);
    const complete = quest.isComplete(player);

    if (npcId === GRUBFOOT_POST_NPC_ID && complete) return "post-quest-dialogue-grubfoot";
    if (GRUBFOOT_NPC_IDS.has(npcId)) return selectGrubfootVariant(player, stage);
    if (OLDAK_LAB_NPC_IDS.has(npcId)) return selectOldakLabVariant(player, stage);
    if (npcId === ZANIK_LAB_NPC_ID) return selectZanikVariant(player, stage);
    if (npcId === ZANIK_CAVE_NPC_ID) {
      return questActive(player) && stage < STAGE_TEMPLE
        ? "imposter-among-goblins-talking-to-zanik"
        : null;
    }
    if (npcId === ZANIK_PRISON_NPC_ID) {
      if (!questActive(player) || stage < STAGE_TEMPLE || stage >= STAGE_FREED) return null;
      if (!hasBit(player, BIT_PRISON_TALK)) {
        setBit(player, BIT_PRISON_TALK);
        if (stage < STAGE_PRISON) setStage(player, STAGE_PRISON);
        return "the-temple-of-tribes-talking-to-zanik";
      }
      return "the-temple-of-tribes-talking-to-zanik-again";
    }
    if (npcId === OLDAK_RING_NPC_ID) {
      return stage === STAGE_MACHINE ? "path-to-yu-biusk-talking-to-oldak" : null;
    }
    if (npcId === ZANIK_RING_NPC_ID) {
      return stage === STAGE_MACHINE ? "path-to-yu-biusk-talking-to-zanik" : null;
    }
    if (npcId === OLDAK_YUBIUSK_NPC_ID) {
      return stage >= STAGE_YUBIUSK && stage < STAGE_BOX
        ? "through-the-fungus-ring-talking-to-oldak-upon-arrival"
        : null;
    }
    if (npcId === ZANIK_YUBIUSK_NPC_ID) {
      return stage >= STAGE_YUBIUSK && stage < STAGE_BOX
        ? "through-the-fungus-ring-talking-to-zanik"
        : null;
    }
    if (npcId === HIGH_PRIEST_BIGHEAD_NPC_ID) {
      if (!questActive(player) || stage < STAGE_TEMPLE) return null;
      if (stage < STAGE_FREED) {
        if (!hasBit(player, BIT_MET_BIGHEAD)) {
          setBit(player, BIT_MET_BIGHEAD);
          return "the-temple-of-tribes-talking-to-high-priest-bighead";
        }
        return "the-temple-of-tribes-talking-to-high-priest-bighead-again";
      }
      if (stage === STAGE_BIGHEAD) {
        if (!hasBit(player, BIT_ASK_ABOUT_ZANIK)) return "the-temple-of-tribes-talking-to-high-priest-bighead-2";
        clearBit(player, BIT_ASK_ABOUT_ZANIK);
        return "the-temple-of-tribes-talking-to-high-priest-bighead";
      }
      if (stage === STAGE_TEST) {
        setStage(player, STAGE_CRYPT_KNOWN);
        return "the-temple-of-tribes-talking-to-high-priest-bighead-after-answering-questions";
      }
      if (stage === STAGE_CRYPT_KNOWN) {
        return "the-temple-of-tribes-talking-to-high-priest-bighead-after-answering-questions";
      }
      if (stage >= STAGE_KEYS) {
        return "the-temple-of-tribes-talking-to-high-priest-bighead-after-asking-him-all-questions";
      }
      return null;
    }
    if (ENTRANCE_GUARD_NPC_IDS.has(npcId)) {
      if (!questActive(player) || stage < STAGE_CAVE || stage >= STAGE_TEMPLE) return null;
      if (stage >= STAGE_MAGE && hasBit(player, BIT_GOBLIN_FORM)) {
        return "the-temple-of-tribes-talking-to-goblin-guards";
      }
      return hasBit(player, BIT_GUARDS_REFUSED)
        ? "imposter-among-goblins-talking-to-goblin-guards-talking-to-goblin-guards-again"
        : "imposter-among-goblins-talking-to-goblin-guards";
    }
    // Until he has given the whole recipe (STAGE_POTION), so a talk broken off can be had again.
    if (npcId === MAKEOVER_MAGE_NPC_ID || npcId === NpcIdentifiers.MAKEOVER_MAGE) {
      return stage === STAGE_REFUSED || stage === STAGE_MAGE
        ? { page: PAGE, variant: "imposter-among-goblins-talking-to-the-makeover-mage" }
        : null;
    }
    // The keys send the player to her: her dyes, and the white one there is no such thing as.
    if (AGGIE_NPC_IDS.has(npcId)) {
      return questActive(player) && stage >= STAGE_KEYS ? { page: PAGE, variant: "keys-to-the-crypt-talking-to-aggie" } : null;
    }
    const priestTribe = PRIEST_TRIBE_BY_ID.get(npcId);
    if (priestTribe !== undefined) {
      if (!questActive(player) || stage < STAGE_KEYS) return null;
      return TRIBE_PRIEST_VARIANTS[priestTribe];
    }
    const ghostVariant = CRYPT_GHOST_VARIANT_BY_ID.get(npcId);
    if (ghostVariant !== undefined) {
      return questActive(player) && stage >= STAGE_KEYS ? ghostVariant : null;
    }
    return null;
  }

  // ==========================================================================
  // Prose conditions
  // ==========================================================================

  function answerEnclaveCondition(player, stepId) {
    const state = enclaveTribe.get(player);
    if (!state) return null;
    const correct = wornBodyId(player) === TRIBE_MAIL_IDS[state.tribe];
    if (stepId === ENCLAVE_WRONG_MAIL_CONDITION_ID) return !state.leaving && !correct;
    if (stepId === ENCLAVE_RIGHT_MAIL_CONDITION_ID) return !state.leaving && correct;
    if (stepId === ENCLAVE_LEAVE_WRONG_CONDITION_ID) return state.leaving && !correct;
    if (stepId === ENCLAVE_LEAVE_RIGHT_CONDITION_ID) return state.leaving && correct;
    return false;
  }

  function answerCondition({ npcId, player, stepId }) {
    if (npcId === undefined || !stepId) return null;
    if (stepId === PET_WAITING_CONDITION_ID || PET_TEMPLE_CONDITION_IDS.has(stepId)) return false;
    if (stepId === OLDAK_NO_MATERIALS_CONDITION_ID) return !holdsOldakMaterials(player);
    if (stepId === OLDAK_HAS_MATERIALS_CONDITION_ID) return holdsOldakMaterials(player);
    if (ZANIK_HAS_SPHERE_CONDITION_IDS.has(stepId)) return held(player, DORGESH_KAAN_SPHERE_ITEM_ID);
    if (ZANIK_NO_SPHERE_CONDITION_IDS.has(stepId)) return !held(player, DORGESH_KAAN_SPHERE_ITEM_ID);
    if (ENCLAVE_CONDITION_IDS.has(stepId)) return answerEnclaveCondition(player, stepId);
    if (stepId === AGGIE_ENOUGH_COINS_CONDITION_ID) return held(player, COINS_ITEM_ID, 5);
    if (stepId === AGGIE_NOT_ENOUGH_COINS_CONDITION_ID) return !held(player, COINS_ITEM_ID, 5);
    if (stepId === FISHING_PASS_CONDITION_ID) return false;
    if (stepId === NO_FISHING_PASS_CONDITION_ID) return true;
    return null;
  }

  // ==========================================================================
  // Dialogue events
  // ==========================================================================

  function handleStartHook(event) {
    const { player, npcId, hook } = event;
    if (hook !== START_HOOK || npcId !== GRUBFOOT_NPC_ID) return;
    if (quest.getStage(player) !== 0) return;
    if (!meetsRequirements(player)) {
      player.sendMessage(REQUIREMENTS_MESSAGE);
      player.getDialogueManager()?.reset?.();
      player.getPacketSender().sendInterfaceRemoval();
      event.end = true;
      return;
    }
    setStage(player, STAGE_STARTED);
  }

  function goblinType(player) {
    return Math.min(6, Math.max(1, Number(player.getAttribute(GOBLIN_TYPE_ATTRIBUTE)) || 1));
  }

  function applyGoblinAppearance(player) {
    const type = goblinType(player);
    player.setNpcTransformationId(GOBLIN_FORM_NPC_IDS[type - 1]);
    player.getUpdateFlag().flag(api.core.Flag.APPEARANCE);
    player.getPacketSender().sendVarbit(VARBIT_GOBLIN_FORM, 1).sendVarbit(VARBIT_GOBLIN_TYPE, type);
  }

  /** Both hold their last frame for 20 ticks more; live ends them once the change is done. */
  function transform(player, animation, ticks) {
    player.performAnimation?.(animation);
    Scenes.later(player, ticks, () => player.cancelOwnedAnimation?.(animation));
  }

  function setGoblinForm(player, on, teleported = false) {
    if (on) {
      setBit(player, BIT_GOBLIN_FORM);
      applyGoblinAppearance(player);
      const { Animation, Graphic } = api.core;
      player.performGraphic(Graphic.delayed(GOBLIN_TRANSFORM_GRAPHICS[goblinType(player) - 1], GOBLIN_TRANSFORM_DELAY));
      transform(player, new Animation(GOBLIN_TRANSFORM_ANIMATION, GOBLIN_TRANSFORM_DELAY), GOBLIN_TRANSFORM_TICKS);
      for (const [sound, delay] of GOBLIN_TRANSFORM_SOUNDS) player.getPacketSender().sendSound(sound, 1, delay);
    } else {
      clearBit(player, BIT_GOBLIN_FORM);
      player.setNpcTransformationId(-1);
      player.getUpdateFlag().flag(api.core.Flag.APPEARANCE);
      player.getPacketSender().sendVarbit(VARBIT_GOBLIN_FORM, 0).sendVarbit(VARBIT_GOBLIN_TYPE, 0);
      // "goblin-form:ended" { player, teleported }: the goblin form is gone, so goblin mail (GoblinMail.plugin) no longer
      // fits. `teleported`: a teleport out of the caves ended it.
      api.emitCustomEvent("goblin-form:ended", { player, teleported });
    }
  }

  /** The recorded change back to a human (rsprox 1694 tick 1923, 1702 tick 4552), for a player in goblin form. */
  function revertGoblinForm(player, teleported = false) {
    if (!hasBit(player, BIT_GOBLIN_FORM)) return;
    const { Animation, Graphic } = api.core;
    player.performGraphic(new Graphic(HUMAN_AGAIN_GRAPHICS[goblinType(player) - 1]));
    transform(player, new Animation(HUMAN_AGAIN_ANIMATION), HUMAN_AGAIN_TICKS);
    player.getPacketSender().sendSound(HUMAN_AGAIN_SOUND, 1, HUMAN_AGAIN_SOUND_DELAY);
    setGoblinForm(player, false, teleported);
  }

  const underground = (player) =>
    tileInZone(player.getLocation(), GOBLIN_CAVE_ZONE) || tileInZone(player.getLocation(), TEMPLE_ZONE);

  /** Out of the Goblin Cave and the temple is the Makeover Mage's "direct sunlight" (Transcript). */
  function leaveUnderground({ player }) {
    if (!underground(player)) revertGoblinForm(player);
  }

  /** The same by a teleport. The landing is told before the zones are looked at again, so this comes first. */
  function teleportedOut({ player }) {
    if (!underground(player)) revertGoblinForm(player, true);
  }

  /**
   * The Makeover Mage's "a strenuous activity like fighting" (Transcript); Wiki (Goblin potion): "if the player attacks
   * something". Any attack the player starts on an NPC: the Attack option, a combat spell cast on it, an autocast.
   */
  function revertOnAttack({ attacker, target }) {
    if (attacker?.isPlayer?.() && target?.isNpc?.()) revertGoblinForm(attacker.getAsPlayer());
  }

  // Oldak's trips to the Goblin Cave. The free one is captured (rsprox 1694, revision 226, ticks
  // 558-569): the chat closes, the player plays TeleportSpheres' Break animation, spot animation and
  // sound (the sound sent again without its delay), Zanik breaks her sphere, and both arrive 11 ticks
  // later, the animation reset sent once. The paid one plays the same, as Oldak makes "a sphere to
  // take you there" (Transcript:Land of the Goblins).
  const TRIP_SEQUENCE = 6064; // dorgesh_artifact_spell_human
  const TRIP_SPOTANIM = 1034; // dorgesh_artifact_spell_spot
  const TRIP_SOUND = 3496; // dorg_artifact_teleport
  const ZANIK_TRIP_SEQUENCE = 6084; // slice_zanik_teleport_sphere_breaking
  const TRIP_CLIENT_DELAY = 22;
  const TRIP_LAND_TICK = 11;
  let tripTeleport = null;

  function tripType() {
    if (tripTeleport) return tripTeleport;
    const { Animation, Graphic, Priority, Sound, TeleportType } = api.core;
    const animation = new Animation(TRIP_SEQUENCE, TRIP_CLIENT_DELAY);
    animation.priority = Priority.HIGH;
    tripTeleport = new TeleportType(TRIP_LAND_TICK, animation, null, Animation.DEFAULT_RESET_ANIMATION,
      new Graphic(TRIP_SPOTANIM).withDelay(TRIP_CLIENT_DELAY), null, null,
      { sound: new Sound(TRIP_SOUND, 1, TRIP_CLIENT_DELAY, 0) });
    return tripTeleport;
  }

  /** The free trip takes Zanik along and moves the quest on as they arrive. */
  function oldakTrip(player, free) {
    const { Animation, Graphic, TeleportHandler } = api.core;
    if (free) {
      const zanik = tracked(player).get("zanik-lab");
      zanik?.performAnimation?.(new Animation(ZANIK_TRIP_SEQUENCE));
      zanik?.performGraphic?.(new Graphic(TRIP_SPOTANIM));
    }
    TeleportHandler.teleport(player, new Location(OLDAK_TRIP_TILE.x, OLDAK_TRIP_TILE.y, 0), tripType(), false,
      free ? () => setStage(player, STAGE_CAVE) : undefined);
    player.getPacketSender().sendSound(TRIP_SOUND, 1, 0);
  }

  /** "Okay." on the paid trip: two law runes and a piece of molten glass, noted or not. */
  function payForTrip(player) {
    if (sphereMaterials(player).sets < 1) {
      if (holdsOldakMaterials(player)) player.sendMessage(PRESET_TEXT);
      return;
    }
    takeSphereMaterials(player, 1);
    oldakTrip(player, false);
  }

  // Oldak's spheres: Buy-sphere and Talk-to's "Can I buy a teleport sphere please?" lead to one
  // menu (Transcript:Oldak; rsprox 3191 for the lines the Wiki lacks, the chathead animations and
  // the item box).
  const CHATANGRY1 = 614;
  const CHATQUIZ1 = 554;
  const CHATHAP1 = 567;
  const CHATHAP2 = 568;
  const CHATCON1 = 575;
  const CHATNEU1 = 588;
  const CHATNEU2 = 589;
  /** Another Slice of H.A.M.'s stage once Oldak has teleported the player to Goblin Village. */
  const SLICE_VILLAGE_STAGE = 5;
  const SPHERES = [
    { option: "Dorgesh-Kaan.", itemId: DORGESH_KAAN_SPHERE_ITEM_ID, offered: () => true },
    { option: "Goblin Village.", itemId: GOBLIN_VILLAGE_SPHERE_ITEM_ID, offered: (player) => sliceStage(player) >= SLICE_VILLAGE_STAGE },
    { option: "The Plain of Mud.", itemId: PLAIN_OF_MUD_SPHERE_ITEM_ID, offered: (player) => quest.isComplete(player) },
  ];

  function sliceStage(player) {
    const request = { player, name: "Another Slice of H.A.M.", stage: undefined };
    api.emitCustomEvent("quest:get-stage", request);
    return Number(request.stage) || 0;
  }

  /** Plain law runes and molten glass, noted glass too (Wiki: Oldak), and how many spheres they make. */
  function sphereMaterials(player) {
    const laws = plainHeld(player, LAW_RUNE_ITEM_ID);
    const glass = plainHeld(player, MOLTEN_GLASS_ITEM_ID) + plainHeld(player, NOTED_MOLTEN_GLASS_ITEM_ID);
    return { laws, glass, sets: Math.min(Math.floor(laws / 2), glass) };
  }

  /** Two plain law runes and a plain molten glass for each, the unnoted glass first. */
  function takeSphereMaterials(player, count) {
    const unnoted = Math.min(count, plainHeld(player, MOLTEN_GLASS_ITEM_ID));
    takePlain(player, LAW_RUNE_ITEM_ID, count * 2);
    takePlain(player, MOLTEN_GLASS_ITEM_ID, unnoted);
    if (count > unnoted) takePlain(player, NOTED_MOLTEN_GLASS_ITEM_ID, count - unnoted);
  }

  /** Plays `lines` ([speaker, text, animation], the speaker "player" or Oldak), then `then`. */
  function oldakChat(player, npcId, lines, then) {
    const { ActionDialogue, DialogueChainBuilder, NpcDialogue, PlayerDialogue } = api.core;
    const chain = new DialogueChainBuilder();
    lines.forEach(([speaker, text, animation], index) => chain.add(speaker === "player"
      ? new PlayerDialogue(index, text, animation, goblinTitle(player, npcId))
      : new NpcDialogue(index, npcId, text, undefined, animation)));
    if (then) chain.add(new ActionDialogue(lines.length, { execute: () => then() }));
    player.getDialogueManager().startDialogues(chain);
  }

  function closeChat(player) {
    player.getDialogueManager().reset();
    player.getPacketSender().sendInterfaceRemoval();
  }

  /** Oldak's question, then the destinations the player has unlocked and "Nowhere.". */
  function offerSpheres(player, npcId, talked) {
    const question = talked
      ? [["player", "Can I buy a teleport sphere please?", CHATQUIZ1], ["oldak", "Of course. Where would you like one to?", CHATNEU1]]
      : [["oldak", "Where do you want a sphere to?", CHATQUIZ1]];
    oldakChat(player, npcId, question, () => {
      const pairs = SPHERES.filter((sphere) => sphere.offered(player))
        .flatMap((sphere) => [sphere.option, () => chooseSphere(player, npcId, sphere)]);
      pairs.push("Nowhere.", () => oldakChat(player, npcId, [["player", "Nowhere.", CHATNEU1], ["oldak", "Oh... Fair enough.", CHATCON1]]));
      player.getDialogueManager().reset();
      api.sendMultiChatboxPrompt(player, "Select an option", ...pairs);
    });
  }

  function chooseSphere(player, npcId, sphere) {
    const { laws, glass, sets } = sphereMaterials(player);
    const asked = [["player", sphere.option, CHATNEU1], ["oldak", "You'll need to get me two law runes and a piece of molten glass.", CHATNEU2]];
    if (sets < 1) {
      if (holdsOldakMaterials(player)) {
        // Preset copies would do: the preset line, as Oldak does not send a player holding them for more (#5438).
        oldakChat(player, npcId, asked, () => {
          closeChat(player);
          player.sendMessage(PRESET_TEXT);
        });
        return;
      }
      oldakChat(player, npcId, [...asked, ["player", "I'll have to go and get some then.", CHATNEU1]]);
      return;
    }
    if (sets === 1) {
      oldakChat(player, npcId, [...asked, ["player", "I have the right materials here!", CHATHAP1],
        ["oldak", "Excellent! Now, just a minute...", CHATHAP1]], () => makeSpheres(player, npcId, sphere, 1));
      return;
    }
    const counts = `I have ${laws} law runes and ${glass} pieces of molten glass here!`;
    // rsprox 3191: chathap2 where the line wraps to two lines, chathap1 where it fits on one (tick 2510).
    const countsAnimation = api.core.ChatTextLayout.wrap(counts).length > 1 ? CHATHAP2 : CHATHAP1;
    oldakChat(player, npcId, [...asked,
      ["player", counts, countsAnimation],
      ["oldak", `Excellent! I can make you ${sets} moving-over-distance spheres with them! How many do you want?`, CHATHAP2]], () => {
      // Oldak's line closes as the prompt opens (rsprox 3191); closing aborts a prompt, so it goes first.
      closeChat(player);
      player.setEnteredAmountAction({
        acceptsZero: true,
        execute: (amount) => {
          const wanted = Math.floor(Number(amount)) || 0;
          if (wanted < 1) {
            oldakChat(player, npcId, [["oldak", "Alright, now where was I...", CHATHAP1]]);
            return;
          }
          oldakChat(player, npcId, [["oldak", "Excellent! Now, just a minute...", CHATHAP1]],
            () => makeSpheres(player, npcId, sphere, wanted));
        },
      });
      player.getPacketSender().sendEnterAmountPrompt(`How many do you want? (0 - ${sets})`);
    });
  }

  /** The materials go as the item box opens (rsprox 3191), so Oldak uses what the player holds then. */
  function makeSpheres(player, npcId, sphere, wanted) {
    const inventory = player.getInventory();
    const count = Math.min(wanted, sphereMaterials(player).sets);
    if (count < 1) {
      closeChat(player);
      return;
    }
    const unnoted = Math.min(count, plainHeld(player, MOLTEN_GLASS_ITEM_ID));
    // A stack of the sphere held takes them up to its limit. With none, unnoted glass frees its slots, and so does
    // a stack of materials used up; otherwise the spheres need a free slot.
    const fits = inventory.getAddableAmount(new api.core.Item(sphere.itemId, count)) >= count
      || (inventory.getAmount(sphere.itemId) === 0 && (unnoted > 0 || plainHeld(player, LAW_RUNE_ITEM_ID) === count * 2
        || plainHeld(player, NOTED_MOLTEN_GLASS_ITEM_ID) === count - unnoted));
    if (!fits) {
      closeChat(player);
      player.sendMessage("You don't have enough inventory space.");
      return;
    }
    takeSphereMaterials(player, count);
    inventory.adds(sphere.itemId, count);
    const { DialogueChainBuilder, ItemStatementDialogue, NpcDialogue, PlayerDialogue } = api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder()
      .add(new ItemStatementDialogue(0, sphere.itemId, count === 1
        ? "Oldak makes you a moving-over-distance sphere."
        : `Oldak makes you ${count} moving-over-distance spheres.`))
      .add(new PlayerDialogue(1, "Thank you!", CHATHAP1, goblinTitle(player, npcId)))
      .add(new NpcDialogue(2, npcId, "You're quite welcome! Now, where was I...", undefined, CHATHAP1)));
  }

  const randomOf = (list) => list[Math.floor(Math.random() * list.length)];
  const drawGoblinName = () => randomOf(GOBLIN_NAME_PREFIXES) + randomOf(GOBLIN_NAME_BODY_PARTS);

  function guessGoblinName(player) {
    const guess = drawGoblinName();
    guardGuess.set(player, guess);
    return guess;
  }

  /** The name the player took at the guards. Ours: one who never took one (a save from before) is given one, kept. */
  function goblinName(player) {
    const name = player.getAttribute(GOBLIN_NAME_ATTRIBUTE);
    if (typeof name === "string" && name) return name;
    const given = drawGoblinName();
    player.setAttribute(GOBLIN_NAME_ATTRIBUTE, given);
    return given;
  }

  /**
   * The player's chathead title in goblin form: rsprox 1694 titles his lines with the taken name from the
   * naming (217:4 "Wormnose", ticks 980-1920), never before it (974) and never to Zanik (1037). Ours: Zanik throughout.
   */
  function goblinTitle(player, npcId) {
    if (!hasBit(player, BIT_GOBLIN_FORM) || !underground(player) || ZANIK_NPC_IDS.has(npcId)) return undefined;
    const name = player.getAttribute(GOBLIN_NAME_ATTRIBUTE);
    return typeof name === "string" && name ? name : undefined;
  }

  /** The Wiki's "[goblin name]" (a new guess in "Is it [goblin name]?"), and an enclave guard's "[tribe name]". */
  function fillBlanks({ player, npcId, playing }, text) {
    let out = text;
    if (out.includes(GOBLIN_NAME_PLACEHOLDER)) {
      out = out.replaceAll(GOBLIN_NAME_PLACEHOLDER, text === GUESS_LINE ? guessGoblinName(player) : goblinName(player));
    }
    if (out.includes(TRIBE_NAME_PLACEHOLDER) && playing?.page === PAGE) {
      const tribe = GUARD_TRIBE_BY_ID.get(npcId) ?? enclaveTribe.get(player)?.tribe;
      if (tribe !== undefined) out = out.replaceAll(TRIBE_NAME_PLACEHOLDER, TRIBE_NAMES[tribe]);
    }
    return out;
  }

  /** Menu labels: "Yes, me [goblin name]." names the guards' last guess, any other the name the player took. */
  function fillGoblinNameOptions(notice) {
    const options = Array.isArray(notice?.options) ? notice.options : [];
    if (!options.some((option) => String(option?.text ?? "").includes(GOBLIN_NAME_PLACEHOLDER))) return;
    const { player } = notice;
    notice.options = options.map((option) => {
      const text = String(option?.text ?? "");
      if (!text.includes(GOBLIN_NAME_PLACEHOLDER)) return option;
      const name = NAME_TAKEN.test(text) ? guardGuess.get(player) ?? guessGoblinName(player) : goblinName(player);
      return { ...option, text: text.replaceAll(GOBLIN_NAME_PLACEHOLDER, name) };
    });
  }

  let guessMenu;

  /** The guards' menu after a guess, as the Wiki writes it: "Yes, me [goblin name].", "No. You guess again." and no. */
  function guardGuessMenu() {
    if (guessMenu !== undefined) return guessMenu;
    const find = (steps) => {
      for (const step of steps ?? []) {
        if (step?.type === "choice" && step.options?.some((option) => option.text === GUESS_AGAIN_OPTION)) return step;
        const found = find(step?.steps) ?? (step?.options ?? []).map((option) => find(option.steps)).find(Boolean);
        if (found) return found;
      }
      return null;
    };
    guessMenu = find(loadTranscripts(api)?.[PAGE]?.variants?.["the-temple-of-tribes-talking-to-goblin-guards"]);
    return guessMenu;
  }

  function handleDialogueChoice(event) {
    const { player, npcId, option } = event;
    if (!option) return;
    const text = String(option);
    if (npcId === ZANIK_CAVE_NPC_ID && text === "Follow me." && quest.getStage(player) < STAGE_REFUSED) {
      showZanikFollowing(player, zanikFollows(player));
    }
    if (GRUBFOOT_NPC_IDS.has(npcId) && text === "Follow me.") {
      setBit(player, BIT_FOLLOWING);
      syncQuestNpcs(player);
      return;
    }
    if (GRUBFOOT_NPC_IDS.has(npcId) && text === "I need to do something else.") {
      clearBit(player, BIT_FOLLOWING);
      // "Okay. I go back to wait in Dorgesh-mines.": at stage 2 he leaves the lab.
      syncQuestNpcs(player);
      return;
    }
    if (ENTRANCE_GUARD_NPC_IDS.has(npcId) && text === GUESS_AGAIN_OPTION) {
      // Wiki (Goblin name): they guess again and ask the same. The Wiki's "previous" options after the new guess are
      // this menu, which the runtime would take for the menu before it.
      const menu = guardGuessMenu();
      const again = menu?.options.find((entry) => entry.text === GUESS_AGAIN_OPTION);
      if (again) event.steps = [...again.steps.filter((step) => step.type !== "jump"), menu];
      return;
    }
    if (ENTRANCE_GUARD_NPC_IDS.has(npcId) && /^Yes, me/.test(text)) {
      const said = NAME_TAKEN.exec(text)?.[1];
      player.setAttribute(GOBLIN_NAME_ATTRIBUTE, said && !said.includes("[") ? said : guardGuess.get(player) ?? drawGoblinName());
      guardGuess.delete(player);
      setBit(player, BIT_GOBLIN_NAME);
      setStage(player, STAGE_TEMPLE);
      // "You go into temple now, <name>." follows; its continue starts the descent (handleDialogueLine).
      return;
    }
    if (OLDAK_LAB_NPC_IDS.has(npcId)) {
      if (text === "Can I buy a teleport sphere please?") {
        event.end = true;
        offerSpheres(player, npcId, true);
        return;
      }
      if (text === "I'll go and see this mage.") {
        setBit(player, BIT_ASKED_OLDAK);
        return;
      }
    }
    if (npcId === NpcIdentifiers.STRONGBONES_2 && /^Where is Yu'biusk/.test(text)) {
      setStage(player, STAGE_YUBIUSK_KNOWN);
    }
  }

  function finishCutscene(player) {
    Scenes.cancel(player);
    Scenes.closeFade(player);
    Scenes.controls(player, false);
    player.getPacketSender().sendCameraReset();
  }

  function startDreamCutscene(player) {
    Scenes.controls(player, true, true);
    Scenes.fade(player, true);
    Scenes.camera(player, [3864, 4369, 520], [3853, 4384, 320], { rate: 232, rate2: 232 });
    Scenes.later(player, 2, () => {
      Scenes.fade(player, false);
      Scenes.camera(player, [3868, 4384, 560], [3880, 4384, 320], { rate: 2, rate2: 0 });
    });
    Scenes.later(player, 4, () => {
      Scenes.camera(player, [3868, 4391, 540], [3868, 4395, 340], { rate: 1, rate2: 0 });
    });
    Scenes.later(player, 25, () => finishCutscene(player));
  }

  function startYubiuskCutscene(player) {
    Scenes.controls(player, true, true);
    Scenes.fade(player, true);
    Scenes.camera(player, [3568, 4366, 450], [3576, 4374, 250], { rate: 232, rate2: 232 });
    Scenes.later(player, 3, () => Scenes.fade(player, false));
    Scenes.later(player, 10, () => {
      setFairyRingAnimating(player, 0);
      finishCutscene(player);
    });
  }

  function startBoxCutscene(player) {
    Scenes.cancel(player);
    Scenes.controls(player, true, true);
    Scenes.camera(player, [3546, 4389, 580], [3537, 4389, 380], { rate: 232, rate2: 232 });
    Scenes.later(player, 3, () => {
      Scenes.camera(player, [3534, 4396, 650], [3537, 4390, 350]);
    });
    Scenes.later(player, 8, () => finishCutscene(player));
  }

  function handleDialogueAction(event) {
    const { player, stepId } = event;
    if (!stepId || !ACTION_STEP_IDS.has(stepId)) return;
    if (stepId === ENCLAVE_THROWN_OUT_MESSAGE_ID) {
      event.handled = true;
      player.sendMessage(fillBlanks(event, String(event.text ?? "")));
      return;
    }
    if (stepId === GRUBFOOT_LEAVES_ACTION_ID) {
      // rsprox 1694 tick 552: stage 8 and Grubfoot gone on the resume after his last line, and Oldak's question opens
      // straight away (the Wiki's "continue" into "after Grubfoot leaves").
      event.handled = true;
      if (quest.getStage(player) < STAGE_GRUBFOOT_LEFT) setStage(player, STAGE_GRUBFOOT_LEFT);
      event.steps = loadTranscripts(api)?.[PAGE]?.variants?.["grubfoot-s-dream-talking-to-zanik-oldak-after-grubfoot-leaves"];
      return;
    }
    if (stepId === TELEPORT_TO_CAVE_ACTION_ID) {
      if (!talkMaySetOff(event)) return;
      event.handled = true;
      oldakTrip(player, true);
      return;
    }
    if (stepId === PAID_TELEPORT_ACTION_ID) {
      if (!talkMaySetOff(event)) return;
      event.handled = true;
      payForTrip(player);
      return;
    }
    if (stepId === ZANIK_ENTERS_TEMPLE_ACTION_ID) {
      event.handled = true;
      setBit(player, BIT_GUARDS_REFUSED);
      if (quest.getStage(player) < STAGE_REFUSED) setStage(player, STAGE_REFUSED);
      syncQuestNpcs(player);
      return;
    }
    if (ZANIK_ESCAPES_ACTION_IDS.has(stepId)) {
      event.handled = true;
      setBit(player, BIT_ZANIK_FREED);
      zanikGone(player);
      return;
    }
    if (stepId === BIGHEAD_TEST_DONE_ACTION_ID) {
      event.handled = true;
      setBit(player, BIT_TEST_DONE);
      setStage(player, STAGE_TEST);
      return;
    }
    if (stepId === CUTSCENE_START_ACTION_ID || stepId === DREAM_CUTSCENE_START_ACTION_ID) {
      event.handled = true;
      startDreamCutscene(player);
      return;
    }
    if (stepId === DREAM_CUTSCENE_END_ACTION_ID) {
      event.handled = true;
      finishCutscene(player);
      // rsprox 1694 ticks 509-516: stage 6 on the resume after the last dream line, then the player's "So... What's
      // Yu'biusk?" opens by itself 7 ticks later.
      setStage(player, STAGE_DREAM_OVER);
      const { npcId } = event;
      Scenes.later(player, DREAM_QUESTION_DELAY, () => {
        if (quest.getStage(player) !== STAGE_DREAM_OVER || Scenes.chatOpen(player)) return;
        startTranscript(api, player, npcId, PAGE, "grubfoot-s-dream-talking-to-zanik-oldak-after-the-cutscene");
      });
      return;
    }
    if (stepId === ARRIVE_YUBIUSK_ACTION_ID) {
      event.handled = true;
      setStage(player, STAGE_YUBIUSK);
      teleport(player, YUBIUSK_TELEPORT_TILE);
      setFairyRingAnimating(player, 2);
      startYubiuskCutscene(player);
      return;
    }
    if (stepId === BOX_SUCKED_ACTION_ID) {
      event.handled = true;
      setBit(player, BIT_BOX_OPENED);
      setStage(player, STAGE_BOX);
      startBoxCutscene(player);
      removeTracked(player, "zanik-yubiusk");
      return;
    }
    if (stepId === BOX_PLAYER_PORTAL_ACTION_ID) {
      event.handled = true;
      teleport(player, LAB_RETURN_TILE);
      return;
    }
    if (stepId === QUEST_COMPLETE_ACTION_ID) {
      event.handled = true;
      finishCutscene(player);
      if (!quest.isComplete(player)) quest.complete(player);
      return;
    }
    if (stepId === AGGIE_WHITE_MAIL_ACTION_ID) {
      event.handled = true;
      const mail = [...DYED_MAIL_ITEM_IDS].find((itemId) => held(player, itemId));
      if (mail === undefined || !held(player, WHITEFISH_ITEM_ID) || !held(player, COINS_ITEM_ID, 5)) {
        return;
      }
      player.getInventory().deleteNumber(mail, 1);
      player.getInventory().deleteNumber(WHITEFISH_ITEM_ID, 1);
      player.getInventory().deleteNumber(COINS_ITEM_ID, 5);
      player.getInventory().adds(WHITE_GOBLIN_MAIL_ITEM_ID, 1);
      // rsprox 1694 tick 1572.
      showBox(player, new api.core.ItemStatementDialogue(0, WHITE_GOBLIN_MAIL_ITEM_ID,
        "You hand the goblin mail, whitefish, and payment to Aggie. She uses the whitefish to " +
          "remove the dye from the goblin mail and then hands it back to you."));
    }
  }

  function handleDialogueLine(event) {
    const { player, npcId, text } = event;
    if (!text) return;
    const value = String(text);
    // The player's own lines carry the goblin title in goblin form (1694 ticks 980-1920); `playerName` is the field NpcDialogues passes to PlayerDialogue.
    const step = event.step;
    const isPlayerLine = typeof step?.player === "string"
      || (step?.type === "line" && typeof step.text === "string" && /^\[(?:player name|playername|player)\]$|^<player name>$/i.test(step.speaker ?? ""));
    if (isPlayerLine) {
      const title = goblinTitle(player, npcId);
      if (title) event.playerName = title;
    }
    if (value.includes("[")) {
      const filled = fillBlanks(event, value);
      if (filled !== value) event.text = filled;
    }
    if (value === "What was this new dream?") {
      // rsprox 1694 tick 439: stage 4 on the resume after the player's question (only the stage-2 talk asks it).
      event.after = () => setStage(player, STAGE_CUTSCENE);
      return;
    }
    if (AGGIE_NPC_IDS.has(npcId) && value.includes("bring me a Hemenster Whitefish and five coins")) {
      setBit(player, BIT_KNOWS_WHITEFISH);
      syncQuestVarbits(player);
      return;
    }
    if (
      npcId === OLDAK_RING_NPC_ID &&
      quest.getStage(player) === STAGE_MACHINE &&
      value.includes("The inner circle has a radius of one zurg")
    ) {
      setBit(player, BIT_MACHINE_EXPLAINED);
      syncQuestVarbits(player);
      return;
    }
    if (npcId === MAKEOVER_MAGE_NPC_ID || npcId === NpcIdentifiers.MAKEOVER_MAGE) {
      if (value.includes("add some pharmakos berries")) {
        if (quest.getStage(player) < STAGE_MAGE) setStage(player, STAGE_MAGE);
        if (quest.getStage(player) === STAGE_MAGE) setStage(player, STAGE_POTION);
        return;
      }
      if (quest.getStage(player) === STAGE_REFUSED) setStage(player, STAGE_MAGE);
      return;
    }
    if (ENTRANCE_GUARD_NPC_IDS.has(npcId) && value.startsWith("You go into temple now")) {
      // rsprox 1694 tick 983: the descent follows the continue on this line.
      event.after = () => {
        if (quest.getStage(player) >= STAGE_TEMPLE && besideTempleStairs(player)) descendToTemple(player);
      };
      return;
    }
    if (ENTRANCE_GUARD_NPC_IDS.has(npcId) && value.includes("Only goblins allowed")) {
      if (quest.getStage(player) === STAGE_CAVE) setStage(player, STAGE_REFUSED);
      return;
    }
    if (npcId === HIGH_PRIEST_BIGHEAD_NPC_ID && value.includes("Crypt door locked by six keys")) {
      if (quest.getStage(player) === STAGE_CRYPT_KNOWN) setStage(player, STAGE_KEYS);
      return;
    }
    if (CRYPT_GHOST_VARIANT_BY_ID.has(npcId)) {
      if (value.startsWith("Snailfeet. That his name.") && quest.getStage(player) < STAGE_SNAILFEET) {
        setStage(player, STAGE_SNAILFEET);
      } else if (value === "Mosschin." && quest.getStage(player) < STAGE_MOSSCHIN) {
        setStage(player, STAGE_MOSSCHIN);
      } else if (value.startsWith("Redeyes.") && quest.getStage(player) < STAGE_REDEYES) {
        setStage(player, STAGE_REDEYES);
      } else if (value.startsWith("Strongbones. He was") && quest.getStage(player) < STAGE_STRONGBONES) {
        setStage(player, STAGE_STRONGBONES);
      } else if (value.includes("another plane of existence") && quest.getStage(player) < STAGE_YUBIUSK_KNOWN) {
        setStage(player, STAGE_YUBIUSK_KNOWN);
      }
      return;
    }
    if (
      (OLDAK_LAB_NPC_IDS.has(npcId) || npcId === ZANIK_LAB_NPC_ID) &&
      value.includes("meet us by the fungus ring") &&
      quest.getStage(player) === STAGE_YUBIUSK_KNOWN
    ) {
      setStage(player, STAGE_MACHINE);
    }
  }

  // ==========================================================================
  // NPC interactions: Pass, Pickpocket, Buy-sphere
  // ==========================================================================

  function passEnclaveGuard(player, npcId) {
    // Post-quest entry is still canonical; it grants no stage, key or item progress.
    if (quest.getStage(player) < STAGE_TEMPLE) return;
    const tribe = GUARD_TRIBE_BY_ID.get(npcId);
    if (tribe === undefined) return;
    const pass = TRIBE_GUARD_PASS[tribe];
    const location = player.getLocation();
    if (location.getZ() !== 0) return;
    const at = (tile) =>
      location.getX() === tile.x && location.getY() === tile.y;
    const guard = TRIBE_GUARD_TILES[tribe];
    const adjacent =
      Math.max(Math.abs(location.getX() - guard.x), Math.abs(location.getY() - guard.y)) <= 1;
    const fromDistance = Math.abs(location.getX() - pass.from.x) + Math.abs(location.getY() - pass.from.y);
    const toDistance = Math.abs(location.getX() - pass.to.x) + Math.abs(location.getY() - pass.to.y);
    const leaving = !at(pass.from) && toDistance < fromDistance;
    const correct = wornBodyId(player) === TRIBE_MAIL_IDS[tribe];
    enclaveTribe.set(player, { tribe, leaving });
    startTranscript(api, player, npcId, PAGE, "the-temple-of-tribes-talking-to-enclave-guards");
    if (correct) {
      // Npc interaction may have auto-pathed to a cardinal guard tile, not the exact
      // captured mouth tile, so cross from any valid adjacent approach.
      if (adjacent) walkGuardPass(player, leaving ? pass.from : pass.to);
    } else if (leaving) {
      // Captured throw-out (1694): player is moved back to the hall-side mouth.
      player.moveTo(new Location(pass.from.x, pass.from.y, 0));
    }
  }

  /** The tribe whose enclave the player is in without that tribe's mail, or -1. */
  function trespassedTribe(player) {
    const tribe = TRIBE_ENCLAVE_ZONES.findIndex((zone) => tileInZone(player.getLocation(), zone));
    return tribe !== -1 && wornBodyId(player) !== TRIBE_MAIL_IDS[tribe] ? tribe : -1;
  }

  /** rsprox 1694: the mail is off at tick 1748 and the throw-out starts at 1749. */
  function checkEnclaveMail({ player }) {
    if (trespassedTribe(player) === -1 || beingThrownOut.has(player)) return;
    beingThrownOut.add(player);
    Scenes.later(player, 1, () => throwOutOfEnclave(player));
  }

  /**
   * rsprox 1694 ticks 1749-1752: the line with no continue over a fade out, the hall side of the guard two ticks
   * later, and a tick after that the fade in and the line again, now with its continue.
   * Ours: the player can't walk meanwhile, and one who has died or left the enclave by then is not moved.
   */
  function throwOutOfEnclave(player) {
    const { DialogueChainBuilder, StatementDialogue } = api.core;
    const tribe = trespassedTribe(player);
    if (tribe === -1 || player.isDyingReturn()) {
      beingThrownOut.delete(player);
      return;
    }
    const text = `You are thrown out of the ${TRIBE_NAMES[tribe]} enclave.`;
    player.getDialogueManager().reset();
    player.getMovementQueue().reset().setBlockMovement(true);
    StatementDialogue.send(player, text, false);
    Scenes.fade(player, true);
    /** Whether the player is alive and in `zone`; the throw-out ends here for one who is not. */
    const stillIn = (zone) => {
      if (tileInZone(player.getLocation(), zone) && !player.isDyingReturn()) return true;
      beingThrownOut.delete(player);
      player.getMovementQueue().setBlockMovement(false);
      Scenes.closeFade(player);
      player.getPacketSender().sendInterfaceRemoval();
      return false;
    };
    Scenes.later(player, 2, () => {
      if (!stillIn(TRIBE_ENCLAVE_ZONES[tribe])) return;
      teleport(player, TRIBE_GUARD_PASS[tribe].from);
      Scenes.later(player, 1, () => {
        if (!stillIn(TEMPLE_ZONE)) return;
        beingThrownOut.delete(player);
        player.getMovementQueue().setBlockMovement(false);
        Scenes.fade(player, false);
        player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)));
      });
    });
  }

  const TEMPLE_THROW_OUT_TEXT = "You are caught and thrown out of the Goblin Temple.";
  const GOBLIN_MAIL_IDS = new Set(Object.entries(ItemIdentifiers)
    .filter(([name]) => /^(?:[A-Z]+_)?GOBLIN_MAIL$/.test(name)).map(([, id]) => id));
  /** Players between being caught in the temple and landing at the foot of its stairs. */
  const caughtInTemple = new WeakSet();

  const goblinInTemple = (player) => hasBit(player, BIT_GOBLIN_FORM) && tileInZone(player.getLocation(), TEMPLE_ZONE);

  /**
   * rsprox 1702 tick 4552: an amulet put on ends the form there and then; the throw-out follows at 4555.
   * Ours: in the crypt the form only ends (Wiki: "equipping weapons and armour; you will change from goblin to human").
   */
  function catchWearingInTemple({ player, equipped, itemId }) {
    if (!equipped || GOBLIN_MAIL_IDS.has(itemId) || !goblinInTemple(player)) return;
    revertGoblinForm(player);
    if (tileInZone(player.getLocation(), CRYPT_ZONE)) return;
    catchInTemple(player);
  }

  /** rsprox 1694 ticks 1279-1282: the house-portal teleport never happens; the throw-out ends the form at 1282. */
  function refuseTempleTeleport(event) {
    if (!goblinInTemple(event.player)) return;
    event.allow = false;
    catchInTemple(event.player);
  }

  function catchInTemple(player) {
    if (caughtInTemple.has(player)) return;
    caughtInTemple.add(player);
    Scenes.later(player, 3, () => throwOutOfTemple(player));
  }

  /** As the enclave's throw-out: the line over a fade out, the foot of the stairs two ticks later, then the line again. */
  function throwOutOfTemple(player) {
    const { DialogueChainBuilder, StatementDialogue } = api.core;
    const release = () => {
      caughtInTemple.delete(player);
      player.getMovementQueue().setBlockMovement(false);
    };
    if (!tileInZone(player.getLocation(), TEMPLE_ZONE) || player.isDyingReturn()) {
      release();
      return;
    }
    setGoblinForm(player, false);
    player.getDialogueManager().reset();
    player.getMovementQueue().reset().setBlockMovement(true);
    StatementDialogue.send(player, TEMPLE_THROW_OUT_TEXT, false);
    Scenes.fade(player, true);
    Scenes.later(player, 2, () => {
      if (!tileInZone(player.getLocation(), TEMPLE_ZONE) || player.isDyingReturn()) {
        release();
        Scenes.closeFade(player);
        player.getPacketSender().sendInterfaceRemoval();
        return;
      }
      teleport(player, TEMPLE_STAIRS_TILE);
      Scenes.later(player, 1, () => {
        release();
        Scenes.fade(player, false);
        player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, TEMPLE_THROW_OUT_TEXT)));
      });
    });
  }

  function pickpocketPriest(player, npcId) {
    const tribe = PRIEST_TRIBE_BY_ID.get(npcId);
    if (tribe === undefined || !questActive(player) || quest.getStage(player) < STAGE_KEYS) return;
    const keyId = TRIBE_KEY_IDS[tribe];
    const ownsKey = held(player, keyId) || bankedAmount(player, keyId) > 0;
    // The saved mask alone is not ownership: a key can be lost before the crypt. Re-stolen
    // keys are only credited once the physical key has been given.
    if (hasKey(player, tribe) && ownsKey) {
      player.sendMessage("You have already stolen this priest's key.");
      return;
    }
    if (ownsKey) {
      setKeysMask(player, keysMask(player) | (1 << tribe));
      return;
    }
    if (player.getInventory().getFreeSlots() < 1) {
      player.sendMessage("You don't have enough inventory space.");
      return;
    }
    if (isDoing(player, "pickpocket")) return;
    // rsprox 1694 ticks 1257-1258, 1694-1695, 1743-1744, 1776-1777, 1805-1806 and 1843-1844: all six priests.
    spam(player, "You attempt to pick the priest's pocket.");
    finishLater(player, "pickpocket", 1, 2, () => {
      if (held(player, keyId) || player.getInventory().getFreeSlots() < 1) return;
      spam(player, "You pick the priest's pocket.");
      player.performAnimation(new api.core.Animation(PICKPOCKET_ANIMATION));
      player.getPacketSender().sendSound(TAKE_SOUND, 1, 0);
      player.getInventory().adds(keyId, 1);
      setKeysMask(player, keysMask(player) | (1 << tribe));
    });
  }

  /**
   * Quest NPC ids the dialogue index does not map to the "Land of the Goblins" page
   * (11255/11259 Grubfoot, 11260/11261/11264 Zanik, 11314/11315 entrance guards):
   * NpcDialogues cannot select a variant for them, so their Talk-to plays the variant
   * this plugin picks, through startTranscript.
   */
  const OWN_TALK_NPC_IDS = new Set([
    GRUBFOOT_NPC_ID,
    GRUBFOOT_POST_NPC_ID,
    ZANIK_LAB_NPC_ID,
    ZANIK_CAVE_NPC_ID,
    ZANIK_PRISON_NPC_ID,
    ...ENTRANCE_GUARD_NPC_IDS,
  ]);

  // rsprox 1694 t1219-t1220: passing the test ends the same talk with this line, straight after
  // the victory line and with no new Talk-to click; neither dump variant carries it.
  const BIGHEAD_PASS_LINE = {
    type: "line", speaker: "High Priest Bighead",
    text: "You have passed test. Now I answer your questions.", speaker_ids: [11267],
  };
  const BIGHEAD_TEST_VARIANT = "the-temple-of-tribes-talking-to-high-priest-bighead-2";

  /** The test variant with the pass line after the completion action, deep in its correct-answer branch. */
  function withBigheadPassLine(steps) {
    const walk = (list) => {
      const out = [];
      for (let step of list ?? []) {
        if (Array.isArray(step.steps)) step = { ...step, steps: walk(step.steps) };
        if (Array.isArray(step.options)) step = { ...step, options: step.options.map((option) => ({ ...option, steps: walk(option.steps) })) };
        out.push(step);
        if (step.id === "jarIa4") out.push(BIGHEAD_PASS_LINE);
      }
      return out;
    };
    return walk(steps);
  }

  /** Wiki action/unavailable markers precede the real post-test Bighead questions. */
  function withoutWikiMarkers(steps) {
    let start = 0;
    while (start < steps.length && ["action", "unavailable"].includes(steps[start].type)) start++;
    return steps.slice(start);
  }

  function handleNpcInteraction(event) {
    const { player, npcId, clickType, definition } = event;
    const option = definition?.getActions?.()?.[clickType - 1];
    if (!option) return;
    if (option === "Talk-to" && OWN_TALK_NPC_IDS.has(npcId)) {
      const variant = selectVariant({ npcId, player });
      if (!variant) return;
      event.handled = true;
      startTranscript(api, player, npcId, PAGE, variant);
      return;
    }
    if (option === "Talk-to" && npcId === HIGH_PRIEST_BIGHEAD_NPC_ID &&
        questActive(player) && quest.getStage(player) >= STAGE_TEST) {
      const variant = selectVariant({ npcId, player });
      if (!variant) return;
      event.handled = true;
      startTranscript(api, player, npcId, PAGE, variant, withoutWikiMarkers);
      return;
    }
    if (option === "Talk-to" && npcId === HIGH_PRIEST_BIGHEAD_NPC_ID &&
        questActive(player) && quest.getStage(player) === STAGE_BIGHEAD &&
        !hasBit(player, BIT_ASK_ABOUT_ZANIK)) {
      const variant = selectVariant({ npcId, player });
      if (variant !== BIGHEAD_TEST_VARIANT) return;
      event.handled = true;
      startTranscript(api, player, npcId, PAGE, variant, withBigheadPassLine);
      return;
    }
    if (option === "Buy-sphere" && npcId === OLDAK_LAB_NPC_ID) {
      event.handled = true;
      offerSpheres(player, npcId, false);
      return;
    }
    if (option === "Pass" && GUARD_TRIBE_BY_ID.has(npcId)) {
      event.handled = true;
      passEnclaveGuard(player, npcId);
      return;
    }
    if (option === "Pickpocket" && PRIEST_TRIBE_BY_ID.has(npcId)) {
      event.handled = true;
      pickpocketPriest(player, npcId);
    }
  }

  // ==========================================================================
  // Crypt fights
  // ==========================================================================

  /**
   * A grave: step back from it and say a high priest's name. The menu holds the names learned so far; the first grave,
   * with one name known, asks nothing (rsprox 1694 ticks 1913-1922 and 1967-1978).
   */
  function callHighPriest(player, objectId, grave) {
    if (!questActive(player) || !hasBit(player, BIT_CRYPT_UNLOCKED)) {
      player.sendMessage("The crypt gate is sealed.");
      return;
    }
    const index = CRYPT_GRAVE_OBJECT_IDS.indexOf(objectId);
    const answered = Math.max(0, (quest.getStage(player) - STAGE_SNOTHEAD) / 2);
    if (index < answered || cryptBusy(player, index)) return;
    // Played by HopespearsWill.Quest.js, whose miniquest calls the same priests.
    api.emitCustomEvent("high-priest:call", { player, index, grave, known: answered + 1, raise: raiseHighPriest });
  }

  /** This grave's priest is up already, as a fighter or as a ghost still to be asked. */
  const cryptBusy = (player, index) => [`crypt-attacker-${index}`, `crypt-ghost-${index}`]
    .some((key) => tracked(player).get(key)?.isRegistered());

  function raiseHighPriest(player, index, tile) {
    if (cryptBusy(player, index)) return;
    player.sendMessage("An undead goblin high priest rises from the grave...");
    // The last ghost goes as the next priest rises (rsprox 1694 ticks 1978 and 2081).
    for (let ghost = 0; ghost < index; ghost++) removeTracked(player, `crypt-ghost-${ghost}`);
    const npc = spawnTracked(player, `crypt-attacker-${index}`, CRYPT_ATTACKER_NPC_IDS[index], tile);
    // The fight itself, Strongbones' skoblins too: hopespearswill/Combat.HopespearsWill.js.
    if (npc) api.emitCustomEvent("high-priest:rise", { player, npc });
    // rsprox 1694 ticks 1922-1923: the goblin form ends a tick after the priest rises.
    Scenes.later(player, 1, () => revertGoblinForm(player));
  }

  /**
   * The quest's high priests give up instead of dying: a tick after the last hit the ghost stands there, and it speaks
   * two ticks later (rsprox 1694 ticks 1952-1955 and 2205-2208). Hopespear's Will priests die and drop bones.
   */
  function handleNpcBeforeDeath(event) {
    const { npc } = event;
    const index = CRYPT_ATTACKER_NPC_IDS.indexOf(npc?.getId?.());
    const player = index === -1 ? null : npc.getOwner?.();
    const key = `crypt-attacker-${index}`;
    if (!player || tracked(player).get(key) !== npc) return;
    event.preventDeath = true;
    if (givingUp.has(npc)) return;
    givingUp.add(npc);
    npc.setUntargetable(true);
    npc.getCombat().reset();
    npc.getMovementQueue().reset().setBlockMovement(true);
    player.getCombat().reset();
    Scenes.later(player, 1, () => {
      if (tracked(player).get(key) !== npc) return;
      const at = npc.getLocation();
      removeTracked(player, key);
      const ghost = spawnTracked(player, `crypt-ghost-${index}`, CRYPT_GHOST_NPC_IDS[index], { x: at.getX(), y: at.getY() });
      if (!ghost) return;
      ghost.performAnimation(new api.core.Animation(GIVING_UP_ANIMATION));
      player.getPacketSender().sendSound(GIVING_UP_SOUND, 1, 0);
      Scenes.later(player, 2, () => {
        if (!ghost.isRegistered() || Scenes.chatOpen(player) || player.isDyingReturn()) return;
        if (!player.getLocation().isWithinDistance(ghost.getLocation(), GHOST_SPEAKS_DISTANCE)) return;
        startTranscript(api, player, CRYPT_GHOST_NPC_IDS[index], PAGE, CRYPT_GHOST_VARIANTS[index]);
      });
    });
  }

  // ==========================================================================
  // Object interactions
  // ==========================================================================

  function pickPharmakosBerries(player) {
    if (quest.getStage(player) < STAGE_MAGE) {
      player.sendMessage(PHARMAKOS_MESSAGE);
      return;
    }
    if (player.getInventory().isFull()) {
      player.sendMessage("You don't have enough inventory space.");
      return;
    }
    // One pick every two ticks however fast the clicks (rsprox 469 ticks 448-453).
    const cycle = api.core.World.processCycle;
    if (cycle < (nextBerryPick.get(player) ?? 0)) return;
    nextBerryPick.set(player, cycle + BERRY_PICK_TICKS);
    // rsprox 469 ticks 442-443, 1694 ticks 732-733, 1702 ticks 4643-4644.
    player.performAnimation(new api.core.Animation(BERRY_PICK_ANIMATION));
    finishLater(player, "berries", 1, 2, () => {
      if (player.getInventory().isFull()) return;
      player.getInventory().adds(PHARMAKOS_BERRIES_ITEM_ID, 1);
      spam(player, "You pick some pharmakos berries from the bush.");
      player.getPacketSender().sendSound(TAKE_SOUND, 1, TAKE_SOUND_DELAY);
    });
  }

  /** One dialogue box, continued to close. */
  function showBox(player, box) {
    player.getDialogueManager().startDialogues(new api.core.DialogueChainBuilder().add(box));
  }

  function searchSphereCrate(player) {
    if (quest.getStage(player) < STAGE_TEMPLE || quest.isComplete(player)) return;
    if (hasBit(player, BIT_FOUND_SPHERE)) {
      player.sendMessage("The crate is empty.");
      return;
    }
    if (player.getInventory().isFull()) {
      player.sendMessage("You don't have enough inventory space.");
      return;
    }
    setBit(player, BIT_FOUND_SPHERE);
    if (quest.getStage(player) < STAGE_SPHERE) setStage(player, STAGE_SPHERE);
    player.getInventory().adds(DORGESH_KAAN_SPHERE_ITEM_ID, 1);
    // rsprox 1694 tick 1029.
    player.performAnimation(new api.core.Animation(CRATE_SEARCH_ANIMATION));
    player.getPacketSender().sendSound(CRATE_SEARCH_SOUND, 1, 0);
    showBox(player, new api.core.ItemStatementDialogue(0, DORGESH_KAAN_SPHERE_ITEM_ID,
      "You find one of Oldak's moving-over-distance spheres in the crate."));
  }

  function searchArmourCrate(player) {
    if (!questActive(player) || quest.getStage(player) < STAGE_TEMPLE) return;
    if (player.getInventory().isFull()) {
      player.sendMessage("You don't have enough inventory space.");
      return;
    }
    if (held(player, GOBLIN_MAIL_ITEM_ID, TRIBE_COUNT)) {
      player.sendMessage("You have already taken enough goblin mail.");
      return;
    }
    player.getInventory().adds(GOBLIN_MAIL_ITEM_ID, 1);
  }

  function openCryptGate(player) {
    if (hasBit(player, BIT_CRYPT_UNLOCKED)) {
      teleport(player, player.getLocation().getY() <= 4380 ? { x: 3742, y: 4383 } : { x: 3742, y: 4380 });
      return;
    }
    if (!allKeysHeld(player)) {
      player.sendMessage("The gate is locked. It needs the keys of all six tribal priests.");
      return;
    }
    for (let tribe = 0; tribe < TRIBE_COUNT; tribe++) {
      player.getInventory().deleteNumber(TRIBE_KEY_IDS[tribe], 1);
    }
    setKeysMask(player, 0);
    setBit(player, BIT_CRYPT_UNLOCKED);
    setStage(player, STAGE_CRYPT);
    player.sendMessage("You unlock the crypt gate with the six keys.");
    teleport(player, { x: 3742, y: 4383 });
    setStage(player, STAGE_SNOTHEAD);
  }

  /**
   * The crypt door in the temple's north wall. rsprox 1694 ticks 1868-1910: the player faces it, steps to its middle
   * and turns north; the six keys take ten ticks, and "Yes." opens it. 1702 ticks 4753-4780, after the quest: it opens
   * with no question.
   */
  function useCryptDoor(player, door) {
    if (cryptDoorUse.has(player)) return;
    const unlocked = hasBit(player, BIT_CRYPT_UNLOCKED) || quest.getStage(player) >= STAGE_CRYPT;
    if (!unlocked && !canUnlockCrypt(player)) {
      player.sendMessage("The door is locked. It needs the keys of all six tribal priests.");
      return;
    }
    cryptDoorUse.set(player, {});
    const faceDoor = () => player.setPositionToFace(new Location(CRYPT_DOOR_TILE.x, CRYPT_DOOR_TILE.y + 1, 0));
    faceDoor();
    player.getMovementQueue().reset().addSteps(new Location(CRYPT_DOOR_TILE.x, CRYPT_DOOR_TILE.y, 0));
    Scenes.later(player, 2, faceDoor);
    atCryptDoorLater(player, 3, () => (unlocked ? enterCrypt(player, door) : unlockCrypt(player, door)));
  }

  const canUnlockCrypt = (player) =>
    questActive(player) && quest.getStage(player) >= STAGE_KEYS && TRIBE_KEY_IDS.every((keyId) => held(player, keyId));

  const atCryptDoor = (player) => {
    const here = player.getLocation();
    return here.getX() === CRYPT_DOOR_TILE.x && here.getY() === CRYPT_DOOR_TILE.y && here.getZ() === 0 && !player.isDyingReturn();
  };

  function leaveCryptDoor(player) {
    cryptDoorUse.delete(player);
    player.setForceMovement(null);
    player.getMovementQueue().setBlockMovement(false);
  }

  /** The door's next step, for a player still at it. Ours: one who has died or gone elsewhere is let go and not moved. */
  function atCryptDoorLater(player, ticks, step) {
    const use = cryptDoorUse.get(player);
    Scenes.later(player, ticks, () => {
      if (cryptDoorUse.get(player) !== use) return;
      if (atCryptDoor(player)) {
        step();
        return;
      }
      leaveCryptDoor(player);
      Scenes.closeFade(player);
    });
  }

  function unlockCrypt(player, door) {
    const { Animation, DialogueChainBuilder, OptionDialogue, StatementDialogue } = api.core;
    const text = "You unlock the door using the six keys.";
    const manager = player.getDialogueManager();
    manager.reset();
    player.getMovementQueue().reset().setBlockMovement(true);
    StatementDialogue.send(player, text, false);
    player.performAnimation(new Animation(UNLOCK_ANIMATION));
    for (const delay of UNLOCK_SOUND_DELAYS) player.getPacketSender().sendSound(UNLOCK_SOUND, 1, delay);
    atCryptDoorLater(player, 10, () => {
      leaveCryptDoor(player);
      if (!canUnlockCrypt(player)) {
        player.getPacketSender().sendInterfaceRemoval();
        return;
      }
      for (const keyId of TRIBE_KEY_IDS) player.getInventory().deleteNumber(keyId, 1);
      setKeysMask(player, 0);
      setBit(player, BIT_CRYPT_UNLOCKED);
      setStage(player, STAGE_CRYPT);
      const question = new OptionDialogue(1, {
        executeOption: (option) => {
          if (manager.getCurrent() !== question) return;
          manager.reset();
          player.getPacketSender().sendInterfaceRemoval();
          if (option === 1 && atCryptDoor(player) && !cryptDoorUse.has(player)) enterCrypt(player, door);
        },
      }, "Yes.", "No.").setTitle("Enter the Crypt?");
      manager.startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)).add(question));
    });
  }

  /** From the answer at 1694 tick 1888 (1702 tick 4758): under the door at 1902, dark at 1905, in the crypt at 1909. */
  function enterCrypt(player, door) {
    const { Animation, ForceMovement } = api.core;
    const sender = player.getPacketSender();
    cryptDoorUse.set(player, {});
    player.getMovementQueue().reset().setBlockMovement(true);
    sender.sendObjectAnimation(door, new Animation(CRYPT_DOOR_ANIMATION));
    for (const [sound, delay] of CRYPT_DOOR_SOUNDS) sender.sendSound(sound, 1, delay);
    atCryptDoorLater(player, 14, () => {
      // The crawl waits for the slide: a forced move sends its own animation with no delay.
      player.performAnimation(new Animation(SNEAK_ANIMATION, SNEAK_CYCLES[0]));
      // Not a ForceMovementTask: that one would bring back a player who teleports away under the door.
      player.setForceMovement(new ForceMovement(
        player.getLocation().clone(), new Location(0, 2), ...SNEAK_CYCLES, 0, SNEAK_ANIMATION));
    });
    atCryptDoorLater(player, 17, () => Scenes.fade(player, true));
    atCryptDoorLater(player, 21, () => {
      leaveCryptDoor(player);
      teleport(player, CRYPT_ARRIVAL_TILE);
      if (questActive(player) && quest.getStage(player) < STAGE_SNOTHEAD) setStage(player, STAGE_SNOTHEAD);
      Scenes.later(player, 1, () => {
        player.setPositionToFace(new Location(CRYPT_ARRIVAL_TILE.x, CRYPT_ARRIVAL_TILE.y + 1, 0));
        Scenes.fade(player, false);
      });
    });
  }

  function machineValues(player) {
    let values = machinePower.get(player);
    if (!values) {
      values = MACHINE_POWER_ATTRIBUTES.map((key) => Number(player.getAttribute(key)) || 0);
      machinePower.set(player, values);
    }
    return values;
  }

  function setMachineValue(player, index, value) {
    machinePower.get(player)[index] = value;
    player.setAttribute(MACHINE_POWER_ATTRIBUTES[index], value);
  }

  function sendMachineValues(player, values) {
    const sender = player.getPacketSender();
    sender.sendVarbit(VARBIT_MACHINE_1, values[0]);
    sender.sendVarbit(VARBIT_MACHINE_2, values[1]);
    sender.sendVarbit(VARBIT_MACHINE_3, values[2]);
  }

  function adjustMachine(player) {
    if (!questActive(player) || quest.getStage(player) !== STAGE_MACHINE) {
      player.sendMessage("The machine is not ready to be adjusted.");
      return;
    }
    const values = machineValues(player);
    sendMachineValues(player, values);
    player.getPacketSender().sendSubInterface(MACHINE_FLOATER_UID, MACHINE_INTERFACE, 1);
  }

  function handleMachineInterface(event) {
    const { player, buttonId } = event;
    if ((buttonId >> 16) !== MACHINE_INTERFACE) return;
    const child = buttonId & 0xffff;
    const values = machineValues(player);
    if (MACHINE_ADD.has(child)) {
      event.handled = true;
      const index = MACHINE_ADD.get(child);
      setMachineValue(player, index, Math.min(15, values[index] + 1));
      sendMachineValues(player, values);
      return;
    }
    if (MACHINE_SUBTRACT.has(child)) {
      event.handled = true;
      const index = MACHINE_SUBTRACT.get(child);
      setMachineValue(player, index, Math.max(0, values[index] - 1));
      sendMachineValues(player, values);
      return;
    }
    if (child === MACHINE_CONFIRM) {
      event.handled = true;
      if (ringActivation.has(player)) return;
      if (values.some((value, index) => value !== MACHINE_TARGET[index])) {
        player.sendMessage("The relay buzzes; the power is not distributed correctly.");
        return;
      }
      player.getPacketSender().closeSubInterface(MACHINE_FLOATER_UID);
      setFairyRingAnimating(player, 1);
      activateFairyRing(player);
    }
  }

  /**
   * rsprox 1694 ticks 2515-2519: on Confirm Oldak's box opens with no continue and his machine sound, he faces south;
   * a tick later he works the machine with the sound again, and four ticks after Confirm the screen fades, where
   * "Activating the machine" starts. Ours: the player is held meanwhile, and one who has died or left the ring or the
   * stage by then is let go and the box closed.
   */
  function activateFairyRing(player) {
    const { Animation, StatementDialogue } = api.core;
    const activation = {};
    ringActivation.set(player, activation);
    const oldak = tracked(player).get("oldak-ring");
    player.getDialogueManager().reset();
    player.getMovementQueue().reset().setBlockMovement(true);
    StatementDialogue.send(player, RING_ACTIVATION_TEXT, false);
    oldak?.setPositionToFace?.(new Location(RING_OLDAK_TILE.x, RING_OLDAK_TILE.y - 1, 0));
    player.getPacketSender().sendSound(FAIRY_RING_ADJUST_SOUND, 1, 0);
    Scenes.later(player, 1, () => {
      if (ringActivation.get(player) !== activation) return;
      oldak?.performAnimation?.(new Animation(OLDAK_ACTIVATES_ANIMATION));
      player.getPacketSender().sendSound(FAIRY_RING_ADJUST_SOUND, 1, FAIRY_RING_ADJUST_SOUND_DELAY);
    });
    Scenes.later(player, RING_ACTIVATION_TICKS, () => {
      if (ringActivation.get(player) !== activation) return;
      ringActivation.delete(player);
      player.getMovementQueue().setBlockMovement(false);
      if (player.isDyingReturn() || !questActive(player) || quest.getStage(player) !== STAGE_MACHINE || !inZone(player, RING_ZONE)) {
        if (fairyRingAnimating.get(player) === 1) setFairyRingAnimating(player, 0);
        if (!Scenes.chatOpen(player)) player.getPacketSender().sendInterfaceRemoval();
        return;
      }
      startTranscript(api, player, OLDAK_RING_NPC_ID, PAGE, "through-the-fungus-ring-activating-the-machine");
    });
  }

  function openStrangeBox(player) {
    if (!questActive(player) || quest.getStage(player) < STAGE_YUBIUSK || hasBit(player, BIT_BOX_OPENED)) {
      player.sendMessage("The strange box is sealed shut.");
      return;
    }
    startTranscript(api, player, ZANIK_YUBIUSK_NPC_ID, PAGE, "through-the-fungus-ring-a-strange-box");
  }

  function handleObjectInteraction(event) {
    const { player, objectId } = event;
    if (objectId === BLACK_MUSHROOMS_OBJECT_ID) {
      // 6311 is shared with The Golem and world content: only claim it inside LOTG's
      // Goblin Cave while this quest is active, leaving every other placement alone.
      if (!questActive(player) || !tileInZone(event.location, BLACK_MUSHROOM_ZONE)) return;
      event.handled = true;
      pickBlackMushroom(api, player);
      return;
    }
    if (!QUEST_OBJECT_IDS.has(objectId)) return;
    // After the quest the graves belong to Hopespear's Will (HopespearsWill.Quest.js).
    if (CRYPT_GRAVE_OBJECT_IDS.includes(objectId) && quest.isComplete(player)) return;
    event.handled = true;
    if (objectId === PHARMAKOS_BUSH_OBJECT_ID) {
      pickPharmakosBerries(player);
      return;
    }
    if (objectId === SPHERE_CRATE_OBJECT_ID) {
      searchSphereCrate(player);
      return;
    }
    if (objectId === ARMOUR_CRATE_OBJECT_ID) {
      searchArmourCrate(player);
      return;
    }
    if (objectId === TEMPLE_STAIRCASE_OBJECT_ID) {
      climbTempleStairs(player);
      return;
    }
    if (objectId === TEMPLE_DOOR_OBJECT_ID) {
      const y = player.getLocation().getY();
      teleport(player, y >= 4305 ? CAVE_TELEPORT_TILE : TEMPLE_INSIDE_TILE);
      return;
    }
    if (objectId === TEMPLE_HUGE_DOOR_OBJECT_ID) {
      useCryptDoor(player, event.object);
      return;
    }
    if (objectId === CRYPT_GATE_OBJECT_ID) {
      openCryptGate(player);
      return;
    }
    if (objectId === MACHINE_OBJECT_ID || objectId === MACHINE_SETUP_OBJECT_ID) {
      adjustMachine(player);
      return;
    }
    if (objectId === STRANGE_BOX_OBJECT_ID) {
      openStrangeBox(player);
      return;
    }
    if (CRYPT_GRAVE_OBJECT_IDS.includes(objectId)) {
      callHighPriest(player, objectId, event.location);
    }
  }

  // ==========================================================================
  // Items
  // ==========================================================================

  function handleItemOnItem(event) {
    const { player, usedItemId, usedWithItemId } = event;
    const first = usedItemId;
    const second = usedWithItemId;
    if (first === undefined || second === undefined) return;
    const berries = first === PHARMAKOS_BERRIES_ITEM_ID ? second : second === PHARMAKOS_BERRIES_ITEM_ID ? first : null;
    if (berries === TOADFLAX_POTION_UNF_ITEM_ID) {
      event.handled = true;
      const berriesFirst = first === PHARMAKOS_BERRIES_ITEM_ID;
      mixGoblinPotion(player, berriesFirst ? event.usedItemSlot : event.usedWithItemSlot,
        berriesFirst ? event.usedWithItemSlot : event.usedItemSlot);
      return;
    }
    const mushroomOnVial =
      (first === BLACK_MUSHROOM_ITEM_ID && second === VIAL_ITEM_ID) ||
      (first === VIAL_ITEM_ID && second === BLACK_MUSHROOM_ITEM_ID);
    if (mushroomOnVial) {
      event.handled = true;
      if (!held(player, PESTLE_AND_MORTAR_ITEM_ID)) {
        player.sendMessage("You need a pestle and mortar to grind the mushroom.");
        return;
      }
      const vialFirst = first === VIAL_ITEM_ID;
      grindDye(player, {
        vialSlot: vialFirst ? event.usedItemSlot : event.usedWithItemSlot,
        mushroomSlot: vialFirst ? event.usedWithItemSlot : event.usedItemSlot,
      });
      return;
    }
    const pestle = first === PESTLE_AND_MORTAR_ITEM_ID ? second : second === PESTLE_AND_MORTAR_ITEM_ID ? first : null;
    if (pestle === BLACK_MUSHROOM_ITEM_ID) {
      event.handled = true;
      const mushroomSlot = first === BLACK_MUSHROOM_ITEM_ID ? event.usedItemSlot : event.usedWithItemSlot;
      if (!held(player, VIAL_ITEM_ID)) {
        spillDye(player, mushroomSlot);
        return;
      }
      grindDye(player, { mushroomSlot });
      return;
    }
  }

  /** rsprox 1694 ticks 736-738, 1702 ticks 4646-4647: three doses in the unfinished potion's slot, and 55 Herblore XP. */
  function mixGoblinPotion(player, berrySlot, potionSlot) {
    if (isDoing(player, "mix")) return;
    // Wiki (Goblin potion): 47 Herblore, not boostable.
    if (player.getSkillManager().getMaxLevel(Skill.HERBLORE) < POTION_MIX_LEVEL) {
      player.sendMessage(`You need a Herblore level of ${POTION_MIX_LEVEL} to mix this potion.`);
      return;
    }
    player.performAnimation(new api.core.Animation(POTION_MIX_ANIMATION));
    player.getPacketSender().sendSound(POTION_MIX_SOUND, 1, 0);
    finishLater(player, "mix", 1, 2, () => {
      const inventory = player.getInventory();
      const items = inventory.getItems();
      if (items[berrySlot]?.getId() !== PHARMAKOS_BERRIES_ITEM_ID || items[potionSlot]?.getId() !== TOADFLAX_POTION_UNF_ITEM_ID) return;
      inventory.deleteAtSlot(berrySlot, 1, false);
      inventory.setItem(potionSlot, new api.core.Item(ItemIdentifiers.GOBLIN_POTION_3_, 1));
      inventory.refreshItems();
      spam(player, "You mix the pharmakos berries into your potion.");
      player.getSkillManager().addExperiences(Skill.HERBLORE, POTION_MIX_XP);
    });
  }

  /** Past the priests' keys, and told by Aggie about the fish (1694: varbit 13602 at tick 1381, the catch at 1489; Wiki). */
  const canCatchWhitefish = (player) =>
    questActive(player) && quest.getStage(player) >= STAGE_KEYS && hasBit(player, BIT_KNOWS_WHITEFISH);

  /**
   * rsprox 1694 ticks 1486-1489: the eel becomes the fish three ticks after the cast. Ours, not recorded: one fish for each
   * click, and a second click starts the cast again. 1694 has one eel and one click.
   */
  function catchWhitefish(player) {
    if (!held(player, FISHING_ROD_ITEM_ID)) {
      player.sendMessage("You need a fishing rod to catch a whitefish.");
      return;
    }
    // Wiki (Whitefish): 40 Fishing.
    if (player.getSkillManager().getCurrentLevel(Skill.FISHING) < WHITEFISH_LEVEL) {
      player.sendMessage(`You need a Fishing level of at least ${WHITEFISH_LEVEL} to catch a whitefish.`);
      return;
    }
    const { Animation, Item } = api.core;
    player.performAnimation(new Animation(FISHING_CAST_ANIMATION));
    finishLater(player, "whitefish", WHITEFISH_TICKS, 0, () => {
      const inventory = player.getInventory();
      const eelSlot = inventory.getItems().findIndex((item) => item?.getId() === RAW_SLIMY_EEL_ITEM_ID);
      player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
      if (eelSlot < 0 || !held(player, FISHING_ROD_ITEM_ID)) return;
      inventory.setItem(eelSlot, new Item(WHITEFISH_ITEM_ID, 1));
      inventory.refreshItems();
      player.sendMessage("You catch a Hemenster Whitefish.");
      player.getSkillManager().addExperiences(Skill.FISHING, WHITEFISH_XP);
    });
  }

  /** The spot's own Bait, once the contest is won (FishingContest.Quest.js asks). */
  function baitWithEel(event) {
    if (!canCatchWhitefish(event.player) || !held(event.player, RAW_SLIMY_EEL_ITEM_ID)) return;
    event.handled = true;
    catchWhitefish(event.player);
  }

  /**
   * Morris lets a player without a pass through the Hemenster gate for the fish (rsprox.net 1694 t1476), and still offers it once
   * this quest is complete (1441 t33549, varbit 13602 on). Whether the fish then still bites is not recorded.
   */
  function toldOfWhitefish(request) {
    if (hasBit(request.player, BIT_KNOWS_WHITEFISH)) request.told = true;
  }

  /** A walk click ends the cast. */
  function stopFishing(player) {
    if (!isDoing(player, "whitefish")) return;
    pendingAction.delete(player);
    player.performAnimation(api.core.Animation.DEFAULT_RESET_ANIMATION);
  }

  function handleAggieItem(player, itemId) {
    if (!questActive(player) || quest.getStage(player) < STAGE_KEYS) return false;
    if (itemId === WHITE_GOBLIN_MAIL_ITEM_ID) {
      startTranscript(api, player, NpcIdentifiers.AGGIE, PAGE, "keys-to-the-crypt-using-white-goblin-mail-on-aggie");
      return true;
    }
    if (itemId === WHITEFISH_ITEM_ID) {
      startTranscript(
        api,
        player,
        NpcIdentifiers.AGGIE,
        PAGE,
        hasDyedMail(player)
          ? "keys-to-the-crypt-using-goblin-mail-on-aggie-with-necessary-items"
          : "keys-to-the-crypt-using-whitefish-on-aggie-without-any-goblin-mail"
      );
      return true;
    }
    if (DYED_MAIL_ITEM_IDS.has(itemId)) {
      startTranscript(
        api,
        player,
        NpcIdentifiers.AGGIE,
        PAGE,
        held(player, WHITEFISH_ITEM_ID)
          ? "keys-to-the-crypt-using-goblin-mail-on-aggie-with-necessary-items"
          : "keys-to-the-crypt-using-goblin-mail-on-aggie-without-whitefish"
      );
      return true;
    }
    return false;
  }

  function hasDyedMail(player) {
    for (const itemId of DYED_MAIL_ITEM_IDS) if (held(player, itemId)) return true;
    return false;
  }

  function handleItemOnNpc(event) {
    const { player, npcId, itemId } = event;
    if (AGGIE_NPC_IDS.has(npcId) && handleAggieItem(player, itemId)) {
      event.handled = true;
      return;
    }
    if (HEMENSTER_SPOT_NPC_IDS.has(npcId) && itemId === RAW_SLIMY_EEL_ITEM_ID && canCatchWhitefish(player)) {
      event.handled = true;
      catchWhitefish(player);
    }
  }

  function openGoblinSelection(player, itemId) {
    if (player.getEquipment().getItems().some((item) => (item?.getId?.() ?? -1) > 0)) {
      // rsprox 1694 tick 932, 1702 ticks 4502 and 4515.
      showBox(player, new api.core.StatementDialogue(0,
        "You must unequip all of your items before transforming into a goblin so that they don't get damaged."));
      return;
    }
    if (!held(player, itemId)) return;
    pendingGoblinPotion.set(player, itemId);
    player.getPacketSender()
      .sendVarbit(VARBIT_GOBLIN_TYPE, goblinType(player))
      .sendInterface(GOBLIN_SELECTION_INTERFACE);
  }

  function confirmGoblinPotion(player) {
    const itemId = pendingGoblinPotion.get(player);
    if (itemId === undefined || !held(player, itemId)) {
      pendingGoblinPotion.delete(player);
      return;
    }
    pendingGoblinPotion.delete(player);
    // Something may have been put on while the selection was open.
    if (player.getEquipment().getItems().some((item) => (item?.getId?.() ?? -1) > 0)) {
      player.getPacketSender().sendInterfaceRemoval();
      openGoblinSelection(player, itemId);
      return;
    }
    const index = GOBLIN_POTION_DOSE_ITEMS.indexOf(itemId);
    player.getInventory().deleteNumber(itemId, 1);
    const next = GOBLIN_POTION_DOSE_ITEMS[index + 1];
    // The last dose leaves no vial while automatic smashing is on, as in Potions.plugin.js (1702 tick 4529).
    const smashVial = !next && player.getPacketSender().getVarbit(VARBIT_AUTO_SMASH_VIALS) === 1;
    if (!smashVial) player.getInventory().adds(next ?? VIAL_ITEM_ID, 1);
    // rsprox 1694 ticks 951 and 1661, 1702 ticks 4529 and 4726: spam messages.
    const left = GOBLIN_POTION_DOSE_ITEMS.length - 1 - index;
    const doses = left > 0 ? `You have ${left} ${left === 1 ? "dose" : "doses"} of potion left.` : "You have finished your potion.";
    const lines = ["You drink some of your goblin transmogrification potion.", doses];
    if (smashVial) lines.push("You quickly smash the empty vial using the trick a Barbarian taught you.");
    for (const line of lines) {
      player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, line);
    }
    player.setAttribute(GOBLIN_TYPE_ATTRIBUTE, goblinType(player));
    if (quest.getStage(player) < STAGE_GOBLIN) setStage(player, STAGE_GOBLIN);
    setGoblinForm(player, true);
    player.getPacketSender().sendInterfaceRemoval();
  }

  function handleGoblinSelectionButton(event) {
    const { player, buttonId } = event;
    if ((buttonId >> 16) !== GOBLIN_SELECTION_INTERFACE || player.getInterfaceId() !== GOBLIN_SELECTION_INTERFACE) return;
    const child = buttonId & 0xffff;
    if (GOBLIN_SELECT_BUTTONS.has(child)) {
      event.handled = true;
      player.setAttribute(GOBLIN_TYPE_ATTRIBUTE, GOBLIN_SELECT_BUTTONS.get(child));
      player.getPacketSender().sendVarbit(VARBIT_GOBLIN_TYPE, GOBLIN_SELECT_BUTTONS.get(child));
      return;
    }
    if (child === GOBLIN_CONFIRM_BUTTON) {
      event.handled = true;
      confirmGoblinPotion(player);
    }
  }

  function handleItemAction(event) {
    const { player, itemId, option } = event;
    if (option !== "Drink") return;
    if (!GOBLIN_POTION_DOSE_ITEMS.includes(itemId)) return;
    event.handled = true;
    // Wiki (Goblin potion): "usable only within the Goblin Cave and Goblin Temple". Ours: refused silently, before
    // anything is taken (no source has live's words for it).
    if (!underground(player)) return;
    openGoblinSelection(player, itemId);
  }

  // ==========================================================================
  // Zones, login and rewards
  // ==========================================================================

  function handleQuestZoneEnter(event) {
    const { player } = event;
    if (!player) return;
    if (quest.getStage(player) === STAGE_TEMPLE && inZone(player, TEMPLE_ZONE)) {
      setStage(player, STAGE_SPHERE);
    }
    syncQuestNpcs(player);
  }

  /**
   * Version 2: old odd stages (10/15/20/25/.../60) -> captured even stages. Version 3: Grubfoot gone at stage 4 or 6
   * (the bit that recorded it) -> stage 8. Idempotent by version.
   */
  function migrateSave(player) {
    const version = Number(player.getAttribute(MIGRATION_ATTRIBUTE)) || 0;
    if (version >= MIGRATION_VERSION) return;
    const old = quest.getStage(player);
    let next = old;
    if (version < 2) {
      if (old === 40) next = hasBit(player, BIT_CRYPT_UNLOCKED) ? STAGE_SNOTHEAD : STAGE_KEYS;
      else if (old === 10) next = STAGE_STARTED;
      else if (old === 15) next = STAGE_CUTSCENE;
      else if (old === 20) next = STAGE_CAVE;
      else if (old === 25) next = STAGE_REFUSED;
      else if (old === 27) next = STAGE_POTION;
      else if (old === 30) next = STAGE_TEMPLE;
      else if (old === 32) next = STAGE_FREED;
      else if (old === 35) next = STAGE_TEST;
      else if (old === 49) next = STAGE_YUBIUSK_KNOWN;
      else if (old === 51) next = STAGE_YUBIUSK;
      else if (old === 55) next = STAGE_BOX;
      else if (old === 60) next = STAGE_COMPLETE;
    }
    if ((next === STAGE_CUTSCENE || next === STAGE_DREAM_OVER) && hasBit(player, BIT_GRUBFOOT_LEFT)) {
      next = STAGE_GRUBFOOT_LEFT;
    }
    if (next !== old) quest.setStage(player, next);
    player.setAttribute(MIGRATION_ATTRIBUTE, MIGRATION_VERSION);
  }

  // 28 from the tick she vanishes, before the priest is spoken to (rsprox 1694 ticks 1059 and 1074).
  function zanikGone(player) {
    setBit(player, BIT_ASK_ABOUT_ZANIK);
    setStage(player, STAGE_BIGHEAD);
  }

  function handleLogin({ player }) {
    migrateSave(player);
    // Saves from when she left the stage at 26 until the priest was asked.
    if (quest.getStage(player) === STAGE_FREED) zanikGone(player);
    refreshQuestList(player);
    // A goblin who logs in out of the caves is in sunlight (the Makeover Mage's Transcript): human again at once.
    if (hasBit(player, BIT_GOBLIN_FORM) && !underground(player)) setGoblinForm(player, false);
    if (!quest.isComplete(player) && quest.getStage(player) >= STAGE_STARTED) {
      player.getPacketSender().sendVarbit(VARBIT_GOBLIN_FORM, hasBit(player, BIT_GOBLIN_FORM) ? 1 : 0);
      if (hasBit(player, BIT_GOBLIN_FORM)) applyGoblinAppearance(player);
    }
    fairyRingAnimating.delete(player);
    syncQuestVarbits(player);
    syncQuestNpcs(player);
  }

  function handleLogout({ player }) {
    // One who leaves the game before the throw-out is done comes back outside the enclave.
    const tribe = trespassedTribe(player);
    if (tribe !== -1) teleport(player, TRIBE_GUARD_PASS[tribe].from);
    else if (caughtInTemple.has(player) && tileInZone(player.getLocation(), TEMPLE_ZONE)) teleport(player, TEMPLE_STAIRS_TILE);
    caughtInTemple.delete(player);
    finishGuardPass(player);
    finishCutscene(player);
    machinePower.delete(player);
    ringActivation.delete(player);
    player.getMovementQueue().setBlockMovement(false);
    fairyRingAnimating.delete(player);
    showZanikFollowing(player, null);
    removeAllTracked(player);
  }

  function grantReward(player) {
    const skills = player.getSkillManager();
    skills.addExperiences(Skill.AGILITY, 8000);
    skills.addExperiences(Skill.FISHING, 8000);
    skills.addExperiences(Skill.THIEVING, 8000);
    skills.addExperiences(Skill.HERBLORE, 8000);
    setGoblinForm(player, false);
    syncQuestNpcs(player);
  }

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>Grubfoot asked me to take him to Dorgesh-Kaan to meet Zanik, the</str>",
        "<str>Chosen Commander, and together we found the secret Goblin Temple.</str>",
        "<str>I learned Yu'biusk is another plane and powered Oldak's machine to</str>",
        "<str>reach it, but Zanik was taken by the strange box there.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_BOX) {
      return [
        "<str>We reached Yu'biusk and found it a wasteland.</str>",
        "",
        "Zanik was taken into the <col=800000>strange box</col>.",
        "I should return to Oldak's lab.",
      ];
    }
    if (stage >= STAGE_YUBIUSK) {
      return [
        "<str>The machine worked and opened a portal to Yu'biusk.</str>",
        "",
        "We arrived in <col=800000>Yu'biusk</col>. I should look around",
        "and find the <col=800000>strange box</col> to the north-west.",
      ];
    }
    if (stage >= STAGE_MACHINE) {
      return [
        "<str>Strongbones revealed Yu'biusk is another plane of existence.</str>",
        "",
        "I should power the <col=800000>fungus ring machine</col> for Oldak",
        "in the cave south of Dorgesh-Kaan (9-4-1).",
      ];
    }
    if (stage >= STAGE_YUBIUSK_KNOWN) {
      return [
        "<str>The high priests told me of Yu'biusk, the Land of the Goblins.</str>",
        "",
        "I should tell <col=800000>Zanik and Oldak</col> in Dorgesh-Kaan.",
      ];
    }
    if (stage >= STAGE_KEYS) {
      return [
        "<str>I unlocked the temple crypt with the six tribal keys.</str>",
        "",
        "The high priests buried in the crypt may know the way to Yu'biusk.",
      ];
    }
    if (stage >= STAGE_TEST) {
      return [
        "<str>I passed High Priest Bighead's test on the Big High War God.</str>",
        "",
        "I need to steal the keys of the <col=800000>six tribal priests</col>",
        "and dye goblin mail to enter their enclaves. Aggie in Draynor can",
        "bleach a goblin mail white with a Hemenster whitefish and 5 coins.",
      ];
    }
    if (stage >= STAGE_FREED) {
      return [
        "<str>I freed Zanik from the Huzamogaarb prison with a sphere.</str>",
        "",
        "I should ask <col=800000>High Priest Bighead</col> about Yu'biusk.",
      ];
    }
    if (stage >= STAGE_GOBLIN) {
      return [
        "<str>I turned myself into a goblin and entered the Goblin Temple.</str>",
        "",
        "Zanik is imprisoned by the <col=800000>Huzamogaarb</col> tribe.",
        "Black dye on goblin mail should let me into their enclave.",
      ];
    }
    if (stage >= STAGE_MAGE) {
      return [
        "<str>The Makeover Mage told me the goblin potion recipe: a toadflax</str>",
        "<str>potion with pharmakos berries added.</str>",
        "",
        "I should return to the <col=800000>Goblin Cave</col> and drink it.",
      ];
    }
    if (stage >= STAGE_REFUSED) {
      return [
        "<str>The temple guards let Zanik in but refused me, a human.</str>",
        "",
        "I should ask <col=800000>Oldak</col> in Dorgesh-Kaan for a way to change",
        "my appearance. He mentioned the <col=800000>Makeover Mage</col>.",
      ];
    }
    if (stage >= STAGE_CAVE) {
      return [
        "<str>Grubfoot told us of a secret temple near the Goblin Cave and</str>",
        "<str>Oldak teleported us there.</str>",
        "",
        "I should find the temple entrance north-west of the cave.",
      ];
    }
    if (stage >= STAGE_GRUBFOOT_LEFT) {
      return [
        "<str>Grubfoot told us of a secret goblin temple on the Plain of Mud,</str>",
        "<str>and went back to Goblin Village.</str>",
        "",
        "I should tell <col=800000>Zanik</col> or <col=800000>Oldak</col> when I am ready to leave.",
      ];
    }
    if (stage >= STAGE_CUTSCENE) {
      return [
        "<str>I brought Grubfoot to Zanik in Oldak's lab, and he told us</str>",
        "<str>his dream of Yu'biusk, the Land of the Goblins.</str>",
        "",
        "I should talk to <col=800000>Zanik</col> or <col=800000>Oldak</col> about the dream.",
      ];
    }
    if (stage >= STAGE_STARTED) {
      return [
        "<str>Grubfoot wants to meet Zanik, the Chosen Commander, in Dorgesh-Kaan.</str>",
        "",
        "I should lead him to the city entrance and on to Oldak's lab.",
      ];
    }
    return [
      "I can start this quest by talking to <col=800000>Grubfoot</col>",
      "outside the main entrance to Dorgesh-Kaan, in the Dorgeshuun mine.",
    ];
  }

  api.persistAttribute(BITS_ATTRIBUTE);
  api.persistAttribute(KEYS_ATTRIBUTE);
  api.persistAttribute(GOBLIN_TYPE_ATTRIBUTE, 1);
  MACHINE_POWER_ATTRIBUTES.forEach((key) => api.persistAttribute(key, 0));
  api.persistAttribute(MIGRATION_ATTRIBUTE, 0);
  api.persistAttribute(GOBLIN_NAME_ATTRIBUTE, "");

  quest = registerQuest(api, {
    key: "land_of_the_goblins",
    name: "Land of the Goblins",
    varpId: 3355, // lotg_base
    varbitId: VARBIT_LAND_OF_THE_GOBLINS,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 2,
    xpRewards: [
      { skillId: Skill.AGILITY.getIndex(), amount: 8000, label: "Agility" },
      { skillId: Skill.HERBLORE.getIndex(), amount: 8000, label: "Herblore" },
      { skillId: Skill.THIEVING.getIndex(), amount: 8000, label: "Thieving" },
      { skillId: Skill.FISHING.getIndex(), amount: 8000, label: "Fishing" },
    ],
    scrollItemId: ItemIdentifiers.GOBLIN_POTION_3_,
    otherRewards: [],
    buildJournal,
    onReward: grantReward,
  });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:action", handleDialogueAction);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onCustomEvent("npc-dialogue:choice", handleDialogueChoice);
  api.onCustomEvent("npc-dialogue:menu", fillGoblinNameOptions);
  api.onNpcAttackOption(({ player }) => revertGoblinForm(player));
  api.onCustomEvent("combat:attack-started", revertOnAttack);
  api.onNpcInteraction(handleNpcInteraction);
  api.onNpcBeforeDeath(handleNpcBeforeDeath);
  api.onItemOnItem(handleItemOnItem);
  api.onItemOnNpc(handleItemOnNpc);
  api.onCustomEvent("fishing-contest:bait-after-win", baitWithEel);
  api.onCustomEvent("fishing-contest:whitefish-told", toldOfWhitefish);
  api.onItemAction(handleItemAction);
  api.onInterfaceActionButton([...GOBLIN_SELECT_BUTTONS.keys(), GOBLIN_CONFIRM_BUTTON].map((child) => (GOBLIN_SELECTION_INTERFACE << 16) | child), handleGoblinSelectionButton);
  api.onInterfaceActionButton([...MACHINE_ADD.keys(), ...MACHINE_SUBTRACT.keys(), MACHINE_CONFIRM].map((child) => (MACHINE_INTERFACE << 16) | child), handleMachineInterface);
  api.onObjectInteraction(handleObjectInteraction);
  api.onZoneEnter(MINE_ZONE, handleQuestZoneEnter);
  api.onZoneEnter(CITY_ZONE, handleQuestZoneEnter);
  api.onCustomEvent("equipment:changed", checkEnclaveMail);
  api.onCustomEvent("equipment:changed", catchWearingInTemple);
  api.onCanTeleport(refuseTempleTeleport);
  for (const zone of TRIBE_ENCLAVE_ZONES) api.onZoneEnter(zone, checkEnclaveMail);
  api.onZoneEnter(TEMPLE_ZONE, handleQuestZoneEnter);
  api.onZoneEnter(RING_ZONE, handleQuestZoneEnter);
  api.onZoneEnter(YUBIUSK_ZONE, handleQuestZoneEnter);
  api.onZoneExit(GOBLIN_CAVE_ZONE, leaveUnderground);
  api.onZoneExit(TEMPLE_ZONE, leaveUnderground);
  api.onCustomEvent("teleport:landed", teleportedOut);
  api.onZoneExit(TEMPLE_ZONE, ({ player }) => syncQuestNpcs(player));
  api.onZoneExit(DORGESHUUN_MINES_ZONE, grubfootTurnsBackOnExit);
  api.onZoneExit(CITY_ZONE, grubfootTurnsBackOnExit);
  // 1 on arriving (rsprox 1694 tick 1909, 1702 tick 4779), 0 on leaving (ticks 2246 and 5645).
  api.onZoneEnter(CRYPT_ZONE, ({ player }) => player.getPacketSender().sendVarbit(VARBIT_IN_CRYPT, 1));
  api.onZoneExit(CRYPT_ZONE, ({ player }) => player.getPacketSender().sendVarbit(VARBIT_IN_CRYPT, 0));
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
  api.onWalkRoute(cancelGuardPass);
};
