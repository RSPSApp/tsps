/**
 * Fairytale I - Growing Pains (members).
 *
 * The words come from the "Fairytale I - Growing Pains" transcript page, aligned with the user's
 * revision 242 capture (FairyTale1, docs/quests/fairytale-i-growing-pains/README.md) in
 * osrsreboxed-db's capture sources; the NPCs' own pages ("Martin the Master Gardener", "Fairy Nuff",
 * "Malignius Mortifer", "Zandar Horfyre", "Gatekeeper") supply their non-quest options. What happens
 * when follows the captures: tick numbers below are FairyTale1's unless a recording is named
 * (1001455 is the user's revision 241 run, 424 an rsprox.net revision 232 recording).
 *
 * Stages (varp 671 "fairytale_multi", varbit 1803 "fairy_farmers_quest" bits 0-6):
 *   0 not started,
 *   10 Martin asked me to talk to the gardeners (set as "If I were you I would start by speaking..."
 *      shows, 171),
 *   20 the five gardeners reported (Martin's "Hello again" line, 1065),
 *   30 the Fairy Godfather sent me to Fairy Nuff (after the player's "?", 1370),
 *   40 Fairy Nuff gave me the symptoms list (after "Here, I've written down a list...", 1525),
 *   50 Zandar Horfyre diagnosed the Queen (after "So I guess I need to go and kill...", 1748),
 *   60 Malignius Mortifer taught me the recipe (after "Yes, I have it right here.", 2404),
 *   70 the Nature Spirit enchanted my secateurs (six ticks into the blessing, 3271),
 *   80 I picked up the Queen's secateurs (3997),
 *   90 complete (after "Grazie infinite!", 4181).
 * Older saves used 30..80 for the stages after the Godfather conversation, so migrateStage moves
 * them to 40..90 once.
 *
 * Varbits sharing varp 671: 1804-1806 hold the three nature items as indexes 0-30 into the Wiki's
 * ordered list (17-19 named a raw cave eel, edible seaweed and an oyster, FairyTale1 tick 2404; 10-12
 * a potato cactus, crushed gem and snapdragon, 1001455 tick 1940), cleared at completion; 1807 moves
 * the Queen to Nuff's room and 1808 shows the Godfather and his henchmen. Live sets both on reaching
 * Zanaris at stage 20 (1255; still 0 at stage 10); they only show there, so they follow stage 20 here.
 * 1809 is Fairy Nuff's first meeting (1602).
 *
 * Gaps (Ours, no source): see docs/quests/fairytale-i-growing-pains/README.md "Not covered".
 */
