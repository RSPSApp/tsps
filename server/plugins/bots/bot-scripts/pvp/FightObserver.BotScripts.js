"use strict";

// The fights a player sees around it, noticed turn by turn from what a client shows: who targets whom, which overhead
// prayer went up, a health bar that jumped (food), a death. No server event is read. Each bot notices what is on its screen;
// the same sight by two bots is handled once.

const DamageMemory = require("./DamageMemory.BotScripts");
const { data } = require("./Game.BotScripts");

const DEDUPE_MS = 2500;
const FOOD_JUMP = 0.1; // a health bar that grows by this much at once is food
const lastTurn = new Map(); // player (lower) -> { target, prayers, ratio, dead }
const fired = new Map(); // event key -> ms

const lower = (name) => String(name ?? "").toLowerCase();

function once(key, nowMs) {
  const at = fired.get(key);
  if (at != null && nowMs - at < DEDUPE_MS) return false;
  fired.set(key, nowMs);
  for (const [other, seenAt] of fired) if (nowMs - seenAt > 4 * DEDUPE_MS) fired.delete(other);
  return true;
}

/**
 * Looks at the players on screen and returns what changed since this was last called, as events with handles:
 * { type: "attack", attacker, target }, { "prayer", player, prayerId }, { "food", player, before },
 * { "dying", player, killer }, { "defeated", killer, victim }.
 */
function observe(S, nowMs = Date.now()) {
  DamageMemory.observe(S, nowMs);
  const events = [];
  const self = S.client.read.self();
  for (const player of [self, ...(S.client.read.nearbyPlayers(self) ?? [])]) {
    if (!player || !S.client.read.isPlayer(player)) continue;
    const key = lower(S.client.read.name(player));
    const before = lastTurn.get(key) ?? {};
    const target = S.client.read.target(player) && S.client.read.isPlayer(S.client.read.target(player)) ? S.client.read.target(player) : null;
    const prayers = S.client.read.overheadPrayers(player) ?? [];
    const ratio = S.client.read.healthRatio(player);
    const dead = ratio <= 0 || S.client.read.dying(player) === true;
    if (target && lower(S.client.read.name(target)) !== before.target && once(`attack|${key}|${lower(S.client.read.name(target))}`, nowMs)) {
      events.push({ type: "attack", attacker: player, target });
    }
    for (const prayerId of data().protectionPrayers) {
      if (prayers[prayerId] === true && before.prayers?.[prayerId] !== true && before.prayers && once(`prayer|${key}|${prayerId}`, nowMs)) {
        events.push({ type: "prayer", player, prayerId });
      }
    }
    if (before.ratio != null && ratio - before.ratio >= FOOD_JUMP && ratio > 0 && once(`food|${key}`, nowMs)) {
      events.push({ type: "food", player, before: before.ratio });
    }
    if (dead && !before.dead && once(`dying|${key}`, nowMs)) {
      // The one seen hitting them last, who is still standing there.
      const killer = DamageMemory.damagersOf(S, player, nowMs).map((entry) => entry.handle).filter((handle) => handle && handle !== player && S.client.read.healthRatio(handle) > 0).at(-1) ?? null;
      events.push({ type: "dying", player, killer });
      if (killer) events.push({ type: "defeated", killer, victim: player });
    }
    lastTurn.set(key, { target: target ? lower(S.client.read.name(target)) : null, prayers: [...prayers], ratio, dead });
  }
  return events;
}

function reset() {
  lastTurn.clear();
  fired.clear();
}

module.exports = { observe, reset };
