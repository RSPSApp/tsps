/**
 * Tai Bwo Wannai village: the tribal statue Tinsay repairs and the brothers' bamboo hut doors.
 *
 * Doors (loc 779 at 2782,3057 Tiadeche, 2792,3054 Tinsay and 2802,3058 Tamayu; each a wall on the east edge
 * of its tile, so the hut is west of it): the Wiki's "You do not have permission to enter here" (no full stop,
 * rsprox 930028 tick 510, before the quest) until the quest is complete. Once it is (varp 320 at 6; no capture
 * has a door used at 1-5), Open walks the player through, as 231/03030 (regular world) and 227/75, 559, 1779
 * (Leagues worlds) show it, in or out:
 * - Synth sound 40 plays and the player steps across the doorway, on to the door's tile when coming in and out
 *   to the tile east of it when leaving. The door loc is never changed for good.
 * - Where the capture shows the doorway (03030, regular world), it holds an inviswall on the door's tile and
 *   the open leaf (tbwt_bamboo_door_inactive, loc 780, rotation 3) stands on the outside tile; both go again
 *   two ticks later. The Leagues captures send no loc change at all.
 * - Coming in is one tick after the player reaches the door (03030 ticks 1225-1227, 559 ticks 14504-14505).
 *   Going out from a tile inside is two ticks after the player reaches the door's tile: the sound plays on
 *   arrival, busy (varbit 12393) is on for a tick and the step follows (75 ticks 5112-5115, 559 ticks
 *   17172-17175, 03030 ticks 1419-1423); from the door's tile itself it is all one tick (03030 tick 1453).
 *
 * Statue, as 03030 tick 2110-2115 shows after the quest: the player kneels (human_pray), the line is a
 * filterable one ("You recharge your Prayer points."; "Points" since revision 240) and sound 2674 plays. It then follows the prayer altars
 * (Altars.plugin.js): at full Prayer it only says so, the Prayer drain is reset and the altar events go out.
 * The refusal before is 930036 tick 5805. Ours: that the statue needs Tinsay's repair to be done (the captures'
 * players had finished the quest or had not met the brothers).
 */
const { died } = require("../../world/Landing");

