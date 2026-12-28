/**
 * Lunar Diplomacy (members).
 *
 * The words come from the "Lunar Diplomacy" transcript page (every variant played
 * is one of its named variants); this plugin supplies the variant selector for the
 * Rellekka/Lady Zay/Moon Clan NPCs, the prose-condition answers, the item chain
 * (seal, emerald lantern, waking sleep potion, lunar staff, lunar clothes, ring),
 * the jinx-symbol search, the ceremonial brazier entry and the Dream World
 * challenges and final fight.
 *
 * Stage varbit 2448 "lunar_quest_main" (varp 823 bits 0-19). Evidence: the quest
 * DB row 88 ("Lunar Diplomacy") stores completion 190 (col 19) and 2 quest points
 * (col 17); the cache NPC transforms on this varbit switch Lokar 3854 -> 6648
 * below 30 / 3855 at 30+, Bentley 3857 -> 6649 below 125 / 6650 at 125+, and hide
 * the cabin-boy placeholder 6162 outside the values 0,10,20,30,40,45,50,60,70,80,
 * 90,100,110,112,114,116,118,120,125. So the real quest values are exactly those
 * (symbols advance by 2). Values chosen for the rest follow the same scheme:
 *   0 not started, 10 started (Lokar sent to Brundt), 20 seal obtained, 30 sailed
 *   to Pirates' Cove, 40 circled the island, 45 asked Jack at the captain's
 *   suggestion, 50 blamed the navigator, 60 Jack revealed the jinx, 70 Shultz
 *   explained a Moon Clan jinx, 80 Beefy revealed the feast, 90 Lee saw Davey-boy
 *   leave, 100 Davey-boy revealed the cabin boy, 110 cabin boy confessed and gave
 *   the lens/frame, 112/114/116/118/120 one to five symbols rubbed out. From 125
 *   on the values are the recording's (rsprox, rev 243): 125 arrived Lunar Isle,
 *   130 town-entry cutscene played, 135 Oneiromancer asked for the potion, 140
 *   Baba Yaga gave the vial, 145 potion handed over (staff task), 155 lunar staff
 *   handed over (clothes task), 160 all eight clothes handed over and kindling
 *   received, 165 entered the Dream World, 170 spoke to the Ethereal Being, 175
 *   final challenge accepted, 180 Me defeated (kept back on Lunar Isle), 190
 *   complete. Saves on the old values are renumbered once at login.
 *
 * Sibling state mirrored to the varp 823-828 varbits the cache reads:
 *  2431-2435 lunar_quest_symbolpres1-5 (set 2 as each symbol is rubbed out),
 *  2436-2443 lunar_pt2_oneiro_given_* (item handed to the Oneiromancer),
 *  2444-2447 lunar_monk_cape/ring/amulet/tanclothes_intro (hint heard),
 *  2405 lunar_emote_prog, 2406 lunar_num_prog, 2407 lunar_tree_prog,
 *  2408 lunar_floor_prog, 2409 lunar_skill_prog, 2410 lunar_dice_prog,
 *  2416 lunar_num_intro, 2418 lunar_tree_intro, 2424 lunar_skill_intro,
 *  2429 lunar_spoken_centre and 2430 lunar_brazier_lit (the town brazier
 *  multiloc 17025, shared with Dream Mentor).
 *
 * Rewards per the OSRS Wiki: 2 Quest points, 5,000 Magic and 5,000 Runecraft XP,
 * 50 astral runes, the Seal of Passage, Lunar equipment and Lunar spellbook
 * access.
 *
 * Sources: OSRS Wiki "Lunar Diplomacy", its Quick guide and Transcript page; the
 * cache for every id (lookup-gameval.ts, placed-object scans for the mines, ships,
 * Dream World and the town brazier).
 *
 * Gaps / approximations:
 *  - The Dream World, its six challenges and the fight with Me are played in an
 *    instanced copy (../lunardiplomacy/Dream.LunarDiplomacy.js, which lists its
 *    own estimates).
 *  - Baba Yaga is her own spawn inside the walking house (2450,4647), reached
 *    through the house's Go-inside (areas/BabaYagasHouse.plugin.js).
 *  - npc-spawns.json has no Lady Zay navigator (3861) at all, so the quest spawns
 *    an owner-only copy for the player while it is running (one navigator per
 *    ship, moved to the Lunar Isle deck at stage 125).
 *  - Suqah leather is crafted through a chatbox menu with a needle, using thread
 *    as crafting does. Hides/tiara/tooth still come from the existing Suqah drop table.
 *  - The Moon Clan's rule for a player without the seal is world/MoonClanSeal.plugin.js.
 *  - The Astral Altar's permission refusals and its post-quest
 *    Lunar/Standard spellbook toggle are handled.
 *  - Crew members the wiki gives no "before setting sail" variant fall back to
 *    their "after sailing in a circle" lines while the ship is still at
 *    Pirates' Cove.
 *  - Baba Yaga's/Meteora's/Selene's alternative topics and the full replacement
 *    item flow are reachable but not every alt line is exercised.
 */
