"use strict";

/**
 * Holiday-event music tracks. Cache DB table 44 marks each track's unlock hint and, in column 10,
 * the event that awards it: 1 Easter, 2 Halloween, 3 Christmas. `data/music-holiday-tracks.json`
 * lists the same tracks, which the cape excludes from its non-holiday requirement.
 *
 * Live unlocks these when the track plays during an event. This server has event windows but no
 * recording of every play, so the floor is the event itself: a player who is online when the
 * window opens, or who logs in inside it, unlocks that event's tracks. The event module owns the
 * window (`events:status`, `events:active`).
 */

const COLUMN_HINT = 2;
const COLUMN_EVENT = 10;
const EVENT_TYPES = {
  "easter-2026": 1,
  "halloween-2025": 2,
  "christmas-2025": 3,
};

let core;
let api;
/** event type -> cache track ids, from the music table. */
const tracks = new Map();

function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  const table = core.CacheDefinitions.getDbTableId("music");
  for (const row of core.CacheDefinitions.getDbTableRows(table)) {
    const hint = row.string(COLUMN_HINT);
    const type = row.int(COLUMN_EVENT, 0);
    if (!type || !/event/i.test(hint)) continue;
    if (!tracks.has(type)) tracks.set(type, []);
    tracks.get(type).push(row.id);
  }
}

function tracksFor(type) {
  return [...(tracks.get(type) ?? [])];
}

/** Unlock one event's tracks for a player; the music plugin skips ones already unlocked. */
function unlockFor(player, type, silent = false) {
  for (const trackId of tracksFor(type)) {
    api.emitCustomEvent("music:unlock-track", { player, trackId, silent });
  }
}

function onLogin({ player }) {
  if (!player) return;
  for (const [key, type] of Object.entries(EVENT_TYPES)) {
    const status = { key, active: false };
    api.emitCustomEvent("events:status", status);
    if (status.active) unlockFor(player, type);
  }
}

function onEventActive(event) {
  if (!event?.active) return;
  const type = EVENT_TYPES[event.key];
  if (!type) return;
  for (const player of core.World.getPlayers()) unlockFor(player, type);
}

function attachHolidayUnlocks(pluginApi) {
  init(pluginApi);
  api.onPlayerLogin(onLogin);
  api.onCustomEvent("events:active", onEventActive);
}

module.exports = { attachHolidayUnlocks, init, tracksFor, unlockFor, onLogin, onEventActive, EVENT_TYPES };
