/**
 * The Telekinetic Theatre (Wiki: Mage_Training_Arena/Telekinetic_Theatre, Maze_Guardian,
 * Telekinetic_Guardian) and rsprox recording 1757:
 * - Magic 33 (Telekinetic Grab) to enter; the statue starts on a fixed tile in one of ten mazes;
 * - a cast pulls the statue towards the side of the maze its caster stands on, sliding it until a
 *   wall stops it; a cast from a corner spends its runes and moves nothing;
 * - a solved maze gives 2 Telekinetic Pizazz Points and 250 Magic XP; every fifth in a row gives
 *   another 8 points, 1,000 XP, 10 law runes and full run energy;
 * - New-maze on the completed guardian moves the player to the next maze; Reset returns the
 *   statue to its start without breaking the streak; leaving (and logging out) clears the maze
 *   but keeps the streak, as the Wiki says;
 * - a player who logs out in the theatre wakes in the entrance hall, the one room that keeps no
 *   progress over a logout (Wiki: Mage_Training_Arena), and so does one found there without a
 *   maze (a save from inside, a crash); clue scrolls and caskets can't be taken in, and teleports
 *   out are refused (Wiki).
 */
const Entering = require("../../combat/EnteringInCombat");
const Common = require("./Common.MageTrainingArena");

const STREAK_ATTRIBUTE = "mage-training-arena:telekinetic-streak";
const TELEKINETIC_GRAB_SPELL_ID = 1168;
/**
 * Telekinetic Grab on a maze guardian, as recorded in the theatre (rsprox 227/01757, 24 casts): telegrab_travel
 * starttime 48, endtime 46 + 10 x the tiles to the statue (66-146), heights 35 to 40, and telegrab_impact at
 * that endtime, height 100. The statue slides on the tick the projectile lands (17008 cast, 17013 at 146).
 * (A grab on a floor item lands at 90, height 20: MagicOnItemPacketListener.)
 */
const GRAB_START_CYCLES = 48;
const GRAB_BASE_CYCLES = 46;
const GRAB_CYCLES_PER_TILE = 10;
const GRAB_START_HEIGHT = 35;
const GRAB_END_HEIGHT = 40;
const GRAB_IMPACT_HEIGHT = 100;
function grabImpactCycles(from, to) {
  return GRAB_BASE_CYCLES + GRAB_CYCLES_PER_TILE * Math.max(Math.abs(from.getX() - to.getX()), Math.abs(from.getY() - to.getY()));
}
function grabImpactTicks(cycles) {
  return Math.ceil(cycles / 30);
}
/** The guardian runs at two tiles per game tick after the May 2024 MTA update. */
const MAZE_MOVE_CYCLES_PER_TILE = 15;
const GUARDIAN_MOVE_SOUND = 1666;
const GUARDIAN_COMPLETE_SOUND = 1665;
/** The theatre's reach for its guardian: its statues stand inside a maze the player is outside. */
const GUARDIAN_REACH = 24;
/** Observe's camera height in the captured packet's 1/128-tile units (17.8 tiles above the maze). */
const OBSERVE_HEIGHT = 2275;

const sessions = new Map();

const component = (interfaceId, child) => (interfaceId << 16) | child;
const pointsComponent = () => component(Common.data.telekinetic.interface, Common.data.telekinetic.pointsComponent);
const streakComponent = () => component(Common.data.telekinetic.interface, Common.data.telekinetic.streakComponent);

const sessionOf = (player) => sessions.get(player) ?? null;
const sameTile = (a, b) => a.getX() === b.getX() && a.getY() === b.getY() && a.getZ() === b.getZ();
/** A different maze each time, as the Wiki says leaving an incomplete maze picks a new one. */
function randomMazeIndex(current = null, random = Math.random) {
  const count = Common.data.telekinetic.mazes.length;
  if (current === null) return Math.floor(random() * count);
  return (current + 1 + Math.floor(random() * (count - 1))) % count;
}

// --- The statue and the maze

/** The direction from the maze's side the player stands on, or null on a corner. */
function directionFor(location, walls) {
  const [minX, maxX, minY, maxY] = walls;
  const x = location.getX();
  const y = location.getY();
  if (y >= maxY && x > minX && x < maxX) return [0, 1];
  if (y <= minY && x > minX && x < maxX) return [0, -1];
  if (x >= maxX && y > minY && y < maxY) return [1, 0];
  if (x <= minX && y > minY && y < maxY) return [-1, 0];
  return null;
}

/** Whether a one-tile step from (x, y, z) is free; the maze walls are the world's own. */
function canStep(x, y, z, dx, dy, area = null) {
  const RegionManager = Common.core.RegionManager;
  return RegionManager.canMove(x, y, x + dx, y + dy, z, 1, 1, area);
}

