/**
 * Waterfall Quest (members).
 *
 * The words come from the Wiki's "Waterfall Quest" transcript, the ids from the
 * cache, and the timings from local RSProx captures: 105429
 * (a whole playthrough, rev 241, 18 October 2026), with 105438, 105439 and 105906
 * for the start, Golrie, the tomb and the dungeon exit, and 105026/105430 for the
 * dungeon after the quest. The varp is 65 "waterfall_quest".
 *
 * Stages (varp 65):
 *   0 not started, 1 started (Almera), 2 finished talking to Hudon, 3 read the
 *   Book on Baxtorian, 4 entered Glarial's tomb, 5 entered the waterfall dungeon,
 *   6 went through the second dungeon door, 8 placed Glarial's amulet on the
 *   statue (floor raised), 10 complete.
 *
 * Not in any capture, so inferred: the northward rope crossing, the statue before
 * the runes are placed (the chalice's captured flood is reused) and how long the
 * tomb chest stays open. The full-bag words for the
 * bookcase and Golrie's crate are not captured either.
 *
 * The ropes the medium Kandarin Diary leaves here (Wiki, Rope (Baxtorian Falls), revision 15333276): the first goes to
 * the island and no further, so the medium clue there can be done, and the second down to the ledge by the entrance.
 * Neither gives a rope. No recording has them, so each is taken as a carried rope is used; that is ours.
 */
