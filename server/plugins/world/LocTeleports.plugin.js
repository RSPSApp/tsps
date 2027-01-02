/**
 * Ladders, stairs, caves and holes tsps had no working handler for, and trapdoors that open and
 * close, played as live OSRS does (docs/loc-teleports.md):
 * - plugins/world/data/loc-teleports.json: where a loc placement takes the player
 *   (scripts/sync-loc-teleports.cjs writes it from the rsprox capture database);
 * - plugins/world/data/loc-swaps.json: trapdoors, household drawers and cupboards whose Open/Close swaps the loc
 *   for its other state (and an open drawer's Search, which only answers "The drawers are empty."),
 *   and (`toggles`) per-player multiloc trapdoors whose Open/Close sets the varbit showing the other
 *   state, kept across logins (Evil Dave's cellar trapdoor).
 *
 * - A loc nobody else handles: the generic object hook takes the click when the clicked tile
 *   and option have an entry, or the loc and option have a swap.
 * - A ladder or staircase: Ladders asks other plugins first (ladders:climb), and an entry
 *   answers before Ladders guesses from the map.
 *
 * Gates (an entry's `requires`, decided in plugins/world/data/loc-teleport-sync.json) are checked in
 * order first: a total level, worn items (any one set), an item used on the loc once before (a
 * rope tied to the Elid crevice), a completed quest (`quest`: the Prifddinas gates, Dorgesh-Kaan's doors),
 * a started quest (`questStarted`: the Troll Stronghold's roof ladder),
 * a skill level or a Slayer task (`skill`, `slayerTask`: Araxxor's lair), no pet "following" or in the "pack"
 * (`noPet`: the stairs into Harmony's flooded tunnel), or no "cat or dog" following (the steps to the Coral
 * Nurseries). The first one the player lacks plays its refusal: a
 * game message, a message box, or an NPC's line.
 *
 * A loc whose option asks first (`ask`: "Climb out of the window?") shows the game's question and
 * options; the options that lead on move the player, and a ladder direction the captures never
 * saw goes to Ladders (ladders:climbUp / ladders:climbDown), which finds it on the map.
 *
 * A loc with a warning screen (`warningScreen`: the cws_warning_<n> number, the Waterbirth cave's 1)
 * shows it through WarningScreens ("warning-screen:show") and goes on when Yes is clicked, or at
 * once with the warning turned off.
 *
 * A loc with a warning (`warn`: Cavey Davey at the Mos Le'Harmless cave) plays the captured
 * conversation and its question until the player turns the warning off; its other option
 * (`toggle`: Toggle-warning) asks first, then flips the warning, which is kept across logins.
 *
 * Each plays its captured animation (`animDelay`: the client cycles live holds it), sound and fade, and moves the player (or swaps the loc) on
 * the captured tick. An entry's `message` (with `messageType` "spam" for the filterable channel)
 * (or a list of them, sent in order) is the game message live OSRS sends on a successful crossing, on the move's tick, before it.
 * `messages` are the captured lines of a crossing, each on its own tick: `{ text, type, afterMove }`, `type`
 * "spam" for the filterable channel and `afterMove` the ticks from the move (negative: before it; none: on it).
 * Lines after the move are sent only once the player has landed. Ticks in the data count from the player
 * arriving at the loc; the click is handled on the tick after that, as Ladders' climbs are.
 *
 * Not members-only: free-to-play ladders are in the data too. On a free-to-play world,
 * FreeToPlay moves anyone who ends up in a members area back to free land.
 */
const fs = require("fs");
const path = require("path");
const { listWarps, warpForObject, warpMenuActions, warpArrival } = require("./MapWarps");
const LocRevert = require("../objects/LocRevert");
const HiddenPets = require("../npcs/pets/Hidden.Pets");

/** human_climbing_loop goes on for 145 ticks by itself; live ends it on the landing (rsprox 3338 ticks 1125, 1232, 1693). */
const CLIMBING_LOOP = 4435;
const MINIMAP_STATE_VARBIT = 6719;
const MINIMAP_OFF = 2;
const OVERLAY_ATMOSPHERE_UID = (161 << 16) | 1;
const FADE_OVERLAY = 174;
const FADE_SCRIPT = 948;
const FADE_CYCLES = 50;
/** Locs a player has used an item on to pass (a rope tied to a crevice), by gameval name. */
const TIED_ATTRIBUTE = "loc-teleports:tied";
/** Warnings a player has turned off (Toggle-warning), by varbit name; the varbit is sent again at login. */
const WARNINGS_OFF_ATTRIBUTE = "loc-teleports:warnings-off";
/** Toggled trapdoor varbits a player has changed, by varbit name -> value; sent again at login. */
const TOGGLED_ATTRIBUTE = "loc-teleports:toggled";
/**
 * A warning screen's Yes: the move on the click's own tick (rsprox 91, local 1000243/1000283), for a loc
 * with no animation or fade. An entry with either gives its captured `warningAnswer` ticks instead.
 */
