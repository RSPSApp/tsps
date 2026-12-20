"use strict";

// Who has been fighting whom, as a player remembers it: from what the client shows (who is attacking or
// targeting whom), noted every turn. The server's damage map (kill credit, damage over a time window) is not what a
// client sees, so a script never reads it: it only knows the fights it was around for, as a real player does.

const KEEP_MS = 90_000;
const seen = new Map(); // victim (lower case) -> Map(attacker (lower case) -> last seen ms)

const lower = (name) => String(name ?? "").toLowerCase();

/** Remembers that `attacker` was seen hitting `victim` (by name). */
function note(victim, attacker, nowMs = Date.now(), handle = null) {
  const map = seen.get(lower(victim)) ?? new Map();
  map.set(lower(attacker), { at: nowMs, handle });
  seen.set(lower(victim), map);
}

/** Looks at the players around (and this one) and remembers who is hitting whom. Call once a turn. */
function observe(S, nowMs = Date.now()) {
  const self = S.client.read.self();
  for (const player of [self, ...(S.client.read.nearbyPlayers(self) ?? [])]) {
    if (!player) continue;
    for (const foe of [S.client.read.target(player), S.client.read.attacker(player)]) {
      if (!foe || foe === player || !S.client.read.isPlayer(foe)) continue;
      const hunter = S.client.read.target(player) === foe ? player : foe;
      const victim = hunter === player ? foe : player;
      note(S.client.read.name(victim), S.client.read.name(hunter), nowMs, hunter);
    }
  }
}

/** The players seen hitting `victim` lately: `[{ name, handle }]`. */
function damagersOf(S, victim, nowMs = Date.now()) {
  const map = seen.get(lower(S.client.read.name(victim)));
  if (!map) return [];
  return [...map].filter(([, seenAt]) => nowMs - seenAt.at <= KEEP_MS).map(([name, seenAt]) => ({ name, handle: seenAt.handle }));
}

function reset() {
  seen.clear();
}

module.exports = { observe, note, damagersOf, reset };
