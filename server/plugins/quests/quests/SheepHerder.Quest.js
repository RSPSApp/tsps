/**
 * Sheep Herder (members).
 *
 * The words come from the "Sheep Herder", "Councillor Halgrive", "Doctor Orbon" and "Farmer Brumty"
 * transcript pages. Behaviour is taken from local rsprox recording 1003243 (revision 243, the whole
 * quest) unless a comment names another source; "t" is a tick of it. Eight recordings hold the herding:
 * 1001597, 1001677, 1002073, 1003051, 1003173, 1003174, 1003185 and 1003243.
 *
 * Stages (varp 60): 1 needs protective clothing, 2 disposing of the sheep, 3 complete.
 * Each sheep's progress is a varbit of varp 61 (2231 red, 2232 green, 2233 blue, 2234 yellow): 0 loose,
 * 1 in the pen, 2 dead, 6 incinerated, all back to 0 on completion. It is saved in DISPOSAL_ATTRIBUTE.
 *
 * Every sheep is the world's: the loose ones are 6179-6182, shared by all players, and the penned
 * ones 3990-3993, which a player sees only while their own varbit is 1.
 *
 * docs/quests/sheep-herder/README.md lists the evidence and what is still unrecorded.
 */
const { afterArrival, ignoreInputWhenDue } = require("../../objects/ArriveDelay");