const WARNING_SCREEN_ANSWER = Object.freeze({ animTick: 0, tick: 0 });
/** The handler runs one tick after the arrival the captured ticks count from. */
const HANDLER_TICK = 1;
const KARUULM_ELEVATOR_ID = 34359;
const KARUULM_LEVER_ANIMATION = 798; // rev242 human_boxlever
const KARUULM_LEVER_SOUND = 2400;
const KARUULM_DESCEND_SOUND = 1541;
const elevatorRuns = new WeakMap();
/** MovementQueue.IGNORE_CLIPPING_FLAG: the walk out of a landing inside the rock (`walkOut`). */
const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping";
/** Players being walked out of the rock they landed in -> the tile it ends on. */
const walkingOut = new Map();

let core = null;
let pluginApi = null;
/** "x,y,z:op" -> loc teleport entry. */
let entries = new Map();
/** "id:op" -> trapdoor swap. */
let swaps = new Map();
/** "id:op" -> the varbit toggles of a per-player multiloc trapdoor for that option. */
let toggles = new Map();

const keyOf = (x, y, z, op) => `${x},${y},${z}:${op}`;
/** A captured tick, counted from the click instead of the arrival. */
const fromClick = (tick) => Math.max(0, tick - HANDLER_TICK);

function readDefinitions(name) {
  return JSON.parse(fs.readFileSync(path.join(__dirname, "data", name), "utf8"));
}

function loadEntries() {
  return new Map(readDefinitions("loc-teleports.json").locs.map((entry) => [keyOf(entry.x, entry.y, entry.z, entry.op), entry]));
}

/** A swap row's key: "id:op", or "id:op@x,y,z" for a row that is one placement's alone (`at`). */
function swapKey(id, op, at = null) {
  return at ? `${id}:${op}@${at[0]},${at[1]},${at[2]}` : `${id}:${op}`;
}

function loadSwaps() {
  return new Map(readDefinitions("loc-swaps.json").swaps.map((swap) => [swapKey(swap.id, swap.op, swap.at), swap]));
}

/** The swap for this click: the placement's own row first (locked drawers), else the loc's. */
function swapFor(object, op) {
  const location = object.getLocation();
  return swaps.get(swapKey(object.getId(), op, [location.getX(), location.getY(), location.getZ()]))
    ?? swaps.get(swapKey(object.getId(), op));
}

function loadToggles() {
  const byKey = new Map();
  for (const toggle of readDefinitions("loc-swaps.json").toggles ?? []) {
    const key = `${toggle.id}:${toggle.op}`;
    byKey.set(key, [...(byKey.get(key) ?? []), toggle]);
  }
  return byKey;
}

function entryFor(object, clickType) {
  const location = object?.getLocation?.();
  if (!location) return null;
  const entry = entries.get(keyOf(location.getX(), location.getY(), location.getZ(), clickType));
  return entry && entry.id === object.getId() ? entry : null;
}

/** The destination for a player at `at`: the entry's, or its side nearest them (a staircase used from either end). */
function destinationFor(entry, at) {
  if (entry.to) return entry.to;
  let best = null;
  for (const side of entry.sides ?? []) {
    const distance = Math.max(Math.abs(at.getX() - side.from[0]), Math.abs(at.getY() - side.from[1]));
    if (!best || distance < best.distance) best = { distance, to: side.to };
  }
  return best?.to ?? null;
}

function fade(player, out) {
  const args = out ? [0, 255, 0, 0, FADE_CYCLES] : [0, 0, 0, 255, FADE_CYCLES];
  player.getPacketSender().sendSubInterface(OVERLAY_ATMOSPHERE_UID, FADE_OVERLAY, 1, {
    postScripts: [{ scriptId: FADE_SCRIPT, args }],
  });
}

/**
 * Runs `steps` (tick from the click -> actions) one tick at a time, with the player's movement
 * blocked until the last (or from tick `release` on, when given: the overlay can close after the
 * player may walk again). Steps due on the click's own tick run now. Stops if the player leaves,
 * dies or is moved off their tile before `holdUntil`; `onCancel` runs when it stops before the last step.
 */
function runSteps(player, steps, holdUntil, release = Infinity, onCancel = null) {
  const { Task, TaskManager } = core;
  const movement = player.getMovementQueue();
  if (movement.isMovementBlocked()) return;
  const start = player.getLocation().clone();
  const privateArea = player.getPrivateArea();
  const last = Math.max(...steps.keys());
  let tick = 0;
  let finished = false;
  const run = () => {
    for (const step of steps.get(tick) ?? []) step();
  };
  movement.setBlockMovement(true).reset();
  run();
  if (tick >= last) {
    movement.setBlockMovement(false);
    return;
  }
  TaskManager.submit(new (class extends Task {
    constructor() { super(1, player, false); }
    execute() {
      tick++;
      // Until the move: the player walked off, or something else moved them into or out of an instance.
      // After it, leaving an instance (Araxxor's lair) is the move itself, and the fade back in still plays.
      const moved = tick <= holdUntil && (!player.getLocation().equals(start) || player.getPrivateArea() !== privateArea);
      if (!player.isRegistered() || player.getHitpoints() <= 0 || moved) {
        this.stop();
        return;
      }
      if (tick >= release) movement.setBlockMovement(false);
      run();
      if (tick >= last) {
        finished = true;
        this.stop();
      }
    }
    stop() {
      movement.setBlockMovement(false);
      // Not tick < last: tick++ runs before the stop check, so a stop on the final tick comes before its steps.
      if (!finished && onCancel) {
        const cancel = onCancel;
        onCancel = null;
        cancel();
      }
      super.stop();
    }
  })());
}

