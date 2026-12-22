"use strict";

/**
 * The Rogue Guards and the flash powder that blinds them. A guard that can see a player within
 * three tiles walks up to them and knocks them out (the user's recording local 1001704 ticks
 * 5476-5486). Blindness belongs to the guard: one deadline on the world clock for every player.
 */
const Common = require("./Common.RoguesDen");
const Run = require("./Run.RoguesDen");

const PUNCH = 422;
const PUNCH_SOUND = 2500;
const PUNCH_SOUND_RADIUS = 5;
const KNOCKED_OUT = 836;
const THROW = 929;
const THROW_SOUND = 2708;
const FLASH_SOUND = 2697;
const POWDER_PROJECTILE = 408;
const FLASH = { id: 92, height: 124 };
const STARS = { id: 348, height: 92, ticks: 3 };
/** The projectile's packet: launch and landing cycles, heights (quarter units), angle, progress. */
const FLIGHT = { start: 41, base: 46, perTile: 5, startHeight: 163 / 4, endHeight: 146 / 4, angle: 15, progress: 11 };

/** Guard -> { player, seen }: who it has noticed, and the last tick it saw them. NPCs move before players, so it steps two ticks after. */
const noticed = new WeakMap();

const now = () => Common.core().World.getProcessCycle();
const isGuard = (npc) => Common.npcIds.guards.includes(npc?.getId?.());

function distance(a, b) {
  return a.getZ() !== b.getZ() ? Infinity : Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY()));
}

function sees(guard, player) {
  const { RegionManager } = Common.core();
  return distance(guard.getLocation(), player.getLocation()) <= Common.DATA.guards.noticeRange
    && RegionManager.canProjectileAttack(guard, guard.getLocation(), player.getLocation());
}

/**
 * Starts a chase. Its own wandering (and the walk home past its wander radius) would replace the
 * chase's steps, so that is off until the guard loses sight of the player, whatever the reason:
 * caught, out of view, logged out or teleported.
 */
function notice(guard, player) {
  const { Task, TaskManager } = Common.core();
  const chase = { player, seen: now() };
  noticed.set(guard, chase);
  guard.setScriptedMovement(true);
  // It stays on its tile as it notices (local 1001704 ticks 5476-5477).
  guard.getMovementQueue().reset();
  TaskManager.submit(new (class extends Task {
    constructor() { super(1); }
    execute() {
      const current = noticed.get(guard);
      // Tasks run before players, so a live chase was last seen on the previous tick.
      if (current === chase && now() - chase.seen <= 1) return;
      this.stop();
      if (current === chase) noticed.delete(guard);
      // A newer chase has its own task and keeps the guard.
      if (!noticed.has(guard)) guard.setScriptedMovement(false);
    }
  })());
}

/** The first step of a walk round whatever stands between them. */
function stepRound(from, to) {
  const { waypoints: [next] } = new (Common.core().RsmodRouteFinding)().findRoute({
    level: from.getZ(), srcX: from.getX(), srcY: from.getY(), srcSize: 1,
    destX: to.getX(), destY: to.getY(), privateArea: null, moveNear: false,
  });
  return next ? [Math.sign(next.x - from.getX()), Math.sign(next.y - from.getY())] : null;
}

/** One tile towards the player, ending beside them rather than at a corner. */
function approach(guard, player) {
  const from = guard.getLocation();
  const to = player.getLocation();
  const dx = Math.sign(to.getX() - from.getX());
  const dy = Math.sign(to.getY() - from.getY());
  const direct = distance(from, to) > 1 ? [[dx, dy]] : [[dx, 0], [0, dy]];
  const movement = guard.getMovementQueue();
  const step = direct.find(([x, y]) => (x !== 0 || y !== 0) && movement.canWalk(x, y))
    ?? stepRound(from, to);
  movement.reset();
  if (step) movement.walkStep(...step);
}