module.exports = function registerSheepHerderQuest(api) {
  const {
    ActionDialogue,
    Animation,
    Bank,
    CountdownTask,
    DialogueChainBuilder,
    Equipment,
    Item,
    ItemIdentifiers,
    Location,
    NpcIdentifiers,
    ObjectIdentifiers,
    RegionManager,
    Skill,
    Sounds,
    StatementDialogue,
    Task,
    TaskManager,
    World,
  } = api.core;
  const { registerQuest, refreshQuestList, startTranscript, questStartMessage } = require("../QuestRuntime");

  const PAGE = "Sheep Herder";
  const HALGRIVE_NPC_IDS = new Set([
    NpcIdentifiers.COUNCILLOR_HALGRIVE,
    NpcIdentifiers.COUNCILLOR_HALGRIVE_2,
    NpcIdentifiers.COUNCILLOR_HALGRIVE_3,
    NpcIdentifiers.COUNCILLOR_HALGRIVE_4,
  ]);
  const ORBON_NPC_ID = NpcIdentifiers.DOCTOR_ORBON;
  const BRUMTY_NPC_ID = NpcIdentifiers.FARMER_BRUMTY;

  const VARP_SHEEP_HERDER = 60;
  const BUSY_VARBIT = 12393;
  const MESSAGE_BOX_GROUP = 229; // messagebox
  const STAGE_STARTED = 1;
  const STAGE_DISPOSING = 2;
  const STAGE_COMPLETE = 3;

  /** A sheep's progress, as its varbit has it. */
  const LOOSE = 0;
  const PENNED = 1;
  const DEAD = 2;
  const INCINERATED = 6;
  const DISPOSAL_ATTRIBUTE = "quest.sheep_herder.disposal";

  const FEED_ITEM_ID = ItemIdentifiers.SHEEP_FEED;
  const POISON_ITEM_ID = ItemIdentifiers.POISON;
  const PROD_ITEM_ID = ItemIdentifiers.CATTLEPROD;
  const JACKET_ITEM_ID = ItemIdentifiers.PLAGUE_JACKET;
  const TROUSERS_ITEM_ID = ItemIdentifiers.PLAGUE_TROUSERS;
  const COINS_ITEM_ID = ItemIdentifiers.COINS;
  const SUIT_COST = 100;
  const REWARD_COINS = 3100;
  const HUNTER_XP = 1000;

  const INCINERATOR_LOC_ID = ObjectIdentifiers.INCINERATOR; // 165
  const GATE_LOC_IDS = new Set([ObjectIdentifiers.GATE_14, ObjectIdentifiers.GATE_15]); // 166, 167

  const PROD_ANIM = 799; // cattleprod
  const FURNACE_ANIM = 3243; // human_fai_furnace
  const SHEEP_DEATH_ANIM = 5336; // sheep_update_death
  const PROD_SOUND = 756; // cattleprod
  const PROD_SOUND_RADIUS = 5;
  const FURNACE_SOUND = 2725; // furnace
  const COMPLETION_JINGLE = 154; // quest complete 3

  /** `world` is the loose sheep, `penned` the one in the enclosure, which stands on `pen`. */
  const SHEEP = [
    { nth: "first", varbit: 2231, world: 6179, penned: 3990, pen: [2597, 3362], bones: ItemIdentifiers.SHEEP_BONES_1_ },
    { nth: "second", varbit: 2232, world: 6180, penned: 3991, pen: [2598, 3361], bones: ItemIdentifiers.SHEEP_BONES_2_ },
    { nth: "third", varbit: 2233, world: 6181, penned: 3992, pen: [2597, 3360], bones: ItemIdentifiers.SHEEP_BONES_3_ },
    { nth: "fourth", varbit: 2234, world: 6182, penned: 3993, pen: [2596, 3359], bones: ItemIdentifiers.SHEEP_BONES_4_ },
  ];
  const INDEX_BY_WORLD_NPC = new Map(SHEEP.map((sheep, index) => [sheep.world, index]));
  const INDEX_BY_PENNED_NPC = new Map(SHEEP.map((sheep, index) => [sheep.penned, index]));
  const INDEX_BY_BONES = new Map(SHEEP.map((sheep, index) => [sheep.bones, index]));

  /** Tiles a prod sends the sheep: 227 of the recordings' unbroken runs are 4 tiles, the rest met something. */
  const PROD_TILES = 4;
  /**
   * Where a sheep that cannot go straight on is nudged, one tile: the first open one. The order fits all
   * 35 blocked prods in the recordings.
   */
  const NUDGE_ORDER = [[1, 0], [0, -1], [0, 1], [-1, 0]];
  /**
   * What a prodded sheep says before it turns for home (Wiki: one that goes "Baa" returns to its initial
   * location), standing or still running: 32 of the 34 turns in six recordings of the herding follow one. It is
   * the sheep's ambient line (NpcChatter, every 20 to 38 ticks); the herded sheep said it on 52 of 1,634 ticks.
   */
  const HOMEWARD_LINE = "Baa";
  /** A sheep prodded within this many tiles of the gate, counting the step it is taking, jumps in (all 21 jumps). */
  const GATE = [2594, 3362];
  const JUMP_RANGE = 2;
  /** It lands on one of these, just inside the gate, then goes to its place in the pen. */
  const LANDING_TILES = [[2595, 3361], [2595, 3362]];
  const LANDING_TICKS = 2;
  const JUMP_TICKS = 4;
  /**
   * Ours: ticks until a penned sheep is back at its start for the next player. The recordings only bound it:
   * the soonest one came back into view was 50 ticks on (t999 to t1049).
   */
  const RESPAWN_TICKS = 50;
  const COLLAPSE_TICKS = 3;
  const BURN_TICKS = 3;
  const BONES_DESPAWN_TICKS = 200;

  const START_FEED_LINE = "Please also take this poisoned sheep feed";
  const REWARD_LINE = "And in recognition of your service";
  /** Asked only by the two accounts that had finished Plague City and Biohazard (1002073, 1003173). */
  const PLAGUE_DOUBT_LINES = ["Are you sure it's the plague?", "Well the mourners seemed convinced"];
  /** Player heads to Halgrive that differ from the same words elsewhere (chathead-animations.json keys on the words). */
  const PLAYER_HEADS = new Map([["What's wrong?", 554], ["Yes, I have.", 588]]);
  // Councillor Halgrive and the Sheep Herder page both carry the start hand-out.
  const FEED_STEP_IDS = new Set(["4mmYvE", "7B3NJr", "RZpIEQ"]);
  const SUIT_STEP_ID = "DpeZ6M";
  /** The refusals live shows in a message box: penned already, bones carried, prodding or poisoning a penned sheep, burning unkilled bones. */
  const BOX_STEP_IDS = new Set(["OigJBk", "_C-c_l", "B5EdeV", "1Shi3Y", "dcD7-K"]);

  const JOURNAL_STARTED = [
    "@qj_normal@I spoke to @qj_highlight@Councillor Halgrive@qj_normal@ north of @qj_highlight@Ardougne Zoo@qj_normal@. He",
    "@qj_highlight@@qj_normal@asked me to help deal with some @qj_highlight@Diseased Sheep@qj_normal@ north of the",
    "@qj_highlight@@qj_normal@city. He gave me some @qj_highlight@Poisoned Sheep Feed@qj_normal@ to do this. He",
    "@qj_highlight@@qj_normal@also told me to get some @qj_highlight@Protective Clothing@qj_normal@ from @qj_highlight@Doctor",
    "@qj_normal@@qj_highlight@Orbon@qj_normal@ before I begin. I can find him in the chapel in @qj_highlight@East",
    "@qj_normal@@qj_highlight@Ardougne@qj_normal@.",
  ];
  const JOURNAL_TOLD = [
    "<str>I spoke to Councillor Halgrive north of Ardougne Zoo. He",
    "<str>asked me to help deal with some Diseased Sheep north of the",
    "<str>city.",
  ];
  const JOURNAL_SUIT = [
    "@qj_normal@I purchased some @qj_highlight@Protective Clothing@qj_normal@ from @qj_highlight@Doctor Orbon@qj_normal@ to",
    "@qj_highlight@@qj_normal@protect me from the @qj_highlight@Diseased Sheep@qj_normal@. I can now deal with them.",
  ];
  const JOURNAL_SUIT_LOST = [
    "@qj_highlight@@qj_normal@I should be able to buy more @qj_highlight@Protective Clothing@qj_normal@ from @qj_highlight@Doctor",
    "@qj_normal@@qj_highlight@Orbon@qj_normal@ if needed.",
  ];
  const JOURNAL_ALL_BURNT = [
    "@qj_normal@I managed to herd all of the @qj_highlight@Diseased Sheep@qj_normal@ into a pen. I then",
    "@qj_highlight@@qj_normal@safely disposed of them. I should return to @qj_highlight@Councillor Halgrive@qj_normal@",
    "@qj_highlight@@qj_normal@and let him know.",
  ];

  let quest;
  /** Prodded sheep still walking or standing where they were left: npc -> { step, left, cycle, scripted, task }. */
  const prodded = new Map();
  /** Sheep in the middle of the jump into the pen, or away until they respawn. */
  const jumping = new Set();
  /** Players held by a jump, a feeding or the incinerator: player -> { settle }. */
  const busy = new Map();
  /** Players with a scene's last box open: they can move, but busy stays on. */
  const reading = new WeakSet();

  // ==========================================================================
  // State
  // ==========================================================================

  const held = (player, itemId) => player.getInventory().getAmount(itemId) > 0;
  const wornId = (player, slot) => player.getEquipment().get(slot)?.getId?.();
  const isDisposing = (player) => quest.getStage(player) === STAGE_DISPOSING;

  function progress(player, index) {
    return ((Number(player.getAttribute(DISPOSAL_ATTRIBUTE)) || 0) >>> (index * 3)) & 0x7;
  }

  function setProgress(player, index, value) {
    const shift = index * 3;
    const current = Number(player.getAttribute(DISPOSAL_ATTRIBUTE)) || 0;
    player.setAttribute(DISPOSAL_ATTRIBUTE, (current & ~(0x7 << shift)) | (value << shift));
    player.getPacketSender().sendVarbit(SHEEP[index].varbit, value);
  }

  function sendSheepVarbits(player) {
    SHEEP.forEach((sheep, index) => player.getPacketSender().sendVarbit(sheep.varbit, progress(player, index)));
  }

  const allSheepBurnt = (player) => SHEEP.every((_, index) => progress(player, index) === INCINERATED);

  function wearingSuit(player) {
    return wornId(player, Equipment.BODY_SLOT) === JACKET_ITEM_ID && wornId(player, Equipment.LEG_SLOT) === TROUSERS_ITEM_ID;
  }

  /** Carried or worn: Doctor Orbon sells no second suit to a player wearing theirs (t1289). */
  function hasSuit(player) {
    return (held(player, JACKET_ITEM_ID) || wornId(player, Equipment.BODY_SLOT) === JACKET_ITEM_ID)
      && (held(player, TROUSERS_ITEM_ID) || wornId(player, Equipment.LEG_SLOT) === TROUSERS_ITEM_ID);
  }

  const MOURNER_OUTFIT = [
    [Equipment.HEAD_SLOT, ItemIdentifiers.GAS_MASK],
    [Equipment.BODY_SLOT, ItemIdentifiers.MOURNER_TOP],
    [Equipment.LEG_SLOT, ItemIdentifiers.MOURNER_TROUSERS],
    [Equipment.HANDS_SLOT, ItemIdentifiers.MOURNER_GLOVES],
    [Equipment.FEET_SLOT, ItemIdentifiers.MOURNER_BOOTS],
    [Equipment.CAPE_SLOT, ItemIdentifiers.MOURNER_CLOAK],
  ];
  const wearingMournerOutfit = (player) => MOURNER_OUTFIT.every(([slot, itemId]) => wornId(player, slot) === itemId);

  /** Asks the quest registry about a neighbouring quest. */
  function otherQuest(player, key, question) {
    const request = { player, key };
    api.emitCustomEvent(`quest:is-${question}`, request);
    return request[question] === true;
  }

  // ==========================================================================
  // Journal
  // ==========================================================================

  /** Dead with its bones out of the pack reads as a sheep still to find (t1158): another can be herded. */
  function sheepLine(player, sheep, index) {
    switch (progress(player, index)) {
      case PENNED:
        return `@qj_normal@I have herded the ${sheep.nth} sheep ${index === 0 ? "into" : "to"} the pen. Now I must kill it.`;
      case DEAD:
        if (held(player, sheep.bones)) return `@qj_normal@I have killed the ${sheep.nth} sheep. Now I must incinerate its bones.`;
        break;
      case INCINERATED:
        // Ours: no recording opens the journal with some of the sheep incinerated and others not.
        return `<str>I have incinerated the bones of the ${sheep.nth} sheep.`;
    }
    return `@qj_normal@I must find the ${sheep.nth} sheep and herd it into the pen.`;
  }

  function buildJournal(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE_STARTED) {
      return [
        "I can start this quest by speaking to <col=800000>Councillor Halgrive</col>",
        "outside the church near the East Ardougne zoo.",
      ];
    }
    if (stage === STAGE_STARTED) return [...JOURNAL_STARTED];
    if (stage >= STAGE_COMPLETE) {
      // Ours: the completed journal is not recorded.
      return [
        ...JOURNAL_TOLD,
        "<str>I herded the sheep into a pen and safely disposed of them.",
        "",
        "<col=ff0000>QUEST COMPLETE!",
      ];
    }
    if (allSheepBurnt(player)) return [...JOURNAL_TOLD, ...JOURNAL_ALL_BURNT];
    return [
      ...JOURNAL_TOLD,
      ...JOURNAL_SUIT,
      ...(hasSuit(player) ? [] : JOURNAL_SUIT_LOST),
      ...SHEEP.flatMap((sheep, index) => ["", sheepLine(player, sheep, index)]),
    ];
  }

  // ==========================================================================
  // Conversations
  // ==========================================================================

  /** Plays one short transcript variant of the quest page: the player's own lines, or none. */
  const speak = (player, variant) => startTranscript(api, player, BRUMTY_NPC_ID, PAGE, variant);

  function halgriveVariant(player, stage) {
    if (stage >= STAGE_COMPLETE) {
      // Song of the Elves has its own Halgrive conversations, during it and after it.
      if (otherQuest(player, "song_of_the_elves", "started")) return null;
      return wearingMournerOutfit(player)
        ? "standard-dialogue-after-sheep-herder-while-wearing-a-mourner-outfit"
        : "standard-dialogue-after-sheep-herder";
    }
    if (stage < STAGE_STARTED) return "starting-out-talking-to-councillor-halgrive";
    if (stage >= STAGE_DISPOSING) {
      if (allSheepBurnt(player)) return "finishing-up-talking-to-councillor-halgrive-after-burning-all-bones";
      // Ours: feed lost at this stage is not recorded; only his first reminder replaces it.
      if (held(player, FEED_ITEM_ID)) return "starting-out-talking-to-councillor-halgrive-after-getting-the-gear";
    }
    return "starting-out-talking-to-councillor-halgrive-talking-to-councillor-halgrive-again";
  }

  function orbonVariant(player, stage) {
    if (stage === STAGE_STARTED) return "starting-out-talking-to-doctor-orbon";
    // Still "Not yet." with every sheep incinerated (t1289, and the Wiki's trivia).
    if (stage === STAGE_DISPOSING) return "starting-out-talking-to-doctor-orbon-talking-to-doctor-orbon-again";
    if (otherQuest(player, "song_of_the_elves", "complete")) return "standard-dialogue-after-song-of-the-elves";
    if (otherQuest(player, "song_of_the_elves", "started")) return null;
    if (wearingMournerOutfit(player)) return "standard-dialogue-when-speaking-to-doctor-orbon-while-wearing-a-full-set-of-mourner-gear";
    return stage >= STAGE_COMPLETE ? "standard-dialogue-after-sheep-herder" : "standard-dialogue-before-song-of-the-elves";
  }

  function brumtyVariant(player, stage) {
    if (stage < STAGE_STARTED) return "before-sheep-herder";
    if (stage === STAGE_STARTED) return "starting-out-talking-to-farmer-brunty";
    if (stage === STAGE_DISPOSING) return "herding-the-sheep-talking-to-farmer-brumty";
    return otherQuest(player, "song_of_the_elves", "complete")
      ? "after-the-completion-of-song-of-the-elves"
      : "after-the-completion-of-sheep-herder";
  }

  function selectVariant({ npcId, player }) {
    const stage = quest.getStage(player);
    if (HALGRIVE_NPC_IDS.has(npcId)) return halgriveVariant(player, stage);
    if (npcId === ORBON_NPC_ID) return orbonVariant(player, stage);
    if (npcId === BRUMTY_NPC_ID) return brumtyVariant(player, stage);
    return null;
  }

  function answerCondition({ player, text }) {
    const value = String(text).toLowerCase();
    const coins = player.getInventory().getAmount(COINS_ITEM_ID);
    const slots = player.getInventory().getFreeSlots();
    if (value.includes("lost the sheep feed")) return !held(player, FEED_ITEM_ID);
    if (value.includes("still has the sheep feed")) return held(player, FEED_ITEM_ID);
    if (value.includes("not 2 free inventory spaces")) return coins >= SUIT_COST && slots < 2;
    if (value.includes("2 free inventory spaces")) return coins >= SUIT_COST && slots >= 2;
    if (value.includes("doesn't have 100 coins") || value.includes("does not have the 100 coins")
      || value.includes("does not have 100 coins")) return coins < SUIT_COST;
    if (value.includes("has 100 coins")) return coins >= SUIT_COST;
    if (value.includes("does not have the gear")) return !hasSuit(player);
    if (value.includes("has the gear in their inventory")) return hasSuit(player);
    return null;
  }

  /** The feed goes into the pack; one already carried is not doubled. */
  function giveFeed(player) {
    if (!held(player, FEED_ITEM_ID)) player.getInventory().forceAdd(player, new Item(FEED_ITEM_ID, 1));
  }

  /**
   * Continuing Halgrive's feed line starts the quest, on the tick the item box that hands the feed over opens
   * (rsprox.com 93ca230a5cb74b7a9a70a1184af3e23b t258 to t263 and five more recordings).
   */
  function startQuest(player) {
    if (quest.getStage(player) >= STAGE_STARTED) return;
    quest.setStage(player, STAGE_STARTED);
    player.sendMessage(questStartMessage(player, quest.name));
  }

  /**
   * Continuing his 3,000 coins line pays everything at once: the stage, the 3,100 coins, the experience and
   * the scroll (rsprox.com 157fad2b7c7049c39bd04be6af5c4207 t292 to t297 and five more recordings).
   */
  function finishQuest(player) {
    if (!isDisposing(player) || !allSheepBurnt(player)) return;
    const feed = player.getInventory().getAmount(FEED_ITEM_ID);
    if (feed > 0) player.getInventory().deleteNumber(FEED_ITEM_ID, feed);
    player.getPacketSender().sendInterfaceRemoval();
    quest.complete(player);
  }

  function handleLine(request) {
    if (!HALGRIVE_NPC_IDS.has(request.npcId) || typeof request.text !== "string") return;
    const { player, text } = request;
    if (typeof request.step?.player === "string" && PLAYER_HEADS.has(text)) request.expression = PLAYER_HEADS.get(text);
    if (text.startsWith(START_FEED_LINE)) request.after = () => startQuest(player);
    else if (text.startsWith(REWARD_LINE)) request.after = () => finishQuest(player);
    else if (PLAGUE_DOUBT_LINES.some((line) => text.startsWith(line)) && quest.getStage(player) < STAGE_STARTED) {
      request.skip = !otherQuest(player, "biohazard", "complete");
    }
  }

  function sellSuit(event) {
    const { player } = event;
    const stage = quest.getStage(player);
    const inventory = player.getInventory();
    if ((stage !== STAGE_STARTED && stage !== STAGE_DISPOSING)
      || inventory.getAmount(COINS_ITEM_ID) < SUIT_COST || inventory.getFreeSlots() < 2) {
      event.end = true;
      return;
    }
    inventory.deleteNumber(COINS_ITEM_ID, SUIT_COST);
    inventory.adds(JACKET_ITEM_ID, 1);
    inventory.adds(TROUSERS_ITEM_ID, 1);
    event.box = { items: [JACKET_ITEM_ID, TROUSERS_ITEM_ID] };
    if (stage === STAGE_STARTED) quest.setStage(player, STAGE_DISPOSING);
  }

  function handleAction(event) {
    if (event.kind !== "message") return;
    if (BOX_STEP_IDS.has(event.stepId)) event.box = { statement: true };
    else if (event.stepId === SUIT_STEP_ID && event.npcId === ORBON_NPC_ID) sellSuit(event);
    else if (FEED_STEP_IDS.has(event.stepId) && HALGRIVE_NPC_IDS.has(event.npcId)) {
      giveFeed(event.player);
      event.box = { items: [FEED_ITEM_ID] };
    }
  }

  // ==========================================================================
  // Holding the player
  // ==========================================================================

  const sendBusy = (player, value) => player.getPacketSender().sendVarbit(BUSY_VARBIT, value);

  /**
   * Holds the player still. `settle` finishes what a logout would otherwise cut short. The client is told
   * a tick later, or at once when an arrive delay already held them (`delayed`): 157fad2b7c7049c39bd04be6af5c4207
   * t81 and t82, t103 and t104, t215 and t216, against t207.
   */
  function hold(player, settle, delayed = false) {
    const state = { settle };
    busy.set(player, state);
    player.getMovementQueue().reset().setBlockMovement(true);
    if (delayed) sendBusy(player, 1);
    else TaskManager.submit(new CountdownTask(player, 1, () => {
      if (busy.get(player) === state) sendBusy(player, 1);
    }));
    return state;
  }

  /** Whether `state` still held the player; they can move again either way. `boxNext`: busyUntilRead turns busy off. */
  function release(player, state, boxNext = false) {
    if (busy.get(player) !== state) return false;
    busy.delete(player);
    player.getMovementQueue().setBlockMovement(false);
    if (!boxNext) sendBusy(player, 0);
    return true;
  }

  /** Opens the box that ends a scene. Busy goes off as it closes (157fad2b7c7049c39bd04be6af5c4207 t85 to t89). */
  function busyUntilRead(player, text) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)));
    reading.add(player);
  }

  /** Its continue closes it, and so does any other click (31ae2e183e8f41c5b7bbb6367b949c67 t1455, the gate). */
  function handleInterfaceClosed({ player }) {
    if (!reading.has(player) || player.getPacketSender().getChatboxGroupId() === MESSAGE_BOX_GROUP) return;
    reading.delete(player);
    if (!busy.has(player)) sendBusy(player, 0);
  }

  // ==========================================================================
  // Prodding the loose sheep
  // ==========================================================================

  /**
   * Live moves the sheep first and handles the prod after: the prod's sound comes from the tile the sheep
   * steps onto that tick (410 of 410 prods on a walking sheep). Here the prod comes first, so everything it
   * decides is counted from the tile this tick's step will reach.
   */
  function pendingStep(npc) {
    const next = npc.getMovementQueue().pointsReturn()[0]?.position;
    if (!next) return null;
    const at = npc.getLocation();
    const step = [Math.sign(next.getX() - at.getX()), Math.sign(next.getY() - at.getY())];
    return (step[0] !== 0 || step[1] !== 0) && canStep(npc, at, step) ? step : null;
  }

  /** Straight away from the player; from the same or a diagonal tile, the way the player faces. */
  function pushDirection(player, at) {
    const from = player.getLocation();
    const dx = Math.sign(at.getX() - from.getX());
    const dy = Math.sign(at.getY() - from.getY());
    if ((dx === 0) !== (dy === 0)) return [dx, dy];
    const facing = player.getFacingDirection?.();
    const faceX = Math.sign(facing?.getX?.() ?? 0);
    const faceY = Math.sign(facing?.getY?.() ?? 0);
    if ((faceX === 0) !== (faceY === 0)) return [faceX, faceY];
    return dx !== 0 ? [dx, 0] : [0, -1];
  }

  const canStep = (npc, at, [dx, dy]) => npc.getMovementQueue().canWalkTo(at.transform(dx, dy), at);

  /** Whether the map lets it step there. Somebody standing in the way only makes it wait (driveSheep). */
  const isOpen = (npc, at, [dx, dy]) =>
    RegionManager.canMovestart(at, at.transform(dx, dy), npc.getSize(), npc.getSize(), npc.getWalkClipArea());

  /** An open side with somebody on it still counts: the sheep waits for it (2ffabf3c62dd482587cd002761c781e9 t28652 to t28655). */
  function nudgeDirection(player, npc, at) {
    return NUDGE_ORDER.find((step) => !at.transform(...step).equals(player.getLocation()) && isOpen(npc, at, step));
  }

  /** Gives the sheep back to its own wandering, which walks it home when it is far from it. */
  function releaseSheep(npc) {
    prodded.get(npc)?.task.stop();
  }

  function driveSheep(npc) {
    const state = prodded.get(npc);
    if (!npc.isRegistered()) return releaseSheep(npc);
    // The first step is the tick after the prod.
    const sinceProd = World.getProcessCycle() - state.cycle;
    if (sinceProd === 0) return;
    if (World.getProcessCycle() > state.homewardFrom) return releaseSheep(npc);
    if (state.left > 0 && canStep(npc, npc.getLocation(), state.step)) {
      state.left--;
      npc.getMovementQueue().reset();
      npc.getMovementQueue().walkStep(...state.step);
      return;
    }
    // Somebody standing in its way only makes it wait: it goes on once they have left (93ca230a5cb74b7a9a70a1184af3e23b
    // t458 to t461, with the player on its fourth tile, and nine more runs).
    if (!isOpen(npc, npc.getLocation(), state.step)) state.left = 0;
  }

  /** On its "Baa" a standing sheep turns for home at once, a running one after the step it is taking (7cbe4841 t57, t58). */
  function turnForHome({ npc, text }) {
    const state = prodded.get(npc);
    if (!state || text !== HOMEWARD_LINE) return;
    if (state.left > 0) state.homewardFrom = World.getProcessCycle();
    else releaseSheep(npc);
  }

  /** `pending` is the step it was already taking this tick: it still takes that one, then turns. */
  function runSheep(npc, pending, step, tiles) {
    npc.getMovementQueue().reset();
    if (pending) npc.getMovementQueue().walkStep(...pending);
    let state = prodded.get(npc);
    if (!state) {
      const task = new Task(1, npc);
      state = { scripted: npc.isScriptedMovement(), task };
      const stop = task.stop.bind(task);
      // However the task ends (its own release, or a cancellation from outside), the sheep is let go.
      task.stop = () => {
        stop();
        if (prodded.get(npc) !== state) return;
        prodded.delete(npc);
        npc.setScriptedMovement(state.scripted);
      };
      task.execute = () => driveSheep(npc);
      prodded.set(npc, state);
      npc.setScriptedMovement(true);
      TaskManager.submit(task);
    }
    Object.assign(state, { step, left: tiles, homewardFrom: Infinity, cycle: World.getProcessCycle() });
  }

  const besideGate = (location) =>
    Math.max(Math.abs(location.getX() - GATE[0]), Math.abs(location.getY() - GATE[1])) <= JUMP_RANGE;

  /** The sheep jumps the gate, goes to its place in the pen, and is swapped for the penned one (t768 to t772). */
  function jumpIntoPen(player, npc, index) {
    releaseSheep(npc);
    jumping.add(npc);
    const scripted = npc.isScriptedMovement();
    npc.setScriptedMovement(true);
    const level = npc.getLocation().getZ();
    const state = hold(player, () => setProgress(player, index, PENNED));
    // In view both times, as live teleports it: a plain moveTo drops it for a tick, and its cry with it.
    npc.teleportInView(new Location(...LANDING_TILES[Math.floor(Math.random() * LANDING_TILES.length)], level));
    TaskManager.submit(new CountdownTask(npc, LANDING_TICKS, () => npc.teleportInView(new Location(...SHEEP[index].pen, level))));
    TaskManager.submit(new CountdownTask(npc, JUMP_TICKS, () => {
      npc.setVisible(false);
      npc.moveTo(npc.getSpawnPosition());
      TaskManager.submit(new CountdownTask(npc, RESPAWN_TICKS, () => {
        jumping.delete(npc);
        npc.setScriptedMovement(scripted);
        npc.setVisible(true);
      }));
      if (!release(player, state, true)) return;
      setProgress(player, index, PENNED);
      busyUntilRead(player, "The sheep obligingly jumps over the gate and into the enclosure!");
    }));
  }

  /** Why this player's prod does nothing; null when it moves the sheep. */
  function refuseProd(player, index) {
    if (!wearingSuit(player)) {
      // Ours: the suit is asked for before the cattleprod, the order the RuneScape 3 transcript lists them.
      return () => speak(player, "herding-the-sheep-prod-sheep-when-not-wearing-suit");
    }
    if (wornId(player, Equipment.WEAPON_SLOT) !== PROD_ITEM_ID) {
      return () => speak(player, "herding-the-sheep-prod-sheep-without-the-cattleprod");
    }
    if (!isDisposing(player)) return null;
    if (progress(player, index) === PENNED) return () => speak(player, "herding-the-sheep-prodding-the-same-colour-sheep-again");
    if (held(player, SHEEP[index].bones)) {
      return () => speak(player, "herding-the-sheep-prodding-sheep-while-carrying-that-sheep-s-bones");
    }
    return null;
  }

  function prodLooseSheep(player, npc, index) {
    const refuse = refuseProd(player, index);
    if (refuse) {
      refuse();
      return;
    }
    const pending = pendingStep(npc);
    const at = pending ? npc.getLocation().transform(...pending) : npc.getLocation();
    // Ours: with the sheep incinerated, or outside the quest, a prod still moves it but never into the pen.
    const jumps = isDisposing(player) && progress(player, index) !== INCINERATED && besideGate(at);
    player.performAnimation(new Animation(PROD_ANIM));
    npc.forceChat("BAAAAA!");
    if (jumps) {
      player.getPacketSender().sendSound(PROD_SOUND, 1, 0);
      jumpIntoPen(player, npc, index);
      return;
    }
    Sounds.playAreaSound({
      soundId: PROD_SOUND, source: npc, x: at.getX(), y: at.getY(), level: at.getZ(), loops: 1, radius: PROD_SOUND_RADIUS,
    });
    const ahead = pushDirection(player, at);
    if (isOpen(npc, at, ahead)) runSheep(npc, pending, ahead, PROD_TILES);
    else runSheep(npc, pending, nudgeDirection(player, npc, at) ?? ahead, 1);
  }

  function handleNpcInteraction(event) {
    const { player, npc } = event;
    const loose = INDEX_BY_WORLD_NPC.get(npc?.getId?.());
    const penned = INDEX_BY_PENNED_NPC.get(npc?.getId?.());
    if (loose === undefined && penned === undefined) return;
    if (String(event.definition?.getActions?.()?.[event.clickType - 1]).toLowerCase() !== "prod") return;
    event.handled = true;
    if (busy.has(player) || jumping.has(npc)) return;
    if (penned !== undefined) speak(player, "herding-the-sheep-prodding-sheep-already-inside-the-enclosure");
    else prodLooseSheep(player, npc, loose);
  }

  // ==========================================================================
  // Killing and incinerating
  // ==========================================================================

  /** The feed stays in the pack (t1128). The sheep falls once the first box is continued, and is dead 3 ticks on. */
  function feedSheep(player, npc, index) {
    const state = hold(player, () => {});
    const box = new StatementDialogue(0, "You feed some poisoned sheep-food to the sheep.<br>It happily eats it.");
    let eaten = false;
    const collapse = () => {
      eaten = true;
      player.getPacketSender().sendInterfaceRemoval();
      npc.performAnimation(new Animation(SHEEP_DEATH_ANIM));
      TaskManager.submit(new CountdownTask(player, COLLAPSE_TICKS, () => {
        if (release(player, state, true)) dropBones(player, npc, index);
      }));
    };
    player.getDialogueManager().startDialogues(
      new DialogueChainBuilder().add(box).add(new ActionDialogue(1, { execute: collapse }))
    );
    // A box closed without its continue leaves the sheep alive and the player free.
    const watch = new Task(1, player);
    watch.execute = () => {
      if (eaten || busy.get(player) !== state) return watch.stop();
      if (player.getDialogueManager().getCurrent() === box) return;
      watch.stop();
      release(player, state);
    };
    TaskManager.submit(watch);
  }

  function dropBones(player, npc, index) {
    const { bones, penned } = SHEEP[index];
    setProgress(player, index, DEAD);
    api.getItemOnGroundManager().registerLocation(player, new Item(bones, 1), npc.getLocation().clone(), player.getPrivateArea(), {
      goesGlobal: false,
      despawnDelay: BONES_DESPAWN_TICKS,
    });
    busyUntilRead(player, "You watch as the sheep collapses dead onto the floor.");
    api.emitCustomEvent("drops:received", { player, drops: [{ itemId: bones, amount: 1 }] });
    api.emitCustomEvent("loot-tracker:add-npc", { player, npcId: penned, items: [[bones, 1]] });
  }

  function handleItemOnNpc(event) {
    const { player, itemId } = event;
    if (itemId !== FEED_ITEM_ID && itemId !== POISON_ITEM_ID) return;
    const npcId = event.target?.getId?.();
    if (itemId === FEED_ITEM_ID && INDEX_BY_WORLD_NPC.has(npcId)) {
      event.handled = true;
      speak(player, "herding-the-sheep-use-feed-on-sheep-outside-enclosure");
      return;
    }
    const index = INDEX_BY_PENNED_NPC.get(npcId);
    if (index === undefined) return;
    event.handled = true;
    if (busy.has(player) || progress(player, index) !== PENNED) return;
    if (itemId === POISON_ITEM_ID) {
      speak(player, "herding-the-sheep-using-sheep-feed-on-sheep-inside-enclosure-using-poison-on-the-sheep");
    } else if (!wearingSuit(player)) {
      speak(player, "herding-the-sheep-using-sheep-feed-on-sheep-inside-enclosure-without-the-protection-clothing");
    } else feedSheep(player, event.target, index);
  }

  /** Wiki, Sheep bones (1): "Incinerating the bones will remove any duplicates the player may have in their bank." */
  function removeBankedBones(player, bones) {
    player.getBanks().forEach((bank, tab) => {
      const amount = tab === Bank.BANK_SEARCH_TAB_INDEX ? 0 : Number(bank?.getAmount(bones) ?? 0);
      if (amount > 0) bank.deleteNumber(bones, amount);
    });
  }

  function handleItemOnObject(event) {
    if (event.objectId !== INCINERATOR_LOC_ID) return;
    const index = INDEX_BY_BONES.get(event.itemId);
    if (index === undefined) return;
    const { player } = event;
    event.handled = true;
    if (busy.has(player)) return;
    if (progress(player, index) !== DEAD && progress(player, index) !== INCINERATED) {
      speak(player, "herding-the-sheep-using-sheep-bones-on-the-incinerator-while-that-sheep-is-in-the-pen");
      return;
    }
    const walkedUp = player.getMovementQueue().didMovePreviousCycle();
    afterArrival(api.core, player, () => burnBones(player, index, walkedUp));
  }

  /**
   * Bones burn on the tick after the player reaches the incinerator plus live's arrive delay, or at once for a
   * player already there (157fad2b7c7049c39bd04be6af5c4207: last step t205, bones in t207; clicked again there, t215).
   */
  function burnBones(player, index, walkedUp) {
    const { bones } = SHEEP[index];
    if (busy.has(player) || !held(player, bones) || player.isTeleportingReturn()) return;
    player.getInventory().deleteNumber(bones, 1);
    removeBankedBones(player, bones);
    player.sendMessage("You put the remains into the furnace.");
    player.performAnimation(new Animation(FURNACE_ANIM));
    player.getPacketSender().sendSound(FURNACE_SOUND, 1, 0);
    const burnt = () => {
      if (isDisposing(player)) setProgress(player, index, INCINERATED);
    };
    const state = hold(player, burnt, walkedUp);
    TaskManager.submit(new CountdownTask(player, BURN_TICKS, () => {
      if (!release(player, state)) return;
      burnt();
      player.sendMessage("The remains burn to dust.");
    }));
  }

  // ==========================================================================
  // The gate and the suit
  // ==========================================================================

  /**
   * The enclosure gate refuses entry without the suit (t400). Doors.plugin owns the gate's Open and asks
   * here first (door:toggle); with the suit, or on the way out, it swings the gate as usual.
   */
  function guardPenGate(request) {
    if (request.handled || !request.player || !GATE_LOC_IDS.has(request.objectId)) return;
    const { player, location } = request;
    if (player.getLocation().getX() > location.x || wearingSuit(player)) return;
    request.handled = true;
    speak(player, "herding-the-sheep-opening-the-gate-without-protect-clothing");
  }

  /**
   * The jacket has gloves of its own (Wiki, Plague jacket): it takes worn ones off and lets none on. This
   * only answers whether an item may go on; a later hook can still refuse the jacket.
   */
  function canEquipSuit(event) {
    const { player, slot, item, equipmentIds } = event;
    if (event.allow === false) return;
    if (equipmentIds && equipmentIds[slot] !== item.getId()) return;
    if (slot === Equipment.HANDS_SLOT && (equipmentIds?.[Equipment.BODY_SLOT] ?? wornId(player, Equipment.BODY_SLOT)) === JACKET_ITEM_ID) {
      player.sendMessage("You can't wear those on top of this protective jacket.");
      event.allow = false;
      return;
    }
    // Only an individual Wear moves the old gloves into the current pack.
    if (equipmentIds || item?.getId?.() !== JACKET_ITEM_ID) return;
    if (wornId(player, Equipment.HANDS_SLOT) > 0 && player.getInventory().getFreeSlots() < 1) {
      player.sendMessage("You should empty your hands first.");
      event.allow = false;
    }
  }

  /** The jacket is on: the gloves go to the pack. */
  function takeGlovesOff({ player, equipped, itemId }) {
    if (!equipped || itemId !== JACKET_ITEM_ID) return;
    const equipment = player.getEquipment();
    const gloves = equipment.get(Equipment.HANDS_SLOT);
    if (!(gloves?.getId?.() > 0) || player.getInventory().getFreeSlots() < 1) return;
    // The item itself, not its id: charged gloves keep their charges.
    player.getInventory().add(gloves.clone());
    equipment.setItem(Equipment.HANDS_SLOT, new Item(-1, 0));
    api.core.BonusManager.update(player);
    equipment.refreshItems();
  }

  // ==========================================================================
  // Lifecycle
  // ==========================================================================

  /** The sheep's varbits only hold anything while the quest is on (t1301 clears all four). */
  function stageChanged({ player, key, stage }) {
    if (key !== "sheep_herder") return;
    if (stage !== STAGE_DISPOSING) player.setAttribute(DISPOSAL_ATTRIBUTE, 0);
    sendSheepVarbits(player);
  }

  function handleLogin({ player }) {
    sendSheepVarbits(player);
    refreshQuestList(player);
  }

  function handleLogout({ player }) {
    const state = busy.get(player);
    if (state && release(player, state)) state.settle();
  }

  function handleShutdown() {
    for (const npc of [...prodded.keys()]) releaseSheep(npc);
  }

  function grantReward(player) {
    player.getInventory().forceAdd(player, new Item(COINS_ITEM_ID, REWARD_COINS));
    player.getSkillManager().addExperiences(Skill.HUNTER, HUNTER_XP);
  }

  api.persistAttribute(DISPOSAL_ATTRIBUTE, 0);

  quest = registerQuest(api, {
    key: "sheep_herder",
    name: PAGE,
    varpId: VARP_SHEEP_HERDER,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 4,
    // The scroll lists only what these name; grantReward pays them.
    xpRewards: [{ skillId: Skill.HUNTER.getIndex(), amount: HUNTER_XP, label: "Hunter" }],
    rewardItemLabel: "3,100 Coins",
    scrollItemId: FEED_ITEM_ID,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    completionJingleId: COMPLETION_JINGLE,
    completionJingleLengthMs: 5869,
    journalAsSent: true,
    buildJournal,
    onReward: grantReward,
  });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onNpcInteraction(handleNpcInteraction);
  api.onItemOnNpc(handleItemOnNpc);
  api.onItemOnObject(handleItemOnObject, { noted: false });
  ignoreInputWhenDue(api);
  api.onCustomEvent("door:toggle", guardPenGate);
  api.onCustomEvent("npc:chatter", turnForHome);
  api.onCanEquip(canEquipSuit);
  api.onCustomEvent("equipment:changed", takeGlovesOff);
  api.onCustomEvent("quest:stage-changed", stageChanged);
  api.onCustomEvent("interface:closed", handleInterfaceClosed);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
  api.onServerShutdown(handleShutdown);
};
