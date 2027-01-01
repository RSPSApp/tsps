
/**
 * Plays an agility obstacle as a list of steps, one game tick at a time.
 *
 * Obstacles are data: an array of plain step objects (see `applyStep`). The runner
 * owns the player for the duration - movement is blocked, render animations are
 * swapped in and restored, and every tile change bypasses collision the way an
 * obstacle does in game (a log or tightrope is not walkable ground).
 *
 * Steps:
 *   { anim: id, delay? }              play an animation (delay in client cycles)
 *   { render: id | null }             walk/stand animation override, null restores it
 *   { walk: [[x, y], ...] }           forced walk, one tile per tick, ignoring clipping
 *   { walk: [[x, y], ...], arrive: true }
 *                                     the steps after it run on the tick the last tile is
 *                                     reached (a tightrope's XP), not the tick after
 *   { walk: [[x, y], ...], tilesPerTick: 2 }
 *                                     two tiles a tick, sent as a run step (Seers' tightrope)
 *   { walk: [[x, y], ...], traversalType: 1 | 2 }
 *                                     this movement's traversal, independent of tile count
 *   { move: [x, y, z?], from?, anim?, speed?, dir?, ticks? }
 *                                     exact-move to a tile, landing after `ticks` ticks;
 *                                     `ticks: 0` starts the move and leaves landing to a `tele`;
 *                                     `from` starts it on another tile than the player's
 *                                     (the Varrock broken fence's move starts on the fence line)
 *   { tele: [x, y, z?], preserveForceMovement?: true }
 *                                     place the player on a tile (plane changes); retain an exact
 *                                     move that started on this tick when the capture teleports on landing
 *   { wait: ticks }                   continue after this many ticks
 *   { face: [x, y] } | { faceDir: "north" | ... }
 *   { hit: n | [min, max] | { percent, plus, max? } }
 *                                     damage the player (the last: floor(HP * percent / 100) + plus,
 *                                     no more than `max`)
 *   { hit, immuneAt: n }              no damage at `n` hitpoints or fewer
 *   { hit, settle: true }             an early finish (`completeNow`) deals it too; it skips every other hit
 *   { msg: message } | { say: text }  chat message (see `sendMessage`) / overhead text
 *   { varbit: [id, value] }           set a player varbit (a multiloc's side, say)
 *   { sound: id, loops?, delay? }     sound effect (delay in client cycles)
 *   { areaSound: id, at: [x, y, z], radius? }
 *                                     a sound at a tile, for every player near it
 *   { gfx: id, delay?, height? }      play a graphic on the player (delay in client cycles)
 *   { objAnim: id }                   animate the obstacle object
 *   { fade: "out" | "in" }            fade the screen to black or back (`sendFade`); the overlay
 *                                     stays open until the run ends, which closes it
 *   { busy: true }                    the client's BUSY varbit from here until the run ends (an entry's `busy`
 *                                     sets it from the start)
 *   { letGo: true }                   the player may act again from here: BUSY and the full stall end, so a
 *                                     click made while the last move is being sent counts. Only their feet
 *                                     are held until the run ends
 *   { merge: { start, end, minX, minZ, maxX, maxZ } }
 *                                     send the legacy merge contract in client cycles
 *   { xp: n }                         Agility XP part-way through, on top of the obstacle's own at the
 *                                     end (the Champions' Guild south stones pay on a stone and the shore);
 *                                     shortcuts only: it skips a course helper's XP drop
 *   { complete: true }                the obstacle counts as done here (XP, messages, the lap);
 *                                     the steps after it still play (a step off the landing)
 *   { run: (ctx) => void }            escape hatch for one-off behaviour
 *
 * Coordinates are absolute tiles; an omitted plane means the player's current plane.
 */

const { gone } = require("../../world/ScopedTalks");
const { taken } = require("../../world/Landing");

