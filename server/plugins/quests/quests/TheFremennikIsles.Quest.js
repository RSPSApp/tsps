/**
 * The Fremennik Isles (members).
 *
 * The words come from the "The Fremennik Isles" transcript page; this plugin
 * supplies the variant selector for the indexed quest NPCs, the Talk-to
 * interception for the scenes whose variants are not indexed to their speaker
 * (King Gjuki Sorvott IV, Mawnis Burowgar's spawn, Kjedelig/Trogen), the prose
 * condition answers (item/outfit/inventory checks and the tax quiz), the jester chest, the tax collection rounds, the
 * yakhide/shield crafting, the troll cave and Troll King fight, and the
 * completion reward. The scenes and the bridge repairs are in fremennikisles/:
 * Performance (the jester), Bridges, CaveEntry (the militia) and King.
 *
 * Stage varbit: 3311 "fris_quest" (varp 970, bits 0-9). Evidence: cache
 * gameval dump ("3311 fris_quest varp=970 bits=0-9"); cache dbTable 0 row 56
 * ("Fremennik Isles, The") column 19 stores the completion value 340, and cs2
 * script 4024 (the quest list's quest-id -> progress map) case 56 reads varbit
 * 3311. Of its siblings in varp 970 this plugin sends 3312 fris_task (the ores asked for, the
 * reports to Slug, the thousands of tax collected and the ice trolls still to kill: taskCount), the two bridges' 3313 and 3314 (Bridges.FremennikIsles.js) and
 * who has paid the tax being collected, 3320-3325; 3315-3317, 3319 and 3326 are
 * left alone;
 * stage writes use sendVarbit so they survive.
 *
 * Stages as saved (1..20, complete 340); stageWire() turns them into the values live sends:
 *   1  started (Mord accepted)
 *   2  tuna task (first talk with King Sorvott)
 *   3  ore task (Hrafn fed)
 *   4  ores delivered (jester chest open, mission explained)
 *   5  Slug briefed the jester mission (outfit worn, ready)
 *   6  first performance done (report to Slug)
 *   7  Slug quiz passed (gain the Burgher's trust; rope task)
 *   8  ropes delivered (split log task)
 *   9  split logs delivered (bridges repairable)
 *   10 both bridges repaired (Mawnis told the plan; sent to Jatizso)
 *   11 window tax bag received
 *   12 window taxes returned (beard tax active)
 *   13 beard taxes returned (sent back to Slug)
 *   14 second performance reported (King rant pending)
 *   15 royal decree received
 *   16 decree delivered (yakhide armour rites)
 *   17 full yakhide armour made (shield instructions)
 *   18 oaths sworn (Champion of Neitiznot)
 *   19 ten frenzied trolls killed
 *   20 Troll King's head taken
 *   340 complete (dbTable 0 row 56 column 19)
 *
 * Rewards per the OSRS Wiki: 1 Quest point, 5,000 Construction, 5,000 Crafting
 * and 10,000 Woodcutting XP, two lots of 10,000 combat XP (Attack, Strength,
 * Defence or Hitpoints) and the Helm of Neitiznot.
 *
 * Sources: OSRS Wiki "The Fremennik Isles", its Quick guide and Transcript
 * page; the cache for every id, varbit and placement.
 *
 * Gaps / approximations:
 *  - The two performances and their control panel are fremennikisles/
 *    Performance.FremennikIsles.js, which lists what is ours there.
 *  - King Sorvott, Mawnis, Kjedelig and Trogen are played through this plugin's
 *    own Talk-to interception because their quest variants are not indexed to
 *    their NPC ids; their post-quest own-page dialogues still play when this
 *    plugin returns no variant (indexed NPCs only).
 *  - The Window Tax asks for the amount first ("Enter amount:", rsprox.com
 *    41540016e140460593ad99f3313e1091 t5094): too low, too high and the right
 *    amount play the transcript's own branches and only the right one collects.
 *    The Beard Tax has no number entry in live (the same recording and the Wiki
 *    transcript state the 1,000gp and pay it), so none is asked there.
 *  - The tax bag is tracked in the persisted "quest.the_fremennik_isles.tax"
 *    attribute and mirrored onto the 5 cache tax bag items (see taxBag); its Check option prints the exact wiki line.
 *  - The transcript has no Window Tax talk for Hring Hring, who works in Raum's
 *    building and can pay for it: his words are recorded (hringsWords).
 *  - Thorkel's ore hand-in continues into the King's reward from "Please reward
 *    this [man/woman]": the same boxes take the ore and pay the coins.
 *  - The Ice Troll King (5822) has no spawn in npc-spawns.json: he, his lair's
 *    copy, his corpse and his head are fremennikisles/King.FremennikIsles.js.
 *  - Rope spinning enforces Crafting 30 with a system message. The chest,
 *    curing and shield-making steps use short system messages where the wiki
 *    transcript has no line. The shield Woodcutting 56 refusal is silent
 *    until wording is sourced: no recording, Wiki page or transcript has it
 *    (searched the rsprox archive and the local database for "Woodcutting level
 *    of 56", read recording 3027 whole, and searched the Wiki snapshot's
 *    dialogue, Neitiznot shield, Woodcutting stump and Transcript:Woodcutting),
 *    and the repo has no shared level-refusal helper to call.
 *  - The weapon/shield "hands free" check follows Cold War: WEAPON_SLOT and
 *    SHIELD_SLOT empty.
 *
 * ponytail: the tax amount prompt replays the transcript's condition branches
 * rather than a client count dialog of its own.
 */
const createKingEncounter = require("../fremennikisles/King.FremennikIsles");