function schedule() {
  const steps = new Map();
  const at = (tick, step) => steps.set(tick, [...(steps.get(tick) ?? []), step]);
  return { steps, at };
}

/** The game message of a successful crossing: a plain game message, or spam the chat filter hides. */
function sayCrossed(player, { message, messageType }) {
  for (const line of [].concat(message)) {
    if (messageType === "spam") player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, line);
    else player.sendMessage(line);
  }
}

/** One captured line of a crossing: spam (the chat filter hides it) or a plain game message. */
function sayLine(player, { text, type }) {
  if (type === "spam") player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, text);
  else player.sendMessage(text);
}

/** The lines after the move, each on its tick; they don't hold the player's movement. */
function sayAfterMove(player, lines) {
  const { Task, TaskManager } = core;
  for (const line of lines) {
    TaskManager.submit(new (class extends Task {
      constructor() { super(line.afterMove, player, false); }
      execute() {
        if (player.isRegistered()) sayLine(player, line);
        this.stop();
      }
    })());
  }
}

/** `soundDelay`: the sound's client delay as captured (synth_sound delay), 0 when not given. */
function animateAndSound(player, { anim, animDelay = 0, sound, soundDelay = 0 }) {
  if (anim !== undefined) player.performAnimation(new core.Animation(anim, animDelay));
  if (sound !== undefined) player.getPacketSender().sendSound(sound, 1, soundDelay);
}

/** No animation, sound, fade or message box before the move, so the move needn't wait a tick for them. */
function playsNothingFirst({ anim, sound, fade, mesbox }) {
  return anim === undefined && sound === undefined && !fade && !mesbox;
}

/** The capture-sync catalog's inferred elevator row has no multi-step playback. */
function isKaruulmElevator(entry) {
  return entry?.id === KARUULM_ELEVATOR_ID && entry.op === 1
    && entry.x === 1311 && entry.y === 3807 && entry.z === 0;
}

/**
 * Public3014 t164–171 and3013 t648–655: walk north onto the platform, face the
 * western lever two ticks later, pull it on +3, descend on +5 and face north.
 * Keep this authored sequence here, not in the sync-written teleport catalog.
 */
function useKaruulmElevator(player, entry, destination) {
  const movement = player.getMovementQueue();
  if (elevatorRuns.has(player) || !movement.getMobility().canMove() || player.busy()
    || !player.isRegistered() || player.isDyingReturn()) return;
  const { Location, Task, TaskManager, World } = core;
  const approach = new Location(1311, 3806, 0);
  const platform = new Location(1311, 3807, 0);
  if (!player.getLocation().equals(approach)) return;
  const area = player.getPrivateArea();
  const serial = player.getTeleportSerial();
  const started = World.getProcessCycle();
  const initialHold = movement.getBlockMovementGeneration();
  let onto = null;
  let hold = null;
  let animated = false;
  // One ordinary, collision-checked walking step; never force-move through the loc.
  player.setPositionToFace(platform);
  movement.reset().walkStep(0, 1);
  const task = new (class extends Task {
    constructor() { super(1, player.getIndex(), false); }
    execute() {
      if (!player.isRegistered() || player.getHitpoints() <= 0 || player.isDyingReturn()
        || player.busy() || player.getPrivateArea() !== area || player.getTeleportSerial() !== serial) {
        this.stop();
        return;
      }
      if (onto === null) {
        if (movement.getBlockMovementGeneration() !== initialHold) {
          this.stop();
          return;
        }
        if (player.getLocation().equals(platform) && movement.getLastMoveCycle() >= started) {
          onto = movement.getLastMoveCycle();
          movement.setBlockMovement(true).reset();
          hold = movement.getBlockMovementGeneration();
        } else {
          // The queued ordinary step has one movement pass to succeed. A freeze,
          // collision or replacement click must not later revive the crossing.
          if (!player.getLocation().equals(approach) || World.getProcessCycle() - started > 1) this.stop();
          return;
        }
      }
      if (!player.getLocation().equals(platform) || movement.getBlockMovementGeneration() !== hold) {
        this.stop();
        return;
      }
      const tick = World.getProcessCycle() - onto;
      if (tick === 2) player.setPositionToFace(new Location(1310, 3807, 0));
      if (tick === 3) {
        player.performAnimation(new core.Animation(KARUULM_LEVER_ANIMATION));
        animated = true;
        player.getPacketSender().sendSound(KARUULM_LEVER_SOUND, 1, 0);
      }
      if (tick === 4) player.getPacketSender().sendSound(KARUULM_DESCEND_SOUND, 1, 20);
      if (tick === 5) {
        player.moveTo(new Location(...destination));
        player.setPositionToFace(new Location(destination[0], destination[1] + 1, destination[2]));
        if (player.getLocation().equals(new Location(...destination))) {
          pluginApi.emitCustomEvent("loc-teleports:arrived", {
            player, objectId: entry.id, location: { x: entry.x, y: entry.y, z: entry.z },
          });
        }
        animated = false;
        this.stop();
      }
    }
    stop() {
      if (hold !== null && movement.getBlockMovementGeneration() === hold) {
        movement.setBlockMovement(false);
        if (animated) player.performAnimation(core.Animation.DEFAULT_RESET_ANIMATION);
      }
      if (elevatorRuns.get(player) === this) elevatorRuns.delete(player);
      super.stop();
    }
  })();
  elevatorRuns.set(player, task);
  TaskManager.submit(task);
}