/** ForceMovement direction indices, as PlayerSession maps them onto client angles. */
const FORCE_DIRECTION = Object.freeze({ north: 0, east: 1, south: 2, west: 3 });

const DIRECTION_VECTORS = Object.freeze({
  north: [0, 1],
  east: [1, 0],
  south: [0, -1],
  west: [-1, 0],
});

const RESET_ANIMATION = -1;
/** Exact-move defaults: arrive 1 tick (30 client cycles) after the step starts. */
const DEFAULT_MOVE_CYCLES = 30;
const DEFAULT_MOVE_TICKS = 1;
/** A forced walk that has not arrived after this many tiles is abandoned. */
const MAX_WALK_TILES = 64;

const BUSY_ATTRIBUTE = "agility.obstacle";
/** The game cycle an Agility crossing played without this runner ends on (see `holdAgilityCrossing`). */
const CROSSING_UNTIL_ATTRIBUTE = "agility:crossing-until";
/** The client's BUSY varbit: 1 while a course obstacle plays, 0 as it ends (rsprox 1788, 1885). */
const BUSY_VARBIT = 12393;
/** The screen fade: overlay 174 (`fade_overlay`) in the atmosphere slot, driven by script 948. */
const OVERLAY_ATMOSPHERE_UID = (161 << 16) | 1;
const FADE_OVERLAY = 174;
const FADE_SCRIPT = 948;
const FADE_CYCLES = 50;

let TaskManager;
let World;
let ChatType;
let Sounds;
let StatementDialogue;
let ItemStatementDialogue;
let NpcDialogue;
let ActionDialogue;
let DialogueChainBuilder;
let Location;
let PrivateArea;
let Animation;
let Graphic;
let Direction;
let Flag;
let ForceMovement;
let HitDamage;
let HitMask;
let Skill;
/** The obstacle task class, made in `init` once `api.core` gives it `Task` to extend. */
let ObstacleTask = null;

function init(api) {
  TaskManager = api.getTaskManager();
  ({ Location, PrivateArea, Animation, Graphic, Direction, Flag, ForceMovement, HitDamage, HitMask, Skill } = api.core);
  ({ World, ChatType, Sounds, StatementDialogue, ItemStatementDialogue, NpcDialogue, ActionDialogue, DialogueChainBuilder } = api.core);
  ObstacleTask = createObstacleTask(api.core.Task);
}

const departingCrossings = new WeakMap();

function privateArea(player) {
  const area = player.getArea?.();
  return area instanceof PrivateArea ? area : null;
}

function absent(player) {
  return !player.isRegistered() || player.isLeavingWorld?.() || player.isLoggingOut?.() || player.isRemovingNow?.();
}

// A logout sweep may already have released the task. Only correct the copy being saved.
function snapshotCrossing({ player, save }) {
  const task = player.getAttribute(BUSY_ATTRIBUTE) ?? departingCrossings.get(player);
  if (!task?.safeStart || !task.ownsPosition() || !task.position.equals(save.getPosition())) return;
  if (task.finished ? !absent(player) || player.getForceMovement() : !task.ownsForce()) return;
  save.setPosition(toLocation(player, task.safeStart));
}

function isBusy(player) {
  return player.getAttribute(BUSY_ATTRIBUTE) != null;
}

function directionBetween(fromX, fromY, toX, toY) {
  const dx = toX - fromX;
  const dy = toY - fromY;
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? "east" : "west";
  }
  return dy >= 0 ? "north" : "south";
}

function toLocation(player, tile) {
  const z = tile.length > 2 ? tile[2] : player.getLocation().getZ();
  return new Location(tile[0], tile[1], z);
}

function setRender(player, animationId) {
  const next = animationId ?? RESET_ANIMATION;
  if (player.getSkillAnimation() === next) return;
  player.setSkillAnimation(next);
  player.getUpdateFlag().flag(Flag.APPEARANCE);
}

