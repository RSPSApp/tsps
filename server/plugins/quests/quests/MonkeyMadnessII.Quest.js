/**
 * Monkey Madness II (members).
 *
 * The words come from the "Monkey Madness II" transcript page (plus the character
 * pages for the post-quest variants); this plugin supplies the variant selector for
 * every quest NPC it owns (Talk-to is claimed here because the Grand Tree and
 * Monkey Madness I selectors are registered earlier and would win the variant
 * hook), the prose-condition answers, chapter I (Glough's house, the note puzzle,
 * Anita, Lori, Auguste), chapter II (Garkor, Awowogei, the monkey archer, Kruk's
 * lair, Zooknock's Kruk greegree), chapter III (Kob, Keef, Le Smith, the airship
 * platform, Glough's laboratory), chapter IV (the Stronghold attack with Nieve)
 * and chapter V (the Crash Site caves and Glough).
 *
 * Saved stages (the player attribute). The client is never sent these: liveStage()
 * translates them to the values varbit 5027 "mm2_progress" (varp 1339 bits 0-8) takes in
 * the live game, which Quest Helper keys its steps on and the cache its people and objects:
 * Kruk 1449 stands at 35/40 and his remains 28811 lie at 45, the breach Garkor 1456 stands
 * from 140, Zooknock 1458 at the crash site at 180/185/190, and the endstate is 195.
 *   5   started - accepted from King Narnode
 *   10  investigated the tree in Glough's home (handkerchief)
 *   15  returned the handkerchief to Anita and heard her clue
 *   20  searched the upper floor: spy book, brush and mysterious note
 *   25  decrypted the note (lemon, candles, grapes, brush)
 *   30  showed the note to Narnode (translation book in hand)
 *   32  translation book used on the note
 *   35  Anita translated the note (translated note)
 *   40  showed the translated note to Narnode
 *   45  asked Assistant Lori who she is
 *   50  Auguste revealed Le Smith flew to Ape Atoll
 *   55  Narnode re-assigned the player to Ape Atoll
 *   60  Garkor briefed the player (speak to Awowogei)
 *   61  Awowogei asked the player to fetch Kruk
 *   62  Garkor's order: kill Kruk for a greegree
 *   65  the monkey archer pointed to the west ramp
 *   66  Kruk killed, paw taken
 *   70  Zooknock made the Kruk monkey greegree
 *   71  Awowogei told Kruk's battle plans
 *   72  Garkor's next order: convince the trolls and ogres
 *   73  Kob challenged (combat Kob out)
 *   74  Kob defeated
 *   75  Keef challenged (combat Keef out)
 *   76  Keef defeated
 *   77  Garkor revealed Le Smith is on Ape Atoll
 *   78  Le Smith revealed the airship fleet
 *   80  Garkor's order: sabotage the airships (and arrival on the platform)
 *   82  six charges planted and the platform left by its ladder
 *   83  Garkor's order: find Glough's secret laboratory
 *   85  entered the laboratory (tortured gorillas out)
 *   90  the three laboratory gorillas subdued
 *   95  charged onyx taken from the device
 *   100 incubator corrupted
 *   105 Garkor's order: tell Awowogei his plans failed
 *   110 Awowogei told; the attack is called off
 *   115 Garkor's cutscene: Glough's airship heads for the Stronghold
 *   120 warned King Narnode
 *   140 recruited Nieve
 *   145 four tortured gorillas defeated in the Stronghold
 *   150 Garkor at the breach: find the crash site
 *   155 entered the Crash Site cavern
 *   160 the cave gorillas defeated; Glough consumes the mutagen
 *   165 Glough defeated
 *   170 Zooknock pulled the player out and offered a teleport
 *   195 reported back to King Narnode - quest complete
 *
 * The lab's live values follow the cache transforms: the incubator multi-loc
 * (28805) resolves to 15638 only at 80/85/90/95 and 16467 at 100/105/110/115, and
 * the lab passage multi (28813) only has Enter from 80. The other multi-locs the
 * quest clicks resolve through their own varbits (28800 mm2_found_handkerchief,
 * 28659 mm2_antias_clue, 28810 mm2_tracking_kruk, 28663 mm2_read_note); syncSideVarps
 * keeps those in step with the stage.
 *
 * Sources: OSRS Wiki "Monkey Madness II", its Quick guide and Transcript page;
 * the cache for every id, placement, varbit and NPC transform (dump:loc, varbit
 * lookup); no other private-server source was used.
 *
 * Gaps / approximations:
 *  - Prerequisites: Monkey Madness I, Enlightened Journey, The Eyes of Glouphrie,
 *    Troll Stronghold, Watchtower, the skill levels and Freeing King Awowogei
 *    (Recipe for Disaster rescue flag 128) are checked. The balloon-route varbit
 *    (ZEP_MULTI_GNO, 2870) is read by no plugin in this repo, so it cannot be
 *    checked; Enlightened Journey completion stands in for it.
 *  - The jungle-grass trapdoor now reaches the start of the real agility dungeon;
 *    the player reaches Kruk through the cache's cavern entrance after traversing
 *    it. Dungeon.MonkeyMadnessII handles its obstacles, falls and shortcuts. The lab passage
 *    now leads to the stunted-gorilla interaction; its climb starts the encounter,
 *    and the holding-area Use action is required before the device can be reached. The
 *    player fights there with the gorilla's own Attack, Strength and Defence.
 *    Airship satchels are filled at the barrel and each ship target consumes a
 *    filled satchel; Platform.MonkeyMadnessII handles its guards, vines and the ladder
 *    to the boat. The Crash Site cave's own Enter teleport (LocTeleports) is left
 *    in place and a zone hook plays the arrival dialogue.
 *  - Instanced fights are owner-only spawns: Kruk (6805), Kob (7107), Keef (7105),
 *    the three lab gorillas (7095), four Stronghold gorillas (7097) and demonic
 *    Glough (7101). The Crash Site gorillas (7150/7151, 7144-7149) already exist
 *    as static spawns and are counted instead. Glough's owned encounter supplies
 *    its copied cave, room retreats and attempt/final-credit lifecycle.
 *  - Nieve follows as 7109 (Nieve.MonkeyMadnessII): from the recruiting to the end of that stage, the player's own.
 *    Her blows leave a gorilla one hit point, so the fight credit is counted on the player's own kills.
 *  - Zooknock's Kruk-greegree conversation has no MM2 transcript anywhere in the
 *    npc-dialogues dump (his page only has the post-quest variant), so it is a
 *    functional message.
 *  - Glough's lab device follows the transcript's own steps: Tamper (a hammer and chisel needed) removes the
 *    charged onyx, the chisel on it reshapes it, and the reshaped gem used on the device reverses the flow.
 *  - Talking to Awowogei through the throne object (4771) is claimed by the
 *    Monkey Madness I plugin, which sets `handled` even when its own dialogue
 *    no-ops; this plugin spawns its own owner-only mm2_awowogei (6812) instead
 *    and releases it at stage 195. The post-quest throne conversation therefore
 *    stays with MM1 until it yields object 4771.
 *    Same class of conflict for post-quest Garkor/Lumo/Zooknock is avoided by
 *    owning Talk-to here.
 *  - Kruk's remains are the map's own 28811 in his lair, which the client shows while
 *    stage 66 is active, so a destroyed paw can be recovered by Take-remains.
 *  - A summoned pet (pets:current) makes Nieve refuse to come. Le Smith is pinned
 *    to position 1 (mm2_le_smith_pos = 1).
 */
