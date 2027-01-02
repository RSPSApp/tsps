"use strict";

/**
 * A Rogues' Den run: the doorway in, the prayer/level reset, the drained-level account the
 * wall-safe experience uses, the way out (safe, jewel, trap, logout), and the lobby restore.
 *
 * Experience follows the Wiki: 12 per level drained in each skill when the safe is cracked, less
 * the earlier the player leaves (Common.experienceTenths has the recorded rates). Before the first
 * pendulum nothing is paid and Brian says so.
 */
const Obstacles = require("../../skills/agility/ObstacleRunner.Agility");
const Common = require("./Common.RoguesDen");
const Busy = require("./Busy.RoguesDen");

const IN_MAZE_ATTRIBUTE = "rogues-den:in-maze";
const RETURN_ATTRIBUTE = "rogues-den:return";
const ACCESS_ATTRIBUTE = "rogues-den:access";
const LAST_XP_ATTRIBUTE = "rogues-den:last-xp";

/** Ticks from the fade to the lobby (every recorded exit), and from there to Brian's line (1 to 3, mostly 2; ours is always 1). */
const FADE_TICKS = 2;
const ARRIVE_TICKS = 1;

const runs = new Map();
/** Player -> items held as the maze ended, before Brian takes his back: it picks his line. */
const exitItems = new WeakMap();

const BRIAN = Common.npcIds.brian;
const VARIANTS = {
  safe: "while-inside-the-maze-interacting-with-the-wall-safes",
  caught: "while-inside-the-maze-getting-caught-by-the-rogue-guards-hit-by-the-moving-spin-blade-obstacles-or-hit-by-any-other-less-dangerous-obstacles-except-for-the-contortion-bars",
  firstPendulum: "while-inside-the-maze-hit-by-the-first-pendulum",
  jewel: "while-inside-the-maze-activating-the-mystic-jewel-inside-the-maze",
};

class Run {
  constructor(player) {
    this.player = player;
    this.drained = { THIEVING: 0, AGILITY: 0 };
    this.pastFirstPendulum = false;
    this.ended = false;
    /** Set once a trap, guard, safe or the jewel has begun the way out; nothing else can end it. */
    this.exit = null;
    this.ignoreTrapUntil = 0;
    this.ticks = 0;
    /** The tile stood on last tick, and the tile whose trap the player has disarmed. */
    this.lastTile = null;
    this.lastLocation = null;
    /** A dive that starts a tick later than usual (Traps). */
    this.lateDive = false;
    this.safeTile = null;
    /** The obstacle being crossed, so running out of Agility half-way can cut it short. */
    this.crossing = null;
  }

  /** Records a drain; false when the player does not have enough left and must leave. */
  drain(skill, amount) {
    const current = Common.level(this.player, skill);
    if (current - amount < 0) return false;
    Common.setLevel(this.player, skill, current - amount);
    this.drained[skill] = (this.drained[skill] ?? 0) + amount;
    return true;
  }

  zone() {
    if (Common.inSafeRoom(this.player.getLocation())) return 2;
    return this.pastFirstPendulum ? 1 : 0;
  }

  /** The experience for the levels drained so far, leaving from here. */
  xp() {
    const tenths = this.zone() === 0 ? 0 : Common.experienceTenths(this.player.getLocation());
    return {
      thieving: Math.floor((this.drained.THIEVING * tenths) / 10),
      agility: Math.floor((this.drained.AGILITY * tenths) / 10),
    };
  }
}

function runOf(player) {
  return runs.get(player) ?? null;
}

function start(player) {
  if (runOf(player)) return runOf(player);
  Common.scan();
  const run = new Run(player);
  runs.set(player, run);
  player.setAttribute(IN_MAZE_ATTRIBUTE, true);
  player.setAttribute(RETURN_ATTRIBUTE, true);
  Common.setLevel(player, "PRAYER", 0);
  Common.setLevel(player, "THIEVING", Common.maxLevel(player, "THIEVING"));
  Common.setLevel(player, "AGILITY", Common.maxLevel(player, "AGILITY"));
  return run;
}