function animate(player, id, delay = 0) {
  player.performAnimation(new Animation(id < 0 ? Animation.DEFAULT_RESET_ANIMATION.getId() : id, delay));
}

/**
 * An obstacle's message: a string is a game message, `{ spam: text }` goes to the filterable spam
 * channel, `{ mesbox: text }` is a message box (live sends most obstacle lines as spam), and
 * `{ itembox: { item, text } }` is a message box showing an item, its text logged as live does, and
 * `{ npc: { id, name?, text, expression?, then? } }` is a line said by that NPC's chathead, with `then`
 * (any of these) sent once the player continues it. A list sends each in turn (a spam line, then a
 * game message).
 */
function sendMessage(player, message) {
  if (Array.isArray(message)) {
    for (const line of message) sendMessage(player, line);
  } else if (typeof message === "string") {
    player.sendMessage(message);
  } else if (message?.spam) {
    player.getPacketSender().sendTypedMessage(ChatType.SPAM, message.spam);
  } else if (message?.mesbox) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, message.mesbox)));
  } else if (message?.itembox) {
    const { item, text } = message.itembox;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, item, text)));
  } else if (message?.npc) {
    const { id, name, text, expression, then } = message.npc;
    const chain = new DialogueChainBuilder().add(new NpcDialogue(0, id, text, name, expression));
    // On the continue the line closes and `then` follows on the same tick (Gu'Tanoth's guards, Watchtower capture t2718).
    if (then != null) chain.add(new ActionDialogue(1, { execute: () => {
      player.getPacketSender().sendInterfaceRemoval();
      sendMessage(player, then);
    } }));
    player.getDialogueManager().startDialogues(chain);
  }
}

function hit(player, amount) {
  const damage = Array.isArray(amount)
    ? amount[0] + Math.floor(Math.random() * (amount[1] - amount[0] + 1))
    : typeof amount === "object"
      ? Math.min(amount.max ?? Infinity, Math.floor((player.getHitpoints() * amount.percent) / 100) + (amount.plus ?? 0))
      : amount;
  if (damage > 0) {
    player.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, HitMask.RED)]);
  }
}

/**
 * One tile of a forced walk; bypasses the movement queue so clipping never stops it. A second
 * tile in the same tick is the run step (`running`), as the client draws a two-tile move.
 */
function stepTowards(player, target, running = false) {
  const location = player.getLocation();
  const dx = Math.sign(target[0] - location.getX());
  const dy = Math.sign(target[1] - location.getY());
  if (dx === 0 && dy === 0) {
    return false;
  }
  const next = new Location(location.getX() + dx, location.getY() + dy, location.getZ());
  player.setLocation(next);
  if (running) player.setRunningDirection(Direction.fromDeltas(dx, dy));
  else player.setWalkingDirection(Direction.fromDeltas(dx, dy));
  player.getMovementQueue().handleRegionChange();
  return true;
}

/**
 * Expands `move` into start/wait/land so landing is an ordinary step, and resolves
 * the obstacle's step list (arrays or a function of the context).
 */
function expandSteps(steps) {
  const expanded = [];
  for (const step of steps) {
    if (step == null) continue;
    if (step.move) {
      expanded.push({ moveStart: step });
      if (step.ticks !== 0) {
        expanded.push({ wait: step.ticks ?? DEFAULT_MOVE_TICKS });
        expanded.push({ land: step.move });
      }
    } else {
      expanded.push(step);
    }
  }
  return expanded;
}

