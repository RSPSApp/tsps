"use strict";

/**
 * The home teleport cast, shared by the home teleports and the minigame teleports, as in OSRS
 * captures (docs/minigame-teleports.md). Tick 0 is the choice (the spell, or the minigame):
 *
 *   0  animation and graphic reset
 *   1  chalk circle: graphic 800, animation 4847, area sound 193
 *   7  sitting down: animation 4850, sound 196
 *  13  getting the book: graphic 802, animation 4853, sound 194
 *  17  reciting: graphic 803 (height -10), animation 4855, sound 195
 *  21  varbit busy 1; teleporting: graphic 804, animation 4857
 *  24  varbit busy 0; the teleport; animation and graphic reset
 *  25  animation reset again
 *
 * Until tick 21 the cast is interrupted by most actions (Wiki): walking, combat, or a click on a loc, an NPC,
 * another player or an item ends it, and no cooldown starts. osrs-docs, Queues, has it as a weak script, which a
 * click on a tile, an entity or an item removes; on rsprox.com 7feea696aa1a4ec4b9cf37adbb3c06f2 (rev 241) a click
 * on a tree at t480, which also starts the walk to it, resets the animation and the graphic on its own tick. Queues
 * also lists an item dragged or taken off, and a window opened or closed. The window is recorded: rsprox 240/911370
 * opens the animation picker at t7348, two ticks into a cast, which plays no more of its steps; nothing is reset. A
 * quest's journal or overview ends it the same way, although it is a floater: 240/911348 opens the overview at t1756 and
 * the journal at t1820 and t1835, and the steps due at t1759, t1821 and t1836 never play. The world map, a floater too,
 * doesn't (241/911458 t4080-t4087). No recording found has another floater (a skill guide, the collection log) open
 * during a cast, so the cast goes on beside those. Not done, no source: a spell on oneself and an emote.
 *
 * The cast never starts from a moving player in the first place, nor from one at work at a loc or an NPC. The latter
 * is Leagues V only: rsprox.net 1718 t6948 and 75 t3210 (rev 227) refuse the click of a player who is fishing, and in
 * 75 the catches go on. Content with such work answers `home-teleport:cast` { player, refused }.
 *
 * Casting again mid-cast starts the cast over: rsprox recording 1001238 (rev 231) clicks the
 * spell at tick 10286 and again at 10288, which resets the animation on the second click's tick,
 * draws the chalk circle (sound 193) a tick later, and lands once, 24 ticks after the second
 * click; nothing of the first cast plays after it. So one cast runs per player (issue 6630: two
 * ran side by side, each playing its sounds). Once the cast has locked (tick 21) a new one
 * is refused and the teleport goes ahead.
 *
 * An item's own cast (`combatInterrupts: false`, a league relic's teleport item) is not ended by
 * combat: rsprox.net 1137 ticks 6238-6254 casts the Evil Eye mid-fight, is hit and blocks during the
 * cast, and still lands. Item casts stop a queued walk immediately; the long home cast
 * instead requires a standstill (#7459).
 */

const BUSY_VARBIT = 12393;
const INVENTORY_GROUP = 149;
/** questjournal and questjournal_overview. */
const JOURNAL_GROUPS = new Set([119, 782]);
const SOUND_RANGE = 4;
const LOCK_TICK = 21;
const LAND_TICK = 24;
/** The client keeps the map it builds at the destination for 10 s: an item's long cast waits this close to landing. */
const ANNOUNCE_TICKS = 10;
const STEPS = new Map([
  [1, { graphic: 800, animation: 4847, sound: 193 }],
  [7, { animation: 4850, sound: 196 }],
  [13, { graphic: 802, animation: 4853, sound: 194 }],
  [17, { graphic: 803, height: -10, animation: 4855, sound: 195 }],
  [LOCK_TICK, { graphic: 804, animation: 4857 }],
]);

function graphic(core, id, height = 0) {
  const result = new core.Graphic(id);
  result.height = height;
  return result;
}

