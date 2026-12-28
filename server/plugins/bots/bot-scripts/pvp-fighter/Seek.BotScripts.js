"use strict";

// Choosing whom to fight, from the players on its screen: alive, on its floor, within 16 tiles, one it
// may attack here (Wilderness levels and combat range), not already in a single-way fight with someone
// else, and not already fought by two others in multi. Closer is better; one deep in the Wilderness, one
// within its chase distance, and one already attacking it score higher.
//
// The plan's own bots (its briefing's roster: no client can tell a bot from a player) are fought only at
// the plan's rate, `fightsPerHour`; a player who is not one of them is fought whenever it is in reach.

const DECISION_MS = 15000;
const SEEK_RANGE = 16;
const DEEP_LEVEL = 48;
const TAKEN_TICKS = 8;
const between = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
const distance = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const lower = (name) => String(name ?? "").toLowerCase();

function alive(sdk, handle) {
  return !!handle && sdk.client.read.healthRatio(handle) > 0 && !sdk.client.read.dying(handle) && !sdk.client.read.teleporting(handle);
}

/** A single-way fight it would break into: the player is already fighting someone else, alive. */
function occupied(sdk, me, handle) {
  if (sdk.client.queries.inMulti(me) && sdk.client.queries.inMulti(handle)) {
    const on = sdk.client.read.nearbyPlayers(me).filter((other) => other !== me && sdk.client.read.target(other) === handle).length;
    return on >= 2;
  }
  return [sdk.client.read.target(handle), sdk.client.read.attacker(handle)].some((other) => other && other !== me && alive(sdk, other));
}

/**
 * Whether it starts a fight with one of the plan's bots now: a roll every 15 seconds at the plan's rate
 * (`fightsPerHour`, empty: always). Deep in the Wilderness it always does.
 */
function botFightDue(sdk, state, fightsPerHour, nowMs) {
  if (fightsPerHour == null) return true;
  if (nowMs < (state.botFightCheckAt ?? 0)) return state.botFightDue === true;
  state.botFightCheckAt = nowMs + between(DECISION_MS / 2, DECISION_MS * 1.5);
  state.botFightDue = Math.random() < Math.min(1, (fightsPerHour * DECISION_MS) / 3_600_000);
  return state.botFightDue;
}

/**
 * Whether the game has just told it that this player is in a single-way fight with someone else. A client cannot see that a player
 * is still held by whoever hit it last, so the refusal is how anyone finds out; it is worth another try after a few seconds.
 */
function taken(sdk, handle) {
  const now = sdk.client.read.tick();
  const line = `someone else is already fighting ${lower(sdk.client.read.name(handle))}.`;
  return sdk.client.read.getChat({ types: ["game"], limit: 20 }).some((entry) => now - entry.tick < TAKEN_TICKS && lower(entry.text).endsWith(line));
}

/** The best target on screen, or null. */
function pick(sdk, state, { profile, roster = [], fightsPerHour = null, nowMs }) {
  const me = sdk.client.read.self();
  const here = sdk.client.read.location(me);
  const deep = sdk.client.queries.inWilderness(me) && sdk.client.queries.wildernessLevel(me) >= DEEP_LEVEL;
  const bots = new Set(roster.map(lower));
  const botsAllowed = deep || botFightDue(sdk, state, fightsPerHour, nowMs);
  let best = null;
  for (const handle of sdk.client.read.nearbyPlayers(me)) {
    if (handle === me || !sdk.client.read.isPlayer(handle) || !alive(sdk, handle)) continue;
    const there = sdk.client.read.location(handle);
    if (!there || there.z !== here.z) continue;
    const gap = distance(here, there);
    if (gap > SEEK_RANGE) continue;
    const attackingMe = sdk.client.read.target(handle) === me || sdk.client.read.attacker(me) === handle;
    if (!attackingMe && bots.has(lower(sdk.client.read.name(handle))) && !botsAllowed) continue;
    if (!sdk.client.queries.canAttack(me, handle) || (!attackingMe && occupied(sdk, me, handle)) || taken(sdk, handle)) continue;
    let score = 220 - gap * 5;
    if (sdk.client.queries.inWilderness(handle) && sdk.client.queries.wildernessLevel(handle) >= DEEP_LEVEL) score += 1000;
    if (gap <= (profile.chaseDistanceTiles ?? 8)) score += 18;
    if (attackingMe) score += 40;
    if (!best || score > best.score || (score === best.score && gap < best.gap)) best = { handle, score, gap };
  }
  return best?.handle ?? null;
}

module.exports = { pick, alive, occupied, taken };
