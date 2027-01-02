"use strict";

/**
 * Getting to the Dagannoth Kings (see ../DagannothKings.plugin.js for behaviour and
 * sources).
 *
 * Cache (rev 241): the Kings' ladder is multiloc 3831; its "Kings' ladder" variants
 * offer Standard/Slayer/Peek (40417) and Standard/Slayer/Private/Peek (40418).
 * Captured: op2 (Slayer) walks to the task lair at (2900, 4385); op3 on the Private
 * variant is not implemented here. The Slayer lair needs a dagannoth task (Wiki) or a
 * relic's waiver (`slayer:task-waived`); the refusal line is ours, marked as such. Peek counts the public lair. The
 * Climb-up from the public and Slayer lairs lands east of the down ladder on the click tick.
 */
const Common = require("./Common.DagannothKings");
const Area = require("./Area.DagannothKings");
const Hud = require("./Hud.DagannothKings");

/** Only the ladder room's Kings' ladder takes players down; every other ladder is untouched. */
function isEntrance(event) {
  if (event?.objectId !== Common.LADDER_ID) return false;
  const at = event?.location;
  if (!at) return false;
  const [tileX, tileY] = Common.ENTRANCE_TILE;
  const dx = at.x - tileX;
  const dy = at.y - tileY;
  return dx * dx + dy * dy <= 10 * 10;
}

/** Only the lair exit ladders take players back up. */
function isExit(event) {
  if (event?.objectId !== Common.EXIT_LADDER_ID) return false;
  const at = event?.location;
  if (!at) return false;
  return Common.inEitherLair({ getX: () => at.x, getY: () => at.y, getZ: () => at.z ?? 0 });
}

/**
 * A league character carrying the echo orb is asked first ("echo-boss:entry"); otherwise straight
 * down. `allowed` is the entrance's own rule, asked again when the menu's No comes later.
 */
function climbDown(player, spawn, allowed = () => true) {
  const entry = { player, boss: "dagannoth-kings", enter: () => allowed() && player.moveTo(Common.location([...spawn])), handled: false };
  Common.api.emitCustomEvent("echo-boss:entry", entry);
  if (!entry.handled) entry.enter();
}

function goPublic({ player, location, objectId }) {
  if (!isEntrance({ location, objectId })) return false;
  climbDown(player, Common.PUBLIC_SPAWN);
  return true;
}

function taskName(player) {
  const request = { player, task: null };
  try {
    Common.api.emitCustomEvent("slayer:current-task", request);
  } catch {
    return "";
  }
  return String(request.task?.name ?? "").toLowerCase();
}

function goTask({ player, location, objectId }) {
  if (!isEntrance({ location, objectId })) return false;
  if (onDagannothTask(player)) climbDown(player, Common.TASK_SPAWN, () => onDagannothTask(player));
  return true;
}

function taskWaived(player) {
  const request = { player, waived: false };
  Common.api.emitCustomEvent("slayer:task-waived", request);
  return request.waived === true;
}

function onDagannothTask(player) {
  if (taskName(player).includes("dagannoth") || taskWaived(player)) return true;
  player.sendMessage("You need to be assigned dagannoths as a Slayer task to use the Slayer entrance.");
  return false;
}

function goPrivate({ player, location, objectId }) {
  if (!isEntrance({ location, objectId })) return false;
  player.sendMessage("Private Dagannoth Kings instances are not available yet.");
  return true;
}

function peekText(count) {
  if (count === 0) return "You peek down the ladder and see no adventurers inside.";
  if (count === 1) return "You peek down the ladder and see 1 adventurer inside.";
  return `You peek down the ladder and see ${count} adventurers inside.`;
}

function peek({ player, location, objectId }) {
  if (!isEntrance({ location, objectId })) return false;
  player.sendMessage(peekText(Area.playersInside().length));
  return true;
}

function climbOut({ player, location, objectId }) {
  if (!isExit({ location, objectId })) return false;
  Hud.hideForLeaver(player);
  // The Echo instance shares the public lair's cache ladder.
  const destination = player.getPrivateArea?.() ? Common.OUTSIDE_TILE : Common.EXIT_TILE;
  player.moveTo(Common.location([...destination]));
  return true;
}

function attach(api) {
  api.onObjectClick(Common.LADDER_ID, 1, goPublic);
  api.onObjectClick(Common.LADDER_ID, 2, goTask);
  api.onObjectClick(Common.LADDER_ID, 3, goPrivate);
  api.onObjectClick(Common.LADDER_ID, 4, peek);
  api.onObjectClick(Common.EXIT_LADDER_ID, 1, climbOut);
}

module.exports = { attach, goPublic, goTask, goPrivate, peek, peekText, climbOut, isEntrance, isExit };