function playStep(core, player, step) {
  // A graphic on the caster's tile rather than on the caster (map_anim), as Demonic Pacts' cast sends its own.
  if (step.mapGraphic !== undefined) core.World.sendLocalGraphics(step.mapGraphic, player.getLocation());
  player.performAnimation(new core.Animation(step.animation));
  if (step.sound !== undefined) {
    const at = player.getLocation();
    core.Sounds.playAreaSound({
      soundId: step.sound,
      x: at.getX(),
      y: at.getY(),
      level: at.getZ(),
      radius: SOUND_RANGE,
    });
  }
  // The caster's own sounds (synth_sound, each with its delay), as an item's recorded cast sends them.
  for (const synth of step.synths ?? []) player.getPacketSender().sendSoundEffect(synth.id, 1, synth.delay ?? 0);
}

/** Walking, or fighting (unless the cast says otherwise), interrupts the cast before its last ticks. */
function interrupted(core, player, start, combatInterrupts = true) {
  return (
    !player.getLocation().equals(start) ||
    player.getMovementQueue().size() > 0 ||
    (combatInterrupts && core.CombatFactory.inCombat(player))
  );
}

/** The standard cast; a league's own animation set (LeagueAreaUnlocks) passes another. */
const DEFAULT_CAST = { steps: STEPS, lockTick: LOCK_TICK, landTick: LAND_TICK };

/** The cast each player has running: a new cast replaces it (see the top of this file). */
const running = new WeakMap();
// Both spell plugins can run independently. Invalidate their long casts even if saving
// fails and the next task pass sees a running server again.
let shutdownGeneration = 0;
function invalidateChannels() {
  shutdownGeneration++;
}

/** Whether the player's cast is under way: until it locks nothing else marks them as teleporting. */
const isCasting = (player) => running.get(player)?.isRunning() === true;

/** Enabled home teleport animations, a bitmask in the picker's bit order (varp 4560); bit 0 is the default. */
const TOGGLES_ATTRIBUTE = "home-teleport:animation-toggles";

/**
 * The unlockable animations by picker bit (CS2 7758) as { steps: [{ tick, animation, graphic? }], lockTick,
 * landTick }, chained from the cache's per-part sequences (each starts as the last ends); not from a capture.
 * Twisted (bit 4) has no per-part sequences in the cache, so it plays the standard cast.
 */
const COSMETIC_CASTS = new Map([
  [5, { // Trailblazer: league_trailblazer_home_teleport_human_1..6 and spotanim_2..6
    steps: [[1, 8798], [4, 8799, 1819], [7, 8801, 1820], [12, 8803, 1821], [17, 8805, 1822], [22, 8807, 1823]],
    lockTick: 22,
    landTick: 24,
  }],
  [6, { // Shattered Relics: league03_home_teleport_human_1..6 and spotanim_1..6
    steps: [[1, 9209, 2025], [4, 9210, 2026], [7, 9211, 2027], [10, 9212, 2028], [13, 9213, 2029], [16, 9214, 2030]],
    lockTick: 16,
    landTick: 19,
  }],
  // Trailblazer Reloaded: home_teleport_human_fire_1..5, with league_4_home_teleport_spotanim_3..5
  // (their sequences are spotanim_fire_3..5), chained; lands at the Wiki's 21 ticks.
  [7, {
    steps: [[1, 8811], [4, 8812], [9, 8813, 2619], [14, 8815, 2620], [18, 8817, 2621]],
    lockTick: 18,
    landTick: 20,
  }],
  // Raging Echoes: home_teleport_human_echoes_1..5 with vfx_league_5_home_teleport_01..05, chained;
  // lands at the Wiki's 21 ticks.
  [8, {
    steps: [[1, 11875, 3180], [4, 11876, 3181], [9, 11877, 3182], [14, 11878, 3183], [18, 11879, 3184]],
    lockTick: 18,
    landTick: 20,
  }],
  // Demonic Pacts: leagues_6_home_teleport_player_01..08 with spotanim_01..08, chained; lands at the
  // Wiki's 23 ticks.
  [10, {
    steps: [[1, 13764, 3755], [4, 13766, 3756], [7, 13768, 3757], [10, 13770, 3758], [13, 13772, 3759],
      [16, 13774, 3760], [19, 13776, 3761], [22, 13817, 3762]],
    lockTick: 22,
    landTick: 23,
  }],
]);