module.exports = function attachVillage(api, t) {
  const { STAGE, LOC, KEY, TINSAY } = t;
  const { Skill } = api.core;

  const DOOR_SOUND = 40;
  const STATUE_SOUND = 2674;
  const BUSY_VARBIT = 12393;
  const STEP_SPEED = 30;
  const FALLBACK_WALK = 819; // human_walk_f
  const FALLBACK_PRAY = 645; // human_pray
  /** Which way a wall's face looks (0 west, 1 north, 2 east, 3 south), the side the hut is not on. */
  const OUTSIDE = [[-1, 0], [0, 1], [1, 0], [0, -1]];

  /** The doorway as it stands open for this player; returns what puts the door back. */
  function openDoorway(player, door, outside) {
    const { GameObject, CacheDefinitions } = api.core;
    const sender = player.getPacketSender();
    const wall = new GameObject(CacheDefinitions.getLocId("inviswall"), door.getLocation().clone(), door.getType(), door.getFace(), null);
    const leaf = new GameObject(CacheDefinitions.getLocId("tbwt_bamboo_door_inactive"), outside.clone(), door.getType(), (door.getFace() + 1) & 3, null);
    sender.sendObject(wall);
    sender.sendObject(leaf);
    return () => {
      sender.sendObjectRemoval(leaf);
      sender.sendObject(door);
    };
  }

  /** Players between a door's first step and its closing: a second click does nothing. */
  const passing = new WeakSet();
  /** Whether a door's last click was made from its own tile ("standing") or from elsewhere. */
  const clickedFrom = new WeakMap();
  const seq = (name, fallback) => api.core.CacheDefinitions.getSeqId?.(name) ?? fallback;

  /** Which side of `door` the player stands on: "outside" (the open side), "door" (its own tile) or null. */
  function sideOf(player, door) {
    const at = player.getLocation();
    const doorAt = door.getLocation();
    if (at.getZ() !== doorAt.getZ()) return null;
    const [dx, dy] = OUTSIDE[door.getFace() & 3];
    if (at.getX() === doorAt.getX() && at.getY() === doorAt.getY()) return "door";
    if (at.getX() === doorAt.getX() + dx && at.getY() === doorAt.getY() + dy) return "outside";
    return null;
  }

  /**
   * One crossing, from the sound to the doorway shutting. Its task is keyed to a token of its own, so a
   * `cancelTasks(player)` from elsewhere (a movement reset, a quest's cleanup) cannot strand the hold, the
   * flag or the open doorway; `finish` gives all three back once, however the crossing ends (also if the player
   * is gone or the task is stopped). `at` maps a tick after the sound to what happens on it.
   */
  function runCrossing(player, door, at) {
    const { Task, TaskManager, ForceMovement, Location } = api.core;
    const movement = player.getMovementQueue();
    const sender = player.getPacketSender();
    const teleports = player.getTeleportSerial();
    const crossing = { fm: null, shut: null, busy: false, over: false, from: null, to: null };
    passing.add(player);
    movement.setBlockMovement(true).reset();
    const hold = movement.getBlockMovementGeneration();
    /** The player still where the crossing left them: not moved or teleported away since. */
    const stays = (tile) => player.isRegistered() && !died(player) && player.getTeleportSerial() === teleports && player.getLocation().equals(tile);
    const finish = () => {
      if (crossing.over) return;
      crossing.over = true;
      if (crossing.fm && player.getForceMovement() === crossing.fm) player.setForceMovement(null);
      if (crossing.busy) sender.sendVarbit(BUSY_VARBIT, 0);
      crossing.shut?.();
      // Only the hold taken here is given back, never one something else took since.
      if (movement.getBlockMovementGeneration() === hold) movement.setBlockMovement(false);
      passing.delete(player);
    };
    const context = {
      stays,
      busy(on) { crossing.busy = on; sender.sendVarbit(BUSY_VARBIT, on ? 1 : 0); },
      /** One tile across the doorway, `from` to `to`, with the doorway open until the crossing ends. */
      step(from, to) {
        crossing.shut = openDoorway(player, door, door.getLocation().equals(from) ? to : from);
        if (!player.getLocation().equals(from)) player.moveTo(from.clone());
        const dx = to.getX() - from.getX();
        const dy = to.getY() - from.getY();
        const direction = dy > 0 ? 0 : dx > 0 ? 1 : dy < 0 ? 2 : 3;
        player.getCombat().reset();
        movement.reset();
        crossing.fm = new ForceMovement(from.clone(), new Location(dx, dy, 0), 0, STEP_SPEED, direction, seq("human_walk_f", FALLBACK_WALK));
        player.setForceMovement(crossing.fm);
        crossing.from = from;
        crossing.to = to;
      },
      /** The step lands, unless something moved the player (a teleport) since it began: that wins. */
      land() {
        if (!crossing.fm) return;
        if (stays(crossing.from)) player.moveTo(crossing.to.clone());
        if (player.getForceMovement() === crossing.fm) player.setForceMovement(null);
      },
      finish,
    };
    const last = Math.max(...Object.keys(at).map(Number));
    at[0]?.(context);
    if (last === 0 || crossing.over) return finish();
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, crossing, false); this.age = 0; }
      execute() {
        this.age++;
        if (!player.isRegistered()) return this.stop();
        at[this.age]?.(context);
        if (this.age >= last || crossing.over) this.stop();
      }
      stop() { finish(); super.stop(); }
    })());
  }

  function walkThrough(player, door, side) {
    const { Location } = api.core;
    const doorAt = door.getLocation();
    const [dx, dy] = OUTSIDE[door.getFace() & 3];
    const outsideAt = new Location(doorAt.getX() + dx, doorAt.getY() + dy, doorAt.getZ());
    const doorTile = () => doorAt.clone();
    player.getPacketSender().sendSound(DOOR_SOUND, 1, 0);
    // The step lands a tick after it begins, and the doorway shuts two ticks after it began.
    if (side === "outside") {
      return runCrossing(player, door, { 0: (c) => c.step(outsideAt, doorTile()), 1: (c) => c.land(), 2: (c) => c.finish() });
    }
    if (clickedFrom.get(player) === "standing") {
      return runCrossing(player, door, { 0: (c) => c.step(doorTile(), outsideAt), 1: (c) => c.land(), 2: (c) => c.finish() });
    }
    // From a tile inside: busy a tick after the sound, off as the step begins (75 t5113-5115).
    runCrossing(player, door, {
      1: (c) => c.busy(true),
      2: (c) => {
        c.busy(false);
        // Teleported or moved away since the sound: nothing to cross.
        if (!c.stays(doorAt)) return c.finish();
        c.step(doorTile(), outsideAt);
      },
      3: (c) => c.land(),
      4: (c) => c.finish(),
    });
  }

  /** A click from a tile inside runs on the tick the walk ends; from the door's own tile at the click. */
  function routeDoor(event) {
    if (event.objectId !== LOC.BAMBOO_DOOR) return;
    const door = event.object;
    const from = event.sourceLocation;
    const doorAt = door.getLocation();
    const [dx, dy] = OUTSIDE[door.getFace() & 3];
    const outsideSide = from.x * dx + from.y * dy > doorAt.getX() * dx + doorAt.getY() * dy;
    if (!outsideSide) event.operateOnArrival = true;
    clickedFrom.set(event.player, from.x === doorAt.getX() && from.y === doorAt.getY() ? "standing" : "walking");
  }

  /**
   * The statue answers as the prayer altars do (Altars.plugin.js): a dying player gets nothing, full Prayer only
   * says so ("You already have full Prayer points.", 230/02850; "Points" since revision 240), otherwise the kneel, sound 2674 and the filterable
   * line (03030 t2110-2115), Prayer to full, the drain counter reset (Wiki: Prayer) and the altar events.
   */
  function prayAtStatue(player, event) {
    if (player.getHitpoints() <= 0 || player.isDyingReturn?.() === true) return;
    const skills = player.getSkillManager();
    const before = skills.getCurrentLevel(Skill.PRAYER);
    const max = skills.getMaxLevel(Skill.PRAYER);
    if (before >= max) {
      player.sendMessage("You already have full Prayer Points.");
      return;
    }
    player.performAnimation(new api.core.Animation(seq("human_pray", FALLBACK_PRAY)));
    player.getPacketSender().sendSound(STATUE_SOUND, 1, 0);
    skills.setCurrentLevels(Skill.PRAYER, max);
    skills.updateSkill(Skill.PRAYER);
    player.setPrayerPointDrain(0);
    player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, "You recharge your Prayer Points.");
    const at = event.object.getLocation();
    api.emitCustomEvent("altar:prayed", { player, objectId: event.objectId, location: at });
    api.emitCustomEvent("altars:prayed", { player, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, restored: max - before });
    api.emitCustomEvent("prayer:restored-at-altar", { player, objectId: event.objectId, location: at, prayerBefore: before, prayerAfter: max });
  }

  function objectInteraction(event) {
    const { player } = event;
    if (LOC.STATUES.has(event.objectId)) {
      event.handled = true;
      if (t.state(player, KEY.TINSAY) < TINSAY.DONE) {
        player.sendMessage("You do not have permission to pray here.");
        return;
      }
      prayAtStatue(player, event);
      return;
    }
    if (event.objectId !== LOC.BAMBOO_DOOR) return;
    event.handled = true;
    if (t.stage(player) < STAGE.COMPLETE) {
      player.sendMessage("You do not have permission to enter here");
      return;
    }
    if (passing.has(player)) return;
    const side = sideOf(player, event.object);
    if (side) walkThrough(player, event.object, side);
  }

  api.onObjectRoute(routeDoor);
  api.onObjectInteraction(objectInteraction);
};
