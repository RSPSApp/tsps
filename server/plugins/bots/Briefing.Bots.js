"use strict";

// The briefing: what the plan knows and a player could not, handed to a running script as its `briefing`
// parameter (a hidden `json` parameter the script declares with `liveParams: true`). A script never asks the
// server; the plan side (this host, which belongs to sdk.plan's side of the house) works the facts out and
// refreshes them while the script runs.
//
// { bots: [every scripted bot's name, lower case], owner, ownerOnline, ownerAt (where its owner stands, for a companion), instance, nearby: { name: { instance, bot } },
//   pvpWorld, retreatChance, contract (Mahogany Homes), nex ({ self, owner, ownerPrivate }), shipwrecks }

const { planView, handleOf } = require("../player-sdk/Handles.PlayerSdk");
const { PARAMS_ATTRIBUTE } = require("../player-sdk/ScriptRuntime.PlayerSdk");

const EVERY_TICKS = 2;
let ticks = 0;
const EVENT_KEEP_MS = 10_000;
const events = []; // { seq, at, type, ...names } the fights' events, for the scripts that react to them
let seq = 0;

const lower = (name) => String(name ?? "").toLowerCase();

/** Starts relaying the fights' events (an attack began, a prayer went up, food was eaten, someone died or was defeated). */
function startEvents(view) {
  const name = (handle) => (handle ? lower(view.name(handle)) : null);
  const push = (type, fields) => {
    seq += 1;
    events.push({ seq, at: Date.now(), type, ...fields });
    while (events.length > 60 || (events[0] && Date.now() - events[0].at > EVENT_KEEP_MS)) events.shift();
  };
  view.on("combat:attack-started", ({ attacker, target }) => push("attack", { attacker: name(attacker), target: name(target) }));
  view.on("prayer:activated", ({ player, prayerId }) => push("prayer", { player: name(player), prayerId }));
  view.on("food:eaten", ({ player, hitpointsBefore }) => {
    const max = player ? view.maxLevel(player, "hitpoints") : 0;
    push("food", { player: name(player), before: max > 0 ? Number(hitpointsBefore) / max : null });
  });
  view.on("player:dying", ({ player, killer }) => push("dying", { player: name(player), killer: name(killer) }));
  view.on("player:defeated", ({ killer, victim }) => push("defeated", { killer: name(killer), victim: name(victim) }));
}

/** Builds one bot's briefing from the server's whole picture. */
function briefingFor(entry, entries, now = Date.now()) {
  const view = planView();
  const self = handleOf(entry.player);
  const bots = entries.map((each) => lower(each.username));
  const near = view.nearbyPlayers(self) ?? [];
  const nearby = {};
  for (const other of near) {
    const name = lower(view.name(other));
    nearby[name] = { instance: view.instance(other) ?? null, bot: bots.includes(name) };
  }
  const ownerName = view.owner(self);
  const owner = ownerName ? view.playerNamed(ownerName) : null;
  const nex = (handle) => (handle ? view.nexFight(handle) ?? null : null);
  return {
    bots,
    owner: ownerName ? lower(ownerName) : null,
    ownerOnline: ownerName ? !!owner : null,
    ownerAt: owner ? view.location(owner) : null,
    instance: view.instance(self) ?? null,
    nearby,
    pvpWorld: view.worldTag("pvp"),
    retreatChance: view.config("Bots:retreatTeleportChance") ?? null,
    contract: view.mahoganyContract(self) ?? null,
    nex: { self: nex(self), owner: nex(owner), ownerOnline: !!owner, ownerAt: owner ? view.location(owner) : null, ownerPrivate: owner ? !!view.instance(owner) : false },
    events: events.filter((event) => now - event.at <= EVENT_KEEP_MS),
    shipwrecks: entry.script.id === "sailing" ? view.shipwrecks() : [],
  };
}

/** Called every game tick: refreshes the briefing of each running bot whose script takes one. */
function refresh(entries, setParams) {
  ticks += 1;
  if (ticks % EVERY_TICKS) return;
  const wanting = entries.filter((entry) => entry.script?.params?.briefing && (entry.script.liveParams === true || entry.script.onParams));
  for (const entry of wanting) {
    try {
      const briefing = briefingFor(entry, entries);
      if (JSON.stringify(briefing) !== JSON.stringify(entry.player.getAttribute(PARAMS_ATTRIBUTE)?.briefing)) setParams({ username: entry.username, params: { briefing } });
    } catch (error) {
      console.warn(`[Bots] briefing for ${entry.username}: ${error.message}`);
    }
  }
}

module.exports = { briefingFor, refresh, startEvents };
