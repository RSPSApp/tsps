/**
 * The Giant Dwarf's short held scenes on the real map: the climb for the book on costumes, the fuel going into Vermundi's
 * spinning machine and the machine at work, Thurgo's repair, the way back from him and the look at the half-built statue.
 *
 * Ticks, cameras, animations and sounds are live's (rsprox.com 8017ab2242fd47ef8478bff7deebbb86, revision 243, the ticks
 * named below; docs/quests/giant-dwarf/README.md lists what the other recordings show). Each holds the player, marks
 * them busy and answers whether it has begun. It ends on the spot for one who dies, teleports or is moved, and when a chat,
 * a window or a prompt opens over it, which stays: what the scene had yet to do is not done. A box already in the chat as it
 * begins stays up through it, and a level gained during it is announced once it is over. A screen fade left from before, as boarding a boat leaves one, gives way; any other display on
 * that layer is left up and the scene plays without its own fades.
 * Ours: no public recording has a scene left early.
 */
const { holdSceneClicks } = require("../QuestScenes");
const { taken } = require("../../world/Landing");
const { gone } = require("../../world/ScopedTalks");
const { OVERLAY_ATMOSPHERE_UID } = require("../../world/AtmosphereOverlay");

const FADE = 174;
const FADE_SCRIPT = 948;
const BUSY_VARBIT = 12393;
const BANK_INTERFACE = 12;
const CHAT_MODAL = (162 << 16) | 568; // chatbox:chatmodal
/** Mount types that take the place of what is open; an overlay leaves it. */
const MODAL_TYPES = new Set([0, 3]);
const CAMERA_CUT = { rate: 232, rate2: 232 };

const SEQ = { WALK: 819, WALK_BACK: 820, CLIMB_BOOKCASE: 2146, FILL_MACHINE: 2142, MACHINE_SPINS: 1870 };
const SOUND = { FILL_MACHINE: 1142, MACHINE_SPINS: 1139 };

/** Ticks from the climb's start (8017ab22 t1032): on the ladder, back down with the book (t1038), its box (t1040). */
const CLIMB = { REACH: 2, DOWN: 6, BOX: 8 };
/** From the fuel's use (t1145) to its message (t1147). */
const FILLED = 2;
/** From Vermundi's "Wonderful, let me get started then!" (t1204, t1250): the machine starts, and she has the clothes. */
const SPIN = { START: 1, DONE: 14 };
const SPIN_CAMERA = { move: [2889, 10189, 300], look: [2888, 10189, 250] };
/** From the fade out at Thurgo's (t1857) to the axe and the fade in (t1862). */
const REPAIRED = 5;
/** The way back to Keldagrim (t1877-t1883). */
const RETURN = { MOVE: 2, FADE_IN: 4, RELEASE: 5, CLOSE: 6 };
/** The half-built statue (t1948-t1970). */
const STATUE = { SHOW: 4, FADE_OUT: 14, BACK: 18, RELEASE: 22 };
const STATUE_CAMERA = { move: [2888, 10176, 780], look: [2880, 10178, 555] };
/** The Consortium's meeting left out (598f5cc8f41148bda65c723b8fa1995b t9071-t9076): the minutes with the fade in, then the scroll. */
const MEETING = { BACK: 4, OVER: 5 };
/** A fade in is over this long after it starts. */
const FADED_IN = 3;
/** The ferry ride as captured: the fade out at once, busy, the message and the move, the fade back, the overlay closed and busy cleared. */
const BOAT = { BUSY: 1, MOVE: 3, FADE_IN: 4, CLOSE: 7 };

