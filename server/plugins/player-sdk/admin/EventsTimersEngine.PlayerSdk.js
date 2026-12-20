"use strict";

// ClientQueries methods of the `admin` group: Events and timers (bot-only: world-level bot code that reacts to the game).
// Installed on ClientQueries.prototype by Queries.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

const { CORE_EVENTS, entitiesOf, eventApi, handles, payloadOf, players, subscribe } = require("../Queries.PlayerSdk").shared;

class ClientQueriesEventsTimersEngine {
  // ---------------------------------------------------------------------------------------
  // Events and timers (bot-only: world-level bot code that reacts to the game)
  // ---------------------------------------------------------------------------------------


  /**
   * Bot-only: calls `handler(payload)` on each of the game's events by that name: its custom events
   * ("combat:attack-started", "prayer:activated", "food:eaten", "player:dying") and "player:defeated"
   * ({ killer, victim }, once a player has died). Players and
   * NPCs in the payload are handles; the payload is a copy, so the handler only reads it. With `{ live: true }` the handler gets the
   * game's own payload instead (players and NPCs as the game's objects) and may set the answer an event asks for
   * ("player-death:allow-loot" `allow`, "player:death-item-drop" `handled`): for the plan engine's rules, never a script's.
   */
  on(event, handler, options = {}) {
    const wrap = options.live ? (payload) => handler(payload) : (payload) => handler(payloadOf(payload));
    const hook = CORE_EVENTS[event];
    if (hook) eventApi()[hook](wrap);
    else subscribe()(event, wrap);
  }

  /** Asks the server's plugins: emits a custom event with `payload` and returns the payload. */
  ask(event, payload) {
    // Other plugins are not scripts: they get the game's entities. What they write into the
    // payload comes back into the script's own, with handles again.
    const sent = entitiesOf(payload);
    this.core.PluginManager.emitCustomEvent(event, sent);
    if (!payload || typeof payload !== "object") return payload;
    return Object.assign(payload, payloadOf(sent));
  }
}

module.exports = ClientQueriesEventsTimersEngine;