/**
 * A landing inside the rock (`walkOut`: `{ to, tick, message }`): from `tick` ticks after the move on the player is walked to
 * `to`, a tile a tick, through the clipping and without a click, and told `message` the tick after the last step (the
 * Waterbirth dungeon's ladder to the Lighthouse, 227/01851.txt ticks 20145-20151).
 */
function walkOut(player, { to, tick, message }, from, moveTick, at) {
  const [dx, dy] = [Math.sign(to[0] - from[0]), Math.sign(to[1] - from[1])];
  const length = Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1]));
  const landed = () => player.getLocation().equals(new core.Location(...from));
  at(moveTick, () => {
    if (!landed()) return;
    player.setFlag(IGNORE_CLIPPING_FLAG, true);
    walkingOut.set(player, to);
  });
  for (let step = 0; step < length; step++) at(moveTick + tick + step, () => walkingOut.has(player) && player.getMovementQueue().stepWhileHeld(dx, dy));
  at(moveTick + tick + length, () => {
    if (message && walkingOut.has(player)) player.sendMessage(message);
    endWalkOut(player);
  });
}

function endWalkOut(player) {
  if (!walkingOut.delete(player)) return;
  player.removeFlag(IGNORE_CLIPPING_FLAG);
  player.getMovementQueue().clearHeldStep();
}

/** A logout on the way out: the player is saved where the walk ends, not inside the rock. */
function finishWalkOut({ player }) {
  const to = walkingOut.get(player);
  if (!to) return;
  endWalkOut(player);
  if (player.getHitpoints() > 0) player.setLocation(new core.Location(...to));
}

/**
 * A loc teleport: animation and sound (and the fade out, and the message box) on the animation's tick,
 * the minimap off a tick later, the move, then the fade back in a tick after it (`fadeInTicks` after it
 * when given) and the overlay closed two ticks later. With `mesboxAgain` the box has no Continue during
 * the ride and opens again, with it, as the screen fades back in, its line logged a second time.
 */
function travel(player, entry, destination, answer = null) {
  if (isKaruulmElevator(entry)) return useKaruulmElevator(player, entry, destination);
  const { steps, at } = schedule();
  // After a question, the captured ticks count from the answer, which is handled on its own tick.
  const animTick = answer ? answer.animTick : fromClick(entry.animTick ?? entry.tick);
  // An answer's move can share its tick (a warning screen's Yes: the move on the click, captures 91, 1000243).
  // So does an entry that plays nothing before the move (no animation, sound, fade or message box): the
  // move is on its captured tick (the Sorcerer's Tower Portal on the tick after arriving, local 1001616).
  const sharesTick = answer ? true : playsNothingFirst(entry);
  const moveTick = Math.max(sharesTick ? animTick : animTick + 1, answer ? answer.tick : fromClick(entry.tick));
  // What a crossing stopped part way (death, moved off the tile, logout) must undo: the fade overlay and
  // the minimap, which otherwise close and come back only on the scheduled ticks after the move.
  let overlayOpen = false;
  let minimapOff = false;
  at(animTick, () => {
    animateAndSound(player, entry);
    if (entry.fade) {
      fade(player, true);
      overlayOpen = true;
    }
    if (entry.mesbox && entry.mesboxAgain) {
      player.getDialogueManager().reset();
      core.StatementDialogue.send(player, entry.mesbox, false);
    } else if (entry.mesbox) messageBox(player, entry.mesbox);
  });
  if (entry.fade) at(animTick + 1, () => {
    player.getPacketSender().sendVarbit(MINIMAP_STATE_VARBIT, MINIMAP_OFF);
    minimapOff = true;
  });
  if (entry.message) at(moveTick, () => sayCrossed(player, entry));
  const lines = entry.messages ?? [];
  // Lines up to the move: before it on its tick, none before the click is handled (tick 0).
  for (const line of lines.filter(({ afterMove = 0 }) => afterMove <= 0)) {
    at(Math.max(0, moveTick + (line.afterMove ?? 0)), () => sayLine(player, line));
  }
  at(moveTick, () => {
    const landing = new core.Location(destination[0], destination[1], destination[2]);
    player.moveTo(landing);
    if (!player.getLocation().equals(landing)) return;
    if (entry.anim === CLIMBING_LOOP) player.performAnimation(core.Animation.DEFAULT_RESET_ANIMATION);
    pluginApi.emitCustomEvent("loc-teleports:arrived", {
      player, objectId: entry.id, location: { x: entry.x, y: entry.y, z: entry.z },
    });
    sayAfterMove(player, lines.filter(({ afterMove = 0 }) => afterMove > 0));
  });
  // With `fadeInTicks`, the player may walk again a tick after the fade back in, before the overlay closes
  // (233/03234.txt: the lift's move on 301, fade in 303, the first run step 304, overlay closed 305).
  let release = Infinity;
  if (entry.fade) {
    const fadeInTick = moveTick + (entry.fadeInTicks ?? 1);
    if (entry.fadeInTicks !== undefined) release = fadeInTick + 1;
    at(fadeInTick, () => {
      player.getPacketSender().sendVarbit(MINIMAP_STATE_VARBIT, 0);
      minimapOff = false;
      fade(player, false);
      if (entry.mesbox && entry.mesboxAgain) messageBox(player, entry.mesbox);
    });
    at(fadeInTick + 2, () => {
      player.getPacketSender().closeSubInterface(OVERLAY_ATMOSPHERE_UID);
      overlayOpen = false;
    });
  }
  if (entry.walkOut) walkOut(player, entry.walkOut, destination, moveTick, at);
  runSteps(player, steps, moveTick, release, () => {
    if (entry.walkOut) endWalkOut(player);
    if (!player.isRegistered()) return;
    if (minimapOff) player.getPacketSender().sendVarbit(MINIMAP_STATE_VARBIT, 0);
    if (overlayOpen) player.getPacketSender().closeSubInterface(OVERLAY_ATMOSPHERE_UID);
  });
}

