"use strict";

/**
 * The barrier between the lobby and the game: Pass, Peek, Quick-pass and Visual-effects.
 *
 * rsprox captures:
 * - Quick-pass from the lobby steps the player two tiles through, sets `gotr_is_playing` (and the
 *   game id while a game runs) and opens the HUD; from inside it steps them back out and clears
 *   the game's varbits and items. Players can join a game in progress.
 * - The step is a two-tile walk update, never a teleport, on the click's tick from beside the
 *   barrier (or two ticks after arriving there, the arrive delay), with no facing sent with it.
 * - From the rift's close until the Portal Guardians close theirs, the way in is refused: "It
 *   looks like the adventurers within are just finishing up. You must wait until they are done to join."
 * - Peek: "Creatures from the Abyss are coming through the rift. There were lots of adventurers
 *   inside when it opened. Great Guardian power: 21%" mid-game and "The adventurers within are
 *   recovering from guarding the rift. There were lots of adventurers inside when the rift
 *   opened." after it (Leagues recordings add "The rift is wide open. Creatures are flooding
 *   through from the Abyss!" and "The rift was successfully closed.", with the number of players).
 * Wiki: Temple of the Eye and 27 Runecraft are needed to play.
 * - Pass differs from Quick-pass only on the way out: it first asks "Are you sure you want to
 *   leave?" ("Yes." / "No.") and steps through after the Yes (e.g. rsprox 242/911803, 243/922926).
 */

const ArriveDelay = require("../../objects/ArriveDelay");
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
const Shared = require("./Shared.GuardiansOfTheRift");
const Game = require("./Game.GuardiansOfTheRift");
const Records = require("./Records.GuardiansOfTheRift");

/** Peek says "lots of adventurers" on a busy world; the captured worlds had hundreds. */
const LOTS_OF_ADVENTURERS = 50;

function adventurers(count) {
  if (count >= LOTS_OF_ADVENTURERS) return "lots of adventurers";
  return count === 1 ? "1 adventurer" : `${count} adventurers`;
}

function insideBarrier(player) {
  return player.getLocation().getY() > Shared.BARRIER.y;
}

/** The open "leave?" question of each player; crossing by any other way drops it. */
const asked = new WeakMap();

/** Two tiles straight through the barrier, at walking speed. */
function cross(player, north) {
  const location = player.getLocation();
  const x = Math.max(Shared.BARRIER.minX, Math.min(Shared.BARRIER.maxX, location.getX()));
  asked.delete(player);
  // The click turned them to the barrier's west end; unsent, so they end facing the way they walked.
  player.setPositionToFace(null);
  // The wait keeps them busy and still for the rest of the tick, as the teleport did: nothing else
  // read on it adds steps to the walk or passes again.
  ObstacleRunner.run({ player }, [
    { walk: [[x, Shared.BARRIER.y + (north ? 1 : -1)]], tilesPerTick: 2, traversalType: 1, arrive: true },
    { wait: 1 },
  ], { keepAnimation: true }); // nothing played, so nothing to reset: live sends no animation
}

/** Why this player can't come in, or null. */
function refusal(player) {
  if (!Shared.questComplete(player)) return "You need to complete Temple of the Eye to help guard the rift.";
  if (Shared.runecraftLevel(player) < Shared.REQUIRED_RUNECRAFT) {
    return `You need a Runecraft level of at least ${Shared.REQUIRED_RUNECRAFT} to help guard the rift.`;
  }
  const phase = Game.phase();
  if (phase === Game.PHASE.CHARGED || phase === Game.PHASE.CLOSING) {
    return "It looks like the adventurers within are just finishing up. You must wait until they are done to join.";
  }
  return null;
}

/**
 * Capture 1840: the barrier becomes gotr_barrier_noentry when the rift closes and goes back when
 * the Portal Guardians close theirs.
 */
function setBarrierLoc(name) {
  const { GameObject, ObjectManager } = Shared.core();
  if (shownBarrier) ObjectManager.deregister(shownBarrier, true);
  shownBarrier = new GameObject(Shared.loc(name), Shared.location({ x: 3613, y: 9483 }), 10, 0, null);
  ObjectManager.register(shownBarrier, true);
}