/** A random one of the player's enabled animations (the standard cast for the default and for Twisted). */
function chosenCast(player) {
  const mask = Number(player.getAttribute?.(TOGGLES_ATTRIBUTE) ?? 1);
  const enabled = [...Array(11).keys()].filter((bit) => mask & (1 << bit));
  const bit = enabled[Math.floor(Math.random() * enabled.length)];
  return castOf(COSMETIC_CASTS.get(bit));
}

/** The long cast only starts while the player stands still; a moving click never begins it. */
function standingStill(player) {
  return (player.getMovementQueue?.()?.size?.() ?? 0) === 0;
}

/** Whether the player is at work that refuses the long cast (chopping, mining, fishing). */
function atWork(core, player) {
  const cast = { player, refused: false };
  core.PluginManager?.emitCustomEvent?.("home-teleport:cast", cast);
  return cast.refused === true;
}

/** The player did something else, which ends a cast that has not locked yet. */
function endCast({ player }) {
  running.get(player)?.interrupt();
}

/** "player:input": a spell or an item used on an inventory item, an item dragged there, or one taken off. */
function endCastOnInput(core, { player, packet }) {
  if (!isCasting(player)) return;
  const inInventory = (widgetId) => widgetId === core.Inventory.INTERFACE_ID || widgetId >>> 16 === INVENTORY_GROUP;
  const ends = packet.type === "widget_target" ? inInventory(packet.targetWidgetId)
    : packet.type === "widget_drag" ? inInventory(packet.sourceWidgetId)
    : packet.type === "inventory_move" ? inInventory(packet.widgetId ?? core.Inventory.INTERFACE_ID)
    : packet.type === "widget_action" && packet.buttonNum === 1 && takesOff(core, player, packet);
  if (ends) endCast({ player });
}

/**
 * "interface:opened": a quest's journal or overview stops a cast that has not locked yet, and resets nothing. By group:
 * most are mounted here as a window, which `windowChanged` sees, but Recipe for Disaster's portraits are an overlay.
 */
function endCastOnJournal({ player, groupId }) {
  if (JOURNAL_GROUPS.has(groupId)) running.get(player)?.windowOpened();
}

/** Remove, on a worn item. */
function takesOff(core, player, { groupId, childId }) {
  const slot = core.EquipPacketListener.resolveEquipmentSlot(groupId, childId);
  return slot >= 0 && player.getEquipment().getItems()[slot]?.getId() > 0;
}

/** { steps: [{ tick, animation, graphic?, height?, sound?, synths? }], lockTick, landTick } as a cast. */
function castOf(definition) {
  if (!definition) return DEFAULT_CAST;
  const steps = new Map();
  for (const step of definition.steps ?? []) {
    const own = Array.isArray(step) ? { tick: step[0], animation: step[1], graphic: step[2] } : step;
    steps.set(own.tick, own);
  }
  return {
    steps, lockTick: definition.lockTick ?? LOCK_TICK, landTick: definition.landTick ?? LAND_TICK,
    combatInterrupts: definition.combatInterrupts !== false,
  };
}

/**
 * Starts the cast toward `destination`; `onArrival` runs on landing (where the spell starts its
 * cooldown). Returns the task, which is stopped early if the cast is interrupted, or null when
 * the player is moving (the long cast only starts from a standstill). `cast` is the animation set
 * to play, the standard one unless given (see castOf).
 */
function startHomeTeleport(core, player, destination, onArrival, cast = chosenCast(player)) {
  return startCast(core, player, destination, onArrival, cast, false);
}

/**
 * An item's short cast commits immediately, stopping an existing walk rather than refusing it, and
 * plays its tick 0 as it starts, on the pick's own tick as live does (every recorded Evil eye cast).
 */
function startItemTeleport(core, player, destination, onArrival, cast, canLand = null) {
  return startCast(core, player, destination, onArrival, cast, true, canLand);
}

/** Closes an open window, menu or prompt, as the core's teleports do: an admin's panel stays. With none open nothing is sent. */
function closeWindows(player) {
  const sender = player.getPacketSender();
  if (sender.hasModalInterface?.() || sender.hasInputPrompt?.()) sender.sendInterfaceRemoval(true);
}