function createObstacleTask(Task) {
  return class ObstacleTask extends Task {
    constructor(context, steps, onFinish) {
      super(1, context.player, true);
      this.context = context;
      this.player = context.player;
      // Only short crossings that place the actor inside clipped scenery opt in.
      // Their first step declares the walkable tile to recover on cancellation.
      this.safeStart = steps[0]?.safeStart;
      this.steps = expandSteps(this.safeStart ? steps.slice(1) : steps);
      this.onFinish = onFinish;
      this.index = 0;
      // Not `delay`: that is Task's own interval between executes.
      this.waitTicks = 0;
      this.walkPath = null;
      this.walkedTiles = 0;
      this.walkArrives = false;
      this.walkTilesPerTick = 1;
      this.walkTraversalType = undefined;
      this.finished = false;
      this.completed = false;
      // Ticks run, and the tick this obstacle last started an animation on.
      this.ticksRun = 0;
      this.animatedTick = -1;
      // The player's teleport serial after this run's own last tick; null until its first tick.
      this.teleportSerial = null;
    }

    execute() {
      if (this.finished) {
        this.stop();
        return;
      }
      this.ticksRun++;
      if (!this.player.isRegistered?.() || this.player.getHitpoints() <= 0) {
        this.finish(false);
        return;
      }
      // Something else moved the player since this run's last tick (an admin teleport, the end of a
      // Castle Wars match): the run ends where they are, without pulling them back (#7939).
      if (this.movedElsewhere() || this.interrupted()) {
        this.finish(false);
        return;
      }
      this.advance();
      // The run's own moves (`tele`, `land`, a `run` step's or a `complete` step's) are not an interruption.
      this.teleportSerial = this.player.getTeleportSerial?.();
      if (this.safeStart) this.position = this.player.getLocation().clone();
    }

    /** Whether the player's forced move is still the run's own. A logout hook may have cleared it from somebody leaving. */
    ownsForce() {
      const force = this.player.getForceMovement();
      return (force === this.force || (force == null && absent(this.player))) &&
        this.player.getForceMovementGeneration?.() === this.forceGeneration;
    }

    ownsBusy() {
      return this.player.getPacketSender().getBusyWrites?.() === this.busyWrites;
    }

    /** A non-null force is expected during these crossings. Even a replacement
     * that finished before this tick changes the player's force generation. A movement
     * hold is not asked about: an item that holds the player takes nobody away. Nor is a
     * player on the way out of the world: they cross, and a logout lands them (`fastForward`). */
    interrupted() {
      if (!this.safeStart) return false;
      const player = this.player;
      return player.getAttribute(BUSY_ATTRIBUTE) !== this ||
        !this.ownsForce() ||
        (!player.isRegistered() && !player.isLoggingOut?.()) || taken(player) || this.instance !== privateArea(player) ||
        (this.position && !this.position.equals(player.getLocation()));
    }

    /** Restore an interior tile only while it is still ours. A foreign move,
     * a death or a teleport owns its own landing. */
    ownsPosition() {
      const player = this.player;
      return this.position?.equals(player.getLocation()) && !this.movedElsewhere() &&
        this.instance === privateArea(player) && !taken(player);
    }

    recover() {
      const player = this.player;
      if (!this.ownsPosition() || !this.ownsForce() || this.atTile(this.safeStart)) return;
      if (absent(player)) {
        departingCrossings.set(player, this);
        return;
      }
      player.moveTo(toLocation(player, this.safeStart));
    }

    /** Whether the player was teleported since this run's last tick by anything but the run itself. */
    movedElsewhere() {
      return this.teleportSerial != null && this.player.getTeleportSerial?.() !== this.teleportSerial;
    }

    advance() {
      if (this.walkPath) {
        this.advanceWalk();
        if (this.walkPath) return;
      }
      if (this.waitTicks > 0 && --this.waitTicks > 0) {
        return;
      }
      while (this.index < this.steps.length) {
        this.applyStep(this.steps[this.index++]);
        if (this.walkPath || this.waitTicks > 0 || this.finished) return;
      }
      this.finish(true);
    }

    advanceWalk() {
      let stepped = 0;
      while (this.walkPath.length > 0) {
        if (this.walkedTiles < MAX_WALK_TILES && stepTowards(this.player, this.walkPath[0], stepped > 0)) {
          this.walkedTiles++;
          stepped++;
          if (this.walkArrives && this.walkPath.length === 1 && this.atTile(this.walkPath[0])) {
            this.walkPath = null;
            this.recordWalkTraversal(stepped);
            return;
          }
          if (stepped >= this.walkTilesPerTick) { this.recordWalkTraversal(stepped); return; }
          continue;
        }
        if (stepped > 0) { this.recordWalkTraversal(stepped); return; }
        this.walkPath.shift();
      }
      this.walkPath = null;
      this.recordWalkTraversal(stepped);
    }

    recordWalkTraversal(stepped) {
      if (stepped > 0 && this.walkTraversalType !== undefined)
        this.player.setTemporaryMovementType(this.walkTraversalType);
    }

    atTile(tile) {
      const location = this.player.getLocation();
      return location.getX() === tile[0] && location.getY() === tile[1];
    }

    animate(id, delay = 0) {
      animate(this.player, id, delay);
      if (id >= 0) this.animatedTick = this.ticksRun;
    }

    applyStep(step) {
      const player = this.player;
      if (step.wait != null) {
        this.waitTicks = step.wait;
      } else if (step.anim != null) {
        this.animate(step.anim, step.delay ?? 0);
      } else if ("render" in step) {
        setRender(player, step.render);
      } else if (step.walk) {
        this.walkPath = step.walk.map((tile) => [tile[0], tile[1]]);
        this.walkedTiles = 0;
        this.walkArrives = step.arrive === true;
        this.walkTilesPerTick = step.tilesPerTick ?? 1;
        this.walkTraversalType = step.traversalType;
        this.advanceWalk();
      } else if (step.moveStart) {
        this.startMove(step.moveStart);
      } else if (step.land) {
        player.setForceMovement(null);
        player.moveTo(toLocation(player, step.land));
      } else if (step.tele) {
        if (!step.preserveForceMovement) player.setForceMovement(null);
        player.moveTo(toLocation(player, step.tele));
      } else if (step.face) {
        player.setPositionToFace(toLocation(player, step.face));
      } else if (step.faceDir) {
        const [dx, dy] = DIRECTION_VECTORS[step.faceDir];
        const location = player.getLocation();
        player.setPositionToFace(new Location(location.getX() + dx, location.getY() + dy, location.getZ()));
      } else if (step.hit != null) {
        if (step.immuneAt == null || player.getHitpoints() > step.immuneAt) hit(player, step.hit);
      } else if (step.msg) {
        sendMessage(player, step.msg);
      } else if (step.say) {
        player.forceChat(step.say);
      } else if (step.varbit) {
        player.getPacketSender().sendVarbit(step.varbit[0], step.varbit[1]);
      } else if (step.sound != null) {
        player.getPacketSender().sendSoundEffect(step.sound, step.loops ?? 1, step.delay ?? 0);
      } else if (step.areaSound != null) {
        const [x, y, z] = step.at;
        Sounds.playAreaSound({ soundId: step.areaSound, x, y, level: z, radius: step.radius ?? 0 });
      } else if (step.xp != null) {
        player.getSkillManager().addExperiences(Skill.AGILITY, step.xp);
      } else if (step.complete) {
        this.complete();
      } else if (step.gfx != null) {
        player.performGraphic(Graphic.delayed(step.gfx, step.delay ?? 0, step.height ?? 0));
      } else if (step.merge) {
        if (this.context.object) {
          const { start, end, ...bounds } = step.merge;
          player.mergeObject(this.context.object, start, end, bounds);
        }
      } else if (step.objAnim != null) {
        if (this.context.object) {
          player.getPacketSender().sendObjectAnimation(this.context.object, new Animation(step.objAnim));
        }
      } else if (step.busy) {
        player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
        if (this.safeStart) this.busyWrites = player.getPacketSender().getBusyWrites?.();
        this.busyVarbit = true;
      } else if (step.letGo) {
        letGo(player, this);
      } else if (step.fade) {
        sendFade(player, step.fade === "out");
        this.fadeOverlay = true;
      } else if (step.run) {
        step.run(this.context);
      }
    }

    startMove(step) {
      const player = this.player;
      const current = step.from ? toLocation(player, step.from) : player.getLocation().clone();
      const target = toLocation(player, step.move);
      const [startCycle, endCycle] = step.speed ?? [0, DEFAULT_MOVE_CYCLES];
      const direction = step.dir
        ?? directionBetween(current.getX(), current.getY(), target.getX(), target.getY());
      // PlayerSession sends the start relative to the player's tile and the end as an
      // offset from the start, so both stay right whichever tile the move starts on.
      const forceMovement = new ForceMovement(
        current,
        new Location(target.getX() - current.getX(), target.getY() - current.getY()),
        startCycle,
        endCycle,
        FORCE_DIRECTION[direction] ?? direction,
        step.anim ?? -1
      );
      player.getMovementQueue().reset();
      if (step.anim != null) {
        const before = this.safeStart && player.getAnimationGeneration?.();
        this.animate(step.anim, step.delay ?? 0);
        if (this.safeStart && before !== player.getAnimationGeneration?.()) {
          this.animationGeneration = player.getAnimationGeneration();
        }
      }
      player.setForceMovement(forceMovement);
      if (this.safeStart) {
        this.force = forceMovement;
        this.forceGeneration = player.getForceMovementGeneration?.();
      }
    }

    /** Applies every remaining tile change at once, for logouts mid-obstacle. */
    fastForward() {
      if (this.finished) return;
      // Already moved by something else: they stay there, uncrossed (#7939).
      if (this.movedElsewhere() || this.interrupted()) {
        this.finish(false);
        return;
      }
      if (this.walkPath && this.walkPath.length > 0) {
        const last = this.walkPath[this.walkPath.length - 1];
        this.player.setLocation(toLocation(this.player, last));
      }
      this.walkPath = null;
      // A `settle` hit lands with the rewards it belongs to. If this tick's damage has not been dealt yet it
      // could not land before a save, so the crossing is cancelled instead. Somebody logging out still crosses, without a hit that can no longer reach them.
      const leaving = absent(this.player);
      if (!leaving && this.steps.slice(this.index).some((step) => step.settle) &&
          !this.player.getCombat().getHitQueue().hasProcessed(World.getProcessCycle())) {
        this.finish(false);
        return;
      }
      while (this.index < this.steps.length) {
        const step = this.steps[this.index++];
        if (step.settle && !leaving) {
          this.applyStep(step);
          this.player.getCombat().getHitQueue().landDueNow(World.getProcessCycle());
        }
        // XP still to come is paid, as it would be had the crossing played out.
        if (step.xp != null) this.player.getSkillManager().addExperiences(Skill.AGILITY, step.xp);
        const tile = step.land ?? step.tele ?? (step.walk ? step.walk[step.walk.length - 1] : null);
        if (tile) {
          this.player.setForceMovement(null);
          this.player.setLocation(toLocation(this.player, tile));
        }
      }
      this.finish(true);
    }

    /** The obstacle's outcome (XP, messages, the lap), once: at a `complete` step or the end. */
    complete(completed = true) {
      if (this.completed) return;
      this.completed = true;
      this.onFinish?.(completed);
    }

    finish(completed) {
      if (this.finished) return;
      this.finished = true;
      super.stop();
      // A landing animation started on the last tick plays out; resetting it would cut it off.
      if (this.safeStart && !completed && this.player.getAttribute(BUSY_ATTRIBUTE) === this) {
        try {
          this.recover();
        } finally {
          release(this, false);
        }
      } else {
        release(this, this.keepAnimation ? completed : this.animatedTick === this.ticksRun);
      }
      this.complete(completed);
    }

    /**
     * Anything that cancels this task (teleports, logout sweeps) must still unlock the player. A sweep
     * during logout (another plugin's hook or the core's cancel, which can run before Agility's own
     * logout hook) lands the player as the logout hook would, so they are never saved mid-obstacle on
     * a tile they can't walk off (Gu'Tanoth's rocks).
     */
    stop() {
      if (!this.finished) {
        if (this.player.isLoggingOut?.()) this.fastForward();
        else this.finish(false);
        return;
      }
      super.stop();
    }
  };
}

