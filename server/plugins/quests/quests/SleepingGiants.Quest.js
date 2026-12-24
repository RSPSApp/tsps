/**
 * Sleeping Giants. Evidence: docs/p2p-skilling-parity.md.
 *
 * rsprox captures: 105403 (revision 241) holds the whole quest and 105410 it from the repairs on; 105407, 106220 and
 * 106222 (revisions 241/242) hold the start and repairs; 96 (Leagues V, revision 227) is the older full playthrough.
 */

const { died, onTheWay } = require("../../world/Landing");

module.exports = function registerSleepingGiantsQuest(api) {
  const {
    ActionDialogue,
    Animation,
    Boundary,
    DialogueChainBuilder,
    EndDialogue,
    GraphicStatementDialogue,
    ItemStatementDialogue,
    PlayerDialogue,
    PrivateArea,
    StatementDialogue,
    Task,
    TaskManager,
    GameObject,
    ObjectManager,
    Equipment,
    ItemIdentifiers,
    Location,
    NpcIdentifiers,
    ObjectIdentifiers,
    Skill,
  } = api.core;
  const { questStartMessage, registerQuest, refreshQuestList, startTranscript } = require("../QuestRuntime");
  const { holdSceneClicks, setCutsceneInterface, standsIn } = require("../QuestScenes");
  /** Speech and message boxes as public rsprox.com recordings show them (docs/p2p-skilling-parity.md). */
  const chats = require("../RecordedChats")(require("../data/sleeping-giants-chats.json"), api.core.ChatTextLayout);

  const PAGE = "Sleeping Giants";
  const START_HOOK = "quest:sleeping-giants:start";

  const HILL_GIANT_NPC_ID = NpcIdentifiers.HILL_GIANT_12; // 11467, "Strike"
  /**
   * giants_foundry_kovac_multi_outside: the cache shows 11467 ("Strike") while the quest varbit is below 5 and
   * 11468 ("Kovac", Talk-to) from the accepted start until the cutscene. Nameless, so no generated identifier.
   */
  const SURFACE_KOVAC_NPC_ID = 11494;
  /** Captures see him walking over x 3360-3366, y 3146-3148. */
  const SURFACE_KOVAC_TILE = { x: 3363, y: 3147, z: 0 };
  const SURFACE_KOVAC_WANDER = 3;
  const KOVAC_NPC_ID = NpcIdentifiers.KOVAC; // 11468
  const KOVAC_NPC_IDS = new Set([
    NpcIdentifiers.KOVAC, // 11468
    NpcIdentifiers.KOVAC_2, // 11469
    NpcIdentifiers.KOVAC_3, // 11470
    NpcIdentifiers.KOVAC_4, // 11472
  ]);
  const DIALOGUE_NPC_ID = KOVAC_NPC_ID;
  const KOVAC_TILE = { x: 3368, y: 11483 };

  const TRIP_HAMMER_OBJECT_ID = ObjectIdentifiers.TRIP_HAMMER; // 44619, ops Use
  const GRINDSTONE_OBJECT_ID = ObjectIdentifiers.GRINDSTONE; // 44620, ops Use
  const POLISHING_WHEEL_OBJECT_ID = ObjectIdentifiers.POLISHING_WHEEL; // 44621, ops Use
  const LAVA_POOL_OBJECT_ID = ObjectIdentifiers.LAVA_POOL_3; // 44631, ops Heat-preform|Dunk-preform
  const WATERFALL_OBJECT_ID = ObjectIdentifiers.WATERFALL_9; // 44632, ops Cool-preform|Quench-preform
  const PILE_OF_BUCKETS_OBJECT_ID = ObjectIdentifiers.PILE_OF_BUCKETS; // 33309, ops Take-from
  const CAVE_OBJECT_ID = ObjectIdentifiers.CAVE_93; // 44635, ops Enter
  const EXIT_OBJECT_ID = ObjectIdentifiers.EXIT_21; // 44636, ops Exit
  /** giants_foundry_supply_box_multi: a nameless multiloc, so no generated identifier. */
  const SUPPLY_BOX_OBJECT_ID = 44779;
  /**
   * The chest on the bank chest's tile while the quest keeps the foundry the player's own (live
   * 13902 at 10-20, an instance there; rsprox captures 1001431 ticks 2445/2552, 1001436, 1001438):
   * giants_foundry_chest_cutscene (no options) through the introduction, then
   * giants_foundry_chest_quest, "Big chest" (Use, Inspect, Collect). From the commission (25) on
   * the player is back in the shared foundry with its Bank chest (44630).
   */
  const BIG_CHEST_OBJECT_ID = ObjectIdentifiers.BIG_CHEST_3; // 43866, ops Use|Inspect|Collect
  const CUTSCENE_CHEST_OBJECT_ID = ObjectIdentifiers.BIG_CHEST_4; // 44613, no ops

  /**
   * The workshop's other locs, as live adds them to its instance (rsprox capture 105403): the cutscene's have no
   * options (tick 2445), and from "We fix tools..." the quest's offer only Inspect or Search (tick 2552). The belt
   * systems stay the cutscene's still ones. [id, x, y, rotation]
   */
  const CUTSCENE_LOCS = [
    [44614, 3372, 11497, 2], // lava pool
    [44616, 3369, 11501, 0], // preform storage
    [44607, 3363, 11496, 3], // broken trip hammer
    [44608, 3361, 11491, 0], // broken grindstone
    [44609, 3362, 11484, 0], // broken polishing wheel
    [44606, 3361, 11494, 0], // belt system
    [44606, 3362, 11487, 0], // belt system
    [44611, 3373, 11488, 1], // crucible
    [44612, 3370, 11488, 1], // mould jig
    [CUTSCENE_CHEST_OBJECT_ID, 3375, 11493, 1],
    [44615, 3357, 11488, 3], // waterfall
    [44610, 3364, 11482, 2], // exit
    [44617, 3370, 11483, 0], // crate
  ];
  const INSPECT_LAVA_OBJECT_ID = 44601;
  const INSPECT_WATERFALL_OBJECT_ID = 44602;
  const INSPECT_STORAGE_OBJECT_ID = 44604;
  const INSPECT_CRATE_OBJECT_ID = 44605;
  const INSPECT_CRUCIBLE_OBJECT_ID = 43864;
  const INSPECT_JIG_OBJECT_ID = 43865;
  const QUEST_LOCS = [
    [INSPECT_LAVA_OBJECT_ID, 3372, 11497, 2],
    [INSPECT_STORAGE_OBJECT_ID, 3369, 11501, 0],
    [INSPECT_CRUCIBLE_OBJECT_ID, 3373, 11488, 1],
    [INSPECT_JIG_OBJECT_ID, 3370, 11488, 1],
    [BIG_CHEST_OBJECT_ID, 3375, 11493, 1],
    [INSPECT_WATERFALL_OBJECT_ID, 3357, 11488, 3],
    [EXIT_OBJECT_ID, 3364, 11482, 2],
    [INSPECT_CRATE_OBJECT_ID, 3370, 11483, 0],
  ];
  const INSPECT_VARIANT_BY_OBJECT = new Map([
    [INSPECT_LAVA_OBJECT_ID, "what-is-this-a-workshop-for-giants-inspecting-objects-lava-pool"],
    [INSPECT_WATERFALL_OBJECT_ID, "what-is-this-a-workshop-for-giants-inspecting-objects-waterfall"],
    [INSPECT_STORAGE_OBJECT_ID, "what-is-this-a-workshop-for-giants-inspecting-objects-preform-storage"],
    [INSPECT_CRATE_OBJECT_ID, "what-is-this-a-workshop-for-giants-inspecting-objects-crate"],
    [INSPECT_CRUCIBLE_OBJECT_ID, "what-is-this-a-workshop-for-giants-inspecting-objects-crucible"],
    [INSPECT_JIG_OBJECT_ID, "what-is-this-a-workshop-for-giants-inspecting-objects-mould-jig"],
  ]);

  /** The broken tools' multilocs (varbits 13904-13906: broken, then repaired with "Inspect"). [tool, multi, x, y, rotation] */
  const TOOL_MULTIS = [
    [TRIP_HAMMER_OBJECT_ID, 44773, 3363, 11496, 3],
    [GRINDSTONE_OBJECT_ID, 44774, 3361, 11491, 0],
    [POLISHING_WHEEL_OBJECT_ID, 44775, 3362, 11484, 0],
  ];
  /** Broken (43857/43860/43862), repaired (43858/43861/43863) and multiloc ids, by the working tool. */
  const REPAIR_OBJECT_IDS = new Map([
    [43857, TRIP_HAMMER_OBJECT_ID], [43858, TRIP_HAMMER_OBJECT_ID], [44773, TRIP_HAMMER_OBJECT_ID],
    [43860, GRINDSTONE_OBJECT_ID], [43861, GRINDSTONE_OBJECT_ID], [44774, GRINDSTONE_OBJECT_ID],
    [43862, POLISHING_WHEEL_OBJECT_ID], [43863, POLISHING_WHEEL_OBJECT_ID], [44775, POLISHING_WHEEL_OBJECT_ID],
  ]);

  const TOOL_OBJECT_IDS = new Set([
    TRIP_HAMMER_OBJECT_ID,
    GRINDSTONE_OBJECT_ID,
    POLISHING_WHEEL_OBJECT_ID,
  ]);
  const QUEST_OBJECT_IDS = new Set([
    TRIP_HAMMER_OBJECT_ID,
    GRINDSTONE_OBJECT_ID,
    POLISHING_WHEEL_OBJECT_ID,
    LAVA_POOL_OBJECT_ID,
    WATERFALL_OBJECT_ID,
    PILE_OF_BUCKETS_OBJECT_ID,
    CAVE_OBJECT_ID,
    EXIT_OBJECT_ID,
    SUPPLY_BOX_OBJECT_ID,
    BIG_CHEST_OBJECT_ID,
    ...INSPECT_VARIANT_BY_OBJECT.keys(),
  ]);

  const OAK_LOGS_ITEM_ID = ItemIdentifiers.OAK_LOGS; // 1521
  const WOOL_ITEM_ID = ItemIdentifiers.WOOL; // 1737 (a ball of wool will not do)
  const CHISEL_ITEM_ID = ItemIdentifiers.CHISEL; // 1755
  const PREFORM_ITEM_ID = ItemIdentifiers.PREFORM; // 27010
  const CRATE_TAKE_BOX_ITEMS = Object.freeze([ItemIdentifiers.BRONZE_BATTLEAXE, ItemIdentifiers.IRON_BAR]);
  const HAMMER_ITEM_IDS = new Set([
    ItemIdentifiers.HAMMER, // 2347
    ItemIdentifiers.IMCANDO_HAMMER, // 25644
  ]);
  const NAIL_ITEM_IDS = [
    ItemIdentifiers.STEEL_NAILS, // 1539
    ItemIdentifiers.BRONZE_NAILS, // 4819
    ItemIdentifiers.IRON_NAILS, // 4820
    ItemIdentifiers.BLACK_NAILS, // 4821
    ItemIdentifiers.MITHRIL_NAILS, // 4822
    ItemIdentifiers.ADAMANTITE_NAILS, // 4823
    ItemIdentifiers.RUNE_NAILS, // 4824
  ];
  const BUCKET_ITEM_ID = ItemIdentifiers.BUCKET; // 1925
  const BUCKET_OF_WATER_ITEM_ID = ItemIdentifiers.BUCKET_OF_WATER; // 1929

  /**
   * The supply crate's metal (rsprox recording 96): 20 items worth the crucible's 28 bars,
   * 16 bronze and 12 iron.
   */
  const CRATE_ITEMS = [
    [ItemIdentifiers.BRONZE_BAR, 8],
    [ItemIdentifiers.IRON_BAR, 6],
    [ItemIdentifiers.BRONZE_BATTLEAXE, 2],
    [ItemIdentifiers.IRON_LONGSWORD, 2],
    [ItemIdentifiers.BRONZE_PLATEBODY, 1],
    [ItemIdentifiers.IRON_PLATEBODY, 1],
  ];
  const CRATE_SLOTS_REQUIRED = CRATE_ITEMS.reduce((sum, [, amount]) => sum + amount, 0);
  /** The transcript's refusal (Ay3HYb, under jYd0Ih). */
  const CRATE_NO_ROOM_TEXT = "You will need 20 free inventory slots to take the items from the crate.";

  const MESSAGE = {
    NOT_INTERESTED: "The giant doesn't take any interest in you.",
    REQUIREMENTS: "You do not meet all of the requirements to start the Sleeping Giants quest.",
    NEED_CHISEL: "You will need a chisel to fully repair the grindstone.",
    BUCKET_TAKEN: "You take an empty bucket.",
    BUCKET_FILLED: "You fill the bucket from the waterfall.",
    NEED_PREFORM: "You need a giant sword preform equipped to use this tool.",
    SWORD_FINISHED: "Looks like the sword is finished. I should take it to Kovac.",
    PUT_DOWN: "Are you sure you want to put that down? It will vanish once Kovac is done teaching you.",
    TALK_FIRST: "Maybe I should talk with Kovac first before messing around with anything.",
    FINISH_FIRST: "I should finish helping Kovac before I try making another sword.",
    MOULD_DONE: "I've already finished setting up the mould. No need to change it again.",
    KEEP_METAL: "I don't think Kovac would want me to empty this right now.",
  };

  /**
   * Kovac's preform talk shows each tool's HUD icon beside a line after these two messages (graphic box 633,
   * sprites 4442-4444 at 64x64; rsprox capture 105410 ticks 5027-5040).
   */
  const PREFORM_ICON_BOXES = new Map([
    ["GWiukt", [
      [4442, "Use the preform on the trip hammer when your<br>completion tracker is over this icon's bar."],
      [4443, "Use the preform on the grindstone when your<br>completion tracker is over this icon's bar."],
      [4444, "Use the preform on the polishing wheel when your<br>completion tracker is over this icon's bar."],
    ]],
    ["bS7ITb", [
      [4442, "The trip hammer requires a high temperature to work<br>the preform."],
      [4443, "The grindstone requires a medium range temperature<br>to work the preform."],
      [4444, "The polishing wheel requires a low temperature range to<br>work the preform."],
    ]],
  ]);
  const PREFORM_VARIANT = "make-a-sword-after-picking-up-the-preform";

  const VARP_GIANTS_FOUNDRY = 3428; // "giants_foundry_main"
  const VARBIT_SLEEPING_GIANTS = 13902; // "sleeping_giants", bits 0-5
  const VARBIT_TUTORIAL = 13903; // "sleeping_giants_tutorial", bits 6-15
  const VARBIT_REPAIRED = { hammer: 13904, grind: 13905, polish: 13906 };
  /** 1 once Kovac has talked the player through the tool (the repair is offered), 2 once repaired. */
  const INSPECTED = 1;
  const REPAIRED = 2;
  /** The foundry's own varbits, as the Giants' Foundry plugin keeps them. */
  const VARBIT_METAL_FIRST = 13931; // bronze..rune counts, 13931-13936
  const VARBIT_PREFORM_QUALITY = 13939;
  const VARBIT_COMPLETION = 13949;
  const VARBIT_MOULD_STATE = 13914; // 2 poured, 3 cooled (Giants' Foundry)
  const VARBIT_COMMISSION_WORD_1 = 13907;
  const VARBIT_COMMISSION_WORD_2 = 13908;
  const MOULD_COOLED = 3;
  const MAX_COMPLETION = 1000;

  const STAGE_STARTED = 1;
  const STAGE_TOOLS_REPAIRED = 2;
  const STAGE_COMMISSION = 3;
  const STAGE_CRATE_LOOTED = 4;
  const STAGE_CRUCIBLE_FULL = 5;
  const STAGE_MOULD_SET = 6;
  const STAGE_POURED = 7;
  const STAGE_PREFORM_TAKEN = 9;
  const STAGE_HAMMERED = 10;
  const STAGE_GROUND = 11;
  const STAGE_POLISHED = 12;
  const STAGE_COMPLETE = 13;

  /** Where the introduction stands (the live quest varbit until the repairs): accepted, cutscene, repairing. */
  const INTRO_ACCEPTED = 5;
  const INTRO_CUTSCENE = 10;
  const INTRO_DONE = 15;

  /** What the client sees for a stage (live varbit 13902). */
  function liveStage(stage, player) {
    if (stage >= STAGE_COMPLETE) return 30;
    if (stage >= STAGE_COMMISSION) return 25;
    if (stage >= STAGE_TOOLS_REPAIRED) return hasBit(player, BIT_BRIEFED) ? 20 : 15;
    if (stage >= STAGE_STARTED) return Number(player.getAttribute(INTRO_ATTRIBUTE)) || INTRO_DONE;
    return 0;
  }

  const TUTORIAL = {
    COMMISSION: 10,
    CRATE_LOOTED: 15,
    FIRST_METAL: 20,
    CRUCIBLE_FULL: 25,
    MOULD_BRIEFED: 30,
    MOULD_SET: 35,
    MOULD_CHECKED: 40,
    POURED: 45,
    PREFORM_TAKEN: 50,
    SWORD_PASSED: 55,
    SWORD_KEPT: 60,
    HANDED_IN: 65,
  };

  /** The Flat Broad sword (commission words Broad 4 and Flat 3, enum 4372). */
  const TUTORIAL_COMMISSION = [3, 4];

  const BIT_TRIP_REPAIRED = 1;
  const BIT_GRIND_REPAIRED = 2;
  const BIT_POLISH_REPAIRED = 4;
  const BIT_BRIEFED = 8; // heard "all the tools repaired / make a sword"
  const BIT_MOULD_BRIEFED = 16; // heard "set up a mould"
  const BIT_CRATE_LOOTED = 32;
  const BIT_MOULD_CHECKED = 64; // Kovac looked over the mould
  const BIT_TRIP_INSPECTED = 128;
  const BIT_GRIND_INSPECTED = 256;
  const BIT_POLISH_INSPECTED = 512;

  const INTRO_ATTRIBUTE = "sleeping-giants:introduction";
  const BITS_ATTRIBUTE = "quest.sleeping_giants.bits";
  const TUTORIAL_ATTRIBUTE = "quest.sleeping_giants.tutorial";
  const OBOR_CHESTS_ATTRIBUTE = "giant-lairs:obor-chests-opened";

  /** Clicks that would route the player (or start an action) during the intro cutscene. */
  const SCENE_BLOCKED_INPUT = new Set([
    "move", "world_map_click", "npc_option", "object_option", "world_entity_option", "player_option", "ground_item_action",
    "item_on_player", "item_on_npc", "item_on_object", "item_on_ground", "spell_on_npc", "spell_on_player", "spell_on_object", "spell_on_ground",
  ]);

  const OP_1 = 1;
  const OP_2 = 2;

  /** rsprox: entering the cave lands the player here, and leaving it puts them outside it (captures 105403, 105406). */
  const FOUNDRY_LANDING_TILE = { x: 3366, y: 11483 };
  const SURFACE_RETURN_TILE = { x: 3361, y: 3148 };
  const FOUNDRY_BOUNDARY = new Boundary(3328, 3391, 11456, 11519, 0);
  /** 33309 is also the My Arm throne room's pile (2867,3934); only this one is ours. */
  const BUCKET_PILE_TILE = { x: 3361, y: 11483 };

  const FADE_UID = (161 << 16) | 1;
  const FADE_INTERFACE = 174;
  const FADE_SCRIPT = 948;
  const COMPLETION_JINGLE = 154;

  const REPAIR_VARIANT_BY_TOOL = new Map([
    [TRIP_HAMMER_OBJECT_ID, "what-is-this-a-workshop-for-giants-reparing-the-trip-hammer"],
    [GRINDSTONE_OBJECT_ID, "what-is-this-a-workshop-for-giants-reparing-the-grindstone"],
    [POLISHING_WHEEL_OBJECT_ID, "what-is-this-a-workshop-for-giants-reparing-the-polishing-wheel"],
  ]);
  /**
   * A repaired tool's "Inspect": its own variant, and (should the dialogue data not carry it yet) the part of the
   * repair talk it repeats, from the step with `from`.
   */
  const REINSPECT_BY_TOOL = new Map([
    [TRIP_HAMMER_OBJECT_ID, { variant: "what-is-this-a-workshop-for-giants-inspecting-the-repaired-trip-hammer", from: step => step.id === "Nt0txq" }],
    [GRINDSTONE_OBJECT_ID, { variant: "what-is-this-a-workshop-for-giants-inspecting-the-repaired-grindstone", from: step => step.id === "hpbLfE" }],
    [POLISHING_WHEEL_OBJECT_ID, { variant: "what-is-this-a-workshop-for-giants-inspecting-the-repaired-polishing-wheel", from: step => step.text === "Polishing sword impotan... important." }],
  ]);
  /** The last line before each tool's repair is offered. */
  const INSPECTION_END_LINES = new Map([
    ["Let me take a look and see if I can fix it.", TRIP_HAMMER_OBJECT_ID],
    ["Right... now we're agreed, I'll see what I can do to fix it.", GRINDSTONE_OBJECT_ID],
    ["Looks like it's lost its soft edge then.", POLISHING_WHEEL_OBJECT_ID],
  ]);
  const REPAIRED_LINE_BY_TOOL = new Map([
    [TRIP_HAMMER_OBJECT_ID, "Trip hammer..."],
    [GRINDSTONE_OBJECT_ID, "Grindstone..."],
    [POLISHING_WHEEL_OBJECT_ID, "Polishing wheel..."],
  ]);
  const REPAIR_BIT_BY_TOOL = new Map([
    [TRIP_HAMMER_OBJECT_ID, BIT_TRIP_REPAIRED],
    [GRINDSTONE_OBJECT_ID, BIT_GRIND_REPAIRED],
    [POLISHING_WHEEL_OBJECT_ID, BIT_POLISH_REPAIRED],
  ]);
  const INSPECTED_BIT_BY_TOOL = new Map([
    [TRIP_HAMMER_OBJECT_ID, BIT_TRIP_INSPECTED],
    [GRINDSTONE_OBJECT_ID, BIT_GRIND_INSPECTED],
    [POLISHING_WHEEL_OBJECT_ID, BIT_POLISH_INSPECTED],
  ]);
  const REPAIR_VARBIT_BY_TOOL = new Map([
    [TRIP_HAMMER_OBJECT_ID, VARBIT_REPAIRED.hammer],
    [GRINDSTONE_OBJECT_ID, VARBIT_REPAIRED.grind],
    [POLISHING_WHEEL_OBJECT_ID, VARBIT_REPAIRED.polish],
  ]);
  /**
   * The work after "Yes." (the same in every capture): animations by tick, the grindstone's sound, the tick the tool is
   * repaired and how long after it the next line comes.
   */
  const REPAIR_WORK_BY_TOOL = new Map([
    [TRIP_HAMMER_OBJECT_ID, { animations: [[1, 7197]], ticks: 5, lineDelay: 0 }],
    [GRINDSTONE_OBJECT_ID, { animations: [[3, 827], [7, 9442]], sound: { tick: 3, id: 2739, delay: 15 }, ticks: 12, lineDelay: 2 }],
    [POLISHING_WHEEL_OBJECT_ID, { animations: [[1, 1249], [4, 7197]], ticks: 8, lineDelay: 0 }],
  ]);

  /** Transient dialogue context (never persisted). */
  const repairTool = new WeakMap();
  const repairHadMaterials = new WeakMap();
  const pendingRepair = new WeakMap();
  const workshops = new WeakMap();
  const surfaceKovacs = new WeakMap();
  /** Players mid cave or cutscene transition, so a second click can't start another. */
  const transitions = new WeakSet();
  /** Players whose screen a fade has darkened, until the fade that brings the light back. */
  const dark = new WeakSet();

  let quest;

  // ==========================================================================
  // Persisted state helpers
  // ==========================================================================

  function bits(player) {
    return Number(player.getAttribute(BITS_ATTRIBUTE)) || 0;
  }

  function hasBit(player, bit) {
    return (bits(player) & bit) !== 0;
  }

  function setBit(player, bit) {
    player.setAttribute(BITS_ATTRIBUTE, bits(player) | bit);
  }

  function intro(player) {
    return Number(player.getAttribute(INTRO_ATTRIBUTE)) || 0;
  }

  function tutorial(player) {
    return Number(player.getAttribute(TUTORIAL_ATTRIBUTE)) || 0;
  }

  /** The tutorial varbit only moves forward. */
  function setTutorial(player, value) {
    if (tutorial(player) >= value) return;
    player.setAttribute(TUTORIAL_ATTRIBUTE, value);
    player.getPacketSender().sendVarbit(VARBIT_TUTORIAL, value);
  }

  function foundryVarbit(player, varbit) {
    return player.getPacketSender().getVarbit(varbit) || 0;
  }

  function crucibleTotal(player) {
    let total = 0;
    for (let metal = 0; metal < 6; metal++) total += foundryVarbit(player, VARBIT_METAL_FIRST + metal);
    return total;
  }

  function quality(player) {
    return foundryVarbit(player, VARBIT_PREFORM_QUALITY);
  }

  function wornPreform(player) {
    return player.getEquipment().get(Equipment.WEAPON_SLOT)?.getId?.() === PREFORM_ITEM_ID;
  }

  function held(player, itemId, amount = 1) {
    return player.getInventory().getAmount(itemId) >= amount;
  }

  function hasHammer(player) {
    for (const itemId of HAMMER_ITEM_IDS) if (held(player, itemId)) return true;
    return HAMMER_ITEM_IDS.has(player.getEquipment().get(Equipment.WEAPON_SLOT)?.getId?.());
  }

  function nails(player) {
    return NAIL_ITEM_IDS.reduce((sum, itemId) => sum + player.getInventory().getAmount(itemId), 0);
  }

  function removeNails(player, amount) {
    let remaining = amount;
    for (const itemId of NAIL_ITEM_IDS) {
      if (remaining <= 0) return;
      const have = player.getInventory().getAmount(itemId);
      const take = Math.min(have, remaining);
      if (take > 0) {
        player.getInventory().deleteNumber(itemId, take);
        remaining -= take;
      }
    }
  }

  function hasRepairMaterials(player, toolId) {
    if (toolId === TRIP_HAMMER_OBJECT_ID) {
      return held(player, OAK_LOGS_ITEM_ID) && nails(player) >= 5 && hasHammer(player);
    }
    if (toolId === GRINDSTONE_OBJECT_ID) {
      return held(player, CHISEL_ITEM_ID);
    }
    return held(player, OAK_LOGS_ITEM_ID, 2) && nails(player) >= 5
      && held(player, WOOL_ITEM_ID) && hasHammer(player);
  }

  function consumeRepairMaterials(player, toolId) {
    if (toolId === TRIP_HAMMER_OBJECT_ID) {
      player.getInventory().deleteNumber(OAK_LOGS_ITEM_ID, 1);
      removeNails(player, 5);
      return;
    }
    if (toolId === GRINDSTONE_OBJECT_ID) {
      return;
    }
    player.getInventory().deleteNumber(OAK_LOGS_ITEM_ID, 2);
    removeNails(player, 5);
    player.getInventory().deleteNumber(WOOL_ITEM_ID, 1);
  }

  function repairValue(player, toolId) {
    if (hasBit(player, REPAIR_BIT_BY_TOOL.get(toolId))) return REPAIRED;
    return hasBit(player, INSPECTED_BIT_BY_TOOL.get(toolId)) ? INSPECTED : 0;
  }

  function markInspected(player, toolId) {
    setBit(player, INSPECTED_BIT_BY_TOOL.get(toolId));
    player.getPacketSender().sendVarbit(REPAIR_VARBIT_BY_TOOL.get(toolId), repairValue(player, toolId));
  }

  function markRepaired(player, toolId) {
    setBit(player, REPAIR_BIT_BY_TOOL.get(toolId));
    player.getPacketSender().sendVarbit(REPAIR_VARBIT_BY_TOOL.get(toolId), REPAIRED);
    if (allRepaired(player)) quest.setStage(player, STAGE_TOOLS_REPAIRED);
  }

  function allRepaired(player) {
    return hasBit(player, BIT_TRIP_REPAIRED)
      && hasBit(player, BIT_GRIND_REPAIRED)
      && hasBit(player, BIT_POLISH_REPAIRED);
  }

  function resetProgress(player) {
    player.setAttribute(BITS_ATTRIBUTE, 0);
    player.setAttribute(TUTORIAL_ATTRIBUTE, 0);
    player.setAttribute(INTRO_ATTRIBUTE, INTRO_ACCEPTED);
  }

  function later(key, ticks, callback) {
    class SleepingTask extends Task { constructor() { super(ticks, key, false); } execute() { this.stop(); callback(); } }
    TaskManager.submit(new SleepingTask());
  }

  /** A step of the player's own workshop, for as long as they are alive and in it. */
  function workshopStep(workshop, ticks, callback) {
    later(workshop, ticks, () => {
      if (!died(workshop.owner) && standsIn(workshop, workshop.owner)) callback();
    });
  }

  function controls(player, active) {
    player.getMovementQueue().setBlockMovement(active); player.setUntargetable(active);
    player.getPacketSender().sendVarbit(6719, active ? 2 : 0).sendVarbit(12393, active ? 1 : 0);
  }

  function camera(player, move, look) {
    const sender = player.getPacketSender();
    if (move) sender.sendCameraMoveTo(...move.slice(0, 3), { rate: move[3], rate2: move[4] });
    if (look) sender.sendCameraLookAt(...look.slice(0, 3), { rate: look[3], rate2: look[4] });
  }

  /** Fade overlay 174 with script 948; faded back in, it closes two ticks later (as captured). */
  function fade(player, out) {
    if (player.isRegistered?.() === false) return;
    if (out) dark.add(player);
    else dark.delete(player);
    player.getPacketSender().sendSubInterface(FADE_UID, FADE_INTERFACE, 1).sendClientScript(FADE_SCRIPT, out ? [0, 255, 0, 0, 50] : [0, 0, 0, 255, 50]);
    if (!out) later({}, 2, () => { if (!dark.has(player)) player.getPacketSender().closeSubInterface(FADE_UID); });
  }

  /** Gives the light back to a player whose scene ended in the dark. */
  function lighten(player) {
    if (dark.has(player)) fade(player, false);
  }

  /** Plays one of the quest page's talks, its lines boxed as recorded; `select` narrows it to the steps that apply. */
  function converse(player, npcId, variant, select = (steps) => steps) {
    return startTranscript(api, player, npcId, PAGE, variant, (steps) => chats.boxed(select(steps)));
  }

  function say(player, ...dialogues) {
    const chain = new DialogueChainBuilder();
    chain.add(...dialogues.map((dialogue, index) => dialogue(index)), new EndDialogue(dialogues.length));
    player.getDialogueManager().startDialogues(chain);
  }

  const statement = (text) => (index) => new StatementDialogue(index, text);
  const playerLine = (text) => (index) => new PlayerDialogue(index, text);

  class SleepingWorkshop extends PrivateArea {
    constructor(player) { super([FOUNDRY_BOUNDARY]); this.owner = player; this.scene = false; }
    canAttack() { return false; }
    canTeleport() { return this.scene ? false : null; }
    process(mobile) { if (mobile === this.owner) api.emitCustomEvent("giants-foundry:process", { player: mobile }); }
    postLeave(mobile, logout) {
      if (mobile === this.owner) {
        workshops.delete(mobile); TaskManager.cancelTasks(this); pendingRepair.delete(mobile);
        api.emitCustomEvent("giants-foundry:leave", { player: mobile });
        if (this.scene) {
          this.scene = false; setCutsceneInterface(mobile, false);
          mobile.getDialogueManager().reset(); mobile.getPacketSender().sendInterfaceRemoval?.();
        }
        controls(mobile, false); mobile.setForceMovement(null); mobile.performAnimation(new Animation(-1)); mobile.getPacketSender().sendCameraReset();
        if (!transitions.has(mobile)) lighten(mobile); // a transition brings its own light back
      }
      super.postLeave(mobile, logout);
    }
  }

  function placeLoc(workshop, id, x, y, rotation) {
    ObjectManager.register(new GameObject(id, new Location(x, y, 0), 10, rotation, workshop), true);
  }

  /**
   * The workshop's locs: the cutscene's while the introduction plays, then the quest's inspect-only ones and the
   * tools' multilocs. Keyed on the running scene, not the saved intro attribute.
   */
  function placeLocs(workshop) {
    if (workshop.scene) {
      for (const [id, x, y, rotation] of CUTSCENE_LOCS) placeLoc(workshop, id, x, y, rotation);
      return;
    }
    for (const [id, x, y, rotation] of QUEST_LOCS) placeLoc(workshop, id, x, y, rotation);
    for (const [, id, x, y, rotation] of TOOL_MULTIS) placeLoc(workshop, id, x, y, rotation);
  }

  function enterWorkshop(player, { scene = false } = {}) {
    let workshop = workshops.get(player);
    if (workshop && !workshop.isDestroyed()) return workshop;
    workshop = new SleepingWorkshop(player); workshop.scene = scene; workshops.set(player, workshop); workshop.enter(player);
    workshop.kovac = api.spawnNpc({ id: KOVAC_NPC_ID, ...KOVAC_TILE, z: 0, wanderRadius: 0, owner: player, ownerOnly: true });
    if (workshop.kovac) workshop.add(workshop.kovac);
    placeLocs(workshop);
    return workshop;
  }

  /**
   * Kovac waits on the plateau until the intro walks him into the foundry with the player: his copy belongs to the
   * player, shows as the Hill Giant or (once the player has agreed to help) as Kovac by the cache's own multi, and
   * goes with the cutscene (issue 4270).
   */
  function syncSurfaceKovac(player) {
    if (!player) return;
    const stage = quest.getStage(player);
    const waiting = stage === 0 || (stage === STAGE_STARTED && intro(player) === INTRO_ACCEPTED);
    const npc = surfaceKovacs.get(player);
    if (waiting && !npc) {
      const spawned = api.spawnNpc({ id: SURFACE_KOVAC_NPC_ID, ...SURFACE_KOVAC_TILE, wanderRadius: SURFACE_KOVAC_WANDER, owner: player, ownerOnly: true });
      if (spawned) surfaceKovacs.set(player, spawned);
    } else if (!waiting && npc) {
      api.removeNpc(npc);
      surfaceKovacs.delete(player);
    }
  }

  function clearSurfaceKovac(player) {
    const npc = player ? surfaceKovacs.get(player) : null;
    if (!npc) return;
    api.removeNpc(npc);
    surfaceKovacs.delete(player);
  }

  /**
   * The cutscene walks the player tile by tile at walking speed, as the server does in
   * rsprox recording 96 (one HighResolutionMovement step per tick). Every tick a task sends the
   * player one tile on, before the player's movement runs, so a click's interaction_stop (which
   * clears the queue at the start of the turn) cannot cost a step. The player's own routing
   * clicks are dropped (blockSceneInput) and the queue is blocked again on arrival.
   */
  class SceneWalkTask extends Task {
    constructor(workshop, player, target, walk) { super(1, workshop, false); this.workshop = workshop; this.player = player; this.target = target; this.walk = walk; this.ticks = 0; }
    execute() {
      const { workshop, player, target } = this;
      if (workshop.walkId !== this.walk || !workshop.scene || died(player)) { this.stop(); return; }
      if (++this.ticks > 12 || !stepTowards(player, target)) { // a blocked tile must not hold the scene forever
        this.stop();
        if (workshop.walkId === this.walk) workshop.target = null;
      }
    }
  }

  /** Queues the next tile of a straight walk; false once the player is on the target. */
  function stepTowards(player, target) {
    const queue = player.getMovementQueue(), at = player.getLocation();
    const dx = Math.sign(target.x - at.getX()), dy = Math.sign(target.y - at.getY());
    if (dx === 0 && dy === 0) { queue.setBlockMovement(true); return false; }
    queue.setBlockMovement(false);
    queue.requestWalk(new Location(at.getX() + dx, at.getY() + dy, 0), false);
    return true;
  }

  function sceneWalk(player, x, y) {
    const workshop = workshops.get(player);
    if (!workshop) return;
    const walk = workshop.walkId = (workshop.walkId || 0) + 1;
    workshop.target = { x, y };
    if (stepTowards(player, workshop.target)) TaskManager.submit(new SceneWalkTask(workshop, player, workshop.target, walk));
    else workshop.target = null;
  }

  /**
   * The client's interaction_stop (sent before a walk click) clears the queue at the start of the
   * turn, after this tick's step was queued and before the player's movement runs: queue it again.
   */
  function resumeSceneWalk({ player }) {
    const workshop = workshops.get(player);
    if (workshop?.scene && workshop.target && !died(player)) stepTowards(player, workshop.target);
  }

  /** While the introduction plays or a fade is under way: a line closed there left the player held until a relog. */
  const inScene = (player) => workshops.get(player)?.scene === true || transitions.has(player);

  function blockSceneInput(event) {
    if ((workshops.get(event.player)?.scene || transitions.has(event.player)) && SCENE_BLOCKED_INPUT.has(event.packet.type)) event.handled = true;
  }

  /**
   * Keyboard movement would take the player over from the scripted walk. Plugins register in path
   * order, so this quest hears the packet before FreeMovement (plugins/world) does.
   */
  function blockSceneKeyboard({ player, packet }) {
    if (workshops.get(player)?.scene || transitions.has(player)) packet.active = false;
  }

  /**
   * The follow into the cave (rsprox capture 105403): an empty held chatbox and the fade out, the cutscene two ticks
   * later and the fade back in two ticks after that. A player who died or was moved meanwhile stays where they are and
   * gets the light and the controls back, the chat closed; the steps have a key of their own, so cancelling the
   * player's tasks cannot leave them in the dark.
   */
  function startIntroduction(player) {
    if (transitions.has(player)) return;
    transitions.add(player);
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new ActionDialogue(0, { execute: () => StatementDialogue.send(player, "", false) }, true)));
    controls(player, true);
    fade(player, true);
    const following = onTheWay(player);
    later({}, 2, () => {
      transitions.delete(player);
      if (player.isRegistered?.() === false) return;
      if (following()) {
        workshopIntroduction(player);
        return;
      }
      player.getDialogueManager().reset(); player.getPacketSender().sendInterfaceRemoval?.();
      controls(player, false);
      lighten(player);
    });
  }

  function workshopIntroduction(player) {
    workshops.get(player)?.leave(player, false);
    player.setAttribute(INTRO_ATTRIBUTE, INTRO_CUTSCENE); quest.setStage(player, STAGE_STARTED); syncSurfaceKovac(player);
    const workshop = enterWorkshop(player, { scene: true });
    workshop.kovac?.setNpcTransformationId(NpcIdentifiers.KOVAC_2);
    workshop.kovac?.setPositionToFace?.(new Location(KOVAC_TILE.x, KOVAC_TILE.y - 1, 0));
    player.getDialogueManager().reset(); controls(player, true); setCutsceneInterface(player, true);
    player.moveTo(new Location(FOUNDRY_LANDING_TILE.x, FOUNDRY_LANDING_TILE.y, 0));
    workshopStep(workshop, 3, () => sceneWalk(player, 3367, 11484));
    workshopStep(workshop, 4, () => sceneWalk(player, 3367, 11489));
    workshopStep(workshop, 1, () => camera(player, [3367, 11487, 500, 232, 232], [3367, 11479, 300, 232, 232]));
    workshopStep(workshop, 2, () => { camera(player, [3367, 11492, 500, 4, 4], [3367, 11484, 280, 3, 3]); fade(player, false); });
    workshopStep(workshop, 7, () => camera(player, [3369, 11477, 700, 4, 4], [3364, 11493, 300, 4, 4]));
    workshopStep(workshop, 15, () => { camera(player, [3384, 11490, 700, 4, 4], [3364, 11491, 400, 4, 4]); player.performAnimation(new Animation(857)); });
    workshopStep(workshop, 23, () => { camera(player, [3380, 11504, 900, 4, 4], [3366, 11489, 400, 2, 2]); player.performAnimation(new Animation(857)); });
    workshopStep(workshop, 31, () => converse(player, DIALOGUE_NPC_ID, "starting-out-talking-to-kovac", steps => {
      const yes = acceptedSteps(steps);
      return yes.slice(yes.findIndex(step => step.id === "Y4oYGg") + 1);
    }));
  }

  function acceptedSteps(steps) {
    return steps.find(step => step.type === "choice").options.find(option => option.text === "Yes.").steps;
  }

  /** After "We fix tools..." (capture 105403): fade out a tick later, the workshop back two ticks on, then fade in. */
  function endIntroduction(player) {
    const workshop = workshops.get(player);
    if (!workshop) return;
    workshopStep(workshop, 1, () => fade(player, true));
    workshopStep(workshop, 3, () => {
      workshop.scene = false;
      workshop.kovac?.setNpcTransformationId(NpcIdentifiers.KOVAC);
      workshop.kovac?.setPositionToFace?.(new Location(KOVAC_TILE.x, KOVAC_TILE.y + 1, 0));
      placeLocs(workshop);
      setCutsceneInterface(player, false);
      controls(player, false); player.getPacketSender().sendCameraReset();
    });
    workshopStep(workshop, 4, () => { player.getDialogueManager().reset(); player.getPacketSender().sendInterfaceRemoval?.(); fade(player, false); });
  }

  /**
   * "...then we can start." (capture 105403): the screen fades as the line shows, and two ticks later the player is in
   * the shared foundry, standing where they were.
   */
  function leaveForCommission(player) {
    const workshop = workshops.get(player);
    quest.setStage(player, STAGE_COMMISSION);
    if (!workshop) return;
    transitions.add(player);
    fade(player, true);
    const steps = {}, inside = () => workshops.get(player) === workshop;
    later(steps, 1, () => { if (inside()) player.getPacketSender().sendVarbit(6719, 2); });
    later(steps, 2, () => { if (inside()) workshop.leave(player, false); });
    later(steps, 3, () => {
      transitions.delete(player);
      if (player.isRegistered?.() === false) return;
      player.getDialogueManager().reset();
      player.getPacketSender().sendInterfaceRemoval?.();
      lighten(player);
    });
  }

  /**
   * The cave and its exit (captures 105403 and 105406): with the last step on tick S the fade out is on S+2, the move on
   * S+4 and the fade back in on S+5. This runs the tick after that step, so each delay is one shorter.
   */
  function passThrough(player, move) {
    if (transitions.has(player)) return;
    transitions.add(player);
    player.getMovementQueue().setBlockMovement(true);
    const from = player.getLocation().clone();
    const steps = {};
    // Logged out, died, or moved by something else meanwhile (a teleport): neither darkened nor pulled through.
    const there = () => player.isRegistered?.() !== false && !died(player) && player.getLocation().equals(from);
    later(steps, 1, () => { if (there()) fade(player, true); });
    later(steps, 3, () => {
      player.getMovementQueue().setBlockMovement(false);
      if (there()) move();
    });
    later(steps, 4, () => { transitions.delete(player); lighten(player); });
  }

  /** Which tool a dialogue-line repair is waiting for. */
  function repairLineStarts(player, text) {
    const repair = pendingRepair.get(player);
    return repair && ["That looks like it'll do the trick. What do you think?", "Well that required a bit of elbow grease. It should be good to go now.", "Not my finest work, but I think it will do."].includes(text) ? repair : null;
  }

  function handleDialogueLine(event) {
    if (!KOVAC_NPC_IDS.has(event.npcId) && event.npcId !== HILL_GIANT_NPC_ID) return;
    const { player, text } = event;
    chats.speak(event);
    if (text === "Kovac agree. Ready to make sword?") event.before = () => { setBit(player, BIT_BRIEFED); quest.setStage(player, STAGE_TOOLS_REPAIRED); };
    if (text === "then we can start.") event.before = () => leaveForCommission(player);
    if (text === "Kovac need a Flat Broad sword.") event.before = () => startTutorialSword(player);
    if (["Remember, we need a Flat Broad sword.", "Look for ones that match Flat and Broad."].includes(text)
      && event.pages?.some(({ page }) => page === PAGE)) {
      event.before = () => recoverTutorialCommission(player);
    }
    if (text === "Load metals into crucible until it looks full.") event.before = () => setTutorial(player, TUTORIAL.COMMISSION);
    if (text === "a forte, a blade and a tip.") event.before = () => { setBit(player, BIT_MOULD_BRIEFED); setTutorial(player, TUTORIAL.MOULD_BRIEFED); };
    if (text === "Well done little one. We are ready.") event.before = () => { setBit(player, BIT_MOULD_CHECKED); setTutorial(player, TUTORIAL.MOULD_CHECKED); };

    if (text === "Woah... What is this place?" && workshops.get(player)?.scene) event.after = () => {
      const workshop = workshops.get(player); player.getDialogueManager().reset();
      camera(player, [3371, 11493, 700, 232, 232], [3368, 11486, 400, 232, 232]);
      sceneWalk(player, 3367, 11485);
      workshopStep(workshop, 2, () => converse(player, DIALOGUE_NPC_ID, "starting-out-talking-to-kovac", steps => {
        const yes = acceptedSteps(steps);
        return yes.slice(yes.findIndex(step => step.player === "Did you build this?"));
      }));
    };
    if (text === "We fix tools...") {
      event.before = () => { player.setAttribute(INTRO_ATTRIBUTE, INTRO_DONE); quest.setStage(player, STAGE_STARTED); };
      event.after = () => endIntroduction(player);
    }
    const inspected = INSPECTION_END_LINES.get(text);
    if (inspected !== undefined && repairTool.get(player) === inspected) event.after = () => {
      markInspected(player, inspected);
      if (inspected === GRINDSTONE_OBJECT_ID && !hasRepairMaterials(player, inspected)) needChisel(player);
    };
    const repair = repairLineStarts(player, text);
    if (repair) event.before = () => performRepair(player, repair);
    if (text === "Kovac take care of it.") event.before = () => {
      api.emitCustomEvent("giants-foundry:discard-preform", { player });
      setTutorial(player, TUTORIAL.SWORD_KEPT);
    };
  }

  function needChisel(player) {
    repairTool.delete(player);
    say(player, (index) => new ItemStatementDialogue(index, CHISEL_ITEM_ID, MESSAGE.NEED_CHISEL));
  }

  function performRepair(player, toolId) {
    pendingRepair.delete(player); player.getDialogueManager().reset();
    if (!hasRepairMaterials(player, toolId)) {
      if (toolId === GRINDSTONE_OBJECT_ID) needChisel(player);
      else player.sendMessage("You do not have the materials to repair this tool.");
      return;
    }
    const workshop = enterWorkshop(player); controls(player, true);
    const work = REPAIR_WORK_BY_TOOL.get(toolId);
    for (const [tick, animation] of work.animations) workshopStep(workshop, tick, () => player.performAnimation(new Animation(animation)));
    if (work.sound) workshopStep(workshop, work.sound.tick, () => player.getPacketSender().sendSound?.(work.sound.id, 1, work.sound.delay));
    workshopStep(workshop, work.ticks, () => {
      if (!hasRepairMaterials(player, toolId)) { controls(player, false); return; }
      consumeRepairMaterials(player, toolId); markRepaired(player, toolId);
      controls(player, false); player.performAnimation(new Animation(-1));
      const finish = () => converse(player, DIALOGUE_NPC_ID, REPAIR_VARIANT_BY_TOOL.get(toolId), steps => acceptedSteps(steps).slice(1));
      if (work.lineDelay) workshopStep(workshop, work.lineDelay, finish);
      else finish();
    });
  }

  function handlePlayerGone({ player }) { clearSurfaceKovac(player); transitions.delete(player); workshops.get(player)?.leave(player, true); }
  /** A death only leaves the foundry: Kovac waits on the plateau until the cutscene, so an accepted player can retry. */
  function handlePlayerDeath({ player }) { transitions.delete(player); workshops.get(player)?.leave(player, true); }

  function answerToolCheck(event) {
    if (quest.getStage(event.player) < STAGE_PREFORM_TAKEN || quest.isComplete(event.player)) return;
    if (event.rightTool && event.rightTemperature) return;
    const player = event.player;
    let variant;
    if (!event.rightTool) {
      variant = event.requiredTool === 0 ? "make-a-sword-using-a-preform-that-has-not-been-completely-hammered-on-the-grindstone-or-polishing-wheel" : event.requiredTool === 1 ? "make-a-sword-using-a-preform-on-the-trip-hammer-after-its-been-hammered-enough" : "make-a-sword-using-a-preform-on-the-grindstone-after-its-been-ground-enough";
    } else {
      const tool = ["trip-hammer", "grindstone", "polishing-wheel"][event.tool];
      variant = `make-a-sword-using-a-preform-that-is-too-${event.temperature < event.minimum ? "cold" : "hot"}-on-the-${tool}`;
    }
    event.stop = true; startKovacVariant(player, variant);
  }

  // ==========================================================================
  // The tutorial sword, made on the Giants' Foundry
  // ==========================================================================

  function startTutorialSword(player) {
    quest.setStage(player, Math.max(STAGE_COMMISSION, quest.getStage(player)));
    setTutorial(player, 5);
    api.emitCustomEvent("giants-foundry:start-commission", { player, words: TUTORIAL_COMMISSION, tutorial: true });
  }

  /** The crate can be taken before the separate commission talk. Kovac's reminder repairs that missed handoff. */
  function recoverTutorialCommission(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE_COMMISSION || stage > STAGE_CRUCIBLE_FULL || wornPreform(player)
      || foundryVarbit(player, VARBIT_MOULD_STATE) >= 2) return;
    if (foundryVarbit(player, VARBIT_COMMISSION_WORD_1) !== 0
      || foundryVarbit(player, VARBIT_COMMISSION_WORD_2) !== 0) return;
    // The existing commission listener only seeds the words/timer; it does not clear metal, moulds or work.
    // startTutorialSword keeps the stage and tutorial counters monotonic.
    startTutorialSword(player);
  }

  /**
   * The jig is set up once Kovac has explained it, and once only: with the quest's sword out of it the player leaves it
   * alone (rsprox.com e2b1ce33d10a46608d2da41bf4d7620c tick 1991).
   */
  function answerMouldAccess(request) {
    const { player } = request;
    if (!quest.isStarted(player) || quest.isComplete(player)) return;
    if (tutorial(player) < TUTORIAL.MOULD_BRIEFED) request.allowed = false;
    else if (tutorial(player) >= TUTORIAL.POURED) request.refusal = MESSAGE.MOULD_DONE;
    request.expression = chats.playerHead(request.refusal ?? MESSAGE.TALK_FIRST);
  }

  function answerAccess(request) {
    if (request.player && quest.getStage(request.player) >= STAGE_COMMISSION) request.allowed = true;
  }

  /**
   * What the crucible refuses while the quest runs: metal before the crate is searched, a second pour while the
   * tutorial preform is out, and emptying it (rsprox capture 105403 ticks 3309, 3595, 3897).
   */
  function answerCrucible(request) {
    const { player, action } = request;
    if (!quest.isStarted(player) || quest.isComplete(player)) return;
    if (action === "empty") request.refusal = MESSAGE.KEEP_METAL;
    else if (tutorial(player) < TUTORIAL.CRATE_LOOTED) request.refusal = MESSAGE.TALK_FIRST;
    else if (tutorial(player) >= TUTORIAL.POURED) request.refusal = MESSAGE.FINISH_FIRST;
    request.expression = chats.playerHead(request.refusal);
  }

  /** The foundry's steps move the quest along. */
  function handleFoundryStep({ player, step }) {
    const stage = quest.getStage(player);
    if (stage < STAGE_COMMISSION || stage >= STAGE_COMPLETE) return;
    switch (step) {
      case "metal-added":
        setTutorial(player, TUTORIAL.FIRST_METAL);
        return;
      case "crucible-full":
        if (stage < STAGE_CRUCIBLE_FULL) quest.setStage(player, STAGE_CRUCIBLE_FULL);
        setTutorial(player, TUTORIAL.CRUCIBLE_FULL);
        return;
      case "mould-set":
        if (stage < STAGE_MOULD_SET) quest.setStage(player, STAGE_MOULD_SET);
        setTutorial(player, TUTORIAL.MOULD_SET);
        return;
      case "poured":
        if (stage < STAGE_POURED) quest.setStage(player, STAGE_POURED);
        setTutorial(player, TUTORIAL.POURED);
        return;
      case "preform-taken":
        if (stage < STAGE_PREFORM_TAKEN) quest.setStage(player, STAGE_PREFORM_TAKEN);
        setTutorial(player, TUTORIAL.PREFORM_TAKEN);
        return;
      case "hammered":
        if (stage < STAGE_HAMMERED) quest.setStage(player, STAGE_HAMMERED);
        return;
      case "ground":
        if (stage < STAGE_GROUND) quest.setStage(player, STAGE_GROUND);
        return;
      case "finished":
        if (stage < STAGE_POLISHED) quest.setStage(player, STAGE_POLISHED);
        return;
      default:
        return;
    }
  }

  // ==========================================================================
  // Transcript variant selection and condition answers
  // ==========================================================================

  /** Which Kovac transcript variant plays, by stage. */
  function selectVariant({ npcId, player }) {
    if (!KOVAC_NPC_IDS.has(npcId)) return null;
    const stage = quest.getStage(player);
    if (stage <= 0 || stage >= STAGE_COMPLETE) return null;
    if (stage === STAGE_STARTED) {
      return "what-is-this-a-workshop-for-giants-talking-to-kovac";
    }
    if (stage === STAGE_TOOLS_REPAIRED) return "what-is-this-a-workshop-for-giants-talking-to-kovac-after-all-the-tools-are-repaired";
    if (stage === STAGE_COMMISSION) return "make-a-sword-talking-to-kovac";
    if (stage === STAGE_CRATE_LOOTED) {
      return crucibleTotal(player) > 0
        ? "make-a-sword-talking-to-kovac-after-partially-filling-the-crucible"
        : "make-a-sword-talking-to-kovac-after-looting-the-crate";
    }
    if (stage === STAGE_CRUCIBLE_FULL) {
      if (!hasBit(player, BIT_MOULD_BRIEFED)) {
        return "make-a-sword-talking-to-kovac-after-filling-the-crucible";
      }
      return "make-a-sword-talking-to-kovac-before-setting-the-mould";
    }
    if (stage === STAGE_MOULD_SET) {
      return "make-a-sword-talking-to-kovac-after-setting-the-mould";
    }
    if (stage === STAGE_POURED) {
      return foundryVarbit(player, VARBIT_MOULD_STATE) === MOULD_COOLED
        ? "make-a-sword-talk-to-kovac-after-using-a-bucket-of-water"
        : "make-a-sword-before-picking-up-the-preform";
    }
    if (stage === STAGE_PREFORM_TAKEN) {
      return foundryVarbit(player, VARBIT_COMPLETION) > 0
        ? "make-a-sword-before-completing-the-use-of-the-trip-hammer"
        : PREFORM_VARIANT;
    }
    if (stage === STAGE_HAMMERED) return "make-a-sword-talking-to-him-after-hammering-the-preform-enough";
    if (stage === STAGE_GROUND) return "make-a-sword-talking-to-him-after-hammering-the-preform-enough-2";
    if (stage === STAGE_POLISHED) return "make-a-sword-handing-in-the-sword";
    return null;
  }

  /**
   * The talks that start part way: what is left to repair, and the shorter lines live says to a player who walked off
   * mid-way. A variant the dialogue data does not carry yet falls back to the whole one.
   */
  function resumedTalk(player) {
    const stage = quest.getStage(player);
    if (stage === STAGE_STARTED) {
      const repaired = new Set([...REPAIRED_LINE_BY_TOOL].filter(([toolId]) => hasBit(player, REPAIR_BIT_BY_TOOL.get(toolId))).map(([, line]) => line));
      return repaired.size ? { variant: selectVariant({ npcId: KOVAC_NPC_ID, player }), select: steps => steps.filter(step => !repaired.has(step.text)) } : null;
    }
    if (stage === STAGE_TOOLS_REPAIRED && hasBit(player, BIT_BRIEFED)) {
      return { variant: "what-is-this-a-workshop-for-giants-talking-to-kovac-before-agreeing-to-start" };
    }
    if (stage === STAGE_COMMISSION && tutorial(player) >= TUTORIAL.COMMISSION) {
      return { variant: "make-a-sword-talking-to-kovac-before-searching-the-crate" };
    }
    if (stage === STAGE_COMMISSION && tutorial(player) >= 5) {
      return { variant: "make-a-sword-talking-to-kovac", select: steps => steps.slice(steps.findIndex(step => step.text === "Kovac need a Flat Broad sword.")) };
    }
    if (stage === STAGE_MOULD_SET && hasBit(player, BIT_MOULD_CHECKED)) {
      return { variant: "make-a-sword-talking-to-kovac-before-pouring-the-metal" };
    }
    if (stage === STAGE_POLISHED && tutorial(player) >= TUTORIAL.SWORD_KEPT) {
      return { variant: "make-a-sword-handing-in-the-sword", select: steps => steps.slice(steps.findIndex(step => step.text === "Kovac take care of it.")) };
    }
    if (stage === STAGE_POLISHED && tutorial(player) >= TUTORIAL.SWORD_PASSED) {
      return { variant: "make-a-sword-handing-in-the-sword", select: steps => steps.slice(steps.findIndex(step => step.id === "35LOYJ") + 1) };
    }
    return null;
  }

  function oborKills(player) {
    return Number(player.getAttribute(OBOR_CHESTS_ATTRIBUTE)) || 0;
  }

  function answerCondition({ npcId, player, stepId }) {
    if (!KOVAC_NPC_IDS.has(npcId) && npcId !== HILL_GIANT_NPC_ID) return null;
    switch (stepId) {
      case "FNsqM2": // trip hammer: if the player does not have the materials
      case "Vj9gMa": { // polishing wheel: if the player does not have the materials
        const had = repairHadMaterials.get(player);
        if (had !== undefined) {
          repairHadMaterials.delete(player);
          return !had;
        }
        const toolId = stepId === "FNsqM2" ? TRIP_HAMMER_OBJECT_ID : POLISHING_WHEEL_OBJECT_ID;
        return !hasRepairMaterials(player, toolId);
      }
      case "jYd0Ih": // crate: if the player does not have 20 open inventory spaces
        return player.getInventory().getFreeSlots() < CRATE_SLOTS_REQUIRED;
      case "qSPkVz": // hand-in: if the quality of the sword is at 0
        return quality(player) <= 0;
      case "z6vfKd": // hand-in: if the quality of the sword is above 0
        return quality(player) > 0;
      case "udi3Mo": // hand-in: if the player has 0 Obor kill count
        return oborKills(player) === 0;
      case "GTJR2P": // hand-in: if the player has at least 1 Obor kill count
        return oborKills(player) >= 1;
      default:
        return null;
    }
  }

  // ==========================================================================
  // NPC interaction: the surface Hill Giant and Kovac's resumed talks
  // ==========================================================================

  function handleNpcInteraction(event) {
    const { player, npc, npcId, clickType } = event;
    if (clickType !== OP_1) return;
    const surface = npcId === HILL_GIANT_NPC_ID || (npc && npc === surfaceKovacs.get(player));
    if (surface) {
      event.handled = true;
      strikeSurfaceKovac(player);
      return;
    }
    if (!KOVAC_NPC_IDS.has(npcId)) return;
    const talk = resumedTalk(player) ?? { variant: selectVariant({ npcId, player }) };
    if (!talk.variant) return;
    if (converse(player, DIALOGUE_NPC_ID, talk.variant, talk.select)) event.handled = true;
  }

  function strikeSurfaceKovac(player) {
    const stage = quest.getStage(player);
    if (stage !== 0) {
      if (stage === STAGE_STARTED) converse(player, HILL_GIANT_NPC_ID, "starting-out-talking-to-kovac", acceptedSteps);
      return;
    }
    if (player.getSkillManager().getMaxLevel(Skill.SMITHING) < 15) {
      say(player, statement(MESSAGE.NOT_INTERESTED), statement(MESSAGE.REQUIREMENTS));
      return;
    }
    converse(player, HILL_GIANT_NPC_ID, "starting-out-talking-to-kovac");
  }

  // ==========================================================================
  // Dialogue hooks: quest start, repair choices, stage directions
  // ==========================================================================

  function handleStartHook({ player, hook }) {
    if (hook !== START_HOOK) return;
    if (quest.getStage(player) !== 0) return;
    resetProgress(player);
    quest.setStage(player, STAGE_STARTED);
    player.sendMessage(questStartMessage(player, quest.name));
  }

  /** The wiki repair menus: "Yes." consumes the materials and repairs the tool. */
  function handleChoice(event) {
    const { player, npcId, option } = event;
    if (npcId !== DIALOGUE_NPC_ID && !KOVAC_NPC_IDS.has(npcId)) return;
    const toolId = repairTool.get(player);
    if (toolId === undefined) return;
    repairTool.delete(player);
    if (option !== "Yes.") return;
    const hadMaterials = hasRepairMaterials(player, toolId);
    repairHadMaterials.set(player, hadMaterials);
    if (!hadMaterials) return; // the transcript's condition message plays
    pendingRepair.set(player, toolId);
  }

  function startRepair(player, toolId) {
    const workshop = enterWorkshop(player);
    const inspected = hasBit(player, INSPECTED_BIT_BY_TOOL.get(toolId));
    if (!inspected && toolId === TRIP_HAMMER_OBJECT_ID && workshop.kovac) {
      workshop.kovac.getMovementQueue().reset();
      workshop.kovac.getMovementQueue().addSteps(new Location(3368, 11490, 0));
      workshop.kovac.getMovementQueue().addSteps(new Location(3365, 11493, 0));
    }
    repairTool.set(player, toolId);
    if (!inspected) {
      converse(player, DIALOGUE_NPC_ID, REPAIR_VARIANT_BY_TOOL.get(toolId));
      return;
    }
    // Talked through once: straight to the offer (the grindstone's chisel is asked for first).
    if (toolId === GRINDSTONE_OBJECT_ID && !hasRepairMaterials(player, toolId)) {
      needChisel(player);
      return;
    }
    converse(player, DIALOGUE_NPC_ID, REPAIR_VARIANT_BY_TOOL.get(toolId), steps => steps.slice(steps.findIndex(step => step.type === "choice")));
  }

  /** A repaired tool's "Inspect": "What did this thing do again?" and Kovac's account of it again. */
  function reinspect(player, toolId) {
    const { variant, from } = REINSPECT_BY_TOOL.get(toolId);
    if (converse(player, DIALOGUE_NPC_ID, variant)) return;
    converse(player, DIALOGUE_NPC_ID, REPAIR_VARIANT_BY_TOOL.get(toolId), steps => {
      const flat = steps.concat(acceptedSteps(steps));
      return flat.slice(flat.findIndex(from));
    });
  }

  function startKovacVariant(player, variant) {
    converse(player, DIALOGUE_NPC_ID, variant);
  }

  /** The message, then each tool's icon box, then the rest of Kovac's preform talk. */
  function showPreformIcons(player, event) {
    const boxes = PREFORM_ICON_BOXES.get(event.stepId);
    const chain = new DialogueChainBuilder();
    chain.add(new StatementDialogue(0, event.text),
      ...boxes.map(([graphic, text], index) => new GraphicStatementDialogue(index + 1, graphic, text, 64, 64)),
      new ActionDialogue(boxes.length + 1, { execute: () => {
        player.getDialogueManager().reset();
        converse(player, DIALOGUE_NPC_ID, PREFORM_VARIANT,
          steps => steps.slice(steps.findIndex(step => step.id === event.stepId) + 1));
      } }));
    event.handled = true;
    player.getDialogueManager().startDialogues(chain);
  }

  function handleDialogueAction(event) {
    const { player, npcId, stepId, kind } = event;
    if (!KOVAC_NPC_IDS.has(npcId) && npcId !== HILL_GIANT_NPC_ID) return;
    if (kind === "message") {
      if (PREFORM_ICON_BOXES.has(stepId) && quest.getStage(player) < STAGE_COMPLETE) {
        showPreformIcons(player, event);
        return;
      }
      event.box = { statement: true };
      chats.show(event);
      if (stepId === "RydkiD") {
        player.performAnimation?.(new Animation(832));
        api.emitCustomEvent("giants-foundry:discard-preform", { player, preserveQuality: true });
        setTutorial(player, TUTORIAL.SWORD_PASSED);
      }
      // BkbGGN ("You take a selection of bars and weapons...") still shows the
      // transcript message; the items are the side effect. Without the room it
      // shows the transcript's own refusal (Ay3HYb) instead; the "Yes." branch ends there.
      if (stepId === "BkbGGN") {
        // The take is a two-item box, a bronze battleaxe and an iron bar (rsprox 241/911416 tick 3395,
        // objectbox_double 11); the refusal stays a message box (229, same file).
        if (takeCrateItems(player)) event.box = { items: CRATE_TAKE_BOX_ITEMS };
        else event.text = CRATE_NO_ROOM_TEXT;
      }
      return;
    }
    switch (stepId) {
      case "Y4oYGg": // "A cutscene plays..." -> into the workshop
        event.handled = true;
        if (quest.getStage(player) >= STAGE_STARTED) {
          startIntroduction(player);
        }
        return;
      case "Y7bMs-": // "Congratulations! Quest complete!"
        event.handled = true;
        event.end = true;
        api.emitCustomEvent("giants-foundry:discard-preform", { player });
        setTutorial(player, TUTORIAL.HANDED_IN);
        workshops.get(player)?.leave(player, false);
        if (!quest.isComplete(player)) quest.complete(player);
        return;
      default:
        return;
    }
  }

  // ==========================================================================
  // Object interactions
  // ==========================================================================

  function enterCave(player) {
    const stage = quest.getStage(player);
    if (stage === 0) {
      converse(player, HILL_GIANT_NPC_ID, "starting-out-entering-the-cave-before-starting-the-quest");
      return;
    }
    // Agreed to help but not yet inside, or taken out of the introduction: following Kovac in is the introduction.
    if (stage === STAGE_STARTED && (intro(player) === INTRO_ACCEPTED || intro(player) === INTRO_CUTSCENE)) {
      startIntroduction(player);
      return;
    }
    passThrough(player, () => {
      if (quest.getStage(player) < STAGE_COMMISSION) enterWorkshop(player);
      player.moveTo(new Location(FOUNDRY_LANDING_TILE.x, FOUNDRY_LANDING_TILE.y, 0));
    });
  }

  function leaveCave(player) {
    passThrough(player, () => {
      workshops.get(player)?.leave(player, false);
      player.moveTo(new Location(SURFACE_RETURN_TILE.x, SURFACE_RETURN_TILE.y, 0));
    });
  }

  /** Gives the crate's items; false when there was no room for them. */
  function takeCrateItems(player) {
    if (hasBit(player, BIT_CRATE_LOOTED)) return true;
    // Room was asked when the crate was searched (jYd0Ih); worn gear taken off since can fill it, and the crate is
    // looted once only, so ask again before anything is given.
    if (player.getInventory().getFreeSlots() < CRATE_SLOTS_REQUIRED) return false;
    setBit(player, BIT_CRATE_LOOTED);
    player.performAnimation?.(new Animation(832));
    player.getPacketSender().sendSound?.(2582, 1, 0);
    for (const [itemId, amount] of CRATE_ITEMS) {
      for (let i = 0; i < amount; i++) player.getInventory().adds(itemId, 1);
    }
    player.getInventory().refreshItems();
    setTutorial(player, TUTORIAL.CRATE_LOOTED);
    if (quest.getStage(player) < STAGE_CRATE_LOOTED) quest.setStage(player, STAGE_CRATE_LOOTED);
    return true;
  }

  function searchCrate(player) {
    if (hasBit(player, BIT_CRATE_LOOTED)) {
      player.sendMessage("The crate is empty.");
      return;
    }
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMMISSION) {
      startKovacVariant(player, "make-a-sword-searching-crate");
      return;
    }
    startKovacVariant(player, "what-is-this-a-workshop-for-giants-inspecting-objects-crate");
  }

  /** Lava and waterfall while the quest sword is out but not worn (the foundry has nothing to dip). */
  function useDippingSpot(event) {
    const { player } = event;
    const stage = quest.getStage(player);
    if (stage < STAGE_COMMISSION || quest.isComplete(player) || wornPreform(player)) return;
    event.handled = true;
    say(player, statement(MESSAGE.NEED_PREFORM));
  }

  /** A finished quest sword is not dipped again; asked before the foundry's own lava and waterfall handlers. */
  function refuseFinishedSwordDip(event) {
    const { player, objectId, clickType } = event;
    if ((objectId !== LAVA_POOL_OBJECT_ID && objectId !== WATERFALL_OBJECT_ID) || (clickType !== OP_1 && clickType !== OP_2)) return;
    if (quest.getStage(player) < STAGE_COMMISSION || quest.isComplete(player)) return;
    if (!wornPreform(player) || foundryVarbit(player, VARBIT_COMPLETION) < MAX_COMPLETION) return;
    event.handled = true;
    say(player, playerLine(MESSAGE.SWORD_FINISHED));
  }

  function takeBucket(player) {
    if (player.getInventory().getFreeSlots() < 1) {
      player.sendMessage("You need some free inventory space for a bucket.");
      return;
    }
    player.getInventory().adds(BUCKET_ITEM_ID, 1);
    player.sendMessage(MESSAGE.BUCKET_TAKEN);
  }

  function handleToolInteraction(event, toolId) {
    const { player, clickType } = event;
    const stage = quest.getStage(player);
    // Before the commission the workshop's tools are the quest's: broken ones offer a repair, repaired ones talk.
    if (clickType !== OP_1 || stage <= 0 || stage >= STAGE_COMMISSION) return;
    event.handled = true;
    if (hasBit(player, REPAIR_BIT_BY_TOOL.get(toolId))) reinspect(player, toolId);
    else startRepair(player, toolId);
  }

  function handleObjectInteraction(event) {
    const { player, clickType } = event;
    const objectId = REPAIR_OBJECT_IDS.get(event.objectId) ?? event.objectId;
    if (!QUEST_OBJECT_IDS.has(objectId)) return;
    if (objectId === CAVE_OBJECT_ID || objectId === EXIT_OBJECT_ID) {
      if (clickType !== OP_1) return;
      event.handled = true;
      if (objectId === CAVE_OBJECT_ID) enterCave(player);
      else leaveCave(player);
      return;
    }
    if (TOOL_OBJECT_IDS.has(objectId)) {
      handleToolInteraction(event, objectId);
      return;
    }
    if (objectId === LAVA_POOL_OBJECT_ID || objectId === WATERFALL_OBJECT_ID) {
      if (clickType !== OP_1 && clickType !== OP_2) return;
      const stage = quest.getStage(player);
      if (stage > 0 && stage < STAGE_COMMISSION) {
        event.handled = true;
        startKovacVariant(player, INSPECT_VARIANT_BY_OBJECT.get(objectId === LAVA_POOL_OBJECT_ID ? INSPECT_LAVA_OBJECT_ID : INSPECT_WATERFALL_OBJECT_ID));
        return;
      }
      useDippingSpot(event);
      return;
    }
    if (INSPECT_VARIANT_BY_OBJECT.has(objectId)) {
      const stage = quest.getStage(player);
      if (clickType !== OP_1 || stage <= 0 || stage >= STAGE_COMMISSION) return;
      event.handled = true;
      startKovacVariant(player, INSPECT_VARIANT_BY_OBJECT.get(objectId));
      return;
    }
    if (objectId === PILE_OF_BUCKETS_OBJECT_ID) {
      if (clickType !== OP_1 || event.location?.x !== BUCKET_PILE_TILE.x || event.location?.y !== BUCKET_PILE_TILE.y) return;
      event.handled = true;
      takeBucket(player);
      return;
    }
    if (objectId === BIG_CHEST_OBJECT_ID) {
      // Use banks and Collect opens the collection box, as at any bank chest (BankBooths, GrandExchange).
      if (clickType !== OP_2) return;
      event.handled = true;
      startKovacVariant(player, "what-is-this-a-workshop-for-giants-inspecting-objects-big-chest");
      return;
    }
    if (objectId === SUPPLY_BOX_OBJECT_ID) {
      if (clickType !== OP_1 || quest.getStage(player) <= 0) return;
      event.handled = true;
      searchCrate(player);
    }
  }

  /** Filling the bucket (rsprox capture 105403 tick 3932): giants_foundry's fill animation and the water sound. */
  function handleItemOnObject(event) {
    const { player, itemId, objectId } = event;
    if (objectId === WATERFALL_OBJECT_ID && itemId === BUCKET_ITEM_ID) {
      event.handled = true;
      player.getInventory().deleteNumber(BUCKET_ITEM_ID, 1);
      player.getInventory().adds(BUCKET_OF_WATER_ITEM_ID, 1);
      player.performAnimation?.(new Animation(9401));
      player.getPacketSender().sendSound?.(2609, 1, 0);
      const spam = api.core.ChatType?.SPAM;
      if (spam !== undefined) player.getPacketSender().sendTypedMessage(spam, MESSAGE.BUCKET_FILLED);
      else player.sendMessage(MESSAGE.BUCKET_FILLED);
    }
  }

  /** Dropping something in the workshop warns that it goes with the workshop (capture 105407 tick 4238). */
  function warnWorkshopDrop(request) {
    const { player } = request;
    if (request.warned || request.answered?.includes("sleeping-giants:workshop") || !workshops.has(player)) return;
    request.warned = true;
    const chain = new DialogueChainBuilder();
    chain.add(new StatementDialogue(0, MESSAGE.PUT_DOWN), new ActionDialogue(1, { execute: () => {
      player.getDialogueManager().reset();
      api.sendMultiChatboxPrompt(player, "Select an option",
        "Put it down.", () => { player.getPacketSender().sendInterfaceRemoval(); request.proceed("sleeping-giants:workshop"); },
        "Don't put it down.", () => player.getPacketSender().sendInterfaceRemoval());
    } }));
    player.getDialogueManager().startDialogues(chain);
  }

  // ==========================================================================
  // Journal and rewards
  // ==========================================================================

  const NAVY = "<col=000080>";
  const MARK = "<col=800000>";

  /** The journal as live writes it (rsprox capture 105403 ticks 2399, 2557, 2873, 3094, 3146 and 4667). */
  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage <= 0) {
      return [
        "I can start this quest by striking the strange",
        `${MARK}Hill Giant</col> on the ${MARK}Giants' Plateau</col>, east of Al Kharid.`,
        "",
        "I need a Smithing level of 15 to help him.",
      ];
    }
    if (stage === STAGE_STARTED && intro(player) === INTRO_ACCEPTED) {
      return [
        `${NAVY}While exploring the ${MARK}Giants' Plateau${NAVY} east of ${MARK}Al Kharid${NAVY}, I came`,
        `${NAVY}across a ${MARK}Giant${NAVY} who didn't seem willing to fight. He told me that`,
        `${NAVY}his name was ${MARK}Kovac${NAVY} and that he needed my help. I should see`,
        `${NAVY}what he needs from me.`,
      ];
    }
    const lines = [
      "<str>While exploring the Giants' Plateau east of Al Kharid, I came",
      "<str>across a Giant who didn't seem willing to fight. He told me that",
      "<str>his name was Kovac and that he needed my help. He asked me",
      "<str>to join him in a nearby Cave.",
    ];
    if (stage >= STAGE_COMMISSION) {
      lines.push(
        "<str>I followed Kovac into the Cave and found that it led to an",
        "<str>Ancient Foundry. Kovac told me that it was built by his",
        "<str>ancestors, and that he wanted to get it running again. I",
        "<str>helped him by repairing three tools within the Foundry.");
      if (stage >= STAGE_COMPLETE) {
        lines.push(
          "<str>Once the Foundry was ready to go, I helped Kovac by making",
          "<str>the first Sword. He thanked me for my help and invited me to",
          "<str>come back and use the Foundry at any time.",
          "",
          "<col=ff0000>QUEST COMPLETE!");
        return lines;
      }
      lines.push(
        `${NAVY}With the ${MARK}Foundry${NAVY} ready to go, ${MARK}Kovac${NAVY} has asked me to help him`,
        `${NAVY}by making the first ${MARK}Sword${NAVY}. I should use the tools in the`,
        `${NAVY}${MARK}Foundry${NAVY} to do so. If I need help, I should speak to ${MARK}Kovac${NAVY}.`);
      return lines;
    }
    lines.push(
      `${NAVY}I followed ${MARK}Kovac${NAVY} into the ${MARK}Cave${NAVY} and found that it led to an`,
      `${NAVY}${MARK}Ancient Foundry${NAVY}. ${MARK}Kovac${NAVY} told me that it was built by his`);
    if (allRepaired(player)) {
      lines.push(
        `${NAVY}ancestors, and that he wants to get it running again. I helped`,
        `${NAVY}him by repairing three tools within the ${MARK}Foundry${NAVY}. I should speak`,
        `${NAVY}to him again to see what I need to do next.`);
      return lines;
    }
    lines.push(
      `${NAVY}ancestors, and that he wants to get it running again. I need to`,
      `${NAVY}help him by repairing three tools.`);
    for (const [toolId, label] of [[TRIP_HAMMER_OBJECT_ID, "Trip Hammer"], [GRINDSTONE_OBJECT_ID, "Grindstone"], [POLISHING_WHEEL_OBJECT_ID, "Polishing Wheel"]]) {
      lines.push("", hasBit(player, REPAIR_BIT_BY_TOOL.get(toolId))
        ? `<str>I've repaired the ${label}.`
        : `${NAVY}I still need to repair the ${MARK}${label}${NAVY}.`);
    }
    return lines;
  }

  function grantRewards(player) {
    player.getSkillManager().addExperiences(Skill.SMITHING, 6000);
  }

  /** The tutorial and repair varbits share the quest's varp; the runtime sends only its stage. */
  function sendTutorialVarbits(player) {
    const sender = player.getPacketSender();
    sender.sendVarbit(VARBIT_TUTORIAL, tutorial(player));
    for (const [toolId, varbit] of REPAIR_VARBIT_BY_TOOL) {
      sender.sendVarbit(varbit, repairValue(player, toolId));
    }
  }

  /** The login bootstrap reopens the side tabs and varps after a replayed cutscene started: hide them again. */
  function restoreSceneInterface({ player }) {
    if (workshops.get(player)?.scene) setCutsceneInterface(player, true);
  }

  function handleLogin({ player }) {
    sendTutorialVarbits(player);
    refreshQuestList(player);
    syncSurfaceKovac(player);
    const stage = quest.getStage(player);
    // Taken out of the introduction before the logout, the player stays where they are: the cave plays it again.
    if (!FOUNDRY_BOUNDARY.inside(player.getLocation()) || !quest.isStarted(player) || stage >= STAGE_COMMISSION) return;
    // A logout inside the cutscene plays it again.
    if (stage === STAGE_STARTED && intro(player) === INTRO_CUTSCENE) workshopIntroduction(player);
    else enterWorkshop(player);
  }

  quest = registerQuest(api, {
    key: "sleeping_giants",
    name: "Sleeping Giants",
    varpId: VARP_GIANTS_FOUNDRY,
    varbitId: VARBIT_SLEEPING_GIANTS,
    varpValue: liveStage,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    xpRewards: [{ skillId: Skill.SMITHING.getIndex(), amount: 6000, label: "Smithing" }],
    otherRewards: ["Access to the Giants'", "Foundry"],
    scrollItemId: PREFORM_ITEM_ID,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    completionJingleId: COMPLETION_JINGLE,
    journalAsSent: true,
    buildJournal,
    onReward: grantRewards,
  });

  api.persistAttribute(INTRO_ATTRIBUTE, 0);
  api.persistAttribute(BITS_ATTRIBUTE);
  api.persistAttribute(TUTORIAL_ATTRIBUTE);

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onNpcInteraction(handleNpcInteraction);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:action", handleDialogueAction);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onCustomEvent("giants-foundry:tool-check", answerToolCheck);
  api.onCustomEvent("giants-foundry:access", answerAccess);
  api.onCustomEvent("giants-foundry:mould-access", answerMouldAccess);
  api.onCustomEvent("giants-foundry:crucible", answerCrucible);
  api.onCustomEvent("giants-foundry:step", handleFoundryStep);
  api.onCustomEvent("item:drop-warning", warnWorkshopDrop);
  api.onBeforeObjectInteraction(refuseFinishedSwordDip);
  api.onObjectInteraction(handleObjectInteraction);
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onCustomEvent("player:world-input", blockSceneInput);
  holdSceneClicks(api, inScene);
  api.onCustomEvent("player:movement-input", blockSceneKeyboard);
  api.onCustomEvent("player:interaction-stop", resumeSceneWalk);
  api.onPlayerLogin(handleLogin);
  api.onCustomEvent("player:bootstrap-complete", restoreSceneInterface);
  api.onPlayerLogout(handlePlayerGone);
  api.onPlayerDeath(handlePlayerDeath);
};