module.exports = function createScenes(api) {
  const { Flag, Server, Animation, CountdownTask, ForceMovement, ForceMovementTask, Location, Task, TaskManager } = api.core;
  /** Player -> { player, serial, move, generation, busy, mount, layer, camera }. `layer`: what its fades' layer shows, its own or not. */
  const scenes = new Map();

  const inScene = (player) => scenes.has(player);
  const current = (scene) => scenes.get(scene.player) === scene;

  const chatBox = (sender) => (sender.getChatboxGroupId() >= 0 ? sender.getSubInterfaceAt(CHAT_MODAL) : undefined);

  /**
   * Whether something else is up: a scene has no chat or window of its own. `panel` and the box `chat` were open before it, and
   * `panel` lets the player act.
   */
  function covered(player, { panel, chat }) {
    const sender = player.getPacketSender(), open = player.getInterfaceId?.(), box = sender.getSubInterfaceAt(CHAT_MODAL);
    const stays = chat && box === chat;
    return (sender.getChatboxGroupId() >= 0 && !stays) || (open > 0 && open !== panel) || sender.hasInputPrompt()
      || sender.getOpenSubInterfaces().some(({ groupId, type }) => groupId !== panel && !(stays && groupId === chat.groupId) && MODAL_TYPES.has(type));
  }

  /**
   * Whether the scene's player is no longer as it left them: dead, or moved by something other than the scene. `hold`: one who is
   * only kept still, by an item they use, counts too.
   */
  function interrupted(player, { hold = true } = {}) {
    const scene = scenes.get(player), queue = player.getMovementQueue?.();
    const forced = player.getForceMovement?.() ?? null;
    const gliding = forced && forced === scene?.move;
    const departed = gliding ? taken(player) || player.isRegistered?.() === false : gone(player);
    return departed || player.isLeavingWorld?.() || Server.isShuttingDown()
      || (hold && (scene ? queue.getBlockMovementGeneration() !== scene.generation : queue?.isMovementBlocked?.()))
      || forced !== (scene?.move ?? null)
      || (!forced && player.getUpdateFlag?.().flagged(Flag.FORCED_MOVEMENT) && scene?.landed !== api.core.World.getProcessCycle());
  }

  function holds(scene) {
    const { player, serial, starts, layer } = scene, sender = player.getPacketSender();
    return !covered(player, scene) && !interrupted(player) && player.getTeleportSerial?.() === serial
      && player.getTeleportStarts?.() === starts && player.getForceMovementGeneration() === scene.forced
      && scene.writes === sender.getBusyWrites() && scene.minimap === sender.getMinimapStateWrites()
      && scene.cameraCurrent() && layer === sender.getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID);
  }

  /** Holds the player; null when they are held already. The scene is looked at every tick, so one who leaves is let go at once. */
  function begin(player) {
    const queue = player.getMovementQueue();
    const sender = player.getPacketSender();
    if (inScene(player) || interrupted(player)) return null;
    const before = sender.getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID);
    if (before?.groupId === FADE) closeFade(player, before);
    queue.setBlockMovement(true).reset();
    const scene = {
      player, serial: player.getTeleportSerial?.(), move: null, generation: queue.getBlockMovementGeneration(),
      busy: false, mount: null, layer: sender.getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID), chat: chatBox(sender), camera: false, starts: player.getTeleportStarts?.(),
      forced: player.getForceMovementGeneration(), panel: player.hasBlockingInterface?.() === false ? player.getInterfaceId() : null,
      writes: sender.getBusyWrites(), minimap: sender.getMinimapStateWrites(), cameraCurrent: sender.watchCamera(),
    };
    scenes.set(player, scene);
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, scene, false); }
      execute() {
        if (!current(scene)) return this.stop();
        if (!holds(scene)) end(scene);
      }
    })());
    return scene;
  }

  function later(scene, ticks, action) {
    TaskManager.submit(new CountdownTask(scene, ticks, () => {
      if (!current(scene)) return;
      if (holds(scene)) action();
      else end(scene);
    }));
  }

  /** The varbit is shared: a bank, a busy window or a teleport keeps its own. */
  function free(player) {
    const sender = player.getPacketSender();
    return !sender.isBusyModal() && player.getInterfaceId?.() !== BANK_INTERFACE;
  }

  function setBusy(scene, on) {
    if (scene.busy === on) return;
    const sender = scene.player.getPacketSender();
    if (scene.writes !== sender.getBusyWrites() || !free(scene.player) || (on && sender.getVarbit(BUSY_VARBIT))) return;
    scene.busy = on;
    sender.sendVarbit(BUSY_VARBIT, on ? 1 : 0);
    scene.writes = sender.getBusyWrites();
  }

  function release(scene) {
    const queue = scene.player.getMovementQueue();
    if (queue.getBlockMovementGeneration() === scene.generation && queue.isMovementBlocked()) {
      queue.setBlockMovement(false);
      scene.generation = queue.getBlockMovementGeneration();
    }
    setBusy(scene, false);
  }

  /** Whoever leaves the world on a way they have set out on is saved at its end, unless something else has them. */
  function arrive(scene) {
    const { player, destination } = scene;
    if (!destination || taken(player) || player.getForceMovement() || player.getTeleportSerial() !== scene.serial
      || player.getTeleportStarts() !== scene.starts || player.getMovementQueue().getBlockMovementGeneration() !== scene.generation) return;
    place(scene, destination);
  }

  function arriveAll() {
    for (const scene of scenes.values()) arrive(scene);
  }

  /** Lets the player go with nothing of the scene left up. */
  function end(scene) {
    if (!current(scene)) return;
    const { player } = scene;
    if (player.isLeavingWorld?.() || Server.isShuttingDown()) arrive(scene);
    scenes.delete(player);
    TaskManager.cancelTasks(scene);
    scene.onEnd?.();
    if (scene.move && player.getForceMovement() === scene.move) player.setForceMovement(null);
    if (player.isRegistered() === false) return;
    release(scene);
    if (scene.camera && scene.cameraCurrent()) player.getPacketSender().sendCameraReset();
    if (scene.spinning) stopMachine(player, scene.spinning);
    closeFade(player, scene.mount);
  }

  function fade(scene, out) {
    // Over whatever was there before the scene, as on main: `holds` ends a scene whose layer was replaced since.
    scene.layer = scene.mount = scene.player.getPacketSender().mountSubInterface(OVERLAY_ATMOSPHERE_UID, FADE, 1, {
      postScripts: [{ scriptId: FADE_SCRIPT, args: out ? [0, 255, 0, 0, 50] : [0, 0, 0, 255, 50] }],
    });
  }

  function closeFade(player, mount) {
    if (mount) player.getPacketSender().closeSubInterfaceMount(mount);
  }

  /** The scene is over while its fade in still runs: the overlay goes once that has. */
  function endFadingIn(scene) {
    const { player, mount } = scene;
    scene.mount = null;
    end(scene);
    TaskManager.submit(new CountdownTask({}, FADED_IN, () => player.isRegistered() !== false && closeFade(player, mount)));
  }

  function camera(scene, { move, look }) {
    scene.camera = true;
    scene.player.getPacketSender().sendCameraMoveTo(...move, CAMERA_CUT).sendCameraLookAt(...look, CAMERA_CUT);
    scene.cameraCurrent = scene.player.getPacketSender().watchCamera();
  }

  function resetCamera(scene) {
    scene.camera = false;
    scene.player.getPacketSender().sendCameraReset();
    scene.cameraCurrent = scene.player.getPacketSender().watchCamera();
  }

  /** Moves the player as part of the scene. */
  function place(scene, tile) {
    scene.destination = null;
    scene.player.moveTo(tile.clone());
    scene.serial = scene.player.getTeleportSerial();
  }

  /** A forced step by `dx`, `dy`, on client cycles `from` to `to`, facing `direction` (a ForceMovement's). */
  function glide(scene, dx, dy, from, to, direction, animation) {
    const { player } = scene;
    const move = new ForceMovement(player.getLocation().clone(), new Location(dx, dy), from, to, direction, animation);
    const task = new ForceMovementTask(player, 1, move);
    scene.move = move;
    scene.forced = player.getForceMovementGeneration();
    const land = task.execute.bind(task);
    task.execute = () => {
      if (!current(scene) || !holds(scene)) return task.stop();
      land();
      scene.landed = api.core.World.getProcessCycle();
      scene.move = null;
      scene.serial = player.getTeleportSerial();
    };
    TaskManager.submit(task);
  }

  /** The way a ForceMovement faces. */
  const facing = (dx, dy) => (dy > 0 ? 0 : dx > 0 ? 1 : dy < 0 ? 2 : 3);

  /**
   * Up the bookcase's ladder at `tile` and back down. `find()` is asked as the player comes down whether they get the book;
   * `read()` opens its box two ticks later, unless something else has come up meanwhile.
   */
  function climbForBook(player, tile, { find, read }) {
    if (interrupted(player)) return false;
    const at = player.getLocation();
    const dx = Math.sign(tile.getX() - at.getX()), dy = Math.sign(tile.getY() - at.getY());
    if (Math.abs(dx) + Math.abs(dy) !== 1) {
      if (find()) read();
      return true;
    }
    const scene = begin(player);
    if (!scene) return false;
    setBusy(scene, true);
    const way = facing(dx, dy);
    glide(scene, dx, dy, 30, 70, way, SEQ.WALK);
    const before = player.getAnimationGeneration();
    let climbGeneration;
    later(scene, CLIMB.REACH, () => {
      if (player.getAnimationGeneration() !== before) return;
      player.performAnimation(new Animation(SEQ.CLIMB_BOOKCASE));
      const generation = player.getAnimationGeneration();
      if (generation !== before) climbGeneration = generation;
    });
    later(scene, CLIMB.DOWN, () => {
      glide(scene, -dx, -dy, 0, 40, way, SEQ.WALK_BACK);
      scene.found = find();
    });
    later(scene, CLIMB.BOX, () => {
      if (player.getAnimationGeneration() === climbGeneration) player.performAnimation(new Animation(-1));
      const { found } = scene;
      end(scene);
      if (found) read();
    });
    return true;
  }

  /** The fuel goes into the machine: `filled` runs as it has. */
  function fillMachine(player, filled) {
    const scene = begin(player);
    if (!scene) return false;
    setBusy(scene, true);
    player.performAnimation(new Animation(SEQ.FILL_MACHINE, 30));
    player.getPacketSender().sendSound(SOUND.FILL_MACHINE, 1, 0);
    later(scene, FILLED, () => {
      end(scene);
      filled();
    });
    return true;
  }

  /** Live sends the machine again to stop it. */
  function stopMachine(player, machine) {
    player.getPacketSender().sendObjectRemoval(machine).sendObject(machine);
  }

  /** The camera on the machine while it spins; `done` runs as it stops. `machine`: the loc. */
  function spin(player, machine, done) {
    const scene = begin(player);
    if (!scene) return false;
    later(scene, SPIN.START, () => {
      setBusy(scene, true);
      camera(scene, SPIN_CAMERA);
      const sender = player.getPacketSender();
      sender.sendSound(SOUND.MACHINE_SPINS, 1, 0);
      if (machine) {
        scene.spinning = machine;
        sender.sendObjectAnimation(machine, new Animation(SEQ.MACHINE_SPINS));
      }
    });
    later(scene, SPIN.DONE, () => {
      end(scene);
      done();
    });
    return true;
  }

  /** The player waits, busy, while someone looks at what they were handed. */
  function pause(player, ticks, done) {
    const scene = begin(player);
    if (!scene) return false;
    setBusy(scene, true);
    later(scene, ticks, () => {
      end(scene);
      done();
    });
    return true;
  }

  /** Thurgo works on the axe with the screen dark: `repaired` runs as it comes back. */
  function repair(player, repaired) {
    const scene = begin(player);
    if (!scene) return false;
    fade(scene, true);
    later(scene, 1, () => setBusy(scene, true));
    later(scene, REPAIRED, () => {
      fade(scene, false);
      endFadingIn(scene);
      repaired();
    });
    return true;
  }

  function ride(player, tile, message) {
    const scene = begin(player);
    if (!scene) return;
    fade(scene, true);
    later(scene, BOAT.BUSY, () => setBusy(scene, true));
    later(scene, BOAT.MOVE, () => {
      player.sendMessage(message);
      place(scene, tile);
    });
    later(scene, BOAT.FADE_IN, () => fade(scene, false));
    later(scene, BOAT.CLOSE, () => end(scene));
  }

  function lighting(player, onEnd) {
    const scene = begin(player);
    if (!scene) return null;
    scene.onEnd = onEnd;
    later(scene, 1, () => setBusy(scene, true));
    return { finish: () => end(scene), later: (ticks, action) => later(scene, ticks, action) };
  }

  function returnTo(player, tile) {
    const scene = begin(player);
    if (!scene) return false;
    fade(scene, true);
    later(scene, 1, () => setBusy(scene, true));
    scene.destination = tile;
    later(scene, RETURN.MOVE, () => place(scene, tile));
    later(scene, RETURN.FADE_IN, () => fade(scene, false));
    later(scene, RETURN.RELEASE, () => release(scene));
    later(scene, RETURN.CLOSE, () => end(scene));
    return true;
  }

  function showStatue(player) {
    const scene = begin(player);
    if (!scene) return false;
    fade(scene, true);
    later(scene, 1, () => setBusy(scene, true));
    later(scene, STATUE.SHOW, () => {
      camera(scene, STATUE_CAMERA);
      fade(scene, false);
    });
    later(scene, STATUE.FADE_OUT, () => fade(scene, true));
    later(scene, STATUE.BACK, () => {
      resetCamera(scene);
      fade(scene, false);
    });
    later(scene, STATUE.RELEASE, () => end(scene));
    return true;
  }

  /** `back` runs as the screen comes back, `over` as the meeting is done with. */
  function skipMeeting(player, { back, over }) {
    const scene = begin(player);
    if (!scene) return false;
    fade(scene, true);
    later(scene, 1, () => setBusy(scene, true));
    later(scene, MEETING.BACK, () => {
      fade(scene, false);
      back(player);
    });
    later(scene, MEETING.OVER, () => {
      endFadingIn(scene);
      over(player);
    });
    return true;
  }

  function cancel(player) {
    if (inScene(player)) end(scenes.get(player));
  }

  function logout({ player }) {
    cancel(player);
  }

  /** The level-up box would end the scene, so it waits for that. */
  function holdLevelUp(request) {
    if (request.player && inScene(request.player)) request.hold = true;
  }

  function register() {
    holdSceneClicks(api, inScene, cancel);
    api.onCustomEvent("skill-level-up:hold", holdLevelUp);
    api.onPlayerLogout(logout);
    api.onServerShutdown(arriveAll);
  }

  return { lighting, ride, interrupted, inScene, climbForBook, fillMachine, spin, pause, repair, returnTo, showStatue, skipMeeting, register };
};