/**
 * Fades the screen out to black (`out`) or back in over 50 client cycles, as rsprox captures send
 * it: overlay 174 opened in the atmosphere slot with script 948 (0,255,0,0,50 out; 0,0,0,255,50 in).
 */
function sendFade(player, out) {
  const args = out ? [0, 255, 0, 0, FADE_CYCLES] : [0, 0, 0, 255, FADE_CYCLES];
  player.getPacketSender().sendSubInterface(OVERLAY_ATMOSPHERE_UID, FADE_OVERLAY, 1, {
    postScripts: [{ scriptId: FADE_SCRIPT, args }],
  });
}

function closeFade(player) {
  player.getPacketSender().closeSubInterface(OVERLAY_ATMOSPHERE_UID);
}

function lock(player, task) {
  // Retire a short crossing before the replacement installs its own state.
  const previous = player.getAttribute(BUSY_ATTRIBUTE);
  if (previous?.safeStart) previous.finish(false);
  // A run that replaces an agility run takes over its release, so it lets go of that run's stall.
  if (player.getAttribute(BUSY_ATTRIBUTE)?.agility && !task.agility) player.getCombat().releaseFullStall();
  departingCrossings.delete(player);
  player.setAttribute(BUSY_ATTRIBUTE, task);
  player.getMovementQueue().reset();
  // The hold is the run's own while nothing else sets one: `release` leaves a newer hold alone.
  const movement = player.getMovementQueue();
  movement.setBlockMovement(true);
  task.holdGeneration = movement.getBlockMovementGeneration?.();
  if (task.busyVarbit) player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
  if (task.safeStart) {
    task.instance = privateArea(player);
    task.force = player.getForceMovement();
    task.forceGeneration = player.getForceMovementGeneration?.();
    task.busyWrites = player.getPacketSender().getBusyWrites?.();
  }
  // Wiki: Animation stall. An agility obstacle is a full stall: the player can't act (attack,
  // eat, walk or click anything else; those clicks are dropped, rsprox 241/1001438) and the hits
  // coming in are queued until it's done. A fall's own damage has no source, so it still lands.
  if (task.agility) player.getCombat().holdFullStall(true);
}

