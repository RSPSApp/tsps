"use strict";

/**
 * The monks check whoever arrives on Entrana (Wiki: Entrana; Monk (Entrana)): a player who comes out of the Law
 * Altar, logs in there or is otherwise set down on the island with an item the monks forbid meets a monk, is knocked
 * out and wakes aboard the ferry at Port Sarim with everything they carried. Nothing is checked again until they
 * leave the island and come back, so an item made there is only noticed on the next arrival or login.
 *
 * The words, the monk and where the player wakes are the Wiki's; no recording shows it, so the timing, the
 * animations and the fade are ours.
 */
const { onIsland, withinEntrana } = require("./Bounds.Entrana");

const MONK = 1171;
const FERRY = [3048, 3231, 1];
const LINES = { monk: "Hey, get that stuff off our island!", waking: "Urrrrrgh!", after: "Honestly, people these days." };
const PUNCH = 422;
const FALL = 838; // human_unconscious
const GET_UP = 534; // human_getup
/** Ticks from the monk's line. */
const TICKS = { punch: 2, wake: 5, over: 8 };
const FADE_UID = (161 << 16) | 1;
const FADE_OVERLAY = 174;
const FADE_SCRIPT = 948;
const BESIDE = [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]];

/** `forbidden(player)`: whether the monks object to something the player has with them. */
function attach(api, forbidden) {
  const { Animation, CountdownTask, Location, RegionManager, TaskManager } = api.core;
  /** Players whose arrival has been checked, until they leave the island. */
  const checked = new WeakSet();
  /** Players still at the welcome screen -> where they stand: they arrive when they enter the game. */
  const greeted = new WeakMap();
  /** player -> the monk who is seeing them off. */
  const expelled = new Map();

  function fade(player, out) {
    player.getPacketSender().sendSubInterface(FADE_UID, FADE_OVERLAY, 1, {
      postScripts: [{ scriptId: FADE_SCRIPT, args: out ? [0, 255, 0, 0, 50] : [0, 0, 0, 255, 50] }],
    });
  }

  function spawnMonk(player) {
    const at = player.getLocation();
    const tiles = BESIDE.map(([dx, dy]) => new Location(at.getX() + dx, at.getY() + dy, at.getZ()));
    const tile = tiles.find((candidate) => !RegionManager.blocked(candidate, null)) ?? at;
    const monk = api.spawnNpc({ id: MONK, x: tile.getX(), y: tile.getY(), z: tile.getZ(), wanderRadius: 0 });
    monk?.setPositionToFace(at.clone());
    return monk;
  }

  /** Lets the player go; with `wake`, aboard the ferry. */
  function finish(player, wake) {
    const { hold } = expelled.get(player);
    expelled.delete(player);
    // Never a hold something else has taken since.
    const movement = player.getMovementQueue();
    if (movement.getBlockMovementGeneration() === hold) movement.setBlockMovement(false);
    if (wake) player.moveTo(new Location(...FERRY));
  }

  function expel(player) {
    const state = { monk: spawnMonk(player) };
    expelled.set(player, state);
    state.hold = player.getMovementQueue().reset().setBlockMovement(true).getBlockMovementGeneration();
    player.getDialogueManager().reset();
    player.getPacketSender().sendInterfaceRemoval();
    state.monk?.forceChat(LINES.monk);
    // Not the player's own tasks: the monk leaves even if they log out.
    const at = (tick, action) => TaskManager.submit(new CountdownTask(state, tick, action));
    const still = () => {
      if (expelled.get(player) !== state) return false;
      if (withinEntrana(player) && player.getHitpoints() > 0) return true;
      // Gone another way (a death or a teleport already under way).
      finish(player, false);
      player.getPacketSender().closeSubInterface(FADE_UID);
      return false;
    };
    at(TICKS.punch, () => {
      if (!still()) return;
      state.monk?.performAnimation(new Animation(PUNCH));
      player.performAnimation(new Animation(FALL));
      fade(player, true);
    });
    at(TICKS.wake, () => {
      if (!still()) return;
      finish(player, true);
      state.woke = true;
      player.performAnimation(new Animation(GET_UP));
      player.forceChat(LINES.waking);
      fade(player, false);
      state.monk?.forceChat(LINES.after);
    });
    at(TICKS.over, () => {
      if (state.monk) api.removeNpc(state.monk);
      if (state.woke && player.isRegistered() && !expelled.has(player)) player.getPacketSender().closeSubInterface(FADE_UID);
    });
  }

  api.onPlayerProcess(({ player }) => {
    if (!onIsland(player)) {
      checked.delete(player);
      return;
    }
    if (checked.has(player) || greeted.get(player)?.equals(player.getLocation()) || player.getHitpoints() <= 0) return;
    checked.add(player);
    if (forbidden(player)) expel(player);
  });
  api.onCustomEvent("welcome-screen:shown", ({ player }) => greeted.set(player, player.getLocation().clone()));
  api.onCustomEvent("gameframe:ready", ({ player }) => greeted.delete(player));
  // Logging out part-way: the save is where they were about to wake.
  api.onPlayerLogout(({ player }) => {
    if (expelled.has(player)) finish(player, true);
  });
}

module.exports = { attach, FERRY, LINES };
