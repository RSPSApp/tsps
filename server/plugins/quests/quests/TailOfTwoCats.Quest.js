/**
 * A Tail of Two Cats (members).
 *
 * The words come from the "A Tail of Two Cats" transcript page (OSRS Wiki); this
 * plugin supplies the variant selector for Unferth, Bob, Hild, Gertrude, Reldo, the
 * Sphinx, the Apothecary and the player's cat, the start hook, the prose-condition
 * answers, the catspeak-amulet enchant, the five Unferth chores (bed, fireplace,
 * table, shears/patch), the doctor/nurse disguise and cure, and the Sphinx's cutscene
 * as its transcript. tailoftwocats/ has the talks' guard, their recorded lines and Bob's
 * holiday (the scene in his last talk).
 *
 * Stage lives in varbit 1028 "twocats_quest" (varp 568, bits 0-6). Evidence:
 * `yarn dump:cs2 4024` maps quest DB row 142 ("quest_tailoftwocats" gameval; table-0
 * row "Tail of Two Cats, A", whose col 25 names Icthlarin's Little Helper's row 75)
 * to `get_varbit 1028`; the gameval dump names varbit 1028 `twocats_quest` on varp
 * 568. The quest DB row's completion stage (col 19) is 70, so completionValue 70.
 *
 * The chores use the quest's own sub-varbits of varp 568, because the cache's object
 * and NPC multi transforms read them: 1029 tidyhouse (0/1; bed multi 9438 -> 9437
 * "Make"/9436), 1030 warmhuman (1 logs, 2 lit; fireplace multi 9442 -> 9441/9439),
 * 1031 feedhuman (1 empty, 2 milk, 3 cake, 4 both; table multi 9435), 1032 tidyhuman
 * (8 sheared; Unferth multi 6202 -> 4237-4241), 1033 tidygarden (3 raked, 4 planted,
 * 8 grown; patch multi 9399 -> 9400-9408). QuestHelper's ATailOfTwoCats uses the same
 * completion values (madeBed 1, litLogs 2, placedCake 3, placedMilk 4, usedShears 8,
 * grownPotatoes 8).
 *
 * Stages: 1 started (Hild), 2 amulet enchanted (find Bob), 3 found Bob (ask Gertrude),
 * 4 asked Gertrude (ask Reldo), 5 asked Reldo (return to Bob), 6 told Bob (see the
 * Sphinx), 10 Sphinx cutscene done, chores list (Bob away), 20 chores done, 30 Unferth
 * ill, 40 Apothecary told (disguise), 50 Unferth cured, 60 Bob's holiday cutscene
 * (back in Burthorpe), 70 complete. The durable values are this plugin's and are
 * preserved for existing saves; `WIRE_STAGE` maps them to the Quest Helper keys
 * (0, 5, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70) actually written to
 * varbit 1028, with 10 once Hild has asked for the runes and 28 once Reldo reads. The
 * cache pins the completion threshold (70, DB row 142 col 19).
 *
 * Rewards per the OSRS Wiki: 2 Quest points, a Doctor's hat or Nurse hat, and a
 * present containing two antique lamps (2,500 XP each in skills over 30) and a mouse
 * toy. 5 Kudos are not modelled (no museum Kudos tracking).
 *
 * Gaps / approximations:
 *  - Bob spawns at Unferth's house (2924,3565, npc-spawns.json) and roams from
 *    there (Wiki: up to 30,000 tiles, Misthalin, Asgarnia and the northern desert,
 *    not the Wilderness or past the Shantay Pass): tailoftwocats/Roaming.TailOfTwoCats.js
 *    walks him in legs to random reachable tiles, and spawns him alone from his row at
 *    server start so he is out before anyone visits Burthorpe. Ours: how often he sets off,
 *    how far a leg goes, when a stalled leg is given up and the box his region is
 *    drawn as. The catspeak amulet(e)'s Open/Locate points at the nearest roaming Bob
 *    (tailoftwocats/Locator.TailOfTwoCats.js, which lists what is ours). Bob is
 *    hidden (varbit 6144) while he is away with Neite, when the amulet finds
 *    nobody, and shown again once Unferth is cured; Neite's world spawn
 *    (6201 -> 4236, varbit 6145) is revealed from then on.
 *  - The Sphinx's long cutscene has no public recording: its lines play as a talk and its
 *    stage directions come as chat lines. The summary is as recorded.
 *  - The patch grows after 20 minutes (wiki: 15-35); MCP advance_time advances it.
 *    potatoes' "milk placed first" table state (feedhuman 2) has no wiki message.
 *  - Object prompts the transcript lacks (needing 4 seeds/a dibber, no logs in the
 *    fireplace, not holding a vial) use plain game messages.
 */
const { rewardSlot } = require("../../interface/RewardItem");