function restore(player) {
  for (const skill of ["PRAYER", "THIEVING", "AGILITY"]) {
    Common.setLevel(player, skill, Common.maxLevel(player, skill));
  }
}

/** Nothing from the maze leaves it: the jewel, flash powder and tiles go (recorded on each exit). */
function removeMazeItems(player) {
  for (const id of [Common.itemIds.mysticJewel, Common.itemIds.flashPowder, ...Common.itemIds.tiles]) {
    const amount = player.getInventory().getAmount(id);
    if (amount > 0) Common.take(player, id, amount);
  }
}

function startBrian(player, variant, { busy = false } = {}) {
  const request = { player, npcId: BRIAN, variant, exact: true, handled: false };
  if (busy) Busy.take(player);
  Common.api().emitCustomEvent("npc-dialogue:start", request);
  if (busy) Busy.lastAsTalk(player, request);
}

function rememberXp(player, numbers) {
  player.setAttribute(LAST_XP_ATTRIBUTE, numbers);
}

function lastXp(player) {
  return player.getAttribute(LAST_XP_ATTRIBUTE) ?? { thieving: 0, agility: 0 };
}

function clearXp(player) {
  player.setAttribute(LAST_XP_ATTRIBUTE, null);
}

function teleportLobby(player) {
  player.moveTo(new (Common.core().Location)(...Common.DATA.lobby.exitTile));
}

/** What a run is worth and what Brian says, fixed where and when it ended. */
function outcome(run) {
  const variant = run.zone() === 0 ? VARIANTS.firstPendulum : run.zone() === 2 ? VARIANTS.safe : VARIANTS.caught;
  return { numbers: run.xp(), variant, held: null };
}

/** Pays the run, restores the levels and takes the maze's items back, once. */
function settle(run, exit) {
  if (run.ended) return false;
  run.ended = true;
  const { player } = run;
  const { Skill } = Common.core();
  const { numbers } = exit;
  runs.delete(player);
  if (numbers.thieving > 0) player.getSkillManager().addExperience(Skill.THIEVING, numbers.thieving);
  if (numbers.agility > 0) player.getSkillManager().addExperience(Skill.AGILITY, numbers.agility);
  restore(player);
  exitItems.set(player, exit.held ?? 28 - player.getInventory().getFreeSlots());
  removeMazeItems(player);
  player.setAttribute(IN_MAZE_ATTRIBUTE, false);
  player.setAttribute(RETURN_ATTRIBUTE, false);
  rememberXp(player, numbers);
  return true;
}

/**
 * Ends the run at once, with no scene: logging out, or being moved out by something else. A logout
 * also puts the player in the lobby, as it runs before the save.
 */
function finish(player, { logout = false } = {}) {
  const run = runOf(player);
  if (!run || !settle(run, run.exit ?? outcome(run))) return;
  if (!logout) return;
  // Agility's own logout hook runs later and would land an unfinished obstacle back in the maze.
  Obstacles.completeNow(player);
  teleportLobby(player);
}

/**
 * The recorded way out: the `lead` steps (what caught the player), `hold` ticks later the screen
 * fades, two more and they are in the lobby, one more and Brian has his say. Held throughout, and busy until his
 * talk closes. `emptyHanded`: Brian never speaks of a prize (giving up with the jewel). `busyLater`: busy starts a
 * tick after the rest, as at the safes (rsprox.com 4621a1612cd5476cb58fbfe0bfd49257 t1530-1531).
 */