/** Ends a run's BUSY and full stall, once: at a `letGo` step or as it is released. */
function letGo(player, task) {
  // The stall first: an error in sending BUSY must not leave it on.
  if (task.agility) player.getCombat().releaseFullStall();
  if (task.busyVarbit && (!task.safeStart || task.ownsBusy())) player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
  task.busyVarbit = false;
  task.agility = false;
}

function release(task, keepAnimation = false) {
  const player = task.player;
  const current = player.getAttribute(BUSY_ATTRIBUTE);
  if (current !== task) {
    // A replacement run owns the stall. An unrelated busy marker may not
    // take over movement, so still give back our unchanged hold.
    if (task.safeStart && !current?.agility) {
      const movement = player.getMovementQueue();
      if (task.holdGeneration === movement.getBlockMovementGeneration?.()) movement.setBlockMovement(false);
      letGo(player, task);
      if (task.force && task.ownsForce()) player.setForceMovement(null);
    }
    return;
  }
  player.setAttribute(BUSY_ATTRIBUTE, null);
  const movement = player.getMovementQueue();
  if (task.holdGeneration === undefined || movement.getBlockMovementGeneration?.() === task.holdGeneration) {
    movement.setBlockMovement(false);
  }
  letGo(player, task);
  // These recipes never own a render override or a fade. Leave both alone,
  // and only reset a pose if no later animation has taken its place.
  if (task.safeStart) {
    if (task.force && task.ownsForce()) player.setForceMovement(null);
    if (!keepAnimation && task.animatedTick >= 0 && task.animationGeneration === player.getAnimationGeneration?.()) {
      animate(player, RESET_ANIMATION);
    }
    return;
  }
  // A fade step's overlay closes as the run ends, cut short or not (rsprox 4001: with BUSY's clear).
  if (task.fadeOverlay) closeFade(player);
  if (player.getForceMovement() != null) {
    player.setForceMovement(null);
  }
  setRender(player, null);
  if (!keepAnimation) {
    animate(player, RESET_ANIMATION);
  }
}

