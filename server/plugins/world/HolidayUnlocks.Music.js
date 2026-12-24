"use strict";

/**
 * Holiday-event music tracks. Cache DB table 44 marks each track's unlock hint and, in column 10,
 * the event that awards it: 1 Easter, 2 Halloween, 3 Christmas. `data/music-holiday-tracks.json`
 * lists the same tracks, which the cape excludes from its non-holiday requirement.
 *
 * Wiki (Music): holiday music is unlocked by taking part in that holiday's event. The current
 * year's track unlocks where it plays (Christmas 2025's All the Trimmings in the Blue Moon Inn);
 * previous years' tracks unlock when the player completes the current event for that holiday.
 * So the event window alone unlocks nothing: login asks `events:completed` to backfill players who
 * already did it, and `events:completion-recorded` covers a completion as it happens.
 */

const COLUMN_NAME = 1;
const COLUMN_HINT = 2;
const COLUMN_TRACK_ID = 4;
const COLUMN_EVENT = 10;
const EVENT_TYPES = {
  "easter-2026": 1,
  "halloween-2024": 2,
  "halloween-2025": 2,
  "halloween-2026": 2,
  "christmas-2025": 3,
  "christmas-2026": 3,
};
/** The track the current event itself awards by playing it; completion gives earlier years. */
const CURRENT_TRACK_NAMES = {
  "christmas-2025": ["All the Trimmings"],
};

let core;
let api;
/** event type -> music track ids, from the music table. */
const tracks = new Map();
/** event key -> the current year's track ids, which completion does not unlock. */
const currentTracks = new Map();

function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  const table = core.CacheDefinitions.getDbTableId("music");
  const rows = core.CacheDefinitions.getDbTableRows(table);
  const names = new Map();
  for (const row of rows) {
    const trackId = row.int(COLUMN_TRACK_ID, -1);
    if (trackId < 0) continue;
    names.set(trackId, row.string(COLUMN_NAME) || row.string(0));
    const type = row.int(COLUMN_EVENT, 0);
    if (!type || !/event/i.test(row.string(COLUMN_HINT))) continue;
    if (!tracks.has(type)) tracks.set(type, []);
    tracks.get(type).push(trackId);
  }
  for (const [key, wanted] of Object.entries(CURRENT_TRACK_NAMES)) {
    currentTracks.set(key, new Set(
      [...names].filter(([, name]) => wanted.includes(name)).map(([trackId]) => trackId),
    ));
  }
}

function tracksFor(type) {
  return [...(tracks.get(type) ?? [])];
}

/** Unlock one event's tracks for a player; the music plugin skips ones already unlocked. */
function unlockFor(player, type, { silent = false, exclude = null } = {}) {
  for (const trackId of tracksFor(type)) {
    if (exclude?.has(trackId)) continue;
    api.emitCustomEvent("music:unlock-track", { player, trackId, silent });
  }
}

/** The previous years' tracks of a holiday whose current event the player has completed. */
function unlockCompleted(player, key, silent = false) {
  const type = EVENT_TYPES[key];
  if (!player || !type) return;
  unlockFor(player, type, { silent, exclude: currentTracks.get(key) });
}

function onLogin({ player }) {
  if (!player) return;
  for (const key of Object.keys(EVENT_TYPES)) {
    const request = { player, completion: key, completed: false };
    api.emitCustomEvent("events:completed", request);
    if (request.completed) unlockCompleted(player, key, true);
  }
}

function onCompletionRecorded(event) {
  if (!event || !EVENT_TYPES[event.completion]) return;
  unlockCompleted(event.player, event.completion);
}

function attachHolidayUnlocks(pluginApi) {
  init(pluginApi);
  api.onCustomEvent("events:completion-recorded", onCompletionRecorded);
}

module.exports = {
  attachHolidayUnlocks, init, tracksFor, unlockFor, unlockCompleted, onLogin, onCompletionRecorded,
  EVENT_TYPES, CURRENT_TRACK_NAMES,
};