function leave(player, { lead = [], hold = 2, emptyHanded = false, busyLater = false } = {}) {
  const run = runOf(player);
  if (!run || run.ended || run.exit) return;
  run.exit = outcome(run);
  if (emptyHanded) run.exit.held = 0;
  run.crossing?.finish(false);
  let moved = false;
  const pause = (ticks) => {
    if (!busyLater || ticks < 1) return [{ wait: ticks }];
    busyLater = false;
    return [{ wait: 1 }, { run: () => Busy.take(player) }, { wait: ticks - 1 }];
  };
  if (!busyLater) Busy.take(player);
  Obstacles.run({ player }, [
    ...lead,
    ...pause(hold),
    { fade: "out" },
    ...pause(FADE_TICKS),
    // Something else (a staff teleport) took the player away: leave them there.
    { run: () => {
      moved = !Common.inMaze(player.getLocation());
      if (!moved) teleportLobby(player);
    } },
    { anim: -1 },
    { wait: ARRIVE_TICKS },
  ], { agility: true, onFinish: (completed) => arrive(run, completed && !moved) });
}

function arrive(run, completed) {
  const { player, exit } = run;
  if (!settle(run, exit)) return Busy.letGo({ player });
  // Cut short: a logout saves them in the lobby; a death or another teleport decides for itself.
  if (Common.inMaze(player.getLocation()) && player.getHitpoints() > 0) teleportLobby(player);
  if (completed && player.isRegistered?.() && !player.isLoggingOut?.()) startBrian(player, exit.variant, { busy: true });
  else Busy.letGo({ player });
}

/** The far side of the first pendulum, or north out of the first rooms. */
const FIRST_PENDULUM = { x: 3040, y: 5005 };

/** Each tick in the maze: how far the player has got, then the traps. */
function tick(player) {
  const run = runOf(player);
  if (!run || run.ended || run.exit) return;
  const location = player.getLocation();
  if (location.getX() <= FIRST_PENDULUM.x || location.getY() > FIRST_PENDULUM.y) run.pastFirstPendulum = true;
  require("./Traps.RoguesDen").tick(run, Common.keyOf(location));
}

function left(player, logout) {
  const run = runOf(player);
  // The way out moves the player to the lobby itself; only a logout may cut it short.
  if (!run || (run.exit && !logout)) return;
  finish(player, { logout });
}

/** A saved mid-run player comes back in the lobby; a fresh login is not in the maze. */
function recoverOnLogin({ player }) {
  if (runOf(player)) return;
  const away = Common.api().displacedAttribute(player, RETURN_ATTRIBUTE);
  if (away || player.getAttribute(RETURN_ATTRIBUTE)) {
    player.setAttribute(RETURN_ATTRIBUTE, false);
    player.setAttribute(IN_MAZE_ATTRIBUTE, false);
    restore(player);
    removeMazeItems(player);
    if (!away) teleportLobby(player);
  }
}

function endOnLogout({ player }) {
  // The area's postLeave has usually ended the run already; this only covers a player saved
  // mid-run whose area was not tracked. finish moves to the lobby in its logout path.
  const run = runOf(player);
  if (!run) return;
  finish(player, { logout: true });
}

function attach(api) {
  api.persistAttribute(IN_MAZE_ATTRIBUTE, false);
  api.persistAttribute(RETURN_ATTRIBUTE, false, { boundToPlace: true });
  api.persistAttribute(ACCESS_ATTRIBUTE, false);
  api.persistAttribute(LAST_XP_ATTRIBUTE, null);
  Busy.attach(api);
  api.onPlayerLogin(recoverOnLogin);
  api.onPlayerLogout?.(endOnLogout);
  api.onCustomEvent("stats:natural-restore", (request) => {
    if (runOf(request.player)) request.allowed = false;
  });
  api.onCustomEvent("stats:boost-decay", (request) => {
    // Hitpoints still drain in the maze (Wiki: all skills except Hitpoints do not restore, boosted or not).
    if (request.skill !== "HITPOINTS" && runOf(request.player)) request.allowed = false;
  });
}

module.exports = {
  attach, runOf, start, finish, leave, tick, left, restore, outcome,
  startBrian, exitItems, rememberXp, lastXp, clearXp, teleportLobby,
  IN_MAZE_ATTRIBUTE, RETURN_ATTRIBUTE, ACCESS_ATTRIBUTE, LAST_XP_ATTRIBUTE, VARIANTS,
};