function startCast(core, player, destination, onArrival, cast, itemCast, canLand = null) {
  const { steps: STEPS, lockTick: LOCK_TICK, landTick: LAND_TICK } = cast;
  const combatInterrupts = cast.combatInterrupts !== false;
  const shutdown = shutdownGeneration;
  const unavailable = () => !itemCast && (player.isLeavingWorld?.() || core.Server?.isShuttingDown()
    || shutdown !== shutdownGeneration);
  if (unavailable()) return null;
  // OSRS: the home teleport does not stop the player's walk, it simply cannot be cast
  // while moving, or at work. Refuse the click without clearing the route, ending the work or playing tick 0.
  if (!itemCast && (!standingStill(player) || atWork(core, player))) {
    player.sendMessage("You can't use that teleport at the moment.");
    // No cast began, so there is no busy flag of ours to clear.
    return null;
  }
  const previous = running.get(player);
  if (previous?.isRunning()) {
    if (previous.committed) return null;
    previous.stop();
  }
  const start = player.getLocation().clone();
  // The cast ends a make-X loop and the like as it starts, not at the landing. An item's cast does so in onTeleporting.
  if (!itemCast) {
    core.TeleportHandler.endActions(player);
    // On the click's own tick, as live does (rsprox 241/911576 tick 22053, 242/911853 tick 291).
    closeWindows(player);
  }
  player.performAnimation(core.Animation.DEFAULT_RESET_ANIMATION);
  let castGraphic = graphic(core, -1);
  player.performGraphic(castGraphic);
  player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);

  const sender = player.getPacketSender();
  const windowsOpened = sender.getInterruptibleInterfaceOpens?.();
  const movement = player.getMovementQueue();
  let blockGeneration = movement.getBlockMovementGeneration?.();
  const force = player.getForceMovementGeneration?.();
  let busyWrites = sender.getBusyWrites?.();
  let animation = player.getAnimationGeneration?.();
  const ownsAnimation = () => player.getAnimationGeneration?.() === animation;
  function resetCast() {
    if (itemCast || ownsAnimation()) {
      player.performAnimation(core.Animation.DEFAULT_RESET_ANIMATION);
      animation = player.getAnimationGeneration?.();
    }
    // The tick buffer can already contain another action's graphic without an animation change.
    const current = itemCast ? null : player.getGraphic?.();
    if (current == null || current === castGraphic) player.performGraphic(graphic(core, -1));
  }
  let windowOpen;
  /** A window (a main or chatbox modal, not a floater) opened or closed since the cast began. */
  const windowChanged = () => {
    const open = sender.hasModalInterface?.();
    windowOpen ??= open; // As the first pass finds it.
    return open !== windowOpen || sender.getInterruptibleInterfaceOpens?.() !== windowsOpened;
  };

  let tick = -1;
  let locked = itemCast;
  let announced = false;
  /** From the lock until the landing. */
  let holding = itemCast;
  if (itemCast) {
    try {
      core.TeleportHandler.onTeleporting(player);
      player.getMovementQueue().setBlockMovement(true).reset();
      player.setTeleporting(true);
      player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
    } catch (error) {
      // The task that lets go of them doesn't exist yet.
      player.setTeleporting(false);
      player.getMovementQueue().setBlockMovement(false);
      player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
      throw error;
    }
  }
  const task = new (class extends core.Task {
    constructor() {
      // An item's cast runs tick 0 at once, on the pick's own tick: a click is handled after the
      // tick's task pass, so its first task pass is already the next tick. The home teleport's
      // tick 0 is that pass.
      super(1, player, itemCast);
    }

    /** Locked and not yet landed; after landing only the last animation reset is left. */
    get committed() {
      return locked && tick < LAND_TICK;
    }

    /** An error ends the cast, with the player free (the task manager logs it). */
    execute() {
      try {
        this.play();
      } catch (error) {
        this.stop();
        throw error;
      }
    }

    play() {
      tick++;
      if (!player.isRegistered() || player.getHitpoints() <= 0) {
        this.stop();
        return;
      }
      if (unavailable()) {
        this.stop();
        if (tick <= LAND_TICK) resetCast();
        return;
      }
      // An obstacle can take and release movement without moving a tile or writing busy.
      // Leave its animation and movement alone, even if it started just before our lock.
      if (!locked && (movement.getBlockMovementGeneration?.() !== blockGeneration || player.getForceMovement?.() != null
          || player.getForceMovementGeneration?.() !== force || sender.getBusyWrites?.() !== busyWrites)) {
        this.stop();
        return;
      }
      if (!locked && tick > 0 && interrupted(core, player, start, combatInterrupts)) {
        this.interrupt();
        return;
      }
      if (!locked && windowChanged()) {
        this.windowOpened();
        return;
      }
      const step = STEPS.get(tick);
      if (step) {
        if (step.graphic !== undefined) {
          castGraphic = graphic(core, step.graphic, step.height ?? 0);
          player.performGraphic(castGraphic);
        }
        playStep(core, player, step);
        animation = player.getAnimationGeneration?.();
      }
      if (tick === LOCK_TICK) {
        locked = true;
        holding = true;
        player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
        busyWrites = sender.getBusyWrites?.();
        movement.setBlockMovement(true).reset();
        blockGeneration = movement.getBlockMovementGeneration?.();
        player.setTeleporting(true);
      }
      if (locked && !announced && LAND_TICK - tick <= ANNOUNCE_TICKS) {
        announced = true;
        core.TeleportHandler.announceDestination(player, destination);
      }
      if (tick === LAND_TICK) {
        if (canLand && !canLand()) {
          this.stop();
          resetCast();
          return;
        }
        if (itemCast || sender.getBusyWrites?.() === busyWrites) sender.sendVarbit(BUSY_VARBIT, 0);
        player.setTeleporting(false);
        if (itemCast || movement.getBlockMovementGeneration?.() === blockGeneration) movement.setBlockMovement(false).reset();
        holding = false;
        const from = player.getLocation?.()?.clone?.() ?? null;
        const fromInstance = player.getPrivateArea?.() != null;
        // One opened since the cast locked, as at the core's landings (TeleportHandler.onTeleporting).
        closeWindows(player);
        player.moveTo(destination);
        // As the core's teleports do ("teleport:landed"): where it began, for content that remembers it.
        core.PluginManager?.emitCustomEvent?.("teleport:landed", { player, from, fromInstance, to: destination });
        resetCast();
        onArrival?.();
      }
      if (tick === LAND_TICK + 1) {
        if (itemCast || ownsAnimation()) player.performAnimation(core.Animation.DEFAULT_RESET_ANIMATION);
        this.stop();
      }
    }

    /** A window ends the cast with no reset. */
    windowOpened() {
      if (!locked) this.stop();
    }

    interrupt() {
      if (locked || !this.isRunning()) return;
      this.stop();
      resetCast();
    }

    stop() {
      super.stop();
      clicks?.setRunning(false);
      if (running.get(player) === this) running.delete(player);
      if (holding) {
        holding = false;
        player.setTeleporting(false);
        if (itemCast || movement.getBlockMovementGeneration?.() === blockGeneration) movement.setBlockMovement(false);
        if (itemCast || sender.getBusyWrites?.() === busyWrites) sender.sendVarbit(BUSY_VARBIT, 0);
      }
    }
  })();
  // A click that starts something else cancels the tasks keyed to the player's index: this one ends the cast with them.
  const clicks = itemCast ? null : new (class extends core.Task {
    constructor() {
      super(1, player.getIndex());
    }

    execute() {}

    stop() {
      super.stop();
      task.interrupt();
    }
  })();
  running.set(player, task);
  core.TaskManager.submit(task);
  if (clicks) core.TaskManager.submit(clicks);
  return task;
}

/** Whole minutes since 1970, the unit of the game's date varps (date_minutes, 3078). */
function dateMinutes(nowMs = Date.now()) {
  return Math.floor(nowMs / 60_000);
}

module.exports = { invalidateChannels, TOGGLES_ATTRIBUTE, startHomeTeleport, startItemTeleport, closeWindows, endCast, endCastOnInput, endCastOnJournal, isCasting, castOf, dateMinutes, LAND_TICK, LOCK_TICK, BUSY_VARBIT };