/**
 * Puts `id` in place of the loc, for everyone (the game sends it as a zone update). The map's loc
 * comes back `revertTicks` later (LocRevert's 299 when the row has none).
 */
function replaceLoc(object, id, revertTicks) {
  const { GameObject, Location, ObjectManager } = core;
  const location = object.getLocation();
  const next = new GameObject(id, new Location(location.getX(), location.getY(), location.getZ()), object.getType(), object.getFace(), null);
  ObjectManager.deregister(object, true);
  ObjectManager.register(next, true);
  LocRevert.swapped(core, object, next, revertTicks);
}

/**
 * A trapdoor's or drawer's Open or Close: the message, the animation and sound, then the swap.
 * A row without `becomes` (an open drawer's Search, Melzar's Maze's trapdoor) only sends its message.
 */
function swapLoc(player, object, swap) {
  const { steps, at } = schedule();
  if (swap.message) at(fromClick(swap.messageTick ?? swap.tick), () => player.sendMessage(swap.message));
  at(fromClick(swap.animTick ?? swap.tick), () => animateAndSound(player, swap));
  const swapTick = fromClick(swap.tick);
  if (swap.becomes != null) at(swapTick, () => {
    // Someone else may have opened or closed it meanwhile.
    if (core.MapObjects.get(swap.id, object.getLocation(), object.getPrivateArea?.() ?? null) === object) replaceLoc(object, swap.becomes, swap.revertTicks);
  });
  runSteps(player, steps, swapTick);
}

/**
 * "loc-swaps:states": for an op that only sends its message (an open drawer's Search), adds the
 * loc's other states (the closed drawer's id) to `request.states`. Ops that swap the loc (Close)
 * add nothing, so they still reach this plugin.
 */
function answerStates(request) {
  if (!request || !Array.isArray(request.states)) return;
  const row = swaps.get(swapKey(request.objectId, request.clickType));
  if (!row || row.becomes != null) return;
  for (const swap of swaps.values()) {
    if (swap.id === request.objectId && swap.becomes != null && !request.states.includes(swap.becomes)) request.states.push(swap.becomes);
  }
}

