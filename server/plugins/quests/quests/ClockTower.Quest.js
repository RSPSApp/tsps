/**
 * Clock Tower (members).
 *
 * Built against the user's revision 242 capture of a whole run (local recording 1002024, ticks
 * 10796-11566; docs/quests/clock-tower/README.md), with the "Clock Tower" transcript page for the
 * words and the OSRS Wiki for what the run did not take. This plugin supplies Brother Kojo's
 * variant selector, the start (after "Well, I'll do my best.", tick 10849), the cogs and their
 * spindles, the red-hot black cog, the blue cog cell's wall, the rat cage's levers, the poisoned
 * trough and the rats, the unhinged gate and the completion reward.
 *
 * Stages (varp 10, "cogquest"): 1 tasked, 2-5 one more cog placed each ("The cog fits
 * perfectly.", ticks 10997, 11206, 11332, 11522), 6 complete, sent as 8 (tick 11560). Which cogs
 * are placed, whether the black cog was cooled and whether the rats were poisoned live in the
 * persisted "quest.clock_tower.bits" attribute: live sent no variable for them.
 *
 * Cog mapping (cache loc dump): objects 29-32 are the brokeclockpole_* red/black/white/blue
 * spindles that accept cogs; objects 25-28 are the clockpole_* decoys.
 */
