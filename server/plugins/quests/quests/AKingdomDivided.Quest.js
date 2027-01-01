/**
 * A Kingdom Divided (members).
 *
 * The words come from the "A Kingdom Divided" transcript page plus the
 * "Commander Fullore" and "Asteros Arceuus" pages; this plugin supplies the
 * per-stage variant selectors for the story NPCs, the prose-condition answers,
 * the object/NPC puzzles across the kingdom, the fights, the rewards and the
 * post-quest unlocks (Book of the Dead, antique lamps, Kourend Castle respawn
 * and the Arceuus spellbook flag).
 *
 * Stage (varbit 12296 "akd", varp 3063 bits 0-8). The values below are not
 * invented: every threshold was read out of this cache's own multi-loc and
 * NPC transform tables for varbit 12296, so the client resolves the correct
 * furniture/NPC states:
 *   1  Martin accepted the investigation
 *   10 searching Councillor Hughes' house (furniture interactive at 10 only)
 *   11 told Fullore about the Deeper Lode
 *   12 Fuggy names Veos' ship
 *   18 the Judge of Yama fight (re-entry portal live at 18)
 *   22 Judge defeated; the meeting with Councillor Andrews plays (a meeting cut short plays again on talking to Fullore)
 *   24 the meeting seen to its end; Fullore outside Kourend Castle
 *   25 spoke Fullore outside; find Martin
 *   30 Library Historical Archive (Istoria distracted 30-32)
 *   32 the display case's key stolen from Istoria
 *   34 Rose's diary taken (display empty 34-35)
 *   35 Martin hands over Rose's note
 *   36 Rose's note read
 *   42 Forthos Ruins (stone piles 42-48); 44 talked to Martin there, 46 vines cut, 48 panel checked
 *   50 Forthos panel open (open 50-54)
 *   52 second note taken; go to the Settlement Ruins
 *   56 Settlement Ruins (panel op 52-63)
 *   60 ice chunk meltable (60-61)
 *   62 cold key taken
 *   64 Settlement panel open (64-68)
 *   66 The Legless Faun (panel op 66-73)
 *   70 statues phase (pillar/battlement 70-78)
 *   72 the panel's order read; 74 statues pressed, final note / Martin's arrest
 *   76 Martin arrested, final note unread
 *   78 the shack's hidden trapdoor opens (78 only)
 *   82 Rose found in the basement (bed named 82-106)
 *   84 Orson revealed; go to Molch (Orson 84-104)
 *   88 lizardman egg searchable (88-90, Kaht gone at 95+)
 *   92 damp key taken
 *   93 temple door (closed-with-key 84-92; open 83/93)
 *   94 temple door unlocked (Xamphur's lair)
 *   96 in the laboratory's entrance
 *   98 through its gate: the voices
 *   100 met Xamphur: the door leads straight to the fight
 *   102 knocked out; the lizardmen come for the body
 *   104 research table searchable (104-106)
 *   108 Fullore at the shack; gather the five Houses
 *   110 the five leaders' halls (Lord meeting variants)
 *   119 Xeric's Lookout trapdoor open
 *   122 the leaders gathered at the lookout (122-144)
 *   145 Rose's Accord; the protest is over
 *   146 the Council arrested (Andrews/Unkar jailed 146-150)
 *   148 coronation (the royal family appears at 148+)
 *   150 complete (Asteros' AKD dialogue and 11138 spawn at 148+)
 *
 * Requirements (wiki): The Depths of Despair, The Queen of Thieves, The
 * Ascent of Arceuus, The Forsaken Tower and Tale of the Righteous complete
 * (Client of Kourend and X Marks the Spot are implied), plus 54 Agility,
 * 52 Thieving, 52 Woodcutting, 50 Herblore, 42 Mining, 38 Crafting and 35
 * Magic, all not boostable.
 *
 * Rewards (wiki): 2 Quest points, the Book of the Dead, two antique lamps
 * (10,000 XP to any skill level 40+; one if the Architectural Alliance lamp
 * was claimed before the 2024 favour removal), the Kourend Castle respawn
 * point via Asteros Arceuus, 24 new Arceuus spellbook spells and the ability
 * to fight Yama.
 *
 * Post-quest unlocks: the Book of the Dead (25818) is what the Arceuus thrall
 * spells require, so granting it is the whole unlock; the lamps open the
 * xpreward interface with minLevel 40 and a flat 10,000 XP; Asteros (11138)
 * offers the Kourend respawn, which this plugin honours in onPlayerDeath; and
 * varbit 9631 "arceuus_spellbook_unlocked" is set on completion. There is no
 * active Arceuus quest gate in this server (the spells were deliberately
 * ungated in commit 77809f79), so nothing needed removing.
 *
 * Gaps / approximations (see also the final report):
 *  - Cutscenes play over their transcript dialogues inside QuestScenes, from the
 *    two rsprox.com rev 243 recordings (`832babad...` ticks 2038-3162: Kingstown,
 *    the Fuggy earthquake, the Port confrontation; `9405d683...`: the Andrews
 *    meeting, Fullore heading back into the castle, Martin's arrest, the Sleeping
 *    Princess, the Disciples of Yama's sleep, the lookout meeting, Rose's Accord,
 *    the Council's arrest and the coronation). The Judge's fight plays on the pier
 *    as recorded (akd/Judge.AKingdomDivided.js) and Xamphur's in a copy of the lab
 *    as recorded (akd/Xamphur.AKingdomDivided.js). Every scene ends through
 *    Scenes.end (fade, busy, camera, controls, tabs) on its end step, on a closed
 *    chat, on death or on logout (which saves the player at the scene's way out).
 *    Ours: the live scenes are instance copies and these are plain scenes on the
 *    real tiles, so tiles and cameras follow the recordings' relative layouts; the
 *    coronation's thrown knife is one projectile packet; the Royal Accord dummy on
 *    the lookout table and the protestors' emotes are not reproduced; the world
 *    Fullore outside the castle is shared, so she is hidden only by the scene.
 *  - Hughes house clues: the receipt is in akd_hughes_drawers_3, the drawers by the
 *    bedroom door (Wiki; 832babad tick 2215), and the other two drawers hold nothing;
 *    the skeleton's Bone is by elimination from the Wiki's clue list. Ours (no
 *    source found: the Wiki item pages say only "searching the house", Quest Helper
 *    has only the drawers, and the cache locs carry no clue transforms): the
 *    order-form/confirmation cabinet split and the bath/desk/dresser/wardrobe items.
 *  - Yama: implemented in plugins/bosses/Yama.plugin.js; entering the domain asks
 *    quest:is-complete for a_kingdom_divided (yama/Domain.Yama.js canEnter), which
 *    QuestRuntime answers from this quest's completion stage.
 *  - The Architectural Alliance miniquest has no plugin here (only league-deed
 *    references), so both lamps are always claimable; the wiki's one-lamp exception
 *    cannot trigger.
 */
const { rewardSlot } = require("../../interface/RewardItem");

