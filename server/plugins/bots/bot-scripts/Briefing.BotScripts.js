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
  kept.set(lower(ctx.sdk.client.read.name(ctx.sdk.client.read.self())), ctx.params);
}

/** For tests and for code outside a script's turn: the briefing a player is given. */
function set(name, briefing) {
  kept.set(lower(name), { briefing });
}

/** The running player's briefing (empty when none was given). */
function of(S) {
  try {
    return kept.get(lower(S.client.read.name(S.client.read.self())))?.briefing ?? {};
  } catch {
    return {};
  }
}

/** Whether a player is another bot of the plan. */
const isBot = (S, handle) => !!handle && (of(S).bots ?? []).includes(lower(S.client.read.name(handle)));
/**
 * The instance a player is in (a minigame's), null for none. Its own the plan tells it; a client draws only the players of
 * its own instance, so anyone it can see is in it.
 */
function instance(S, handle) {
  return of(S).instance ?? null;
}
/** The running script's live parameters (what the plan last gave it). */
const params = (S) => kept.get(lower(S.client.read.name(S.client.read.self()))) ?? {};
/** The entries `{ player, damage }` of the players seen hitting `victim` lately (what this script saw of the fights). */
function recentDamagers(S, victim) {
  return DamageMemory.damagersOf(S, victim).map((entry) => ({ player: entry.handle ?? S.client.read.playerNamed(entry.name), damage: 1 })).filter((entry) => entry.player);
}
/** Names of the players seen hitting `victim` lately (the script's own memory of what it saw, not the server's damage map). */
const damagersOf = (S, victim) => DamageMemory.damagersOf(S, victim).map((entry) => entry.name);
/** Whether `by` was seen hitting `victim` lately. */
const damagedBy = (S, victim, by) => damagersOf(S, victim).includes(lower(S.client.read.name(by)));

module.exports = {
  PARAM, params, keep, set, of, isBot, instance, damagersOf, damagedBy, recentDamagers };