/** Pulls the statue in `direction` until the next tile is blocked. */
function slide(start, direction, step = canStep) {
  const [dx, dy] = direction;
  let x = start.getX();
  let y = start.getY();
  while (step(x, y, start.getZ(), dx, dy)) {
    x += dx;
    y += dy;
  }
  return new Common.core.Location(x, y, start.getZ());
}

// --- The overlay

function updateOverlay(player) {
  const sender = player.getPacketSender();
  sender.sendString?.(Common.points(player, "telekinetic").toLocaleString("en-GB"), pointsComponent());
  sender.sendString?.(String(Number(player.getAttribute(STREAK_ATTRIBUTE)) || 0), streakComponent());
}

function sendOverlay(player) {
  Common.sendOverlay(player, Common.data.telekinetic.interface);
  updateOverlay(player);
}

// --- The session

function startSession(player, index) {
  const { mazes } = Common.data.telekinetic;
  const mazeIndex = ((index % mazes.length) + mazes.length) % mazes.length;
  const maze = mazes[mazeIndex];
  const [x, y, z] = maze.start;
  const npc = Common.api.spawnNpc({
    id: Common.ids.npcs.mazeGuardian,
    x,
    y,
    z,
    wanderRadius: 0,
    face: 0,
    owner: player,
    ownerOnly: true,
  });
  const session = { player, mazeIndex, maze, npc, solved: false, moving: false, observed: false };
  sessions.set(player, session);
  sendOverlay(player);
  return session;
}

function removeSession(player) {
  const session = sessions.get(player);
  if (!session) return;
  sessions.delete(player);
  if (session.npc) Common.api.removeNpc(session.npc);
  if (session.observed) player.getPacketSender().sendCameraReset?.();
  Common.closeOverlay(player);
}

function forget({ player }) {
  removeSession(player);
}

/** The Telekinetic Teleport: Magic 33, and no clue scrolls or caskets. */
function enter(player) {
  if (Common.refuseClues(player)) return true;
  const existing = sessionOf(player);
  if (existing) {
    player.moveTo(Common.toLocation(existing.maze.arrive));
    return true;
  }
  const { level } = Common.data.telekinetic;
  if (player.getSkillManager().getCurrentLevel(Common.core.Skill.MAGIC) < level) {
    player.sendMessage(Common.message("level", { level, room: "Telekinetic Theatre" }));
    return true;
  }
  const index = randomMazeIndex();
  if (!startSession(player, index)) return true;
  Common.warnIfCapped(player, "telekinetic");
  player.moveTo(Common.toLocation(Common.data.telekinetic.mazes[index].arrive));
  player.sendMessage(Common.message("telekineticEntered"));
  return true;
}

function enterObject({ player, objectId }) {
  if (objectId !== Common.ids.locs.telekineticPortal) return false;
  if (Entering.refused(player)) return true;
  return enter(player);
}

// --- The guardian's options

/**
 * The captured overhead view, relative to the active maze: the camera stands two tiles south of
 * the maze, centred on it, and looks at its southern edge. The capture (maze 1) has exactly
 * these offsets, so each of the ten rooms is framed by its own walls rather than by maze 1's.
 */
function observeCamera(maze) {
  const [minX, maxX, , maxY] = maze.walls;
  const x = Math.floor((minX + maxX) / 2);
  return { look: [x, maxY + 1, 0], move: [x, maxY + 2, OBSERVE_HEIGHT] };
}

/** Observe: the overhead view the Wiki and capture show; selecting it again restores the camera. */
function observe({ player, npc }) {
  const session = sessionOf(player);
  if (!session || session.npc !== npc) return false;
  session.observed = !session.observed;
  const sender = player.getPacketSender();
  if (session.observed) {
    const { look, move } = observeCamera(session.maze);
    // The look angle is computed from where the camera is, so move it first.
    sender.sendCameraMoveTo?.(...move, true);
    sender.sendCameraLookAt?.(...look, true);
  } else {
    sender.sendCameraReset?.();
  }
  return true;
}

/** Reset: the statue goes back to its start; the streak is not broken. */
function reset({ player, npc }) {
  const session = sessionOf(player);
  if (!session || session.npc !== npc || session.moving) return false;
  session.solved = false;
  npc.moveTo(Common.toLocation(session.maze.start));
  npc.setNpcTransformationId?.(Common.ids.npcs.mazeGuardian);
  return true;
}

/** New-maze: the completed guardian is replaced by the next maze's statue. */
function newMaze({ player, npc }) {
  const session = sessionOf(player);
  if (!session || session.npc !== npc || !session.solved) return false;
  // Retire the old session through the normal path so its observed camera is reset.
  removeSession(player);
  const next = randomMazeIndex(session.mazeIndex);
  if (!startSession(player, next)) return true;
  player.moveTo(Common.toLocation(Common.data.telekinetic.mazes[next].arrive));
  return true;
}

