"use strict";

// Minigame bots are PlayerScripts bots. A minigame that fills its games with bots logs them in on its
// player script through PlayerScripts' control (the same control ::sbots, the agent MCP and the panel
// use, so its bots show there and can be stopped there), and tells each bot what to do when its
// script asks (`<game>:bot-turn`; see plugins/player-scripts/scripts/minigames/Minigame.PlayerScripts.js
// for the orders). It never moves, equips or fights for a bot itself: the bot's script does, with
// a player's clicks.

const CONTROL_EVENT = "player-scripts:control";

/** A PlayerScripts control action; throws if PlayerScripts is not running or refuses. */
function control(api, action, args = {}) {
  const event = { action, ...args };
  api.emitCustomEvent(CONTROL_EVENT, event);
  if (event.error) throw new Error(event.error);
  if (event.result === undefined) throw new Error("PlayerScripts is not running");
  return event.result;
}

function tileOf(at) {
  if (!at) return null;
  if (typeof at.getX === "function") return { x: at.getX(), y: at.getY(), z: at.getZ() };
  if (Array.isArray(at)) return { x: at[0], y: at[1], z: at[2] ?? 0 };
  return { x: at.x, y: at.y, z: at.z ?? 0 };
}

/**
 * Logs one bot in on `script` at `at` (a Location, [x, y, z] or { x, y, z }), named `name` (or
 * a free name from `prefix`). Returns its username, or null when no bot could log in (PlayerScripts off, no free name, a blocked tile).
 */
function deployBot(api, { script, at, params = {}, name = null, prefix = "Bot", setup = null, source }) {
  try {
    const result = control(api, "deploy", {
      script, params, count: 1, location: tileOf(at), names: name ? [name] : undefined, prefix, setup, source: source ?? script,
      activity: source, // the game's id (castle-wars, ...), as the world's bot settings name it
    });
    return result.spawned?.[0] ?? null;
  } catch (error) {
    api.log?.("minigame_bot_deploy_failed", { script, error: error.message });
    return null;
  }
}

/**
 * deployBot, returning the bot's player: it is in the world's add queue until the next tick, so a
 * unit that marks or seats its bots at once (a roster, a team) has it straight away. Null if none.
 */
function deployBotPlayer(api, options) {
  const name = deployBot(api, options);
  if (!name) return null;
  const core = api.core;
  const queued = core.World.getAddPlayerQueue?.() ?? [];
  return queued.find((player) => player.getUsername() === name) ?? core.World.getPlayerByName?.(name) ?? null;
}

/** Logs a bot out (it is a PlayerScripts bot no more). */
function removeBot(api, username) {
  try {
    control(api, "remove", { username });
    return true;
  } catch {
    return false;
  }
}

/**
 * Answers `<game>:bot-turn`: `decide(player, ask)` returns an order, a list of orders, or nothing
 * (the bot waits). `ask` has the bot's script params and the time.
 */
function onBotTurn(api, game, decide) {
  api.onCustomEvent(`${game}:bot-turn`, (ask) => {
    if (!ask?.bot) return;
    const answer = decide(ask.bot, ask);
    if (Array.isArray(answer)) ask.orders = answer;
    else if (answer) ask.order = answer;
  });
}

/** Whether a player is a server bot (a PlayerScripts bot). */
function isServerBot(player) {
  return player?.isPlayerBot?.() === true;
}

module.exports = { control, deployBot, deployBotPlayer, removeBot, onBotTurn, isServerBot, tileOf, CONTROL_EVENT };