const CameraShake = require("../../interface/CameraShake.plugin");
const { shutRemoteSupplies } = require("../../interface/RemoteSupplies");
const { onTheWay } = require("../../world/Landing");
module.exports = function registerWaterfallQuest(api) {
  const {
    ActionDialogue, Animation, DialogueChainBuilder, Equipment, Flag, GameObject, Graphic, HitDamage, HitMask, Item,
    ItemDefinition, ItemIdentifiers, ItemStatementDialogue, Location, NpcIdentifiers, ObjectManager, Skill,
    StatementDialogue, TaskManager, TimedObjectReplacementTask,
  } = api.core;
  const {
    bookPagesFromSpreads, getRegisteredQuests, openBook, registerQuest, questStartMessage,
  } = require("../QuestRuntime");
  const { createQuestScenes } = require("../QuestScenes");
  const Scenes = createQuestScenes(api);

  const ALMERA_NPC_ID = NpcIdentifiers.ALMERA;
  const HUDON_NPC_ID = NpcIdentifiers.HUDON;
  const HADLEY_NPC_ID = NpcIdentifiers.HADLEY;
  const GERALD_NPC_ID = NpcIdentifiers.GERALD;
  const GOLRIE_NPC_ID = NpcIdentifiers.GOLRIE_2;
  const GOLRIE_IDS = new Set([NpcIdentifiers.GOLRIE, GOLRIE_NPC_ID]);

  const VARP_WATERFALL_QUEST = 65;
  const STAGE_STARTED = 1;
  const STAGE_SPOKEN_HUDON = 2;
  const STAGE_READ_BOOK = 3;
  const STAGE_ENTERED_TOMB = 4;
  const STAGE_ENTERED_DUNGEON = 5;
  const STAGE_OPENED_BAXTORIAN_DOOR = 6;
  const STAGE_PLACED_AMULET = 8;
  const STAGE_COMPLETE = 10;

  const BOOK_ON_BAXTORIAN_ITEM_ID = ItemIdentifiers.BOOK_ON_BAXTORIAN;
  const GOLRIE_KEY_ITEM_ID = ItemIdentifiers.KEY_17;
  const BAXTORIAN_KEY_ITEM_ID = ItemIdentifiers.KEY_18;
  const GLARIALS_PEBBLE_ITEM_ID = ItemIdentifiers.GLARIALS_PEBBLE;
  const GLARIALS_AMULET_ITEM_ID = ItemIdentifiers.GLARIALS_AMULET;
  const GLARIALS_URN_ITEM_ID = ItemIdentifiers.GLARIALS_URN;
  const GLARIALS_URN_EMPTY_ITEM_ID = ItemIdentifiers.GLARIALS_URN_EMPTY_;
  const AIR_RUNE_ITEM_ID = ItemIdentifiers.AIR_RUNE;
  const WATER_RUNE_ITEM_ID = ItemIdentifiers.WATER_RUNE;
  const EARTH_RUNE_ITEM_ID = ItemIdentifiers.EARTH_RUNE;
  const ROPE_ITEM_ID = ItemIdentifiers.ROPE;
  const DIAMOND_ITEM_ID = ItemIdentifiers.DIAMOND;
  const GOLD_BAR_ITEM_ID = ItemIdentifiers.GOLD_BAR;
  const MITHRIL_SEEDS_ITEM_ID = ItemIdentifiers.MITHRIL_SEEDS;

  // Cache gamevals (lodestone names in parentheses).
  const LOG_RAFT_ID = 1987; // lograft_waterfall_quest
  const BOOKCASE_ID = 1989; // bookcase_waterfall_quest
  const GOLRIE_CRATE_ID = 1990; // golrie_crate_waterfall_quest
  const GOLRIE_GATE_ID = 1991; // golrie_gate_waterfall_quest
  const GLARIALS_TOMBSTONE_ID = 1992; // glarials_tombstone_waterfall_quest
  const GLARIALS_TOMB_ID = 1993; // glarials_tomb_waterfall_quest
  const GLARIALS_CHEST_ID = 1994; // glarials_chest_closed_waterfall_quest
  const GLARIALS_CHEST_OPEN_ID = 1995; // glarials_chest_open_waterfall_quest
  const GLARIALS_GRAVE_INTERFACE = 221;
  const CROSSING_ROCK_ID = 1996; // crossing_rock_waterfall_quest
  const CROSSING_ROCK_ROPED_ID = 1997; // crossing_rock_roped_waterfall_quest
  const CROSSING_ROCK_IDS = new Set([CROSSING_ROCK_ID, CROSSING_ROCK_ROPED_ID]);
  const CROSSING_ROPE_ID = 1998; // crossing_rope_waterfall_quest
  const DIARY_ROCK_ROPE_ID = 57703; // diary_waterfall_rope_rock, on the north bank
  const DIARY_TREE_ROPE_ID = 57706; // diary_waterfall_rope_tree, on the tree island
  const WATERFALL_SWIM_POINT_ID = 10283; // waterfall_swim_point (River "Swim")
  const BAXTORIAN_CRATE_ID = 1999; // baxtorian_crate_waterfall_quest
  const BAXTORIAN_DOOR_ID = 2002; // baxtorian_door_2_waterfall_quest
  const PILLAR_ID = 2005; // stonepillar_small_waterfall_quest
  const STATUE_ID = 2006; // statue_queen_waterfall_quest
  const WATERFALL_DOOR_ID = 2010; // waterfall_ledge_door
  const DUNGEON_EXIT_DOOR_ID = 2000; // inside of the ledge door; Open returns to the ledge
  const CHALICE_ID = 2014; // baxtorian_chalice_waterfall_quest
  const DEAD_TREE_ID = 2020; // overhanging_tree1_waterfall_quest
  const BARREL_ID = 2022; // barrel_waterfall_quest

  // Quest Helper's live conversation flags.
  const GERALD_CHAT_VARBIT = 9108; // waterfall_gerald_chat
  const HADLEY_CHAT_VARBIT = 9109; // waterfall_hadley_chat
  const GOLRIE_CHAT_VARBIT = 9110; // waterfall_golrie_chat

  // Arrival points and routes, as captured.
  const HUDON_ISLAND = new Location(2512, 3481, 0);
  const HOUSE_BANK = { minX: 2495, maxX: 2530, minY: 3488, maxY: 3510 };
  /** From the water's edge by the raft (2511,3492) to Hudon at 2511,3484. */
  const HUDON_SHOUT_RANGE = 8;
  const ROCK_ROUTE_TILE = new Location(2512, 3476, 0);
  const SWIM_ROUTE_TILE = new Location(2512, 3476, 0);
  const DEAD_TREE_ROUTE_TILE = new Location(2512, 3466, 0);
  // The tree-island end of the rope crossing.
  const ISLAND_LANDING = new Location(2513, 3468, 0);
  const CROSSING_ROPE_TILES = [3469, 3470, 3471, 3472, 3473, 3474, 3475];
  const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping";
  const CROSSING_PATH_SOUTH = [
    [2512, 3476], [2512, 3475], [2512, 3474], [2512, 3473], [2512, 3472],
    [2512, 3471], [2512, 3470], [2512, 3469], [2513, 3468],
  ];
  // Uncaptured: the southward crossing walked back.
  const CROSSING_PATH_NORTH = [
    [2513, 3468], [2512, 3469], [2512, 3470], [2512, 3471],
    [2512, 3472], [2512, 3473], [2512, 3474], [2512, 3475], [2512, 3476],
  ];
  const SWIM_PATH = [[2512, 3476], [2512, 3475], [2512, 3474], [2512, 3473], [2512, 3472]];
  const WATERFALL_LEDGE = new Location(2511, 3463, 0);
  const DOWNSTREAM_SHORE = new Location(2527, 3413, 0);
  const TOMB_LANDING = new Location(2555, 9844, 0);
  /** Every tile that can be walked to from the landing (the cache's collision). */
  const TOMB = { minX: 2526, maxX: 2557, minY: 9809, maxY: 9848 };
  const WATERFALL_DUNGEON_LANDING = new Location(2575, 9861, 0);
  // The chalice's flood washes through the flooded copy of the pillar room.
  const FLOODED_ROOM = new Location(2540, 9911, 2);
  const RAISED_ROOM_FROM_STATUE = new Location(2603, 9914, 0);
  // After the statue, the second dungeon door leads into the raised room instead.
  const SECOND_DOOR = { x: 2566, y: 9901 };
  const SECOND_DOOR_NORTH = new Location(2566, 9902, 0);
  const RAISED_ROOM_FROM_DOOR = new Location(2604, 9901, 0);
  // The raised chalice room is a separate copy of the pillar room. Its doors
  // do not connect to the lower passage, so Open returns to the lower second door
  // (7540d139 t28282). The inside ledge door likewise returns outside.
  const CHALICE_EXIT_DOORS = new Set(["2606,9892", "2604,9900"]);
  const CHALICE_ROOM_EXIT = new Location(2566, 9901, 0);
  const DUNGEON_EXIT_TILE = { x: 2575, y: 9861 };

  // Player stances (ready, turn, walk, back, left, right, run) while in the water.
  const CROSSING_STANCE = [777, 823, 776, 820, 821, 822, -1];
  const SWIMMING_STANCE = [773, 772, 772, 772, 772, 772, -1];
  const DROWNING_STANCE = [765, 765, 765, 765, 765, 765, -1];
  const FLOODED_STANCE = [528, 528, 528, 528, 528, 528, -1];

  const THROW_ROPE_ANIM = 774; // human_throwrope
  const CHEST_OPEN_ANIM = 536;
  const ROPE_PIECE_SPOTANIM = 67; // rope_piece
  const SWIM_SPLASH_SPOTANIM = 68;
  const PILLAR_PUFF_SPOTANIM = 86;
  const PILLAR_PUFF_HEIGHT = 160;
  const SOUND = {
    raftCrash: { id: 1384, delay: 10 }, splash: { id: 2496 }, ouch: { id: 519, delay: 20 },
    doorFlood: { id: 44 }, waterfallArrive: { id: 43 }, dungeonDoor: { id: 62 },
    statue: { id: 1678 }, runePuff: { id: 1930 }, chestOpen: { id: 52 },
  };
  const WASH_DAMAGE = 8;
  const STATUE_SHAKE_AXES = [0, 1, 2];
  const STATUE_SHAKE_AMPLITUDE = 6;
  // How long the chest stays open: open at least 110 ticks in 105429; the exact time is a guess.
  const CHEST_OPEN_TICKS = 200;

  // Six pillars, each needing one air, water and earth rune.
  const RUNE_TYPES = [AIR_RUNE_ITEM_ID, WATER_RUNE_ITEM_ID, EARTH_RUNE_ITEM_ID];
  const PILLARS = 6;
  const ALL_PILLARS_MASK = (1 << (PILLARS * RUNE_TYPES.length)) - 1;
  // Only the lower room's pillars take runes; the raised room's say "Nothing interesting happens."
  const PILLAR_ROOM = { minX: 2562, maxX: 2569, minY: 9910 };

  // Rewards (OSRS Wiki/Quest Helper).
  const ATTACK_XP = 13750;
  const STRENGTH_XP = 13750;
  const REWARD_SLOTS = 5;
  /** The urn's zoom on the completion scroll (262164b0 t17856, e5579b81 t2188). */
  const SCROLL_URN_ZOOM = 400;
  /** The player's head for "Hello, are you okay?" at Golrie's gate (e5579b81 t681); another quest has these words at 567. */
  const GATE_GREETING_HEAD = 588;

  /** The Book on Baxtorian's four spreads (105429 ticks 342-346). */
  const BOOK_PAGES = bookPagesFromSpreads([
    [
      ["<u>The Missing Relics</u>", "", "Many artefacts of elven", "history were lost after the",
        "Fourth Age, following the", "departure of the elves from", "these lands. The greatest loss",
        "to our collections of elf", "history were the hidden", "treasures of Baxtorian.", "",
        "Some believe these treasures", "are still unclaimed, but it is", "more commonly believed that",
        "dwarf miners recovered them"],
      ["early in the Fifth Age.", "", "Another great loss was", "Glarial's pebble, a key which",
        "allowed her family to visit her", "tomb. The pebble was taken", "by a gnome family over a",
        "century ago. It is hoped that", "descendants of that gnome", "may still have the pebble",
        "hidden in their cave under", "the Tree Gnome Village."],
    ],
    [
      ["<u>The Sonnet of Baxtorian</u>", "", "The love between Baxtorian", "and Glarial was said to have",
        "lasted over a century. They", "lived a peaceful life learning", "and teaching the laws of", "nature.", "",
        "When trouble hit their home", "in the west, Baxtorian left on", "a great campaign. He",
        "returned to find his people", "slaughtered and his wife", "taken by the enemy."],
      ["After years of searching for", "his love, he finally gave up", "and returned to the home he",
        "had made for Glarial under", "the Baxtorian Falls. Once he", "entered, he never returned.", "",
        "Only he and Glarial had the", "power to enter the waterfall.", "Since Baxtorian entered, no",
        "one else has been able to get", "in. It's as if the powers of", "nature still work to protect", "him."],
    ],
    [
      ["<u>The Power of Nature</u>", "", "Glarial and Baxtorian were", "masters of nature. Trees",
        "would grow, hills form and", "rivers flood on their", "command.", "", "Baxtorian in particular had",
        "perfected rune lore. It was", "said that he could use the", "stones to control water, earth", "and air."],
      ["<u>Ode to Eternity</u>", "", "A short piece written by", "Baxtorian himself.", "",
        "What care I for this mortal", "coil,", "where treasures are yet so", "frail,", "for it is you that is my life",
        "blood,", "the wine to my holy grail,", "and if I see the judgement", "day,", "when gods fill the air with"],
    ],
    [
      ["dust,", "I'll happily choke on your", "memory,", "as my kingdom turns to", "rust."],
      [],
    ],
  ]);

  const GRAVE_INSCRIPTION = [
    "Here lies Glarial, wife of Baxtorian, true",
    "friend of nature in life and death. May she",
    "now rest knowing only visitors with peaceful",
    "intent can enter.",
  ];

  const PILLARS_ATTRIBUTE = "waterfall-quest:pillars";
  const GOLRIE_GATE_ATTRIBUTE = "waterfall-quest:golrie-gate";
  const GOT_PEBBLE_ATTRIBUTE = "waterfall-quest:got-pebble";
  const GERALD_MET_ATTRIBUTE = "waterfall-quest:gerald-met";
  const HADLEY_MET_ATTRIBUTE = "waterfall-quest:hadley-met";
  const VERSION_ATTRIBUTE = "waterfall-quest:version";
  const VERSION = 1;
  const START_HOOK = "quest:waterfall-quest:start";

  const TOMB_RESTRICTED_SLOTS = new Set([0, 1, 3, 4, 5, 7, 9, 10, 13]);

  let quest;

  const hasItem = (player, itemId, amount = 1) =>
    player.getInventory().getAmount(itemId) >= amount;
  const hasBook = (player) => hasItem(player, BOOK_ON_BAXTORIAN_ITEM_ID);
  const hasPebble = (player) => hasItem(player, GLARIALS_PEBBLE_ITEM_ID);
  const hasAmulet = (player) => hasItem(player, GLARIALS_AMULET_ITEM_ID);
  const hasUrn = (player) => hasItem(player, GLARIALS_URN_ITEM_ID);
  const wearingAmulet = (player) => {
    const item = player.getEquipment?.().get?.(Equipment.AMULET_SLOT);
    return item?.getId?.() === GLARIALS_AMULET_ITEM_ID;
  };
  const stageOf = (player) => quest.getStage(player);
  const flag = (player, key) => Number(player.getAttribute(key)) || 0;
  const setFlag = (player, key, value = 1) => player.setAttribute(key, value | 0);

  function isDisallowedTombItem(item) {
    const id = item?.getId?.();
    if (!id || id <= 0) return false;
    const definition = ItemDefinition.forId(id);
    if (!definition) return false;
    const slot = definition.getEquipmentType?.().getSlot?.();
    if (TOMB_RESTRICTED_SLOTS.has(slot)) return true;
    const name = String(definition.getName?.() ?? "").toLowerCase();
    return name.endsWith(" rune") || name.endsWith(" runes") || name.endsWith("logs");
  }

  /** Inventory and worn equipment share the same cache-backed restriction. */
  function hasDisallowedTombItem(player) {
    for (const item of player.getInventory().getItems()) {
      if (isDisallowedTombItem(item)) return true;
    }
    for (const item of player.getEquipment?.().getItems?.() ?? []) {
      if (isDisallowedTombItem(item)) return true;
    }
    return false;
  }

  function inTomb(player) {
    const at = player.getLocation();
    return at.getX() >= TOMB.minX && at.getX() <= TOMB.maxX && at.getY() >= TOMB.minY && at.getY() <= TOMB.maxY;
  }

  function pillarMask(player) {
    return Number(player.getAttribute(PILLARS_ATTRIBUTE)) | 0;
  }

  function pillarIndex(location) {
    if (!location) return -1;
    const { minX, maxX, minY } = PILLAR_ROOM;
    if (location.y < minY || location.y > minY + 4) return -1;
    if (location.x !== minX && location.x !== maxX) return -1;
    return (location.x === maxX ? 3 : 0) + Math.floor((location.y - minY) / 2);
  }

  function runeBit(location, runeId) {
    const index = pillarIndex(location);
    const rune = RUNE_TYPES.indexOf(runeId);
    if (index < 0 || rune < 0) return -1;
    return 1 << (index * RUNE_TYPES.length + rune);
  }

  function allRunesPlaced(player) {
    return (pillarMask(player) & ALL_PILLARS_MASK) === ALL_PILLARS_MASK;
  }

  /**
   * Old saves used 4 for "has the pebble" and 5 for "has both relics"; the capture
   * shows 4 is tomb entry and 5 is dungeon entry. Old 8 had already consumed both
   * relics on the statue.
   */
  function migrate(player) {
    if (Number(player.getAttribute(VERSION_ATTRIBUTE)) === VERSION) return;
    player.setAttribute(VERSION_ATTRIBUTE, VERSION);
    const stage = stageOf(player);
    if (stage === STAGE_ENTERED_TOMB) {
      setFlag(player, GOT_PEBBLE_ATTRIBUTE);
      quest.setStage(player, STAGE_READ_BOOK);
    } else if (stage === STAGE_ENTERED_DUNGEON) {
      // Old stage 5 meant the player already had both relics; open the dungeon
      // route by leaving them at the book-read stage with both items held.
      quest.setStage(player, STAGE_READ_BOOK);
    } else if (stage === STAGE_PLACED_AMULET && !hasUrn(player)) {
      // The old plugin consumed the amulet and urn at the statue; go back to the
      // book stage so Golrie and the tomb can replace them.
      quest.setStage(player, STAGE_READ_BOOK);
    }
  }

  function sendWaterfallVarbits(eventOrPlayer) {
    const player = eventOrPlayer?.player ?? eventOrPlayer;
    migrate(player);
    const stage = stageOf(player);
    const sender = player.getPacketSender();
    sender.sendVarbit(GERALD_CHAT_VARBIT, flag(player, GERALD_MET_ATTRIBUTE) ? 1 : 0);
    sender.sendVarbit(HADLEY_CHAT_VARBIT, flag(player, HADLEY_MET_ATTRIBUTE) ? 1 : 0);
    sender.sendVarbit(GOLRIE_CHAT_VARBIT, flag(player, GOT_PEBBLE_ATTRIBUTE) ? 1 : 0);
  }

  // Journal text as 105429 shows it at each stage. {{x}} is the dark red the current section
  // highlights names in; struck sections drop it.
  const JOURNAL = {
    started: [
      "I spoke to {{Almera}} in her home next to {{Baxtorian Falls}}. She",
      "asked me to check on her son, {{Hudon}}, who has been searching",
      "for treasure near {{Baxtorian Falls}}. I can use the raft behind",
      "{{Almera's}} house to get down the river.",
    ],
    almeraDone: [
      "I spoke to Almera in her home next to Baxtorian Falls. She",
      "asked me to check on her son, Hudon, who has been searching",
      "for treasure near Baxtorian Falls.",
    ],
    hudon: [
      "I found {{Hudon}} down the river from {{Almera's}} house. He seems",
      "to be convinced that there's treasure nearby. Maybe there's",
      "somewhere I can learn more about this supposed treasure.",
    ],
    hudonDone: [
      "I found Hudon down the river from Almera's house. He was",
      "convinced that there was some treasure hidden nearby.",
    ],
    book: [
      "I found a book in the nearby {{Tourist Office}}. The book detailed",
      "the sad story of {{Baxtorian}} and {{Glarial}}, two elves that once",
      "ruled the area around {{Baxtorian Falls}}. According to the book,",
      "{{Baxtorian}} and {{Glarial}} were the only ones able to enter the",
      "waterfall but {{Baxtorian}} sealed himself inside after {{Glarial's}}",
      "apparent death. The book also mentioned that {{Glarial}} herself",
    ],
    bookNoPebble: [
      "is buried near the waterfall. Apparently, {{Glarial's Pebble}}, the",
      "key to her tomb, was taken by gnomes and hidden beneath",
      "{{Tree Gnome Village}}.",
    ],
    bookWithPebble: [
      "is buried near the waterfall. I recovered {{Glarial's Pebble}}, the",
      "key to her tomb, from beneath {{Tree Gnome Village}}. I should be",
      "able to use it to enter her tomb.",
    ],
    bookDone: [
      "I found a book in the nearby tourist office. The book detailed",
      "the sad story of Baxtorian and Glarial, two elves that once",
      "ruled the area around Baxtorian Falls. According to the book,",
      "Baxtorian and Glarial were the only ones able to enter the",
      "waterfall but Baxtorian sealed himself inside after Glarial's",
      "apparent death. The book also mentioned that Glarial herself",
      "is buried near the waterfall, and that the key to her tomb,",
      "Glarial's Pebble, was taken by gnomes and hidden beneath",
      "Tree Gnome Village.",
    ],
    tomb: [
      "I recovered {{Glarial's Pebble}} from beneath {{Tree Gnome Village}}",
      "and used it to enter her tomb. I should see if there's anything",
      "in the tomb that can help me.",
    ],
    tombDone: [
      "I recovered Glarial's Pebble from beneath Tree Gnome Village",
      "and used it to enter her tomb.",
    ],
    amulet: [
      "I found {{Glarial's Amulet}} within her tomb and used it to enter",
      "{{Baxtorian Falls}}. I should look around and see if I can find the",
      "treasure.",
    ],
    amuletDone: [
      "I found Glarial's Amulet within her tomb and used it to enter",
      "Baxtorian Falls.",
    ],
    chaliceFloat: [
      "I found a {{Chalice}} within {{Baxtorian Falls}} which looks like it",
      "contains {{Baxtorian's Treasure}}. However, it is floating out of",
      "reach. I'll need to work out how to get to it.",
    ],
    chaliceRaised: [
      "I found a {{Chalice}} within {{Baxtorian Falls}} which looks like it",
      "contains {{Baxtorian's Treasure}}. The {{Chalice}} was floating out of",
      "reach but I worked out how to raise the floor to get to it. Now I",
      "just need to retrieve the treasure from it.",
    ],
    treasure: [
      "I found a Chalice within Baxtorian Falls which contained",
      "Baxtorian's Treasure. The Chalice was floating out of reach",
      "but I worked out how to raise the floor to get to it. I then",
      "managed to obtain the treasure by swapping it for Glarial's",
      "Ashes.",
    ],
  };
  const currentSection = (lines) => lines.map((line) => `<col=000080>${line
    .replace(/\{\{(.*?)\}\}/g, "<col=800000>$1<col=000080>")}`);
  const completedSection = (lines) => lines.map((line) => `<str>${line.replace(/\{\{|\}\}/g, "")}`);

  /** The stages after the start, each with the section it shows as current and as done. */
  const JOURNAL_STAGES = [
    [STAGE_STARTED, null, JOURNAL.almeraDone],
    [STAGE_SPOKEN_HUDON, JOURNAL.hudon, JOURNAL.hudonDone],
    [STAGE_READ_BOOK, null, JOURNAL.bookDone],
    [STAGE_ENTERED_TOMB, JOURNAL.tomb, JOURNAL.tombDone],
    [STAGE_ENTERED_DUNGEON, JOURNAL.amulet, JOURNAL.amuletDone],
    [STAGE_OPENED_BAXTORIAN_DOOR, JOURNAL.chaliceFloat, []],
    [STAGE_PLACED_AMULET, JOURNAL.chaliceRaised, []],
  ];

  function buildJournal(player) {
    const stage = stageOf(player);
    if (stage < STAGE_STARTED) return ["I can start this quest by speaking to", "<col=800000>Almera</col> beside Baxtorian Falls."];
    if (stage < STAGE_SPOKEN_HUDON) return currentSection(JOURNAL.started);
    const complete = stage >= STAGE_COMPLETE;
    const lines = [];
    for (const [at, current, done] of JOURNAL_STAGES) {
      if (complete || stage > at) {
        lines.push(...completedSection(done));
        continue;
      }
      if (at === STAGE_READ_BOOK) {
        lines.push(...currentSection([...JOURNAL.book,
          ...(hasPebble(player) ? JOURNAL.bookWithPebble : JOURNAL.bookNoPebble)]));
      } else {
        lines.push(...currentSection(current));
      }
      break;
    }
    if (complete) lines.push(...completedSection(JOURNAL.treasure), "", "<col=ff0000>QUEST COMPLETE!</col>");
    return lines;
  }

  /** Reward extras use the engine's drop-at-reward-tile overflow, never a pending bag. */
  function giveReward(inventory, player, itemId, amount) {
    if (ItemDefinition.forId(itemId)?.isStackable?.()) {
      inventory.forceAdd(player, new Item(itemId, amount));
      return;
    }
    for (let i = 0; i < amount; i++) inventory.forceAdd(player, new Item(itemId, 1));
  }

  function grantReward(player) {
    player.getSkillManager().addExperiences(Skill.ATTACK, ATTACK_XP);
    player.getSkillManager().addExperiences(Skill.STRENGTH, STRENGTH_XP);
    const inventory = player.getInventory();
    giveReward(inventory, player, DIAMOND_ITEM_ID, 2);
    giveReward(inventory, player, GOLD_BAR_ITEM_ID, 2);
    giveReward(inventory, player, MITHRIL_SEEDS_ITEM_ID, 40);
  }

  function showItemMessage(player, itemId, text) {
    player.getDialogueManager().startDialogues(
      new DialogueChainBuilder().add(new ItemStatementDialogue(0, itemId, text))
    );
  }

  /** A captured messagebox (229) whose continue runs `onContinue`. */
  function showStatement(player, text, onContinue) {
    const chain = new DialogueChainBuilder();
    chain.add(new StatementDialogue(0, text));
    chain.add(new ActionDialogue(1, { execute: () => {
      player.getDialogueManager().reset();
      player.getPacketSender().sendInterfaceRemoval();
      onContinue?.();
    } }));
    player.getDialogueManager().startDialogues(chain);
  }

  function playSound(player, sound) {
    if (sound) player.getPacketSender().sendSoundEffect(sound.id, 1, sound.delay ?? 0, 0);
  }

  function setStance(player, stance) {
    player.setRenderAnimations?.(stance);
    player.getUpdateFlag?.().flag(Flag.APPEARANCE);
  }

  // One scripted sequence per player (a fade and its messages). Movement stays locked until it ends.
  const travelLocks = new WeakMap();

  function startScene(player) {
    const token = {};
    travelLocks.set(player, token);
    player.getMovementQueue().reset().setBlockMovement(true);
    return token;
  }

  /** Runs `run` after `ticks`, unless the sequence has ended or another has replaced it. */
  function sceneStep(player, token, ticks, run) {
    Scenes.later(player, ticks, () => {
      if (travelLocks.get(player) === token) run();
    });
  }

  function endScene(player, token) {
    if (travelLocks.get(player) !== token) return false;
    travelLocks.delete(player);
    const queue = player.getMovementQueue();
    // A scene that noted its hold leaves alone one taken since.
    if (token.hold === undefined || token.hold === queue.getBlockMovementGeneration?.()) queue.setBlockMovement(false);
    return true;
  }

  function finishTravel(player, token) {
    if (!endScene(player, token)) return;
    Scenes.closeFade(player);
    if (player.getDialogueManager().isActive()) {
      player.getDialogueManager().reset();
      player.getPacketSender().sendInterfaceRemoval();
    }
  }

  /**
   * Captured travel beat: the first message with no continue and the screen fading out
   * (overlay 174/script 948), the teleport `ticks` later, then the fade back in and the second
   * message a tick after that. That one waits for Continue, which `onArrive` follows; the player is
   * free to walk by then, and walking closes it.
   */
  function travel(player, beat) {
    const { first, second = first, to, ticks = 2, token = startScene(player), onWay = onTheWay(player) } = beat;
    StatementDialogue.send(player, first, false);
    Scenes.fade(player, true);
    playSound(player, beat.sound);
    sceneStep(player, token, ticks, () => {
      if (!onWay()) {
        endScene(player, token);
        setStance(player, null);
        Scenes.closeFade(player);
        return;
      }
      player.moveTo(to);
      playSound(player, beat.moveSound);
      beat.onMove?.();
      sceneStep(player, token, 1, () => {
        Scenes.fade(player, false);
        playSound(player, beat.arriveSound);
        endScene(player, token);
        showStatement(player, second, beat.onArrive);
      });
    });
  }

  /** Washed ashore, Gerald speaks up the first time, once Hudon has been met and until the book is read. */
  function greetGerald(player) {
    const stage = stageOf(player);
    if (stage < STAGE_SPOKEN_HUDON || stage >= STAGE_READ_BOOK || flag(player, GERALD_MET_ATTRIBUTE)) return;
    api.emitCustomEvent("npc-dialogue:start", {
      player,
      npcId: GERALD_NPC_ID,
      variant: "starting-out-getting-washed-down-the-waterfall-after-talking-to-hudon",
    });
  }

  // The fall's queued hits, so the cap below can tell them from any other damage.
  const fallHits = new WeakSet();

  /** The fall hurts (captured: 8), but is kept from killing. */
  function hurt(player) {
    const damage = Math.min(WASH_DAMAGE, Math.max(0, player.getHitpoints() - 1));
    if (damage > 0) {
      const hit = new HitDamage(damage, HitMask.RED);
      fallHits.add(hit);
      player.getCombat?.().getHitQueue().addPendingDamage([hit]);
    }
    player.forceChat?.("Ouch!");
    playSound(player, SOUND.ouch);
  }

  /** Capped again as it lands: poison or another hit may have landed since it was queued. */
  function capFallDamage({ target, hit }) {
    if (fallHits.has(hit)) hit.setDamage(Math.min(hit.getDamage(), Math.max(0, target.getHitpoints() - 1)));
  }

  /** Slipping from the tree or off the flooded ledge: two messages, then "Ouch!" downstream. */
  function washAway(player, first, second, sound) {
    const token = startScene(player);
    const onWay = onTheWay(player);
    StatementDialogue.send(player, first, false);
    Scenes.fade(player, true);
    playSound(player, sound);
    sceneStep(player, token, 3, () => {
      if (!onWay()) {
        endScene(player, token);
        Scenes.closeFade(player);
        return;
      }
      StatementDialogue.send(player, second, false);
      player.moveTo(DOWNSTREAM_SHORE);
      playSound(player, SOUND.splash);
      sceneStep(player, token, 3, () => {
        endScene(player, token);
        player.getPacketSender().sendInterfaceRemoval();
        Scenes.fade(player, false);
        hurt(player);
        greetGerald(player);
      });
    });
  }

  /** The chalice's flood: swept through the flooded room, then out and down the river. */
  function floodChamber(player, first) {
    const token = startScene(player);
    token.floodedRoom = true;
    const onWay = onTheWay(player);
    StatementDialogue.send(player, first, false);
    Scenes.fade(player, true);
    sceneStep(player, token, 2, () => {
      if (!onWay()) {
        endScene(player, token);
        Scenes.closeFade(player);
        return;
      }
      player.moveTo(FLOODED_ROOM);
      const swept = onTheWay(player);
      setStance(player, FLOODED_STANCE);
      Scenes.fade(player, false);
      sceneStep(player, token, 9, () => travel(player, {
        token,
        onWay: swept,
        first: "...you are washed out of the cave and down the river.",
        to: DOWNSTREAM_SHORE,
        onMove: () => {
          token.floodedRoom = false;
          setStance(player, null);
        },
        onArrive: () => greetGerald(player),
      }));
    });
  }

  const crossingRopes = new WeakMap();
  /** A thrown rope whose crossing has not started yet. */
  const ropeThrows = new WeakMap();
  const crossingMoves = new WeakMap();

  /** Restore any existing ignore-clipping state; never leave free water walking. */
  function finishCrossingMove(player) {
    const state = crossingMoves.get(player);
    if (!state) return;
    crossingMoves.delete(player);
    if (state.previous) player.setFlag(IGNORE_CLIPPING_FLAG, true);
    else player.removeFlag(IGNORE_CLIPPING_FLAG);
    if (state.stance) setStance(player, null);
  }

  /** The strip the swim and the rope crossing walk over: nothing walks out of it unaided. */
  function isInRiver(tile) {
    return tile.getZ() === 0 && tile.getX() === 2512 && CROSSING_ROPE_TILES.includes(tile.getY());
  }

  /**
   * Queues the remaining capture path from the player's exact tile. The item-use
   * walkToTile callback resets the movement queue after the handler returns, so
   * the first poll re-queues the leg if that reset erased it; a normal walk or
   * logout already cleared this state, so it is never re-added after cancelling.
   */
  function queueCrossingPath(player, path) {
    const here = player.getLocation();
    let start = path.findIndex(([x, y]) => x === here.getX() && y === here.getY());
    if (start < 0) start = 0;
    const queue = player.getMovementQueue();
    for (let i = start; i < path.length; i++) {
      queue.addSteps(new Location(path[i][0], path[i][1], here.getZ()));
    }
  }

  /** Ends the scoped flag a tick after the queued crossing arrives. */
  function pollCrossingMove(player, token, ticks) {
    const state = crossingMoves.get(player);
    if (state?.token !== token) return;
    // A teleport mid-water ends the crossing where it landed.
    if (player.getTeleportSerial() !== state.teleports) {
      finishCrossingMove(player);
      return;
    }
    const queue = player.getMovementQueue();
    const here = player.getLocation();
    const [endX, endY] = state.path[state.path.length - 1];
    const arrived = here.getX() === endX && here.getY() === endY;
    if (arrived || ticks <= 0) {
      finishCrossingMove(player);
      // Held up all the way (clicking on every tick, say): nobody can walk out of the river, so end it where it leads.
      if (!arrived && isInRiver(here) && player.getHitpoints() > 0) player.moveTo(new Location(endX, endY, here.getZ()));
      state.onArrive?.();
      return;
    }
    // A click mid-water, on whatever it is, walks nowhere: the scripted steps go back.
    const clicked = TaskManager.hasWalkToTask(player.getIndex());
    if (clicked) {
      TaskManager.cancelWalkToTasks(player.getIndex());
      queue.reset();
    }
    if (clicked || queue.points?.length === 0) queueCrossingPath(player, state.path);
    Scenes.later(player, 1, () => pollCrossingMove(player, token, ticks - 1));
  }

  /** Cache 241 floors block the water; this flag is scoped to these steps only. */
  function walkCrossing(player, path, stance, onArrive) {
    finishCrossingMove(player);
    const previous = player.hasFlag?.(IGNORE_CLIPPING_FLAG) === true;
    const token = {};
    crossingMoves.set(player, { previous, token, path, stance, onArrive, teleports: player.getTeleportSerial() });
    player.setFlag(IGNORE_CLIPPING_FLAG, true);
    if (stance) setStance(player, stance);
    player.getMovementQueue().reset();
    queueCrossingPath(player, path);
    // Clear on true path completion, with a bounded fallback and interaction cleanup.
    Scenes.later(player, 1, () => pollCrossingMove(player, token, path.length + 6));
  }

  /** True while the water, a fade or a crossing has the player, so a click does nothing. */
  function scripted(player) {
    return travelLocks.has(player) || crossingMoves.has(player);
  }

  /** The player chose something else: drop a thrown rope whose crossing hasn't started yet. */
  function cancelThrow(player) {
    ropeThrows.delete(player);
  }

  /** A walk click cancels a rope not yet crossed; once in the water it is ignored. */
  function handleWalk(event) {
    if (crossingMoves.has(event.player)) {
      event.handled = true;
      return;
    }
    cancelThrow(event.player);
  }

  /** Remove this player's owned crossing scenery; the global map rock 1996 stays. */
  function clearCrossingRope(player) {
    finishCrossingMove(player);
    removeCrossingRope(player);
  }

  function removeCrossingRope(player) {
    const state = crossingRopes.get(player);
    if (!state) return;
    crossingRopes.delete(player);
    ObjectManager.deregister(state.ropedRock, true);
    for (const rope of state.ropes) ObjectManager.deregister(rope, true);
  }

  /**
   * As captured, each rope piece goes once the player has passed its tile, and the roped rock
   * reverts with the last piece.
   */
  function retractCrossingRope(player, state, southward) {
    if (crossingRopes.get(player) !== state) return;
    const y = player.getLocation().getY();
    state.ropes = state.ropes.filter((rope) => {
      const ropeY = rope.getLocation().getY();
      if (southward ? ropeY <= y : ropeY >= y) return true;
      ObjectManager.deregister(rope, true);
      return false;
    });
    if (state.ropes.length === 0) {
      removeCrossingRope(player);
      return;
    }
    Scenes.later(player, 1, () => retractCrossingRope(player, state, southward));
  }

  /**
   * The capture swaps the rock for 1997 and adds seven 1998 rope pieces. These
   * are personal objects owned by the player (the canonical
   * `new GameObject(...).setOwner(player)` pattern), so one player's crossing
   * cannot overwrite another's. All three cache locs are type 10, rotation 2 and
   * clipType 0: registration is for client visibility/owned click identity, not
   * for collision. The global 1996 map anchor is never deregistered.
   */
  function showCrossingRope(player, southward) {
    if (crossingRopes.has(player)) return;
    const rockLocation = new Location(2512, 3468, 0);
    const ropedRock = new GameObject(CROSSING_ROCK_ROPED_ID, rockLocation, 10, 2, null).setOwner(player);
    ObjectManager.register(ropedRock, true);
    const ropes = CROSSING_ROPE_TILES.map((y) =>
      new GameObject(CROSSING_ROPE_ID, new Location(2512, y, 0), 10, 2, null).setOwner(player));
    for (const rope of ropes) ObjectManager.register(rope, true);
    const state = { ropedRock, ropes };
    crossingRopes.set(player, state);
    Scenes.later(player, 1, () => retractCrossingRope(player, state, southward));
    Scenes.later(player, 40, () => clearCrossingRope(player));
  }

  // --------------------------------------------------------------------------
  // Dialogue
  // --------------------------------------------------------------------------

  function almeraVariant(stage) {
    if (stage >= STAGE_ENTERED_TOMB) return "obtaining-the-pebble-talking-to-almera-after-visiting-glarial-s-tomb";
    if (stage >= STAGE_READ_BOOK) return "starting-out-talking-to-almera-after-reading-the-book";
    if (stage >= STAGE_SPOKEN_HUDON) return "starting-out-talking-to-almera-after-talking-to-hudon";
    if (stage >= STAGE_STARTED) return "starting-out-talking-to-almera-talking-to-almera-again";
    return "starting-out-talking-to-almera";
  }

  /** On the bank by Almera's house, across the river from Hudon. */
  function onHouseBank(player) {
    const at = player.getLocation();
    const { minX, maxX, minY, maxY } = HOUSE_BANK;
    return at.getX() >= minX && at.getX() <= maxX && at.getY() >= minY && at.getY() <= maxY;
  }

  function hudonVariant(player, stage) {
    if (stage < STAGE_SPOKEN_HUDON && onHouseBank(player)) {
      return stage < STAGE_STARTED
        ? { page: "Hudon", variant: "standard-dialogue-trying-to-talk-to-hudson-before-starting-waterfall-quest" }
        : "starting-out-talking-to-hudon-while-standing-near-the-house";
    }
    if (stage >= STAGE_COMPLETE) {
      return { page: "Hudon", variant: "standard-dialogue-after-the-completion-of-waterfall-quest" };
    }
    if (stage >= STAGE_ENTERED_DUNGEON) return "accessing-the-waterfall-dungeon-talking-to-hudon-after-discovering-the-chalice";
    if (stage >= STAGE_ENTERED_TOMB) return "obtaining-the-pebble-talking-to-hudon-after-visiting-glarial-s-tomb";
    if (stage >= STAGE_READ_BOOK) return "starting-out-talking-to-hudon-after-reading-the-book";
    if (stage >= STAGE_SPOKEN_HUDON) return "starting-out-talking-to-hudon-again";
    if (stage >= STAGE_STARTED) return "starting-out-using-the-raft";
    return null;
  }

  function geraldVariant(player, stage) {
    if (stage < STAGE_STARTED) return null;
    if (stage < STAGE_SPOKEN_HUDON) return "starting-out-talking-to-almera-talking-to-gerald";
    // The book tells of the treasure, whether or not Gerald was met before it.
    if (stage >= STAGE_READ_BOOK) {
      return { page: "Gerald", variant: "after-learning-about-the-treasure-during-the-waterfall-quest" };
    }
    if (!flag(player, GERALD_MET_ATTRIBUTE)) return "starting-out-getting-washed-down-the-waterfall-after-talking-to-hudon";
    return "starting-out-talking-to-gerald-again-before-learning-about-the-treasure";
  }

  /** Hadley only talks of treasure once Hudon has. */
  function hadleyVariant(stage) {
    if (stage < STAGE_SPOKEN_HUDON) return { page: "Hadley", variant: "standard-dialogue" };
    return "starting-out-talking-to-hadley";
  }

  function golrieVariant(stage, player) {
    // After the quest Golrie lets the player look through his junk again (and retake the pebble) —
    // unless the pebble is still in hand, when he answers about getting out, as he always has.
    if (stage >= STAGE_COMPLETE) {
      return hasPebble(player)
        ? { page: "Golrie", variant: "standard-dialogue-talking-to-golrie-with-the-pebble" }
        : { page: "Golrie", variant: "standard-dialogue-after-waterfall-quest" };
    }
    if (stage < STAGE_READ_BOOK) return null;
    if (flag(player, GOT_PEBBLE_ATTRIBUTE) && hasPebble(player)) {
      return { page: "Golrie", variant: "standard-dialogue-talking-to-golrie-with-the-pebble" };
    }
    if (flag(player, GOT_PEBBLE_ATTRIBUTE)) return "obtaining-the-pebble-talking-to-golrie-talking-to-golrie-again-without-the-pebble";
    return "obtaining-the-pebble-talking-to-golrie";
  }

  function selectVariant({ npcId, player }) {
    const stage = stageOf(player);
    if (npcId === ALMERA_NPC_ID) return almeraVariant(stage);
    if (npcId === HUDON_NPC_ID) return hudonVariant(player, stage);
    if (npcId === HADLEY_NPC_ID) return hadleyVariant(stage);
    if (npcId === GERALD_NPC_ID) return geraldVariant(player, stage);
    if (GOLRIE_IDS.has(npcId)) return golrieVariant(stage, player);
    return null;
  }

  function answerCondition({ player, npcId, text }) {
    const knownNpc = [ALMERA_NPC_ID, HUDON_NPC_ID, HADLEY_NPC_ID, GERALD_NPC_ID].includes(npcId)
      || GOLRIE_IDS.has(npcId);
    if (!knownNpc) return null;
    const value = String(text ?? "").toLowerCase();
    if (value.includes("combat level lower than 25")) {
      const skills = player.getSkillManager();
      const combat = typeof skills.getCombatLevel === "function" ? skills.getCombatLevel() : 999;
      return combat < 25;
    }
    if (value.includes("doesn't have the book") || value.includes("does not have the book")) return !hasBook(player);
    if (value.includes("already has the book") || value.includes("has the book")) return hasBook(player);
    if (value.includes("no inventory space")) return player.getInventory().isFull();
    // Golrie's "Can I use your key?" (after The Path of Glouphrie): "does not have Key (Tree Gnome Village Dungeon)".
    if (value.includes("doesn't have the key") || value.includes("does not have the key")
      || value.includes("does not have key (tree gnome village dungeon)")) {
      return !hasItem(player, GOLRIE_KEY_ITEM_ID);
    }
    if (value.includes("has the key")) return hasItem(player, GOLRIE_KEY_ITEM_ID);
    if (value.includes("does not have glarial's amulet")) return !hasAmulet(player);
    if (value.includes("already has glarial's amulet")) return hasAmulet(player);
    if (value.includes("does not have glarial's urn")) return !hasUrn(player);
    if (value.includes("already has glarial's urn")) return hasUrn(player);
    if (value.includes("wearing glarial's amulet")) return wearingAmulet(player);
    if (value.includes("not wearing glarial's amulet")) return !wearingAmulet(player);
    if (value.includes("no disallowed items")) return !hasDisallowedTombItem(player);
    if (value.includes("disallowed items")) return hasDisallowedTombItem(player);
    if (value.includes("not yet placed all the runes")) return !allRunesPlaced(player);
    if (value.includes("placed all the runes")) return allRunesPlaced(player);
    return null;
  }

  function widenHudonTalkRange(request) {
    if (request.clickType === 0) return;
    const { player } = request;
    cancelThrow(player);
    if (request.npcId !== HUDON_NPC_ID) return;
    const stage = stageOf(player);
    if (stage < STAGE_SPOKEN_HUDON && onHouseBank(player)) request.range = HUDON_SHOUT_RANGE;
    else if (stage === STAGE_STARTED) request.range = 4;
  }

  /** A logout must not leave the player locked, in a water stance, in the river or in the flooded room. */
  function handleLogout({ player }) {
    Scenes.cancel(player);
    const token = travelLocks.get(player);
    const crossing = crossingMoves.get(player);
    travelLocks.delete(player);
    ropeThrows.delete(player);
    clearCrossingRope(player);
    const inRiver = isInRiver(player.getLocation());
    // A swim ends where it would have; an unfinished crossing goes back to the bank it left.
    if (token?.floodedRoom || (inRiver && token?.swimming)) player.moveTo(DOWNSTREAM_SHORE);
    else if (inRiver && crossing) player.moveTo(new Location(...crossing.path[0], 0));
    if (token) setStance(player, null);
    player.getMovementQueue().setBlockMovement(false);
    Scenes.closeFade(player);
  }

  /**
   * A shutdown or tick-error save skips the logout hook, so a player can be saved mid-water.
   * Nothing is crossing at login: the river strip and both ends of it lose the clipping flag.
   */
  function leaveWaterOnLogin({ player }) {
    const here = player.getLocation();
    if (here.equals(FLOODED_ROOM)) {
      player.moveTo(DOWNSTREAM_SHORE);
      return;
    }
    const inRiver = isInRiver(here);
    if (!inRiver && !here.equals(ROCK_ROUTE_TILE) && !here.equals(ISLAND_LANDING)) return;
    player.removeFlag(IGNORE_CLIPPING_FLAG);
    if (inRiver) player.moveTo(ROCK_ROUTE_TILE);
  }

  /** Remembers a talk for good, with its varbit. */
  function meet(player, attribute) {
    if (flag(player, attribute)) return;
    setFlag(player, attribute);
    sendWaterfallVarbits(player);
  }

  function handleStartHook({ player, npcId, hook }) {
    if (npcId !== ALMERA_NPC_ID || hook !== START_HOOK) return;
    if (stageOf(player) < STAGE_STARTED) {
      quest.setStage(player, STAGE_STARTED);
      player.sendMessage(questStartMessage(player, "Waterfall Quest"));
    }
  }

  /** Hudon's, Gerald's and Golrie's talks count as their last line of news is shown, not once it is continued. */
  function handleLine(request) {
    const { player, npcId } = request;
    const text = String(request.text ?? "");
    if (npcId === HUDON_NPC_ID && text.includes("I'm fine alone")) {
      request.before = () => {
        if (stageOf(player) === STAGE_STARTED) quest.setStage(player, STAGE_SPOKEN_HUDON);
      };
      return;
    }
    if (npcId === GERALD_NPC_ID) {
      if (text.includes("You could ask Hadley")) request.before = () => meet(player, GERALD_MET_ATTRIBUTE);
      return;
    }
    if (GOLRIE_IDS.has(npcId)) {
      if (text === "Hello, are you okay?") request.expression = GATE_GREETING_HEAD;
      if (text.includes("Yes, have it")) {
        request.before = () => {
          if (hasPebble(player)) meet(player, GOT_PEBBLE_ATTRIBUTE);
        };
      }
      return;
    }
    if (npcId === HADLEY_NPC_ID && stageOf(player) >= STAGE_SPOKEN_HUDON) {
      meet(player, HADLEY_MET_ATTRIBUTE);
    }
  }

  /** Message steps in the Waterfall transcript that carry item/state changes. */
  function handleAction(event) {
    const { player } = event;
    const stage = stageOf(player);
    switch (event.stepId) {
      case "_Hd8fi": // "You board the small raft...": the raft's own fade has shown both.
      case "eYvCk_": // "...you crash into a small island."
        event.handled = true;
        break;
      // Message boxes on the Wiki, not chat lines.
      case "UIBOoA": // Hudon, before the quest: "Hudon can't hear you..."
      case "GgVvyA": // The same at stage 1.
      case "t0pNEH": // "Golrie has locked himself in."
        event.box = { statement: true };
        break;
      case "2-d8NO": // Golrie's junk pile: first pebble
      case "DNQCLo": // After Waterfall: "find Glarial's pebble" retake
      case "rXLNXI": { // Golrie again: reclaim
        if (hasPebble(player)) {
          event.handled = true; // The first talk was cut short after the find: there is no second one to find.
          break;
        }
        if (stage >= STAGE_READ_BOOK) {
          if (!player.getInventory().isFull()) {
            player.getInventory().adds(GLARIALS_PEBBLE_ITEM_ID, 1);
            event.box = { items: [GLARIALS_PEBBLE_ITEM_ID] };
          }
        }
        break;
      }
      case "2HNViG": // You give Golrie the key.
        if (hasItem(player, GOLRIE_KEY_ITEM_ID)) {
          player.getInventory().deleteNumber(GOLRIE_KEY_ITEM_ID, 1);
          event.box = { items: [GOLRIE_KEY_ITEM_ID] };
        }
        break;
      case "4oakcM": // Golrie (The Path of Glouphrie and after): "Can I use your key?" Golrie gives you a key.
        if (!hasItem(player, GOLRIE_KEY_ITEM_ID) && !player.getInventory().isFull()) {
          player.getInventory().adds(GOLRIE_KEY_ITEM_ID, 1);
          event.box = { items: [GOLRIE_KEY_ITEM_ID] };
        } else {
          // Nothing was given (a key already held, or no room): don't send "Golrie gives you a key.".
          event.handled = true;
        }
        break;
      case "LNQqz6": // Pebble found but no room.
        break;
      default:
        break;
    }
  }

  // --------------------------------------------------------------------------
  // Items and world interactions
  // --------------------------------------------------------------------------

  function readBook({ player, itemId }) {
    if (itemId !== BOOK_ON_BAXTORIAN_ITEM_ID) return;
    if (stageOf(player) < STAGE_SPOKEN_HUDON) {
      player.sendMessage("The book is difficult to read right now.");
      return;
    }
    if (stageOf(player) < STAGE_READ_BOOK) quest.setStage(player, STAGE_READ_BOOK);
    openBook(player, "Book on Baxtorian", BOOK_PAGES);
  }

  function boardRaft({ player }) {
    if (stageOf(player) < STAGE_STARTED) {
      player.sendMessage("You're not sure if the raft is safe to use. Best to leave it alone.");
      return;
    }
    const firstTrip = stageOf(player) === STAGE_STARTED;
    travel(player, {
      first: "You board the small raft and push off down stream...",
      second: "...you crash into a small island.",
      to: HUDON_ISLAND,
      ticks: 3,
      moveSound: SOUND.raftCrash,
      onArrive: firstTrip
        ? () => api.emitCustomEvent("npc-dialogue:start", {
          player,
          npcId: HUDON_NPC_ID,
          variant: "starting-out-using-the-raft",
        })
        : undefined,
    });
  }

  /** The River's "Swim", and the rock's "Swim to" from the north bank. */
  function swim({ player }) {
    const token = startScene(player);
    token.swimming = true;
    const onWay = onTheWay(player);
    StatementDialogue.send(player, "You swim out into the water...", false);
    // The steps are queued, so the movement lock comes back once they are walked.
    player.getMovementQueue().setBlockMovement(false);
    player.getPacketSender().sendGraphic(Graphic.delayed(SWIM_SPLASH_SPOTANIM, 3), new Location(2512, 3475, 0));
    playSound(player, SOUND.splash);
    setStance(player, SWIMMING_STANCE);
    walkCrossing(player, SWIM_PATH);
    sceneStep(player, token, 4, () => {
      finishCrossingMove(player);
      // The walk is unlocked, so the player may have teleported out of it (or died on it).
      if (!onWay()) {
        setStance(player, null);
        finishTravel(player, token);
        return;
      }
      player.getMovementQueue().reset().setBlockMovement(true);
      setStance(player, DROWNING_STANCE);
      sceneStep(player, token, 1, () => travel(player, {
        token,
        onWay,
        first: "...but the current is too strong, washing you downstream.",
        to: DOWNSTREAM_SHORE,
        onMove: () => setStance(player, null),
        onArrive: () => greetGerald(player),
      }));
    });
  }

  function swimFromRock(event) {
    // On the tree island there is nowhere to swim to.
    if (event.player.getLocation().getY() <= 3471) {
      event.player.sendMessage("You don't see that being any help.");
      return;
    }
    swim(event);
  }

  /** Climbing without using the rope on the tree always ends in the river, rope held or not. */
  function climbDeadTree({ player }) {
    washAway(player, "You try to use the tree to climb down...", "...but you slip and fall into the water.");
  }

  function getInBarrel({ player }) {
    travel(player, {
      first: "You climb into the barrel and push off the edge. You are carried down the river.",
      to: DOWNSTREAM_SHORE,
      onArrive: () => greetGerald(player),
    });
  }

  /** Wiki Key (Tree Gnome Village Dungeon): once Roving Elves starts the crate no longer has it; Golrie does. */
  function rovingElvesStarted(player) {
    const rovingElves = getRegisteredQuests().find((entry) => entry.key === "roving_elves");
    return Boolean(rovingElves && rovingElves.isStarted(player));
  }

  function searchGolrieCrate({ player }) {
    if (stageOf(player) < STAGE_READ_BOOK || rovingElvesStarted(player)) {
      player.sendMessage("You search the crate but find nothing of interest.");
      return;
    }
    if (hasItem(player, GOLRIE_KEY_ITEM_ID)) {
      player.sendMessage("You search the crate but find nothing of interest.");
      return;
    }
    if (player.getInventory().isFull()) {
      player.sendMessage("You need a free inventory space to take the key.");
      return;
    }
    findItem(player, GOLRIE_KEY_ITEM_ID, "You find a key in the crate");
  }

  /** Golrie's jail, north of the gate (the side the old crossing landed inside). */
  function insideGolrieCell(player) {
    const location = player.getLocation();
    return location.getX() >= 2502 && location.getX() <= 2523
      && location.getY() >= 9576 && location.getY() <= 9593;
  }

  /** What a player without the key hears at the gate (Wiki, Transcript:Golrie and Transcript:Waterfall Quest). */
  function lockedGateVariant(stage) {
    if (stage < STAGE_STARTED) {
      return { page: "Golrie", variant: "standard-dialogue-attempting-to-open-the-cell-door-before-starting-waterfall-quest" };
    }
    if (stage >= STAGE_COMPLETE) {
      return { page: "Golrie", variant: "standard-dialogue-attempting-to-open-the-cell-door-without-the-key-after-waterfall-quest" };
    }
    return "obtaining-the-pebble-opening-door-to-golrie-from-the-outside";
  }

  /**
   * Wiki Transcript:Waterfall Quest: from the inside the gate opens ("You open the gate and walk
   * through."); from the outside it takes the key every time ("You use the key to unlock the
   * gate."), as the Wiki's Key (Tree Gnome Village Dungeon) page has it needed again to re-enter.
   */
  function unlockGolrieGate(player) {
    if (insideGolrieCell(player)) {
      player.sendMessage("You open the gate and walk through.");
      return true;
    }
    if (!hasItem(player, GOLRIE_KEY_ITEM_ID)) {
      api.emitCustomEvent("npc-dialogue:start", {
        player,
        npcId: GOLRIE_NPC_ID,
        variant: lockedGateVariant(stageOf(player)),
      });
      return false;
    }
    setFlag(player, GOLRIE_GATE_ATTRIBUTE);
    player.sendMessage("You use the key to unlock the gate.");
    return true;
  }

  function openGolrieGate({ player, object }) {
    if (unlockGolrieGate(player) && object) {
      api.emitCustomEvent("door:open", { player, object, handled: false });
    }
  }

  /** Gives a found item, or says it won't fit, in the item box as live does. */
  function findItem(player, itemId, found) {
    if (player.getInventory().isFull()) {
      showItemMessage(player, itemId, `${found} but you don't have enough room to take it.`);
      return;
    }
    player.getInventory().adds(itemId, 1);
    showItemMessage(player, itemId, `${found}.`);
  }

  /** The pebble stays in the inventory; the tomb takes it again on every visit. */
  function usePebbleOnTombstone(event) {
    if (event.objectId !== GLARIALS_TOMBSTONE_ID || event.itemId !== GLARIALS_PEBBLE_ITEM_ID) return false;
    const { player } = event;
    if (hasDisallowedTombItem(player)) {
      showStatement(player, "You place the pebble in the gravestone's small indent but nothing happens.");
      return true;
    }
    setFlag(player, GOT_PEBBLE_ATTRIBUTE);
    travel(player, {
      first: "You place the pebble in the gravestone's small indent. The stone slab slides back revealing a ladder. You climb down it.",
      to: TOMB_LANDING,
      onMove: () => {
        if (stageOf(player) < STAGE_ENTERED_TOMB) quest.setStage(player, STAGE_ENTERED_TOMB);
      },
    });
    return true;
  }

  /** The tombstone's "Read". */
  function readTombstone({ player }) {
    const sender = player.getPacketSender();
    for (let child = 2; child <= 13; child++) {
      sender.sendString(GRAVE_INSCRIPTION[child - 6] ?? "", (GLARIALS_GRAVE_INTERFACE << 16) | child);
    }
    sender.sendInterface(GLARIALS_GRAVE_INTERFACE);
  }

  /** Only a carried amulet empties the chest: one that is worn doesn't count (885e3d5b t3491-3492). */
  function searchGlarialChest({ player }) {
    if (hasAmulet(player)) {
      player.sendMessage("You search the chest but find nothing.");
      return;
    }
    findItem(player, GLARIALS_AMULET_ITEM_ID, "You find a small amulet in the chest");
  }

  // The open chest standing now (it is one shared loc), until it is shut.
  let openChest = null;

  function shutGlarialChest() {
    if (!openChest) return;
    openChest.task.stop();
    ObjectManager.replaceInPlace(openChest.open, openChest.closed);
    openChest = null;
  }

  /** Opening the chest searches it a tick later; it shuts again by itself. */
  function openGlarialChest(event) {
    const { player, object } = event;
    player.performAnimation(new Animation(CHEST_OPEN_ANIM));
    playSound(player, SOUND.chestOpen);
    Scenes.later(player, 1, () => {
      if (object && ObjectManager.objectsAt(object.getLocation()).every((o) => o.getId() !== GLARIALS_CHEST_OPEN_ID)) {
        const open = new GameObject(GLARIALS_CHEST_OPEN_ID, object.getLocation(), object.getType(), object.getFace(),
          object.getPrivateArea?.() ?? null);
        const task = new TimedObjectReplacementTask(object, open, CHEST_OPEN_TICKS, true);
        openChest = { task, open, closed: object };
        TaskManager.submit(task);
      }
      searchGlarialChest(event);
    });
  }

  /** The open chest: "Search", or "Shut". */
  function useOpenChest(event) {
    if (event.definition?.getInteractions?.()?.[event.clickType - 1] === "Shut") shutGlarialChest();
    else searchGlarialChest(event);
  }

  function searchGlarialTomb({ player }) {
    if (hasUrn(player)) {
      player.sendMessage("You search the tomb but find nothing.");
      return;
    }
    findItem(player, GLARIALS_URN_ITEM_ID, "You find an urn full of ashes in the tomb");
  }

  function searchBookcase({ player }) {
    if (stageOf(player) < STAGE_SPOKEN_HUDON) {
      player.sendMessage("You search the books but find nothing of interest.");
      return;
    }
    if (hasBook(player)) {
      player.sendMessage("You search the bookcase but find nothing of interest.");
      return;
    }
    if (player.getInventory().isFull()) {
      player.sendMessage("You need a free inventory space.");
      return;
    }
    findItem(player, BOOK_ON_BAXTORIAN_ITEM_ID, "You find a book named 'Book on Baxtorian' on the bookcase");
  }

  function searchBaxtorianCrate({ player }) {
    if (hasItem(player, BAXTORIAN_KEY_ITEM_ID)) {
      player.sendMessage("You search the crate but find nothing of interest.");
      return;
    }
    findItem(player, BAXTORIAN_KEY_ITEM_ID, "You find a key in the crate");
  }

  function openWaterfallDoor({ player }) {
    if (stageOf(player) >= STAGE_COMPLETE || wearingAmulet(player)) {
      travel(player, {
        first: "You enter the waterfall.",
        to: WATERFALL_DUNGEON_LANDING,
        sound: SOUND.doorFlood,
        arriveSound: SOUND.waterfallArrive,
        onMove: () => {
          if (stageOf(player) < STAGE_ENTERED_DUNGEON) quest.setStage(player, STAGE_ENTERED_DUNGEON);
        },
      });
      return;
    }
    washAway(player, "You try to open the door, but the ledge is suddenly flooded with water...",
      "...you are pushed over the waterfall and into the river.", SOUND.doorFlood);
  }

  function leaveDungeon(player) {
    travel(player, {
      first: "You exit the dungeon.",
      to: WATERFALL_LEDGE,
      sound: SOUND.doorFlood,
      moveSound: SOUND.dungeonDoor,
      arriveSound: SOUND.waterfallArrive,
    });
  }

  /**
   * With the statue's floor raised, a door of the raised room and the second door below lead to each other: no
   * message, just the fade. The door swings and the player steps to `step` through it a tick into the fade, moves
   * to `to` two ticks later and sees again a tick after that (e5579b81 t2150-2154 in, 7540d139 t28279-28283 out).
   */
  function passRaisedDoor(player, object, step, to) {
    if (travelLocks.has(player)) return;
    const token = startScene(player);
    const onWay = onTheWay(player);
    const queue = player.getMovementQueue();
    Scenes.fade(player, true);
    sceneStep(player, token, 1, () => {
      // The step borrows the clipping flag before the door does: after it, it would "restore" the door's for good.
      if (player.getLocation().getDistance(step) === 1) {
        queue.setBlockMovement(false);
        walkCrossing(player, [[step.getX(), step.getY()]]);
      }
      if (object) api.emitCustomEvent("door:open", { player, object, handled: false });
      sceneStep(player, token, 2, () => {
        finishCrossingMove(player);
        // They can act as they arrive: Roving Elves' seed planted on this tick holds them past the door's end.
        token.hold = queue.reset().setBlockMovement(true).getBlockMovementGeneration?.();
        if (onWay()) player.moveTo(to);
        sceneStep(player, token, 1, () => {
          Scenes.fade(player, false);
          endScene(player, token);
        });
      });
    });
  }

  function doorXY(location) {
    return {
      x: location?.getX?.() ?? location?.x,
      y: location?.getY?.() ?? location?.y,
    };
  }

  function isChaliceExitDoor(location) {
    const { x, y } = doorXY(location);
    return CHALICE_EXIT_DOORS.has(`${x},${y}`);
  }

  function isSecondDoor(location) {
    const { x, y } = doorXY(location);
    return x === SECOND_DOOR.x && y === SECOND_DOOR.y;
  }

  function isDungeonExitDoor(objectId, location) {
    const { x, y } = doorXY(location);
    return objectId === DUNGEON_EXIT_DOOR_ID && x === DUNGEON_EXIT_TILE.x && y === DUNGEON_EXIT_TILE.y;
  }

  /**
   * Doors.plugin.js handles "Door" before this quest's generic interaction hook.
   * Its `door:toggle` event is the only place that can still gate the key and
   * advance stage 6 once the shared open-loc pairing makes the door swing.
   * The raised-room copies and the inside ledge door are not swings: Open
   * sends the player back to the connected room.
   */
  function handleQuestDoorToggle(request) {
    if (request.objectId === GOLRIE_GATE_ID) {
      request.handled = !unlockGolrieGate(request.player);
      return;
    }
    if (isDungeonExitDoor(request.objectId, request.location)) {
      request.handled = true;
      if (!travelLocks.has(request.player)) leaveDungeon(request.player);
      return;
    }
    if (request.objectId !== BAXTORIAN_DOOR_ID) return;
    if (isChaliceExitDoor(request.location)) {
      request.handled = true;
      const { x, y } = doorXY(request.location);
      passRaisedDoor(request.player, request.object, new Location(x, y, 0), CHALICE_ROOM_EXIT);
      return;
    }
    request.handled = openBaxtorianDoor(request);
  }

  /** True when the door must not swing. Only the first door speaks; the second moves the quest on. */
  function openBaxtorianDoor({ player, location, object }) {
    if (!hasItem(player, BAXTORIAN_KEY_ITEM_ID)) {
      player.sendMessage("The door is locked.");
      return true;
    }
    if (!isSecondDoor(location)) {
      player.sendMessage("You use the key to unlock the door.");
      return false;
    }
    const stage = stageOf(player);
    if (stage >= STAGE_PLACED_AMULET && player.getLocation().getY() <= SECOND_DOOR.y) {
      passRaisedDoor(player, object, SECOND_DOOR_NORTH, RAISED_ROOM_FROM_DOOR);
      return true;
    }
    if (stage >= STAGE_ENTERED_DUNGEON && stage < STAGE_OPENED_BAXTORIAN_DOOR) {
      quest.setStage(player, STAGE_OPENED_BAXTORIAN_DOOR);
    }
    return false;
  }

  function useRopeOnRock(event) {
    if (!CROSSING_ROCK_IDS.has(event.objectId) || event.itemId !== ROPE_ITEM_ID) return false;
    crossByRope(event);
    return true;
  }

  function crossByRope({ player }) {
    const token = {};
    ropeThrows.set(player, token);
    removeCrossingRope(player);
    // Rope-on-rock from the north bank; from the island the same click returns.
    const southward = player.getLocation().getY() > 3475;
    player.getMovementQueue().reset();
    player.performAnimation(new Animation(THROW_ROPE_ANIM));
    // Captured: the throw, the rope's map_anim a tick later, the rope and the walk a tick after that.
    Scenes.later(player, 1, () => {
      if (ropeThrows.get(player) !== token) return;
      player.getPacketSender().sendGraphic(Graphic.delayed(ROPE_PIECE_SPOTANIM, 3),
        new Location(2512, southward ? 3474 : 3470, 0));
      Scenes.later(player, 1, () => {
        if (ropeThrows.get(player) !== token) return;
        ropeThrows.delete(player);
        showCrossingRope(player, southward);
        walkCrossing(player, southward ? CROSSING_PATH_SOUTH : CROSSING_PATH_NORTH, CROSSING_STANCE);
      });
    });
  }

  /** The rope tied to the dead tree takes the player straight down to the ledge. */
  function useRopeOnTree(event) {
    if (event.objectId !== DEAD_TREE_ID || event.itemId !== ROPE_ITEM_ID) return false;
    event.player.moveTo(WATERFALL_LEDGE);
    showStatement(event.player, "You tie the rope to the tree and climb down to the ledge below.");
    return true;
  }

  /** The cache offers Take once the medium Kandarin reward is claimed; the ropes need this quest finished too. */
  function diaryRopesOpen(player) {
    const request = { player, diary: "kandarin", tier: "medium", claimed: false };
    api.emitCustomEvent("diary:is-reward-claimed", request);
    return request.claimed === true && stageOf(player) >= STAGE_COMPLETE;
  }

  /** False, with nothing done, while the ropes are not the player's to take: no source has a refusal. */
  function takeDiaryRope(event) {
    if (!diaryRopesOpen(event.player)) return false;
    if (event.objectId === DIARY_ROCK_ROPE_ID) crossByRope(event);
    else event.player.moveTo(WATERFALL_LEDGE);
    return true;
  }

  function useRuneOnPillar(event) {
    if (event.objectId !== PILLAR_ID || !RUNE_TYPES.includes(event.itemId)) return false;
    const { player, location } = event;
    const bit = runeBit(location, event.itemId);
    if (bit < 0) return false;
    if (pillarMask(player) & bit) {
      player.sendMessage("You've already put that type of rune on this pillar.");
      return true;
    }
    if (!hasItem(player, event.itemId)) return true;
    player.getInventory().deleteNumber(event.itemId, 1);
    player.setAttribute(PILLARS_ATTRIBUTE, pillarMask(player) | bit);
    player.getPacketSender().sendGraphic(Graphic.atHeight(PILLAR_PUFF_SPOTANIM, PILLAR_PUFF_HEIGHT),
      new Location(location.x, location.y, location.z ?? 0));
    playSound(player, SOUND.runePuff);
    showItemMessage(player, event.itemId, "You place the rune on the pillar. It disappears in a puff of smoke.");
    return true;
  }

  function shakeCamera(player) {
    for (const axis of STATUE_SHAKE_AXES) CameraShake.send(player.getPacketSender(), "atmospheric", axis, STATUE_SHAKE_AMPLITUDE);
  }

  function useAmuletOnStatue(event) {
    if (event.objectId !== STATUE_ID || event.itemId !== GLARIALS_AMULET_ITEM_ID) return false;
    const { player } = event;
    if (stageOf(player) >= STAGE_COMPLETE) {
      player.sendMessage("Glarial's statue is already at rest.");
      return true;
    }
    if (stageOf(player) < STAGE_ENTERED_DUNGEON) return false;
    if (!allRunesPlaced(player)) {
      floodChamber(player, "You go to place the amulet around the neck of the statue. However, water floods into the room as you do...");
      return true;
    }
    shakeCamera(player);
    travel(player, {
      first: "You place the amulet around the neck of the statue. You hear a loud rumble from beneath as the floor rises.",
      to: RAISED_ROOM_FROM_STATUE,
      sound: SOUND.statue,
      onMove: () => {
        player.getPacketSender().sendCameraReset();
        player.getInventory().deleteNumber(GLARIALS_AMULET_ITEM_ID, 1);
        if (stageOf(player) < STAGE_PLACED_AMULET) quest.setStage(player, STAGE_PLACED_AMULET);
      },
    });
    return true;
  }

  function completeAfterMessage(player, text) {
    const chain = new DialogueChainBuilder();
    chain.add(new StatementDialogue(0, text));
    chain.add(new ActionDialogue(1, { execute: () => {
      player.getDialogueManager().reset();
      player.getPacketSender().sendInterfaceRemoval();
      if (stageOf(player) >= STAGE_COMPLETE || !hasUrn(player)) return;
      // The emptied urn takes the full one's slot, as captured.
      const inventory = player.getInventory();
      inventory.setItem(inventory.getSlotForItemId(GLARIALS_URN_ITEM_ID), new Item(GLARIALS_URN_EMPTY_ITEM_ID, 1));
      inventory.refreshItems();
      quest.complete(player);
    } }));
    player.getDialogueManager().startDialogues(chain);
  }

  function useUrnOnChalice(event) {
    if (event.objectId !== CHALICE_ID || event.itemId !== GLARIALS_URN_ITEM_ID) return false;
    const { player } = event;
    if (stageOf(player) >= STAGE_COMPLETE) {
      player.sendMessage("The chalice only contains some old ashes.");
      return true;
    }
    if (stageOf(player) < STAGE_PLACED_AMULET) return false;
    // The rewards need five slots beside the urn's own.
    if (player.getInventory().getFreeSlots() < REWARD_SLOTS) {
      showStatement(player, "You do not have enough space to do that. You will need five free slots.");
      return true;
    }
    completeAfterMessage(player, "You carefully pour the ashes into the chalice and remove Baxtorian's treasure...");
    return true;
  }

  function takeFromChalice({ player }) {
    if (stageOf(player) >= STAGE_COMPLETE) {
      player.sendMessage("The chalice only contains some old ashes.");
      return;
    }
    floodChamber(player, "You go to take the treasure from the chalice. However, water floods into the room as you do...");
  }

  /** The rock/rope and swim point are used from the north bank, not their own tile. */
  function routeWaterfallCrossing(event) {
    if (crossingMoves.has(event.player)) {
      // A second click mid-crossing: walking to the rock again would work against the crossing.
      const { x, y, z } = event.sourceLocation;
      event.destination = { x, y, z };
    } else if (CROSSING_ROCK_IDS.has(event.objectId)) {
      const tile = event.sourceLocation.y <= 3471 ? ISLAND_LANDING : ROCK_ROUTE_TILE;
      event.destination = { x: tile.getX(), y: tile.getY(), z: event.sourceLocation.z };
    } else if (event.objectId === DIARY_ROCK_ROPE_ID) {
      event.destination = { x: ROCK_ROUTE_TILE.getX(), y: ROCK_ROUTE_TILE.getY(), z: event.sourceLocation.z };
    } else if (event.objectId === WATERFALL_SWIM_POINT_ID) {
      event.destination = { x: SWIM_ROUTE_TILE.getX(), y: SWIM_ROUTE_TILE.getY(), z: event.sourceLocation.z };
    } else if (event.objectId === DEAD_TREE_ID || event.objectId === DIARY_TREE_ROPE_ID) {
      event.destination = { x: DEAD_TREE_ROUTE_TILE.getX(), y: DEAD_TREE_ROUTE_TILE.getY(), z: event.sourceLocation.z };
    }
  }

  const QUEST_OBJECT_IDS = new Set([
    LOG_RAFT_ID, BOOKCASE_ID, GOLRIE_CRATE_ID, GOLRIE_GATE_ID, GLARIALS_TOMBSTONE_ID, GLARIALS_TOMB_ID,
    GLARIALS_CHEST_ID, GLARIALS_CHEST_OPEN_ID, CROSSING_ROCK_ID, WATERFALL_SWIM_POINT_ID, BAXTORIAN_CRATE_ID,
    BAXTORIAN_DOOR_ID, WATERFALL_DOOR_ID, DEAD_TREE_ID, BARREL_ID, CHALICE_ID,
    DIARY_ROCK_ROPE_ID, DIARY_TREE_ROPE_ID,
  ]);

  function handleObjectInteraction(event) {
    cancelThrow(event.player);
    if (scripted(event.player)) {
      // A second click while the water or a fade has the player does nothing.
      if (QUEST_OBJECT_IDS.has(event.objectId)) event.handled = true;
      return;
    }
    switch (event.objectId) {
      case LOG_RAFT_ID:
        boardRaft(event);
        break;
      case BOOKCASE_ID:
        searchBookcase(event);
        break;
      case GOLRIE_CRATE_ID:
        searchGolrieCrate(event);
        break;
      case GOLRIE_GATE_ID:
        openGolrieGate(event);
        break;
      case GLARIALS_TOMBSTONE_ID:
        readTombstone(event);
        break;
      case GLARIALS_TOMB_ID:
        searchGlarialTomb(event);
        break;
      case GLARIALS_CHEST_ID:
        openGlarialChest(event);
        break;
      case GLARIALS_CHEST_OPEN_ID:
        useOpenChest(event);
        break;
      case CROSSING_ROCK_ID:
        swimFromRock(event);
        break;
      case WATERFALL_SWIM_POINT_ID:
        swim(event);
        break;
      case BAXTORIAN_CRATE_ID:
        searchBaxtorianCrate(event);
        break;
      case BAXTORIAN_DOOR_ID:
        event.handled = openBaxtorianDoor(event);
        return;
      case WATERFALL_DOOR_ID:
        openWaterfallDoor(event);
        break;
      case DEAD_TREE_ID:
        climbDeadTree(event);
        break;
      case BARREL_ID:
        getInBarrel(event);
        break;
      case DIARY_ROCK_ROPE_ID:
      case DIARY_TREE_ROPE_ID:
        event.handled = takeDiaryRope(event);
        return;
      case CHALICE_ID:
        takeFromChalice(event);
        break;
      default:
        return;
    }
    event.handled = true;
  }

  function useKeyOnDoor(event) {
    const key = event.objectId === GOLRIE_GATE_ID ? GOLRIE_KEY_ITEM_ID
      : event.objectId === BAXTORIAN_DOOR_ID ? BAXTORIAN_KEY_ITEM_ID : null;
    if (key == null || event.itemId !== key) return false;
    const request = { ...event, handled: false };
    handleQuestDoorToggle(request);
    if (!request.handled && event.object) {
      api.emitCustomEvent("door:open", { player: event.player, object: event.object, handled: false });
    }
    return true;
  }

  function handleItemOnObject(event) {
    cancelThrow(event.player);
    if (scripted(event.player)) {
      if (QUEST_OBJECT_IDS.has(event.objectId)) event.handled = true;
      return event.handled === true;
    }
    const handled = useKeyOnDoor(event)
      || usePebbleOnTombstone(event)
      || useRopeOnRock(event)
      || useRopeOnTree(event)
      || useRuneOnPillar(event)
      || useAmuletOnStatue(event)
      || useUrnOnChalice(event);
    if (handled) event.handled = true;
    return handled;
  }

  api.persistAttribute(PILLARS_ATTRIBUTE, 0);
  api.persistAttribute(GOLRIE_GATE_ATTRIBUTE, 0);
  api.persistAttribute(VERSION_ATTRIBUTE, 0);
  api.persistAttribute(GOT_PEBBLE_ATTRIBUTE, 0);
  api.persistAttribute(GERALD_MET_ATTRIBUTE, 0);
  api.persistAttribute(HADLEY_MET_ATTRIBUTE, 0);

  quest = registerQuest(api, {
    key: "waterfall_quest",
    name: "Waterfall Quest",
    varpId: VARP_WATERFALL_QUEST,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    completionJingleId: 154,
    completionJingleLengthMs: 5869,
    scrollTitle: "You have completed the Waterfall Quest!",
    xpRewards: [
      { skillId: Skill.STRENGTH.getIndex(), amount: STRENGTH_XP, label: "Strength" },
      { skillId: Skill.ATTACK.getIndex(), amount: ATTACK_XP, label: "Attack" },
    ],
    scrollItemId: GLARIALS_URN_ITEM_ID,
    scrollItemPosition: [78, 128],
    scrollItemZoom: SCROLL_URN_ZOOM,
    otherRewards: ["2 Diamonds", "2 Gold Bars", "40 Mithril Seeds"],
    buildJournal,
    onReward: grantReward,
  });

  api.onNpcDialogueVariant(selectVariant);
  shutRemoteSupplies(api, inTomb); // what the tombstone let in is all there is
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("door:toggle", handleQuestDoorToggle);
  api.onCustomEvent("combat:damage-apply", capFallDamage);
  api.onNpcRoute(widenHudonTalkRange);
  api.onPlayerLogout(handleLogout);
  api.onPlayerDeath(({ player }) => clearCrossingRope(player));
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onItemAction("Book on Baxtorian", { Read: readBook });
  api.onObjectInteraction(handleObjectInteraction);
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onObjectRoute(routeWaterfallCrossing);
  api.onWalkRoute(handleWalk);
  api.onPlayerLogin(sendWaterfallVarbits);
  api.onPlayerLogin(leaveWaterOnLogin);
};