module.exports = function registerAKingdomDividedQuest(api) {
  const {
    Location,
    Skill,
    ItemIdentifiers,
    NpcIdentifiers,
    ObjectIdentifiers,
    GameObject,
    ObjectManager,
    PrayerHandler,
    DialogueChainBuilder,
    ItemStatementDialogue,
    ActionDialogue,
    Animation,
    Graphic,
  } = api.core;
  const { registerQuest, refreshQuestList, startTranscript } = require("../QuestRuntime");
  const { talkMaySetOff } = require("../../world/LastClick");
  const CameraShake = require("../../interface/CameraShake.plugin");
  const { memoirPageLost } = require("../OwnedItems.Quests");
  const SCENE_EXIT_ATTRIBUTE = "quest.a_kingdom_divided.judge-exit";
  const { cinematicState, createQuestScenes, holdSceneClicks } = require("../QuestScenes");
  const Scenes = createQuestScenes(api, { recoveryAttribute: SCENE_EXIT_ATTRIBUTE });
  const VARBIT_BUSY = 12393;
  const FUNERAL_ACTION = "WVk15p";
  /** The meeting with Councillor Andrews, which follows the Judge's death (beginAndrews). */
  const ANDREWS_MEETING = "kourend-s-last-princess-meeting-with-councillor-andrews";
  const FUNERAL_END = "tWEgbY";
  const FULLORE_RETURN = "fullore-return";
  const returningToFullore = (player) => Scenes.get(player)?.name === FULLORE_RETURN;
  /** The transcript-driven cutscenes (header): their world clicks, Escape and tab clicks are held while they play. */
  const KINGSTOWN_SCENE = "kingstown";
  const PORT_SCENE = "port";
  const ANDREWS_SCENE = "andrews";
  const ARREST_SCENE = "arrest";
  const PRINCESS_SCENE = "sleeping-princess";
  const LOOKOUT_SCENE = "lookout";
  const ACCORD_SCENE = "accord";
  const COUNCIL_SCENE = "council";
  const CORONATION_SCENE = "coronation";
  const FULLORE_LEAVES_SCENE = "fullore-leaves";
  const FULLORE_LEAVES_BOX = "qknJkn-box";
  const WIPE_SCENE = "disciples-wipe";
  const HELD_SCENES = new Set([KINGSTOWN_SCENE, PORT_SCENE, ANDREWS_SCENE, ARREST_SCENE, LOOKOUT_SCENE, ACCORD_SCENE, COUNCIL_SCENE, CORONATION_SCENE, WIPE_SCENE]);
  const CUTSCENE_SCENES = new Set([...HELD_SCENES, PRINCESS_SCENE, FULLORE_LEAVES_SCENE]);
  const cutsceneOf = (player) => { const scene = Scenes.get(player); return scene && CUTSCENE_SCENES.has(scene.name) ? scene : null; };
  const inCutscene = (player) => HELD_SCENES.has(Scenes.get(player)?.name);

  const PAGE = "A Kingdom Divided";
  const FULLORE_PAGE = "Commander Fullore";
  const ASTEROS_PAGE = "Asteros Arceuus";
  const VARBIT_DISPOSITION_ADDED = 7917; // kourend_diary_arc_teleport, set as A Dark Disposition goes into the book

  // Varbit 12296 "akd" (varp 3063, bits 0-8); the stage map above is its real
  // threshold table from the cache's multi-loc/NPC transforms.
  const VARP_AKD = 3063;
  const VARBIT_STAGE = 12296;
  const VARBIT_DEMON_FOUND = 12297;
  const VARBIT_HUGHES_RECEIPT = 12298;
  const VARBIT_HUGHES_CONFIRMATION = 12299;
  const VARBIT_HUGHES_MAP = 12300;
  const VARBIT_HUGHES_ORDER = 12301;
  const VARBIT_TOMAS_LIE = 12302;
  // Cache NPC transforms these varbits read: 12144 "tomas_lawry_location"
  // moves Tomas Lawry to the castle for the investigation, 12145
  // "piscquest_queen_vis" unmaskes the Queen of Thieves as Lady Shauna.
  const VARBIT_TOMAS_LOCATION = 12144;
  const QUEEN_OF_THIEVES_COMPLETE_STAGE = 11; // that quest's saved completion stage
  const VARBIT_QUEEN_VISIBLE = 12145;
  const VARBIT_ORSON_LOOKOUT = 12311;
  const VARBIT_PISCARILIUS_HELPED = 12318; // bits 8-11
  const VARBIT_ARCEUUS_HELPED = 12319; // bits 12-15
  const VARBIT_LOVAKENGJ_HELPED = 12320; // bits 16-20
  const VARBIT_HOSIDIUS_HELPED = 12321; // bits 21-24
  const VARBIT_SHAYZIEN_HELPED = 12322; // bits 25-28
  const VARBIT_ARCEUUS_SPELLBOOK_UNLOCKED = 9631; // varp 2071 bit 17

  const STAGE_STARTED = 1;
  const STAGE_HOUSE = 10;
  const STAGE_FULLORE_KINGSTOWN = 11;
  const STAGE_FUGGY = 12;
  const STAGE_JUDGE = 18;
  // The Judge is dead, the meeting with Councillor Andrews not yet seen through: 22 as it starts, 24 as it ends
  // (9405d683 ticks 4181 and 4298). A meeting cut short (logout, death, teleport) plays again from here.
  const STAGE_JUDGE_KILLED = 22;
  const STAGE_JUDGE_DEAD = 24;
  const STAGE_FULLORE_OUTSIDE = 25;
  const STAGE_ARCHIVE = 30;
  const STAGE_DIARY = 34;
  const STAGE_NOTE = 35;
  const STAGE_NOTE_READ = 36;
  const STAGE_FORTHOS = 42;
  const STAGE_FORTHOS_SEARCH = 44;
  const STAGE_FORTHOS_NOTE = 52;
  const STAGE_SETTLEMENT = 56;
  const STAGE_ASSASSIN = 57;
  const STAGE_ASSASSIN_DEAD = 58;
  const STAGE_ICE = 60;
  const STAGE_COLD_KEY = 62;
  const STAGE_SETTLEMENT_PANEL = 64;
  const STAGE_SETTLEMENT_DONE = 65;
  const STAGE_FAUN = 66;
  const STAGE_FAUN_TALK = 67;
  const STAGE_FAUN_PANEL = 70;
  const STAGE_FAUN_ORDER_READ = 72;
  const STAGE_FAUN_STATUES = 74;
  const STAGE_MARTIN_ARRESTED = 76;
  const STAGE_SHACK = 78;
  const STAGE_BASEMENT = 82;
  const STAGE_ORSON = 84;
  const STAGE_EGG = 88;
  const STAGE_EGG_TAKEN = 90;
  const STAGE_KEY = 92;
  const STAGE_XAMPHUR = 94;
  const STAGE_LAB_ENTERED = 96;
  const STAGE_LAB_GATE = 98;
  const STAGE_XAMPHUR_MET = 100;
  const STAGE_KNOCKED_OUT = 102;
  const STAGE_TABLE = 104;
  const STAGE_NOTES_READ = 106;
  const STAGE_FUNERAL = 108;
  const STAGE_HOUSES = 110;
  const STAGE_LOOKOUT = 119;
  const STAGE_MEETING = 122;
  // The cache's 12296 transform tables put the leaders/Fullore at Xeric's
  // Lookout for 122-134 and 138-144, so the accord basement scene (the
  // "Rose's Accord" cutscene and the Hosidius/Fullore talks) is stage 138.
  const STAGE_ACCORD = 138;
  const STAGE_ARREST = 146;
  const STAGE_CORONATION = 148;
  const STAGE_COMPLETE = 150;
  /**
   * Varbit 12296 only holds even values. These durable stages are sent as the value live has at that point (rsprox.com
   * 832babad1e2b4c2d95c87d16d32050e7 for 2-18, 9405d6837b8244138374f753124a1f84 for 18-150). Every other stage is sent as it is.
   */
  const NATIVE_STAGES = new Map([
    [STAGE_STARTED, 4], // talk to Commander Fullore
    [STAGE_FULLORE_KINGSTOWN, 10], // on to the pub in Lovakengj; live has no such stage: 12, where Herbert replaces Veos, comes when Fuggy talks
    [STAGE_FUGGY, 14], // talk to Cabin Boy Herbert
    [STAGE_FULLORE_OUTSIDE, 26], // talk to Martin again
    [STAGE_NOTE, 38], // read Rose's note
    [STAGE_NOTE_READ, 40], // talk to Martin about it
    [STAGE_SETTLEMENT, 54], // off to the Settlement Ruins; Martin is there from 52, and in Hosidius until 54
    [STAGE_ASSASSIN, 56], // the assassin at the Settlement Ruins
    [STAGE_SETTLEMENT_DONE, 66], // talk to Martin at the Settlement Ruins
    [STAGE_FAUN, 68], // meet Martin at The Legless Faun
    [STAGE_FAUN_TALK, 68],
    [STAGE_BASEMENT, 80], // in the shack's basement; 82 comes when Rose has been found
    [STAGE_LOOKOUT, 120], // talk to Commander Fullore at Xeric's Lookout
  ]);

  const AGILITY_REQUIREMENT = 54;
  const THIEVING_REQUIREMENT = 52;
  const WOODCUTTING_REQUIREMENT = 52;
  const HERBLORE_REQUIREMENT = 50;
  const MINING_REQUIREMENT = 42;
  const CRAFTING_REQUIREMENT = 38;
  const MAGIC_REQUIREMENT = 35;
  const LAMP_MIN_LEVEL = 40;
  const LAMP_XP = 10_000;
  const LAMP_CLAIMS = 2;

  const REQUIRED_QUESTS = [
    ["the_depths_of_despair", "The Depths of Despair"],
    ["the_queen_of_thieves", "The Queen of Thieves"],
    ["the_ascent_of_arceuus", "The Ascent of Arceuus"],
    ["the_forsaken_tower", "The Forsaken Tower"],
    ["tale_of_the_righteous", "Tale of the Righteous"],
  ];

  // NPC ids. Most are spawned by the world; the story variants the world does
  // not place are spawned owner-only by this plugin.
  const MARTIN_STORY_IDS = new Set([
    NpcIdentifiers.MARTIN_HOLT, // 10890 castle/Settlement/Faun spawns
    NpcIdentifiers.MARTIN_HOLT_2, // 10891
    NpcIdentifiers.MARTIN_HOLT_3, // 10892 prison
    NpcIdentifiers.MARTIN_HOLT_4, // 10893
    NpcIdentifiers.MARTIN_HOLT_5, // 10894
    NpcIdentifiers.MARTIN_HOLT_6, // 10895
    7609, // world spawn at the Forthos Ruins
    7017, // world spawn at the Kingstown protest platform
  ]);
  const FULLORE_STORY_IDS = new Set([
    NpcIdentifiers.COMMANDER_FULLORE, // 10922
    NpcIdentifiers.COMMANDER_FULLORE_2, // 10923
    11117, // world: castle ground floor
    11118, // world: Kingstown (Hughes house)
    11119, // world: Port Piscarilius docks
    11120, // world: south of the castle
    11121, // world: the shack basement
    11122, // world: the shack (post-funeral)
    11123, // world: Xeric's Lookout
  ]);
  const TOMAS_IDS = new Set([7904, NpcIdentifiers.TOMAS_LAWRY_2, NpcIdentifiers.TOMAS_LAWRY_3, 10930, 7926, 7927]);
  const FUGGY_ID = NpcIdentifiers.FUGGY; // 7090
  const HERBERT_IDS = new Set([
    NpcIdentifiers.CABIN_BOY_HERBERT, // 10932
    NpcIdentifiers.CABIN_BOY_HERBERT_2, // 10933
    NpcIdentifiers.CABIN_BOY_HERBERT_3, // 10934
    11125,
    11126,
    11127,
  ]);
  const ARCHEIO_ID = NpcIdentifiers.ARCHEIO; // 7614
  const ISTORIA_IDS = new Set([NpcIdentifiers.ISTORIA, NpcIdentifiers.ISTORIA_2, 11151]);
  const ORSON_IDS = new Set([NpcIdentifiers.COUNCILLOR_ORSON, 11128]);
  const KAHT_ID = 11039;
  const KAHT_IDS = new Set([KAHT_ID, 11149]);
  // 7669 transforms on varbit 16284 to the 14186/14187 story variants.
  const DISCIPLE_OF_YAMA_IDS = new Set([7669, 7670, 14186, 14187]);
  const TASAKAAL_IDS = new Set([8602, 8603, 8604]);
  const MORI_IDS = new Set([NpcIdentifiers.MORI, NpcIdentifiers.MORI_2, 8501, 8502]);
  const JORRA_IDS = new Set([11037, 11141, 11147]);
  const PHILEAS_IDS = new Set([7999, 10990, 10991]);
  const LORD_TROBIN_IDS = new Set([8504, 8505, 10961, 10962, 11132]);
  const LORD_KANDUR_IDS = new Set([10966, 10967, 10968, 10969, 10970, 10971, 11033, 11134, 11143]);
  const LADY_VULCANA_IDS = new Set([10972, 10973, 11035, 11135]);
  const LADY_SHAUNA_IDS = new Set([7908, 7909, 10974, 10975, 11136]);
  const LORD_SHIRO_IDS = new Set([10963, 10964, 10965, 11038, 11133, 11148]);
  const ASTEROS_IDS = new Set([10889, 10978, 10979, 11138]);
  const JUDGE_OF_YAMA_NPC_ID = 10938;
  const ASSASSIN_SETTLEMENT_ID = 10940;
  const ASSASSIN_SHAYZIEN_ID = 10941;
  const XAMPHUR_ID = 10955;
  const BARBARIAN_WARLORD_ID = 10989;
  // Wiki (Protection prayers; Xamphur; Judge of Yama (A Kingdom Divided)): Xamphur uses Protect from
  // Magic and the Judge Protect from Missiles and Magic "simultaneously", with no switch. The cache agrees:
  // their combat ids carry those overheads (headicons_prayer 2 and 6), which the client draws itself.
  const BOSS_PROTECTION_PRAYERS = new Map([
    [XAMPHUR_ID, ["PROTECT_FROM_MAGIC"]],
    [JUDGE_OF_YAMA_NPC_ID, ["PROTECT_FROM_MISSILES", "PROTECT_FROM_MAGIC"]],
  ]);
  const LIZARDMAN_BRUTE_QUEST_ID = 10947;
  const ICE_CHUNKS_IDS = new Set([11028, 11029, 11030, 11031, 11142]);
  // The cutscene-only forms the recordings spawn (npc.akd_*_cutscene); names are the cache's.
  const CUTSCENE_TOMAS_ID = NpcIdentifiers.TOMAS_LAWRY_2; // 10928 akd_tomas_lawry_cutscene
  const CUTSCENE_TOMAS_BIG_ID = NpcIdentifiers.TOMAS_LAWRY_3; // 10929 akd_tomas_lawry_cutscene_size2
  const CUTSCENE_GINEA_ID = NpcIdentifiers.CAPTAIN_GINEA_2; // 10931 akd_ginea_cutscene
  const CUTSCENE_SOPHIA_ID = NpcIdentifiers.SOPHIA_HUGHES_2; // 10935 akd_sophia_hughes_cutscene
  const CUTSCENE_JUDGE_ID = NpcIdentifiers.JUDGE_OF_YAMA; // 10936 akd_judge_of_yama_cutscene
  const CUTSCENE_MAN_ID = NpcIdentifiers.MAN_36; // 10945 akd_councillor_orson_cutscene_anon
  const CUTSCENE_ORSON_ID = NpcIdentifiers.COUNCILLOR_ORSON_2; // 10944 akd_councillor_orson_cutscene
  const CUTSCENE_ORSON_BODY_ID = 10946; // akd_councillor_orson_cutscene_floor
  const CUTSCENE_MARTIN_ID = NpcIdentifiers.MARTIN_HOLT_5; // 10894 akd_martin_holt_cutscene
  const CUTSCENE_MARTIN_BIG_ID = NpcIdentifiers.MARTIN_HOLT_6; // 10895 akd_martin_holt_cutscene_size2
  const CUTSCENE_GUARD_ID = NpcIdentifiers.GUARD_125; // 10913 akd_guard_cutscene
  const CUTSCENE_GUARD_2_ID = NpcIdentifiers.GUARD_126; // 10914 akd_guard_2_cutscene
  const CUTSCENE_GUARD_ALT_ID = NpcIdentifiers.GUARD_129; // 10917 akd_guard_cutscene_alt
  const CUTSCENE_GUARD_2_ALT_ID = NpcIdentifiers.GUARD_132; // 10920 akd_guard_4_cutscene_alt
  const CUTSCENE_ROYAL_GUARD_ID = NpcIdentifiers.ROYAL_GUARD_3; // 10924 kourend_royal_guard_male_cutscene
  const CUTSCENE_ROYAL_GUARD_2_ID = NpcIdentifiers.ROYAL_GUARD_4; // 10925 kourend_royal_guard_female_cutscene
  const CUTSCENE_ANDREWS_ID = NpcIdentifiers.COUNCILLOR_ANDREWS; // 10926 akd_councillor_andrews_cutscene
  const CUTSCENE_UNKAR_ID = NpcIdentifiers.COUNCILLOR_UNKAR; // 10960 akd_councillor_unkar_cutscene
  const CUTSCENE_TROBIN_ID = NpcIdentifiers.LORD_TROBIN_ARCEUUS_3; // 10961 akd_trobin_arceuus_cutscene
  const CUTSCENE_SHIRO_ID = NpcIdentifiers.LORD_SHIRO_SHAYZIEN; // 10963 akd_shiro_shayzien_cutscene
  const CUTSCENE_SHIRO_BIG_ID = NpcIdentifiers.LORD_SHIRO_SHAYZIEN_2; // 10964 akd_shiro_shayzien_cutscene_size2
  const CUTSCENE_KANDUR_ID = NpcIdentifiers.LORD_KANDUR_HOSIDIUS; // 10966 akd_kandur_hosidius_cutscene
  const CUTSCENE_KANDUR_BIG_ID = NpcIdentifiers.LORD_KANDUR_HOSIDIUS_2; // 10970 akd_kandur_hosidius_cutscene_size2
  const CUTSCENE_VULCANA_ID = NpcIdentifiers.LADY_VULCANA_LOVAKENGJ; // 10972 akd_vulcana_lovakengj_cutscene
  const CUTSCENE_SHAUNA_ID = NpcIdentifiers.LADY_SHAUNA_PISCARILIUS_2; // 10974 akd_shauna_piscarilius_cutscene
  const CUTSCENE_KING_ID = NpcIdentifiers.KING_KANDUR_HOSIDIUS; // 10967 akd_kandur_hosidius_king_cutscene
  const CUTSCENE_KING_BIG_ID = NpcIdentifiers.KING_KANDUR_HOSIDIUS_2; // 10968 akd_kandur_hosidius_king_cutscene_size3
  const CUTSCENE_KING_DOWN_ID = NpcIdentifiers.KING_KANDUR_HOSIDIUS_3; // 10969 akd_kandur_hosidius_king_cutscene_size3_alt
  const CUTSCENE_ASSASSIN_ID = NpcIdentifiers.ASSASSIN_4; // 10942 akd_assassin_cutscene
  const CUTSCENE_ZYANYI_ID = NpcIdentifiers.QUEEN_ZYANYI_ARKAN; // 11012 akd_zyanyi_arkan_cutscene
  const CUTSCENE_KUALTI_IDS = [11013, 11014, 11015, 11016, 11017, 11018]; // akd_kualti_*_cutscene
  const CUTSCENE_RACHELLE_ID = NpcIdentifiers.CAPTAIN_RACHELLE_2; // 10992 akd_rachelle_cutscene
  const CASTLE_PROTESTER_FIRST_ID = 10993; // akd_castle_protester_1 .. akd_castle_protester_16 (11008)
  const CASTLE_PROTESTER_COUNT = 16;

  // Items.
  const RECEIPT_ITEM_ID = ItemIdentifiers.RECEIPT_2; // 25793
  const BONE_ITEM_ID = 25794; // akd_hughes_bone
  const ROSE_ITEM_ID = ItemIdentifiers.ROSE; // 25795
  const DELIVERY_CONFIRMATION_ITEM_ID = ItemIdentifiers.DELIVERY_CONFIRMATION; // 25796
  const ORDER_FORM_ITEM_ID = ItemIdentifiers.ORDER_FORM; // 25797
  const DEMONIC_INCANTATIONS_ITEM_ID = ItemIdentifiers.DEMONIC_INCANTATIONS; // 25798
  const BLOODY_KNIFE_ITEM_ID = ItemIdentifiers.BLOODY_KNIFE; // 25799
  const CULTIST_ROBE_ITEM_ID = ItemIdentifiers.CULTIST_ROBE; // 25800
  const KOUREND_MAP_ITEM_ID = ItemIdentifiers.KOUREND_MAP; // 25801
  const ROSES_DIARY_ITEM_ID = ItemIdentifiers.ROSES_DIARY; // 25802
  const BLUISH_KEY_ITEM_ID = ItemIdentifiers.BLUISH_KEY; // 25803
  const COLD_KEY_ITEM_ID = ItemIdentifiers.COLD_KEY; // 25804
  const ROSE_NOTE_ITEM_IDS = [
    ItemIdentifiers.ROSES_NOTE, // 25805
    ItemIdentifiers.ROSES_NOTE_2, // 25806
    ItemIdentifiers.ROSES_NOTE_3, // 25807
    ItemIdentifiers.ROSES_NOTE_4, // 25808
  ];
  const LIZARDMAN_EGG_ITEM_ID = ItemIdentifiers.LIZARDMAN_EGG; // 25809
  const DAMP_KEY_ITEM_ID = ItemIdentifiers.DAMP_KEY; // 25810
  const BROKEN_REDIRECTOR_ITEM_ID = ItemIdentifiers.BROKEN_REDIRECTOR; // 25811
  const SULPHUR_POTION_ITEM_ID = ItemIdentifiers.SULPHUR_POTION; // 25812
  const SHIELDING_POTION_ITEM_ID = ItemIdentifiers.SHIELDING_POTION; // 25813
  const DECLARATION_ITEM_ID = ItemIdentifiers.DECLARATION; // 25814
  const DARK_NULLIFIER_ITEM_ID = ItemIdentifiers.DARK_NULLIFIER; // 25815
  const SHAYZIEN_JOURNAL_ITEM_ID = ItemIdentifiers.SHAYZIEN_JOURNAL; // 25816
  const BOOK_OF_THE_DEAD_ITEM_ID = ItemIdentifiers.BOOK_OF_THE_DEAD; // 25818
  const ANTIQUE_LAMP_ITEM_ID = ItemIdentifiers.ANTIQUE_LAMP_24; // 25820
  const RESEARCH_NOTES_ITEM_ID = ItemIdentifiers.RESEARCH_NOTES_2; // 25824
  const TATTY_NOTE_ITEM_ID = ItemIdentifiers.TATTY_NOTE; // 23007
  /** Note interface 291, line1-line12 (rsprox 243/970867 tick 6830). */
  const TATTY_NOTE_LINES = [
    "Rose", "",
    "I don't know if you'll ever be in a position where you",
    "can read this. However, if you do, I want you to know",
    "that I'm sorry. I once believed that the choice between",
    "right and wrong was a clear one. I now know that is",
    "not the case. I never wanted to hurt you, but I did",
    "what I did for a reason. To have chosen otherwise could",
    "have hurt thousands. I hope one day you will",
    "understand.", "", "L.O.",
  ];
  const VOLCANIC_SULPHUR_ITEM_ID = ItemIdentifiers.VOLCANIC_SULPHUR;
  const DEFENCE_POTION_IDS = [
    ItemIdentifiers.DEFENCE_POTION_4_, // 2432 (4)
    ItemIdentifiers.DEFENCE_POTION_3_, // 133 (3)
    ItemIdentifiers.DEFENCE_POTION_2_, // 135 (2)
    ItemIdentifiers.DEFENCE_POTION_1_, // 137 (1)
  ];
  const MOLTEN_GLASS_ITEM_ID = ItemIdentifiers.MOLTEN_GLASS;
  const DARK_ESSENCE_BLOCK_ITEM_ID = ItemIdentifiers.DARK_ESSENCE_BLOCK;

  // Object multi-loc parents, from this cache's map placements. The house uses
  // two parallel parent sets for the same furniture (the 4177x/4179x aliases at
  // the first-floor placements), so each entry carries the clue slot it shares.
  // Clue mapping: the receipt is in akd_hughes_drawers_3 (41798), "the drawers by the door to the
  // bedroom" (Wiki; recorded 832babad tick 2215); the other two drawers hold nothing. The skeleton's
  // bone is by elimination from the Wiki's clue list; the rest follow the clue varbits (Ours, see header).
  const HUGHES_OBJECTS = new Map([
    [42431, { slot: 0, item: ROSE_ITEM_ID, name: "the roses" }],
    [42432, { slot: 1, item: ORDER_FORM_ITEM_ID, name: "a cabinet", varbit: VARBIT_HUGHES_ORDER }],
    [41784, { slot: 1, item: ORDER_FORM_ITEM_ID, name: "a cabinet", varbit: VARBIT_HUGHES_ORDER }],
    [42433, { slot: 2, item: DELIVERY_CONFIRMATION_ITEM_ID, name: "a cabinet", varbit: VARBIT_HUGHES_CONFIRMATION }],
    [41785, { slot: 2, item: DELIVERY_CONFIRMATION_ITEM_ID, name: "a cabinet", varbit: VARBIT_HUGHES_CONFIRMATION }],
    [42434, { slot: 3, item: KOUREND_MAP_ITEM_ID, name: "the bath", varbit: VARBIT_HUGHES_MAP }],
    [42435, { slot: 4, item: DEMONIC_INCANTATIONS_ITEM_ID, name: "the desk", varbit: VARBIT_DEMON_FOUND }],
    [42436, { slot: 5, item: BLOODY_KNIFE_ITEM_ID, name: "the dresser" }],
    [42437, { slot: 6, item: CULTIST_ROBE_ITEM_ID, name: "the wardrobe" }],
    [41794, { slot: 6, item: CULTIST_ROBE_ITEM_ID, name: "the wardrobe" }],
    [42438, { slot: 11, item: null, name: "the drawers" }],
    [41797, { slot: 11, item: null, name: "the drawers" }],
    [41798, { slot: 7, item: RECEIPT_ITEM_ID, name: "the drawers" }],
    [42439, { slot: 8, item: null, name: "the bed" }],
    [42440, { slot: 9, item: null, name: "the table" }],
    [42441, { slot: 10, item: BONE_ITEM_ID, name: "the skeleton" }],
  ]);
  const HUGHES_DRAWERS_SLOT = 7;
  const HUGHES_JUDGE_PORTAL_ID = 42442; // (1823,3684,0) Port Piscarilius re-entry
  /** Where a logout or a death in the fight comes back to: the tile the recorded player clicked the portal from. */
  const JUDGE_EXIT = [1822, 3686, 0];
  const SETTLEMENT_PANEL_ID = 42447; // (1543,3892,0)
  const ROSE_BASEMENT_ENTRY_ID = 42456; // (1281,3763,0) shack crates/trapdoor
  const ROSE_BASEMENT_LADDER_ID = 41853; // basement exit ladder
  const SHACK_LANDING = { x: 1280, y: 3764, z: 0 };
  const UNLOCK_SOUND = 2419;
  const DOOR_SOUND = 54;
  const TEMPLE_DOOR_ID = 42459; // (1323,10080,0)
  const LIZARD_EGG_OBJECT_IDS = new Set([42460, 42461, 42462]); // correct/center/corner
  const LAB_DOORWAY_ID = 41872; // (3043,5894,0)
  const XAMPHUR_TABLE_ID = 42463; // (3031,5943,0)
  const XAMPHUR_TABLE_TILE = { x: 3031, y: 5943, z: 0 };
  const LOOKOUT_TRAPDOOR_ID = 42464; // (1590,3526,0)
  const LOOKOUT_LADDER_ID = 41917; // (1564,9949,0) lookout basement, back up
  // Where the two let the player out: rsprox 243/9405d683 ticks 10202 (down) and 10343 (up), with no message.
  const LOOKOUT_BASEMENT_TILE = { x: 1564, y: 9950, z: 0 };
  const LOOKOUT_TRAPDOOR_TILE = { x: 1590, y: 3527, z: 0 };
  const HOSIDIUS_OFFICE_ENTRY_ID = 42465; // (1809,3544,0) wine barrel
  const HOSIDIUS_OFFICE_CHEST_ID = 41931; // (1898,9957,0) Picklock
  const DOORS_OF_DINH_ID = ObjectIdentifiers.DOORS_OF_DINH; // 29322 (1627,3964,0)

  const HUGHES_HOUSE_ZONE = { minX: 1665, maxX: 1690, minY: 3672, maxY: 3690, levels: [0, 1, 2] };
  const FORTHOS_ZONE = { minX: 1660, maxX: 1690, minY: 3560, maxY: 3590, levels: [0] };
  const SETTLEMENT_ZONE = { minX: 1530, maxX: 1560, minY: 3880, maxY: 3905, levels: [0] };
  const FAUN_ZONE = { minX: 1760, maxX: 1780, minY: 3672, maxY: 3692, levels: [0, 1] };
  const SHACK_ZONE = { minX: 1270, maxX: 1290, minY: 3752, maxY: 3772, levels: [0] };
  const BASEMENT_ZONE = { minX: 1175, maxX: 1200, minY: 10255, maxY: 10275, levels: [0] };
  const TEMPLE_ZONE = { minX: 1310, maxX: 1345, minY: 10065, maxY: 10095, levels: [0] };
  const LAB_REGION = { minX: 3008, maxX: 3071, minY: 5888, maxY: 5951, levels: [0] };
  const LAB_ZONE = { minX: 3020, maxX: 3045, minY: 5930, maxY: 5960, levels: [0] };
  const BARBARIAN_CAMP_ZONE = { minX: 1565, maxX: 1595, minY: 9815, maxY: 9850, levels: [0] };
  const LOOKOUT_ZONE = { minX: 1580, maxX: 1600, minY: 3515, maxY: 3535, levels: [0, 1] };
  const LOOKOUT_BASEMENT_ZONE = { minX: 1555, maxX: 1580, minY: 9945, maxY: 9965, levels: [0] };
  const HOSIDIUS_OFFICE_ZONE = { minX: 1890, maxX: 1910, minY: 9948, maxY: 9965, levels: [0] };

  const HUGHES_HOUSE_TILE = { x: 1677, y: 3686, z: 0 };
  const BASEMENT_LANDING = { x: 1186, y: 10264, z: 0 };
  const XAMPHUR_LAB_TILE = { x: 3032, y: 5938, z: 0 };
  /** Outside the temple door. */
  const XAMPHUR_EXIT = [1323, 10079, 0];
  /** Where the Disciples leave the player asleep (recorded 9405d683 tick 13761). */
  const WIPE_TILE = [1449, 3630, 0];
  const KOUREND_CASTLE_RESPAWN = { x: 1634, y: 3679, z: 0 };

  const KANDUR_BASEMENT_TILE = { x: 1568, y: 9955, z: 0 };

  // Prose-condition step ids on the transcript pages.
  const NO_REQUIREMENTS_STEP_ID = "TSrl_5";
  const HAS_REQUIREMENTS_STEP_ID = "XbjdFE";
  const MEMOIR_USED_STEP_IDS = new Set(["_Vitw1", "UjYANw"]); // "has not used"
  const MEMOIR_UNUSED_STEP_IDS = new Set(["7v1NB0", "xgb3ZY"]); // "has used"
  const MORI_NO_MATERIALS_STEP_ID = "ljMJ1O";
  const MORI_HAS_MATERIALS_STEP_ID = "j5_KeL";

  // Text anchors for stage transitions the transcripts only narrate.
  const MARTIN_ARRESTS_TEXT = "Rose can take her rightful place on the throne.";
  const MARTIN_SPLIT_TEXT = "We should split up. The Council could be watching us";
  const FULLORE_DEED_LODE_TEXT = "It's the pub in Lovakengj, north west of here.";
  const FUGGY_SHIP_TEXT = "catching a ship at Port Piscarilius";
  const JUDGE_BEGIN_TEXT = "Now, in the name of Yama, let us begin.";
  const ACCORD_NAMED_TEXT = "I name this declaration Rose's Accord.";

  const RECRUITED_ATTRIBUTE = "quest.a_kingdom_divided.recruited";
  const HELPED_ATTRIBUTE = "quest.a_kingdom_divided.helped";
  const LAMPS_ATTRIBUTE = "quest.a_kingdom_divided.lamps-rubbed";
  const ASTEROS_MET_ATTRIBUTE = "quest.a_kingdom_divided.asteros-met";
  const RESPAWN_ATTRIBUTE = "quest.a_kingdom_divided.respawn";
  const FUNERAL_ATTRIBUTE = "quest.a_kingdom_divided.funeral";
  const EGG_SEARCHED_ATTRIBUTE = "quest.a_kingdom_divided.egg-searched";
  const JORRA_TASK_ATTRIBUTE = "quest.a_kingdom_divided.jorra-task";
  const JORRA_DONE_ATTRIBUTE = "quest.a_kingdom_divided.jorra-assassin-dead";
  const HERBERT_ASKED_ATTRIBUTE = "quest.a_kingdom_divided.herbert-asked";
  const FUGGY_TOLD_ATTRIBUTE = "quest.a_kingdom_divided.fuggy-told";
  const RECEIPT_READ_ATTRIBUTE = "quest.a_kingdom_divided.receipt-read";
  const TOMAS_MISLED_ATTRIBUTE = "quest.a_kingdom_divided.tomas-misled";
  const KAHT_ASKED_ATTRIBUTE = "quest.a_kingdom_divided.kaht-asked";
  const FORTHOS_NOTE_ATTRIBUTE = "quest.a_kingdom_divided.forthos-note-seen";
  const SETTLEMENT_NOTE_ATTRIBUTE = "quest.a_kingdom_divided.settlement-note-seen";
  const MARTIN_PRISON_ATTRIBUTE = "quest.a_kingdom_divided.martin-prison-told";
  const KANDUR_ACCORD_ATTRIBUTE = "quest.a_kingdom_divided.kandur-accord";
  const FULLORE_ACCORD_ATTRIBUTE = "quest.a_kingdom_divided.fullore-accord";
  const SHAUNA_ASKED_ATTRIBUTE = "quest.a_kingdom_divided.shauna-asked";

  const RESPAWN_KOUREND = "kourend";

  const RECRUITED_VARBITS = new Map([
    ["piscarilius", 12313],
    ["arceuus", 12314],
    ["lovakengj", 12315],
    ["hosidius", 12316],
    ["shayzien", 12317],
  ]);
  const RECRUIT_BITS = { piscarilius: 0, arceuus: 1, lovakengj: 2, hosidius: 3, shayzien: 4 };
  const HELPED_VARBITS = new Map([
    ["piscarilius", VARBIT_PISCARILIUS_HELPED],
    ["arceuus", VARBIT_ARCEUUS_HELPED],
    ["lovakengj", VARBIT_LOVAKENGJ_HELPED],
    ["hosidius", VARBIT_HOSIDIUS_HELPED],
    ["shayzien", VARBIT_SHAYZIEN_HELPED],
  ]);
  const HELPED_DONE = 14;
  const MARTIN_CELL_BARS = new Location(1437, 9946, 0);
  const MARTIN_CELL_REACH = 5; // His walking area extends five tiles west of the corridor.
  /** What live's own varbit of each House reads once it has been helped (rsprox.com 9405d6837b8244138374f753124a1f84 ticks 14113-14496). */
  const HELPED_NATIVE_DONE = { piscarilius: 12, arceuus: 12, lovakengj: 16, hosidius: 10, shayzien: 8 };
  const HELPED_TASK_STARTED = {
    piscarilius: 2,
    arceuus: 2,
    lovakengj: 6,
    hosidius: 2,
    shayzien: 1,
  };

  let quest;
  const trackedNpcs = new Map();

  // ==========================================================================
  // State helpers
  // ==========================================================================

  const stageOf = (player) => quest.getStage(player);

  function advance(player, stage) {
    if (stageOf(player) < stage) quest.setStage(player, stage);
  }

  function held(player, itemId, amount = 1) {
    return player.getInventory().getAmount(itemId) >= amount;
  }

  /** Carried, worn or in any bank tab (the search tab only mirrors the others). */
  function amountOwned(player, itemId) {
    const banked = player.getBanks().reduce((sum, bank, tab) => (
      bank && tab !== api.core.Bank.BANK_SEARCH_TAB_INDEX ? sum + bank.getAmount(itemId) : sum), 0);
    return player.getInventory().getAmount(itemId) + player.getEquipment().getAmount(itemId) + banked;
  }

  function give(player, itemId, amount, message) {
    if (player.getInventory().isFull()) {
      player.sendMessage("You need a free inventory space.");
      return false;
    }
    player.getInventory().adds(itemId, amount ?? 1);
    if (message) player.sendMessage(message);
    return true;
  }

  function take(player, itemId, amount = 1) {
    if (held(player, itemId, amount)) {
      player.getInventory().deleteNumber(itemId, amount);
      return true;
    }
    return false;
  }

  /** Wiki (Asteros Arceuus): he gives A Dark Disposition only "if not done already". */
  function lostDarkDisposition(player) {
    return memoirPageLost(api, player, ItemIdentifiers.A_DARK_DISPOSITION,
      (player.getPacketSender().getVarbit(VARBIT_DISPOSITION_ADDED) ?? 0) !== 0);
  }

  function countAttribute(player, key) {
    return Number(player.getAttribute(key)) || 0;
  }

  function bitAttribute(player, key, bit) {
    return (countAttribute(player, key) & (1 << bit)) !== 0;
  }

  function setBitAttribute(player, key, bit) {
    player.setAttribute(key, countAttribute(player, key) | (1 << bit));
  }

  function inspectedReceipt(player) {
    return countAttribute(player, RECEIPT_READ_ATTRIBUTE) === 1;
  }

  /** Fullore's directions are optional after sending Tomas away (rsprox.com 832babad1e2b4c2d95c87d16d32050e7). */
  function knowsOfDeeperLode(player) {
    const stage = stageOf(player);
    return stage >= STAGE_FULLORE_KINGSTOWN
      || (stage === STAGE_HOUSE && inspectedReceipt(player) && countAttribute(player, TOMAS_MISLED_ATTRIBUTE) === 1);
  }

  function clueTaken(player, index) {
    return bitAttribute(player, "quest.a_kingdom_divided.clues", index);
  }

  function markClue(player, index) {
    setBitAttribute(player, "quest.a_kingdom_divided.clues", index);
  }

  function recruited(player, house) {
    return bitAttribute(player, RECRUITED_ATTRIBUTE, RECRUIT_BITS[house]);
  }

  function markRecruited(player, house) {
    if (recruited(player, house)) return;
    setBitAttribute(player, RECRUITED_ATTRIBUTE, RECRUIT_BITS[house]);
    const varbit = RECRUITED_VARBITS.get(house);
    if (varbit !== undefined) player.getPacketSender().sendVarbit(varbit, 1);
    sendStage(player);
  }

  function allRecruited(player) {
    return Object.keys(RECRUIT_BITS).every((house) => recruited(player, house));
  }

  function helpedValue(player, house) {
    return countAttribute(player, `${HELPED_ATTRIBUTE}.${house}`);
  }

  function setHelped(player, house, value) {
    if (helpedValue(player, house) >= value) return;
    player.setAttribute(`${HELPED_ATTRIBUTE}.${house}`, value);
    sendHelped(player, house);
    if (value >= HELPED_DONE) sendStage(player);
  }

  /** The House's varbit as live has it at this point of its favour (rsprox.com 9405d6837b8244138374f753124a1f84 ticks 10173-14496). */
  function nativeHelped(player, house) {
    const helped = helpedValue(player, house);
    if (helped >= HELPED_DONE) return HELPED_NATIVE_DONE[house];
    switch (house) {
      case "piscarilius":
        if (helped >= 3) return 10; // back to Lady Piscarilius
        if (helped >= 2) return 8; // the nullifier to the Chasm of Fire
        if (helped >= 1) return 4; // the materials to Mori
        return countAttribute(player, SHAUNA_ASKED_ATTRIBUTE) ? 2 : 0; // talk to Mori
      case "arceuus":
        if (helped >= 5) return 10; // back to Lord Arceuus
        if (helped >= 4) return 8; // the potion to the Doors of Dinh
        if (helped >= 3) return 6; // sulphur in a defence potion
        return helped >= 2 ? 2 : 0; // talk to the Tasakaal
      case "lovakengj":
        if (helped >= 7) return 14; // back to Lady Lovakengj
        if (countAttribute(player, JORRA_DONE_ATTRIBUTE)) return 12; // talk to Jorra again
        if (countAttribute(player, JORRA_TASK_ATTRIBUTE)) return 10; // the assassin
        if (helped >= 6) return countAttribute(player, MARTIN_PRISON_ATTRIBUTE) ? 6 : 4; // talk to Jorra, or first to Martin
        return helped >= 5 ? 2 : 0; // talk to Commander Fullore
      case "hosidius":
        if (helped >= 4) return 8; // back to Lord Hosidius
        if (helped >= 3) return 6; // talk to Phileas
        return helped >= 2 ? 2 : 0; // the Barbarian Warlord
      default:
        if (helped >= 2 || (helped >= 1 && held(player, SHAYZIEN_JOURNAL_ITEM_ID))) return 6; // back to Lord Shayzien
        return helped >= 1 ? 2 : 0; // the journal in Lord Hosidius' office
    }
  }

  function sendHelped(player, house) {
    player.getPacketSender().sendVarbit(HELPED_VARBITS.get(house), nativeHelped(player, house));
  }

  /**
   * Varbit 12296 for a durable stage. It also counts the leaders asked (110-120) and the Houses helped (124-134), and moves on with
   * Fullore's and Lord Hosidius' words after the accord (138-142): rsprox.com 9405d6837b8244138374f753124a1f84 ticks 8656-15149.
   * The recording asks the leaders in one order; that each counts the same in another is inferred from their separate varbits.
   */
  function nativeStage(stage, player) {
    if (stage === STAGE_HOUSES) return stage + 2 * Object.keys(RECRUIT_BITS).filter((house) => recruited(player, house)).length;
    if (stage === STAGE_MEETING) {
      return stage + 2 + 2 * [...HELPED_VARBITS.keys()].filter((house) => helpedValue(player, house) >= HELPED_DONE).length;
    }
    if (stage === STAGE_ACCORD) {
      if (countAttribute(player, KANDUR_ACCORD_ATTRIBUTE)) return stage + 4;
      return countAttribute(player, FULLORE_ACCORD_ATTRIBUTE) ? stage + 2 : stage;
    }
    return NATIVE_STAGES.get(stage) ?? stage;
  }

  function sendStage(player) {
    player.getPacketSender().sendVarbit(VARBIT_STAGE, nativeStage(stageOf(player), player));
  }

  function allHelped(player) {
    return [...HELPED_VARBITS.keys()].every((house) => helpedValue(player, house) >= HELPED_DONE);
  }

  function respawnPoint(player) {
    return String(player.getAttribute(RESPAWN_ATTRIBUTE) ?? "");
  }

  /** Re-sends every mirrored varbit (login/bootstrap resync). */
  function sendQuestProgressVarbits(player) {
    const sender = player.getPacketSender();
    for (const [house, varbit] of RECRUITED_VARBITS) {
      sender.sendVarbit(varbit, recruited(player, house) ? 1 : 0);
    }
    for (const house of HELPED_VARBITS.keys()) sendHelped(player, house);
    sendStage(player);
    syncStageVarbits(player);
  }

  // ==========================================================================
  // Requirements
  // ==========================================================================

  function questComplete(player, key) {
    const request = { player, key, complete: null };
    api.emitCustomEvent("quest:is-complete", request);
    if (typeof request.complete === "boolean") return request.complete;
    return Number(player.getAttribute(`quest.${key}.stage`)) >= 2;
  }

  function questStarted(player, key) {
    const request = { player, key, started: null };
    api.emitCustomEvent("quest:is-started", request);
    if (typeof request.started === "boolean") return request.started;
    return Number(player.getAttribute(`quest.${key}.stage`)) >= 1;
  }

  function missingRequirement(player) {
    const skills = player.getSkillManager();
    const checks = [
      [Skill.AGILITY, AGILITY_REQUIREMENT, "Agility"],
      [Skill.THIEVING, THIEVING_REQUIREMENT, "Thieving"],
      [Skill.WOODCUTTING, WOODCUTTING_REQUIREMENT, "Woodcutting"],
      [Skill.HERBLORE, HERBLORE_REQUIREMENT, "Herblore"],
      [Skill.MINING, MINING_REQUIREMENT, "Mining"],
      [Skill.CRAFTING, CRAFTING_REQUIREMENT, "Crafting"],
      [Skill.MAGIC, MAGIC_REQUIREMENT, "Magic"],
    ];
    for (const [skill, level, name] of checks) {
      if (skills.getMaxLevel(skill) < level) {
        return `You need at least level ${level} ${name} to start this quest.`;
      }
    }
    for (const [key, name] of REQUIRED_QUESTS) {
      if (!questComplete(player, key)) return `You need to complete ${name} before starting this quest.`;
    }
    return null;
  }

  function meetsRequirements(player) {
    return missingRequirement(player) === null;
  }

  // ==========================================================================
  // Dialogue variants
  // ==========================================================================

  function martinVariant(player) {
    const stage = stageOf(player);
    if (stage >= STAGE_COMPLETE) return "standard-dialogue-after-a-kingdom-divided";
    if (stage <= 0) return "the-disgraced-councillor-s-escape-talking-to-martin-holt";
    if (stage < STAGE_HOUSE) return "the-disgraced-councillor-s-escape-talking-to-martin-holt-talking-to-martin-holt-again";
    if (stage === STAGE_HOUSE) return "the-disgraced-councillor-s-escape-talking-to-martin-holt-after-beginning-the-investigation";
    if (stage < STAGE_JUDGE_DEAD) return null;
    if (stage < STAGE_FULLORE_OUTSIDE) return "kourend-s-last-princess-talking-to-martin-holt-before-speaking-to-commander-fullore";
    if (stage < STAGE_ARCHIVE) return "kourend-s-last-princess-talking-to-martin-holt-after-speaking-to-commander-fullore";
    if (stage < STAGE_DIARY) return "kourend-s-last-princess-talking-to-martin-holt-talking-to-martin-holt-again";
    if (stage < STAGE_NOTE) return "kourend-s-last-princess-returning-to-martin-holt";
    if (stage < STAGE_NOTE_READ) return "kourend-s-last-princess-talking-to-martin-holt-after-reading-rose-s-note";
    if (stage < STAGE_FORTHOS) return "kourend-s-last-princess-talking-to-martin-holt-after-reading-rose-s-note";
    if (stage < STAGE_FORTHOS_NOTE) {
      return countAttribute(player, FORTHOS_NOTE_ATTRIBUTE)
        ? "kourend-s-last-princess-talking-to-martin-holt-at-the-forthos-ruin-talking-to-martin-holt-again-after-finding-rose-s-second-note"
        : "kourend-s-last-princess-talking-to-martin-holt-at-the-forthos-ruin";
    }
    if (stage < STAGE_SETTLEMENT) {
      return countAttribute(player, FORTHOS_NOTE_ATTRIBUTE)
        ? "kourend-s-last-princess-talking-to-martin-holt-at-the-forthos-ruin-talking-to-martin-holt-again-after-finding-rose-s-second-note"
        : "kourend-s-last-princess-talking-to-martin-holt-at-the-forthos-ruin-talking-to-martin-holt-again-before-leaving";
    }
    if (stage < STAGE_ASSASSIN_DEAD) return "kourend-s-last-princess-talking-to-martin-holt-at-the-settlement-ruins";
    if (stage < STAGE_FAUN) {
      return countAttribute(player, SETTLEMENT_NOTE_ATTRIBUTE)
        ? "kourend-s-last-princess-talking-to-martin-holt-at-the-settlement-ruins-talking-to-martin-holt-again-before-leaving"
        : "kourend-s-last-princess-talking-to-martin-holt-at-the-settlement-ruins-talking-to-martin-holt-again-after-defeating-the-assassin";
    }
    if (stage < STAGE_SHACK) return "kourend-s-last-princess-talking-to-martin-holt-at-the-legless-faun";
    if (stage < STAGE_ARREST) {
      // Imprisoned in Shayzien for the Lady Lovakengj favour.
      return countAttribute(player, MARTIN_PRISON_ATTRIBUTE)
        ? "lady-lovakengj-s-favour-talking-to-martin-holt-talking-to-martin-holt-again"
        : "lady-lovakengj-s-favour-talking-to-martin-holt";
    }
    return null;
  }

  function fulloreVariant(player, npcId) {
    const stage = stageOf(player);
    if (stage >= STAGE_COMPLETE) return null;
    if (stage < STAGE_HOUSE) {
      return npcId === 11117 || npcId === 10922
        ? "the-disgraced-councillor-s-escape-talking-to-commander-fullore"
        : null;
    }
    if (stage === STAGE_HOUSE) return "the-disgraced-councillor-s-escape-talking-to-commander-fullore-in-kingstown";
    if (stage < STAGE_JUDGE) return null;
    if (stage === STAGE_JUDGE) return "the-disgraced-councillor-s-escape-talking-to-commander-fullore";
    if (stage < STAGE_FULLORE_OUTSIDE) return "kourend-s-last-princess-talking-to-commander-fullore-outside-kourend-castle";
    if (stage < STAGE_ARCHIVE) return "kourend-s-last-princess-talking-to-commander-fullore-again";
    if (stage < STAGE_NOTES_READ) return null;
    if (stage < STAGE_HOUSES) return "the-mysterious-mage-returning-to-commander-fullore";
    if (stage < STAGE_MEETING) {
      return allRecruited(player)
        ? "the-houses-of-kourend-talking-to-commander-fullore-after-gathering-the-leaders"
        : "the-houses-of-kourend-talking-to-commander-fullore-at-xeric-s-lookout";
    }
    if (stage < STAGE_ACCORD) {
      const lovakengj = helpedValue(player, "lovakengj");
      if (lovakengj >= HELPED_TASK_STARTED.lovakengj - 1 && lovakengj < HELPED_DONE) {
        return lovakengj === HELPED_TASK_STARTED.lovakengj - 1
          ? "lady-lovakengj-s-favour-talking-to-commander-fullore"
          : "lady-lovakengj-s-favour-talking-to-commander-fullore-talking-to-commander-fullore-again";
      }
      if (allHelped(player)) return "the-new-royal-accord-rose-s-accord";
      return "the-houses-of-kourend-talking-to-commander-fullore-after-gathering-the-leaders-talking-to-commander-fullore-again";
    }
    if (stage < STAGE_ARREST) {
      return countAttribute(player, KANDUR_ACCORD_ATTRIBUTE)
        ? "the-new-royal-accord-talking-to-commander-fullore-after-talking-to-lord-hosidius"
        : "the-new-royal-accord-talking-to-commander-fullore-before-talking-to-lord-hosidius";
    }
    return "the-council-s-end-coronation-ceremony";
  }

  function selectVariant({ npcId, player }) {
    if (!player || typeof player.getAttribute !== "function") return null;
    // Jailed after the quest, Unkar talks from his cell (Transcript:Councillor Unkar,
    // "after-completing-the-a-kingdom-divided-quest") instead of his Forsaken Tower
    // post-quest conversation, which the generic fallback played on main. The
    // jail spawn (11131) resolves to Kubec Unkar (10959) at the completion stage.
    if (stageOf(player) >= STAGE_COMPLETE && npcId === NpcIdentifiers.KUBEC_UNKAR) {
      return { page: "Councillor Unkar", variant: "after-completing-the-a-kingdom-divided-quest" };
    }
    if (MARTIN_STORY_IDS.has(npcId)) return martinVariant(player);
    if (FULLORE_STORY_IDS.has(npcId)) return fulloreVariant(player, npcId);
    if (TOMAS_IDS.has(npcId)) {
      // After the quest he is back at the castle ruined (Transcript:Tomas Lawry,
      // "After completing A Kingdom Divided"); before it, The Queen of Thieves
      // selector plays his castle talk. The escape talk is the house stage's.
      if (stageOf(player) >= STAGE_COMPLETE) {
        return { page: "Tomas Lawry", variant: "after-completing-a-kingdom-divided" };
      }
      return stageOf(player) === STAGE_HOUSE
        ? "the-disgraced-councillor-s-escape-talking-to-tomas-lawry"
        : null;
    }
    if (npcId === FUGGY_ID) {
      const stage = stageOf(player);
      if (!knowsOfDeeperLode(player) || stage >= STAGE_JUDGE_DEAD) return null;
      return countAttribute(player, FUGGY_TOLD_ATTRIBUTE)
        ? "the-disgraced-councillor-s-escape-talking-to-fuggy-talking-to-fuggy-again"
        : "the-disgraced-councillor-s-escape-talking-to-fuggy";
    }
    if (HERBERT_IDS.has(npcId)) {
      const stage = stageOf(player);
      return stage >= STAGE_FUGGY && stage < STAGE_JUDGE_DEAD
        ? "the-disgraced-councillor-s-escape-talking-to-cabin-boy-herbert"
        : null;
    }
    if (ISTORIA_IDS.has(npcId)) {
      const stage = stageOf(player);
      return stage >= STAGE_ARCHIVE && stage < STAGE_HOUSES
        ? "kourend-s-last-princess-talking-to-istoria"
        : null;
    }
    if (ORSON_IDS.has(npcId)) {
      const stage = stageOf(player);
      if (stage < STAGE_BASEMENT || stage >= STAGE_HOUSES) return null;
      return stage >= STAGE_ORSON
        ? "kourend-s-last-princess-the-sleeping-princess-talking-to-councillor-orson"
        : "kourend-s-last-princess-the-sleeping-princess";
    }
    if (KAHT_IDS.has(npcId)) {
      const stage = stageOf(player);
      if (stage < STAGE_ORSON || stage >= STAGE_XAMPHUR) return null;
      if (held(player, LIZARDMAN_EGG_ITEM_ID)) {
        return "the-mysterious-mage-talking-to-kaht-b-alam-with-his-egg";
      }
      return countAttribute(player, KAHT_ASKED_ATTRIBUTE)
        ? "the-mysterious-mage-talking-to-kaht-b-alam-talking-to-kaht-b-alam-again"
        : "the-mysterious-mage-talking-to-kaht-b-alam";
    }
    if (DISCIPLE_OF_YAMA_IDS.has(npcId)) {
      const stage = stageOf(player);
      if (stage >= STAGE_MEETING && stage < STAGE_ACCORD && held(player, DARK_NULLIFIER_ITEM_ID)) {
        return "lady-piscarilius-favour-entering-the-chasm-of-fire";
      }
      return null;
    }
    if (MORI_IDS.has(npcId)) {
      const stage = stageOf(player);
      if (stage < STAGE_MEETING || stage >= STAGE_ACCORD) return null;
      if (held(player, DARK_NULLIFIER_ITEM_ID)) {
        return "lady-piscarilius-favour-talking-to-mori-talking-to-mori-again-after-obtaining-the-nullifier";
      }
      if (held(player, MOLTEN_GLASS_ITEM_ID) && held(player, DARK_ESSENCE_BLOCK_ITEM_ID)) {
        return "lady-piscarilius-favour-talking-to-mori-talking-to-mori-again-with-the-required-items";
      }
      if (helpedValue(player, "piscarilius") >= 1) {
        return "lady-piscarilius-favour-talking-to-mori-talking-to-mori-again-without-the-required-items";
      }
      return "lady-piscarilius-favour-talking-to-mori";
    }
    if (JORRA_IDS.has(npcId)) {
      const stage = stageOf(player);
      if (stage < STAGE_MEETING || stage >= STAGE_ACCORD) return null;
      return countAttribute(player, JORRA_DONE_ATTRIBUTE)
        ? "lady-lovakengj-s-favour-talking-to-jorra-talking-to-jorra-again-after-defeating-the-assassin"
        : "lady-lovakengj-s-favour-talking-to-jorra";
    }
    if (PHILEAS_IDS.has(npcId)) {
      const stage = stageOf(player);
      if (stage < STAGE_MEETING || stage >= STAGE_ACCORD) return null;
      return helpedValue(player, "hosidius") >= HELPED_TASK_STARTED.hosidius + 2
        ? "lord-hosidius-favour-talking-to-phileas-rimor-talking-to-phileas-rimor-again"
        : "lord-hosidius-favour-talking-to-phileas-rimor";
    }
    if (LORD_TROBIN_IDS.has(npcId)) {
      const stage = stageOf(player);
      if (stage >= STAGE_HOUSES && stage < STAGE_LOOKOUT) {
        return "the-houses-of-kourend-talking-to-lord-trobin-arceuus";
      }
      if (stage >= STAGE_MEETING && stage < STAGE_ACCORD) {
        const helped = helpedValue(player, "arceuus");
        if (helped >= HELPED_DONE) {
          return "lord-arceuus-favour-talking-to-lord-arceuus-talking-to-lord-arceuus-again";
        }
        if (helped >= HELPED_TASK_STARTED.arceuus + 3) {
          return "lord-arceuus-favour-talking-to-lord-arceuus";
        }
        if (helped >= HELPED_TASK_STARTED.arceuus) {
          return "convincing-the-five-houses-talking-to-lord-arceuus-talking-to-lord-arceuus-again";
        }
        return "convincing-the-five-houses-talking-to-lord-arceuus";
      }
      return null;
    }
    if (LORD_KANDUR_IDS.has(npcId)) {
      const stage = stageOf(player);
      if (stage >= STAGE_HOUSES && stage < STAGE_LOOKOUT) {
        return "the-houses-of-kourend-talking-to-lord-kandur-hosidius";
      }
      if (stage >= STAGE_MEETING && stage < STAGE_ACCORD) {
        const helped = helpedValue(player, "hosidius");
        if (helped >= HELPED_DONE) {
          return "lord-hosidius-favour-talking-to-lord-hosidius-talking-to-lord-hosidius-again";
        }
        if (helped >= HELPED_TASK_STARTED.hosidius + 1) {
          return "lord-hosidius-favour-talking-to-lord-hosidius";
        }
        if (helped >= HELPED_TASK_STARTED.hosidius) {
          return "convincing-the-five-houses-talking-to-lord-hosidius-talking-to-lord-hosidius-again";
        }
        return "convincing-the-five-houses-talking-to-lord-hosidius";
      }
      if (stage >= STAGE_ACCORD && stage < STAGE_ARREST) {
        return "the-new-royal-accord-talking-to-lord-hosidius";
      }
      if (stage >= STAGE_ARREST && stage < STAGE_COMPLETE) {
        return "the-new-royal-accord-talking-to-lord-hosidius-talking-to-lord-hosidius-again";
      }
      return null;
    }
    if (LADY_VULCANA_IDS.has(npcId)) {
      const stage = stageOf(player);
      if (stage >= STAGE_HOUSES && stage < STAGE_LOOKOUT) {
        return "the-houses-of-kourend-talking-to-lady-vulcana-lovakengj";
      }
      if (stage >= STAGE_MEETING && stage < STAGE_ACCORD) {
        const helped = helpedValue(player, "lovakengj");
        if (helped >= HELPED_DONE) {
          return "lady-lovakengj-s-favour-talking-to-lady-lovakengj-talking-to-lady-lovakengj-again";
        }
        if (helped >= HELPED_TASK_STARTED.lovakengj + 1) {
          return "lady-lovakengj-s-favour-talking-to-lady-lovakengj";
        }
        if (helped >= HELPED_TASK_STARTED.lovakengj - 1) {
          return "convincing-the-five-houses-talking-to-lady-lovakengj-talking-to-lady-lovakengj-again";
        }
        return "convincing-the-five-houses-talking-to-lady-lovakengj";
      }
      return null;
    }
    if (LADY_SHAUNA_IDS.has(npcId)) {
      const stage = stageOf(player);
      if (stage >= STAGE_HOUSES && stage < STAGE_LOOKOUT) {
        return "the-houses-of-kourend-talking-to-lady-shauna-piscarilius";
      }
      if (stage >= STAGE_MEETING && stage < STAGE_ACCORD) {
        const helped = helpedValue(player, "piscarilius");
        if (helped >= HELPED_DONE) {
          return "lady-piscarilius-favour-talking-to-lady-piscarilius-talking-to-lady-piscarilius-again";
        }
        if (helped >= HELPED_TASK_STARTED.piscarilius + 1) {
          return "lady-piscarilius-favour-talking-to-lady-piscarilius";
        }
        if (helped >= HELPED_TASK_STARTED.piscarilius) {
          return "convincing-the-five-houses-talking-to-lady-piscarilius-talking-to-lady-piscarilius-again";
        }
        return "convincing-the-five-houses-talking-to-lady-piscarilius";
      }
      return null;
    }
    if (LORD_SHIRO_IDS.has(npcId)) {
      const stage = stageOf(player);
      if (stage >= STAGE_HOUSES && stage < STAGE_LOOKOUT) {
        return "the-houses-of-kourend-talking-to-lord-shiro-shayzien";
      }
      if (stage >= STAGE_MEETING && stage < STAGE_ACCORD) {
        const helped = helpedValue(player, "shayzien");
        if (helped >= HELPED_DONE) {
          return "lord-shayzien-s-favour-talking-to-lord-shayzien-talking-to-lord-shayzien-again";
        }
        if (held(player, SHAYZIEN_JOURNAL_ITEM_ID)) {
          return "lord-shayzien-s-favour-talking-to-lord-shayzien";
        }
        if (helped >= HELPED_TASK_STARTED.shayzien) {
          return "convincing-the-five-houses-talking-to-lord-shayzien-talking-to-lord-shayzien-again";
        }
        return "convincing-the-five-houses-talking-to-lord-shayzien";
      }
      return null;
    }
    if (TASAKAAL_IDS.has(npcId)) {
      const stage = stageOf(player);
      if (stage < STAGE_MEETING || stage >= STAGE_ACCORD) return null;
      const helped = helpedValue(player, "arceuus");
      if (held(player, SULPHUR_POTION_ITEM_ID)) {
        return "lord-arceuus-favour-speaking-to-the-tasaskaal-after-making-the-potion";
      }
      if (helped >= HELPED_TASK_STARTED.arceuus + 2 && !held(player, SHIELDING_POTION_ITEM_ID)) {
        return "lord-arceuus-favour-speaking-to-the-tasaskaal-after-making-the-potion-speaking-to-the-tasaskaal-if-the-potion-is-lost";
      }
      if (helped <= HELPED_TASK_STARTED.arceuus) {
        return "lord-arceuus-favour-speaking-to-the-tasakaal";
      }
      return "lord-arceuus-favour-speaking-to-the-tasakaal-speaking-to-the-tasaskaal-again";
    }
    if (ASTEROS_IDS.has(npcId)) {
      const stage = stageOf(player);
      if (stage < STAGE_COMPLETE) return null;
      return {
        page: ASTEROS_PAGE,
        variant: countAttribute(player, ASTEROS_MET_ATTRIBUTE)
          ? "standard-dialogue-after-completing-a-kingdom-divided-subsequent-times"
          : "standard-dialogue-after-completing-a-kingdom-divided-first-time",
      };
    }
    return null;
  }

  /** Answers the wiki prose conditions on the pages this quest drives. */
  function answerCondition({ player, stepId }) {
    if (stepId === NO_REQUIREMENTS_STEP_ID) return !meetsRequirements(player);
    if (stepId === HAS_REQUIREMENTS_STEP_ID) return meetsRequirements(player);
    if (MEMOIR_USED_STEP_IDS.has(stepId)) {
      return !held(player, ItemIdentifiers.A_DARK_DISPOSITION);
    }
    if (MEMOIR_UNUSED_STEP_IDS.has(stepId)) {
      return held(player, ItemIdentifiers.A_DARK_DISPOSITION);
    }
    if (stepId === MORI_NO_MATERIALS_STEP_ID) {
      return !(held(player, MOLTEN_GLASS_ITEM_ID) && held(player, DARK_ESSENCE_BLOCK_ITEM_ID));
    }
    if (stepId === MORI_HAS_MATERIALS_STEP_ID) {
      return held(player, MOLTEN_GLASS_ITEM_ID) && held(player, DARK_ESSENCE_BLOCK_ITEM_ID);
    }
    // Asteros' "lost A Dark Disposition" branch.
    if (stepId === "ozExts") return lostDarkDisposition(player);
    // Fuggy's standard chat asks how far along the Kourend quest chain the player is.
    if (stepId === "AmPebY") return !questStarted(player, "client_of_kourend");
    if (stepId === "9d4A3N") return !questStarted(player, "the_queen_of_thieves");
    if (stepId === "yg-nvl") return !questStarted(player, "the_depths_of_despair");
    if (stepId === "7C7nBW") return !questStarted(player, "tale_of_the_righteous");
    if (stepId === "oOLDA1") return !questStarted(player, "the_forsaken_tower");
    if (stepId === "5i_8x1") return !questStarted(player, "the_ascent_of_arceuus");
    if (stepId === "B9iIjK") return !questStarted(player, "a_kingdom_divided");
    if (stepId === "yydNAu") {
      return ["client_of_kourend", "the_queen_of_thieves", "the_depths_of_despair", "tale_of_the_righteous",
        "the_forsaken_tower", "the_ascent_of_arceuus"].every((key) => questComplete(player, key));
    }
    // Asteros' respawn conditions (two id sets for the same toggles).
    if (stepId === "IB9NlH" || stepId === "k0ZSJE") return respawnPoint(player) !== RESPAWN_KOUREND;
    if (stepId === "3vRQ9o" || stepId === "nzefy4") return respawnPoint(player) === RESPAWN_KOUREND;
    if (stepId === "pgLfyl") return respawnPoint(player) !== RESPAWN_KOUREND;
    if (stepId === "1jpzwD") return respawnPoint(player) === RESPAWN_KOUREND;
    return null;
  }

  // ==========================================================================
  // Transcript replay and the named talk router
  // ==========================================================================

  /**
   * The wiki dump leaves empty "unavailable" markers where a collapsible
   * template sat; the dialogue runtime stops at them, which would cut the
   * start/quest menus short. Strip the empty ones before playing.
   */
  function stripUnavailable(steps) {
    if (!Array.isArray(steps)) return steps;
    const out = [];
    for (const step of steps) {
      if (step.type === "unavailable" && !String(step.text ?? "").trim()) continue;
      const copy = { ...step };
      if (Array.isArray(step.steps)) copy.steps = stripUnavailable(step.steps);
      if (Array.isArray(step.options)) {
        copy.options = step.options.map((option) => ({ ...option, steps: stripUnavailable(option.steps) }));
      }
      out.push(copy);
    }
    return out;
  }

  /**
   * Resolves the prose conditions this quest owns inside the steps it plays, so
   * the branch the player meets never depends on cross-plugin condition hook
   * ordering.
   */
  const CONDITION_PREDICATES = new Map([
    // Cabin Boy Herbert's "Can you take me somewhere?": "On non-members worlds:" and "On members worlds:".
    ["8t_YGm", () => !api.core.WorldDefinition.isMembersWorld()],
    ["umx2H4", () => api.core.WorldDefinition.isMembersWorld()],
    ["TSrl_5", (p) => !meetsRequirements(p)],
    ["XbjdFE", (p) => meetsRequirements(p)],
    ["_Vitw1", (p) => !held(p, ItemIdentifiers.A_DARK_DISPOSITION)],
    ["7v1NB0", (p) => held(p, ItemIdentifiers.A_DARK_DISPOSITION)],
    ["UjYANw", (p) => !held(p, ItemIdentifiers.A_DARK_DISPOSITION)],
    ["xgb3ZY", (p) => held(p, ItemIdentifiers.A_DARK_DISPOSITION)],
    ["j5_KeL", (p) => held(p, MOLTEN_GLASS_ITEM_ID) && held(p, DARK_ESSENCE_BLOCK_ITEM_ID)],
    ["ljMJ1O", (p) => !(held(p, MOLTEN_GLASS_ITEM_ID) && held(p, DARK_ESSENCE_BLOCK_ITEM_ID))],
    ["ozExts", (p) => lostDarkDisposition(p)],
    ["IB9NlH", (p) => respawnPoint(p) !== RESPAWN_KOUREND],
    ["3vRQ9o", (p) => respawnPoint(p) === RESPAWN_KOUREND],
    ["k0ZSJE", (p) => respawnPoint(p) !== RESPAWN_KOUREND],
    ["nzefy4", (p) => respawnPoint(p) === RESPAWN_KOUREND],
    ["pgLfyl", (p) => respawnPoint(p) !== RESPAWN_KOUREND],
    ["1jpzwD", (p) => respawnPoint(p) === RESPAWN_KOUREND],
  ]);

  function inlineConditions(player, steps) {
    if (!Array.isArray(steps)) return steps;
    const out = [];
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      if (step.type !== "condition") {
        const copy = { ...step };
        if (Array.isArray(step.steps)) copy.steps = inlineConditions(player, step.steps);
        if (Array.isArray(step.options)) {
          copy.options = step.options.filter((option) => {
            if (option.text === "I've found something that might be useful.") return inspectedReceipt(player);
            if (option.text === "The Deeper Lode.") return knowsOfDeeperLode(player);
            return true;
          }).map((option) => ({ ...option, steps: inlineConditions(player, option.steps) }));
        }
        out.push(copy);
        continue;
      }
      const run = [step];
      while (steps[i + 1]?.type === "condition") {
        run.push(steps[++i]);
      }
      // Mirror the runtime: the first true condition wins, else the first
      // condition this plugin cannot answer (its branch plays unchanged).
      const predicates = run.map((condition) => CONDITION_PREDICATES.get(condition.id) ?? null);
      let chosen = run[predicates.findIndex((predicate) => predicate && predicate(player))];
      if (!chosen) {
        const unknown = predicates.findIndex((predicate) => !predicate);
        if (unknown < 0) continue;
        chosen = run[unknown];
      }
      out.push(...inlineConditions(player, chosen.steps || []));
    }
    return out;
  }

  /** `pick` keeps the part of the variant to play; `npc` is who it's with, where that matters (Herbert's trip). */
  function play(player, npcId, variant, page = PAGE, pick = (steps) => steps, npc = null) {
    if (!variant) return false;
    const select = (steps) => inlineConditions(player, stripUnavailable(pick(steps)));
    const request = {
      player,
      npc,
      npcId,
      page,
      variant,
      handled: false,
      select,
    };
    api.emitCustomEvent("npc-dialogue:start", request);
    if (request.handled === true) return true;
    // Spawn ids the dialogue index does not know (and variants it cannot resolve)
    // still play: look the page up directly, as QuestRuntime.startTranscript does.
    try {
      return startTranscript(api, player, npcId, page, variant, select, npc);
    } catch {
      return false;
    }
  }

  /**
   * The steps of a variant between two of its actions (their ids; from its start or to its end without one). `heads` has
   * each spoken line's face: [chathead NPC, animation], or the animation alone for a player's.
   */
  function playBetween(player, npcId, variant, after, before, heads) {
    const at = (steps, id, none) => (id ? steps.findIndex((step) => step.id === id) : none);
    return play(player, npcId, variant, PAGE, (steps) => {
      const faces = [...heads];
      return steps.slice(at(steps, after, -1) + 1, at(steps, before, steps.length)).map((step) => {
        if (step.player) return { ...step, expression: faces.shift() };
        if (step.type !== "line") return step;
        const [speaker, expression] = faces.shift();
        return { ...step, speaker_ids: [speaker], expression };
      });
    });
  }

  function playPage(player, npcId, page, variant) {
    return play(player, npcId, variant, page);
  }

  function isStoryNpc(npcId) {
    return (
      MARTIN_STORY_IDS.has(npcId) || FULLORE_STORY_IDS.has(npcId) || TOMAS_IDS.has(npcId) ||
      npcId === FUGGY_ID || HERBERT_IDS.has(npcId) || npcId === ARCHEIO_ID ||
      ISTORIA_IDS.has(npcId) || ORSON_IDS.has(npcId) || KAHT_IDS.has(npcId) ||
      DISCIPLE_OF_YAMA_IDS.has(npcId) || MORI_IDS.has(npcId) || JORRA_IDS.has(npcId) ||
      PHILEAS_IDS.has(npcId) || LORD_TROBIN_IDS.has(npcId) || LORD_KANDUR_IDS.has(npcId) ||
      LADY_VULCANA_IDS.has(npcId) || LADY_SHAUNA_IDS.has(npcId) || LORD_SHIRO_IDS.has(npcId) ||
      ASTEROS_IDS.has(npcId)
    );
  }

  function canTalkToJailedMartin(player) {
    const stage = stageOf(player);
    return stage >= STAGE_MEETING && stage < STAGE_ACCORD &&
      helpedValue(player, "lovakengj") >= HELPED_TASK_STARTED.lovakengj;
  }

  // Martin Holt's prison cell has no way in: he is talked to through its bars from the corridor east of them
  // (rsprox revision 243, ticks 12584-12589: the player reaches 1437,9946 as Martin wanders to x 1433).
  function reachThroughCellBars(event) {
    if (event.clickType !== 1) return;
    if (event.npc?.getContentId?.(event.player) !== NpcIdentifiers.MARTIN_HOLT_3) return;
    if (!canTalkToJailedMartin(event.player) || event.player.getLocation().getX() < MARTIN_CELL_BARS.getX()) return;
    event.range = MARTIN_CELL_REACH;
    event.ignoreProjectileClip = true;
  }

  /**
   * The world-spawned post-quest NPCs use ids the dialogue index does not know,
   * so the story conversations (and the houses/favours) are routed here; the
   * indexed story ids fall through to NpcDialogues + selectVariant.
   */
  function handleTalk(event) {
    const { player, npcId } = event;
    if (!player || typeof player.getAttribute !== "function") return false;
    if (event.clickType !== undefined && event.clickType !== 1) return false;
    if (!isStoryNpc(npcId)) return false;
    const stage = stageOf(player);

    if (MARTIN_STORY_IDS.has(npcId)) {
      if (npcId === NpcIdentifiers.MARTIN_HOLT_3) {
        event.handled = true;
        const at = player.getLocation();
        if (!canTalkToJailedMartin(player) || at.getX() < MARTIN_CELL_BARS.getX() ||
          at.getZ() !== MARTIN_CELL_BARS.getZ()) return true;
        if (at.getX() !== MARTIN_CELL_BARS.getX() || Math.abs(at.getY() - MARTIN_CELL_BARS.getY()) > 1) {
          // A wider NPC route may stop near the gate. Finish the approach to the bars before talking.
          const { npc } = event;
          player.getMovementQueue().walkToTile(MARTIN_CELL_BARS, () => {
            if (!player.getLocation().equals(MARTIN_CELL_BARS) || !canTalkToJailedMartin(player) ||
              player.busy() || player.getHitpoints() <= 0 ||
              !npc.isRegistered() || npc.getHitpoints() <= 0 || !npc.canBeObservedBy(player) ||
              npc.isOptionEnabled(1) === false || npc.getContentId(player) !== npcId ||
              !player.getLocation().isWithinDistance(npc.getLocation(), MARTIN_CELL_REACH)) return;
            player.setMobileInteraction(npc);
            player.setPositionToFace(npc.getLocation());
            handleTalk(event);
            if (player.getDialogueManager().isActive()) {
              npc.setMobileInteraction(player);
              npc.setPositionToFace(player.getLocation());
            }
          }, undefined, { failWhenUnreachable: true });
          return true;
        }
      }
      const variant = martinVariant(player);
      if (!variant) return false;
      // Also at STAGE_ASSASSIN: a logout takes him, and Martin draws him out again.
      if (stage === STAGE_SETTLEMENT || stage === STAGE_ASSASSIN) {
        advance(player, STAGE_ASSASSIN);
        spawnAssassin(player, ASSASSIN_SETTLEMENT_ID, 1541, 3893);
        player.sendMessage("An assassin bursts from the ruins!");
      } else if (stage === STAGE_ASSASSIN_DEAD) {
        quest.setStage(player, STAGE_ICE);
        player.sendMessage("The ice chunks south-west of Martin look suspicious. Melt them with a fire spell.");
      }
      event.handled = true;
      play(player, NpcIdentifiers.MARTIN_HOLT, variant);
      return true;
    }

    if (FULLORE_STORY_IDS.has(npcId)) {
      if (stage >= STAGE_COMPLETE) {
        event.handled = true;
        handleFullorePostQuest(player, npcId);
        return true;
      }
      // A return cut short leaves the player by her in the basement: talking to her plays it from "You're back.",
      // funeral and all, rather than the bare conversation.
      const at = player.getLocation();
      if (stage >= STAGE_NOTES_READ && stage < STAGE_HOUSES && !Scenes.get(player) &&
        inZone(BASEMENT_ZONE, { x: at.getX(), y: at.getY(), z: at.getZ() })) {
        event.handled = true;
        returnToFullore(player, false);
        return true;
      }
      // Ours: a meeting with Councillor Andrews cut short plays again from talking to her: at 22 she is the castle's
      // Fullore (11117), where the journal sends the player.
      if (stage === STAGE_JUDGE_KILLED && !Scenes.get(player)) {
        event.handled = true;
        beginAndrews(player);
        return true;
      }
      const variant = fulloreVariant(player, npcId);
      if (!variant) return false;
      event.handled = true;
      play(player, NpcIdentifiers.COMMANDER_FULLORE, variant);
      return true;
    }

    if (ASTEROS_IDS.has(npcId)) {
      if (stage < STAGE_COMPLETE) return false;
      event.handled = true;
      const first = !countAttribute(player, ASTEROS_MET_ATTRIBUTE);
      playPage(player, NpcIdentifiers.ASTEROS_ARCEUUS, ASTEROS_PAGE,
        first ? "standard-dialogue-after-completing-a-kingdom-divided-first-time"
          : "standard-dialogue-after-completing-a-kingdom-divided-subsequent-times");
      player.setAttribute(ASTEROS_MET_ATTRIBUTE, 1);
      player.getPacketSender().sendVarbit(12304, 1);
      return true;
    }

    if (TOMAS_IDS.has(npcId)) {
      if (stage !== STAGE_HOUSE) return false;
      event.handled = true;
      play(player, 10928, "the-disgraced-councillor-s-escape-talking-to-tomas-lawry");
      return true;
    }

    if (npcId === FUGGY_ID) {
      if (!knowsOfDeeperLode(player) || stage >= STAGE_JUDGE_DEAD) return false;
      event.handled = true;
      play(player, FUGGY_ID, selectVariant({ npcId, player }));
      return true;
    }

    if (HERBERT_IDS.has(npcId)) {
      if (stage < STAGE_FUGGY || stage >= STAGE_JUDGE_DEAD) return false;
      event.handled = true;
      play(player, 10934, "the-disgraced-councillor-s-escape-talking-to-cabin-boy-herbert", PAGE, undefined, event.npc);
      return true;
    }

    if (npcId === ARCHEIO_ID) return false;

    if (ISTORIA_IDS.has(npcId)) return false;

    if (ORSON_IDS.has(npcId)) {
      if (stage < STAGE_BASEMENT || stage >= STAGE_HOUSES) return false;
      event.handled = true;
      play(player, 10943, selectVariant({ npcId: 10943, player }));
      return true;
    }

    if (KAHT_IDS.has(npcId)) {
      if (stage < STAGE_ORSON || stage >= STAGE_XAMPHUR) return false;
      event.handled = true;
      play(player, KAHT_ID, selectVariant({ npcId: KAHT_ID, player }));
      return true;
    }

    if (DISCIPLE_OF_YAMA_IDS.has(npcId)) {
      if (stage < STAGE_MEETING || stage >= STAGE_ACCORD) return false;
      if (!held(player, DARK_NULLIFIER_ITEM_ID)) return false;
      event.handled = true;
      play(player, 7669, "lady-piscarilius-favour-entering-the-chasm-of-fire");
      return true;
    }

    if (MORI_IDS.has(npcId)) {
      if (stage < STAGE_MEETING || stage >= STAGE_ACCORD) return false;
      if (!recruited(player, "piscarilius")) return false;
      event.handled = true;
      play(player, NpcIdentifiers.MORI, selectVariant({ npcId: NpcIdentifiers.MORI, player }));
      return true;
    }

    if (JORRA_IDS.has(npcId)) {
      if (stage < STAGE_MEETING || stage >= STAGE_ACCORD) return false;
      if (!countAttribute(player, JORRA_TASK_ATTRIBUTE) && helpedValue(player, "lovakengj") < HELPED_TASK_STARTED.lovakengj) {
        event.handled = true;
        player.sendMessage("You have no reason to talk to Jorra yet.");
        return true;
      }
      event.handled = true;
      play(player, 11037, selectVariant({ npcId: 11037, player }));
      return true;
    }

    if (PHILEAS_IDS.has(npcId)) {
      if (stage < STAGE_MEETING || stage >= STAGE_ACCORD) return false;
      if (helpedValue(player, "hosidius") < HELPED_TASK_STARTED.hosidius) return false;
      event.handled = true;
      play(player, NpcIdentifiers.PHILEAS_RIMOR, selectVariant({ npcId: 7999, player }));
      return true;
    }

    if (LORD_TROBIN_IDS.has(npcId) || LORD_KANDUR_IDS.has(npcId) || LADY_VULCANA_IDS.has(npcId) ||
      LADY_SHAUNA_IDS.has(npcId) || LORD_SHIRO_IDS.has(npcId)) {
      const variant = selectVariant({ npcId, player });
      if (!variant) return false;
      event.handled = true;
      play(player, npcId, variant);
      return true;
    }
    return false;
  }

  /** Post-quest Fullore: the Book of the Dead and the two antique lamps. */
  function handleFullorePostQuest(player, npcId) {
    playPage(player, npcId, FULLORE_PAGE, "standard-dialogue-after-completing-a-kingdom-divided");
    if (amountOwned(player, BOOK_OF_THE_DEAD_ITEM_ID) === 0) {
      give(player, BOOK_OF_THE_DEAD_ITEM_ID, 1, "Lydia gives you the Book of the Dead.");
    }
    // A quest completed without experience (a league quest pack) has no lamps to claim.
    if (quest.experienceWithheld(player)) return;
    // Lamps can be destroyed and reclaimed until they have been rubbed (wiki), so
    // the claim count is rubbed lamps plus any still owned.
    let claimed = countAttribute(player, LAMPS_ATTRIBUTE) + amountOwned(player, ANTIQUE_LAMP_ITEM_ID);
    while (claimed < LAMP_CLAIMS) {
      if (!give(player, ANTIQUE_LAMP_ITEM_ID, 1)) break;
      claimed++;
      player.sendMessage(claimed === 1
        ? "Lydia gives you an antique lamp. Rub it to claim 10,000 experience in a skill level 40 or above."
        : "Lydia gives you a second antique lamp.");
    }
  }

  // ==========================================================================
  // Dialogue events: chosen conditions, choices, lines and actions
  // ==========================================================================

  function handleConditionChosen(event) {
    const { player, stepId } = event;
    if (!player || typeof player.setAttribute !== "function") return;
    // Asteros' respawn toggle (the chosen branch tells us the new point).
    if (stepId === "pgLfyl") player.setAttribute(RESPAWN_ATTRIBUTE, RESPAWN_KOUREND);
    if (stepId === "1jpzwD") player.setAttribute(RESPAWN_ATTRIBUTE, "");
  }

  function handleChoice(event) {
    const { player, npcId, option } = event;
    if (!player || typeof player.getAttribute !== "function") return;
    const stage = stageOf(player);
    if (MARTIN_STORY_IDS.has(npcId) && option === "Yes." && stage <= 0 && meetsRequirements(player)) {
      quest.setStage(player, STAGE_STARTED);
      player.sendMessage("You agree to help Martin Holt investigate the disappearance of Councillor Hughes.");
      return;
    }
    if (FULLORE_STORY_IDS.has(npcId) && option === "Let's do this." && stage >= STAGE_ACCORD && stage < STAGE_ARREST &&
      countAttribute(player, KANDUR_ACCORD_ATTRIBUTE)) {
      beginCouncil(player);
      return;
    }
    if (npcId === FUGGY_ID && /Ship|ship|which/i.test(String(option))) {
      player.setAttribute(FUGGY_TOLD_ATTRIBUTE, 1);
      if (stage < STAGE_FUGGY) quest.setStage(player, STAGE_FUGGY);
      return;
    }
    if (HERBERT_IDS.has(npcId) && /looking for a councillor/i.test(String(option))) {
      player.setAttribute(HERBERT_ASKED_ATTRIBUTE, 1);
      return;
    }
    if (MARTIN_STORY_IDS.has(npcId)) {
      if (/Alright\. I'll see you soon\./i.test(String(option))) {
        if (stage >= STAGE_FORTHOS_NOTE && stage < STAGE_SETTLEMENT &&
          countAttribute(player, FORTHOS_NOTE_ATTRIBUTE)) {
          quest.setStage(player, STAGE_SETTLEMENT);
          player.sendMessage("Meet Martin at the Settlement Ruins, south-west of Wintertodt.");
        } else if (stage >= STAGE_ASSASSIN_DEAD && stage < STAGE_FAUN &&
          countAttribute(player, SETTLEMENT_NOTE_ATTRIBUTE)) {
          quest.setStage(player, STAGE_FAUN);
          player.sendMessage("Meet Martin at The Legless Faun in southern Port Piscarilius.");
        }
        return;
      }
      // Leaving the Faun conversation starts the statue puzzle; the cache only
      // gives the pillar its Climb option from stage 70, so open that window here.
      if (/I'll have a look around/i.test(String(option)) && stage === STAGE_FAUN) {
        quest.setStage(player, STAGE_FAUN_PANEL);
        return;
      }
    }
    if (FULLORE_STORY_IDS.has(npcId) && stage >= STAGE_MEETING && stage < STAGE_ACCORD &&
      /help with Lady Lovakengj/i.test(String(option))) {
      setHelped(player, "lovakengj", HELPED_TASK_STARTED.lovakengj);
      player.sendMessage("Fullore suggests speaking to Martin Holt, imprisoned in Shayzien.");
      return;
    }
    if (JORRA_IDS.has(npcId) && /Evil only triumphs/i.test(String(option))) {
      player.setAttribute(JORRA_TASK_ATTRIBUTE, 1);
      setHelped(player, "lovakengj", HELPED_TASK_STARTED.lovakengj);
      sendHelped(player, "lovakengj");
      spawnAssassin(player, ASSASSIN_SHAYZIEN_ID, 1496, 3554);
      player.sendMessage("You speak the passphrase. An assassin leaps from the shadows!");
      return;
    }
  }

  function handleLine(event) {
    const { player, npcId } = event;
    if (!player || typeof player.getAttribute !== "function") return;
    let text = String(event.text ?? "");
    const stage = stageOf(player);
    if (text.includes("[player name]")) {
      text = text.replace(/\[player name\]/gi, String(player.getDisplayName?.() ?? ""));
      event.text = text;
    }
    handleCutsceneLine(player, text);

    // Once the accord cutscene has sent the player to gather the five Houses,
    // their invite conversations mark each leader as on their way.
    if (stage >= STAGE_HOUSES && stage < STAGE_MEETING) {
      if (LORD_TROBIN_IDS.has(npcId) && text.includes("I will join you there soon")) {
        markRecruited(player, "arceuus");
        return;
      }
      if (LORD_KANDUR_IDS.has(npcId) && text.includes("I will depart for Xeric's Lookout shortly")) {
        markRecruited(player, "hosidius");
        return;
      }
      if (LADY_VULCANA_IDS.has(npcId) && text.includes("I will come at once, but first")) {
        markRecruited(player, "lovakengj");
        return;
      }
      if (LADY_SHAUNA_IDS.has(npcId) && text.includes("you will seriously regret it")) {
        markRecruited(player, "piscarilius");
        return;
      }
      if (LORD_SHIRO_IDS.has(npcId) && text.includes("I will depart soon")) {
        markRecruited(player, "shayzien");
        return;
      }
    }

    if (MARTIN_STORY_IDS.has(npcId)) {
      // rsprox 243/970867 tick 5268
      if (stage === STAGE_FORTHOS && text.includes("There must be something hidden nearby")) {
        quest.setStage(player, STAGE_FORTHOS_SEARCH);
        return;
      }
      if (text.includes(MARTIN_SPLIT_TEXT) && stage >= STAGE_NOTE_READ && stage < STAGE_FORTHOS) {
        quest.setStage(player, STAGE_FORTHOS);
        player.sendMessage("You agree to meet Martin at the Forthos Ruins, north-east of the Woodcutting Guild.");
        return;
      }
      if (text.includes("Talk to Archeio in the Arceuus Library") && stage < STAGE_ARCHIVE) {
        quest.setStage(player, STAGE_ARCHIVE);
        return;
      }
      // Rose's notes end with a player line bidding Martin goodbye; that is the
      // transcript's marker to move on to the next meeting place.
      if (text.includes("I'll see you soon")) {
        if (stage >= STAGE_FORTHOS_NOTE && stage < STAGE_SETTLEMENT) {
          quest.setStage(player, STAGE_SETTLEMENT);
          player.sendMessage("Meet Martin at the Settlement Ruins, south-west of Wintertodt.");
          return;
        }
        if (stage >= STAGE_SETTLEMENT_DONE && stage < STAGE_FAUN) {
          quest.setStage(player, STAGE_FAUN);
          player.sendMessage("Meet Martin at The Legless Faun in southern Port Piscarilius.");
          return;
        }
      }
      if (text.includes("Evil only triumphs when the good do nothing") && stage >= STAGE_MEETING && stage < STAGE_ACCORD) {
        event.before = () => {
          if (!canTalkToJailedMartin(player) || countAttribute(player, MARTIN_PRISON_ATTRIBUTE)) return;
          player.setAttribute(MARTIN_PRISON_ATTRIBUTE, 1);
          sendHelped(player, "lovakengj");
        };
        return;
      }
      if (text.includes(MARTIN_ARRESTS_TEXT) && stage >= STAGE_MEETING && stage < STAGE_ACCORD) {
        markRecruited(player, "hosidius");
        return;
      }
      return;
    }

    if (stage === STAGE_ACCORD && text.includes("Lord Hosidius wants to have a word with you")) {
      player.setAttribute(FULLORE_ACCORD_ATTRIBUTE, 1);
      sendStage(player);
      return;
    }

    if (ASTEROS_IDS.has(npcId)) {
      // The chosen branch changes the respawn point as its confirming line shows, not when the talk opens.
      if (text === "Very well. From now on, you will respawn at Kourend Castle.") player.setAttribute(RESPAWN_ATTRIBUTE, RESPAWN_KOUREND);
      if (text === "Very well. From now on, you will respawn in Lumbridge.") player.setAttribute(RESPAWN_ATTRIBUTE, "");
      return;
    }

    if (FULLORE_STORY_IDS.has(npcId)) {
      if (text.includes(FULLORE_DEED_LODE_TEXT) && stage === STAGE_HOUSE && knowsOfDeeperLode(player)) {
        quest.setStage(player, STAGE_FULLORE_KINGSTOWN);
        player.sendMessage("The Deeper Lode is the pub in Lovakengj, north-west of Kingstown.");
        return;
      }
      return;
    }
    if (npcId === FUGGY_ID && text.includes("The ground shakes")) {
      // Recorded (832babad tick 2438): axes 0-2 shake at random 8, stopped four ticks later.
      const sender = player.getPacketSender();
      for (const axis of [0, 1, 2]) CameraShake.send(sender, "atmospheric", axis, 8, 0, 0);
      Scenes.later(player, 4, () => {
        for (const axis of [0, 1, 2]) CameraShake.send(sender, "atmospheric", axis, 0, 0, 0);
      });
      return;
    }

    if (npcId === FUGGY_ID && text.includes(FUGGY_SHIP_TEXT)) {
      player.setAttribute(FUGGY_TOLD_ATTRIBUTE, 1);
      if (stage < STAGE_FUGGY) {
        quest.setStage(player, STAGE_FUGGY);
        player.sendMessage("Sophia booked passage on Veos' ship in Port Piscarilius.");
      }
      return;
    }

    if (HERBERT_IDS.has(npcId) && text.includes(JUDGE_BEGIN_TEXT)) {
      if (stage < STAGE_JUDGE) {
        quest.setStage(player, STAGE_JUDGE);
        startJudgeAfterLine(player);
      }
      return;
    }

    if (KAHT_IDS.has(npcId)) {
      if (text.includes("lassst egg") && stage < STAGE_EGG) {
        player.setAttribute(KAHT_ASKED_ATTRIBUTE, 1);
        quest.setStage(player, STAGE_EGG);
        player.sendMessage("Search the lizardman egg piles south-west of the temple, across the stone bridge.");
      }
      return;
    }

    if (MORI_IDS.has(npcId)) {
      if (text.includes("molten glass") && text.includes("dark essence block") && stage >= STAGE_MEETING) {
        if (held(player, MOLTEN_GLASS_ITEM_ID) && held(player, DARK_ESSENCE_BLOCK_ITEM_ID)) {
          take(player, MOLTEN_GLASS_ITEM_ID, 1);
          take(player, DARK_ESSENCE_BLOCK_ITEM_ID, 1);
          give(player, DARK_NULLIFIER_ITEM_ID, 1, "Mori gives you a dark nullifier. Plant it in the Chasm of Fire.");
          setHelped(player, "piscarilius", HELPED_TASK_STARTED.piscarilius);
        } else {
          setHelped(player, "piscarilius", HELPED_TASK_STARTED.piscarilius - 1);
        }
      }
      return;
    }

    if (LORD_TROBIN_IDS.has(npcId) && stage >= STAGE_MEETING && stage < STAGE_ACCORD) {
      const helped = helpedValue(player, "arceuus");
      if (text.includes("the Tasakaal at Mount Karuulm") && helped < HELPED_TASK_STARTED.arceuus) {
        if (!held(player, BROKEN_REDIRECTOR_ITEM_ID)) give(player, BROKEN_REDIRECTOR_ITEM_ID, 1);
        setHelped(player, "arceuus", HELPED_TASK_STARTED.arceuus);
      } else if (text.includes("I will. While I have no desire to rule myself")) {
        setHelped(player, "arceuus", HELPED_DONE);
      }
      return;
    }

    if (LORD_KANDUR_IDS.has(npcId)) {
      if (stage >= STAGE_MEETING && stage < STAGE_ACCORD) {
        const helped = helpedValue(player, "hosidius");
        if (text.includes("I can go and take a look around this camp") && helped < HELPED_TASK_STARTED.hosidius) {
          setHelped(player, "hosidius", HELPED_TASK_STARTED.hosidius);
        } else if (text.includes("King Shayzien VII's journal") && helped >= HELPED_TASK_STARTED.hosidius + 1) {
          setHelped(player, "hosidius", HELPED_DONE);
        }
        return;
      }
      if (stage >= STAGE_ACCORD && stage < STAGE_ARREST) {
        if (text.includes("You should speak with Commander Fullore")) {
          player.setAttribute(KANDUR_ACCORD_ATTRIBUTE, 1);
          sendStage(player);
        }
        return;
      }
      return;
    }

    if (LADY_VULCANA_IDS.has(npcId) && stage >= STAGE_MEETING && stage < STAGE_ACCORD) {
      if (text.includes("Let me chat to Commander Fullore about this") &&
        helpedValue(player, "lovakengj") < HELPED_TASK_STARTED.lovakengj - 1) {
        setHelped(player, "lovakengj", HELPED_TASK_STARTED.lovakengj - 1);
      } else if (text.includes("sign the accord")) {
        setHelped(player, "lovakengj", HELPED_DONE);
        player.sendMessage("Lady Lovakengj agrees to sign the new accord.");
      }
      return;
    }

    if (PHILEAS_IDS.has(npcId) && stage >= STAGE_MEETING && stage < STAGE_ACCORD) {
      // He can be spoken to while the Barbarian Warlord lives, and the favour still needs that fight.
      if (text.includes("I'll go get help") && helpedValue(player, "hosidius") > HELPED_TASK_STARTED.hosidius) {
        setHelped(player, "hosidius", HELPED_TASK_STARTED.hosidius + 2);
      }
      return;
    }

    if (LADY_SHAUNA_IDS.has(npcId) && stage >= STAGE_MEETING && stage < STAGE_ACCORD) {
      if (text.includes("Mori") && helpedValue(player, "piscarilius") < HELPED_TASK_STARTED.piscarilius) {
        markRecruited(player, "piscarilius");
        player.setAttribute(SHAUNA_ASKED_ATTRIBUTE, 1);
        sendHelped(player, "piscarilius");
      } else if (text.includes("still a stupid idea")) {
        setHelped(player, "piscarilius", HELPED_DONE);
      }
      return;
    }

    if (LORD_SHIRO_IDS.has(npcId) && stage >= STAGE_MEETING && stage < STAGE_ACCORD) {
      if (text.includes("private office")) {
        setHelped(player, "shayzien", HELPED_TASK_STARTED.shayzien);
        player.sendMessage("The journal is hidden in Lord Hosidius' private office at the Hosidius Vinery.");
      }
      return;
    }

    if (text.includes(ACCORD_NAMED_TEXT)) {
      advance(player, STAGE_ACCORD);
    }
  }

  // ==========================================================================
  // Dialogue cutscenes: the transcript dialogues play inside QuestScenes; their
  // action steps (begin/transition/end) drive the staging, as the recordings show.
  // Holds use the dialogue's `wait(resume)` so a beat plays out before the next line.
  // Every exit (end action, dialogue closed early by the watchdog, death, logout)
  // restores the camera, controls, tabs and fade through Scenes.end/beforeEnd.
  // ==========================================================================

  const CAMERA_SNAP = { rate: 232, rate2: 100 }; // the recordings' cutscenes-open shot

  const atTile = (player) => { const at = player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };

  function openCutscene(player, name, bounds, { exit = null, abort = null, rules = {} } = {}) {
    if (Scenes.get(player) || player.getHitpoints() <= 0) return null;
    const [x, y, z] = atTile(player);
    // The talk tile stays in bounds: leaving a scene's tiles ends it, and the player waits there until the first shot.
    const scene = Scenes.open(player, name, [...bounds, [x - 1, x + 1, y - 1, y + 1, z]], {
      ...rules,
      beforeEnd() {
        Scenes.closeFade(player);
        player.getPacketSender().sendVarbit(VARBIT_BUSY, 0);
        // A beat's idle entry would otherwise hold the chat with nothing left to release it.
        if (scene.data.waiting) player.getDialogueManager().reset();
      },
    });
    scene.data = { exit, abort: abort ?? exit, waiting: false, done: false, walk: 0 };
    player.getPacketSender().sendVarbit(VARBIT_BUSY, 1);
    Scenes.controls(player, true, true);
    Scenes.fade(player, true);
    watchCutscene(scene);
    return scene;
  }

  /** If the dialogue closes without its end action (natural end, Escape where not held), the scene still closes. */
  function watchCutscene(scene) {
    const player = scene.owner;
    let closed = 0;
    const poll = () => {
      if (Scenes.get(player) !== scene || scene.data.done) return;
      if (Scenes.chatOpen(player)) closed = 0;
      else if (++closed >= 2) return abortCutscene(player);
      Scenes.later(scene, 1, poll);
    };
    Scenes.later(scene, 1, poll);
  }

  /** Fade out, move to the exit tile, end the scene and fade back in. No exit tile: end at once (the Judge's pier takes over). */
  function finishCutscene(player, scene, exitTile, { cycles = 50 } = {}) {
    if (!scene || Scenes.get(player) !== scene || scene.data.done) return;
    scene.data.done = true;
    // The meeting seen to its end is what moves the quest on (9405d683 tick 4298).
    if (scene.name === ANDREWS_SCENE && stageOf(player) === STAGE_JUDGE_KILLED) quest.setStage(player, STAGE_JUDGE_DEAD);
    if (!exitTile) {
      Scenes.end(player, false);
      return;
    }
    Scenes.fade(player, true, cycles);
    Scenes.later(scene, 2, () => {
      if (Scenes.get(player) !== scene) return;
      if (player.getHitpoints() > 0) Scenes.place(player, exitTile);
      Scenes.end(player, false);
      Scenes.fade(player, false);
    });
  }

  function abortCutscene(player) {
    const scene = cutsceneOf(player);
    if (scene) finishCutscene(player, scene, scene.data.abort);
  }

  /** Hold the conversation `ticks` while `fn` stages the beat, then carry on. A scene that ends first drops the held chat (beforeEnd). */
  function beat(scene, event, ticks, fn) {
    const player = scene.owner;
    event.handled = true;
    event.wait = (resume) => {
      scene.data.waiting = true;
      Scenes.later(scene, ticks, () => {
        if (Scenes.get(player) !== scene || scene.data.done || player.getHitpoints() <= 0) return;
        fn();
        scene.data.waiting = false;
        resume();
      });
    };
  }

  /** A later shot of the scene; none moves a player who is dying (the death then ends the scene). */
  function shot(scene, ticks, fn) {
    Scenes.later(scene, ticks, () => { if (scene.owner.getHitpoints() > 0) fn(); });
  }

  /**
   * The player walks a recorded step. The scene's controls block movement, under which a walk never starts, so
   * movement is let go for the walk and held again once the path is spent; `delay` waits out a placement this tick.
   */
  function walkPlayer(scene, tile, delay = 0) {
    const player = scene.owner;
    const walk = ++scene.data.walk;
    const queue = player.getMovementQueue();
    const start = () => {
      if (Scenes.get(player) !== scene || scene.data.walk !== walk) return;
      queue.reset().setBlockMovement(false);
      Scenes.walk(player, tile);
      let ticks = 0;
      const hold = () => {
        if (Scenes.get(player) !== scene || scene.data.walk !== walk) return;
        if (queue.size() > 0 && ++ticks < 30) return Scenes.later(scene, 1, hold);
        queue.reset().setBlockMovement(true);
      };
      Scenes.later(scene, 1, hold);
    };
    if (delay > 0) Scenes.later(scene, delay, start);
    else start();
  }

  /** Live ends the basement cutscene on any click outside the chatbox and puts the player back in the shack (Wiki). */
  function handleBasementClick({ player }) {
    if (!player || Scenes.get(player)?.name !== PRINCESS_SCENE) return;
    player.getDialogueManager().reset();
    abortCutscene(player);
  }

  function sceneActor(scene, id, tile, faceTile) {
    return Scenes.actor(scene, id, tile, faceTile);
  }

  function clearSceneActors(scene) {
    for (const npc of [...scene.actors]) Scenes.removeActor(scene, npc);
  }

  // --- Beginnings -----------------------------------------------------------

  function enterKingstown(player, event) {
    const scene = openCutscene(player, KINGSTOWN_SCENE, [[1600, 1692, 3655, 3692, 0]], { exit: [1677, 3674, 0] });
    if (!scene) return;
    beat(scene, event, 2, () => {
      Scenes.place(player, [1668, 3673, 0]);
      Scenes.face(player, [1675, 3673]);
      sceneActor(scene, NpcIdentifiers.COMMANDER_FULLORE_2, [1668, 3674, 0], [1675, 3674]);
      sceneActor(scene, CUTSCENE_TOMAS_ID, [1677, 3674, 0], [1677, 3673]);
      sceneActor(scene, CUTSCENE_GINEA_ID, [1677, 3673, 0], [1677, 3674]);
      Scenes.camera(player, [1683, 3672, 470], [1672, 3675, 270], CAMERA_SNAP);
      Scenes.fade(player, false);
    });
  }

  function enterPort(player, event) {
    const scene = openCutscene(player, PORT_SCENE, [[1804, 1844, 3676, 3704, 0]], { rules: { musicTrack: 450 } });
    if (!scene) return;
    beat(scene, event, 2, () => {
      Scenes.place(player, [1824, 3690, 0]);
      Scenes.face(player, [1814, 3689]);
      scene.data.fullore = sceneActor(scene, NpcIdentifiers.COMMANDER_FULLORE_2, [1814, 3689, 0], [1824, 3689]);
      Scenes.camera(player, [1815, 3683, 660], [1824, 3704, 220], CAMERA_SNAP);
      Scenes.camera(player, [1824, 3683, 660], [1824, 3704, 220], { rate: 3, rate2: 0 }, { rate: 1, rate2: 0 });
      Scenes.fade(player, false);
    });
  }

  /**
   * The meeting with Councillor Andrews follows the Judge's death without a talk (9405d683 ticks 4179-4300): dark under
   * an empty box, set down at 1620,3669 two ticks on with Fullore and Andrews; the shot and the walk to 1615,3669 at nine,
   * the light at ten, his first line at thirteen. The talk ends the scene at the end of its last line.
   */
  function beginAndrews(player) {
    const scene = openCutscene(player, ANDREWS_SCENE, [[1600, 1630, 3660, 3692, 0]], { exit: [1615, 3669, 0] });
    if (!scene) return;
    Scenes.hold(player);
    shot(scene, 2, () => {
      Scenes.place(player, [1620, 3669, 0]);
      Scenes.face(player, [1618, 3669]);
      scene.data.fullore = sceneActor(scene, NpcIdentifiers.COMMANDER_FULLORE_2, [1613, 3668, 0], [1613, 3670]);
      scene.data.andrews = sceneActor(scene, CUTSCENE_ANDREWS_ID, [1613, 3670, 0], [1613, 3668]);
    });
    shot(scene, 9, () => {
      Scenes.camera(player, [1621, 3669, 490], [1611, 3669, 290], CAMERA_SNAP);
      walkPlayer(scene, [1615, 3669, 0]);
    });
    Scenes.later(scene, 10, () => Scenes.fade(player, false));
    shot(scene, 13, () => {
      if (!play(player, CUTSCENE_ANDREWS_ID, ANDREWS_MEETING)) finishCutscene(player, scene, scene.data.exit);
    });
  }

  function beginArrest(player) {
    const scene = openCutscene(player, ARREST_SCENE, [[1760, 1790, 3670, 3695, 0], [1760, 1790, 3670, 3695, 1]], { exit: [1772, 3683, 1] });
    if (scene) {
      shot(scene, 2, () => {
        Scenes.place(player, [1770, 3683, 1]);
        Scenes.face(player, [1772, 3683]);
      });
    }
    play(player, 10890, "kourend-s-last-princess-martin-s-arrest");
  }

  function enterBasement(player) {
    const scene = openCutscene(player, PRINCESS_SCENE, [[1270, 1292, 3752, 3772, 0], [1175, 1205, 10250, 10285, 0]],
      { exit: [1187, 10264, 0], abort: [SHACK_LANDING.x, SHACK_LANDING.y, 0] });
    if (!scene) return false;
    shot(scene, 2, () => {
      Scenes.place(player, [1182, 10264, 0]);
      Scenes.face(player, [1184, 10264]);
      scene.data.orson = sceneActor(scene, CUTSCENE_MAN_ID, [1188, 10271, 0], [1188, 10273]);
      Scenes.camera(player, [1191, 10264, 400], [1181, 10264, 200], CAMERA_SNAP);
    });
    Scenes.later(scene, 4, () => {
      Scenes.fade(player, false);
      walkPlayer(scene, [1185, 10264, 0]);
    });
    return true;
  }

  function enterLookout(player, event) {
    const scene = openCutscene(player, LOOKOUT_SCENE, [[1580, 1600, 3515, 3535, 0], [1555, 1585, 9945, 9970, 0]], { exit: atTile(player) });
    if (!scene) return;
    beat(scene, event, 2, () => {
      Scenes.place(player, [1565, 9951, 0]);
      Scenes.face(player, [1566, 9953]);
      const face = [1566, 9953];
      scene.data.actors = {
        shayzien: sceneActor(scene, CUTSCENE_SHIRO_ID, [1568, 9953, 0], face),
        trobin: sceneActor(scene, CUTSCENE_TROBIN_ID, [1568, 9955, 0], face),
        vulcana: sceneActor(scene, CUTSCENE_VULCANA_ID, [1564, 9955, 0], face),
        orson: sceneActor(scene, CUTSCENE_ORSON_ID, [1562, 9953, 0], face),
        kandur: sceneActor(scene, CUTSCENE_KANDUR_ID, [1566, 9956, 0], face),
        fullore: sceneActor(scene, NpcIdentifiers.COMMANDER_FULLORE_2, [1567, 9951, 0], face),
        shauna: sceneActor(scene, CUTSCENE_SHAUNA_ID, [1569, 9951, 0], face),
      };
      Scenes.camera(player, [1558, 9954, 780], [1566, 9953, 80], CAMERA_SNAP);
      Scenes.fade(player, false);
    });
  }

  function enterAccordOutdoors(player, event) {
    const scene = openCutscene(player, ACCORD_SCENE, [[1578, 1600, 3512, 3540, 0], [1555, 1585, 9945, 9970, 0]], { exit: atTile(player) });
    if (!scene) return;
    beat(scene, event, 2, () => {
      Scenes.place(player, [1589, 3522, 0]);
      Scenes.face(player, [1592, 3522]);
      scene.data.fullore = sceneActor(scene, NpcIdentifiers.COMMANDER_FULLORE_2, [1589, 3523, 0], [1592, 3523]);
      scene.data.body = sceneActor(scene, CUTSCENE_ORSON_BODY_ID, [1594, 3522, 0], [1594, 3523]);
      Scenes.camera(player, [1584, 3520, 900], [1594, 3523, 5], CAMERA_SNAP);
      Scenes.fade(player, false);
      walkPlayer(scene, [1592, 3522, 0], 1);
      Scenes.walk(scene.data.fullore, [1592, 3523, 0]);
    });
  }

  function beginCouncil(player) {
    const scene = openCutscene(player, COUNCIL_SCENE, [[1618, 1652, 3668, 3700, 0], [1602, 1624, 3666, 3680, 1]], { exit: atTile(player) });
    if (!scene) return;
    shot(scene, 2, () => {
      Scenes.place(player, [1634, 3692, 0]);
      Scenes.face(player, [1634, 3684]);
      const guardIds = [10915, 10914, 10913, 10915, 10916, 10913, 10914, 10916];
      scene.data.actors = {};
      guardIds.forEach((id, i) => {
        scene.data.actors[`guard${i}`] = sceneActor(scene, id, [1628 + i, 3680, 0], [1628 + i, 3684]);
      });
      for (let i = 0; i < CASTLE_PROTESTER_COUNT; i++) {
        const x = 1626 + (i % 8) * 2, y = 3683 + Math.floor(i / 8) * 2;
        scene.data.actors[`protester${i}`] = sceneActor(scene, CASTLE_PROTESTER_FIRST_ID + i, [x, y, 0], [x, 3680]);
      }
      scene.data.rachelle = sceneActor(scene, CUTSCENE_RACHELLE_ID, [1634, 3681, 0], [1634, 3684]);
      Scenes.camera(player, [1626, 3688, 700], [1634, 3682, 600], CAMERA_SNAP);
    });
    Scenes.later(scene, 4, () => Scenes.fade(player, false));
  }

  function enterCoronation(player, event) {
    const scene = openCutscene(player, CORONATION_SCENE, [[1618, 1660, 3676, 3702, 0], [1606, 1624, 3668, 3680, 1]],
      { exit: [1617, 3669, 0], abort: atTile(player), rules: { musicTrack: 697 } });
    if (!scene) return;
    beat(scene, event, 2, () => {
      Scenes.place(player, [1652, 3688, 0]);
      Scenes.face(player, [1642, 3688]);
      const centre = [1636, 3688];
      scene.data.actors = {
        king: sceneActor(scene, CUTSCENE_KING_ID, [1630, 3688, 0], [1640, 3688]),
        zyanyi: sceneActor(scene, CUTSCENE_ZYANYI_ID, [1633, 3688, 0], [1630, 3688]),
        martin: sceneActor(scene, CUTSCENE_MARTIN_ID, [1648, 3688, 0], [1640, 3688]),
        trobin: sceneActor(scene, CUTSCENE_TROBIN_ID, [1641, 3681, 0], centre),
        fullore: sceneActor(scene, NpcIdentifiers.COMMANDER_FULLORE_2, [1633, 3680, 0], centre),
        roald: sceneActor(scene, NpcIdentifiers.KING_ROALD_6, [1644, 3691, 0], centre),
        amik: sceneActor(scene, NpcIdentifiers.SIR_AMIK_VARZE_6, [1645, 3692, 0], centre),
        tiffy: sceneActor(scene, NpcIdentifiers.SIR_TIFFY_CASHIEN_6, [1635, 3698, 0], centre),
        lathas: sceneActor(scene, NpcIdentifiers.KING_LATHAS_4, [1646, 3682, 0], centre),
        horacio: sceneActor(scene, NpcIdentifiers.DUKE_HORACIO_4, [1641, 3685, 0], centre),
        ellamaria: sceneActor(scene, NpcIdentifiers.QUEEN_ELLAMARIA_2, [1641, 3686, 0], centre),
        artur: sceneActor(scene, NpcIdentifiers.ARTUR_HOSIDIUS_3, [1630, 3681, 0], centre),
        asteros: sceneActor(scene, NpcIdentifiers.ASTEROS_ARCEUUS_3, [1633, 3695, 0], centre),
        pandur: sceneActor(scene, NpcIdentifiers.PANDUR_HOSIDIUS, [1630, 3695, 0], centre),
        elena: sceneActor(scene, NpcIdentifiers.ELENA_HOSIDIUS_2, [1630, 3696, 0], centre),
        vulcana: sceneActor(scene, CUTSCENE_VULCANA_ID, [1641, 3695, 0], centre),
        shauna: sceneActor(scene, CUTSCENE_SHAUNA_ID, [1645, 3682, 0], centre),
        ginea: sceneActor(scene, CUTSCENE_GINEA_ID, [1632, 3679, 0], centre),
      };
      CUTSCENE_KUALTI_IDS.forEach((id, i) => {
        scene.data.actors[`kualti${i}`] = sceneActor(scene, id, [1634, 3685 + i, 0], [1630, 3688]);
      });
      Scenes.camera(player, [1656, 3688, 900], [1642, 3688, 300], CAMERA_SNAP);
      Scenes.fade(player, false);
    });
  }
  // --- Port confrontation ---------------------------------------------------

  function portHughesArrives(player, scene) {
    const hughes = sceneActor(scene, CUTSCENE_SOPHIA_ID, [1810, 3689, 0], [1819, 3689]);
    scene.data.hughes = hughes;
    Scenes.walk(hughes, [1819, 3689, 0]);
    scene.rules.musicTrack = 701; // Confrontation (recorded)
    player.getPacketSender().sendSong(701);
    Scenes.camera(player, [1832, 3690, 680], [1815, 3690, 40], { rate: 3, rate2: 0 }, { rate: 2, rate2: 0 });
  }

  function portHughesCasts(scene) {
    const hughes = scene.data.hughes;
    if (!hughes) return;
    hughes.performAnimation(new Animation(1979)); // zaros_vertical_casting
    hughes.performGraphic(Graphic.delayed(1912, 30, 56)); // akd_judge_summon
  }

  function portHughesBurns(player, scene) {
    const hughes = scene.data.hughes;
    if (!hughes) return;
    hughes.performAnimation(new Animation(8644)); // drakan_incinerate_death
    hughes.performGraphic(new Graphic(1813)); // drakan_incinerate_death spotanim
    Scenes.later(scene, 3, () => {
      Scenes.removeActor(scene, hughes);
      const judge = sceneActor(scene, CUTSCENE_JUDGE_ID, [1818, 3688, 0], [1824, 3688]);
      judge.performAnimation(new Animation(4681)); // demon_update_appear
    });
  }

  // --- Martin's arrest --------------------------------------------------------

  function arrestBalcony(player, scene, event) {
    beat(scene, event, 2, () => {
      Scenes.camera(player, [1775, 3677, 500], [1771, 3685, 300], CAMERA_SNAP);
      Scenes.fade(player, false);
      walkPlayer(scene, [1772, 3683, 1]);
    });
  }

  function arrestGround(player, scene) {
    Scenes.place(player, [1772, 3683, 0]);
    Scenes.face(player, [1779, 3682]);
    scene.data.tomas = sceneActor(scene, CUTSCENE_TOMAS_BIG_ID, [1783, 3682, 0], [1776, 3682]);
    scene.data.martin = sceneActor(scene, CUTSCENE_MARTIN_BIG_ID, [1779, 3682, 0], [1787, 3682]);
    sceneActor(scene, CUTSCENE_GUARD_2_ID, [1784, 3684, 0], [1779, 3683]);
    sceneActor(scene, CUTSCENE_GUARD_ID, [1784, 3681, 0], [1779, 3682]);
    Scenes.camera(player, [1785, 3673, 750], [1782, 3683, 20], CAMERA_SNAP);
  }

  // --- The Sleeping Princess --------------------------------------------------

  function princessPans(player, scene, event) {
    beat(scene, event, 6, () => {
      Scenes.camera(player, [1186, 10269, 400], [1186, 10259, 200], { rate: 5, rate2: 0 });
    });
  }

  function princessManAppears(scene, event) {
    beat(scene, event, 3, () => {
      const player = scene.owner;
      Scenes.camera(player, [1181, 10264, 400], [1191, 10264, 200], { rate: 5, rate2: 0 });
      if (scene.data.orson) Scenes.walk(scene.data.orson, [1188, 10266, 0]);
    });
  }

  function princessFulloreArrives(player, scene, event) {
    beat(scene, event, 2, () => {
      Scenes.fade(player, true);
      shot(scene, 2, () => {
        Scenes.place(player, [1186, 10265, 0]);
        Scenes.face(player, [1188, 10265]);
        if (scene.data.orson) Scenes.removeActor(scene, scene.data.orson);
        scene.data.orson = sceneActor(scene, CUTSCENE_ORSON_ID, [1188, 10271, 0], [1188, 10273]);
        scene.data.fullore = sceneActor(scene, NpcIdentifiers.COMMANDER_FULLORE_2, [1186, 10263, 0], [1188, 10263]);
        Scenes.camera(player, [1183, 10264, 800], [1190, 10264, 20], CAMERA_SNAP);
        Scenes.fade(player, false);
        walkPlayer(scene, [1188, 10265, 0], 1);
        Scenes.walk(scene.data.fullore, [1188, 10263, 0]);
        Scenes.later(scene, 10, () => Scenes.camera(player, [1183, 10262, 400], [1192, 10267, 380], CAMERA_SNAP));
      });
    });
  }

  function princessOrsonOut(scene) {
    if (scene.data.orson) Scenes.walk(scene.data.orson, [1188, 10266, 0]);
    walkPlayer(scene, [1187, 10264, 0]);
  }

  // --- Rose's Accord ------------------------------------------------------------

  function accordBasement(player, scene, event) {
    beat(scene, event, 2, () => {
      Scenes.fade(player, true);
      shot(scene, 2, () => {
        clearSceneActors(scene);
        Scenes.place(player, [1565, 9951, 0]);
        Scenes.face(player, [1566, 9953]);
        const face = [1566, 9953];
        scene.data.actors = {
          trobin: sceneActor(scene, CUTSCENE_TROBIN_ID, [1568, 9955, 0], face),
          vulcana: sceneActor(scene, CUTSCENE_VULCANA_ID, [1565, 9955, 0], face),
          fullore: sceneActor(scene, NpcIdentifiers.COMMANDER_FULLORE_2, [1567, 9951, 0], face),
          shauna: sceneActor(scene, CUTSCENE_SHAUNA_ID, [1569, 9951, 0], face),
        };
        Scenes.camera(player, [1558, 9954, 780], [1566, 9953, 80], CAMERA_SNAP);
        Scenes.fade(player, false);
      });
    });
  }

  function accordLeadersArrive(scene) {
    const shayzien = sceneActor(scene, CUTSCENE_SHIRO_ID, [1564, 9950, 0], [1564, 9953]);
    Scenes.walk(shayzien, [1568, 9950, 0]);
    Scenes.walk(shayzien, [1568, 9953, 0]);
    const kandur = sceneActor(scene, CUTSCENE_KANDUR_ID, [1564, 9950, 0], [1564, 9953]);
    Scenes.walk(kandur, [1564, 9953, 0]);
    scene.data.actors.shayzien = shayzien;
    scene.data.actors.kandur = kandur;
  }

  // --- The Council's arrest -----------------------------------------------------

  function councilLeadersArrive(scene) {
    const shayzien = sceneActor(scene, CUTSCENE_SHIRO_ID, [1622, 3686, 0], [1631, 3686]);
    const kandur = sceneActor(scene, CUTSCENE_KANDUR_ID, [1622, 3688, 0], [1631, 3688]);
    const fullore = sceneActor(scene, NpcIdentifiers.COMMANDER_FULLORE_2, [1622, 3690, 0], [1631, 3690]);
    Scenes.walk(shayzien, [1631, 3686, 0]);
    Scenes.walk(kandur, [1631, 3688, 0]);
    Scenes.walk(fullore, [1631, 3690, 0]);
    walkPlayer(scene, [1634, 3686, 0]);
    Scenes.camera(scene.owner, [1639, 3684, 460], [1634, 3686, 160], CAMERA_SNAP);
  }

  function councilMeeting(player, scene, event) {
    beat(scene, event, 2, () => {
      Scenes.fade(player, true, 30);
      shot(scene, 2, () => {
        clearSceneActors(scene);
        Scenes.place(player, [1607, 3674, 1]);
        Scenes.face(player, [1613, 3674]);
        const actors = {
          kandur: sceneActor(scene, CUTSCENE_KANDUR_BIG_ID, [1608, 3673, 1], [1614, 3673]),
          shayzien: sceneActor(scene, CUTSCENE_SHIRO_BIG_ID, [1608, 3672, 1], [1614, 3672]),
          andrews: sceneActor(scene, CUTSCENE_ANDREWS_ID, [1619, 3673, 1], [1616, 3673]),
          unkar: sceneActor(scene, CUTSCENE_UNKAR_ID, [1620, 3674, 1], [1616, 3673]),
          guardA: sceneActor(scene, CUTSCENE_GUARD_ALT_ID, [1616, 3676, 1], [1616, 3673]),
          guardB: sceneActor(scene, CUTSCENE_GUARD_2_ALT_ID, [1616, 3670, 1], [1616, 3673]),
          royalA: sceneActor(scene, CUTSCENE_ROYAL_GUARD_ID, [1618, 3672, 1], [1616, 3672]),
          royalB: sceneActor(scene, CUTSCENE_ROYAL_GUARD_2_ID, [1618, 3674, 1], [1616, 3674]),
          fullore: sceneActor(scene, NpcIdentifiers.COMMANDER_FULLORE_2, [1607, 3672, 1], [1613, 3672]),
          trobin: sceneActor(scene, CUTSCENE_TROBIN_ID, [1606, 3672, 1], [1612, 3672]),
          vulcana: sceneActor(scene, CUTSCENE_VULCANA_ID, [1606, 3673, 1], [1612, 3673]),
          shauna: sceneActor(scene, CUTSCENE_SHAUNA_ID, [1606, 3674, 1], [1612, 3674]),
        };
        scene.data.actors = actors;
        Scenes.walk(actors.kandur, [1609, 3673, 1]);
        Scenes.walk(actors.shayzien, [1609, 3672, 1]);
        Scenes.walk(actors.fullore, [1608, 3672, 1]);
        Scenes.walk(actors.trobin, [1607, 3672, 1]);
        Scenes.walk(actors.vulcana, [1607, 3673, 1]);
        Scenes.walk(actors.shauna, [1607, 3674, 1]);
        walkPlayer(scene, [1608, 3674, 1], 1);
        Scenes.camera(player, [1608, 3671, 490], [1621, 3674, 190], CAMERA_SNAP);
        Scenes.fade(player, false);
      });
    });
  }

  function councilGuardsLeave(scene) {
    const { royalA, royalB } = scene.data.actors ?? {};
    if (royalA) Scenes.walk(royalA, [1618, 3682, 1]);
    if (royalB) Scenes.walk(royalB, [1618, 3684, 1]);
    Scenes.later(scene, 10, () => {
      if (royalA) Scenes.removeActor(scene, royalA);
      if (royalB) Scenes.removeActor(scene, royalB);
    });
  }

  function councilKnockout(scene) {
    const { guardA, andrews } = scene.data.actors ?? {};
    if (guardA) {
      Scenes.face(guardA, [1619, 3673]);
      guardA.performAnimation(new Animation(422)); // human_unarmedpunch
    }
    if (andrews) {
      Scenes.later(scene, 1, () => andrews.performAnimation(new Animation(9101))); // human_death_loop
    }
  }

  // --- Coronation ---------------------------------------------------------------

  function coronationThrone(player, scene, event) {
    beat(scene, event, 2, () => {
      Scenes.fade(player, true);
      shot(scene, 2, () => {
        clearSceneActors(scene);
        Scenes.place(player, [1612, 3673, 1]);
        Scenes.face(player, [1615, 3673]);
        scene.data.king = sceneActor(scene, CUTSCENE_KING_ID, [1620, 3673, 1], [1614, 3673]);
        Scenes.camera(player, [1612, 3670, 490], [1621, 3671, 190], CAMERA_SNAP);
        Scenes.fade(player, false);
        walkPlayer(scene, [1615, 3673, 1], 1);
      });
    });
  }

  function coronationKnife(player, scene) {
    if (scene.data.king) Scenes.removeActor(scene, scene.data.king);
    const king = scene.data.king = sceneActor(scene, CUTSCENE_KING_BIG_ID, [1619, 3673, 1], [1614, 3673]);
    const assassin = scene.data.assassin = sceneActor(scene, CUTSCENE_ASSASSIN_ID, [1621, 3673, 1], [1619, 3673]);
    assassin.performGraphic(new Graphic(409)); // abyssal_demon_teleport
    player.getPacketSender().sendSong(701);
    Scenes.walk(king, [1616, 3673, 1]);
    assassin.performAnimation(new Animation(929)); // human_stake2
    player.getPacketSender().sendProjectile(assassin.getLocation(), king.getLocation(), 0, 49, 1921, 163, 146, null, 41, 15, 11);
  }

  function coronationKingFalls(scene) {
    if (scene.data.king) Scenes.removeActor(scene, scene.data.king);
    const king = scene.data.king = sceneActor(scene, CUTSCENE_KING_DOWN_ID, [1616, 3673, 1], [1612, 3673]);
    king.performAnimation(new Animation(9101)); // human_death_loop
    if (scene.data.assassin) Scenes.face(scene.data.assassin, [1615, 3673]);
  }

  // --- Dispatch -----------------------------------------------------------------

  /** Stage directions of the cutscenes above. True when the step is spent (the dialogue then carries on). */
  function handleCutsceneAction(event) {
    const { player, stepId } = event;
    if (!player || typeof player.getAttribute !== "function") return false;
    const scene = cutsceneOf(player);
    switch (stepId) {
      // A step's stage goes on whether or not its scene could open: one that could not must not stall the quest.
      // The trip goes from this step, the talk's last click: held to the player still being by Fullore, alive and free (LastClick).
      case "d8IG31":
        if (!talkMaySetOff(event)) return true;
        advance(player, STAGE_HOUSE);
        enterKingstown(player, event);
        return true;
      case "231zxS": if (scene?.name === KINGSTOWN_SCENE) finishCutscene(player, scene, [1677, 3674, 0]); return true;
      case "wlKZ4D": enterPort(player, event); return true;
      case "6QOGRc": if (scene?.name === PORT_SCENE) portHughesArrives(player, scene); return true;
      case "1EkpG2": portHughesCasts(scene); return true;
      case "gWoLVD": if (scene?.name === PORT_SCENE) portHughesBurns(player, scene); return true;
      case "f56Idz": if (scene?.name === ANDREWS_SCENE && scene.data.andrews) Scenes.walk(scene.data.andrews, [1613, 3686, 0]); return true;
      case "m_Z6Ey": if (scene?.name === ANDREWS_SCENE && scene.data.fullore) Scenes.walk(scene.data.fullore, [1620, 3668, 0]); return true;
      case "3ptK2K": if (scene?.name === ARREST_SCENE) arrestBalcony(player, scene, event); return true;
      case "s2Knyp": if (scene?.name === ARREST_SCENE) arrestGround(player, scene); return true;
      case "RHcx_4": if (scene?.name === PRINCESS_SCENE) princessPans(player, scene, event); return true;
      case "na8xLx": if (scene?.name === PRINCESS_SCENE) princessManAppears(scene, event); return true;
      case "VgRDPt": if (scene?.name === PRINCESS_SCENE) princessFulloreArrives(player, scene, event); return true;
      case "_L4ost": if (scene?.name === PRINCESS_SCENE) princessOrsonOut(scene); return true;
      case "NNKsTw": advance(player, STAGE_MEETING); enterLookout(player, event); return true;
      case "B9lKpC": {
        const kandur = scene?.data.actors?.kandur;
        if (scene?.name === LOOKOUT_SCENE && kandur) {
          Scenes.walk(kandur, [1566, 9955, 0]);
          kandur.performAnimation(new Animation(832)); // human_pickuptable
          player.getPacketSender().sendSoundEffect(2739, 1, 0);
        }
        return true;
      }
      case "UxZG8S": if (scene?.name === LOOKOUT_SCENE) finishCutscene(player, scene, scene.data.exit); return true;
      case "k3QL50": advance(player, STAGE_ACCORD); enterAccordOutdoors(player, event); return true;
      case "8SiDYx": if (scene?.name === ACCORD_SCENE) accordBasement(player, scene, event); return true;
      case "2CIliL": if (scene?.name === ACCORD_SCENE) accordLeadersArrive(scene); return true;
      case "lwB0ru": if (scene?.name === ACCORD_SCENE) finishCutscene(player, scene, scene.data.exit); return true;
      case "1V4vkQ": {
        if (stageOf(player) >= STAGE_ACCORD) advance(player, STAGE_ARREST);
        if (scene?.name === COUNCIL_SCENE) councilLeadersArrive(scene);
        return true;
      }
      case "wANP4I": if (scene?.name === COUNCIL_SCENE) councilMeeting(player, scene, event); return true;
      case "mSVhed": if (scene?.name === COUNCIL_SCENE) councilGuardsLeave(scene); return true;
      case "2OT96R": if (scene?.name === COUNCIL_SCENE) councilKnockout(scene); return true;
      case "C4IzdV": {
        if (stageOf(player) >= STAGE_ARREST) advance(player, STAGE_CORONATION);
        if (scene?.name === COUNCIL_SCENE) finishCutscene(player, scene, scene.data.exit);
        return true;
      }
      case "dtzThL": enterCoronation(player, event); return true;
      case "VjcdfU":
        if (scene?.name === CORONATION_SCENE) {
          walkPlayer(scene, [1640, 3682, 0]);
          Scenes.camera(player, [1651, 3685, 680], [1637, 3680, 500], { rate: 2, rate2: 0 }, { rate: 1, rate2: 0 });
        }
        return true;
      case "ulYTOM":
        if (scene?.name === CORONATION_SCENE) {
          walkPlayer(scene, [1634, 3681, 0]);
          if (scene.data.actors?.fullore) Scenes.walk(scene.data.actors.fullore, [1634, 3682, 0]);
          Scenes.camera(player, [1645, 3681, 500], [1631, 3683, 400], { rate: 4, rate2: 0 }, { rate: 1, rate2: 0 });
          Scenes.later(scene, 3, () => Scenes.camera(player, [1641, 3677, 500], [1628, 3690, 400], { rate: 4, rate2: 0 }, { rate: 2, rate2: 0 }));
        }
        return true;
      case "29xCAw":
        if (scene?.name === CORONATION_SCENE) {
          Scenes.camera(player, [1638, 3684, 500], [1627, 3690, 200], CAMERA_SNAP);
          Scenes.later(scene, 3, () => Scenes.camera(player, [1641, 3677, 500], [1628, 3690, 400], CAMERA_SNAP));
        }
        return true;
      case "yInr-Y":
        if (scene?.name === CORONATION_SCENE) {
          const zyanyi = scene.data.actors?.zyanyi;
          if (zyanyi) Scenes.walk(zyanyi, [1643, 3694, 0]);
          const kualti = CUTSCENE_KUALTI_IDS.map((_, i) => scene.data.actors?.[`kualti${i}`]).filter(Boolean);
          for (const guard of kualti) Scenes.walk(guard, [1642, 3693, 0]);
          Scenes.later(scene, 10, () => {
            if (zyanyi) Scenes.removeActor(scene, zyanyi);
            for (const guard of kualti) Scenes.removeActor(scene, guard);
          });
        }
        return true;
      case "MqhlDI":
        if (scene?.name === CORONATION_SCENE) {
          walkPlayer(scene, [1633, 3688, 0]);
          Scenes.camera(player, [1631, 3681, 460], [1631, 3695, 310], { rate: 4, rate2: 0 }, { rate: 1, rate2: 0 });
        }
        return true;
      case "qos4Ds": if (scene?.name === CORONATION_SCENE) coronationThrone(player, scene, event); return true;
      case "jtBJCo": if (scene?.name === CORONATION_SCENE) coronationKnife(player, scene); return true;
      case "rhQyvH": if (scene?.name === CORONATION_SCENE) coronationKingFalls(scene); return true;
      case "KEdt_6":
        if (scene?.name === CORONATION_SCENE) {
          if (scene.data.assassin) {
            scene.data.assassin.performGraphic(Graphic.delayed(409, 20));
            Scenes.removeActor(scene, scene.data.assassin);
          }
          finishCutscene(player, scene, [1617, 3669, 0], { cycles: 120 });
        }
        return true;
      case "qknJkn": {
        // Recorded (9405d683 ticks 4485-4494): the screen fades out under a box with no continue, the stage moves on,
        // the fade lifts four ticks later and the box gains its continue; continuing it clears the overlay.
        if (stageOf(player) < STAGE_JUDGE_DEAD) return true;
        advance(player, STAGE_FULLORE_OUTSIDE);
        const leaving = openCutscene(player, FULLORE_LEAVES_SCENE, []);
        if (!leaving) return true;
        Scenes.later(leaving, 4, () => Scenes.fade(player, false));
        event.steps = [{ type: "message", text: event.text, id: FULLORE_LEAVES_BOX }];
        return true;
      }
      case FULLORE_LEAVES_BOX:
        if (scene?.name === FULLORE_LEAVES_SCENE) {
          event.box = { statement: true, holdTicks: 4 };
          event.after = () => finishCutscene(player, scene, null);
        }
        return true;
      // The Disciples of Yama put the player to sleep (recorded 9405d683 ticks 13740-13772): the two narrations
      // are boxes, the last continue fades out, four ticks later the nullifier is gone and the player lies in
      // the forest, and two after that the fade lifts under "You wake up in the forest.".
      case "4SJtB9":
      case "zpY26z":
        event.box = { statement: true };
        return true;
      case "bTpKUc": {
        const asleep = () => {
          take(player, DARK_NULLIFIER_ITEM_ID, 1);
          setHelped(player, "piscarilius", HELPED_TASK_STARTED.piscarilius + 1);
        };
        const [x, y, z] = WIPE_TILE;
        const wipe = openCutscene(player, WIPE_SCENE, [[x - 2, x + 2, y - 2, y + 2, z]]);
        if (!wipe) {
          asleep();
          return true;
        }
        beat(wipe, event, 4, () => {
          asleep();
          Scenes.place(player, WIPE_TILE);
        });
        return true;
      }
      case "jmDwK4":
        if (scene?.name === WIPE_SCENE) {
          event.box = { statement: true, delayTicks: 2 };
          Scenes.later(scene, 2, () => Scenes.fade(player, false));
        } else {
          event.box = { statement: true };
        }
        return true;
      default:
        return false;
    }
  }

  /** Line-tied staging inside the cutscenes (a reveal, a walk-in, the guards stepping in). */
  function handleCutsceneLine(player, text) {
    const scene = cutsceneOf(player);
    if (!scene) return;
    if (scene.name === PRINCESS_SCENE && scene.data.orson && text.includes("I'm Councillor Liam Orson")) {
      const at = scene.data.orson.getLocation();
      Scenes.removeActor(scene, scene.data.orson);
      scene.data.orson = sceneActor(scene, CUTSCENE_ORSON_ID, [at.getX(), at.getY(), at.getZ()], [1185, 10264]);
    } else if (scene.name === LOOKOUT_SCENE && text.includes("My lords and ladies")) {
      if (scene.data.actors?.orson) Scenes.walk(scene.data.actors.orson, [1564, 9953, 0]);
    } else if (scene.name === COUNCIL_SCENE && text === "Guards.") {
      const { guardA, guardB } = scene.data.actors ?? {};
      if (guardA) Scenes.walk(guardA, [1619, 3674, 1]);
      if (guardB) Scenes.walk(guardB, [1619, 3672, 1]);
    }
  }
  function handleAction(event) {
    const { player, stepId } = event;
    if (!player || typeof player.getAttribute !== "function") return;
    if (handleCutsceneAction(event)) return;
    const stage = stageOf(player);
    switch (stepId) {
      case "h011LV": // the voices behind the temple door: a message box (recorded)
        event.box = { statement: true };
        return;
      case "8TtRNo": // Asteros replaces a lost A Dark Disposition
        if (lostDarkDisposition(player)) {
          give(player, ItemIdentifiers.A_DARK_DISPOSITION, 1, "Asteros gives you a replacement page.");
        }
        return;
      case "NJKmeD": // Tomas departs for Mount Quidamortem
        if (stage !== STAGE_HOUSE || !inspectedReceipt(player)) return;
        // Recorded: he is gone from the house as this shows, and Fuggy can be asked from here on.
        player.setAttribute(TOMAS_MISLED_ATTRIBUTE, 1);
        syncStageVarbits(player);
        return;
      case "m0I43E": // You give Rose's diary to Martin
        take(player, ROSES_DIARY_ITEM_ID, 1);
        return;
      case "b__Eq6": { // Martin gives you the note
        event.handled = true;
        quest.setStage(player, STAGE_NOTE);
        if (!held(player, ROSE_NOTE_ITEM_IDS[0])) {
          giveNote(player, 0, "Martin gives you a note he found hidden in the diary's cover.");
        }
        return;
      }
      case "l6apnj": { // Martin is taken away; the arrest cutscene ends
        quest.setStage(player, STAGE_MARTIN_ARRESTED);
        const scene = Scenes.get(player);
        if (scene?.name === ARREST_SCENE) {
          if (scene.data.martin) Scenes.walk(scene.data.martin, [1781, 3682, 0]);
          finishCutscene(player, scene, [1772, 3683, 1]);
        }
        return;
      }
      case "I2Qmi5": { // the basement cutscene ends
        quest.setStage(player, STAGE_ORSON);
        const scene = Scenes.get(player);
        if (scene?.name === PRINCESS_SCENE) finishCutscene(player, scene, [1187, 10264, 0]);
        return;
      }
      case "fJgRkX": // You give the egg to Kaht B'alam
        take(player, LIZARDMAN_EGG_ITEM_ID, 1);
        return;
      case "q_znuf": // Kaht B'alam gives you a key
        event.handled = true;
        if (give(player, DAMP_KEY_ITEM_ID, 1, "Kaht B'alam gives you a damp key.")) {
          quest.setStage(player, STAGE_KEY);
        }
        return;
      case "ffoI7M": // the lab table note
        if (!held(player, RESEARCH_NOTES_ITEM_ID)) {
          give(player, RESEARCH_NOTES_ITEM_ID, 1, "You take a research note from the table.");
        }
        return;
      case FUNERAL_END:
      case FUNERAL_ACTION: // funeral cutscene begins
        if (returningToFullore(player)) {
          Scenes.get(player).completedAction = stepId;
          return;
        }
        if (stepId === FUNERAL_END) return;
        player.setAttribute(FUNERAL_ATTRIBUTE, 1);
        quest.setStage(player, STAGE_HOUSES);
        return;
      case "ba1Q60": // Congratulations! Quest complete!
        event.handled = true;
        if (!quest.isComplete(player)) quest.complete(player);
        return;
      case "UrYt0S": // Jorra gives you a declaration
        event.handled = true;
        if (give(player, DECLARATION_ITEM_ID, 1, "Jorra gives you a declaration from the Kourend Council.")) {
          player.setAttribute(JORRA_DONE_ATTRIBUTE, 1);
          setHelped(player, "lovakengj", HELPED_TASK_STARTED.lovakengj + 1);
          player.sendMessage("Read the declaration, then show it to Lady Lovakengj.");
        }
        return;
      case "imB3VC": // You show the declaration to Lady Lovakengj
        take(player, DECLARATION_ITEM_ID, 1);
        setHelped(player, "lovakengj", HELPED_DONE);
        return;
      case "oVzVj1": // You show the journal to Lord Shayzien
        if (take(player, SHAYZIEN_JOURNAL_ITEM_ID, 1)) {
          setHelped(player, "shayzien", HELPED_DONE);
        }
        return;
      case "nZUFpX": // the Tasakaal inspect the broken redirector
        setHelped(player, "arceuus", HELPED_TASK_STARTED.arceuus + 1);
        player.sendMessage("Use volcanic sulphur on a defence potion ((3) or (4)), then speak to the Tasakaal again.");
        return;
      case "FiTFVv": // the Tasakaal enchant the potion
        if (take(player, SULPHUR_POTION_ITEM_ID, 1)) {
          give(player, SHIELDING_POTION_ITEM_ID, 1, "The Tasakaal enchant your potion into a shielding potion.");
        }
        setHelped(player, "arceuus", HELPED_TASK_STARTED.arceuus + 2);
        player.sendMessage("Pour the shielding potion on the Doors of Dinh at the Wintertodt Camp.");
        return;
      case "Tro_e8": // the potion was lost: the Tasakaal replace it
        if (!held(player, SHIELDING_POTION_ITEM_ID)) {
          give(player, SHIELDING_POTION_ITEM_ID, 1, "The Tasakaal replace your lost shielding potion.");
        }
        setHelped(player, "arceuus", HELPED_TASK_STARTED.arceuus + 2);
        return;
      case "0nbQ54": // Lord Arceuus shows you the broken device
      case "D_G41B": // Lord Arceuus gives you the broken device
        if (!held(player, BROKEN_REDIRECTOR_ITEM_ID)) give(player, BROKEN_REDIRECTOR_ITEM_ID, 1);
        setHelped(player, "arceuus", HELPED_TASK_STARTED.arceuus);
        return;
      case "plj3LC":
      case "K21EBD": // You give Mori the materials
        take(player, MOLTEN_GLASS_ITEM_ID, 1);
        take(player, DARK_ESSENCE_BLOCK_ITEM_ID, 1);
        return;
      case "Ixqm1f":
      case "gDPQYV":
      case "pbYYih": // Mori gives you a Dark Nullifier
        if (!held(player, DARK_NULLIFIER_ITEM_ID)) give(player, DARK_NULLIFIER_ITEM_ID, 1);
        setHelped(player, "piscarilius", HELPED_TASK_STARTED.piscarilius);
        return;
      default:
        return;
    }
  }

  // ==========================================================================
  // NPC spawns, fights and deaths
  // ==========================================================================

  function tracked(player) {
    let map = trackedNpcs.get(player);
    if (!map) {
      map = new Map();
      trackedNpcs.set(player, map);
    }
    return map;
  }

  function ensureNpc(player, key, definition) {
    const map = tracked(player);
    const existing = map.get(key);
    if (existing && existing.isRegistered?.() !== false && existing.isDyingFunction?.() !== true) return existing;
    const npc = api.spawnNpc({ ...definition, owner: player, ownerOnly: true });
    if (npc) {
      map.set(key, npc);
      prayBossProtections(npc);
    }
    return npc;
  }

  /** A boss's protection prayers block a player's hits of those styles (CombatFactory.protectionPrayerFactor). */
  function prayBossProtections(npc) {
    for (const prayer of BOSS_PROTECTION_PRAYERS.get(npc.getId()) ?? []) npc.setPrayerActive(PrayerHandler[prayer], true);
  }

  function removeNpc(player, key) {
    const map = trackedNpcs.get(player);
    const npc = map?.get(key);
    if (!npc) return;
    api.removeNpc(npc);
    map.delete(key);
  }

  function clearNpcs(player) {
    const map = trackedNpcs.get(player);
    if (!map) return;
    for (const npc of map.values()) api.removeNpc(npc);
    trackedNpcs.delete(player);
  }

  function worldHasNpcIdNear(id, x, y, z, radius) {
    const npcs = api.getWorld()?.getNpcs?.();
    if (!npcs) return false;
    for (const npc of npcs) {
      if (npc?.getId?.() !== id) continue;
      const location = npc.getLocation?.();
      if (!location) return true;
      if (Math.abs(location.getX() - x) <= radius && Math.abs(location.getY() - y) <= radius &&
        (location.getZ?.() ?? 0) === z) {
        return true;
      }
    }
    return false;
  }

  const judgeFight = require("../akd/Judge.AKingdomDivided")(api, { scenes: Scenes, exit: JUDGE_EXIT, onSpawn: prayBossProtections });

  const riddles = require("../akd/Riddles.AKingdomDivided")(api, {
    stageOf, setStage: (player, stage) => quest.setStage(player, stage), giveNote, noteIds: ROSE_NOTE_ITEM_IDS,
    arrest: beginArrest,
  });

  const archive = require("../akd/Archive.AKingdomDivided")(api, {
    stageOf, setStage: (player, stage) => quest.setStage(player, stage), held, owned: amountOwned, give, take,
    keyId: BLUISH_KEY_ITEM_ID, diaryId: ROSES_DIARY_ITEM_ID, later: Scenes.later,
  });

  const xamphurFight = require("../akd/Xamphur.AKingdomDivided")(api, {
    scenes: Scenes, exit: XAMPHUR_EXIT, onSpawn: prayBossProtections, say: playBetween,
    setStage: (player, stage) => { if (stageOf(player) < stage) quest.setStage(player, stage); },
    stages: { entered: STAGE_LAB_ENTERED, gate: STAGE_LAB_GATE, met: STAGE_XAMPHUR_MET, down: STAGE_KNOCKED_OUT, woken: STAGE_TABLE },
  });

  /**
   * The fight starts once his last line is continued (recorded: the tick after). A player who has left
   * the docks by then has the portal to go in by.
   */
  function startJudgeAfterLine(player) {
    const from = player.getLocation().clone();
    const wait = () => {
      const scene = Scenes.get(player);
      if (scene?.name === PORT_SCENE) finishCutscene(player, scene, null);
      else if (scene) return;
      if (stageOf(player) !== STAGE_JUDGE || player.getHitpoints() <= 0) return;
      if (player.getLocation().getDistance(from) > 15) return;
      if (Scenes.chatOpen(player)) Scenes.later(player, 1, wait);
      else judgeFight.start(player);
    };
    Scenes.later(player, 1, wait);
  }

  function enterJudgePortal(player) {
    const from = player.getLocation().clone();
    const ready = () => stageOf(player) === STAGE_JUDGE && player.getHitpoints() > 0 && player.getLocation().equals(from);
    if (ready() && !Scenes.get(player)) judgeFight.enterByPortal(player, ready);
  }

  function spawnAssassin(player, id, x, y) {
    ensureNpc(player, id === ASSASSIN_SHAYZIEN_ID ? "assassin-shayzien" : "assassin-settlement",
      { id, x, y, z: 0, wanderRadius: 0 });
  }

  // Most story NPCs are already placed by the world with the cache's 12296
  // transform tables (see the stage map above), so the server resolves the
  // right NPC id/variant per player and no owner-only clone is needed. The one
  // exception is Lord Hosidius in the lookout basement after the accord, where
  // the transform goes null at 145; he is spawned while the endgame plays.
  const STORY_SPAWNS = [
    { key: "kandur-basement", id: NpcIdentifiers.LORD_KANDUR_HOSIDIUS_3, ...KANDUR_BASEMENT_TILE, from: STAGE_ARREST, to: STAGE_COMPLETE },
  ];

  function syncStoryNpcs(player) {
    if (!player) return;
    const stage = stageOf(player);
    for (const spawn of STORY_SPAWNS) {
      const inStage = stage >= spawn.from && stage < spawn.to;
      const gated = typeof spawn.gate === "function" ? spawn.gate(player) : true;
      if (inStage && gated) {
        const map = tracked(player);
        const avoid = Array.isArray(spawn.avoidIds) ? spawn.avoidIds : [spawn.id];
        const alreadyNear = avoid.some((id) => worldHasNpcIdNear(id, spawn.x, spawn.y, spawn.z ?? 0, 12));
        if (!map.has(spawn.key) && !alreadyNear) {
          ensureNpc(player, spawn.key, { id: spawn.id, x: spawn.x, y: spawn.y, z: spawn.z ?? 0, wanderRadius: 0 });
        }
      } else {
        removeNpc(player, spawn.key);
      }
    }
    if (stage !== STAGE_MEETING && stage !== STAGE_ACCORD) removeNpc(player, "warlord");
  }

  /**
   * Cache NPC transforms read these standalone varbits, so they follow the
   * quest stage rather than the transcript: Tomas Lawry appears at the castle
   * for the house search, Lady Shauna is unmasked once the accord is being
   * built, and Orson is at the lookout for the meeting and favours.
   */
  function syncStageVarbits(player) {
    const stage = stageOf(player);
    const sender = player.getPacketSender();
    // Queen of Thieves earns Shauna's sewer form before AKD starts; never remask her.
    const queen = { player, key: "the_queen_of_thieves", stage: null };
    api.emitCustomEvent("quest:get-stage", queen);
    const queenStage = queen.stage ?? Number(player.getAttribute("quest.the_queen_of_thieves.stage") ?? 0);
    // The Queen of Thieves leaves Tomas at the castle (1) when it completes (RSProx capture
    // 106155 tick 4759). From this quest's start he is only at the house, until he is sent the wrong way
    // (rsprox.com 832babad1e2b4c2d95c87d16d32050e7); he is back at the castle as the Judge dies (9405d6837b8244138374f753124a1f84 tick 4179).
    const tomasAfterQueen = queenStage >= QUEEN_OF_THIEVES_COMPLETE_STAGE ? 1 : 0;
    const misled = stage > STAGE_HOUSE || countAttribute(player, TOMAS_MISLED_ATTRIBUTE) === 1;
    const tomas = stage === STAGE_HOUSE && !misled ? 2 : stage >= STAGE_STARTED && stage < STAGE_JUDGE_KILLED ? 0 : tomasAfterQueen;
    sender.sendVarbit(VARBIT_TOMAS_LOCATION, tomas);
    sender.sendVarbit(VARBIT_TOMAS_LIE, misled ? 1 : 0);
    sender.sendVarbit(VARBIT_HUGHES_RECEIPT, stage > STAGE_HOUSE || inspectedReceipt(player) ? 1 : 0);
    const appearance = stage >= STAGE_HOUSES || queenStage >= 8 ? 1 : 0;
    sender.sendVarbit(VARBIT_QUEEN_VISIBLE, Math.max(sender.getVarbit(VARBIT_QUEEN_VISIBLE), appearance));
    riddles.syncStatues(player);
    sender.sendVarbit(VARBIT_ORSON_LOOKOUT, stage >= STAGE_MEETING && stage < STAGE_ACCORD ? 1 : 0);
  }

  function handleNpcDeath(event) {
    // The Judge's fight is its owner's, whoever is credited with the last hit.
    const killer = event.killer?.isPlayer?.() ? event.killer
      : event.npcId === JUDGE_OF_YAMA_NPC_ID ? event.npc?.__questSceneOwner : null;
    if (!killer || typeof killer.getAttribute !== "function") return;
    const stage = stageOf(killer);
    switch (event.npcId) {
      case JUDGE_OF_YAMA_NPC_ID:
        if (stage >= STAGE_JUDGE && stage < STAGE_JUDGE_KILLED) {
          quest.setStage(killer, STAGE_JUDGE_KILLED);
          killer.getPacketSender().sendVarbit(VARBIT_DEMON_FOUND, 1);
          // The kill counts for a player dying with him, or gone by now; their own way out stays theirs.
          if (!judgeFight.standing(killer, event.npc)) return;
          Scenes.end(killer, false);
          beginAndrews(killer);
        }
        return;
      case ASSASSIN_SETTLEMENT_ID:
        if (stage >= STAGE_ASSASSIN && stage < STAGE_ASSASSIN_DEAD) {
          removeNpc(killer, "assassin-settlement");
          quest.setStage(killer, STAGE_ASSASSIN_DEAD);
          killer.sendMessage("The assassin is dead. Search the melted ice chunks, then the panel.");
        }
        return;
      case ASSASSIN_SHAYZIEN_ID:
        if (stage >= STAGE_MEETING && stage < STAGE_ACCORD) {
          removeNpc(killer, "assassin-shayzien");
          killer.setAttribute(JORRA_DONE_ATTRIBUTE, 1);
          sendHelped(killer, "lovakengj");
          killer.sendMessage("The assassin is dead. Speak to Jorra again.");
        }
        return;
      case BARBARIAN_WARLORD_ID:
        if (stage >= STAGE_MEETING && stage < STAGE_ACCORD) {
          removeNpc(killer, "warlord");
          setHelped(killer, "hosidius", HELPED_TASK_STARTED.hosidius + 1);
          killer.sendMessage("The Barbarian Warlord is dead. Speak to Phileas.");
        }
        return;
      case LIZARDMAN_BRUTE_QUEST_ID:
        removeNpc(killer, "egg-brute");
        killer.sendMessage("The lizardman brute is dead. Search the egg pile again.");
        return;
      default:
        return;
    }
  }

  // ==========================================================================
  // Objects
  // ==========================================================================

  function inZone(zone, tile) {
    return Boolean(tile) && tile.x >= zone.minX && tile.x <= zone.maxX &&
      tile.y >= zone.minY && tile.y <= zone.maxY &&
      (!zone.levels || zone.levels.includes(tile.z));
  }

  function receiptBox(player, text) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, RECEIPT_ITEM_ID, text)));
  }

  function searchHughesObject(player, objectId) {
    const stage = stageOf(player);
    if (stage !== STAGE_HOUSE) {
      player.sendMessage("You have no reason to search through this.");
      return;
    }
    const clue = HUGHES_OBJECTS.get(objectId);
    if (!clue) return;
    const lostReceipt = clue.slot === HUGHES_DRAWERS_SLOT && !held(player, RECEIPT_ITEM_ID);
    if (clueTaken(player, clue.slot) && !lostReceipt) {
      player.sendMessage("You have already searched this.");
      return;
    }
    if (clue.item && player.getInventory().isFull()) {
      player.sendMessage("You need a free inventory space.");
      return;
    }
    markClue(player, clue.slot);
    if (clue.varbit !== undefined) player.getPacketSender().sendVarbit(clue.varbit, 1);
    if (clue.slot === HUGHES_DRAWERS_SLOT) {
      if (give(player, RECEIPT_ITEM_ID, 1)) receiptBox(player, "You search the drawers and find a receipt.");
      return;
    }
    if (clue.item) {
      give(player, clue.item, 1, `You search ${clue.name} and find something.`);
      return;
    }
    player.sendMessage(`You search ${clue.name} but find nothing useful.`);
  }

  function searchSettlementPanel(player) {
    const stage = stageOf(player);
    if (stage < STAGE_SETTLEMENT || stage >= STAGE_FAUN) {
      player.sendMessage("The panel is sealed.");
      return;
    }
    if (stage >= STAGE_SETTLEMENT_PANEL) {
      if (!countAttribute(player, SETTLEMENT_NOTE_ATTRIBUTE) && !held(player, ROSE_NOTE_ITEM_IDS[2])) {
        giveNote(player, 2, "You take the note from the open panel.");
      } else {
        player.sendMessage("You have already taken the note.");
      }
      return;
    }
    if (!held(player, COLD_KEY_ITEM_ID)) {
      player.sendMessage("The panel needs a key. The ice chunks south-west of Martin look suspicious.");
      return;
    }
    take(player, COLD_KEY_ITEM_ID, 1);
    quest.setStage(player, STAGE_SETTLEMENT_PANEL);
    if (giveNote(player, 2, "You unlock the panel and find a note.")) {
      player.setAttribute(SETTLEMENT_NOTE_ATTRIBUTE, 1);
      player.sendMessage("Read the note, then talk to Martin.");
    }
  }

  /** The shack's note is a clue and not a step: the quest never asks for it (rsprox 243/970867 ticks 6822-6825). */
  function searchTattyBed(player) {
    if (held(player, TATTY_NOTE_ITEM_ID)) {
      player.sendMessage("You have already searched the bed."); // ours
      return;
    }
    if (!give(player, TATTY_NOTE_ITEM_ID, 1)) return;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder()
      .add(new ItemStatementDialogue(0, TATTY_NOTE_ITEM_ID, "You find a tatty note under the bed.")));
  }

  /** Inspect on the crates: live asks before the climb (rsprox 243/970867 ticks 6838-6845). */
  function inspectShackCrates(player) {
    const stage = stageOf(player);
    if (stage < STAGE_SHACK || stage >= STAGE_ORSON) return enterRoseBasement(player);
    api.sendMultiChatboxPrompt(player, "There's a trapdoor hidden under the crates.",
      "Climb through it.", () => enterRoseBasement(player),
      "Leave it alone.", () => {});
  }

  function enterRoseBasement(player) {
    const stage = stageOf(player);
    const returning = stage >= STAGE_NOTES_READ && stage < STAGE_HOUSES;
    if (!returning && (stage < STAGE_SHACK || stage >= STAGE_ORSON)) {
      player.sendMessage("The trapdoor is locked.");
      return;
    }
    if (returning) return returnToFullore(player);
    if (stage < STAGE_BASEMENT) quest.setStage(player, STAGE_BASEMENT);
    // Interrupted attempts can re-inspect the crates until Orson has been revealed (I2Qmi5 sets 84).
    if (!enterBasement(player)) {
      player.moveTo(new Location(BASEMENT_LANDING.x, BASEMENT_LANDING.y, BASEMENT_LANDING.z));
    }
    play(player, 10943, "kourend-s-last-princess-the-sleeping-princess");
  }

  /** From Inspect to "You're back." (rsprox 243/970867 ticks 8386-8396), with no further click. */
  function returnToFullore(player, climbed = true) {
    if (Scenes.get(player)) return;
    const fullore = NpcIdentifiers.COMMANDER_FULLORE_2;
    const variant = fulloreVariant(player, fullore);
    const bounds = [SHACK_ZONE, BASEMENT_ZONE].map(({ minX, maxX, minY, maxY }) => [minX, maxX, minY, maxY, 0]);
    const scene = Scenes.open(player, FULLORE_RETURN, bounds, {
      beforeEnd() {
        Scenes.closeFade(player);
        const sender = player.getPacketSender();
        sender.sendVarbit(VARBIT_BUSY, 0);
        const chat = sender.getChatboxGroupId();
        if (chat >= 0) sender.closeInterface(chat);
        player.getDialogueManager().reset();
      },
    });
    player.getPacketSender().sendVarbit(VARBIT_BUSY, 1);
    if (climbed) player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, "You climb through the hidden trapdoor.");
    Scenes.controls(player, true);
    Scenes.hold(player);
    Scenes.fade(player, true);
    Scenes.later(scene, 2, () => {
      Scenes.controls(player, true, true);
      Scenes.place(player, [1185, 10265, 0]);
      Scenes.face(player, [1187, 10265]);
      Scenes.actor(scene, fullore, [1188, 10263, 0], [1188, 10265]);
    });
    Scenes.later(scene, 4, () => Scenes.camera(player, [1183, 10264, 390], [1190, 10264, 290]));
    const queue = player.getMovementQueue();
    for (let step = 0; step < 3; step++) {
      Scenes.later(scene, 5 + step, () => {
        if (!step) Scenes.fade(player, false);
        queue.reset().setBlockMovement(false);
        Scenes.walk(player, [1186 + step, 10265, 0]);
      });
    }
    Scenes.later(scene, 8, () => {
      queue.reset().setBlockMovement(true);
      Scenes.face(player, [1188, 10263]);
    });
    // Keep the two halves of the transcript on their own maps. The player chooses when to continue.
    function talk(outside, next) {
      const endAction = outside ? FUNERAL_END : FUNERAL_ACTION;
      const started = play(player, fullore, variant, PAGE, (steps) => {
        const at = steps.findIndex((step) => step.id === FUNERAL_ACTION);
        if (at < 0) return [];
        return outside ? steps.slice(at + 1) : steps.slice(0, at + 1);
      });
      if (!started) return Scenes.end(player, false);
      const manager = player.getDialogueManager();
      const owner = manager.getOwner();
      function waitForClose() {
        if (scene.completedAction === endAction) next();
        else if (manager.isActive() && manager.getOwner() === owner) Scenes.later(scene, 1, waitForClose);
        else Scenes.end(player, false);
      }
      Scenes.later(scene, 1, waitForClose);
    }
    Scenes.later(scene, 10, () => talk(false, funeral));

    // The grave is outside the shack. Both face it until the conversation ends (ticks 8523-8656).
    function funeral() {
      quest.setStage(player, STAGE_FUNERAL);
      Scenes.hold(player);
      Scenes.fade(player, true);
      Scenes.later(scene, 2, () => {
        Scenes.removeActor(scene, scene.actors[0]);
        Scenes.place(player, [1274, 3760, 0]);
        Scenes.face(player, [1273, 3762]);
        Scenes.actor(scene, fullore, [1272, 3760, 0], [1273, 3762]);
      });
      Scenes.later(scene, 3, () => {
        Scenes.camera(player, [1273, 3763, 230], [1273, 3774, 130]);
        Scenes.camera(player, [1273, 3756, 230], [1273, 3774, 130], { rate: 1, rate2: 0 });
      });
      Scenes.later(scene, 7, () => Scenes.fade(player, false, 110));
      Scenes.later(scene, 36, () => talk(true, leave));
    }

    // The last Continue starts the fade. Two ticks to the exit and another three to release (8656-8661).
    function leave() {
      player.setAttribute(FUNERAL_ATTRIBUTE, 1);
      quest.setStage(player, STAGE_HOUSES);
      Scenes.hold(player);
      Scenes.fade(player, true);
      Scenes.later(scene, 2, () => {
        Scenes.removeActor(scene, scene.actors[0]);
        cinematicState(player, false);
        Scenes.place(player, [1273, 3760, 0]);
        Scenes.face(player, [1273, 3762]);
        player.getPacketSender().sendCameraReset();
      });
      Scenes.later(scene, 5, () => {
        Scenes.end(player, false);
        Scenes.fade(player, false);
      });
    }
  }

  function openTempleDoor(player) {
    const stage = stageOf(player);
    if (stage < STAGE_KEY || stage >= STAGE_HOUSES) {
      player.sendMessage("The door is locked tight.");
      return;
    }
    if (Scenes.get(player)) return;
    if (stage >= STAGE_TABLE) {
      player.moveTo(new Location(XAMPHUR_LAB_TILE.x, XAMPHUR_LAB_TILE.y, XAMPHUR_LAB_TILE.z));
      return;
    }
    if (stage < STAGE_XAMPHUR) {
      if (!held(player, DAMP_KEY_ITEM_ID)) {
        player.sendMessage("The door needs a key.");
        return;
      }
      take(player, DAMP_KEY_ITEM_ID, 1);
      quest.setStage(player, STAGE_XAMPHUR);
      player.getPacketSender().sendSoundEffect(UNLOCK_SOUND, 1, 0).sendSoundEffect(DOOR_SOUND, 1, 5);
      player.getDialogueManager().startDialogues(new DialogueChainBuilder()
        .add(new ItemStatementDialogue(0, DAMP_KEY_ITEM_ID, "You use the key to unlock the door."))
        .add(new ActionDialogue(1, { execute: () => api.sendMultiChatboxPrompt(player, "Go through the door?",
          "Yes.", () => enterXamphurLair(player), "No.", () => {}) })));
      return;
    }
    enterXamphurLair(player);
  }

  function enterXamphurLair(player) {
    const stage = stageOf(player);
    const from = player.getLocation().clone();
    const ready = () => stageOf(player) === stage && player.getHitpoints() > 0 && !Scenes.get(player) && player.getLocation().equals(from);
    if (stage >= STAGE_KNOCKED_OUT) return xamphurFight.enterKnockedOut(player, ready);
    if (stage >= STAGE_XAMPHUR_MET) return xamphurFight.enter(player, ready);
    xamphurFight.visit(player, ready);
  }

  /** The doorway at the laboratory's entrance, back out to the temple. */
  function leaveLab(player) {
    Scenes.end(player, false);
    player.moveTo(new Location(...XAMPHUR_EXIT));
  }

  function searchLizardEggs(player) {
    const stage = stageOf(player);
    // A lost egg can be taken again until Kaht B'alam has given his key for it.
    const hasEgg = stage >= STAGE_EGG_TAKEN && amountOwned(player, LIZARDMAN_EGG_ITEM_ID) > 0;
    if (stage < STAGE_EGG || stage >= STAGE_KEY || hasEgg) {
      player.sendMessage("The eggs are unremarkable.");
      return;
    }
    if (!countAttribute(player, EGG_SEARCHED_ATTRIBUTE)) {
      player.setAttribute(EGG_SEARCHED_ATTRIBUTE, 1);
      ensureNpc(player, "egg-brute", { id: LIZARDMAN_BRUTE_QUEST_ID, x: 1237, y: 3617, z: 0, wanderRadius: 0 });
      player.sendMessage("You disturb a lizardman brute! It attacks.");
      return;
    }
    if (give(player, LIZARDMAN_EGG_ITEM_ID, 1, "You find the correct egg.")) {
      advance(player, STAGE_EGG_TAKEN);
      player.sendMessage("Take the egg to Kaht B'alam.");
    }
  }

  function searchXamphurTable(player) {
    const stage = stageOf(player);
    if (stage < STAGE_TABLE || stage >= STAGE_HOUSES) {
      player.sendMessage("The table is covered in rubble.");
      return;
    }
    play(player, 10951, "the-mysterious-mage-searching-the-table-in-the-lab");
  }

  function handleObjectInteraction(event) {
    const { player, objectId } = event;
    if (!player || typeof player.getAttribute !== "function") return;
    const location = event.location;
    const tile = location
      ? { x: location.getX?.() ?? location.x, y: location.getY?.() ?? location.y, z: location.getZ?.() ?? location.z ?? 0 }
      : null;

    if (HUGHES_OBJECTS.has(objectId)) {
      if (inZone(HUGHES_HOUSE_ZONE, tile)) {
        event.handled = true;
        searchHughesObject(player, objectId);
      }
      return;
    }
    if (riddles.handleObject(event, tile) || archive.handleObject(event)) {
      event.handled = true;
      return;
    }
    if (LIZARD_EGG_OBJECT_IDS.has(objectId)) {
      event.handled = true;
      searchLizardEggs(player);
      return;
    }
    switch (objectId) {
      case HUGHES_JUDGE_PORTAL_ID:
        event.handled = true;
        if (stageOf(player) !== STAGE_JUDGE) return;
        api.sendMultiChatboxPrompt(player, "Are you sure you want to enter the portal?",
          "Yes.", () => enterJudgePortal(player),
          "No.", () => {});
        return;
      case SETTLEMENT_PANEL_ID:
        event.handled = true;
        searchSettlementPanel(player);
        return;
      case ROSE_BASEMENT_ENTRY_ID:
        if (inZone(SHACK_ZONE, tile)) {
          event.handled = true;
          inspectShackCrates(player);
        }
        return;
      case ROSE_BASEMENT_LADDER_ID:
        event.handled = true;
        player.moveTo(new Location(SHACK_LANDING.x, SHACK_LANDING.y, SHACK_LANDING.z));
        player.sendMessage("You climb up out of the basement.");
        return;
      case 34501: // the shack's bed (tatty note)
        if (inZone(SHACK_ZONE, tile)) {
          event.handled = true;
          searchTattyBed(player);
        }
        return;
      case TEMPLE_DOOR_ID:
        event.handled = true;
        openTempleDoor(player);
        return;
      case LAB_DOORWAY_ID:
        event.handled = true;
        leaveLab(player);
        return;
      case XAMPHUR_TABLE_ID:
        event.handled = true;
        searchXamphurTable(player);
        return;
      case LOOKOUT_TRAPDOOR_ID: {
        if (!inZone(LOOKOUT_ZONE, tile)) return;
        event.handled = true;
        // The cache draws it closed ("Open") while varbit 12296 is below this, and open ("Climb-down") from it on.
        if (nativeStage(stageOf(player), player) < STAGE_LOOKOUT) return;
        player.moveTo(new Location(LOOKOUT_BASEMENT_TILE.x, LOOKOUT_BASEMENT_TILE.y, LOOKOUT_BASEMENT_TILE.z));
        return;
      }
      case LOOKOUT_LADDER_ID:
        if (!inZone(LOOKOUT_BASEMENT_ZONE, tile)) return;
        event.handled = true;
        player.moveTo(new Location(LOOKOUT_TRAPDOOR_TILE.x, LOOKOUT_TRAPDOOR_TILE.y, LOOKOUT_TRAPDOOR_TILE.z));
        return;
      case HOSIDIUS_OFFICE_ENTRY_ID:
        if (stageOf(player) >= STAGE_MEETING && stageOf(player) < STAGE_ACCORD &&
          helpedValue(player, "shayzien") >= HELPED_TASK_STARTED.shayzien) {
          event.handled = true;
          player.moveTo(new Location(1903, 9955, 0));
          player.sendMessage("You slip into Lord Hosidius' hidden office.");
          return;
        }
        event.handled = true;
        player.sendMessage("The wine barrel is fixed in place.");
        return;
      case HOSIDIUS_OFFICE_CHEST_ID:
        event.handled = true;
        if (stageOf(player) >= STAGE_MEETING && stageOf(player) < STAGE_ACCORD &&
          helpedValue(player, "shayzien") >= HELPED_TASK_STARTED.shayzien) {
          if (!held(player, SHAYZIEN_JOURNAL_ITEM_ID)) {
            give(player, SHAYZIEN_JOURNAL_ITEM_ID, 1, "You pick the lock and find King Shayzien VII's journal.");
          } else {
            player.sendMessage("The chest is empty.");
          }
          if (held(player, SHAYZIEN_JOURNAL_ITEM_ID)) setHelped(player, "shayzien", HELPED_TASK_STARTED.shayzien + 1);
        } else {
          player.sendMessage("You have no reason to open this chest.");
        }
        return;
      default:
        return;
    }
  }

  // ==========================================================================
  // Items
  // ==========================================================================

  /** Hands over one of Rose's notes, replacing any earlier note (one at a time). */
  function giveNote(player, index, message) {
    for (const id of ROSE_NOTE_ITEM_IDS) take(player, id, 1);
    return give(player, ROSE_NOTE_ITEM_IDS[index], 1, message);
  }

  function readNotes(player, itemId) {
    const lines = [];
    if (itemId === RECEIPT_ITEM_ID) {
      player.setAttribute(RECEIPT_READ_ATTRIBUTE, 1);
      syncStageVarbits(player);
      receiptBox(player, "It's a receipt for a bed at The Deeper Lode. It lists an arrival date of Fentuary 27th.");
    } else if (itemId === ROSES_DIARY_ITEM_ID) {
      archive.inspectDiary(player);
    } else if (itemId === ROSE_NOTE_ITEM_IDS[0]) {
      lines.push("The note is a riddle about a place Rose and her father loved.");
      if (stageOf(player) < STAGE_NOTE_READ) quest.setStage(player, STAGE_NOTE_READ);
    } else if (itemId === ROSE_NOTE_ITEM_IDS[1]) {
      lines.push("The second note points to the Settlement Ruins, south-west of Wintertodt.");
      player.setAttribute(FORTHOS_NOTE_ATTRIBUTE, 1);
      if (stageOf(player) < STAGE_FORTHOS_NOTE) quest.setStage(player, STAGE_FORTHOS_NOTE);
    } else if (itemId === ROSE_NOTE_ITEM_IDS[2]) {
      lines.push("The third note points to The Legless Faun in Port Piscarilius.");
      player.setAttribute(SETTLEMENT_NOTE_ATTRIBUTE, 1);
      if (stageOf(player) < STAGE_SETTLEMENT_DONE) quest.setStage(player, STAGE_SETTLEMENT_DONE);
    } else if (itemId === ROSE_NOTE_ITEM_IDS[3]) {
      if (stageOf(player) === STAGE_MARTIN_ARRESTED) quest.setStage(player, STAGE_SHACK);
      lines.push("The final note points to a shack west of fairy ring CIR, south of Mount Karuulm.");
    } else if (itemId === RESEARCH_NOTES_ITEM_ID) {
      lines.push("The note reveals Xamphur was behind the events of The Ascent of Arceuus.");
      advance(player, STAGE_NOTES_READ);
      if (stageOf(player) < STAGE_HOUSES) player.sendMessage("Return to Fullore in the shack basement.");
    } else if (itemId === SHAYZIEN_JOURNAL_ITEM_ID) {
      lines.push("King Shayzien VII's journal links his house to Xeric.");
    } else if (itemId === DECLARATION_ITEM_ID) {
      lines.push("The declaration shows Unkar planned to overthrow Lady Lovakengj.");
    } else if (itemId === TATTY_NOTE_ITEM_ID) {
      const sender = player.getPacketSender();
      TATTY_NOTE_LINES.forEach((line, index) => sender.sendString(line, (291 << 16) | (5 + index)));
      sender.sendInterface(291);
    }
    for (const line of lines) player.sendMessage(line);
  }

  function handleItemAction(event) {
    const { player, item, itemId, option } = event;
    if (!player || typeof player.getAttribute !== "function") return;
    const action = String(option ?? "").toLowerCase();
    if (itemId === ANTIQUE_LAMP_ITEM_ID) {
      if (action !== "rub") return;
      event.handled = true;
      // Our wording: the quest pays two lamps' experience, however many lamps a player holds.
      if (countAttribute(player, LAMPS_ATTRIBUTE) >= LAMP_CLAIMS) {
        player.sendMessage("You have already had the experience from both of your lamps.");
        return;
      }
      api.emitCustomEvent("xpreward:open", {
        player,
        minLevel: LAMP_MIN_LEVEL,
        title: "Choose the stat you wish to be advanced!",
        onConfirm: (skill, name) => {
          if (countAttribute(player, LAMPS_ATTRIBUTE) >= LAMP_CLAIMS) return null;
          const slot = rewardSlot(player, item, ANTIQUE_LAMP_ITEM_ID);
          if (slot < 0) return null;
          const before = player.getSkillManager().getExperience(skill);
          player.getSkillManager().addExperience(skill, LAMP_XP, true);
          if (player.getSkillManager().getExperience(skill) === before) {
            player.sendMessage("You cannot gain experience in that skill right now.");
            return null;
          }
          player.getInventory().deleteAtSlot(slot, 1);
          player.setAttribute(LAMPS_ATTRIBUTE, countAttribute(player, LAMPS_ATTRIBUTE) + 1);
          return `You rub the lamp and feel more experienced. You have been awarded ${LAMP_XP.toLocaleString("en-US")} ${name} XP!`;
        },
      });
      return;
    }
    const readable = [RECEIPT_ITEM_ID, ROSES_DIARY_ITEM_ID, ...ROSE_NOTE_ITEM_IDS,
      RESEARCH_NOTES_ITEM_ID, SHAYZIEN_JOURNAL_ITEM_ID, DECLARATION_ITEM_ID, TATTY_NOTE_ITEM_ID];
    if (readable.includes(itemId) && (action === "read" || action === "check" || action === "inspect")) {
      event.handled = true;
      readNotes(player, itemId);
    }
  }

  function handleItemOnItem(event) {
    const { player, usedItemId, usedWithItemId } = event;
    if (!player || typeof player.getAttribute !== "function") return;
    const pair = [usedItemId, usedWithItemId];
    if (!pair.includes(VOLCANIC_SULPHUR_ITEM_ID)) return;
    const potionId = pair.find((id) => DEFENCE_POTION_IDS.includes(id));
    if (potionId === undefined) return;
    event.handled = true;
    const doses = DEFENCE_POTION_IDS.indexOf(potionId); // 0 = (4) ... 3 = (1)
    if (doses > 1) {
      player.sendMessage("The potion needs at least 3 doses.");
      return;
    }
    take(player, VOLCANIC_SULPHUR_ITEM_ID, 1);
    take(player, potionId, 1);
    give(player, SULPHUR_POTION_ITEM_ID, 1, "You mix the volcanic sulphur into the defence potion.");
    player.sendMessage("Take the sulphur potion to the Tasakaal at Mount Karuulm.");
  }

  function handleItemOnObject(event) {
    const { player, itemId, objectId } = event;
    if (!player || typeof player.getAttribute !== "function") return;
    if (itemId === BLUISH_KEY_ITEM_ID && archive.handleObject(event)) {
      event.handled = true;
      return;
    }
    if (objectId !== DOORS_OF_DINH_ID || itemId !== SHIELDING_POTION_ITEM_ID) return;
    if (stageOf(player) < STAGE_MEETING || stageOf(player) >= STAGE_ACCORD) {
      player.sendMessage("The Doors of Dinh do not need this potion.");
      return;
    }
    event.handled = true;
    take(player, SHIELDING_POTION_ITEM_ID, 1);
    setHelped(player, "arceuus", HELPED_TASK_STARTED.arceuus + 3);
    play(player, 7374, "lord-arceuus-favour-pouring-the-shielding-potion");
    player.sendMessage("You pour the shielding potion over the Doors of Dinh. Return to Lord Arceuus.");
  }

  /** The Settlement Ruins ice chunks (NPC 11142) melt under a fire spell or Search. */
  function handleIceChunks(event) {
    const { player } = event;
    if (!player || typeof player.getAttribute !== "function") return false;
    const stage = stageOf(player);
    // A lost key can be had again until it has opened the panel.
    const lostKey = stage === STAGE_COLD_KEY && amountOwned(player, COLD_KEY_ITEM_ID) === 0;
    if (stage < STAGE_ASSASSIN_DEAD || (stage >= STAGE_COLD_KEY && !lostKey)) return false;
    if (stage <= STAGE_ICE || lostKey) {
      // Melt the ice first, then search the melted chunks.
      if (stage < STAGE_ICE) {
        quest.setStage(player, STAGE_ICE);
        player.sendMessage("You melt the ice with fire. Search the chunks for anything inside.");
        return true;
      }
      if (give(player, COLD_KEY_ITEM_ID, 1, "You find a cold key inside the melted chunks.")) {
        advance(player, STAGE_COLD_KEY);
        player.sendMessage("Open the panel on the western wall.");
      }
      return true;
    }
    return false;
  }

  // ==========================================================================
  // Zone, login and death handling
  // ==========================================================================

  function handleZoneEnter({ player }) {
    syncStoryNpcs(player);
  }

  function handleCampZoneEnter({ player }) {
    syncStoryNpcs(player);
    if (!player || typeof player.getAttribute !== "function") return;
    const stage = stageOf(player);
    if (stage < STAGE_MEETING || stage >= STAGE_ACCORD) return;
    if (helpedValue(player, "hosidius") < HELPED_TASK_STARTED.hosidius) return;
    if (helpedValue(player, "hosidius") >= HELPED_TASK_STARTED.hosidius + 1) return;
    ensureNpc(player, "warlord", { id: BARBARIAN_WARLORD_ID, x: 1582, y: 9828, z: 0, wanderRadius: 0 });
    player.sendMessage("The Barbarian Warlord attacks!");
  }

  function handleZoneExit({ player }) {
    syncStoryNpcs(player);
  }

  function handleLogin({ player }) {
    if (!player || typeof player.getAttribute !== "function") return;
    // Saved in the real laboratory before his fight had a copy of it: nothing of the fight is there any more.
    const stage = stageOf(player), at = player.getLocation();
    if (stage >= STAGE_XAMPHUR && stage < STAGE_TABLE && inZone(LAB_REGION, { x: at.getX(), y: at.getY(), z: at.getZ() })) {
      player.moveTo(new Location(...XAMPHUR_EXIT));
    }
    syncStoryNpcs(player);
    sendQuestProgressVarbits(player);
    refreshQuestList(player);
  }

  /** Stage changes drive the cache-transform varbits the world NPCs read. */
  function handleStageChanged({ player, key }) {
    if (key !== "a_kingdom_divided" || !player) return;
    syncStageVarbits(player);
  }

  function handleLogout({ player }) {
    clearNpcs(player);
    // A scene on the real map saves where it left the player: put them back where it would have.
    const cutscene = cutsceneOf(player);
    if (cutscene?.data.abort) player.setLocation(new Location(...cutscene.data.abort));
    Scenes.end(player, true);
    Scenes.cancel(player);
  }

  /** A respawn policy (`player:respawn`): taking the death in `onPlayerDeath` would stop the later death hooks. */
  function handlePlayerRespawn(event) {
    const { player } = event;
    // An escape crystal asks too, and it is not a death: the policy of the current respawn choice answers that.
    if (!player || event.handled || event.escape) return;
    if (respawnPoint(player) !== RESPAWN_KOUREND) return;
    event.handled = true;
    player.moveTo(new Location(KOUREND_CASTLE_RESPAWN.x, KOUREND_CASTLE_RESPAWN.y, KOUREND_CASTLE_RESPAWN.z));
  }

  // ==========================================================================
  // Journal and reward
  // ==========================================================================

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    const helped = (house) => helpedValue(player, house) >= HELPED_DONE;
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>I uncovered the Kourend Council's conspiracy: they poisoned</str>",
        "<str>King Kharedst's daughter Rose and hid her away. Xamphur,</str>",
        "<str>Xeric's ancient ally, was behind it all.</str>",
        "<str>I destroyed the Council and King Artur Hosidius was crowned.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_ARREST) {
      return [
        "<str>Rose's Accord has been signed. The leaders march on the</str>",
        "<str>castle to depose the Council.</str>",
        "",
        "I should speak to <col=800000>Commander Fullore</col> to see",
        "this through.",
      ];
    }
    if (stage >= STAGE_ACCORD) {
      return countAttribute(player, KANDUR_ACCORD_ATTRIBUTE)
        ? [
          "<str>Lord Hosidius revealed his plans, and Rose's Accord is</str>",
          "<str>ready. The leaders will march on the castle.</str>",
          "",
          "I should speak to <col=800000>Commander Fullore</col>.",
        ]
        : [
          "<str>The five Houses have signed Rose's Accord.</str>",
          "",
          "I should speak to <col=800000>Lord Hosidius</col> in the",
          "<col=800000>lookout basement</col>.",
        ];
    }
    if (stage >= STAGE_MEETING) {
      const remaining = ["piscarilius", "arceuus", "lovakengj", "hosidius", "shayzien"]
        .filter((house) => !helped(house));
      if (remaining.length === 0) {
        return [
          "<str>All five Houses have agreed to sign Rose's Accord.</str>",
          "",
          "I should speak to <col=800000>Commander Fullore</col> at Xeric's Lookout.",
        ];
      }
      return [
        "<str>The five leaders have gathered at Xeric's Lookout and each</str>",
        "<str>asked for my help before they will sign Rose's Accord.</str>",
        "",
        `I still need to help: <col=800000>${remaining.join(", ")}</col>.`,
      ];
    }
    if (stage >= STAGE_HOUSES) {
      return [
        "<str>Rose is dead. Fullore and I buried her, and Xamphur's</str>",
        "<str>research is in Fullore's hands.</str>",
        "",
        "I must ask the <col=800000>five House leaders</col> to meet at",
        "<col=800000>Xeric's Lookout</col> and help depose the Council.",
      ];
    }
    if (stage >= STAGE_TABLE) {
      return [
        "<str>I defeated Xamphur beneath the Lizardman Temple and found</str>",
        "<str>his research notes: he was behind the Ascent of Arceuus too.</str>",
        "",
        "I should return to <col=800000>Fullore</col> in the shack's basement.",
      ];
    }
    if (stage >= STAGE_XAMPHUR) {
      return [
        "<str>Through the temple door I was attacked by Xamphur, one of</str>",
        "<str>Xeric's oldest allies.</str>",
        "",
        "I must defeat him.",
      ];
    }
    if (stage >= STAGE_KEY) {
      return [
        "<str>Kaht B'alam gave me a damp key for the small door in the</str>",
        "<str>temple corridor.</str>",
        "",
        "I should open the door near <col=800000>Kaht B'alam</col>.",
      ];
    }
    if (stage >= STAGE_EGG) {
      return [
        "<str>Kaht B'alam will help me find the mage if I fetch his last</str>",
        "<str>egg from the lizardman egg piles south-west of the temple.</str>",
      ];
    }
    if (stage >= STAGE_ORSON) {
      return [
        "<str>Deep beneath the shack I found Rose and Councillor Orson,</str>",
        "<str>who confessed the Council poisoned the King and Rose.</str>",
        "",
        "Rose is kept alive by a mysterious mage among the lizardmen.",
        "I should look for him in <col=800000>Molch</col>.",
      ];
    }
    if (stage >= STAGE_BASEMENT) {
      return [
        "<str>I found a hidden basement beneath the shack near fairy ring</str>",
        "<str>CIR - and Rose, the last princess, inside it.</str>",
        "",
        "Someone is coming. I should hide and listen.",
      ];
    }
    if (stage >= STAGE_SHACK) {
      return [
        "<str>Martin was arrested by Tomas Lawry. The final note points</str>",
        "<str>to a shack west of fairy ring CIR, south of Mount Karuulm.</str>",
        "",
        "I should search the shack.",
      ];
    }
    if (stage >= STAGE_MARTIN_ARRESTED) {
      return [
        "<str>Martin was arrested by Tomas Lawry.</str>",
        "",
        held(player, ROSE_NOTE_ITEM_IDS[3])
          ? "I should read <col=800000>Rose's final note</col>."
          : "I should check the upstairs panel at The Legless Faun.",
      ];
    }
    if (stage >= STAGE_FAUN_STATUES) {
      return [
        "<str>At The Legless Faun I pressed the five statues in order.</str>",
        "",
        "I should check the <col=800000>panel</col> again.",
      ];
    }
    if (stage >= STAGE_FAUN_ORDER_READ) {
      return [
        "<str>At The Legless Faun the panel named the cities in order.</str>",
        "",
        "I should press the <col=800000>five statues</col> in that order and",
        "check the panel again.",
      ];
    }
    if (stage >= STAGE_FAUN_PANEL) {
      return [
        "I should check the <col=800000>panel</col> upstairs at",
        "<col=800000>The Legless Faun</col>.",
      ];
    }
    if (stage >= STAGE_FAUN) {
      return [
        "<str>Martin and I are following Rose's notes.</str>",
        "",
        "I should speak to <col=800000>Martin</col> at",
        "<col=800000>The Legless Faun</col> in Port Piscarilius.",
      ];
    }
    if (stage >= STAGE_SETTLEMENT_DONE) {
      return [
        "<str>I defeated an assassin at the Settlement Ruins and found</str>",
        "<str>Rose's third note, which names The Legless Faun.</str>",
      ];
    }
    if (stage >= STAGE_SETTLEMENT) {
      return [
        "<str>Martin and I are following Rose's notes together.</str>",
        "",
        "I should help him at the <col=800000>Settlement Ruins</col>,",
        "south-west of Wintertodt.",
      ];
    }
    if (stage >= STAGE_FORTHOS_NOTE) {
      return [
        "<str>I found Rose's second note behind the Forthos panel.</str>",
        "",
        "I should show it to <col=800000>Martin</col>.",
      ];
    }
    if (stage >= STAGE_FORTHOS) {
      return [
        "<str>Martin and I searched the Forthos Ruins for Rose's clue.</str>",
        "",
        "I should search the <col=800000>stone piles</col>, cut the",
        "<col=800000>vines</col> and open the <col=800000>panel</col>.",
      ];
    }
    if (stage >= STAGE_NOTE_READ) {
      return [
        "<str>Rose's note is a riddle pointing to a location.</str>",
        "",
        "I should discuss it with <col=800000>Martin Holt</col>.",
      ];
    }
    if (stage >= STAGE_NOTE) {
      return [
        "<str>Martin found a note hidden in Rose's diary and gave it</str>",
        "<str>to me.</str>",
        "",
        "I should read it.",
      ];
    }
    if (stage >= STAGE_DIARY) {
      return [
        "<str>I stole Rose's diary from the Library Historical Archive.</str>",
        "",
        "I should take it to <col=800000>Martin Holt</col>.",
      ];
    }
    if (stage >= STAGE_ARCHIVE) {
      return [
        "<str>Rose's diary is on display in the Library Historical Archive.</str>",
        "",
        held(player, BLUISH_KEY_ITEM_ID) ? "I should use Istoria's key on the display case."
          : "I should pickpocket <col=800000>Istoria</col> for the case key.",
      ];
    }
    if (stage >= STAGE_FULLORE_OUTSIDE) {
      return [
        "<str>Commander Fullore wants the truth about the Council's</str>",
        "<str>conspiracy against the last royal family.</str>",
        "",
        "I should speak to <col=800000>Martin Holt</col> at Kourend Castle.",
      ];
    }
    if (stage >= STAGE_JUDGE_DEAD) {
      return [
        "<str>Hughes summoned the Judge of Yama, who killed her, and I</str>",
        "<str>defeated it on the Port Piscarilius docks.</str>",
        "",
        "I should find <col=800000>Commander Fullore</col> outside",
        "<col=800000>Kourend Castle</col>.",
      ];
    }
    // Ours: at 22 (the Judge dead, the meeting with Councillor Andrews not yet seen) Fullore is in the castle (the cache
    // shows 11117 at 20-22 and the one south of the castle, 11120, only from 24).
    if (stage >= STAGE_JUDGE_KILLED) {
      return [
        "<str>Hughes summoned the Judge of Yama, who killed her, and I</str>",
        "<str>defeated it on the Port Piscarilius docks.</str>",
        "",
        "I should speak to <col=800000>Commander Fullore</col> in",
        "<col=800000>Kourend Castle</col>.",
      ];
    }
    if (stage >= STAGE_JUDGE) {
      return [
        "<str>Sophia Hughes summoned the Judge of Yama at the docks.</str>",
        "",
        "I must defeat the demon.",
      ];
    }
    if (stage >= STAGE_FUGGY) {
      return [
        "<str>Fuggy told me Hughes chartered Veos' ship in Port Piscarilius.</str>",
        "",
        "I should look for her at the <col=800000>Port Piscarilius docks</col>.",
      ];
    }
    if (knowsOfDeeperLode(player)) {
      return [
        "<str>The receipt names The Deeper Lode in Lovakengj.</str>",
        "",
        "I should search the pub's records for Councillor Hughes.",
      ];
    }
    if (stage >= STAGE_HOUSE) {
      return [
        "<str>I am investigating Councillor Hughes' escape.</str>",
        "",
        "I should search the <col=800000>house</col> for clues and read",
        "anything I find.",
      ];
    }
    if (stage >= STAGE_STARTED) {
      return [
        "<str>Martin Holt asked me to investigate Sophia Hughes' escape.</str>",
        "",
        "I should speak to <col=800000>Commander Fullore</col> in",
        "<col=800000>Kourend Castle</col>.",
      ];
    }
    return [
      "I can start this quest by speaking to <col=800000>Martin Holt</col>",
      "east of <col=800000>Kourend Castle</col>.",
      "",
      "I must have completed the five Great Kourend quests, and have",
      "54 Agility, 52 Thieving, 52 Woodcutting, 50 Herblore, 42 Mining,",
      "38 Crafting and 35 Magic.",
    ];
  }

  function grantReward(player, _quest, options) {
    const sender = player.getPacketSender();
    sender.sendVarbit(VARBIT_ARCEUUS_SPELLBOOK_UNLOCKED, 1);
    if (options?.autoCompleted === true) return;
    player.sendMessage("You can now use the new Arceuus spells and fight Yama.");
    player.sendMessage("Speak to Commander Fullore for the Book of the Dead and your antique lamps.");
  }

  function pickpocketIceChunks(event) {
    const { player, npcId } = event;
    if (!ICE_CHUNKS_IDS.has(npcId)) return false;
    const handled = handleIceChunks(event);
    if (handled) event.handled = true;
    return handled;
  }

  let labTablePlaced = false;

  function handleServerStartup() {
    // The Xamphur lair is a bare area in this cache, so its research table (the
    // [Search] multi-loc parent) is ours to place. One global object; the area
    // only exists for this quest.
    if (labTablePlaced) return;
    const location = new Location(XAMPHUR_TABLE_TILE.x, XAMPHUR_TABLE_TILE.y, XAMPHUR_TABLE_TILE.z);
    const existing = ObjectManager.objectsAt?.(location) ?? [];
    if (existing.some((object) => object.getId?.() === XAMPHUR_TABLE_ID)) {
      labTablePlaced = true;
      return;
    }
    try {
      ObjectManager.register(new GameObject(XAMPHUR_TABLE_ID, location, 10, 0, null), true);
      labTablePlaced = true;
    } catch {
      // Already placed (e.g. double startup in one process): harmless.
    }
  }

  api.persistAttribute(RECRUITED_ATTRIBUTE);
  api.persistAttribute(LAMPS_ATTRIBUTE);
  api.persistAttribute(ASTEROS_MET_ATTRIBUTE);
  api.persistAttribute(RESPAWN_ATTRIBUTE);
  api.persistAttribute(FUNERAL_ATTRIBUTE);
  api.persistAttribute(MARTIN_PRISON_ATTRIBUTE);
  api.persistAttribute(KANDUR_ACCORD_ATTRIBUTE);
  api.persistAttribute(FULLORE_ACCORD_ATTRIBUTE);
  api.persistAttribute(SHAUNA_ASKED_ATTRIBUTE);
  api.persistAttribute("quest.a_kingdom_divided.clues");
  api.persistAttribute(FUGGY_TOLD_ATTRIBUTE);
  api.persistAttribute(RECEIPT_READ_ATTRIBUTE);
  api.persistAttribute(TOMAS_MISLED_ATTRIBUTE);
  api.persistAttribute(HERBERT_ASKED_ATTRIBUTE);
  api.persistAttribute(KAHT_ASKED_ATTRIBUTE);
  api.persistAttribute(EGG_SEARCHED_ATTRIBUTE);
  api.persistAttribute(JORRA_TASK_ATTRIBUTE);
  api.persistAttribute(JORRA_DONE_ATTRIBUTE);
  api.persistAttribute(FORTHOS_NOTE_ATTRIBUTE);
  api.persistAttribute(SETTLEMENT_NOTE_ATTRIBUTE);
  api.persistAttribute(`${HELPED_ATTRIBUTE}.piscarilius`);
  api.persistAttribute(`${HELPED_ATTRIBUTE}.arceuus`);
  api.persistAttribute(`${HELPED_ATTRIBUTE}.lovakengj`);
  api.persistAttribute(`${HELPED_ATTRIBUTE}.hosidius`);
  api.persistAttribute(`${HELPED_ATTRIBUTE}.shayzien`);

  quest = registerQuest(api, {
    combatNpcIds: () => [JUDGE_OF_YAMA_NPC_ID, ASSASSIN_SETTLEMENT_ID, ASSASSIN_SHAYZIEN_ID, XAMPHUR_ID],
    key: "a_kingdom_divided",
    name: "A Kingdom Divided",
    varpId: VARP_AKD,
    varbitId: VARBIT_STAGE,
    varbitValue: nativeStage,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    completionJingleId: 153,
    completionJingleLengthMs: 9955,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    scrollItemId: 25821, // akd_roses_dummy, displayed only
    rewardText: ["2 Quest Points", "The Book of the Dead", "2 Antique Lamps", "Kourend Castle Respawn Point", "Additional Arceuus Spells"],
    questPoints: 2,
    xpRewards: [],
    rewardItemId: BOOK_OF_THE_DEAD_ITEM_ID,
    rewardItemLabel: "Book of the Dead",
    otherRewards: [
      "Two antique lamps (10,000 XP each, level 40+)",
      "Kourend Castle respawn point (talk to Asteros Arceuus)",
      "24 new Arceuus spellbook spells",
      "The ability to fight Yama",
    ],
    buildJournal,
    onReward: grantReward,
  });

  holdSceneClicks(api, returningToFullore, (player) => Scenes.end(player, false));
  holdSceneClicks(api, inCutscene, (player) => Scenes.end(player, false));
  // A cutscene lets go of the player as the death takes them, so no shot of it moves them while they die.
  api.onCustomEvent("player:death-held", ({ player }) => { if (player && cutsceneOf(player)) Scenes.end(player, false); });
  api.onCustomEvent("player:world-input", handleBasementClick);
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onNpcRoute(reachThroughCellBars);
  api.onNpcInteraction(handleTalk);
  api.onNpcInteraction("Istoria", { Pickpocket: archive.pickpocket });
  api.onNpcInteraction(pickpocketIceChunks);
  api.onCustomEvent("npc-dialogue:condition", handleConditionChosen);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("quest:stage-changed", handleStageChanged);
  api.onObjectInteraction(handleObjectInteraction);
  api.onItemAction(handleItemAction);
  api.onItemOnItem(handleItemOnItem);
  api.onItemOnObject(handleItemOnObject);
  api.onNpcDeath(handleNpcDeath);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
  api.onCustomEvent("player:respawn", handlePlayerRespawn);
  api.onZoneEnter(HUGHES_HOUSE_ZONE, handleZoneEnter);
  api.onZoneEnter(FORTHOS_ZONE, handleZoneEnter);
  api.onZoneEnter(SETTLEMENT_ZONE, handleZoneEnter);
  api.onZoneEnter(FAUN_ZONE, handleZoneEnter);
  api.onZoneEnter(SHACK_ZONE, handleZoneEnter);
  api.onZoneEnter(BASEMENT_ZONE, handleZoneEnter);
  api.onZoneEnter(TEMPLE_ZONE, handleZoneEnter);
  api.onZoneEnter(LAB_ZONE, handleZoneEnter);
  api.onZoneEnter(BARBARIAN_CAMP_ZONE, handleCampZoneEnter);
  api.onZoneEnter(LOOKOUT_ZONE, handleZoneEnter);
  api.onZoneEnter(LOOKOUT_BASEMENT_ZONE, handleZoneEnter);
  api.onZoneEnter(HOSIDIUS_OFFICE_ZONE, handleZoneEnter);
  api.onServerStartup(handleServerStartup);
};
