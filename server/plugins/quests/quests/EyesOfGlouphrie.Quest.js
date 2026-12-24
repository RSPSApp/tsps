/**
 * The Eyes of Glouphrie (members).
 *
 * The words come from the "The Eyes of Glouphrie" transcript page. This plugin supplies
 * the Brimstail and King Narnode Talk-to interception (their world spawns, 4913 and
 * 1423, are not in the dialogue index), Hazelmere's variant selector, the prose
 * condition answers, the room inspection and machine interactions, the crystal-disc
 * value puzzle, the evil-creature hunt and the completion reward.
 *
 * The stage numbers below are durable plugin stages. nativeProgress maps them to
 * the native cache phases; see docs/quests/native-quest-state-a.md.
 *
 * Stages (varp 844 "eyeglo_var1"; the stage itself is varbit 2497 "eyeglo_quest" bits
 * 0-5, so the varp's sabotage/panel/eye sibling bits are left alone): 1 started,
 * 2 sent to Hazelmere, 3 violet pentagon received, 4 machine sabotaged, 5 told to
 * inspect the damage, 6 damage inspected, 7 machine repaired, 8 repair reported and
 * discs received, 9 front panel unlocked, 10 machine activated, 11 all six spies
 * killed, 12 complete.
 *
 * Source: https://oldschool.runescape.wiki/w/The_Eyes_of_Glouphrie and
 * https://oldschool.runescape.wiki/w/Transcript:The_Eyes_of_Glouphrie.
 *
 * Requirements per the wiki: The Grand Tree, 5 Construction (not boostable) and
 * 46 Magic (not boostable, not needed to start). Grand Tree is checked through
 * quest:is-complete; Magic is the transcript's own mind-link condition.
 *
 * Gaps/approximations:
 * - the first look at the machine, the varbit values and the machine's three forms follow
 *   docs/quests/eyes-of-glouphrie-stages.md.
 * - the panels follow docs/quests/eyes-of-glouphrie-panel.md. How live draws the lock's and
 *   the panel's numbers is not established: here each is the value of discs drawn at random.
 * - all four activation controls validate the complete six-disc puzzle; retail
 *   per-row button behaviour is not established.
 * - Exchanger offers follow the recorded draw (exchangeOffer); the exact retail script is
 *   inferred from 180 recorded exchanges, not read.
 * - the six creatures follow docs/quests/eyes-of-glouphrie-creatures.md; the
 *   Brimstail-kills-his-creature case and the Wiki's last creature at the entrance are
 *   not simulated.
 * - the cutscenes follow docs/quests/eyes-of-glouphrie-mind-link.md, -battle.md, -banishment.md,
 *   -sabotage.md and -activation.md.
 * - while this quest is in progress Hazelmere plays its variants; the shared Grand Tree
 *   dialogue resumes when it is not (Grand Tree registers after this quest).
 * - pre-sabotage machine clicks and the interface-less puzzle steps answer with short
 *   system messages where the wiki transcript has no matching line.
 * - Monkey Madness I is not registered on this server, so its "progressed far enough"
 *   condition always answers false.
 * - the singing bowl's crystal-saw conversion is implemented; crystal saw charges
 *   (varbit 2514) are not tracked, and extracting sap from the pine tree is not.
 */
const Saws = require("../../items/Saws");
const { createRepair } = require("../eyesofglouphrie/Repair.EyesOfGlouphrie");
const { createCreatures, CUTE, EVIL, GONE } = require("../eyesofglouphrie/Creatures.EyesOfGlouphrie");
/**
 * The chat animation live sends with each line, by speaker and words (one a page where a line takes two): five public
 * rsprox.com recordings, which agree on every line they share (docs/quests/eyes-of-glouphrie-chat-heads.md).
 */
const CHATHEADS = require("../data/eyes-of-glouphrie-chatheads.json");
const { createSabotage } = require("../eyesofglouphrie/Sabotage.EyesOfGlouphrie");
const { createActivation } = require("../eyesofglouphrie/Activation.EyesOfGlouphrie");
const { createMindLink } = require("../eyesofglouphrie/MindLink.EyesOfGlouphrie");
const { createBattle } = require("../eyesofglouphrie/Battle.EyesOfGlouphrie");
const { createBanishment } = require("../eyesofglouphrie/Banishment.EyesOfGlouphrie");
const { createStory } = require("../eyesofglouphrie/Story.EyesOfGlouphrie");