function toggled(player) {
  const value = player.getAttribute(TOGGLED_ATTRIBUTE);
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

/** The toggle this click plays: the option whose `from` state the player's varbit shows. */
function toggleFor(player, object, clickType) {
  const candidates = object ? toggles.get(`${object.getId()}:${clickType}`) : null;
  if (!candidates) return null;
  return candidates.find((toggle) => {
    const id = varbitId(toggle.varbit);
    return id != null && player.getPacketSender().getVarbit(id) === toggle.from;
  }) ?? null;
}

/** A per-player trapdoor's Open or Close: the animation and sound, and the varbit, kept for the next login. */
function toggleLoc(player, toggle) {
  const { steps, at } = schedule();
  const tick = fromClick(toggle.tick);
  at(fromClick(toggle.animTick ?? toggle.tick), () => animateAndSound(player, toggle));
  at(tick, () => {
    player.getPacketSender().sendVarbit(varbitId(toggle.varbit), toggle.to);
    player.setAttribute(TOGGLED_ATTRIBUTE, { ...toggled(player), [toggle.varbit]: toggle.to });
  });
  runSteps(player, steps, tick);
}

/** The client's copy of the toggled trapdoors, which a login starts without. */
function restoreToggled(player) {
  for (const [name, value] of Object.entries(toggled(player))) {
    const id = varbitId(name);
    if (id != null && Number.isInteger(value)) player.getPacketSender().sendVarbit(id, value);
  }
}

function tied(player) {
  const value = player.getAttribute(TIED_ATTRIBUTE);
  return Array.isArray(value) ? value : [];
}

function meets(player, entry, requirement) {
  if (requirement.totalLevel !== undefined) return player.getSkillManager().getTotalLevel() >= requirement.totalLevel;
  if (requirement.wornAny) return requirement.wornAny.some((set) => set.every((id) => player.getEquipment().contains(id)));
  if (requirement.item !== undefined) return player.getInventory().contains(requirement.item);
  if (requirement.tied !== undefined) return tied(player).includes(entry.name);
  if (requirement.varbit !== undefined) return player.getPacketSender().getVarbit(requirement.varbit) >= (requirement.atLeast ?? 1);
  if (requirement.quest !== undefined) return questComplete(player, requirement.quest);
  if (requirement.questStarted !== undefined) return questStarted(player, requirement.questStarted);
  if (requirement.skill !== undefined) return player.getSkillManager().getCurrentLevel(core.Skill[requirement.skill.toUpperCase()]) >= requirement.atLeast;
  if (requirement.slayerTask !== undefined) return onSlayerTask(player, requirement.slayerTask);
  if (requirement.noPet === "following") return !petFollows(player);
  if (requirement.noPet === "cat or dog") return !HiddenPets.refuses(pluginApi, player);
  if (requirement.noPet === "pack") return !petInPack(player);
  return true;
}

/** Whether a pet follows the player, as the Pets plugin answers. */
function petFollows(player) {
  const query = { player, pet: null };
  pluginApi.emitCustomEvent("pets:current", query);
  return query.pet != null;
}

/** Whether the player carries a pet, as the Pets plugin lists them. */
function petInPack(player) {
  const query = { pets: [] };
  pluginApi.emitCustomEvent("pets:definitions", query);
  return query.pets.some(({ itemId }) => player.getInventory().contains(itemId));
}

/**
 * Whether the player's Slayer task is one of `names` (araxyte or spider), as the Slayer plugin
 * answers, or a relic waives the task requirement (`slayer:task-waived`: Slayer Master).
 */
function onSlayerTask(player, names) {
  const query = { player, task: null };
  pluginApi.emitCustomEvent("slayer:current-task", query);
  const task = String(query.task?.name ?? "").toLowerCase();
  if (names.some((name) => task.includes(name))) return true;
  const waiver = { player, waived: false };
  pluginApi.emitCustomEvent("slayer:task-waived", waiver);
  return waiver.waived === true;
}

/** A quest the loc needs done (`{ quest: key }`), answered by the quest system. */
function questComplete(player, key) {
  const query = { player, key, complete: false };
  pluginApi.emitCustomEvent("quest:is-complete", query);
  return query.complete === true;
}

/** A quest the loc needs started (`{ questStarted: key }`), answered by the quest system. */
function questStarted(player, key) {
  const query = { player, key, started: false };
  pluginApi.emitCustomEvent("quest:is-started", query);
  return query.started === true;
}

/** The captured refusal: a game message, a message box, or an NPC's line. */
function refuse(player, { message, mesbox, npc, say }) {
  if (message) player.sendMessage(message);
  if (mesbox) messageBox(player, mesbox);
  if (say) player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.NpcDialogue(0, npc, say)));
}

/** A message box with "Click here to continue", its line going to the chat first. */
function messageBox(player, text) {
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, text)));
}

/** The game's question; each option leads on, hands the climb to Ladders, or just closes. */
function ask(player, object, entry, destination) {
  const start = player.getLocation().clone();
  const location = object.getLocation();
  const choose = (option) => () => {
    if (!player.getLocation().equals(start)) return;
    if (option.go) {
      travel(player, entry, destination, entry.ask.answer ?? { animTick: 0, tick: 1 });
      return;
    }
    if (option.ladder) {
      pluginApi.emitCustomEvent(option.ladder === "up" ? "ladders:climbUp" : "ladders:climbDown", {
        player, object, objectId: object.getId(),
        location: { x: location.getX(), y: location.getY(), z: location.getZ() },
        sourceLocation: { x: start.getX(), y: start.getY(), z: start.getZ() },
      });
    }
  };
  pluginApi.sendMultiChatboxPrompt(player, entry.ask.prompt, ...entry.ask.options.flatMap((option) => [option.text, choose(option)]));
}

function varbitId(name) {
  return core.CacheDefinitions.getVarbitId(name);
}

function warningsOff(player) {
  const value = player.getAttribute(WARNINGS_OFF_ATTRIBUTE);
  return Array.isArray(value) ? value : [];
}

/** Whether the player has turned this warning off. */
function warningOff(player, name) {
  return warningsOff(player).includes(name);
}

/** The client's copy of the warnings turned off and the toggled trapdoors, which a login starts without. */
function restoreVarbits({ player }) {
  restoreToggled(player);
  for (const name of warningsOff(player)) {
    const id = varbitId(name);
    if (id != null) player.getPacketSender().sendVarbit(id, 1);
  }
}