module.exports = function registerTailOfTwoCatsQuest(api) {
  const {
    Animation,
    BonusManager,
    ChatType,
    CountdownTask,
    Skill,
    Equipment,
    Flag,
    Graphic,
    ItemDefinition,
    ItemIdentifiers,
    Location,
    NpcIdentifiers,
    ObjectIdentifiers,
    TaskManager,
  } = api.core;
  const { registerQuest, refreshQuestList, loadTranscripts, questStartMessage } =
    require("../QuestRuntime");
  const { ownsAnywhere } = require("../OwnedItems.Quests");
  const createPlantGrowth = require("../PlantGrowth.Quests");
  const { talkMaySetOff } = require("../../world/LastClick");
  const { createLocator } = require("../tailoftwocats/Locator.TailOfTwoCats");
  const { createRoaming } = require("../tailoftwocats/Roaming.TailOfTwoCats");
  const Talks = require("../tailoftwocats/Talk.TailOfTwoCats").createGuard(api);
  const { createHoliday, FIRST_STEP, LAST_STEP } = require("../tailoftwocats/Holiday.TailOfTwoCats");
  const Holiday = createHoliday(api, Talks, { back: backFromHoliday });

  const PAGE = "A Tail of Two Cats";
  const PREREQUISITE_KEY = "ictlharins_little_helper";

  // Varbits (varp 568 "twocats_var"); see the header for the evidence.
  const VARBIT_TWOCATS_QUEST = 1028;
  const VARBIT_RELDO_READS = 1036; // twocats_reldo
  const SEQ_READ_BOOK = 1350; // human_readbook
  const VARP_TWOCATS = 568;
  const VARBIT_CHORES_TIDYHOUSE = 1029;
  const VARBIT_CHORES_WARMHUMAN = 1030;
  const VARBIT_CHORES_FEEDHUMAN = 1031;
  const VARBIT_CHORES_TIDYHUMAN = 1032;
  const VARBIT_CHORES_TIDYGARDEN = 1033;
  const VARBIT_GOT_REWARD = 1035; // twocats_gotreward
  const VARBIT_BOB_INVISIBLE = 6144; // varp 1687 bit 9
  const VARBIT_NIETE_VISIBLE = 6145; // varp 1687 bit 10

  const STAGE_STARTED = 1;
  const STAGE_AMULET_ENCHANTED = 2;
  const STAGE_FOUND_BOB = 3;
  const STAGE_ASKED_GERTRUDE = 4;
  const STAGE_ASKED_RELDO = 5;
  const STAGE_TOLD_BOB = 6;
  const STAGE_CHORES = 10;
  const STAGE_CHORES_DONE = 20;
  const STAGE_MEDICAL = 30;
  const STAGE_APOTHECARY = 40;
  const STAGE_CURED = 50;
  const STAGE_BOB_BACK = 60;
  const STAGE_COMPLETE = 70;

  // Durable stage -> Quest Helper/OSRS varbit 1028 value. The durable values stay
  // as they are so existing saves keep their meaning; only the transmitted wire
  // value uses the helper's stage keys.
  const WIRE_STAGE = new Map([
    [STAGE_STARTED, 5], // talkToHild
    [STAGE_AMULET_ENCHANTED, 15], // findBob/talkToBob
    [STAGE_FOUND_BOB, 20], // talkToGertrude
    [STAGE_ASKED_GERTRUDE, 25], // talkToReldo
    [STAGE_ASKED_RELDO, 30], // findBobAgain/talkToBobAgain
    [STAGE_TOLD_BOB, 35], // talkToSphinx
    [STAGE_CHORES, 40], // doChores
    [STAGE_CHORES_DONE, 45], // reportToUnferth
    [STAGE_MEDICAL, 50], // talkToApoth
    [STAGE_APOTHECARY, 55], // talkToUnferthAsDoctor
    [STAGE_CURED, 60], // findBobToFinish/talkToBobToFinish
    [STAGE_BOB_BACK, 65], // talkToUnferthToFinish
    [STAGE_COMPLETE, 70], // cache completion threshold
  ]);
  const WIRE_RELDO_READS = 28;
  /** Hild has said what she needs, still on STAGE_STARTED: rsprox.com dee90af81a064f0c9aef3eb9bf6127e5 t16767. */
  const WIRE_HILD_ASKS = 10;
  function wireStage(stage, player) {
    if (stage === STAGE_STARTED && player && hasFlag(player, BIT_HILD_MET)) return WIRE_HILD_ASKS;
    return WIRE_STAGE.get(stage) ?? stage;
  }

  // ------------------------------------------------------------------ NPCs

  const UNFERTH_NPC_IDS = new Set([
    NpcIdentifiers.UNFERTH, // 4237 bald
    NpcIdentifiers.UNFERTH_2, // 4238 short hair
    NpcIdentifiers.UNFERTH_3, // 4239 medium hair
    NpcIdentifiers.UNFERTH_4, // 4240 spikey hair
    NpcIdentifiers.UNFERTH_5, // 4241 long hair
  ]);
  const UNFERTH_NPC_ID = NpcIdentifiers.UNFERTH; // 4237, the chathead for object variants
  const BOB_NPC_IDS = new Set([NpcIdentifiers.BOB]); // 8034, resolved from the static 4113
  /** Neite: spawn 4211 (3298,2757) resolves to NEITE_2 (8035); the other forms are her Sophanem spots. */
  const NEITE_NPC_IDS = new Set([
    NpcIdentifiers.NEITE, NpcIdentifiers.NEITE_2, NpcIdentifiers.NEITE_3, NpcIdentifiers.NEITE_4, NpcIdentifiers.NEITE_5, 4211,
  ]);
  /**
   * The world's Bob: death_growncat_black (4113), shown as death_growncat_black_vis (8034) by varbit bob_invisible.
   * Every recording of him is this pair, so the amulet does not point at a plain 8034.
   */
  const BOB_SPAWN_NPC_ID = api.core.CacheDefinitions.getNpcId("death_growncat_black");
  const BOB_HOME = [2924, 3565, 0]; // npc-spawns.json, outside Unferth's house
  const HILD_NPC_ID = NpcIdentifiers.HILD_2; // 4112
  const GERTRUDE_NPC_IDS = new Set([
    NpcIdentifiers.GERTRUDE, // 7284
    NpcIdentifiers.GERTRUDE_2, // 7723
  ]);
  const RELDO_NPC_IDS = new Set([
    NpcIdentifiers.RELDO, // 4242
    NpcIdentifiers.RELDO_2, // 4243
  ]);
  const SPHINX_NPC_IDS = new Set([
    NpcIdentifiers.SPHINX, // 2637
    NpcIdentifiers.SPHINX_2, // 4209
  ]);
  const APOTHECARY_NPC_ID = NpcIdentifiers.APOTHECARY; // 5036
  const CAT_FOLLOWER_NPC_IDS = new Set([
    NpcIdentifiers.CAT, // 1619
    NpcIdentifiers.CAT_2, // 1620
    NpcIdentifiers.CAT_3, // 1621
    NpcIdentifiers.CAT_4, // 1622
    NpcIdentifiers.CAT_5, // 1623
    NpcIdentifiers.CAT_6, // 1624
    NpcIdentifiers.KITTEN_2, // 5591
    NpcIdentifiers.KITTEN_3, // 5592
    NpcIdentifiers.KITTEN_4, // 5593
    NpcIdentifiers.KITTEN_5, // 5594
    NpcIdentifiers.KITTEN_6, // 5595
    NpcIdentifiers.KITTEN_7, // 5596
    NpcIdentifiers.HELL_KITTEN, // 5597
    NpcIdentifiers.OVERGROWN_CAT, // 5598
    NpcIdentifiers.OVERGROWN_CAT_2, // 5599
    NpcIdentifiers.OVERGROWN_CAT_3, // 5600
    NpcIdentifiers.OVERGROWN_CAT_4, // 5601
    NpcIdentifiers.OVERGROWN_CAT_5, // 5602
    NpcIdentifiers.OVERGROWN_CAT_6, // 5603
    NpcIdentifiers.OVERGROWN_HELLCAT, // 5604
    NpcIdentifiers.HELLCAT, // 1625
    NpcIdentifiers.LAZY_CAT, // 1626
    NpcIdentifiers.LAZY_CAT_2, // 1627
    NpcIdentifiers.LAZY_CAT_3, // 1628
    NpcIdentifiers.LAZY_CAT_4, // 1629
    NpcIdentifiers.LAZY_CAT_5, // 1630
    NpcIdentifiers.LAZY_CAT_6, // 1631
    NpcIdentifiers.LAZY_HELLCAT, // 1632
    NpcIdentifiers.WILY_CAT, // 5584
    NpcIdentifiers.WILY_CAT_2, // 5585
    NpcIdentifiers.WILY_CAT_3, // 5586
    NpcIdentifiers.WILY_CAT_4, // 5587
    NpcIdentifiers.WILY_CAT_5, // 5588
    NpcIdentifiers.WILY_CAT_6, // 5589
    NpcIdentifiers.WILY_HELLCAT, // 5590
  ]);
  const QUEST_NPC_IDS = new Set([
    ...UNFERTH_NPC_IDS,
    ...BOB_NPC_IDS,
    ...NEITE_NPC_IDS,
    ...GERTRUDE_NPC_IDS,
    ...RELDO_NPC_IDS,
    ...SPHINX_NPC_IDS,
    ...CAT_FOLLOWER_NPC_IDS,
    HILD_NPC_ID,
    APOTHECARY_NPC_ID,
  ]);

  // ------------------------------------------------------------------ items

  const CATSPEAK_AMULET_ITEM_IDS = new Set([
    ItemIdentifiers.CATSPEAK_AMULET, // 4677
    ItemIdentifiers.CATSPEAK_AMULET_E_, // 6544
  ]);
  const CATSPEAK_AMULET_ITEM_ID = ItemIdentifiers.CATSPEAK_AMULET;
  const CATSPEAK_AMULET_E_ITEM_ID = ItemIdentifiers.CATSPEAK_AMULET_E_;
  const CAT_ITEM_IDS = [
    ItemIdentifiers.PET_KITTEN, // 1555
    ItemIdentifiers.PET_KITTEN_2, // 1556
    ItemIdentifiers.PET_KITTEN_3, // 1557
    ItemIdentifiers.PET_KITTEN_4, // 1558
    ItemIdentifiers.PET_KITTEN_5, // 1559
    ItemIdentifiers.PET_KITTEN_6, // 1560
    ItemIdentifiers.PET_CAT, // 1561
    ItemIdentifiers.PET_CAT_2, // 1562
    ItemIdentifiers.PET_CAT_3, // 1563
    ItemIdentifiers.PET_CAT_4, // 1564
    ItemIdentifiers.PET_CAT_5, // 1565
    ItemIdentifiers.PET_CAT_6, // 1566
    ItemIdentifiers.PET_CAT_7, // 1567
    ItemIdentifiers.PET_CAT_8, // 1568
    ItemIdentifiers.PET_CAT_9, // 1569
    ItemIdentifiers.PET_CAT_10, // 1570
    ItemIdentifiers.PET_CAT_11, // 1571
    ItemIdentifiers.PET_CAT_12, // 1572
    ItemIdentifiers.OVERGROWN_HELLCAT, // 7581
    ItemIdentifiers.HELL_CAT, // 7582
    ItemIdentifiers.HELL_KITTEN, // 7583
    ItemIdentifiers.LAZY_CAT, // 6549
    ItemIdentifiers.LAZY_CAT_2, // 6550
    ItemIdentifiers.LAZY_CAT_3, // 6551
    ItemIdentifiers.LAZY_CAT_4, // 6552
    ItemIdentifiers.LAZY_CAT_5, // 6553
    ItemIdentifiers.LAZY_CAT_6, // 6554
    ItemIdentifiers.WILY_CAT, // 6555
    ItemIdentifiers.WILY_CAT_2, // 6556
    ItemIdentifiers.WILY_CAT_3, // 6557
    ItemIdentifiers.WILY_CAT_4, // 6558
    ItemIdentifiers.WILY_CAT_5, // 6559
    ItemIdentifiers.WILY_CAT_6, // 6560
    ItemIdentifiers.LAZY_HELL_CAT, // 7584
    ItemIdentifiers.WILY_HELLCAT, // 7585
  ];
  const DEATH_RUNE_ITEM_ID = ItemIdentifiers.DEATH_RUNE; // 560
  const CHOCOLATE_CAKE_ITEM_IDS = new Set([
    ItemIdentifiers.CHOCOLATE_CAKE, // 1897
    ItemIdentifiers.CHOCOLATE_CAKE_2, // 1898
  ]);
  const BUCKET_OF_MILK_ITEM_IDS = new Set([
    ItemIdentifiers.BUCKET_OF_MILK, // 1927
    ItemIdentifiers.BUCKET_OF_MILK_2, // 1928
  ]);
  const TINDERBOX_ITEM_ID = ItemIdentifiers.TINDERBOX;
  const SHEARS_ITEM_IDS = new Set([
    ItemIdentifiers.SHEARS, // 1735
    ItemIdentifiers.SHEARS_2, // 1736
    ItemIdentifiers.SHEARS_3, // 5603
  ]);
  const RAKE_ITEM_IDS = new Set([
    ItemIdentifiers.RAKE, // 5341
    ItemIdentifiers.RAKE_2, // 5342
  ]);
  const SEED_DIBBER_ITEM_IDS = new Set([
    ItemIdentifiers.SEED_DIBBER, // 5343
    ItemIdentifiers.SEED_DIBBER_2, // 5344
  ]);
  const POTATO_SEED_ITEM_ID = ItemIdentifiers.POTATO_SEED; // 5318
  const VIAL_OF_WATER_ITEM_IDS = new Set([
    ItemIdentifiers.VIAL_OF_WATER, // 227
    ItemIdentifiers.VIAL_OF_WATER_2, // 228
  ]);
  const ROBE_TOP_ITEM_IDS = new Set([
    ItemIdentifiers.DESERT_SHIRT, // 1833
    ItemIdentifiers.DESERT_SHIRT_2, // 1834
    ItemIdentifiers.DRUIDS_ROBE_TOP, // 540
    ItemIdentifiers.DRUIDS_ROBE_TOP_2, // 541
  ]);
  const ROBE_BOTTOM_ITEM_IDS = new Set([
    ItemIdentifiers.DESERT_ROBE, // 1835
    ItemIdentifiers.DESERT_ROBE_2, // 1836
    ItemIdentifiers.DRUIDS_ROBE, // 538
    ItemIdentifiers.DRUIDS_ROBE_2, // 539
  ]);
  const DOCTORS_HAT_ITEM_ID = ItemIdentifiers.DOCTORS_HAT; // 6547
  const NURSE_HAT_ITEM_ID = ItemIdentifiers.NURSE_HAT; // 6548
  const RECIPE_ITEM_ID = ItemIdentifiers.RECIPE; // 6546
  const CHORES_ITEM_ID = ItemIdentifiers.CHORES; // 6545
  const PRESENT_ITEM_ID = ItemIdentifiers.PRESENT; // 6542
  const MOUSE_TOY_ITEM_ID = ItemIdentifiers.MOUSE_TOY; // 6541
  const ANTIQUE_LAMP_ITEM_ID = ItemIdentifiers.ANTIQUE_LAMP_2; // 6543
  const LAMP_EXPERIENCE = 2500;
  const STRANGE_PLACE = 470; // the track that comes with the list of chores (f9b30c6f79494ebc8a358e863230864c t944)

  // ------------------------------------------------------------------ objects

  const PATCH_OBJECT_ID = 9399; // twocats_patch multi, Unferth's patch
  const TABLE_OBJECT_ID = 9435; // twocats_table multi
  const BED_OBJECT_ID = 9438; // twocats_bed multi
  const FIREPLACE_OBJECT_ID = 9442; // twocats_fireplace multi
  const BOOKCASE_OBJECT_ID = ObjectIdentifiers.BOOKCASE_38; // 9443

  // ------------------------------------------------------------------ state

  const FLAGS_ATTRIBUTE = "quest.a_tail_of_two_cats.flags";
  const CHORES_ATTRIBUTE = "quest.a_tail_of_two_cats.chores";
  const HAT_ATTRIBUTE = "quest.a_tail_of_two_cats.hat";
  const PATCH_ATTRIBUTE = "quest.a_tail_of_two_cats.patch";

  const BIT_HILD_MET = 1 << 0;

  /** Hild's spell (rsprox.com dee90af81a064f0c9aef3eb9bf6127e5 t16788), its spotanim's height in the packet's units. */
  const ENCHANT = { seq: 720, spotanim: 154, height: 92, sound: 139, ticks: 2 };

  const HAT_DOCTOR = 0;
  const HAT_NURSE = 1;

  const TIDY_HOUSE_BITS = { shift: 0, mask: 0x1 };
  const WARM_HUMAN_BITS = { shift: 1, mask: 0x3 };
  const FEED_HUMAN_BITS = { shift: 3, mask: 0x7 };
  const TIDY_HUMAN_BITS = { shift: 6, mask: 0xf };
  const TIDY_GARDEN_BITS = { shift: 10, mask: 0xf };

  const PATCH_GROWTH_MS = 20 * 60 * 1000; // wiki: 15-35 minutes

  /** The tile just outside Unferth's house, used by the Sphinx teleport. */
  const BURTHORPE_TELEPORT = new Location(2923, 3563, 0);

  const CLEAN_MESSAGES = new Map([
    ["3GqgYz", "The table is bare."],
    ["dyw-c-", "The table has an empty cake stand and empty milk glass on it."],
    ["vXAoOg", "The table has a chocolate cake and empty milk glass on it."],
    ["eIUeQY", "The table has a chocolate cake and full milk glass on it."],
  ]);

  /** Cutscene stage directions that have no executable contract. */
  const CUTSCENE_ACTION_IDS = new Set([
    "oM_XLm", "sFWpWr", "rTsL08", "QPBp_6", "ldKrip", "w3r0oK",
  ]);

  let quest;
  let transcriptData = null;
  const lampPending = new WeakMap();
  /** Player -> what their search of Unferth's bookcase finds: "recipe", "no space" or "nothing". */
  const bookcaseFinds = new WeakMap();
  const HILD_RECLAIM_VARIANT = "standard-dialogue-after-completing-a-tale-of-two-cats-and-losing-the-catspeak-amulet-e";
  const BOB_RECLAIM_VARIANT = "reclaiming-mouse-toy";

  // ------------------------------------------------------------------ helpers

  const held = (player, itemId, amount = 1) => player.getInventory().getAmount(itemId) >= amount;

  function giveItem(player, itemId) {
    const inventory = player.getInventory();
    if (inventory.getFreeSlots() <= 0) return false;
    const previous = inventory.getAmount(itemId);
    inventory.adds(itemId, 1);
    return inventory.getAmount(itemId) === previous + 1;
  }

  function isQuestComplete(player, key) {
    const request = { player, key, complete: null };
    api.emitCustomEvent("quest:is-complete", request);
    if (typeof request.complete === "boolean") return request.complete;
    const stage = Number(player.getAttribute(`quest.${key}.stage`));
    return Number.isFinite(stage) && stage >= 2;
  }

  function flags(player) {
    return Number(player.getAttribute(FLAGS_ATTRIBUTE)) || 0;
  }

  function hasFlag(player, flag) {
    return (flags(player) & flag) !== 0;
  }

  function setFlag(player, flag) {
    player.setAttribute(FLAGS_ATTRIBUTE, flags(player) | flag);
  }

  function chores(player) {
    return Number(player.getAttribute(CHORES_ATTRIBUTE)) || 0;
  }

  function choreValue(player, bits) {
    return (chores(player) >>> bits.shift) & bits.mask;
  }

  function saveChore(player, bits, value) {
    const packed = (chores(player) & ~(bits.mask << bits.shift)) | ((value & bits.mask) << bits.shift);
    player.setAttribute(CHORES_ATTRIBUTE, packed);
  }

  function setChore(player, varbitId, bits, value) {
    saveChore(player, bits, value);
    player.getPacketSender().sendVarbit(varbitId, value & bits.mask);
  }

  const tidyHouse = (player) => choreValue(player, TIDY_HOUSE_BITS);
  const warmHuman = (player) => choreValue(player, WARM_HUMAN_BITS);
  const feedHuman = (player) => choreValue(player, FEED_HUMAN_BITS);
  const tidyHuman = (player) => choreValue(player, TIDY_HUMAN_BITS);

  /**
   * Unferth's hair as the client shows it (varbit 1032: 0 bald to 4 long, then cut back in 4 snips): it grows as the quest
   * goes on, 1 when Hild asks for the runes, 2 with the amulet enchanted, 3 once Reldo has told of Robert the Strong
   * (rsprox.com dee90af81a064f0c9aef3eb9bf6127e5 t16767, t16788, t17880) and 4 with the chores (f9b30c6f79494ebc8a358e863230864c t944).
   */
  function shownHair(player, stage = quest.getStage(player)) {
    const grown = stage >= STAGE_CHORES ? 4 : stage >= STAGE_ASKED_RELDO ? 3 : stage >= STAGE_AMULET_ENCHANTED ? 2
      : stage === STAGE_STARTED && hasFlag(player, BIT_HILD_MET) ? 1 : 0;
    return Math.max(tidyHuman(player), grown);
  }
  const tidyGarden = (player) => choreValue(player, TIDY_GARDEN_BITS);
  const setTidyHouse = (player, value) => setChore(player, VARBIT_CHORES_TIDYHOUSE, TIDY_HOUSE_BITS, value);
  const setWarmHuman = (player, value) => setChore(player, VARBIT_CHORES_WARMHUMAN, WARM_HUMAN_BITS, value);
  const setFeedHuman = (player, value) => setChore(player, VARBIT_CHORES_FEEDHUMAN, FEED_HUMAN_BITS, value);
  const setTidyHuman = (player, value) => setChore(player, VARBIT_CHORES_TIDYHUMAN, TIDY_HUMAN_BITS, value);
  const setTidyGarden = (player, value) => setChore(player, VARBIT_CHORES_TIDYGARDEN, TIDY_GARDEN_BITS, value);

  function hatType(player) {
    return Number(player.getAttribute(HAT_ATTRIBUTE)) === HAT_NURSE ? HAT_NURSE : HAT_DOCTOR;
  }

  function catFollower(player) {
    const world = api.getWorld();
    if (!world?.getNpcs) return null;
    for (const npc of world.getNpcs()) {
      if (npc && npc.getOwner?.() === player && CAT_FOLLOWER_NPC_IDS.has(npc.getId())) return npc;
    }
    return null;
  }

  const hasCatFollower = (player) => catFollower(player) !== null;

  /** A cat with the player, or kept somewhere: the bank, their house. */
  function ownsCat(player) {
    if (hasCatFollower(player)) return true;
    return CAT_ITEM_IDS.some((itemId) => {
      if (held(player, itemId) || ownsAnywhere(api, player, itemId)) return true;
      const request = { player, itemId, held: false };
      api.emitCustomEvent("pets:held-elsewhere", request);
      return request.held;
    });
  }

  /**
   * A cat carried in the pack jumps out to follow as the quest's talks begin (OSRS Wiki), and miaows on the topic reply or one tick after a direct talk or final chore:
   * rsprox.com dee90af81a064f0c9aef3eb9bf6127e5 t16604, t16726, t17444, t17579, t17772; f9b30c6f79494ebc8a358e863230864c
   * t697, t872, t2778, t2798, t2928; 91ccd60ef3f64047adcb3029131b470a t501, t738. With another follower out it stays where it is.
   */
  function letCatOut(player, onTopic = false) {
    const current = { player, pet: null };
    api.emitCustomEvent("pets:current", current);
    if (current.pet) return;
    const inventory = player.getInventory(), items = inventory.getItems();
    const slot = items.findIndex((item) => item && CAT_ITEM_IDS.includes(item.getId()));
    if (slot < 0) return;
    const item = items[slot];
    inventory.set(slot, new api.core.Item(-1, 0));
    const request = { player, itemId: item.getId(), summoned: false, following: false, pet: null };
    api.emitCustomEvent("pets:summon", request);
    if (!request.summoned) inventory.set(slot, item);
    inventory.refreshItems();
    if (!request.summoned || !request.following) return;
    const miaow = () => {
      if (request.pet?.isRegistered()) request.pet.forceChat("Miaow!");
    };
    if (onTopic) miaow();
    else TaskManager.submit(new CountdownTask({}, 1, miaow));
  }

  function wearingCatspeak(player) {
    const amulet = player.getEquipment().get(Equipment.AMULET_SLOT);
    return CATSPEAK_AMULET_ITEM_IDS.has(amulet?.getId?.());
  }

  function hasCatspeakAmulet(player) {
    if (held(player, CATSPEAK_AMULET_ITEM_ID)) return true;
    const amulet = player.getEquipment().get(Equipment.AMULET_SLOT);
    return amulet?.getId?.() === CATSPEAK_AMULET_ITEM_ID;
  }

  /**
   * The Sphinx's spare: for a player with a cat following (Wiki), and no amulet, enchanted or not, left anywhere but on the
   * ground, where more than one can lie (Wiki: Catspeak amulet, Trivia; Drop trick).
   */
  function needsSpareAmulet(player) {
    return isQuestComplete(player, PREREQUISITE_KEY) && hasCatFollower(player)
      && ![...CATSPEAK_AMULET_ITEM_IDS].some((itemId) => ownsAnywhere(api, player, itemId, { ground: false }));
  }

  /** A second one can't be picked up by hand with one in the inventory; Telekinetic Grab takes it (Wiki, the same pages). The words are ours. */
  function refuseSecondAmulet(event) {
    if (event.source !== "pickup" || event.itemId !== CATSPEAK_AMULET_ITEM_ID || event.allow === false
      || !held(event.player, CATSPEAK_AMULET_ITEM_ID)) return;
    event.allow = false;
    event.player.sendMessage("You already have a catspeak amulet.");
  }

  function hasHat(player) {
    return ownsAnywhere(api, player, DOCTORS_HAT_ITEM_ID) || ownsAnywhere(api, player, NURSE_HAT_ITEM_ID);
  }

  function offeredVial(player) {
    return [...VIAL_OF_WATER_ITEM_IDS].find(itemId => held(player, itemId));
  }

  function canCure(player) {
    const equipment = player.getEquipment();
    const head = equipment.get(Equipment.HEAD_SLOT)?.getId?.() ?? -1;
    const body = equipment.get(Equipment.BODY_SLOT)?.getId?.() ?? -1;
    const legs = equipment.get(Equipment.LEG_SLOT)?.getId?.() ?? -1;
    const weapon = equipment.get(Equipment.WEAPON_SLOT)?.getId?.() ?? -1;
    const shield = equipment.get(Equipment.SHIELD_SLOT)?.getId?.() ?? -1;
    const hasVial = offeredVial(player) !== undefined;
    return (
      (head === DOCTORS_HAT_ITEM_ID || head === NURSE_HAT_ITEM_ID) &&
      ROBE_TOP_ITEM_IDS.has(body) &&
      ROBE_BOTTOM_ITEM_IDS.has(legs) &&
      weapon <= 0 &&
      shield <= 0 &&
      hasVial
    );
  }

  function isLogItem(itemId) {
    const name = ItemDefinition.forId(itemId)?.getName?.() ?? "";
    return /logs$/i.test(name);
  }

  function choresDone(player) {
    return (
      tidyHouse(player) === 1 &&
      warmHuman(player) === 2 &&
      feedHuman(player) === 4 &&
      tidyHuman(player) === 8 &&
      tidyGarden(player) === 8
    );
  }

  function stageChanged({ player, key }) {
    if (key === "a_tail_of_two_cats") syncStage(player);
  }

  /** What follows from the stage alone. */
  function syncStage(player) {
    const sender = player.getPacketSender();
    sender.sendVarbit(VARBIT_CHORES_TIDYHUMAN, shownHair(player));
    sender.sendVarbit(VARBIT_GOT_REWARD, quest.isComplete(player) ? 1 : 0);
  }

  function syncVarbits(player) {
    const sender = player.getPacketSender();
    sender.sendVarbit(VARBIT_CHORES_TIDYHOUSE, tidyHouse(player));
    sender.sendVarbit(VARBIT_CHORES_WARMHUMAN, warmHuman(player));
    sender.sendVarbit(VARBIT_CHORES_FEEDHUMAN, feedHuman(player));
    syncStage(player);
    sender.sendVarbit(VARBIT_CHORES_TIDYGARDEN, tidyGarden(player));
    const stage = quest.getStage(player);
    sender.sendVarbit(VARBIT_BOB_INVISIBLE, stage >= STAGE_CHORES && stage < STAGE_CURED ? 1 : 0);
    sender.sendVarbit(VARBIT_NIETE_VISIBLE, stage >= STAGE_CURED ? 1 : 0);
  }

  /** One of the quest's talks, by the name of its transcript, held by its guard from the first line to the last. */
  function playTalk(player, npcId, variant, options) {
    return Talks.play(player, npcId, { page: PAGE, variant, ...options });
  }

  function transcripts() {
    if (!transcriptData) transcriptData = loadTranscripts(api);
    return transcriptData;
  }

  function variantSteps(name) {
    const steps = transcripts()?.[PAGE]?.variants?.[name];
    return Array.isArray(steps) ? steps : [];
  }

  function finishChore(player) {
    if (quest.getStage(player) !== STAGE_CHORES || !choresDone(player)) return;
    quest.setStage(player, STAGE_CHORES_DONE);
    if (wearingCatspeak(player)) letCatOut(player);
    const cat = catFollower(player);
    if (cat) {
      playTalk(player, cat.getContentId(player), "unferth-s-chores-after-finishing-the-chores");
    } else {
      player.sendMessage("Well done, that's all the chores finished!");
      player.sendMessage("Let's talk to Unferth to see if there's anything else we can do.");
    }
  }

  function growPotatoes(player) {
    const growAt = Number(player.getAttribute(PATCH_ATTRIBUTE)) || 0;
    if (quest.getStage(player) !== STAGE_CHORES || tidyGarden(player) >= 8 || growAt <= 0 || Date.now() < growAt) return false;
    setTidyGarden(player, 8);
    player.setAttribute(PATCH_ATTRIBUTE, 0);
    player.sendMessage("Perhaps I should have a look and see if Unferth's potatoes have grown...");
    return true;
  }

  const potatoGrowth = createPlantGrowth(api.core, {
    dueAt: (player) => quest.getStage(player) === STAGE_CHORES ? Number(player.getAttribute(PATCH_ATTRIBUTE)) || 0 : 0,
    grow: (player) => { if (growPotatoes(player)) tellChoresDone(player); },
  });

  /** The potatoes were the last chore: the cat says so a tick after they have grown (rsprox f9b30c6f tick 2778), once the player is free. */
  function tellChoresDone(player) {
    if (!choresDone(player)) return;
    TaskManager.submit(new CountdownTask({}, 1, () => {
      if (!player.isRegistered()) return;
      if (player.busy() || player.getDialogueManager().isActive()) tellChoresDone(player);
      else finishChore(player);
    }));
  }

  function finishPotatoes(player) {
    if (quest.getStage(player) !== STAGE_CHORES || tidyGarden(player) >= 8) return;
    setTidyGarden(player, 8);
    player.setAttribute(PATCH_ATTRIBUTE, 0);
    if (choresDone(player)) {
      // The cat's "all the chores finished" transcript carries the news.
      finishChore(player);
      return;
    }
    playTalk(player, UNFERTH_NPC_ID, "unferth-s-chores-tending-the-garden");
  }

  function refreshPatch(player) {
    const growAt = Number(player.getAttribute(PATCH_ATTRIBUTE)) || 0;
    if (growAt > 0 && Date.now() >= growAt) finishPotatoes(player);
  }

  // ==========================================================================
  // Variant selection
  // ==========================================================================

  function selectUnferthVariant(player, stage) {
    if (stage >= STAGE_COMPLETE) return null; // Unferth's own post-quest page
    if (stage >= STAGE_BOB_BACK) return "back-to-bob-returning-to-unferth";
    if (stage >= STAGE_CURED) return "medical-emergency-talking-to-unferth-after-curing-him";
    if (stage >= STAGE_APOTHECARY) return "medical-emergency-returning-to-unferth";
    if (stage >= STAGE_MEDICAL) return "medical-emergency-talking-to-unferth-again";
    if (stage >= STAGE_CHORES_DONE) return "medical-emergency";
    if (stage >= STAGE_CHORES) return "unferth-s-chores";
    if (stage >= STAGE_AMULET_ENCHANTED) return "returning-to-bob-talking-to-unferth";
    if (stage >= STAGE_STARTED) return "starting-out-talking-to-unferth-again";
    return "starting-out";
  }

  function selectBobVariant(player, stage) {
    if (canReclaimMouseToy(player)) return { page: "Bob (cat)", variant: BOB_RECLAIM_VARIANT };
    if (stage === STAGE_AMULET_ENCHANTED) return "finding-bob";
    if (stage === STAGE_FOUND_BOB || stage === STAGE_ASKED_GERTRUDE) {
      return "finding-bob-talking-to-bob-again";
    }
    if (stage === STAGE_ASKED_RELDO) return "returning-to-bob";
    if (stage === STAGE_TOLD_BOB) return "returning-to-bob-talking-to-bob-again";
    if (stage === STAGE_CURED) return "back-to-bob";
    return null; // Bob's own page before the quest and after it
  }

  /** Neite talks only with a catspeak amulet worn; without one her page's overhead plays. */
  function selectNeiteVariant(player, stage, npc) {
    // Her Burthorpe spawn (8141, resolving to the same visible form 8035 after Dragon Slayer II)
    // does not talk: she would rather be alone there (recording 3248), and main miaows overhead.
    if (npc?.getId?.() === 8141) return null;
    if (!wearingCatspeak(player)) return null;
    return {
      page: "Neite",
      variant: stage >= STAGE_COMPLETE
        ? "with-catspeak-amulet-after-a-tail-of-two-cats"
        : "with-catspeak-amulet-prior-to-a-tail-of-two-cats",
    };
  }

  /** The cat's chore talk, for the cats the dialogue index lists it for (not the wily and lazy ones). */
  function selectCatVariant(stage, pages) {
    if (!pages?.some((entry) => entry.page === PAGE)) return null;
    if (stage === STAGE_CHORES) return "unferth-s-chores-talking-to-your-cat-about-chores";
    if (stage === STAGE_CHORES_DONE) return "unferth-s-chores-talking-to-your-cat-after-finishing-the-chores";
    return null;
  }

  function selectHildVariant(player, stage) {
    if (stage >= STAGE_AMULET_ENCHANTED && !ownsAnywhere(api, player, CATSPEAK_AMULET_E_ITEM_ID)) {
      return { page: "Hild", variant: HILD_RECLAIM_VARIANT };
    }
    if (stage !== STAGE_STARTED) return null; // Hild's own page after the enchantment
    return hasFlag(player, BIT_HILD_MET)
      ? "starting-out-talking-to-hild-again-before-enchanting-the-amulet"
      : "starting-out-talking-to-hild";
  }

  function selectReldoVariant(player, stage) {
    if (stage === STAGE_ASKED_GERTRUDE) return "finding-bob-talking-to-reldo";
    if (stage === STAGE_ASKED_RELDO) return "finding-bob-talking-to-reldo-again";
    return null;
  }

  function selectApothecaryVariant(player, stage) {
    if (stage === STAGE_MEDICAL) return "medical-emergency-talking-to-the-apothecary";
    if (stage >= STAGE_APOTHECARY && stage < STAGE_COMPLETE) {
      return "medical-emergency-talking-to-the-apothecary-again";
    }
    return null; // his own standard page after the quest
  }

  function selectVariant({ npcId, player, pages, npc }) {
    const stage = quest.getStage(player);
    if (UNFERTH_NPC_IDS.has(npcId)) return selectUnferthVariant(player, stage);
    if (BOB_NPC_IDS.has(npcId)) return selectBobVariant(player, stage);
    if (NEITE_NPC_IDS.has(npcId)) return selectNeiteVariant(player, stage, npc);
    if (CAT_FOLLOWER_NPC_IDS.has(npcId)) return selectCatVariant(stage, pages);
    if (HILD_NPC_ID === npcId) return selectHildVariant(player, stage);
    if (RELDO_NPC_IDS.has(npcId)) return selectReldoVariant(player, stage);
    if (APOTHECARY_NPC_ID === npcId) return selectApothecaryVariant(player, stage);
    // Gertrude is claimed in her own Talk-to handler (Gertrude's Cat always
    // answers the variant hook for her, complete or not).
    return null;
  }

  // ==========================================================================
  // Conditions
  // ==========================================================================

  function answerCondition({ npcId, player, stepId, text }) {
    if (!QUEST_NPC_IDS.has(npcId)) return null;
    // The Sphinx replaces a lost catspeak amulet for a player with a cat. This
    // condition belongs to her post-Icthlarin dialogue, not A Tail of Two Cats'
    // own quest-stage variants, so answer it here for completed-prerequisite
    // players as well as active DS2 players.
    if (SPHINX_NPC_IDS.has(npcId) && /lost the amulet of catspeak/i.test(String(text ?? ""))) {
      return needsSpareAmulet(player);
    }
    if (SPHINX_NPC_IDS.has(npcId) && /catspeak amulet is not worn/i.test(String(text ?? ""))) {
      return !wearingCatspeak(player);
    }
    if (SPHINX_NPC_IDS.has(npcId) && /catspeak amulet is worn/i.test(String(text ?? ""))) {
      return wearingCatspeak(player);
    }
    // Neite's "Where's Bob?": before/during Bob's Dragon Slayer II trip to Sophanem. The trip is the
    // dream's Sophanem phase only (progress 1, DREAM.SPHINX in DragonSlayerII.Quest.js): at the Sphinx
    // handoff (progress 2) Bob is on his way to Lunar Isle and the during-trip answer no longer fits.
    if (NEITE_NPC_IDS.has(npcId) && /Bob's trip to Sophanem in Dragon Slayer II/.test(String(text ?? ""))) {
      const underway = Number(player.getAttribute("dragon-slayer-ii:dream-progress")) === 1;
      return String(text).startsWith("During") ? underway : !underway;
    }
    switch (stepId) {
      // Requirements, cat and catspeak amulet.
      case "pZkgC1":
        return !isQuestComplete(player, PREREQUISITE_KEY);
      case "1FzJGG":
        return !ownsCat(player);
      case "iSyLD_":
        return ownsCat(player) && !hasCatFollower(player);
      case "rTGaaG":
        return hasCatFollower(player);
      case "eCOJsV":
      case "a0xGzc":
      case "KTrsmr":
      case "FI_EF6":
      case "3O6jMh":
      case "g3oo3a":
      case "Pxl8kI":
        return !wearingCatspeak(player);
      case "r6MLd6":
      case "9UWr3v":
      case "HJ1dcX":
      case "OF_n39":
      case "hauDHC":
      case "5k3DLO":
      case "qRIP23":
      case "Nblcpl":
      case "Bl6-CX":
        return wearingCatspeak(player);
      // Hild's enchantment.
      case "RL5b-i":
        return !held(player, DEATH_RUNE_ITEM_ID, 5);
      case "ocyd9v":
        return held(player, DEATH_RUNE_ITEM_ID, 5) && !hasCatspeakAmulet(player);
      case "WFnYdQ":
        return held(player, DEATH_RUNE_ITEM_ID, 5) && hasCatspeakAmulet(player);
      case "JrXnu4":
        return player.getInventory().isFull();
      case "jJvdhF":
      case "lFgOmg":
        return !held(player, DEATH_RUNE_ITEM_ID, 5);
      case "z6MmKU": // its steps are dGGdBa's (enchantNow)
      case "dGGdBa":
        return canEnchant(player);
      // Chore hints from the player's cat.
      case "jTyME6":
        return tidyHouse(player) === 0;
      case "Sv7Ppp":
        return tidyHouse(player) === 1;
      case "vTkT3S":
        return warmHuman(player) < 2;
      case "kuYsv_":
        return warmHuman(player) === 2;
      case "IOpYt3":
        return feedHuman(player) < 4;
      case "fMIuT7":
        return feedHuman(player) === 4;
      case "uNwQjO":
        return tidyHuman(player) < 8;
      case "7fh1wM":
        return tidyHuman(player) === 8;
      case "o5X9o-":
        return tidyGarden(player) < 3;
      case "zb5Jl9":
        return tidyGarden(player) >= 3 && tidyGarden(player) < 8;
      case "5Kme2w":
        return tidyGarden(player) === 8;
      // The bed and patch object variants only start when their condition holds.
      case "J-EJxI":
        return true;
      case "VnYEs9":
        return tidyGarden(player) === 8;
      // Bookshelf recipe: one outcome per search, decided as it starts (searchBookcase).
      case "28so23":
        return bookcaseFinds.get(player) === "recipe";
      case "tXALht":
        return bookcaseFinds.get(player) === "no space";
      case "QNUt0l":
        return bookcaseFinds.get(player) === "nothing";
      // Table inspection.
      case "EVHMj3":
        return quest.getStage(player) < STAGE_CHORES;
      case "FxZYRO":
        return quest.getStage(player) >= STAGE_CHORES && feedHuman(player) <= 1;
      case "2ClYvM":
        return feedHuman(player) === 3;
      case "9WfTK9":
        return feedHuman(player) === 4;
      // The picker selects the first hat. The lost-hat
      // variant hands out whichever hat was not given last, so it alternates.
      case "jZyrKO":
        return hatType(player) !== HAT_NURSE;
      case "FgxNOb":
        return hatType(player) === HAT_NURSE;
      case "M253qm":
        return hatType(player) === HAT_NURSE;
      case "Tdu3b3":
        return quest.getStage(player) >= STAGE_APOTHECARY && !hasHat(player);
      case "qTxDW1":
        return hatType(player) !== HAT_NURSE;
      // Doctor's call.
      case "y21iOQ":
        return !canCure(player);
      case "De2r23":
        return canCure(player);
      default:
        return null;
    }
  }

  // ==========================================================================
  // Dialogue hooks / choices / actions
  // ==========================================================================

  /**
   * The quest starts near the end of Unferth's talk, as "Ok. I'll go speak to her!" shows, not at the menu's "Yes.":
   * rsprox.com dee90af81a064f0c9aef3eb9bf6127e5 t16701 (varbit 1028 to 5, the message, then the line).
   */
  function startLine(event) {
    if (event.playing?.page !== PAGE || event.playing.variant !== "starting-out" || event.text !== "Ok. I'll go speak to her!") return;
    const { player } = event;
    event.before = () => {
      if (quest.getStage(player) !== 0) return;
      quest.setStage(player, STAGE_STARTED);
      player.sendMessage(questStartMessage(player, PAGE));
    };
  }

  /** The player's own cat, of any kind, has its chore talk first (the Pets plugin asks, with catspeak worn). */
  function answerCatTalk(request) {
    const stage = quest.getStage(request.player);
    if (stage === STAGE_CHORES) request.variant = { page: PAGE, variant: "unferth-s-chores-talking-to-your-cat-about-chores" };
    if (stage === STAGE_CHORES_DONE) request.variant = { page: PAGE, variant: "unferth-s-chores-talking-to-your-cat-after-finishing-the-chores" };
  }

  function useFollowerHead(event) {
    const cat = catFollower(event.player);
    if (!cat) return;
    event.speakerId = cat.getId();
    event.speakerName = cat.getDefinition().getName();
  }

  /** player -> { reldo, bookOpen }, from the reading to the talk's end. */
  const readings = new WeakMap();

  /**
   * Reldo reads from his book, and the quest shows 28 (rsprox 243/921209 ticks 17794-17831: varbit twocats_reldo stands the
   * one with the book there). Ours: a talk broken off puts the book away and shows the quest at his step again.
   */
  function reldoReads(player, reldo) {
    if (quest.getStage(player) !== STAGE_ASKED_GERTRUDE) return;
    const sender = player.getPacketSender();
    sender.sendVarbit(VARBIT_RELDO_READS, 1);
    sender.sendVarbit(VARBIT_TWOCATS_QUEST, WIRE_RELDO_READS);
    reldo?.performAnimation(new Animation(SEQ_READ_BOOK));
    readings.set(player, { reldo, bookOpen: true });
  }

  /** Only this talk owns the reading. Another dialogue can be active when this one ends. */
  function finishReading(player) {
    if (!readings.has(player)) return;
    putBookAway(player);
    readings.delete(player);
    if (quest.getStage(player) === STAGE_ASKED_GERTRUDE) {
      player.getPacketSender().sendVarbit(VARBIT_TWOCATS_QUEST, wireStage(STAGE_ASKED_GERTRUDE));
    }
  }

  /** The book only: the quest shows 28 until the talk ends. */
  function putBookAway(player) {
    const reading = readings.get(player);
    if (!reading?.bookOpen) return;
    reading.bookOpen = false;
    player.getPacketSender().sendVarbit(VARBIT_RELDO_READS, 0);
    reading.reldo?.performAnimation(new Animation(-1));
  }

  /** The same words can belong to different speakers in one transcript. */
  const lineKey = (speaker, text) => JSON.stringify([speaker, text]);
  const recordedLines = new Map(Object.entries(require("../tailoftwocats/data/lines.json"))
    .filter(([name]) => name !== "_source")
    .map(([name, lines]) => [name, new Map(lines.map((line) => [lineKey(line[2], line[1].replaceAll("<br>", " ")), line]))]));
  // Her first talk can go on to the lines of the second (enchantNow).
  for (const entry of recordedLines.get("starting-out-talking-to-hild-again-before-enchanting-the-amulet")) {
    recordedLines.get("starting-out-talking-to-hild").set(...entry);
  }

  /** The quest's lines as recorded; the player's own cat and the Bob they talk to say theirs. */
  function recordedLine(event) {
    if (event.playing?.page !== PAGE) return;
    const { step } = event;
    // By the transcript's words: another plugin may have put the player's name in the event's already.
    const line = recordedLines.get(event.playing.variant)?.get(lineKey(step?.speaker ?? "Player", step?.text ?? step?.player));
    if (line) [event.expression, event.text] = line;
    if (step?.speaker === "Cat") useFollowerHead(event);
    else if (step?.speaker === "Bob" && BOB_NPC_IDS.has(event.npcId)) event.speakerId = event.npc?.getId() ?? event.npcId;
  }

  // World 550, rev 243, dee90af81a064f0c9aef3eb9bf6127e5 t17526, t17661 and t17880.
  // Both menus can lead to a dead end without catspeak. Wait for the actual clue.
  function revealLead(event) {
    if (event.playing?.page !== PAGE) return;
    const { player, text } = event;
    if (event.playing.variant === "finding-bob" && text.includes("let's go and talk to Gertrude!")) {
      event.before = () => {
        if (quest.getStage(player) === STAGE_AMULET_ENCHANTED) quest.setStage(player, STAGE_FOUND_BOB);
      };
    } else if (event.playing.variant === "finding-bob-talking-to-gertrude" &&
        text.startsWith("No, sorry. If it's a legend, it's Reldo")) {
      event.before = () => {
        if (quest.getStage(player) === STAGE_FOUND_BOB) quest.setStage(player, STAGE_ASKED_GERTRUDE);
      };
    } else if (event.playing.variant === "finding-bob-talking-to-reldo" && text.startsWith("Fourth Age...")) {
      event.before = () => reldoReads(player, event.npc);
    } else if (event.playing.variant === "finding-bob-talking-to-reldo" && text === "Hmm... Doesn't sound very believable.") {
      event.before = () => putBookAway(player);
    } else if (event.playing.variant === "finding-bob-talking-to-reldo" && text === "Let's ask Bob!") {
      event.before = () => {
        if (quest.getStage(player) === STAGE_ASKED_GERTRUDE) quest.setStage(player, STAGE_ASKED_RELDO);
      };
    }
  }

  /** Where the plain amulet Hild is given is: worn, or a slot of the pack (-1: neither). */
  const WORN = "worn";
  const isWorn = (player) => player.getEquipment().get(Equipment.AMULET_SLOT)?.getId?.() === CATSPEAK_AMULET_ITEM_ID;
  const amuletPlace = (player) => isWorn(player) ? WORN
    : player.getInventory().getItems().findIndex((item) => item?.getId() === CATSPEAK_AMULET_ITEM_ID);
  const isAmuletAt = (player, place) => place === WORN ? isWorn(player)
    : player.getInventory().getItems()[place]?.getId() === CATSPEAK_AMULET_ITEM_ID;

  const canEnchant = (player) => held(player, DEATH_RUNE_ITEM_ID, 5) && hasCatspeakAmulet(player)
    && !ownsAnywhere(api, player, CATSPEAK_AMULET_E_ITEM_ID);

  /**
   * The enchanted amulet takes the plain one's place, worn or in the pack (t16790: worn). False when the one at `place`
   * has gone, the runes have, or the player has an enchanted one already.
   */
  function grantEnchantedAmulet(player, place = amuletPlace(player)) {
    if (!canEnchant(player) || !isAmuletAt(player, place)) return false;
    const inventory = player.getInventory(), equipment = player.getEquipment();
    const enchanted = new api.core.Item(CATSPEAK_AMULET_E_ITEM_ID, 1);
    if (place === WORN) {
      equipment.setItem(Equipment.AMULET_SLOT, enchanted);
      equipment.refreshItems();
      BonusManager.update(player);
      player.getUpdateFlag().flag(Flag.APPEARANCE);
    } else {
      inventory.setItem(place, enchanted);
      inventory.refreshItems();
    }
    inventory.deleteNumber(DEATH_RUNE_ITEM_ID, 5);
    if (quest.getStage(player) < STAGE_AMULET_ENCHANTED) quest.setStage(player, STAGE_AMULET_ENCHANTED);
    return true;
  }

  /** Hild's first talk goes straight on to the enchantment for a player with the runes (t16777); the dump has a lost jump there. */
  function enchantNow(steps) {
    const handIn = variantSteps("starting-out-talking-to-hild-again-before-enchanting-the-amulet").find((step) => step.id === "dGGdBa");
    return steps.map((step) => (step.id === "z6MmKU" && handIn ? { ...step, steps: handIn.steps } : step));
  }

  /** What she needs, from here on (t16767). */
  function hildAsks(event) {
    if (event.playing?.page !== PAGE || event.playing.variant !== "starting-out-talking-to-hild"
      || !event.text.startsWith("I see you have an Amulet of Catspeak.")) return;
    event.before = () => {
      if (quest.getStage(event.player) !== STAGE_STARTED || hasFlag(event.player, BIT_HILD_MET)) return;
      setFlag(event.player, BIT_HILD_MET);
      quest.setStage(event.player, STAGE_STARTED); // sends its 10
    };
  }

  /**
   * dee90af81a064f0c9aef3eb9bf6127e5 t16788-16790: the client shows the next step as Hild casts.
   * The exchange two ticks later saves that step.
   */
  function enchant({ player, npc }, resume) {
    const manager = player.getDialogueManager(), waiting = manager.getCurrent();
    if (quest.getStage(player) !== STAGE_STARTED || !canEnchant(player)) return manager.reset();
    const place = amuletPlace(player);
    const sender = player.getPacketSender();
    const show = (stage) => {
      sender.sendVarbit(VARBIT_TWOCATS_QUEST, wireStage(stage, player));
      sender.sendVarbit(VARBIT_CHORES_TIDYHUMAN, shownHair(player, stage));
    };
    show(STAGE_AMULET_ENCHANTED);
    npc?.performAnimation(new Animation(ENCHANT.seq));
    npc?.performGraphic(Graphic.atHeight(ENCHANT.spotanim, ENCHANT.height));
    sender.sendSound(ENCHANT.sound, 1, 0);
    TaskManager.submit(new CountdownTask({}, ENCHANT.ticks, () => {
      if (!player.isRegistered() || player.isLeavingWorld?.()) return;
      const granted = quest.getStage(player) === STAGE_STARTED && grantEnchantedAmulet(player, place);
      if (!granted && quest.getStage(player) === STAGE_STARTED) show(STAGE_STARTED);
      if (manager.getCurrent() !== waiting) return;
      if (granted) resume();
      else manager.reset();
    }));
  }

  /** Bob's list goes in the bag, or the talk ends and the chores wait: the Sphinx can be asked again. */
  function giveChoreList(event) {
    const { player } = event;
    if (held(player, CHORES_ITEM_ID) || giveItem(player, CHORES_ITEM_ID)) return true;
    player.getInventory().full();
    event.handled = true;
    event.end = true;
    return false;
  }

  function startChores(player) {
    if (feedHuman(player) < 1) setFeedHuman(player, 1);
    if (tidyHuman(player) < 4) setTidyHuman(player, 4);
    if (quest.getStage(player) < STAGE_CHORES) {
      quest.setStage(player, STAGE_CHORES);
      api.emitCustomEvent("music:unlock-track", { player, trackId: STRANGE_PLACE });
    }
    syncVarbits(player);
  }

  function giveHat(event, type) {
    const { player, stepId } = event;
    const first = stepId === "nlTu2_" || stepId === "hPJgTu";
    const stage = quest.getStage(player);
    // A replacement changes the last-hat condition while the transcript is
    // still evaluating its next branch. Never grant both in one conversation.
    if (hasHat(player) || (first ? stage !== STAGE_MEDICAL : stage < STAGE_APOTHECARY || stage >= STAGE_COMPLETE)) {
      event.end = true;
      return;
    }
    const itemId = type === HAT_NURSE ? NURSE_HAT_ITEM_ID : DOCTORS_HAT_ITEM_ID;
    if (!giveItem(player, itemId)) {
      player.getInventory().full();
      event.end = true;
      return;
    }
    player.setAttribute(HAT_ATTRIBUTE, type);
    if (first) {
      quest.setStage(player, STAGE_APOTHECARY);
      event.box = { items: [itemId] };
    }
  }

  // Normal world 551 rev 243 f9b30c6f79494ebc8a358e863230864c. The vial box
  // (3191) precedes the drink. Chat closes at 3217, Unferth drinks at 3219,
  // and only at 3222 does the vial disappear and varp 568 advance to 60.
  const handovers = new WeakMap();
  function waitForDrink({ player, npc, startedOn }, resume) {
    const manager = player.getDialogueManager();
    const waiting = manager.getCurrent();
    const offer = handovers.get(startedOn);
    if (!offer) return manager.reset();
    const { vial, slot } = offer;
    const origin = player.getLocation().clone();
    function ready() {
      if (!player.isRegistered() || manager.getCurrent() !== waiting) return false;
      if (!player.busy() && player.getLocation().equals(origin) && npc?.isRegistered() &&
          npc.canBeObservedBy(player) && origin.isWithinDistance(npc.getLocation(), 3) &&
          quest.getStage(player) === STAGE_APOTHECARY && canCure(player) &&
          player.getInventory().getItems()[slot]?.getId() === vial) return true;
      manager.reset();
      return false;
    }
    if (!ready()) return;
    TaskManager.submit(new CountdownTask(player, 2, () => {
      if (!ready()) return;
      npc.performAnimation(new Animation(829));
      player.getPacketSender().sendSoundEffect(2401, 1, 0);
      TaskManager.submit(new CountdownTask(player, 3, () => {
        if (!ready()) return;
        player.getInventory().deleteAtSlot(slot, 1);
        quest.setStage(player, STAGE_CURED);
        syncVarbits(player);
        resume();
      }));
    }));
  }

  // Chathead sequences on the successful treatment route, t3156–3245.
  const treatmentExpressions = new Map([
    ["I am so glad to see you [Doctor/Nurse]!", 567],
    ["I am not a well man!", 600],
    ["What seems to be the problem?", 588],
    ["Theres something wrong with his head!", 614],
    ["My back hurts!", 600],
    ["No problem...", 588],
    ["I think my arm is broken!", 600],
    ["We can...", 588],
    ["Then there's my spleen!", 600],
    ["Your what...?", 575],
    ["My liver has packed in!", 600],
    ["All you need to do is take this potion.", 614],
    ["Is that it?! I'm much more ill than that!", 614],
    ["We could offer to bonk him on the head with a big hammer.", 615],
    ["Hehe!", 605],
    ["[Doctor/Nurse] Please take this seriously! I demand treatment!", 614],
    ["I'm not sure...", 575],
    ["Argh!", 614],
  ]);

  function treatmentLine(event) {
    if (event.playing?.page !== PAGE || event.playing.variant !== "medical-emergency-returning-to-unferth") return;
    const expression = treatmentExpressions.get(event.step.text ?? event.step.player);
    if (expression !== undefined) event.expression = expression;
    if (event.text.startsWith("Good day Unferth, I am ")) {
      event.expression = 588;
    } else if (event.text.startsWith("We could offer to bonk him")) {
      event.text = event.text.replace("big hammer.", "big<br>hammer.");
    } else if (event.text.startsWith("Of course sir! The potion")) {
      event.expression = 591;
      event.text = event.text.replace("latest technology", "latest<br>technology")
        .replace("few unknown", "few<br>unknown").replace("miracle cure", "miracle<br>cure");
    } else if (event.text === "Wow! What can I say... I feel special!") {
      event.expression = 571;
      event.steps = [{ type: "action", action: "twocats_drink" }];
    } else if (event.text === "Do you feel better?") {
      event.expression = 554;
    } else if (event.text.startsWith("Wait! I feel something!")) {
      event.boxes = event.text.split(/ (?=Yes! I can feel|The pain has gone|(?:Doctor|Nurse)!)/);
      event.expression = [588, 567, 567, 567];
    } else if (event.text.startsWith("Indeed. Bob should be back")) {
      event.text = "Indeed! Bob should be back by now, let's go find him.";
      event.expression = 567;
    } else if (event.text === "That's... great! Phew!") {
      event.boxes = ["That's... great!", "Phew!"];
      event.expression = [588, 567];
    }
  }

  function handleMessage(event) {
    const { player, stepId, text } = event;
    const clean = CLEAN_MESSAGES.get(stepId);
    if (clean !== undefined) {
      event.handled = true;
      player.sendMessage(clean);
    }
    switch (stepId) {
      case "vA_xBM":
        // Canonical Sphinx transcript action: "The Sphinx hands you an amulet
        // of catspeak." Keep the normal item recoverable after the prerequisite
        // quest has been completed; never mint it from the DS2 quest handler.
        event.handled = true;
        if (!needsSpareAmulet(player)) return;
        if (giveItem(player, CATSPEAK_AMULET_ITEM_ID)) {
          event.handled = false;
          event.box = { items: [CATSPEAK_AMULET_ITEM_ID] };
          return;
        }
        player.sendMessage("You need an open inventory slot before the Sphinx can give you an amulet.");
        return;
      case "4OiD70":
        if (canEnchant(player)) event.box = { items: [CATSPEAK_AMULET_ITEM_ID] };
        else event.end = true;
        return;
      case "XfUKZ6":
        event.steps = [{ type: "action", action: "twocats_enchant" }, { type: "message", id: "twocats-enchanted", text }];
        return;
      case "twocats-enchanted":
        event.box = { items: [CATSPEAK_AMULET_E_ITEM_ID] };
        return;
      case "twocats-summary":
        event.box = { statement: true };
        return;
      case "twocats-list":
        if (quest.getStage(player) !== STAGE_TOLD_BOB) {
          event.end = true;
          return;
        }
        if (!giveChoreList(event)) return;
        startChores(player);
        event.box = { items: [CHORES_ITEM_ID] };
        return;
      case "5-sEgA":
      case "_Fpj9r":
        if (giveChoreList(event)) startChores(player);
        return;
      case "oU28T9":
        // An item box, as recorded (rsprox 233/03252 tick 413).
        giveItem(player, RECIPE_ITEM_ID);
        event.box = { items: [RECIPE_ITEM_ID] };
        return;
      case "54NMoa":
        // The Wiki's transcript has it in the same titled box as the empty search.
        event.text = "<col=000080>No space<br><col=000000>You have found a recipe but do not have the space in your inventory for it.";
        event.box = { statement: true };
        return;
      case "rvvb71":
        // A titled box, as recorded (rsprox 233/03252 tick 419).
        event.text = "<col=000080>Found nothing<br><col=000000>You find nothing of interest.";
        event.box = { statement: true };
        return;
      case "nlTu2_":
      case "Va-d-n":
        giveHat(event, HAT_DOCTOR);
        return;
      case "hPJgTu":
      case "UUtW8M":
        giveHat(event, HAT_NURSE);
        return;
      case "Ijadj5":
        if (quest.getStage(player) !== STAGE_APOTHECARY || !canCure(player)) event.end = true;
        else {
          const vial = offeredVial(player);
          const slot = player.getInventory().getItems().findIndex((item) => item?.getId() === vial);
          handovers.set(event.startedOn, { vial, slot });
          event.box = { items: [vial] };
        }
        return;
      default:
        return;
    }
  }

  // rsprox 243/921217 tick 2973. Only the waiting dialogue can resume the hat choice.
  const HAT_GROUP = 140;
  const HAT_WIDGET = HAT_GROUP << 16;
  const NURSE_BUTTON = HAT_WIDGET | 2;
  const DOCTOR_BUTTON = HAT_WIDGET | 3;
  const hatChoices = new WeakMap();

  // The cat names the Apothecary at t2829, when the quest changes from 45 to 50.
  const referralExpressions = new Map([
    ["Hi Unferth, is there anything I can do for you?", 567],
    ["Ugh...", 600], ["Now what?!", 614], ["I don't feel so good...", 600],
    ["Oh dear! What's up?", 610], ["Nothing, I bet!", 614], ["Shh!", 614],
    ["I think I need the Doctor...ugh...", 600], ["What Doctor is that?", 610],
    ["Just a Doctor... please hurry... I don't think I'll last long...", 601],
    ["Snarl!", 614], ["We can't let Bob see him like this!", 610],
    ["I guess you're right, there is the Apothecary in Varrock.", 589],
    ["Good idea!", 588],
  ]);

  function referToApothecary(event) {
    if (event.playing?.page !== PAGE || event.playing.variant !== "medical-emergency") return;
    const expression = referralExpressions.get(event.text);
    if (expression !== undefined) event.expression = expression;
    if (event.text === "I guess you're right, there is the Apothecary in Varrock.") {
      event.text = event.text.replace("in Varrock.", "in<br>Varrock.");
      event.before = () => {
        if (quest.getStage(event.player) === STAGE_CHORES_DONE) quest.setStage(event.player, STAGE_MEDICAL);
      };
    } else if (event.text.startsWith("Just a Doctor...")) {
      event.text = event.text.replace("last long...", "last<br>long...");
    }
  }

  // World 551, rev 243 f9b30c6f79494ebc8a358e863230864c t2928–2973,
  // t3073–3087. The selected hat arrives with box 193 before the instructions.
  const hatLines = [
    ["Hello Apothecary, Unferth", 589, ["go and", "go<br>and"]],
    ["That Unferth! Honestly", 615, ["more times", "more<br>times"]],
    ["I never did like that guy!", 614],
    ["I'm beginning to agree", 588],
    ["What can I do with Unferth?", 588],
    ["I have a few suggestions!", 614],
    ["It's quite simple. Unferth", 591, ["a hypochondriac", "a<br>hypochondriac"],
      ["you need", "you<br>need"], ["a Nurse", "a<br>Nurse"]],
    ["How do I make Unferth", 576, ["or Nurse", "or<br>Nurse"]],
    ["Easy, make sure", 589, ["and take", "and<br>take"]],
    ["Then all you need to do", 589, ["and he'll", "and<br>he'll"]],
    ["Haha!", 605],
    ["I always wanted to be a", 567],
  ];

  function offerHats(event) {
    if (event.npcId !== APOTHECARY_NPC_ID || event.playing?.page !== PAGE ||
        event.playing.variant !== "medical-emergency-talking-to-the-apothecary") return;
    const line = hatLines.find(([prefix]) => event.text.startsWith(prefix));
    if (!line) return;
    if (event.text === "Easy, make sure you are dressed in white robes and take one of these hats to wear.") {
      event.steps = [{ type: "action", action: "choose_twocats_hat" }];
    }
    event.expression = line[1];
    for (const [from, to] of line.slice(2)) event.text = event.text.replace(from, to);
  }

  function openHatPicker(player, resume) {
    const waiting = player.getDialogueManager().getCurrent();
    hatChoices.set(waiting, resume);
    const sender = player.getPacketSender();
    // The picker is the talk's own chatbox.
    sender.withChatboxOwner(player.getDialogueManager().getOwner(), () => sender.sendChatboxInterface(HAT_GROUP)
      .sendString("Choose a hat:", HAT_WIDGET | 4)
      .sendItemOnInterfaces(HAT_WIDGET | 5, NURSE_HAT_ITEM_ID, 0)
      .sendItemOnInterfaces(HAT_WIDGET | 6, DOCTORS_HAT_ITEM_ID, 0)
      .sendString("<br><br><br><br>Nurse's Hat", NURSE_BUTTON)
      .sendString("<br><br><br><br>Doctor's Hat", DOCTOR_BUTTON));
  }

  function chooseHat({ player, buttonId }) {
    const waiting = player.getDialogueManager().getCurrent();
    const resume = hatChoices.get(waiting);
    if (!resume || player.getPacketSender().getChatboxGroupId() !== HAT_GROUP) return false;
    hatChoices.delete(waiting);
    player.getPacketSender().closeInterface(HAT_GROUP);
    const nurse = buttonId === NURSE_BUTTON;
    if (quest.getStage(player) !== STAGE_MEDICAL || !player.isRegistered() || hasHat(player)) {
      player.getDialogueManager().reset();
      return true;
    }
    if (player.getInventory().getFreeSlots() === 0) {
      player.getDialogueManager().reset();
      player.getInventory().full();
      return true;
    }
    player.setAttribute(HAT_ATTRIBUTE, nurse ? HAT_NURSE : HAT_DOCTOR);
    resume();
    Talks.rememberBox(player);
    return true;
  }

  function handleAction(event) {
    const { player, stepId, kind, text } = event;
    if (event.action === "twocats_enchant") {
      event.wait = (resume) => enchant(event, resume);
      return;
    }
    if (event.action === "twocats_sphinx") {
      event.wait = () => {
        const { variant, select } = sphinxTalks.get(player);
        playTalk(player, event.npcId, variant, { npc: event.npc, select });
      };
      return;
    }
    if (event.action === "twocats_drink") {
      event.wait = resume => waitForDrink(event, resume);
      return;
    }
    if (event.action === "choose_twocats_hat") {
      event.wait = (resume) => openHatPicker(player, resume);
      return;
    }
    if (stepId === "GPZQex" && event.npcId === HILD_NPC_ID && quest.getStage(player) >= STAGE_AMULET_ENCHANTED) {
      event.handled = true;
      if (!grantEnchantedAmulet(player)) player.sendMessage("You need the amulet and five death runes.");
      return;
    }
    if (kind === "message") {
      handleMessage(event);
      return;
    }
    if (stepId === "OxgFrB") {
      if (!talkMaySetOff(event)) return;
      // The list comes with the teleport: without room for it the player stays by the Sphinx.
      if (!held(player, CHORES_ITEM_ID) && player.getInventory().getFreeSlots() <= 0) return void giveChoreList(event);
      event.handled = true;
      player.moveTo(new Location(BURTHORPE_TELEPORT.getX(), BURTHORPE_TELEPORT.getY(), BURTHORPE_TELEPORT.getZ()));
      Talks.carried(player);
      return;
    }
    if (stepId === FIRST_STEP) {
      event.handled = true;
      event.end = true;
      if (quest.getStage(player) === STAGE_CURED && talkMaySetOff(event)) Holiday.play(player);
      return;
    }
    if (stepId === "-5euge") {
      event.handled = true;
      event.end = true;
      if (!quest.isComplete(player)) quest.complete(player);
      return;
    }
    if (CUTSCENE_ACTION_IDS.has(stepId)) {
      event.handled = true;
      player.sendMessage(String(text ?? ""));
    }
  }

  /** Bob's holiday told, and the player back by Unferth's house: the next stage with the talk's last line (91ccd60ef3f64047adcb3029131b470a t717). */
  function backFromHoliday(player) {
    if (quest.getStage(player) === STAGE_CURED) {
      quest.setStage(player, STAGE_BOB_BACK);
      syncVarbits(player);
    }
    playTalk(player, NpcIdentifiers.BOB, "back-to-bob", {
      select: (steps) => steps.slice(steps.findIndex((step) => step.id === LAST_STEP) + 1),
    });
  }

  // ==========================================================================
  // The Sphinx's cutscene/summary options
  // ==========================================================================

  // Normal world 551, rev 243 f9b30c6f79494ebc8a358e863230864c t697–758 and t872–924.
  const bobMemoryLines = new Map([
    ["Hi Bob!", 567],
    ["Did you find out who my parents are?", 610],
    ["Not exactly...", 575],
    ["We think you are... or used to be... Robert the Strong!", 567],
    ["Robert the who?", 610],
    ["I thought this was stupid.", 588],
    ["Robert the Strong was a great hero, you have no<br>memory of him?", 589],
    ["No... I'm afraid not.", 610],
    ["Does a black panther called Odysseus ring any bells?", 588],
    ["No...", 610],
    ["What about the dragonkin? A vicious race of bird like<br>creatures?", 589],
    ["Nothing...", 610],
    ["Looks like theres nothing else we can do puss.", 610],
    ["I'm not done yet!", 588],
    ["Do you remember when you were hypnotised by the<br>Devourer?", 589],
    ["Well no... I was hypnotised!", 605],
    ["Hehe!", 605],
    ["The Sphinx understood how you were hypnotised, it<br>might be able to access Bob's memories of Robert the<br>Strong.", 590],
    ["Sounds crazy... guess it might work!", 575],
    ["Bye for now Bob, we're going to speak to the Sphinx.", 588],
    ["Bye.", 610],
  ].map(([text, expression]) => [text.replaceAll("<br>", " "), { text, expression }]));

  const sphinxMemoryLines = new Map([
    ["Good day.", 588],
    ["What is it human?", 588],
    ["Sphinx, we need your help!", 571],
    ["Yes, please help!", 571],
    ["Very well, I see you have a close relationship with your<br>cat, I will help you if I can.", 589],
    ["What is the problem?", 554],
    ["Thank you!", 567],
    ["Bob is in love with Neite but we need to prove that he<br>used to be Robert the Strong before she will have<br>anything to do with him!", 590],
    ["Slow down human!", 575],
    ["Bob has fallen in love?", 605],
    ["This I did not foresee!", 567],
    ["Who is this Robert the Strong that you speak of?", 554],
    ["He was a mighty hero!", 588],
    ["Human myths interest me not.", 610],
    ["Robert the Strong was no ordinary human though!", 588],
    ["It is true that there is something about Bob... there is<br>the mark of power on him, I have ignored it for too<br>long.", 590],
    ["But Bob has no memory of this!", 610],
    ["Then it is the time for action!", 614],
    ["Come with me into the desert so we are not disturbed.", 588],
  ].map(([text, expression]) => [text.replaceAll("<br>", " "), { text, expression }]));

  function memoryLine(event) {
    if (event.playing?.page !== PAGE) return;
    const bob = event.playing.variant === "returning-to-bob";
    if (!bob && event.playing.variant !== "returning-to-bob-talking-to-the-sphinx") return;
    const line = (bob ? bobMemoryLines : sphinxMemoryLines).get(event.text);
    if (!line) return;
    if (bob && event.text === "Hehe!") {
      // t743: only the cat's laugh unlocks the Sphinx, not the greeting.
      event.before = () => {
        if (quest.getStage(event.player) === STAGE_ASKED_RELDO) quest.setStage(event.player, STAGE_TOLD_BOB);
      };
    }
    event.text = line.text;
    event.expression = line.expression;
  }

  // The transcript marks the summary missing. The two 229:3 packets at
  // t931/941 lead straight to the 193:1 chore list at t944, without a teleport.
  const summary = [
    { type: "message", id: "twocats-summary", text: "<col=000080>Cutscene Summary<br>The Sphinx hypnotised Bob and accessed his hidden memories. Bob<br>recounted an event where he killed a dragonkin, proving that Bob is<br>or was Robert the Strong. When Neite heard about this she accepted<br>Bob as her partner and invited him away for a few days. Bob has" },
    { type: "message", id: "twocats-summary", text: "asked you to look after Unferth whilst he is away." },
    { type: "message", id: "twocats-list", text: "Bob has given you a list of chores to help look after<br>Unferth." },
  ];

  function selectSphinxOptions(steps) {
    const clone = JSON.parse(JSON.stringify(steps));
    const cutscene = variantSteps("returning-to-bob-cutscene");
    const apply = (list) => {
      for (const step of list) {
        for (const option of step.options ?? []) {
          const text = String(option.text ?? "");
          if (/^view the cutscene/i.test(text)) option.steps = JSON.parse(JSON.stringify(cutscene));
          else if (/^skip cutscene/i.test(text)) option.steps = JSON.parse(JSON.stringify(summary));
          if (Array.isArray(option.steps)) apply(option.steps);
        }
        if (Array.isArray(step.steps)) apply(step.steps);
      }
    };
    apply(clone);
    return clone;
  }

  // ==========================================================================
  // The catspeak amulet(e)'s locator
  // ==========================================================================

  /** The nearest roaming Bob, for a player in the open world: none while he is away with Neite (varbit 6144, see syncVarbits). */
  function findBob(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_CHORES && stage < STAGE_CURED) return null;
    if ((player.getPrivateArea?.() ?? null) !== null) return null;
    return roaming.findNearest(player.getLocation());
  }

  const locator = createLocator(api, {
    findBob,
    remembers: (player) => isQuestComplete(player, "dragon_slayer_ii"),
  });

  const roaming = createRoaming(api, { npcId: BOB_SPAWN_NPC_ID, home: BOB_HOME, refresh: locator.refresh });

  // ==========================================================================
  // Talk-to interceptions (NPCs another plugin or the page fallback claims)
  // ==========================================================================

  function canReclaimMouseToy(player) {
    if (!quest.isComplete(player) || !wearingCatspeak(player)
      || ownsAnywhere(api, player, MOUSE_TOY_ITEM_ID) || ownsAnywhere(api, player, PRESENT_ITEM_ID)) return false;
    const request = { player, key: "dragon_slayer_ii", complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete !== true;
  }

  /** Live names the hat the player has on: "Good day Unferth, I am Nurse ..." (rsprox 243/921217 tick 3156). */
  function nameDisguise(event) {
    const { player, text } = event;
    if (!player || typeof text !== "string" || !text.includes("[Doctor/Nurse]")) return;
    const head = player.getEquipment().get(Equipment.HEAD_SLOT)?.getId?.() ?? -1;
    const nurse = head === NURSE_HAT_ITEM_ID || (head !== DOCTORS_HAT_ITEM_ID && hatType(player) === HAT_NURSE);
    event.text = text.replaceAll("[Doctor/Nurse]", nurse ? "Nurse" : "Doctor");
  }

  function handleReclaimLine(event) {
    const { player, npcId, text } = event;
    if (!BOB_NPC_IDS.has(npcId) || text !== "You're welcome!"
      || !event.pages?.some((page) => page.page === "Bob (cat)" && page.variants?.includes(BOB_RECLAIM_VARIANT))) return;
    event.after = () => {
      if (canReclaimMouseToy(player) && !giveItem(player, MOUSE_TOY_ITEM_ID)) {
        player.sendMessage("You need an open inventory slot before Bob can give you a mouse toy.");
      }
    };
  }

  function talkToGertrude(event) {
    const { player } = event;
    if (!GERTRUDE_NPC_IDS.has(event.npcId)) return false;
    const stage = quest.getStage(player);
    if (stage === STAGE_FOUND_BOB) {
      event.handled = true;
      playTalk(player, event.npcId, "finding-bob-talking-to-gertrude", { npc: event.npc });
      return true;
    }
    if (stage === STAGE_ASKED_GERTRUDE) {
      event.handled = true;
      playTalk(player, event.npcId, "finding-bob-talking-to-gertrude-again", { npc: event.npc });
      return true;
    }
    return false;
  }

  /** The option that turns Gertrude's, Reldo's, the Sphinx's or the Apothecary's talk to the quest. */
  const QUEST_TOPICS = new Set(["Ask the Sphinx for help for Bob.", "Ask about Bob's parents.", "I have a cat related question.", "Talk about A Tail of Two Cats."]);
  function hearTopic({ player, playing, option, end }) {
    if (!end && playing?.page === PAGE && QUEST_TOPICS.has(option)) letCatOut(player, true);
  }

  /** Talk-to with someone who has a talk of the quest's for this player; anyone else's is the dialogue runner's. */
  function talkTo(event) {
    const { player, npc, npcId } = event;
    if (event.handled || !selectVariant({ npcId, player })) return false;
    // The others have it come out at their menu's option (hearTopic).
    if (UNFERTH_NPC_IDS.has(npcId) || BOB_NPC_IDS.has(npcId) || npcId === HILD_NPC_ID) {
      if (isQuestComplete(player, PREREQUISITE_KEY)) letCatOut(player);
    }
    event.handled = Talks.play(player, npcId, { npc, select: npcId === HILD_NPC_ID ? enchantNow : undefined,
      onEnd: RELDO_NPC_IDS.has(npcId) ? () => finishReading(player) : undefined });
    return event.handled;
  }

  /** Player -> the talk she is about to have with them. */
  const sphinxTalks = new WeakMap();

  /** Her talk with the player's cat about Bob, before it and during the chores; her own page is behind "Talk about something else.". */
  function talkToSphinx(request) {
    const stage = quest.getStage(request.player);
    if (stage !== STAGE_TOLD_BOB && stage !== STAGE_CHORES) return;
    const { standard } = request;
    const otherTopics = (steps) => steps.map((step) => ({ ...step,
      options: step.options?.map((option) => option.text === "Talk about something else." ? { ...option, steps: standard } : option) }));
    const own = stage === STAGE_TOLD_BOB
      ? { variant: "returning-to-bob-talking-to-the-sphinx", select: (steps) => otherTopics(selectSphinxOptions(steps)) }
      : { variant: "returning-to-bob-talking-to-the-sphinx-again", select: otherTopics };
    // Her own plugin starts it, and it goes on as one of the quest's.
    sphinxTalks.set(request.player, own);
    request.talk = { page: PAGE, variant: own.variant, select: () => [{ type: "action", action: "twocats_sphinx" }] };
  }

  function selectLostHat(steps) {
    for (const step of steps ?? []) {
      if (step.type === "condition" && step.id === "Tdu3b3") return step.steps ?? [];
    }
    return steps;
  }

  function talkToApothecary(event) {
    const { player } = event;
    if (event.npcId !== APOTHECARY_NPC_ID) return false;
    // After the quest his own page asks which hat was lost (DialogueHandouts).
    const stage = quest.getStage(player);
    if (stage < STAGE_APOTHECARY || stage >= STAGE_COMPLETE) return false;
    if (hasHat(player)) return false;
    event.handled = true;
    playTalk(player, APOTHECARY_NPC_ID, "medical-emergency-talking-to-the-apothecary-again", { npc: event.npc, select: selectLostHat });
    return true;
  }

  // ==========================================================================
  // Objects and items
  // ==========================================================================

  // World 551, rev 243 f9b30c6f79494ebc8a358e863230864c, t1048–1094.
  // Work commits after the animation, and only against the item slot the player offered.
  function houseAction({ player, itemId, itemSlot }, sequence, sound, delay, valid, complete, windup = 0) {
    const origin = player.getLocation().clone();
    const animation = new Animation(sequence);
    const inventory = player.getInventory();
    function ready() {
      return player.isRegistered() && !player.busy() && player.getLocation().equals(origin) &&
        quest.getStage(player) === STAGE_CHORES && valid() &&
        (itemId == null || inventory.getItems()[itemSlot]?.getId() === itemId);
    }
    function start() {
      if (!ready()) return;
      player.performAnimation(animation);
      if (sound) player.getPacketSender().sendSoundEffect(sound, 1, 0);
      // Lighting can be held for a cycle when the player steps into range.
      const arrival = player.isArrivalAnimation(animation) ? 1 : 0;
      TaskManager.submit(new CountdownTask(player.getIndex(), delay + arrival, () => {
        if (ready() && player.isLastAppliedAnimation(animation)) complete(inventory);
      }));
    }
    if (!windup) return start();
    const generation = player.getAnimationGeneration();
    TaskManager.submit(new CountdownTask(player.getIndex(), windup, () => {
      if (player.getAnimationGeneration() === generation) start();
    }));
  }

  function makeBed(event, player) {
    event.handled = true;
    refreshPatch(player);
    if (quest.getStage(player) < STAGE_CHORES) {
      playTalk(player, UNFERTH_NPC_ID, "unferth-s-chores-tidying-the-house");
      return;
    }
    if (quest.getStage(player) !== STAGE_CHORES || tidyHouse(player) === 1) return;
    houseAction({ player }, 832, 2581, 1, () => tidyHouse(player) === 0, () => {
      setTidyHouse(player, 1);
      finishChore(player);
    });
  }

  function inspectTable(event, player) {
    event.handled = true;
    playTalk(player, UNFERTH_NPC_ID, "unferth-s-chores-feeding-the-human-table");
  }

  /** A recipe for someone with none anywhere, so a lost one is found again (Wiki). */
  function searchBookcase(event, player) {
    event.handled = true;
    bookcaseFinds.set(player, ownsAnywhere(api, player, RECIPE_ITEM_ID) ? "nothing"
      : player.getInventory().isFull() ? "no space" : "recipe");
    playTalk(player, UNFERTH_NPC_ID, "unferth-s-chores-feeding-the-human-bookshelf");
  }

  function handleObjectInteraction(event) {
    const { player, objectId } = event;
    if (objectId === BED_OBJECT_ID) {
      makeBed(event, player);
      return;
    }
    if (objectId === TABLE_OBJECT_ID) {
      inspectTable(event, player);
      return;
    }
    if (objectId === BOOKCASE_OBJECT_ID) {
      searchBookcase(event, player);
    }
  }

  // World 551, rev 243 f9b30c6f79494ebc8a358e863230864c: swings 1016/20/24, weeds and XP 1020/24/28.
  function rakeGarden(player, rakeId, cleared) {
    const origin = player.getLocation().clone();
    const swing = new Animation(2273);
    player.performAnimation(swing);
    player.getPacketSender().sendSoundEffect(2442, 1, 0);
    TaskManager.submit(new CountdownTask(player.getIndex(), 4, () => {
      if (!player.isRegistered() || player.busy() || !player.getLocation().equals(origin) ||
          !player.isLastAppliedAnimation(swing) || !held(player, rakeId) ||
          quest.getStage(player) !== STAGE_CHORES || tidyGarden(player) !== cleared) return;
      setTidyGarden(player, cleared + 1);
      const inventory = player.getInventory();
      if (!inventory.isFull()) inventory.adds(ItemIdentifiers.WEEDS, 1);
      player.getSkillManager().addExperience(Skill.FARMING, 4, true);
      // A level-up may have interrupted the rake while awarding XP.
      if (!player.isLastAppliedAnimation(swing)) return;
      if (cleared + 1 < 3) rakeGarden(player, rakeId, cleared + 1);
      else player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
    }));
  }

  function useOnPatch(event, player, itemId) {
    refreshPatch(player);
    if (quest.getStage(player) !== STAGE_CHORES) return;
    if (RAKE_ITEM_IDS.has(itemId)) {
      event.handled = true;
      if (tidyGarden(player) < 3 && held(player, itemId)) rakeGarden(player, itemId, tidyGarden(player));
      return;
    }
    if (itemId !== POTATO_SEED_ITEM_ID) return;
    event.handled = true;
    if (tidyGarden(player) !== 3) return;
    if (![...SEED_DIBBER_ITEM_IDS].some((id) => held(player, id))) {
      player.sendMessage("You need a seed dibber to plant the seeds.");
      return;
    }
    if (!held(player, POTATO_SEED_ITEM_ID, 4)) {
      player.sendMessage("You need four potato seeds to plant in this patch.");
      return;
    }
    player.getInventory().deleteNumber(POTATO_SEED_ITEM_ID, 4);
    // Commit the planting with the seeds so logout cannot lose them or allow a second planting.
    // Live plays the dibber at 1037 and updates the visible patch and chat at 1040.
    saveChore(player, TIDY_GARDEN_BITS, 4);
    player.performAnimation(new Animation(2291));
    player.getPacketSender().sendSoundEffect(2432, 1, 0);
    TaskManager.submit(new CountdownTask({}, 3, () => {
      if (!player.isRegistered() || quest.getStage(player) !== STAGE_CHORES || tidyGarden(player) !== 4) return;
      player.getPacketSender().sendVarbit(VARBIT_CHORES_TIDYGARDEN, 4);
      player.getPacketSender().sendTypedMessage(ChatType.SPAM, "You plant 4 potato seeds in Unferth's patch.");
    }));
    player.setAttribute(PATCH_ATTRIBUTE, Date.now() + PATCH_GROWTH_MS);
    potatoGrowth.start(player);
  }

  function useOnFireplace(event, player, itemId) {
    if (quest.getStage(player) !== STAGE_CHORES) return;
    if (itemId === TINDERBOX_ITEM_ID) {
      event.handled = true;
      if (warmHuman(player) === 1) {
        player.sendMessage("You attempt to light the fire.");
        houseAction(event, 733, null, 4, () => warmHuman(player) === 1, () => {
          player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
          player.getPacketSender().sendSoundEffect(2596, 1, 0);
          setWarmHuman(player, 2);
          finishChore(player);
        });
      } else if (warmHuman(player) === 0) {
        player.sendMessage("You'll need to put some logs in the fireplace first.");
      }
      return;
    }
    if (!isLogItem(itemId)) return;
    event.handled = true;
    if (warmHuman(player) !== 0) return;
    houseAction(event, 2697, 2739, 1, () => warmHuman(player) === 0, inventory => {
      inventory.deleteAtSlot(event.itemSlot, 1);
      setWarmHuman(player, 1);
    });
  }

  function useOnTable(event, player, itemId) {
    const cake = CHOCOLATE_CAKE_ITEM_IDS.has(itemId);
    const milk = BUCKET_OF_MILK_ITEM_IDS.has(itemId);
    if (!cake && !milk) return;
    if (quest.getStage(player) !== STAGE_CHORES) return;
    event.handled = true;
    const state = feedHuman(player);
    if (cake ? state >= 3 : state !== 1 && state !== 3) return;
    player.sendMessage(cake ? "You put the cake on the table." : "You fill the glass with milk.");
    houseAction(event, 832, cake ? 2739 : 2395, 1, () => feedHuman(player) === state, inventory => {
      if (cake) inventory.deleteAtSlot(event.itemSlot, 1);
      else inventory.setItem(event.itemSlot, new api.core.Item(ItemIdentifiers.BUCKET, 1)).refreshItems();
      setFeedHuman(player, cake ? (state === 2 ? 4 : 3) : (state === 3 ? 4 : 2));
      finishChore(player);
    }, cake ? 1 : 0);
  }

  function handleItemOnObject(event) {
    const { player, itemId, objectId } = event;
    if (objectId === PATCH_OBJECT_ID) {
      useOnPatch(event, player, itemId);
      return;
    }
    if (objectId === FIREPLACE_OBJECT_ID) {
      useOnFireplace(event, player, itemId);
      return;
    }
    if (objectId === TABLE_OBJECT_ID) {
      useOnTable(event, player, itemId);
    }
  }

  // Unferth wanders. Hold only until the next cut, independently of player task
  // cancellation. A second player can extend our hold without releasing another action's.
  const haircutHolds = new WeakMap();
  const pendingSnips = new WeakMap();
  function holdForCut(target) {
    const queue = target.getMovementQueue();
    if (queue.isMovementBlocked() && haircutHolds.get(target) !== queue.getBlockMovementGeneration()) return;
    queue.setBlockMovement(true);
    const generation = queue.getBlockMovementGeneration();
    haircutHolds.set(target, generation);
    TaskManager.submit(new CountdownTask({}, 6, () => {
      if (haircutHolds.get(target) !== generation) return;
      haircutHolds.delete(target);
      if (queue.getBlockMovementGeneration() === generation) queue.setBlockMovement(false);
    }));
  }

  // Normal world 551, f9b30c6f79494ebc8a358e863230864c t1103/09/15/21/27.
  // The first sound starts the haircut. Each subsequent snip changes the hair.
  function trimHair({ player, target, itemId, slot }, progress, origin) {
    const snip = new Animation(2695);
    player.performAnimation(snip);
    player.getPacketSender().sendSoundEffect(1893, 1, 0);
    if (progress === 8) {
      finishChore(player);
      return;
    }
    holdForCut(target);
    pendingSnips.set(player, snip);
    TaskManager.submit(new CountdownTask(player.getIndex(), 6, () => {
      if (pendingSnips.get(player) !== snip) return;
      pendingSnips.delete(player);
      if (!player.isRegistered() || player.busy() || !player.getLocation().equals(origin) ||
          !player.isLastAppliedAnimation(snip) || player.getInventory().getItems()[slot]?.getId() !== itemId ||
          !target.isRegistered() || !target.canBeObservedBy(player) || !origin.isWithinDistance(target.getLocation(), 1) ||
          quest.getStage(player) !== STAGE_CHORES || tidyHuman(player) !== progress) return;
      setTidyHuman(player, progress + 1);
      trimHair({ player, target, itemId, slot }, progress + 1, origin);
    }));
  }

  function handleItemOnNpc(event) {
    const { player, npcId, itemId } = event;
    if (!UNFERTH_NPC_IDS.has(npcId) || !SHEARS_ITEM_IDS.has(itemId)) return;
    if (quest.getStage(player) !== STAGE_CHORES || tidyHuman(player) >= 8) return;
    event.handled = true;
    if (tidyHuman(player) < 4) setTidyHuman(player, 4);
    trimHair(event, tidyHuman(player), player.getLocation().clone());
  }

  function openPresent(event) {
    if (event.itemId !== PRESENT_ITEM_ID) return false;
    const { player, slot } = event, inventory = player.getInventory();
    if (inventory.get(slot)?.getId() !== PRESENT_ITEM_ID) return true;
    if (inventory.getFreeSlots() < 2) {
      player.sendMessage("You need more inventory space to open the present.");
      return true;
    }
    // The toy lies where the present was: rsprox.com 91ccd60ef3f64047adcb3029131b470a t777.
    inventory.setItem(slot, new api.core.Item(MOUSE_TOY_ITEM_ID, 1));
    inventory.adds(ANTIQUE_LAMP_ITEM_ID, 2);
    inventory.refreshItems();
    Talks.showBox(player, new api.core.DoubleItemStatementDialogue(0, MOUSE_TOY_ITEM_ID, ANTIQUE_LAMP_ITEM_ID,
      "Inside the present was a mouse toy and two antique<br>lamps."));
    return true;
  }

  function rubAntiqueLamp(event) {
    if (event.itemId !== ANTIQUE_LAMP_ITEM_ID) return false;
    const { player, item } = event;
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
    const slot = rewardSlot(player, item, ANTIQUE_LAMP_ITEM_ID);
    if (slot < 0) return null;
    const manager = player.getSkillManager();
    const before = manager.getExperience(skill);
    manager.addExperience(skill, LAMP_EXPERIENCE, true);
    if (manager.getExperience(skill) === before) return null;
    player.getInventory().deleteAtSlot(slot, 1);
    // 91ccd60ef3f64047adcb3029131b470a t819
    return `<col=0000ff>Your wish has been granted!</col><br>You have been awarded ${LAMP_EXPERIENCE.toLocaleString("en-GB")} ${name ?? skill.getName()} experience!`;
  }

  // ==========================================================================
  // Growth / login
  // ==========================================================================

  function handleAdvanceTime(event) {
    const { player, ms } = event;
    if (!player || !Number.isFinite(ms) || ms <= 0) return;
    const growAt = Number(player.getAttribute(PATCH_ATTRIBUTE)) || 0;
    if (growAt <= 0) return;
    const next = growAt - ms;
    player.setAttribute(PATCH_ATTRIBUTE, Math.max(0, next));
    if (next <= Date.now()) finishPotatoes(player);
    potatoGrowth.start(player);
    if (Array.isArray(event.handledBy)) event.handledBy.push("TailOfTwoCats");
  }

  function handleBootstrap({ player }) {
    syncVarbits(player);
  }

  function handleLogin({ player }) {
    refreshQuestList(player);
    // No dialogue on login: grow silently, then let the player discover the
    // finished chores (the advance-time path and chore interactions announce).
    growPotatoes(player);
    if (quest.getStage(player) === STAGE_CHORES && choresDone(player)) quest.setStage(player, STAGE_CHORES_DONE);
    potatoGrowth.start(player);
  }

  // ==========================================================================
  // Journal and rewards
  // ==========================================================================

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>Unferth asked me to find his missing cat Bob.</str>",
        "<str>With Hild's help and an enchanted catspeak amulet I</str>",
        "<str>tracked Bob down, and the Sphinx proved he was once</str>",
        "<str>Robert the Strong. I looked after Unferth, cured his</str>",
        "<str>imaginary illness, and Bob came home with Neite.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_BOB_BACK) {
      return [
        "<str>Bob and Neite went on holiday while I looked after</str>",
        "<str>Unferth and cured his imaginary illness.</str>",
        "",
        "Bob should be back now; I should speak to <col=800000>Unferth</col>.",
      ];
    }
    if (stage >= STAGE_CURED) {
      return [
        "<str>Bob and Neite went on holiday while I looked after</str>",
        "<str>Unferth. I disguised as a doctor and 'cured' him.</str>",
        "",
        "My cat says <col=800000>Bob</col> should be back by now.",
      ];
    }
    if (stage >= STAGE_APOTHECARY) {
      return [
        "<str>Bob and Neite went on holiday while I looked after</str>",
        "<str>Unferth. He thinks he is ill, so the Apothecary in</str>",
        "<str>Varrock told me to dress as a doctor or nurse and</str>",
        "<str>give him a vial of water.</str>",
        "",
        "I should visit <col=800000>Unferth</col> in white robes, wearing a hat",
        "and with a vial of water.",
      ];
    }
    if (stage >= STAGE_MEDICAL) {
      return [
        "<str>Bob and Neite went on holiday while I looked after</str>",
        "<str>Unferth.</str>",
        "",
        "Unferth says he is ill; I should fetch the",
        "<col=800000>Apothecary</col> from Varrock.",
      ];
    }
    if (stage >= STAGE_CHORES_DONE) {
      return [
        "<str>Bob and Neite went on holiday while I looked after</str>",
        "<str>Unferth, and I have finished his list of chores.</str>",
        "",
        "I should speak to <col=800000>Unferth</col>.",
      ];
    }
    if (stage >= STAGE_CHORES) {
      const line = (undone, done) =>
        done ? `<str>${done}</str>` : `I still need to ${undone}.`;
      return [
        "<str>Bob asked me to look after Unferth while he and</str>",
        "<str>Neite are away, and gave me a list of chores.</str>",
        "",
        line("<col=800000>tidy the house</col>", "I have tidied the house", tidyHouse(player) === 1),
        line("<col=800000>warm the human</col>", "I have warmed the human", warmHuman(player) === 2),
        line("<col=800000>feed the human</col>", "I have fed the human", feedHuman(player) === 4),
        line("<col=800000>tidy the human</col>", "I have tidied the human", tidyHuman(player) === 8),
        line("<col=800000>tend the garden</col>", "I have tended the garden", tidyGarden(player) === 8),
      ];
    }
    if (stage >= STAGE_TOLD_BOB) {
      return [
        "<str>Bob has no memory of his parents, but my cat thinks</str>",
        "<str>he may be Robert the Strong.</str>",
        "",
        "The <col=800000>Sphinx</col> in Sophanem may be able to unlock Bob's",
        "memories.",
      ];
    }
    if (stage >= STAGE_ASKED_RELDO) {
      return [
        "<str>Reldo told me the legend of Robert the Strong and</str>",
        "<str>the dragonkin. My cat thinks Bob is Robert.</str>",
        "",
        "I should tell <col=800000>Bob</col> what we have learned.",
      ];
    }
    if (stage >= STAGE_ASKED_GERTRUDE) {
      return [
        "<str>Gertrude found Bob as a kitten but knows nothing of</str>",
        "<str>his parents; my cat thinks he may be Robert the Strong.</str>",
        "",
        "<col=800000>Reldo</col> in the Varrock Palace library may know more.",
      ];
    }
    if (stage >= STAGE_FOUND_BOB) {
      return [
        "<str>I found Bob. He is in love with Neite and knows</str>",
        "<str>nothing of his parents; Gertrude looked after him</str>",
        "<str>as a kitten.</str>",
        "",
        "I should ask <col=800000>Gertrude</col> about Bob's parents.",
      ];
    }
    if (stage >= STAGE_AMULET_ENCHANTED) {
      return [
        "<str>Unferth asked me to find his missing cat Bob.</str>",
        "<str>Hild enchanted my catspeak amulet for five death runes</str>",
        "<str>so that I can locate Bob.</str>",
        "",
        "I should use the <col=800000>catspeak amulet(e)</col> to find Bob.",
      ];
    }
    if (stage >= STAGE_STARTED) {
      return [
        "<str>Unferth's cat Bob is missing, and he asked me to help.</str>",
        "",
        "His friend <col=800000>Hild</col>, just up the road, may be able to",
        "locate Bob.",
      ];
    }
    return [
      "I can start this quest by speaking to <col=800000>Unferth</col> in his",
      "house in Burthorpe.",
      "",
      "I must have a cat with me and wear my catspeak amulet.",
      "Requirements: <col=800000>Icthlarin's Little Helper</col>.",
    ];
  }

  // ==========================================================================
  // Registration
  // ==========================================================================

  api.persistAttribute(FLAGS_ATTRIBUTE);
  api.persistAttribute(CHORES_ATTRIBUTE);
  api.persistAttribute(HAT_ATTRIBUTE);
  api.persistAttribute(PATCH_ATTRIBUTE);

  quest = registerQuest(api, {
    key: "a_tail_of_two_cats",
    name: "A Tail of Two Cats",
    varpId: VARP_TWOCATS,
    varbitId: VARBIT_TWOCATS_QUEST,
    varbitValue: wireStage,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    completionJingleId: 152,
    completionJingleLengthMs: 6325,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    rewardText: ["2 Quest Points", "A Mysterious Present"],
    questPoints: 2,
    xpRewards: [],
    rewardItemId: PRESENT_ITEM_ID,
    rewardItemLabel: "A present",
    otherRewards: ["A Doctor's hat or Nurse hat"],
    buildJournal,
  });

  api.onCustomEvent("quest:stage-changed", stageChanged);
  Talks.register(); // before the handlers below, which leave a talk that is over alone
  Holiday.register();
  api.onCustomEvent("ground-items:take", refuseSecondAmulet);
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:line", startLine);
  api.onCustomEvent("npc-dialogue:line", hildAsks);
  api.onCustomEvent("npc-dialogue:choice", hearTopic);
  api.onCustomEvent("npc-dialogue:line", revealLead);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:line", memoryLine);
  api.onCustomEvent("npc-dialogue:line", referToApothecary);
  api.onCustomEvent("npc-dialogue:line", offerHats);
  api.onInterfaceActionButton([NURSE_BUTTON, DOCTOR_BUTTON], chooseHat);
  api.onCustomEvent("npc-dialogue:line", nameDisguise);
  api.onCustomEvent("npc-dialogue:line", treatmentLine);
  api.onCustomEvent("npc-dialogue:line", handleReclaimLine);
  api.onCustomEvent("npc-dialogue:line", recordedLine); // after the lines above, which know theirs by the transcript's words
  api.onCustomEvent("agent:advance-time", handleAdvanceTime);
  api.onCustomEvent("pets:cat-talk", answerCatTalk);
  // An inventory action can interrupt without replacing the animation or stopping the timer.
  api.onCustomEvent("player:interaction-cleared", ({ player }) => { pendingSnips.delete(player); });
  api.onCustomEvent("player:bootstrap-complete", handleBootstrap);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(({ player }) => potatoGrowth.stop(player));
  api.onNpcInteraction("Gertrude", { "Talk-to": talkToGertrude });
  api.onCustomEvent("sphinx:talk", talkToSphinx);
  api.onNpcInteraction("Apothecary", { "Talk-to": talkToApothecary });
  for (const name of ["Unferth", "Bob", "Hild", "Reldo", "Apothecary"]) api.onNpcInteraction(name, { "Talk-to": talkTo });
  api.onObjectInteraction(handleObjectInteraction);
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onItemOnNpc(handleItemOnNpc, { noted: false });
  api.onItemAction("Present", { Open: openPresent });
  api.onItemAction("Antique lamp", { Rub: rubAntiqueLamp });
  api.onItemAction("Catspeak amulet(e)", { Open: locator.locate, Locate: locator.locate });
  api.onInterfaceActionButton(locator.buttons, locator.turn);
  api.onCustomEvent("interface:closed", locator.closed);
  api.onPlayerLogout(locator.closed);
  api.onCustomEvent("npc:added", roaming.added);
  api.onServerStartup(roaming.start);
  api.onServerShutdown(roaming.stop);
  api.onCanSpawnNpc(roaming.holdLoaderSpawn);
};
