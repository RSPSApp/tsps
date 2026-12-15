"use strict";

// What every skilling step shares. A step is one part of a routine the bots' brain runs
// (data/definitions/bot-activities.json: chop, then drop or bank). It reads the game through
// sdk.server and acts through the bot's own clicks (sdk.server.client), as the PvP engine does;
// the bot itself is a handle.

const { server, randomInRange } = require("../pvp/Game.BotScripts");
const { handleOf } = require("../../../player-sdk/Handles.PlayerSdk");

/** The routine step's bot, as a handle (the brain hands over the player). */
function botOf(ctx) {
  return handleOf(ctx.player);
}

/** The clicks the bot sends: its own immediate client SDK. */
function clicks(bot) {
  return server().client(bot);
}

// A step is shared by every bot running its routine, so each bot's data (its target, its
// cooldowns) is kept per step and per bot.
const STATE_BY_STEP = new WeakMap();
function stepState(step, bot, create) {
  let byBot = STATE_BY_STEP.get(step);
  if (!byBot) STATE_BY_STEP.set(step, (byBot = new WeakMap()));
  let state = byBot.get(bot);
  if (!state) byBot.set(bot, (state = create()));
  return state;
}

/**
 * How long (ms) the bot has stood on the same tile: 0 on the tick it moves. Keeps its
 * bookkeeping in `state` (lastPosition, stillSince).
 */
function stationaryFor(state, bot, nowMs) {
  const at = server().location(bot);
  const position = at ? `${at.x},${at.y},${at.z}` : null;
  if (position !== state.lastPosition) {
    state.lastPosition = position;
    state.stillSince = 0;
  } else if (!state.stillSince) {
    state.stillSince = nowMs;
  }
  return state.stillSince ? nowMs - state.stillSince : 0;
}

const chebyshev = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

/** How many of an item the bot holds. */
function amountOf(bot, itemId) {
  return server().itemAmount(bot, itemId);
}

/** The first inventory slot holding the item, or -1. */
function slotOf(bot, itemId) {
  return server().inventorySlot(bot, itemId);
}

/** Whether every inventory slot is taken. */
function inventoryFull(bot) {
  return server().inventoryFull(bot);
}

/** Whether the bot is walking: steps queued, or a movement request not yet dispatched. */
function walking(bot) {
  const S = server();
  return S.walkQueueSize(bot) > 0 || !!S.pendingMove(bot);
}

/** The farthest a player clicks to walk in one go (the minimap's reach); a longer way is several clicks. */
const WALK_CLICK_RANGE = 14;

/**
 * Walks toward a tile on the bot's floor the way a player does: one map click, at most WALK_CLICK_RANGE tiles along the
 * way (the server finds the path). False when the tile is on another floor (stairs are the caller's to climb).
 */
function walkToward(bot, x, y, z) {
  const loc = server().location(bot);
  if (z !== undefined && z !== loc.z) return false;
  const dx = x - loc.x;
  const dy = y - loc.y;
  const far = Math.max(Math.abs(dx), Math.abs(dy));
  const scale = far > WALK_CLICK_RANGE ? WALK_CLICK_RANGE / far : 1;
  clicks(bot).sendWalk(loc.x + Math.round(dx * scale), loc.y + Math.round(dy * scale));
  return true;
}

const objectKey = (object) => `${object.id}:${object.x}:${object.y}:${object.z}`;

module.exports = {
  server, randomInRange, botOf, clicks, stepState, stationaryFor, chebyshev, amountOf, slotOf, inventoryFull, walking, walkToward, objectKey,
};
