/**
 * What Monkey Madness I's units share: the locked steps through its doors, the NPCs of the spawn
 * table that follow a recorded path, and who the natives of Ape Atoll treat as a human.
 */
/** MovementQueue.IGNORE_CLIPPING_FLAG: a step through a door leaf that is still on the map. */
const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping";
/** Marim and the valley below its gate. */
const MARIM = Object.freeze({ minX: 2688, maxX: 2815, minY: 2732, maxY: 2815 });
/** A patrol put off its path by more than this is placed back on it. */
const LOST_DISTANCE = 2;

module.exports = function createCommon(api, { stageOf, atollStage, questComplete }) {
  const { CountdownTask, GameObject, Location, ObjectManager, TaskManager, World } = api.core;
  const openDoors = new Set();
  /** Players in Marim: the patrols only run while somebody is there. */
  const visitors = new Set();

  /** Runs `step` every tick while it returns true. */
  function everyTick(step) {
    const task = new api.core.Task(1, false);
    task.execute = () => { if (step() !== true) task.stop(); };
    TaskManager.submit(task);
  }

  function sound(player, id, delay = 0, loops = 1) {
    player.getPacketSender().sendSoundEffect(id, loops, delay, 255);
  }

  /** The player's greegree form, whichever monkey it is ("karamjan-monkey", ...), or null. */
  function form(player) {
    const request = { player, form: null };
    api.emitCustomEvent("greegree:form", request);
    return request.form;
  }

  /**
   * A human the monkeys hunt: from the first landing until Monkey Madness II makes them tolerant
   * (Wiki, Ape Atoll), in no greegree form.
   */
  function hunted(player) {
    return stageOf(player) >= atollStage && !form(player) && !questComplete(player, "monkey_madness_ii")
      && player.isRegistered?.() !== false && player.getHitpoints() > 0;
  }

  /**
   * Walks a held player over `tiles` one tick at a time, through the leaf in the way, then `done`.
   * Each tile waits for the step to be taken: a click is handled after the tick's movement, so its
   * first step is only taken on the next tick, and the leaf must stay passable until then.
   */
  function walkHeld(player, tiles, done) {
    const queue = player.getMovementQueue();
    queue.reset().setBlockMovement(true);
    const clipping = player.hasFlag?.(IGNORE_CLIPPING_FLAG) === true;
    player.setFlag(IGNORE_CLIPPING_FLAG, true);
    let index = 0;
    let waited = 0;
    const on = (tile) => tile && player.getLocation().getX() === tile[0] && player.getLocation().getY() === tile[1];
    const step = () => {
      if (index > 0 && !on(tiles[index - 1]) && waited++ < 2 && player.isRegistered?.() !== false) {
        TaskManager.submit(new CountdownTask(player, 1, step));
        return;
      }
      waited = 0;
      const tile = tiles[index++];
      const at = player.getLocation();
      if (tile && player.isRegistered?.() !== false) {
        if (!on(tile)) queue.stepWhileHeld(Math.sign(tile[0] - at.getX()), Math.sign(tile[1] - at.getY()));
        TaskManager.submit(new CountdownTask(player, 1, step));
        return;
      }
      if (!clipping) player.removeFlag(IGNORE_CLIPPING_FLAG);
      queue.setBlockMovement(false);
      done?.();
    };
    step();
  }

  const asObject = ([id, x, y, type, face, z = 0]) => new GameObject(id, new Location(x, y, z), type, face, null);

  /** Swaps a door's closed leaves for its open ones for `ticks`; opening it again meanwhile changes nothing. */
  function openDoor(key, closed, open, ticks) {
    if (openDoors.has(key)) return;
    openDoors.add(key);
    const swap = (remove, add) => {
      for (const leaf of remove) ObjectManager.deregister(asObject(leaf), true);
      for (const leaf of add) ObjectManager.register(asObject(leaf), true);
    };
    swap(closed, open);
    TaskManager.submit(new CountdownTask({ door: key }, ticks, () => {
      swap(open, closed);
      openDoors.delete(key);
    }));
  }

  // ==========================================================================
  // Patrols
  // ==========================================================================

  const found = new Map();

  /** The spawn table's NPC of this id: the quest's patrols have one each. */
  function resident(id) {
    const known = found.get(id);
    if (known?.isRegistered?.()) return known;
    for (const npc of World.getNpcs()) {
      if (npc?.getId?.() !== id || npc.getOwner?.()) continue;
      npc.setScriptedMovement(true);
      npc.getMovementCoordinator?.().setRadius(0);
      found.set(id, npc);
      return npc;
    }
    found.delete(id);
    return null;
  }

  /** Moves a patrolling NPC to the tile its path has it on this tick. */
  function follow(npc, [x, y], { place = false } = {}) {
    const at = npc.getLocation();
    const dx = x - at.getX(), dy = y - at.getY();
    if (dx === 0 && dy === 0) return;
    const queue = npc.getMovementQueue();
    queue.reset();
    if (place || Math.max(Math.abs(dx), Math.abs(dy)) > LOST_DISTANCE) {
      npc.moveTo(new Location(x, y, 0));
      return;
    }
    npc.setFlag(IGNORE_CLIPPING_FLAG, true);
    queue.walkStep(Math.sign(dx), Math.sign(dy));
  }

  function distance(a, b) {
    const from = a.getLocation(), to = b.getLocation();
    if (from.getZ() !== to.getZ()) return Infinity;
    return Math.max(Math.abs(from.getX() - to.getX()), Math.abs(from.getY() - to.getY()));
  }

  api.onZoneEnter(MARIM, ({ player }) => visitors.add(player));
  api.onZoneExit(MARIM, ({ player }) => visitors.delete(player));
  api.onPlayerLogout(({ player }) => visitors.delete(player));

  return { everyTick, sound, form, hunted, walkHeld, openDoor, resident, follow, distance, visitors, IGNORE_CLIPPING_FLAG };
};