function knockOut(guard, player) {
  const { Animation, Sounds } = Common.core();
  const at = guard.getLocation();
  noticed.delete(guard);
  guard.setPositionToFace(player.getLocation());
  guard.performAnimation(new Animation(PUNCH));
  Sounds.playAreaSound({ soundId: PUNCH_SOUND, x: at.getX(), y: at.getY(), level: at.getZ(), radius: PUNCH_SOUND_RADIUS });
  Run.leave(player, { lead: [{ anim: KNOCKED_OUT }] });
}

/** A player's tick among the guards; true when one has caught them. */
function tick(player) {
  for (const guard of [...(player.getLocalNpcs?.() ?? [])]) {
    if (!isGuard(guard)) continue;
    const target = noticed.get(guard);
    if ((guard.__roguesDenStunnedUntil ?? 0) > now() || !sees(guard, player)) {
      if (target?.player === player) noticed.delete(guard);
      continue;
    }
    if (target && target.player !== player && Run.runOf(target.player) && !Run.runOf(target.player).exit
      && sees(guard, target.player)) continue;
    if (target?.player !== player) {
      notice(guard, player);
      continue;
    }
    target.seen = now();
    const a = guard.getLocation();
    const b = player.getLocation();
    if (Math.abs(a.getX() - b.getX()) + Math.abs(a.getY() - b.getY()) <= 1) {
      knockOut(guard, player);
      return true;
    }
    guard.setPositionToFace(b);
    approach(guard, player);
  }
  return false;
}

/** Flash powder is thrown from up to six tiles away, in sight. */
function throwRoute(event) {
  if (event.clickType === 0 && event.itemId === Common.itemIds.flashPowder && isGuard(event.npc)) {
    event.range = Common.DATA.guards.throwRange;
  }
}

/**
 * The throw: the guard stands where it is and sees nothing for 12 ticks, so it can catch someone
 * beside it on the 13th (the earliest recorded).
 */
function useFlashPowder(event) {
  // Item-on-NPC carries the clicked NPC as `target` (UseItemPacketListener).
  const { player, target: npc, itemId } = event;
  if (itemId !== Common.itemIds.flashPowder || !isGuard(npc)) return false;
  if (!Common.hasItem(player, Common.itemIds.flashPowder)) return false;
  event.handled = true;
  const core = Common.core();
  const { blindTicks } = Common.DATA.guards;
  const from = player.getLocation().clone();
  const to = npc.getLocation().clone();
  const lands = FLIGHT.base + FLIGHT.perTile * distance(from, to);
  Common.take(player, Common.itemIds.flashPowder, 1);
  noticed.delete(npc);
  npc.getMovementQueue().reset();
  npc.getMovementQueue().holdStepsFor(blindTicks);
  npc.__roguesDenStunnedUntil = Math.max(npc.__roguesDenStunnedUntil ?? 0, now() + blindTicks);

  player.getMovementQueue().reset();
  player.setPositionToFace(to);
  player.performAnimation(new core.Animation(THROW));
  new core.Projectile(from, to, npc, POWDER_PROJECTILE, FLIGHT.start, lands, FLIGHT.startHeight, FLIGHT.endHeight, null)
    .withAngle(FLIGHT.angle).withProgress(FLIGHT.progress).withSource(player).sendProjectile();
  npc.performGraphic(core.Graphic.delayed(FLASH.id, lands, FLASH.height));
  player.getPacketSender().sendSoundEffect(THROW_SOUND, 1, 0);
  player.getPacketSender().sendSoundEffect(FLASH_SOUND, 1, lands);
  core.TaskManager.submit(new (class extends core.Task {
    constructor() { super(STARS.ticks); }
    execute() {
      this.stop();
      if (npc.isRegistered?.() !== false) npc.performGraphic(core.Graphic.delayed(STARS.id, 0, STARS.height));
    }
  })());
  return true;
}

module.exports = { tick, throwRoute, useFlashPowder };
