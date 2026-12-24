/**
 * Ids and helpers shared by The Forsaken Tower's units. Locs, items, sequences and sounds by their
 * cache gamevals; the multilocs' parents are what the client clicks (rsprox prints the parent with
 * the tile), so handlers check those and the variant the player sees.
 */
const PAGE = "The Forsaken Tower";

module.exports = function createCommon(api, state) {
  const {
    CacheDefinitions, ItemIdentifiers: I, Animation, Task, TaskManager, HitDamage, HitMask, CombatFactory,
    DialogueChainBuilder, StatementDialogue, ItemStatementDialogue, DoubleItemStatementDialogue, ActionDialogue,
  } = api.core;

  const loc = (name) => CacheDefinitions.getLocId(name);
  const npc = (name) => CacheDefinitions.getNpcId(name);
  const seq = (name) => CacheDefinitions.getSeqId(name);

  const NPC = Object.freeze({
    /** The spawned multinpcs live clicks and shows as chatheads (if_setnpchead, 1002135 t26659). */
    VULCANA: npc("vulcana_lovakengj"), // 11145
    UNKAR: npc("councillor_unkar"), // 11146
    JORRA: npc("lovakengj_assistant"), // 11147
    UNDOR: npc("wint_master_smith"), // 8626
    IGNISIA: npc("wint_master_pyromancer"), // 7374
  });
  /** What each spawned multinpc shows: its `_vis`/`_normal` variants (the transcript's speaker ids). */
  const VULCANA_IDS = new Set([NPC.VULCANA, npc("vulcana_lovakengj_vis")]); // 11145, 11035
  const UNKAR_IDS = new Set([NPC.UNKAR, npc("councillor_unkar_vis")]); // 11146, 11036
  const JORRA_IDS = new Set([NPC.JORRA, npc("lovakengj_assistant_vis")]); // 11147, 11037
  /** Undor: 8626 shows wint_master_smith_normal (8544) until the quest is done, then _dinh (8545). */
  const UNDOR_IDS = new Set([NPC.UNDOR, npc("wint_master_smith_normal"), npc("wint_master_smith_dinh")]);
  /** The head live sends for each speaker on the quest's pages. */
  const HEAD_BY_SPEAKER = Object.freeze({
    "Lady Vulcana Lovakengj": NPC.VULCANA,
    "Councillor Unkar": NPC.UNKAR,
    Jorra: NPC.JORRA,
    Undor: NPC.UNDOR,
  });

  const ITEM = Object.freeze({
    HAMMER: I.DINHS_HAMMER, // lovaquest_hammer 22761
    CRANK: I.GENERATOR_CRANK, // lovaquest_crank 22762
    JUG_LARGE: I._8_GALLON_JUG, // lovaquest_jug_large 22763
    JUG_SMALL: I._5_GALLON_JUG, // lovaquest_jug_small 22764
    /** Energy disks by level 1-4 (lovaquest_disk_1 22768 .. _4 22765). */
    DISKS: [null, CacheDefinitions.getObjId("lovaquest_disk_1"), CacheDefinitions.getObjId("lovaquest_disk_2"),
      CacheDefinitions.getObjId("lovaquest_disk_3"), CacheDefinitions.getObjId("lovaquest_disk_4")],
    /** Unknown fluids 1-5 (lovaquest_cleansing_fluid_1 22769 .. _5 22773), by table position. */
    FLUIDS: [null, I.UNKNOWN_FLUID_1, I.UNKNOWN_FLUID_2, I.UNKNOWN_FLUID_3, I.UNKNOWN_FLUID_4, I.UNKNOWN_FLUID_5],
    NOTES: I.OLD_NOTES_30, // lovaquest_fluid_note 22774
    LETTER: I.ANCIENT_LETTER, // lovaquest_hidden_note 22775
    TINDERBOX: I.TINDERBOX,
    COINS: I.COINS,
    MEMOIR_PAGE: CacheDefinitions.getObjId("veos_memoirs_lova_page"), // 21768
  });

  const LOC = Object.freeze({
    ENTRY_DOOR: loc("lovaquest_tower_entry_door"), // 33491
    DISPLAY_CASE: loc("lovaquest_tower_display_case"), // 34588 (by the stage)
    DUNGEON_ENTRY: loc("lovaquest_tower_dungeon_entry"), // 33483
    DUNGEON_EXIT: loc("lovaquest_tower_dungeon_exit"), // 33484
    LADDER_UP: loc("lovaquest_tower_ladder_up"), // 33486
    LADDER_DOWN: loc("lovaquest_tower_ladder_down"), // 33485
    CRATE_CRANK: loc("lovaquest_tower_crate_crank"), // 33498
    GENERATOR: loc("lovaquest_tower_generator"), // 34589 (by electricity)
    POWER_GRID: loc("lovaquest_power_grid"), // 34590 (by electricity)
    SHELVES_JUGS: loc("lovaquest_tower_shelves_jugs"), // 33514
    SHELVES_TINDERBOX: loc("lovaquest_tower_shelves_tinderbox"), // 33515
    SHELVES_NOTES: loc("lovaquest_tower_shelves_notes"), // 33522
    SHELVES: loc("lovaquest_tower_shelves"), // 33513, the plain cupboards
    CRATE_LETTER: loc("lovaquest_tower_crate_note"), // 33565, the south-west crate
    COOLANT: loc("lovaquest_tower_coolant"), // 34593 (by furnace)
    COOLANT_FURNACE: loc("lovaquest_tower_coolant_furnace"), // 34594 (by furnace)
    FURNACE: loc("lovaquest_tower_furnace"), // 34591 (by furnace)
    REFINERY: loc("lovaquest_tower_refinery"), // 34595 (by refinery)
    FLUID_TABLE: loc("lovaquest_tower_fluid_table"), // 34596 (by refinery)
    ALTAR: loc("lovaquest_tower_altar"), // 34597 (by altar)
    PYLONS: [loc("lovaquest_pylon_1"), loc("lovaquest_pylon_2"), loc("lovaquest_pylon_3")], // 34598-34600
  });

  const SEQ = Object.freeze({
    PICKUP_FLOOR: seq("human_pickupfloor"), // 827, a ladder down
    REACH_FOR_LADDER: seq("human_reachforladder"), // 828, a ladder up
    PICKUP_TABLE: seq("human_pickuptable"), // 832, the dispenser and the coolant container
    CREATE_FIRE: seq("human_createfire"), // 733, lighting the furnace
  });

  /** synth_sound ids as live sends them. */
  const SOUND = Object.freeze({
    PICK: 2581, // pick: the hammer out of the case
    PICK2: 2582, // pick2: a disk off a pylon
    PUT_DOWN: 2739, // put_down: a disk onto a pylon
    FOUND_GEM: 2655, // found_gem: a machine done
    LIQUID: 2401, // liquid: coolant poured, a jug emptied, the fluid into the refinery
    TAP_FILL: 2609, // tap_fill: a jug at the dispenser
    FIRE_LIT: 2596, // fire_lit: the furnace lit
  });

  const held = (player, itemId, amount = 1) => player.getInventory().getAmount(itemId) >= amount;
  const inBank = (player, itemId) => (player.getBanks?.() ?? []).some((bank) => bank?.getAmount?.(itemId) > 0);
  /** Carried or banked: a lost quest item is handed out again only when it is in neither. */
  const owns = (player, itemId) => held(player, itemId) || inBank(player, itemId);
  const freeSlots = (player) => player.getInventory().getFreeSlots();

  function sound(player, id) {
    player.getPacketSender().sendSoundEffect(id, 1, 0, 255);
  }

  function animate(player, id) {
    player.performAnimation(new Animation(id));
  }

  /** A hit on the player through the hit queue, so the hitsplat shows. */
  function hurt(player, damage) {
    if (damage > 0) player.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, HitMask.RED)]);
  }

  /** Poisoned, at a strength ours picks: the Wiki says only that a wrong fluid poisons. */
  const POISON = 6;
  function poison(player) {
    CombatFactory.poisonEntity(player, POISON);
  }

  function later(player, ticks, fn) {
    const task = new (class extends Task {
      constructor() { super(ticks, player, false); }
      execute() {
        this.stop();
        if (player.isRegistered?.() === false) return;
        fn();
      }
    })();
    TaskManager.submit(task);
    return task;
  }

  /**
   * A box as live sends these: `item` puts it in the item box (objectbox 193), `items` in the
   * two-item box (objectbox_double 11), neither in the message box (229). `then` runs on the
   * continue (it opens what follows); without it the continue closes the chatbox.
   */
  function box(player, text, { item, items, then } = {}) {
    const manager = player.getDialogueManager();
    const shown = items ? new DoubleItemStatementDialogue(0, items[0], items[1], text)
      : item !== undefined && item !== null ? new ItemStatementDialogue(0, item, text)
        : new StatementDialogue(0, text);
    const after = new ActionDialogue(1, { execute: () => {
      manager.reset?.();
      if (then) then();
      else player.getPacketSender().sendInterfaceRemoval();
    } });
    manager.startDialogues(new DialogueChainBuilder().add(shown).add(after));
  }

  /** A message box with no "Click here to continue", while something plays out ("You attempt to light..."). */
  function heldBox(player, text) {
    player.getDialogueManager().reset?.();
    StatementDialogue.send(player, text, false);
  }

  /**
   * A chatmenu (219) titled as live titles it; `options` are [text, fn] pairs. "No."-style options
   * without a function close the chatbox, as live's do.
   */
  function menu(player, title, options) {
    player.getDialogueManager().reset?.();
    const pairs = [];
    for (const [text, fn] of options) {
      pairs.push(text, () => {
        if (fn) fn();
        else player.getPacketSender().sendInterfaceRemoval();
      });
    }
    api.sendMultiChatboxPrompt(player, title, ...pairs);
  }

  /** "Yes." / "No." under `title`; Yes runs `yes`. */
  function confirm(player, title, yes) {
    menu(player, title, [["Yes.", yes], ["No.", null]]);
  }

  /** The sentence ours plays where no recording or Wiki page gives one: a full pack. */
  function room(player, slots = 1) {
    if (freeSlots(player) >= slots) return true;
    player.sendMessage("You don't have enough inventory space.");
    return false;
  }

  const MAINMODAL_OPEN_SCRIPT = 2524; // toplevel_mainmodal_open
  /** Opens a main interface as live does here: the chatbox closed, toplevel_mainmodal_open, then the interface. */
  function openModal(player, group) {
    const sender = player.getPacketSender();
    sender.sendInterfaceRemoval();
    sender.sendInterfaceScript(MAINMODAL_OPEN_SCRIPT, [-1, -1]);
    sender.sendInterface(group);
  }

  function questComplete(player, key) {
    const request = { player, key, complete: undefined };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  /** The variant the player sees of a multiloc parent (its child id), or the id itself. */
  function variant(event) {
    return event.definition?.id ?? event.objectId;
  }

  const gallons = (n) => `${n} gallon${n === 1 ? "" : "s"}`;

  return {
    PAGE, NPC, VULCANA_IDS, UNKAR_IDS, JORRA_IDS, UNDOR_IDS, HEAD_BY_SPEAKER, ITEM, LOC, SEQ, SOUND,
    loc, held, owns, freeSlots, sound, animate, hurt, poison, later, box, heldBox, menu, confirm, room, openModal, questComplete, variant, gallons,
  };
};

module.exports.PAGE = PAGE;