module.exports = function registerLunarDiplomacyQuest(api) {
  const { giveReward } = require("../QuestRuntime");
  const {
    Animation,
    Boundary,
    CacheDefinitions,
    ChatType,
    Equipment,
    ItemDefinition,
    ItemIdentifiers,
    Location,
    MagicSpellbook,
    Music,
    NpcIdentifiers,
    ObjectDefinition,
    ObjectIdentifiers,
    Skill,
    Sound,
    Sounds,
  } = api.core;
  const { registerQuest, startTranscript, loadTranscripts, questDefenceWaived } = require("../QuestRuntime");
  const { ownsAnywhere } = require("../OwnedItems.Quests");
  const { createQuestScenes } = require("../QuestScenes");
  const { holdsHammer } = require("../../items/Hammers");
  const { tileOf } = require("../../world/LastClick");
  const { createLunarDream } = require("../lunardiplomacy/Dream.LunarDiplomacy");
  const { createLunarSales } = require("../lunardiplomacy/Sales.LunarDiplomacy");
  const { findBestPickaxe } = require("../../skills/Mining.plugin");

  const PAGE = "Lunar Diplomacy";
  const START_HOOK = "quest:lunar-diplomacy:start";
  const PRAY_AT_ALTAR_ANIMATION = new Animation(645);
  const LUNAR_SPELLS_ACTIVATED = "Lunar spells activated!";
  const LUNAR_SPELLS_DEACTIVATED = "Lunar spells deactivated!";
  // npc-drops.json gates A special tiara on this Wiki quest condition. The row is
  // only eligible after Meteora has explained her headgear.
  const TIARA_DROP_QUEST_KEY = "quest_lunardiplomacy";

  // ==========================================================================
  // Stages and varbits
  // ==========================================================================

  const VARBIT_STAGE = 2448; // lunar_quest_main, varp 823 bits 0-19
  // The five jinx symbols are multilocs on lunar_quest_symbolpres1-5 (cache): 0 and 2 show the plain
  // object, 1 the chalk symbol. Capture (rev 243): the lit lantern used on one at T, the player's
  // inspect animation at T+1 (4369 at the cannon and the chest, 4368 at the others), the symbol shown
  // from T+3 to T+7, then "Ah-ha! I've found one!" and the rub-out menu; rubbing sets the varbit to 2.
  const PARROT = 3853; // lunar_captains_parrot
  const PARROT_HAPPY = 7; // lore_bird_chathead_happy: all five of its recorded lines (rsprox 243/975238)
  const SYMBOL_LOCS = new Map([
    [15587, { varbit: 2431, animation: 4368 }], // support, 2224,3793,0
    [17015, { varbit: 2432, animation: 4369 }], // cannon, 2227,3785,3
    [17016, { varbit: 2433, animation: 4368 }], // crate, 2226,3790,0
    [17017, { varbit: 2434, animation: 4368, face: [2222, 3791] }], // wallchart, 2222,3790,2: on the wall north of its own tile
    [17018, { varbit: 2435, animation: 4369 }], // chest, 2223,3811,0
  ]);
  const SYMBOL_SHOW_TICKS = 3;
  const SYMBOL_FOUND_TICKS = 7;
  const RUB_ANIMATION = 832;
  const RUB_SOUND = 1699;
  // Item steps (capture, rev 243).
  const FILL_ANIMATION = 9401;
  const FILL_SOUND = 2609;
  const MIX_ANIMATION = 363;
  const MIX_SOUND = 2608;
  const HERB_XP = 84;
  const STAFF_ANIMATION = 4406;
  const STAFF_SOUND = 98;
  const STAFF_TICKS = 2;
  const ORE_TICKS = 3;
  const LUNAR_ORE_MINING_LEVEL = 60; // Wiki "Lunar ore": Mining 60 (boostable), 0 XP
  const ANVIL_ANIMATION = 898;
  const ANVIL_SOUND = 2721;
  const ANVIL_TICKS = 2;
  const LUNAR_HELM_XP = 25;
  const SEW_ANIMATION = 1249;
  // Sailing (capture, rev 243).
  const LOKAR_TELEPORT_TICKS = 3;
  const LOKAR_PAUSE_TICKS = 9;
  const GALLEON_PAUSE_TICKS = 12;
  const GALLEON_SONG_BACK_TICKS = 7;
  const GALLEON_INTERFACE = "quest_lunar_galleon"; // 431
  const GALLEON_SHIP_COMPONENT = "quest_lunar_galleon:lunar_galleon"; // 431:13
  const CIRCLE_SAIL_ANIMATION = 4403;
  const LUNAR_SAIL_ANIMATION = 4404;
  const MAIN_MODAL_OPEN_SCRIPT = 2524;
  const GALLEON_BACKGROUND = [2631714, 0];
  const NO_MODAL_BACKGROUND = [-1, -1];
  const SEA_SONG = 147;
  const SEA_JINGLE = 171;
  /** Bentley's lines whose continue sails the Lady Zay round the island (each before a Wiki cutscene step). */
  const CIRCLE_SAIL_LINES = new Set([
    "She's blowing a storm, cap'n! *Brarrrrrk*",
    "Yes, you're right, perhaps it was just a freak wind. Off we go!",
    "I suppose so. Off we go!",
  ]);
  const VARBIT_GIVEN_HELM = 2436;
  const VARBIT_GIVEN_CAPE = 2437;
  const VARBIT_GIVEN_AMULET = 2438;
  const VARBIT_GIVEN_TORSO = 2439;
  const VARBIT_GIVEN_GLOVES = 2440;
  const VARBIT_GIVEN_BOOTS = 2441;
  const VARBIT_GIVEN_TROUSERS = 2442;
  const VARBIT_GIVEN_RING = 2443;
  const VARBIT_MONK_CAPE = 2444;
  const VARBIT_MONK_RING = 2445;
  const VARBIT_MONK_AMULET = 2446;
  const VARBIT_MONK_TANCLOTHES = 2447;
  const VARBIT_BRAZIER_LIT = 2430; // shared with Dream Mentor
  const BRAZIER_FLINT_SOUND = 2597;
  const BRAZIER_LIT_SOUND = 2596;

  const STAGE_STARTED = 10;
  const STAGE_SEAL = 20;
  const STAGE_SAILED = 30;
  const STAGE_CIRCLED = 40;
  const STAGE_JACK_HINT = 45;
  const STAGE_NAVIGATOR = 50;
  const STAGE_JINX = 60;
  const STAGE_SHULTZ_LESSON = 70;
  const STAGE_FEAST = 80;
  const STAGE_SUSPECT_MATE = 90;
  const STAGE_SUSPECT_BOY = 100;
  const STAGE_SYMBOLS = 110;
  const STAGE_SYMBOLS_DONE = 120;
  // Stages from 125 on are the live values (rsprox capture of a full run, rev 243,
  // varbit 2448 per tick). 150 is never set: the staff hand-in goes 145 -> 155.
  const STAGE_LUNAR_ISLE = 125; // landed on Lunar Isle
  const STAGE_TOWN = 130; // town-entry cutscene played
  const STAGE_POTION_TASK = 135; // Oneiromancer asked for the potion
  const STAGE_VIAL_GIVEN = 140; // Baba Yaga gave the special vial
  const STAGE_POTION_GIVEN = 145; // potion handed in (staff task)
  const STAGE_STAFF_GIVEN = 155; // staff handed in (clothes task)
  const STAGE_KINDLING = 160; // clothes handed in, kindling and items returned
  const STAGE_DREAM = 165; // entered the Dream World
  const STAGE_BEING = 170; // spoke to the Ethereal Being
  const STAGE_FIGHT = 175; // accepted the final challenge
  const STAGE_DEFEATED = 180; // Me defeated; stays 180 back on Lunar Isle
  const STAGE_COMPLETE = 190;
  // Saves from before the live values were used: old stage -> live stage.
  const STAGE_SCHEME_ATTRIBUTE = "quest.lunar_diplomacy.stage-scheme";
  const OLD_STAGE_MAP = new Map([[130, 135], [140, 145], [150, 155], [155, 160], [160, 165], [165, 175], [170, 180], [175, 180]]);

  /**
   * Hands an ordinary crossing, asked for in a `talk` (its event, or the tile `from`), to the Ferries plugin's captured
   * trip; without that plugin, the plain move. False when the player isn't under way: they stay, or still walk up to its NPC.
   */
  function ferry(player, route, fallback, { npc, startedOn, from }) {
    const request = { player, route, npc, startedOn, from, handled: undefined };
    api.emitCustomEvent("ferries:travel", request);
    if (request.handled === undefined) player.moveTo(fallback);
    return request.handled !== false && request.walking !== true;
  }

  /**
   * A sail with a scene of its own, set off by the last click of a talk: from where the player stands, by the
   * ferries' rules for that click. A sail that doesn't go ends the talk.
   */
  function setSail({ player, npc, startedOn }, action) {
    const request = { player, npc, startedOn, stay: true, action, handled: undefined };
    api.emitCustomEvent("ferries:beside", request);
    if (request.handled === undefined) action();
    else if (!request.handled) endTalk(player);
  }

  function endTalk(player) {
    player.getDialogueManager().reset();
    player.getPacketSender().sendInterfaceRemoval();
  }

  /** Captain Bentley's later crossings, by the line he sails after; his talk's own step follows the line. */
  const BENTLEY_OUT = "Sure matey!";
  const BENTLEY_BACK = "I'll take you as far as Pirates' Cove. You'll have to find the rest of the way back yourself.";
  const BENTLEY_CROSSINGS = new Map([
    [BENTLEY_OUT, (player, talk) => {
      ferry(player, "lunar-isle", LUNAR_ISLE_DOCKS, talk);
      ensureJack(player);
    }],
    [BENTLEY_BACK, (player, talk) => ferry(player, "pirates-cove-bentley", PIRATES_COVE_DOCKS, talk)],
  ]);
  /** Players whose crossing was asked for on Bentley's line, so the step after it does not ask again. */
  const askedOnLine = new WeakSet();

  function bentleyCrosses(player, line, talk) {
    if (!askedOnLine.delete(player)) BENTLEY_CROSSINGS.get(line)(player, talk);
  }

  // ==========================================================================
  // Ids
  // ==========================================================================

  // NPC placeholders (nameless cache ids resolved through varbit 2448 transforms).
  const LOKAR_PLACEHOLDER = 3854; // -> 6648/3855
  const BENTLEY_PLACEHOLDER = 3857; // -> 6649/6650
  const CABIN_BOY_PLACEHOLDER = 6162; // -> 3856

  const LOKAR_IDS = new Set([
    NpcIdentifiers.LOKAR_SEARUNNER, // 3855
    NpcIdentifiers.LOKAR_SEARUNNER_2, // 6648
    NpcIdentifiers.LOKAR_SEARUNNER_3, // 9306
    LOKAR_PLACEHOLDER,
  ]);
  // Brundt spawns without a NpcIdentifiers constant: nameless transform parents on
  // varbit 9459 (the Rellekka longhall, the Fremennik Exiles meeting place and the
  // Island of Stone). npc-dialogue-index.json lists only their resolved child ids.
  const BRUNDT_LONGHALL_SPAWN = 3926;
  const BRUNDT_EXILE_SPAWN = 7318;
  const BRUNDT_ISLAND_SPAWN = 9269;
  const BRUNDT_IDS = new Set([
    NpcIdentifiers.BRUNDT_THE_CHIEFTAIN, // 8048
    NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_2, // 8145
    NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_3, // 8153
    NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_4, // 8161
    NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_5, // 8169
    NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_6, // 9263
    NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_7, // 9265
    NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_8, // 9266
    NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_9, // 9267
    NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_10, // 9268
    NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_11, // 9278
    NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_12, // 9279
    BRUNDT_LONGHALL_SPAWN,
    BRUNDT_EXILE_SPAWN,
    BRUNDT_ISLAND_SPAWN,
  ]);
  const BENTLEY_IDS = new Set([
    NpcIdentifiers.CAPTAIN_BENTLEY, // 6649
    NpcIdentifiers.CAPTAIN_BENTLEY_2, // 6650
    BENTLEY_PLACEHOLDER,
  ]);
  const JACK_SHIP = NpcIdentifiers.BIRDS_EYE_JACK_2; // 3861, Lady Zay navigator
  const CABIN_BOY_IDS = new Set([NpcIdentifiers.CABIN_BOY, CABIN_BOY_PLACEHOLDER]); // 3856

  const CREW_SLUGS = new Map([
    [NpcIdentifiers.CABIN_BOY, "cabin-boy"], // 3856
    [NpcIdentifiers.BEEFY_BURNS, "beefy-burns"], // 3858
    [NpcIdentifiers.EAGLE_EYE_SHULTZ, "eagle-eye-shultz"], // 3859
    [NpcIdentifiers.FIRST_MATE_DAVEY_BOY, "first-mate-davey-boy"], // 3860
    [JACK_SHIP, "birds-eye-jack"],
    [NpcIdentifiers.PICARRON_PETE, "picarron-pete"], // 3862
    [NpcIdentifiers.BEDREAD_THE_BOLD, "bedread-the-bold"], // 3864
    [NpcIdentifiers.TOMMY_2_TIMES, "tommy-2-times"], // 3866
    [NpcIdentifiers.MURKY_PAT, "murky-pat"], // 3867
    [NpcIdentifiers.JACK_SAILS, "jack-sails"], // 3868
    [NpcIdentifiers.BETTY_B_BOPPIN, "betty-b-boppin"], // 3870
    [NpcIdentifiers.BEEDY_EYE_JONES, "beedy-eye-jones"], // 3871
    [NpcIdentifiers.JENNY_BLADE, "jenny-blade"], // 3872
    [NpcIdentifiers.LECHEROUS_LEE, "lecherous-lee"], // 3873
    [NpcIdentifiers.STICKY_SANDERS, "sticky-sanders"], // 3874
  ]);

  const ONEIROMANCER_IDS = new Set([
    NpcIdentifiers.ONEIROMANCER, // 3835
    NpcIdentifiers.ONEIROMANCER_2, // 8049
    NpcIdentifiers.ONEIROMANCER_3, // 8158
    NpcIdentifiers.ONEIROMANCER_4, // 8166
    NpcIdentifiers.ONEIROMANCER_5, // 8174
  ]);
  const BABA_YAGA_ID = NpcIdentifiers.BABA_YAGA; // 3837
  const PAULINE_ID = NpcIdentifiers.PAULINE_POLARIS; // 3838
  const METEORA_ID = NpcIdentifiers.METEORA; // 3839
  const SELENE_ID = NpcIdentifiers.SELENE; // 3841
  const RIMAE_ID = NpcIdentifiers.RIMAE_SIRSALIS; // 3842

  const SUQAH_IDS = new Set([
    NpcIdentifiers.SUQAH, // 787
    NpcIdentifiers.SUQAH_2, // 788
    NpcIdentifiers.SUQAH_3, // 789
    NpcIdentifiers.SUQAH_4, // 790
    NpcIdentifiers.SUQAH_5, // 791
    NpcIdentifiers.SUQAH_6, // 792
    NpcIdentifiers.SUQAH_7, // 793
  ]);

  const SEAL_OF_PASSAGE = ItemIdentifiers.SEAL_OF_PASSAGE; // 9083
  const EMERALD_LENS = ItemIdentifiers.EMERALD_LENS; // 9066
  const EMERALD_LANTERN = ItemIdentifiers.EMERALD_LANTERN; // 9064, unlit
  const EMERALD_LANTERN_LIT = ItemIdentifiers.EMERALD_LANTERN_2; // 9065, lit
  // The cabin boy hands over the unfinished bullseye frame (capture: 4544, not 4546).
  const LANTERN_FRAME = ItemIdentifiers.BULLSEYE_LANTERN_UNF_; // 4544
  const EMERALD_LANTERN_NO_OIL = ItemIdentifiers.EMERALD_LANTERN_3; // 20722
  const EMERALD_LANTERNS = [EMERALD_LANTERN_NO_OIL, EMERALD_LANTERN, EMERALD_LANTERN_LIT];
  const LANTERN_IDS = new Set([
    LANTERN_FRAME, // 4544
    ItemIdentifiers.BULLSEYE_LANTERN_UNF__2, // 4545
    ItemIdentifiers.BULLSEYE_LANTERN_EMPTY_, // 4546
    ItemIdentifiers.BULLSEYE_LANTERN_EMPTY__2, // 4547
    ItemIdentifiers.BULLSEYE_LANTERN, // 4548
    ItemIdentifiers.BULLSEYE_LANTERN_2, // 4549
    ItemIdentifiers.BULLSEYE_LANTERN_3, // 4550
  ]);
  const LUNAR_VIAL_EMPTY = ItemIdentifiers.EMPTY_VIAL; // 9085
  const LUNAR_VIAL_WATER = ItemIdentifiers.VIAL_OF_WATER_3; // 9086
  const WAKING_SLEEP_VIAL = ItemIdentifiers.WAKING_SLEEP_VIAL; // 9087
  const GUAM_VIAL = ItemIdentifiers.GUAM_VIAL; // 9088
  const MARR_VIAL = ItemIdentifiers.MARR_VIAL; // 9089
  const GUAM_MARR_VIAL = ItemIdentifiers.GUAM_MARR_VIAL; // 9090
  const SUQAH_TOOTH = ItemIdentifiers.SUQAH_TOOTH; // 9079
  const SUQAH_HIDE = ItemIdentifiers.SUQAH_HIDE; // 9080
  const SUQAH_LEATHER = ItemIdentifiers.SUQAH_LEATHER; // 9081
  const GROUND_TOOTH = ItemIdentifiers.GROUND_TOOTH; // 9082
  const KINDLING = ItemIdentifiers.KINDLING; // 9094
  const SOAKED_KINDLING = ItemIdentifiers.SOAKED_KINDLING; // 9095
  const LUNAR_STAFF_PT1 = ItemIdentifiers.LUNAR_STAFF_PT1; // 9091
  const LUNAR_STAFF_PT2 = ItemIdentifiers.LUNAR_STAFF_PT2; // 9092
  const LUNAR_STAFF_PT3 = ItemIdentifiers.LUNAR_STAFF_PT3; // 9093
  const LUNAR_STAFF = ItemIdentifiers.LUNAR_STAFF; // 9084
  const LUNAR_ORE = ItemIdentifiers.LUNAR_ORE; // 9076
  const LUNAR_BAR = ItemIdentifiers.LUNAR_BAR; // 9077
  const SPECIAL_TIARA = ItemIdentifiers.A_SPECIAL_TIARA; // 9103
  const LUNAR_HELM = ItemIdentifiers.LUNAR_HELM; // 9096
  const LUNAR_TORSO = ItemIdentifiers.LUNAR_TORSO; // 9097
  const LUNAR_LEGS = ItemIdentifiers.LUNAR_LEGS; // 9098
  const LUNAR_GLOVES = ItemIdentifiers.LUNAR_GLOVES; // 9099
  const LUNAR_BOOTS = ItemIdentifiers.LUNAR_BOOTS; // 9100
  // Capture: Crafting XP per piece, in the menu's order.
  const LEATHER_PIECES = [
    { item: ItemIdentifiers.LUNAR_TORSO, xp: 35, message: "You make a Lunar Torso." },
    { item: ItemIdentifiers.LUNAR_LEGS, xp: 30, message: "You make some Lunar Trousers." },
    { item: ItemIdentifiers.LUNAR_GLOVES, xp: 25, message: "You make some Lunar Gloves." },
    { item: LUNAR_BOOTS, xp: 25, message: "You make some Lunar Boots." },
  ];
  const LUNAR_CAPE = ItemIdentifiers.LUNAR_CAPE; // 9101
  const LUNAR_AMULET = ItemIdentifiers.LUNAR_AMULET; // 9102
  const LUNAR_RING = ItemIdentifiers.LUNAR_RING; // 9104
  const DRAMEN_STAFF = ItemIdentifiers.DRAMEN_STAFF; // 772
  const GUAM_LEAF = ItemIdentifiers.GUAM_LEAF; // 249
  const MARRENTILL = ItemIdentifiers.MARRENTILL; // 251
  /** Herb + vial -> vial; the capture put guam in first, either order reaches the guam-marr vial. */
  const HERB_STEPS = [
    { herb: GUAM_LEAF, vial: LUNAR_VIAL_WATER, result: GUAM_VIAL },
    { herb: MARRENTILL, vial: LUNAR_VIAL_WATER, result: MARR_VIAL },
    { herb: MARRENTILL, vial: GUAM_VIAL, result: GUAM_MARR_VIAL },
    { herb: GUAM_LEAF, vial: MARR_VIAL, result: GUAM_MARR_VIAL },
  ];
  const PESTLE_AND_MORTAR = ItemIdentifiers.PESTLE_AND_MORTAR; // 233
  const NEEDLE = ItemIdentifiers.NEEDLE; // 1733
  const THREAD = ItemIdentifiers.THREAD; // 1734
  const TINDERBOX = ItemIdentifiers.TINDERBOX; // 590
  const SPADE = ItemIdentifiers.SPADE; // 952
  const COINS = ItemIdentifiers.COINS; // 995
  const ASTRAL_RUNE = ItemIdentifiers.ASTRAL_RUNE; // 9075

  const STALAGMITE_IDS = new Set([
    ObjectIdentifiers.STALAGMITES_9, // 15250
    ObjectIdentifiers.STALAGMITE_11, // 15251
  ]);
  const CEREMONIAL_BRAZIER_MULTILOC = 17025; // nameless varbit-2430 multiloc -> 16810/16811
  const CEREMONIAL_BRAZIER_UNLIT = ObjectIdentifiers.CEREMONIAL_BRAZIER_3; // 16810
  const CEREMONIAL_BRAZIER_LIT = ObjectIdentifiers.CEREMONIAL_BRAZIER_4; // 16811
  const CEREMONIAL_BRAZIER_IDS = new Set([
    CEREMONIAL_BRAZIER_MULTILOC,
    CEREMONIAL_BRAZIER_UNLIT,
    CEREMONIAL_BRAZIER_LIT,
    ObjectIdentifiers.CEREMONIAL_BRAZIER, // 16808
    ObjectIdentifiers.CEREMONIAL_BRAZIER_2, // 16809
  ]);
  // The Astral Altar is on the surface, not behind a talisman: the quest grants
  // Craft-rune and Pray permission, and Pray toggles the Lunar spellbook.
  const ASTRAL_ALTAR = ObjectIdentifiers.ALTAR_57; // 34771
  const RING_FLOWERS = ObjectIdentifiers.FLOWERS_4; // 1196
  const WATER_SOURCE = ObjectIdentifiers.WATER_SOURCE; // 14998
  const SINK_IDS = new Set([ObjectIdentifiers.SINK_18, ObjectIdentifiers.SINK_19]); // 16704/16705
  const AIR_ALTAR = ObjectIdentifiers.ALTAR_33;
  const WATER_ALTAR = ObjectIdentifiers.ALTAR_35;
  const EARTH_ALTAR = ObjectIdentifiers.ALTAR_36;
  const FIRE_ALTAR = ObjectIdentifiers.ALTAR_37;

  const RELLEKKA_DOCK = new Location(2620, 3693, 0);
  const PIRATES_COVE_DOCKS = new Location(2213, 3795, 0);
  const LUNAR_ISLE_DOCKS = new Location(2118, 3894, 0);
  // Ferries' "lunar-isle" landing on the Lady Zay's deck, as the capture's.
  const LUNAR_ISLE_LANDING = new Location(2130, 3899, 2);
  // The brazier tile a Dream World visit comes back to (capture: the lectern and a logout both land here).
  const DREAM_EXIT = new Location(2074, 3911, 0);
  // Capture: the ring was dug up at 2078,3863 (the old 2090,3877 was a guess at the blue flowers).
  const RING_TILE = { x: 2078, y: 3863 };
  const RING_FOUND_STEP = "-xX3Sr";
  const DIG_ANIMATION = 830;
  const DIG_SOUND = 1470;
  const JACK_COVE_TILE = { x: 2224, y: 3790 };
  const JACK_LUNAR_TILE = { x: 2140, y: 3899 };
  const SHIP_BOXES = [
    { x0: 2130, y0: 3884, x1: 2150, y1: 3920 }, // Lady Zay at Lunar Isle
    { x0: 2205, y0: 3780, x1: 2235, y1: 3820 }, // Lady Zay at Pirates' Cove
  ];
  // World Bentley (3857) and Davey-boy (3860) spawns wander with the default radius
  // 5 onto bow tiles with no walk route from the deck; pin each to its deck spawn.
  const PINNED_CREW = new Map([
    [BENTLEY_PLACEHOLDER, { cove: { x: 2222, y: 3796 }, lunar: { x: 2138, y: 3899 } }],
    [NpcIdentifiers.FIRST_MATE_DAVEY_BOY, { cove: { x: 2225, y: 3788 }, lunar: { x: 2141, y: 3891 } }],
  ]);
  /** The old real-map Dream World and Me's arena; Dream Mentor's arena (1824,5156,2) is north of it. */
  const DREAM_BOX = { x0: 1728, y0: 5056, x1: 1855, y1: 5119 };
  const CEREMONIAL_SLOTS = [
    [Equipment.HEAD_SLOT, LUNAR_HELM],
    [Equipment.CAPE_SLOT, LUNAR_CAPE],
    [Equipment.AMULET_SLOT, LUNAR_AMULET],
    [Equipment.WEAPON_SLOT, LUNAR_STAFF],
    [Equipment.BODY_SLOT, LUNAR_TORSO],
    [Equipment.LEG_SLOT, LUNAR_LEGS],
    [Equipment.HANDS_SLOT, LUNAR_GLOVES],
    [Equipment.FEET_SLOT, LUNAR_BOOTS],
    [Equipment.RING_SLOT, LUNAR_RING],
  ];
  const GIVEN_ITEMS = new Map([
    ["Xkld-c", { item: LUNAR_HELM, key: "helm", varbit: VARBIT_GIVEN_HELM }],
    ["v49byn", { item: LUNAR_CAPE, key: "cape", varbit: VARBIT_GIVEN_CAPE }],
    ["fyzpa5", { item: LUNAR_AMULET, key: "amulet", varbit: VARBIT_GIVEN_AMULET }],
    ["I_YEkw", { item: LUNAR_TORSO, key: "torso", varbit: VARBIT_GIVEN_TORSO }],
    ["I9GEFm", { item: LUNAR_GLOVES, key: "gloves", varbit: VARBIT_GIVEN_GLOVES }],
    ["dThWTV", { item: LUNAR_BOOTS, key: "boots", varbit: VARBIT_GIVEN_BOOTS }],
    ["QKXEla", { item: LUNAR_LEGS, key: "trousers", varbit: VARBIT_GIVEN_TROUSERS }],
    ["0JK6TX", { item: LUNAR_RING, key: "ring", varbit: VARBIT_GIVEN_RING }],
  ]);
  const ONEIROMANCER_LOST_ITEMS = "obtaining-the-lunar-clothing-talking-to-the-oneironmancer-after-losing-some-items";
  const LOST_CONDITIONS = new Map([
    ["8CB0D5", { item: LUNAR_HELM, key: "helm" }],
    ["bD32x8", { item: LUNAR_TORSO, key: "torso" }],
    ["7aZ9A5", { item: LUNAR_LEGS, key: "trousers" }],
    ["NO8fFX", { item: LUNAR_GLOVES, key: "gloves" }],
    ["Ytfm_P", { item: LUNAR_BOOTS, key: "boots" }],
    ["g23gZP", { item: LUNAR_CAPE, key: "cape" }],
    ["OexXBx", { item: LUNAR_AMULET, key: "amulet" }],
    ["BzXgp-", { item: LUNAR_RING, key: "ring" }],
  ]);
  const REPLACEMENT_ACTIONS = new Map([
    ["rSaPSD", { item: LUNAR_HELM, key: "helm" }],
    ["2vyh9u", { item: LUNAR_TORSO, key: "torso" }],
    ["Hu6CJp", { item: LUNAR_LEGS, key: "trousers" }],
    ["W84mby", { item: LUNAR_GLOVES, key: "gloves" }],
    ["0pCQAg", { item: LUNAR_BOOTS, key: "boots" }],
    ["wRY0WN", { item: LUNAR_CAPE, key: "cape" }],
    ["lrDU0g", { item: LUNAR_AMULET, key: "amulet" }],
    ["xQ1LfM", { item: LUNAR_RING, key: "ring" }],
  ]);
  const SYMBOL_CONDITIONS = new Map([
    ["bV84hf", 0],
    ["teW44a", 1],
    ["yDfJDc", 2],
    ["KyZD5w", 3],
    ["sJO6ZZ", 4],
  ]);
  const NO_SPACE_CONDITIONS = new Set([
    "pbv8wa",
    "HMhfrf",
    "p58bPl",
    "fALgrL",
    "3Y38H6",
    "dcxk0k",
    "uaEdIa",
    "fDDv2-",
    "S3JBPg",
    "Bo8uYb",
    "u2Z4yT",
    "Y6Ms41",
    "XEKJgl",
    "t0DKof",
    "ACTec0",
    "TGBE_k",
    "6_kZ4Q",
  ]);

  const SYMBOLS_ATTRIBUTE = "quest.lunar_diplomacy.symbols";
  const PENDING_SYMBOL_ATTRIBUTE = "quest.lunar_diplomacy.pending-symbol";
  const ONEIRO_GIVEN_ATTRIBUTE = "quest.lunar_diplomacy.oneiro-given";
  const BABA_INTRO_ATTRIBUTE = "quest.lunar_diplomacy.baba-intro";
  const SELENE_INTRO_ATTRIBUTE = "quest.lunar_diplomacy.selene-intro";
  const METEORA_INTRO_ATTRIBUTE = "quest.lunar_diplomacy.meteora-intro";
  const RIMAE_INTRO_ATTRIBUTE = "quest.lunar_diplomacy.rimae-intro";
  const PAULINE_INTRO_ATTRIBUTE = "quest.lunar_diplomacy.pauline-intro";
  const BRAZIER_ATTRIBUTE = "quest.lunar_diplomacy.brazier-lit";
  // Old saves only: the Being's intro flag and the challenges' {done, reported} map (now the live varbits).
  const BEING_INTRO_ATTRIBUTE = "quest.lunar_diplomacy.being-intro";
  const CHALLENGES_ATTRIBUTE = "quest.lunar_diplomacy.challenges";

  let quest;
  const Scenes = createQuestScenes(api, {});
  const Dream = createLunarDream(api, {
    get quest() { return quest; },
    stageOf: (player) => stageOf(player),
    setStage: (player, value) => setStage(player, value),
    stages: { DREAM: STAGE_DREAM, BEING: STAGE_BEING, FIGHT: STAGE_FIGHT, DEFEATED: STAGE_DEFEATED },
    extinguishBrazier: (player) => extinguishBrazier(player),
    hasAnyAxe: (player) => hasAnyAxe(player),
    legacyChallengesAttribute: CHALLENGES_ATTRIBUTE,
  });

  const Sales = createLunarSales(api, {
    npcIds: ONEIROMANCER_IDS,
    isComplete: (player) => quest.isComplete(player),
    transcripts: () => loadTranscripts(api),
  });

  // ==========================================================================
  // State helpers
  // ==========================================================================

  function stageOf(player) {
    return quest.getStage(player);
  }

  function setStage(player, value) {
    if (quest.getStage(player) === value) return;
    quest.setStage(player, value);
  }

  const held = (player, itemId) => player.getInventory().getAmount(itemId) >= 1;
  /** Wiki (Seal of passage): "equipped or in their inventory". */
  const hasSeal = (player) => held(player, SEAL_OF_PASSAGE) || (player.getEquipment?.()?.contains?.(SEAL_OF_PASSAGE) ?? false);
  const holdsFrame = (player) => [...LANTERN_IDS].some((itemId) => held(player, itemId));
  const holdsEmeraldLantern = (player) => EMERALD_LANTERNS.some((itemId) => held(player, itemId));

  /** Carried, worn or banked: a piece still owned anywhere is not lost, so it is not replaced. A placeholder is not the piece. */
  function owned(player, itemId) {
    return api.core.Bank.owns(player, itemId);
  }

  /** The seal, or its placeholder, in a bank tab. */
  function sealBanked(player) {
    const searchTab = api.core.Bank.BANK_SEARCH_TAB_INDEX;
    return (player.getBanks?.() ?? []).some((bank, tab) => tab !== searchTab && bank?.contains?.(SEAL_OF_PASSAGE));
  }

  /**
   * The seal is still the player's: carried, worn, in a bank tab, in their grave or with Death, or kept by an item
   * retrieval service. A placeholder for it in a bank tab counts too (Wiki, Lunar Diplomacy: "If you lose or destroy the
   * seal and have a placeholder for it in your bank, Brundt won't give you a replacement until you remove the
   * placeholder"). Brundt replaces a lost one only (Wiki, Seal of Passage: "if they do not have one banked"), and The
   * Fremennik Exiles' woods ask the same question ("seal-of-passage:owned").
   */
  function sealOwned(player) {
    return sealBanked(player) || ownsAnywhere(api, player, SEAL_OF_PASSAGE, { ground: false });
  }

  function stageBetween(player, min, max = Number.POSITIVE_INFINITY) {
    const stage = stageOf(player);
    return stage >= min && stage < max;
  }

  function hasFreeSlots(player, count = 1) {
    return player.getInventory().getFreeSlots() >= count;
  }

  function isCeremonialBrazier(objectId) {
    return CEREMONIAL_BRAZIER_IDS.has(objectId);
  }

  function reject(player, message) {
    if (message) player.sendMessage(message);
    return false;
  }

  function questComplete(player, key) {
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function coordX(location) {
    if (!location) return NaN;
    return typeof location.getX === "function" ? location.getX() : location.x;
  }

  function coordY(location) {
    if (!location) return NaN;
    return typeof location.getY === "function" ? location.getY() : location.y;
  }

  function coordZ(location) {
    if (!location) return NaN;
    return typeof location.getZ === "function" ? location.getZ() : location.z;
  }

  function nearTile(location, tile, radius = 4) {
    const x = coordX(location);
    const y = coordY(location);
    const tx = typeof tile.getX === "function" ? tile.getX() : tile.x;
    const ty = typeof tile.getY === "function" ? tile.getY() : tile.y;
    return Math.abs(x - tx) <= radius && Math.abs(y - ty) <= radius;
  }

  function inShipBox(location) {
    const x = coordX(location);
    const y = coordY(location);
    return SHIP_BOXES.some((box) => x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1);
  }

  /** In the Dream World (its copy is the quest's own scene). */
  function inDream(player) {
    return Dream.inDream(player);
  }

  /** A save made in the old real-map Dream World, before it was a copy. */
  function inDreamCoords(player) {
    const location = player.getLocation();
    return (
      location.getZ() === 2 &&
      location.getX() >= DREAM_BOX.x0 &&
      location.getX() <= DREAM_BOX.x1 &&
      location.getY() >= DREAM_BOX.y0 &&
      location.getY() <= DREAM_BOX.y1
    );
  }

  function resolvedObjectId(event) {
    if (typeof event.definition?.getId === "function") return event.definition.getId();
    const resolved = ObjectDefinition.forPlayer(event.objectId, event.player);
    return resolved?.getId?.() ?? event.objectId;
  }

  function variantSteps(variant) {
    const steps = loadTranscripts(api)?.[PAGE]?.variants?.[variant];
    return Array.isArray(steps) ? steps : [];
  }

  function pageGuard(event) {
    const pages = event.pages;
    if (!Array.isArray(pages) || pages.length === 0) return true;
    return pages.some((entry) => entry.page === PAGE);
  }

  function symbolList(player) {
    const raw = player.getAttribute(SYMBOLS_ATTRIBUTE);
    return Array.isArray(raw) ? raw : [];
  }

  function setSymbolList(player, list) {
    player.setAttribute(SYMBOLS_ATTRIBUTE, list);
  }

  function symbolCount(player) {
    return Math.min(5, symbolList(player).length);
  }

  function oneiroGiven(player) {
    const raw = player.getAttribute(ONEIRO_GIVEN_ATTRIBUTE);
    return raw && typeof raw === "object" ? raw : {};
  }

  function setOneiroGiven(player, given) {
    player.setAttribute(ONEIRO_GIVEN_ATTRIBUTE, given);
  }

  function givenCount(player) {
    return Object.values(oneiroGiven(player)).filter(Boolean).length;
  }

  function isBrazierLit(player) {
    return (
      player.getAttribute(BRAZIER_ATTRIBUTE) === true ||
      player.getPacketSender().getVarbit(VARBIT_BRAZIER_LIT) > 0
    );
  }

  function wearingCeremonial(player) {
    const equipment = player.getEquipment();
    return CEREMONIAL_SLOTS.every(([slot, itemId]) => equipment.get(slot)?.getId?.() === itemId);
  }

  function hasLunarVial(player) {
    return [LUNAR_VIAL_EMPTY, LUNAR_VIAL_WATER, GUAM_VIAL, MARR_VIAL, GUAM_MARR_VIAL].some((id) =>
      held(player, id)
    );
  }

  function hasAnyAxe(player) {
    return player
      .getInventory()
      .getItems()
      .some((item) => /(?<!pick)axe$/i.test(ItemDefinition.forId(item.getId())?.getName?.() ?? ""));
  }

  function itemName(itemId) {
    return ItemDefinition.forId(itemId)?.getName?.() ?? "item";
  }

  function meetsRequirements(player) {
    const skills = player.getSkillManager();
    return (
      questComplete(player, "fremennik_trials") &&
      questComplete(player, "lost_city") &&
      questComplete(player, "rune_mysteries") &&
      questComplete(player, "shilo_village") &&
      skills.getMaxLevel(Skill.HERBLORE) >= 5 &&
      skills.getMaxLevel(Skill.CRAFTING) >= 61 &&
      (skills.getMaxLevel(Skill.DEFENCE) >= 40 || questDefenceWaived(api, player)) &&
      skills.getMaxLevel(Skill.FIREMAKING) >= 49 &&
      skills.getMaxLevel(Skill.MAGIC) >= 65 &&
      skills.getMaxLevel(Skill.MINING) >= 60 &&
      skills.getMaxLevel(Skill.WOODCUTTING) >= 55
    );
  }

  function syncVarbits(player) {
    const sender = player.getPacketSender();
    const count = symbolCount(player);
    const rubbed = symbolList(player);
    // Capture: entering the Dream World (stage 165) puts the symbol locs back to 0.
    const symbolsShown = stageOf(player) < STAGE_DREAM;
    for (const [loc, { varbit }] of SYMBOL_LOCS) sender.sendVarbit(varbit, symbolsShown && rubbed.includes(String(loc)) ? 2 : 0);
    Dream.syncVarbits(player);
    const given = oneiroGiven(player);
    for (const entry of GIVEN_ITEMS.values()) sender.sendVarbit(entry.varbit, given[entry.key] ? 1 : 0);
    sender.sendVarbit(VARBIT_MONK_CAPE, player.getAttribute(PAULINE_INTRO_ATTRIBUTE) === true ? 1 : 0);
    sender.sendVarbit(VARBIT_MONK_RING, player.getAttribute(SELENE_INTRO_ATTRIBUTE) === true ? 1 : 0);
    sender.sendVarbit(VARBIT_MONK_AMULET, player.getAttribute(METEORA_INTRO_ATTRIBUTE) === true ? 1 : 0);
    sender.sendVarbit(VARBIT_MONK_TANCLOTHES, player.getAttribute(RIMAE_INTRO_ATTRIBUTE) === true ? 1 : 0);
    if (stageOf(player) >= STAGE_STAFF_GIVEN) {
      sender.sendVarbit(VARBIT_BRAZIER_LIT, isBrazierLit(player) ? 1 : 0);
    }
  }

  // ==========================================================================
  // Journal
  // ==========================================================================

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>I travelled to Lunar Isle with Lokar's pirate crew and earned the</str>",
        "<str>trust of the Moon Clan by completing the ritual of the waking sleep.</str>",
        "<str>The Oneiromancer will now speak of peace with the Fremennik.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_DEFEATED && !inDream(player)) {
      return [
        "<str>I completed the trials of the Dream World and defeated Me.</str>",
        "",
        "I should speak to the <col=800000>Oneiromancer</col> about what I learned.",
      ];
    }
    if (stage >= STAGE_DEFEATED) {
      return [
        "<str>I defeated Me in the Dream World.</str>",
        "",
        "I should read the <col=800000>My life</col> lectern to wake up.",
      ];
    }
    if (stage >= STAGE_FIGHT) {
      return [
        "<str>All six lessons have been learned and the Ethereal Being set my</str>",
        "<str>final challenge: to face myself.</str>",
        "",
        "I must defeat <col=800000>Me</col> in the Dream World.",
      ];
    }
    if (stage >= STAGE_BEING) {
      return [
        "<str>I lit the brazier with the soaked kindling and entered the Dream</str>",
        "<str>World. The Ethereal Being told me about its six challenges.</str>",
        "",
        "Learn the lessons at the <col=800000>Ethereal Being's</col> challenge islands.",
      ];
    }
    if (stage >= STAGE_DREAM) {
      return [
        "<str>I lit the brazier with the soaked kindling and entered the Dream</str>",
        "<str>World.</str>",
        "",
        "I should speak to the <col=800000>Ethereal Being</col> in the centre.",
      ];
    }
    if (stage >= STAGE_KINDLING) {
      return [
        "<str>I handed the Oneiromancer the Lunar staff and all eight pieces of</str>",
        "<str>ceremonial clothing, and she gave me the magic kindling.</str>",
        "",
        "Soak the <col=800000>kindling</col> with the waking sleep vial, wear all the",
        "lunar clothes and the staff, light the brazier in the centre of town",
        "and use the kindling on it.",
      ];
    }
    if (stage >= STAGE_STAFF_GIVEN) {
      return [
        "<str>The Oneiromancer asked for the full set of lunar clothing.</str>",
        "",
        "Get the <col=800000>helm</col> from lunar ore, the <col=800000>cape</col> from Pauline,",
        "the <col=800000>amulet</col> from Meteora, the <col=800000>ring</col> from Selene's",
        "buried flowers and the rest from tanned Suqah hides, then hand them in.",
      ];
    }
    if (stage >= STAGE_POTION_GIVEN) {
      return [
        "<str>The Oneiromancer took the waking sleep potion and told me to imbue a</str>",
        "<str>Dramen staff at the air, fire, water and earth altars.</str>",
        "",
        "Bring her the finished <col=800000>Lunar staff</col>.",
      ];
    }
    if (stage >= STAGE_VIAL_GIVEN) {
      return [
        "<str>The Oneiromancer asked me to make a potion of waking sleep and</str>",
        "<str>Baba Yaga gave me a special vial for it.</str>",
        "",
        "Fill the vial with water and add a <col=800000>guam leaf</col>, <col=800000>marrentill</col> and a",
        "ground <col=800000>suqah tooth</col>. Suqah drops the ingredients.",
      ];
    }
    if (stage >= STAGE_POTION_TASK) {
      return [
        "<str>The Oneiromancer asked me to make a potion of waking sleep.</str>",
        "",
        "Baba Yaga's vial needs a <col=800000>guam leaf</col>, <col=800000>marrentill</col> and a",
        "ground <col=800000>suqah tooth</col> in water. Suqah drops the ingredients.",
      ];
    }
    if (stage >= STAGE_LUNAR_ISLE) {
      return [
        "<str>Captain Bentley sailed the Lady Zay to Lunar Isle.</str>",
        "",
        "The <col=800000>Oneiromancer</col> lives south-east of the town.",
      ];
    }
    if (stage >= STAGE_SYMBOLS_DONE) {
      return [
        "<str>I rubbed out all five of the cabin boy's jinx symbols.</str>",
        "",
        "Tell <col=800000>Captain Bentley</col> the jinx is lifted.",
      ];
    }
    if (stage >= STAGE_SYMBOLS) {
      return [
        "<str>The cabin boy confessed and gave me an emerald lens and a lantern</str>",
        "<str>frame. I lit the emerald lantern and can see the symbols now.</str>",
        "",
        "Use the lit <col=800000>emerald lantern</col> on the ship's cannon, wallchart,",
        "chest, support and crate to rub the five symbols out.",
      ];
    }
    if (stage >= STAGE_SUSPECT_BOY) {
      return [
        "<str>Davey-boy revealed the cabin boy was missing from the feast.</str>",
        "",
        "Confront the <col=800000>cabin boy</col>.",
      ];
    }
    if (stage >= STAGE_SUSPECT_MATE) {
      return [
        "<str>Lecherous Lee saw the First Mate slip away from the feast.</str>",
        "",
        "Ask <col=800000>First mate 'Davey-boy'</col> what he was doing.",
      ];
    }
    if (stage >= STAGE_FEAST) {
      return [
        "<str>Beefy Burns was the only crewman to stay aboard; the rest went to</str>",
        "<str>the Moon Clan feast, where the jinx must have been picked up.</str>",
        "",
        "Ask the crew about the <col=800000>feast</col>.",
      ];
    }
    if (stage >= STAGE_SHULTZ_LESSON) {
      return [
        "<str>'Eagle-eye' Shultz explained that someone must have offended the</str>",
        "<str>Moon Clan at the feast and brought a jinx on the ship.</str>",
        "",
        "Ask the crew what they remember of the <col=800000>feast</col>.",
      ];
    }
    if (stage >= STAGE_JINX) {
      return [
        "<str>'Birds-Eye' Jack revealed that the ship has been jinxed.</str>",
        "",
        "Find out who or what carries the <col=800000>jinx</col> from the crew.",
      ];
    }
    if (stage >= STAGE_NAVIGATOR) {
      return [
        "<str>Captain Bentley suggested I speak to the navigator again.</str>",
        "",
        "Confront <col=800000>'Birds-Eye' Jack</col> below deck.",
      ];
    }
    if (stage >= STAGE_JACK_HINT) {
      return [
        "<str>Captain Bentley blamed the navigator for our failure to sail.</str>",
        "",
        "Tell him <col=800000>'Birds-Eye' Jack</col> is at fault, or ask to try again.",
      ];
    }
    if (stage >= STAGE_CIRCLED) {
      return [
        "<str>The Lady Zay sailed in a huge circle and came right back.</str>",
        "",
        "Speak to <col=800000>Captain Bentley</col>, then the navigator he names.",
      ];
    }
    if (stage >= STAGE_SAILED) {
      return [
        "<str>Lokar took me aboard the Lady Zay at Pirates' Cove.</str>",
        "",
        "Talk to <col=800000>Captain Bentley</col> about sailing to Lunar Isle.",
      ];
    }
    if (stage >= STAGE_SEAL) {
      return [
        "<str>Brundt the Chieftain gave me a Seal of Passage for the Moon Clan.</str>",
        "",
        "Return to <col=800000>Lokar Searunner</col> at the Rellekka docks.",
      ];
    }
    if (stage >= STAGE_STARTED) {
      return [
        "<str>Lokar Searunner wants passage to Lunar Isle and told me to ask</str>",
        "<str>Brundt the Chieftain for a Seal of Passage.</str>",
        "",
        "Talk to <col=800000>Brundt the Chieftain</col> in the Rellekka longhall.",
      ];
    }
    return [
      "I can start this quest by talking to <col=800000>Lokar Searunner</col> on the",
      "westernmost dock of <col=800000>Rellekka</col>.",
      "",
      "I must have completed <col=800000>The Fremennik Trials</col>, <col=800000>Lost City</col>,",
      "<col=800000>Rune Mysteries</col> and <col=800000>Shilo Village</col>, and have 5 Herblore,",
      `61 Crafting, ${questDefenceWaived(api, player) ? "" : "40 Defence, "}49 Firemaking, 65 Magic, 60 Mining and`,
      "55 Woodcutting.",
    ];
  }

  // ==========================================================================
  // Variant selection: Rellekka / Pirates' Cove
  // ==========================================================================

  function selectLokar(player, npc) {
    const stage = stageOf(player);
    const location = npc?.getLocation?.() ?? player.getLocation();
    const sealed = hasSeal(player);
    if (stage >= STAGE_SAILED) {
      if (nearTile(location, RELLEKKA_DOCK, 12)) {
        return sealed
          ? "pirates-cove-talking-to-lokar-searunner-in-rellekka-after-visiting-pirates-cove-with-a-seal-of-passage"
          : "pirates-cove-talking-to-lokar-searunner-in-rellekka-after-visiting-pirates-cove-without-a-seal-of-passage";
      }
      return "pirates-cove-talking-to-lokar-searunner-at-pirates-cove";
    }
    if (stage >= STAGE_SEAL) {
      return sealed
        ? "getting-started-returning-to-lokar-searunner-holding-the-seal-of-passage"
        : "getting-started-returning-to-lokar-searunner-after-losing-the-seal-of-passage";
    }
    if (stage >= STAGE_STARTED) {
      return "getting-started-talking-to-lokar-searunner-before-getting-the-seal-of-passage";
    }
    return "getting-started-talking-to-lokar-searunner";
  }

  function selectBrundt(player) {
    const stage = stageOf(player);
    if (stage >= STAGE_COMPLETE) {
      if (!sealOwned(player)) {
        return "getting-started-talking-to-brundt-the-chieftain-after-losing-the-seal-of-passage";
      }
      return "post-quest-talking-to-brundt-the-chieftain-after-the-quest";
    }
    if (stage >= STAGE_SEAL) {
      return sealOwned(player)
        ? "getting-started-talking-to-brundt-the-chieftain-holding-the-seal-of-passage"
        : "getting-started-talking-to-brundt-the-chieftain-after-losing-the-seal-of-passage";
    }
    if (stage >= STAGE_STARTED) {
      return "getting-started-talking-to-brundt-the-chieftain-before-getting-the-seal-of-passage";
    }
    return null;
  }

  /**
   * Fremennik Trials registers its variant selector first and answers every Brundt
   * id, and the raw longhall/Exiles spawns (3926/7318/9269) have no dialogue-index
   * page at all, so NpcDialogues never reaches selectBrundt. Once this quest is
   * running, claim Talk-to and play the Lunar page directly; before that (stage 0)
   * the default conversation (Fremennik Trials' or the generic one) still plays.
   */
  function talkToBrundt(event) {
    if (event.clickType !== 1 || !BRUNDT_IDS.has(event.npcId)) return false;
    const variant = selectBrundt(event.player);
    if (!variant) return false;
    event.handled = true;
    startTranscript(api, event.player, event.npcId, PAGE, variant);
    return true;
  }

  function selectBentley(player, npc) {
    const stage = stageOf(player);
    if (stage >= STAGE_LUNAR_ISLE) {
      const location = npc?.getLocation?.() ?? player.getLocation();
      return inShipBox(location) && nearTile(location, PIRATES_COVE_DOCKS, 40)
        ? "lunar-isle-talking-to-captain-bentley-on-pirates-cove-after-visiting-lunar-isle"
        : "lunar-isle-talking-to-captain-bentley-on-lunar-isle";
    }
    if (stage >= STAGE_SYMBOLS_DONE) return "pirates-cove-talking-to-captain-bentley-after-removing-the-jinx";
    if (stage >= STAGE_SYMBOLS) {
      return "pirates-cove-talking-to-the-crew-after-learning-about-the-symbols-captain-bentley";
    }
    if (stage >= STAGE_SUSPECT_BOY) {
      return "pirates-cove-talking-to-the-crew-after-suspecting-the-cabin-boy-captain-bentley";
    }
    if (stage >= STAGE_SUSPECT_MATE) {
      return "pirates-cove-talking-to-the-crew-after-suspecting-the-first-mate-captain-bentley";
    }
    if (stage >= STAGE_FEAST) return "pirates-cove-talking-to-the-crew-about-the-feast-captain-bentley";
    if (stage >= STAGE_SHULTZ_LESSON) {
      return "pirates-cove-talking-to-the-crew-while-in-search-of-the-jinx-captain-bentley";
    }
    if (stage >= STAGE_JINX) return "pirates-cove-talking-to-the-crew-after-learning-about-the-jinx-captain-bentley";
    if (stage >= STAGE_NAVIGATOR) {
      return "pirates-cove-talking-to-the-crew-after-suggesting-it-s-the-navigator-s-fault-captain-bentley";
    }
    if (stage >= STAGE_JACK_HINT) return "pirates-cove-talking-to-captain-bentley-after-speaking-with-birds-eye-jack";
    if (stage >= STAGE_CIRCLED) return "pirates-cove-talking-to-captain-bentley-after-sailing-in-a-circle";
    return "pirates-cove-talking-to-captain-bentley-before-setting-sail";
  }

  function selectJack(player) {
    const stage = stageOf(player);
    ensureJack(player);
    if (stage >= STAGE_LUNAR_ISLE) return "pirates-cove-talking-to-the-crew-after-sailing-to-lunar-isle-bird-s-eye-jack";
    if (stage >= STAGE_SYMBOLS_DONE) return "pirates-cove-talking-to-the-crew-after-removing-the-jinx-bird-s-eye-jack";
    if (stage >= STAGE_SYMBOLS) {
      return "pirates-cove-talking-to-the-crew-after-learning-about-the-symbols-bird-s-eye-jack";
    }
    if (stage >= STAGE_SUSPECT_BOY) {
      return "pirates-cove-talking-to-the-crew-after-suspecting-the-cabin-boy-bird-s-eye-jack";
    }
    if (stage >= STAGE_SUSPECT_MATE) {
      return "pirates-cove-talking-to-the-crew-after-suspecting-the-first-mate-birds-eye-jack";
    }
    if (stage >= STAGE_FEAST) return "pirates-cove-talking-to-the-crew-about-the-feast-birds-eye-jack";
    if (stage >= STAGE_SHULTZ_LESSON) {
      return "pirates-cove-talking-to-the-crew-while-in-search-of-the-jinx-birds-eye-jack";
    }
    if (stage >= STAGE_JINX) return "pirates-cove-talking-to-the-crew-after-learning-about-the-jinx-birds-eye-jack";
    if (stage >= STAGE_NAVIGATOR) {
      setStage(player, STAGE_JINX);
      return "pirates-cove-talking-to-birds-eye-jack-after-suggesting-it-s-the-navigator-s-fault";
    }
    if (stage >= STAGE_JACK_HINT) {
      return "pirates-cove-talking-to-birds-eye-jack-at-the-captain-s-suggestion-talking-to-birds-eye-jack-again";
    }
    if (stage >= STAGE_CIRCLED) {
      setStage(player, STAGE_JACK_HINT);
      return "pirates-cove-talking-to-birds-eye-jack-at-the-captain-s-suggestion";
    }
    return "pirates-cove-talking-to-the-crew-before-setting-sail-birds-eye-jack";
  }

  const CREW_FAMILY = {
    circle: "after-sailing-in-a-circle",
    navigator: "after-suggesting-it-s-the-navigator-s-fault",
    jinx: "after-learning-about-the-jinx",
    search: "while-in-search-of-the-jinx",
    feast: "about-the-feast",
    mate: "after-suspecting-the-first-mate",
    boy: "after-suspecting-the-cabin-boy",
    symbols: "after-learning-about-the-symbols",
    removed: "after-removing-the-jinx",
    arrived: "after-sailing-to-lunar-isle",
  };

  function crewVariant(family, slug) {
    return `pirates-cove-talking-to-the-crew-${family}-${slug}`;
  }

  const BEFORE_SAIL_SLUGS = new Set(["cabin-boy", "eagle-eye-shultz", "first-mate-davey-boy", "birds-eye-jack", "beefy-burns"]);
  const BOY_NAMED_SLUGS = new Set(["captain-bentley", "bedread-the-bold", "beefy-burns"]);
  const BOY_JACK_SLUG = "bird-s-eye-jack";
  const SYMBOL_COMBINED = new Map([
    ["lecherous-lee", "lecherous-lee-or-sticky-sanders"],
    ["sticky-sanders", "lecherous-lee-or-sticky-sanders"],
    ["eagle-eye-shultz", "eagle-eye-shultz-or-beefy-burns"],
    ["beefy-burns", "eagle-eye-shultz-or-beefy-burns"],
    ["first-mate-davey-boy", "first-mate-davey-boy-or-picarron-pete"],
    ["picarron-pete", "first-mate-davey-boy-or-picarron-pete"],
    ["birds-eye-jack", "bird-s-eye-jack"],
  ]);
  const REMOVED_NAMED_SLUGS = new Set([
    "lecherous-lee",
    "cabin-boy",
    "sticky-sanders",
    "jack-sails",
    "murky-pat",
    "jenny-blade",
    "tommy-2-times",
    "bedread-the-bold",
    "beedy-eye-jones",
    "betty-b-boppin",
  ]);

  function selectCrew(player, npcId) {
    const slug = CREW_SLUGS.get(npcId);
    if (!slug) return null;
    const stage = stageOf(player);
    if (stage >= STAGE_LUNAR_ISLE) {
      const suffix = slug === "birds-eye-jack" ? "bird-s-eye-jack" : slug;
      return crewVariant(CREW_FAMILY.arrived, suffix);
    }
    if (stage >= STAGE_SYMBOLS_DONE) {
      if (slug === "birds-eye-jack") return crewVariant(CREW_FAMILY.removed, "bird-s-eye-jack");
      return REMOVED_NAMED_SLUGS.has(slug)
        ? crewVariant(CREW_FAMILY.removed, slug)
        : crewVariant(CREW_FAMILY.removed, "other-crewmembers");
    }
    if (stage >= STAGE_SYMBOLS) {
      return crewVariant(CREW_FAMILY.symbols, SYMBOL_COMBINED.get(slug) ?? slug);
    }
    if (stage >= STAGE_SUSPECT_BOY) {
      if (slug === "cabin-boy") return "pirates-cove-talking-to-the-cabin-boy-after-suspecting-him";
      if (slug === "birds-eye-jack") return crewVariant(CREW_FAMILY.boy, BOY_JACK_SLUG);
      return BOY_NAMED_SLUGS.has(slug)
        ? crewVariant(CREW_FAMILY.boy, slug)
        : crewVariant(CREW_FAMILY.boy, "other-crewmembers");
    }
    if (stage >= STAGE_SUSPECT_MATE) {
      if (slug === "first-mate-davey-boy") {
        setStage(player, STAGE_SUSPECT_BOY);
        return "pirates-cove-talking-to-first-mate-davey-boy-after-suspecting-him";
      }
      return crewVariant(CREW_FAMILY.mate, slug);
    }
    if (stage >= STAGE_FEAST) {
      if (slug === "lecherous-lee") {
        setStage(player, STAGE_SUSPECT_MATE);
        return "pirates-cove-talking-to-lecherous-lee-about-the-feast";
      }
      return crewVariant(CREW_FAMILY.feast, slug);
    }
    if (stage >= STAGE_SHULTZ_LESSON) {
      if (slug === "beefy-burns") {
        setStage(player, STAGE_FEAST);
        return "pirates-cove-talking-to-beefy-burns-while-in-search-of-the-jinx";
      }
      return crewVariant(CREW_FAMILY.search, slug);
    }
    if (stage >= STAGE_JINX) {
      if (slug === "eagle-eye-shultz") {
        setStage(player, STAGE_SHULTZ_LESSON);
        return "pirates-cove-talking-to-eagle-eye-shultz-after-learning-about-the-jinx";
      }
      return crewVariant(CREW_FAMILY.jinx, slug);
    }
    if (stage >= STAGE_NAVIGATOR) return crewVariant(CREW_FAMILY.navigator, slug);
    if (stage >= STAGE_CIRCLED) return crewVariant(CREW_FAMILY.circle, slug);
    if (BEFORE_SAIL_SLUGS.has(slug)) return crewVariant("before-setting-sail", slug);
    return crewVariant(CREW_FAMILY.circle, slug);
  }

  // ==========================================================================
  // Variant selection: Lunar Isle
  // ==========================================================================

  function missingCeremonial(player) {
    if (!held(player, KINDLING) && !held(player, SOAKED_KINDLING)) return true;
    if (!held(player, WAKING_SLEEP_VIAL)) return true;
    if (!held(player, LUNAR_STAFF)) return true;
    return [LUNAR_HELM, LUNAR_CAPE, LUNAR_AMULET, LUNAR_TORSO, LUNAR_GLOVES, LUNAR_BOOTS, LUNAR_LEGS, LUNAR_RING]
      .some((item) => !held(player, item));
  }

  function selectOneiromancer(player) {
    const stage = stageOf(player);
    if (stage >= STAGE_COMPLETE) return Sales.variant;
    if (stage >= STAGE_DEFEATED) return "finishing-up-talking-to-the-oneiromancer-after-defeating-me";
    if (stage >= STAGE_DREAM) {
      if (Dream.allWon(player)) {
        return "visiting-the-dream-world-talking-to-the-oneiromancer-after-completing-the-6-challenges";
      }
      if (stage >= STAGE_BEING) return "visiting-the-dream-world-talking-to-the-oneiromancer-after-talking-to-the-ethereal-being";
      return "visiting-the-dream-world-talking-to-the-oneiromancer-after-entering-the-dream-world";
    }
    if (stage >= STAGE_KINDLING) {
      return missingCeremonial(player)
        ? ONEIROMANCER_LOST_ITEMS
        : "obtaining-the-lunar-clothing-talking-to-the-oneiromancer-after-getting-the-kindling";
    }
    if (stage >= STAGE_STAFF_GIVEN) {
      return "obtaining-the-lunar-clothing-talking-to-oneiromancer-after-obtaining-some-lunar-clothing";
    }
    if (stage >= STAGE_POTION_GIVEN) {
      return held(player, LUNAR_STAFF)
        ? "obtaining-the-lunar-clothing-talking-to-the-oneiromancer-while-holding-the-lunar-staff"
        : "obtaining-the-lunar-staff-talking-to-the-oneiromancer-again";
    }
    if (stage >= STAGE_POTION_TASK) {
      if (held(player, WAKING_SLEEP_VIAL)) {
        return "obtaining-the-lunar-staff-talking-to-the-oneiromancer-with-a-waking-sleep-vial";
      }
      if (hasLunarVial(player)) return "obtaining-the-waking-sleep-potion-talking-to-the-oneiromancer-again";
      return "obtaining-the-waking-sleep-potion-talking-to-the-oneiromancer-without-a-waking-sleep-vial";
    }
    if (stage >= STAGE_LUNAR_ISLE) {
      // The Seal is the Moon Clan's permission to deal with outsiders. Do not
      // advance the ceremony without it; Brundt replaces a lost seal.
      if (!hasSeal(player)) {
        reject(player, "You need your Seal of Passage before the Oneiromancer will begin the ceremony.");
        return "obtaining-the-waking-sleep-potion-talking-to-the-oneiromancer";
      }
      setStage(player, STAGE_POTION_TASK);
      return "obtaining-the-waking-sleep-potion-talking-to-the-oneiromancer";
    }
    return null;
  }

  function selectBabaYaga(player) {
    const stage = stageOf(player);
    if (stage < STAGE_LUNAR_ISLE) return null;
    if (stage < STAGE_POTION_GIVEN) {
      if (player.getAttribute(BABA_INTRO_ATTRIBUTE) !== true) {
        return "obtaining-the-waking-sleep-potion-talking-to-baba-yaga";
      }
      return "obtaining-the-waking-sleep-potion-talking-to-baba-yaga-again";
    }
    return "lunar-isle-talking-to-baba-yaga-after-after-arriving-to-lunar-isle";
  }

  function selectPauline(player) {
    const stage = stageOf(player);
    if (stage < STAGE_LUNAR_ISLE) return null;
    player.setAttribute(PAULINE_INTRO_ATTRIBUTE, true);
    if (stage >= STAGE_STAFF_GIVEN && !held(player, LUNAR_CAPE)) {
      return "obtaining-the-lunar-clothing-talking-to-pauline-polaris-to-get-the-lunar-cape";
    }
    return "obtaining-the-lunar-clothing-talking-to-pauline-polaris-after-guessing-her-alias-name-correctly";
  }

  function selectMeteora(player) {
    const stage = stageOf(player);
    if (stage < STAGE_LUNAR_ISLE) return null;
    if (stage < STAGE_STAFF_GIVEN || held(player, LUNAR_AMULET)) {
      return "lunar-isle-talking-to-meteora";
    }
    if (held(player, SPECIAL_TIARA)) {
      return "obtaining-the-lunar-clothing-talking-to-meteora-while-holding-the-tiara";
    }
    if (player.getAttribute(METEORA_INTRO_ATTRIBUTE) !== true) {
      return "obtaining-the-lunar-clothing-talking-to-meteora-about-the-amulet";
    }
    return "obtaining-the-lunar-clothing-talking-to-meteora-before-getting-the-tiara";
  }

  function selectSelene(player) {
    const stage = stageOf(player);
    if (stage < STAGE_LUNAR_ISLE) return null;
    if (stage >= STAGE_STAFF_GIVEN && !held(player, LUNAR_RING)) {
      return player.getAttribute(SELENE_INTRO_ATTRIBUTE) === true
        ? "obtaining-the-lunar-clothing-talking-to-selene-after-getting-the-clue-for-the-ring"
        : "obtaining-the-lunar-clothing-talking-to-selene-to-get-the-ring";
    }
    return "obtaining-the-lunar-clothing-talking-to-selene-to-get-the-ring";
  }

  function selectRimae(player) {
    const stage = stageOf(player);
    if (stage < STAGE_LUNAR_ISLE) return null;
    // Until she has told of the clothes (handleLine), she has that to tell first.
    if (stage >= STAGE_STAFF_GIVEN && player.getAttribute(RIMAE_INTRO_ATTRIBUTE) === true) {
      if (held(player, SUQAH_HIDE)) {
        return "obtaining-the-lunar-clothing-talking-to-rimae-sirsalis-while-holding-suqah-hides";
      }
      return "obtaining-the-lunar-clothing-talking-to-rimae-sirsalis-before-getting-suqah-hides";
    }
    return "obtaining-the-lunar-clothing-talking-to-rimae-sirsalis-about-the-ceremonial-clothes";
  }

  // ==========================================================================
  // Variant selection: the Dream World Ethereals
  // ==========================================================================

  function selectVariant(event) {
    const { player, npcId, npc } = event;
    if (!pageGuard(event) && event.pages?.length) return null;
    if (LOKAR_IDS.has(npcId)) return selectLokar(player, npc);
    if (BRUNDT_IDS.has(npcId)) return selectBrundt(player);
    if (BENTLEY_IDS.has(npcId)) return selectBentley(player, npc);
    if (npcId === JACK_SHIP) return selectJack(player);
    if (CREW_SLUGS.has(npcId)) return selectCrew(player, npcId);
    if (ONEIROMANCER_IDS.has(npcId)) return selectOneiromancer(player);
    if (npcId === BABA_YAGA_ID) return selectBabaYaga(player);
    if (npcId === PAULINE_ID) return selectPauline(player);
    if (npcId === METEORA_ID) return selectMeteora(player);
    if (npcId === SELENE_ID) return selectSelene(player);
    if (npcId === RIMAE_ID) return selectRimae(player);
    if (stageOf(player) < STAGE_DREAM) return null;
    return Dream.selectVariant(player, npcId);
  }

  // ==========================================================================
  // Condition answers
  // ==========================================================================

  function answerCondition(event) {
    if (!pageGuard(event)) return null;
    const { player, stepId } = event;
    const dream = Dream.answerCondition(event);
    if (dream !== null) return dream;
    if (NO_SPACE_CONDITIONS.has(stepId)) return player.getInventory().getFreeSlots() === 0;
    switch (stepId) {
      case "KxhOJ0":
      case "TVf6v-":
      case "dzXdii":
        return !hasSeal(player);
      case "LzKm31":
        return hasSeal(player);
      case "Vgk7Rd":
        return held(player, EMERALD_LENS) && holdsFrame(player);
      case "t_H1vo":
        return holdsEmeraldLantern(player);
      case "_IbvpA":
        return !held(player, EMERALD_LENS);
      case "RXAabR":
      case "Y-2VRV":
      case "G7EcK0":
        return player.getInventory().getFreeSlots() > 0;
      case "FmtD0s":
        return holdsFrame(player) || holdsEmeraldLantern(player);
      case "6rhuqK":
      case "Y3lkJM":
        return !holdsFrame(player) && !holdsEmeraldLantern(player);
      case "uRl4W4":
        return held(player, EMERALD_LENS);
      case "whemhk": {
        const hides = player.getInventory().getAmount(SUQAH_HIDE);
        return player.getInventory().getAmount(COINS) < hides * 100;
      }
      case "7a7rqR":
      case "ePtAns":
      case "qauKyj":
      case "gOFPnU":
      case "_ivUya":
      case "cIIQOf":
      case "1eOdjH":
      case "QVabbc":
        return false;
      case "WOLXB-":
        return givenCount(player) < 8;
      case "5Nc7Zr":
        return givenCount(player) === 8;
      case "DlGcHU":
        return player.getInventory().getFreeSlots() < 11;
      case "DP04RI":
        return stageBetween(player, STAGE_KINDLING, STAGE_COMPLETE) && !owned(player, LUNAR_STAFF);
      case "Jivpuw":
        return (
          stageBetween(player, STAGE_KINDLING, STAGE_COMPLETE) &&
          !held(player, KINDLING) &&
          !held(player, SOAKED_KINDLING)
        );
      case "2V5QKg":
        return stageBetween(player, STAGE_KINDLING, STAGE_COMPLETE) && !held(player, WAKING_SLEEP_VIAL);
      case "ecGB7P":
        return !isBrazierLit(player);
      case "3o6J8_":
        return !wearingCeremonial(player);
      case "6Ps_KA":
        return !hasAnyAxe(player);
      default:
        break;
    }
    if (GIVEN_ITEMS.has(stepId)) {
      if (stageOf(player) !== STAGE_STAFF_GIVEN) return false;
      const entry = GIVEN_ITEMS.get(stepId);
      return !oneiroGiven(player)[entry.key] && held(player, entry.item);
    }
    if (LOST_CONDITIONS.has(stepId)) {
      if (!stageBetween(player, STAGE_KINDLING, STAGE_COMPLETE)) return false;
      const entry = LOST_CONDITIONS.get(stepId);
      return givenCount(player) === 8 && !owned(player, entry.item);
    }
    if (SYMBOL_CONDITIONS.has(stepId)) {
      return symbolCount(player) === SYMBOL_CONDITIONS.get(stepId);
    }
    return null;
  }

  // ==========================================================================
  // Choices
  // ==========================================================================

  function handleChoice(event) {
    if (!pageGuard(event)) return;
    const { player, npc, npcId, option } = event;
    const npcLocation = npc?.getLocation?.();
    switch (option) {
      case "That's fine, I'm just going to Pirates' Cove.":
        if (!LOKAR_IDS.has(npcId) || stageOf(player) < STAGE_SAILED || !nearTile(npcLocation, RELLEKKA_DOCK, 12)) return;
        if (!ferry(player, "pirates-cove", PIRATES_COVE_DOCKS, event)) event.end = true;
        return;
      case "Can you take me back to Rellekka?":
        if (!LOKAR_IDS.has(npcId) || stageOf(player) < STAGE_SAILED || !inShipBox(npcLocation) || !nearTile(npcLocation, PIRATES_COVE_DOCKS, 40)) return;
        if (!ferry(player, "rellekka-lokar", RELLEKKA_DOCK, event)) event.end = true;
        return;
      case "Arrr! Yar! Let's be on our way, yar!":
        if (!LOKAR_IDS.has(npcId) || stageOf(player) !== STAGE_SEAL) return;
        if (!hasSeal(player)) {
          reject(player, "Lokar will not sail without a Seal of Passage. Ask Brundt for a replacement.");
        }
        // The crossing itself starts on Lokar's "I suppose that will have to do." (handleLine).
        return;
      case "Go now.":
        if (!LOKAR_IDS.has(npcId) || stageOf(player) < STAGE_SEAL || !hasSeal(player)) return;
        if (!ferry(player, "pirates-cove", PIRATES_COVE_DOCKS, event)) event.end = true;
        return;
      case "Perhaps it's the Navigator's fault?":
        if (!BENTLEY_IDS.has(npcId) || stageOf(player) !== STAGE_JACK_HINT) return;
        setStage(player, STAGE_NAVIGATOR);
        return;
      case "That seems like a fair deal.":
        if (npcId !== RIMAE_ID || !stageBetween(player, STAGE_STAFF_GIVEN, STAGE_KINDLING)) return;
        tanHides(player);
        return;
      case "Jane Blud-Hagic-Maid":
        if (npcId !== PAULINE_ID || !stageBetween(player, STAGE_STAFF_GIVEN, STAGE_KINDLING)) return;
        giveCape(player);
        return;
      case "I'm looking for a ring.":
        if (npcId !== SELENE_ID || !stageBetween(player, STAGE_STAFF_GIVEN, STAGE_KINDLING)) return;
        player.setAttribute(SELENE_INTRO_ATTRIBUTE, true);
        player.getPacketSender().sendVarbit(VARBIT_MONK_RING, 1);
        return;
      default:
        return;
    }
  }

  function tanHides(player) {
    if (!stageBetween(player, STAGE_STAFF_GIVEN, STAGE_KINDLING)) return;
    const hides = player.getInventory().getAmount(SUQAH_HIDE);
    if (hides === 0) {
      player.sendMessage("You have no Suqah hides for Rimae to tan.");
      return;
    }
    const cost = hides * 100;
    if (player.getInventory().getAmount(COINS) < cost) {
      player.sendMessage(`Rimae needs ${cost} coins to tan ${hides} hide${hides === 1 ? "" : "s"}.`);
      return;
    }
    player.getInventory().deleteNumber(COINS, cost);
    player.getInventory().deleteNumber(SUQAH_HIDE, hides);
    player.getInventory().adds(SUQAH_LEATHER, hides);
  }

  function giveCape(player) {
    if (held(player, LUNAR_CAPE)) return;
    if (player.getInventory().getFreeSlots() === 0) {
      player.sendMessage("You do not have enough space for the cape.");
      return;
    }
    player.getInventory().adds(LUNAR_CAPE, 1);
    player.setAttribute(PAULINE_INTRO_ATTRIBUTE, true);
    player.getPacketSender().sendVarbit(VARBIT_MONK_CAPE, 1);
  }

  // ==========================================================================
  // Transcript actions and lines
  // ==========================================================================

  function handleAction(event) {
    if (!pageGuard(event)) return;
    const { player, npc, npcId, stepId } = event;
    const npcLocation = npc?.getLocation?.();
    if (event.kind === "message") {
      // Capture: the ring's box is a plain message box; the ring arrives when it is continued.
      if (stepId === RING_FOUND_STEP && stageBetween(player, STAGE_STAFF_GIVEN, STAGE_KINDLING)) {
        event.box = { statement: true };
        event.after = () => {
          if (!held(player, LUNAR_RING) && !oneiroGiven(player).ring && hasFreeSlots(player)) player.getInventory().adds(LUNAR_RING, 1);
        };
      }
      return;
    }
    switch (stepId) {
      // The canonical post-quest Lokar transcripts still offer the ordinary
      // Rellekka <-> Pirates' Cove boat trip. The transcript exports these as
      // teleport actions, so they need an explicit destination just like the
      // in-quest sail choice below.
      case "Zy03Vt":
      case "1iO5AM":
        if (!LOKAR_IDS.has(npcId) || stageOf(player) < STAGE_SAILED || !nearTile(npcLocation, RELLEKKA_DOCK, 12)) return;
        event.handled = true;
        ferry(player, "pirates-cove", PIRATES_COVE_DOCKS, event);
        return;
      case "XRE4z2":
        if (!LOKAR_IDS.has(npcId) || stageOf(player) < STAGE_SAILED || !inShipBox(npcLocation) || !nearTile(npcLocation, PIRATES_COVE_DOCKS, 40)) return;
        event.handled = true;
        ferry(player, "rellekka-lokar", RELLEKKA_DOCK, event);
        return;
      // The Oneiromancer's dream-stage talks continue into her lost-items checks (Wiki: a new vial and
      // kindling after leaving the dream).
      case "1gG1ox":
      case "mmhSS4":
      case "_IDJDQ":
        if (!stageBetween(player, STAGE_DREAM, STAGE_DEFEATED)) return;
        event.handled = true;
        event.steps = variantSteps(ONEIROMANCER_LOST_ITEMS).slice(2);
        return;
      case "szE3tO":
        if (!BENTLEY_IDS.has(npcId) || stageOf(player) < STAGE_LUNAR_ISLE) return;
        // Only the first crossing needs the seal: rsprox 227/01754 t3932 sails without one.
        if (!inShipBox(npcLocation) || !nearTile(npcLocation, PIRATES_COVE_DOCKS, 40)) return;
        event.handled = true;
        bentleyCrosses(player, BENTLEY_OUT, event);
        return;
      case "QIGQSG":
        if (!BENTLEY_IDS.has(npcId) || stageOf(player) < STAGE_LUNAR_ISLE || !nearTile(npcLocation, LUNAR_ISLE_DOCKS, 32)) return;
        event.handled = true;
        bentleyCrosses(player, BENTLEY_BACK, event);
        return;
      case "vU-ZIO":
        if (stageOf(player) !== STAGE_STARTED) return;
        event.handled = true;
        giveSeal(player);
        if (hasSeal(player)) setStage(player, STAGE_SEAL);
        return;
      case "-i30_x": {
        if (stageOf(player) !== STAGE_SUSPECT_BOY) return;
        const missing = [EMERALD_LENS, LANTERN_FRAME].filter((itemId) => !held(player, itemId)).length;
        if (missing > 0 && !hasFreeSlots(player, missing)) {
          reject(player, "You need two free inventory spaces for the emerald lens and lantern frame.");
          return;
        }
        event.handled = true;
        giveLens(player);
        giveLanternFrame(player);
        if (
          (held(player, EMERALD_LENS) || holdsEmeraldLantern(player)) &&
          (holdsFrame(player) || holdsEmeraldLantern(player))
        ) {
          setStage(player, STAGE_SYMBOLS);
        }
        return;
      }
      case "YeWGnS":
        if (!stageBetween(player, STAGE_SUSPECT_BOY, STAGE_LUNAR_ISLE)) return;
        event.handled = true;
        giveLens(player);
        return;
      case "7DnFjZ":
        if (!stageBetween(player, STAGE_SUSPECT_BOY, STAGE_LUNAR_ISLE)) return;
        event.handled = true;
        giveLanternFrame(player);
        return;
      case "LjKMYd":
        // The galleon scene ran during the paused line before this step (handleLine); the stage is set there.
        event.handled = true;
        return;
      // The lectern's "(Player returns to Lunar Isle.)": the white fade already ran on the line before (Dream).
      case "EJZ-fm":
      case "2BWxI9":
      case "2cuAAO":
      case "5X1hUh":
      case "7CiwxU":
        event.handled = true;
        return;
      case "ML3CY4":
        // As LjKMYd: the sail played during the paused line before this step.
        event.handled = true;
        return;
      case "coPu8b":
        event.handled = true;
        completeBrazierCeremony(player);
        return;
      default:
        break;
    }
    const replacement = REPLACEMENT_ACTIONS.get(stepId);
    if (replacement) {
      event.handled = true;
      if (!stageBetween(player, STAGE_KINDLING, STAGE_COMPLETE)) return;
      if (!oneiroGiven(player)[replacement.key] || owned(player, replacement.item)) return;
      if (!hasFreeSlots(player)) {
        reject(player, "You need a free inventory space for the replacement.");
        return;
      }
      player.getInventory().adds(replacement.item, 1);
    }
  }

  /** One of the moonclan's hints about the ceremonial clothes heard: kept, and shown to the client. */
  function hintHeard(player, attribute, varbit) {
    player.setAttribute(attribute, true);
    player.getPacketSender().sendVarbit(varbit, 1);
  }

  function handleLine(event) {
    if (!pageGuard(event)) return;
    const { player, npcId } = event;
    const text = String(event.text ?? "");
    const stage = stageOf(player);
    // The Wiki's transcript names the parrot but gives it no id, so its line would show no head.
    if (event.step?.speaker === "Parrot") {
      event.speakerId = PARROT;
      event.expression = PARROT_HAPPY;
    }
    const sail = sailForLine(player, npcId, text);
    if (sail) {
      event.pauseTicks = sail.pauseTicks;
      event.after = () => setSail(event, sail.start);
      return;
    }
    if (BENTLEY_IDS.has(npcId) && stage >= STAGE_LUNAR_ISLE && BENTLEY_CROSSINGS.has(text)) {
      event.after = () => {
        askedOnLine.add(player);
        BENTLEY_CROSSINGS.get(text)(player, event);
      };
      return;
    }
    if (BRUNDT_IDS.has(npcId)) {
      if (stage < STAGE_STARTED) return;
      if (text.startsWith("Then you had better take a replacement")) giveSeal(player);
      else if (text.startsWith("Ok, here you go.")) giveSeal(player);
      return;
    }
    if (npcId === BABA_YAGA_ID) {
      // Both potion variants share the recipe line; the "-again" one has no vial line,
      // so grant from the recipe line too or a first talk that skipped the potion topic
      // soft-locks the vial. Flag only once the recipe has actually been heard.
      if (stage < STAGE_POTION_TASK) return;
      if (text.startsWith("You'll also need a special vial") || text.startsWith("You'll need 1 guam leaf")) {
        player.setAttribute(BABA_INTRO_ATTRIBUTE, true);
        giveLunarVial(player);
        if (stage === STAGE_POTION_TASK) setStage(player, STAGE_VIAL_GIVEN);
      }
      return;
    }
    if (ONEIROMANCER_IDS.has(npcId)) {
      if (text.startsWith("Well done, I'll take that for safe keeping.") && stageBetween(player, STAGE_POTION_TASK, STAGE_POTION_GIVEN)) {
        if (!held(player, WAKING_SLEEP_VIAL)) return;
        player.getInventory().deleteNumber(WAKING_SLEEP_VIAL, 1);
        setStage(player, STAGE_POTION_GIVEN);
        return;
      }
      if (text.startsWith("Well done, pass it here.") && stage === STAGE_POTION_GIVEN) {
        if (!held(player, LUNAR_STAFF)) return;
        player.getInventory().deleteNumber(LUNAR_STAFF, 1);
        setStage(player, STAGE_STAFF_GIVEN);
        return;
      }
      // Capture: everything comes back once the player's closing "Thanks!" is continued.
      if (text === "Thanks!" && stage === STAGE_STAFF_GIVEN && givenCount(player) === 8) {
        event.after = () => finishClothesHandIn(player);
        return;
      }
      if (text.startsWith("Well done! You must be rewarded for this great deed.") && stage >= STAGE_DEFEATED) {
        if (!hasSeal(player)) {
          reject(player, "You need your Seal of Passage before the Oneiromancer can complete the ceremony.");
          return;
        }
        if (!quest.isComplete(player)) quest.complete(player);
        return;
      }
      return;
    }
    if (npcId === RIMAE_ID && text.includes("[number] gp")) {
      event.text = text.replace("[number]", String(player.getInventory().getAmount(SUQAH_HIDE) * 100));
      return;
    }
    // The hints count as heard once they are told, not when the talk opens: Meteora's as the line about the theft is shown, Rimae's
    // as the player's reply that ends her explanation is continued (rev 243, w337, ticks 5046-5047).
    if (npcId === METEORA_ID && text.startsWith("Ah, is bad, yeah?")) {
      event.before = () => hintHeard(player, METEORA_INTRO_ATTRIBUTE, VARBIT_MONK_AMULET);
      return;
    }
    if (npcId === RIMAE_ID && text === "Interesting." && event.step?.player) {
      event.after = () => hintHeard(player, RIMAE_INTRO_ATTRIBUTE, VARBIT_MONK_TANCLOTHES);
      return;
    }
    if (npcId === METEORA_ID && text.startsWith("Sure, yeah, gimmie it yo.")) {
      if (!stageBetween(player, STAGE_STAFF_GIVEN, STAGE_KINDLING)) return;
      if (!held(player, SPECIAL_TIARA) || held(player, LUNAR_AMULET)) return;
      player.getInventory().deleteNumber(SPECIAL_TIARA, 1);
      player.getInventory().adds(LUNAR_AMULET, 1);
      return;
    }
  }

  function giveSeal(player) {
    if (sealOwned(player)) return;
    if (!hasFreeSlots(player)) {
      reject(player, "You need a free inventory space for the Seal of Passage.");
      return;
    }
    player.getInventory().adds(SEAL_OF_PASSAGE, 1);
  }

  function giveLens(player) {
    if (held(player, EMERALD_LENS) || holdsEmeraldLantern(player)) return;
    if (!hasFreeSlots(player)) {
      reject(player, "You need a free inventory space for the emerald lens.");
      return;
    }
    player.getInventory().adds(EMERALD_LENS, 1);
  }

  function giveLanternFrame(player) {
    if (holdsFrame(player) || holdsEmeraldLantern(player)) return;
    if (!hasFreeSlots(player)) {
      reject(player, "You need a free inventory space for the lantern frame.");
      return;
    }
    player.getInventory().adds(LANTERN_FRAME, 1);
  }

  function giveLunarVial(player) {
    if (hasLunarVial(player) || held(player, WAKING_SLEEP_VIAL)) return;
    if (!hasFreeSlots(player)) {
      reject(player, "You need a free inventory space for the special vial.");
      return;
    }
    player.getInventory().adds(LUNAR_VIAL_EMPTY, 1);
  }

  function finishClothesHandIn(player) {
    if (stageOf(player) !== STAGE_STAFF_GIVEN) return;
    if (givenCount(player) !== 8) {
      reject(player, "You still need to hand over all eight pieces of lunar clothing.");
      return;
    }
    if (!hasFreeSlots(player, 11)) {
      reject(player, "You need more inventory space to carry everything back.");
      return;
    }
    const given = oneiroGiven(player);
    for (const entry of GIVEN_ITEMS.values()) given[entry.key] = true;
    setOneiroGiven(player, given);
    for (const entry of GIVEN_ITEMS.values()) player.getInventory().adds(entry.item, 1);
    player.getInventory().adds(LUNAR_STAFF, 1);
    player.getInventory().adds(WAKING_SLEEP_VIAL, 1);
    if (!held(player, KINDLING) && !held(player, SOAKED_KINDLING)) {
      player.getInventory().adds(KINDLING, 1);
    }
    setStage(player, STAGE_KINDLING);
    syncVarbits(player);
  }

  function revealPendingSymbol(player) {
    if (!stageBetween(player, STAGE_SYMBOLS, STAGE_LUNAR_ISLE)) return;
    const key = player.getAttribute(PENDING_SYMBOL_ATTRIBUTE);
    player.setAttribute(PENDING_SYMBOL_ATTRIBUTE, null);
    if (typeof key !== "string") return;
    const list = symbolList(player);
    const symbol = SYMBOL_LOCS.get(Number(key));
    if (!symbol || list.includes(key)) return;
    list.push(key);
    setSymbolList(player, list);
    const count = Math.min(5, list.length);
    player.getPacketSender().sendVarbit(symbol.varbit, 2).sendSound(RUB_SOUND, 1, 0);
    player.performAnimation(new Animation(RUB_ANIMATION));
    setStage(player, STAGE_SYMBOLS + 2 * count);
  }

  function handleHook(event) {
    if (!pageGuard(event)) return;
    const { player, hook, npcId } = event;
    if (hook !== START_HOOK || !LOKAR_IDS.has(npcId)) return;
    if (stageOf(player) !== 0) return;
    if (!meetsRequirements(player)) {
      player.sendMessage(
        "You must have completed The Fremennik Trials, Lost City, Rune Mysteries and Shilo Village, and meet the quest's skill requirements, to help Lokar."
      );
      return;
    }
    setStage(player, STAGE_STARTED);
  }

  // ==========================================================================
  // Condition side effects (only the chosen branch emits these)
  // ==========================================================================

  function handleCondition(event) {
    if (!pageGuard(event)) return;
    const { player, stepId } = event;
    if (SYMBOL_CONDITIONS.has(stepId)) {
      revealPendingSymbol(player);
      return;
    }
    if (GIVEN_ITEMS.has(stepId)) {
      if (stageOf(player) !== STAGE_STAFF_GIVEN) return;
      const entry = GIVEN_ITEMS.get(stepId);
      const given = oneiroGiven(player);
      if (given[entry.key] || !held(player, entry.item)) return;
      player.getInventory().deleteNumber(entry.item, 1);
      given[entry.key] = true;
      setOneiroGiven(player, given);
      player.getPacketSender().sendVarbit(entry.varbit, 1);
      return;
    }
    // Wiki: soaked kindling used without the full Lunar equipment "will not work and will be lost".
    if (stepId === "3o6J8_") {
      if (held(player, SOAKED_KINDLING)) player.getInventory().deleteNumber(SOAKED_KINDLING, 1);
      return;
    }
    if (stepId === "DP04RI") {
      if (!stageBetween(player, STAGE_KINDLING, STAGE_COMPLETE)) return;
      if (owned(player, LUNAR_STAFF)) return;
      if (!hasFreeSlots(player)) return reject(player, "You need a free inventory space for the lunar staff.");
      player.getInventory().adds(LUNAR_STAFF, 1);
      return;
    }
    if (stepId === "Jivpuw") {
      if (!stageBetween(player, STAGE_KINDLING, STAGE_COMPLETE)) return;
      if (held(player, KINDLING) || held(player, SOAKED_KINDLING)) return;
      if (!hasFreeSlots(player)) return reject(player, "You need a free inventory space for the kindling.");
      player.getInventory().adds(KINDLING, 1);
      return;
    }
    if (stepId === "2V5QKg") {
      if (!stageBetween(player, STAGE_KINDLING, STAGE_COMPLETE)) return;
      if (held(player, WAKING_SLEEP_VIAL)) return;
      if (!hasFreeSlots(player)) return reject(player, "You need a free inventory space for the waking sleep vial.");
      player.getInventory().adds(WAKING_SLEEP_VIAL, 1);
      return;
    }
  }

  // ==========================================================================
  // Items
  // ==========================================================================

  function handleItemOnItem(event) {
    const { player, usedItemId, usedWithItemId } = event;
    const pair = new Set([usedItemId, usedWithItemId]);
    const inPotionTask = stageOf(player) >= STAGE_POTION_TASK;
    const inClothesTask = stageBetween(player, STAGE_STAFF_GIVEN, STAGE_KINDLING);
    const inCeremony = stageBetween(player, STAGE_KINDLING, STAGE_COMPLETE);

    // Capture (rev 243): each herb into the vial is a game line, anim 363, synth 2608 and 84 Herblore XP; the
    // tooth is ground with a spam line and its dust goes in silently. Either herb may go in first.
    const herb = HERB_STEPS.find((step) => pair.has(step.herb) && pair.has(step.vial));
    if (inPotionTask && herb) {
      event.handled = true;
      if (!held(player, herb.herb) || !held(player, herb.vial)) return;
      player.getInventory().deleteNumber(herb.herb, 1);
      player.getInventory().deleteNumber(herb.vial, 1);
      player.getInventory().adds(herb.result, 1);
      player.sendMessage("You mix the herb into the vial.");
      player.performAnimation(new Animation(MIX_ANIMATION));
      player.getPacketSender().sendSound(MIX_SOUND, 1, 0);
      player.getSkillManager().addExperiences(Skill.HERBLORE, HERB_XP);
      return;
    }
    if (inPotionTask && pair.has(PESTLE_AND_MORTAR) && pair.has(SUQAH_TOOTH)) {
      event.handled = true;
      if (!held(player, SUQAH_TOOTH)) return;
      player.getInventory().deleteNumber(SUQAH_TOOTH, 1);
      player.getInventory().adds(GROUND_TOOTH, 1);
      player.getPacketSender().sendTypedMessage(ChatType.SPAM, "You grind the suqah tooth into dust.");
      return;
    }
    if (inPotionTask && pair.has(GROUND_TOOTH) && pair.has(GUAM_MARR_VIAL)) {
      event.handled = true;
      if (!held(player, GROUND_TOOTH) || !held(player, GUAM_MARR_VIAL)) return;
      player.getInventory().deleteNumber(GROUND_TOOTH, 1);
      player.getInventory().deleteNumber(GUAM_MARR_VIAL, 1);
      player.getInventory().adds(WAKING_SLEEP_VIAL, 1);
      return;
    }
    if (inCeremony && pair.has(WAKING_SLEEP_VIAL) && pair.has(KINDLING)) {
      event.handled = true;
      if (!held(player, WAKING_SLEEP_VIAL) || !held(player, KINDLING)) return;
      player.getInventory().deleteNumber(WAKING_SLEEP_VIAL, 1);
      player.getInventory().deleteNumber(KINDLING, 1);
      player.getInventory().adds(SOAKED_KINDLING, 1);
      // Capture: the emptied vial comes back.
      player.getInventory().adds(LUNAR_VIAL_EMPTY, 1);
      player.sendMessage("You soak the kindling with the potion.");
      return;
    }
    if (inClothesTask && pair.has(NEEDLE) && pair.has(SUQAH_LEATHER)) {
      event.handled = true;
      openLeatherMenu(player);
      return;
    }
  }

  /**
   * Capture (needle on suqah leather): "Which item would you like to make?" with the four pieces and Cancel;
   * the piece, its game line and its Crafting XP a tick after the pick, anim 1249, one leather each, and the
   * thread used as for any leather (Leather.Crafting's reel count).
   */
  function openLeatherMenu(player) {
    if (!stageBetween(player, STAGE_STAFF_GIVEN, STAGE_KINDLING)) {
      player.sendMessage("You are not ready to make lunar clothing yet.");
      return;
    }
    if (!held(player, NEEDLE) || !held(player, THREAD)) {
      player.sendMessage("You need a needle and thread to craft lunar clothing.");
      return;
    }
    const make = (piece) => () => {
      if (!held(player, SUQAH_LEATHER) || !held(player, NEEDLE) || !held(player, THREAD)) return;
      player.performAnimation(new Animation(SEW_ANIMATION));
      Scenes.later(player, 1, () => {
        if (!held(player, SUQAH_LEATHER) || !held(player, THREAD)) return;
        player.getInventory().deleteNumber(SUQAH_LEATHER, 1);
        player.getInventory().adds(piece.item, 1);
        player.sendMessage(piece.message);
        player.getSkillManager().addExperiences(Skill.CRAFTING, piece.xp);
        api.emitCustomEvent("crafting:use-thread", { player, needleId: NEEDLE });
      });
    };
    const [torso, trousers, gloves, boots] = LEATHER_PIECES;
    api.sendMultiChatboxPrompt(player, "Which item would you like to make?",
      "Lunar Torso", make(torso), "Lunar Trousers", make(trousers), "Lunar Gloves", make(gloves), "Lunar Boots", make(boots),
      "Cancel", () => {});
  }

  /**
   * The Waking Dream ceremony is the Moon Clan initiation: the brazier must be lit
   * and the player must wear all nine lunar items before the soaked kindling opens
   * the Dream World. Both the object click and the item-on-object path go through
   * these guards, so a wrong stage or a missing item never changes state.
   */
  function lightCeremonialBrazier(player, objectId) {
    if (stageOf(player) < STAGE_KINDLING) {
      return reject(player, "You are not ready to take part in the Moon Clan ceremony yet.");
    }
    if (isBrazierLit(player) || objectId === CEREMONIAL_BRAZIER_LIT) {
      return reject(player, "The brazier is already lit.");
    }
    if (!held(player, TINDERBOX)) return reject(player, "You need a tinderbox to light the brazier.");
    // Capture: no animation or message and the tinderbox stays; a tick later the brazier lights with sounds 2597 and 2596.
    Scenes.later(player, 1, () => {
      player.setAttribute(BRAZIER_ATTRIBUTE, true);
      player.getPacketSender().sendVarbit(VARBIT_BRAZIER_LIT, 1).sendSound(BRAZIER_FLINT_SOUND, 1, 0).sendSound(BRAZIER_LIT_SOUND, 1, 15);
    });
    return true;
  }

  /** The lectern's return, or a logout in the dream, leaves the brazier out (capture: lunar_brazier_lit 1 -> 0). */
  function extinguishBrazier(player) {
    player.setAttribute(BRAZIER_ATTRIBUTE, false);
    player.getPacketSender().sendVarbit(VARBIT_BRAZIER_LIT, 0);
  }

  function completeBrazierCeremony(player) {
    if (!stageBetween(player, STAGE_KINDLING, STAGE_COMPLETE)) return false;
    if (!isBrazierLit(player)) return reject(player, "You need to light the brazier first.");
    if (!wearingCeremonial(player)) {
      return reject(player, "You need to wear all of the lunar ceremonial equipment and hold the lunar staff.");
    }
    if (!held(player, SOAKED_KINDLING)) return reject(player, "You need the soaked kindling.");
    player.getInventory().deleteNumber(SOAKED_KINDLING, 1);
    Dream.enter(player);
    return true;
  }

  function handleCeremonialBrazier(event) {
    const objectId = event.objectId ?? event.object?.getId?.();
    if (!isCeremonialBrazier(objectId)) return false;
    const option = String(event.option ?? "").toLowerCase();
    if (option === "light") {
      event.handled = true;
      lightCeremonialBrazier(event.player, objectId);
      return true;
    }
    if (option === "add-kindling" || option === "use-kindling" || option === "use") {
      event.handled = true;
      startTranscript(
        api,
        event.player,
        NpcIdentifiers.ETHEREAL_BEING,
        PAGE,
        "visiting-the-dream-world-using-soaked-kindling-on-the-brazier"
      );
      return true;
    }
    return false;
  }

  /**
   * The Astral Altar is the Lunar spellbook's attunement point. Before the quest it
   * refuses both runecrafting and prayer; afterwards Pray toggles Lunar/Standard
   * (Wiki: Astral Altar). Craft-rune stays with Runecrafting.plugin.js.
   */
  function handleAstralAltar(event) {
    const objectId = event.objectId ?? event.object?.getId?.();
    if (objectId !== ASTRAL_ALTAR) return false;
    const player = event.player;
    const option = String(event.option ?? "").toLowerCase();
    if (!quest.isComplete(player)) {
      if (option !== "craft-rune" && option !== "pray" && option !== "pray-at") return false;
      event.handled = true;
      startTranscript(
        api,
        player,
        NpcIdentifiers.ONEIROMANCER,
        PAGE,
        option === "craft-rune"
          ? "lunar-isle-trying-to-craft-a-rune-at-the-astral-altar"
          : "lunar-isle-trying-to-pray-at-the-astral-altar"
      );
      return true;
    }
    if (option !== "pray" && option !== "pray-at") return false;
    event.handled = true;
    const wasLunar = player.getSpellbook?.() === MagicSpellbook.LUNAR;
    const target = wasLunar ? MagicSpellbook.NORMAL : MagicSpellbook.LUNAR;
    player.performAnimation?.(PRAY_AT_ALTAR_ANIMATION);
    Sounds.sendSound(player, Sound.PRAYER_RECHARGE);
    MagicSpellbook.changeSpellbook(player, target);
    if (player.getSpellbook?.() !== target) return true;
    player.sendMessage(wasLunar ? LUNAR_SPELLS_DEACTIVATED : LUNAR_SPELLS_ACTIVATED);
    return true;
  }

  /** Shared by the spade-on-flowers click and the spade's Dig option at the ring spot. */
  function digUpRing(player) {
    if (!stageBetween(player, STAGE_STAFF_GIVEN, STAGE_KINDLING)) {
      return reject(player, "You have no reason to dig up the Moon Clan's flowers.");
    }
    if (held(player, LUNAR_RING) || oneiroGiven(player).ring) {
      return reject(player, "You already have the lunar ring.");
    }
    const hasSpace = hasFreeSlots(player);
    // The variant holds both outcomes as conditions; play the one matching the inventory. With no space the
    // Wiki's "something in the dirt, but you have no space to hold it" box shows and no ring is given.
    const outcome = (steps) => steps.find((step) => step.type === "condition" && /has no inventory space/i.test(step.text) === !hasSpace)?.steps;
    // Capture (dig at 2078,3863): the spade's anim 830 and synth 1470 with the box.
    player.getMovementQueue().reset();
    player.performAnimation(new Animation(DIG_ANIMATION));
    player.getPacketSender().sendSound(DIG_SOUND, 1, 0);
    startTranscript(api, player, SELENE_ID, PAGE, "obtaining-the-lunar-clothing-digging-up-the-lunar-ring", outcome);
  }

  /** Wiki (Lunar Diplomacy): dig with a spade on the blue flowers at the south-west of the island. */
  function digForRing(event) {
    const { player } = event;
    if (event.itemId !== SPADE) return false;
    if (String(event.option ?? "").toLowerCase() !== "dig") return false;
    if (!nearTile(event.location ?? player.getLocation(), RING_TILE, 1)) return false;
    event.handled = true;
    return digUpRing(player);
  }

  function handleItemOnObject(event) {
    const { player, itemId } = event;
    const objectId = resolvedObjectId(event);

    if (itemId === SPADE && objectId === RING_FLOWERS && nearTile(event.location, RING_TILE, 2)) {
      event.handled = true;
      return digUpRing(player);
    }

    if (itemId === LUNAR_VIAL_EMPTY && (objectId === WATER_SOURCE || SINK_IDS.has(objectId))) {
      event.handled = true;
      if (stageOf(player) < STAGE_POTION_TASK) {
        return reject(player, "You have no reason to fill that vial yet.");
      }
      if (!held(player, LUNAR_VIAL_EMPTY)) return false;
      player.getInventory().deleteNumber(LUNAR_VIAL_EMPTY, 1);
      player.getInventory().adds(LUNAR_VIAL_WATER, 1);
      // Capture (sink 16705): a spam line, anim 9401 and synth 2609 in the click tick. The water source's
      // fill was not captured and is played the same way (Ours).
      player.getPacketSender().sendTypedMessage(ChatType.SPAM, "You fill the vial from the sink.").sendSound(FILL_SOUND, 1, 0);
      player.performAnimation(new Animation(FILL_ANIMATION));
      return;
    }

    if (itemId === LUNAR_ORE && ObjectDefinition.forId(objectId)?.getName?.() === "Furnace") {
      // Before the staff the player has no reason to smelt it; from then on Smithing's
      // furnace recipe owns the bar (Wiki: level 1, 6.2 XP, one lunar ore).
      if (stageOf(player) < STAGE_STAFF_GIVEN) {
        event.handled = true;
        return reject(player, "You are not ready to work lunar ore yet.");
      }
      return;
    }

    // Only while this quest still needs the bars: after Lunar Diplomacy the same
    // lunar bar on an anvil is The Fremennik Exiles' V sigil hand-in.
    if (
      itemId === LUNAR_BAR &&
      stageBetween(player, STAGE_STAFF_GIVEN, STAGE_KINDLING) &&
      ObjectDefinition.forId(objectId)?.getName?.() === "Anvil"
    ) {
      event.handled = true;
      return smithLunarHelm(player);
    }

    if (itemId === DRAMEN_STAFF || [LUNAR_STAFF_PT1, LUNAR_STAFF_PT2, LUNAR_STAFF_PT3].includes(itemId)) {
      if (!stageBetween(player, STAGE_POTION_GIVEN, STAGE_KINDLING)) return false;
      const next = altarStaffResult(objectId, itemId);
      if (!next) return false;
      event.handled = true;
      // Capture: anim 4406 and synth 98 on the use, the staff and its game line two ticks later; no XP.
      player.getMovementQueue().reset();
      player.performAnimation(new Animation(STAFF_ANIMATION));
      player.getPacketSender().sendSound(STAFF_SOUND, 1, 0);
      Scenes.later(player, STAFF_TICKS, () => {
        if (!held(player, itemId)) return;
        player.getInventory().deleteNumber(itemId, 1);
        player.getInventory().adds(next, 1);
        player.sendMessage(next === LUNAR_STAFF
          ? "Your staff changed its properties.<br>You now have the Lunar staff!"
          : "Your staff changed its properties.");
      });
      return;
    }

    if (isCeremonialBrazier(objectId)) {
      if (itemId === TINDERBOX) {
        event.handled = true;
        lightCeremonialBrazier(player, objectId);
        return;
      }
      if (itemId === SOAKED_KINDLING) {
        event.handled = true;
        if (!stageBetween(player, STAGE_KINDLING, STAGE_COMPLETE)) {
          return reject(player, "You are not ready to take part in the Moon Clan ceremony yet.");
        }
        startTranscript(api, player, NpcIdentifiers.ETHEREAL_BEING, PAGE, "visiting-the-dream-world-using-soaked-kindling-on-the-brazier");
        return;
      }
    }

    if (itemId === EMERALD_LANTERN_LIT && SYMBOL_LOCS.has(event.objectId)) {
      if (stageOf(player) < STAGE_SYMBOLS || stageOf(player) >= STAGE_LUNAR_ISLE) return;
      // A rubbed-out symbol is plain scenery again; the Wiki has no line for it ("unavailable").
      if (symbolList(player).includes(String(event.objectId))) return;
      event.handled = true;
      inspectSymbol(player, event.objectId, event.object?.getLocation?.());
    }
  }

  /** The lit lantern on a symbol loc: the capture's inspect, a brief glimpse of the symbol, then the menu. */
  function inspectSymbol(player, objectId, location) {
    const symbol = SYMBOL_LOCS.get(objectId);
    const sender = player.getPacketSender();
    player.getMovementQueue().reset().setBlockMovement(true);
    if (symbol.face) Scenes.face(player, symbol.face);
    else if (location) Scenes.face(player, location);
    Scenes.later(player, 1, () => player.performAnimation(new Animation(symbol.animation)));
    Scenes.later(player, SYMBOL_SHOW_TICKS, () => sender.sendVarbit(symbol.varbit, 1));
    Scenes.later(player, SYMBOL_FOUND_TICKS, () => {
      sender.sendVarbit(symbol.varbit, 0);
      player.getMovementQueue().setBlockMovement(false);
      player.setAttribute(PENDING_SYMBOL_ATTRIBUTE, String(objectId));
      // The variant opens with the Wiki's stage direction for the glimpse already played.
      startTranscript(api, player, NpcIdentifiers.CABIN_BOY, PAGE,
        "pirates-cove-using-the-emerald-lantern-on-the-ship-s-scenery-if-the-scenery-has-a-symbol",
        (steps) => steps.filter((step) => step.id !== "7CiwxU"));
    });
  }

  /**
   * Saves from before the five symbol locs were used hold keys such as "16938@2227,3785": each still
   * counts, so it is given one of the symbols the player has not rubbed yet.
   */
  function normaliseSymbols(player) {
    const list = symbolList(player);
    if (list.every((key) => SYMBOL_LOCS.has(Number(key)))) return;
    const kept = list.filter((key) => SYMBOL_LOCS.has(Number(key)));
    const free = [...SYMBOL_LOCS.keys()].map(String).filter((key) => !kept.includes(key));
    const legacy = list.length - kept.length;
    setSymbolList(player, [...kept, ...free.slice(0, legacy)]);
  }

  /**
   * Capture (Smith on anvil 2097 with a lunar bar): "Would you like to make a Lunar helm?" Yes./No.; on Yes
   * anim 898 and synth 2721, then the helm, its line and 25 Smithing XP two ticks later.
   */
  function smithLunarHelm(player) {
    if (!held(player, LUNAR_BAR)) return false;
    if (!holdsHammer(api.core, player)) return reject(player, "You need a hammer to work the lunar bar.");
    api.sendMultiChatboxPrompt(player, "Would you like to make a Lunar helm?", "Yes.", () => {
      if (!held(player, LUNAR_BAR) || !holdsHammer(api.core, player)) return;
      player.performAnimation(new Animation(ANVIL_ANIMATION));
      player.getPacketSender().sendSound(ANVIL_SOUND, 1, 0);
      Scenes.later(player, ANVIL_TICKS, () => {
        if (!held(player, LUNAR_BAR)) return;
        player.getInventory().deleteNumber(LUNAR_BAR, 1);
        player.getInventory().adds(LUNAR_HELM, 1);
        player.sendMessage("You hammer the Lunar bar and make a Lunar Helm.");
        player.getSkillManager().addExperiences(Skill.SMITHING, LUNAR_HELM_XP);
      });
    }, "No.", () => {});
    return true;
  }

  /** Smith on an anvil while the quest still wants the helm (the capture's click, anvil 2097). */
  function handleAnvilSmith(request) {
    const { player } = request;
    if (request.handled || !stageBetween(player, STAGE_STAFF_GIVEN, STAGE_KINDLING) || !held(player, LUNAR_BAR)) return;
    request.handled = true;
    smithLunarHelm(player);
  }

  function altarStaffResult(objectId, itemId) {
    if (objectId === AIR_ALTAR && itemId === DRAMEN_STAFF) return LUNAR_STAFF_PT1;
    if (objectId === FIRE_ALTAR && itemId === LUNAR_STAFF_PT1) return LUNAR_STAFF_PT2;
    if (objectId === WATER_ALTAR && itemId === LUNAR_STAFF_PT2) return LUNAR_STAFF_PT3;
    if (objectId === EARTH_ALTAR && itemId === LUNAR_STAFF_PT3) return LUNAR_STAFF;
    return null;
  }

  // ==========================================================================
  // Objects and NPCs
  // ==========================================================================

  function mineStalagmite(event) {
    const { player } = event;
    if (!STALAGMITE_IDS.has(event.objectId)) return false;
    if (stageOf(player) < STAGE_STAFF_GIVEN) return false;
    event.handled = true;
    // As for any rock: wielded or carried, whatever the pickaxe's name ends in ("Infernal pickaxe (or)").
    const pickaxe = findBestPickaxe(player);
    if (!pickaxe) {
      player.sendMessage("You need a pickaxe to mine the stalagmite.");
      return true;
    }
    if (player.getSkillManager().getCurrentLevel(Skill.MINING) < LUNAR_ORE_MINING_LEVEL) {
      // The Mining skill's own refusal for a rock above the player's level: a message box (Mining.plugin.js).
      const { DialogueChainBuilder, StatementDialogue } = api.core;
      player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
        new StatementDialogue(0, `You need a Mining level of ${LUNAR_ORE_MINING_LEVEL} to mine this rock.`)));
      return true;
    }
    if (!hasFreeSlots(player)) {
      player.sendMessage("You need a free inventory space for the lunar ore.");
      return true;
    }
    // Capture (rsprox-3027: 15251 at 2321,10343, swings at [1978]/[2091], ore at [1981]/[2094], no
    // update_stat in between; Wiki "Lunar ore": Mining 60, 0 XP): one ore a click, never failing, no XP.
    // The swing line and the pick's swing on the handled tick, the ore and its line three ticks later.
    player.getMovementQueue().reset();
    player.sendMessage("You swing your pick at the rock.");
    if (pickaxe.animation) player.performAnimation(pickaxe.animation);
    Scenes.later(player, ORE_TICKS, () => {
      player.performAnimation(new Animation(-1));
      if (!hasFreeSlots(player)) return;
      player.getInventory().adds(LUNAR_ORE, 1);
      player.sendMessage("You manage to mine some Lunar ore.");
    });
    return true;
  }

  function handleNpcDeath(event) {
    const npcId = event.npcId ?? event.npc?.getId?.();
    // Suqah loot is rolled by NpcDrops.plugin.js. Their deaths never advance the
    // quest stage on their own; the tooth, hides and tiara are the objectives.
    if (SUQAH_IDS.has(npcId)) return;
  }

  /**
   * npc-drops.json gates A special tiara behind "after asking Meteora about her
   * headgear". Answering the row keeps the 1/2 Suqah pre-roll from dropping the
   * tiara before the player has heard the clue, or a duplicate after they have
   * already exchanged it.
   */
  function handleQuestItemDrop(event) {
    if (event.itemId !== SPECIAL_TIARA || event.requirement?.key !== TIARA_DROP_QUEST_KEY) return;
    const player = event.player;
    event.allowed =
      quest.isStarted(player) &&
      !quest.isComplete(player) &&
      stageBetween(player, STAGE_STAFF_GIVEN, STAGE_KINDLING) &&
      player.getAttribute(METEORA_INTRO_ATTRIBUTE) === true &&
      !held(player, SPECIAL_TIARA) &&
      !held(player, LUNAR_AMULET) &&
      !oneiroGiven(player).amulet;
  }

  // ==========================================================================
  // Dream World
  // ==========================================================================

  /**
   * Capture (rev 243, ticks 396-405): on the continue of Lokar's "I suppose that will have to do." the
   * screen fades out, the player is at Pirates' Cove three ticks later (stage 30), it fades back in at +6
   * and Lokar's "Here we are at the Pirates' Cove!" opens at +9: Ferries' own "pirates-cove" fade trip.
   */
  function sailToPiratesCove(player) {
    if (stageOf(player) !== STAGE_SEAL || !hasSeal(player)) return;
    if (!ferry(player, "pirates-cove", PIRATES_COVE_DOCKS, { from: tileOf(player) })) {
      endTalk(player);
      return;
    }
    Scenes.later(player, LOKAR_TELEPORT_TICKS, () => {
      if (stageOf(player) !== STAGE_SEAL) return;
      setStage(player, STAGE_SAILED);
      ensureJack(player);
    });
  }

  /**
   * Captain Bentley's sails (capture ticks 607-619, 2140-2152): a tick after the line before the
   * Wiki's "cutscene" step is continued, quest_lunar_galleon (431) opens over the deck with its ship
   * playing 4403 (round the island) or 4404 (on to Lunar Isle), song 147 and jingle 171; seven ticks on
   * the area's song comes back; eleven ticks after it opened the galleon closes and the conversation
   * carries on, on Lunar Isle for the second. The Lunar Isle trip sets stage 125 as the galleon opens,
   * the circle stage 40 as it closes.
   */
  function galleonScene(player, { animation, onOpen, onClose }) {
    const sender = player.getPacketSender();
    player.getMovementQueue().reset().setBlockMovement(true);
    Scenes.later(player, 1, () => {
      sender.sendInterfaceAnimation(CacheDefinitions.getComponentId(GALLEON_SHIP_COMPONENT), animation)
        .sendInterfaceScript(MAIN_MODAL_OPEN_SCRIPT, GALLEON_BACKGROUND)
        .sendInterface(CacheDefinitions.getInterfaceId(GALLEON_INTERFACE))
        .sendSong(SEA_SONG).sendJingle(SEA_JINGLE, 0);
      onOpen?.();
    });
    Scenes.later(player, 1 + GALLEON_SONG_BACK_TICKS, () => restoreAreaSong(player));
    Scenes.later(player, GALLEON_PAUSE_TICKS, () => {
      sender.sendInterfaceRemoval().sendInterfaceScript(MAIN_MODAL_OPEN_SCRIPT, NO_MODAL_BACKGROUND);
      player.getMovementQueue().setBlockMovement(false);
      onClose?.();
    });
  }

  function restoreAreaSong(player) {
    const at = player.getLocation();
    const track = Music.areaTrackAt(at.getX(), at.getY(), at.getZ());
    if (track !== undefined) player.getPacketSender().sendSong(track);
  }

  // ==========================================================================
  // Town-entry cutscene
  // ==========================================================================

  /**
   * Capture (rev 243, ticks 2184-2248): at stage 125, walking into the town at 2111,3915 plays the camera
   * tour of the Moonclan town once. T: song 147 and jingle 119, the screen fades to black, the side tabs
   * close and the minimap goes; the camera's eight moves follow (rates 100, then 5) and the screen fades
   * back in at +6 and +61. At +64 the stage is 130, the player stands at 2109,3915 and says "Here goes
   * nothing!" over their head (the recording's line; the transcript has none). A logout before then keeps
   * stage 125, so the tour plays again.
   */
  const TOWN_TRIGGER = new Boundary(2109, 2113, 3913, 3917, 0);
  /** Where the recorded player stood from the first shot to the last. */
  const TOWN_ENTRY_TILE = new Location(2111, 3915, 0);
  const TOWN_JINGLE = 119;
  const TOWN_FAST = { rate: 100, rate2: 100 };
  const TOWN_SLOW = { rate: 5, rate2: 5 };
  const TOWN_SHOTS = [
    [3, [2116, 3915, 600], [2110, 3915, 150], TOWN_FAST],
    [9, [2111, 3915, 1225], [2103, 3923, 425], TOWN_SLOW],
    [13, [2111, 3931, 1225], [2103, 3923, 425], TOWN_SLOW],
    [39, [2111, 3931, 1225], [2107, 3899, 425], TOWN_SLOW],
    [42, [2097, 3892, 1225], [2110, 3915, 150], TOWN_SLOW],
    [45, [2116, 3915, 1225], [2110, 3915, 150], TOWN_SLOW],
  ];
  const townTours = new WeakSet();

  function playTownEntry(player) {
    if (stageOf(player) !== STAGE_LUNAR_ISLE || townTours.has(player)) return;
    townTours.add(player);
    const sender = player.getPacketSender();
    sender.sendSong(SEA_SONG).sendJingle(TOWN_JINGLE, 0);
    Scenes.fade(player, true);
    Scenes.controls(player, true, true);
    Scenes.hideTabs(player);
    for (const [ticks, move, look, rates] of TOWN_SHOTS) Scenes.later(player, ticks, () => Scenes.camera(player, move, look, rates));
    // The trigger stops the player on its edge; behind the first fade they go to the tile live's player stood on.
    Scenes.later(player, 3, () => {
      player.moveTo(TOWN_ENTRY_TILE);
      Scenes.face(player, [2106, 3915]);
    });
    Scenes.later(player, 6, () => Scenes.fade(player, false));
    Scenes.later(player, 55, () => Scenes.fade(player, true));
    Scenes.later(player, 58, () => sender.sendCameraReset());
    Scenes.later(player, 61, () => Scenes.fade(player, false));
    Scenes.later(player, 64, () => {
      townTours.delete(player);
      if (stageOf(player) === STAGE_LUNAR_ISLE) setStage(player, STAGE_TOWN);
      Scenes.restoreTabs(player);
      Scenes.controls(player, false);
      sender.sendCameraReset();
      restoreAreaSong(player);
      player.forceChat("Here goes nothing!");
    });
  }

  class TownEntryArea extends api.core.Area {
    postEnter(mobile) { if (mobile.isPlayer()) playTownEntry(mobile.getAsPlayer()); }
    process(mobile) { if (mobile.isPlayer()) playTownEntry(mobile.getAsPlayer()); }
  }

  /** The line whose continue starts a sail; null when it is not one, or the sail cannot go now. */
  function sailForLine(player, npcId, text) {
    const stage = stageOf(player);
    if (LOKAR_IDS.has(npcId) && text === "I suppose that will have to do." && stage === STAGE_SEAL && hasSeal(player)) {
      return { pauseTicks: LOKAR_PAUSE_TICKS, start: () => sailToPiratesCove(player) };
    }
    if (!BENTLEY_IDS.has(npcId)) return null;
    const circle = CIRCLE_SAIL_LINES.has(text) && stage >= STAGE_SAILED && stage < STAGE_SYMBOLS_DONE;
    if (circle) {
      return {
        pauseTicks: GALLEON_PAUSE_TICKS,
        start: () => galleonScene(player, {
          animation: CIRCLE_SAIL_ANIMATION,
          onClose: () => { if (stageOf(player) === STAGE_SAILED) setStage(player, STAGE_CIRCLED); },
        }),
      };
    }
    if (text === "Very well. It's off we go!" && stage === STAGE_SYMBOLS_DONE) {
      if (!hasSeal(player)) {
        reject(player, "You need your Seal of Passage before you can land on Lunar Isle.");
        return null;
      }
      return {
        pauseTicks: GALLEON_PAUSE_TICKS,
        start: () => galleonScene(player, {
          animation: LUNAR_SAIL_ANIMATION,
          onOpen: () => setStage(player, STAGE_LUNAR_ISLE),
          onClose: () => { player.moveTo(LUNAR_ISLE_LANDING); ensureJack(player); },
        }),
      };
    }
    return null;
  }

  /**
   * npc-spawns.json has no Lady Zay navigator (3861) at all; the quest spawns an
   * owner-only copy aboard whichever ship the player is on.
   */
  function ownedJack(player) {
    const world = api.getWorld();
    if (!world?.getNpcs) return null;
    for (const npc of (world.getNpcsOwnedBy?.(player) ?? world.getNpcs())) {
      if (npc?.getId?.() === JACK_SHIP && npc.getOwner?.() === player) return npc;
    }
    return null;
  }

  function ensureJack(player) {
    if (quest.isComplete(player) || stageOf(player) < STAGE_SAILED) {
      removeOwnedJack(player);
      return;
    }
    const want = stageOf(player) >= STAGE_LUNAR_ISLE ? JACK_LUNAR_TILE : JACK_COVE_TILE;
    const existing = ownedJack(player);
    if (existing) {
      const location = existing.getLocation?.();
      if (coordX(location) === want.x && coordY(location) === want.y) return;
      api.removeNpc(existing);
    }
    api.spawnNpc({
      id: JACK_SHIP,
      x: want.x,
      y: want.y,
      z: 0,
      wanderRadius: 0,
      owner: player,
      ownerOnly: true,
    });
  }

  function removeOwnedJack(player) {
    const npc = ownedJack(player);
    if (npc) api.removeNpc(npc);
  }

  /**
   * Pins the world Bentley and Davey-boy to a deck tile (see PINNED_CREW): they
   * otherwise wander with radius 5 onto bow tiles the deck has no walk route to.
   * Idempotent, called on login so it happens before anyone can walk up to them.
   */
  function pinShipCrew() {
    const world = api.getWorld();
    if (!world?.getNpcs) return;
    for (const npc of world.getNpcs()) {
      const pin = PINNED_CREW.get(npc?.getId?.());
      if (!pin) continue;
      const location = npc.getLocation?.();
      if (!location || !inShipBox(location)) continue;
      const tile = coordX(location) >= SHIP_BOXES[1].x0 ? pin.cove : pin.lunar;
      npc.getMovementCoordinator?.().setRadius?.(0);
      if (coordX(location) === tile.x && coordY(location) === tile.y && coordZ(location) === 2) continue;
      npc.moveTo(new Location(tile.x, tile.y, 2));
    }
  }

  // ==========================================================================
  // Login / reset
  // ==========================================================================

  /**
   * Saves made before the live stage values were used keep their old numbers
   * (130 potion task ... 175 awake). Map them once; later logins leave the
   * live values alone.
   */
  function migrateStageScheme(player) {
    if ((player.getAttribute(STAGE_SCHEME_ATTRIBUTE) | 0) === 1) return;
    const stage = stageOf(player);
    let next = OLD_STAGE_MAP.get(stage);
    if (stage === 130 && (player.getAttribute(BABA_INTRO_ATTRIBUTE) === true || hasLunarVial(player))) next = STAGE_VIAL_GIVEN;
    if (stage === 160 && player.getAttribute(BEING_INTRO_ATTRIBUTE) === true) next = STAGE_BEING;
    if (next !== undefined) quest.setStage(player, next);
    player.setAttribute(STAGE_SCHEME_ATTRIBUTE, 1);
  }

  function handleLogin({ player }) {
    migrateStageScheme(player);
    normaliseSymbols(player);
    syncVarbits(player);
    Dream.handleLogin(player);
    // A save from inside the old real-map Dream World wakes on Lunar Isle.
    if (inDreamCoords(player) && !inDream(player) && stageBetween(player, STAGE_DREAM, STAGE_COMPLETE)) player.moveTo(DREAM_EXIT);
    ensureJack(player);
    pinShipCrew();
  }

  function handleBootstrap({ player }) {
    normaliseSymbols(player);
    syncVarbits(player);
  }

  function handleStageChanged(event) {
    if (event?.key !== "lunar_diplomacy" || !event.player) return;
    if ((event.stage | 0) === 0) {
      resetQuestState(event.player);
      return;
    }
    normaliseSymbols(event.player);
    // Capture: completing the quest clears the Dream World's varps.
    if ((event.stage | 0) >= STAGE_COMPLETE) Dream.clearVars(event.player);
    syncVarbits(event.player);
    ensureJack(event.player);
  }

  function resetQuestState(player) {
    for (const attribute of [
      SYMBOLS_ATTRIBUTE,
      PENDING_SYMBOL_ATTRIBUTE,
      ONEIRO_GIVEN_ATTRIBUTE,
      BABA_INTRO_ATTRIBUTE,
      SELENE_INTRO_ATTRIBUTE,
      METEORA_INTRO_ATTRIBUTE,
      RIMAE_INTRO_ATTRIBUTE,
      PAULINE_INTRO_ATTRIBUTE,
      BRAZIER_ATTRIBUTE,
      BEING_INTRO_ATTRIBUTE,
      CHALLENGES_ATTRIBUTE,
    ]) {
      player.setAttribute(attribute, null);
    }
    Dream.reset(player);
    removeOwnedJack(player);
    if (inDreamCoords(player)) player.moveTo(DREAM_EXIT);
    syncVarbits(player);
  }

  // ==========================================================================
  // Registration
  // ==========================================================================

  for (const attribute of [
    SYMBOLS_ATTRIBUTE,
    PENDING_SYMBOL_ATTRIBUTE,
    ONEIRO_GIVEN_ATTRIBUTE,
    BABA_INTRO_ATTRIBUTE,
    SELENE_INTRO_ATTRIBUTE,
    METEORA_INTRO_ATTRIBUTE,
    RIMAE_INTRO_ATTRIBUTE,
    PAULINE_INTRO_ATTRIBUTE,
    BRAZIER_ATTRIBUTE,
    BEING_INTRO_ATTRIBUTE,
    CHALLENGES_ATTRIBUTE,
  ]) {
    api.persistAttribute(attribute);
  }
  api.persistAttribute(STAGE_SCHEME_ATTRIBUTE, 0);

  quest = registerQuest(api, {
    combatNpcIds: () => [NpcIdentifiers.ME],
    key: "lunar_diplomacy",
    name: "Lunar Diplomacy",
    varpId: 823,
    varbitId: VARBIT_STAGE,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    completionJingleId: 152,
    completionJingleLengthMs: 6325,
    scrollItemZoom: 400,
    scrollItemPosition: [77, 128],
    questPoints: 2,
    xpRewards: [
      { skillId: Skill.MAGIC.getIndex(), amount: 5000, label: "Magic" },
      { skillId: Skill.RUNECRAFTING.getIndex(), amount: 5000, label: "Runecraft" },
    ],
    scrollItemId: LUNAR_STAFF,
    otherRewards: ["Ability to use Lunar Spells", "50 Astral Runes"],
    buildJournal,
    onReward: grantReward,
  });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onNpcDialogueCondition(Sales.answerCondition);
  api.onCustomEvent("npc-dialogue:condition", Sales.handleCondition);
  api.onCustomEvent("npc-dialogue:line", Sales.handleLine);
  api.onCustomEvent("npc-dialogue:menu", Sales.handleMenu);
  api.onCustomEvent("npc-dialogue:action", Sales.handleAction);
  api.onNpcInteraction(talkToBrundt);
  api.onCustomEvent("seal-of-passage:owned", (event) => { if (event?.player) event.owned = sealOwned(event.player); });
  api.onCustomEvent("npc-dialogue:condition", handleCondition);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:hook", handleHook);
  api.onItemOnItem(handleItemOnItem, { noted: false });
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onCustomEvent("smithing:anvil-smith", handleAnvilSmith);
  api.onItemAction("Spade", { Dig: digForRing });
  api.onObjectInteraction("Stalagmite", { Mine: mineStalagmite });
  api.onObjectInteraction("Stalagmites", { Mine: mineStalagmite });
  api.onObjectInteraction(handleAstralAltar);
  api.onObjectInteraction("Altar", { "Craft-rune": handleAstralAltar, Pray: handleAstralAltar, "Pray-at": handleAstralAltar });
  api.onObjectInteraction(handleCeremonialBrazier);
  api.onObjectInteraction("Ceremonial Brazier", { Light: handleCeremonialBrazier });
  if (typeof api.onBeforeObjectInteraction === "function") api.onBeforeObjectInteraction(handleAstralAltar);
  api.onCustomEvent("npc-drops:quest-item", handleQuestItemDrop);
  api.onNpcDeath(handleNpcDeath);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(({ player }) => removeOwnedJack(player));
  api.registerArea(new TownEntryArea([TOWN_TRIGGER]));
  api.onCustomEvent("player:bootstrap-complete", handleBootstrap);
  api.onCustomEvent("quest:stage-changed", handleStageChanged);

  function grantReward(player) {
    const skills = player.getSkillManager();
    skills.addExperiences(Skill.MAGIC, 5000);
    skills.addExperiences(Skill.RUNECRAFTING, 5000);
    giveReward(player, ASTRAL_RUNE, 50);
  }
};
