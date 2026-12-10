"use strict";

// The PvP engine the pvp_fighter script runs on: one controller for every PvP bot, the reactions
// to a kill (avenge a killed bot, jump the next target, restock after a kill) and the fight chatter.
// The bots plugin hands it the bots' states; everything else it reads through sdk.server.

const { PvpController } = require("./PvpController.PlayerScripts");
const { BotServer } = require("../../../sdk/Server.PlayerSdk");
const { AvengeOpponentPolicy } = require("./AvengeOpponentPolicy.PlayerScripts");
const { PvpJumpOnKillPolicy } = require("./PvpJumpOnKillPolicy.PlayerScripts");
const { registerPvpChatter } = require("./PvpChatter.PlayerScripts");
const { bindPvpRuntime, pvpRuntime } = require("./PvpFight.PlayerScripts");

// The bots plugin's entries, as the engine sees them: the player is a handle. A view reads every
// other field from the entry itself.
const views = new WeakMap();
function entryView(entry) {
  let view = views.get(entry);
  if (!view) {
    view = Object.create(entry, { player: { get: () => BotServer.handleOf(entry.player), enumerable: true } });
    views.set(entry, view);
  }
  return view;
}

/**
 * Builds the engine and binds it for the pvp_fighter script.
 * @param {object} options
 * @param {Map} options.statesByName the bots' states, by username (state.pvp is the engine's)
 * @param {Function} options.entrySource the bot entries, for the seek index
 * @param {object} options.behaviorMode the bots' mode names
 * @param {object} [options.config] the "pvp" section of the bot config
 * @param {object} [options.eatOptions] the eat node's thresholds
 */
function createPvpRuntime({ statesByName, entrySource, behaviorMode, config = {}, eatOptions = {} }) {
  const controller = new PvpController(statesByName, null, { behaviorMode, ...eatOptions });
  controller.setEntrySource(() => entrySource().map(entryView));
  const policyOptions = { botStatesByName: statesByName, behaviorMode, config };
  const runtime = {
    controller,
    statesByName,
    avenge: new AvengeOpponentPolicy(policyOptions),
    jumpOnKill: new PvpJumpOnKillPolicy(policyOptions),
  };
  bindPvpRuntime(runtime);
  return runtime;
}

/** A bot killed another bot: it restocks before its next fight. */
function markReplenish({ killer, victim }, S) {
  if (!killer || !victim || !S.isBot(killer) || !S.isBot(victim)) return;
  const state = pvpRuntime().statesByName.get(S.name(killer));
  if (state?.pvp) state.pvp.replenishAfterKillPending = true;
}

/**
 * Subscribes the engine to the world (sdk.server events): the kill reactions and the chatter.
 * Returns a function that stops the chatter.
 */
function startPvpWorld(S) {
  S.on("player:defeated", (event) => {
    const runtime = pvpRuntime();
    const nowMs = Date.now();
    runtime.avenge.handle({ killer: event.killer, victim: event.victim, nowMs });
    markReplenish(event, S);
    runtime.jumpOnKill.handle({ killer: event.killer, victim: event.victim, nowMs });
  });
  return registerPvpChatter(S);
}

module.exports = { createPvpRuntime, startPvpWorld, pvpRuntime };