module.exports = function registerFairytaleIGrowingPainsQuest(api) {
  const {
    Animation,
    CacheDefinitions,
    ChatType,
    CountdownTask,
    Equipment,
    ItemIdentifiers,
    Location,
    Misc,
    NpcDefinition,
    NpcIdentifiers,
    ObjectIdentifiers,
    Skill,
    Sound,
    Sounds,
    TaskManager,
  } = api.core;
  const QuestRuntime = require("../QuestRuntime");
  const { registerQuest, refreshQuestList, startTranscript, questStartMessage } = QuestRuntime;
  const { buildLines } = require("../fairytalei/Journal.FairytaleIGrowingPains");
  const Gardeners = require("../../skills/farming/Gardeners.Farming");
  const { stillTalking } = require("../../npcs/StillTalking");
  const createFairytaleIScenes = require("../fairytalei/Scenes.FairytaleIGrowingPains");

  const PAGE = "Fairytale I - Growing Pains";
  const GATEKEEPER_PAGE = "Gatekeeper";
  const QUEST_NAME = "Fairytale I - Growing Pains";

  /**
   * Each recorded line's chat head, by speaker and words (docs/quests/fairytale-i-growing-pains/README.md). Live picks
   * the head by the rows the line fills, so a line with a name or an item in it holds its one-row head, and one that
   * fills two boxes the head of each.
   */
  const CHATHEADS = require("../data/fairytale-i-chatheads.json");
  const TALK_PAGES = new Set([
    PAGE, GATEKEEPER_PAGE, "Fairy Nuff", "Malignius Mortifer", "Zandar Horfyre", "Martin the Master Gardener",
    "Fairy Godfather", "Slim Louie", "Fat Rocco", "Fairy chef",
  ]);
  const FILLED_WORDS = /\[(?:player name|item ?\d)\]/i;
  const GARDENER_LABEL = /^\[Gardener(?: #\d+)?\]$/;

  const MARTIN_NPC_ID = NpcIdentifiers.MARTIN_THE_MASTER_GARDENER; // 5832
  const FAIRY_NUFF_NPC_IDS = new Set([NpcIdentifiers.FAIRY_NUFF, NpcIdentifiers.FAIRY_NUFF_2]); // 1841, 5836
  const FAIRY_GODFATHER_NPC_IDS = new Set([
    NpcIdentifiers.FAIRY_GODFATHER,
    NpcIdentifiers.FAIRY_GODFATHER_2, // 1840, 5837
  ]);
  const ZANDAR_NPC_ID = NpcIdentifiers.ZANDAR_HORFYRE; // 5841
  const MALIGNIUS_NPC_ID = NpcIdentifiers.MALIGNIUS_MORTIFER; // 1783
  const NATURE_SPIRIT_NPC_ID = NpcIdentifiers.NATURE_SPIRIT; // 944
  const NATURE_SPIRIT_NPC_IDS = new Set([NpcIdentifiers.NATURE_SPIRIT, NpcIdentifiers.FILLIMAN_TARLOCK]); // 944, 943
  const GATEKEEPER_NPC_ID = NpcIdentifiers.GATEKEEPER_2; // 5855, the grove guard (6534 transformed)
  /** Only magic secateurs hurt these (the Wiki; 1001455 tick 3033, 424 tick 18688). */
  const SECATEURS_ONLY_NPC_IDS = new Set([
    NpcIdentifiers.TANGLEFOOT, // 5848
    NpcIdentifiers.BABY_TANGLEFOOT, // 5853
    NpcIdentifiers.BABY_TANGLEFOOT_2, // 5854
  ]);

  // Group of Advanced Gardeners members that predate Old School RuneScape.
  const GARDENER_NPC_IDS = new Set([
    NpcIdentifiers.ELSTAN, // 2663
    NpcIdentifiers.DANTAERA, // 2664
    NpcIdentifiers.KRAGEN, // 2665
    NpcIdentifiers.LYRA, // 2666
    NpcIdentifiers.FRANCIS, // 2667
    NpcIdentifiers.GARTH, // 2669
    NpcIdentifiers.ELLENA, // 2670
    NpcIdentifiers.SELENA, // 2671
    NpcIdentifiers.VASQUEN, // 2672
    NpcIdentifiers.RHONEN, // 2673
    NpcIdentifiers.DREVEN, // 2674
    NpcIdentifiers.TARIA, // 2675
    NpcIdentifiers.RHAZIEN, // 2676
    NpcIdentifiers.TORRELL, // 2677
    NpcIdentifiers.ALAIN, // 2678
    NpcIdentifiers.HESKEL, // 2679
    NpcIdentifiers.TREZNOR, // 2680
    NpcIdentifiers.FAYETH, // 2681
    NpcIdentifiers.BOLONGO, // 2682
    NpcIdentifiers.GILETH, // 2683
    NpcIdentifiers.FRIZZY_SKERNIP, // 2684
    NpcIdentifiers.YULF_SQUECKS, // 2685
    NpcIdentifiers.PRAISTAN_EBOLA, // 2686
    NpcIdentifiers.PRISSY_SCILLA, // 2687
    NpcIdentifiers.LILIWEN, // 2689
    NpcIdentifiers.GARDENER, // 3275
    NpcIdentifiers.GARDENER_2, // 3276
    NpcIdentifiers.GARDENER_3, // 3651
    NpcIdentifiers.GARDENER_4, // 5512
    NpcIdentifiers.TREZNOR_2, // 11957
  ]);
  // Farmers added after the OSRS launch: the invalid-gardener answer.
  const INVALID_GARDENER_NPC_IDS = new Set([
    NpcIdentifiers.AYESHA, // 310
    NpcIdentifiers.IMIAGO, // 2688
    NpcIdentifiers.LAMMY_LANGLE, // 6814
    NpcIdentifiers.MARISI, // 6921
  ]);

  const STAGE_STARTED = 10;
  const STAGE_GARDENERS_REPORTED = 20;
  const STAGE_TALKED_TO_GODFATHER = 30;
  const STAGE_HAS_SYMPTOMS_LIST = 40;
  const STAGE_DIAGNOSED = 50;
  const STAGE_HAS_RECIPE = 60;
  const STAGE_HAS_MAGIC_SECATEURS = 70;
  const STAGE_TANGLEFOOT_DEFEATED = 80;
  const STAGE_COMPLETE = 90;

  const STAGE_SCHEMA_ATTRIBUTE = "quest.fairytale-i-growing-pains:stage-schema";
  const STAGE_SCHEMA = 1;
  // Older saves numbered the post-Godfather stages 30..80; they are now 40..90.
  const LEGACY_STAGE_VALUES = { 30: 40, 40: 50, 50: 60, 60: 70, 70: 80, 80: 90 };
  const LEGACY_STAGE_COMPLETE = 80;

  const VARP_FAIRYTALE = 671;
  const VARBIT_FAIRYTALE_QUEST = 1803; // "fairy_farmers_quest", bits 0-6
  const VARBIT_NATURE_ITEMS = [1804, 1805, 1806]; // "fairy_nature_item1-3", bits 7-21
  const VARBIT_FAIRY_QUEEN_CHECK = 1807; // 1 = Queen in Nuff's room, not on the throne
  const VARBIT_FAIRY_GODFATHER_CHECK = 1808; // 1 = Godfather and henchmen visible
  const VARBIT_FAIRY_NUFF_CHECK = 1809; // 1 = Nuff has introduced herself, bits 26-27
  const FT2_KEY = "fairytale_ii_cure_a_queen";
  /** Fairytale II's stage from which it sets 1808 to 2 (its Pick-pocket Godfather). */
  const FT2_STARTED_STAGE = 20;
  const FT2_PICKPOCKET_STAGE = 50;
  const SWAN_SONG_KEY = "swan_song";
  /** Swan Song sends the player to Malignius from this stage (SwanSong.Quest.js STAGE_MALIGNIUS). */
  const SWAN_SONG_MALIGNIUS_STAGE = 110;

  const GARDENERS_ATTRIBUTE = "quest.fairytale-i-growing-pains:gardeners";
  const MALIGNIUS_ASKED_ATTRIBUTE = "quest.fairytale-i-growing-pains:malignius-asked";
  /** The three nature items as 1-based rows of the Wiki's list; the varbits send row - 1. */
  const NATURE_ITEMS_ATTRIBUTE = "quest.fairytale-i-growing-pains:nature-items";
  const NUFF_MET_ATTRIBUTE = "quest.fairytale-i-growing-pains:nuff-met";

  const SECATEURS_ITEM_ID = ItemIdentifiers.SECATEURS; // 5329
  const MAGIC_SECATEURS_ITEM_ID = ItemIdentifiers.MAGIC_SECATEURS; // 7409
  const QUEENS_SECATEURS_ITEM_ID = ItemIdentifiers.QUEENS_SECATEURS; // 7410
  const SYMPTOMS_LIST_ITEM_ID = ItemIdentifiers.SYMPTOMS_LIST; // 7411
  const DRAYNOR_SKULL_ITEM_ID = ItemIdentifiers.DRAYNOR_SKULL; // 7408
  const GHOSTSPEAK_AMULET_ITEM_ID = ItemIdentifiers.GHOSTSPEAK_AMULET; // 552
  const SPADE_ITEM_ID = ItemIdentifiers.SPADE; // 952
  const COINS_ITEM_ID = ItemIdentifiers.COINS;
  const SCROLL_SECATEURS_ZOOM = 400;
  const SCROLL_SECATEURS_POSITION = [78, 128];
  const COMPLETION_JINGLE = 154; // quest complete 3
  const SYNTH_SECATEURS = 1106; // ft_secateurs
  const SECATEURS_PRICE = 40000;
  const SECATEURS_BUY_OPTION = "Ok, great.";

  const DRAYNOR_GRAVE_OBJECT_ID = ObjectIdentifiers.GRAVESTONE_8; // 12125 at 3106,3384
  const DRAYNOR_GRAVE_TILE = new Location(3106, 3384, 0);
  // Cache 241: human_dig_long 831 has eight frames, length 39, loops 99 and no
  // frame sounds; capture 3209 sends its separate 1470 synth as loops=1/delay=0
  // and loops=3/delay=25.
  const HUMAN_DIG_LONG_SEQUENCE = 831;
  const DRAYNOR_DIG_TICKS = 4;
  const DRAYNOR_DIG_SOUND_ID = 1470;
  const DRAYNOR_DIG_SOUND_DELAY = 25;
  const DRAYNOR_DIG_SOUND_LOOPS = 3;
  /** The player's overhead as the dig starts (FairyTale1 tick 2216). */
  const DRAYNOR_DIG_OVERHEAD = "I can't believe I'm about to do this!";
  // 12004 is the static gap at 2397,4379; 11999 is the placed loc at 2399,4379
  // whose varbit-1803 transform is 12041 "A gap through the wall". Object click
  // events carry the placed id, and 11999 has no generated identifier.
  const GROVE_WALL_OBJECT_ID = 11999; // 11999 -> 12041 during the quest
  const GROVE_GAP_OBJECT_IDS = new Set([
    ObjectIdentifiers.A_GAP_THROUGH_THE_WALL, // 12004
    GROVE_WALL_OBJECT_ID, // 11999
  ]);
  /** Up to this x (in source coordinates) is the tunnel side of the gap at 2397. */
  const GROVE_INSIDE_MAX_X = 2396;

  /**
   * The Wiki's ordered nature-item list. The varbit is the row's index from 0. The journal and
   * Malignius name the items as live does where a capture shows them (rows 3-5 and 11-20); the
   * other names are Ours.
   */
  const NATURE_ITEMS = [
    { id: ItemIdentifiers.WHITE_BERRIES, name: "white berries" },
    { id: ItemIdentifiers.MORT_MYRE_PEAR, name: "a Mort Myre pear" },
    { id: ItemIdentifiers.MORT_MYRE_STEM, name: "a Mort Myre stem" }, // e0026b10 ticks 2024, 2072
    { id: ItemIdentifiers.MORT_MYRE_FUNGUS, name: "a Mort Myre mushroom" }, // e0026b10
    { id: ItemIdentifiers.NATURE_TALISMAN, name: "a Nature talisman" }, // e0026b10
    { id: ItemIdentifiers.AVANTOE, name: "clean avantoe" },
    { id: ItemIdentifiers.IRIT_LEAF, name: "clean irit leaf" },
    { id: ItemIdentifiers.BLUE_DRAGON_SCALE, name: "a blue dragon scale" },
    { id: ItemIdentifiers.PROBOSCIS, name: "a proboscis" },
    { id: ItemIdentifiers.JANGERBERRIES, name: "jangerberries" },
    { id: ItemIdentifiers.POTATO_CACTUS, name: "a Potato cactus" }, // 1001455 tick 1943
    { id: ItemIdentifiers.CRUSHED_GEM, name: "a crushed gemstone" }, // 1001455 tick 1943
    { id: ItemIdentifiers.SNAPDRAGON, name: "some Snapdragon" }, // 1001455 tick 1943
    { id: ItemIdentifiers.SUPERCOMPOST, name: "a bucket of supercompost" }, // 6b502198 ticks 4069, 4127
    { id: ItemIdentifiers.VOLENCIA_MOSS, name: "some Volencia moss" }, // 6b502198
    { id: ItemIdentifiers.BABYDRAGON_BONES, name: "some baby dragon bones" }, // 6b502198
    { id: ItemIdentifiers.UNCUT_DIAMOND, name: "an uncut diamond" }, // cb8f268e tick 9602
    { id: ItemIdentifiers.RAW_CAVE_EEL, name: "a raw cave eel" }, // ticks 2413, 2480
    { id: ItemIdentifiers.EDIBLE_SEAWEED, name: "some edible seaweed" }, // ticks 2413, 2480
    { id: ItemIdentifiers.OYSTER, name: "an unopened oyster" }, // ticks 2413, 2480
    { id: ItemIdentifiers.CHARCOAL, name: "charcoal" },
    { id: ItemIdentifiers.RED_VINE_WORM, name: "a red vine worm" },
    { id: ItemIdentifiers.FAT_SNAIL, name: "a fat snail" },
    { id: ItemIdentifiers.RED_SPIDERS_EGGS, name: "red spiders' eggs" },
    { id: ItemIdentifiers.RAW_SLIMY_EEL, name: "a raw slimy eel" },
    { id: ItemIdentifiers.GRAPES, name: "grapes" },
    { id: ItemIdentifiers.UNCUT_RUBY, name: "an uncut ruby" },
    { id: ItemIdentifiers.JOGRE_BONES, name: "some Jogre bones" },
    { id: ItemIdentifiers.KING_WORM, name: "a kingworm" },
    { id: ItemIdentifiers.SNAPE_GRASS, name: "snape grass" },
    { id: ItemIdentifiers.LIME, name: "a lime" },
  ];

  // Transcript step ids and lines.
  const ENCHANT_ACTION_ID = "JQyqMZ";
  const GROVE_ENTER_ACTION_ID = "EwGK2L";
  const GROVE_REENTER_ACTION_ID = "HxBLkD";
  const RECEIVE_SECATEURS_ACTION_ID = "pZt1sS";
  const COMPLETE_ACTION_ID = "Z_ZWiI";
  const LOST_SECATEURS_CONDITION_ID = "jC0-xh";

  /** Combat from the Wiki's transcript; Farming from an editor's comment in its quest page's source. b85fec74 has 30 and gets no box. */
  const RECOMMENDED_COMBAT = 50;
  const RECOMMENDED_FARMING = 30;
  const START_PROMPT = "Start the Fairytale I - Growing Pains quest?";
  const START_WARNING_STEP_ID = "i_bts5";
  const START_HOOK = "quest:fairytale-i-growing-pains:start";
  const GARDENER_QUESTION = "Are you a member of the Group of Advanced Gardeners?";
  const GARDENER_REPORTED_ACTION = "fairytale-i-growing-pains:gardener-reported";

  const STARTED_LINE = "If I were you I would start by speaking to some of the other gardeners.";
  const MARTIN_REPORT_LINE = "Hello again, [player name]. How are you getting on with solving the Gardening Group's problems?";
  const GODFATHER_LAST_LINE = "?";
  const GODFATHER_DISMISSAL = "The Godfather is no longer paying attention to you.";
  const GODFATHER_IGNORING = "The Godfather is ignoring you.";
  const NUFF_LIST_LINE = "Here, I've written down a list of her symptoms.";
  const NUFF_COPY_LINE = "Well not to worry, I have a copy of it here.";
  const NUFF_INTRODUCED_LINE = "Maybe to you, but you'd be surprised how many adventurer's are willing to pay those prices.";
  const ZANDAR_DIAGNOSIS_LINE = "So I guess I need to go and kill this Tanglefoot and get back her magic essence if I am to help her?";
  const ZANDAR_HARD_WAY_LINE = "Actually, that wasn't an invitation. I've tried being polite, now we'll do it the hard way!";
  const ZANDAR_TELEPORT_ACTION = "The player is teleported to the Lumbridge swamp";
  const MALIGNIUS_SKULL_LINES = new Set(["Yes, I have it right here.", "Excellent, hand it over then."]);
  const MALIGNIUS_MUSHROOM_LINE = "How about if I turn you into a mushroom to make you stop bothering me?";
  const MALIGNIUS_MUSHROOM_ACTION = "The player is transformed into a mushroom.";
  const MALIGNIUS_NECROMANCY_LAST = "Thanks, I'll be off now.";
  const BLESSING_LINE = "Then let us begin...";
  const ZANDAR_TELEPORT_PAUSE_TICKS = 1;

  const GATEKEEPER_REFUSAL_VARIANT =
    "gatekeeper-near-the-entrance-to-the-tanglefoot-s-lair-attempting-to-enter-the-shady-grove-without-magic-secateurs";
  const GATEKEEPER_AFTER_VARIANT =
    "gatekeeper-near-the-entrance-to-the-tanglefoot-s-lair-after-fairytale-i";
  const ZANDAR_VARIANT = "at-the-dark-wizard-s-tower-talking-to-zandar-horfyre";
  const MARTIN_RETURNING_VARIANT = "talking-to-the-gardeners-returning-to-martin";
  const GARDENER_ALREADY_VARIANT = "talking-to-the-gardeners-if-the-player-has-already-talked-to-them";
  const GARDENER_AFTER_FIVE_VARIANT = "talking-to-the-gardeners-talking-to-other-gardeners-after-having-already-asked-five";
  const NUFF_INITIAL_VARIANT = "initial-dialogue-before-fairytale-part-1";
  const NUFF_SUBSEQUENT_VARIANT = "initial-dialogue-before-fairytale-part-1-subsequent-dialogue";
  /**
   * Her price for a healing (Wiki: Fairy Nuff, "Healing service"): the line that names it, the gems that pay it, the
   * hitpoints it restores and the refusal the transcript has. A player holding both gems of a price pays the one she
   * names first (ours).
   */
  const NUFF_PRICES = [
    { quote: "That will cost you 1 opal.", gems: [ItemIdentifiers.OPAL], heals: 4, refusal: "You don't have a opal to pay me!" },
    { quote: "That will cost you 1 sapphire or 1 piece of jade.", gems: [ItemIdentifiers.SAPPHIRE, ItemIdentifiers.JADE], heals: 5, refusal: "You don't have a sapphire or a piece of jade with you!" },
    { quote: "That will cost you 1 emerald or 1 red topaz.", gems: [ItemIdentifiers.EMERALD, ItemIdentifiers.RED_TOPAZ], heals: 7, refusal: "You don't have an emerald or a red topaz to pay me with!" },
    { quote: "That will cost you 1 ruby.", gems: [ItemIdentifiers.RUBY], heals: 9, refusal: "You don't have a ruby to pay me!" },
    { quote: "That will cost you 1 diamond.", gems: [ItemIdentifiers.DIAMOND], heals: 11, refusal: "You don't have a diamond to pay me!" },
  ];
  const NUFF_AGREED_LINE = "All right.";
  const NUFF_SORRY_LINE = "Whoops, sorry.";
  /** The price Nuff last named to a player, and whether they have paid it. */
  const nuffQuotes = new WeakMap();
  const NATURE_SPIRIT_LOST_VARIANT = "in-the-nature-grotto-talking-to-the-nature-spirit-after-losing-the-secateurs";

  /**
   * Options the player says aloud and the Wiki's transcript leaves unsaid: Martin's (b85fec74 tick 605) and the
   * Godfather's (tick 1470). "Oh dear..." shares Martin's menu; no public recording picks it (inferred).
   */
  const SPOKEN_OPTIONS = {
    "starting-the-quest": new Set(["Anything I can help with?", "Oh dear. I hope you can sort them out by yourself."]),
    "entering-zanaris-talking-to-the-fairy-godfather": new Set(["Where's the Fairy Queen?"]),
  };

  /**
   * The transcript's quest=No options, which the export leaves empty: each plays its branch from
   * the NPC's own page (the options and pages they come from).
   */
  const OWN_PAGE_OPTIONS = {
    martin: { page: "Martin the Master Gardener", variant: "standard-dialogue", options: ["Ask about the Skillcape of Farming."] },
    malignius: {
      page: "Malignius Mortifer", variant: "standard-dialogue",
      options: ["Who are you and what are you doing here?", "Where can I get clothes like those?"],
    },
    nuff: { page: "Fairy Nuff", variant: NUFF_SUBSEQUENT_VARIANT, options: ["Yes, please. I need healing.", "No thanks. Just looking around."] },
  };
  /** Malignius after the quest, as live shows him (4454-4482): no greeting, this menu. */
  const MALIGNIUS_AFTER_PROMPT = "What would you like to say?";
  const MALIGNIUS_AFTER_OPTIONS = [
    "Who are you and what are you doing here?",
    "About those enchanted secateurs again...",
    "Where can I get clothes like those?",
  ];

  let quest;
  const draynorDigTasks = new Map();
  /** Malignius's sale: the purse its three answers read, taken as "Ok, great." is chosen. */
  const secateursPurse = new WeakMap();
  const readPurse = (player) => ({ coins: held(player, COINS_ITEM_ID, SECATEURS_PRICE), space: player.getInventory().getFreeSlots() > 0 });
  const Scenes = createFairytaleIScenes(api);

  const held = (player, itemId, amount = 1) => player.getInventory().getAmount(itemId) >= amount;
  const onPage = (event) => event.pages?.some(({ page }) => page === PAGE);

  /** The magic secateurs are a weapon: a pair in the weapon slot is still the player's pair. */
  const wieldsMagicSecateurs = (player) =>
    player.getEquipment().get(Equipment.WEAPON_SLOT)?.getId?.() === MAGIC_SECATEURS_ITEM_ID;
  const hasMagicSecateurs = (player) => held(player, MAGIC_SECATEURS_ITEM_ID) || wieldsMagicSecateurs(player);

  function advance(player, value) {
    if (quest.getStage(player) < value && !quest.isComplete(player)) quest.setStage(player, value);
  }

  /** Moves saves written before the Godfather stage existed onto the cache's values. */
  function migrateStage({ player }) {
    if (Number(player.getAttribute(STAGE_SCHEMA_ATTRIBUTE)) >= STAGE_SCHEMA) return;
    const migrated = LEGACY_STAGE_VALUES[quest.getStage(player)];
    player.setAttribute(STAGE_SCHEMA_ATTRIBUTE, STAGE_SCHEMA);
    if (migrated !== undefined) quest.setStage(player, migrated);
  }

  function actionOf(event) {
    return String(event.definition?.getActions?.()?.[event.clickType - 1] ?? "").toLowerCase();
  }

  function askedGardeners(player) {
    return String(player.getAttribute(GARDENERS_ATTRIBUTE) ?? "")
      .split(",")
      .map(Number)
      .filter((npcId) => Number.isInteger(npcId) && npcId > 0);
  }

  /** The first five answers count (Martin, the journal); later gardeners only remember being asked. */
  const reportedGardeners = (player) => Math.min(askedGardeners(player).length, 5);

  function wearingGhostspeak(player) {
    return player.getEquipment().get(Equipment.AMULET_SLOT)?.getId?.() === GHOSTSPEAK_AMULET_ITEM_ID;
  }

  function natureItemPositions(player) {
    return String(player.getAttribute(NATURE_ITEMS_ATTRIBUTE) ?? "")
      .split(",")
      .map(Number)
      .filter((position) => position >= 1 && position <= NATURE_ITEMS.length);
  }

  function requiredNatureItems(player) {
    return natureItemPositions(player).map((position) => NATURE_ITEMS[position - 1]);
  }

  function hasEnchantingItems(player) {
    const ids = requiredNatureItems(player).map((entry) => entry.id);
    return ids.length === 3 && held(player, SECATEURS_ITEM_ID) && ids.every((id) => held(player, id));
  }

  function rollNatureItems(player) {
    const first = Misc.randomInclusive(1, NATURE_ITEMS.length - 2);
    player.setAttribute(NATURE_ITEMS_ATTRIBUTE, [first, first + 1, first + 2].join(","));
  }

  function questStage(player, key) {
    return QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === key)?.getStage(player) ?? 0;
  }
  const ft2Stage = (player) => questStage(player, FT2_KEY);

  /** Every sibling varbit of varp 671 this quest owns, from the saved state. */
  function sendProgressVarbits(player) {
    const sender = player.getPacketSender();
    const stage = quest.getStage(player);
    const zanaris = stage >= STAGE_GARDENERS_REPORTED ? 1 : 0;
    // Fairytale II has the Queen gone (2) from its start on (31ae2e18 t9543).
    if (ft2Stage(player) < FT2_STARTED_STAGE) sender.sendVarbit(VARBIT_FAIRY_QUEEN_CHECK, zanaris);
    // Fairytale II turns the Godfather into its Pick-pocket version (2) from its own stage 50.
    if (ft2Stage(player) < FT2_PICKPOCKET_STAGE) sender.sendVarbit(VARBIT_FAIRY_GODFATHER_CHECK, zanaris);
    const positions = stage >= STAGE_HAS_RECIPE && stage < STAGE_COMPLETE ? natureItemPositions(player) : [];
    VARBIT_NATURE_ITEMS.forEach((varbit, index) => sender.sendVarbit(varbit, positions[index] ? positions[index] - 1 : 0));
    sender.sendVarbit(VARBIT_FAIRY_NUFF_CHECK, Number(player.getAttribute(NUFF_MET_ATTRIBUTE)) > 0 ? 1 : 0);
  }

  // ==========================================================================
  // Transcript selection
  // ==========================================================================

  function martinVariant(player, stage) {
    if (stage >= STAGE_COMPLETE) return null;
    if (stage < STAGE_STARTED) return "starting-the-quest";
    // Captured at 20 (1084); Ours for 30-80, which no source covers.
    if (stage >= STAGE_GARDENERS_REPORTED) return MARTIN_RETURNING_VARIANT;
    const asked = reportedGardeners(player);
    if (asked >= 5) return MARTIN_RETURNING_VARIANT;
    if (asked > 0) return `talking-to-the-gardeners-gardener-${asked}-reporting-to-martin`;
    return "starting-the-quest-talking-to-martin-again";
  }

  /** Nuff's own page: her introduction until she has given it (1555-1602), then her shorter greeting (3485). */
  const nuffOwnVariant = (player) =>
    Number(player.getAttribute(NUFF_MET_ATTRIBUTE)) > 0 ? NUFF_SUBSEQUENT_VARIANT : NUFF_INITIAL_VARIANT;

  function nuffVariant(player, stage) {
    if (stage >= STAGE_COMPLETE) return "after-fairytale-part-1";
    if (stage >= STAGE_TANGLEFOOT_DEFEATED) return "after-defeating-the-tanglefoot-returning-to-fairy-nuff-first";
    if (stage >= STAGE_HAS_SYMPTOMS_LIST && stage < STAGE_DIAGNOSED && !held(player, SYMPTOMS_LIST_ITEM_ID)) {
      return "entering-zanaris-talking-to-fairy-nuff-again";
    }
    // The Godfather's errand (1450); before it and between the errands, her own page (1555, 3485).
    if (stage >= STAGE_TALKED_TO_GODFATHER && stage < STAGE_HAS_SYMPTOMS_LIST) return "entering-zanaris-talking-to-fairy-nuff";
    return nuffOwnVariant(player);
  }

  function godfatherVariant(stage) {
    if (stage >= STAGE_COMPLETE) return null;
    if (stage >= STAGE_TANGLEFOOT_DEFEATED) return "after-defeating-the-tanglefoot-returning-to-the-fairy-godfather";
    if (stage >= STAGE_TALKED_TO_GODFATHER) return "entering-zanaris-trying-to-talk-to-the-fairy-godfather-again";
    if (stage >= STAGE_GARDENERS_REPORTED) return "entering-zanaris-talking-to-the-fairy-godfather";
    return null;
  }

  function maligniusVariant(player, stage) {
    if (stage < STAGE_DIAGNOSED || stage >= STAGE_COMPLETE) return null;
    if (stage >= STAGE_HAS_RECIPE) {
      return "talking-to-malignius-mortifer-talking-to-malignius-again-after-learning-how-to-kill-the-tanglefoot";
    }
    if (Number(player.getAttribute(MALIGNIUS_ASKED_ATTRIBUTE)) > 0) {
      return "talking-to-malignius-mortifer-talking-to-malignius-again-before-getting-the-skull";
    }
    return "talking-to-malignius-mortifer";
  }

  function natureSpiritVariant(player, stage) {
    if (stage < STAGE_HAS_RECIPE || stage >= STAGE_COMPLETE) return null;
    if (!wearingGhostspeak(player)) return "in-the-nature-grotto-without-a-ghostspeak-amulet";
    // After the blessing he asks why the player is back (1001455 tick 2520), secateurs or not.
    if (stage >= STAGE_HAS_MAGIC_SECATEURS) return NATURE_SPIRIT_LOST_VARIANT;
    return "in-the-nature-grotto-talking-to-the-nature-spirit";
  }

  function gatekeeperVariant(stage) {
    // Talk-to: the market greeting from the defeat on (the completion recording
    // 232/00424, ticks 18450-18452). The baby-Tanglefootii warning belongs to
    // entering the grove, which the gap interaction plays instead (its
    // lost-secateurs recovery is answered below).
    if (stage >= STAGE_TANGLEFOOT_DEFEATED) return GATEKEEPER_AFTER_VARIANT;
    if (stage >= STAGE_STARTED) return "shady-grove";
    return null;
  }

  function selectVariant({ npcId, player }) {
    const stage = quest.getStage(player);
    if (npcId === MARTIN_NPC_ID) return martinVariant(player, stage);
    if (FAIRY_NUFF_NPC_IDS.has(npcId)) return nuffVariant(player, stage);
    if (FAIRY_GODFATHER_NPC_IDS.has(npcId)) return godfatherVariant(stage);
    if (npcId === ZANDAR_NPC_ID) return stage === STAGE_HAS_SYMPTOMS_LIST ? ZANDAR_VARIANT : null;
    if (npcId === MALIGNIUS_NPC_ID) return maligniusVariant(player, stage);
    if (NATURE_SPIRIT_NPC_IDS.has(npcId)) return natureSpiritVariant(player, stage);
    if (npcId === GATEKEEPER_NPC_ID) return gatekeeperVariant(stage);
    return null;
  }

  // ==========================================================================
  // Prose conditions
  // ==========================================================================

  function answerCondition({ npcId, player, stepId, text }) {
    if (npcId === MARTIN_NPC_ID) {
      // The start conversation branches on pickpocketing Martin; only the
      // no-pickpocket and Farming-trained answers are modelled.
      if (stepId === "nWr7FB") return false;
      if (stepId === "7kb35l") return true;
      if (stepId === "O3O0GH") return player.getSkillManager().getMaxLevel(Skill.FARMING) <= 1;
      if (stepId === "qeSx96") return player.getSkillManager().getMaxLevel(Skill.FARMING) > 1;
      return null;
    }
    if (npcId === ZANDAR_NPC_ID) {
      if (text === "If the player has the symptoms list:") return held(player, SYMPTOMS_LIST_ITEM_ID);
      if (text === "If the player doesn't have the symptoms list:") return !held(player, SYMPTOMS_LIST_ITEM_ID);
      return null;
    }
    if (npcId === MALIGNIUS_NPC_ID) {
      const skull = held(player, DRAYNOR_SKULL_ITEM_ID);
      if (text === "If the player already has the skull in their inventory:" || text === "If the player has brought the skull:") return skull;
      if (text === "If the player does not have the skull in their inventory:" || text === "If the player has not brought the skull:") {
        if (!skull && quest.getStage(player) === STAGE_DIAGNOSED) player.setAttribute(MALIGNIUS_ASKED_ATTRIBUTE, 1);
        return !skull;
      }
      if (text === "If Zogre Flesh Eaters has been completed:") return questIsComplete(player, "zogre_flesh_eaters");
      if (text === "If Zogre Flesh Eaters hasn't been completed:") return !questIsComplete(player, "zogre_flesh_eaters");
      if (text === "If Fairytale Part I has been completed:") return quest.isComplete(player);
      // The three answers to "Ok, great." are one run: they read the purse as it was when it was said.
      const purse = secateursPurse.get(player) ?? readPurse(player);
      if (text === "If the player has at least 40,000 coins, and enough inventory space:") return purse.coins && purse.space;
      if (text === "If the player has at least 40,000 coins, but no inventory space:") return purse.coins && !purse.space;
      if (text === "If the player does not have at least 40,000 coins:") return !purse.coins;
      return null;
    }
    if (NATURE_SPIRIT_NPC_IDS.has(npcId)) {
      if (text === "If the player has the required items:") return hasEnchantingItems(player);
      if (text === "If the player does not have the required items:") return !hasEnchantingItems(player);
      if (text === "If the player has the magic secateurs:") return hasMagicSecateurs(player);
      if (text === "If the player does not have the magic secateurs:") return !hasMagicSecateurs(player);
      return null;
    }
    if (npcId === GATEKEEPER_NPC_ID) {
      if (stepId === LOST_SECATEURS_CONDITION_ID) return !held(player, QUEENS_SECATEURS_ITEM_ID);
      return null;
    }
    return null;
  }

  // ==========================================================================
  // Dialogue lines: what happens as a line shows or once it is continued
  // ==========================================================================

  function questIsComplete(player, key) {
    const request = { player, key, complete: undefined };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  /** The Wiki's "[item 1]" blanks name the rolled items. */
  function fillItems(event) {
    if (event.npcId !== MALIGNIUS_NPC_ID || event.step?.speaker !== "Malignius Mortifer") return;
    const items = requiredNatureItems(event.player);
    if (items.length === 3) event.text = event.text.replace(/\[item\s*([123])\]/gi, (_, index) => items[Number(index) - 1].name);
  }

  /** The line as the transcript has it: another handler may already have filled "[player name]". */
  const rawText = (event) => event.step?.text ?? event.step?.player ?? event.step?.npc ?? event.text;

  function handleQuestLine(event) {
    const { player, npcId } = event;
    const text = rawText(event);
    if (GARDENER_NPC_IDS.has(npcId) || INVALID_GARDENER_NPC_IDS.has(npcId)) {
      if (GARDENER_LABEL.test(event.step?.speaker ?? "")) event.speakerName = event.definition.getName();
      return;
    }
    fillItems(event);
    const stage = quest.getStage(player);
    if (npcId === MARTIN_NPC_ID) {
      // The quest starts as Martin's answer shows (171), with live's start message.
      if (text === STARTED_LINE && stage === 0) event.before = () => startQuest(player);
      if (text === MARTIN_REPORT_LINE && stage === STAGE_STARTED) event.before = () => advance(player, STAGE_GARDENERS_REPORTED);
      return;
    }
    if (FAIRY_GODFATHER_NPC_IDS.has(npcId) && text === GODFATHER_LAST_LINE && stage === STAGE_GARDENERS_REPORTED) {
      event.after = () => {
        player.sendMessage(GODFATHER_DISMISSAL);
        advance(player, STAGE_TALKED_TO_GODFATHER);
      };
      return;
    }
    if (FAIRY_NUFF_NPC_IDS.has(npcId) && (text === NUFF_LIST_LINE || text === NUFF_COPY_LINE)) {
      event.after = () => {
        const now = quest.getStage(player);
        if (now < STAGE_TALKED_TO_GODFATHER || now >= STAGE_DIAGNOSED) return;
        if (!held(player, SYMPTOMS_LIST_ITEM_ID)) player.getInventory().adds(SYMPTOMS_LIST_ITEM_ID, 1);
        if (held(player, SYMPTOMS_LIST_ITEM_ID)) advance(player, STAGE_HAS_SYMPTOMS_LIST);
      };
      return;
    }
    if (npcId === ZANDAR_NPC_ID && text === ZANDAR_DIAGNOSIS_LINE) {
      event.after = () => {
        if (quest.getStage(player) !== STAGE_HAS_SYMPTOMS_LIST || !held(player, SYMPTOMS_LIST_ITEM_ID)) return;
        player.getInventory().deleteNumber(SYMPTOMS_LIST_ITEM_ID, 1);
        advance(player, STAGE_DIAGNOSED);
      };
      return;
    }
    if (npcId === MALIGNIUS_NPC_ID && MALIGNIUS_SKULL_LINES.has(text)) {
      event.after = () => {
        if (quest.getStage(player) !== STAGE_DIAGNOSED || !held(player, DRAYNOR_SKULL_ITEM_ID)) return;
        player.getInventory().deleteNumber(DRAYNOR_SKULL_ITEM_ID, 1);
        rollNatureItems(player);
        advance(player, STAGE_HAS_RECIPE);
      };
      return;
    }
    if (NATURE_SPIRIT_NPC_IDS.has(npcId) && text === BLESSING_LINE && stage < STAGE_COMPLETE) {
      const spirit = event.npc;
      const spiritId = npcId;
      event.after = () => Scenes.startBlessing(player, spirit, () => finishBlessing(player, spiritId, spirit));
    }
  }

  /** The gem a player can pay a price of Nuff's with, or undefined. */
  const gemFor = (player, price) => price.gems.find((gem) => held(player, gem));

  /**
   * Nuff's healing (Wiki: Fairy Nuff). The Wiki's transcript has only the refusals ("Missing dialogue for actually
   * having the gems"); runescape.wiki's, of the same 2006 talk, has no line either: after "All right." the gem goes and
   * the player is healed.
   */
  function handleNuffHealing(event, text) {
    const { player } = event;
    const quoted = NUFF_PRICES.find(({ quote }) => quote === text);
    if (quoted) nuffQuotes.set(player, { ...quoted, paid: false });
    const price = nuffQuotes.get(player);
    if (!price) return;
    // The refusal is worked out after the gem has gone, which may have been the only one.
    if (text === price.refusal || text === NUFF_SORRY_LINE) event.skip = price.paid || gemFor(player, price) !== undefined;
    if (text !== NUFF_AGREED_LINE) return;
    const { npc } = event;
    event.after = () => {
      const gem = gemFor(player, price);
      if (gem === undefined || !stillTalking(player, npc)) return;
      price.paid = true;
      player.getInventory().deleteNumber(gem, 1);
      player.heal(price.heals);
    };
  }

  /** Nuff's and Zandar's and Malignius's own pages, which this quest's scenes play through. */
  function handleOwnPageLine(event) {
    const { player, npcId } = event;
    const text = rawText(event);
    if (FAIRY_NUFF_NPC_IDS.has(npcId) && text === NUFF_INTRODUCED_LINE) {
      event.after = () => {
        player.setAttribute(NUFF_MET_ATTRIBUTE, 1);
        player.getPacketSender().sendVarbit(VARBIT_FAIRY_NUFF_CHECK, 1);
      };
      return;
    }
    if (FAIRY_NUFF_NPC_IDS.has(npcId)) handleNuffHealing(event, text);
    if (npcId === ZANDAR_NPC_ID && text === ZANDAR_HARD_WAY_LINE) {
      event.after = () => Scenes.zandarTeleport(player);
      event.pauseTicks = ZANDAR_TELEPORT_PAUSE_TICKS;
      return;
    }
    if (npcId === MALIGNIUS_NPC_ID && text === MALIGNIUS_MUSHROOM_LINE) {
      const malignius = event.npc;
      event.after = () => Scenes.castMushroom(player, malignius);
    }
  }

  function handleDialogueLine(event) {
    if (onPage(event)) handleQuestLine(event);
    handleOwnPageLine(event);
    setChathead(event);
  }

  function speakerOf({ step, definition }) {
    if (step.player !== undefined) return "player";
    if (GARDENER_LABEL.test(step.speaker ?? "")) return "gardener";
    return step.speaker ?? definition?.getName?.();
  }

  function setChathead(event) {
    if (!event.pages?.some(({ page }) => TALK_PAGES.has(page))) return;
    const words = String(rawText(event)).replace(/\s+/g, " ").trim();
    const speaker = speakerOf(event);
    // The shared chathead-animations.json is read first; this quest's own recordings go before it.
    const head = CHATHEADS[`${speaker} to ${event.definition?.getName?.()}`]?.[words] ?? CHATHEADS[speaker]?.[words];
    if (head === undefined) return;
    const { ChatTextLayout } = api.core;
    if (Array.isArray(head)) {
      const [first, second] = ChatTextLayout.pages(event.text);
      event.text = first;
      event.expression = head[0];
      event.steps = [{ ...event.step, text: second, expression: head[1] }];
      return;
    }
    const shown = event.text.replace(/\[player name\]/gi, event.player.getDisplayName());
    event.expression = FILLED_WORDS.test(words) ? head + ChatTextLayout.wrap(shown).length - 1 : head;
  }

  function startQuest(player) {
    if (quest.getStage(player) !== 0) return;
    advance(player, STAGE_STARTED);
    player.sendMessage(questStartMessage(player, QUEST_NAME));
  }

  /** "Yes." to Martin's offer: the requirements; the stage itself waits for his answer. */
  function handleStartHook(event) {
    const { player, npcId, hook } = event;
    if (npcId !== MARTIN_NPC_ID || hook !== START_HOOK) return;
    if (quest.getStage(player) !== 0) return;
    const missing = [
      { key: "lost_city", name: "Lost City" },
      { key: "nature_spirit", name: "Nature Spirit" },
    ].filter((requirement) => !questIsComplete(player, requirement.key));
    if (missing.length === 0) return;
    event.end = true;
    for (const requirement of missing) {
      player.sendMessage(`You must complete ${requirement.name} to start this quest.`);
    }
  }

  // ==========================================================================
  // quest=No options: the NPC's own page
  // ==========================================================================

  /** The steps of the option named `text` anywhere in `steps`. */
  function findOption(steps, text) {
    for (const step of steps ?? []) {
      for (const option of step?.options ?? []) {
        if (option.text === text) return option.steps ?? [];
        const nested = findOption(option.steps, text);
        if (nested) return nested;
      }
      if (Array.isArray(step?.steps)) {
        const nested = findOption(step.steps, text);
        if (nested) return nested;
      }
    }
    return null;
  }

  function ownPageSteps(page, variant) {
    const record = QuestRuntime.loadTranscripts(api)?.[page];
    return record?.variants?.[variant] ?? record?.variants?.["standard-dialogue"] ?? record?.steps ?? null;
  }

  /** Plays the option's branch from a page; false when the page has no such option. */
  function playOwnOption(player, npc, npcId, page, variant, text) {
    const body = findOption(ownPageSteps(page, variant), text);
    if (!body?.length) return false;
    const record = QuestRuntime.loadTranscripts(api)?.[page];
    const key = record?.variants?.[variant] ? variant
      : record?.variants?.["standard-dialogue"] ? "standard-dialogue" : null;
    if (key) return startTranscript(api, player, npcId, page, key, () => body, npc);
    api.emitCustomEvent("npc-dialogue:start", {
      player, npc, npcId, handled: false, variant: { page, variant: "standard-dialogue" }, select: () => body,
    });
    return true;
  }

  function ownPageFor(npcId) {
    if (npcId === MARTIN_NPC_ID) return OWN_PAGE_OPTIONS.martin;
    if (npcId === MALIGNIUS_NPC_ID) return OWN_PAGE_OPTIONS.malignius;
    if (FAIRY_NUFF_NPC_IDS.has(npcId)) return OWN_PAGE_OPTIONS.nuff;
    return null;
  }

  /** Puts the player's own line before the answer to an option live has them say. */
  function speakOption(event) {
    const page = event.pages?.find(({ page: name }) => name === PAGE);
    const variant = page && Object.keys(SPOKEN_OPTIONS).find((name) => SPOKEN_OPTIONS[name].has(event.option));
    if (!variant) return;
    event.steps = [{ player: event.option }, ...findOption(ownPageSteps(PAGE, variant), event.option)];
  }

  function handleDialogueChoice(event) {
    const { player, npc, npcId, option } = event;
    if (npcId === MALIGNIUS_NPC_ID) {
      if (option === SECATEURS_BUY_OPTION) secateursPurse.set(player, readPurse(player));
      else secateursPurse.delete(player);
    }
    speakOption(event);
    const own = ownPageFor(npcId);
    if (!own?.options.includes(option)) return;
    // Nuff's first-meeting menu shares the subsequent menu's healing and goodbye branches.
    const fromQuest = onPage(event) || (FAIRY_NUFF_NPC_IDS.has(npcId) && event.pages?.some(({ page, variants }) =>
      page === "Fairy Nuff" && variants?.includes?.(NUFF_INITIAL_VARIANT)));
    if (!fromQuest) return;
    if (playOwnOption(player, npc, npcId, own.page, own.variant, option)) event.end = true;
  }

  /**
   * The box before Martin's offer. Recorded for a low skill (e0026b10 tick 433); the Wiki has the one for both. The
   * combat sentence alone is other quests' wording for a player who only lacks that (Dragon Slayer I).
   */
  function startWarning(player) {
    const skills = player.getSkillManager();
    const lowSkill = skills.getMaxLevel(Skill.FARMING) < RECOMMENDED_FARMING;
    if (skills.getCombatLevel() >= RECOMMENDED_COMBAT) {
      return lowSkill ? "Before starting this quest, be aware that one or more of your skill levels are lower than recommended." : null;
    }
    return `Before starting this quest, be aware that your combat level is lower than the recommended level of ${RECOMMENDED_COMBAT}.`
      + (lowSkill ? " One or more of your skill levels are also lower than recommended." : "");
  }

  /** Malignius's necromancy questions come back without the one just asked (2031, 2038, 2052). */
  function handleMenu(notice) {
    if (notice.npcId === MARTIN_NPC_ID && notice.prompt === START_PROMPT) notice.warning = startWarning(notice.player);
    if (notice.npcId !== MALIGNIUS_NPC_ID || !notice.chosen) return;
    const options = notice.options ?? [];
    if (!options.some((option) => option.text === MALIGNIUS_NECROMANCY_LAST)) return;
    if (!options.some((option) => option.text === notice.chosen)) return;
    notice.options = options.filter((option) => option.text !== notice.chosen);
  }

  // ==========================================================================
  // Dialogue actions
  // ==========================================================================

  function enchantSecateurs(player) {
    const ids = requiredNatureItems(player).map((entry) => entry.id);
    if (ids.length === 3 && held(player, SECATEURS_ITEM_ID)) {
      // The magic pair takes the secateurs' slot (3271).
      const slot = player.getInventory().getSlotForItemId?.(SECATEURS_ITEM_ID) ?? -1;
      if (slot >= 0) player.getInventory().setItem(slot, new api.core.Item(MAGIC_SECATEURS_ITEM_ID, 1)).refreshItems();
      else player.getInventory().deleteNumber(SECATEURS_ITEM_ID, 1);
      for (const id of ids) player.getInventory().deleteNumber(id, 1);
    }
    if (!hasMagicSecateurs(player)) player.getInventory().adds(MAGIC_SECATEURS_ITEM_ID, 1);
    advance(player, STAGE_HAS_MAGIC_SECATEURS);
  }

  /** The steps after the enchant action: "It is done!" and his farewell. */
  function stepsAfterBlessing(steps) {
    for (let index = 0; index < steps.length; index++) {
      const step = steps[index];
      if (step?.type === "action" && step.id === ENCHANT_ACTION_ID) return steps.slice(index + 1);
      for (const nested of [step?.steps, ...(step?.options ?? []).map((option) => option.steps)]) {
        const rest = Array.isArray(nested) ? stepsAfterBlessing(nested) : null;
        if (rest) return rest;
      }
    }
    return null;
  }

  /** Six ticks into the blessing (3271): the secateurs (the camera is back), then "It is done!". */
  function finishBlessing(player, spiritId, spirit) {
    if (player.isRegistered?.() === false) return;
    if (quest.getStage(player) < STAGE_HAS_MAGIC_SECATEURS || !hasMagicSecateurs(player)) {
      // Inventory actions can remove recipe items while the scene plays.
      if (!hasEnchantingItems(player)) {
        player.sendMessage("You no longer have all the materials needed to bless the secateurs.");
        return;
      }
      enchantSecateurs(player);
    }
    // The lost-pair variant jumps into this same branch, so the normal variant holds the closing lines.
    startTranscript(api, player, spiritId ?? NATURE_SPIRIT_NPC_ID, PAGE, "in-the-nature-grotto-talking-to-the-nature-spirit",
      (steps) => stepsAfterBlessing(steps) ?? [], spirit ?? null);
  }

  function handleActionEvent(event) {
    const { player, npcId, stepId, text } = event;
    if (event.action === GARDENER_REPORTED_ACTION) {
      event.handled = true;
      recordGardener(event);
      return;
    }
    if (stepId === START_WARNING_STEP_ID) {
      // startWarning has shown it, in the words for this player.
      event.handled = true;
      return;
    }
    if (stepId === GROVE_ENTER_ACTION_ID) {
      event.handled = true;
      event.end = true;
      Scenes.enterGroveCopy(player);
      return;
    }
    if (stepId === GROVE_REENTER_ACTION_ID) {
      event.handled = true;
      Scenes.enterGrove(player);
      return;
    }
    if (stepId === RECEIVE_SECATEURS_ACTION_ID) {
      event.handled = true;
      if (!held(player, QUEENS_SECATEURS_ITEM_ID)) player.getInventory().adds(QUEENS_SECATEURS_ITEM_ID, 1);
      return;
    }
    if (stepId === ENCHANT_ACTION_ID && NATURE_SPIRIT_NPC_IDS.has(npcId)) {
      // The scene, started by "Then let us begin...", finishes the conversation itself.
      event.handled = true;
      event.end = true;
      return;
    }
    if (npcId === ZANDAR_NPC_ID && text === ZANDAR_TELEPORT_ACTION) {
      event.handled = true;
      return;
    }
    if (npcId === MALIGNIUS_NPC_ID && text === MALIGNIUS_MUSHROOM_ACTION) {
      // The chat closes as he casts (1952); his scene holds "MMMmmph!" itself.
      event.handled = true;
      event.end = true;
      return;
    }
    if (npcId === MALIGNIUS_NPC_ID && event.action === "receive" && /^magic secateurs$/i.test(String(text ?? ""))) {
      event.handled = true;
      if (held(player, COINS_ITEM_ID, SECATEURS_PRICE) && player.getInventory().getFreeSlots() > 0) {
        player.getInventory().deleteNumber(COINS_ITEM_ID, SECATEURS_PRICE);
        player.getInventory().adds(MAGIC_SECATEURS_ITEM_ID, 1);
      }
      return;
    }
    if (stepId !== COMPLETE_ACTION_ID) return;
    if (!FAIRY_GODFATHER_NPC_IDS.has(npcId)) return;
    event.handled = true;
    event.end = true;
    // The Queen's secateurs are what he takes: a pair dropped during the chat leaves the quest open.
    if (quest.getStage(player) >= STAGE_TANGLEFOOT_DEFEATED && !quest.isComplete(player) && held(player, QUEENS_SECATEURS_ITEM_ID)) {
      player.getInventory().deleteNumber(QUEENS_SECATEURS_ITEM_ID, 1);
      quest.complete(player);
    }
  }

  // ==========================================================================
  // World interactions
  // ==========================================================================

  function recordGardener({ player, npcId }) {
    if (quest.getStage(player) !== STAGE_STARTED) return;
    if (!GARDENER_NPC_IDS.has(npcId)) return;
    const asked = askedGardeners(player);
    if (asked.includes(npcId)) return;
    asked.push(npcId);
    player.setAttribute(GARDENERS_ATTRIBUTE, asked.join(","));
  }

  /**
   * The quest's menu. Its everyday questions stand on the page without an answer (Wiki: `quest=No`), so they are the
   * gardener's own from the Farming talk: which patch and its price (or felling a tree that has grown), the advice
   * (then this menu again), the shop.
   */
  function gardenerMenu(steps, { player, npc, npcId }) {
    const definition = NpcDefinition.forId(npcId);
    // The Falador Park gardeners look after no patch and sell nothing: they have neither Pay nor Trade.
    const farmer = definition?.getActions?.()?.some((action) => /^pay\b/i.test(action ?? ""));
    const { gardenerQuestions } = require("../../skills/farming/Services.Farming"); // at use: it loads core classes
    const everyday = farmer ? Gardeners.menu(definition.getName(), gardenerQuestions(player, npc, definition))[0].options : [];
    return steps.map(step => step.type !== "choice" ? step : {
      ...step,
      options: [
        ...step.options.filter(option => !farmer || option.steps?.length).map(option => option.text !== GARDENER_QUESTION ? option
          : { ...option, steps: [...option.steps, { type: "action", action: GARDENER_REPORTED_ACTION }] }),
        ...everyday,
      ],
    });
  }

  /**
   * The gardeners at stage 10: the next of the five answers, the same menu with "I've already told
   * you everything I suspect." for one asked before (277-281, 864-867), and "I don't think the crops
   * ARE failing" for any after the five (856, 957).
   */
  function talkToGardener(event) {
    const { player, npcId } = event;
    const isGardener = GARDENER_NPC_IDS.has(npcId);
    const asked = askedGardeners(player);
    let variant;
    if (!isGardener) variant = "talking-to-the-gardeners-invalid-gardener";
    else if (asked.includes(npcId)) variant = GARDENER_ALREADY_VARIANT;
    else if (asked.length >= 5) variant = GARDENER_AFTER_FIVE_VARIANT;
    else variant = `talking-to-the-gardeners-gardener-${asked.length + 1}`;
    event.handled = true;
    startTranscript(api, player, npcId, PAGE, variant, (steps) => gardenerMenu(steps, event), event.npc);
  }

  /** Malignius after the quest: his three options, no greeting (4454-4482). */
  function talkToMaligniusAfter(event) {
    const { player, npcId } = event;
    const page = ownPageSteps("Malignius Mortifer", "standard-dialogue");
    const options = MALIGNIUS_AFTER_OPTIONS.map((text) => ({ text, steps: findOption(page, text) ?? [] }));
    if (options.some((option) => !option.steps.length)) return;
    event.handled = startTranscript(api, player, npcId, "Malignius Mortifer", "standard-dialogue",
      () => [{ type: "choice", prompt: MALIGNIUS_AFTER_PROMPT, options }], event.npc);
  }

  function handleNpcInteraction(event) {
    const { player, npcId } = event;
    if (actionOf(event) !== "talk-to") return;
    const stage = quest.getStage(player);
    if (GARDENER_NPC_IDS.has(npcId) || INVALID_GARDENER_NPC_IDS.has(npcId)) {
      if (stage === STAGE_STARTED) talkToGardener(event);
      return;
    }
    if (FAIRY_GODFATHER_NPC_IDS.has(npcId) && stage >= STAGE_TANGLEFOOT_DEFEATED && !quest.isComplete(player)
      && !held(player, QUEENS_SECATEURS_ITEM_ID)) {
      // His only transcript at 80 hands the Queen's secateurs over. Without them neither the Wiki nor a
      // recording gives a line, so he stays silent; the Gate Keeper's grove gives a lost pair back.
      event.handled = true;
      return;
    }
    if (FAIRY_GODFATHER_NPC_IDS.has(npcId) && stage >= STAGE_COMPLETE && ft2Stage(player) === 0) {
      // A chat message, not a box (4201).
      event.handled = true;
      player.sendMessage(GODFATHER_IGNORING);
      return;
    }
    // Swan Song's Malignius steps (and the Wiki page after them) are Swan Song's, from its stage 110.
    if (npcId === MALIGNIUS_NPC_ID && stage >= STAGE_COMPLETE && questStage(player, SWAN_SONG_KEY) < SWAN_SONG_MALIGNIUS_STAGE) {
      talkToMaligniusAfter(event);
    }
  }

  function handleObjectInteraction(event) {
    const { player, objectId } = event;
    if (!GROVE_GAP_OBJECT_IDS.has(objectId)) return;
    event.handled = true;
    if (Scenes.toSource(player, player.getLocation()).getX() <= GROVE_INSIDE_MAX_X) {
      Scenes.leaveGrove(player);
      return;
    }
    const stage = quest.getStage(player);
    if (stage < STAGE_HAS_MAGIC_SECATEURS || !hasMagicSecateurs(player)) {
      if (stage < STAGE_STARTED) {
        player.sendMessage("I'm afraid nobody is allowed in there.");
        return;
      }
      startTranscript(api, player, GATEKEEPER_NPC_ID, GATEKEEPER_PAGE, GATEKEEPER_REFUSAL_VARIANT);
      return;
    }
    const variant =
      stage >= STAGE_TANGLEFOOT_DEFEATED
        ? "shady-grove-re-entering-the-shady-grove-after-obtaining-the-queen-s-secateurs"
        : "shady-grove-entering-the-shady-grove";
    startTranscript(api, player, GATEKEEPER_NPC_ID, PAGE, variant);
  }

  /** The Queen's secateurs are the kill's proof: stage 80 once they are taken (3997), by hand only (Wiki). */
  function handleItemTaken({ player, itemId, amount }) {
    if (itemId !== QUEENS_SECATEURS_ITEM_ID || !(amount > 0)) return;
    if (quest.getStage(player) !== STAGE_HAS_MAGIC_SECATEURS) return;
    advance(player, STAGE_TANGLEFOOT_DEFEATED);
  }

  /**
   * Ends the looping long-dig sequence when the pending dig finishes or is cancelled.
   * The task is keyed by the player's index, so walking away stops it like any other
   * interruptible interaction.
   */
  class DraynorDigTask extends CountdownTask {
    constructor(player) {
      super(player.getIndex(), DRAYNOR_DIG_TICKS, () => finishDraynorDig(player));
      this.draynorPlayer = player;
    }

    onTick() {
      if (this.isRunning() && (this.draynorPlayer.getSkill() !== this || !canContinueDraynorDig(this.draynorPlayer))) this.stop();
    }

    cancel() {
      this.stop();
    }

    stop() {
      const player = this.draynorPlayer;
      const ownsActivity = player.getSkill() === this;
      // Not gated on getAnimation(): Mobile clears it every tick, so it is null by the time the dig ends.
      if (this.isRunning() && ownsActivity && player.getHitpoints() > 0 && !player.isDying) {
        player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
      }
      if (ownsActivity) player.setSkill(null);
      if (draynorDigTasks.get(player) === this) draynorDigTasks.delete(player);
      super.stop();
    }
  }

  function canContinueDraynorDig(player) {
    return player.isRegistered() && player.getHitpoints() > 0 && !player.isDying
      && held(player, SPADE_ITEM_ID) && player.getLocation().isWithinDistance(DRAYNOR_GRAVE_TILE, 1)
      && !!api.core.MapObjects.get(DRAYNOR_GRAVE_OBJECT_ID, DRAYNOR_GRAVE_TILE, player.getPrivateArea());
  }

  function cancelDraynorDig(player) {
    const task = draynorDigTasks.get(player);
    if (task) task.stop();
    draynorDigTasks.delete(player);
  }

  function beginDraynorDig(player, sendOpeningSound) {
    cancelDraynorDig(player);
    if (!canContinueDraynorDig(player)) return true;
    player.getSkillManager().stopSkillable();
    const sequence = CacheDefinitions.getSeqId("human_dig_long") ?? HUMAN_DIG_LONG_SEQUENCE;
    player.performAnimation(new Animation(sequence));
    player.forceChat(DRAYNOR_DIG_OVERHEAD);
    player.getPacketSender().sendTypedMessage(ChatType.SPAM, "You start digging...");
    if (sendOpeningSound) {
      Sounds.sendSound(player, new Sound(DRAYNOR_DIG_SOUND_ID, 1, 0, 1));
    }
    // The capture's second synth: three loops after 25 client cycles.
    Sounds.sendSound(player, new Sound(DRAYNOR_DIG_SOUND_ID, 1, DRAYNOR_DIG_SOUND_DELAY, DRAYNOR_DIG_SOUND_LOOPS));
    const task = new DraynorDigTask(player);
    draynorDigTasks.set(player, task);
    player.setSkill(task);
    TaskManager.submit(task);
    return true;
  }

  function finishDraynorDig(player) {
    if (player.getSkill() !== draynorDigTasks.get(player) || !canContinueDraynorDig(player)) return;
    if (held(player, DRAYNOR_SKULL_ITEM_ID)) {
      player.sendMessage("You dig the grave but find nothing.");
      return;
    }
    if (player.getBanks().some(bank => bank?.getAmount(DRAYNOR_SKULL_ITEM_ID) > 0)) {
      player.sendMessage("I think I've already stored the skull in my bank.");
      return;
    }
    if (player.getInventory().getFreeSlots() === 0) {
      player.getInventory().full();
      return;
    }
    player.getInventory().adds(DRAYNOR_SKULL_ITEM_ID, 1);
    player.sendMessage("You dig up a skull.");
  }

  /** The Draynor skull is dug from the manor grave, quest or no quest. */
  function digDraynorGrave(player, sendOpeningSound = true) {
    const at = player.getLocation();
    if (!at.isWithinDistance(DRAYNOR_GRAVE_TILE, 1)) return false;
    if (!api.core.MapObjects.get(DRAYNOR_GRAVE_OBJECT_ID, DRAYNOR_GRAVE_TILE, player.getPrivateArea())) return false;
    return beginDraynorDig(player, sendOpeningSound);
  }

  function handleSpadeDig({ player }) {
    // The shared Spade Dig handler has already sent the opening 1470/loops=1 sound.
    return digDraynorGrave(player, false);
  }

  function handleSpadeOnGrave(event) {
    if (event.itemId !== SPADE_ITEM_ID || event.objectId !== DRAYNOR_GRAVE_OBJECT_ID) return;
    if (!Location.isSameTile(event.location, DRAYNOR_GRAVE_TILE)) return;
    event.handled = digDraynorGrave(event.player);
  }

  /**
   * Only magic secateurs harm the Tanglefoot and its babies (the Wiki), and what is in hand as the hit is rolled decides.
   * rsprox.com b85fec742e26406f99241ade6214c86a (rev 241): a spell pays its own experience alone (ticks 2990-3023), a
   * bare-handed swing none (3033, 3037); secateurs drawn while a spell flies don't make it hurt (3023-3025), and taken
   * off as their own hit lands they still deal its 10 (3028-3029).
   */
  function tanglefootImmune(event) {
    if (event.attacker?.isPlayer?.() && !wieldsMagicSecateurs(event.attacker)) event.immune = true;
  }

  /**
   * `magic:thrall-attack`: a thrall's hit skips the hit-modify hooks, so the Tanglefoot's immunity is
   * applied here. The Wiki: it "cannot be damaged by any other means" than magic secateurs, "with the
   * exception of a ring of recoil". The thrall still attacks; no hit lands.
   */
  function handleThrallAttack(event) {
    const target = event?.target;
    if (SECATEURS_ONLY_NPC_IDS.has(target?.getContentId?.() ?? target?.getId?.())) event.cancelled = true;
  }

  /** A melee swing with anything else says so on the swing (1001455 ticks 3033, 3037; 424 tick 18688). */
  function handleHitQueued({ player, target, hit }) {
    if (!SECATEURS_ONLY_NPC_IDS.has(target?.getContentId?.() ?? target?.getId?.())) return;
    if (wieldsMagicSecateurs(player)) return;
    if (hit?.getCombatType?.() !== api.core.CombatType.MELEE) return;
    player.sendMessage("I can't deal any damage...");
  }

  function handleStageChanged({ player, key }) {
    if (key === quest.key || key === FT2_KEY) sendProgressVarbits(player);
  }

  function handleLogin({ player }) {
    migrateStage({ player });
    refreshQuestList(player);
    sendProgressVarbits(player);
  }

  function handleBootstrap({ player }) {
    migrateStage({ player });
    sendProgressVarbits(player);
  }

  function handleLogout({ player }) {
    cancelDraynorDig(player);
    Scenes.cleanup(player);
  }

  function handlePlayerDeath({ player }) {
    cancelDraynorDig(player);
    Scenes.cleanup(player);
  }

  // ==========================================================================
  // Journal and rewards
  // ==========================================================================

  function buildJournal(player, questHandle) {
    return buildLines({
      stage: questHandle.getStage(player),
      gardeners: reportedGardeners(player),
      items: requiredNatureItems(player).map((entry) => entry.name),
      measure: (text) => api.core.ChatTextLayout.width(text),
    });
  }

  function grantReward(player) {
    player.getSkillManager().addExperiences(Skill.FARMING, 3500);
    player.getSkillManager().addExperiences(Skill.ATTACK, 2000);
    player.getSkillManager().addExperiences(Skill.MAGIC, 1000);
  }

  api.persistAttribute(GARDENERS_ATTRIBUTE);
  api.persistAttribute(MALIGNIUS_ASKED_ATTRIBUTE);
  api.persistAttribute(NATURE_ITEMS_ATTRIBUTE);
  api.persistAttribute(NUFF_MET_ATTRIBUTE, 0);
  api.persistAttribute(STAGE_SCHEMA_ATTRIBUTE, 0);

  quest = registerQuest(api, {
    key: "fairytale_i_growing_pains",
    name: QUEST_NAME,
    varpId: VARP_FAIRYTALE,
    varbitId: VARBIT_FAIRYTALE_QUEST,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 2,
    xpRewards: [
      { skillId: Skill.FARMING.getIndex(), amount: 3500, label: "Farming" },
      { skillId: Skill.ATTACK.getIndex(), amount: 2000, label: "Attack" },
      { skillId: Skill.MAGIC.getIndex(), amount: 1000, label: "Magic" },
    ],
    // The scroll (4181): the Queen's secateurs as its model, "Some Magic Secateurs" after the XP.
    rewardItemLabel: "Some Magic Secateurs",
    scrollItemId: QUEENS_SECATEURS_ITEM_ID,
    scrollItemZoom: SCROLL_SECATEURS_ZOOM,
    scrollItemPosition: SCROLL_SECATEURS_POSITION,
    completionJingleId: COMPLETION_JINGLE,
    completionJingleLengthMs: 5869,
    buildJournal,
    onReward: grantReward,
  });

  // League start-quest and quest-pack completion runs before the Quests plugin's
  // login hooks (modes/ loads first). Until this save's one-shot migration has
  // stamped the schema, an 80 is the old completed value, not the new Tanglefoot
  // stage, so it must not be completed (and rewarded) a second time.
  const isComplete = quest.isComplete.bind(quest);
  quest.isComplete = (player) => {
    if (!(Number(player.getAttribute(STAGE_SCHEMA_ATTRIBUTE)) >= STAGE_SCHEMA)
      && quest.getStage(player) === LEGACY_STAGE_COMPLETE) return true;
    return isComplete(player);
  };

  // The magic secateurs swing with a sound of their own, in every style: Stab (b85fec74 ticks 2876-2894, 39e3bdf7
  // ticks 77-228) and Slash (b85fec74 ticks 2899-2940). The stab's animation is the item's `attackAnim`.
  api.registerWeaponProfile({ itemIds: [MAGIC_SECATEURS_ITEM_ID], attackSound: new Sound(SYNTH_SECATEURS, 1, 0, 0) });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onCustomEvent("npc-dialogue:choice", handleDialogueChoice);
  api.onCustomEvent("npc-dialogue:menu", handleMenu);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:action", handleActionEvent);
  api.onCustomEvent("quest:stage-changed", handleStageChanged);
  api.onCustomEvent("combat:hit-queued", handleHitQueued);
  api.onCustomEvent("magic:thrall-attack", handleThrallAttack);
  api.onNpcInteraction(handleNpcInteraction);
  api.onObjectInteraction(handleObjectInteraction);
  api.onCustomEvent("ground-items:taken", handleItemTaken);
  api.onItemOnObject(handleSpadeOnGrave, { noted: false });
  api.onItemAction("Spade", { Dig: handleSpadeDig });
  api.onNpcImmune([...SECATEURS_ONLY_NPC_IDS], tanglefootImmune);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
  api.onPlayerDeath(handlePlayerDeath);
  api.onCustomEvent("player:bootstrap-complete", handleBootstrap);
};
