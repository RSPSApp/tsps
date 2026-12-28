"use strict";

/**
 * Iteration: permanent Deadman (world 345) only. What the client's own Deadman checks and its PvP overlay read:
 * - the world's Deadman bit in `map_flags_cached`, as at every login there (rsprox 241/911399: 536870913, with the members
 *   bit). It switches the overlay to the combat bracket (3-75, 76-85 or 86-126) in place of the Wilderness's level range;
 * - `deadman_protection_left`, the minutes of protection left: 720 at the start, 719 a minute later (241/911399);
 * - `deadman_inwilderness`, which goes with `inside_wilderness` every time (241/911426, 911427): without it the overlay's
 *   level row says "Deadman" in the Wilderness;
 * - the overlay on every tile, and which kind of ground it is with script 1137 at every change: 1 "Guarded" in a guarded town, with
 *   the crossed skull, 2 "No PvP" on Tutorial Island (241/911399 tick 8), 0 "Deadman" elsewhere (241/911426 ticks 146, 298, 427);
 * - `deadman_skullduration`, the skull's time left in half minutes (cache script 1182 prints it as m:30 or m:00).
 * Annihilation has no combat brackets of its own here yet, so its overlay keeps the Wilderness's range and none of this is sent.
 */
const { zoneAt } = require("./Safezones.DeadmanMode");

const MINUTE_MS = 60 * 1000;
/** deadman_protection_left is ten bits. */
const MAX_MINUTES = 1023;
const HALF_MINUTE_TICKS = 50;
/** deadman_skullduration is eight bits; the client prints a full one as "Ages!". */
const MAX_HALF_MINUTES = 255;
const SAFEZONE_SCRIPT = 1137; // deadman_safezone_transmit
const DEADMAN = 0;
const GUARDED = 1;
const NO_PVP = 2;

let api;
let varbits;
/** player -> the ground last sent */
const grounds = new WeakMap();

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

function groundOf(player) {
  const zone = zoneAt(player.getLocation());
  if (!zone) return DEADMAN;
  return zone.name === "Tutorial Island" ? NO_PVP : GUARDED;
}

/** The Wilderness plugin owns the overlay's widgets: they are up everywhere here, with the crossed skull where nobody can fight. */
function overlay(request) {
  if (!participant(request.player)) return;
  request.visible = true;
  request.levelRow = true;
  if (groundOf(request.player) !== DEADMAN) request.safe = true;
}

function process({ player }) {
  if (!participant(player)) return;
  send(player, varbits.protection, minutesLeft(player));
  send(player, varbits.skull, Math.min(MAX_HALF_MINUTES, Math.ceil(Math.max(0, player.getSkullTimer()) / HALF_MINUTE_TICKS)));
  const ground = groundOf(player);
  if (grounds.get(player) === ground) return;
  grounds.set(player, ground);
  api.emitCustomEvent("wilderness:overlay-changed", { player });
  player.getPacketSender().sendClientScript(SAFEZONE_SCRIPT, ground);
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
    skull: CacheDefinitions.getVarbitId("deadman_skullduration"),
    wilderness: CacheDefinitions.getVarbitId("deadman_inwilderness"),
  };
  api.onCustomEvent("world:map-flags", mapFlags);
  api.onCustomEvent("wilderness:state", wilderness);
  api.onCustomEvent("wilderness:overlay", overlay);
  api.onPlayerLogin(process);
  api.onPlayerProcess(process);
};