/** A loc's warning: the captured conversation, then the question that leads on or closes. */
function warn(player, object, entry, destination) {
  const { DialogueChainBuilder, NpcDialogue, PlayerDialogue, ActionDialogue } = core;
  const chain = new DialogueChainBuilder();
  const lines = entry.warn.dialogue;
  lines.forEach((line, index) => chain.add(line.npc !== undefined
    ? new NpcDialogue(index, line.npc, line.text, undefined, line.expression)
    : new PlayerDialogue(index, line.text, line.expression)));
  chain.add(new ActionDialogue(lines.length, { execute: () => ask(player, object, { ...entry, ask: entry.warn.ask }, destination) }));
  player.getDialogueManager().startDialogues(chain);
}

/** Toggle-warning: asks, and on Yes turns the warning off, or back on. */
function toggleWarning(player, toggle) {
  const id = varbitId(toggle.varbit);
  if (id == null) return;
  const off = warningOff(player, toggle.varbit);
  const flip = () => {
    const others = warningsOff(player).filter((name) => name !== toggle.varbit);
    player.setAttribute(WARNINGS_OFF_ATTRIBUTE, off ? others : [...others, toggle.varbit]);
    player.getPacketSender().sendVarbit(id, off ? 0 : 1);
  };
  pluginApi.sendMultiChatboxPrompt(player, off ? toggle.enable : toggle.disable, "Yes.", flip, "No.", () => {});
}

/** The first gate the player doesn't pass, or null. */
function failedGate(player, entry) {
  return (entry.requires ?? []).find((requirement) => !meets(player, entry, requirement)) ?? null;
}

/** Plays the entry or swap for this click, if there is one; true when it did. */
function play(player, object, clickType) {
  // A per-player trapdoor's closed Open and open Close; the open state's option 1 is its entry below.
  const toggle = toggleFor(player, object, clickType);
  if (toggle) {
    toggleLoc(player, toggle);
    return true;
  }
  const entry = entryFor(object, clickType);
  if (entry) {
    if (entry.toggle) {
      toggleWarning(player, entry.toggle);
      return true;
    }
    const destination = destinationFor(entry, player.getLocation());
    if (!destination) return false;
    const gate = failedGate(player, entry);
    if (gate) {
      refuse(player, gate.refuse);
      return true;
    }
    if (entry.warningScreen !== undefined) {
      // The cache's warning screen (WarningScreens: counted, toggled off after enough showings, the Doomsayer);
      // Yes leads on as it is clicked. With that plugin off, the player goes straight on.
      const start = player.getLocation().clone();
      const proceed = (answered) => {
        if (!player.getLocation().equals(start)) return;
        travel(player, entry, destination, answered ? entry.warningAnswer ?? WARNING_SCREEN_ANSWER : null);
      };
      const screen = { player, warning: entry.warningScreen, handled: false };
      // Turned off, the screen proceeds at once, inside the event: the entry's own timing then.
      let showing = true;
      screen.proceed = () => proceed(!showing);
      pluginApi.emitCustomEvent("warning-screen:show", screen);
      showing = false;
      if (!screen.handled) travel(player, entry, destination);
      return true;
    }
    if (entry.warn && !warningOff(player, entry.warn.varbit)) {
      warn(player, object, entry, destination);
      return true;
    }
    // "loc-teleports:ask" { player, object, objectId, ask }: content may skip the question (a house robbery's
    // window after the warning whistle goes straight out).
    const question = entry.ask ? { player, object, objectId: object.getId(), ask: true } : null;
    if (question) pluginApi.emitCustomEvent("loc-teleports:ask", question);
    if (question?.ask) {
      ask(player, object, entry, destination);
      return true;
    }
    travel(player, entry, destination);
    return true;
  }
  const swap = object ? swapFor(object, clickType) : null;
  if (!swap) return false;
  swapLoc(player, object, swap);
  return true;
}

/** An item used on a gated loc that wants it (a rope on the Elid crevice): tied once, then down. */
function useItemOnLoc(event) {
  if (event.handled) return;
  const location = event.object?.getLocation?.();
  if (!location) return;
  const entry = [...entries.values()].find((candidate) => candidate.x === location.getX() && candidate.y === location.getY()
    && candidate.z === location.getZ() && candidate.id === event.object.getId()
    && (candidate.requires ?? []).some((requirement) => requirement.tied === event.itemId));
  if (!entry) return;
  const { player } = event;
  if (!tied(player).includes(entry.name)) player.setAttribute(TIED_ATTRIBUTE, [...tied(player), entry.name]);
  event.handled = true;
  play(player, event.object, entry.op);
}

function useLoc(event) {
  if (event.handled) return;
  if (play(event.player, event.object, event.clickType)) event.handled = true;
}

function sendWarpMenuActions({ player }) {
  if (!player.getSession?.() || !player.getPacketSender()?.sendContentData) return;
  const rows = warpMenuActions();
  // Content packets have a 65,535-byte frame. Publish the list in bounded batches.
  for (let start = 0; start < Math.max(rows.length, 1); start += 250) {
    player.getPacketSender().sendContentData("server", [{
      key: start === 0 ? "mapWarpActions" : "mapWarpActionsAppend",
      rows: rows.slice(start, start + 250),
    }]);
  }
}