/** The two Maze Guardian forms carry different cache names (one coloured), so match by id. */
function isMazeGuardian(id) {
  return id === Common.ids.npcs.mazeGuardian || id === Common.ids.npcs.mazeGuardianComplete;
}

function mazeGuardianAction(event) {
  const id = event.npc?.getId?.() ?? event.npcId;
  if (!isMazeGuardian(id)) return;
  const action = String(
    event.option ?? event.definition?.getActions?.()?.[event.clickType - 1] ?? ""
  ).toLowerCase();
  const session = sessionOf(event.player);
  const defaultNewMaze = session?.solved && event.clickType === 1 &&
    (event.npc?.getContentId?.(event.player) ?? event.npcId) === Common.ids.npcs.mazeGuardianComplete;
  const handled =
    action === "observe" ? observe(event) :
    action === "reset" ? reset(event) :
    action === "new-maze" || defaultNewMaze ? newMaze(event) :
    false;
  if (handled) event.handled = true;
}

/**
 * Observe and Reset are used from the maze room, outside the maze: the statue is reached across
 * its walls rather than walked to.
 */
function mazeGuardianRoute(event) {
  if (!isMazeGuardian(event.npc?.getId?.() ?? event.npcId)) return;
  event.range = GUARDIAN_REACH;
  event.ignoreProjectileClip = true;
}

// --- Casting Telekinetic Grab

/** The cast's animation, projectile, impact and sounds; returns the client cycle the grab lands on. */
function castVisuals(player, target) {
  const { Animation, Graphic, GraphicHeight, Projectile } = Common.core;
  const landing = grabImpactCycles(player.getLocation(), target);
  player.performAnimation?.(new Animation(723));
  player.performGraphic?.(new Graphic(142, 0, GraphicHeight.HIGH));
  if (Projectile) {
    new Projectile(
      player.getLocation().clone(),
      target.clone(),
      null,
      143,
      GRAB_START_CYCLES,
      landing,
      GRAB_START_HEIGHT / 4, // the constructor takes sent heights / 4
      GRAB_END_HEIGHT / 4,
      player.getPrivateArea?.()
    ).sendProjectile();
  }
  player.getPacketSender().sendGlobalGraphic?.(Graphic.delayed(144, landing, GRAB_IMPACT_HEIGHT), target);
  player.getPacketSender().sendSound?.(3006);
  Common.core.Sounds?.playAreaSound?.({
    soundId: 3007,
    x: target.getX(),
    y: target.getY(),
    level: target.getZ(),
    loops: 1,
    delay: 4,
    radius: 10,
  });
  return landing;
}

/** The statue moves, then either wakes the guardian or becomes a statue again. */
function moveStatue(session, destination) {
  const { player, npc, maze } = session;
  if (!npc) return;
  const from = npc.getLocation();
  const distance = Math.max(
    Math.abs(destination.getX() - from.getX()),
    Math.abs(destination.getY() - from.getY())
  );
  const moveCycles = Math.max(1, distance * MAZE_MOVE_CYCLES_PER_TILE);
  session.moving = true;
  npc.setNpcTransformationId?.(Common.ids.npcs.mazeGuardianMoving);
  npc.exactMove(destination, { endCycles: moveCycles });
  Common.core.Sounds?.playAreaSound?.({
    soundId: GUARDIAN_MOVE_SOUND,
    x: from.getX(),
    y: from.getY(),
    level: from.getZ(),
    loops: 1,
    radius: 10,
  });
  Common.later(Math.ceil(moveCycles / 30), () => {
    if (sessionOf(player) !== session) return;
    session.moving = false;
    if (sameTile(destination, Common.toLocation(maze.goal))) {
      complete(session);
    } else {
      npc.setNpcTransformationId?.(Common.ids.npcs.mazeGuardian);
    }
  });
}

