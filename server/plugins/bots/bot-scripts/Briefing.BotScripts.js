"use strict";

// The briefing a plan gives a script: facts the server knows and a player does not (who is a bot, which instance a
// player is in, who has hurt whom, where a shipwreck rose), handed in as the script's hidden `briefing` parameter and
// refreshed by the plan while the script runs (`liveParams`). Scripts read it here; they never ask the server.
// The host builds it: plugins/bots/Briefing.Bots.js.

const DamageMemory = require("./pvp/DamageMemory.BotScripts");

const kept = new Map(); // player (lower case) -> the running script's live params

const lower = (name) => String(name ?? "").toLowerCase();

/** The parameter every script that wants a briefing declares. */
const PARAM = Object.freeze({ type: "json", label: "Briefing from the plan", hidden: true, default: {} });

/** Called from a script's onStart: remembers its live params, which the plan keeps current. */
function keep(ctx) {
  kept.set(lower(ctx.sdk.name(ctx.sdk.self())), ctx.params);
}

/** For tests and for code outside a script's turn: the briefing a player is given. */
function set(name, briefing) {
  kept.set(lower(name), { briefing });
}

/** The running player's briefing (empty when none was given). */
function of(S) {
  try {
    return kept.get(lower(S.name(S.self())))?.briefing ?? {};
  } catch {
    return {};
  }
}

/** Whether a player is another bot of the plan. */
const isBot = (S, handle) => !!handle && (of(S).bots ?? []).includes(lower(S.name(handle)));
/** The instance a player is in (the minigame's), as far as the plan told this script; null for none. */
function instance(S, handle) {
  const brief = of(S);
  const self = lower(S.name(S.self()));
  const name = lower(S.name(handle));
  if (name === self) return brief.instance ?? null;
  return brief.nearby?.[name]?.instance ?? null;
}
/** The entries `{ player, damage }` of the players seen hitting `victim` lately (what this script saw of the fights). */
function recentDamagers(S, victim) {
  return DamageMemory.damagersOf(S, victim).map((entry) => ({ player: entry.handle ?? S.playerNamed(entry.name), damage: 1 })).filter((entry) => entry.player);
}
/** Names of the players seen hitting `victim` lately (the script's own memory of what it saw, not the server's damage map). */
const damagersOf = (S, victim) => DamageMemory.damagersOf(S, victim).map((entry) => entry.name);
/** Whether `by` was seen hitting `victim` lately. */
const damagedBy = (S, victim, by) => damagersOf(S, victim).includes(lower(S.name(by)));

let cursor = 0;
/**
 * The fights' events the plan relayed that nobody has handled yet (each is handed out once, to whichever
 * bot's turn comes first), with players as handles: { type: "attack", attacker, target }, { "prayer", player,
 * prayerId }, { "food", player, before (hitpoints ratio) }, { "dying", player, killer }, { "defeated", killer, victim }.
 */
function take(S) {
  const fresh = (of(S).events ?? []).filter((event) => event.seq > cursor);
  if (!fresh.length) return [];
  cursor = Math.max(...fresh.map((event) => event.seq));
  const handle = (name) => (name ? S.playerNamed(name) : null);
  return fresh.map((event) => ({
    ...event, attacker: handle(event.attacker), target: handle(event.target), player: handle(event.player),
    killer: handle(event.killer), victim: handle(event.victim),
  }));
}

module.exports = {
  take, PARAM, keep, set, of, isBot, instance, damagersOf, damagedBy, recentDamagers };
