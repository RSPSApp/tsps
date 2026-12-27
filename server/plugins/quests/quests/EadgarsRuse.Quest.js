/**
 * Eadgar's Ruse (members).
 *
 * The words come from the "Eadgar's Ruse" transcript page; this plugin supplies
 * the variant selector for Eadgar, Burntmeat, Sanfew, Tegid, Parroty Pete and the
 * storeroom guards, the start hook, the prose-condition answers (Druidic Ritual,
 * Troll Stronghold and 31 Herblore gating) and the gameplay: parrot catching at
 * the Ardougne Zoo aviary, hiding the parrot under the Troll prison rack, the
 * scarecrow supplies, the troll truth potion, the fake-man swap with Burntmeat
 * and the goutweed storeroom.
 *
 * Stages (varp 335): 10 started, 15 goutweed advice heard, 20/25 the cook wants a
 * human, 30 parrot wanted, 50 plan explained, 60 parrot hidden, 70 supplies,
 * 80 truth potion, 85 parrot wanted back, 86 parrot retrieved, 87 fake man held,
 * 90 burnt meat, 100 storeroom unlocked, 110 complete.
 *
 * Eadgar (4118) is shared with Troll Stronghold: the selector returns null before
 * this quest starts so that quest's Eadgar branch keeps running, and every Eadgar
 * hook is gated on this quest's stages.
 *
 * The recorded quest: rsprox.com ecddac52ebfe4430917c02d771fcb34f, bf3b46f2ea5a4bee9c8b8d35a2f84f63 (revision 243) and
 * 0938ca90e1c54e09abfbf0d21f3526e2 (241); docs/quests/eadgars-ruse/README.md has the rest. A talk's stage moves and items
 * come as the line that brings them is shown: every line waits for its own continue (holdLine), so its event is that
 * moment. The three talks the transcript lacks are the Wiki's dialogue data
 * (https://chisel.weirdgloop.org/dialogue/npcs/Eadgar).
 * Also: https://github.com/LostCityRS/Content/tree/65b754f768b79b941b21b2a1eb3b0d1ecae3cdfe/scripts/quests/quest_eadgar
 * The storeroom guards (patrols and the sleeping guard's knockout) are in
 * ../eadgarsruse/Storeroom.EadgarsRuse.js. Trollheim Teleport's quest lock is in SpellTeleports.
 */
