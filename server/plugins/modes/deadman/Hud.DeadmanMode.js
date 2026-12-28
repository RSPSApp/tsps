"use strict";

/**
 * Iteration: permanent Deadman (world 345) only. What the client's own Deadman checks and its PvP overlay read:
 * - the world's Deadman bit in `map_flags_cached`, as at every login there (rsprox 241/911399: 536870913, with the members
 *   bit). It switches the overlay to the combat bracket (3-75, 76-85 or 86-126) in place of the Wilderness's level range;
 * - `deadman_protection_left`, the minutes of protection left: 720 at the start, 719 a minute later (241/911399);
 * - `deadman_inwilderness`, which goes with `inside_wilderness` every time (241/911426, 911427): without it the overlay's
 *   level row says "Deadman" in the Wilderness.
 * Annihilation has no combat brackets of its own here yet, so its overlay keeps the Wilderness's range and none of this is sent.
 */
const MINUTE_MS = 60 * 1000;
/** deadman_protection_left is ten bits. */
const MAX_MINUTES = 1023;

let api;
let varbits;

function participant(player) {
  return player?.getProfile?.() === "deadman";
}

function mapFlags(request) {
  if (participant(request?.player)) request.flags |= api.core.GameConstants.WORLD_TYPE.flags;
}

function minutesLeft(player) {
  const query = { player, remainingMilliseconds: 0 };
  api.emitCustomEvent("deadman:protection", query);
  return Math.min(MAX_MINUTES, Math.ceil(query.remainingMilliseconds / MINUTE_MS));
}

function send(player, id, value) {
  const sender = player.getPacketSender();
  if (sender.getVarbit(id) !== value) sender.sendVarbit(id, value);
}

function protection({ player }) {
  if (participant(player)) send(player, varbits.protection, minutesLeft(player));
}

function wilderness({ player, inWilderness }) {
  if (participant(player)) send(player, varbits.wilderness, inWilderness ? 1 : 0);
}

module.exports = function attach(pluginApi) {
  if (pluginApi.getPluginConfig("DeadmanMode:enabled", false) !== true) return;
  api = pluginApi;
  const { CacheDefinitions } = api.core;
  varbits = {
    protection: CacheDefinitions.getVarbitId("deadman_protection_left"),
    wilderness: CacheDefinitions.getVarbitId("deadman_inwilderness"),
  };
  api.onCustomEvent("world:map-flags", mapFlags);
  api.onCustomEvent("wilderness:state", wilderness);
  api.onPlayerLogin(protection);
  api.onPlayerProcess(protection);
};