function refreshWarpMenuActions() {
  for (const player of core.World.getPlayers()) if (player) sendWarpMenuActions({ player });
}

function onLogin(event) {
  restoreVarbits(event);
  sendWarpMenuActions(event);
}

function resolveWarpMenuActions({ player, object, options }) {
  if (player.getPrivateArea() || object.getPrivateArea?.()) return;
  for (let op = 1; op <= 5; op++) {
    const label = warpForObject(core, object, op)?.actionLabel;
    if (label) options[op - 1] = label;
  }
}

/** Placement-specific editor links run before generic doors, stairs and ladders. */
function useMapWarp(event) {
  const { player, object, clickType } = event;
  if (event.handled || player.getPrivateArea() || object.getPrivateArea?.()) return;
  const location = object.getLocation();
  const from = [location.getX(), location.getY(), location.getZ()];
  const warp = warpForObject(core, object, clickType);
  if (!warp) return;
  event.handled = true;
  const vanilla = entryFor(object, clickType);
  const entry = { id: warp.id, x: from[0], y: from[1], z: from[2], tick: 2, ...vanilla };
  const gate = failedGate(player, entry);
  if (gate) return refuse(player, gate.refuse);
  const start = player.getLocation().clone();
  const cross = (destination) => {
    if (!player.getLocation().equals(start) || player.getPrivateArea()) return;
    const arrival = warpArrival(core, destination, from);
    if (!arrival) return player.sendMessage("There is no clear arrival tile beside that object.");
    const landing = new core.Location(...arrival);
    if (!core.TeleportHandler.destinationAllowed(player, landing)) return;
    if (entry.warn && !warningOff(player, entry.warn.varbit)) warn(player, object, entry, arrival);
    else if (entry.ask) ask(player, object, entry, arrival);
    else travel(player, entry, arrival);
  };
  if (warp.destinations.length === 1) cross(warp.destinations[0]);
  else pluginApi.sendMultiChatboxPrompt(player, "Where would you like to go?",
    ...warp.destinations.flatMap((destination) => [destination.label, () => cross(destination)]));
}

/** Ladders' "does anyone own this ladder?": captured ladders and staircases answer it. */
function claimLadder(request) {
  if (request.handled) return;
  if (play(request.player, request.object, request.clickType)) request.handled = true;
}

/** "loc-teleports:captured" { object, clickType, captured }: whether a captured entry covers this placement. */
function answerCaptured(request) {
  if (request.object) request.captured = entryFor(request.object, request.clickType) != null;
}

/** Route to an explicit threshold when surrounding walls block ordinary loc reach. */
function routeToLoc(event) {
  const entry = entryFor(event.object, event.clickType);
  const approach = isKaruulmElevator(entry) ? [1311, 3806, 0] : entry?.approach;
  if (!event.destination && approach) event.destination = { x: approach[0], y: approach[1], z: approach[2] };
}

/**
 * "loc-teleports:travel" { player, entry, handled }: plays a crossing another plugin decides (a quest's own way
 * through a loc others use), with `entry` written as a row of loc-teleports.json.
 */
function travelFor(request) {
  if (request.handled || !request.entry?.to) return;
  request.handled = true;
  travel(request.player, request.entry, request.entry.to);
}

/** Let a captured portal keep its transition semantics instead of swinging it as a local door. */
function claimDoorToggle(request) {
  if (request.handled) return;
  if (play(request.player, request.object, request.clickType)) request.handled = true;
}

module.exports = {
  name: "LocTeleports",
  description: "Handles ladders, stairs, caves and holes with no other handler from captured data, plus opening and closing trapdoors and household drawers, with level, item and quest gates.",
  _test: { entryFor, destinationFor, play, useItemOnLoc, claimDoorToggle, get entries() { return entries; }, get swaps() { return swaps; }, get toggles() { return toggles; }, TOGGLED_ATTRIBUTE },
  register(api) {
    core = api.core;
    pluginApi = api;
    entries = loadEntries();
    swaps = loadSwaps();
    toggles = loadToggles();
    listWarps();
    api.persistAttribute(TIED_ATTRIBUTE);
    api.persistAttribute(WARNINGS_OFF_ATTRIBUTE);
    api.persistAttribute(TOGGLED_ATTRIBUTE);
    api.onPlayerLogin(onLogin);
    api.onPlayerLogout(finishWalkOut);
    api.onObjectInteraction(useLoc);
    api.onBeforeObjectInteraction(useMapWarp);
    api.onObjectRoute(routeToLoc);
    api.onItemOnObject(useItemOnLoc);
    api.onCustomEvent("map-warps:changed", refreshWarpMenuActions);
    api.onCustomEvent("object:menu-options", resolveWarpMenuActions);
    api.onCustomEvent("ladders:climb", claimLadder);
    api.onCustomEvent("loc-teleports:captured", answerCaptured);
    api.onCustomEvent("loc-teleports:travel", travelFor);
    api.onCustomEvent("door:toggle", claimDoorToggle);
    api.onCustomEvent("loc-swaps:states", answerStates);
  },
};
