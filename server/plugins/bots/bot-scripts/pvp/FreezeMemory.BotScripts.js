"use strict";

// What a player knows of an opponent's freeze: it sees them frozen (the ice, the stuck feet), and the game's rules say
// how long a freeze lasts and that a thawed player cannot be frozen again for a few ticks. A client does not read the
// opponent's timers, so this remembers what it saw: when they froze, when they thawed.

const { server } = require("./Game.BotScripts");

const TICK_MS = 600;
/** After a freeze ends the opponent cannot be frozen again for this long (5 ticks). */
const IMMUNITY_MS = 5 * TICK_MS;
/** The longest freeze (Ice Barrage), in ticks; the best a player can assume of one it has just seen start. */
const FREEZE_TICKS = 32;

const seen = new Map();

/** Looks at the opponent now and remembers it; returns its record. */
function observe(target, nowMs = Date.now()) {
  const S = server();
  const key = String(S.client.read.name(target)).toLowerCase();
  const record = seen.get(key) ?? { frozenAt: null, thawedAt: null };
  if (S.client.read.frozen(target)) {
    record.frozenAt ??= nowMs;
    record.thawedAt = null;
  } else if (record.frozenAt != null) {
    record.frozenAt = null;
    record.thawedAt = nowMs;
  }
  seen.set(key, record);
  return record;
}

/** Whether the opponent was frozen and thawed a moment ago, so a freeze would not take. */
function freezeImmune(target, nowMs = Date.now()) {
  const record = observe(target, nowMs);
  return record.thawedAt != null && nowMs - record.thawedAt < IMMUNITY_MS;
}

/** The ticks of freeze it still has, judged from when it was first seen frozen (0 when not frozen). */
function freezeTicksLeft(target, nowMs = Date.now()) {
  const record = observe(target, nowMs);
  if (record.frozenAt == null) return 0;
  return Math.max(0, FREEZE_TICKS - Math.floor((nowMs - record.frozenAt) / TICK_MS));
}

function reset() {
  seen.clear();
}

module.exports = { freezeImmune, freezeTicksLeft, observe, reset };
