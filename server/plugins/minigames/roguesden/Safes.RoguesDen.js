"use strict";

/**
 * The two kinds of wall safe:
 *
 * - The eight at the end of the maze (7237) use the Wiki's 0-199 roll against visible Thieving,
 *   then 3/8 Rogue kit or 5/8 Rogue's equipment crate; a failure ejects with no loot, a drain
 *   still gets a roll. Either way the run ends and pays 12 XP per drained level.
 * - The four in the lobby (7236) need 50 Thieving, pay 70 XP, and give coins or uncut gems. A
 *   stethoscope in the inventory improves the odds; a failure can set off a floor trap for 2-6.
 */
const Common = require("./Common.RoguesDen");
const Run = require("./Run.RoguesDen");
const Maze = require("./Obstacles.RoguesDen");
const Obstacles = require("../../skills/agility/ObstacleRunner.Agility");

/** rogue_player_crack_safe_start and safe_crack; ours: how long the open safe or the spikes show. */
const SAFE = { animation: 2247, sound: 1243, shownTicks: 4 };

function freeFor(player, itemId, amount) {
  const definition = Common.core().ItemDefinition.forId(itemId);
  const stackable = definition?.isStackable?.() ?? false;
  if (stackable) return Common.hasItem(player, itemId) || Common.freeSlots(player) > 0;
  return Common.freeSlots(player) >= amount;
}

/**
 * Recorded (2026-12-07 recording ticks 442-447, local 1001658 ticks 19768-19775): the message,
 * animation and synth, then two ticks later the result.
 */
function crackMaze(event) {
  const { player, object } = event;
  event.handled = true;
  if (!Run.runOf(player)) {
    player.sendMessage(Common.message("notInMaze"));
    return true;
  }
  if (Obstacles.isBusy(player)) return true;
  if (Common.freeSlots(player) < 1) {
    player.sendMessage(Common.message("safeFull"));
    return true;
  }
  Obstacles.run({ player, object }, [
    ...Maze.settleStep(player),
    { msg: { spam: Common.message("mazeSafeStart") } },
    { anim: SAFE.animation },
    { sound: SAFE.sound },
    { wait: 2 },
  ], { agility: true, keepAnimation: true, onFinish: (completed) => completed && mazeSafeResult(player, object) });
  return true;
}

/** Mod Ash's roll (Wiki: Wall safe): over the visible level, half slip and half lose a level. */
function mazeSafeResult(player, object) {
  const run = Run.runOf(player);
  if (!run || run.exit || player.isLoggingOut?.()) return;
  const sender = player.getPacketSender();
  sender.sendSoundEffect(SAFE.sound, 1, 0);
  // Content may make the crack likelier ("minigame:chance", a league fragment): `multiplier` times.
  const find = { player, minigame: "rogues-den", kind: "maze-safe", multiplier: 1 };
  Common.core().PluginManager.emitCustomEvent("minigame:chance", find);
  const succeeds = Math.floor((Common.level(player, "THIEVING") + 1) * find.multiplier) - 1;
  const over = Common.randomInt(0, Common.DATA.mazeSafe.rollMax) > succeeds;
  if (over && Math.random() < 0.5) {
    const at = player.getLocation();
    const spikes = Common.showBriefly(null, Common.ids.floorSpikes, at, 10, 0, SAFE.shownTicks);
    Run.leave(player, { lead: Maze.hurtSteps(spikes, "mazeSafeSlip"), busyLater: true });
    return;
  }
  // The one drain that is not refused: at 0 Thieving there is nothing left to take.
  if (over) run.drain("THIEVING", Common.DATA.drains.mazeSafe);
  const { kitWeight, crateWeight } = Common.DATA.mazeSafe;
  const kit = Common.randomInt(1, kitWeight + crateWeight) <= kitWeight;
  Common.give(player, kit ? Common.itemIds.rogueKit : Common.itemIds.rogueCrate, 1);
  Common.spam(player, Common.message(kit ? "mazeSafeKit" : "mazeSafeCrate"));
  Common.showBriefly(object, Common.ids.safeOpen, object.getLocation(), object.getType(), object.getFace(), SAFE.shownTicks);
  Common.core().PluginManager.emitCustomEvent("rogues-den:maze-safe-cracked", { player });
  Run.leave(player, { lead: [{ anim: SAFE.animation }], hold: 0, busyLater: true });
}

function spawnLobbyTrap(player) {
  const core = Common.core();
  const at = player.getLocation().clone();
  const key = Common.keyOf(at);
  if (Common.floorTraps.has(key)) return;
  const object = new core.GameObject(Common.ids.floorSpikes, at, 10, 0, null);
  core.ObjectManager.register(object, true);
  Common.floorTraps.set(key, {
    object, id: Common.ids.floorSpikes, tile: [at.getX(), at.getY(), at.getZ()],
    armed: true, disarmedBy: null, temporary: true,
  });
  core.TaskManager.submit(new (class extends core.Task {
    constructor() { super(30); }
    execute() {
      this.stop();
      const trap = Common.floorTraps.get(key);
      if (trap?.temporary && core.ObjectManager) {
        core.ObjectManager.deregister(object, true);
        Common.floorTraps.delete(key);
      }
    }
  })());
}

