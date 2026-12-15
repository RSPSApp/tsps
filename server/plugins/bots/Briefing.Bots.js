"use strict";

// The briefing: what the plan knows and a player could not, handed to a running script as its `briefing`
// parameter (a hidden `json` parameter the script declares with `liveParams: true`). A script never asks the
// server; the plan side (this host, which belongs to sdk.plan's side of the house) works the facts out and
// refreshes them while the script runs.
//
// What it carries is only what no client could see, and only for the scripts that need it:
//   every script:        bots (the plan's bots, lower case), owner, ownerOnline, ownerAt (a companion's owner may be off screen)
//   PvP and minigames:   instance (its own; a client draws only its own instance's players)
//   mahogany_homes:      contract (Amy's work list for the house)
//   nex_teammate:        nex ({ self, owner, ownerOnline, ownerAt, ownerPrivate }: the fight's phase and called mage)
//   sailing:             shipwrecks (where a wreck rose is on no client's screen)
// Everything a client shows (who attacks whom, prayers, health bars, deaths, the world's type) a script notices itself.

const { planView, handleOf } = require("../player-sdk/Handles.PlayerSdk");
const { PARAMS_ATTRIBUTE } = require("../player-sdk/ScriptRuntime.PlayerSdk");

/**
 * Every briefing field, with the reason no client could see it. **A field is added only with a reason**
 * (tests/briefing.test.cjs): if a client shows it, the script reads it from `sdk` or remembers it itself; if it is a
 * tuning value, it is a plain parameter. Prefer those to a new field.
 */
const FIELDS = Object.freeze({
  bots: "Which players are the plan's bots is the server's record; nothing on a player's screen says it.",
  owner: "A bot's owner is the server's record of who a companion belongs to; it is not shown to anyone.",
  ownerOnline: "Whether the owner is online matters when they are far away; a client does not see a stranger across the world.",
  ownerAt: "Where the owner stands when they are off screen (a teleport away) is not on the companion's screen.",
  instance: "Which private instance the player is in (a minigame's game) is the server's; the client draws only that instance's players.",
  contract: "Amy's work list for the house is the server's quest record; reading it off the dialogue and the fittings needs the house data.",
  nex: "The fight's phase and the called mage are the chamber's state; deriving them needs her shouts' text and a view of the room.",
  shipwrecks: "Where a wreck rose at sea is on no client's screen until a boat sails near.",
});

const EVERY_TICKS = 2;
let ticks = 0;
const lower = (name) => String(name ?? "").toLowerCase();

/** Builds one bot's briefing from the server's whole picture: only what its script needs. */
function briefingFor(entry, entries) {
  const view = planView();
  const self = handleOf(entry.player);
  const ownerName = view.owner(self);
  const owner = ownerName ? view.playerNamed(ownerName) : null;
  const id = entry.script.id;
  const brief = {
    bots: entries.map((each) => lower(each.username)),
    owner: ownerName ? lower(ownerName) : null,
    ownerOnline: ownerName ? !!owner : null,
    ownerAt: owner ? view.location(owner) : null,
  };
  if (entry.script.pvpEngine === true) brief.instance = view.instance(self) ?? null;
  if (id === "mahogany_homes") brief.contract = view.mahoganyContract(self) ?? null;
  if (id === "nex_teammate") {
    const fight = (handle) => (handle ? view.nexFight(handle) ?? null : null);
    brief.nex = { self: fight(self), owner: fight(owner), ownerOnline: !!owner, ownerAt: brief.ownerAt, ownerPrivate: owner ? !!view.instance(owner) : false };
  }
  if (id === "sailing") brief.shipwrecks = view.shipwrecks();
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