module.exports = function registerMonkeyMadnessIIQuest(api) {
  const {
    CacheDefinitions,
    CombatType,
    DialogueChainBuilder,
    Equipment,
    Item,
    ItemIdentifiers,
    ItemStatementDialogue,
    Location,
    NpcIdentifiers,
    ObjectIdentifiers,
    Skill,
    TeleportHandler,
    TeleportType,
  } = api.core;
  const { registerQuest, startTranscript } = require("../QuestRuntime");
  const { talkMaySetOff } = require("../../world/LastClick");
  const platform = require("../monkeymadnessii/Platform.MonkeyMadnessII");
  let ride;

  // ==========================================================================
  // Ids and constants
  // ==========================================================================

  const PAGE = "Monkey Madness II";
  const NARNODE_PAGE = "King Narnode Shareen";
  const ANITA_PAGE = "Anita";
  const GARKOR_PAGE = "Garkor";
  /** Glough's secret lab sections of the quest transcript. */
  const LAB = "chapter-iii-at-glough-s-secret-lab-";
  const ZOOKNOCK_PAGE = "Zooknock";
  const AWOWOGEI_PAGE = "Awowogei";
  const POST_QUEST = "standard-dialogue-after-monkey-madness-ii";
  const POST_QUEST_CHAR = "after-completing-monkey-madness-ii";

  const VARBIT_MM2_PROGRESS = 5027; // varp 1339, bits 0-8; completes at 195
  const VARBIT_READ_NOTE = 5028; // mm2_read_note: 1 once the scrawled note is read
  const VARBIT_ANTIAS_CLUE = 5030; // mm2_antias_clue: 1 shows the upper tree branch
  const VARBIT_TRACKING_KRUK = 5033; // mm2_tracking_kruk: 1 reveals the trapdoor
  const VARBIT_OGRE_DEFEATED = 5034; // mm2_ogre_defeated: 1 once Keef is beaten
  const VARBIT_TROLL_DEFEATED = 5035; // mm2_troll_defeated: 1 once Kob is beaten
  const VARBIT_NIEVE_AT_TREE = 5038; // mm2_nieve_at_tree: 1 shows Nieve 7108
  const VARBIT_LE_SMITH_POS = 5040; // mm2_le_smith_pos: 1-4 show Le Smith 6806
  const VARBIT_ZEP_GNOME_PILOT = 5032; // mm2_zep_gnome_pilot: shows Le Smith 4722 at the Grand Tree balloon
  const VARBIT_ZEP_MULTI_GNO = 2870; // zep_multi_gno: the Grand Tree balloon route is open
  const VARBIT_FOUND_HANDKERCHIEF = 5039; // 1 tree branch, 2 found
  const VARBIT_KOB_CHALLENGE = 5067; // 1 hides the non-combat Kob (1452)
  const VARBIT_KEEF_CHALLENGE = 5066; // 1 hides the non-combat Keef (1451)

  const STAGE_STARTED = 5;
  const STAGE_HANDKERCHIEF = 10;
  const STAGE_ANITA = 15;
  const STAGE_UPSTAIRS = 20;
  const STAGE_DECRYPTED = 25;
  const STAGE_BOOK_SHOWN = 30;
  const STAGE_NOTE_ATTEMPTED = 32;
  const STAGE_TRANSLATED = 35;
  const STAGE_KING_TOLD = 40;
  const STAGE_LORI_ASKED = 45;
  const STAGE_AUGUSTE_ASKED = 50;
  const STAGE_CH1_DONE = 55;
  const STAGE_GARKOR_BRIEFED = 60;
  const STAGE_AWOWOGEI_ASKED = 61;
  const STAGE_GARKOR_KRUK = 62;
  const STAGE_ARCHER_ASKED = 65;
  const STAGE_KRUK_KILLED = 66;
  const STAGE_GREE_GREE = 70;
  const STAGE_AWOWOGEI_AS_KRUK = 71;
  const STAGE_CH2_DONE = 72;
  const STAGE_KOB_CHALLENGE = 73;
  const STAGE_KOB_DEFEATED = 74;
  const STAGE_KEEF_CHALLENGE = 75;
  const STAGE_KEEF_DEFEATED = 76;
  const STAGE_SMITH_HUNT = 77;
  const STAGE_SMITH_TALKED = 78;
  const STAGE_GARKOR_PLATFORM = 80;
  const STAGE_PLATFORM = 80;
  const STAGE_SHIPS_SABOTAGED = 82;
  const STAGE_GARKOR_LAB = 83;
  const STAGE_LAB_ARRIVED = 85;
  const STAGE_LAB_GORILLAS = 90;
  const STAGE_MUTAGEN_TAKEN = 95;
  const STAGE_MUTAGEN_CORRUPTED = 100;
  const STAGE_GARKOR_AFTER_LAB = 105;
  const STAGE_AWOWOGEI_TOLD = 110;
  const STAGE_CH3_DONE = 115;
  const STAGE_KING_TOLD_2 = 120;
  const STAGE_NIEVE_RECRUITED = 140;
  const STAGE_STRONGHOLD_GORILLAS = 145;
  const STAGE_GARKOR_BREACH = 150;
  const STAGE_CRASH_ENTERED = 155;
  const STAGE_CRASH_GORILLAS = 160;
  const STAGE_GLOUGH_DEFEATED = 165;
  const STAGE_ZOOKNOCK_SAVED = 170;
  const STAGE_COMPLETE = 195;

  const NARNODE_IDS = new Set([
    NpcIdentifiers.KING_NARNODE_SHAREEN, // 8019
    NpcIdentifiers.KING_NARNODE_SHAREEN_2, // 8020
    1423, // spawn placeholder resolved through mm2_progress
  ]);
  const ANITA_IDS = new Set([
    NpcIdentifiers.ANITA, // 7156
    NpcIdentifiers.ANITA_2, // 7157
    7180, // spawn placeholder
  ]);
  const LORI_IDS = new Set([
    NpcIdentifiers.ASSISTANT_LORI, // 7154
    7179, // spawn placeholder
  ]);
  const AUGUSTE_IDS = new Set([
    NpcIdentifiers.AUGUSTE, // 4715
    NpcIdentifiers.AUGUSTE_2, // 4716
    NpcIdentifiers.AUGUSTE_3, // 4717
    NpcIdentifiers.AUGUSTE_4, // 4718
  ]);
  const GARKOR_IDS = new Set([
    NpcIdentifiers.GARKOR, // 1434
    NpcIdentifiers.GARKOR_2, // 7111, breach
    NpcIdentifiers.GARKOR_3, // 7158, Ape Atoll
    NpcIdentifiers.GARKOR_4, // 7159
    7181, // spawn placeholder
  ]);
  const GARKOR_BREACH_IDS = new Set([NpcIdentifiers.GARKOR_2, 7111]);
  const LUMO_IDS = new Set([
    NpcIdentifiers.LUMO, // 1435
    NpcIdentifiers.LUMO_2, // 7112
    NpcIdentifiers.LUMO_3, // 7160
    NpcIdentifiers.LUMO_4, // 7161
    1457, // spawn placeholder
  ]);
  const ZOOKNOCK_IDS = new Set([
    NpcIdentifiers.ZOOKNOCK, // 1442
    NpcIdentifiers.ZOOKNOCK_2, // 7113
    NpcIdentifiers.ZOOKNOCK_3, // 7170
    NpcIdentifiers.ZOOKNOCK_4, // 7171
    1458, // spawn placeholder at the Crash Site
  ]);
  const AWOWOGEI_MM2_ID = 6812; // mm2_awowogei (spawned owner-only)
  const ARCHER_IDS = new Set([
    NpcIdentifiers.MONKEY_ARCHER, // 5272
    NpcIdentifiers.MONKEY_ARCHER_2, // 5273
    NpcIdentifiers.MONKEY_ARCHER_3, // 5274
    NpcIdentifiers.MONKEY_ARCHER_5, // 6813
  ]);
  const KRUK_IDS = new Set([
    NpcIdentifiers.KRUK_2, // 6804, non-combat
    NpcIdentifiers.KRUK_3, // 6805, combat
  ]);
  const KOB_IDS = new Set([
    NpcIdentifiers.KOB, // 7106, non-combat
    NpcIdentifiers.KOB_2, // 7107, combat
    1452, // spawn placeholder
  ]);
  const KEEF_IDS = new Set([
    NpcIdentifiers.KEEF, // 7104, non-combat
    NpcIdentifiers.KEEF_2, // 7105, combat
    1451, // spawn placeholder
  ]);
  const SMITH_IDS = new Set([
    NpcIdentifiers.ASSISTANT_LE_SMITH, // 4722
    NpcIdentifiers.ASSISTANT_LE_SMITH_2, // 6806
    6807, 6808, 6809, 6810, // mm2_le_smith_pos placeholders
  ]);
  const BOAT_GUARD_ID = NpcIdentifiers.MONKEY_GUARD_4; // 6811
  const NIEVE_IDS = new Set([
    NpcIdentifiers.NIEVE, // 6797
    NpcIdentifiers.NIEVE_2, // 7108
    NpcIdentifiers.NIEVE_3, // 7109
    NpcIdentifiers.NIEVE_4, // 7110
    1455, // spawn placeholder
  ]);
  const GLOUGH_CAVERN_ID = NpcIdentifiers.GLOUGH_3; // 7100
  const GLOUGH_LAB_ID = NpcIdentifiers.GLOUGH_7; // 7115
  const GLOUGH_DEMON_ID = NpcIdentifiers.GLOUGH_4; // 7101
  const LAB_GORILLA_ID = NpcIdentifiers.TORTURED_GORILLA; // 7095
  const STRONGHOLD_GORILLA_ID = NpcIdentifiers.TORTURED_GORILLA_3; // 7097
  const CRASH_TORTURED_IDS = new Set([
    NpcIdentifiers.TORTURED_GORILLA_4, // 7150
    NpcIdentifiers.TORTURED_GORILLA_5, // 7151
  ]);
  const CRASH_DEMONIC_IDS = new Set([
    NpcIdentifiers.DEMONIC_GORILLA, // 7144
    NpcIdentifiers.DEMONIC_GORILLA_2, // 7145
    NpcIdentifiers.DEMONIC_GORILLA_3, // 7146
    NpcIdentifiers.DEMONIC_GORILLA_4, // 7147
    NpcIdentifiers.DEMONIC_GORILLA_5, // 7148
    NpcIdentifiers.DEMONIC_GORILLA_6, // 7149
  ]);

  // Every npc id whose transcript events this quest answers.
  const DIALOGUE_NPC_IDS = new Set([
    ...NARNODE_IDS, ...ANITA_IDS, ...LORI_IDS, ...AUGUSTE_IDS, ...GARKOR_IDS,
    ...LUMO_IDS, ...ZOOKNOCK_IDS, ...ARCHER_IDS, ...KRUK_IDS, ...KOB_IDS,
    ...KEEF_IDS, ...SMITH_IDS, ...NIEVE_IDS,
    AWOWOGEI_MM2_ID, BOAT_GUARD_ID, GLOUGH_CAVERN_ID, GLOUGH_LAB_ID,
    GLOUGH_DEMON_ID,
  ]);

  const HANDKERCHIEF_ITEM = ItemIdentifiers.HANDKERCHIEF; // 19521
  const MYSTERIOUS_NOTE_ITEM = ItemIdentifiers.MYSTERIOUS_NOTE; // 19505
  const MYSTERIOUS_NOTE_LEMON_ITEM = ItemIdentifiers.MYSTERIOUS_NOTE_2; // 19507 (mm2_mysterious_note_lemon)
  const MYSTERIOUS_NOTE_HEATED_ITEM = ItemIdentifiers.MYSTERIOUS_NOTE_3; // 19509
  const SCRAWLED_NOTE_ITEM = ItemIdentifiers.SCRAWLED_NOTE_2; // 19511
  const TRANSLATED_NOTE_ITEM = ItemIdentifiers.TRANSLATED_NOTE; // 19513
  const SPY_BOOK_ITEM = ItemIdentifiers.BOOK_OF_SPYOLOGY; // 19515
  const BRUSH_ITEM = ItemIdentifiers.BRUSH; // 19517
  const JUICE_COATED_BRUSH_ITEM = ItemIdentifiers.JUICE_COATED_BRUSH; // 19519
  const TRANSLATION_BOOK_ITEM = ItemIdentifiers.TRANSLATION_BOOK; // 784
  const LEMON_ITEM = ItemIdentifiers.LEMON; // 2102
  const GRAPES_ITEM = ItemIdentifiers.GRAPES; // 1987
  const PESTLE_ITEM = ItemIdentifiers.PESTLE_AND_MORTAR; // 233
  const CHISEL_ITEM = ItemIdentifiers.CHISEL; // 1755
  const HAMMER_ITEM = ItemIdentifiers.HAMMER; // 2347
  const MONKEY_TALISMAN_ITEM = ItemIdentifiers.MONKEY_TALISMAN; // 4023
  const KRUKS_PAW_ITEM = ItemIdentifiers.KRUKS_PAW; // 19523
  const KRUK_GREEGREE_ITEM = ItemIdentifiers.KRUK_MONKEY_GREEGREE; // 19525
  // Canonical Transcript:Zooknock postquest page. These are free replacements,
  // distinct from the tunnel's paid remains exchange and the MM2 paw quest step.
  const ZOOKNOCK_RECLAIMS = [
    ["vCCtz2", "qhilom", ItemIdentifiers.NINJA_MONKEY_GREEGREE],
    ["eUnnK9", "bzMEBy", ItemIdentifiers.NINJA_MONKEY_GREEGREE_2],
    ["mmr4it", "l9BRxu", KRUK_GREEGREE_ITEM],
    ["QE-M1k", "VulznX", ItemIdentifiers.ZOMBIE_MONKEY_GREEGREE],
    ["0HZd3F", "O3moWv", ItemIdentifiers.ZOMBIE_MONKEY_GREEGREE_2],
    ["moHRJE", "6WKlze", ItemIdentifiers.GORILLA_GREEGREE],
    ["FuxRIL", "S-kK90", ItemIdentifiers.BEARDED_GORILLA_GREEGREE],
    ["Jkpi5j", "g6Dp--", ItemIdentifiers.KARAMJAN_MONKEY_GREEGREE],
    ["34nXxJ", "1FErIR", ItemIdentifiers.MSPEAK_AMULET],
    ["zZr5-T", "Xrklqr", ItemIdentifiers._10TH_SQUAD_SIGIL],
  ];
  const ZOOKNOCK_RECLAIM_CONDITIONS = new Map(ZOOKNOCK_RECLAIMS.map(([condition, , item]) => [condition, item]));
  const ZOOKNOCK_RECLAIM_MESSAGES = new Map(ZOOKNOCK_RECLAIMS.map(([, message, item]) => [message, item]));
  const SATCHEL_ITEM = ItemIdentifiers.SATCHEL; // 19527
  const FILLED_SATCHEL_ITEM = ItemIdentifiers.SATCHEL_2; // 19528
  const CHARGED_ONYX_ITEM = ItemIdentifiers.CHARGED_ONYX; // 19560
  const DECONSTRUCTED_ONYX_ITEM = ItemIdentifiers.DECONSTRUCTED_ONYX; // 19562
  const ROYAL_SEED_POD_ITEM = ItemIdentifiers.ROYAL_SEED_POD; // 19564
  const SEED_POD_WILDERNESS_LIMIT = 30;
  // Commune, as in rsprox.net recordings 1060, 1067, 2950, 3434, 4042, 4155 and 4263 (rev 230-239): on the click
  // aluft_human_plant_teleport and aluft_plant_pod (both delay 5) and varbit busy; the landing on tick 4 at
  // 2465,3495; on tick 5 aluft_human_plant_teleport_revers and aluft_plant_pod_revers; on tick 8 the animation
  // reset, the spam line and busy 0. Sound 469 on the click and the landing is in recording 4042 only.
  const SEED_POD_LANDING = new Location(2465, 3495, 0);
  const SEED_POD_LANDING_TICK = 4;
  const SEED_POD_UNFOLD_AFTER = 1;
  const SEED_POD_RELEASE_AFTER = 4;
  const SEED_POD_SEQ = "aluft_human_plant_teleport";
  const SEED_POD_SEQ_REVERSE = "aluft_human_plant_teleport_revers";
  const SEED_POD_SPOTANIM = "aluft_plant_pod";
  const SEED_POD_SPOTANIM_REVERSE = "aluft_plant_pod_revers";
  const SEED_POD_SOUND = 469;
  const SEED_POD_CLIENT_DELAY = 5;
  const SEED_POD_MESSAGE = "The Royal seed pod teleports you to the Grand Tree.";
  const GRAND_SEED_POD_ITEM = ItemIdentifiers.GRAND_SEED_POD; // 9469
  const SQUASH_FARMING_DRAIN = 5;
  const BUSY_VARBIT = "busy";
  const BANANA_ITEM = ItemIdentifiers.BANANA; // 1963

  // The cache resolves these multi-locs per player through the mm2 varbits, but the
  // interaction event carries the map's base id, so handlers match the base too.
  const BRANCH_TREE_MULTI_ID = 28800; // mm2_glough_branch_down_multi -> 28801
  const BRANCH_TREE_UP_MULTI_ID = 28659; // mm2_glough_branch_up_multi -> 28657
  const JUNGLE_GRASS_MULTI_ID = 28810; // mm2_secret_entrance_multi -> 28673/28674
  const FIRE_REMAINS_MULTI_ID = 28663; // mm2_gloughs_fireplace_multi -> 28661/28662
  const INCUBATOR_MULTI_ID = 28805; // mm2_lab_incubator_multi -> 15638/16467
  const LAB_PASSAGE_MULTI_ID = 28813; // mm2_secret_lab_entrance_multi -> 28682/28683
  const TRACKS_IDS = new Set([28808, 28809]); // mm2 (other) tracks multiplicators

  const TREE_INVESTIGATE_ID = ObjectIdentifiers.TREE_125; // 28801, floor 2
  const TREE_UP_ID = ObjectIdentifiers.TREE_122; // 28657, floor 2 -> 3
  const TREE_DOWN_ID = ObjectIdentifiers.TREE_124; // 28660, floor 3 -> 2
  const STATUE_ID = ObjectIdentifiers.GNOME_STATUE_7; // 28670
  const turnedStatue = new WeakSet();
  const CUPBOARD_IDS = new Set([
    ObjectIdentifiers.CUPBOARD_68, // 28664, closed
    ObjectIdentifiers.CUPBOARD_69, // 28665, open
  ]);
  const GNOME_CRATES_ID = ObjectIdentifiers.GNOME_CRATES_2; // 28666
  const FIRE_REMAINS_IDS = new Set([
    ObjectIdentifiers.FIRE_REMAINS_8, // 28661
    ObjectIdentifiers.FIRE_REMAINS_9, // 28662
    FIRE_REMAINS_MULTI_ID, // 28663
  ]);
  const CANDLES_ID = ObjectIdentifiers.CANDLES_17; // 28668
  const JUNGLE_GRASS_ID = ObjectIdentifiers.JUNGLE_GRASS_4; // 28673
  const LAB_PASSAGE_IDS = new Set([
    ObjectIdentifiers.PASSAGE_7, // 28682
    ObjectIdentifiers.PASSAGE_8, // 28683
    LAB_PASSAGE_MULTI_ID, // 28813
  ]);
  const LAB_CRATE_IDS = new Set([
    ObjectIdentifiers.CRATE_223, // 27100
    ObjectIdentifiers.CRATES_52, // 27101
    ObjectIdentifiers.CRATES_53, // 27102
  ]);
  const DEVICE_ID = ObjectIdentifiers.DEVICE; // 23117
  const INCUBATOR_IDS = new Set([
    ObjectIdentifiers.INCUBATION_CHAMBER, // 15638
    ObjectIdentifiers.INCUBATION_CHAMBER_2, // 16467
    INCUBATOR_MULTI_ID, // 28805
  ]);
  const SATCHEL_CRATE_ID = ObjectIdentifiers.CRATE_237; // 28652
  const EXPLOSIVE_BARREL_ID = ObjectIdentifiers.BARREL_136; // 28653
  const KRUK_BATTLE_ENTRANCE_ID = ObjectIdentifiers.CAVERN_ENTRANCE; // 28684, Enter
  // The cache pairs each entrance with a Cavern exit inside the arena. The
  // third pair leads west to the room with the rope out (Wiki, Killing Kruk).
  const KRUK_LANDINGS = new Map([
    ["2531,9227,1", new Location(2531, 9224, 1)],
    ["2548,9225,1", new Location(2543, 9221, 1)],
    ["2516,9210,1", new Location(2518, 9210, 1)],
  ]);
  const KRUK_EXIT_LANDINGS = new Map([
    ["2531,9225,1", new Location(2531, 9228, 1)],
    ["2543,9222,1", new Location(2548, 9226, 1)],
    ["2517,9210,1", new Location(2515, 9210, 1)],
  ]);
  const LAB_HOLDING_AREA_ID = ObjectIdentifiers.HOLDING_AREA; // 25369, Use
  const SABOTAGE_TARGET_IDS = [
    ObjectIdentifiers.COMPROMISED_SUPPORT, // 28621
    ObjectIdentifiers.COMPROMISED_SUPPORT_2, // 28622
    ObjectIdentifiers.COMPROMISED_FLOORBOARDS, // 28623
    ObjectIdentifiers.COMPROMISED_FLOORBOARDS_2, // 28624
    ObjectIdentifiers.GAS_CYLINDER, // 28625
    ObjectIdentifiers.GAS_CYLINDER_2, // 28626
  ];
  // mm2_platform_target_1..6 (5041-5046), one bit each in the order above; mm2_platform_targets, 63 when all are set.
  const VARBIT_PLATFORM_TARGETS = 5047;
  const SABOTAGE_TARGET_INDEX = new Map(SABOTAGE_TARGET_IDS.map((id, index) => [id, index]));
  const CRASH_CAVERN_ID = ObjectIdentifiers.CAVERN_ENTRANCE_2; // 28686
  const KRUK_REMAINS_IDS = new Set([28811, 28675]); // the map's own in his lair, shown at 45 -> "Kruk", Take-remains

  // Tiles (OSRS positions from the wiki/Quest Helper, each checked walkable in the
  // cache collision map where the player is placed).
  const LAIR_LANDING = new Location(2531, 9229, 1);
  const DUNGEON_ENTRY = new Location(2509, 9169, 1);
  const KRUK_SPAWN = new Location(2535, 9213, 1);
  const KOB_SPAWN = new Location(2831, 10061, 2);
  const KEEF_SPAWN = new Location(2543, 3031, 0);
  const PLATFORM_ENTRY = new Location(...platform.START);
  // Ours: the free tile beside the rowboat's guard (2693,2784); no source shows where the boat puts the player down.
  const ROWBOAT_LANDING = new Location(2694, 2784, 0);
  const LAB_ENTRY = new Location(2207, 5447, 0);
  // The laboratory's destroyed copy, map square 45_142 (Wiki), with its passage (28683) at (2911,9093): the same tile
  // beside the passage as in the laboratory.
  const HUNTER_AREA_ENTRY = new Location(2911, 9095, 0);
  const HUNTER_AREA_MIN_X = 2880;
  // The free tile before the passage in Kruk's Dungeon (28813 at 2510,9213).
  const LAB_PASSAGE_LANDING = new Location(2510, 9212, 1);
  // Quest Helper: the stunted gorilla stands in the holding area on the ground floor (25369 at 2213,5464).
  const LAB_STUNTED_GORILLA_TILE = new Location(2213, 5464, 0);
  const LAB_STUNTED_GORILLA_ID = NpcIdentifiers.STUNTED_DEMONIC_GORILLA; // 7098, Climb-on
  // Quest Helper: the tortured gorillas roam the lower room (2207,5474,0), which the cache's map puts on the same plane
  // as the rest. The stairs (12263, two by three tiles from 2207,5466) have the upper floor south of them, the room north.
  const LAB_STAIRS_UPPER_Y = 5465;
  const LAB_STAIRS_LOWER_Y = 5469;
  // The upper floor's holding area, and the lower room's: Wiki, "go onto the nearby holding area to dismount".
  const LAB_HOLDING_AREAS = new Set(["2213,5464,0", "2210,5480,0"]);
  const LAB_RIDE_ATTRIBUTE = "monkey-madness-ii:lab-gorilla-ride";
  const LAB_DEVICE_STAND = new Location(2209, 5488, 0);
  const LAB_GORILLA_TILES = [
    new Location(2205, 5474, 0),
    new Location(2207, 5474, 0),
    new Location(2209, 5474, 0),
  ];
  // Recorded (rsprox.com 920747, revision 243): a Stronghold gorilla (7097) appears at (2438, 3455) and walks to the
  // player, one tile a tick. The other three stand beside it (ours: that recording shows one).
  const STRONGHOLD_GORILLA_TILES = [
    new Location(2438, 3455, 0),
    new Location(2440, 3455, 0),
    new Location(2440, 3457, 0),
    new Location(2438, 3457, 0),
  ];
  const CRASH_LANDING = new Location(2130, 5645, 0);
const CRASH_ROPE_ID = 28687; // the cavern's exit rope
const CRASH_OUTSIDE = new Location(2026, 5611, 0); // where the cavern's entrance is entered from
  const CRASH_ZONE = { minX: 2050, maxX: 2167, minY: 5640, maxY: 5695, levels: [0] };
  const GRAND_TREE_KING = new Location(2465, 3496, 0);
  const AWOWOGEI_SPAWN = new Location(2803, 2764, 0);

  const START_SKILLS = [
    [Skill.SLAYER, 69],
    [Skill.CRAFTING, 70],
    [Skill.HUNTER, 60],
    [Skill.AGILITY, 55],
    [Skill.THIEVING, 55],
    [Skill.FIREMAKING, 60],
  ];
  const START_QUESTS = [
    "monkey_madness_i",
    "enlightened_journey",
    "the_eyes_of_glouphrie",
    "troll_stronghold",
    "watchtower",
  ];
  // Recipe for Disaster keeps each rescue in its own bit; the quest is not
  // required as a whole, only Freeing King Awowogei.

  // ==========================================================================
  // Persisted attributes
  // ==========================================================================

  const PLANTED_MASK_ATTRIBUTE = "quest.monkey_madness_ii.planted";
  const LAB_KILLS_ATTRIBUTE = "quest.monkey_madness_ii.lab-kills";
  const STRONGHOLD_KILLS_ATTRIBUTE = "quest.monkey_madness_ii.stronghold-kills";
  const CRASH_TORTURED_ATTRIBUTE = "quest.monkey_madness_ii.crash-tortured";
  const CRASH_DEMONIC_ATTRIBUTE = "quest.monkey_madness_ii.crash-demonic";

  const PERSISTED_ATTRIBUTES = [
    PLANTED_MASK_ATTRIBUTE, LAB_KILLS_ATTRIBUTE, STRONGHOLD_KILLS_ATTRIBUTE,
    CRASH_TORTURED_ATTRIBUTE, CRASH_DEMONIC_ATTRIBUTE, LAB_RIDE_ATTRIBUTE,
  ];

  const npcs = new Map(); // player -> { kruk, lab: [], stronghold: [], glough, awowogei, kob, keef, mount }

  let quest;
  let gloughEncounter, cave, nieve;
  let dukeTraining;

  // ==========================================================================
  // Small helpers
  // ==========================================================================

  /** Saved stage -> mm2_progress as live sends it; a stage not listed is the same in both. */
  const LIVE_STAGES = new Map([
    [STAGE_HANDKERCHIEF, 5], [STAGE_ANITA, 5], [STAGE_UPSTAIRS, 6], [STAGE_DECRYPTED, 6], [STAGE_BOOK_SHOWN, 6],
    [STAGE_NOTE_ATTEMPTED, 7], [STAGE_TRANSLATED, 8], [STAGE_KING_TOLD, 9], [STAGE_LORI_ASKED, 9],
    [STAGE_AUGUSTE_ASKED, 10], [STAGE_CH1_DONE, 15], [STAGE_GARKOR_BRIEFED, 20], [STAGE_AWOWOGEI_ASKED, 25],
    [STAGE_GARKOR_KRUK, 30], [STAGE_ARCHER_ASKED, 35], [STAGE_KRUK_KILLED, 45], [STAGE_GREE_GREE, 50],
    [STAGE_AWOWOGEI_AS_KRUK, 55], [STAGE_CH2_DONE, 60], [STAGE_KOB_CHALLENGE, 61], [STAGE_KOB_DEFEATED, 62],
    [STAGE_KEEF_CHALLENGE, 62], [STAGE_KEEF_DEFEATED, 65], [STAGE_SMITH_HUNT, 66], [STAGE_SMITH_TALKED, 70],
    [STAGE_PLATFORM, 71], [STAGE_SHIPS_SABOTAGED, 75], [STAGE_GARKOR_LAB, 80], [STAGE_LAB_ARRIVED, 80],
    [STAGE_LAB_GORILLAS, 95], [STAGE_MUTAGEN_TAKEN, 100], [STAGE_MUTAGEN_CORRUPTED, 105], [STAGE_GARKOR_AFTER_LAB, 110],
    [STAGE_AWOWOGEI_TOLD, 115], [STAGE_CH3_DONE, 125], [STAGE_KING_TOLD_2, 130], [STAGE_CRASH_GORILLAS, 165],
    [STAGE_GLOUGH_DEFEATED, 180], [STAGE_ZOOKNOCK_SAVED, 185],
  ]);
  const liveStage = (stage) => LIVE_STAGES.get(stage) ?? stage;

  function stageOf(player) {
    return quest.getStage(player);
  }

  function attribute(player, key) {
    return Number(player.getAttribute(key)) || 0;
  }

  function hasItem(player, itemId, amount = 1) {
    return player.getInventory().getAmount(itemId) >= amount;
  }

  function addItem(player, itemId, amount = 1) {
    player.getInventory().adds(itemId, amount);
  }

  function optionOf(event) {
    const actions = event.definition?.getActions?.() ?? [];
    return actions[event.clickType - 1] ?? null;
  }

  function questComplete(player, key) {
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function canStart(player) {
    const skills = player.getSkillManager();
    for (const [skill, level] of START_SKILLS) {
      if (skills.getMaxLevel(skill) < level) return false;
    }
    const rescue = { player, rescue: "king-awowogei", complete: false };
    api.emitCustomEvent("recipe-for-disaster:rescue-status", rescue);
    if (!rescue.complete) return false;
    return START_QUESTS.every((key) => questComplete(player, key));
  }

  /** The player who owns the spawned NPC, or null for static ones. */
  function ownerOf(npc) {
    return npc?.getOwner?.() ?? null;
  }

  function playerState(player) {
    let state = npcs.get(player);
    if (!state) {
      state = { kruk: null, lab: [], stronghold: [], glough: null, awowogei: null, kob: null, keef: null, mount: null };
      npcs.set(player, state);
    }
    return state;
  }

  function alive(npc) {
    return npc && npc.isRegistered?.() !== false;
  }

  function equippedKrukGreegree(player) {
    return player.getEquipment().get(Equipment.WEAPON_SLOT)?.getId?.() === KRUK_GREEGREE_ITEM;
  }

  /** Any monkey greegree worn: the transcript's "As a monkey:". */
  function monkeyForm(player) {
    const id = player.getEquipment().get(Equipment.WEAPON_SLOT)?.getId?.();
    if (!(id > 0)) return false;
    return /greegree/i.test(String(api.core.CacheDefinitions?.getItem?.(id)?.name ?? ""));
  }

  /** The onyx is out of Glough's device: carried as it came out, or already reshaped. */
  function labGemRemoved(player) {
    return hasItem(player, CHARGED_ONYX_ITEM) || hasItem(player, DECONSTRUCTED_ONYX_ITEM);
  }

  /** Carried, worn or banked; a bank placeholder is not the item. */
  function ownsItem(player, itemId) {
    return api.core.Bank.owns(player, itemId);
  }

  function hasKrukGreegree(player) {
    return ownsItem(player, KRUK_GREEGREE_ITEM);
  }

  /** Add one non-stackable quest item only when a slot is free; false means retry later. */
  function tryAddItem(player, itemId) {
    if (player.getInventory().getFreeSlots() <= 0) return false;
    addItem(player, itemId);
    return true;
  }

  function inCrashSite(player) {
    const location = player.getLocation();
    return location.getZ() === 0
      && location.getX() >= CRASH_ZONE.minX && location.getX() <= CRASH_ZONE.maxX
      && location.getY() >= CRASH_ZONE.minY && location.getY() <= CRASH_ZONE.maxY;
  }

  /** Advances the stage and re-sends the side varbits the cache NPCs read. */
  function advance(player, value) {
    if (quest.getStage(player) < value) quest.setStage(player, value);
    syncSideVarps(player);
    ensureAwowogei(player);
  }

  /** mm2_progress drives this quest's NPC/loc transforms; keep the sibling varbits in step. */
  function syncSideVarps(player) {
    const stage = stageOf(player);
    const sender = player.getPacketSender();
    // Le Smith is replaced by Assistant Lori at the Grand Tree balloon once MM2 starts (Wiki:
    // Assistant Le Smith). The balloon plugin owns the pilot placeholder while the route is open,
    // so clear it here on every stage change and login; after the quest it stays cleared (Lori's
    // placeholder 7179 follows mm2_progress through 200).
    const grandTreeRouteOpen = Number(sender.getVarbit(VARBIT_ZEP_MULTI_GNO) ?? 0) === 1;
    sender.sendVarbit(VARBIT_ZEP_GNOME_PILOT, stage < STAGE_STARTED && grandTreeRouteOpen ? 1 : 0);
    sender.sendVarbit(VARBIT_NIEVE_AT_TREE, stage >= STAGE_KING_TOLD_2 && stage < STAGE_COMPLETE ? 1 : 0);
    sender.sendVarbit(VARBIT_LE_SMITH_POS, stage >= STAGE_SMITH_HUNT && stage < STAGE_COMPLETE ? 1 : 0);
    sender.sendVarbit(VARBIT_KOB_CHALLENGE, stage === STAGE_KOB_CHALLENGE ? 1 : 0);
    sender.sendVarbit(VARBIT_KEEF_CHALLENGE, stage === STAGE_KEEF_CHALLENGE ? 1 : 0);
    sender.sendVarbit(VARBIT_TROLL_DEFEATED, stage >= STAGE_KOB_DEFEATED ? 1 : 0);
    sender.sendVarbit(VARBIT_OGRE_DEFEATED, stage >= STAGE_KEEF_DEFEATED ? 1 : 0);
    sender.sendVarbit(VARBIT_FOUND_HANDKERCHIEF, stage >= STAGE_HANDKERCHIEF ? 2 : stage >= STAGE_STARTED ? 1 : 0);
    sender.sendVarbit(VARBIT_ANTIAS_CLUE, stage >= STAGE_ANITA ? 1 : 0);
    sender.sendVarbit(VARBIT_TRACKING_KRUK, stage >= STAGE_ARCHER_ASKED ? 1 : 0);
    sender.sendVarbit(VARBIT_READ_NOTE, stage >= STAGE_DECRYPTED ? 1 : 0);
    sender.sendVarbit(VARBIT_PLATFORM_TARGETS, stage >= STAGE_SHIPS_SABOTAGED ? 63 : attribute(player, PLANTED_MASK_ATTRIBUTE));
  }

  function play(player, npcId, variant, select) {
    return startTranscript(api, player, npcId, PAGE, variant, select);
  }

  // ==========================================================================
  // Spawns
  // ==========================================================================

  function spawnOwnerNpc(player, id, location) {
    return api.spawnNpc({
      id,
      x: location.getX(),
      y: location.getY(),
      z: location.getZ(),
      wanderRadius: 0,
      owner: player,
      ownerOnly: true,
    }) ?? null;
  }

  function ensureAwowogei(player) {
    const state = playerState(player);
    const stage = stageOf(player);
    if (stage < STAGE_GARKOR_BRIEFED || stage >= STAGE_COMPLETE) {
      releaseAwowogei(player);
      return;
    }
    if (alive(state.awowogei)) {
      removeOwnedAwowogei(player, state.awowogei);
      return;
    }
    state.awowogei = null;
    removeOwnedAwowogei(player, null);
    state.awowogei = spawnOwnerNpc(player, AWOWOGEI_MM2_ID, AWOWOGEI_SPAWN);
  }

  function releaseAwowogei(player) {
    playerState(player).awowogei = null;
    removeOwnedAwowogei(player, null);
  }

  function removeOwnedAwowogei(player, keep) {
    const npcsInWorld = api.getWorld?.()?.getNpcs?.();
    if (!npcsInWorld) return;
    const username = player.getUsername?.();
    for (const npc of npcsInWorld) {
      if (!npc || npc === keep || npc.getId?.() !== AWOWOGEI_MM2_ID) continue;
      const owner = npc.getOwner?.();
      if (owner === player || (username && owner?.getUsername?.() === username)) api.removeNpc(npc);
    }
  }

  /** Entering the arena always starts a new fight, however the last one ended. */
  function spawnKruk(player) {
    removeKruk(player);
    const kruk = spawnOwnerNpc(player, NpcIdentifiers.KRUK_3, KRUK_SPAWN);
    playerState(player).kruk = kruk;
    // The arena is wider than an open-world monster's range, and the Wiki's ways to fight him run all over it: keep
    // running as with Commander Zilyana, or lure him into the north-west and flinch him around the corner. He walks
    // the naive way, so the corner still stops him.
    kruk?.setFlag?.("combat:keep-target");
  }

  /** The fight is the player's own instance (Wiki), so leaving ends it. */
  function removeKruk(player) {
    const state = playerState(player);
    if (state.kruk) api.removeNpc(state.kruk);
    state.kruk = null;
  }

  function spawnKob(player) {
    const state = playerState(player);
    if (alive(state.kob)) return;
    state.kob = spawnOwnerNpc(player, NpcIdentifiers.KOB_2, KOB_SPAWN);
  }

  function spawnKeef(player) {
    const state = playerState(player);
    if (alive(state.keef)) return;
    state.keef = spawnOwnerNpc(player, NpcIdentifiers.KEEF_2, KEEF_SPAWN);
  }

  /** The gorilla to climb on. npc-spawns.json has none in the quest's laboratory, only in the hunter area. */
  function spawnStuntedGorilla(player) {
    const state = playerState(player);
    if (alive(state.mount)) return;
    state.mount = spawnOwnerNpc(player, LAB_STUNTED_GORILLA_ID, LAB_STUNTED_GORILLA_TILE);
  }

  function removeStuntedGorilla(player) {
    const state = playerState(player);
    if (state.mount) api.removeNpc(state.mount);
    state.mount = null;
  }

  function inLab(player) {
    const at = player.getLocation();
    return at.getX() >= 2196 && at.getX() <= 2223 && at.getY() >= 5441 && at.getY() <= 5495;
  }

  const ridesInLab = (player) => player.getAttribute(LAB_RIDE_ATTRIBUTE) === true && inLab(player);

  /** Whether the player is on the laboratory's gorilla, in Kruk's form. */
  function gorillaFights(entity) {
    if (!entity.isPlayer() || !ridesInLab(entity.getAsPlayer())) return false;
    const request = { player: entity.getAsPlayer(), form: null };
    api.emitCustomEvent("greegree:form", request);
    return request.form === "kruk";
  }

  /**
   * Wiki (Monkey Madness II): on the gorilla "you do not need combat equipment for this section as you will be in monkey
   * form and using your stunted gorilla's stats". The levels are those of the cache's rider, mm2_player_gorilla (7099):
   * Attack 180, Strength 90, Defence 110. No attack style or prayer counts with them.
   */
  function gorillaLevel(entity, level, { combatType, purpose }) {
    if (combatType !== CombatType.MELEE || !gorillaFights(entity)) return level;
    const rider = CacheDefinitions.getNpc(NpcIdentifiers.KRUK_4);
    return (purpose === "damage" ? rider.strengthLevel : rider.attackLevel) + 8;
  }

  const gorillaDefence = (entity, level) => (gorillaFights(entity)
    ? CacheDefinitions.getNpc(NpcIdentifiers.KRUK_4).defenceLevel + 8 : level);

  /** The laboratory's stairs, which join its two floors without a change of plane. */
  function climbLabStairs(event) {
    if (event.handled || event.objectId !== ObjectIdentifiers.STAIRS_53 || !inLab(event.player)) return;
    const at = event.player.getLocation();
    if (at.getZ() !== 0) return;
    event.handled = true;
    const down = at.getY() <= LAB_STAIRS_UPPER_Y;
    if (down && stageOf(event.player) < STAGE_LAB_GORILLAS && !ridesInLab(event.player)) {
      play(event.player, GLOUGH_LAB_ID, `${LAB}attempting-to-climb-down-without-riding-a-stunted-gorilla`);
      return;
    }
    event.player.moveTo(new Location(at.getX(), down ? LAB_STAIRS_LOWER_Y : LAB_STAIRS_UPPER_Y, 0));
  }

  function spawnLabGorillas(player) {
    const state = playerState(player);
    const left = LAB_GORILLA_TILES.length - attribute(player, LAB_KILLS_ATTRIBUTE);
    state.lab = state.lab.filter(alive);
    for (let index = state.lab.length; index < left; index++) {
      const gorilla = spawnOwnerNpc(player, LAB_GORILLA_ID, LAB_GORILLA_TILES[index]);
      if (gorilla) state.lab.push(gorilla);
    }
  }

  function spawnStrongholdGorillas(player) {
    nieve.summon(player); // she follows from the moment she is recruited, and again when asked after a death
    const state = playerState(player);
    const kills = attribute(player, STRONGHOLD_KILLS_ATTRIBUTE);
    const needed = STRONGHOLD_GORILLA_TILES.length - kills;
    const living = state.stronghold.filter(alive);
    if (needed <= 0 || living.length >= needed) return;
    // Only the ones still to be beaten: a player half way through is not given the beaten ones again.
    state.stronghold = [...living, ...STRONGHOLD_GORILLA_TILES.slice(living.length, needed)
      .map(tile => spawnOwnerNpc(player, STRONGHOLD_GORILLA_ID, tile))].filter(Boolean);
    assaultStronghold(player);
  }

  /** Recording 920747: the gorilla walks to the player a tile a tick, then fights; it does not wait where it came in. */
  const STRONGHOLD_ASSAULT_REACH = 6;
  // Ours: the Stronghold and its grounds; a player who leaves them (a teleport, a death) is no longer in the assault.
  const inStronghold = (at) => at.getX() >= 2370 && at.getX() <= 2520 && at.getY() >= 3330 && at.getY() <= 3540;
  function clearStronghold(player) {
    nieve.dismiss(player);
    const state = npcs.get(player);
    if (!state) return;
    for (const gorilla of state.stronghold) if (gorilla) api.removeNpc(gorilla);
    state.stronghold = [];
  }
  const assaulting = new WeakSet(), engaged = new WeakSet();
  function assaultStronghold(player) {
    if (assaulting.has(player)) return;
    assaulting.add(player);
    const { Task, TaskManager, PathFinder } = api.core;
    TaskManager.submit(new (class extends Task {
      execute() {
        const gorillas = npcs.get(player)?.stronghold.filter(alive) ?? [];
        const gone = !player.isRegistered() || player.getHitpoints() <= 0 || player.isDyingReturn?.()
          || !inStronghold(player.getLocation());
        if (gone || !gorillas.length || stageOf(player) !== STAGE_NIEVE_RECRUITED) {
          assaulting.delete(player);
          // A death, a teleport away or the stage moving on takes them with it; Nieve brings them again.
          if (gone) clearStronghold(player);
          else for (const gorilla of gorillas) gorilla.setScriptedMovement(false);
          this.stop();
          return;
        }
        for (const gorilla of gorillas) {
          const at = gorilla.getLocation(), to = player.getLocation();
          if (at.getZ() !== to.getZ()) continue; // another floor: they wait
          const near = at.getZ() === to.getZ() && Math.max(Math.abs(at.getX() - to.getX()), Math.abs(at.getY() - to.getY())) <= STRONGHOLD_ASSAULT_REACH;
          if (near) {
            // Once to begin with (calling it every tick stops the swings), and again when it has lost the player (a short teleport).
            if (!engaged.has(gorilla) || gorilla.getCombat().getTarget?.() !== player) {
              engaged.add(gorilla);
              gorilla.setScriptedMovement(false);
              gorilla.setSpawnPosition(at); // the leash it would otherwise keep to where it came in
              gorilla.getCombat().attack(player);
            }
          } else if (gorilla.getMovementQueue().size() === 0) {
            gorilla.setScriptedMovement(true);
            PathFinder.calculateWalkRoute(gorilla, to.getX(), to.getY());
          }
        }
      }
    })(1, false));
  }

  function spawnDemonicGlough(player) {
    cave.leave(player); // the cave's copy ends where Glough's own begins
    return gloughEncounter.start(player);
  }

  // ==========================================================================
  // NPC conversations
  // ==========================================================================

  function narnodeVariant(player) {
    const stage = stageOf(player);
    if (stage >= STAGE_ZOOKNOCK_SAVED) return "chapter-v-reporting-back-to-king-narnode";
    if (stage >= STAGE_CH3_DONE) {
      return stage < STAGE_STRONGHOLD_GORILLAS
        ? "chapter-iv-talking-to-king-narnode"
        : "chapter-iv-talking-to-king-narnode-2";
    }
    if (stage >= STAGE_CH1_DONE) return "chapter-i-talking-to-king-narnode-talking-to-king-narnode-again-3";
    if (stage >= STAGE_AUGUSTE_ASKED) return "chapter-i-talking-to-king-narnode-5";
    if (stage >= STAGE_KING_TOLD) return "chapter-i-talking-to-king-narnode-talking-to-king-narnode-again-2";
    if (stage >= STAGE_TRANSLATED) return "chapter-i-talking-to-king-narnode-4";
    if (stage >= STAGE_NOTE_ATTEMPTED) return "chapter-i-talking-to-king-narnode-3";
    if (stage >= STAGE_UPSTAIRS) return "chapter-i-talking-to-king-narnode-2";
    if (stage >= STAGE_STARTED) return "chapter-i-talking-to-king-narnode-talking-to-king-narnode-again";
    return "chapter-i-talking-to-king-narnode";
  }

  function selectNarnodeVariant({ npcId, player }) {
    if (!NARNODE_IDS.has(npcId)) return null;
    const stage = stageOf(player);
    if (stage >= STAGE_COMPLETE) return { page: NARNODE_PAGE, variant: POST_QUEST_CHAR };
    if (stage === 0 && !canStart(player)) return null;
    return { page: PAGE, variant: narnodeVariant(player) };
  }

  function handleNarnodeTalk(event) {
    const { player, npcId } = event;
    if (stageOf(player) === 0 && !canStart(player)) return false;
    event.handled = true;
    if (stageOf(player) >= STAGE_COMPLETE) {
      startTranscript(api, player, npcId, NARNODE_PAGE, POST_QUEST_CHAR);
      return true;
    }
    const stage = stageOf(player);
    const variant = narnodeVariant(player);
    play(player, npcId, variant);
    return true;
  }

  function handleAnitaTalk(event) {
    const { player, npcId } = event;
    const stage = stageOf(player);
    if (stage === 0 && !canStart(player)) return false;
    event.handled = true;
    if (stage >= STAGE_COMPLETE) {
      startTranscript(api, player, npcId, ANITA_PAGE, POST_QUEST_CHAR);
      return true;
    }
    if (stage >= STAGE_HANDKERCHIEF && stage < STAGE_ANITA) {
      play(player, npcId, "chapter-i-talking-to-anita");
      return true;
    }
    // Anita only offers to translate once the note has been decoded and the
    // player has tried (and failed) to use the translation book on it.
    if (stage >= STAGE_NOTE_ATTEMPTED && stage < STAGE_TRANSLATED
      && hasItem(player, SCRAWLED_NOTE_ITEM)) {
      play(player, npcId, "chapter-i-talking-to-anita-2");
      return true;
    }
    startTranscript(api, player, npcId, ANITA_PAGE, "standard-dialogue");
    return true;
  }

  function handleLoriTalk(event) {
    const { player, npcId } = event;
    if (stageOf(player) < STAGE_KING_TOLD) return false;
    event.handled = true;
    // The Assistant Lori character page has no variants; replay her balloon spiel.
    play(player, npcId, "chapter-i-talking-to-assistant-lori");
    return true;
  }

  function handleAugusteTalk(event) {
    const { player, npcId } = event;
    const stage = stageOf(player);
    // Assistant Lori is a hint, not a gate: mm2_progress stays 9 before and after asking her.
    if (stage < STAGE_KING_TOLD || stage >= STAGE_AUGUSTE_ASKED) return false;
    event.handled = true;
    play(player, npcId, "chapter-i-talking-to-auguste");
    return true;
  }

  function garkorVariant(player) {
    const stage = stageOf(player);
    if (stage >= STAGE_CH3_DONE) {
      if (stage < STAGE_STRONGHOLD_GORILLAS) return "chapter-iv-talking-to-garkor";
      return "chapter-iv-talking-to-garkor-talking-to-garkor-after-killing-enough-tortured-gorillas";
    }
    if (stage >= STAGE_AWOWOGEI_TOLD) return "chapter-iii-talking-to-garkor-4";
    if (stage >= STAGE_GARKOR_AFTER_LAB) return "chapter-iii-returning-to-garkor-talking-to-garkor-again";
    if (stage >= STAGE_MUTAGEN_CORRUPTED) return "chapter-iii-returning-to-garkor";
    if (stage >= STAGE_GARKOR_LAB) return "chapter-iii-talking-to-garkor-talking-to-garkor-again";
    if (stage >= STAGE_SHIPS_SABOTAGED) return "chapter-iii-talking-to-garkor-3";
    if (stage >= STAGE_SMITH_TALKED) return "chapter-iii-talking-to-garkor-2";
    if (stage >= STAGE_KEEF_DEFEATED) return "chapter-iii-talking-to-garkor";
    if (stage >= STAGE_CH2_DONE) return "chapter-ii-talking-to-garkor-talking-to-garkor-again-3";
    // What Garkor is told here is what Awowogei tells Kruk (Wiki, Transcript:Monkey Madness II), so it takes that
    // talk first. Ours: until then, the greegree in hand, he repeats the line before it.
    if (stage >= STAGE_AWOWOGEI_AS_KRUK) return "chapter-ii-talking-to-garkor-3";
    if (stage >= STAGE_ARCHER_ASKED) return "chapter-ii-talking-to-garkor-talking-to-garkor-again-2";
    if (stage >= STAGE_AWOWOGEI_ASKED) return "chapter-ii-talking-to-garkor-2";
    if (stage >= STAGE_GARKOR_BRIEFED) return "chapter-ii-talking-to-garkor-talking-to-garkor-again";
    return "chapter-ii-talking-to-garkor";
  }

  function handleGarkorTalk(event) {
    const { player, npcId } = event;
    const stage = stageOf(player);
    if (stage < STAGE_CH1_DONE) return false;
    event.handled = true;
    if (stage >= STAGE_COMPLETE) {
      startTranscript(api, player, npcId, GARKOR_PAGE, POST_QUEST);
      return true;
    }
    const variant = garkorVariant(player);
    if (variant === "chapter-ii-talking-to-garkor-2" && stage < STAGE_GARKOR_KRUK) {
      advance(player, STAGE_GARKOR_KRUK);
    }
    if (variant === "chapter-ii-talking-to-garkor-3" && stage < STAGE_CH2_DONE) {
      advance(player, STAGE_CH2_DONE);
    }
    if (variant === "chapter-iii-talking-to-garkor" && stage < STAGE_SMITH_HUNT) {
      advance(player, STAGE_SMITH_HUNT);
    }
    if (variant === "chapter-iii-talking-to-garkor-2" && stage < STAGE_GARKOR_PLATFORM) {
      advance(player, STAGE_GARKOR_PLATFORM);
    }
    if (variant === "chapter-iii-talking-to-garkor-3" && stage < STAGE_GARKOR_LAB) {
      advance(player, STAGE_GARKOR_LAB);
    }
    if (variant === "chapter-iii-returning-to-garkor" && stage < STAGE_GARKOR_AFTER_LAB) {
      advance(player, STAGE_GARKOR_AFTER_LAB);
    }
    if (variant === "chapter-iii-talking-to-garkor-4" && stage < STAGE_CH3_DONE) {
      advance(player, STAGE_CH3_DONE);
    }
    if (GARKOR_BREACH_IDS.has(npcId) && stage >= STAGE_STRONGHOLD_GORILLAS && stage < STAGE_GARKOR_BREACH) {
      advance(player, STAGE_GARKOR_BREACH);
    }
    play(player, npcId, variant);
    return true;
  }

  function handleLumoTalk(event) {
    const { player, npcId } = event;
    const stage = stageOf(player);
    if (stage < STAGE_KING_TOLD_2 || stage >= STAGE_CRASH_ENTERED) return false;
    event.handled = true;
    if (stage >= STAGE_STRONGHOLD_GORILLAS) {
      play(player, npcId, "chapter-iv-talking-to-lumo-talking-to-lumo-after-killing-enough-tortured-gorillas");
      return true;
    }
    play(player, npcId, "chapter-iv-talking-to-lumo");
    return true;
  }

  // MM1 asks before opening a paid tunnel exchange. Keep the quest's Talk-to
  // ownership here; item-on-NPC dispatch runs every hook even after handled.
  function answerZooknockOwnership(event) {
    if (!ZOOKNOCK_IDS.has(event.npcId)) return;
    const stage = stageOf(event.player);
    event.owned = stage === STAGE_KRUK_KILLED || stage >= STAGE_ZOOKNOCK_SAVED
      || (stage >= STAGE_GREE_GREE && !hasKrukGreegree(event.player));
  }

  function isPostquestZooknock(event) {
    return event.npcId === NpcIdentifiers.ZOOKNOCK_4 && stageOf(event.player) >= STAGE_COMPLETE
      && event.pages?.some(page => page.page === ZOOKNOCK_PAGE && page.variants?.includes(POST_QUEST));
  }

  function handleZooknockReclaim(event) {
    const itemId = ZOOKNOCK_RECLAIM_MESSAGES.get(event.stepId);
    if (event.kind !== "message" || !itemId || !isPostquestZooknock(event)) return false;
    event.handled = true;
    // Recheck at delivery, not just while resolving the condition. Never replace
    // an already-owned item or drop a free reward on a full inventory.
    if (ownsItem(event.player, itemId)) {
      event.player.sendMessage("You already have one of those.");
      event.end = true;
    } else if (!tryAddItem(event.player, itemId)) {
      event.player.sendMessage("You need a free inventory slot before Zooknock can hand you a replacement.");
      event.end = true;
    } else {
      event.box = { items: [itemId] };
    }
    return true;
  }

  function handleZooknockTalk(event) {
    const { player, npcId } = event;
    const stage = stageOf(player);
    if (stage >= STAGE_COMPLETE) {
      event.handled = true;
      startTranscript(api, player, npcId, ZOOKNOCK_PAGE, POST_QUEST);
      return true;
    }
    // The greegree can be lost (destroyed or left behind) before Kruk's role is
    // finished; Zooknock makes another at the end of the Ape Atoll dungeon.
    if (stage >= STAGE_GREE_GREE && stage < STAGE_COMPLETE && !hasKrukGreegree(player)) {
      event.handled = true;
      if (!tryAddItem(player, KRUK_GREEGREE_ITEM)) {
        player.sendMessage("You need a free inventory slot before Zooknock can hand you another greegree.");
        return true;
      }
      player.sendMessage("Zooknock shapes another Kruk monkey greegree for you.");
      return true;
    }
    // After Glough falls, Zooknock is the QH/wiki hand-out: his half of the
    // after-defeating-Glough transcript offers the teleport back to the king.
    if (stage >= STAGE_ZOOKNOCK_SAVED) {
      event.handled = true;
      play(player, npcId, "chapter-v-after-defeating-glough", (steps) => {
        const start = steps.findIndex(step => step?.speaker === "Zooknock");
        return start >= 0 ? steps.slice(start) : steps;
      });
      return true;
    }
    if (stage !== STAGE_KRUK_KILLED) return false;
    event.handled = true;
    if (!hasItem(player, KRUKS_PAW_ITEM) || !hasItem(player, MONKEY_TALISMAN_ITEM)) {
      player.sendMessage("Zooknock needs Kruk's paw and a monkey talisman.");
      return true;
    }
    player.getInventory().deleteNumber(KRUKS_PAW_ITEM, 1);
    player.getInventory().deleteNumber(MONKEY_TALISMAN_ITEM, 1);
    addItem(player, KRUK_GREEGREE_ITEM);
    player.sendMessage("Zooknock takes Kruk's paw and your talisman, and shapes a Kruk monkey greegree.");
    advance(player, STAGE_GREE_GREE);
    return true;
  }

  function handleAwowogeiTalk(event) {
    const { player, npcId } = event;
    const stage = stageOf(player);
    if (stage >= STAGE_COMPLETE) {
      event.handled = true;
      startTranscript(api, player, npcId, AWOWOGEI_PAGE, POST_QUEST_CHAR);
      return true;
    }
    if (stage < STAGE_GARKOR_BRIEFED) return false;
    event.handled = true;
    // Kruk brings the bad news and is stripped of his rank for it (Wiki, Transcript:Monkey Madness II). Ours: to
    // any other monkey the king still says what he did in chapter II.
    if (stage >= STAGE_AWOWOGEI_TOLD || (stage >= STAGE_GARKOR_AFTER_LAB && equippedKrukGreegree(player))) {
      play(player, npcId, "chapter-iii-talking-to-awowogei");
      if (stage < STAGE_AWOWOGEI_TOLD) advance(player, STAGE_AWOWOGEI_TOLD);
      return true;
    }
    if (stage >= STAGE_GREE_GREE && equippedKrukGreegree(player)) {
      play(player, npcId, "chapter-ii-talking-to-awowogei-as-kruk");
      if (stage < STAGE_AWOWOGEI_AS_KRUK) advance(player, STAGE_AWOWOGEI_AS_KRUK);
      return true;
    }
    play(player, npcId, "chapter-ii-talking-to-awowogei");
    return true;
  }

  function handleArcherTalk(event) {
    const { player, npcId } = event;
    const stage = stageOf(player);
    if (stage < STAGE_GARKOR_KRUK || stage >= STAGE_CH2_DONE) return false;
    event.handled = true;
    const variant = stage >= STAGE_ARCHER_ASKED
      ? "chapter-ii-talking-to-the-monkey-archer-talking-to-the-monkey-archer-again"
      : "chapter-ii-talking-to-the-monkey-archer";
    if (stage < STAGE_ARCHER_ASKED) advance(player, STAGE_ARCHER_ASKED);
    play(player, npcId, variant);
    return true;
  }

  function handleKrukTalk(event) {
    const { player, npcId } = event;
    const stage = stageOf(player);
    if (stage < STAGE_ARCHER_ASKED || stage > STAGE_KRUK_KILLED) return false;
    if (npcId !== NpcIdentifiers.KRUK_2) return false;
    event.handled = true;
    play(player, npcId, "chapter-ii-confronting-kruk");
    return true;
  }

  function handleKobTalk(event) {
    const { player, npcId } = event;
    const stage = stageOf(player);
    if (stage !== STAGE_CH2_DONE) return false;
    if (npcId !== NpcIdentifiers.KOB) return false;
    event.handled = true;
    play(player, npcId, "chapter-iii-talking-to-kob");
    return true;
  }

  function handleKeefTalk(event) {
    const { player, npcId } = event;
    const stage = stageOf(player);
    if (stage !== STAGE_KOB_DEFEATED) return false;
    if (npcId !== NpcIdentifiers.KEEF) return false;
    event.handled = true;
    play(player, npcId, "chapter-iii-talking-to-keef");
    return true;
  }

  function handleSmithTalk(event) {
    const { player, npcId } = event;
    const stage = stageOf(player);
    if (stage < STAGE_SMITH_HUNT) return false;
    event.handled = true;
    // The Assistant Le Smith character page has no variants; replay the MM2 chat.
    play(player, npcId, equippedKrukGreegree(player)
      ? "chapter-iii-talking-to-assistant-le-smith-as-kruk"
      : "chapter-iii-talking-to-assistant-le-smith-as-yourself");
    return true;
  }

  function handleBoatGuardTalk(event) {
    const { player, npcId } = event;
    event.handled = true;
    // Wiki (Airship Platform): "The player cannot return to the platform after destroying it."
    play(player, npcId, stageOf(player) >= STAGE_SHIPS_SABOTAGED
      ? "chapter-iii-talking-to-the-monkey-guard-after-the-sabotage" : "chapter-iii-talking-to-the-monkey-guard");
    return true;
  }

  function handleNieveTalk(event) {
    const { player, npcId } = event;
    const stage = stageOf(player);
    if (stage < STAGE_KING_TOLD_2 || stage >= STAGE_COMPLETE) return false;
    event.handled = true;
    if (stage >= STAGE_STRONGHOLD_GORILLAS) {
      play(player, npcId, "chapter-iv-talking-to-nieve-talking-to-nieve-after-killing-enough-tortured-gorillas");
      return true;
    }
    if (stage >= STAGE_NIEVE_RECRUITED) {
      spawnStrongholdGorillas(player);
      play(player, npcId, "chapter-iv-talking-to-nieve-talking-to-nieve-while-she-is-following-you");
      return true;
    }
    play(player, npcId, "chapter-iv-talking-to-nieve");
    return true;
  }

  function handleNpcInteraction(event) {
    const { npcId } = event;
    if (npcId === LAB_STUNTED_GORILLA_ID && optionOf(event) === "Climb-on") {
      const player = event.player;
      if (ride.handleNpc(event)) {
        event.handled = true;
        return;
      }
      if (stageOf(player) !== STAGE_GARKOR_LAB) return;
      event.handled = true;
      if (!equippedKrukGreegree(player)) {
        player.sendMessage("You need to wear the Kruk monkey greegree to pass the gorilla.");
        return;
      }
      player.setAttribute(LAB_RIDE_ATTRIBUTE, true);
      ride.refresh(player);
      player.sendMessage("You utilise your agile abilities and mount the gorilla.");
      removeStuntedGorilla(player);
      advance(player, STAGE_LAB_ARRIVED);
      play(player, GLOUGH_LAB_ID, "chapter-iii-at-glough-s-secret-lab-upon-arrival");
      spawnLabGorillas(player);
      return;
    }
    if (optionOf(event) !== "Talk-to") return;
    if (dukeTraining.handleTalk(event)) return;
    if (NARNODE_IDS.has(npcId) && handleNarnodeTalk(event)) return;
    if (ANITA_IDS.has(npcId) && handleAnitaTalk(event)) return;
    if (LORI_IDS.has(npcId) && handleLoriTalk(event)) return;
    if (AUGUSTE_IDS.has(npcId) && handleAugusteTalk(event)) return;
    if (GARKOR_IDS.has(npcId) && handleGarkorTalk(event)) return;
    if (LUMO_IDS.has(npcId) && handleLumoTalk(event)) return;
    if (ZOOKNOCK_IDS.has(npcId) && handleZooknockTalk(event)) return;
    if (npcId === AWOWOGEI_MM2_ID && handleAwowogeiTalk(event)) return;
    if (ARCHER_IDS.has(npcId) && handleArcherTalk(event)) return;
    if (KRUK_IDS.has(npcId) && handleKrukTalk(event)) return;
    if (KOB_IDS.has(npcId) && handleKobTalk(event)) return;
    if (KEEF_IDS.has(npcId) && handleKeefTalk(event)) return;
    if (SMITH_IDS.has(npcId) && handleSmithTalk(event)) return;
    if (npcId === BOAT_GUARD_ID && handleBoatGuardTalk(event)) return;
    if (NIEVE_IDS.has(npcId) && handleNieveTalk(event)) return;
  }

  // ==========================================================================
  // Transcript events
  // ==========================================================================

  function handleDialogueAction(event) {
    if (handleZooknockReclaim(event)) return;
    const { player, stepId } = event;
    if (!DIALOGUE_NPC_IDS.has(event.npcId)) return;
    switch (stepId) {
      case "0nwKH7": // the gas cylinder, before a satchel
      case "wm0Hol": // the gas cylinder, with one
      case "BjBkP7": // the floorboards
      case "XSBU2U": // rowing away from the platform
        event.box = { statement: true }; // text boxes in the transcript; the platform's other words are chat messages
        return;
      case "1cZ5q5": // Anita's handkerchief returned
        player.getInventory().deleteNumber(HANDKERCHIEF_ITEM, 1);
        advance(player, STAGE_ANITA);
        return;
      case "B8_LH9": // half-burned note in the ashes
        if (!hasMysteriousNote(player)) {
          addItem(player, MYSTERIOUS_NOTE_ITEM);
        }
        return;
      case "jwE-bA": // the note shown to Narnode
        advance(player, STAGE_BOOK_SHOWN);
        return;
      case "1LK8qR": // rest of the note burned
      case "SNNSAQ":
        return;
      case "-HXvYT": // replacement translation book
        if (!hasItem(player, TRANSLATION_BOOK_ITEM)) addItem(player, TRANSLATION_BOOK_ITEM);
        return;
      case "H_6MDI": // phrases missing from the translation book
        advance(player, STAGE_NOTE_ATTEMPTED);
        return;
      case "4UmJhp": // Anita shown the notes
      case "iJfk7C": // Anita translates
        return;
      case "a1AZnL": // Anita hands over the translation
        if (!hasItem(player, TRANSLATED_NOTE_ITEM)
          && !tryAddItem(player, TRANSLATED_NOTE_ITEM)) {
          player.sendMessage("You need a free inventory slot for the translated note.");
          return;
        }
        advance(player, STAGE_TRANSLATED);
        return;
      case "IxEFah": // Narnode reads the translated note
        advance(player, STAGE_KING_TOLD);
        return;
      case "USRRlD": // lab lever pulled
        return;
      case "C7KDQ5": // charged onyx removed from the orb
        if (!hasItem(player, CHARGED_ONYX_ITEM) && !hasItem(player, DECONSTRUCTED_ONYX_ITEM)) {
          addItem(player, CHARGED_ONYX_ITEM);
        }
        return;
      case "9v0KsH": // the onyx reshaped
        if (hasItem(player, CHARGED_ONYX_ITEM)) {
          player.getInventory().deleteNumber(CHARGED_ONYX_ITEM, 1);
          addItem(player, DECONSTRUCTED_ONYX_ITEM);
        }
        return;
      case "R4ocx6": // the gem replaced, energy reversed
        if (hasItem(player, DECONSTRUCTED_ONYX_ITEM)) {
          player.getInventory().deleteNumber(DECONSTRUCTED_ONYX_ITEM, 1);
        }
        advance(player, STAGE_MUTAGEN_TAKEN);
        return;
      case "YJdeBa": // incubator drained
        advance(player, STAGE_MUTAGEN_CORRUPTED);
        return;
      case "7DBKa1": // the screen rumbles
      case "xpKDYg": // a shadow is spotted
      case "AQmMTq": // the screen fades to black
      case "xEZGWW": // camera returns to the player and Garkor
        return;
      case "FWgGzC": // Glough's airship arrives
        advance(player, STAGE_NIEVE_RECRUITED);
        spawnStrongholdGorillas(player);
        return;
      case "YIbvbT": // screen fades
      case "-IX1qz": // the camera returns; the screen rumbles
        return;
      case "biXw8B": // tortured gorillas jump down
      case "d_zUT5": // Glough consumes the mutagen
        return;
      case "DPLs0V": // Glough retreats
        if (stageOf(player) === STAGE_CRASH_GORILLAS) spawnDemonicGlough(player);
        return;
      case "7wLJF6": // Glough falls, the cavern collapses
        advance(player, STAGE_ZOOKNOCK_SAVED);
        return;
      case "ZNn05x": // the player appears by the cavern entrance
        player.moveTo(CRASH_LANDING);
        return;
      case "p_qrn4": // the kings meet
        return;
      case "FRajWl": // quest complete
        if (!quest.isComplete(player)) quest.complete(player);
        return;
      default:
        return;
    }
  }

  function handleDialogueChoice(event) {
    const { player, npcId, option } = event;
    if (!DIALOGUE_NPC_IDS.has(npcId)) return;
    if (NARNODE_IDS.has(npcId)) {
      if (option === "I'll help you look for Glough." && stageOf(player) === 0) {
        advance(player, STAGE_STARTED);
      }
      return;
    }
    if (GARKOR_IDS.has(npcId)) {
      if (option === "It's worth a shot." && stageOf(player) < STAGE_GARKOR_BRIEFED) {
        advance(player, STAGE_GARKOR_BRIEFED);
      }
      return;
    }
    if (npcId === AWOWOGEI_MM2_ID) {
      if (option === "Of course, my king." && stageOf(player) < STAGE_AWOWOGEI_ASKED) {
        advance(player, STAGE_AWOWOGEI_ASKED);
      }
      return;
    }
    if (LORI_IDS.has(npcId)) {
      if (option === "Who are you?" && stageOf(player) < STAGE_LORI_ASKED) {
        advance(player, STAGE_LORI_ASKED);
      }
      return;
    }
    if (AUGUSTE_IDS.has(npcId)) {
      if (option === "Thanks for the information." && stageOf(player) < STAGE_AUGUSTE_ASKED) {
        advance(player, STAGE_AUGUSTE_ASKED);
      }
      return;
    }
    // Anita's choice does not advance on its own: the transcript's a1AZnL
    // action hands over the translated note and advances the stage with it.
    if (ANITA_IDS.has(npcId)) return;
    if (KOB_IDS.has(npcId) && option === "I accept your challenge.") {
      if (stageOf(player) === STAGE_CH2_DONE) {
        advance(player, STAGE_KOB_CHALLENGE);
        spawnKob(player);
        player.sendMessage("Kob bellows and charges at you!");
      }
      return;
    }
    if (KEEF_IDS.has(npcId) && option === "I accept your challenge.") {
      if (stageOf(player) === STAGE_KOB_DEFEATED) {
        advance(player, STAGE_KEEF_CHALLENGE);
        spawnKeef(player);
        player.sendMessage("Keef roars and charges at you!");
      }
      return;
    }
    if (SMITH_IDS.has(npcId) && option === "Where is the fleet, currently?") {
      if (stageOf(player) < STAGE_SMITH_TALKED) advance(player, STAGE_SMITH_TALKED);
      return;
    }
    if (npcId === BOAT_GUARD_ID && option === "Can I visit the platform?") {
      if (stageOf(player) >= STAGE_GARKOR_PLATFORM) {
        if (!talkMaySetOff(event)) return;
        player.moveTo(PLATFORM_ENTRY);
        player.sendMessage("The monkey rows you out to the construction platform.");
        if (stageOf(player) < STAGE_PLATFORM) advance(player, STAGE_PLATFORM);
      } else {
        player.sendMessage("You should speak to Sergeant Garkor before boarding.");
      }
      return;
    }
    if ((npcId === GLOUGH_CAVERN_ID || ZOOKNOCK_IDS.has(npcId))
      && option === "Yes." && stageOf(player) >= STAGE_ZOOKNOCK_SAVED) {
      if (talkMaySetOff(event)) player.moveTo(GRAND_TREE_KING);
      return;
    }
  }

  function handleDialogueLine(event) {
    const { npcId, text, player } = event;
    if (!DIALOGUE_NPC_IDS.has(npcId)) return;
    if (npcId === NpcIdentifiers.KRUK_2 && event.playing?.variant === "chapter-ii-confronting-kruk"
      && text === "However, I'm afraid that this is the end of the line for you.") {
      const kruk = playerState(player).kruk;
      event.after = () => {
        if (stageOf(player) === STAGE_ARCHER_ASKED && alive(kruk) && ownerOf(kruk) === player) {
          kruk.getCombat().attack(player);
        }
      };
    }
    if (NARNODE_IDS.has(npcId)) {
      if (text.startsWith("Glough is a threat to us all... I must hereby re-assign you")) {
        advance(player, STAGE_CH1_DONE);
      } else if (text === "Nieve is the most highly skilled warrior we have here, get her assistance and defend the Stronghold.") {
        advance(player, STAGE_KING_TOLD_2);
      }
    }
    if (NIEVE_IDS.has(npcId) && text === "Wait, look! Some of those things have broken into the Stronghold! We have to stop them, let's go!"
      && stageOf(player) < STAGE_NIEVE_RECRUITED) {
      advance(player, STAGE_NIEVE_RECRUITED);
      spawnStrongholdGorillas(player);
    }
  }

  function petFollowing(player) {
    const request = { player, pet: null };
    api.emitCustomEvent("pets:current", request);
    return request.pet?.isRegistered?.() === true;
  }

  function answerCondition(event) {
    if (isPostquestZooknock(event) && ZOOKNOCK_RECLAIM_CONDITIONS.has(event.stepId)) {
      return ownsItem(event.player, ZOOKNOCK_RECLAIM_CONDITIONS.get(event.stepId));
    }
    const { player, stepId } = event;
    if (!DIALOGUE_NPC_IDS.has(event.npcId)) return null;
    switch (stepId) {
      case "_w4LLz": // the player does not have the requirements to start
        return !canStart(player);
      case "-HdqgX": // the player has the requirements
        return canStart(player);
      case "s0JCbh": // no translation book
        return !hasItem(player, TRANSLATION_BOOK_ITEM);
      case "imakIO": // has a translation book
        return hasItem(player, TRANSLATION_BOOK_ITEM);
      case "jyTCc-": // not disguised as Kruk
        return !equippedKrukGreegree(player);
      case "rftZUo": // disguised as Kruk
        return equippedKrukGreegree(player);
      case "JqE_qU": // a pet is following
        return petFollowing(player);
      case "E5gZen": // no pet following
        return !petFollowing(player);
      case "VEjijh": // Nieve is not following the player
        return stageOf(player) < STAGE_NIEVE_RECRUITED;
      case "ZHQpIE": // tampering with the device as a monkey
        return monkeyForm(player);
      case "LwALW3": // tampering with the device without a hammer and chisel
        return !hasItem(player, HAMMER_ITEM) || !hasItem(player, CHISEL_ITEM);
      default:
        return null;
    }
  }

  // ==========================================================================
  // Objects
  // ==========================================================================

  function handleObjectInteraction(event) {
    const { player } = event;
    const objectId = event.objectId;
    const option = optionOf(event);
    if (objectId === CRASH_ROPE_ID && cave.sceneFor(player)) {
      // The rope of the player's own copy: the world's rope table knows only the real cave's tiles.
      event.handled = true;
      player.moveTo(CRASH_OUTSIDE);
      return;
    }

    if ((objectId === TREE_INVESTIGATE_ID || objectId === BRANCH_TREE_MULTI_ID) && option === "Investigate") {
      event.handled = true;
      if (stageOf(player) === 0) {
        player.sendMessage("You should speak to King Narnode first.");
        return;
      }
      if (stageOf(player) >= STAGE_HANDKERCHIEF) {
        player.sendMessage("You've already searched up here.");
        return;
      }
      addItem(player, HANDKERCHIEF_ITEM);
      play(player, NpcIdentifiers.KING_NARNODE_SHAREEN, "chapter-i-investigating-the-tree-in-glough-s-home");
      advance(player, STAGE_HANDKERCHIEF);
      return;
    }
    if ((objectId === TREE_UP_ID || objectId === BRANCH_TREE_UP_MULTI_ID) && option === "Climb-up") {
      event.handled = true;
      player.moveTo(new Location(2486, 3465, 3));
      return;
    }
    if (objectId === TREE_DOWN_ID && option === "Climb-down") {
      event.handled = true;
      player.moveTo(new Location(2485, 3465, 2));
      return;
    }
    if (objectId === TREE_INVESTIGATE_ID && option === "Climb-down") {
      event.handled = true;
      player.moveTo(new Location(2485, 3464, 1));
      return;
    }
    if (objectId === BRANCH_TREE_MULTI_ID && option === "Climb-down") {
      event.handled = true;
      player.moveTo(new Location(2484, 3463, 1));
      return;
    }
    if (TRACKS_IDS.has(objectId) && option === "Investigate") {
      event.handled = true;
      player.sendMessage("Kruk's tracks lead west towards a patch of jungle grass.");
      return;
    }
    if (objectId === STATUE_ID && option === "Investigate") {
      event.handled = true;
      if (stageOf(player) < STAGE_ANITA) {
        player.sendMessage("The statue seems to be fixed to the floor.");
        return;
      }
      // Both texts are the ones Quest Helper reads from live (MonkeyMadnessII.java, openedCupboard); no recording has them.
      // Kept for the login only: after a relog the guide needs the box again.
      if (turnedStatue.has(player)) {
        player.sendMessage("You have already activated the statue.");
        return;
      }
      turnedStatue.add(player);
      const { DialogueChainBuilder, StatementDialogue } = api.core;
      player.getDialogueManager().startDialogues(new DialogueChainBuilder()
        .add(new StatementDialogue(0, "You turn the statue and hear a clicking sound in the room.")));
      return;
    }
    if (CUPBOARD_IDS.has(objectId) && (option === "Open" || option === "Search")) {
      event.handled = true;
      if (stageOf(player) < STAGE_ANITA) {
        player.sendMessage("The cupboard is locked.");
        return;
      }
      if (!hasItem(player, SPY_BOOK_ITEM)) addItem(player, SPY_BOOK_ITEM);
      player.sendMessage("You search the cupboard and find a book of spyology.");
      checkUpstairs(player);
      return;
    }
    if (objectId === GNOME_CRATES_ID && option === "Search") {
      event.handled = true;
      if (stageOf(player) < STAGE_ANITA) return;
      if (!hasItem(player, BRUSH_ITEM) && !hasItem(player, JUICE_COATED_BRUSH_ITEM)) addItem(player, BRUSH_ITEM);
      player.sendMessage("You search the crates and find a brush.");
      checkUpstairs(player);
      return;
    }
    if (FIRE_REMAINS_IDS.has(objectId) && option === "Investigate") {
      event.handled = true;
      if (stageOf(player) < STAGE_ANITA) return;
      if (!hasMysteriousNote(player)) {
        addItem(player, MYSTERIOUS_NOTE_ITEM);
      }
      play(player, NpcIdentifiers.KING_NARNODE_SHAREEN, "chapter-i-searching-fire-remains");
      checkUpstairs(player);
      return;
    }
    if (objectId === CANDLES_ID && option === "Investigate") {
      event.handled = true;
      // Wiki (Candles): Investigate burns, whatever is carried; the note must be used on them.
      player.forceChat("Ow!");
      player.getCombat().getHitQueue().addPendingDamage([new api.core.HitDamage(2, api.core.HitMask.RED)]);
      player.sendMessage("You deduce that the candles are hot.");
      return;
    }
    if ((objectId === JUNGLE_GRASS_ID || objectId === JUNGLE_GRASS_MULTI_ID) && option === "Investigate") {
      handleJungleGrass(player);
      event.handled = true;
      return;
    }
    if (LAB_PASSAGE_IDS.has(objectId) && option === "Enter") {
      event.handled = true;
      const location = event.location ?? {};
      if ((location.y ?? 0) > 9000 && (location.x ?? 0) < HUNTER_AREA_MIN_X) {
        enterLab(player);
      } else if (ridesInLab(player) || ride.ridingInHunterArea(player)) {
        // Wiki (Stunted demonic gorilla): to leave by the passage "the player must first disembark the gorilla in a
        // holding area", while teleporting works. The words are ours.
        player.sendMessage("You need to dismount the gorilla in a holding area first.");
      } else {
        player.moveTo(LAB_PASSAGE_LANDING.clone());
      }
      return;
    }
    if (LAB_CRATE_IDS.has(objectId) && option === "Search") {
      event.handled = true;
      if (!hasItem(player, CHISEL_ITEM)) addItem(player, CHISEL_ITEM);
      if (!hasItem(player, HAMMER_ITEM)) addItem(player, HAMMER_ITEM);
      player.sendMessage("You search the crate and find a chisel and a hammer.");
      return;
    }
    if (objectId === DEVICE_ID && option === "Tamper") {
      event.handled = true;
      if (stageOf(player) >= STAGE_LAB_ARRIVED && stageOf(player) < STAGE_LAB_GORILLAS) {
        play(player, GLOUGH_LAB_ID, `${LAB}tampering-with-the-device-early`);
        return;
      }
      if (stageOf(player) < STAGE_LAB_GORILLAS || stageOf(player) >= STAGE_MUTAGEN_TAKEN) {
        player.sendMessage("The device is humming quietly.");
        return;
      }
      if (player.getAttribute(LAB_RIDE_ATTRIBUTE) === true) {
        player.sendMessage("You need to dismount the gorilla before approaching the device.");
        return;
      }
      if (labGemRemoved(player)) {
        play(player, GLOUGH_LAB_ID, `${LAB}tampering-with-it-again`);
        return;
      }
      player.moveTo(LAB_DEVICE_STAND);
      play(player, GLOUGH_LAB_ID, `${LAB}tampering-the-device`);
      return;
    }
    if (INCUBATOR_IDS.has(objectId) && option === "Investigate") {
      event.handled = true;
      if (stageOf(player) < STAGE_LAB_ARRIVED) {
        player.sendMessage("The incubation chamber is filled with a strange mutagen.");
        return;
      }
      const variant = stageOf(player) >= STAGE_MUTAGEN_TAKEN ? "inspecting-the-incubators-again"
        : labGemRemoved(player) ? "inspecting-the-incubators-after-depowering-them" : "inspecting-the-incubators";
      play(player, NpcIdentifiers.ZOOKNOCK_2, `${LAB}${variant}`);
      return;
    }
    if (objectId === SATCHEL_CRATE_ID && option === "Search") {
      event.handled = true;
      if (stageOf(player) < STAGE_PLATFORM || stageOf(player) >= STAGE_SHIPS_SABOTAGED) return;
      if (player.getInventory().getFreeSlots() < 1) {
        player.sendMessage("You don't have enough inventory space."); // the common wording, as no source has this one
        return;
      }
      // One a search, by the transcript's words. Wiki (Crate): "Players can take as many satchels as they like".
      addItem(player, SATCHEL_ITEM);
      play(player, NpcIdentifiers.MONKEY_GUARD_4, "chapter-iii-searching-the-crate");
      return;
    }
    if (objectId === EXPLOSIVE_BARREL_ID && option === "Search") {
      event.handled = true;
      if (stageOf(player) < STAGE_PLATFORM || stageOf(player) >= STAGE_SHIPS_SABOTAGED) return;
      const emptySatchels = player.getInventory().getAmount(SATCHEL_ITEM);
      if (emptySatchels < 1) {
        player.sendMessage("You need something to pack the explosives into.");
        return;
      }
      // Quick guide: "Click the barrel to fill all 6 satchels."
      player.getInventory().deleteNumber(SATCHEL_ITEM, emptySatchels);
      addItem(player, FILLED_SATCHEL_ITEM, emptySatchels);
      player.sendMessage("You pack some explosives into the satchel.");
      return;
    }
    if (SABOTAGE_TARGET_INDEX.has(objectId) && option === "Investigate") {
      event.handled = true;
      plantCharge(player, objectId);
      return;
    }
    if (objectId === CRASH_CAVERN_ID && option === "Enter") {
      event.handled = true;
      enterCrashSite(player);
      return;
    }
    const location = event.location;
    const locationKey = location && `${location.x},${location.y},${location.z}`;
    if (objectId === KRUK_BATTLE_ENTRANCE_ID && option === "Enter" && stageOf(player) >= STAGE_ARCHER_ASKED
      && KRUK_LANDINGS.has(locationKey)) {
      event.handled = true;
      player.moveTo(KRUK_LANDINGS.get(locationKey));
      if (stageOf(player) !== STAGE_ARCHER_ASKED) return;
      spawnKruk(player);
      play(player, NpcIdentifiers.KRUK_2, "chapter-ii-confronting-kruk");
      return;
    }
    if (objectId === ObjectIdentifiers.CAVERN_EXIT && option === "Exit" && KRUK_EXIT_LANDINGS.has(locationKey)) {
      event.handled = true;
      player.moveTo(KRUK_EXIT_LANDINGS.get(locationKey));
      removeKruk(player);
      return;
    }
    if (objectId === LAB_HOLDING_AREA_ID && option === "Use") {
      if (ride.handleObject(event)) {
        event.handled = true;
        return;
      }
      if (!LAB_HOLDING_AREAS.has(locationKey) || stageOf(player) < STAGE_LAB_ARRIVED) return;
      event.handled = true;
      if (player.getAttribute(LAB_RIDE_ATTRIBUTE) !== true) {
        play(player, GLOUGH_LAB_ID, `${LAB}interacting-with-a-holding-pen-while-not-on-a-gorilla`);
        return;
      }
      if (stageOf(player) < STAGE_LAB_GORILLAS) {
        play(player, GLOUGH_LAB_ID, `${LAB}attempting-to-dismount-before-defeating-all-of-the-gorillas`);
        return;
      }
      player.setAttribute(LAB_RIDE_ATTRIBUTE, false);
      ride.refresh(player);
      player.sendMessage("You dismount the stunted gorilla.");
      return;
    }
    if (KRUK_REMAINS_IDS.has(objectId) && option === "Take-remains") {
      event.handled = true;
      if (stageOf(player) !== STAGE_KRUK_KILLED) {
        player.sendMessage("There is nothing to take.");
        return;
      }
      if (ownsItem(player, KRUKS_PAW_ITEM)) {
        player.sendMessage("You have already taken Kruk's remains.");
        return;
      }
      if (!tryAddItem(player, KRUKS_PAW_ITEM)) {
        player.sendMessage("You need a free inventory slot to take Kruk's remains.");
        return;
      }
      player.sendMessage("You take Kruk's remains.");
      return;
    }
  }

  function hasMysteriousNote(player) {
    return hasItem(player, MYSTERIOUS_NOTE_ITEM) || hasItem(player, MYSTERIOUS_NOTE_LEMON_ITEM) || hasItem(player, MYSTERIOUS_NOTE_HEATED_ITEM)
      || hasItem(player, SCRAWLED_NOTE_ITEM) || hasItem(player, TRANSLATED_NOTE_ITEM);
  }

  function checkUpstairs(player) {
    if (stageOf(player) >= STAGE_UPSTAIRS) return;
    if (hasItem(player, SPY_BOOK_ITEM) && hasItem(player, BRUSH_ITEM) && hasMysteriousNote(player)) {
      advance(player, STAGE_UPSTAIRS);
    }
  }

  function handleJungleGrass(player) {
    const stage = stageOf(player);
    const lostPaw = stage === STAGE_KRUK_KILLED && !ownsItem(player, KRUKS_PAW_ITEM);
    // From Garkor's order on the way to the laboratory stays open until its work is done.
    const toLab = stage >= STAGE_GARKOR_LAB && stage < STAGE_GARKOR_AFTER_LAB;
    // Wiki (Maniacal monkey (Hunter)): after the quest the same way leads to the hunter area.
    if (stage === STAGE_ARCHER_ASKED || lostPaw || toLab || stage >= STAGE_COMPLETE) {
      api.sendMultiChatboxPrompt(player, "Enter the hidden trapdoor?", "Yes.", () => {
        player.moveTo(DUNGEON_ENTRY);
        player.sendMessage("You enter the Ape Atoll dungeon.");
        // Wiki (Kruk's Dungeon): the greegree "will lose its effectiveness when you enter the cave and \"wrench itself
        // from your hands\"", dropping to the ground with a full inventory. It works again at the monkeybars.
        api.emitCustomEvent("greegree:wrench-off", { player });
      }, "No.", () => player.getPacketSender().sendInterfaceRemoval());
      return;
    }
    if (stage === STAGE_KRUK_KILLED) {
      player.sendMessage("Kruk's lair lies below. Take his paw to Zooknock in the Ape Atoll dungeon.");
      return;
    }
    if (stage >= STAGE_GLOUGH_DEFEATED && stage < STAGE_COMPLETE) {
      player.sendMessage("You drop back into Kruk's lair.");
      player.moveTo(LAIR_LANDING);
      return;
    }
    player.sendMessage("Just some jungle grass.");
  }

  function enterLab(player) {
    const stage = stageOf(player);
    if (stage === STAGE_GARKOR_LAB) {
      player.moveTo(LAB_ENTRY);
      spawnStuntedGorilla(player);
      player.sendMessage("You enter the laboratory. A stunted gorilla waits nearby.");
      return;
    }
    if (stage >= STAGE_LAB_ARRIVED && stage < STAGE_GARKOR_AFTER_LAB) {
      player.moveTo(LAB_ENTRY);
      ride.refresh(player);
      if (stage === STAGE_LAB_ARRIVED) spawnLabGorillas(player);
      return;
    }
    if (stage >= STAGE_COMPLETE) {
      player.moveTo(HUNTER_AREA_ENTRY.clone());
      return;
    }
    player.sendMessage("You see a long passage ahead.");
  }

  /**
   * A platform guard threw the player into the sea. Wiki (Monkey Madness II): "the explosives will be soaked and become
   * useless", but "you will keep the empty satchels and any charges you've already planted will stay". Ours: a filled
   * satchel becomes an empty one, as the Wiki has only the barrel to visit again.
   */
  function caughtOnPlatform(player) {
    const filled = player.getInventory().getAmount(FILLED_SATCHEL_ITEM);
    if (filled > 0) {
      player.getInventory().deleteNumber(FILLED_SATCHEL_ITEM, filled);
      addItem(player, SATCHEL_ITEM, filled);
    }
    play(player, NpcIdentifiers.MONKEY_GUARD_4, "chapter-iii-getting-caught-by-the-guards");
  }

  /** All six charges are in place. */
  function platformRigged(player) {
    return SABOTAGE_TARGET_IDS.every((_, index) => attribute(player, PLANTED_MASK_ATTRIBUTE) & (1 << index));
  }

  /**
   * Down the ladder to the boat and back to Ape Atoll. With the last charge in place this blows the platform up; until
   * then the player can come back. Wiki (Monkey Madness II): "When you finish planting all the charges, if you teleport
   * out; you will need to come back via the boat and then go down then leave via the same ladder you came in."
   */
  function leavePlatform(player) {
    player.moveTo(ROWBOAT_LANDING.clone());
    if (stageOf(player) !== STAGE_PLATFORM || !platformRigged(player)) return;
    advance(player, STAGE_SHIPS_SABOTAGED);
    play(player, NpcIdentifiers.MONKEY_GUARD_4, "chapter-iii-leaving-the-platform");
  }

  /** What each compromised location says before the player has a filled satchel (its own transcript section). */
  function investigateVariant(objectId) {
    if (objectId === ObjectIdentifiers.GAS_CYLINDER || objectId === ObjectIdentifiers.GAS_CYLINDER_2) {
      return "chapter-iii-investigating-gas-cylinder";
    }
    if (objectId === ObjectIdentifiers.COMPROMISED_FLOORBOARDS || objectId === ObjectIdentifiers.COMPROMISED_FLOORBOARDS_2) {
      return "chapter-iii-investigating-compromised-floorboards";
    }
    return "chapter-iii-investigating-compromised-support";
  }

  function plantCharge(player, objectId) {
    const stage = stageOf(player);
    if (stage < STAGE_PLATFORM || stage >= STAGE_SHIPS_SABOTAGED) {
      player.sendMessage("Sabotaging this would be pointless.");
      return;
    }
    const index = SABOTAGE_TARGET_INDEX.get(objectId);
    const mask = attribute(player, PLANTED_MASK_ATTRIBUTE);
    const bit = 1 << index;
    const carrying = hasItem(player, FILLED_SATCHEL_ITEM);
    if (mask & bit) {
      const cylinder = objectId === ObjectIdentifiers.GAS_CYLINDER || objectId === ObjectIdentifiers.GAS_CYLINDER_2;
      play(player, NpcIdentifiers.MONKEY_GUARD_4, cylinder && !carrying
        ? "chapter-iii-investigating-gas-cylinder-investigating-after-placing-an-explosive-on-it"
        : "chapter-iii-planting-a-filled-satchel-attempting-to-place-another-satchel-on-the-same-thing");
      return;
    }
    if (!carrying) {
      // The supports' section starts with a step the transcript marks as missing.
      play(player, NpcIdentifiers.MONKEY_GUARD_4, investigateVariant(objectId),
        (steps) => steps.filter((step) => step.type !== "missing"));
      return;
    }
    player.setAttribute(PLANTED_MASK_ATTRIBUTE, mask | bit);
    syncSideVarps(player);
    player.getInventory().deleteNumber(FILLED_SATCHEL_ITEM, 1);
    player.sendMessage("You carefully strap down the satchel of explosives.");
    if (platformRigged(player)) play(player, NpcIdentifiers.MONKEY_GUARD_4, "chapter-iii-after-planting-the-last-explosive");
  }

  function enterCrashSite(player) {
    const stage = stageOf(player);
    if (stage < STAGE_GARKOR_BREACH) {
      player.sendMessage("You see a dark cavern ahead.");
      return;
    }
    if (stage === STAGE_CRASH_GORILLAS) {
      spawnDemonicGlough(player);
      return;
    }
    if (stage >= STAGE_CRASH_ENTERED) {
      player.moveTo(CRASH_LANDING);
      cave.enter(player);
      return;
    }
    player.moveTo(CRASH_LANDING);
    play(player, GLOUGH_CAVERN_ID, "chapter-v-confronting-glough");
    advance(player, STAGE_CRASH_ENTERED);
    cave.enter(player);
  }

  /** The crash-site cave Enter is captured by LocTeleports; the zone catches arrival. */
  function handleCrashZone({ player }) {
    if (player.getPrivateArea() != null) return;
    if (stageOf(player) === STAGE_GARKOR_BREACH) {
      play(player, GLOUGH_CAVERN_ID, "chapter-v-confronting-glough");
      advance(player, STAGE_CRASH_ENTERED);
    }
    // The Wiki has the cave an instance: the player meets it in their own copy, with the two tortured gorillas.
    if (stageOf(player) === STAGE_CRASH_ENTERED) cave.enter(player);
  }

  // LocTeleports can own the cache cavern's Enter before this quest's generic
  // object hook. Its successful-arrival event is the normal retry producer;
  // returning from a failed fight to the parent cave is not another entry.
  function handleRecordedCavernArrival({ player, objectId, location }) {
    if (objectId !== CRASH_CAVERN_ID || stageOf(player) !== STAGE_CRASH_GORILLAS
      || location?.x !== 2026 || location?.y !== 5612 || location?.z !== 0
      || player.getPrivateArea() != null
      || !player.getLocation().equals(new Location(2128, 5647, 0))) return;
    spawnDemonicGlough(player);
  }

  // ==========================================================================
  // Items
  // ==========================================================================

  function handleItemOnItem(event) {
    const { player, usedItemId, usedWithItemId } = event;
    const pair = new Set([usedItemId, usedWithItemId]);
    if (pair.has(CHISEL_ITEM) && pair.has(CHARGED_ONYX_ITEM)) {
      const stage = stageOf(player);
      if (stage < STAGE_LAB_GORILLAS || stage >= STAGE_MUTAGEN_TAKEN) return;
      event.handled = true;
      play(player, GLOUGH_LAB_ID, `${LAB}deconstructing-the-onyx`);
      return;
    }
    if (pair.has(PESTLE_ITEM) && pair.has(LEMON_ITEM)) {
      event.handled = true;
      if (!hasItem(player, LEMON_ITEM)) return;
      // Wiki (Monkey Madness II): "Use your pestle and mortar on the lemon to apply it to the note."
      if (!hasItem(player, MYSTERIOUS_NOTE_ITEM)) {
        player.sendMessage("You need the mysterious note to apply the lemon to.");
        return;
      }
      player.getInventory().deleteNumber(LEMON_ITEM, 1);
      player.getInventory().deleteNumber(MYSTERIOUS_NOTE_ITEM, 1);
      addItem(player, MYSTERIOUS_NOTE_LEMON_ITEM);
      player.sendMessage("You mash the lemon and smear the juice onto the note.");
      return;
    }
    if (pair.has(PESTLE_ITEM) && pair.has(GRAPES_ITEM)) {
      event.handled = true;
      if (!hasItem(player, GRAPES_ITEM)) return;
      player.getInventory().deleteNumber(GRAPES_ITEM, 1);
      if (hasItem(player, BRUSH_ITEM)) {
        player.getInventory().deleteNumber(BRUSH_ITEM, 1);
        addItem(player, JUICE_COATED_BRUSH_ITEM);
        player.sendMessage("You coat the brush in grape juice.");
      } else {
        player.sendMessage("You squeeze the grapes, but you have no brush to coat.");
      }
      return;
    }
    if (pair.has(JUICE_COATED_BRUSH_ITEM) && pair.has(MYSTERIOUS_NOTE_HEATED_ITEM)) {
      event.handled = true;
      player.getInventory().deleteNumber(MYSTERIOUS_NOTE_HEATED_ITEM, 1);
      addItem(player, SCRAWLED_NOTE_ITEM);
      player.sendMessage("You brush the note; letters appear in ancient gnomish.");
      advance(player, STAGE_DECRYPTED);
      return;
    }
    if (pair.has(TRANSLATION_BOOK_ITEM) && pair.has(SCRAWLED_NOTE_ITEM)) {
      event.handled = true;
      // Wiki (Monkey Madness II): "Use the book on the note before speaking to the king again" for a player who has it.
      if (stageOf(player) < STAGE_DECRYPTED) return;
      play(player, NpcIdentifiers.KING_NARNODE_SHAREEN, "chapter-i-translating-the-note");
      return;
    }
  }

  function handleItemOnObject(event) {
    const { itemId, objectId, player } = event;
    if (objectId === DEVICE_ID && itemId === DECONSTRUCTED_ONYX_ITEM) {
      const stage = stageOf(player);
      if (stage < STAGE_LAB_GORILLAS || stage >= STAGE_MUTAGEN_TAKEN) return;
      event.handled = true;
      play(player, GLOUGH_LAB_ID, `${LAB}returning-the-gem-to-the-device`);
      return;
    }
    // Quick guide: "Use a satchel on the weakened floorboards."
    if (SABOTAGE_TARGET_INDEX.has(objectId) && itemId === FILLED_SATCHEL_ITEM) {
      event.handled = true;
      plantCharge(player, objectId);
      return;
    }
    if (objectId !== CANDLES_ID) return;
    if (itemId === MYSTERIOUS_NOTE_LEMON_ITEM) {
      event.handled = true;
      if (hasItem(player, MYSTERIOUS_NOTE_LEMON_ITEM)) heatLemonNote(player);
    } else if (itemId === MYSTERIOUS_NOTE_ITEM) {
      event.handled = true;
      player.sendMessage("Nothing interesting happens.");
    }
  }

  function heatLemonNote(player) {
    player.getInventory().deleteNumber(MYSTERIOUS_NOTE_LEMON_ITEM, 1);
    addItem(player, MYSTERIOUS_NOTE_HEATED_ITEM);
    player.sendMessage("You carefully heat the paper over the heat from a candle.");
  }

  function handleItemOnNpc(event) {
    const { player, npcId, itemId } = event;
    if (itemId === BANANA_ITEM && npcId === NpcIdentifiers.KRUK_3) {
      event.handled = true;
      play(player, npcId, "chapter-ii-confronting-kruk-using-a-banana-on-kruk");
      return;
    }
    if (npcId === NpcIdentifiers.KRUK_2 && (itemId === KRUKS_PAW_ITEM || itemId === MONKEY_TALISMAN_ITEM)) {
      event.handled = true;
      player.sendMessage("You should take that to Zooknock.");
    }
  }

  let seedPodType = null;
  /** The pod's own teleport: no landing animation of its own; the pod unfolds again the tick after (seedPodTeleport). */
  function seedPodTeleportType() {
    const { Animation, Graphic, Priority, Sound, CacheDefinitions } = api.core;
    const start = new Animation(CacheDefinitions.getSeqId(SEED_POD_SEQ), SEED_POD_CLIENT_DELAY);
    start.priority = Priority.HIGH;
    return seedPodType ??= new TeleportType(SEED_POD_LANDING_TICK, start,
      null, null,
      new Graphic(CacheDefinitions.getSpotanimId(SEED_POD_SPOTANIM)).withDelay(SEED_POD_CLIENT_DELAY),
      null, null,
      { sound: new Sound(SEED_POD_SOUND, 1, 0, 0) });
  }

  /**
   * Varbit busy stays set, and the player held, from the click until the pod has folded away on tick 8. One task owns
   * the hold, keyed to its own object rather than the player (another system's TaskManager.cancelTasks(player) must not
   * strand them), and its stop() always frees the player.
   */
  function seedPodTeleport(player, message = null) {
    const { Animation, Graphic, Priority, CacheDefinitions, Task, TaskManager } = api.core;
    const sender = player.getPacketSender();
    TeleportHandler.teleport(player, SEED_POD_LANDING.clone(), seedPodTeleportType(), false, () => {
      player.getMovementQueue().setBlockMovement(true).reset();
      sender.sendSound(SEED_POD_SOUND, 1, 0);
      const hold = new Task(1, {}, false);
      let ticks = 0, released = false;
      hold.execute = () => {
        // Gone (logged out): nothing more to show.
        if (!player.isRegistered()) return void hold.stop();
        // Dying: the death owns the movement block and the animation now; only busy is cleared.
        if (player.isDyingReturn()) {
          released = true;
          sender.sendVarbit(CacheDefinitions.getVarbitId(BUSY_VARBIT), 0);
          return void hold.stop();
        }
        ticks++;
        if (ticks === SEED_POD_UNFOLD_AFTER) {
          player.performAnimation(new Animation(CacheDefinitions.getSeqId(SEED_POD_SEQ_REVERSE), Priority.HIGH));
          player.performGraphic(new Graphic(CacheDefinitions.getSpotanimId(SEED_POD_SPOTANIM_REVERSE)));
        }
        if (ticks >= SEED_POD_RELEASE_AFTER) {
          player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
          hold.stop();
          if (message) player.sendMessage(message);
        }
      };
      const stop = hold.stop.bind(hold);
      hold.stop = () => {
        stop();
        if (released) return;
        released = true;
        player.getMovementQueue().setBlockMovement(false);
        sender.sendVarbit(CacheDefinitions.getVarbitId(BUSY_VARBIT), 0);
      };
      TaskManager.submit(hold);
    });
    sender.sendVarbit(CacheDefinitions.getVarbitId(BUSY_VARBIT), 1);
  }

  /**
   * Squash on the Gnome Restaurant's grand seed pod: the pod is used up and Farming drops five levels for the same
   * teleport (Wiki, Grand seed pod and Royal seed pod: both show the one animation), up to level 30 Wilderness too.
   */
  function squashSeedPod(player) {
    if (!TeleportHandler.checkReqs(player, SEED_POD_LANDING, SEED_POD_WILDERNESS_LIMIT)) return;
    TeleportHandler.confirm(player, SEED_POD_LANDING, () => {
      const inventory = player.getInventory();
      if (!inventory.contains(GRAND_SEED_POD_ITEM)) return;
      inventory.deleteNumber(GRAND_SEED_POD_ITEM, 1);
      player.getSkillManager().decreaseCurrentLevel(api.core.Skill.FARMING, SQUASH_FARMING_DRAIN, 0);
      seedPodTeleport(player);
    }, SEED_POD_WILDERNESS_LIMIT, { item: GRAND_SEED_POD_ITEM });
  }

  function describeTeleports({ list }) {
    list.push({ path: ["Items", "Royal seed pod"], key: "grand-tree", name: "Grand Tree", location: GRAND_TREE_KING.clone() });
  }

  function handleItemAction(event) {
    const { player, itemId } = event;
    const option = String(event.option ?? "").toLowerCase();
    if (itemId === ROYAL_SEED_POD_ITEM && option === "commune") {
      event.handled = true;
      // Wiki (Royal seed pod): it "can teleport up to level 30 wilderness"; the usual teleport rules apply otherwise.
      if (!TeleportHandler.checkReqs(player, SEED_POD_LANDING, SEED_POD_WILDERNESS_LIMIT)) return;
      TeleportHandler.confirm(player, SEED_POD_LANDING, () => seedPodTeleport(player, SEED_POD_MESSAGE), SEED_POD_WILDERNESS_LIMIT);
      return;
    }
    if (itemId === GRAND_SEED_POD_ITEM && option === "squash") {
      event.handled = true;
      squashSeedPod(player);
      return;
    }
    if (option === "inspect" && (itemId === SATCHEL_ITEM || itemId === FILLED_SATCHEL_ITEM)) {
      event.handled = true;
      // The transcript has a picture of the satchel beside the words.
      const text = itemId === SATCHEL_ITEM ? "The satchel is empty." : "The satchel is primed with explosives.";
      player.getDialogueManager().startDialogues(
        new DialogueChainBuilder().add(new ItemStatementDialogue(0, itemId, text)));
      return;
    }
    if (option !== "read") return;
    if (itemId === MYSTERIOUS_NOTE_ITEM || itemId === MYSTERIOUS_NOTE_LEMON_ITEM) {
      event.handled = true;
      play(player, NpcIdentifiers.KING_NARNODE_SHAREEN, "chapter-i-reading-the-mysterious-note");
      return;
    }
    if (itemId === SCRAWLED_NOTE_ITEM) {
      event.handled = true;
      const seen = player.getAttribute(SCRAWLED_READ_ATTRIBUTE) === true;
      player.setAttribute(SCRAWLED_READ_ATTRIBUTE, true);
      play(player, NpcIdentifiers.KING_NARNODE_SHAREEN, seen
        ? "chapter-i-reading-the-scrawled-note-reading-the-scrawled-note-again"
        : "chapter-i-reading-the-scrawled-note");
      return;
    }
    if (itemId === TRANSLATED_NOTE_ITEM) {
      event.handled = true;
      play(player, NpcIdentifiers.KING_NARNODE_SHAREEN, "chapter-i-reading-the-translated-note");
    }
  }

  const SCRAWLED_READ_ATTRIBUTE = "quest.monkey_madness_ii.scrawled-read";

  // ==========================================================================
  // Deaths
  // ==========================================================================

  function handleNpcDeath(event) {
    const { npc, killer } = event;
    const npcId = event.npcId;
    if (!killer || !DIALOGUE_NPC_TRACKED.has(npcId)) return;
    if (ownerOf(npc) && ownerOf(npc) !== killer) return;
    const player = killer;
    if (npcId === NpcIdentifiers.KRUK_3) {
      if (stageOf(player) !== STAGE_ARCHER_ASKED) return;
      if (!hasItem(player, KRUKS_PAW_ITEM)) giveOrDrop(player, KRUKS_PAW_ITEM);
      player.sendMessage("Kruk collapses; you take his paw.");
      advance(player, STAGE_KRUK_KILLED);
      // A player who left and entered again while he was dying has a second one waiting.
      if (playerState(player).kruk !== npc) removeKruk(player);
      return;
    }
    if (npcId === NpcIdentifiers.KOB_2) {
      if (stageOf(player) !== STAGE_KOB_CHALLENGE) return;
      advance(player, STAGE_KOB_DEFEATED);
      play(player, NpcIdentifiers.KOB, "chapter-iii-defeating-kob");
      return;
    }
    if (npcId === NpcIdentifiers.KEEF_2) {
      if (stageOf(player) !== STAGE_KEEF_CHALLENGE) return;
      advance(player, STAGE_KEEF_DEFEATED);
      play(player, NpcIdentifiers.KEEF, "chapter-iii-defeating-keef");
      return;
    }
    if (npcId === LAB_GORILLA_ID) {
      if (stageOf(player) !== STAGE_LAB_ARRIVED) return;
      const kills = attribute(player, LAB_KILLS_ATTRIBUTE) + 1;
      player.setAttribute(LAB_KILLS_ATTRIBUTE, kills);
      if (kills >= LAB_GORILLA_TILES.length) {
        advance(player, STAGE_LAB_GORILLAS);
        play(player, GLOUGH_LAB_ID, "chapter-iii-at-glough-s-secret-lab-after-defeating-all-the-tortured-gorillas");
      }
      return;
    }
    if (npcId === STRONGHOLD_GORILLA_ID) {
      if (stageOf(player) !== STAGE_NIEVE_RECRUITED) return;
      const kills = attribute(player, STRONGHOLD_KILLS_ATTRIBUTE) + 1;
      player.setAttribute(STRONGHOLD_KILLS_ATTRIBUTE, kills);
      if (kills >= STRONGHOLD_GORILLA_TILES.length) advance(player, STAGE_STRONGHOLD_GORILLAS);
      return;
    }
    if ((CRASH_TORTURED_IDS.has(npcId) || CRASH_DEMONIC_IDS.has(npcId)) && stageOf(player) === STAGE_CRASH_ENTERED) {
      // Only the two tortured gorillas of the player's own cave count, and the demonic ones that drop in after them.
      const kind = cave.death(npc, player);
      if (kind === "tortured") player.setAttribute(CRASH_TORTURED_ATTRIBUTE, attribute(player, CRASH_TORTURED_ATTRIBUTE) + 1);
      else if (kind === "demonic") player.setAttribute(CRASH_DEMONIC_ATTRIBUTE, attribute(player, CRASH_DEMONIC_ATTRIBUTE) + 1);
      else return;
      checkCrashSite(player);
      return;
    }
    if (npcId === GLOUGH_DEMON_ID) {
      if (!gloughEncounter.claimDeath(event)) return;
      advance(player, STAGE_GLOUGH_DEFEATED);
      play(player, GLOUGH_CAVERN_ID, "chapter-v-after-defeating-glough");
    }
  }

  const DIALOGUE_NPC_TRACKED = new Set([
    NpcIdentifiers.KRUK_3, NpcIdentifiers.KOB_2, NpcIdentifiers.KEEF_2,
    LAB_GORILLA_ID, STRONGHOLD_GORILLA_ID, GLOUGH_DEMON_ID,
    ...CRASH_TORTURED_IDS, ...CRASH_DEMONIC_IDS,
  ]);

  function checkCrashSite(player) {
    if (attribute(player, CRASH_TORTURED_ATTRIBUTE) < 2) return;
    if (attribute(player, CRASH_DEMONIC_ATTRIBUTE) < 2) return;
    advance(player, STAGE_CRASH_GORILLAS);
    cave.clear(player);
    play(player, GLOUGH_CAVERN_ID, "chapter-v-after-defeating-all-the-gorillas");
  }

  // ==========================================================================
  // Login
  // ==========================================================================

  function handleLogin({ player }) {
    syncSideVarps(player);
    ensureAwowogei(player);
    // The peaceful Kob or Keef stays hidden during his challenge, so the one who fights has to be there.
    if (stageOf(player) === STAGE_KOB_CHALLENGE) spawnKob(player);
    if (stageOf(player) === STAGE_KEEF_CHALLENGE) spawnKeef(player);
    if (inLab(player)) {
      if (stageOf(player) === STAGE_GARKOR_LAB) spawnStuntedGorilla(player);
      if (stageOf(player) === STAGE_LAB_ARRIVED) spawnLabGorillas(player);
    }
  }

  /** The player's own spawns leave with them; the next login has a new Player and spawns its own. */
  function handleLogout({ player }) {
    nieve.dismiss(player);
    const state = npcs.get(player);
    if (!state) return;
    npcs.delete(player);
    for (const npc of [state.kruk, state.awowogei, state.kob, state.keef, state.mount, ...state.lab, ...state.stronghold]) {
      if (npc) api.removeNpc(npc);
    }
  }

  function handleQuestCompleted({ player, key }) {
    if (key === "monkey_madness_ii") releaseAwowogei(player);
  }

  /** Another path changed the stage (::quest, a quest pack): keep the side varbits with it. */
  function handleStageChanged({ player, key }) {
    if (key === "monkey_madness_ii" && player) syncSideVarps(player);
  }

  // ==========================================================================
  // Rewards and journal
  // ==========================================================================

  function grantReward(player) {
    const skills = player.getSkillManager();
    skills.addExperiences(Skill.SLAYER, 80000);
    skills.addExperiences(Skill.AGILITY, 60000);
    skills.addExperiences(Skill.THIEVING, 50000);
    skills.addExperiences(Skill.HUNTER, 50000);
    giveOrDrop(player, ROYAL_SEED_POD_ITEM);
  }

  /** Reward items go on the ground rather than into the void when the inventory is full. */
  function giveOrDrop(player, itemId, amount = 1) {
    if (player.getInventory().getFreeSlots() > 0) {
      addItem(player, itemId, amount);
      return;
    }
    api.getItemOnGroundManager()?.registerLocation(
      player, new Item(itemId, amount), player.getLocation()
    );
    player.sendMessage("You couldn't hold your reward, so it was left on the ground.");
  }

  function buildJournal(player, handle) {
    const stage = handle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>King Narnode asked me to track down Glough after he escaped the Stronghold.</str>",
        "<str>I decoded his note, followed him to Ape Atoll and foiled the monkeys' plans.</str>",
        "<str>Nieve and I defeated the mutated Glough above the Crash Site Caverns.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_ZOOKNOCK_SAVED) {
      return [
        "<str>Glough is defeated and his mutagen is corrupted.</str>",
        "",
        "I should report back to <col=800000>King Narnode</col> in the Grand Tree.",
      ];
    }
    if (stage >= STAGE_CRASH_GORILLAS) {
      return [
        "Nieve was killed when Glough consumed the mutagen.",
        "",
        "I must defeat <col=800000>Glough</col> in the caverns.",
      ];
    }
    if (stage >= STAGE_CRASH_ENTERED) {
      return [
        "I found the crash site cave. Gorillas swarm inside.",
        "",
        "I should clear a path to <col=800000>Glough</col>.",
      ];
    }
    if (stage >= STAGE_GARKOR_BREACH) {
      return [
        "<str>Glough's airship crashed north of the Stronghold.</str>",
        "",
        "I should enter the cavern to the north-east and find <col=800000>Glough</col>.",
      ];
    }
    if (stage >= STAGE_NIEVE_RECRUITED) {
      return [
        "Glough's airship is attacking the Stronghold!",
        "",
        "I must defeat the <col=800000>tortured gorillas</col> with Nieve.",
      ];
    }
    if (stage >= STAGE_KING_TOLD_2) {
      return [
        "<str>Garkor warned that Glough's airship is heading for the Stronghold.</str>",
        "",
        "I should warn <col=800000>King Narnode</col> and recruit <col=800000>Nieve</col>.",
      ];
    }
    if (stage >= STAGE_CH3_DONE) {
      return [
        "<str>Awowogei called off the attack and stripped Kruk of his rank.</str>",
        "",
        "I should get back to the <col=800000>Stronghold</col> and warn the king.",
      ];
    }
    if (stage >= STAGE_AWOWOGEI_TOLD) {
      return [
        "<str>I convinced the trolls and ogres to stay out of the alliance.</str>",
        "<str>I destroyed the airships and corrupted Glough's mutagen.</str>",
        "",
        "I should tell <col=800000>Garkor</col> the attack is called off... as Kruk.",
      ];
    }
    if (stage >= STAGE_GARKOR_AFTER_LAB) {
      return [
        "<str>I corrupted the mutagen in Glough's laboratory.</str>",
        "",
        "Disguised as <col=800000>Kruk</col>, I should tell <col=800000>Awowogei</col> that his plans have failed.",
      ];
    }
    if (stage >= STAGE_MUTAGEN_CORRUPTED) {
      return [
        "<str>I corrupted the mutagen in Glough's laboratory.</str>",
        "",
        "I should report back to <col=800000>Garkor</col>.",
      ];
    }
    if (stage >= STAGE_LAB_ARRIVED) {
      return [
        "<str>I entered Glough's secret laboratory beneath Kruk's dungeon.</str>",
        "",
        "Glough wants the <col=800000>tortured gorillas</col> caged; I must subdue them.",
      ];
    }
    if (stage >= STAGE_GARKOR_LAB) {
      return [
        "<str>I sabotaged the airship fleet.</str>",
        "",
        "Garkor says the secret weapon is in a cavern below <col=800000>Kruk's dungeon</col>.",
      ];
    }
    if (stage >= STAGE_SHIPS_SABOTAGED) {
      return [
        "<str>I planted charges on the airship platform but I am not sure it worked.</str>",
        "",
        "I should report back to <col=800000>Garkor</col>.",
      ];
    }
    if (stage >= STAGE_PLATFORM && platformRigged(player)) {
      return [
        "<str>I planted explosives all over the airship platform.</str>",
        "",
        "I should get back to the <col=800000>boat</col> and leave.",
      ];
    }
    if (stage >= STAGE_PLATFORM) {
      return [
        "<str>I reached the airship construction platform.</str>",
        "",
        "I need six <col=800000>satchels</col>, the explosive barrel and the six weak points.",
      ];
    }
    if (stage >= STAGE_GARKOR_PLATFORM) {
      return [
        "<str>Le Smith revealed the fleet is being built off Ape Atoll.</str>",
        "",
        "I should find the construction platform with the <col=800000>monkey boat guard</col>.",
      ];
    }
    if (stage >= STAGE_SMITH_TALKED) {
      return [
        "<str>Assistant Le Smith is on Ape Atoll's rooftops.</str>",
        "",
        "I found him and learned of the airship fleet.",
      ];
    }
    if (stage >= STAGE_SMITH_HUNT) {
      return [
        "<str>Kob and Keef agreed not to side with the monkeys.</str>",
        "",
        "I should find <col=800000>Assistant Le Smith</col> on Ape Atoll's rooftops.",
      ];
    }
    if (stage >= STAGE_KEEF_DEFEATED) {
      return [
        "<str>Kob called off the trolls.</str>",
        "<str>Keef called off the ogres.</str>",
        "",
        "I should report back to <col=800000>Garkor</col>.",
      ];
    }
    if (stage >= STAGE_KOB_DEFEATED) {
      return [
        "<str>Kob called off the trolls after I bested him.</str>",
        "",
        "The head of the Gu'Tanoth guard, <col=800000>Keef</col>, must be next.",
      ];
    }
    if (stage >= STAGE_CH2_DONE) {
      return [
        "<str>I found Kruk's lair and Zooknock made me his greegree.</str>",
        "<str>As Kruk I learned of a three-way assault on the mainland.</str>",
        "",
        "I must convince the <col=800000>trolls</col> and <col=800000>ogres</col> not to ally with the monkeys.",
      ];
    }
    if (stage >= STAGE_AWOWOGEI_AS_KRUK) {
      return [
        "<str>Disguised as Kruk, I learned the monkeys' battle plans.</str>",
        "",
        "I should report to <col=800000>Garkor</col>.",
      ];
    }
    if (stage >= STAGE_GREE_GREE) {
      return [
        "<str>Zooknock turned Kruk's remains into a Kruk monkey greegree.</str>",
        "",
        "Disguised as <col=800000>Kruk</col>, I should report to <col=800000>Awowogei</col>.",
      ];
    }
    if (stage >= STAGE_KRUK_KILLED) {
      return [
        "<str>I defeated Kruk and took his paw.</str>",
        "",
        "I must take the paw and a <col=800000>monkey talisman</col> to <col=800000>Zooknock</col>.",
      ];
    }
    if (stage >= STAGE_ARCHER_ASKED) {
      return [
        "<str>The monkey archer says Kruk has been slipping away down the western ramp.</str>",
        "",
        "I should follow the tracks to the <col=800000>trapdoor</col> in the jungle grass.",
      ];
    }
    if (stage >= STAGE_GARKOR_KRUK) {
      return [
        "<str>Awowogei will only talk to Kruk.</str>",
        "",
        "Garkor wants me to kill <col=800000>Kruk</col> and make a greegree from his remains.",
      ];
    }
    if (stage >= STAGE_AWOWOGEI_ASKED) {
      return [
        "<str>Awowogei dismissed me; I need to speak to Kruk first.</str>",
        "",
        "I should report to <col=800000>Garkor</col>.",
      ];
    }
    if (stage >= STAGE_GARKOR_BRIEFED) {
      return [
        "<str>Garkor sent me to find out what Awowogei is planning.</str>",
        "",
        "I should speak to <col=800000>King Awowogei</col>.",
      ];
    }
    if (stage >= STAGE_CH1_DONE) {
      return [
        "<str>I decoded Glough's note and tracked Le Smith's route to Ape Atoll.</str>",
        "",
        "I should report to <col=800000>Sergeant Garkor</col> on Ape Atoll.",
      ];
    }
    if (stage >= STAGE_AUGUSTE_ASKED) {
      return [
        "<str>Auguste told me Le Smith flew the balloon to Ape Atoll.</str>",
        "",
        "I should report to <col=800000>King Narnode</col> in the Grand Tree.",
      ];
    }
    if (stage >= STAGE_LORI_ASKED) {
      return [
        "<str>Assistant Lori said to speak to Auguste on Entrana.</str>",
        "",
        "I should find <col=800000>Auguste</col> and ask about Assistant Le Smith.",
      ];
    }
    if (stage >= STAGE_KING_TOLD) {
      return [
        "<str>Anita translated the note: Le Smith helped Glough escape.</str>",
        "",
        "King Narnode said <col=800000>Assistant Lori</col> may know more.",
      ];
    }
    if (stage >= STAGE_TRANSLATED) {
      return [
        "<str>The translation book was missing too many phrases.</str>",
        "<str>Anita translated the notes for me.</str>",
        "",
        "I should show <col=800000>King Narnode</col> the translated note.",
      ];
    }
    if (stage >= STAGE_NOTE_ATTEMPTED) {
      return [
        "<str>The translation book is missing phrases from the note.</str>",
        "",
        "I should ask <col=800000>Anita</col>, the book's author, to help.",
      ];
    }
    if (stage >= STAGE_BOOK_SHOWN) {
      return [
        "<str>I found a mysterious note in Glough's home.</str>",
        "<str>King Narnode gave me his translation book.</str>",
        "",
        "I should use the book on the <col=800000>note</col>.",
      ];
    }
    if (stage >= STAGE_DECRYPTED) {
      return [
        "<str>I decoded the note with lemon juice and a brush.</str>",
        "",
        "I should show the <col=800000>scrawled note</col> to King Narnode.",
      ];
    }
    if (stage >= STAGE_UPSTAIRS) {
      return [
        "<str>I searched the hidden floor of Glough's home.</str>",
        "",
        "I should decode the <col=800000>mysterious note</col> (lemon, candles, grapes, brush).",
      ];
    }
    if (stage >= STAGE_ANITA) {
      return [
        "<str>Anita heard whispering on an upper floor of Glough's home.</str>",
        "",
        "I should search the tree and the floor above.",
      ];
    }
    if (stage >= STAGE_HANDKERCHIEF) {
      return [
        "<str>I found an embroidered handkerchief in Glough's tree.</str>",
        "",
        "I should ask <col=800000>Anita</col> about it.",
      ];
    }
    if (stage >= STAGE_STARTED) {
      return [
        "<str>King Narnode asked me to find Glough, who has escaped.</str>",
        "",
        "I should search <col=800000>Glough's home</col> south-east of the Grand Tree.",
      ];
    }
    return [
      "I can start this quest by talking to <col=800000>King Narnode Shareen</col>",
      "in the <col=800000>Grand Tree</col>.",
      "",
      "I need to have completed Monkey Madness I, Enlightened Journey,",
      "The Eyes of Glouphrie, Troll Stronghold and Watchtower.",
    ];
  }

  // ==========================================================================
  // Wiring
  // ==========================================================================

  for (const attributeKey of PERSISTED_ATTRIBUTES) api.persistAttribute(attributeKey);
  api.persistAttribute(SCRAWLED_READ_ATTRIBUTE);

  quest = registerQuest(api, {
    combatNpcIds: () => [GLOUGH_DEMON_ID, LAB_GORILLA_ID, STRONGHOLD_GORILLA_ID, ...CRASH_TORTURED_IDS, ...CRASH_DEMONIC_IDS],
    key: "monkey_madness_ii",
    name: "Monkey Madness II",
    varpId: 1339,
    varbitId: VARBIT_MM2_PROGRESS,
    varbitValue: liveStage,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 4,
    xpRewards: [
      { skillId: Skill.SLAYER.getIndex(), amount: 80000, label: "Slayer" },
      { skillId: Skill.AGILITY.getIndex(), amount: 60000, label: "Agility" },
      { skillId: Skill.THIEVING.getIndex(), amount: 50000, label: "Thieving" },
      { skillId: Skill.HUNTER.getIndex(), amount: 50000, label: "Hunter" },
    ],
    // The seed pod is granted in grantReward (dropped if the inventory is full);
    // the scroll still shows it.
    scrollItemId: ROYAL_SEED_POD_ITEM,
    rewardItemLabel: "Royal seed pod",
    otherRewards: [
      "Duke's combat training (2 x 50,000 XP) on Ape Atoll",
      "Access to the Crash Site Cavern and demonic gorillas",
      "A gnome glider route to Ape Atoll",
    ],
    buildJournal,
    onReward: grantReward,
  });

    nieve = require("../monkeymadnessii/Nieve.MonkeyMadnessII").attach(api, {
      active: player => stageOf(player) === STAGE_NIEVE_RECRUITED,
      inside: inStronghold,
    });
  cave = require("../monkeymadnessii/Cave.MonkeyMadnessII").attach(api, {
    active: player => stageOf(player) === STAGE_CRASH_ENTERED,
    progress: player => ({ tortured: attribute(player, CRASH_TORTURED_ATTRIBUTE), demonic: attribute(player, CRASH_DEMONIC_ATTRIBUTE) }),
  });
  gloughEncounter = require("../monkeymadnessii/Scene.MonkeyMadnessII").attach(api, { stageOf });

  dukeTraining = require("../monkeymadnessii/Training.MonkeyMadnessII")(api, {
    isComplete: player => quest.isComplete(player),
    experienceWithheld: player => quest.experienceWithheld(player),
  });

  api.onCustomEvent("ladders:climb", climbLabStairs);

  ride = require("../monkeymadnessii/Ride.MonkeyMadnessII").attach(api, {
    ridesInLab,
    finished: (player) => stageOf(player) >= STAGE_COMPLETE,
  });

  // On the stunted gorilla the player fights the tortured ones while still in Kruk's form.
  api.onCustomEvent("greegree:fights", (request) => {
    if (ridesInLab(request.player)) request.fights = true;
  });
  api.registerCombatEffectiveLevelModifier?.(gorillaLevel);
  api.registerMeleeDefenseModifier?.(gorillaDefence);

  platform.attach(api, { onCaught: caughtOnPlatform, onLeave: leavePlatform });

  require("../monkeymadnessii/Dungeon.MonkeyMadnessII").attach(api, {
    hasAccess: player => stageOf(player) >= STAGE_ARCHER_ASKED,
    entry: DUNGEON_ENTRY,
  });

  api.onCustomEvent("monkey-madness-ii:zooknock-ownership", answerZooknockOwnership);
  api.onNpcDialogueVariant(selectNarnodeVariant);
  api.onNpcInteraction(handleNpcInteraction);
  api.onObjectInteraction(handleObjectInteraction);
  api.onItemOnItem(handleItemOnItem);
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onItemOnNpc(handleItemOnNpc);
  api.onItemAction(handleItemAction);
  api.onNpcDeath(handleNpcDeath);
  api.onZoneEnter(CRASH_ZONE, handleCrashZone);
  api.onCustomEvent("adminpanel:teleport-destinations", describeTeleports);
  api.onCustomEvent("loc-teleports:arrived", handleRecordedCavernArrival);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("quest:completed", handleQuestCompleted);
  api.onCustomEvent("quest:stage-changed", handleStageChanged);
  api.onCustomEvent("npc-dialogue:action", handleDialogueAction);
  api.onCustomEvent("npc-dialogue:choice", handleDialogueChoice);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
};
