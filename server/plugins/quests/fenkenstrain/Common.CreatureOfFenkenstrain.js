/**
 * Ids and helpers shared by Creature of Fenkenstrain's units. The castle's people are the cache's
 * multinpcs, spawned in the world and shown per player by varp 399 / varbit 185; their gamevals are
 * resolved here because the generated identifiers have no names for them.
 */
const { aboard, died } = require("../../world/Landing");
const { isThere, placeOf, tileOf } = require("../../world/LastClick");
const { holdSceneClicks } = require("../QuestScenes");
const { ownsAnywhere } = require("../OwnedItems.Quests");

const PAGE = "Creature of Fenkenstrain";
const GARDENER_PAGE = "Gardener Ghost";
const ROLOGARTH_PAGE = "Lord Rologarth";
const OUR_PAGES = new Set([PAGE, GARDENER_PAGE, ROLOGARTH_PAGE]);

/** How long, and for whom, the castle's quest items and the Experiment's key lie on the ground (rsprox.net 369 ticks 2716, 2721, 3623; f7b90a48 tick 1183). */
const OWN_DROP = Object.freeze({ goesGlobal: false, despawnDelay: 200 });

module.exports = function createCommon(api, state) {
  const { giveReward } = require("../QuestRuntime");
  const {
    ItemIdentifiers: I, CacheDefinitions, Equipment, TaskManager, Task, Item, ItemOnGroundManager,
    DialogueChainBuilder, StatementDialogue, ItemStatementDialogue, ActionDialogue,
  } = api.core;

  const npc = (name) => CacheDefinitions.getNpcId(name);
  const loc = (name) => CacheDefinitions.getLocId(name);
  const seq = (name) => CacheDefinitions.getSeqId(name);

  const NPC = Object.freeze({
    /** The castle's Dr Fenkenstrain, shown while varp 399 is 0-7. */
    FENKENSTRAIN: npc("fenk_fenkenstrain"), // 2014
    /** Fenkenstrain hiding in the tower, shown once varp 399 is 8. */
    FENKENSTRAIN_IN_TOWER: npc("fenk_fenkenstrain_in_tower"), // 2015
    /** The creature on the tower's top floor, shown while varp 399 is 0-7. */
    CREATURE: npc("fenk_creature"), // 2016
    /** Lord Rologarth after the quest. */
    ROLOGARTH: npc("fenk_creature_released"), // 2017
    /** The gardener in his garden (varbit 185 0) ... */
    GARDENER: npc("fenk_gardener_multi_2"), // 2013
    /** ... and the one showing the way to his grave (varbit 185 1), spawned per player. */
    GARDENER_GUIDE: npc("fenk_gardener_multi"), // 2012
    ROAVAR: api.core.NpcIdentifiers.ROAVAR, // 6527
    /** The level 51 Experiment, with the cavern key on its collar. */
    KEY_EXPERIMENT: api.core.NpcIdentifiers.EXPERIMENT, // 1273
    /** The models the multinpcs resolve to (the transcripts' speaker ids). */
    FENKENSTRAIN_MODEL: api.core.NpcIdentifiers.DR_FENKENSTRAIN, // 1269
    CREATURE_MODEL: api.core.NpcIdentifiers.FENKENSTRAINS_MONSTER, // 1270
    ROLOGARTH_MODEL: api.core.NpcIdentifiers.LORD_ROLOGARTH, // 1271
    GARDENER_MODEL: api.core.NpcIdentifiers.GARDENER_GHOST, // 1272
  });
  /** The quest's castle people by their spawned (multinpc) id. */
  const CASTLE_NPCS = new Set([NPC.FENKENSTRAIN, NPC.FENKENSTRAIN_IN_TOWER, NPC.CREATURE, NPC.ROLOGARTH, NPC.GARDENER, NPC.GARDENER_GUIDE]);

  const ITEM = Object.freeze({
    STAR_AMULET: I.STAR_AMULET,
    MARBLE_AMULET: I.MARBLE_AMULET,
    OBSIDIAN_AMULET: I.OBSIDIAN_AMULET,
    CAVERN_KEY: I.CAVERN_KEY,
    TOWER_KEY: I.TOWER_KEY,
    SHED_KEY: I.SHED_KEY,
    CANE: I.GARDEN_CANE,
    BRUSHES: [I.GARDEN_BRUSH, I.EXTENDED_BRUSH, I.EXTENDED_BRUSH_2, I.EXTENDED_BRUSH_3],
    TORSO: I.TORSO,
    ARMS: I.ARMS,
    LEGS: I.LEGS,
    HEAD: I.DECAPITATED_HEAD, // fenk_head_empty
    HEAD_WITH_BRAIN: I.DECAPITATED_HEAD_2, // fenk_head_full
    BRAIN: I.PICKLED_BRAIN,
    MOULD: I.CONDUCTOR_MOULD,
    CONDUCTOR: I.CONDUCTOR,
    RING: I.RING_OF_CHAROS,
    RING_ACTIVATED: I.RING_OF_CHAROS_A_,
    JOURNAL: I.JOURNAL_3, // fenk_journal, the book picture on the bookcases' boxes
    LETTER: I.LETTER,
    NEEDLE: I.NEEDLE,
    COSTUME_NEEDLES: [I.COSTUME_NEEDLE, I.COSTUME_NEEDLE_2],
    THREAD: I.THREAD,
    BRONZE_WIRE: I.BRONZE_WIRE,
    SPADES: [I.SPADE, I.SPADE_2],
    GHOSTSPEAK_AMULETS: [I.GHOSTSPEAK_AMULET, I.GHOSTSPEAK_AMULET_2],
    COINS: I.COINS,
    ZOMBIE_HEAD: I.ZOMBIE_HEAD,
  });

  const LOC = Object.freeze({
    BOOKCASE: loc("fenk_bookcase"), // 5166
    MEMORIAL: loc("fenk_coffin"), // 5167
    GRAVE: loc("fenk_grave"), // 5168
    GRAVE_POOR: loc("fenk_grave_poor"), // 5169
    MAUSOLEUM_DOOR: loc("fenk_mausoleum_door"), // 5170
    TOWER_DOOR: loc("fenk_tower_door"), // 5172
    SHED_DOOR: loc("fenk_shed_door"), // 5174
    CONDUCTOR_BROKEN: loc("fenk_conductor_broken"), // 5176
    CONDUCTOR_REPAIRED: loc("fenk_conductor_repaired"), // 5177
    CUPBOARD: loc("fenk_broomcupboard"), // 5156
    CUPBOARD_OPEN: loc("fenk_broomcupboard_open"), // 5157
    CANE_PILE: loc("fenk_canepile"), // 5158
    CHEST_OPEN: loc("fenk_chest_open"), // 5163
    CLOCK: loc("fenk_clock"), // 5161
    SIGNPOST: loc("fenk_signpost"), // 5164
    FIREPLACE: loc("fenk_fireplace"), // 5165
  });

  const SEQ = Object.freeze({
    DIG: seq("human_dig_long"), // 831
    POKE: seq("fenk_human_poke"), // 1633, the brush up the chimney
    OPEN_HIGH_CUPBOARD: seq("human_openhighcupboard"), // 542
    CLOSE_HIGH_CUPBOARD: seq("human_closehighcupboard"), // 541
    BOOKCASE_OPEN: seq("fenk_bookcase_open"), // 1621, a loc anim
    CAPSTONE: seq("fenk_capstone_moves"), // 1620, a loc anim
    LIGHTNING: seq("fenk_lightning"), // 1632, a loc anim
  });

  const SOUND = Object.freeze({
    DIG: 1470, // digspade
    BOOKCASE: 1468, // bookcasedoor
    SCRAPE: 2410, // scrape, the memorial's lid
    BRUSHING: 1469, // brushing
    LIGHTNING: 1471, // lightning
    LOCKED: 2402, // locked, as a locked quest door opens
    CUPBOARD_OPEN: 58, // cupboard_open
    CUPBOARD_CLOSE: 57, // cupboard_close
  });

  const BUSY_VARBIT = 12393;

  /** Room for one more item, or the usual refusal (ours: for what no recording hands to a full pack). */
  function room(player) {
    if (player.getInventory().getFreeSlots() > 0) return true;
    player.sendMessage("You don't have enough inventory space.");
    return false;
  }

  /** Into the pack, or for a full one under the player as {@link OWN_DROP}. */
  function giveOrDrop(player, itemId) {
    if (player.getInventory().getFreeSlots() > 0) giveReward(player, itemId, 1);
    else ItemOnGroundManager.registerLocation(player, new Item(itemId, 1), player.getLocation().clone(), undefined, OWN_DROP);
  }

  function held(player, itemId, amount = 1) {
    return player.getInventory().getAmount(itemId) >= amount;
  }

  function heldAny(player, ids) {
    return ids.some((id) => held(player, id));
  }

  function inBank(player, itemId) {
    return (player.getBanks?.() ?? []).some((bank) => bank?.getAmount?.(itemId) > 0);
  }

  /** One of the quest's keys kept anywhere: carried, banked, on the ground, in a grave or at Death's Office (ours). */
  const keeps = (player, itemId) => ownsAnywhere(api, player, itemId);

  function wearing(player, slot, ids) {
    const id = player.getEquipment?.().get?.(slot)?.getId?.();
    return ids.includes(id);
  }

  function wearingGhostspeak(player) {
    return wearing(player, Equipment.AMULET_SLOT, ITEM.GHOSTSPEAK_AMULETS);
  }

  /** Garden of Tranquillity's hold on the ring: activated by the Wise Old Man, or down the Edgeville well. */
  function gardenRing(player) {
    const request = { player, activated: false, inWell: false };
    api.emitCustomEvent("garden-of-tranquillity:ring", request);
    return request;
  }

  /**
   * The ring anywhere the player keeps it: carried, worn or banked (either version), or thrown into
   * the Edgeville well during Garden of Tranquillity (Wiki, Ring of Charos: none is handed out then).
   */
  function ownsRing(player) {
    return [ITEM.RING, ITEM.RING_ACTIVATED].some((id) => held(player, id) || inBank(player, id))
      || wearing(player, Equipment.RING_SLOT, [ITEM.RING, ITEM.RING_ACTIVATED])
      || gardenRing(player).inWell;
  }

  /** The ring a recovery gives: always the activated one once it has been activated (Wiki, Ring of Charos). */
  function recoveredRing(player) {
    return gardenRing(player).activated ? ITEM.RING_ACTIVATED : ITEM.RING;
  }

  /** The base (spawned) id of an NPC, so the castle's people are told from other quests' 1269. */
  function baseId(npcEntity) {
    return npcEntity?.getId?.();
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

  /** By the page being played: the castle's people have other quests' talks too, and those keep their own heads and words. */
  const ourTalk = (event) => (event.playing
    ? OUR_PAGES.has(event.playing.page)
    : (event.pages ?? []).some((page) => OUR_PAGES.has(page.page)));

  /**
   * The stale line (ours, no public recording): whoever is moved away with one of the quest's talks, menus or boxes still up
   * gets nothing from it. Its next click closes it: no line, stage, item, book or message.
   */
  const leftTalk = (event) => !!event.startedOn && ourTalk(event) && !isThere(event.player, placeOf(event));

  function closeTalk(player) {
    player.getDialogueManager().reset?.();
    player.getPacketSender().sendInterfaceRemoval();
  }

  /** The talk's next step for a player who has left: the units' own handlers come after this one and heed `end`. */
  function endLeftTalk(event) {
    if (!leftTalk(event)) return;
    event.handled = true;
    event.end = true;
  }

  function endLeftMenu(event) {
    if (!leftTalk(event)) return;
    event.handled = true;
    closeTalk(event.player);
  }

  const unlessLeft = (event, step) => () => (leftTalk(event) ? closeTalk(event.player) : step?.());

  /** Each line as it comes up and each step as it is continued. Registered after the units, whose `before` and `after` it holds. */
  function guardLine(event) {
    if (!ourTalk(event)) return;
    event.before = unlessLeft(event, event.before);
    if (event.after) event.after = unlessLeft(event, event.after);
  }

  function guardStep(event) {
    if (event.after && ourTalk(event)) event.after = unlessLeft(event, event.after);
  }

  api.onCustomEvent("npc-dialogue:choice", endLeftTalk);
  api.onCustomEvent("npc-dialogue:condition", endLeftTalk);
  api.onCustomEvent("npc-dialogue:action", endLeftTalk);
  api.onCustomEvent("npc-dialogue:menu", endLeftMenu);

  function guardTalks() {
    api.onCustomEvent("npc-dialogue:line", guardLine);
    api.onCustomEvent("npc-dialogue:action", guardStep);
  }

  /**
   * A box as live sends it outside a conversation: an item box (objectbox 193) when `itemId` is
   * given, else a message box (229). `onClose(continued)` runs once, when it is continued where it opened (true) or closed any other way (false).
   */
  function box(player, text, itemId, onClose) {
    const manager = player.getDialogueManager();
    const from = tileOf(player);
    let done = false;
    const finish = (continued) => {
      if (done) return;
      done = true;
      onClose?.(continued);
    };
    const shown = itemId === undefined || itemId === null
      ? new StatementDialogue(0, text)
      : new ItemStatementDialogue(0, itemId, text);
    const after = new ActionDialogue(1, { execute: () => {
      const there = isThere(player, { from });
      closeTalk(player);
      finish(there);
    } });
    manager.startDialogues(new DialogueChainBuilder().add(shown).add(after));
    if (!onClose) return;
    const watch = new (class extends Task {
      constructor() { super(1, player, false); }
      execute() {
        if (done) return this.stop();
        if (player.isRegistered?.() === false) { this.stop(); return finish(false); }
        const current = manager.getCurrent?.();
        if (current !== shown && current !== after) { this.stop(); finish(false); }
      }
    })();
    TaskManager.submit(watch);
  }

  /**
   * A delay holding the player still with the client's busy varbit on, as live's do (`holdFor`). It ends at once, without
   * its `then`, for a player who dies, teleports, leaves the tile or gets another chat (ours: no public recording leaves halfway), and takes
   * back only its own lock and varbit: a death, a teleport, another scene or a window that has the player since keeps its own.
   */
  const holds = new WeakMap();
  /** Players whose hold ended behind an open window: the varbit is the window's, and goes out with it. */
  const behindWindow = new WeakSet();

  function drop(player, hold) {
    holds.delete(player);
    const queue = player.getMovementQueue();
    if (!died(player)) {
      if (ownsLock(player, hold)) queue.setBlockMovement(false);
      else if (queue.isMovementBlocked()) return; // another scene has the player, and the varbit with them
      if (player.getInterfaceId() > 0) return void behindWindow.add(player);
    }
    player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
  }

  function windowClosed({ player }) {
    if (!behindWindow.has(player) || player.getInterfaceId() > 0) return;
    behindWindow.delete(player);
    if (!busy(player) && !player.getMovementQueue().isMovementBlocked()) player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
  }

  const ownsLock = (player, hold) => player.getMovementQueue().getBlockMovementGeneration() === hold.lock;

  /** Whether anything is in the chatbox: a talk's line, a menu (219) or a lone box (229). A hold has none of its own, so whatever is there keeps the player. */
  const inChat = (player) => !!player.getDialogueManager().getCurrent?.() || player.getPacketSender().getChatboxGroupId() >= 0;

  /** One tick of a hold; true once it is over. */
  function holdTick(player, hold) {
    if (holds.get(player) !== hold || player.isRegistered?.() === false) return true;
    // A teleport's own varbit and lock are up until it lands (landed).
    if (player.isTeleportingReturn()) return false;
    const done = hold.stillThere() && ownsLock(player, hold) && !inChat(player);
    if (done && ++hold.ticks < hold.length) return false;
    // A dig's animation loops until it is told to stop.
    if (!done && ownsLock(player, hold)) player.performAnimation(new api.core.Animation(-1));
    drop(player, hold);
    if (done) hold.then();
    return true;
  }

  function holdFor(player, length, then) {
    const queue = player.getMovementQueue();
    queue.reset();
    queue.setBlockMovement(true);
    player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
    const hold = { length, then, ticks: 0, lock: queue.getBlockMovementGeneration(), stillThere: aboard(player) };
    holds.set(player, hold);
    behindWindow.delete(player);
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, player, false); }
      execute() { if (holdTick(player, hold)) this.stop(); }
      /** Also when all of the player's tasks are cancelled: the hold never outlives its task. */
      stop() {
        super.stop();
        if (holds.get(player) === hold) drop(player, hold);
      }
    })());
  }

  /** A teleport that began during a hold has landed: the hold is over before anything there begins. */
  function landed({ player }) {
    const hold = holds.get(player);
    if (hold) drop(player, hold);
  }

  /** Moved off the tile by something other than a teleport: let go as it happens, unless that scene holds the player itself. */
  function movedAway({ player }) {
    const hold = holds.get(player);
    if (!hold || player.isTeleportingReturn() || died(player) || !ownsLock(player, hold) || hold.stillThere()) return;
    player.performAnimation(new api.core.Animation(-1));
    drop(player, hold);
  }

  api.onCustomEvent("teleport:landed", landed);
  api.onPlayerLocationChange(movedAway);
  api.onCustomEvent("interface:closed", windowClosed);
  const busy = (player) => holds.has(player);
  holdSceneClicks(api, busy); // Escape, the run orb, emotes, side tabs and world clicks wait until it is over (ours)

  function at(location, x, y, z) {
    if (!location) return false;
    const lx = location.getX?.() ?? location.x;
    const ly = location.getY?.() ?? location.y;
    const lz = location.getZ?.() ?? location.z ?? 0;
    return lx === x && ly === y && (z === undefined || lz === z);
  }

  function questComplete(player, key) {
    const request = { player, key, complete: undefined };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  return {
    PAGE, GARDENER_PAGE, ROLOGARTH_PAGE, NPC, CASTLE_NPCS, ITEM, LOC, SEQ, SOUND,
    OWN_DROP, room, giveOrDrop, held, heldAny, keeps, wearingGhostspeak, ownsRing, recoveredRing, baseId, later, ourTalk, guardTalks, box, holdFor, busy, inChat, at, questComplete,
  };
};

module.exports.PAGE = PAGE;