module.exports = function registerEyesOfGlouphrieQuest(api) {
  const {
    ItemIdentifiers,
    NpcIdentifiers,
    ObjectIdentifiers,
    Skill,
  } = api.core;
  const { registerQuest, refreshQuestList, startTranscript } = require("../QuestRuntime");

  const PAGE = "The Eyes of Glouphrie";
  const BRIMSTAIL_PAGE = "Brimstail"; // what he says when the quest has nothing for the player
  const START_HOOK = "quest:the-eyes-of-glouphrie:start";

  const VARP_EYEGLO = 844; // "eyeglo_var1"
  const VARBIT_EYEGLO_QUEST = 2497; // varp 844 bits 0-5, "eyeglo_quest"
  const VARBIT_BOWL_SEEN = 2515; // varp 845 bit 24, "eyeglo_bowl_seen"
  const VARBIT_MACHINE_SEEN = 2516; // varp 845 bit 25, "eyeglo_machine_seen"

  const STAGE_NOT_STARTED = 0;
  const STAGE_STARTED = 1;
  const STAGE_SENT_TO_HAZELMERE = 2;
  const STAGE_MET_HAZELMERE = 3;
  const STAGE_SABOTAGED = 4;
  const STAGE_TOLD_TO_INSPECT = 5;
  const STAGE_INSPECTED = 6;
  const STAGE_REPAIRED = 7;
  const STAGE_REPAIR_REPORTED = 8;
  const STAGE_PANEL_UNLOCKED = 9;
  const STAGE_OPERATIONAL = 10;
  const STAGE_SPIES_DEFEATED = 11;
  const STAGE_COMPLETE = 12;

  const COMPLETION_JINGLE = 152; // "quest complete 1"

  const CONSTRUCTION_REQUIREMENT = 5;
  const MAGIC_REQUIREMENT = 46;

  // The generated identifiers name variants of Brimstail, not the id npc-spawns.json uses.
  const BRIMSTAIL_SPAWN_NPC_ID = 4913; // npc-spawns "Brimstail"

  const BRIMSTAIL_NPC_IDS = new Set([
    BRIMSTAIL_SPAWN_NPC_ID,
    NpcIdentifiers.BRIMSTAIL_2, // 4914
    NpcIdentifiers.BRIMSTAIL, // 11430
    NpcIdentifiers.BRIMSTAIL_3, // 11431
  ]);
  const HAZELMERE_NPC_IDS = new Set([NpcIdentifiers.HAZELMERE, NpcIdentifiers.HAZELMERE_2]);

  const MUD_RUNE_ITEM_ID = ItemIdentifiers.MUD_RUNE; // 4698
  const GROUND_MUD_RUNES_ITEM_ID = ItemIdentifiers.GROUND_MUD_RUNES; // 9594
  const MAGIC_GLUE_ITEM_ID = ItemIdentifiers.MAGIC_GLUE; // 9592
  const BUCKET_OF_SAP_ITEM_ID = ItemIdentifiers.BUCKET_OF_SAP; // 4687
  const PESTLE_AND_MORTAR_ITEM_ID = ItemIdentifiers.PESTLE_AND_MORTAR; // 233
  const OAK_LOGS_ITEM_ID = ItemIdentifiers.OAK_LOGS; // 1521
  const MAPLE_LOGS_ITEM_ID = ItemIdentifiers.MAPLE_LOGS; // 1517
  const SAW_ITEM_ID = ItemIdentifiers.SAW; // 8794
  const HAMMER_ITEM_ID = ItemIdentifiers.HAMMER; // 2347
  const CRYSTAL_SAW_ITEM_ID = ItemIdentifiers.CRYSTAL_SAW; // 9625
  const CRYSTAL_SAW_SEED_ITEM_ID = ItemIdentifiers.CRYSTAL_SAW_SEED; // 9626

  const RED_SQUARE_ITEM_ID = ItemIdentifiers.RED_SQUARE; // 9599
  const YELLOW_TRIANGLE_ITEM_ID = ItemIdentifiers.YELLOW_TRIANGLE; // 9606
  const VIOLET_PENTAGON_ITEM_ID = ItemIdentifiers.VIOLET_PENTAGON; // 9624

  const MACHINE_MAP_OBJECT_ID = 17282; // Transforms to the locked/broken/fixed machine by varbit 2502.
  const EXCHANGER_MAP_OBJECT_ID = 17283; // Transforms by varbit 2502 alongside the machine.
  const VARBIT_MACHINE_STATE = 2502; // eyeglo_machine_broken: 0 locked (Unlock), 1 broken (Repair), 2 unlocked (Operate).
  const MACHINE_PANEL_OBJECT_ID = ObjectIdentifiers.MACHINE_PANEL; // 17272, Inspect
  const SINGING_BOWL_OBJECT_ID = ObjectIdentifiers.SINGING_BOWL; // 17239, Inspect / Sing-crystal
  const SINGING_BOWL_INSPECT_RANGE = 3;
  const SINGING_BOWL_INSPECT_RIM = { x: 2388, y: 9817, z: 0 }; // RSProx 310, tick 1460.
  const CAVE_BOX = { minX: 2370, maxX: 2410, minY: 9800, maxY: 9840 };

  // ==========================================================================
  // Crystal disc values: colour (red 1 .. violet 7) x shape (circle 1,
  // triangle 3, square 4, pentagon 5). Each row is circle/triangle/square/pentagon.
  // ==========================================================================
  const COLOUR_DISCS = [
    [ItemIdentifiers.RED_CIRCLE, ItemIdentifiers.RED_TRIANGLE, ItemIdentifiers.RED_SQUARE, ItemIdentifiers.RED_PENTAGON],
    [ItemIdentifiers.ORANGE_CIRCLE, ItemIdentifiers.ORANGE_TRIANGLE, ItemIdentifiers.ORANGE_SQUARE, ItemIdentifiers.ORANGE_PENTAGON],
    [ItemIdentifiers.YELLOW_CIRCLE, ItemIdentifiers.YELLOW_TRIANGLE, ItemIdentifiers.YELLOW_SQUARE, ItemIdentifiers.YELLOW_PENTAGON],
    [ItemIdentifiers.GREEN_CIRCLE, ItemIdentifiers.GREEN_TRIANGLE, ItemIdentifiers.GREEN_SQUARE, ItemIdentifiers.GREEN_PENTAGON],
    [ItemIdentifiers.BLUE_CIRCLE, ItemIdentifiers.BLUE_TRIANGLE, ItemIdentifiers.BLUE_SQUARE, ItemIdentifiers.BLUE_PENTAGON],
    [ItemIdentifiers.INDIGO_CIRCLE, ItemIdentifiers.INDIGO_TRIANGLE, ItemIdentifiers.INDIGO_SQUARE, ItemIdentifiers.INDIGO_PENTAGON],
    [ItemIdentifiers.VIOLET_CIRCLE, ItemIdentifiers.VIOLET_TRIANGLE, ItemIdentifiers.VIOLET_SQUARE, ItemIdentifiers.VIOLET_PENTAGON],
  ];
  const SHAPE_VALUES = [1, 3, 4, 5];
  const DISC_VALUE_BY_ITEM = new Map();
  COLOUR_DISCS.forEach((items, colourIndex) => {
    items.forEach((itemId, shapeIndex) => {
      DISC_VALUE_BY_ITEM.set(itemId, (colourIndex + 1) * SHAPE_VALUES[shapeIndex]);
    });
  });
  // Wiki: Brimstail gives neither circles nor red shapes. The exchanger cannot produce yellow circles.
  const BRIMSTAIL_DISCS = COLOUR_DISCS.slice(1).flatMap((row) => row.slice(1));
  const EXCHANGE_DISCS = [...DISC_VALUE_BY_ITEM.keys()].filter((id) => id !== ItemIdentifiers.YELLOW_CIRCLE);
  /** The exchangeable discs of each value, red to violet. */
  const EXCHANGE_DISCS_BY_VALUE = new Map();
  for (const id of EXCHANGE_DISCS) {
    const value = DISC_VALUE_BY_ITEM.get(id);
    EXCHANGE_DISCS_BY_VALUE.set(value, [...(EXCHANGE_DISCS_BY_VALUE.get(value) ?? []), id]);
  }
  /** What the exchanger pays out for the last 1-4 points: always these discs in the recordings. */
  const SMALL_EXCHANGE_DISCS = [null, ItemIdentifiers.RED_CIRCLE, ItemIdentifiers.ORANGE_CIRCLE,
    ItemIdentifiers.RED_TRIANGLE, ItemIdentifiers.GREEN_CIRCLE];

  const OPERATE_SLOTS = [1, 2, 3];
  /** The lock's number, then the panel's three, six bits each as in eyeglo_coin_value_1 to _4; 0 while there are none. */
  const NUMBERS_ATTRIBUTE = "quest.the_eyes_of_glouphrie.numbers";
  const NUMBER_VARBITS = [2510, 2511, 2512, 2513];
  const NUMBER_DISCS = [1, ...OPERATE_SLOTS];
  const NUMBER_BITS = 6;
  const NUMBER_MAX = (1 << NUMBER_BITS) - 1;

  const creatures = createCreatures(api.core);

  const BITS_ATTRIBUTE = "quest.the_eyes_of_glouphrie.bits";
  const BIT_BOWL_SEEN = 1 << 0;
  const BIT_MACHINE_SEEN = 1 << 1;
  const BIT_FIXED_DISCS = 1 << 2;
  const BIT_EXTRA_DISCS = 1 << 3;
  const BIT_SPOKE_NARNODE = 1 << 4;
  const BIT_SPOKE_AFTER_ACTIVATION = 1 << 5;
  /** One a creature, in the order Creatures.EyesOfGlouphrie.js lists them. */
  const SPY_BITS = Array.from({ length: creatures.count }, (_, index) => 1 << (6 + index));
  const VARBIT_ALL_REVEALED = 2503; // varp 844 bit 12: set with the other five creatures
  /** Hazelmere has linked minds with the player, so his story starts from there if it is broken off. */
  const BIT_MIND_LINKED = 1 << 12;

  // Transcript variant keys used directly by game actions.
  const TRANSCRIPT_INSPECT_BROKEN = "the-anti-illusion-machine-inspecting-the-broken-machine";
  const TRANSCRIPT_INSPECT_BROKEN_AGAIN = "the-anti-illusion-machine-inspecting-the-broken-machine-again";
  const TRANSCRIPT_MAKE_GLUE = "the-anti-illusion-machine-making-magic-glue";
  const TRANSCRIPT_PANEL = "the-anti-illusion-machine-inspecting-the-machine-panel";
  const TRANSCRIPT_NOT_OPERATIONAL = "the-anti-illusion-machine-using-the-machine-attempting-to-activate-the-machine-without-the-correct-discs";
  const TRANSCRIPT_ALREADY_WORKING = "the-anti-illusion-machine-attempting-to-operate-the-machine-after-it-activates";
  const TRANSCRIPT_WRONG_UNLOCK = "the-anti-illusion-machine-using-the-machine-attempting-to-unlock-the-machine-without-the-correct-disc";
  const TRANSCRIPT_UNLOCKED_PANEL = "the-anti-illusion-machine-using-the-machine-unlocking-the-machine-s-front-panel";
  const TRANSCRIPT_EXCHANGER_NO_DISC = "the-anti-illusion-machine-using-the-machine-attempting-to-accept-an-exchange-without-a-disc-in-the-exchanger";
  const TRANSCRIPT_ALL_SPIES_DEAD = "assassination-killing-all-evil-creatures";

  /**
   * Wiki export markers that would end the branch; the conversation continues after
   * them (the Hazelmere magic-level conditions sit behind one).
   */
  const CONTINUE_MARKER_STEP_IDS = new Set(["nEEScV"]);

  const VARIANT_HAZELMERE = "discussion-with-hazelmere-speaking-with-hazelmere";
  const VARIANT_HAZELMERE_AGAIN = "discussion-with-hazelmere-speaking-with-hazelmere-again-if-his-dialogue-is-interrupted";
  /** "The mage starts to speak but all you hear is:", in each of his three talks. */
  const MUMBLE_STEP_IDS = new Set(["hxD1-o", "I65ozU", "n_3cQk"]);
  /** The transcript's "casts a mind spell on the player's head", in each of them. */
  const LINK_AGAIN_STEP_ID = "5egMPQ";
  const MIND_LINK_STEP_IDS = new Set(["llTT30", LINK_AGAIN_STEP_ID, "TaVt6i"]);
  const STORY_ONCE_LINKED_STEP_ID = "nEEScV";
  /** Boxes the transcript marks as missing, by the step that marks them. */
  const MISSING_BOX_IDS = { "B-nJgN": "eyes-of-glouphrie:linked", Lhdq1_: "eyes-of-glouphrie:voice" };
  const WEIRD = "Weird! How are you doing this Hazelmere?";

  /** The damage is told in boxes, unlike the page's other messages. */
  const DAMAGE_BOX_STEP_IDS = new Set(["EL4wxK", "RBl2oW", "eWHbkg"]);
  /** The sixth creature is dead: a box too, where the first five are a message. */
  const CREATURES_DEAD_STEP_ID = "iK5VWi";
  const REPAIR_BEGINS = "You start repairing the machine.";
  const REPAIR_FIXED = "You've fixed it! It seems to be working now, though it does appear to be locked.";
  const GRIND_ANIMATION = 364; // human_herbing_grind
  const GRIND_SOUND = 2608; // grind
  const MIX_SOUND = 2611; // vial_mix

  const VARBIT_IZZIE = 2504; // eyeglo_killed_eye_1: 0 cute, 1 evil, 2 gone
  const PROGRESS_STARTING = 35; // eyeglo_quest while the machine starts; it is 36 once the scene is over
  const MACHINE_STARTS = "The machine is now fully operational. Congratulations!";

  /** eyeglo_quest as Hazelmere begins his story, as he comes to Argento, and once Glouphrie is banished. */
  const PROGRESS_BATTLE_TOLD = 10, PROGRESS_ARGENTO = 11, PROGRESS_BANISHED = 12;
  /** The lines live counts them on. None is kept, so a login shows the stage's own value again. */
  const COUNTED_LINES = [["Let us travel back in time", PROGRESS_BATTLE_TOLD], ["There was once a very special Spirit Tree", PROGRESS_ARGENTO],
    ["So where's this Arposandra place", PROGRESS_BANISHED]];

  let quest;
  const repair = createRepair(api.core, { begins: REPAIR_BEGINS, fixed: REPAIR_FIXED, finish: finishRepair });
  const sabotage = createSabotage(api, {
    breaks: (player) => player.getPacketSender().sendVarbit(VARBIT_MACHINE_STATE, machineStateForStage(STAGE_SABOTAGED)),
    finish: (player) => quest.setStage(player, STAGE_SABOTAGED),
    cut: (player) => syncMachineState(player),
  });
  const activation = createActivation(api, { reveals: showIzzie, finish: machineStarted, cut: machineStarted });
  const mindLink = createMindLink(api);
  const { battleMap, battle } = createBattle(api);
  const { argento, council } = createBanishment(api);
  const story = createStory({ page: PAGE, isNarrator: (npcId) => HAZELMERE_NPC_IDS.has(npcId), scenes: [
    { begin: "3TpRCR", play: battleMap }, // "A map appears showing armies..."
    { begin: "_3J5PV", end: "koSQGc", play: battle }, // "A flashback begins..." to its end
    { begin: "4ZeKMa", end: "0UmpSQ", play: argento }, // "Another flashback about Argento..." to its end
    { begin: "XoAOGC", end: "wVHN2j", play: council }, // "A final flashback..." to its end
  ] });
  // Cache 2757: the side layer is populated by interface_inv_init (149).
  const EXCHANGER_INTERFACE = 111, LOCK_INTERFACE = 145, MACHINE_INTERFACE = 189, DISC_SIDE_INTERFACE = 185;
  const EXCHANGE_INPUT_INVENTORY = 438, EXCHANGE_OUTPUT_INVENTORY = 439;
  const EXCHANGE_INPUT_SCRIPT = 3797, EXCHANGE_OUTPUT_SCRIPT = 3798;
  const BACKGROUND_SCRIPT = 917; // toplevel_mainmodal_background
  const MACHINE_BACKGROUND = [2760198, 0], EXCHANGER_BACKGROUND = [-1, -1];
  const VARBIT_HAND = 9629; // eyeglo_hand: the skin colour of the hand at the controls
  const REACH_ANIMATION = 4581; // eyeglo_reaching_for_machine_controls
  const LEVER_SOUND = 2400, COIN_SOUND = 10, COINS_OUT_SOUND = 2114, UNLOCK_SOUND = 2419;
  const DISC_INVENTORY = 440, INVENTORY_INIT_SCRIPT = 149;
  const SIDE_MODAL_UID = (161 << 16) | 74;
  const DISC_SIDE_UID = DISC_SIDE_INTERFACE << 16;
  const PANEL_BUTTONS = [8, 12, 13].map((child) => (LOCK_INTERFACE << 16) | child)
    .concat([24, 25, 26, 27, 28, 29, 38, 39, 42].map((child) => (MACHINE_INTERFACE << 16) | child),
      [13, 14, 15, 17, 20].map((child) => (EXCHANGER_INTERFACE << 16) | child), [DISC_SIDE_UID]);
  // Preview references inventory slots; nothing is removed until successful activation.
  const puzzleProgress = new WeakMap();

  const held = (player, itemId) => player.getInventory().getAmount(itemId) > 0;

  /** A crystal saw or seed held, worn, or in any bank tab but the search tab (not a placeholder). */
  function ownsSawOrSeed(player) {
    const searchTab = api.core.Bank.BANK_SEARCH_TAB_INDEX;
    return [CRYSTAL_SAW_ITEM_ID, CRYSTAL_SAW_SEED_ITEM_ID].some((id) => held(player, id)
      || (player.getEquipment?.().contains?.(id) ?? false)
      // A real banked amount: a placeholder (amount 0) left by withdrawing it is not a seed.
      || (player.getBanks?.() ?? []).some((bank, tab) => tab !== searchTab && bank?.getAmount?.(id) > 0));
  }
  const isBrimstail = (npcId) => BRIMSTAIL_NPC_IDS.has(npcId);
  const isHazelmere = (npcId) => HAZELMERE_NPC_IDS.has(npcId);

  function bits(player) {
    return Number(player.getAttribute(BITS_ATTRIBUTE)) || 0;
  }

  function hasBit(player, bit) {
    return (bits(player) & bit) !== 0;
  }

  /** The lock's number and the panel's three. */
  function numbers(player) {
    const packed = Number(player.getAttribute(NUMBERS_ATTRIBUTE)) || 0;
    return NUMBER_VARBITS.map((_, i) => (packed >>> (i * NUMBER_BITS)) & NUMBER_MAX);
  }

  /** The value of `count` discs drawn from those a player can have, within what the number's varbit holds. */
  function drawNumber(count) {
    for (;;) {
      let total = 0;
      for (let i = 0; i < count; i++) total += DISC_VALUE_BY_ITEM.get(EXCHANGE_DISCS[api.core.Misc.getRandom(EXCHANGE_DISCS.length - 1)]);
      if (total <= NUMBER_MAX) return total;
    }
  }

  /** Each player's own numbers: drawn as the repair ends, gone with the quest. An older save draws them when it comes in. */
  function syncNumbers(player, stage) {
    const wanted = stage >= STAGE_REPAIRED && stage < STAGE_COMPLETE;
    if (wanted !== numbers(player)[0] > 0) {
      player.setAttribute(NUMBERS_ATTRIBUTE, wanted
        ? NUMBER_DISCS.reduce((packed, count, i) => packed | (drawNumber(count) << (i * NUMBER_BITS)), 0) : 0);
    }
    numbers(player).forEach((value, i) => player.getPacketSender().sendVarbit(NUMBER_VARBITS[i], value));
  }

  function setBit(player, bit) {
    player.setAttribute(BITS_ATTRIBUTE, bits(player) | bit);
  }

  /** The bowl and the machine: what Brimstail asks the player to look at. */
  function lookedAround(player) {
    return hasBit(player, BIT_BOWL_SEEN) && hasBit(player, BIT_MACHINE_SEEN);
  }

  /** Marks one of the two as seen; the second one also moves eyeglo_quest from 1 to 2. */
  function look(player, bit, varbit) {
    setBit(player, bit);
    player.getPacketSender().sendVarbit(varbit, 1);
    if (quest.getStage(player) === STAGE_STARTED) {
      player.getPacketSender().sendVarbit(VARBIT_EYEGLO_QUEST, nativeProgress(STAGE_STARTED, player));
    }
  }

  function killCount(player) {
    let count = 0;
    for (const bit of SPY_BITS) if (hasBit(player, bit)) count++;
    return count;
  }

  function normalise(text) {
    return String(text ?? "")
      .toLowerCase()
      .replace(/['\u2019]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  function grandTreeComplete(player) {
    const request = { player, key: "grand_tree", complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function meetsStartRequirements(player) {
    const skills = player.getSkillManager();
    return (
      grandTreeComplete(player) &&
      skills.getMaxLevel(Skill.CONSTRUCTION) >= CONSTRUCTION_REQUIREMENT &&
      skills.getMaxLevel(Skill.MAGIC) >= MAGIC_REQUIREMENT
    );
  }

  function notifyStartRequirements(player) {
    const skills = player.getSkillManager();
    if (skills.getMaxLevel(Skill.CONSTRUCTION) < CONSTRUCTION_REQUIREMENT) {
      player.sendMessage(
        `You need a Construction level of at least ${CONSTRUCTION_REQUIREMENT} to start this quest.`
      );
    }
    if (skills.getMaxLevel(Skill.MAGIC) < MAGIC_REQUIREMENT) {
      player.sendMessage(`You need a Magic level of at least ${MAGIC_REQUIREMENT} to start this quest.`);
    }
  }

  function hasRepairItems(player) {
    return (
      held(player, OAK_LOGS_ITEM_ID) &&
      held(player, MAPLE_LOGS_ITEM_ID) &&
      held(player, MAGIC_GLUE_ITEM_ID) &&
      Saws.holdsSaw(api.core, player) &&
      held(player, HAMMER_ITEM_ID)
    );
  }

  function playVariant(player, npcId, variant) {
    startTranscript(api, player, npcId, PAGE, variant);
  }

  function grantItem(player, itemId, amount = 1) {
    const inventory = player.getInventory();
    if (inventory.getAmount(itemId) > 0) return true;
    if (inventory.getFreeSlots() < amount) {
      player.sendMessage("You need more inventory space.");
      return false;
    }
    inventory.adds(itemId, amount);
    return true;
  }

  function ensureFixedDiscs(player) {
    if (hasBit(player, BIT_FIXED_DISCS)) return;
    if (player.getInventory().getFreeSlots() < 2) {
      player.sendMessage("You need two free inventory slots.");
      return;
    }
    setBit(player, BIT_FIXED_DISCS);
    player.getInventory().adds(RED_SQUARE_ITEM_ID, 1);
    player.getInventory().adds(YELLOW_TRIANGLE_ITEM_ID, 1);
  }

  function ensureExtraDiscs(player) {
    if (player.getInventory().getFreeSlots() < 3) {
      player.sendMessage("You need three free inventory slots.");
      return;
    }
    setBit(player, BIT_EXTRA_DISCS);
    for (let i = 0; i < 3; i++) {
      player.getInventory().adds(BRIMSTAIL_DISCS[api.core.Misc.getRandom(BRIMSTAIL_DISCS.length - 1)], 1);
    }
  }

  // ==========================================================================
  // Journal and rewards
  // ==========================================================================

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>Brimstail asked me to help him understand Oaknock's</str>",
        "<str>anti-illusion machine. I repaired and restarted it,</str>",
        "<str>exposing Arposandran spies hidden in the Stronghold.</str>",
        "",
        "<str>King Narnode rewarded me with a crystal saw seed.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_SPIES_DEFEATED) {
      return ["I have killed all six spies. I should tell <col=800000>King Narnode</col>."];
    }
    if (stage >= STAGE_OPERATIONAL) {
      return [
        "The machine revealed six evil creatures spying on the Stronghold.",
        `I have killed ${killCount(player)} of them so far.`,
        "",
        "Speak to <col=800000>Brimstail</col> if the spying creatures trouble me.",
      ];
    }
    if (stage >= STAGE_PANEL_UNLOCKED) {
      return ["The machine's front panel is unlocked; I must match its numbers with crystal discs."];
    }
    if (stage >= STAGE_REPAIR_REPORTED) {
      return ["Brimstail gave me crystal discs. I must unlock the machine's front panel."];
    }
    if (stage >= STAGE_REPAIRED) {
      return ["I repaired Oaknock's machine, but it is locked. Talk to <col=800000>Brimstail</col>."];
    }
    if (stage >= STAGE_INSPECTED) {
      return [
        "The machine needs maple and oak logs and magic glue,",
        "with a saw and a hammer, to be repaired.",
      ];
    }
    if (stage >= STAGE_TOLD_TO_INSPECT) {
      return ["Brimstail asked me to look at the damage to the machine."];
    }
    if (stage >= STAGE_SABOTAGED) {
      return ["The machine has been sabotaged! Talk to <col=800000>Brimstail</col>."];
    }
    if (stage >= STAGE_MET_HAZELMERE) {
      return ["I have Hazelmere's violet pentagon. I should return to <col=800000>Brimstail</col>."];
    }
    if (stage >= STAGE_SENT_TO_HAZELMERE) {
      return ["Brimstail wants me to visit <col=800000>Hazelmere</col>, east of Yanille."];
    }
    if (stage >= STAGE_STARTED) {
      return ["Brimstail asked me to look carefully around the next room and report back."];
    }
    return [
      "I can start this quest by speaking to <col=800000>Brimstail</col>",
      "in his cave in the <col=800000>Tree Gnome Stronghold</col>.",
      "",
      "Requirements: The Grand Tree, 5 Construction, 46 Magic.",
    ];
  }

  function grantReward(player) {
    const skills = player.getSkillManager();
    skills.addExperiences(Skill.MAGIC, 12000);
    skills.addExperiences(Skill.WOODCUTTING, 2500);
    skills.addExperiences(Skill.RUNECRAFTING, 6000);
    skills.addExperiences(Skill.CONSTRUCTION, 250);
  }

  // ==========================================================================
  // Dialogue: variant selection
  // ==========================================================================

  /** Hazelmere is indexed, so his Eyes variants are selected here. */
  function selectHazelmereVariant({ npcId, player }) {
    if (!isHazelmere(npcId)) return null;
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return grandTreeComplete(player)
        ? { page: "Hazelmere", variant: "standard-dialogue-after-the-eyes-of-glouphrie" }
        : null;
    }
    if (stage >= STAGE_MET_HAZELMERE) {
      return { page: PAGE, variant: "discussion-with-hazelmere-talking-to-hazelmere-again-before-going-back-to-brimstail" };
    }
    if (stage >= STAGE_SENT_TO_HAZELMERE) {
      return { page: PAGE, variant: hasBit(player, BIT_MIND_LINKED) ? VARIANT_HAZELMERE_AGAIN : VARIANT_HAZELMERE };
    }
    return null;
  }

  const VARIANT_DISCS = "the-anti-illusion-machine-talking-to-brimstail-again-before-unlocking-the-machine";
  const MORE_DISCS_STEP_ID = "r8Ly0u";
  const SAW_TALK_STEP_ID = "oVKeof"; // the transcript's own condition for it comes after a branch that ends the talk

  function findStep(steps, id) {
    for (const step of steps ?? []) {
      if (step.id === id) return step;
      const inside = findStep(step.steps, id) ?? findStep(step.options, id);
      if (inside) return inside;
    }
    return undefined;
  }

  /** After the control panel's talk Brimstail adds the discs of the talk before it, which the transcript leaves out. */
  function handleMoreDiscs(request) {
    if (!isBrimstail(request.npcId) || request.playing?.page !== PAGE) return;
    if (!request.text.startsWith("There seems to be more than one slot.")) return;
    request.after = () => startTranscript(api, request.player, request.npcId, PAGE, VARIANT_DISCS,
      (steps) => findStep(steps, MORE_DISCS_STEP_ID).steps, request.npc);
  }

  function brimstailVariant(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_SPIES_DEFEATED) {
      return "assassination-talking-to-brimstail-after-killing-all-evil-creatures";
    }
    if (stage >= STAGE_OPERATIONAL) {
      // This talk first, whatever became of Izzie: it is what gives the others away.
      if (!hasBit(player, BIT_SPOKE_AFTER_ACTIVATION)) return "assassination-talking-to-brimstail-after-activating-the-machine";
      return hasBit(player, SPY_BITS[0])
        ? "assassination-talking-to-brimstail-after-killing-his-evil-creature"
        : "assassination-talking-to-brimstail-again";
    }
    if (stage >= STAGE_PANEL_UNLOCKED) {
      return "the-anti-illusion-machine-talking-to-brimstail-after-unlocking-the-machine-s-front-panel";
    }
    if (stage >= STAGE_REPAIR_REPORTED) {
      return VARIANT_DISCS;
    }
    if (stage >= STAGE_REPAIRED) {
      return "the-anti-illusion-machine-after-repairing-the-machine";
    }
    if (stage >= STAGE_INSPECTED) {
      return "the-anti-illusion-machine-talking-to-brimstail-again-after-inspecting-the-machine";
    }
    if (stage >= STAGE_TOLD_TO_INSPECT) {
      return "the-anti-illusion-machine-talking-to-brimstail-again-without-inspecting-the-machine";
    }
    if (stage >= STAGE_SABOTAGED) {
      return "the-anti-illusion-machine-speaking-to-brimstail-after-the-sabotage";
    }
    if (stage >= STAGE_MET_HAZELMERE) {
      return "the-anti-illusion-machine-returning-to-brimstail";
    }
    if (stage >= STAGE_SENT_TO_HAZELMERE) {
      return "investigating-the-next-room-talking-to-brimstail-again-before-going-to-hazelmere";
    }
    if (stage >= STAGE_STARTED) {
      return lookedAround(player)
        ? "investigating-the-next-room-after-looking-at-the-room"
        : "investigating-the-next-room-talking-to-brimstail-again-before-looking-at-the-room";
    }
    return "getting-started";
  }

  /** The world Brimstail (4913) is not in the dialogue index, so Talk-to is owned here. */
  function talkToBrimstail(event) {
    const { player } = event;
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) return false; // standard post-quest page handles the crystal seed
    if (stage === STAGE_NOT_STARTED && !meetsStartRequirements(player)) return false;
    playVariant(player, event.npcId, brimstailVariant(player));
    return true;
  }

  /** The world King Narnode (1423) is not in the dialogue index either. */
  function talkToNarnode(event) {
    const { player } = event;
    const stage = quest.getStage(player);
    if (stage < STAGE_OPERATIONAL || stage >= STAGE_COMPLETE) return false;
    let variant;
    if (stage >= STAGE_SPIES_DEFEATED) {
      variant = "assassination-talking-to-narnode-again-2";
    } else if (hasBit(player, BIT_SPOKE_NARNODE)) {
      variant = "assassination-talking-to-narnode-again";
    } else {
      variant = "assassination-talking-to-narnode";
      setBit(player, BIT_SPOKE_NARNODE);
    }
    playVariant(player, event.npcId, variant);
    return true;
  }

  // ==========================================================================
  // Dialogue: conditions, choices, hooks and actions
  // ==========================================================================

  function answerBrimstailCondition(player, text, stepId) {
    switch (stepId) {
      case "OhN7qs": // doesn't have glue
        return !held(player, MAGIC_GLUE_ITEM_ID);
      case "tYl51e": // doesn't have oak logs
        return !held(player, OAK_LOGS_ITEM_ID);
      case "d9P2K-": // doesn't have maple logs
        return !held(player, MAPLE_LOGS_ITEM_ID);
      case "Ip4VzN": // doesn't have a saw (the same rule as hasRepairItems)
        return !Saws.holdsSaw(api.core, player);
      case "2DnRda": // doesn't have a hammer
        return !held(player, HAMMER_ITEM_ID);
      case "Rb59-2": // doesn't have a bucket of sap
        return !held(player, BUCKET_OF_SAP_ITEM_ID);
      case "HXYWYK": // has a bucket of sap
        return held(player, BUCKET_OF_SAP_ITEM_ID);
      case "r8Ly0u": // has not received the three extra discs
        return true; // he finds three more each time he is asked (docs/quests/eyes-of-glouphrie-panel.md)
      case "cHfg5Y": // progressed far enough into Monkey Madness I
        return false;
      case "b8Zhn0": // hasn't progressed far enough into Monkey Madness I
        return true;
      default:
        break;
    }
    const value = String(text ?? "").toLowerCase();
    if (value.includes("before the eyes of glouphrie")) {
      return quest.getStage(player) === STAGE_NOT_STARTED && meetsStartRequirements(player);
    }
    if (value.includes("after the eyes of glouphrie")) {
      return quest.isComplete(player);
    }
    // Owned counts the bank: inventory only, a banked saw or seed let Brimstail hand out seeds (value 10,000) forever.
    if (value.includes("does not have a crystal saw or crystal seed")) {
      return !ownsSawOrSeed(player);
    }
    if (value.includes("has a crystal saw or crystal seed")) {
      return ownsSawOrSeed(player);
    }
    if (value.includes("crystal seed or uses it on brimstail")) {
      return held(player, CRYSTAL_SAW_SEED_ITEM_ID);
    }
    return null;
  }

  function answerHazelmereCondition(player, text, stepId) {
    const magic = player.getSkillManager().getMaxLevel(Skill.MAGIC);
    if (stepId === "IhqB-U") return magic < MAGIC_REQUIREMENT;
    if (stepId === "qErm7A") return magic >= MAGIC_REQUIREMENT;
    const value = String(text ?? "").toLowerCase();
    if (value.includes("crystal saw seed")) return held(player, CRYSTAL_SAW_SEED_ITEM_ID);
    if (value.includes("crystal saw")) return held(player, CRYSTAL_SAW_ITEM_ID);
    return null;
  }

  function answerCondition({ npcId, player, text, stepId }) {
    if (isBrimstail(npcId)) return answerBrimstailCondition(player, text, stepId);
    if (isHazelmere(npcId)) return answerHazelmereCondition(player, text, stepId);
    return null;
  }

  function handleChoice({ player, npcId, option }) {
    if (!isBrimstail(npcId)) return;
    const choice = normalise(option);
    const stage = quest.getStage(player);
    if (choice === "of course id love to") {
      if (stage === STAGE_STARTED && lookedAround(player)) quest.setStage(player, STAGE_SENT_TO_HAZELMERE);
      return;
    }
    if (choice === "the machine is broken i suspect sabotage") {
      if (stage === STAGE_SABOTAGED) quest.setStage(player, STAGE_TOLD_TO_INSPECT);
      return;
    }
    if (choice === "phew ive got that machine working now what do i need to do now") {
      setBit(player, BIT_SPOKE_AFTER_ACTIVATION);
      player.getPacketSender().sendVarbit(VARBIT_EYEGLO_QUEST, nativeProgress(stage, player));
      syncCreatures(player);
    }
  }

  function handleHook(event) {
    if (event.hook !== START_HOOK || !isBrimstail(event.npcId)) return;
    const { player } = event;
    if (quest.getStage(player) !== STAGE_NOT_STARTED) return;
    if (!meetsStartRequirements(player)) {
      notifyStartRequirements(player);
    }
  }

  /** The two changes live makes between lines rather than on an answer: the start, and the discs talk's end. */
  function handleStageLine(request) {
    const { player } = request;
    if (!isBrimstail(request.npcId) || request.playing?.page !== PAGE) return;
    if (request.text.startsWith("Well, have a careful look around at everything")) {
      request.before = () => {
        if (quest.getStage(player) === STAGE_NOT_STARTED && meetsStartRequirements(player)) quest.setStage(player, STAGE_STARTED);
      };
    } else if (request.text.startsWith("That's the spirit! This is all good training")) {
      request.after = () => {
        if (quest.getStage(player) === STAGE_REPAIRED && hasBit(player, BIT_FIXED_DISCS)) quest.setStage(player, STAGE_REPAIR_REPORTED);
      };
    }
  }

  /** Hazelmere's mind link: its boxes, the scene and where a broken-off story picks up. */
  function handleMindLink(event) {
    const { player, stepId } = event;
    if (!isHazelmere(event.npcId) || event.playing?.page !== PAGE) return;
    if (MUMBLE_STEP_IDS.has(stepId) || Object.values(MISSING_BOX_IDS).includes(stepId)) {
      event.handled = true;
      event.box = { statement: true };
    } else if (MIND_LINK_STEP_IDS.has(stepId)) {
      event.handled = true;
      if (quest.getStage(player) === STAGE_SENT_TO_HAZELMERE && player.getSkillManager().getMaxLevel(Skill.MAGIC) >= MAGIC_REQUIREMENT) {
        setBit(player, BIT_MIND_LINKED);
        player.getPacketSender().sendVarbit(VARBIT_EYEGLO_QUEST, nativeProgress(STAGE_SENT_TO_HAZELMERE, player));
      }
      // A story broken off "continues above" (the transcript's jump): from the link on.
      const story = () => startTranscript(api, player, event.npcId, PAGE, VARIANT_HAZELMERE,
        (steps) => steps.slice(steps.findIndex((step) => step.id === STORY_ONCE_LINKED_STEP_ID) + 1), event.npc);
      event.wait = (resume) => mindLink.play(player, event.npc, stepId === LINK_AGAIN_STEP_ID ? story : resume);
    } else if (MISSING_BOX_IDS[stepId]) {
      event.handled = true;
      event.steps = [{ type: "message", id: MISSING_BOX_IDS[stepId], text: stepId === "Lhdq1_" ? mindLink.VOICE : mindLink.LINKED }];
    }
  }

  /** What is only thought is in live's colour: all Hazelmere says over the link, and the player once they have the knack. */
  function colourThought(request) {
    const { player, step } = request;
    if (!isHazelmere(request.npcId) || request.playing?.page !== PAGE || !hasBit(player, BIT_MIND_LINKED)) return;
    const thought = typeof step.player === "string" ? step.player !== WEIRD : typeof step.styled === "string";
    if (thought) request.text = mindLink.THOUGHT + request.text;
  }

  function handleAction(event) {
    const { player, stepId } = event;
    if (CONTINUE_MARKER_STEP_IDS.has(stepId)) {
      event.handled = true;
      return;
    }
    if (DAMAGE_BOX_STEP_IDS.has(stepId) || stepId === CREATURES_DEAD_STEP_ID) {
      event.handled = true;
      event.box = { statement: true };
      return;
    }
    if (stepId === "23cJOm") { // Hazelmere gives the violet pentagon
      event.handled = true;
      if (grantItem(player, VIOLET_PENTAGON_ITEM_ID, 1) && quest.getStage(player) === STAGE_SENT_TO_HAZELMERE) {
        quest.setStage(player, STAGE_MET_HAZELMERE);
      }
      return;
    }
    if (stepId === "9SVXs_") { // Brimstail gives the red square and yellow triangle
      event.handled = true;
      ensureFixedDiscs(player);
      return;
    }
    if (stepId === "zghUpW") { // Brimstail gives three random discs
      event.handled = true;
      ensureExtraDiscs(player);
      return;
    }
    if (stepId === "GVEki3") { // post-quest Brimstail hands back the crystal seed
      event.handled = true;
      grantItem(player, CRYSTAL_SAW_SEED_ITEM_ID, 1);
      return;
    }
    if (stepId === "K-ERv4") { // the seed he has found for them (rsprox.net 310 tick 1536)
      event.handled = true;
      event.box = { items: [CRYSTAL_SAW_SEED_ITEM_ID] };
      return;
    }
    if (stepId === "jg4V_v") { // the King's seed, shown before it is given: the scroll's tick hands it over
      event.handled = true;
      event.box = { items: [CRYSTAL_SAW_SEED_ITEM_ID] };
      return;
    }
    if (stepId === "eSgfmS") { // final "Congratulations" message from King Narnode
      event.handled = true;
      event.end = true;
      if (quest.getStage(player) >= STAGE_SPIES_DEFEATED && !quest.isComplete(player)) {
        quest.complete(player);
      }
    }
  }

  /** The recorded head of a line on this quest's page only: the same words have other heads elsewhere. */
  function setRecordedHead(request) {
    if (request.playing?.page !== PAGE) return;
    const { step } = request;
    const heads = typeof step.player === "string" ? CHATHEADS.player : CHATHEADS[step.speaker];
    request.expression = heads?.[step.player ?? step.text] ?? request.expression;
  }

  /** Brimstail's page of his own: the recorded heads, and what is said of a crystal saw the player carries. */
  function handleBrimstailPageLine(request) {
    const { player, step } = request;
    if (!isBrimstail(request.npcId) || request.playing?.page !== BRIMSTAIL_PAGE) return;
    request.expression = CHATHEADS.brimstailPage[step.player ?? step.npc] ?? request.expression;
    if (step.npc === "How are your researches going?" && held(player, CRYSTAL_SAW_ITEM_ID)) {
      request.after = () => startTranscript(api, player, request.npcId, BRIMSTAIL_PAGE, "standard-dialogue",
        (steps) => findStep(steps, SAW_TALK_STEP_ID).steps, request.npc);
    }
  }

  /** Telling Brimstail the story is a scene of its own, in place of the rest of this talk. */
  function handleStoryLine(request) {
    if (!isBrimstail(request.npcId) || request.playing?.page !== PAGE) return;
    if (!request.text.startsWith("Right. Well it starts during the Great Migration")) return;
    if (quest.getStage(request.player) === STAGE_MET_HAZELMERE) request.before = () => sabotage.play(request.player);
  }

  /** Live counts how far Hazelmere's story has come. */
  function countStory(request) {
    const { player, step } = request;
    if (!isHazelmere(request.npcId) || request.playing?.page !== PAGE || quest.getStage(player) !== STAGE_SENT_TO_HAZELMERE) return;
    const counted = COUNTED_LINES.find(([words]) => (step.player ?? step.text)?.startsWith(words));
    if (counted) request.before = () => player.getPacketSender().sendVarbit(VARBIT_EYEGLO_QUEST, counted[1]);
  }

  /** Fill the wiki's "[player name]" blank in Brimstail's and Hazelmere's lines. */
  function handleDialogueLine(request) {
    if (!request?.player || typeof request.text !== "string") return;
    if (!isBrimstail(request.npcId) && !isHazelmere(request.npcId)) return;
    if (!request.text.includes("[player name]")) return;
    request.text = request.text.replace(/\[player name\]/gi, String(request.player.getDisplayName()));
  }

  // ==========================================================================
  // Objects
  // ==========================================================================

  function machineStateForStage(stage) {
    // Repairing it takes it back to its locked form; unlocking the panel shows Operate, and completion clears it.
    if (stage >= STAGE_COMPLETE) return 0;
    if (stage >= STAGE_PANEL_UNLOCKED) return 2;
    if (stage >= STAGE_REPAIRED) return 0;
    if (stage >= STAGE_SABOTAGED) return 1;
    return 0;
  }

  function syncMachineState(player, stage = quest.getStage(player)) {
    player.getPacketSender().sendVarbit(VARBIT_MACHINE_STATE, machineStateForStage(stage));
  }

  function handleQuestStageChanged({ player, key, stage }) {
    if (key !== "the_eyes_of_glouphrie") return;
    syncMachineState(player, stage);
    syncNumbers(player, stage);
    syncCreatures(player, stage);
  }

  function inCave(location) {
    return (
      location &&
      location.x >= CAVE_BOX.minX &&
      location.x <= CAVE_BOX.maxX &&
      location.y >= CAVE_BOX.minY &&
      location.y <= CAVE_BOX.maxY
    );
  }

  function repairMachine(event) {
    const { player } = event;
    const stage = quest.getStage(player);
    if (stage < STAGE_SABOTAGED) {
      player.sendMessage("The machine doesn't look like it needs repairing.");
      return;
    }
    if (stage >= STAGE_REPAIRED) {
      player.sendMessage("Oaknock's machine looks like it has already been repaired.");
      return;
    }
    if (player.getSkillManager().getMaxLevel(Skill.CONSTRUCTION) < CONSTRUCTION_REQUIREMENT) {
      player.sendMessage(`You need a Construction level of ${CONSTRUCTION_REQUIREMENT} to repair this machine.`);
      return;
    }
    // The first click only looks at the damage, whatever is carried.
    if (stage < STAGE_INSPECTED) {
      quest.setStage(player, STAGE_INSPECTED);
      playVariant(player, BRIMSTAIL_SPAWN_NPC_ID, TRANSCRIPT_INSPECT_BROKEN);
      return;
    }
    if (!hasRepairItems(player)) {
      playVariant(player, BRIMSTAIL_SPAWN_NPC_ID, TRANSCRIPT_INSPECT_BROKEN_AGAIN);
      return;
    }
    repair.start(player);
  }

  /** The repair's last tick; something dropped meanwhile leaves the machine as it was. */
  function finishRepair(player) {
    if (quest.getStage(player) !== STAGE_INSPECTED || !hasRepairItems(player)) return;
    for (const id of [OAK_LOGS_ITEM_ID, MAPLE_LOGS_ITEM_ID, MAGIC_GLUE_ITEM_ID]) player.getInventory().deleteNumber(id, 1);
    quest.setStage(player, STAGE_REPAIRED);
  }

  const MACHINE_LOOK_TEXT = "You look at the machine. It's an impressive piece of work, though it<br>"
    + "looks like it was made using a strange combination of materials.<br>"
    + "There seem to be two parts with apparently differing functions. It is<br>"
    + "made from maple and oak wood with crystal all stuck together with a<br>"
    + "strange glue. You have no idea how it works or what it does.";

  /** The machine before it is broken: a look, which counts once its box is continued. */
  function lookAtMachine(player) {
    const { ActionDialogue, DialogueChainBuilder, StatementDialogue } = api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder()
      .add(new StatementDialogue(0, MACHINE_LOOK_TEXT))
      .add(new ActionDialogue(1, { execute: () => {
        player.getPacketSender().sendInterfaceRemoval();
        if (quest.getStage(player) >= STAGE_STARTED) look(player, BIT_MACHINE_SEEN, VARBIT_MACHINE_SEEN);
      } })));
  }

  function unlockMachine(event) {
    const { player } = event;
    const stage = quest.getStage(player);
    if (stage < STAGE_SABOTAGED) {
      lookAtMachine(player);
      return;
    }
    if (stage < STAGE_REPAIRED) {
      playVariant(player, BRIMSTAIL_SPAWN_NPC_ID, TRANSCRIPT_NOT_OPERATIONAL);
      return;
    }
    if (stage >= STAGE_PANEL_UNLOCKED) {
      playVariant(player, BRIMSTAIL_SPAWN_NPC_ID, TRANSCRIPT_ALREADY_WORKING);
      return;
    }
    openMachinePanel(player, LOCK_INTERFACE);
  }

  function operateMachine(event) {
    const { player } = event;
    const stage = quest.getStage(player);
    if (stage < STAGE_PANEL_UNLOCKED) {
      playVariant(player, BRIMSTAIL_SPAWN_NPC_ID, TRANSCRIPT_NOT_OPERATIONAL);
      return;
    }
    if (stage >= STAGE_OPERATIONAL) {
      playVariant(player, BRIMSTAIL_SPAWN_NPC_ID, TRANSCRIPT_ALREADY_WORKING);
      return;
    }
    openMachinePanel(player, MACHINE_INTERFACE);
  }

  function useExchanger(event) {
    const { player } = event;
    if (quest.getStage(player) < STAGE_REPAIRED) {
      playVariant(player, BRIMSTAIL_SPAWN_NPC_ID, TRANSCRIPT_NOT_OPERATIONAL);
      return;
    }
    openMachinePanel(player, EXCHANGER_INTERFACE);
  }

  const SINGING_BOWL_INSPECT_TEXT = "This is a beautiful and elegant looking crystal bowl. It is clearly of<br>"
    + "elvish origin, and reminds you of a large crystal drinking glass.<br>"
    + "Every now and again you're sure you can hear the bowl resonate<br>"
    + "with sounds echoing around the cave, giving off a keening noise that<br>"
    + "makes you think for a moment that it's calling home.";

  function inspectBowl(event) {
    const { player, objectId } = event;
    if (objectId !== SINGING_BOWL_OBJECT_ID) return false;
    look(player, BIT_BOWL_SEEN, VARBIT_BOWL_SEEN);
    // RSProx rev 230 recording 310 t1460 and t1765: a mesbox, with live's line breaks.
    const { DialogueChainBuilder, StatementDialogue } = api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, SINGING_BOWL_INSPECT_TEXT)));
  }

  function routeBowlInspect(event) {
    if (event.objectId !== SINGING_BOWL_OBJECT_ID || event.clickType !== 1) return;
    const at = event.player.getLocation();
    const bowl = event.object?.getLocation?.();
    if (!bowl || at.getZ() !== bowl.getZ()) return;
    const distance = Math.max(Math.abs(at.getX() - bowl.getX()), Math.abs(at.getY() - bowl.getY()));
    event.destination = distance <= SINGING_BOWL_INSPECT_RANGE
      ? { x: at.getX(), y: at.getY(), z: at.getZ() }
      : SINGING_BOWL_INSPECT_RIM;
  }

  function singCrystal(event) {
    const { player, objectId } = event;
    if (objectId !== SINGING_BOWL_OBJECT_ID) return false;
    if (held(player, CRYSTAL_SAW_ITEM_ID)) {
      player.sendMessage("The bowl hums back at the crystal saw.");
      return;
    }
    if (!held(player, CRYSTAL_SAW_SEED_ITEM_ID)) {
      player.sendMessage("You have nothing to sing into the bowl.");
      return;
    }
    player.getInventory().deleteNumber(CRYSTAL_SAW_SEED_ITEM_ID, 1);
    player.getInventory().adds(CRYSTAL_SAW_ITEM_ID, 1);
    player.sendMessage("You sing to the crystal seed and it forms into a crystal saw.");
    api.emitCustomEvent("crystal-saw:made", { player });
  }

  function inspectPanel(event) {
    const { player, objectId, location } = event;
    if (objectId !== MACHINE_PANEL_OBJECT_ID || !inCave(location)) return false;
    playVariant(player, BRIMSTAIL_SPAWN_NPC_ID, TRANSCRIPT_PANEL);
  }

  // ==========================================================================
  // Items
  // ==========================================================================

  function liveDisc(player, selection) {
    if (!selection || !Number.isInteger(selection.id) || !Number.isInteger(selection.slot) ||
        selection.slot < 0 || selection.slot >= 28) return false;
    const item = player.getInventory().getItems()[selection.slot];
    return !!item && item.getId?.() === selection.id && item.getAmount?.() > 0 && DISC_VALUE_BY_ITEM.has(selection.id);
  }

  function renderPanel(player, state) {
    const sender = player.getPacketSender();
    // The discs alone, less those already in the machine; a cell stays put when its last disc goes in.
    const inventory = player.getInventory().getItems();
    const placed = [state.lock, ...state.groups.flat(), ...state.inputs];
    sender.sendInventory(DISC_INVENTORY, 28, state.side.map((slot) => {
      const item = inventory[slot];
      const amount = (item?.getAmount() ?? 0) - placed.filter((entry) => entry?.slot === slot).length;
      return DISC_VALUE_BY_ITEM.has(item?.getId()) && amount > 0 ? { id: item.getId(), amount } : null;
    }), DISC_SIDE_INTERFACE);
    sender.sendConfig(856, liveDisc(player, state.selected) ? state.selected.id : -1);
    if (state.group === EXCHANGER_INTERFACE) {
      sender.sendInventory(EXCHANGE_INPUT_INVENTORY, 3, state.inputs.map(({ id }) => ({ id, amount: 1 })), EXCHANGER_INTERFACE);
      sender.sendInventory(EXCHANGE_OUTPUT_INVENTORY, 4, state.offer.map((id) => ({ id, amount: 1 })), EXCHANGER_INTERFACE);
      sender.sendClientScript(EXCHANGE_INPUT_SCRIPT, ...[4, 5, 6].map((child) => (EXCHANGER_INTERFACE << 16) | child));
      sender.sendClientScript(EXCHANGE_OUTPUT_SCRIPT, ...[8, 9, 10, 11].map((child) => (EXCHANGER_INTERFACE << 16) | child));
      return;
    }
    sender.sendConfig(849, state.lock?.id ?? -1);
    const discs = [state.groups[0][0], state.groups[1][0], state.groups[1][1],
      state.groups[2][0], state.groups[2][1], state.groups[2][2]];
    for (let i = 0; i < 6; i++) sender.sendConfig(850 + i, discs[i]?.id ?? -1);
    sender.sendVarbit(2539, state.lock ? DISC_VALUE_BY_ITEM.get(state.lock.id) : 0);
    state.groups.forEach((group, i) => sender.sendVarbit(2540 + i,
      group.reduce((total, entry) => total + DISC_VALUE_BY_ITEM.get(entry.id), 0)));
  }

  function openMachinePanel(player, group) {
    // `side`: the inventory slot behind each cell of the side panel.
    const side = player.getInventory().getItems().flatMap((item, slot) => (DISC_VALUE_BY_ITEM.has(item?.getId?.()) ? [slot] : []));
    const state = { group, side, selected: null, lock: null, groups: [[], [], []], inputs: [], offer: [] };
    puzzleProgress.set(player, state);
    const sender = player.getPacketSender();
    const { Animation, Appearance } = api.core;
    player.performAnimation(new Animation(REACH_ANIMATION));
    if (group === MACHINE_INTERFACE) sender.sendSound(LEVER_SOUND, 1, 0);
    sender.sendVarbit(VARBIT_HAND, player.getAppearance().getLook()[Appearance.SKIN_COLOUR]);
    sender.sendClientScript(BACKGROUND_SCRIPT, ...(group === EXCHANGER_INTERFACE ? EXCHANGER_BACKGROUND : MACHINE_BACKGROUND));
    sender.sendInterface(group);
    sender.sendSubInterface(SIDE_MODAL_UID, DISC_SIDE_INTERFACE, 3);
    renderPanel(player, state);
    sender.sendClientScript(INVENTORY_INIT_SCRIPT, DISC_SIDE_UID, DISC_INVENTORY, 4, 7, 0, -1,
      "Use", "", "", "", "");
    sender.sendInterfaceFlagsRange(DISC_SIDE_UID, 0, 27, 2);
  }

  function clearPanel({ player, interfaceId }) {
    if ([EXCHANGER_INTERFACE, LOCK_INTERFACE, MACHINE_INTERFACE, DISC_SIDE_INTERFACE].includes(interfaceId)) {
      puzzleProgress.delete(player);
    }
  }

  function machineButton(event) {
    const { player, buttonId, slot, itemId } = event;
    const state = puzzleProgress.get(player);
    if (!state || player.getInterfaceId() !== state.group || event.action !== 1) return;
    const stage = quest.getStage(player);
    if ((state.group === EXCHANGER_INTERFACE && stage < STAGE_REPAIRED) ||
        (state.group === LOCK_INTERFACE && (stage < STAGE_REPAIRED || stage >= STAGE_PANEL_UNLOCKED)) ||
        (state.group === MACHINE_INTERFACE && stage !== STAGE_PANEL_UNLOCKED)) {
      event.handled = true;
      puzzleProgress.delete(player);
      player.getPacketSender().sendInterfaceRemoval();
      return;
    }
    const group = buttonId >>> 16, child = buttonId & 0xffff;
    if (buttonId === DISC_SIDE_UID) {
      event.handled = true;
      const selected = { slot: state.side[slot], id: itemId };
      if (!liveDisc(player, selected)) return;
      state.selected = selected;
      renderPanel(player, state);
      return;
    }
    if (group !== state.group) return;
    event.handled = true;
    if (group === EXCHANGER_INTERFACE) {
      exchangerButton(player, state, child);
      return;
    }
    if ((group === LOCK_INTERFACE && child === 13) || (group === MACHINE_INTERFACE && child === 42)) {
      player.getPacketSender().sendInterfaceRemoval();
      puzzleProgress.delete(player);
      return;
    }
    if (group === LOCK_INTERFACE && child === 8) {
      if (!liveDisc(player, state.selected)) return;
      state.lock = state.selected;
      state.selected = null;
      player.getPacketSender().sendSound(COIN_SOUND, 1, 0);
    } else if (group === LOCK_INTERFACE && child === 12) {
      if (!liveDisc(player, state.lock) || DISC_VALUE_BY_ITEM.get(state.lock.id) !== numbers(player)[0]) {
        playVariant(player, BRIMSTAIL_SPAWN_NPC_ID, TRANSCRIPT_WRONG_UNLOCK);
        return;
      }
      player.getInventory().deleteNumber(state.lock.id, 1);
      puzzleProgress.delete(player);
      player.getPacketSender().sendInterfaceRemoval();
      player.getPacketSender().sendSound(UNLOCK_SOUND, 1, 0);
      quest.setStage(player, STAGE_PANEL_UNLOCKED);
      playVariant(player, BRIMSTAIL_SPAWN_NPC_ID, TRANSCRIPT_UNLOCKED_PANEL);
      return;
    } else if (group === MACHINE_INTERFACE && child >= 24 && child <= 26) {
      if (!liveDisc(player, state.selected)) return;
      const index = child - 24;
      if (state.groups[index].length >= OPERATE_SLOTS[index] ||
          state.groups.flat().filter((entry) => entry.slot === state.selected.slot).length >=
            player.getInventory().getItems()[state.selected.slot].getAmount()) return;
      state.groups[index].push(state.selected);
      state.selected = null;
      player.getPacketSender().sendSound(COIN_SOUND, 1, 0);
    } else if (group === MACHINE_INTERFACE && child === 38) {
      state.groups = [[], [], []];
      state.selected = null;
    } else if (group === MACHINE_INTERFACE && [27, 28, 29, 39].includes(child)) {
      const entries = state.groups.flat();
      const reserved = new Map();
      for (const entry of entries) reserved.set(entry.slot, (reserved.get(entry.slot) ?? 0) + 1);
      if (state.groups.some((entries, i) => entries.length !== OPERATE_SLOTS[i] ||
          entries.reduce((total, entry) => total + DISC_VALUE_BY_ITEM.get(entry.id), 0) !== numbers(player)[i + 1]) ||
          entries.some((entry) => !liveDisc(player, entry)) ||
          [...reserved].some(([slot, count]) => player.getInventory().getItems()[slot].getAmount() < count)) {
        playVariant(player, BRIMSTAIL_SPAWN_NPC_ID, TRANSCRIPT_NOT_OPERATIONAL);
        return;
      }
      // Commit one replacement array. If setting the stage fails before it advances,
      // restore the original inventory; never undo payment after activation advances.
      const inventory = player.getInventory();
      const original = inventory.getItems();
      const replacement = original.slice();
      for (const [slot, count] of reserved) {
        const item = original[slot];
        replacement[slot] = item.getAmount() > count
          ? item.clone().setAmount(item.getAmount() - count) : new api.core.Item(-1, 0);
      }
      inventory.setItems(replacement);
      try {
        activateMachine(player);
        if (quest.getStage(player) < STAGE_OPERATIONAL) throw new Error("Machine activation did not advance the quest");
      } catch (error) {
        if (quest.getStage(player) < STAGE_OPERATIONAL) inventory.setItems(original);
        inventory.refreshItems();
        throw error;
      }
      puzzleProgress.delete(player);
      inventory.refreshItems();
      player.getPacketSender().sendInterfaceRemoval();
      player.getPacketSender().sendSound(UNLOCK_SOUND, 1, 0);
      return;
    }
    renderPanel(player, state);
  }

  function activateMachine(player) {
    if (quest.getStage(player) < STAGE_PANEL_UNLOCKED) return;
    quest.setStage(player, STAGE_OPERATIONAL);
    player.sendMessage(MACHINE_STARTS);
    player.getPacketSender().sendVarbit(VARBIT_EYEGLO_QUEST, PROGRESS_STARTING).sendVarbit(VARBIT_IZZIE, 0);
    activation.play(player);
  }

  function showIzzie(player) {
    player.getPacketSender().sendVarbit(VARBIT_IZZIE, 1);
  }

  /** The scene is over, seen or not: the discs are paid and the machine works from the moment it starts. */
  function machineStarted(player) {
    showIzzie(player);
    player.getPacketSender().sendVarbit(VARBIT_EYEGLO_QUEST, nativeProgress(quest.getStage(player), player));
  }

  /**
   * One Exchange press. Recordings 243/923400, 922103, 921319 and 923583 (180 presses, each
   * matching this): while more than 4 points remain, a value is drawn from those a disc has
   * between half the remaining points plus one (rounded up) and all of them, then one of that
   * value's discs; the last 1-4 points are always the same disc. The eyeglo_temp1 and
   * eyeglo_maxloops2 varps sent with each press trace these draws. An offer is at most four discs
   * and can be the input disc itself (243/923400 tick 1736: violet pentagon -> indigo square,
   * orange square, red triangle).
   */
  function exchangeOffer(inputs) {
    const random = api.core.Misc.getRandom;
    let remaining = inputs.reduce((sum, { id }) => sum + DISC_VALUE_BY_ITEM.get(id), 0);
    const offer = [];
    while (remaining > 4) {
      const low = Math.ceil(remaining / 2) + 1;
      const values = [...EXCHANGE_DISCS_BY_VALUE.keys()].filter((value) => value >= low && value <= remaining)
        .sort((a, b) => a - b);
      const value = values[random(values.length - 1)];
      const discs = EXCHANGE_DISCS_BY_VALUE.get(value);
      offer.push(discs[random(discs.length - 1)]);
      remaining -= value;
    }
    if (remaining > 0) offer.push(SMALL_EXCHANGE_DISCS[remaining]);
    return offer;
  }

  function exchangerButton(player, state, child) {
    if (child === 20) {
      player.getPacketSender().sendInterfaceRemoval();
      puzzleProgress.delete(player);
      return;
    }
    if (child === 14) {
      if (!liveDisc(player, state.selected) || state.inputs.length === 3 ||
          state.inputs.reduce((sum, { id }) => sum + DISC_VALUE_BY_ITEM.get(id), 0) + DISC_VALUE_BY_ITEM.get(state.selected.id) > 35 ||
          state.inputs.filter(({ slot }) => slot === state.selected.slot).length >=
            player.getInventory().getItems()[state.selected.slot].getAmount()) return;
      state.inputs.push(state.selected);
      state.selected = null;
      state.offer = [];
      player.getPacketSender().sendSound(COIN_SOUND, 1, 0);
    } else if (child === 15) {
      if (state.inputs.length) {
        player.sendMessage("The discs you put into the slot, clunk out into your hand.");
        player.getPacketSender().sendSound(COINS_OUT_SOUND, 1, 0);
      }
      state.inputs = [];
      state.offer = [];
      state.selected = null;
    } else if (child === 13) {
      if (!state.inputs.length) {
        playVariant(player, BRIMSTAIL_SPAWN_NPC_ID, TRANSCRIPT_EXCHANGER_NO_DISC);
        return;
      }
      player.sendMessage("You hear the machine make some whirring noises.");
      player.getPacketSender().sendSound(COIN_SOUND, 1, 0);
      state.offer = exchangeOffer(state.inputs);
    } else if (child === 17) {
      if (!state.offer.length || !state.inputs.length) return;
      const reserved = new Map();
      for (const entry of state.inputs) reserved.set(entry.slot, (reserved.get(entry.slot) ?? 0) + 1);
      const inventory = player.getInventory();
      if (state.inputs.some((entry) => !liveDisc(player, entry)) ||
          [...reserved].some(([slot, count]) => inventory.getItems()[slot].getAmount() < count)) return;
      // Plan the whole exchange off-player: a full bag or overflowing stack never loses payment.
      const next = new api.core.Inventory(player).setItems(inventory.getCopiedItems());
      for (const [slot, count] of reserved) {
        const item = next.getItems()[slot];
        if (item.getAmount() === count) next.setItem(slot, new api.core.Item(-1, 0));
        else item.setAmount(item.getAmount() - count);
      }
      for (const id of state.offer) {
        const item = new api.core.Item(id, 1);
        if (next.getAddableAmount(item) !== 1) {
          player.sendMessage("You need more inventory space for the exchange.");
          return;
        }
        next.add(item, false);
      }
      inventory.setItems(next.getItems());
      inventory.refreshItems();
      puzzleProgress.delete(player);
      player.getPacketSender().sendInterfaceRemoval();
      player.sendMessage("The discs shown in the window clunk out of the machine into your hands.");
      player.sendMessage("");
      player.getPacketSender().sendSound(COINS_OUT_SOUND, 1, 0);
      return;
    }
    renderPanel(player, state);
  }

  function handleItemOnObject(event) {
    const { player, itemId, objectId } = event;
    if (!DISC_VALUE_BY_ITEM.has(itemId)) return;
    if (objectId === MACHINE_MAP_OBJECT_ID) {
      event.handled = true;
      const stage = quest.getStage(player);
      if (stage < STAGE_PANEL_UNLOCKED) unlockMachine({ player, objectId });
      else if (stage < STAGE_OPERATIONAL) operateMachine({ player, objectId });
      else playVariant(player, BRIMSTAIL_SPAWN_NPC_ID, TRANSCRIPT_ALREADY_WORKING);
      return;
    }
    if (objectId === EXCHANGER_MAP_OBJECT_ID) {
      event.handled = true;
      useExchanger({ player });
    }
  }

  /** The product takes its ingredient's slot, once that is empty. */
  function intoSlot(inventory, slot, itemId) {
    if (inventory.getAmount(itemId) > 0 || (inventory.getItems()[slot]?.getId() ?? -1) > 0) {
      inventory.adds(itemId, 1);
      return;
    }
    inventory.setItem(slot, new api.core.Item(itemId, 1));
    inventory.refreshItems();
  }

  function handleItemOnItem(event) {
    const { player, usedItemId, usedWithItemId } = event;
    const ids = new Set([usedItemId, usedWithItemId]);
    if (ids.has(MUD_RUNE_ITEM_ID) && ids.has(PESTLE_AND_MORTAR_ITEM_ID)) {
      event.handled = true;
      // A rune taken from a larger stack frees no slot, and `adds` drops what has no room.
      const inventory = player.getInventory();
      if (inventory.getAddableAmount(new api.core.Item(GROUND_MUD_RUNES_ITEM_ID, 1)) < 1 && inventory.getAmount(MUD_RUNE_ITEM_ID) > 1) {
        inventory.full();
        return;
      }
      inventory.deleteNumber(MUD_RUNE_ITEM_ID, 1);
      intoSlot(inventory, usedItemId === MUD_RUNE_ITEM_ID ? event.usedItemSlot : event.usedWithItemSlot, GROUND_MUD_RUNES_ITEM_ID);
      player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, "You grind the mud runes into a powder.");
      player.performAnimation(new api.core.Animation(GRIND_ANIMATION));
      player.getPacketSender().sendSound(GRIND_SOUND, 1, 0);
      return;
    }
    if (ids.has(GROUND_MUD_RUNES_ITEM_ID) && ids.has(BUCKET_OF_SAP_ITEM_ID)) {
      event.handled = true;
      player.getInventory().deleteNumber(GROUND_MUD_RUNES_ITEM_ID, 1);
      player.getInventory().deleteNumber(BUCKET_OF_SAP_ITEM_ID, 1);
      intoSlot(player.getInventory(), usedItemId === BUCKET_OF_SAP_ITEM_ID ? event.usedItemSlot : event.usedWithItemSlot, MAGIC_GLUE_ITEM_ID);
      player.getPacketSender().sendSound(MIX_SOUND, 1, 0);
      playVariant(player, BRIMSTAIL_SPAWN_NPC_ID, TRANSCRIPT_MAKE_GLUE);
    }
  }

  // ==========================================================================
  // Spies
  // ==========================================================================

  /** Izzie turns evil with the machine, the other five with Brimstail's talk about them; a killed one is gone. */
  function syncCreatures(player, stage = quest.getStage(player)) {
    const spoken = hasBit(player, BIT_SPOKE_AFTER_ACTIVATION);
    creatures.sync(player, SPY_BITS.map((bit, index) => {
      if (stage < STAGE_OPERATIONAL) return CUTE;
      if (stage >= STAGE_SPIES_DEFEATED || hasBit(player, bit)) return GONE;
      return index === 0 || spoken ? EVIL : CUTE;
    }));
    player.getPacketSender().sendVarbit(VARBIT_ALL_REVEALED, stage >= STAGE_OPERATIONAL && spoken ? 1 : 0);
  }

  function handleNpcDeath({ npc, killer }) {
    if (!killer?.isPlayer?.() || !creatures.isEvilTo(killer, npc) || quest.getStage(killer) !== STAGE_OPERATIONAL) return;
    setBit(killer, SPY_BITS[creatures.indexOf(npc)]);
    syncCreatures(killer);
    const count = killCount(killer);
    if (count >= creatures.count) {
      quest.setStage(killer, STAGE_SPIES_DEFEATED);
      playVariant(killer, BRIMSTAIL_SPAWN_NPC_ID, TRANSCRIPT_ALL_SPIES_DEAD);
      return;
    }
    killer.sendMessage(`I've killed ${count} spying creatures so far, maybe there are more to find...`);
  }

  // ==========================================================================
  // Lifecycle
  // ==========================================================================

  function handleLogin({ player }) {
    refreshQuestList(player);
    syncMachineState(player);
    syncNumbers(player, quest.getStage(player));
    syncCreatures(player);
    player.getPacketSender().sendVarbit(VARBIT_BOWL_SEEN, hasBit(player, BIT_BOWL_SEEN) ? 1 : 0);
    player.getPacketSender().sendVarbit(VARBIT_MACHINE_SEEN, hasBit(player, BIT_MACHINE_SEEN) ? 1 : 0);
  }

  function handleLogout({ player }) {
    puzzleProgress.delete(player);
  }

  // eyeglo_quest as the recordings step it (docs/quests/eyes-of-glouphrie-stages.md); cache DB completes at 60.
  // The look around (2), and activation (36) and Brimstail's follow-up (40), share a durable stage plus saved flags.
  function nativeProgress(stage, player) {
    stage |= 0;
    if (stage === STAGE_STARTED && lookedAround(player)) return 2;
    if (stage === STAGE_SENT_TO_HAZELMERE && hasBit(player, BIT_MIND_LINKED)) return 9;
    if (stage === STAGE_OPERATIONAL && hasBit(player, BIT_SPOKE_AFTER_ACTIVATION)) return 40;
    const phases = [0, 1, 5, 15, 20, 20, 23, 25, 27, 30, 36, 50, 60];
    return phases[Math.max(0, Math.min(stage, STAGE_COMPLETE))];
  }

  quest = registerQuest(api, {
    key: "the_eyes_of_glouphrie",
    name: "The Eyes of Glouphrie",
    varpId: VARP_EYEGLO,
    varbitId: VARBIT_EYEGLO_QUEST,
    varbitValue: nativeProgress,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 2,
    xpRewards: [
      { skillId: Skill.MAGIC.getIndex(), amount: 12000, label: "Magic" },
      { skillId: Skill.RUNECRAFTING.getIndex(), amount: 6000, label: "Runecraft" },
      { skillId: Skill.WOODCUTTING.getIndex(), amount: 2500, label: "Woodcutting" },
      { skillId: Skill.CONSTRUCTION.getIndex(), amount: 250, label: "Construction" },
    ],
    rewardItemId: CRYSTAL_SAW_SEED_ITEM_ID,
    rewardItemLabel: "A Crystal Seed",
    // The scroll as four public rsprox.com recordings show it (docs/quests/eyes-of-glouphrie-scroll.md).
    scrollItemId: ItemIdentifiers.INDIGO_PENTAGON, // 9620
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    completionJingleId: COMPLETION_JINGLE,
    buildJournal,
    onReward: grantReward,
  });

  api.persistAttribute(BITS_ATTRIBUTE);
  api.persistAttribute(NUMBERS_ATTRIBUTE, 0);

  api.onNpcInteraction("Brimstail", { "Talk-to": talkToBrimstail });
  api.onNpcInteraction("King Narnode Shareen", { "Talk-to": talkToNarnode });
  api.onNpcDialogueVariant(selectHazelmereVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:line", countStory);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onCustomEvent("npc-dialogue:line", handleStageLine);
  api.onCustomEvent("npc-dialogue:line", handleMoreDiscs);
  api.onCustomEvent("npc-dialogue:line", setRecordedHead);
  api.onCustomEvent("npc-dialogue:line", handleBrimstailPageLine);
  api.onCustomEvent("npc-dialogue:line", handleStoryLine);
  api.onCustomEvent("npc-dialogue:line", colourThought);
  api.onCustomEvent("npc-dialogue:line", story.line);
  api.onCustomEvent("npc-dialogue:action", story.action);
  api.onCustomEvent("npc-dialogue:hook", handleHook);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:action", handleMindLink);
  api.onObjectInteraction("Oaknock's Machine", {
    Repair: repairMachine,
    Unlock: unlockMachine,
    Operate: operateMachine,
  });
  api.onObjectInteraction("Oaknock's machine", { Repair: repairMachine }); // the levers beside it, 17240
  api.onObjectInteraction("Oaknock's exchanger", { Use: useExchanger, Repair: repairMachine });
  api.onObjectInteraction("Singing bowl", { Inspect: inspectBowl, "Sing-crystal": singCrystal });
  api.onObjectRoute(routeBowlInspect);
  api.onObjectInteraction("Machine panel", { Inspect: inspectPanel });
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onInterfaceActionButton(PANEL_BUTTONS, machineButton);
  api.onCustomEvent("interface:closed", clearPanel);
  api.onItemOnItem(handleItemOnItem);
  api.onNpcDeath(handleNpcDeath);
  api.onCanAttack(creatures.onlyWhenEvil);
  api.onCustomEvent("combat:damage-apply", creatures.creditRebound);
  api.onServerStartup(creatures.inheritCombat);
  api.onCustomEvent("quest:stage-changed", handleQuestStageChanged);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
};