/**
 * Runs `steps` for the player. `render` sets a walk animation for the whole run.
 * `onFinish(completed)` fires once; `completed` is false if the player died or left.
 * `busyVarbit` sets the client's BUSY varbit for the run (Agility course obstacles).
 * `agility` marks the run as crossing an Agility obstacle, which pauses run energy recovery
 * (see `isCrossingAgilityObstacle`) and holds the player in a full stall (see `lock`).
 * `keepAnimation` lets a successful delayed pose finish after movement unlocks; cancellation resets it.
 */
function run(context, steps, { render = null, onFinish = null, busyVarbit = false, keepAnimation = false, agility = false } = {}) {
  const task = new ObstacleTask(context, steps, onFinish);
  if (task.safeStart) {
    const { player } = context;
    if (gone(player) || absent(player)) {
      task.complete(false);
      return task;
    }
  }
  task.busyVarbit = busyVarbit;
  task.agility = agility;
  task.keepAnimation = keepAnimation;
  // The first tick runs inside `submit` and records the run's baseline, so a move by anything else
  // from here on (the end of a Castle Wars match on the next cycle) ends the run. Content that places
  // the player does it before `run()` or in a `tele` step.
  try {
    lock(context.player, task);
    if (render != null) {
      setRender(context.player, render);
    }
    TaskManager.submit(task);
  } catch (error) {
    // The first tick failed: the task was never queued, so nothing else would let go of them.
    task.finish(false);
    throw error;
  }
  return task;
}

