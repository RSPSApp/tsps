"use strict";

// The briefing: what the plan knows and a player could not, handed to a running script as its `briefing`
// parameter (a hidden `json` parameter the script declares with `liveParams: true`). A script never asks the
// server; the plan side (this host, which belongs to sdk.plan's side of the house) works the facts out and
// refreshes them while the script runs.
//
// What it carries is only what no client could see, and only for the scripts that need it:
//   every script:        bots (the plan's bots, lower case)
//   every script:        team (the other bots on its row of the same run)
//   PvP and minigames:   instance (its own; a client draws only its own instance's players)
// Everything a client shows (who attacks whom, prayers, health bars, deaths, the world's type) a script notices itself.

const { planView } = require("../player-sdk/plan/Handles.PlayerSdk");
const { teamOf } = require("../player-sdk/plan/Plan.PlayerSdk");
const { ClientQueries } = require("../player-sdk/runtime/Queries.PlayerSdk");
const { PARAMS_ATTRIBUTE } = require("../player-sdk/runtime/ScriptRuntime.PlayerSdk");

/**
 * Every briefing field, with the reason no client could see it. **A field is added only with a reason**
 * (tests/briefing.test.cjs): if a client shows it, the script reads it from `sdk` or remembers it itself; if it is a
 * tuning value, it is a plain parameter. Prefer those to a new field.
 */
const FIELDS = Object.freeze({
  bots: "Which players are the plan's bots is the server's record; nothing on a player's screen says it.",
  team: "Which players a run of a plan set out together is the server's record; a player who stands beside them looks no different.",
  instance: "Which private instance the player is in (a minigame's game) is the server's; the client draws only that instance's players.",
});

const EVERY_TICKS = 2;
let ticks = 0;
const lower = (name) => String(name ?? "").toLowerCase();

/** Builds one bot's briefing from the server's whole picture: only what its script needs. */
function briefingFor(entry, entries) {
  const view = planView();
  const self = ClientQueries.handleOf(entry.player);
  const brief = {
    bots: entries.map((each) => lower(each.username)),
    team: teamOf(entry.username).map(lower),
  };
  brief.instance = view.instance(self) ?? null;
  return brief;
}

/** Called every game tick: refreshes the briefing of each running bot whose script takes one. */
function refresh(entries, setParams) {
  ticks += 1;
  if (ticks % EVERY_TICKS) return;
  const wanting = entries.filter((entry) => entry.script?.params?.briefing && (entry.script.liveParams === true || entry.script.onParams));
  for (const entry of wanting) {
    try {
      const briefing = briefingFor(entry, entries);
      for (const field of Object.keys(briefing)) if (!(field in FIELDS)) throw new Error(`briefing field ${field} has no registered reason`);
      if (JSON.stringify(briefing) !== JSON.stringify(entry.player.getAttribute(PARAMS_ATTRIBUTE)?.briefing)) setParams({ username: entry.username, params: { briefing } });
    } catch (error) {
      console.warn(`[Bots] briefing for ${entry.username}: ${error.message}`);
    }
  }
}

module.exports = { briefingFor, refresh, FIELDS };