module.exports = function registerClockTowerQuest(api) {
  const {
    Animation,
    CacheDefinitions,
    CountdownTask,
    Equipment,
    GameObject,
    Item,
    ItemIdentifiers,
    MapObjects,
    NpcIdentifiers,
    NPCRespawnTask,
    ObjectIdentifiers,
    ObjectManager,
    Location,
    Sound,
    Sounds,
    TaskManager,
  } = api.core;
  const { questStartMessage, registerQuest, refreshQuestList, startTranscript } = require("../QuestRuntime");
  const { ownsAnywhere } = require("../OwnedItems.Quests");

  const KOJO_NPC_ID = NpcIdentifiers.BROTHER_KOJO; // 3606
  const CAGE_RAT_NPC_IDS = new Set([
    NpcIdentifiers.DUNGEON_RAT_4, // 3607 clocktower_rat
    NpcIdentifiers.DUNGEON_RAT_5, // 3608 clocktower_rat2
    NpcIdentifiers.DUNGEON_RAT_6, // 3609 clocktower_rat3
  ]);

  const VARP_CLOCK_TOWER = 10; // "cogquest"

  const STAGE_STARTED = 1;
  const STAGE_ALL_PLACED = 5;
  const STAGE_COMPLETE = 6;
  // Cache DB row 14 column 19: native getState completes at varp 10 >= 8 (sent 5 -> 8, tick 11560).
  const WIRE_COMPLETE = 8;

  const COMPLETION_JINGLE_ID = 152; // "quest complete 1"
  const SCROLL_ITEM_ZOOM = 400;

  const PAGE = "Clock Tower";
  // Kojo's watch talk and its heads (rsprox.net 2597, revision 229.1, ticks 2736-2743). They hold for this talk
  // only: the shared table has another head for the player's "Hello.".
  const WATCH_VARIANT = "with-a-chart-and-sextant-in-the-inventory";
  const WATCH_TALK_HEADS = {
    "Hello.": 567,
    "Hello, traveller, how can I help?": 567,
    "I'm trying to learn how to be a navigator.": 588,
    "I don't know if I can help you there.": 610,
    "The professor from the Observatory says that I need a watch.": 589,
    "Ah, that I can help you with. I've been tinkering with this new idea of a watch and made a few. The problem is the villagers don't see the point as they have the Clock Tower!": 591,
    "Can I have one?": 588,
    "You can have this one! It's the display model.": 567,
  };
  const START_HOOK = "quest:clock-tower:start";
  // Live sets varp 10 to 1 as "Well, I'll do my best." is continued, the same tick Kojo's warning
  // opens (tick 10849), not when "Yes." is picked (tick 10826).
  const START_LINE = "Thank you again! And remember to be careful, the cellar is full of strange beasts!";

  const WHITE_COG_ITEM_ID = ItemIdentifiers.WHITE_COG; // 20
  const BLACK_COG_ITEM_ID = ItemIdentifiers.BLACK_COG; // 21
  const BLUE_COG_ITEM_ID = ItemIdentifiers.BLUE_COG; // 22
  const RED_COG_ITEM_ID = ItemIdentifiers.RED_COG; // 23
  const COG_ITEM_IDS = new Set([
    WHITE_COG_ITEM_ID,
    BLACK_COG_ITEM_ID,
    BLUE_COG_ITEM_ID,
    RED_COG_ITEM_ID,
  ]);
  const RAT_POISON_ITEM_ID = ItemIdentifiers.RAT_POISON; // 24
  const BUCKET_OF_WATER_ITEM_ID = ItemIdentifiers.BUCKET_OF_WATER; // 1929
  const BUCKET_ITEM_ID = ItemIdentifiers.BUCKET; // 1925
  const JUG_OF_WATER_ITEM_ID = ItemIdentifiers.JUG_OF_WATER; // 1937
  const JUG_ITEM_ID = ItemIdentifiers.JUG; // 1935
  const WATER_CONTAINERS = new Map([
    [BUCKET_OF_WATER_ITEM_ID, BUCKET_ITEM_ID],
    [JUG_OF_WATER_ITEM_ID, JUG_ITEM_ID],
  ]);
  const ICE_GLOVES_ITEM_ID = ItemIdentifiers.ICE_GLOVES; // 1580
  const SMITHS_GLOVES_I_ITEM_ID = ItemIdentifiers.SMITHS_GLOVES_I_; // 27031
  const COINS_ITEM_ID = ItemIdentifiers.COINS; // 995
  const SEXTANT_ITEM_ID = ItemIdentifiers.SEXTANT; // 2574
  const WATCH_ITEM_ID = ItemIdentifiers.WATCH; // 2575
  const CHART_ITEM_ID = ItemIdentifiers.CHART; // 2576

  // Correct cog -> spindle (brokeclockpole_red/black/white/blue, ids 29-32).
  const COG_SPINDLE_BY_ITEM = new Map([
    [RED_COG_ITEM_ID, ObjectIdentifiers.CLOCK_SPINDLE_5], // 29
    [BLACK_COG_ITEM_ID, ObjectIdentifiers.CLOCK_SPINDLE_6], // 30
    [WHITE_COG_ITEM_ID, ObjectIdentifiers.CLOCK_SPINDLE_7], // 31
    [BLUE_COG_ITEM_ID, ObjectIdentifiers.CLOCK_SPINDLE_8], // 32
  ]);
  const COG_SPINDLE_BY_OBJECT = new Map(
    [...COG_SPINDLE_BY_ITEM].map(([itemId, objectId]) => [objectId, itemId])
  );

  // The rat cage. Lever A (ctlevera 33 at 2591,9661) opens the cage's gate (ctratgatea 37 at
  // 2595,9657, face 2): tick 11408 sends the lever's up form ctlevera2 35, removes the gate and
  // adds inactiveprisondoor 1548 on the tile east (2596,9657), face 3, with lever (2400) and the
  // player's lever_switch_up_down (2141). Lever B (ctleverb 34 at 2593,9661) works nothing: it goes up
  // and down in place with the same animation and no sound (rsprox.com b51d62177e164943872e1cfd8d67b955
  // ticks 21669-21679).
  const LEVER_A = ObjectIdentifiers.LEVER; // 33 ctlevera
  const LEVER_B = ObjectIdentifiers.LEVER_2; // 34 ctleverb
  const LEVER_A_UP = ObjectIdentifiers.LEVER_3; // 35 ctlevera2
  const LEVER_B_UP = ObjectIdentifiers.LEVER_4; // 36 ctleverb2
  const LEVER_FLIPS = new Map([
    [LEVER_A, LEVER_A_UP],
    [LEVER_A_UP, LEVER_A],
    [LEVER_B, LEVER_B_UP],
    [LEVER_B_UP, LEVER_B],
  ]);
  const LEVER_ANIMATION_ID = 2141; // lever_switch_up_down
  const LEVER_SOUND_ID = 2400; // lever
  const CAGE_GATE = { id: ObjectIdentifiers.GATE, x: 2595, y: 9657, z: 0, face: 2 }; // ctratgatea 37
  const CAGE_GATE_OPEN = { id: 1548, x: 2596, y: 9657, z: 0, face: 3 }; // inactiveprisondoor
  const LEVER_A_TILE = { x: 2591, y: 9661, z: 0 };
  const CAGE_GATE_SOUND_ID = 71; // iron_door_open, as the unhinged gate (ours: the cage gate's own Open is unrecorded)

  const DEATH_THROES_GATE_OBJECT_ID = ObjectIdentifiers.GATE_3; // 39 ctratgatec
  const FOOD_TROUGH_OBJECT_ID = ObjectIdentifiers.FOOD_TROUGH; // 40
  const PUSH_WALL_OBJECT_ID = ObjectIdentifiers.WALL_5; // 1597 secretdoor2 "Wall" Push
  const PUSH_WALL_TILE = { x: 2575, y: 9631, z: 0 };
  const CANONICAL_TROUGH_TILE = { x: 2586, y: 9654, z: 0 }; // Food trough 40, 2x1 origin

  // The poisoned rats (ticks 11424-11464): they walk to the trough, then four ticks later on to
  // the unhinged gate; each plays giant_rat_update_death 11 to 13 ticks after the messages, is
  // gone three ticks after that and is back where it spawned 24 ticks later.
  const RAT_TROUGH_TILE = { x: 2586, y: 9654, z: 0 };
  const RAT_GATE_TILE = { x: 2579, y: 9656, z: 0 };
  const RAT_TO_GATE_TICKS = 4;
  const RAT_DEATH_TICKS = [11, 12, 13];
  const RAT_REMOVE_TICKS = 3;
  const RAT_RESPAWN_TICKS = 24;
  const RAT_DEATH_ANIMATION_ID = CacheDefinitions.getSeqId("giant_rat_update_death"); // 4935
  const dyingCageRats = new Set();

  const BITS_ATTRIBUTE = "quest.clock_tower.bits";
  const BIT_COOLED = 1 << 0;
  const BIT_BLUE = 1 << 1;
  const BIT_BLACK = 1 << 2;
  const BIT_WHITE = 1 << 3;
  const BIT_RED = 1 << 4;
  const BIT_RATS_POISONED = 1 << 5;
  // Bits 6 and 7 were per-player lever states in old saves; the levers are the world's now.
  const COG_BIT_BY_ITEM = new Map([
    [BLUE_COG_ITEM_ID, BIT_BLUE],
    [BLACK_COG_ITEM_ID, BIT_BLACK],
    [WHITE_COG_ITEM_ID, BIT_WHITE],
    [RED_COG_ITEM_ID, BIT_RED],
  ]);

  // Condition step ids on the "Clock Tower" page.
  const RAT_DOOR_BEFORE_CONDITION_ID = "CZof4l";
  const RAT_TROUGH_CONDITION_ID = "DS6nNq";
  const RAT_DOOR_AFTER_CONDITION_ID = "D5rCfO";
  // Message steps that are message boxes on live (messagebox 229): the black cog's two lines
  // (tick 11289; the red-hot one is the Wiki's {{tbox}}) and the unhinged gate's (tick 11459).
  const RED_HOT_MESSAGE_ID = "rBR-bF";
  const POUR_WATER_MESSAGE_ID = "mqrwyA";
  const UNHINGED_MESSAGE_ID = "MW9aBv";
  // The box's words in all eight recordings (rsprox.com 36efc1fd9cb24b5da3ae15375a5dbe61 tick 715); the transcript leaves out "of".
  const UNHINGED_TEXT = "The death throes of the rats seem to have shaken the door loose of its hinges. You pick it up and go through.";
  const BOX_MESSAGE_IDS = new Set([RED_HOT_MESSAGE_ID, POUR_WATER_MESSAGE_ID, UNHINGED_MESSAGE_ID]);
  // "Brother Kojo has given you a watch." (capture 2597, tick 2744): an item box (193) showing the
  // watch, which is in the pack the tick the box opens.
  const WATCH_GIVEN_MESSAGE_ID = "TTCGJG";
  // Action step ids.
  const BLACK_COG_RECEIVE_ACTION_ID = "PVgrzA";
  const WATCH_RECEIVE_ACTION_ID = "-2P78v";
  const COMPLETE_ACTION_ID = "ihG17v";

  /** Transient branch context for the condition prose (never persisted). */
  const whiteCogAction = new WeakMap();
  const ratGate = new WeakMap();
  /** How long a continued gate box waits for another player's crossing to end before giving up. */
  const RAT_GATE_WAIT_TICKS = 4;
  /** The black cog's box: the cog on the floor and the tile the player stood on as it opened. */
  const blackCogBox = new WeakMap();
  const pendingStart = new WeakSet();

  let quest;

  function bits(player) {
    return Number(player.getAttribute(BITS_ATTRIBUTE)) || 0;
  }

  function hasBit(player, bit) {
    return (bits(player) & bit) !== 0;
  }

  function setBit(player, bit) {
    player.setAttribute(BITS_ATTRIBUTE, bits(player) | bit);
  }

  const held = (player, itemId, amount = 1) =>
    player.getInventory().getAmount(itemId) >= amount;

  const at = ({ x, y, z }) => new Location(x, y, z);
  const sameTile = (location, tile) => !!location &&
    location.x === tile.x && location.y === tile.y && (location.z ?? 0) === tile.z;

  function carryingCog(player) {
    for (const itemId of COG_ITEM_IDS) if (held(player, itemId)) return true;
    return false;
  }

  function wearingIceGloves(player) {
    const gloves = player.getEquipment().get(Equipment.HANDS_SLOT);
    const id = gloves?.getId?.();
    return id === ICE_GLOVES_ITEM_ID || id === SMITHS_GLOVES_I_ITEM_ID;
  }

  function waterContainer(player) {
    for (const [waterId, emptyId] of WATER_CONTAINERS) {
      if (held(player, waterId)) return { waterId, emptyId };
    }
    return null;
  }

  /** Ours: the cooled cog is an extra item, so a full pack is refused before the box. */
  function hasBlackCogSpace(player) {
    if (player.getInventory().getFreeSlots() > 0) return true;
    player.getInventory().full();
    return false;
  }

  function questActive(player) {
    return quest.getStage(player) >= STAGE_STARTED && !quest.isComplete(player);
  }

  function cogJournalLine(player, label, itemId) {
    return hasBit(player, COG_BIT_BY_ITEM.get(itemId))
      ? `<str>I have successfully placed the ${label} Cog on its spindle.</str>`
      : `I haven't placed the <col=800000>${label} Cog</col> on its spindle yet.`;
  }

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>I spoke to Brother Kojo at the Clock Tower South of</str>",
        "<str>Ardougne and agreed to help him repair the clock.</str>",
        "<str>I placed all four cogs successfully on the spindles.</str>",
        "<str>Brother Kojo was grateful for all my help and rewarded me.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_ALL_PLACED) {
      return [
        "<str>I spoke to Brother Kojo at the Clock Tower South of</str>",
        "<str>Ardougne and agreed to help him repair the clock.</str>",
        "<str>I have placed all four cogs successfully on the spindles.</str>",
        "",
        "I should speak to <col=800000>Brother Kojo</col> and claim my reward.",
      ];
    }
    if (stage >= STAGE_STARTED) {
      return [
        "<str>I spoke to Brother Kojo at the Clock Tower South of</str>",
        "<str>Ardougne and agreed to help him repair the clock.</str>",
        "",
        "To repair the clock I need to find the four coloured cogs",
        "and place them on the four correctly coloured spindles.",
        "",
        cogJournalLine(player, "Blue", BLUE_COG_ITEM_ID),
        cogJournalLine(player, "Black", BLACK_COG_ITEM_ID),
        cogJournalLine(player, "White", WHITE_COG_ITEM_ID),
        cogJournalLine(player, "Red", RED_COG_ITEM_ID),
      ];
    }
    return [
      "I can start this quest by talking to <col=800000>Brother Kojo</col>",
      "at the <col=800000>Clock Tower</col>, south of Ardougne.",
    ];
  }

  function grantReward(player) {
    // The whole 500-coin stack is handed over once. forceAdd merges into an
    // existing coin stack or drops it at the reward tile when the bag is full.
    player.getInventory().forceAdd(player, new Item(COINS_ITEM_ID, 500));
  }

  /** Which transcript variant Kojo plays, by stage. */
  function selectVariant({ npcId, player }) {
    if (npcId !== KOJO_NPC_ID) return null;
    const stage = quest.getStage(player);
    // The watch is a separate Brother Kojo route that shares the NPC page.
    // "only if unowned" (Wiki, Brother Kojo): one in the bank or on the ground counts.
    if (!questActive(player) && held(player, SEXTANT_ITEM_ID) && held(player, CHART_ITEM_ID) &&
        !ownsAnywhere(api, player, WATCH_ITEM_ID)) {
      return { page: "Brother Kojo", variant: WATCH_VARIANT };
    }
    if (stage >= STAGE_COMPLETE) return { page: "Brother Kojo", variant: "after-clock-tower" };
    if (stage >= STAGE_ALL_PLACED) return "finishing-up";
    if (stage >= 4) return "placing-the-cogs-after-placing-three-cogs";
    if (stage >= 3) return "placing-the-cogs-after-placing-two-cogs";
    if (stage >= 2) return "placing-the-cogs-after-placing-a-cog";
    if (stage >= STAGE_STARTED) return "starting-out-talking-to-brother-kojo-again";
    return "starting-out";
  }

  /** Answer the black-cog and white-cog prose conditions. */
  function answerCondition({ npcId, player, text }) {
    if (npcId !== KOJO_NPC_ID) return null;
    const value = String(text).toLowerCase();
    // The Wiki's condition puts ice gloves with the water: "has a bucket of water or ice gloves equipped".
    if (value.includes("does not have a bucket of water or ice gloves equipped")) {
      return !waterContainer(player) && !wearingIceGloves(player);
    }
    if (value.includes("has a bucket of water or ice gloves equipped")) {
      return waterContainer(player) !== null || wearingIceGloves(player);
    }
    if (value.includes("trying to open the door before the rats have been poisoned")) {
      return whiteCogAction.get(player) === "door" && !hasBit(player, BIT_RATS_POISONED);
    }
    if (value.includes("using the poison on the food trough")) {
      return whiteCogAction.get(player) === "trough";
    }
    if (value.includes("opening the door after poisoning the rats")) {
      return whiteCogAction.get(player) === "door" && hasBit(player, BIT_RATS_POISONED);
    }
    return null;
  }

  /** "Yes." only promises the start; it happens on the warning line (START_LINE). */
  function handleStartHook(event) {
    const { player, npcId, hook } = event;
    if (npcId !== KOJO_NPC_ID || hook !== START_HOOK || talkEnded(event)) return;
    if (quest.getStage(player) === 0) pendingStart.add(player);
  }

  /** Ours: an option picked after the player was moved away from Kojo (or died, or left) answers nothing: the talk ends. */
  function talkEnded(event) {
    if (event.npcId !== KOJO_NPC_ID || stillOn(event.player, event.startedOn)) return false;
    event.end = true;
    return true;
  }

  /** Ours too: a line continued after such a move leads to nothing. Its `after` runs before the next line, box or action. */
  function holdLine(event) {
    const { player, startedOn, after } = event;
    event.after = () => {
      if (stillOn(player, startedOn)) return after?.();
      pendingStart.delete(player);
      player.getDialogueManager().reset();
      player.getPacketSender().sendInterfaceRemoval();
    };
  }

  /** Line events come as a branch is built; `before` runs as this line is shown. */
  function handleLine(event) {
    const { player, npcId, text } = event;
    if (npcId !== KOJO_NPC_ID) return;
    holdLine(event);
    if (event.playing?.variant === WATCH_VARIANT) event.expression = WATCH_TALK_HEADS[text] ?? event.expression;
    if (!pendingStart.has(player) || text !== START_LINE) return;
    const previous = event.before;
    event.before = () => {
      previous?.();
      if (!pendingStart.delete(player) || quest.getStage(player) !== 0) return;
      // varp 10 -> 1, then the chat line, then Kojo's warning (tick 10849).
      quest.setStage(player, STAGE_STARTED);
      player.sendMessage(questStartMessage(player, quest.name ?? "Clock Tower"));
    };
  }

  const tileOf = (player) => player.getLocation?.()?.clone?.() ?? null;

  /** Still in the world, alive and on the tile a box opened on: a teleport or a push ends its scene. */
  function stillOn(player, tile) {
    if (player.isRegistered?.() === false || player.getHitpoints?.() <= 0) return false;
    return !tile || player.getLocation().equals(tile);
  }

  function openBlackCogBox(player, groundItem, selectedWater) {
    blackCogBox.set(player, { groundItem, selectedWater, tile: tileOf(player) });
    startTranscript(api, player, KOJO_NPC_ID, PAGE, "black-cog");
  }

  /** Black cog into the pack in the container's place: the emptied bucket keeps its slot (tick 11293). */
  function receiveBlackCog(player) {
    const box = blackCogBox.get(player);
    blackCogBox.delete(player);
    // Ours: the player was moved away, or someone else took the floor's cog while the box was up;
    // nothing is poured or taken.
    if (!box || !stillOn(player, box.tile)) return;
    const { groundItem } = box;
    const items = api.core.World.getItems?.();
    if (groundItem.pendingRemoval === true
      || (typeof groundItem.getPosition === "function" && Array.isArray(items) && !items.includes(groundItem))) return;
    const inventory = player.getInventory();
    // Use names one container. Only Take may choose from the pack on Continue.
    const selected = box.selectedWater;
    if (selected && (inventory.getItems()[selected.slot] !== selected.item || selected.item.getId() !== selected.waterId)) return;
    const container = selected ?? waterContainer(player);
    // Ours too: without the water or the gloves the cog is still hot, and with a full pack it stays too.
    if (!container && !wearingIceGloves(player)) return;
    if (!hasBlackCogSpace(player)) return;
    if (container) {
      inventory.setItem(container.slot ?? inventory.getSlotForItemId(container.waterId), new Item(container.emptyId, 1)).refreshItems();
    }
    setBit(player, BIT_COOLED);
    if (!held(player, BLACK_COG_ITEM_ID)) inventory.adds(BLACK_COG_ITEM_ID, 1);
    if (held(player, BLACK_COG_ITEM_ID)) {
      api.getItemOnGroundManager().deregister(groundItem);
      Sounds.sendSound(player, Sound.PICK_UP_ITEM); // pick2 2582, as the box is continued (tick 11293)
    }
  }

  /**
   * The watch goes into the pack as its item box opens, the box showing it (capture 2597, tick
   * 2744). Ours, unrecorded: a full pack gets the usual message and no box, and a player who was moved away
   * or no longer has the chart and the sextant, or who has a watch by now, gets nothing.
   */
  function giveWatch(event) {
    const { player } = event;
    const inventory = player.getInventory();
    if (!stillOn(player, event.startedOn) || !held(player, SEXTANT_ITEM_ID) || !held(player, CHART_ITEM_ID)
      || ownsAnywhere(api, player, WATCH_ITEM_ID)) {
      event.handled = true;
      event.end = true;
      return;
    }
    if (inventory.getFreeSlots() <= 0) {
      event.handled = true;
      event.end = true;
      inventory.full();
      return;
    }
    inventory.adds(WATCH_ITEM_ID, 1);
    event.box = { items: [WATCH_ITEM_ID] };
  }

  /**
   * Asks Doors to swing the gate for this player. Another player's crossing may have it open when this
   * box is continued (the pass-through then closes it two ticks after it opened, which would shut it on
   * a latecomer mid-step), so the click's gate object is looked up again and we wait for the gate to be
   * back before asking. A player who is no longer on the tile the box opened on goes nowhere, and the
   * gate stays shut. Ours, unrecorded.
   */
  function openRatGate(player, { gate: clicked, from }, waitTicks) {
    if (!stillOn(player, from)) return;
    const tile = { x: clicked.getLocation().getX(), y: clicked.getLocation().getY(), z: clicked.getLocation().getZ() };
    const gate = MapObjects.get(DEATH_THROES_GATE_OBJECT_ID, at(tile), null);
    if (gate) {
      api.emitCustomEvent("door:open", { player, object: gate, handled: false });
      return;
    }
    if (waitTicks <= 0) return;
    TaskManager.submit(new CountdownTask(player, 1, () => {
      if (player.getMovementQueue().size() > 0) return; // walking off already
      openRatGate(player, { gate: clicked, from }, waitTicks - 1);
    }));
  }

  function handleAction(event) {
    const { player, stepId } = event;
    if (event.npcId === KOJO_NPC_ID && event.kind === "message" && BOX_MESSAGE_IDS.has(stepId)) {
      event.box = { statement: true };
      if (stepId === UNHINGED_MESSAGE_ID) {
        event.text = UNHINGED_TEXT;
        // The gate swings and the player walks through as the box is continued (tick 11467).
        const crossing = ratGate.get(player);
        ratGate.delete(player);
        event.after = () => { if (crossing) openRatGate(player, crossing, RAT_GATE_WAIT_TICKS); };
      }
      return;
    }
    if (event.npcId === KOJO_NPC_ID && event.kind === "message" && stepId === WATCH_GIVEN_MESSAGE_ID) {
      giveWatch(event);
      return;
    }
    if (stepId === BLACK_COG_RECEIVE_ACTION_ID) {
      event.handled = true;
      receiveBlackCog(player);
      return;
    }
    if (stepId === WATCH_RECEIVE_ACTION_ID) {
      // The watch was handed over as its box opened (giveWatch).
      event.handled = true;
      return;
    }
    if (stepId === COMPLETE_ACTION_ID) {
      event.handled = true;
      event.end = true;
      // Ours: a player moved away from Kojo while his talk was up is not paid.
      if (!quest.isComplete(player) && quest.getStage(player) >= STAGE_ALL_PLACED && stillOn(player, event.startedOn)) {
        quest.complete(player);
      }
    }
  }

  function swapLoc(remove, add) {
    const old = MapObjects.get(remove.id, at(remove), null);
    if (!old) return false;
    const type = old.getType();
    ObjectManager.deregister(old, true);
    if (!MapObjects.get(add.id, at(add), null)) {
      ObjectManager.register(new GameObject(add.id, at(add), type, add.face, null), true);
    }
    return true;
  }

  /** A lever flips to its other form in place; lever A's flip also opens or shuts the cage gate. */
  function pullLever(player, objectId, location) {
    const replacement = LEVER_FLIPS.get(objectId);
    const lever = MapObjects.get(objectId, at(location), null);
    if (!lever) return;
    player.performAnimation(new Animation(LEVER_ANIMATION_ID));
    if (objectId === LEVER_A || objectId === LEVER_A_UP) player.getPacketSender().sendSoundEffect(LEVER_SOUND_ID, 1, 0);
    swapLoc({ id: objectId, ...location, face: lever.getFace() }, { id: replacement, ...location, face: lever.getFace() });
    // Ours: pulling ctlevera2 back down shuts the cage again (the recording pulls it up once).
    if (objectId === LEVER_A) swapLoc(CAGE_GATE, CAGE_GATE_OPEN);
    else if (objectId === LEVER_A_UP) swapLoc(CAGE_GATE_OPEN, CAGE_GATE);
  }

  /** The poisoned rats walk to the trough, then the gate, keel over and come back later. */
  function poisonCageRats() {
    const world = api.getWorld();
    if (!world?.getNpcs) return;
    let index = 0;
    for (const npc of [...world.getNpcs()]) {
      if (!npc || !CAGE_RAT_NPC_IDS.has(npc.getId()) || dyingCageRats.has(npc)) continue;
      dyingCageRats.add(npc);
      const deathTick = RAT_DEATH_TICKS[index++ % RAT_DEATH_TICKS.length];
      npc.setScriptedMovement?.(true);
      npc.getCombat?.()?.reset?.();
      const walk = (tile) => {
        const queue = npc.getMovementQueue?.();
        if (!queue) return;
        queue.reset();
        queue.addFirstStep?.(at(tile));
      };
      walk(RAT_TROUGH_TILE);
      TaskManager.submit(new CountdownTask(npc, RAT_TO_GATE_TICKS, () => walk(RAT_GATE_TILE)));
      TaskManager.submit(new CountdownTask(npc, deathTick, () => {
        const queue = npc.getMovementQueue?.();
        queue?.reset?.();
        queue?.setBlockMovement?.(true);
        npc.performAnimation?.(new Animation(RAT_DEATH_ANIMATION_ID));
        TaskManager.submit(new CountdownTask(npc, RAT_REMOVE_TICKS, () => {
          dyingCageRats.delete(npc);
          if (!npc.isRegistered?.()) return;
          api.removeNpc(npc);
          TaskManager.submit(new NPCRespawnTask(npc, RAT_RESPAWN_TICKS));
        }));
      }));
    }
  }

  function isCanonicalTrough(location) {
    return !!location &&
      location.z === CANONICAL_TROUGH_TILE.z &&
      location.y === CANONICAL_TROUGH_TILE.y &&
      (location.x === CANONICAL_TROUGH_TILE.x || location.x === CANONICAL_TROUGH_TILE.x + 1);
  }

  /** Cogs onto their spindle, rat poison onto the trough. */
  function handleItemOnObject(event) {
    const { player, itemId, objectId, location } = event;
    if (itemId === RAT_POISON_ITEM_ID && objectId === FOOD_TROUGH_OBJECT_ID) {
      if (!isCanonicalTrough(location)) return;
      event.handled = true;
      if (!questActive(player) || hasBit(player, BIT_RATS_POISONED)) return;
      player.getInventory().deleteAtSlot(event.itemSlot, 1);
      setBit(player, BIT_RATS_POISONED);
      // The four lines are game messages on the tick of arrival (tick 11424).
      whiteCogAction.set(player, "trough");
      startTranscript(api, player, KOJO_NPC_ID, PAGE, "white-cog");
      poisonCageRats();
      return;
    }
    if (!COG_ITEM_IDS.has(itemId)) return;
    event.handled = true;
    const expectedCog = COG_SPINDLE_BY_OBJECT.get(objectId);
    if (expectedCog === undefined || expectedCog !== itemId) {
      player.sendMessage("The cog doesn't seem to fit.");
      return;
    }
    if (hasBit(player, COG_BIT_BY_ITEM.get(itemId))) {
      player.sendMessage("You have already placed a cog here.");
      return;
    }
    if (!questActive(player)) return;
    player.getInventory().deleteNumber(itemId, 1);
    setBit(player, COG_BIT_BY_ITEM.get(itemId));
    player.sendMessage("The cog fits perfectly.");
    const stage = quest.getStage(player);
    if (stage >= STAGE_STARTED && stage < STAGE_ALL_PLACED) {
      quest.setStage(player, stage + 1);
    }
  }

  /** Bucket (or jug) of water used on the red-hot black cog: the same as taking it with one (Wiki). */
  function handleItemOnGroundItem(event) {
    if (!WATER_CONTAINERS.has(event.inventoryItemId) || event.groundItemId !== BLACK_COG_ITEM_ID) {
      return;
    }
    const { player, groundItem } = event;
    const manager = api.getItemOnGroundManager();
    // The cog that was clicked, when the player may take it: never another on its tile.
    if (!manager.canOperate(player, groundItem, manager.takeOperation(BLACK_COG_ITEM_ID))) return;
    // Answered like Take. A cog that is cool already has no use for water.
    const take = { player, groundItemId: BLACK_COG_ITEM_ID, groundItem, handled: false };
    take.selectedWater = {
      item: event.inventoryItem,
      slot: player.getInventory().getItems().indexOf(event.inventoryItem),
      waterId: event.inventoryItemId,
      emptyId: WATER_CONTAINERS.get(event.inventoryItemId),
    };
    handleGroundItemPickup(take);
    event.handled = take.handled;
  }

  /** The one-cog limit, the quest gates and the black cog's heat. */
  function handleGroundItemPickup(event) {
    const { player, groundItemId } = event;
    if (!COG_ITEM_IDS.has(groundItemId)) return;
    if (!questActive(player)) {
      event.handled = true;
      player.sendMessage(
        quest.isComplete(player)
          ? "You have already completed this quest."
          : "You must speak to Brother Kojo to begin this quest."
      );
      return;
    }
    if (carryingCog(player)) {
      event.handled = true;
      player.sendMessage("The cogs are too heavy to carry more than one at a time.");
      return;
    }
    if (groundItemId !== BLACK_COG_ITEM_ID || hasBit(player, BIT_COOLED)) return;
    // Nothing against the spell when the cog can be cooled; without water or gloves it gets the hand's box at the cast.
    if (event.casting && (wearingIceGloves(player) || waterContainer(player))) return;
    // Take with a bucket of water (or ice gloves) opens the box first; the cog is taken and the
    // bucket emptied as it is continued (ticks 11288-11293). Without either: the red-hot box.
    event.handled = true;
    if (!hasBlackCogSpace(player)) return;
    openBlackCogBox(player, event.groundItem, event.selectedWater);
  }

  /** The secret wall, the levers and the unhinged gate. */
  function handleObjectInteraction(event) {
    const { player, objectId, location } = event;
    if (objectId === PUSH_WALL_OBJECT_ID && sameTile(location, PUSH_WALL_TILE)) {
      event.handled = true;
      const wall = MapObjects.get(PUSH_WALL_OBJECT_ID, at(PUSH_WALL_TILE), null);
      if (wall) api.emitCustomEvent("door:open", { player, object: wall, handled: false });
      return;
    }
    if (LEVER_FLIPS.has(objectId)) {
      if (!location || location.y !== 9661 || (location.x !== 2591 && location.x !== 2593)) return;
      event.handled = true;
      pullLever(player, objectId, { x: location.x, y: location.y, z: location.z ?? 0 });
      return;
    }
    if (objectId !== DEATH_THROES_GATE_OBJECT_ID) return;
    event.handled = true;
    // Before the rats are poisoned the gate does not open ("This door does not seem to be
    // openable.", the Wiki's {{mes}}); afterwards its box, then the gate (Doors' pass-through).
    whiteCogAction.set(player, "door");
    const gate = MapObjects.get(DEATH_THROES_GATE_OBJECT_ID, at({ x: location.x, y: location.y, z: location.z ?? 0 }), null);
    if (gate && hasBit(player, BIT_RATS_POISONED)) ratGate.set(player, { gate, from: tileOf(player) });
    startTranscript(api, player, KOJO_NPC_ID, PAGE, "white-cog");
  }

  /**
   * The cage gate belongs to the lever, not to Doors: an ordinary Open let players in without the
   * lever and left lever and gate out of step (the lever's swap then found no gate). Not recorded;
   * ours, after the 2004 script: from outside it stays shut ("The door doesn't seem to open from
   * here..."); from inside it swings open as lever A does, and lever A goes up with it.
   */
  function handleCageGate(event) {
    const { player, objectId, location } = event;
    if (objectId !== CAGE_GATE.id || !sameTile(location, CAGE_GATE)) return;
    event.handled = true;
    if (player.getLocation().getX() > CAGE_GATE.x) {
      player.sendMessage("The door doesn't seem to open from here...");
      return;
    }
    if (!swapLoc(CAGE_GATE, CAGE_GATE_OPEN)) return;
    player.getPacketSender().sendSoundEffect(CAGE_GATE_SOUND_ID, 1, 0);
    const lever = MapObjects.get(LEVER_A, at(LEVER_A_TILE), null);
    if (lever) swapLoc({ id: LEVER_A, ...LEVER_A_TILE, face: lever.getFace() }, { id: LEVER_A_UP, ...LEVER_A_TILE, face: lever.getFace() });
  }

  function handleLogin({ player }) {
    refreshQuestList(player);
  }

  function forget({ player }) {
    pendingStart.delete(player);
    ratGate.delete(player);
    blackCogBox.delete(player);
  }

  api.persistAttribute(BITS_ATTRIBUTE);

  // The 3 November 2026 update's quest XP (Wiki: Update:Quest Month Kick Off, TFA Tweaks & More),
  // paid on completion; held back for a completion not played through (experience: false).
  const COMPLETION_XP = [[api.core.Skill.FIREMAKING, 1000, "Firemaking"]];
  function grantCompletionXp(player, _quest, options = {}) {
    if (options.experience === false) return;
    for (const [skill, amount] of COMPLETION_XP) player.getSkillManager().addExperiences(skill, amount);
  }

  function rewardOnCompletion(player, completed, options) {
    grantReward(player, completed, options);
    grantCompletionXp(player, completed, options);
  }

  quest = registerQuest(api, {
    key: "clock_tower",
    name: "Clock Tower",
    varpId: VARP_CLOCK_TOWER,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    // Durable saves stay on stage 6; the native wire needs value 8.
    varpValue(stage) {
      return stage >= STAGE_COMPLETE ? WIRE_COMPLETE : stage;
    },
    questPoints: 1,
    xpRewards: COMPLETION_XP.map(([skill, amount, label]) => ({ skillId: skill.getIndex(), amount, label })),
    rewardItemLabel: "500 Coins",
    // Jingle 152 and the black cog at zoom 400 on 78,125, in all eight recordings (rsprox.com
    // 36efc1fd9cb24b5da3ae15375a5dbe61 tick 811).
    completionJingleId: COMPLETION_JINGLE_ID,
    completionJingleLengthMs: 6325,
    scrollItemId: BLACK_COG_ITEM_ID,
    scrollItemZoom: SCROLL_ITEM_ZOOM,
    scrollItemPosition: [78, 125],
    buildJournal,
    onReward: rewardOnCompletion,
  });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:choice", talkEnded);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onItemOnGroundItem(handleItemOnGroundItem);
  api.onGroundItemPickup(handleGroundItemPickup, { atCast: true });
  api.onObjectInteraction(handleObjectInteraction);
  api.onCustomEvent("door:toggle", handleCageGate);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(forget);
};
