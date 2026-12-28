"use strict";

const data = require("./Data.BarbarianAssault");
const Match = require("./Match.BarbarianAssault");
const Entering = require("../../combat/EnteringInCombat");
const HiddenPets = require("../../npcs/pets/Hidden.Pets");

const START_TASK_KEY = "barbarian-assault:start";
/** This minigame's name to the Grouping plugin ("grouping:activity"). */
const GROUPING_ACTIVITY = "Barbarian Assault";
/**
 * The team being formed, in joining order. canAdd keeps it to one team, so the team that starts is
 * this whole queue: queued group-mates always play together and there is no choice of who goes.
 */
const queue = [];
let api = null;
let core = null;
let startTask = null;
/** The countdown has run out: the game starts on this tick, once those who log out on it are gone. */
let due = false;
let levelPromptHandler = null;

function setLevelPromptHandler(handler) {
  levelPromptHandler = handler;
}

function roleCount(role) {
  return queue.filter((entry) => entry.role === role).length;
}

function inQueue(player) {
  return queue.some((entry) => entry.player === player);
}

function entryFor(player) {
  return queue.find((entry) => entry.player === player) ?? null;
}

function canAdd(role) {
  if (roleCount(role) >= data.ROLE_CAPACITY) return false;
  const after = queue.length + 1;
  const counts = Object.fromEntries(data.ROLES.map((key) => [key, roleCount(key) + (key === role ? 1 : 0)]));
  const missing = data.ROLES.filter((key) => counts[key] === 0).length;
  const left = data.TEAM_SIZE - after;
  return left >= missing;
}

function availableRoles() {
  return data.ROLES.filter((role) => canAdd(role));
}

/** On the surface around Commander Connad, and not in an instance. */
function atLobby(player) {
  const at = player.getLocation();
  const { minX, maxX, minY, maxY, z } = data.LOBBY_BOUNDS;
  return at.getX() >= minX && at.getX() <= maxX && at.getY() >= minY && at.getY() <= maxY && at.getZ() === z
    && !player.getPrivateArea?.();
}

/** Whether they are still on their way into a game: at the Outpost, and neither logging out nor held here without a connection. */
function stays(player) {
  return atLobby(player) && !player.isQueuedToLeave?.();
}

/** Still here to play: a teleport or a death that has begun ends elsewhere. */
function canStart(player) {
  return stays(player) && !player.isTeleportingReturn?.() && !player.isDyingReturn?.();
}

/** Tells a player whose pet can't come in; asked as they join and again as the game starts. */
function refusedForPet(player) {
  if (!HiddenPets.refuses(api, player) && !HiddenPets.carried(api, player)) return false;
  player.sendMessage(Match.FOLLOWER_LINE);
  return true;
}

function removeFromQueue(player) {
  const index = queue.findIndex((entry) => entry.player === player);
  if (index === -1) return false;
  queue.splice(index, 1);
  if (startTask) tellWaiting();
  cancelCountdown();
  return true;
}

function tellWaiting() {
  for (const entry of queue) entry.player.sendMessage("A player has left your team. The game waits for another.");
}

function cancelCountdown() {
  if (startTask?.isRunning?.()) startTask.stop();
  core?.TaskManager?.cancelTasks?.(START_TASK_KEY);
  startTask = null;
  due = false;
}

function startCountdown() {
  if (startTask || queue.length < data.TEAM_SIZE) return;
  if (!data.ROLES.every((role) => roleCount(role) > 0)) return;
  startTask = new core.CountdownTask(START_TASK_KEY, Math.ceil(data.START_COUNTDOWN_SECONDS / 0.6), () => { due = true; });
  core.TaskManager.submit(startTask);
  for (const entry of queue) {
    entry.player.sendMessage(`Your team is ready. The game starts in ${data.START_COUNTDOWN_SECONDS} seconds.`);
  }
}

/** Each member's own turn, after the tick's logouts: who has left the Outpost leaves the team, and a due game starts. */
function turn({ player }) {
  if (!inQueue(player)) return;
  if (!stays(player)) leave(player);
  else if (due) launch();
}

function launch() {
  cancelCountdown();
  const gone = queue.map((entry) => entry.player).filter((player) => !canStart(player) || refusedForPet(player) || Entering.refused(player));
  for (const player of gone) leave(player);
  if (gone.length > 0) tellWaiting();
  if (queue.length < data.TEAM_SIZE || !data.ROLES.every((role) => roleCount(role) > 0)) return;
  const team = queue.splice(0, data.TEAM_SIZE).map((entry) => [entry.player, entry.role]);
  try {
    return Match.createMatch(api, team, (finished) => {
      // The match owns the return-to-surface message; the lobby only forgets it.
    });
  } catch (error) {
    for (const [player] of team) player.sendMessage("The game could not start. Speak to Commander Connad to try again.");
    return null;
  }
}