function gameEnded() {
  setBarrierLoc(Shared.LOC.BARRIER_FINISHING);
}

function riftsClosed() {
  setBarrierLoc(Shared.LOC.BARRIER);
}

let shownBarrier = null;

const BARRIERS = [Shared.LOC.BARRIER, Shared.LOC.BARRIER_CLOSED, Shared.LOC.BARRIER_FINISHING];

function leave(player) {
  cross(player, false);
  Game.leave(player);
}

/**
 * The question Pass asks on the way out. The Yes counts only while nothing has changed: the player
 * alive on the same tile, not through the barrier since, and still in the game if they were.
 */
function askToLeave(player) {
  const question = {};
  const tile = player.getLocation().clone();
  const area = player.getPrivateArea();
  const playing = Game.isPlaying(player);
  asked.set(player, question);
  Shared.options(player, "Are you sure you want to leave?",
    "Yes.", () => {
      if (asked.get(player) !== question || ObstacleRunner.isBusy(player) || !player.isRegistered()
        || player.isDyingReturn() || player.getHitpoints() <= 0 || Game.isPlaying(player) !== playing
        || player.getPrivateArea() !== area || !player.getLocation().equals(tile)) return;
      leave(player);
    },
    "No.");
}

/** Pass, and Quick-pass which never asks. */
function pass({ player, objectId }, ask = true) {
  if (!Shared.isLoc(objectId, ...BARRIERS)) return false;
  if (ObstacleRunner.isBusy(player)) return true;
  ArriveDelay.afterArrival(Shared.core(), player, () => goThrough(player, ask));
  return true;
}

/** What they do once the player stands at the barrier: out, or in if they may. */
function goThrough(player, ask) {
  if (insideBarrier(player)) {
    if (ask) askToLeave(player);
    else leave(player);
    return;
  }
  const reason = refusal(player);
  if (reason) {
    Shared.statement(player, reason);
    return;
  }
  cross(player, true);
  Game.join(player);
}

function peek({ player, objectId }) {
  if (!Shared.isLoc(objectId, ...BARRIERS)) return false;
  const phase = Game.phase();
  const inside = adventurers(Game.startingPlayers());
  let text;
  if (phase === Game.PHASE.PREPARE || phase === Game.PHASE.ATTACK) {
    const opening = Game._game.surged
      ? "The rift is wide open. Creatures are flooding through from the Abyss!"
      : "Creatures from the Abyss are coming through the rift.";
    text = `${opening} There were ${inside} inside when it opened. Great Guardian power: ${Game.powerPercent()}%`;
  } else if (phase === Game.PHASE.CHARGED) {
    text = `The rift was successfully closed. There were ${inside} inside when it opened.`;
  } else {
    text = `The adventurers within are recovering from guarding the rift. There were ${inside} inside when the rift opened.`;
  }
  Shared.statement(player, text);
  return true;
}

/** gotr_colourful_fade_disabled: the Portal Guardians' full-screen colour fade. */
function visualEffects({ player, objectId }) {
  if (!Shared.isLoc(objectId, ...BARRIERS)) return false;
  const disabled = Records.setting(player, "gotr_colourful_fade_disabled") === 1;
  const preference = disabled ? "to not see" : "to see";
  Shared.options(player, `Your current preference is ${preference} colourful full screen effects.`,
    "Enable them.", () => Records.setSetting(player, "gotr_colourful_fade_disabled", 0),
    "Disable them.", () => Records.setSetting(player, "gotr_colourful_fade_disabled", 1));
  return true;
}

module.exports = {
  attach(api) {
    ObstacleRunner.init(api);
    ArriveDelay.ignoreInputWhenDue(api);
    Game.on("ended", gameEnded);
    Game.on("rifts-closed", riftsClosed);
    api.onObjectInteraction("Barrier", {
      Pass: (event) => pass(event),
      Peek: peek,
      "Quick-pass": (event) => pass(event, false),
      "Visual-effects": visualEffects,
    });
  },
};