/** The maze is solved: 2 points and 250 XP, plus the fifth-maze bonus. */
function complete(session) {
  const { player, npc } = session;
  const { telekinetic } = Common.data;
  session.solved = true;
  npc?.setNpcTransformationId?.(Common.ids.npcs.mazeGuardianComplete);
  const at = npc?.getLocation?.() ?? player.getLocation();
  Common.core.Sounds?.playAreaSound?.({
    soundId: GUARDIAN_COMPLETE_SOUND,
    x: at.getX(),
    y: at.getY(),
    level: at.getZ(),
    loops: 1,
    radius: 10,
  });

  const points = Common.awardPoints(player, "telekinetic", telekinetic.mazePoints);
  player.getSkillManager().addExperiences(Common.core.Skill.MAGIC, telekinetic.mazeXp);
  player.sendMessage(Common.message("mazeComplete", { points }));

  let streak = (Number(player.getAttribute(STREAK_ATTRIBUTE)) || 0) + 1;
  if (streak >= telekinetic.bonusEvery) {
    streak = 0;
    const bonus = Common.awardPoints(player, "telekinetic", telekinetic.bonusPoints);
    player.getSkillManager().addExperiences(Common.core.Skill.MAGIC, telekinetic.bonusXp);
    const law = Common.ids.items.law;
    const inventory = player.getInventory();
    if (inventory.contains(law) || inventory.getFreeSlots() > 0) {
      inventory.adds(law, telekinetic.bonusRunes);
    } else {
      const { Item, ItemOnGroundManager } = Common.core;
      ItemOnGroundManager.registerLocation(player, new Item(law, telekinetic.bonusRunes), player.getLocation().clone());
    }
    player.setRunEnergy?.(100);
    player.getPacketSender().sendRunEnergy?.();
    player.sendMessage(Common.message("mazeBonus", { points: bonus, runes: telekinetic.bonusRunes }));
  }
  player.setAttribute(STREAK_ATTRIBUTE, streak);
  updateOverlay(player);
}

function castTelekinetic(event) {
  const session = sessionOf(event.player);
  if (!session || session.npc !== event.npc || event.spellId !== TELEKINETIC_GRAB_SPELL_ID) return;
  event.handled = true;
  if (session.solved || session.moving || !session.npc) return;
  if (!event.consumeRunes()) return;

  const target = session.npc.getLocation();
  const landing = castVisuals(event.player, target);
  const direction = directionFor(event.player.getLocation(), session.maze.walls);
  if (!direction) return;

  const destination = slide(target, direction);
  if (sameTile(destination, target)) return;
  // Keep the guardian still, and ignore additional casts, until Telekinetic Grab lands.
  session.moving = true;
  Common.later(grabImpactTicks(landing), () => {
    if (sessionOf(event.player) !== session || !session.npc) return;
    moveStatue(session, destination);
  });
}

// --- The area

function defineArea() {
  const { Area, Boundary } = Common.core;
  const [minX, maxX, minY, maxY] = Common.data.telekinetic.bounds;
  return class TelekineticTheatre extends Area {
    constructor() {
      super(Common.data.telekinetic.levels.map((z) => new Boundary(minX, maxX, minY, maxY, z)));
    }

    getName() {
      return "Telekinetic Theatre";
    }

    postEnter(mobile) {
      if (!mobile?.isPlayer?.()) return;
      const player = mobile.getAsPlayer();
      // The portal starts the maze before moving the player in. A player here without one (saved
      // inside before this rule, or by an autosave before a crash) wakes in the hall (Wiki).
      if (!sessionOf(player)) {
        player.moveTo(Common.toLocation(Common.data.lobby.arrive));
        return;
      }
      sendOverlay(player);
    }

    /** Wiki: teleporting out of the arena's rooms is not allowed. */
    canTeleport() {
      return false;
    }

    postLeave(mobile, logout) {
      if (!mobile?.isPlayer?.()) return;
      const player = mobile.getAsPlayer();
      removeSession(player);
      // Logging out here saves the hall, so the player wakes there (Wiki); a destination another
      // system already gave (a death's respawn) is left alone.
      const inside = this.getBoundaries().some((boundary) => boundary.inside(player.getLocation()));
      if (logout && inside) player.moveTo(Common.toLocation(Common.data.lobby.arrive));
    }
  };
}

let area = null;

function attach(api) {
  api.persistAttribute(STREAK_ATTRIBUTE, 0);
  area = new (defineArea())();
  Common.registerRoom("telekinetic", area);
  api.onObjectInteraction("Telekinetic Teleport", { Enter: enterObject });
  api.onNpcInteraction(mazeGuardianAction);
  api.onNpcRoute(mazeGuardianRoute);
  api.onSpellOnNpc(castTelekinetic);
  api.onPlayerLogout(forget);
}

module.exports = {
  attach, enter, enterObject, observe, reset, newMaze, mazeGuardianAction, mazeGuardianRoute, isMazeGuardian, castTelekinetic, complete, moveStatue,
  startSession, removeSession, sessionOf, directionFor, randomMazeIndex, slide, canStep, updateOverlay, sendOverlay,
  pointsComponent, streakComponent, defineArea, STREAK_ATTRIBUTE, TELEKINETIC_GRAB_SPELL_ID,
  grabImpactCycles, grabImpactTicks, MAZE_MOVE_CYCLES_PER_TILE, GUARDIAN_REACH,
  get area() { return area; },
  get sessions() { return sessions; },
};