/**
 * An Agility obstacle content plays with its own moves (the Hallowed Sepulchre's): the player is
 * crossing it until game cycle `untilCycle`, as an `agility` run would be.
 */
function holdAgilityCrossing(player, untilCycle) {
  player.setAttribute(CROSSING_UNTIL_ATTRIBUTE, untilCycle);
}

/**
 * Whether the player is part-way through an Agility obstacle at game cycle `cycle`: an `agility`
 * run (a course obstacle or shortcut, not a gate or lever played by the same runner), or a
 * `holdAgilityCrossing` that hasn't ended. Run energy does not regenerate meanwhile (Wiki: Energy;
 * rsprox_transcripts/223/00003.txt: no update_runenergy on the Trollheim rocks' busy ticks).
 */
function isCrossingAgilityObstacle(player, cycle) {
  if (player.getAttribute(BUSY_ATTRIBUTE)?.agility === true) return true;
  return cycle < (player.getAttribute(CROSSING_UNTIL_ATTRIBUTE) ?? -1);
}

/** Finishes an in-progress obstacle instantly (logout), landing on its end tile. */
function completeNow(player) {
  // Not by class: each init, also one during play, makes a new one.
  player.getAttribute(BUSY_ATTRIBUTE)?.fastForward?.();
}

module.exports = {
  DIRECTION_VECTORS,
  init,
  isBusy,
  isCrossingAgilityObstacle,
  holdAgilityCrossing,
  run,
  sendFade,
  closeFade,
  completeNow,
  snapshotCrossing,
  directionBetween,
  sendMessage,
};