function damage(player, amount) {
  const core = Common.core();
  player.addTickHit(player.decrementHealth(new core.HitDamage(amount, core.HitMask.RED)));
}

function lootLobbySafe(player) {
  const entry = Common.weighted(Common.DATA.lobbySafe.drops);
  const amount = Common.randomInt(entry.min, entry.max);
  if (!freeFor(player, entry.id, amount)) {
    player.sendMessage(Common.message("full"));
    return false;
  }
  Common.give(player, entry.id, amount);
  const name = Common.core().ItemDefinition.forId(entry.id)?.getName?.() ?? "coins";
  player.sendMessage(`You find ${amount} ${name}.`);
  return true;
}

function lobbyChance(player) {
  const level = Math.min(99, Math.max(50, Common.level(player, "THIEVING")));
  const stethoscope = Common.hasItem(player, Common.itemIds.stethoscope);
  const low = stethoscope ? Common.DATA.lobbySafe.success.stethoscopeLow : Common.DATA.lobbySafe.success.low;
  const high = stethoscope ? Common.DATA.lobbySafe.success.stethoscopeHigh : Common.DATA.lobbySafe.success.high;
  return low + (level - 50) * (high - low) / 49;
}

const SAFE_RANGE = 1;
/** The one Crack chain in flight per player; a second Crack or a new walk replaces/stops it. */
const attempts = new WeakMap();

/** Stops any chain the player already has, so retries never stack on repeated clicks. */
function cancelAttempt(player) {
  const attempt = attempts.get(player);
  if (!attempt) return;
  attempts.delete(player);
  attempt.task?.stop();
}

/** The clicked safe still stands where it was, and the player is still at it. */
function stillAtSafe(attempt) {
  const { player, object, objectId, location } = attempt;
  if (!player.isRegistered?.() || !object) return false;
  if (!Common.core().MapObjects.stillStands(player, objectId, location, object)) return false;
  return player.getLocation().isWithinDistance(location, SAFE_RANGE);
}

function scheduleRetry(attempt, tries) {
  const core = Common.core();
  const { player } = attempt;
  // Keyed by the player's index, the same key MovementQueue.walkToReset cancels: any new walk
  // (or another interaction) drops the pending retry.
  const task = new (class extends core.Task {
    constructor() { super(Common.DATA.lobbySafe.retryTicks, player.getIndex(), false); }
    execute() {
      this.stop();
      if (attempts.get(player) !== attempt) return;
      lobbyAttempt(attempt, tries - 1);
    }
  })();
  attempt.task = task;
  core.TaskManager.submit(task);
}

function lobbyAttempt(attempt, tries) {
  const { player } = attempt;
  if (attempts.get(player) !== attempt || !stillAtSafe(attempt)) {
    if (attempts.get(player) === attempt) attempts.delete(player);
    return;
  }
  // Content may make the safe likelier to open ("minigame:chance").
  const find = { player, minigame: "rogues-den", kind: "lobby-safe", multiplier: 1 };
  Common.core().PluginManager.emitCustomEvent("minigame:chance", find);
  const picked = { player, success: Math.random() < lobbyChance(player) * find.multiplier };
  Common.core().PluginManager.emitCustomEvent("thieving:roll", picked);
  if (picked.success) {
    attempts.delete(player);
    if (!lootLobbySafe(player)) return;
    player.getSkillManager().addExperience(Common.core().Skill.THIEVING, Common.DATA.lobbySafe.xp);
    player.sendMessage(Common.message("lobbySafeSuccess"));
    Common.core().PluginManager.emitCustomEvent("rogues-den:lobby-safe-cracked", { player });
    return;
  }
  if (Math.random() < Common.DATA.lobbySafe.trapChance || tries <= 1) {
    attempts.delete(player);
    player.sendMessage(Common.message("lobbySafeFail"));
    spawnLobbyTrap(player);
    damage(player, Common.randomInt(...Common.DATA.lobbySafe.damage));
    return;
  }
  scheduleRetry(attempt, tries);
}

function crackLobby(event) {
  const { player, object } = event;
  event.handled = true;
  if (Common.maxLevel(player, "THIEVING") < Common.DATA.lobbySafe.level) {
    player.sendMessage(Common.message("lobbySafeLevel"));
    return true;
  }
  cancelAttempt(player);
  if (!object?.getLocation) return true;
  const attempt = {
    player,
    object,
    objectId: object.getId(),
    location: object.getLocation().clone(),
    task: null,
  };
  attempts.set(player, attempt);
  player.sendMessage(Common.message("safeSearch"));
  lobbyAttempt(attempt, 3);
  return true;
}

module.exports = { crackMaze, crackLobby, spawnLobbyTrap };