module.exports = function registerTheFremennikIslesQuest(api) {
  const {
    Equipment,
    GameObject,
    Inventory,
    Item,
    ItemIdentifiers,
    Location,
    NpcIdentifiers,
    ObjectIdentifiers,
    ObjectManager,
    Skill,
  } = api.core;
  const { registerQuest, startTranscript, loadTranscripts, afterCompletionScroll } = require("../QuestRuntime");
  const createPerformance = require("../fremennikisles/Performance.FremennikIsles");
  const createCaveEntry = require("../fremennikisles/CaveEntry.FremennikIsles");
  const { WEST: BRIDGE_WEST, MIDDLE: BRIDGE_MIDDLE, createBridges } = require("../fremennikisles/Bridges.FremennikIsles");

  const PAGE = "The Fremennik Isles";

  // ==========================================================================
  // Ids
  // ==========================================================================

  const MAWNIS_BUROWGAR = NpcIdentifiers.MAWNIS_BUROWGAR; // 1878
  const MAWNIS_BUROWGAR_2 = NpcIdentifiers.MAWNIS_BUROWGAR_2; // 1879
  const MAWNIS_BUROWGAR_3 = NpcIdentifiers.MAWNIS_BUROWGAR_3; // 2980
  // Nameless spawn parent (transforms to 1878/1879 with the fris_king varbit, 3316).
  const MAWNIS_BUROWGAR_SPAWN = 2979;
  const MAWNIS_IDS = new Set([
    MAWNIS_BUROWGAR,
    MAWNIS_BUROWGAR_2,
    MAWNIS_BUROWGAR_3,
    MAWNIS_BUROWGAR_SPAWN,
  ]);
  const FRIDLEIF_IDS = new Set([
    NpcIdentifiers.FRIDLEIF_SHIELDSON, // 1880
    NpcIdentifiers.FRIDLEIF_SHIELDSON_2, // 2983
  ]);
  const THAKKRAD_IDS = new Set([
    NpcIdentifiers.THAKKRAD_SIGMUNDSON, // 1881
    NpcIdentifiers.THAKKRAD_SIGMUNDSON_2, // 2984
  ]);
  const MARIA_RELLEKKA = NpcIdentifiers.MARIA_GUNNARS_2; // 1883
  const MARIA_NEITIZNOT = NpcIdentifiers.MARIA_GUNNARS; // 1882
  const MORD_RELLEKKA = NpcIdentifiers.MORD_GUNNARS; // 1900
  const MORD_JATIZSO = NpcIdentifiers.MORD_GUNNARS_2; // 1940
  const MORD_IDS = new Set([MORD_RELLEKKA, MORD_JATIZSO]);

  const SLUG_HEMLIGSSEN = NpcIdentifiers.SLUG_HEMLIGSSEN; // 1895
  const KING_GJUKI_SORVOTT_IV = NpcIdentifiers.KING_GJUKI_SORVOTT_IV; // 1897
  const HRH_HRAFN = NpcIdentifiers.HRH_HRAFN; // 1898
  const KJEDELIG_UPPSEN = NpcIdentifiers.KJEDELIG_UPPSEN; // 1893
  const TROGEN_KONUNGARDE = NpcIdentifiers.TROGEN_KONUNGARDE; // 1894
  const HRING_HRING = NpcIdentifiers.HRING_HRING; // 1941
  const FLOSI_DALKSSON = NpcIdentifiers.FLOSI_DALKSSON; // 1942
  const RAUM_URDA_STEIN = NpcIdentifiers.RAUM_URDA_STEIN; // 1943
  const SKULI_MYRKA = NpcIdentifiers.SKULI_MYRKA; // 1944
  const KEEPA_KETTILON = NpcIdentifiers.KEEPA_KETTILON; // 1945
  const VANLIGGA_GASTFRIHET = NpcIdentifiers.VANLIGGA_GASTFRIHET; // 1990
  const ERIC = NpcIdentifiers.ERIC_3; // 1997
  const BRENDT = NpcIdentifiers.BRENDT; // 1999
  const GRUNDT = NpcIdentifiers.GRUNDT; // 2000
  const GUARD_IDS = new Set([
    NpcIdentifiers.GUARD_32, // 1949
    NpcIdentifiers.GUARD_33, // 1950
    NpcIdentifiers.GUARD_105, // 7437
    NpcIdentifiers.GUARD_106, // 7438
  ]);
  const HONOUR_GUARD_IDS = new Set([
    NpcIdentifiers.HONOUR_GUARD, // 1889
    NpcIdentifiers.HONOUR_GUARD_2, // 1890
    NpcIdentifiers.HONOUR_GUARD_3, // 1891
    NpcIdentifiers.HONOUR_GUARD_4, // 1892
  ]);
  const BORK_SIGMUNDSON = NpcIdentifiers.BORK_SIGMUNDSON; // 5827
  const ICE_TROLL_KING = NpcIdentifiers.ICE_TROLL_KING; // 5822
  const FRENZIED_TROLL_IDS = new Set([
    NpcIdentifiers.FRENZIED_ICE_TROLL_RUNT, // 5823
    NpcIdentifiers.FRENZIED_ICE_TROLL_MALE, // 5824
    NpcIdentifiers.FRENZIED_ICE_TROLL_FEMALE, // 5825
    NpcIdentifiers.FRENZIED_ICE_TROLL_GRUNT, // 5826
  ]);
  const TAX_NPC_IDS = new Set([
    HRING_HRING,
    FLOSI_DALKSSON,
    RAUM_URDA_STEIN,
    SKULI_MYRKA,
    KEEPA_KETTILON,
    VANLIGGA_GASTFRIHET,
    ERIC,
    BRENDT,
    GRUNDT,
  ]);
  const JESTER_MERCHANTS = new Set([SKULI_MYRKA, RAUM_URDA_STEIN, HRING_HRING]);

  const RAW_TUNA = ItemIdentifiers.RAW_TUNA; // 359
  const TUNA = ItemIdentifiers.TUNA; // 361
  const TIN_ORE = ItemIdentifiers.TIN_ORE; // 438
  const COAL = ItemIdentifiers.COAL; // 453
  const MITHRIL_ORE = ItemIdentifiers.MITHRIL_ORE; // 447
  const ROPE = ItemIdentifiers.ROPE; // 954
  const SPLIT_LOG = ItemIdentifiers.SPLIT_LOG; // 10812
  const ARCTIC_PINE_LOGS = ItemIdentifiers.ARCTIC_PINE_LOGS; // 10810
  const HAIR = ItemIdentifiers.HAIR; // 10814, yak hair
  const YAK_HIDE = ItemIdentifiers.YAK_HIDE; // 10818
  const CURED_YAK_HIDE = ItemIdentifiers.CURED_YAK_HIDE; // 10820
  const YAK_HIDE_BODY = ItemIdentifiers.YAK_HIDE_ARMOUR; // 10822 (top)
  const YAK_HIDE_LEGS = ItemIdentifiers.YAK_HIDE_ARMOUR_3; // 10824
  const NEITIZNOT_SHIELD = ItemIdentifiers.NEITIZNOT_SHIELD; // 10826
  const HELM_OF_NEITIZNOT = ItemIdentifiers.HELM_OF_NEITIZNOT; // 10828
  const HELM_PRICE = 50000;
  const ROYAL_DECREE = ItemIdentifiers.ROYAL_DECREE; // 10830
  const EMPTY_TAX_BAG = ItemIdentifiers.EMPTY_TAX_BAG; // 10831
  const LIGHT_TAX_BAG = ItemIdentifiers.LIGHT_TAX_BAG; // 10832
  const NORMAL_TAX_BAG = ItemIdentifiers.NORMAL_TAX_BAG; // 10833
  const HEFTY_TAX_BAG = ItemIdentifiers.HEFTY_TAX_BAG; // 10834
  const BULGING_TAX_BAG = ItemIdentifiers.BULGING_TAXBAG; // 10835
  const TAX_BAG_IDS = new Set([
    EMPTY_TAX_BAG,
    LIGHT_TAX_BAG,
    NORMAL_TAX_BAG,
    HEFTY_TAX_BAG,
    BULGING_TAX_BAG,
  ]);
  const JESTER_HAT = ItemIdentifiers.SILLY_JESTER_HAT; // 10836
  const JESTER_TOP = ItemIdentifiers.SILLY_JESTER_TOP; // 10837
  const JESTER_TIGHTS = ItemIdentifiers.SILLY_JESTER_TIGHTS; // 10838
  const JESTER_BOOTS = ItemIdentifiers.SILLY_JESTER_BOOTS; // 10839
  const TROLL_HEAD = ItemIdentifiers.DECAPITATED_HEAD_3; // 10842
  const COINS = ItemIdentifiers.COINS; // 995
  const CABBAGE = ItemIdentifiers.CABBAGE; // 1965
  const NEEDLE = ItemIdentifiers.NEEDLE; // 1733
  const NEEDLES = [NEEDLE, ItemIdentifiers.COSTUME_NEEDLE];
  const THREAD = ItemIdentifiers.THREAD; // 1734
  const HAMMER = ItemIdentifiers.HAMMER; // 2347
  const BRONZE_NAILS = ItemIdentifiers.BRONZE_NAILS; // 4819
  const STRENGTH_POTION_4 = ItemIdentifiers.STRENGTH_POTION_4_; // 113
  const PRAYER_POTION_3 = ItemIdentifiers.PRAYER_POTION_3_; // 139

  const JESTER_CHEST = ObjectIdentifiers.CHEST_70; // 21299
  const SPINNING_WHEEL = ObjectIdentifiers.SPINNING_WHEEL_5; // 21304
  const RUNITE_BRIDGE_IDS = new Set([
    ObjectIdentifiers.ROPE_BRIDGE_10, // 21314
    ObjectIdentifiers.ROPE_BRIDGE_11, // 21315
  ]);
  const EAST_CAVE = ObjectIdentifiers.CAVE_30; // 21584
  const IZSO_BELL = ObjectIdentifiers.BELL_3; // 21394, on Jatizso's upper floor
  const WEST_CAVE = ObjectIdentifiers.CAVE_31; // 21585
  const MIDDLE_CAVE = ObjectIdentifiers.CAVE_32; // 21586

  const VARP_FREMENNIK_ISLES = 970; // "fris_quest" parent; bits 0-9 carry the stage
  const VARBIT_STAGE = 3311; // fris_quest
  const VARBIT_TASK = 3312; // fris_task
  // Its values (taskCount).
  const MITHRIL_TASK = 3, REPORT_MADE = 1, ALL_TAX_THOUSANDS = 29, TROLLS_TO_KILL = 10;

  const STAGE_STARTED = 1;
  const STAGE_TUNA_TASK = 2;
  const STAGE_ORE_TASK = 3;
  const STAGE_ORES_DELIVERED = 4;
  const STAGE_JESTER_MISSION = 5;
  const STAGE_PERFORMED = 6;
  const STAGE_SPY_REPORTED = 7;
  const STAGE_ROPES_DELIVERED = 8;
  const STAGE_LOGS_DELIVERED = 9;
  const STAGE_BRIDGES_REPAIRED = 10;
  const STAGE_WINDOW_TAX = 11;
  const STAGE_WINDOW_PAID = 12;
  const STAGE_BEARD_PAID = 13;
  const STAGE_JESTER_AGAIN = 14;
  const STAGE_DECREE = 15;
  const STAGE_DECREE_DELIVERED = 16;
  const STAGE_ARMOUR_DONE = 17;
  const STAGE_CHAMPION = 18;
  const STAGE_TEN_TROLLS = 19;
  const STAGE_HEAD_TAKEN = 20;
  const STAGE_COMPLETE = 340; // dbTable 0 row 56 column 19

  /**
   * Live's fris_quest value for each saved stage, and in `stageWire` for the steps inside one: rsprox 243/970784 (not public),
   * which has the whole quest. Only 100, the ropes asked for, is Quest Helper's alone: that player already had them, and went
   * from 90 to 110. Saved stages keep their own numbers, so saves need no change.
   */
  const STAGE_WIRE = Object.freeze({
    [STAGE_STARTED]: 5,
    [STAGE_TUNA_TASK]: 10,
    [STAGE_ORE_TASK]: 30,
    [STAGE_ORES_DELIVERED]: 50,
    [STAGE_JESTER_MISSION]: 55,
    [STAGE_PERFORMED]: 60,
    [STAGE_SPY_REPORTED]: 90,
    [STAGE_ROPES_DELIVERED]: 110,
    [STAGE_LOGS_DELIVERED]: 140,
    [STAGE_BRIDGES_REPAIRED]: 160,
    [STAGE_WINDOW_TAX]: 200,
    [STAGE_WINDOW_PAID]: 210,
    [STAGE_BEARD_PAID]: 230,
    [STAGE_JESTER_AGAIN]: 260,
    [STAGE_DECREE]: 270,
    [STAGE_DECREE_DELIVERED]: 280,
    [STAGE_ARMOUR_DONE]: 290,
    [STAGE_CHAMPION]: 300,
    [STAGE_TEN_TROLLS]: 310,
    [STAGE_HEAD_TAKEN]: 325,
  });

  const CHEST_ATTRIBUTE = "quest.the_fremennik_isles.chest";
  const PERFORMANCES_ATTRIBUTE = "quest.the_fremennik_isles.performances";
  const MISSION_ATTRIBUTE = "quest.the_fremennik_isles.mission";
  const MISSION2_ATTRIBUTE = "quest.the_fremennik_isles.mission2";
  const ROPE_REQUESTED_ATTRIBUTE = "quest.the_fremennik_isles.rope-requested";
  const QUIZ1_ATTRIBUTE = "quest.the_fremennik_isles.quiz1";
  const QUIZ2_ATTRIBUTE = "quest.the_fremennik_isles.quiz2";
  const SECOND_REPORT_LINE = "Now I will ask you some questions, but be warned I have other sources of information that can corroborate";
  const BRIDGES_ATTRIBUTE = "quest.the_fremennik_isles.bridges";
  const TAX_ATTRIBUTE = "quest.the_fremennik_isles.tax";
  const WINDOW_TAXES_ATTRIBUTE = "quest.the_fremennik_isles.window-taxes";
  const BEARD_TAXES_ATTRIBUTE = "quest.the_fremennik_isles.beard-taxes";
  const VANLIGGA_ATTRIBUTE = "quest.the_fremennik_isles.vanligga"; // 0 none, 1 collected, 2 paid, 4 refunded
  const BORK_ATTRIBUTE = "quest.the_fremennik_isles.bork";
  const TROLL_KILLS_ATTRIBUTE = "quest.the_fremennik_isles.troll-kills";
  /** Mawnis has the Troll King's head: live's own stage, 330, from the box that hands it over (rsprox 243/970784 t8048). */
  const HEAD_GIVEN_ATTRIBUTE = "quest.the_fremennik_isles.head-given";
  /** How many of the two lots of combat XP are still to be chosen. */
  const COMBAT_XP_ATTRIBUTE = "quest.the_fremennik_isles.combat-xp-left";

  const TAX_FLAG_FLOSI = 1 << 0;
  const TAX_FLAG_KEEPA = 1 << 1;
  const TAX_FLAG_VANLIGGA = 1 << 2;
  const TAX_FLAG_SKULI = 1 << 3;
  const TAX_FLAG_RAUM = 1 << 4;
  const TAX_FLAG_HRING = 1 << 5;
  /**
   * The Window Tax is one payment per building (Keepa's talk: "The tax is per building so only one of you have to pay."),
   * by either of the two who work there: 24,000 coins, which the five beards bring to 29,000.
   */
  const WINDOW_TAX_BUILDINGS = Object.freeze([
    TAX_FLAG_FLOSI | TAX_FLAG_KEEPA, // the fish shop
    TAX_FLAG_VANLIGGA, // the eating hall
    TAX_FLAG_SKULI, // the weaponsmith's hut
    TAX_FLAG_RAUM | TAX_FLAG_HRING, // the armourer's hut
  ]);
  /** Who has paid the tax being collected, as the client is told (frisd_*_taxcollected); one payment marks both people of a building. */
  const TAX_VARBITS = Object.freeze([
    [TAX_FLAG_SKULI, 3320],
    [TAX_FLAG_HRING, 3321],
    [TAX_FLAG_FLOSI, 3322],
    [TAX_FLAG_RAUM, 3323],
    [TAX_FLAG_VANLIGGA, 3324],
    [TAX_FLAG_KEEPA, 3325],
  ]);
  const BEARD_TAX_MASK =
    TAX_FLAG_FLOSI | TAX_FLAG_KEEPA | TAX_FLAG_SKULI | TAX_FLAG_RAUM | TAX_FLAG_HRING;

  const BORK_FOOD = 1;
  const BORK_STRENGTH = 2;
  const BORK_PRAYER = 4;
  /**
   * Wiki (The Fremennik Isles; Bork Sigmundson): 8-10 tuna, 2-4 strength potion (4) and 2-4 prayer potion (3).
   * Ours: an even roll in each range per claim; nothing says what picks the amount.
   */
  const BORK_TUNA = Object.freeze({ min: 8, max: 10 });
  const BORK_POTIONS = Object.freeze({ min: 2, max: 4 });
  const borkRoll = ({ min, max }) => min + Math.floor(Math.random() * (max - min + 1));

  const START_HOOK = "quest:the-fremennik-isles:start";

  const WRONG_QUIZ1 = new Set([
    "They are ready now.",
    "They will be ready tomorrow.",
    "Sixteen militia have been trained.",
    "Eighteen militia have been trained.",
    "There are three bridges to repair.",
    "There are four bridges to repair.",
  ]);
  const WRONG_QUIZ2 = new Set([
    "They are in a secluded bay, near Miscellania.",
    "They are in a secluded bay, near Rellekka.",
    "They will be given some fine ale and meat.",
    "They will be given some party hats and balloons.",
    "Chieftain Brundt of Rellekka has been helping Neitiznot.",
    "Advisor Ghrim of Miscellania has been helping Neitiznot.",
  ]);

  const WINDOW_TAX_VARIANTS = new Map([
    [FLOSI_DALKSSON, { flag: TAX_FLAG_FLOSI, variant: "return-to-jatizso-tax-time-windows-flosi-dalksson" }],
    [KEEPA_KETTILON, { flag: TAX_FLAG_KEEPA, variant: "return-to-jatizso-tax-time-windows-keepa-kettilon" }],
    [VANLIGGA_GASTFRIHET, { flag: TAX_FLAG_VANLIGGA, variant: "return-to-jatizso-tax-time-windows-vanligga-gastfrihet" }],
    [SKULI_MYRKA, { flag: TAX_FLAG_SKULI, variant: "return-to-jatizso-tax-time-windows-skuli-myrka" }],
    [RAUM_URDA_STEIN, { flag: TAX_FLAG_RAUM, variant: "return-to-jatizso-tax-time-windows-raum-urda-stein" }],
  ]);
  /** Each payer's Window Tax in coins, as their transcript box ("puts [amount]gp into the tax bag") settles it. */
  const WINDOW_TAX_DUE = new Map([
    [FLOSI_DALKSSON, 5000], [KEEPA_KETTILON, 5000], [VANLIGGA_GASTFRIHET, 5000],
    [SKULI_MYRKA, 6000], [RAUM_URDA_STEIN, 8000], [HRING_HRING, 8000],
  ]);
  const BEARD_TAX_DUE = 1000;
  const WINDOW_PAY_VARIANTS = new Set([...WINDOW_TAX_VARIANTS.values()].map((spec) => spec.variant));
  /** Player -> the open tax amount prompt, so a stale answer cannot resume a talk that has moved on. */
  const taxPrompts = new WeakMap();
  /** Player -> the amount typed at it, which the resumed talk's amount branches are judged against. */
  const taxEntered = new WeakMap();
  /** Players whose last answer to Vanligga paid her tax: she thanks them, however few coins are left. */
  const paidForVanligga = new WeakSet();
  const BEARD_TAX_VARIANTS = new Map([
    [RAUM_URDA_STEIN, { flag: TAX_FLAG_RAUM, variant: "return-to-jatizso-tax-time-beards-raum-urda-stein" }],
    [FLOSI_DALKSSON, { flag: TAX_FLAG_FLOSI, variant: "return-to-jatizso-tax-time-beards-flosi-dalksson" }],
    [HRING_HRING, { flag: TAX_FLAG_HRING, variant: "return-to-jatizso-tax-time-beards-hring-hring" }],
    [SKULI_MYRKA, { flag: TAX_FLAG_SKULI, variant: "return-to-jatizso-tax-time-beards-skuli-myrka" }],
    [KEEPA_KETTILON, { flag: TAX_FLAG_KEEPA, variant: "return-to-jatizso-tax-time-beards-keepa-kettilon" }],
  ]);
  const AFTER_TAX_VARIANTS = new Map([
    [VANLIGGA_GASTFRIHET, "return-to-jatizso-returning-with-beard-taxes-talking-to-vanligga"],
    [KEEPA_KETTILON, "return-to-jatizso-returning-with-beard-taxes-talking-to-keepa"],
    [SKULI_MYRKA, "return-to-jatizso-returning-with-beard-taxes-talking-to-skuli-flosi-raum-hring"],
    [FLOSI_DALKSSON, "return-to-jatizso-returning-with-beard-taxes-talking-to-skuli-flosi-raum-hring"],
    [RAUM_URDA_STEIN, "return-to-jatizso-returning-with-beard-taxes-talking-to-skuli-flosi-raum-hring"],
    [HRING_HRING, "return-to-jatizso-returning-with-beard-taxes-talking-to-skuli-flosi-raum-hring"],
  ]);

  let quest;

  const kingEncounter = createKingEncounter(api, {
    headId: TROLL_HEAD,
    isOver: (player) => quest.isComplete(player),
    killsLeft: (player) => (stageOf(player) >= STAGE_TEN_TROLLS ? 0 : Math.max(1, 10 - trollKills(player))),
    hasTakenHead: (player) => stageOf(player) >= STAGE_HEAD_TAKEN,
    onSlain: publishStage,
    ownsHead: (player) => hasItem(player, TROLL_HEAD)
      || (stageOf(player) >= STAGE_HEAD_TAKEN && headGiven(player))
      || player.getBanks().some((bank) => (bank?.getAmount(TROLL_HEAD) ?? 0) > 0),
    onHeadTaken: (player) => {
      player.setAttribute(HEAD_GIVEN_ATTRIBUTE, 0);
      if (stageOf(player) < STAGE_HEAD_TAKEN) setStage(player, STAGE_HEAD_TAKEN);
      else publishStage(player);
    },
  });

  // ==========================================================================
  // Small state helpers
  // ==========================================================================

  function stageOf(player) {
    return quest.getStage(player);
  }

  /** Wiki (Yak-hide armour (top) and (legs)): both are boostable, so the current Crafting level counts, as for all sewing. */
  function yakHideCraftingLevel(player) {
    const request = { player, skill: Skill.CRAFTING, boost: 0 };
    api.emitCustomEvent("skills:level-boost", request);
    return player.getSkillManager().getCurrentLevel(Skill.CRAFTING) + Math.max(0, request.boost | 0);
  }

  /** Wiki: either piece gives 32 Crafting experience. */
  const YAK_HIDE_ARMOUR_XP = 32;

  function setStage(player, value) {
    if (quest.getStage(player) !== value) quest.setStage(player, value);
  }

  /** Live's value for where the player is. Six steps that live counts are attributes here, inside one saved stage. */
  function stageWire(stage, player) {
    if (stage === STAGE_SPY_REPORTED && hasFlag(player, ROPE_REQUESTED_ATTRIBUTE, 1)) return 100;
    if (stage === STAGE_BEARD_PAID && hasFlag(player, MISSION2_ATTRIBUTE, 2)) return 240;
    if (stage === STAGE_BEARD_PAID && hasFlag(player, MISSION2_ATTRIBUTE, 1)) return 235;
    if (stage === STAGE_CHAMPION && (hasFlag(player, createCaveEntry.SEEN_ATTRIBUTE, 1) || trollKills(player) > 0)) return 310;
    if (stage === STAGE_TEN_TROLLS && hasFlag(player, createKingEncounter.KING_SLAIN_ATTRIBUTE, 1)) return 320;
    if (stage === STAGE_HEAD_TAKEN && headGiven(player)) return 330;
    return STAGE_WIRE[stage] ?? stage;
  }

  /** Sends the stage again after a step kept in an attribute. */
  function publishStage(player) {
    player.getPacketSender().sendVarbit(VARBIT_STAGE, stageWire(stageOf(player), player));
  }

  /**
   * The task in hand, as live sends it from the ores to the last troll (rsprox 243/970784):
   * - 3 for the six mithril ore, from Thorkel's request until Slug hears the first report (t2732-3490). The coal's and the
   *   tin's values are in no recording: they send 0.
   * - 1 from the first report until the tax bag (t3490-4904), and from the second one until the cave (t5923-7303).
   * - the thousands of tax in the bag: 5, 10, 16, 24, then 25 to 29 with the beards, and 29 until the second report
   *   (t4962-5923; rsprox.com 41540016e140460593ad99f3313e1091 t4962-5506).
   * - the ice trolls left, from ten as the player goes into the cave (t7303-7592).
   */
  function taskCount(player) {
    const stage = stageOf(player);
    if (stage < STAGE_ORE_TASK || stage >= STAGE_TEN_TROLLS) return 0;
    if (stage <= STAGE_PERFORMED && !hasFlag(player, QUIZ1_ATTRIBUTE, 1)) return miningTier(player).itemId === MITHRIL_ORE ? MITHRIL_TASK : 0;
    if (stage === STAGE_WINDOW_TAX || stage === STAGE_WINDOW_PAID) return Math.floor(taxAmount(player) / 1000);
    if (stage === STAGE_BEARD_PAID && !hasFlag(player, QUIZ2_ATTRIBUTE, 1)) return ALL_TAX_THOUSANDS;
    const inCave = stage === STAGE_CHAMPION && (hasFlag(player, createCaveEntry.SEEN_ATTRIBUTE, 1) || trollKills(player) > 0);
    return inCave ? Math.max(0, TROLLS_TO_KILL - trollKills(player)) : REPORT_MADE;
  }

  function publishTask(player) {
    player.getPacketSender().sendVarbit(VARBIT_TASK, taskCount(player));
  }

  function hasItem(player, itemId, amount = 1) {
    return player.getInventory().getAmount(itemId) >= amount;
  }

  /** Carried in the inventory or worn (Mawnis counts either). */
  function carriedOrWorn(player, itemId) {
    if (hasItem(player, itemId)) return true;
    return (player.getEquipment().getItems() || []).some((item) => item && item.getId?.() === itemId);
  }

  function canReceiveRopeReward(player) {
    return player.getInventory().getAddableAmount(new Item(COINS, 1000)) === 1000;
  }

  function hasBankedRopes(player) {
    return player.getBanks().reduce((total, bank) => total + (bank?.getAmount(ROPE) ?? 0), 0) >= 8;
  }

  function hasNotedRopes(player) {
    const noteId = api.core.ItemDefinition.forId(ROPE).getNoteId();
    return noteId >= 0 && hasItem(player, noteId, 8);
  }

  function isFull(player) {
    return player.getInventory().isFull?.() === true;
  }

  function equipped(player, slot) {
    return player.getEquipment().get(slot)?.getId?.();
  }

  function jesterWorn(player) {
    return (
      equipped(player, Equipment.HEAD_SLOT) === JESTER_HAT &&
      equipped(player, Equipment.BODY_SLOT) === JESTER_TOP &&
      equipped(player, Equipment.LEG_SLOT) === JESTER_TIGHTS &&
      equipped(player, Equipment.FEET_SLOT) === JESTER_BOOTS
    );
  }

  function handsFree(player) {
    const empty = (slot) => {
      const id = equipped(player, slot);
      return !id || id < 1;
    };
    return empty(Equipment.WEAPON_SLOT) && empty(Equipment.SHIELD_SLOT);
  }

  function performanceCount(player) {
    return Number(player.getAttribute(PERFORMANCES_ATTRIBUTE)) || 0;
  }

  function addPerformance(player) {
    player.setAttribute(PERFORMANCES_ATTRIBUTE, performanceCount(player) + 1);
  }

  function hasFlag(player, attribute, bit) {
    return (Number(player.getAttribute(attribute)) || 0) & bit;
  }

  function setFlag(player, attribute, bit) {
    player.setAttribute(attribute, (Number(player.getAttribute(attribute)) || 0) | bit);
  }

  /** The bridges' bits; both once Mawnis has heard of the repairs, however the player got to that stage. */
  function bridgesRepaired(player) {
    if (stageOf(player) >= STAGE_BRIDGES_REPAIRED) return BRIDGE_WEST | BRIDGE_MIDDLE;
    return (Number(player.getAttribute(BRIDGES_ATTRIBUTE)) || 0) & (BRIDGE_WEST | BRIDGE_MIDDLE);
  }

  function bothBridges(player) {
    return bridgesRepaired(player) === (BRIDGE_WEST | BRIDGE_MIDDLE);
  }

  function taxAmount(player) {
    return Number(player.getAttribute(TAX_ATTRIBUTE)) || 0;
  }

  function taxMask(player, attribute) {
    return Number(player.getAttribute(attribute)) || 0;
  }

  function windowTaxesDone(player) {
    return WINDOW_TAX_BUILDINGS.every((building) => windowTaxPaid(player, building));
  }

  /** Whether the building this person works in has paid. */
  function windowTaxPaid(player, flag) {
    const building = WINDOW_TAX_BUILDINGS.find((people) => people & flag);
    return (taxMask(player, WINDOW_TAXES_ATTRIBUTE) & building) !== 0;
  }

  /** Vanligga, who has no beard, counts as paid from the start of the Beard Tax (rsprox.com 41540016e140460593ad99f3313e1091 t5178). */
  function publishTaxes(player) {
    const stage = stageOf(player);
    for (const [flag, varbit] of TAX_VARBITS) {
      const paid = stage === STAGE_WINDOW_TAX ? windowTaxPaid(player, flag)
        : stage === STAGE_WINDOW_PAID && (flag === TAX_FLAG_VANLIGGA || (taxMask(player, BEARD_TAXES_ATTRIBUTE) & flag) !== 0);
      player.getPacketSender().sendVarbit(varbit, paid ? 1 : 0);
    }
  }

  function beardTaxesDone(player) {
    return (taxMask(player, BEARD_TAXES_ATTRIBUTE) & BEARD_TAX_MASK) === BEARD_TAX_MASK;
  }

  function hasTaxBag(player) {
    for (const itemId of TAX_BAG_IDS) if (hasItem(player, itemId)) return true;
    return false;
  }

  /**
   * Live's bag is light at 5,000 to 16,000, normal at 24,000 and hefty at 25,000 to 29,000 (rsprox.com
   * 41540016e140460593ad99f3313e1091 t4962-5494); the Wiki (Bulging taxbag) has bulging at 33,000, more than can be collected.
   * Ours: that it turns normal at 20,000, which lies between two recorded amounts.
   */
  function taxBag(amount) {
    if (amount >= 33000) return BULGING_TAX_BAG;
    if (amount >= 25000) return HEFTY_TAX_BAG;
    if (amount >= 20000) return NORMAL_TAX_BAG;
    return amount > 0 ? LIGHT_TAX_BAG : EMPTY_TAX_BAG;
  }

  const isTaxBag = (item) => item?.getAmount() > 0 && TAX_BAG_IDS.has(item.getId());

  /**
   * The bag for what has been collected, in the slot of the one carried: live sends the slot only when the weight changes
   * (rsprox.com 41540016e140460593ad99f3313e1091 t4962, 5112 and 5255; none at t5012 or 5064). No bag carried: a new one.
   */
  function updateTaxBag(player) {
    const inventory = player.getInventory(), itemId = taxBag(taxAmount(player));
    const slots = inventory.getItems().flatMap((item, slot) => isTaxBag(item) ? [slot] : []);
    if (slots.length === 0) {
      inventory.adds(itemId, 1);
      return;
    }
    if (slots.length === 1 && inventory.get(slots[0]).getId() === itemId) return;
    slots.forEach((slot, n) => inventory.setItem(slot, n === 0 ? new Item(itemId, 1) : new Item(-1, 0)));
    inventory.refreshItems();
  }

  /** No bag and no room for another (Wiki Transcript:The Fremennik Isles, "Something odd"). */
  function sayNoRoomForTaxBag(player) {
    player.sendMessage("Something odd has happened to your taxbag.");
    player.sendMessage("Please clear some space in your inventory for your replacement tax bag.");
    player.sendMessage("Then try collecting tax again.");
  }

  /**
   * The bag for `total`, put in the bank in the place of one already there. False: it can't be. Ours: nothing more is taken
   * once that bag is bulging, which is as far as the Wiki says it goes; the bag also holds what others paid before; and it
   * stays in the bank when a later payment, with room for one, makes another in the inventory.
   */
  function bankTaxBag(player, total) {
    const { Bank } = api.core;
    if (!Bank.takesDeliveries(player)) return false;
    const bag = new Item(taxBag(total), 1);
    for (let tab = 0; tab < Bank.TOTAL_BANK_TABS; tab++) {
      if (tab === Bank.BANK_SEARCH_TAB_INDEX) continue;
      const bank = player.getBank(tab), slot = bank.getItems().findIndex(isTaxBag);
      if (slot < 0) continue;
      if (bank.get(slot).getId() === BULGING_TAX_BAG) return false;
      bank.setItem(slot, bag);
      return true;
    }
    const bank = player.getBank(Bank.getTabForItem(player, bag.getId()));
    if (bank.getAddableAmount(bag) < 1) return false;
    bank.add(bag, false);
    return true;
  }

  /**
   * The player's own 5,000 coins for Vanligga's tax. False: nothing is paid. With no bag and no room for one the bag goes to
   * the bank and she doesn't count as having paid, so that she can be paid for again (Wiki, Bulging taxbag). Ours: the slot
   * that exactly 5,000 coins leave is room for the bag.
   */
  function payForVanligga(player) {
    const inventory = player.getInventory();
    const toBank = !hasTaxBag(player) && isFull(player) && inventory.getAmount(COINS) !== 5000; // exactly 5,000 free their slot
    if (toBank && !bankTaxBag(player, taxAmount(player) + 5000)) {
      sayNoRoomForTaxBag(player);
      return false;
    }
    inventory.deleteNumber(COINS, 5000);
    paidForVanligga.add(player);
    if (toBank) {
      player.setAttribute(TAX_ATTRIBUTE, taxAmount(player) + 5000);
      publishTask(player);
    } else {
      collectTax(player, 5000, WINDOW_TAXES_ATTRIBUTE, TAX_FLAG_VANLIGGA);
      setFlag(player, VANLIGGA_ATTRIBUTE, 2);
    }
    return true;
  }

  /** Wiki, Empty tax bag: "Tax bags cannot be banked". Ours: a whole-inventory deposit says it once, for its first bag. */
  function refuseTaxBagBanking(event) {
    if (!isTaxBag(event.item)) return;
    event.allow = false;
    if (event.quiet) return;
    const before = event.bulk && Number.isInteger(event.slot) ? event.container?.getItems?.().slice(0, event.slot) : null;
    if (!before?.some(isTaxBag)) event.player.sendMessage("A magical force prevents you from banking this item!");
  }

  const TAX_PAYMENT_SOUND = 3406; // coins_jingle_5, with each of the nine recorded payments (t4962-5462)

  /** `payment`: the transcript's "puts [amount]gp into the tax bag.", which live shows in a box with the bag. */
  function collectTax(player, amount, attribute, flag, payment) {
    const hadBag = hasTaxBag(player);
    if (payment && !hadBag && isFull(player)) {
      sayNoRoomForTaxBag(player);
      payment.handled = true;
      payment.end = true;
      return false;
    }
    player.setAttribute(TAX_ATTRIBUTE, taxAmount(player) + amount);
    setFlag(player, attribute, flag);
    updateTaxBag(player);
    if (!hadBag) player.sendMessage("Something odd has happened to your tax bag."); // Wiki, Empty tax bag: with the new one
    publishTask(player);
    publishTaxes(player);
    if (payment) {
      player.getPacketSender().sendSoundEffect(TAX_PAYMENT_SOUND, 1, 0, 0);
      payment.box = { items: [taxBag(taxAmount(player))] };
    }
    return true;
  }

  /** What those who have paid come to: the total of a bag made again. Ours: the Wiki doesn't say what the King's new bag holds. */
  function paidTaxes(player) {
    if (stageOf(player) === STAGE_WINDOW_PAID) {
      return 24000 + BEARD_TAX_DUE * [...BEARD_TAX_VARIANTS.values()].filter(({ flag }) => hasFlag(player, BEARD_TAXES_ATTRIBUTE, flag)).length;
    }
    return [[TAX_FLAG_FLOSI, 5000], [TAX_FLAG_VANLIGGA, 5000], [TAX_FLAG_SKULI, 6000], [TAX_FLAG_RAUM, 8000]]
      .reduce((total, [flag, due]) => total + (windowTaxPaid(player, flag) ? due : 0), 0);
  }

  const TAX_BAG_BANKED = "return-to-jatizso-tax-bag-interactions-talking-to-king-sorvott-with-the-tax-bag-in-the-bank";
  const TAX_BAG_LOST = "return-to-jatizso-tax-bag-interactions-reclaiming-tax-bag-if-lost";

  /** The King to a tax collector without the bag, in either round: it is in the bank, or he replaces it where there is room. */
  function talkAboutTaxBag(player, npcId) {
    if (api.core.Bank.owns(player, [...TAX_BAG_IDS])) return play(player, npcId, TAX_BAG_BANKED);
    const room = !isFull(player);
    if (room) {
      player.setAttribute(TAX_ATTRIBUTE, paidTaxes(player));
      updateTaxBag(player);
      publishTask(player);
    }
    // Chosen here: the new bag may have taken the last free slot, which the transcript's own condition would look for.
    const branch = room ? "z0HNXe" : "GCHRv5";
    startTranscript(api, player, npcId, PAGE, TAX_BAG_LOST, (steps) => steps.find((step) => step.id === branch)?.steps);
    return TAX_BAG_LOST;
  }

  /** The bag as the Chancellor looks into it, in a box (t5141, 5494). */
  const taxBagBox = (player) => ({ items: [player.getInventory().getItems().find(isTaxBag)?.getId() ?? taxBag(taxAmount(player))] });

  function trollKills(player) {
    return Number(player.getAttribute(TROLL_KILLS_ATTRIBUTE)) || 0;
  }

  function borkFlags(player) {
    return Number(player.getAttribute(BORK_ATTRIBUTE)) || 0;
  }

  /** Wiki: one request per supply, filling only the available inventory space. */
  function claimBorkSupply(player, bit, itemId, amount) {
    if (borkFlags(player) & bit) return;
    const inventory = player.getInventory();
    const granted = inventory.getAddableAmount(new Item(itemId, amount));
    if (granted > 0) {
      inventory.adds(itemId, granted);
    } else {
      inventory.full?.();
    }
    setFlag(player, BORK_ATTRIBUTE, bit);
  }

  // Wiki (The Fremennik Isles walkthrough): "The king's reward for the ores is 5,000 coins.", whichever ores were
  // asked for; the page's "Around 14,000 coins" of rewards adds up with it (5,000 + 1,000 + 1,500 + 1,500 + 2,500 +
  // 2,500). The transcript leaves Thorkel's "[amount]" blank.
  const ORE_REWARD_COINS = 5000;

  function miningTier(player) {
    const mining = player.getSkillManager().getMaxLevel(Skill.MINING);
    if (mining >= 55) return { itemId: MITHRIL_ORE, amount: 6, word: "six", ore: "mithril" };
    if (mining >= 2) return { itemId: COAL, amount: 7, word: "seven", ore: "coal" };
    return { itemId: TIN_ORE, amount: 8, word: "eight", ore: "tin" };
  }

  function hasTaskOres(player) {
    const tier = miningTier(player);
    return hasItem(player, tier.itemId, tier.amount);
  }

  function takeTaskOres(player) {
    const tier = miningTier(player);
    player.getInventory().deleteNumber(tier.itemId, tier.amount);
  }

  function fillText(player, text) {
    const tier = miningTier(player);
    return String(text ?? "")
      .replace(/\[six\/seven\/eight\]/g, tier.word)
      .replace(/\[tin\/coal\/mithril\]/g, tier.ore)
      .replace(/\[amount\]/g, String(ORE_REWARD_COINS))
      .replace(/\[X\]/g, String(Math.max(0, 10 - trollKills(player))))
      .replace(/\[number\]/g, "1");
  }

  /** The coins, on the floor by the player when there is no room: every caller moves the quest on with them. */
  function addCoins(player, amount) {
    player.getInventory().forceAdd(player, new Item(COINS, amount));
  }

  // ==========================================================================
  // Transcript helpers
  // ==========================================================================

  function play(player, npcId, variant, npc = null) {
    if (variant) startTranscript(api, player, npcId, PAGE, variant, undefined, npc);
    return variant;
  }

  /** A performance's seventh right answer. Another one before reporting to Slug changes nothing. */
  function performed(player, mission) {
    addPerformance(player);
    if (mission === "again") {
      setFlag(player, MISSION2_ATTRIBUTE, 2);
      publishStage(player);
    } else if (stageOf(player) === STAGE_JESTER_MISSION) setStage(player, STAGE_PERFORMED);
  }

  // ==========================================================================
  // Variant selection (indexed NPCs)
  // ==========================================================================

  /** After the quest he has a talk of his own at each dock (Wiki Transcript:Mord Gunnars). */
  function mordVariant(player, npcId) {
    const stage = stageOf(player);
    if (quest.isComplete(player)) {
      return { page: "Mord Gunnars",
        variant: npcId === MORD_RELLEKKA ? "after-the-fremennik-isles-at-rellekka" : "after-the-fremennik-isles-on-jatizso" };
    }
    if (npcId === MORD_RELLEKKA) {
      if (stage >= STAGE_HEAD_TAKEN) return "returning-victorious-talking-to-mord-gunnars";
      return "starting-off-learning-about-jatizso-talking-to-mord-gunnars-in-rellekka";
    }
    if (stage >= STAGE_HEAD_TAKEN) return "returning-victorious-talking-to-mord-gunnars";
    if (stage >= STAGE_WINDOW_TAX) return "return-to-jatizso-after-becoming-a-tax-collector-talking-to-mord-gunnars-on-jatizso";
    if (stage >= STAGE_JESTER_MISSION && stage <= STAGE_PERFORMED) {
      return "jestering-around-before-departing-from-jatizso-talking-to-mord-gunnars";
    }
    return "starting-off-learning-about-jatizso-talking-to-mord-gunnars-in-jatizso";
  }

  /** After the quest she has a talk of her own at each dock (Wiki Transcript:Maria Gunnars). */
  function mariaVariant(player, npcId) {
    const stage = stageOf(player);
    if (quest.isComplete(player)) {
      return { page: "Maria Gunnars",
        variant: npcId === MARIA_RELLEKKA ? "after-the-fremennik-isles" : "talking-to-maria-gunnars-on-neitiznot" };
    }
    if (npcId === MARIA_RELLEKKA) {
      if (stage === STAGE_BRIDGES_REPAIRED) {
        return "bridge-building-after-learning-about-mawnis-plans-talking-to-maria-gunnars-in-relleka";
      }
      if (stage >= STAGE_SPY_REPORTED) {
        return "burgher-buddy-after-relaying-the-information-talking-to-maria-gunnars-in-relleka";
      }
      if (stage >= STAGE_ORES_DELIVERED) {
        return "jestering-around-learning-about-neitiznot-talking-to-maria-gunnars-at-relleka";
      }
      return "starting-off-learning-about-jatizso-talking-to-maria-gunnars";
    }
    // Ours: the last talk the Wiki gives her here stays until the quest is done.
    if (stage >= STAGE_BRIDGES_REPAIRED) {
      return "bridge-building-after-learning-about-mawnis-plans-talking-to-maria-gunnars-in-neitiznot";
    }
    if (stage >= STAGE_SPY_REPORTED) {
      return "burgher-buddy-after-relaying-the-information-talking-to-maria-gunnars-in-neitiznot";
    }
    return "jestering-around-learning-about-neitiznot-talking-to-maria-gunnars-on-neitiznot";
  }

  function thakkradVariant(player) {
    const stage = stageOf(player);
    if (quest.isComplete(player)) return "post-quest-talking-to-thakkrad";
    if (stage >= STAGE_CHAMPION) return "gear-of-a-champion-swearing-your-oaths-talking-to-thakkrad";
    if (stage >= STAGE_DECREE_DELIVERED) {
      if (hasItem(player, YAK_HIDE) || hasItem(player, CURED_YAK_HIDE)) {
        return "gear-of-a-champion-making-yak-hide-armor-talking-with-thakkrad-or-maris-with-yak-hide";
      }
      return "gear-of-a-champion-learning-about-the-gear-talking-to-thakkrad";
    }
    if (stage >= STAGE_BRIDGES_REPAIRED) return "bridge-building-after-learning-about-mawnis-plans-talking-to-thakkrad";
    if (stage === STAGE_LOGS_DELIVERED) return "bridge-building-repairing-the-bridges-talking-to-thakkrad";
    if (stage === STAGE_ROPES_DELIVERED) return "bridge-building-split-log-delivery";
    if (stage === STAGE_SPY_REPORTED) return "rope-gathering-talking-to-fridleif-or-thakkrad";
    if (stage >= STAGE_ORES_DELIVERED) return "jestering-around-first-meetings-in-neitiznot-talking-to-thakkrad";
    return null;
  }

  function fridleifVariant(player) {
    const stage = stageOf(player);
    if (quest.isComplete(player)) return "post-quest-talking-to-fridleif";
    if (stage >= STAGE_CHAMPION) return "gear-of-a-champion-swearing-your-oaths-talking-to-fridleif";
    if (stage >= STAGE_DECREE_DELIVERED) return "gear-of-a-champion-learning-about-the-gear-talking-to-fridleif";
    if (stage >= STAGE_BRIDGES_REPAIRED) return "bridge-building-after-learning-about-mawnis-plans-talking-to-fridleif";
    if (stage === STAGE_LOGS_DELIVERED) return "bridge-building-repairing-the-bridges-talking-to-fridleif-shieldson";
    if (stage === STAGE_ROPES_DELIVERED) return "bridge-building-split-log-delivery";
    if (stage === STAGE_SPY_REPORTED) return "rope-gathering-talking-to-fridleif-or-thakkrad";
    if (stage >= STAGE_ORES_DELIVERED) return "jestering-around-first-meetings-in-neitiznot-talking-to-fridleif";
    return null;
  }

  function slugVariant(player) {
    const stage = stageOf(player);
    if (quest.isComplete(player)) return null;
    if (stage >= STAGE_JESTER_AGAIN) return "jestering-again-reporting-in-talking-to-slug-again";
    if (stage === STAGE_BEARD_PAID) {
      if (!hasFlag(player, MISSION2_ATTRIBUTE, 1)) {
        setFlag(player, MISSION2_ATTRIBUTE, 1);
        publishStage(player);
        return "jestering-again-meeting-with-slug-again";
      }
      return hasFlag(player, MISSION2_ATTRIBUTE, 2)
        ? "jestering-again-reporting-in-talking-to-slug"
        : "jestering-again-meeting-with-slug-again";
    }
    if (stage >= STAGE_SPY_REPORTED) {
      return stage === STAGE_SPY_REPORTED
        ? "rope-gathering-talking-to-slug"
        : "burgher-buddy-after-relaying-the-information-talking-to-slug-again";
    }
    if (stage === STAGE_PERFORMED) return "burgher-buddy-reporting-to-slug";
    if (
      stage === STAGE_JESTER_MISSION ||
      (stage === STAGE_ORES_DELIVERED && !hasFlag(player, MISSION_ATTRIBUTE, 1))
    ) {
      return hasFlag(player, MISSION_ATTRIBUTE, 1)
        ? "your-mission-should-you-choose-to-accept-it-after-discussing-the-mission-talking-to-slug-again"
        : "your-mission-should-you-choose-to-accept-it-meeting-slug";
    }
    return null;
  }

  function guardVariant(player) {
    const stage = stageOf(player);
    if (stage === STAGE_STARTED || stage === STAGE_TUNA_TASK) {
      return "starting-off-first-meetings-in-jatizso-talking-to-the-throne-room-guard";
    }
    if (stage === STAGE_ORE_TASK) return "starting-off-tuna-delivery-talking-to-the-throne-room-guard";
    if (stage >= STAGE_SPY_REPORTED && stage <= STAGE_BEARD_PAID) {
      return "burgher-buddy-after-relaying-the-information-speaking-to-the-throne-room-guard";
    }
    return null;
  }

  function honourGuardVariant(player) {
    const stage = stageOf(player);
    if (stage >= STAGE_ORES_DELIVERED && stage <= STAGE_PERFORMED) {
      return "jestering-around-first-meetings-in-neitiznot-talking-to-an-honour-guard";
    }
    return null;
  }

  function borkVariant(player) {
    const stage = stageOf(player);
    if (stage < STAGE_CHAMPION || quest.isComplete(player)) return null;
    return borkFlags(player) === (BORK_FOOD | BORK_STRENGTH | BORK_PRAYER)
      ? "facing-the-trolls-talking-to-bork-after-claiming-all-supplies"
      : "facing-the-trolls-talking-to-bork";
  }

  function requestBorkSupplies({ player }) {
    return !!play(player, BORK_SIGMUNDSON, borkVariant(player));
  }

  /**
   * Thakkrad's "Craft-goods" is the only way to his curing after the quest (public rsprox recording 3027, ticks
   * 7305-8229). It starts where the quest first sends the player to him for yak-hide armour (Wiki).
   */
  const CURING = { page: "Thakkrad Sigmundson", variant: "speaking-to-thakkrad-about-curing-hides" };
  const CURING_NO_HIDES_ID = "83Kt6e";
  const CURING_TOO_POOR_ID = "z3yOfa";
  const CURING_ID = "yyk6t2";
  const CURING_PRICE = 5;

  function askToCure({ player, npc, npcId }) {
    if (stageOf(player) < STAGE_DECREE_DELIVERED && !quest.isComplete(player)) return false;
    const request = { player, npc, npcId, variant: CURING, exact: true, select: curingMenu };
    api.emitCustomEvent("npc-dialogue:start", request);
    return request.handled === true;
  }

  /** The Wiki's page nests "Nothing, thanks." under the first option; the recording shows one menu of both. */
  function curingMenu([menu]) {
    const [cure] = menu.options;
    const nested = cure.steps.at(-1);
    if (nested?.type !== "choice") return [menu];
    return [{ ...menu, options: [{ ...cure, steps: cure.steps.slice(0, -1) }, ...nested.options] }];
  }

  function taxVariant(player, npcId) {
    const stage = stageOf(player);
    if (npcId === ERIC) {
      if (stage === STAGE_WINDOW_TAX) return "return-to-jatizso-tax-time-windows-eric";
      if (stage === STAGE_WINDOW_PAID) return "return-to-jatizso-tax-time-beards-eric";
      return null;
    }
    if (stage === STAGE_JESTER_MISSION && JESTER_MERCHANTS.has(npcId)) {
      return "jestering-around-before-departing-from-jatizso-talking-to-skuli-raum-or-hring";
    }
    if (stage === STAGE_WINDOW_TAX) {
      const spec = npcId === HRING_HRING ? { flag: TAX_FLAG_HRING, variant: null } : WINDOW_TAX_VARIANTS.get(npcId);
      if (!spec) return null;
      return windowTaxPaid(player, spec.flag)
        ? "return-to-jatizso-tax-time-windows-talking-to-a-taxed-merchant-again"
        : spec.variant;
    }
    if (stage === STAGE_WINDOW_PAID) {
      const spec = BEARD_TAX_VARIANTS.get(npcId);
      if (!spec) return null;
      return hasFlag(player, BEARD_TAXES_ATTRIBUTE, spec.flag)
        ? "return-to-jatizso-tax-time-beards-talking-to-a-taxed-merchant-again"
        : spec.variant;
    }
    if (stage === STAGE_BEARD_PAID) return AFTER_TAX_VARIANTS.get(npcId) ?? null;
    if (stage === STAGE_ORE_TASK && npcId === FLOSI_DALKSSON) {
      return "starting-off-ore-delivery-talking-to-flosi-dalksson";
    }
    if (stage < STAGE_ORES_DELIVERED && (npcId === KEEPA_KETTILON || npcId === VANLIGGA_GASTFRIHET)) {
      return npcId === KEEPA_KETTILON
        ? "starting-off-first-meetings-in-jatizso-talking-to-keepa-kettilon"
        : "starting-off-first-meetings-in-jatizso-talking-to-vanligga-gastfrihet";
    }
    return null;
  }

  function thorkelVariant(player) {
    const stage = stageOf(player);
    if (quest.isComplete(player)) return null;
    if (stage === STAGE_STARTED) return "starting-off-first-meetings-in-jatizso-talking-to-thorkel";
    if (stage === STAGE_TUNA_TASK) return "starting-off-tuna-delivery-talking-to-thorkel";
    if (stage === STAGE_ORE_TASK) return "starting-off-ore-delivery-talking-to-thorkel";
    if (stage >= STAGE_ORES_DELIVERED && stage <= STAGE_PERFORMED) {
      return "jestering-around-before-departing-from-jatizso-talking-to-thorkel";
    }
    if (stage === STAGE_BRIDGES_REPAIRED || stage === STAGE_WINDOW_TAX) {
      return stage === STAGE_BRIDGES_REPAIRED
        ? "return-to-jatizso-becoming-a-tax-collector-talking-to-thorkel"
        : "return-to-jatizso-after-becoming-a-tax-collector-talking-to-thorkel";
    }
    if (stage === STAGE_WINDOW_PAID) return "return-to-jatizso-returning-with-the-window-taxes-talking-to-thorkel";
    if (stage === STAGE_BEARD_PAID) return "return-to-jatizso-returning-with-beard-taxes-talking-to-thorkel";
    return null;
  }

  function selectVariant(event) {
    const { npcId, player } = event;
    if (MORD_IDS.has(npcId)) return mordVariant(player, npcId);
    if (npcId === MARIA_RELLEKKA || npcId === MARIA_NEITIZNOT) return mariaVariant(player, npcId);
    if (npcId === NpcIdentifiers.THORKEL_SILKBEARD) return thorkelVariant(player);
    if (THAKKRAD_IDS.has(npcId)) return thakkradVariant(player);
    if (FRIDLEIF_IDS.has(npcId)) return fridleifVariant(player);
    if (npcId === SLUG_HEMLIGSSEN) return slugVariant(player);
    if (GUARD_IDS.has(npcId)) return guardVariant(player);
    if (HONOUR_GUARD_IDS.has(npcId)) return honourGuardVariant(player);
    if (npcId === BORK_SIGMUNDSON) return borkVariant(player);
    if (TAX_NPC_IDS.has(npcId)) return taxVariant(player, npcId);
    return null;
  }

  // ==========================================================================
  // Talk-to interception (scenes not indexed to their speaker)
  // ==========================================================================

  function talkToKing(event) {
    const { player, npcId } = event;
    if (npcId !== KING_GJUKI_SORVOTT_IV) return false;
    const stage = stageOf(player);
    if (quest.isComplete(player) || stage >= STAGE_HEAD_TAKEN) {
      return play(player, npcId, "post-quest-talking-to-king-sorvott");
    }
    if (stage >= STAGE_CHAMPION) {
      return play(player, npcId, "facing-the-trolls-talking-to-king-sorvott-after-the-start-of-the-battle");
    }
    if (stage >= STAGE_DECREE_DELIVERED) {
      return play(player, npcId, "gear-of-a-champion-learning-about-the-gear-talking-to-king-sorvott");
    }
    if (stage === STAGE_DECREE) return play(player, npcId, "jestering-again-reporting-in-talking-to-king-sorvott-again");
    if (stage === STAGE_JESTER_AGAIN) return play(player, npcId, "jestering-again-reporting-in-returning-to-king-sorvott");
    if (stage === STAGE_BEARD_PAID) return play(player, npcId, "jestering-again-after-discussing-the-new-mission-talking-to-king-sorvott");
    if ((stage === STAGE_WINDOW_TAX || stage === STAGE_WINDOW_PAID) && !hasTaxBag(player)) return talkAboutTaxBag(player, npcId);
    if (stage === STAGE_WINDOW_PAID) {
      return play(
        player,
        npcId,
        beardTaxesDone(player)
          ? "return-to-jatizso-returning-with-beard-taxes-talking-to-king-sorvott-or-thorkel"
          : "return-to-jatizso-returning-with-the-window-taxes-talking-to-king-sorvott-again"
      );
    }
    if (stage === STAGE_WINDOW_TAX) {
      return play(
        player,
        npcId,
        windowTaxesDone(player)
          ? "return-to-jatizso-returning-with-the-window-taxes-talking-to-king-sorvott"
          : "return-to-jatizso-after-becoming-a-tax-collector-talking-to-king-sorvott-again"
      );
    }
    if (stage === STAGE_BRIDGES_REPAIRED) {
      return play(player, npcId, "return-to-jatizso-becoming-a-tax-collector-talking-to-king-sorvott");
    }
    if (stage === STAGE_ORE_TASK) return play(player, npcId, "starting-off-ore-delivery-talking-to-king-sorvott-iv");
    if (stage === STAGE_TUNA_TASK) return play(player, npcId, "starting-off-tuna-delivery-talking-to-king-sorvott-iv");
    if (stage >= STAGE_ORES_DELIVERED) {
      return play(player, npcId, "jestering-around-before-departing-from-jatizso-talking-to-king-sorvott");
    }
    setStage(player, STAGE_TUNA_TASK);
    play(player, npcId, "starting-off-talking-to-king-sorvott-iv");
  }

  const headGiven = (player) => Number(player.getAttribute(HEAD_GIVEN_ATTRIBUTE)) === 1;

  /** With the head handed over and the talk cut short, it goes on after that box: the helm and the end of the quest. */
  function returnVictorious(player, npcId) {
    const variant = "returning-victorious-returning-to-mawnis-victorious";
    startTranscript(api, player, npcId, PAGE, variant, headGiven(player) ? (steps) => {
      const withHead = steps.find((step) => step.id === "M7cMyx")?.steps ?? [];
      return withHead.slice(withHead.findIndex((step) => step.id === "xq4Jp-") + 1);
    } : undefined);
    return variant;
  }

  function talkToMawnis(event) {
    const { player, npcId } = event;
    if (!MAWNIS_IDS.has(npcId)) return false;
    const stage = stageOf(player);
    if (quest.isComplete(player) && combatXpLeft(player) > 0) {
      offerCombatXp(player);
      return true;
    }
    if (quest.isComplete(player)) return play(player, npcId, "post-quest-talking-to-mawnis-burowgar");
    if (stage >= STAGE_HEAD_TAKEN) return returnVictorious(player, npcId);
    if (stage >= STAGE_CHAMPION) return play(player, npcId, "gear-of-a-champion-swearing-your-oaths-talking-to-mawnis");
    if (stage === STAGE_ARMOUR_DONE) {
      if (carriedOrWorn(player, NEITIZNOT_SHIELD)) {
        setStage(player, STAGE_CHAMPION);
        return play(player, npcId, "gear-of-a-champion-swearing-your-oaths-talking-to-mawnis");
      }
      return play(player, npcId, "gear-of-a-champion-making-the-neitiznot-shield-talking-to-mawnis-before-making-the-shield");
    }
    if (stage === STAGE_DECREE_DELIVERED) {
      if (carriedOrWorn(player, YAK_HIDE_BODY) && carriedOrWorn(player, YAK_HIDE_LEGS)) {
        setStage(player, STAGE_ARMOUR_DONE);
        return play(player, npcId, "gear-of-a-champion-making-yak-hide-armor-talking-to-mawnis-after-making-a-full-set-of-yak-hide");
      }
      if (carriedOrWorn(player, YAK_HIDE_BODY) || carriedOrWorn(player, YAK_HIDE_LEGS)) {
        return play(player, npcId, "gear-of-a-champion-making-yak-hide-armor-talking-to-mawnis-after-having-made-one-piece-of-yak-hide-armour");
      }
      return play(player, npcId, "gear-of-a-champion-learning-about-the-gear-talking-to-mawnis-again");
    }
    if (stage === STAGE_DECREE) return play(player, npcId, "gear-of-a-champion-learning-about-the-gear-talking-to-mawnis-burowgar");
    if (stage >= STAGE_BEARD_PAID) {
      if (jesterWorn(player) && stage === STAGE_BEARD_PAID && hasFlag(player, MISSION2_ATTRIBUTE, 1)) {
        return jesterShow.talk(player, "again", npcId, event.npc, handsFree(player));
      }
      return play(player, npcId, "return-to-jatizso-after-becoming-a-tax-collector-talking-to-mawnis-burowgar");
    }
    if (stage >= STAGE_BRIDGES_REPAIRED) {
      return play(player, npcId, "return-to-jatizso-after-becoming-a-tax-collector-talking-to-mawnis-burowgar");
    }
    if (stage === STAGE_LOGS_DELIVERED) {
      return play(
        player,
        npcId,
        bothBridges(player)
          ? "bridge-building-talking-to-mawnis-after-repairing-both-bridges"
          : "bridge-building-repairing-the-bridges-talking-to-mawnis"
      );
    }
    if (stage === STAGE_ROPES_DELIVERED) return play(player, npcId, "bridge-building-split-log-delivery");
    if (stage === STAGE_SPY_REPORTED && hasFlag(player, ROPE_REQUESTED_ATTRIBUTE, 1)) {
      return play(player, npcId, hasItem(player, ROPE, 8)
        ? "rope-gathering-rope-delivery" : "rope-gathering-talking-to-mawnis-burowgar", event.npc);
    }
    if (stage >= STAGE_SPY_REPORTED) return play(player, npcId, "burgher-buddy-talking-to-mawnis-burowgar", event.npc);
    if (stage >= STAGE_JESTER_MISSION) {
      if (jesterWorn(player)) return jesterShow.talk(player, "first", npcId, event.npc, handsFree(player));
      return play(player, npcId, "jestering-around-first-meetings-in-neitiznot-talking-to-mawnis");
    }
    if (stage >= STAGE_ORES_DELIVERED) {
      return play(player, npcId, "jestering-around-first-meetings-in-neitiznot-talking-to-mawnis");
    }
    return false;
  }

  function talkToKjedelig(event) {
    const { player, npcId } = event;
    if (npcId !== KJEDELIG_UPPSEN && npcId !== TROGEN_KONUNGARDE) return false;
    const stage = stageOf(player);
    if (quest.isComplete(player) || stage >= STAGE_HEAD_TAKEN) {
      return play(player, npcId, "post-quest-talking-to-trogen-or-kjedelig");
    }
    if (stage >= STAGE_BEARD_PAID) return play(player, npcId, "jestering-again-after-discussing-the-new-mission-talking-to-trogen-or-kjedelig");
    if (stage >= STAGE_ROPES_DELIVERED) return play(player, npcId, "rope-gathering-talking-to-kjedelig-or-trogen");
    if (stage === STAGE_SPY_REPORTED) return play(player, npcId, "burgher-buddy-after-relaying-the-information-talking-to-kjedelig-or-trogen");
    if (stage === STAGE_PERFORMED) return play(player, npcId, "your-mission-should-you-choose-to-accept-it-performing-for-the-burgher-talking-to-kjedelig-or-trogen-after-the-performance");
    if (stage === STAGE_JESTER_MISSION) return play(player, npcId, "your-mission-should-you-choose-to-accept-it-after-discussing-the-mission-talking-to-kjedelig-or-trogen");
    if (stage >= STAGE_ORES_DELIVERED) return play(player, npcId, "jestering-around-first-meetings-in-neitiznot-talking-to-kjedelig-or-trogen");
    return false;
  }

  /** The talk whose menu is each dock's own questions and trip. */
  const DOCK_MENUS = new Map([
    [MARIA_NEITIZNOT, "jestering-around-learning-about-neitiznot-talking-to-maria-gunnars-on-neitiznot"],
    [MORD_RELLEKKA, "starting-off-learning-about-jatizso-talking-to-mord-gunnars-in-rellekka"],
    [MORD_JATIZSO, "starting-off-learning-about-jatizso-talking-to-mord-gunnars-in-jatizso"],
  ]);

  /**
   * A later talk that ends "(same as above)" goes on to the questions of the dock it is held at: the page has the
   * other dock's menu, or another townsman's, nearest above it.
   */
  function talkWithDockMenu(player, npc, npcId, variant) {
    const variants = loadTranscripts(api)?.[PAGE]?.variants;
    const last = variants?.[variant]?.at(-1);
    if (last?.type !== "jump" || last.reference !== "above") return false;
    const menu = variants[DOCK_MENUS.get(npcId)]?.findLast((step) => step.type === "choice");
    return menu !== undefined && startTranscript(api, player, npcId, PAGE, variant, (steps) => [...steps.slice(0, -1), menu], npc);
  }

  /**
   * Hring's Window Tax talk, rsprox.com 41540016e140460593ad99f3313e1091 t5075-5112 (revision 243): the opening is his own.
   * From "*sigh*" on, and for the payment, it is Raum's word for word; what he says to a wrong amount isn't recorded (Raum's).
   */
  const HRINGS_OPENING = Object.freeze([
    { player: "I am now the royal tax collector." },
    { text: "More taxes; how depressing." },
    { player: "I'm afraid the King has instituted a new Window Tax to pay for the defence of the realm. It is 1000gp per window." },
    { text: "Why should I pay a Window Tax when I don't want any windows. I'd be more than happy staring at the blank walls. How much money are we supposed to pay?" },
  ]);
  function hringsWords(steps) {
    const his = JSON.parse(JSON.stringify(steps), (key, value) => {
      if (key === "speaker_ids") return [HRING_HRING];
      return typeof value === "string" ? value.replaceAll("Raum Urda-Stein", "Hring Hring") : value;
    });
    return his.map((step, index) => ({ ...step, ...HRINGS_OPENING[index] }));
  }

  /** Vanligga's and Skuli's Window Tax have a comma the Wiki leaves out (t5005-5009, 5057-5061); Keepa's and Hring's have none. */
  const COMMA_PAYERS = new Set([VANLIGGA_GASTFRIHET, SKULI_MYRKA]);
  const withComma = (steps) => JSON.parse(JSON.stringify(steps).replaceAll("But rules are rules. Pay up!", "But, rules are rules. Pay up!"));

  /**
   * The Window Tax's number entry, after the payer asks how much ("Enter amount:",
   * rsprox.com 41540016e140460593ad99f3313e1091 t5094). The talk is closed, the
   * amount typed, and the talk resumed at its amount branches, which
   * answerCondition judges against what was entered. A building that has since
   * paid (or a player no longer at the Window Tax) resumes nothing.
   */
  function askTaxAmount(player, npc, npcId, variant) {
    const spec = WINDOW_TAX_VARIANTS.get(npcId);
    const flag = npcId === HRING_HRING ? TAX_FLAG_HRING : spec?.flag;
    if (flag == null) return;
    player.getDialogueManager?.().reset?.();
    player.getPacketSender().sendInterfaceRemoval();
    taxEntered.delete(player);
    const prompt = { action: null, at: player.getLocation().clone() };
    // Ours: 0 counts as too low an amount and gets that reply; no recording or transcript enters 0.
    prompt.action = {
      acceptsZero: true,
      execute: (entered) => {
        if (taxPrompts.get(player) !== prompt) return;
        taxPrompts.delete(player);
        player.setEnteredAmountAction(null);
        if (!player.isRegistered?.() || player.getHitpoints() <= 0 || !player.getLocation().equals(prompt.at)
          || stageOf(player) !== STAGE_WINDOW_TAX || windowTaxPaid(player, flag)) return;
        taxEntered.set(player, Math.max(0, Math.floor(Number(entered) || 0)));
        startTranscript(api, player, npcId, PAGE, variant, (steps) => {
          const own = npcId === HRING_HRING ? hringsWords(steps) : COMMA_PAYERS.has(npcId) ? withComma(steps) : steps;
          const at = own.findIndex((step) => step.type === "condition");
          return at < 0 ? own : own.slice(at);
        }, npc ?? null);
      },
    };
    taxPrompts.set(player, prompt);
    player.setEnteredAmountAction(prompt.action);
    player.getPacketSender().sendEnterAmountPrompt("Enter amount:");
  }

  function clearTaxPrompt({ player } = {}) {
    const prompt = player ? taxPrompts.get(player) : null;
    if (!prompt) return;
    taxPrompts.delete(player);
    if (player.getEnteredAmountAction?.() === prompt.action) player.setEnteredAmountAction(null);
  }

  /**
   * Tax merchants: NpcDialogues' default for an indexed NPC
   * is the first variant on "The Fremennik Isles" page, so this Talk-to hook
   * plays their own-page dialogue instead when the round selector has no quest
   * variant to offer.
   */
  function handleSpecialTalk(event) {
    const { player, npcId } = event;
    const option = event.definition?.getActions?.()[event.clickType - 1];
    if (option !== "Talk-to") return;
    if (DOCK_MENUS.has(npcId)) {
      const variant = MORD_IDS.has(npcId) ? mordVariant(player, npcId) : mariaVariant(player, npcId);
      if (talkWithDockMenu(player, event.npc, npcId, variant)) event.handled = true;
      return;
    }
    if (!TAX_NPC_IDS.has(npcId) || npcId === ERIC) return;
    if (taxVariant(player, npcId)) return; // the variant selector owns this stage
    const stage = stageOf(player);
    if (npcId === HRING_HRING && stage === STAGE_WINDOW_TAX) {
      event.handled = true;
      startTranscript(api, player, npcId, PAGE, WINDOW_TAX_VARIANTS.get(RAUM_URDA_STEIN).variant, hringsWords);
      return;
    }
    let page;
    let variant;
    if (npcId === KEEPA_KETTILON) {
      page = "Keepa Kettilon";
      variant = quest.isComplete(player)
        ? "standard-dialogue-after-completing-the-fremennik-isles"
        : "standard-dialogue-during-the-fremennik-isles";
    } else if (npcId === VANLIGGA_GASTFRIHET) {
      page = "Vanligga Gastfrihet";
      variant = quest.isComplete(player)
        ? "standard-dialogue-after-completing-the-fremennik-isles"
        : "standard-dialogue-during-the-dwarves-visit-in-the-fremennik-isles";
    } else if (npcId === BRENDT || npcId === GRUNDT) {
      page = npcId === BRENDT ? "Brendt" : "Grundt";
      variant = stage >= STAGE_ORES_DELIVERED
        ? "standard-dialogue-after-delivering-their-ore-during-the-fremennik-isles"
        : "standard-dialogue-before-delivering-their-ore-during-the-fremennik-isles";
    } else {
      page = npcId === HRING_HRING ? "Hring Hring"
        : npcId === FLOSI_DALKSSON ? "Flosi Dalksson"
        : npcId === RAUM_URDA_STEIN ? "Raum Urda-Stein"
        : "Skuli Myrka";
      variant = "standard-dialogue-after-completing-the-fremennik-isles";
    }
    event.handled = true;
    startTranscript(api, player, npcId, page, variant);
  }

  // ==========================================================================
  // Prose condition answers
  // ==========================================================================

  function answerCondition(event) {
    const { player, stepId } = event;
    switch (stepId) {
      // Pre/post-quest flavour guards.
      case "pEn5t-":
      case "Ihp3aT":
        return stageOf(player) === 0;
      case "0rRl59":
      case "CHFIjB":
        return stageOf(player) >= STAGE_STARTED;
      // Tuna and ore hand-ins.
      case "KDJ7LL":
        return !hasItem(player, RAW_TUNA);
      case "Aa7pB6":
      case "wJcHc0":
        return !hasTaskOres(player);
      case "NseFrF":
        return false; // noted ores are counted by the unnoted branch
      case "nKdzca":
        return hasTaskOres(player);
      // Jester outfit and hands.
      case "JEjU1i":
      case "CrpWLp":
      case "mCwnq6":
      case "1BjIWa":
      case "5iTF6h":
      case "PKLYSc":
        return !jesterWorn(player);
      case "O3J1XZ":
      case "D1TxsH":
      case "a-jUlK":
      case "rsXsfL":
      case "6vCR1K":
      case "gLn0VV":
      case "lbdY6-":
      case "MUf_hf":
        return jesterWorn(player);
      case "UyCdVb":
      case "a7ZgpO":
        return !jesterWorn(player) || !handsFree(player);
      case "oMZvSG":
      case "4zwUdT":
        return jesterWorn(player) && handsFree(player);
      case "Jn9dc7":
        return !handsFree(player);
      case "PPEKkE":
        return handsFree(player);
      // Performances: "first" until one of that mission's has gone well.
      case "MAaagt":
        return performanceCount(player) === 0;
      case "XA0BKe":
        return performanceCount(player) >= 1;
      case "vbhvWF":
        return !hasFlag(player, MISSION2_ATTRIBUTE, 2);
      case "oaDAxB":
        return hasFlag(player, MISSION2_ATTRIBUTE, 2) !== 0;
      // Slug's quizzes.
      case "NBJO9v":
        return hasFlag(player, QUIZ1_ATTRIBUTE, 1) !== 0;
      case "ijpsrW":
        return !hasFlag(player, QUIZ1_ATTRIBUTE, 1);
      case "tYygYD":
        return hasFlag(player, QUIZ2_ATTRIBUTE, 1) !== 0;
      case "287ies":
        return !hasFlag(player, QUIZ2_ATTRIBUTE, 1);
      // Burgher's trust / rope task.
      case "kakqfB":
        return stageOf(player) === STAGE_PERFORMED;
      case "OXI8pU":
        return stageOf(player) >= STAGE_SPY_REPORTED;
      case "m_yatk":
        return !hasItem(player, ROPE, 8) && !hasBankedRopes(player) && !hasNotedRopes(player);
      case "Qj6hNK":
        return !hasItem(player, ROPE, 8) && hasBankedRopes(player);
      case "uP2k1l":
        return !hasItem(player, ROPE, 8) && hasNotedRopes(player);
      case "6F5gJ8":
        return hasItem(player, ROPE, 8);
      // Split logs and inventory space. The two greeting branches have no
      // "continues" marker, so answering either true would win the run and drop
      // the hand-in clauses below them.
      case "YFprXs":
      case "_9rRGH":
        return false;
      case "0Xwlzn":
        return !hasItem(player, SPLIT_LOG, 8);
      case "mbbV8v":
        return hasItem(player, SPLIT_LOG, 8);
      // Full / free inventory pairs (all of them).
      case "bt6eVE":
      case "Zt6EoJ":
        return !canReceiveRopeReward(player);
      case "BZnaLO":
      case "vq3AEQ":
      case "jMiinL":
      case "GCHRv5":
      case "nOYHTU":
      case "NfJoRW":
      case "nLcM2V":
      case "L-f5Z-":
        return isFull(player);
      case "betCeN":
      case "bOd05N":
        return canReceiveRopeReward(player);
      case "5K-AD4":
      case "44rIyz":
      case "UlKKWs":
      case "z0HNXe":
      case "IlGs38":
      case "vqsAhz":
      case "eSUzAi":
      case "2S1YkU":
        return !isFull(player);
      // Window tax amount entries, judged against what was typed at the prompt
      // (the payer's "how much" line always opens it before these branches).
      case "q_p22M":
      case "9vmJbL":
      case "AA2I5B":
      case "736YVn":
      case "W8BZBc": {
        return taxEntered.get(player) === (WINDOW_TAX_DUE.get(event.npcId) ?? -1);
      }
      case "Wyf_Jl":
      case "bckxrK":
      case "_musjU":
      case "xEmceu":
      case "-LQCx1":
        return taxEntered.has(player) && taxEntered.get(player) < (WINDOW_TAX_DUE.get(event.npcId) ?? -1);
      case "bY8ffg":
      case "H3s5Mf":
      case "A9sUuM":
      case "AJC842":
      case "sRfY49":
        return taxEntered.has(player) && taxEntered.get(player) > (WINDOW_TAX_DUE.get(event.npcId) ?? -1);
      // Asked once the coins are gone: whoever has just paid for her is not short of them.
      case "lkRiBG":
        return !paidForVanligga.has(player) && !hasItem(player, COINS, 5000);
      case "i5eQrG":
        return paidForVanligga.has(player) || hasItem(player, COINS, 5000);
      case "J1kYcm":
        return !hasItem(player, COINS, 5000);
      case "jPVtKK":
        return hasItem(player, COINS, 5000);
      case "0wQ3r_":
        return hasFlag(player, VANLIGGA_ATTRIBUTE, 1) !== 0;
      case "dGMcQh":
        return hasFlag(player, VANLIGGA_ATTRIBUTE, 2) !== 0;
      // Decree.
      case "BsZ_-S":
        return hasItem(player, ROYAL_DECREE);
      case "gEgCmn":
        return !hasItem(player, ROYAL_DECREE);
      case "R7FqIP":
        return !hasItem(player, ROYAL_DECREE);
      case "xcVcnH":
        return hasItem(player, ROYAL_DECREE);
      // Yakhide curing and crafting.
      case CURING_NO_HIDES_ID:
        return !hasItem(player, YAK_HIDE);
      case CURING_TOO_POOR_ID:
      case CURING_ID:
      case "lzWMaS": {
        const hides = player.getInventory().getAmount(YAK_HIDE);
        const canPay = player.getInventory().getAmount(COINS) >= hides * CURING_PRICE;
        return stepId === CURING_ID ? hides > 0 && canPay : !canPay;
      }
      case "FPmCig":
        return yakHideCraftingLevel(player) < 43;
      case "i-PloP":
        return yakHideCraftingLevel(player) < 46;
      case "pYRUcM":
      case "PreHMM":
        return false;
      case "gIFdLS":
        return !hasItem(player, THREAD);
      case "x7_Wwx":
        return hasItem(player, CURED_YAK_HIDE) && !hasItem(player, CURED_YAK_HIDE, 2);
      case "KtQjLp":
        return hasItem(player, CURED_YAK_HIDE, 2)
          && hasItem(player, THREAD)
          && !hasItem(player, YAK_HIDE_BODY)
          && yakHideCraftingLevel(player) >= 46;
      case "FfydyU":
        return hasItem(player, CURED_YAK_HIDE)
          && hasItem(player, THREAD)
          && !hasItem(player, YAK_HIDE_LEGS)
          && yakHideCraftingLevel(player) >= 43;
      // Troll King.
      case "75_TlB":
        return !hasItem(player, TROLL_HEAD) && !headGiven(player);
      case "M7cMyx":
        return hasItem(player, TROLL_HEAD) || headGiven(player);
      // Post-quest helm.
      case "nZc9RC":
        return !hasItem(player, HELM_OF_NEITIZNOT);
      case "Rvj2pC":
        return hasItem(player, HELM_OF_NEITIZNOT);
      case "MQWKLI":
        return !hasItem(player, COINS, 50000);
      case "H8zpqG":
        return true;
      case "ljfnvX":
        return false;
      default:
        return null;
    }
  }

  // ==========================================================================
  // Transcript hook / choice / action handling
  // ==========================================================================

  /** Wiki: 40 Agility, 20 Construction and The Fremennik Trials. */
  const REQUIRED_SKILLS = [
    { skill: Skill.AGILITY, level: 40, label: "Agility" },
    { skill: Skill.CONSTRUCTION, level: 20, label: "Construction" },
  ];
  const REQUIRED_QUEST_KEY = "fremennik_trials";
  const REQUIRED_QUEST_NAME = "The Fremennik Trials";

  function questIsComplete(player, key) {
    const request = { player, key, complete: undefined };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function meetsStartRequirements(player) {
    return (
      missingSkillRequirements(player).length === 0 && questIsComplete(player, REQUIRED_QUEST_KEY)
    );
  }

  function notifyStartRequirements(player) {
    notifySkillRequirements(player);
    if (!questIsComplete(player, REQUIRED_QUEST_KEY)) {
      player.sendMessage(`You must complete ${REQUIRED_QUEST_NAME} to start this quest.`);
    }
  }

  function missingSkillRequirements(player) {
    const skills = player.getSkillManager();
    return REQUIRED_SKILLS.filter((requirement) => skills.getMaxLevel(requirement.skill) < requirement.level);
  }

  function notifySkillRequirements(player) {
    for (const requirement of missingSkillRequirements(player)) {
      player.sendMessage(
        `You need a ${requirement.label} level of at least ${requirement.level} to start this quest.`
      );
    }
  }

  function handleStartHook(event) {
    const { player, npcId, hook } = event;
    if (hook !== START_HOOK || !MORD_IDS.has(npcId)) return;
    if (stageOf(player) === 0) {
      if (!meetsStartRequirements(player)) {
        notifyStartRequirements(player);
        return;
      }
      setStage(player, STAGE_STARTED);
    }
  }

  /**
   * Why Mawnis can't sell a helm now, or null. Worked out on a copy of the inventory, as paying with
   * the whole stack frees its slot. Live offers a quantity menu whose cap matched the free slots in both
   * captures (RSProx 3027, 75), and no capture shows a full inventory. With too few coins live doesn't
   * offer the purchase at all (3027), nor does the post-quest transcript; his standard dialogue, which
   * Talk-to falls through to before the quest reaches him, does, so this refuses at the answer. Both
   * refusals are our wording.
   */
  function mawnisRefusal(player) {
    if (!hasItem(player, COINS, HELM_PRICE)) return "You don't have enough coins.";
    const plan = new Inventory(player).setItems(player.getInventory().getCopiedItems());
    plan.deleted(COINS, HELM_PRICE, false);
    return plan.getAddableAmount(new Item(HELM_OF_NEITIZNOT, 1)) < 1 ? "You don't have enough inventory space." : null;
  }

  function handleChoice(event) {
    const { player, npcId, option } = event;
    if (npcId === SLUG_HEMLIGSSEN) {
      if (option === "Free stuff please.") {
        setFlag(player, MISSION_ATTRIBUTE, 1);
        setStage(player, STAGE_JESTER_MISSION);
        return;
      }
      if (option === "Yes I have.") {
        player.setAttribute(QUIZ1_ATTRIBUTE, 1);
        publishTask(player); // with this answer; the second report's comes with Slug's next line (handleLine)
        return;
      }
      if (option === "Yes, I am.") {
        player.setAttribute(QUIZ2_ATTRIBUTE, 1);
        return;
      }
      if (WRONG_QUIZ1.has(option)) {
        player.setAttribute(QUIZ1_ATTRIBUTE, 0);
        return;
      }
      if (WRONG_QUIZ2.has(option)) {
        player.setAttribute(QUIZ2_ATTRIBUTE, 0);
        return;
      }
      return;
    }
    if (npcId === VANLIGGA_GASTFRIHET) {
      paidForVanligga.delete(player);
      if (option === "I suppose I could pay the tax for you." && hasItem(player, COINS, 5000)) {
        if (!payForVanligga(player)) event.end = true;
        return;
      }
      if (option === "Do you know what? I'll give you a refund." && hasItem(player, COINS, 5000)) {
        player.getInventory().deleteNumber(COINS, 5000);
        setFlag(player, VANLIGGA_ATTRIBUTE, 4);
        return;
      }
      return;
    }
    if (THAKKRAD_IDS.has(npcId)) {
      const cureAll = option === "Cure all my hides.";
      const cureOne = option === "Cure one hide.";
      if (!cureAll && !cureOne) return;
      const held = player.getInventory().getAmount(YAK_HIDE);
      const count = cureAll ? held : Math.min(1, held);
      if (count <= 0 || player.getInventory().getAmount(COINS) < count * CURING_PRICE) {
        player.sendMessage("You don't have enough gold to pay me!");
        return;
      }
      player.getInventory().deleteNumber(COINS, count * CURING_PRICE);
      player.getInventory().deleteNumber(YAK_HIDE, count);
      player.getInventory().adds(CURED_YAK_HIDE, count);
      return;
    }
    if (MAWNIS_IDS.has(npcId) && option === "Very well, I accept.") {
      // Ends the transcript on a refusal, so "The Burgher hands you his helm." doesn't play.
      const refusal = mawnisRefusal(player);
      if (refusal) {
        player.sendMessage(refusal);
        event.end = true;
        return;
      }
      player.getInventory().deleteNumber(COINS, HELM_PRICE);
      player.getInventory().adds(HELM_OF_NEITIZNOT, 1);
    }
  }

  function handleAction(event) {
    const { player, stepId } = event;
    switch (stepId) {
      // Tuna.
      case "Py3jqy":
        if (hasItem(player, RAW_TUNA)) player.getInventory().deleteNumber(RAW_TUNA, 1);
        setStage(player, STAGE_ORE_TASK);
        return;
      // Ores.
      // Wiki Transcript:The Fremennik Isles: both are {{tbox}} message boxes, the coins one with the
      // coins picture. The blanks fill the event's own text: the step is the shared transcript, so
      // writing it would show the first player's tier to everyone after.
      case "-UQEZy":
        if (stageOf(player) !== STAGE_ORE_TASK || !hasTaskOres(player)) {
          event.handled = true;
          event.end = true;
          return;
        }
        takeTaskOres(player);
        event.text = fillText(player, event.text);
        event.box = { statement: true };
        // The coins come with this box and the stage (rsprox 243/970784 t2778), before the box that shows them.
        addCoins(player, ORE_REWARD_COINS);
        setStage(player, STAGE_ORES_DELIVERED);
        return;
      case "02jNR_":
        event.text = fillText(player, event.text);
        event.box = { items: [COINS] };
        return;
      // Jester and spies.
      case "U8RN0U":
        addCoins(player, 2500);
        player.setAttribute(QUIZ1_ATTRIBUTE, 1);
        setStage(player, STAGE_SPY_REPORTED);
        return;
      case "30yZzw":
        return; // the rope is shown, not taken
      case "UmIVU3":
      case "2yLVYG":
        if (!ropeAudienceCurrent(event) || !hasItem(player, ROPE, 8) || !canReceiveRopeReward(player)) {
          event.end = true;
          return;
        }
        addCoins(player, 1000);
        setStage(player, STAGE_ROPES_DELIVERED);
        return;
      case "ainyGK":
        // The logs stay with the player, for the repairs (https://www.youtube.com/watch?v=lN7lmxbMYfQ, 9:25-9:30).
        addCoins(player, 1500);
        setStage(player, STAGE_LOGS_DELIVERED);
        return;
      case "E92sz8":
        addCoins(player, 1500);
        setStage(player, STAGE_BRIDGES_REPAIRED);
        return;
      // Tax bag.
      case "zzHRAm":
      case "ch4UEV":
        event.box = { statement: true }; // t4824, t4874
        return;
      case "nXQjiN":
        event.box = { items: [EMPTY_TAX_BAG] };
        return;
      // The stage comes with the box (t4904), the bag once it is continued (t4908).
      case "lpQ4Zf":
        setStage(player, STAGE_WINDOW_TAX);
        event.box = { items: [EMPTY_TAX_BAG] };
        event.after = () => {
          if (!hasTaxBag(player)) player.getInventory().adds(EMPTY_TAX_BAG, 1);
        };
        return;
      case "x3P562":
        collectTax(player, 5000, WINDOW_TAXES_ATTRIBUTE, TAX_FLAG_FLOSI, event);
        return;
      case "dskV53":
        collectTax(player, 5000, WINDOW_TAXES_ATTRIBUTE, TAX_FLAG_KEEPA, event);
        return;
      case "wsGFGs":
        if (collectTax(player, 5000, WINDOW_TAXES_ATTRIBUTE, TAX_FLAG_VANLIGGA, event)) player.setAttribute(VANLIGGA_ATTRIBUTE, 1);
        return;
      case "IErB7_":
        collectTax(player, 6000, WINDOW_TAXES_ATTRIBUTE, TAX_FLAG_SKULI, event);
        return;
      case "DKkzB0":
        collectTax(player, 8000, WINDOW_TAXES_ATTRIBUTE, TAX_FLAG_RAUM, event);
        return;
      // Each round is handed in a few lines after its box: handInTaxes.
      case "oe4mzP":
      case "IH9HCp":
        event.box = taxBagBox(player);
        return;
      case "Co4EZV":
        collectTax(player, 1000, BEARD_TAXES_ATTRIBUTE, TAX_FLAG_RAUM, event);
        return;
      case "ShJjk0":
        collectTax(player, 1000, BEARD_TAXES_ATTRIBUTE, TAX_FLAG_FLOSI, event);
        return;
      case "aMe04V":
        collectTax(player, 1000, BEARD_TAXES_ATTRIBUTE, TAX_FLAG_HRING, event);
        return;
      case "5OtiAA":
        collectTax(player, 1000, BEARD_TAXES_ATTRIBUTE, TAX_FLAG_SKULI, event);
        return;
      case "5DLiYu":
        collectTax(player, 1000, BEARD_TAXES_ATTRIBUTE, TAX_FLAG_KEEPA, event);
        return;
      case "UIFAyO":
        player.getInventory().adds(CABBAGE, 1);
        return;
      // Second jestering.
      case "7xNGn6":
        addCoins(player, 2500);
        setStage(player, STAGE_JESTER_AGAIN);
        return;
      case "Vwm25f":
      case "Rp1aB3":
        if (!isFull(player)) player.getInventory().adds(ROYAL_DECREE, 1);
        setStage(player, STAGE_DECREE);
        return;
      // Rites.
      case "7DEjT7":
        if (hasItem(player, ROYAL_DECREE)) player.getInventory().deleteNumber(ROYAL_DECREE, 1);
        setStage(player, STAGE_DECREE_DELIVERED);
        return;
      // Bork's supplies.
      case "1eVvoF":
        claimBorkSupply(player, BORK_FOOD, TUNA, borkRoll(BORK_TUNA));
        return;
      case "eJNB7e":
        claimBorkSupply(player, BORK_STRENGTH, STRENGTH_POTION_4, borkRoll(BORK_POTIONS));
        return;
      case "eCZJLI":
        claimBorkSupply(player, BORK_PRAYER, PRAYER_POTION_3, borkRoll(BORK_POTIONS));
        return;
      case "57Z66s":
        if (stageOf(player) >= STAGE_CHAMPION && stageOf(player) < STAGE_TEN_TROLLS) {
          setStage(player, STAGE_TEN_TROLLS);
        }
        return;
      // {{mes}} game messages; the transcript writes the count as a bare "X".
      case "3CHUQU":
      case "m4TmXs":
        event.handled = true;
        player.sendMessage(fillText(player, event.text).replace(/\bX\b/, String(Math.max(0, 10 - trollKills(player)))));
        return;
      // Head and completion.
      case "xq4Jp-":
        if (hasItem(player, TROLL_HEAD)) player.getInventory().deleteNumber(TROLL_HEAD, 1);
        player.setAttribute(HEAD_GIVEN_ATTRIBUTE, 1);
        publishStage(player);
        return;
      case "fWsiWT":
        event.handled = true;
        event.end = true;
        if (!quest.isComplete(player)) quest.complete(player);
        return;
      default:
        return;
    }
  }

  /** The NPCs whose lines carry this quest's blanks; "[amount]" is common to other pages. */
  // The cache names King Sorvott (npc 1897) "King Gjuki Sorvott IV"; the event's definition is the NPC talked to.
  const BLANK_SPEAKERS = new Set(["King Sorvott IV", "King Gjuki Sorvott IV", "Thorkel Silkbeard", "Mawnis Burowgar"]);
  const CATSPEAK_AMULET_IDS = new Set([
    ItemIdentifiers.CATSPEAK_AMULET,
    ItemIdentifiers.CATSPEAK_AMULET_E_,
    ItemIdentifiers.CATSPEAK_AMULET_2,
    ItemIdentifiers.CATSPEAK_AMULET_E__2,
  ]);

  // A stale conversation must not pay after leaving, dying, losing the ropes or advancing the quest.
  function ropeAudienceCurrent({ player, npc, npcId, pages }) {
    return MAWNIS_IDS.has(npcId)
      && pages?.some(page => page.page === PAGE && page.variants?.some(variant =>
        ["burgher-buddy-talking-to-mawnis-burowgar", "rope-gathering-rope-delivery"].includes(variant)))
      && stageOf(player) === STAGE_SPY_REPORTED
      && player.isRegistered() && !player.isDyingReturn() && player.getHitpoints() > 0
      && npc?.isRegistered() && !npc.isDyingFunction()
      && npc.getPrivateArea() === player.getPrivateArea()
      && npc.getLocation().getZ() === player.getLocation().getZ()
      && npc.getLocation().getDistance(player.getLocation()) <= 2;
  }

  const KING_TAKES_WINDOW_TAX = "return-to-jatizso-returning-with-the-window-taxes-talking-to-king-sorvott";
  const KING_TAKES_BEARD_TAX = "return-to-jatizso-returning-with-beard-taxes-talking-to-king-sorvott-or-thorkel";

  /** The player's line with which live moves the quest on: 210 at t5178, 230 and the bag gone at t5506. */
  function handInTaxes(player, variant, line) {
    if (variant === KING_TAKES_WINDOW_TAX && line === "What about moustaches?") {
      return () => {
        if (stageOf(player) === STAGE_WINDOW_TAX) setStage(player, STAGE_WINDOW_PAID);
      };
    }
    if (variant === KING_TAKES_BEARD_TAX && line.startsWith("Yes, I don't think your citizens would have coped")) {
      return () => {
        if (stageOf(player) !== STAGE_WINDOW_PAID) return;
        for (const itemId of TAX_BAG_IDS) {
          const amount = player.getInventory().getAmount(itemId);
          if (amount > 0) player.getInventory().deleteNumber(itemId, amount);
        }
        player.setAttribute(TAX_ATTRIBUTE, 0);
        setStage(player, STAGE_BEARD_PAID);
      };
    }
    return undefined;
  }

  function handleLine(event) {
    const { text } = event;
    const value = String(text ?? "");
    event.before = handInTaxes(event.player, event.playing?.variant, value) ?? event.before;
    // Flosi is told what he owes as the others are (t5446); the Wiki has the line for four of the five.
    if (event.npcId === FLOSI_DALKSSON && event.playing?.variant === BEARD_TAX_VARIANTS.get(FLOSI_DALKSSON).variant
      && value === "This time the King has decided to tax facial hair!") {
      event.steps = [{ player: "According to my books, you owe 1000gp!" }];
    }
    // Stage 7 begins at Slug, before this audience. Record the request only when the player
    // continues past Thakkrad's actual instruction, retaining the first/pre-brought-rope audience.
    if (event.pages?.some(page => page.page === PAGE && page.variants?.includes("burgher-buddy-talking-to-mawnis-burowgar"))
        && event.step?.speaker === "Thakkrad Sigmundson"
        && event.step.text === "The bridges to the troll islands need repairing if we are to send a party over. First of all, we will need eight lengths of rope; maybe [Fremennik name] could assist me with this.") {
      event.after = () => {
        if (!ropeAudienceCurrent(event)) return;
        event.player.setAttribute(ROPE_REQUESTED_ATTRIBUTE, 1);
        publishStage(event.player);
      };
    }
    if (event.step?.speaker_ids?.includes(NpcIdentifiers.HRH_HRAFN)) {
      const translation = value.match(/^(.*?)\s+\((.+)\)$/);
      if (translation) {
        const ability = { player: event.player, understands: false };
        api.emitCustomEvent("catspeak:can-understand", ability);
        const understands = CATSPEAK_AMULET_IDS.has(equipped(event.player, Equipment.AMULET_SLOT))
          || ability.understands;
        event.text = understands ? translation[2] : translation[1];
      }
      return;
    }
    if (value.startsWith(SECOND_REPORT_LINE)) event.before = () => publishTask(event.player);
    // The Window Tax payer's "how much" line is where live asks for the amount:
    // continuing past it closes the talk and opens the entry prompt instead.
    if (stageOf(event.player) === STAGE_WINDOW_TAX
      && WINDOW_TAX_DUE.has(event.npcId)
      && WINDOW_PAY_VARIANTS.has(event.playing?.variant)
      && /how much/i.test(value)) {
      const { player, npc, npcId } = event;
      const variant = event.playing.variant;
      event.after = () => {
        if (stageOf(player) === STAGE_WINDOW_TAX) askTaxAmount(player, npc, npcId, variant);
      };
    }
    if (!BLANK_SPEAKERS.has(event.definition?.getName?.())) return;
    if (
      value.includes("[six/seven/eight]") ||
      value.includes("[tin/coal/mithril]") ||
      value.includes("[amount]") ||
      value.includes("[X]") ||
      value.includes("[number]")
    ) {
      event.text = fillText(event.player, value);
    }
    // Thorkel's "continue" has no stored target. The King's variant holds the boxes that take the ore.
    if (
      event.playing?.variant === "starting-off-ore-delivery-talking-to-thorkel" &&
      value.includes("Please reward this") &&
      stageOf(event.player) === STAGE_ORE_TASK
    ) {
      event.after = () => {
        startTranscript(
          api,
          event.player,
          KING_GJUKI_SORVOTT_IV,
          PAGE,
          "starting-off-ore-delivery-talking-to-king-sorvott-iv",
          (steps) => {
            const at = steps.findIndex((step) => step.id === "-UQEZy");
            return at < 0 ? [] : steps.slice(at);
          },
        );
      };
    }
  }

  // ==========================================================================
  // Object interactions
  // ==========================================================================

  function objectOption(event) {
    const actions = event.definition?.getActions?.() ?? [];
    return actions[event.clickType - 1] ?? "";
  }

  const JESTER_PIECES = [JESTER_HAT, JESTER_TOP, JESTER_TIGHTS, JESTER_BOOTS];
  const JESTER_CHEST_OPEN = 21300; // fris_chest_open
  const JESTER_CHEST_CLOSE_TICKS = 9; // rsprox 3027 t3783-3792, t4200-4209: the open chest closes nine ticks after the last take
  const JESTER_PIECE_TEXT = new Map([
    [JESTER_HAT, ["Take the jester's hat.", "You take the jester's hat. It's pointy."]],
    [JESTER_TOP, ["Take the jester's top.", "You take the jester's top. It's top."]],
    [JESTER_TIGHTS, ["Take the jester's tights.", "You take the jester's tights. They're tight."]],
    [JESTER_BOOTS, ["Take the jester's boots.", "You take the jester's boots. They're, err, booty!"]],
  ]);
  const jesterChests = new WeakMap();

  /** A piece carried, worn or banked is owned, so the chest doesn't give it again; a bank placeholder is not the piece. */
  function missingJesterPieces(player) {
    return JESTER_PIECES.filter((id) => !api.core.Bank.owns(player, id));
  }

  /**
   * Swap the chest scenery in place (the recorded loc change). Every swap to the open form
   * (re)starts the nine-tick close on the chest itself, not the player: live shuts it nine ticks
   * after it was last shown open whatever the player does next (243/970784 t3022-3031 box still up;
   * 231/3027 t3923 menu still up), so walking away or logging out cannot leave it open for everyone.
   */
  function replaceJesterChest(player, object, newId) {
    if (!(object instanceof GameObject)) return;
    const previous = jesterChests.get(player);
    const location = object.getLocation();
    const replacement = new GameObject(newId, new Location(location.getX(), location.getY(), location.getZ()), object.getType(), object.getFace(), object.getPrivateArea() ?? null);
    ObjectManager.deregister(object, true);
    ObjectManager.register(replacement, true);
    jesterChests.set(player, replacement);
    if (newId === JESTER_CHEST_OPEN) {
      const { CountdownTask, TaskManager } = api.core;
      if (previous && previous !== replacement) TaskManager.cancelTasks(previous);
      TaskManager.cancelTasks(replacement);
      TaskManager.submit(new CountdownTask(replacement, JESTER_CHEST_CLOSE_TICKS, () => {
        if (jesterChests.get(player) === replacement) replaceJesterChest(player, replacement, JESTER_CHEST);
      }));
    }
  }

  /** One piece from the open chest (rsprox 3027): its own item box, then the chest's next word. A pick only acts while still beside the chest and still lacking the piece. */
  function takeJesterPiece(player, pieceId) {
    const chestLocation = jesterChests.get(player)?.getLocation?.();
    if (chestLocation && !player.getLocation().isWithinDistance(chestLocation, 2)) return;
    if (!missingJesterPieces(player).includes(pieceId)) return;
    if ((player.getInventory().getFreeSlots?.() ?? 1) < 1) {
      player.sendMessage("You have no space in your bag.");
      return;
    }
    player.getInventory().adds(pieceId, 1);
    setFlag(player, CHEST_ATTRIBUTE, 1);
    const { DialogueChainBuilder, ItemStatementDialogue, ActionDialogue } = api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder()
      .add(new ItemStatementDialogue(0, pieceId, JESTER_PIECE_TEXT.get(pieceId)?.[1]))
      .add(new ActionDialogue(1, { execute() { afterJesterTake(player); } })));
  }

  /** After a take's box: the next piece straight away if one remains, the menu if several do, the full pack refused, the chest shut nine ticks after the last word (rsprox 3027 t3780-3792, t4552-4557, t4200-4209). */
  function afterJesterTake(player) {
    if (!player.isRegistered() || player.getHitpoints() <= 0) return;
    replaceJesterChest(player, jesterChests.get(player), JESTER_CHEST_OPEN);
    const missing = missingJesterPieces(player);
    if (missing.length && (player.getInventory().getFreeSlots?.() ?? 1) < 1) {
      player.sendMessage("You have no space in your bag.");
      return;
    }
    if (!missing.length) {
      player.sendMessage("I have the complete jester's costume.");
      return;
    }
    if (missing.length === 1) {
      takeJesterPiece(player, missing[0]);
      return;
    }
    offerJesterPieces(player, missing);
  }

  function offerJesterPieces(player, missing) {
    const pairs = [];
    for (const id of missing) pairs.push(JESTER_PIECE_TEXT.get(id)[0], () => takeJesterPiece(player, id));
    api.sendMultiChatboxPrompt(player, "Select an option", ...pairs);
  }

  function openJesterChest(event) {
    const { player } = event;
    event.handled = true;
    if (stageOf(player) < STAGE_ORES_DELIVERED) {
      player.sendMessage("You should speak to the King before rummaging through his chest.");
      return;
    }
    jesterChests.set(player, event.object);
    replaceJesterChest(player, event.object, JESTER_CHEST_OPEN);
    player.getPacketSender().sendSoundEffect(52, 1, 0, 0);
    const missing = missingJesterPieces(player);
    if (!missing.length) {
      player.sendMessage("I have the complete jester's costume.");
      return;
    }
    if (missing.length === 1) {
      takeJesterPiece(player, missing[0]);
      return;
    }
    offerJesterPieces(player, missing);
  }

  const bridges = createBridges(api, {
    repaired: bridgesRepaired,
    // A quest started over while a repair plays keeps its broken bridges.
    setRepaired: (player, bit) => { if (stageOf(player) >= STAGE_STARTED) setFlag(player, BRIDGES_ATTRIBUTE, bit); },
  });

  /** The two bridges Thakkrad wants repaired. A repaired one is crossed as the Agility shortcut it is. */
  function handleBridge(event, bridge) {
    const { player, objectId } = event;
    const option = objectOption(event);
    const repaired = (bridgesRepaired(player) & bridge.bit) !== 0;
    if (option !== "Repair" && (option !== "Walk-across" || repaired)) return;
    event.handled = true;
    if (repaired) {
      play(player, BORK_SIGMUNDSON, "bridge-building-repairing-the-bridges-trying-to-repair-a-fixed-bridge");
      return;
    }
    if (option !== "Repair" || stageOf(player) < STAGE_LOGS_DELIVERED) {
      play(player, BORK_SIGMUNDSON, "rope-gathering-trying-to-repair-or-cross-the-bridges-early");
      return;
    }
    const refusal = bridges.refusal(player);
    if (refusal) player.sendMessage(refusal);
    else bridges.repair(player, bridge, objectId);
  }

  /** A started-over quest's bridges are broken again; any other jump of the stage shows what it implies. */
  function handleStageChanged({ player, key, stage }) {
    if (key !== quest?.key) return;
    if (stage < STAGE_STARTED) player.setAttribute(BRIDGES_ATTRIBUTE, 0);
    bridges.sync(player);
    publishTask(player);
    publishTaxes(player);
  }

  /** Once the quest is done the bridge is crossed as its Agility shortcut. */
  function crossRuniteBridge(event) {
    if (quest.isComplete(event.player)) return;
    event.handled = true;
    play(event.player, BORK_SIGMUNDSON, "bridge-building-repairing-the-bridges-trying-to-cross-bridge-to-runite-rock");
  }

  function enterCave(event, east) {
    const { player } = event;
    event.handled = true;
    if (!east) {
      // After the quest the caves are entered by the western entrance (rsprox 3026: click
      // t1682, teleport to (2420,10279,1) at t1690; Wiki, Ice Troll Caves). The middle cave
      // keeps the refusal below.
      if (event.objectId === WEST_CAVE && quest.isComplete(player)) {
        // The arrival tick carries the line and synth 860 with the move (rsprox 3026 t1690);
        // the walk-up is the engine's approach, so the handler tick is the arrival tick.
        player.sendMessage("You climb down some crudely-hewn steps.");
        player.getPacketSender().sendSoundEffect(860, 1, 0, 0);
        player.moveTo(new Location(2420, 10279, 1));
        return;
      }
      play(player, BORK_SIGMUNDSON, "bridge-building-after-learning-about-mawnis-plans-trying-to-enter-the-western-or-middle-troll-caves");
      return;
    }
    if (stageOf(player) < STAGE_CHAMPION) {
      play(player, BORK_SIGMUNDSON, "bridge-building-after-learning-about-mawnis-plans-trying-to-enter-the-eastern-troll-caves");
      return;
    }
    caveEntry.enter(player);
  }

  function spinYakHair(event) {
    const { player } = event;
    if (!hasItem(player, HAIR)) return;
    event.handled = true;
    if (player.getSkillManager().getMaxLevel(Skill.CRAFTING) < 30) {
      player.sendMessage("You need a Crafting level of 30 to spin yak hair into rope.");
      return;
    }
    const amount = player.getInventory().getAmount(HAIR);
    player.getInventory().deleteNumber(HAIR, amount);
    player.getInventory().adds(ROPE, amount);
    player.sendMessage("You spin the yak hair into rope.");
  }

  /**
   * The stump's "Neitiznot shield" choice ("woodcutting:stump-shield" from
   * skills/woodcutting/SplitLogs.Woodcutting.js, which also splits the logs).
   */
  const SHIELD_WOODCUTTING_LEVEL = 56;
  const SHIELD_CRAFTING_XP = 34;
  const SHIELD_SOUND = 2101;

  function makeNeitiznotShield(request) {
    const { player } = request;
    if (stageOf(player) < STAGE_ARMOUR_DONE) return;
    const inventory = player.getInventory();
    const available = () => Math.min(Math.floor(inventory.getAmount(ARCTIC_PINE_LOGS) / 2),
      inventory.getAmount(ROPE), inventory.getAmount(BRONZE_NAILS));
    if (available() < 1 || !hasItem(player, HAMMER)) return;
    request.handled = true;
    const canMake = () => stageOf(player) >= STAGE_ARMOUR_DONE && available() > 0 &&
      hasItem(player, HAMMER) && player.getSkillManager().getCurrentLevel(Skill.WOODCUTTING) >= SHIELD_WOODCUTTING_LEVEL;
    request.start(Math.min(request.amount, available()), canMake, () => {
      inventory.deleteNumber(ARCTIC_PINE_LOGS, 2);
      inventory.deleteNumber(ROPE, 1);
      inventory.deleteNumber(BRONZE_NAILS, 1);
      inventory.adds(NEITIZNOT_SHIELD, 1);
      player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, "You make a Neitiznot shield.");
      player.performAnimation(new api.core.Animation(api.core.CacheDefinitions.getSeqId("human_woodcrafting_hammer")));
      player.getPacketSender().sendSoundEffect(SHIELD_SOUND, 1, 0, 0);
      player.getSkillManager().addExperiences(Skill.CRAFTING, SHIELD_CRAFTING_XP);
      api.emitCustomEvent("fremennik-isles:shield-made", { player });
      return true;
    });
  }

  function handleObjectInteraction(event) {
    const { objectId } = event;
    if (objectId === JESTER_CHEST || objectId === JESTER_CHEST_OPEN) {
      const option = objectOption(event);
      if ((objectId === JESTER_CHEST && option === "Open") || (objectId === JESTER_CHEST_OPEN && option === "Search")) openJesterChest(event);
      return;
    }
    const bridge = bridges.at(objectId);
    if (bridge) {
      handleBridge(event, bridge);
      return;
    }
    if (RUNITE_BRIDGE_IDS.has(objectId)) {
      crossRuniteBridge(event);
      return;
    }
    if (kingEncounter.useBridge(event) || kingEncounter.decapitate(event)) {
      event.handled = true;
      return;
    }
    if (objectId === EAST_CAVE) {
      enterCave(event, true);
      return;
    }
    if (objectId === WEST_CAVE || objectId === MIDDLE_CAVE) {
      enterCave(event, false);
      return;
    }
    if (objectId === SPINNING_WHEEL) {
      spinYakHair(event);
    }
    if (objectId === IZSO_BELL && objectOption(event) === "Ring-bell") {
      // Ringing the warning bell (rsprox 3027 t5180, the tick after the click): everyone ignores it.
      // No animation or spotanim accompanies it in the capture. The bell is not quest content
      // (Wiki infobox: Quest: No), so ringing it at any stage says the same.
      event.handled = true;
      const { player } = event;
      player.sendMessage("You ring the warning bell, but everyone ignores it!");
      player.getPacketSender().sendSoundEffect(3385, 1, 0, 0);
    }
  }

  // ==========================================================================
  // Item and NPC interactions
  // ==========================================================================

  function handleItemOnNpc(event) {
    const { player, npcId, itemId } = event;
    if (npcId !== HRH_HRAFN || itemId !== RAW_TUNA) return;
    event.handled = true;
    player.getInventory().deleteNumber(RAW_TUNA, 1);
    play(player, npcId, "starting-off-tuna-delivery-giving-tuna-to-hrafn-directly-when-given-raw-tuna");
  }

  /** The yak-hide pieces in the menu's order (rsprox 227/90 tick 9167); sewn as leather by Leather.Crafting.js. */
  const YAK_HIDE_PIECES = [
    { itemId: YAK_HIDE_LEGS, needs: [[CURED_YAK_HIDE, 1]], level: 43, xp: YAK_HIDE_ARMOUR_XP, made: "yak-hide leg armour", label: "Yak hide leg armour" },
    { itemId: YAK_HIDE_BODY, needs: [[CURED_YAK_HIDE, 2]], level: 46, xp: YAK_HIDE_ARMOUR_XP, made: "yak-hide body armour", label: "Yak hide body armour" },
  ];

  /** A refusal the transcript gives in a message box, the thread one with the thread's picture. */
  function refusalBox(player, text, itemId) {
    const { DialogueChainBuilder, ItemStatementDialogue, StatementDialogue } = api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      itemId ? new ItemStatementDialogue(0, itemId, text) : new StatementDialogue(0, text)));
  }

  /** A needle on yak-hide: the make menu, or one of the transcript's refusals. Before the decree it is any other pair. */
  function handleItemOnItem(event) {
    const { player, usedItemId, usedWithItemId } = event;
    const hideOnNeedle = NEEDLES.includes(usedWithItemId);
    const [hideId, needleId] = hideOnNeedle ? [usedItemId, usedWithItemId] : [usedWithItemId, usedItemId];
    if (!NEEDLES.includes(needleId) || (hideId !== CURED_YAK_HIDE && hideId !== YAK_HIDE)) return;
    if (stageOf(player) < STAGE_DECREE_DELIVERED) return;
    event.handled = true;
    if (hideId === YAK_HIDE) {
      if (hideOnNeedle) player.sendMessage("You must cure this hide before you may fashion it into armour.");
      else refusalBox(player, "You need to cure this hide first.");
      return;
    }
    if (needleId === NEEDLE && !hasItem(player, THREAD)) {
      refusalBox(player, "You need some thread to make armour from yak hide.", THREAD);
      return;
    }
    if (yakHideCraftingLevel(player) < 43) {
      refusalBox(player, "You need a Crafting level of 43 to make armour from yak hide.");
      return;
    }
    api.emitCustomEvent("crafting:sew-menu", {
      player, needleId, recipes: YAK_HIDE_PIECES, maxAmount: player.getInventory().getAmount(CURED_YAK_HIDE),
      refuse: ({ itemId, level }) => {
        if (itemId !== YAK_HIDE_BODY) return false;
        if (yakHideCraftingLevel(player) < level) refusalBox(player, "You need a Crafting level of 46 to make yak-hide body armour.");
        else if (!hasItem(player, CURED_YAK_HIDE, 2)) player.sendMessage("You need 2 pieces of cured yak hide to make yak-hide body armour.");
        else return false;
        return true;
      },
    });
  }

  function handleItemAction(event) {
    const { player, itemId } = event;
    if (!TAX_BAG_IDS.has(itemId)) return;
    if (!String(event.option ?? "").startsWith("Check")) return;
    event.handled = true;
    player.sendMessage(`The bag contains ${taxAmount(player)} gold pieces.`);
  }

  function handleNpcDeath(event) {
    const { killer, npcId } = event;
    if (!killer) return;
    if (FRENZIED_TROLL_IDS.has(npcId)) {
      if (stageOf(killer) < STAGE_CHAMPION || quest.isComplete(killer)) return;
      const kills = trollKills(killer);
      if (kills >= 10) return;
      killer.setAttribute(TROLL_KILLS_ATTRIBUTE, kills + 1);
      publishTask(killer);
      if (kills + 1 >= 10) {
        setStage(killer, STAGE_TEN_TROLLS);
        killer.sendMessage("You have defeated enough trolls to attack the King.");
      }
      return;
    }
    if (npcId === ICE_TROLL_KING) kingEncounter.defeated(killer, event.npc);
  }

  // ==========================================================================
  // Journal and rewards
  // ==========================================================================

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>I helped Jatizso and Neitiznot settle their differences.</str>",
        "<str>I became Champion of Neitiznot and killed the Ice Troll King.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    const lines = [];
    if (stage >= STAGE_STARTED) {
      lines.push("<str>Mord Gunnars ferried me to the Fremennik Isles.</str>");
    }
    if (stage >= STAGE_TUNA_TASK) {
      lines.push("<str>King Gjuki Sorvott IV asked me to help him.</str>");
    }
    if (stage >= STAGE_ORE_TASK) {
      lines.push("<str>I fed HRH Hrafn raw tuna and was tasked with ores.</str>");
    }
    if (stage >= STAGE_ORES_DELIVERED) {
      lines.push("<str>I delivered the ores and the King explained his plan.</str>");
    }
    if (stage >= STAGE_JESTER_MISSION && stage < STAGE_PERFORMED) {
      lines.push("I should entertain Burgher Mawnis Burowgar in the jester costume,");
      lines.push("then report what I overheard to Slug Hemligssen.");
    }
    if (stage >= STAGE_PERFORMED && stage < STAGE_SPY_REPORTED) {
      lines.push("I should report to <col=800000>Slug Hemligssen</col> about the plans.");
    }
    if (stage >= STAGE_SPY_REPORTED && stage < STAGE_ROPES_DELIVERED) {
      lines.push("I should gather eight ropes and take them to Mawnis Burowgar.");
    }
    if (stage >= STAGE_ROPES_DELIVERED && stage < STAGE_LOGS_DELIVERED) {
      lines.push("I need eight split logs for Thakkrad's bridges.");
    }
    if (stage >= STAGE_LOGS_DELIVERED && stage < STAGE_BRIDGES_REPAIRED) {
      lines.push("I should repair the two broken bridges north of Neitiznot.");
    }
    if (stage >= STAGE_BRIDGES_REPAIRED && stage < STAGE_WINDOW_TAX) {
      lines.push("I should travel to Jatizso and find out what King Sorvott knows.");
    }
    if (stage === STAGE_WINDOW_TAX) {
      lines.push("I should collect the Window Tax from Jatizso's shopkeepers.");
    }
    if (stage === STAGE_WINDOW_PAID) {
      lines.push("I should collect the new Beard Tax from Jatizso's shopkeepers.");
    }
    if (stage === STAGE_BEARD_PAID) {
      lines.push("I should report back to <col=800000>Slug Hemligssen</col> again.");
    }
    if (stage === STAGE_JESTER_AGAIN) {
      lines.push("I should take the decree from King Sorvott to Mawnis Burowgar.");
    }
    if (stage >= STAGE_DECREE_DELIVERED && stage < STAGE_ARMOUR_DONE) {
      lines.push("Thakkrad is guiding my Fremennik warrior rites: I need yakhide armour.");
    }
    if (stage === STAGE_ARMOUR_DONE) {
      lines.push("I should make a Neitiznot shield at the woodcutting stump.");
    }
    if (stage >= STAGE_CHAMPION && stage < STAGE_HEAD_TAKEN) {
      lines.push("I am Champion of Neitiznot: I must slay 10 ice trolls in the eastern cave,");
      lines.push(`then defeat the Ice Troll King. Trolls killed: ${Math.min(10, trollKills(player))}/10.`);
    }
    if (stage >= STAGE_HEAD_TAKEN) {
      lines.push("I should take the Troll King's head to Mawnis Burowgar.");
    }
    if (lines.length > 0) return lines;
    return [
      "I can start this quest by talking to <col=800000>Mord Gunnars</col>",
      "at the northernmost dock in <col=800000>Rellekka</col>.",
    ];
  }

  const combatXpLeft = (player) => Number(player.getAttribute(COMBAT_XP_ATTRIBUTE)) || 0;

  /** The choice of a combat skill, while a lot is left. A menu closed without an answer keeps it for Mawnis. */
  function offerCombatXp(player) {
    const left = combatXpLeft(player);
    if (left < 1) return;
    const choices = [
      ["Attack", Skill.ATTACK],
      ["Strength", Skill.STRENGTH],
      ["Defence", Skill.DEFENCE],
      ["Hitpoints", Skill.HITPOINTS],
    ];
    const grant = (label, skill) => {
      if (combatXpLeft(player) !== left) return;
      player.setAttribute(COMBAT_XP_ATTRIBUTE, left - 1);
      player.getSkillManager().addExperiences(skill, 10000);
      player.sendMessage(`You are awarded 10,000 ${label} experience.`);
      offerCombatXp(player);
    };
    const pairs = [];
    for (const [label, skill] of choices) {
      pairs.push(label, () => grant(label, skill));
    }
    api.sendMultiChatboxPrompt(player, `Choose a combat skill (${3 - left} of 2)`, ...pairs);
  }

  function grantRewards(player, quest, options = {}) {
    const skills = player.getSkillManager();
    skills.addExperiences(Skill.CONSTRUCTION, 5000);
    skills.addExperiences(Skill.CRAFTING, 5000);
    skills.addExperiences(Skill.WOODCUTTING, 10000);
    // A completion without experience (a league's quest pack) offers no combat XP either.
    // `prompts: false` (::quest all): no choice pop-ups, so no combat XP either.
    if (options.experience === false || options.prompts === false) return;
    player.setAttribute(COMBAT_XP_ATTRIBUTE, 2);
    // The scroll first: a menu opened now would take the chatbox from its rating box. A player who walks off picks the
    // skills with Mawnis.
    if (options.scroll !== false) afterCompletionScroll(player, () => offerCombatXp(player));
  }

  // ==========================================================================
  // Registration
  // ==========================================================================

  api.persistAttribute(CHEST_ATTRIBUTE);
  api.persistAttribute(PERFORMANCES_ATTRIBUTE);
  api.persistAttribute(MISSION_ATTRIBUTE);
  api.persistAttribute(MISSION2_ATTRIBUTE);
  api.persistAttribute(ROPE_REQUESTED_ATTRIBUTE, 0);
  api.persistAttribute(QUIZ1_ATTRIBUTE);
  api.persistAttribute(QUIZ2_ATTRIBUTE);
  api.persistAttribute(BRIDGES_ATTRIBUTE);
  api.persistAttribute(TAX_ATTRIBUTE);
  api.persistAttribute(WINDOW_TAXES_ATTRIBUTE);
  api.persistAttribute(BEARD_TAXES_ATTRIBUTE);
  api.persistAttribute(VANLIGGA_ATTRIBUTE);
  api.persistAttribute(BORK_ATTRIBUTE);
  api.persistAttribute(TROLL_KILLS_ATTRIBUTE);
  api.persistAttribute(HEAD_GIVEN_ATTRIBUTE, 0);
  api.persistAttribute(COMBAT_XP_ATTRIBUTE, 0);
  const caveEntry = createCaveEntry(api, { trollKills, isOver: (player) => stageOf(player) > STAGE_CHAMPION, isComplete: (player) => quest.isComplete(player), onSeen: publishStage,
    onOpen: (player) => player.getPacketSender().sendVarbit(VARBIT_TASK, TROLLS_TO_KILL) });

  const jesterShow = createPerformance(api, { onSuccess: performed });

  quest = registerQuest(api, {
    combatNpcIds: () => [ICE_TROLL_KING],
    key: "the_fremennik_isles",
    name: "The Fremennik Isles",
    varpId: VARP_FREMENNIK_ISLES,
    varbitId: VARBIT_STAGE,
    varbitValue: stageWire,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    completionJingleId: 152,
    completionJingleLengthMs: 6325,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 125],
    rewardText: [
      "1 Quest Point",
      "10,000 Woodcutting XP",
      "5,000 Crafting XP",
      "5,000 Construction XP",
      "The Helm of Neitiznot",
      "2 lots of 10,000 Combat XP",
    ],
    questPoints: 1,
    xpRewards: [
      { skillId: Skill.CONSTRUCTION.getIndex(), amount: 5000, label: "Construction" },
      { skillId: Skill.CRAFTING.getIndex(), amount: 5000, label: "Crafting" },
      { skillId: Skill.WOODCUTTING.getIndex(), amount: 10000, label: "Woodcutting" },
    ],
    rewardItemId: HELM_OF_NEITIZNOT,
    rewardItemLabel: "Helm of Neitiznot",
    otherRewards: ["Two lots of 10,000 Combat experience (Attack, Strength, Defence or Hitpoints)"],
    buildJournal,
    onReward: grantRewards,
  });

  bridges.register();
  api.onPlayerLogin(({ player }) => {
    bridges.sync(player);
    publishTask(player);
    publishTaxes(player);
  });
  api.onPlayerLogout(clearTaxPrompt);
  api.onCustomEvent("quest:stage-changed", handleStageChanged);
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onNpcInteraction("King Gjuki Sorvott IV", { "Talk-to": talkToKing });
  api.onNpcInteraction("Mawnis Burowgar", { "Talk-to": talkToMawnis });
  api.onNpcInteraction("Kjedelig Uppsen", { "Talk-to": talkToKjedelig });
  api.onNpcInteraction("Trogen Konungarde", { "Talk-to": talkToKjedelig });
  api.onNpcInteraction("Bork Sigmundson", { "Request-supplies": requestBorkSupplies });
  api.onNpcInteraction("Thakkrad Sigmundson", { "Craft-goods": askToCure });
  api.onNpcInteraction(handleSpecialTalk);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onObjectRoute(kingEncounter.route);
  api.onObjectInteraction(handleObjectInteraction);
  api.onCustomEvent("woodcutting:stump-shield", makeNeitiznotShield);
  api.onItemOnNpc(handleItemOnNpc);
  api.onItemOnItem(handleItemOnItem);
  api.onItemAction(handleItemAction);
  api.onCanBankItem(refuseTaxBagBanking);
  api.onNpcDeath(handleNpcDeath);
};