module.exports = function registerEadgarsRuseQuest(api) {
  const { Item, Skill, ItemIdentifiers, NpcIdentifiers, ObjectIdentifiers } = api.core;
  const {
    registerQuest,
    refreshQuestList,
    startTranscript,
    loadTranscripts,
    getRegisteredQuests,
  } = require("../QuestRuntime");
  const { ownsAnywhere } = require("../OwnedItems.Quests");
  const { onTheWay, taken } = require("../../world/Landing");
  const { createTalkGuard } = require("../enlightenedjourney/Talk.EnlightenedJourney");

  const PAGE = "Eadgar's Ruse";
  const EADGAR_PAGE = "Eadgar";
  /** Every talk of the quest, and of Eadgar outside it, ends once the player has been taken out of it. */
  const PAGES = new Set([PAGE, EADGAR_PAGE]);
  const ours = ({ playing }) => PAGES.has(playing?.page);
  const Talk = createTalkGuard({ pages: PAGES, inScene: () => null });
  const SANFEW_PAGE_VARIANT = "after-eadgar-s-ruse";
  const GOUTWEED_TRADE_OPTION = "I have some more goutweed for you.";

  const EADGAR_NPC_ID = NpcIdentifiers.EADGAR; // 4118
  const BURNTMEAT_NPC_ID = NpcIdentifiers.BURNTMEAT; // 4157
  const SANFEW_NPC_ID = NpcIdentifiers.SANFEW; // 5044
  const TEGID_NPC_ID = NpcIdentifiers.TEGID; // 4766
  const PARROTY_PETE_NPC_ID = NpcIdentifiers.PARROTY_PETE; // 4769
  const THISTLE_NPC_ID = NpcIdentifiers.THISTLE; // 4767
  const PARROT_NPC_ID = NpcIdentifiers.PARROT; // 1827, rack transcript chathead
  const PARROT_CHATHEAD_NPC_ID = NpcIdentifiers.PARROT_3; // 3853, the cache Parrot with a chathead
  const FAKE_MAN_CHATHEAD_NPC_ID = NpcIdentifiers.FAKE_MAN; // 4770, the cache Fake Man with a chathead
  /** Conversations whose typed "Parrot" / "Fake man" lines borrow those chatheads. */
  const PARROT_SPEAKER_NPC_IDS = new Set([EADGAR_NPC_ID, BURNTMEAT_NPC_ID, PARROTY_PETE_NPC_ID, PARROT_NPC_ID]);
  const FAKE_MAN_SPEAKER_NPC_IDS = new Set([EADGAR_NPC_ID, BURNTMEAT_NPC_ID]);
  const GUARD_NPC_IDS = new Set([
    NpcIdentifiers.GUARD_52, // 4148
    NpcIdentifiers.GUARD_53,
    NpcIdentifiers.GUARD_54,
    NpcIdentifiers.GUARD_55,
    NpcIdentifiers.GUARD_56,
    NpcIdentifiers.GUARD_57,
    NpcIdentifiers.GUARD_58,
    NpcIdentifiers.GUARD_59,
    NpcIdentifiers.GUARD_60, // 4156
  ]);

  /** NPCs whose transcripts this plugin owns; dialogue conditions from anyone else are not ours. */
  const DIALOGUE_NPC_IDS = new Set([
    EADGAR_NPC_ID,
    BURNTMEAT_NPC_ID,
    SANFEW_NPC_ID,
    TEGID_NPC_ID,
    PARROTY_PETE_NPC_ID,
    ...GUARD_NPC_IDS,
  ]);

  const VARP_EADGARS_RUSE = 335;
  const STAGE_STARTED = 10;
  const STAGE_TOLD_ABOUT_COOK = 15;
  const STAGE_COOK_FIRST = 20;
  const STAGE_COOK_SECOND = 25;
  const STAGE_NEEDS_PARROT = 30;
  const STAGE_PLAN_EXPLAINED = 50;
  const STAGE_PARROT_HIDDEN = 60;
  const STAGE_NEEDS_ITEMS = 70;
  const STAGE_NEEDS_POTION = 80;
  const STAGE_NEEDS_PARROT_BACK = 85;
  const STAGE_GOT_PARROT_BACK = 86;
  const STAGE_GOT_FAKE_MAN = 87;
  const STAGE_GOT_BURNT_MEAT = 90;
  const STAGE_STOREROOM_OPEN = 100;
  const STAGE_COMPLETE = 110;

  const DRUIDIC_RITUAL_COMPLETE = 4;
  const TROLL_STRONGHOLD_COMPLETE = 50;
  const HERBLORE_LEVEL = 31;
  const REWARD_XP = 11000;
  const TRUTH_POTION_XP = 77.5; // Wiki: Troll potion; 77 in the recordings
  const COMPLETION_JINGLE = 152;

  const GOUTWEED = ItemIdentifiers.GOUTWEED;
  const TROLL_THISTLE = ItemIdentifiers.TROLL_THISTLE;
  const DRIED_THISTLE = ItemIdentifiers.DRIED_THISTLE;
  const GROUND_THISTLE = ItemIdentifiers.GROUND_THISTLE;
  const TROLL_POTION = ItemIdentifiers.TROLL_POTION;
  const DRUNK_PARROT = ItemIdentifiers.DRUNK_PARROT;
  const DIRTY_ROBE = ItemIdentifiers.DIRTY_ROBE;
  const FAKE_MAN = ItemIdentifiers.FAKE_MAN;
  const STOREROOM_KEY = ItemIdentifiers.STOREROOM_KEY;
  const ALCO_CHUNKS = ItemIdentifiers.ALCO_CHUNKS;
  const PINEAPPLE_CHUNKS = ItemIdentifiers.PINEAPPLE_CHUNKS;
  const RANARR_POTION_UNF = ItemIdentifiers.RANARR_POTION_UNF_;
  const PESTLE_AND_MORTAR = ItemIdentifiers.PESTLE_AND_MORTAR;
  const RAW_CHICKEN = ItemIdentifiers.RAW_CHICKEN;
  const GRAIN = ItemIdentifiers.GRAIN;
  const BURNT_MEAT = ItemIdentifiers.BURNT_MEAT;
  /**
   * Wiki (Sanfew, Goutweed Exchange): "Sanfew will trade any goutweed for a single herb, which is rolled off the
   * standard herb drop table." That is the shared `herb` table, rolled by NpcDrops.
   */
  function goutweedHerb(player) {
    const request = { player, table: { entries: [{ always: true, shared_table: "herb" }] }, drops: [] };
    api.emitCustomEvent("npc-drops:roll-table", request);
    const drop = request.drops.find((entry) => Number.isInteger(entry?.itemId) && entry.amount > 0);
    return drop ? { itemId: drop.itemId, amount: 1 } : null;
  }
  const LIQUOR_ITEM_IDS = new Set([
    ItemIdentifiers.VODKA,
    ItemIdentifiers.GIN,
    ItemIdentifiers.BRANDY,
    ItemIdentifiers.WHISKY,
  ]);
  const LOG_ITEM_IDS = [
    ItemIdentifiers.LOGS,
    ItemIdentifiers.ACHEY_TREE_LOGS,
    ItemIdentifiers.OAK_LOGS,
    ItemIdentifiers.WILLOW_LOGS,
    ItemIdentifiers.MAPLE_LOGS,
    ItemIdentifiers.YEW_LOGS,
    ItemIdentifiers.MAGIC_LOGS,
  ];

  const RACK_LOC_ID = ObjectIdentifiers.RACK_4; // 3821, torture rack
  const KITCHEN_DRAWERS_LOC_IDS = new Set([
    ObjectIdentifiers.KITCHEN_DRAWERS, // 3816
    ObjectIdentifiers.KITCHEN_DRAWERS_2, // 3817
  ]);
  const STOREROOM_DOOR_LOC_ID = ObjectIdentifiers.STOREROOM_DOOR; // 3810
  const GOUTWEED_CRATE_LOC_ID = ObjectIdentifiers.GOUTWEED_CRATE; // 3822
  const LAUNDRY_BASKET_LOC_ID = ObjectIdentifiers.LAUNDRY_BASKET; // 4039
  const EADGARS_FIRE_LOC_ID = ObjectIdentifiers.FIRE_2; // 3775, in his cave with the stew on it
  const AVIARY_HATCH_LOC_ID = ObjectIdentifiers.AVIARY_HATCH; // 4043

  const START_HOOK = "quest:eadgar-s-ruse:start";
  const COMPLETE_ACTION_ID = "ppjJ7y";
  const RECEIVE_PARROT_ACTION_ID = "RIBvA7";
  const GIVE_PINEAPPLE_ACTION_ID = "z2iD16";
  const GIVE_PARROT_ACTION_ID = "7FUg-e";
  const RECEIVE_FAKE_MAN_ACTION_ID = "a4owKo";
  const GIVE_FAKE_MAN_ACTION_ID = "3_aBrf";
  const RECEIVE_BURNT_MEAT_ACTION_ID = "fQ3BHD";
  /** "No. I lost it.": Eadgar hands over another. */
  const REPLACE_FAKE_MAN_ACTION_ID = "EraMq9";
  /** Tegid's robe, at the end of either way of asking. */
  const RECEIVE_ROBE_ACTION_IDS = ["rn5F_V", "KTbe3V"];
  const TAKE_PARROT_ACTION_ID = "mWPmDR";
  const STEW_LOGS_ACTION_ID = "Ox8HBF";
  /** "You get a bowl of mountain goat stew."; the eating follows from here (eatStew). */
  const STEW_BOWL_ACTION_ID = "1ycke0";
  /** The transcript's "missing" talk: Eadgar while he waits for what the player hasn't done yet. */
  const MISSING_TALK_ACTION_ID = "K0qZqG";
  const CAUGHT_PARROT_ACTION_ID = "ZoqeJ3";
  /** Message steps that are message boxes: {{tbox}} on the Wiki, and recorded for the hatch and the rack. */
  const BOX_ACTION_IDS = new Set([
    CAUGHT_PARROT_ACTION_ID,
    "0erfxs", // the parrot flies away
    "SYM_6x", "4-GInF", "gbjdEu", // under the rack
    "dK_W8L", // the laundry basket
    "X2--j3", "1KAhT3", "iagKKh", // Sanfew's requirements
  ]);

  const WAITING_VARIANT = "finding-eadgar-taking-to-eadgar-again-before-talking-to-burntmeat";
  const SCARECROW_VARIANT = "preparing-the-fake-man-talking-to-eadgar-before-preparing-the-fake-man";
  const SUPPLIES_VARIANT = "returning-to-eadgar-with-supplies-talking-to-eadgar-with-the-supplies";
  const AFTER_QUEST_VARIANT = "post-quest-talking-to-eadgar-after-finishing-the-quest";
  const ANYTHING_ELSE = "Anything else I can do for you?";
  const HAVE_IT_BACK = "That's what I thought. Have it back.";
  const NO_ROOM_FOR_PARROT = "That's what I thought. Clear some space and take it back.";
  const GREETING_PREFIX = "Welcome to Mad Eadgar's!";
  /** He picks one each time (Transcript:Eadgar; two of them recorded). */
  const GREETINGS = ["Happiness in a bowl!", "You'll never want to leave!", "We don't serve trolls!", "Serving all day, every day!"];
  const STEW_OPTION = "I'd like some mountain goat stew, please.";
  const STEW_HEAL = 20; // Wiki: Eadgar
  const EAT_ANIMATION = 829;
  const EAT_SOUND = 2393;
  const STEW_EATEN_TICKS = 2;
  const SERUM_OPTION = "Ask about Sanfew Serum.";
  const GENERAL_OPTION = "Ask general questions.";
  const WORK_OPTION = "Have you any more work for me, to help reclaim the circle?";
  const NO_NEED_OPTION = "Actually, I don't need to speak to you.";

  const SUPPLIES_ATTRIBUTE = "quest.eadgars_ruse.supplies";
  const PETE_ATTRIBUTE = "quest.eadgars_ruse.pete";
  const PETE_WHEN_BIT = 1;
  const PETE_FEED_BIT = 2;
  const SUPPLIES_LOGS = 1;
  const SUPPLIES_CLOTHES = 2;
  const CHICKENS_SHIFT = 2;
  const GRAIN_SHIFT = 5;

  const MAX_CHICKENS = 5;
  const MAX_GRAIN = 10;
  const NUMBER_WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
  const NOTHING_TO_GIVE = "I don't have anything.";

  const CHATHEADS = require("../data/eadgars-ruse-chatheads.json");
  /** The quest's page, and the own pages of three of its people, for the words they share with it (inferred there). */
  const HEAD_PAGES = new Set([PAGE, EADGAR_PAGE, "Burntmeat", "Tegid"]);

  let quest;
  const storeroom = require("../eadgarsruse/Storeroom.EadgarsRuse")(api);

  /**
   * LostCity eadgar_troll_thistle.rs2: every pick moves the thistle to another of five grass
   * patches (loc 3812 in m45_57). The recordings show it on all five (2902,3674: rsprox.net 738 t259).
   */
  const THISTLE_TILES = [
    [2883, 3670],
    [2887, 3675],
    [2891, 3676],
    [2892, 3686],
    [2902, 3674],
  ];
  /** The thistle: picked (ecddac52 t2625), dried with the cooking animation (t2651), ground (t2656) and mixed (t2661). */
  const PICK_SOUND = 2581;
  const DRY_ANIMATION = 897;
  const DRY_SOUND = 2577;
  const GRIND_ANIMATION = 364;
  const MIX_ANIMATION = 363;
  const HERB_SOUND = 2608;
  const CATCH_PARROT_SOUND = 1498; // ecddac52 t1286, bf3b46f2 t8369, 0938ca90 t4175
  const UNLOCK_SOUND = 1631; // ecddac52 t3381
  const KITCHEN_DRAWERS_OPEN_LOC_ID = ObjectIdentifiers.KITCHEN_DRAWERS_2; // 3817
  const DRAWERS_SEARCH_OP = 2;

  const held = (player, itemId, amount = 1) =>
    player.getInventory().getAmount(itemId) >= amount;
  const countItem = (player, itemId) => player.getInventory().getAmount(itemId);

  function freeSlots(player) {
    const inventory = player.getInventory();
    return typeof inventory.getFreeSlots === "function"
      ? inventory.getFreeSlots()
      : inventory.isFull()
        ? 0
        : 28;
  }

  /** Into the pack, or under the player when it is full (Wiki: "Drops to ground with full inventory"). */
  function hand(player, itemId) {
    player.getInventory().forceAdd(player, new Item(itemId, 1));
  }

  const spam = (player, text) => player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, text);

  /** Runs `action` that many ticks later, unless a death, a teleport, a move or a logout has the player by then. */
  function later(player, ticks, action) {
    const stillThere = onTheWay(player);
    api.core.TaskManager.submit(new api.core.CountdownTask(player, ticks, () => {
      if (player.isRegistered?.() !== false && !taken(player) && stillThere()) action();
    }));
  }

  function questStage(player, key) {
    return Number(player.getAttribute(`quest.${key}.stage`)) || 0;
  }

  function hasBaseRequirements(player) {
    return (
      questStage(player, "druidic_ritual") >= DRUIDIC_RITUAL_COMPLETE &&
      questStage(player, "troll_stronghold") >= TROLL_STRONGHOLD_COMPLETE
    );
  }

  function hasHerblore(player) {
    return player.getSkillManager().getCurrentLevel(Skill.HERBLORE) >= HERBLORE_LEVEL;
  }

  function baseHerblore(player) {
    return player.getSkillManager().getMaxLevel(Skill.HERBLORE);
  }

  // ---------------------------------------------------------------------------
  // Scarecrow supplies (packed attribute)
  // ---------------------------------------------------------------------------

  function supplies(player) {
    const value = Number(player.getAttribute(SUPPLIES_ATTRIBUTE)) || 0;
    return {
      logs: (value & SUPPLIES_LOGS) !== 0,
      clothes: (value & SUPPLIES_CLOTHES) !== 0,
      chickens: (value >> CHICKENS_SHIFT) & 0x7,
      grain: (value >> GRAIN_SHIFT) & 0xf,
    };
  }

  function writeSupplies(player, s) {
    const value =
      (s.logs ? SUPPLIES_LOGS : 0) |
      (s.clothes ? SUPPLIES_CLOTHES : 0) |
      ((s.chickens & 0x7) << CHICKENS_SHIFT) |
      ((s.grain & 0xf) << GRAIN_SHIFT);
    player.setAttribute(SUPPLIES_ATTRIBUTE, value);
  }

  function logAmount(player) {
    let amount = 0;
    for (const itemId of LOG_ITEM_IDS) amount += countItem(player, itemId);
    return amount;
  }

  /**
   * The logs Eadgar takes for his stew: those in the first slot that has any. rsprox.net 739 t848 has yew logs taken from
   * slot 4 with ordinary ones in slot 8. That any logs will do, and that the slot decides and not the kind, is ours.
   */
  function stewLogs(player) {
    return player.getInventory().getItems().find((item) => LOG_ITEM_IDS.includes(item?.getId()))?.getId();
  }

  /**
   * As his line closes the bowl comes with the eating, and it is eaten two ticks later (rsprox.net 739 t850-852). At full
   * Hitpoints nothing is said of healing (the same); hurt, the line comes with the eating as for other food (ours).
   */
  function eatStew(player) {
    player.sendMessage("You get a bowl of mountain goat stew.");
    player.performAnimation(new api.core.Animation(EAT_ANIMATION));
    player.getPacketSender().sendSound(EAT_SOUND, 1, 0);
    later(player, STEW_EATEN_TICKS, () => {
      spam(player, "You eat the mountain goat stew.");
      const before = player.getHitpoints();
      player.heal(STEW_HEAL);
      if (player.getHitpoints() > before) spam(player, "It heals some health.");
    });
  }

  function chickenWord(count) {
    return `${NUMBER_WORDS[count]} chicken${count === 1 ? "" : "s"}`;
  }

  function grainWord(count) {
    if (count === 0) return "no grain";
    return `${NUMBER_WORDS[count]} bundle${count === 1 ? "" : "s"} of grain`;
  }

  /** "I have ..." line, computed before the items are consumed: what the player has of what Eadgar still needs. */
  function describeHeldSupplies(player) {
    const s = supplies(player);
    const logs = !s.logs && logAmount(player) > 0 ? "the logs" : "no logs";
    const chickens = chickenWord(Math.min(countItem(player, RAW_CHICKEN), MAX_CHICKENS - s.chickens));
    const grain = grainWord(Math.min(countItem(player, GRAIN), MAX_GRAIN - s.grain));
    const clothes = !s.clothes && held(player, DIRTY_ROBE) ? "the dirty clothes" : "no dirty clothes";
    // The Wiki's dialogue data has these words for it, and never this line with four times "no".
    if ([logs, chickens, grain, clothes].every((part) => part.startsWith("no "))) return NOTHING_TO_GIVE;
    return `I have ${logs}, ${chickens}, ${grain} and ${clothes}.`;
  }

  /** Eadgar's "You now need ..." line, computed after the items are consumed. */
  function describeNeededSupplies(player) {
    const s = supplies(player);
    const logs = s.logs ? "no logs" : "the logs";
    const chickens = chickenWord(Math.max(0, MAX_CHICKENS - s.chickens));
    const grain = grainWord(Math.max(0, MAX_GRAIN - s.grain));
    const clothes = s.clothes ? "no dirty clothes" : "the dirty clothes";
    return `You now need ${logs}, ${chickens}, ${grain} and ${clothes}.`;
  }

  function suppliesGiven(player) {
    const s = supplies(player);
    return s.logs && s.clothes && s.chickens >= MAX_CHICKENS && s.grain >= MAX_GRAIN;
  }

  function consumeSupplies(player) {
    const s = supplies(player);
    if (!s.logs) {
      const logId = LOG_ITEM_IDS.find((itemId) => held(player, itemId));
      if (logId !== undefined) {
        player.getInventory().deleteNumber(logId, 1);
        s.logs = true;
      }
    }
    const chickens = Math.min(countItem(player, RAW_CHICKEN), Math.max(0, MAX_CHICKENS - s.chickens));
    if (chickens > 0) {
      player.getInventory().deleteNumber(RAW_CHICKEN, chickens);
      s.chickens += chickens;
    }
    const grain = Math.min(countItem(player, GRAIN), Math.max(0, MAX_GRAIN - s.grain));
    if (grain > 0) {
      player.getInventory().deleteNumber(GRAIN, grain);
      s.grain += grain;
    }
    if (!s.clothes && held(player, DIRTY_ROBE)) {
      player.getInventory().deleteNumber(DIRTY_ROBE, 1);
      s.clothes = true;
    }
    writeSupplies(player, s);
  }

  // ---------------------------------------------------------------------------
  // Parroty Pete varbits
  // ---------------------------------------------------------------------------

  function peteBits(player) {
    return Number(player.getAttribute(PETE_ATTRIBUTE)) || 0;
  }

  function setPeteBit(player, bit) {
    player.setAttribute(PETE_ATTRIBUTE, peteBits(player) | bit);
  }

  // ---------------------------------------------------------------------------
  // Journal
  // ---------------------------------------------------------------------------

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage < STAGE_STARTED) {
      return [
        "I can start this quest by speaking to <col=800000>Sanfew</col>",
        "after completing the <col=800000>Druidic Ritual</col> quest in",
        "<col=800000>Taverley</col>.",
        "",
        "To complete this quest I need <col=800000>Level 31 Herblore</col>.",
        "I also need to have rescued <col=800000>Mad Eadgar</col> from the",
        "<col=800000>Troll Stronghold</col>.",
      ];
    }
    const lines = ["<str>Sanfew asked me to find him some Goutweed.</str>", ""];
    if (stage >= STAGE_COOK_FIRST) {
      lines.push("<str>The Troll Cook will tell me how to find goutweed if I bring him</str>");
      lines.push("<str>a tasty human.</str>");
    }
    if (stage >= STAGE_NEEDS_PARROT) {
      lines.push("<str>Mad Eadgar has a plan.</str>");
    }
    if (stage >= STAGE_PLAN_EXPLAINED) {
      lines.push("<str>I got the parrot Eadgar wanted.</str>");
    }
    if (stage >= STAGE_PARROT_HIDDEN) {
      lines.push("<str>I hid the parrot under the rack in the Troll prison.</str>");
    }
    if (stage >= STAGE_NEEDS_POTION) {
      lines.push("<str>Eadgar wants to make a fake human to give the Troll Cook. I</str>");
      lines.push("<str>gave Eadgar everything he needed.</str>");
    }
    if (stage >= STAGE_NEEDS_PARROT_BACK) {
      lines.push("<str>I made the Troll potion and gave it to Mad Eadgar.</str>");
    }
    if (stage >= STAGE_GOT_PARROT_BACK) {
      lines.push("<str>I fetched the parrot back from the Troll prison rack.</str>");
    }
    if (stage >= STAGE_GOT_FAKE_MAN) {
      lines.push("<str>I gave it to Eadgar and got his fake man.</str>");
    }
    if (stage >= STAGE_GOT_BURNT_MEAT) {
      lines.push("<str>I gave the fake man to the Troll Cook.</str>");
    }
    if (stage >= STAGE_STOREROOM_OPEN) {
      lines.push("<str>I've unlocked the storeroom!</str>");
    }
    if (stage >= STAGE_COMPLETE) {
      lines.push(
        "<str>I snuck into the storeroom and got some goutweed. I gave it to</str>",
        "<str>Sanfew and he taught me the Trollheim Teleport spell.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>"
      );
      return lines;
    }
    lines.push("");
    if (stage === STAGE_STARTED) {
      lines.push("I need to find out where to get <col=800000>Goutweed</col> - <col=800000>Mad Eadgar</col> may be able to help.");
    } else if (stage === STAGE_TOLD_ABOUT_COOK) {
      lines.push("I should ask the <col=800000>Troll Cook</col>.");
    } else if (stage === STAGE_COOK_FIRST || stage === STAGE_COOK_SECOND) {
      lines.push("I need to get <col=800000>a tasty human</col> for the <col=800000>Troll Cook</col>. Mad Eadgar may be able to help.");
    } else if (stage === STAGE_NEEDS_PARROT) {
      lines.push("I need to bring Eadgar a <col=800000>parrot</col> from the <col=800000>Zoo</col>.");
    } else if (stage === STAGE_PLAN_EXPLAINED) {
      lines.push("I need to <col=800000>hide the parrot</col> somewhere it can hear what Trolls expect humans to sound like.");
    } else if (stage === STAGE_PARROT_HIDDEN) {
      lines.push("I should go and find out the rest of <col=800000>Mad Eadgar's</col> plan.");
    } else if (stage === STAGE_NEEDS_ITEMS) {
      const s = supplies(player);
      lines.push("Eadgar wants to make a <col=800000>fake human</col> to give the <col=800000>Troll Cook</col>.");
      lines.push("I still need to bring him:");
      if (!s.logs) lines.push("<col=800000>Logs</col>");
      if (s.chickens < MAX_CHICKENS) {
        lines.push(`<col=800000>${MAX_CHICKENS - s.chickens} raw chicken${MAX_CHICKENS - s.chickens === 1 ? "" : "s"}</col>`);
      }
      if (s.grain < MAX_GRAIN) {
        lines.push(`<col=800000>${MAX_GRAIN - s.grain} sheaf${MAX_GRAIN - s.grain === 1 ? "" : "ves"} of grain</col>`);
      }
      if (!s.clothes) lines.push("<col=800000>Some dirty clothes</col>");
    } else if (stage === STAGE_NEEDS_POTION) {
      lines.push(
        held(player, TROLL_POTION)
          ? "I made the Troll potion. I should go give it to <col=800000>Mad Eadgar</col>"
          : "I need to make a troll truth potion by putting <col=800000>dried, ground troll thistle</col> in a <col=800000>potion of ranarr weed</col>."
      );
    } else if (stage === STAGE_NEEDS_PARROT_BACK) {
      lines.push("I need to fetch the parrot back from the <col=800000>prison rack</col>.");
    } else if (stage === STAGE_GOT_PARROT_BACK) {
      lines.push("I should go tell Eadgar.");
    } else if (stage === STAGE_GOT_FAKE_MAN) {
      lines.push("I should give the fake man to the <col=800000>Troll Cook</col>.");
    } else if (stage === STAGE_GOT_BURNT_MEAT) {
      lines.push("I should get the <col=800000>key to the storeroom</col> from the kitchen drawers and unlock it.");
    } else if (stage >= STAGE_STOREROOM_OPEN) {
      lines.push(
        held(player, GOUTWEED)
          ? "I snuck into the storeroom and got some goutweed. I should bring this to <col=800000>Sanfew</col> and collect my reward."
          : "I should sneak in and get some <col=800000>goutweed</col>."
      );
    }
    return lines;
  }

  function grantReward(player, _quest, options = {}) {
    if (options.experience === false) return;
    player.getSkillManager().addExperiences(Skill.HERBLORE, REWARD_XP);
  }

  // ---------------------------------------------------------------------------
  // Dialogue selection and conditions
  // ---------------------------------------------------------------------------

  function selectEadgarVariant(player, stage) {
    if (stage < STAGE_STARTED) return null; // Troll Stronghold's Eadgar branch owns this
    if (stage >= STAGE_COMPLETE) return AFTER_QUEST_VARIANT;
    if (stage >= STAGE_GOT_BURNT_MEAT) {
      return "getting-the-goutweed-talking-to-eadgar-after-getting-access-to-the-storeroom";
    }
    if (stage >= STAGE_GOT_FAKE_MAN) {
      return "returning-to-eadgar-with-supplies-talking-to-eadgar-after-getting-the-fake-man";
    }
    if (stage >= STAGE_GOT_PARROT_BACK) {
      // One in the bank or on the ground isn't lost: he asks for it as he does at stage 85 (ours, no public recording).
      if (!held(player, DRUNK_PARROT) && ownsAnywhere(api, player, DRUNK_PARROT)) return WAITING_VARIANT;
      return "returning-to-eadgar-with-supplies-talking-to-eadgar-after-taking-the-parrot-out-from-the-rack";
    }
    if (stage >= STAGE_NEEDS_PARROT_BACK) return WAITING_VARIANT;
    if (stage >= STAGE_NEEDS_POTION) {
      return held(player, TROLL_POTION)
        ? "returning-to-eadgar-with-supplies-talking-to-eadgar-with-the-troll-potion"
        : "returning-to-eadgar-with-supplies-talking-to-eadgar-after-learning-to-make-troll-potion";
    }
    if (stage >= STAGE_NEEDS_ITEMS) {
      return SUPPLIES_VARIANT;
    }
    if (stage >= STAGE_PARROT_HIDDEN) {
      return "preparing-the-fake-man-talking-to-eadgar-after-putting-the-parrot-under-the-rack";
    }
    if (stage >= STAGE_PLAN_EXPLAINED) {
      // Lost once he has been shown it, it can be had from nobody else (Wiki: Drunk parrot).
      return ownsAnywhere(api, player, DRUNK_PARROT) ? SCARECROW_VARIANT : WAITING_VARIANT;
    }
    if (stage >= STAGE_NEEDS_PARROT) {
      return held(player, DRUNK_PARROT)
        ? "preparing-the-fake-man-talking-to-eadgar-while-holding-the-parrot"
        : "finding-eadgar-taking-to-eadgar-again-before-getting-a-parrot";
    }
    if (stage >= STAGE_COOK_FIRST) return "finding-eadgar-taking-to-eadgar-after-talking-to-burntmeat";
    if (stage >= STAGE_TOLD_ABOUT_COOK) return WAITING_VARIANT;
    return "finding-eadgar-taking-to-eadgar-before-talking-to-burntmeat";
  }

  function selectBurntmeatVariant(player, stage) {
    if (stage < STAGE_STARTED) return null;
    // Troll Stronghold's freed-Eadgar state and the later Burntmeat quests own
    // him outside this quest's progress.
    if (stage >= STAGE_COMPLETE) return null;
    if (stage >= STAGE_GOT_BURNT_MEAT) {
      return "returning-to-eadgar-with-supplies-talking-to-burntmeat-after-giving-him-the-fake-man";
    }
    if (stage >= STAGE_GOT_FAKE_MAN && held(player, FAKE_MAN)) {
      return "returning-to-eadgar-with-supplies-talking-to-burntmeat-while-holding-the-fake-man";
    }
    if (stage > STAGE_TOLD_ABOUT_COOK) return "finding-eadgar-talking-to-burntmeat-again";
    return "finding-eadgar-talking-to-burntmeat";
  }

  /** One Small Favour owns Sanfew from its ask (75) to the report back (200), varp 416. */
  function oneSmallFavourNeedsSanfew(player) {
    const osf = getRegisteredQuests().find((entry) => entry.key === "one_small_favour");
    if (!osf || !osf.isStarted(player) || osf.isComplete(player)) return false;
    const stage = osf.getStage(player);
    return stage >= 75 && stage <= 200;
  }

  function selectSanfewVariant(player, stage) {
    if (oneSmallFavourNeedsSanfew(player) && (stage < STAGE_STARTED || stage >= STAGE_COMPLETE)) return null;
    // Druidic Ritual is a prerequisite and owns Sanfew until it is finished.
    if (stage < STAGE_STARTED && questStage(player, "druidic_ritual") < DRUIDIC_RITUAL_COMPLETE) return null;
    if (stage >= STAGE_COMPLETE) return "post-quest-talking-to-sanfew-after-finishing-the-quest";
    // The recorded route unlocks the storeroom (stage 100) before Sanfew's hand-in.
    // Goutweed from another source must not bypass that quest milestone.
    if (stage >= STAGE_STOREROOM_OPEN && held(player, GOUTWEED)) {
      return "getting-the-goutweed-talking-to-sanfew-after-getting-goutweed";
    }
    if (stage >= STAGE_PARROT_HIDDEN && needsRobe(player)) {
      return "obtaining-the-robes-talking-to-sanfew-about-the-robes";
    }
    if (stage >= STAGE_STARTED) return "getting-started-talking-to-sanfew-after-starting-the-quest";
    return "getting-started-talking-to-sanfew";
  }

  /** Eadgar hasn't been given the dirty clothes, and the player has none anywhere. */
  function needsRobe(player) {
    return !supplies(player).clothes && !ownsAnywhere(api, player, DIRTY_ROBE);
  }

  function selectTegidVariant(player, stage) {
    // Mourning's End Part I also talks to Tegid; claim him only while Eadgar
    // still needs the dirty robe. Both stages 60 and 70 gather the same supplies;
    // collecting clothes does not require another trip to Eadgar after hiding the parrot.
    if (stage >= STAGE_PARROT_HIDDEN && stage < STAGE_COMPLETE && needsRobe(player)) {
      return "obtaining-the-robes-talking-to-tegid-about-the-robes";
    }
    return null;
  }

  function selectVariant({ npcId, player }) {
    const stage = quest.getStage(player);
    if (npcId === EADGAR_NPC_ID) return selectEadgarVariant(player, stage);
    if (npcId === BURNTMEAT_NPC_ID) return selectBurntmeatVariant(player, stage);
    if (npcId === SANFEW_NPC_ID) return selectSanfewVariant(player, stage);
    if (npcId === TEGID_NPC_ID) return selectTegidVariant(player, stage);
    if (npcId === PARROTY_PETE_NPC_ID) return "visiting-ardougne-talking-to-parroty-pete";
    if (GUARD_NPC_IDS.has(npcId)) return "getting-the-goutweed-being-caught-by-a-goutweed-guard-troll";
    return null;
  }

  function answerCondition({ player, npcId, pages, text }) {
    // Conditions on other pages that happen to share wording are not ours.
    if (Array.isArray(pages) && !pages.some((entry) => entry && entry.page === PAGE)) return null;
    if (!DIALOGUE_NPC_IDS.has(npcId)) return null;
    const value = String(text).toLowerCase();
    const base = hasBaseRequirements(player);
    if (value.includes("requirements") && value.includes("eadgar")) {
      if (value.includes("doesn't have") || value.includes("does not have")) return !base;
      if (value.includes("except herblore")) return base && !hasHerblore(player);
      if (value.includes("has the requirements")) return base && hasHerblore(player);
    }
    if (value.includes("boosted herblore")) return hasHerblore(player) && baseHerblore(player) < HERBLORE_LEVEL;
    const stage = quest.getStage(player);
    if (value.includes("talked to eadgar before talking to burntmeat") && !value.includes("did not")) {
      return stage === STAGE_COOK_SECOND;
    }
    if (value.includes("did not talk to eadgar before talking to burntmeat")) {
      return stage === STAGE_COOK_FIRST;
    }
    if (value.includes("not spoken to eadgar with the drunk parrot")) {
      return stage < STAGE_PLAN_EXPLAINED;
    }
    if (value.includes("spoken to eadgar with the drunk parrot")) {
      return stage >= STAGE_PLAN_EXPLAINED;
    }
    if (value.includes("not yet given all the supplies")) return !suppliesGiven(player);
    if (value.includes("does not have any logs")) return stewLogs(player) === undefined;
    if (value.includes("has a set of logs")) return stewLogs(player) !== undefined;
    if (value.includes("lost the parrot")) return !ownsAnywhere(api, player, DRUNK_PARROT);
    if (value.includes("still has the parrot")) return held(player, DRUNK_PARROT);
    if (value.includes("still has the fake man")) return held(player, FAKE_MAN);
    if (value.includes("lost the fake man")) return !held(player, FAKE_MAN);
    if (value.includes("already has the key")) return held(player, STOREROOM_KEY);
    if (value.includes("no inventory space")) return freeSlots(player) <= 0;
    if (value.includes("without goutweed in your inventory")) return !held(player, GOUTWEED);
    if (value.includes("with goutweed in your inventory")) return held(player, GOUTWEED);
    return null;
  }

  /**
   * Transcript:Sanfew guards the post-quest goutweed options ("With goutweed in your inventory:" /
   * "Without goutweed in your inventory:"); the quest page's copy of that menu lists the trade with no
   * guard, so it showed without goutweed and gave nothing. Swap in Sanfew's own pair of guarded options.
   */
  function sanfewGoutweedOptions() {
    const steps = loadTranscripts(api)?.Sanfew?.variants?.[SANFEW_PAGE_VARIANT];
    const found = [];
    const walk = (list) => {
      for (const step of list ?? []) {
        for (const option of step.options ?? []) {
          if (/goutweed in your inventory/i.test(String(option.condition ?? ""))) found.push(option);
          walk(option.steps);
        }
        walk(step.steps);
      }
    };
    walk(steps);
    return found;
  }

  function guardGoutweedOption(notice) {
    if (notice.handled || notice.npcId !== SANFEW_NPC_ID || !Array.isArray(notice.options)) return;
    const at = notice.options.findIndex((option) => !option?.condition && option?.text === GOUTWEED_TRADE_OPTION);
    if (at < 0 || !quest.isComplete(notice.player)) return;
    const guarded = sanfewGoutweedOptions();
    if (guarded.length === 0) return;
    notice.options = [...notice.options.slice(0, at), ...guarded, ...notice.options.slice(at + 1)];
  }

  const variantSteps = (name) => loadTranscripts(api)?.[PAGE]?.variants?.[name] ?? [];
  const optionOf = (step, text) => step?.options?.find((entry) => entry?.text === text);

  /** Transcript:Sanfew offers his serum "If Zogre Flesh Eaters has been partially completed:". */
  function knowsOfSerum(player) {
    return getRegisteredQuests().find((entry) => entry.key === "zogre_flesh_eaters")?.isStarted(player) === true;
  }

  /**
   * Sanfew's menus. Without the serum there is nothing to choose between and he goes on at once (ecddac52 t3752-3755,
   * bf3b46f2 t10785-10789); his offer of work and "Actually, ..." are one menu (t415), where the dump has the
   * second inside the first.
   */
  function shapeSanfewMenu(notice) {
    if (notice.handled || notice.npcId !== SANFEW_NPC_ID || notice.playing?.page !== PAGE) return;
    const general = optionOf(notice, GENERAL_OPTION);
    if (general && optionOf(notice, SERUM_OPTION) && !knowsOfSerum(notice.player)) {
      notice.options = [general];
      notice.direct = true;
      return;
    }
    if (notice.options?.length !== 1) return;
    const noNeed = optionOf(optionOf(notice, WORK_OPTION)?.steps.find((step) => optionOf(step, NO_NEED_OPTION)), NO_NEED_OPTION);
    if (noNeed) notice.options = [...notice.options, { ...noNeed, steps: [...noNeed.steps, { type: "end" }] }];
  }

  /** Eadgar's usual menu: why he lives there, his stew and "No thanks, Eadgar.". The talk ends with it. */
  function usualMenu() {
    const menu = variantSteps(AFTER_QUEST_VARIANT).find((step) => step.type === "choice");
    return menu ? [menu, { type: "end" }] : [{ type: "end" }];
  }

  /** The talks the transcript lacks, by stage (https://chisel.weirdgloop.org/dialogue/npcs/Eadgar). */
  function waitingTalk(stage) {
    if (stage === STAGE_TOLD_ABOUT_COOK) {
      return [
        { npc: "Oh, it's you. Have you talked to the troll cook yet?" },
        { player: "Not yet." },
        { npc: "Well, you should do that then." },
        { npc: ANYTHING_ELSE },
      ];
    }
    if (stage === STAGE_PLAN_EXPLAINED) {
      return [
        { npc: "Oh, it's you. You didn't lose your parrot did you? One flew over here and I managed to capture it." },
        { player: "..." },
        { npc: HAVE_IT_BACK },
        ...variantSteps(SCARECROW_VARIANT),
      ];
    }
    return [
      { npc: "Did you get that parrot back?" },
      { player: "Not yet." },
      { npc: "Hurry up then." },
      { npc: ANYTHING_ELSE },
    ];
  }

  /** What Eadgar says to a hand-in: what is still missing or, once nothing is, how to make the potion. */
  function afterSupplies(player) {
    if (!suppliesGiven(player)) return [{ npc: describeNeededSupplies(player) }, { npc: ANYTHING_ELSE }];
    const steps = variantSteps(SUPPLIES_VARIANT);
    return steps.slice(steps.findIndex((step) => step.text === "That's everything!"));
  }

  /** Transcript:Eadgar's lines after "I'd like some mountain goat stew, please.": the quest's own menus lack its price. */
  function stewSteps() {
    let found = null;
    const walk = (steps) => {
      for (const step of steps ?? []) {
        for (const entry of step.options ?? []) {
          if (entry.text === STEW_OPTION) found ??= entry.steps;
          walk(entry.steps);
        }
      }
    };
    walk(loadTranscripts(api)?.[EADGAR_PAGE]?.steps);
    return found ? [...found, { type: "end" }] : undefined;
  }

  // ---------------------------------------------------------------------------
  // Dialogue events
  // ---------------------------------------------------------------------------

  /** "Yes." starts the quest; a boosted Herblore level will do (Wiki), but if it has run out by now the talk ends there. */
  function handleStartHook(event) {
    const { player, npcId, hook } = event;
    if (npcId !== SANFEW_NPC_ID || hook !== START_HOOK || Talk.endsAt(event)) return;
    if (quest.getStage(player) >= STAGE_STARTED) return;
    if (hasBaseRequirements(player) && hasHerblore(player)) quest.setStage(player, STAGE_STARTED);
    else event.end = true;
  }

  /** The talk goes no further: an item it needs has gone since it began. */
  function breakOff(event) {
    event.before = () => {
      event.player.getDialogueManager().reset();
      event.player.getPacketSender().sendInterfaceRemoval();
    };
  }

  function handleEadgarLine(event) {
    const { player } = event;
    let text = event.text;
    if (text.includes("{{")) {
      text = text.replace(/\{\{[^}]*\}\}/g, "");
      event.text = text;
    }
    if (!ours(event)) return;
    const stage = quest.getStage(player);
    if (text.startsWith(GREETING_PREFIX)) {
      event.text = `${GREETING_PREFIX} ${GREETINGS[Math.floor(Math.random() * GREETINGS.length)]}`;
      return;
    }
    if (text === ANYTHING_ELSE) {
      // Only his talk about hiding the parrot goes back to the scarecrow's questions.
      if (stage !== STAGE_PLAN_EXPLAINED) event.steps = usualMenu();
      return;
    }
    if (text.startsWith("I have [no/the] logs")) {
      event.text = describeHeldSupplies(player);
      consumeSupplies(player);
      event.steps = [...afterSupplies(player), { type: "end" }];
      return;
    }
    if (text.startsWith("Goutweed is used as an ingredient in troll cooking")) {
      if (stage === STAGE_STARTED) quest.setStage(player, STAGE_TOLD_ABOUT_COOK);
      return;
    }
    if (text.startsWith("Yes! It's bound to work.")) {
      if (stage < STAGE_NEEDS_PARROT) quest.setStage(player, STAGE_NEEDS_PARROT);
      return;
    }
    if (text.startsWith("That's the plan.")) {
      if (stage < STAGE_PLAN_EXPLAINED) quest.setStage(player, STAGE_PLAN_EXPLAINED);
      return;
    }
    if (text === HAVE_IT_BACK) {
      if (freeSlots(player) < 1) {
        event.text = NO_ROOM_FOR_PARROT;
        event.steps = [{ type: "end" }];
      } else if (!ownsAnywhere(api, player, DRUNK_PARROT)) hand(player, DRUNK_PARROT);
      return;
    }
    if (text.startsWith("Good work. How about those other items?")) {
      if (stage < STAGE_NEEDS_ITEMS) quest.setStage(player, STAGE_NEEDS_ITEMS);
      return;
    }
    if (text.startsWith("Okay, I'll be back with that soon.")) {
      if (stage === STAGE_NEEDS_ITEMS && suppliesGiven(player)) quest.setStage(player, STAGE_NEEDS_POTION);
      return;
    }
    if (text.startsWith("Excellent, thank you.")) {
      if (!held(player, TROLL_POTION)) return breakOff(event);
      player.getInventory().deleteNumber(TROLL_POTION, 1);
      if (stage < STAGE_NEEDS_PARROT_BACK) quest.setStage(player, STAGE_NEEDS_PARROT_BACK);
    }
  }

  /** The talks in which Sanfew has taken the goutweed: he completes the quest at their end. */
  const goutweedTaken = new WeakSet();

  /** He has it as the player says so (ecddac52 t3755, bf3b46f2 t10789). */
  function handleSanfewLine(event) {
    const { player, startedOn } = event;
    if (!ours(event) || event.text !== "I have some goutweed!") return;
    if (quest.getStage(player) !== STAGE_STOREROOM_OPEN || !held(player, GOUTWEED)) return breakOff(event);
    player.getInventory().deleteNumber(GOUTWEED, 1);
    goutweedTaken.add(startedOn);
  }

  function handleBurntmeatLine(event) {
    if (!event.text.startsWith("Right. I'll just...go fetch that for you then. Bye!")) return;
    const stage = quest.getStage(event.player);
    if (stage >= STAGE_COOK_FIRST) return;
    quest.setStage(event.player, stage >= STAGE_TOLD_ABOUT_COOK ? STAGE_COOK_SECOND : STAGE_COOK_FIRST);
  }

  /** The recorded chat heads, by speaker and transcript text; a line no public recording shows keeps the default. */
  function animateHead(event) {
    if (typeof event.text !== "string" || !HEAD_PAGES.has(event.playing?.page)) return;
    // The greeting he picks takes the place of the transcript's own words.
    const words = event.text.startsWith(GREETING_PREFIX) ? event.text : event.step?.player ?? event.step?.npc ?? event.step?.text;
    const speaker = event.step?.player === undefined ? event.step?.speaker ?? event.definition?.getName?.() : "player";
    const head = CHATHEADS[speaker]?.[words];
    if (head !== undefined) event.expression = head;
  }

  function handleDialogueLine(event) {
    if (typeof event.text !== "string") return;
    const speaker = event.step?.speaker;
    if (speaker === "Parrot" && PARROT_SPEAKER_NPC_IDS.has(event.npcId)) event.speakerId = PARROT_CHATHEAD_NPC_ID;
    else if (speaker === "Fake man" && FAKE_MAN_SPEAKER_NPC_IDS.has(event.npcId)) event.speakerId = FAKE_MAN_CHATHEAD_NPC_ID;
    if (event.npcId === EADGAR_NPC_ID) return handleEadgarLine(event);
    if (event.npcId === BURNTMEAT_NPC_ID) return handleBurntmeatLine(event);
    if (event.npcId === SANFEW_NPC_ID) return handleSanfewLine(event);
  }

  /** Last of the line handlers. A box goes on to its next line without asking, so a line asks before it shows as well. */
  function holdLine(event) {
    if (!ours(event)) return;
    Talk.holdLine(event);
    const { before } = event;
    event.before = () => Talk.goOn(event, before);
  }

  /** One for whoever carries none: a dropped or banked one doesn't count (Wiki: Fake man, "drop tricking"). */
  function giveFakeMan(player) {
    if (!held(player, FAKE_MAN)) hand(player, FAKE_MAN);
  }

  function giveRobe(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_PARROT_HIDDEN && stage < STAGE_COMPLETE && needsRobe(player)) hand(player, DIRTY_ROBE);
  }

  /** What the transcripts' action and message steps do; true ends the talk there. */
  const ACTIONS = {
    [MISSING_TALK_ACTION_ID]: (player, event) => {
      event.steps = waitingTalk(quest.getStage(player));
    },
    [CAUGHT_PARROT_ACTION_ID]: (player) => {
      if (!held(player, ALCO_CHUNKS)) return true;
      player.getInventory().deleteNumber(ALCO_CHUNKS, 1);
      player.getPacketSender().sendSound(CATCH_PARROT_SOUND, 1, 0);
    },
    [RECEIVE_PARROT_ACTION_ID]: (player) => {
      if (!ownsAnywhere(api, player, DRUNK_PARROT)) hand(player, DRUNK_PARROT);
    },
    [GIVE_PINEAPPLE_ACTION_ID]: (player) => {
      player.getInventory().deleteNumber(PINEAPPLE_CHUNKS, 1);
    },
    [TAKE_PARROT_ACTION_ID]: (player) => {
      if (quest.getStage(player) !== STAGE_NEEDS_PARROT_BACK) return;
      hand(player, DRUNK_PARROT);
      quest.setStage(player, STAGE_GOT_PARROT_BACK);
    },
    [GIVE_PARROT_ACTION_ID]: (player) => {
      if (!held(player, DRUNK_PARROT)) return true;
      player.getInventory().deleteNumber(DRUNK_PARROT, 1);
    },
    [RECEIVE_FAKE_MAN_ACTION_ID]: (player) => {
      if (quest.getStage(player) !== STAGE_GOT_PARROT_BACK) return true;
      giveFakeMan(player);
      quest.setStage(player, STAGE_GOT_FAKE_MAN);
    },
    [REPLACE_FAKE_MAN_ACTION_ID]: giveFakeMan,
    [GIVE_FAKE_MAN_ACTION_ID]: (player) => {
      if (quest.getStage(player) !== STAGE_GOT_FAKE_MAN || !held(player, FAKE_MAN)) return true;
      player.getInventory().deleteNumber(FAKE_MAN, 1);
    },
    [RECEIVE_BURNT_MEAT_ACTION_ID]: (player) => {
      if (quest.getStage(player) !== STAGE_GOT_FAKE_MAN) return;
      hand(player, BURNT_MEAT);
      quest.setStage(player, STAGE_GOT_BURNT_MEAT);
    },
    [STEW_LOGS_ACTION_ID]: (player) => {
      const logs = stewLogs(player);
      if (logs === undefined) return true;
      player.getInventory().deleteNumber(logs, 1);
    },
    [STEW_BOWL_ACTION_ID]: (player) => {
      eatStew(player);
      return true;
    },
  };
  for (const id of RECEIVE_ROBE_ACTION_IDS) ACTIONS[id] = giveRobe;

  function handleAction(event) {
    const { player, npcId, stepId } = event;
    if (!ours(event) || Talk.endsAt(event)) return;
    if (stepId === COMPLETE_ACTION_ID && npcId === SANFEW_NPC_ID) {
      event.handled = true;
      event.end = true;
      if (goutweedTaken.delete(event.startedOn)) quest.complete(player);
      return;
    }
    if (BOX_ACTION_IDS.has(stepId)) event.box = { statement: true };
    const act = ACTIONS[stepId];
    if (!act) return;
    if (act(player, event) === true) event.end = true;
    // A message step's own words are still said, unless the talk ends there.
    if (event.kind !== "message" || event.end) event.handled = true;
  }

  function handleChoice(event) {
    if (!ours(event) || Talk.endsAt(event)) return;
    const { player, npcId, option } = event;
    const value = String(option ?? "").toLowerCase();
    if (npcId === EADGAR_NPC_ID) {
      if (option === STEW_OPTION) event.steps = stewSteps();
      return;
    }
    if (npcId === PARROTY_PETE_NPC_ID) {
      if (value.includes("when did you add it")) setPeteBit(player, PETE_WHEN_BIT);
      if (value.includes("what do you feed them")) setPeteBit(player, PETE_FEED_BIT);
      return;
    }
    if (npcId === SANFEW_NPC_ID && value.includes("more goutweed") && held(player, GOUTWEED)) {
      // Roll first so a missing herb never costs the goutweed; the goutweed's slot then takes
      // the herb, so a full inventory still has room.
      const herb = goutweedHerb(player);
      if (!herb) return;
      player.getInventory().deleteNumber(GOUTWEED, 1);
      player.getInventory().adds(herb.itemId, herb.amount);
    }
  }

  // ---------------------------------------------------------------------------
  // Gameplay interactions
  // ---------------------------------------------------------------------------

  function playVariant(player, npcId, variant) {
    return startTranscript(api, player, npcId, PAGE, variant);
  }

  function isFireObject(object) {
    return object?.getDefinition?.()?.getName?.() === "Fire";
  }

  function makeAlcoChunks(event) {
    const { player } = event;
    if (quest.isComplete(player)) {
      player.sendMessage("You don't need to make any more.");
      return;
    }
    const bits = peteBits(player);
    if ((bits & PETE_WHEN_BIT) === 0 || (bits & PETE_FEED_BIT) === 0) {
      player.sendMessage("Why would you want to do that?");
      return;
    }
    if (ownsAnywhere(api, player, DRUNK_PARROT)) {
      player.sendMessage("You don't need to make any more.");
      return;
    }
    player.getInventory().deleteAtSlot(event.usedItemSlot, 1);
    player.getInventory().deleteAtSlot(event.usedWithItemSlot, 1);
    player.getInventory().adds(ALCO_CHUNKS, 1);
  }

  function useOnAviaryHatch(player, itemId) {
    if (itemId === ALCO_CHUNKS) {
      if (ownsAnywhere(api, player, DRUNK_PARROT)) {
        player.sendMessage("You've already caught one.");
        return;
      }
      // The chunks go as the parrot is caught. Once Eadgar has seen the parrot the hatch only says it flew off, and
      // they are kept (LostCity eadgar_catch_parrot).
      playVariant(player, PARROTY_PETE_NPC_ID, "visiting-ardougne-using-alco-chunks-on-the-hatch");
      return;
    }
    if (itemId === PINEAPPLE_CHUNKS) {
      // The transcript's own "give pineapple chunks" action consumes it.
      playVariant(player, PARROTY_PETE_NPC_ID, "visiting-ardougne-using-pineapple-chunks-on-the-aviary-hatch");
      return;
    }
    if (LIQUOR_ITEM_IDS.has(itemId)) {
      playVariant(player, PARROTY_PETE_NPC_ID, "visiting-ardougne-using-vodka-on-the-aviary-hatch");
    }
  }

  function handleItemOnObject(event) {
    const { player, itemId, objectId } = event;
    if (objectId === EADGARS_FIRE_LOC_ID) {
      event.handled = true;
      playVariant(player, EADGAR_NPC_ID, "returning-to-eadgar-with-supplies-using-any-item-on-eadgar-s-fire");
      return;
    }
    if (objectId === AVIARY_HATCH_LOC_ID) {
      event.handled = true;
      useOnAviaryHatch(player, itemId);
      return;
    }
    if (objectId === RACK_LOC_ID) {
      if (itemId !== DRUNK_PARROT) return;
      event.handled = true;
      if (quest.getStage(player) === STAGE_PLAN_EXPLAINED) {
        player.getInventory().deleteNumber(DRUNK_PARROT, 1);
        quest.setStage(player, STAGE_PARROT_HIDDEN);
        player.sendMessage("You hide the parrot under the torture rack.");
      } else {
        player.sendMessage("Why would you want to do that?");
      }
      return;
    }
    if (itemId === TROLL_THISTLE && isFireObject(event.object)) {
      event.handled = true;
      player.getInventory().deleteAtSlot(event.itemSlot, 1);
      player.getInventory().adds(DRIED_THISTLE, 1);
      player.performAnimation(new api.core.Animation(DRY_ANIMATION));
      player.getPacketSender().sendSound(DRY_SOUND, 1, 0);
      spam(player, "You dry the troll thistle over the fire.");
    }
  }

  function handleItemOnItem(event) {
    const { player, usedItemId, usedWithItemId } = event;
    const pair = (x, y) =>
      (usedItemId === x && usedWithItemId === y) || (usedItemId === y && usedWithItemId === x);
    const pineOnLiquor =
      (usedItemId === PINEAPPLE_CHUNKS && LIQUOR_ITEM_IDS.has(usedWithItemId)) ||
      (usedWithItemId === PINEAPPLE_CHUNKS && LIQUOR_ITEM_IDS.has(usedItemId));
    if (pineOnLiquor) {
      event.handled = true;
      makeAlcoChunks(event);
      return;
    }
    if (pair(TROLL_THISTLE, RANARR_POTION_UNF)) {
      event.handled = true;
      player.sendMessage("I need to dry it over a fire first.");
      return;
    }
    if (pair(DRIED_THISTLE, RANARR_POTION_UNF)) {
      event.handled = true;
      player.sendMessage("It's too big to fit in the vial.");
      return;
    }
    if (pair(DRIED_THISTLE, PESTLE_AND_MORTAR)) {
      event.handled = true;
      player.getInventory().deleteAtSlot(usedItemId === DRIED_THISTLE ? event.usedItemSlot : event.usedWithItemSlot, 1);
      player.getInventory().adds(GROUND_THISTLE, 1);
      player.performAnimation(new api.core.Animation(GRIND_ANIMATION));
      player.getPacketSender().sendSound(HERB_SOUND, 1, 0);
      spam(player, "You grind the Troll Thistle.");
      return;
    }
    if (pair(GROUND_THISTLE, RANARR_POTION_UNF)) {
      event.handled = true;
      mixTruthPotion(event);
    }
  }

  function mixTruthPotion(event) {
    const { player } = event;
    const stage = quest.getStage(player);
    if (stage < STAGE_NEEDS_POTION) {
      // The player's own thought, not a message (Wiki dialogue data).
      const { DialogueChainBuilder, PlayerDialogue } = api.core;
      player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new PlayerDialogue(0,
        "Hmmm...perhaps I shouldn't try and mix these together. It might have unpredictable results...")));
      return;
    }
    if (stage > STAGE_NEEDS_POTION) {
      player.sendMessage("You don't need to make any more.");
      return;
    }
    if (!hasHerblore(player)) {
      player.sendMessage(`You need a Herblore level of ${HERBLORE_LEVEL} to mix this potion.`); // our words
      return;
    }
    player.getInventory().deleteAtSlot(event.usedItemSlot, 1);
    player.getInventory().deleteAtSlot(event.usedWithItemSlot, 1);
    player.getInventory().adds(TROLL_POTION, 1);
    player.getSkillManager().addExperiences(Skill.HERBLORE, TRUTH_POTION_XP);
    player.performAnimation(new api.core.Animation(MIX_ANIMATION));
    player.getPacketSender().sendSound(HERB_SOUND, 1, 0);
    player.sendMessage("You add the ground Troll Thistle to the potion.");
  }

  function handleItemOnNpc(event) {
    if (event.itemId !== FAKE_MAN || (event.npcId ?? event.target?.getId?.()) !== BURNTMEAT_NPC_ID) return;
    if (quest.getStage(event.player) !== STAGE_GOT_FAKE_MAN) return;
    event.handled = true;
    playVariant(
      event.player,
      BURNTMEAT_NPC_ID,
      "returning-to-eadgar-with-supplies-talking-to-burntmeat-while-holding-the-fake-man"
    );
  }

  function moveThistle(npc) {
    const at = npc?.getLocation?.();
    if (!at) return;
    const others = THISTLE_TILES.filter(([x, y]) => x !== at.getX() || y !== at.getY());
    const [x, y] = others[Math.floor(Math.random() * others.length)];
    npc.getMovementQueue?.().reset?.();
    npc.moveTo(new api.core.Location(x, y, at.getZ()));
  }

  function handleNpcInteraction(event) {
    if (event.npcId !== THISTLE_NPC_ID) return;
    event.handled = true;
    if (freeSlots(event.player) < 1) {
      event.player.getInventory().full(); // ours: with no room for it, it stays where it grows
      return;
    }
    event.player.sendMessage("You pick the Troll Thistle.");
    event.player.getPacketSender().sendSound(PICK_SOUND, 1, 0);
    event.player.getInventory().adds(TROLL_THISTLE, 1);
    moveThistle(event.npc ?? event.target);
  }

  function searchRack(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_PARROT_HIDDEN && stage <= STAGE_NEEDS_POTION) {
      playVariant(player, PARROT_NPC_ID, "preparing-the-fake-man-search-rack-after-putting-parrot-under-it");
      return;
    }
    if (stage === STAGE_NEEDS_PARROT_BACK) {
      // The parrot comes at the end of it (TAKE_PARROT_ACTION_ID).
      playVariant(player, PARROT_NPC_ID, "returning-to-eadgar-with-supplies-taking-the-parrot-from-under-the-rack");
      return;
    }
    playVariant(player, PARROT_NPC_ID, "getting-started-searching-the-rack");
  }

  /** The key only at stage 90, and only one, the tick after the search (ecddac52 t3350-3351, bf3b46f2 t10500-10501). */
  function searchDrawers(player) {
    player.sendMessage("You search the drawers...");
    later(player, 1, () => {
      if (quest.getStage(player) !== STAGE_GOT_BURNT_MEAT || ownsAnywhere(api, player, STOREROOM_KEY)) {
        player.sendMessage("You don't find anything.");
        return;
      }
      if (freeSlots(player) < 1) {
        player.sendMessage("You open the fake bottom of the drawer and see a key, but don't have space to take it.");
        return;
      }
      player.getInventory().adds(STOREROOM_KEY, 1);
      player.sendMessage("You open the fake bottom of the drawer and find the storeroom key.");
    });
  }

  /** LostCity [oploc1,eadgar_storeroomdoor]: true when the door was unlocked (and should open). */
  function useStoreroomDoor(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_STOREROOM_OPEN) return true;
    if (stage === STAGE_GOT_BURNT_MEAT && held(player, STOREROOM_KEY)) {
      player.getInventory().deleteNumber(STOREROOM_KEY, 1);
      quest.setStage(player, STAGE_STOREROOM_OPEN);
      player.sendMessage("You unlock the door.");
      player.getPacketSender().sendSound(UNLOCK_SOUND, 1, 0);
      return true;
    }
    player.sendMessage("You need to find the right key to open this door.");
    return false;
  }

  /**
   * Doors.plugin answers the storeroom door's Open before any quest hook, so the lock lives in its
   * door:toggle request: locked until the key is used at stage 90, then Doors swings it as usual.
   */
  function guardStoreroomDoor(request) {
    if (request.handled || !request.player) return;
    const objectId = request.objectId ?? request.object?.getId?.();
    if (objectId !== STOREROOM_DOOR_LOC_ID) return;
    if (quest.getStage(request.player) >= STAGE_STOREROOM_OPEN) return;
    // The lock only faces the corridor: from inside (y >= 10085) the door always lets the player out.
    if (request.player.getLocation().getY() >= 10085) return;
    request.handled = true;
    if (useStoreroomDoor(request.player) && request.object) {
      api.emitCustomEvent("door:open", { player: request.player, object: request.object, handled: false });
    }
  }

  /**
   * One, with the item box (193); on the floor when the pack is full (Wiki). Nothing while a guard's rock is on its
   * way (ecddac52 t3449, t3502).
   */
  function takeGoutweed(player) {
    if (storeroom.isBeingCaught(player)) return;
    hand(player, GOUTWEED);
    const { DialogueChainBuilder, ItemStatementDialogue } = api.core;
    const owner = Object.freeze({});
    player.getDialogueManager().startDialogues(
      new DialogueChainBuilder().add(new ItemStatementDialogue(0, GOUTWEED, "You've found some goutweed!")), owner
    );
    storeroom.afterGoutweed(player, owner);
  }

  function handleObjectInteraction(event) {
    const { player, objectId } = event;
    if (objectId === RACK_LOC_ID) {
      event.handled = true;
      searchRack(player);
      return;
    }
    if (KITCHEN_DRAWERS_LOC_IDS.has(objectId)) {
      // Open and Shut swap the loc (world/data/loc-swaps.json); only the open drawers' Search is ours.
      if (objectId !== KITCHEN_DRAWERS_OPEN_LOC_ID || Number(event.clickType) !== DRAWERS_SEARCH_OP) return;
      event.handled = true;
      searchDrawers(player);
      return;
    }
    if (objectId === STOREROOM_DOOR_LOC_ID) {
      // Once unlocked, let the shared Doors plugin toggle the actual cache loc
      // into its open variant; the quest handler only owns the lock check.
      if (quest.getStage(player) >= STAGE_STOREROOM_OPEN) return;
      event.handled = true;
      useStoreroomDoor(player);
      return;
    }
    if (objectId === GOUTWEED_CRATE_LOC_ID) {
      event.handled = true;
      takeGoutweed(player);
      return;
    }
    if (objectId === LAUNDRY_BASKET_LOC_ID) {
      // Shared with Mourning's End Part I (the soap in the same basket); only
      // claim it while this quest still needs the dirty robes.
      const stage = quest.getStage(player);
      if (stage < STAGE_NEEDS_ITEMS || stage >= STAGE_COMPLETE || !needsRobe(player)) return;
      event.handled = true;
      playVariant(player, TEGID_NPC_ID, "getting-started-searching-the-laundry-basket");
    }
  }

  const WITHERS = "The Troll Thistle withers away as soon as it hits the ground.";
  /** What these say as they are dropped, in place of lying on the ground (Wiki: Drunk parrot, Troll and Dried thistle). */
  const GONE_WHEN_DROPPED = new Map([
    [DRUNK_PARROT, "You release the parrot, and it flies away."],
    [TROLL_THISTLE, WITHERS],
    [DRIED_THISTLE, WITHERS],
  ]);

  function dropQuestItem(event) {
    const { player, itemId, slot } = event;
    const message = GONE_WHEN_DROPPED.get(itemId);
    if (!message || event.handled || event.dropToGround === false) return;
    event.handled = true;
    event.dropToGround = false;
    player.getInventory().setItem(slot, new Item(-1, 0)).refreshItems();
    player.sendMessage(message);
  }

  function handleLogin({ player }) {
    refreshQuestList(player);
  }

  api.persistAttribute(SUPPLIES_ATTRIBUTE);
  api.persistAttribute(PETE_ATTRIBUTE);

  quest = registerQuest(api, {
    key: "eadgars_ruse",
    name: "Eadgar's Ruse",
    varpId: VARP_EADGARS_RUSE,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    xpRewards: [{ skillId: Skill.HERBLORE.getIndex(), amount: REWARD_XP, label: "Herblore" }],
    scrollItemId: GOUTWEED,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    completionJingleId: COMPLETION_JINGLE,
    completionJingleLengthMs: 6325,
    rewardItemLabel: "The Trollheim Teleport Spell",
    buildJournal,
    onReward: grantReward,
  });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onCustomEvent("npc-dialogue:line", animateHead);
  api.onCustomEvent("npc-dialogue:line", holdLine);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:menu", Talk.holdMenu);
  api.onCustomEvent("npc-dialogue:menu", shapeSanfewMenu);
  api.onCustomEvent("npc-dialogue:menu", guardGoutweedOption);
  api.onCustomEvent("door:toggle", guardStoreroomDoor);
  api.onNpcInteraction(handleNpcInteraction);
  api.onItemOnNpc(handleItemOnNpc);
  api.onItemOnItem(handleItemOnItem);
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onObjectInteraction(handleObjectInteraction);
  api.onItemDropPolicy(dropQuestItem);
  api.onPlayerLogin(handleLogin);
};