function join(player, role) {
  if (Match.matchFor(player)) {
    player.sendMessage("You are already in a game of Barbarian Assault.");
    return false;
  }
  if (inQueue(player)) {
    player.sendMessage("You are already on a team.");
    return false;
  }
  if (!atLobby(player)) {
    player.sendMessage("You need to be at the Barbarian Outpost to join a team.");
    return false;
  }
  if (!data.ROLE_LABEL[role]) return false;
  if (refusedForPet(player) || Entering.refused(player)) return false;
  if (!canAdd(role)) {
    player.sendMessage(roleCount(role) >= data.ROLE_CAPACITY
      ? `There is no room for another ${data.ROLE_LABEL[role]}.`
      : "That role would leave the team unable to fill every role.");
    return false;
  }
  queue.push({ player, role });
  player.sendMessage(`You join the team as ${data.ROLE_LABEL[role]} (${queue.length}/${data.TEAM_SIZE}).`);
  if (queue.length === data.TEAM_SIZE) startCountdown();
  return true;
}

function leave(player) {
  if (!removeFromQueue(player)) {
    player.sendMessage("You are not on a team.");
    return false;
  }
  player.sendMessage("You leave the team.");
  return true;
}

function status(player) {
  const entry = entryFor(player);
  if (!entry) {
    player.sendMessage(`You are not on a team. ${data.TEAM_SIZE - queue.length} slot${data.TEAM_SIZE - queue.length === 1 ? "" : "s"} remain.`);
    return;
  }
  const counts = data.ROLES.map((role) => `${data.ROLE_LABEL[role]} ${roleCount(role)}`).join(", ");
  player.sendMessage(`Your role: ${data.ROLE_LABEL[entry.role]}. Team: ${queue.length}/${data.TEAM_SIZE} (${counts}).`);
}

function rolePrompt(player) {
  if (inQueue(player)) {
    api.sendMultiChatboxPrompt(
      player,
      "Commander Connad: you are already on a team.",
      "Leave team", () => leave(player),
      "Level up a role", () => levelPromptHandler?.(player),
      "Team status", () => status(player),
    );
    return;
  }
  const options = [];
  for (const role of data.ROLES) {
    const full = !canAdd(role);
    options.push(`${data.ROLE_LABEL[role]} (${roleCount(role)}/${data.ROLE_CAPACITY})${full ? " - unavailable" : ""}`, () => {
      if (full) {
        player.sendMessage(`The ${data.ROLE_LABEL[role]} role is not available.`);
        rolePrompt(player);
        return;
      }
      join(player, role);
    });
  }
  options.push("Level up a role", () => levelPromptHandler?.(player));
  api.sendMultiChatboxPrompt(player, "Commander Connad: choose your role.", ...options);
}

function talkToCommander({ player }) {
  if (Match.matchFor(player)) {
    player.sendMessage("Finish the wave before choosing a new role, soldier.");
    return;
  }
  rolePrompt(player);
}

function climbDown({ player }) {
  if (Match.matchFor(player)) {
    player.sendMessage("You are already in the arena.");
    return;
  }
  if (!inQueue(player)) {
    player.sendMessage("Speak to Commander Connad to choose a role before you climb down.");
    rolePrompt(player);
    return;
  }
  if (queue.length >= data.TEAM_SIZE) {
    startCountdown();
    return;
  }
  status(player);
  rolePrompt(player);
}

function logout({ player }) {
  removeFromQueue(player);
}

/** Tells the Grouping plugin how many players a team takes. */
function announceToGrouping() {
  api.emitCustomEvent("grouping:activity", { name: GROUPING_ACTIVITY, maxSize: data.TEAM_SIZE });
}

function attach(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  pluginApi.onPlayerProcess?.(turn);
  pluginApi.onServerStartup?.(announceToGrouping);
  pluginApi.onPlayerLogout?.(logout);
  pluginApi.onPlayerDisconnect?.(logout);
}

module.exports = {
  attach, rolePrompt, join, leave, status, climbDown, talkToCommander,
  setLevelPromptHandler,
  queue, roleCount, inQueue, canAdd, startCountdown, cancelCountdown,
};
