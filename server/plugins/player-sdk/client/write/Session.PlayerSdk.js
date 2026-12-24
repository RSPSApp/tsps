"use strict";

// The `write` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Session

// Installed on PlayerSDK by Sdk.PlayerSdk.js, which holds the class, its state and its shared helpers.
class SdkWriteSession {
  /**
   * Any player-input client message (see ClientMessage in net/protocol/ClientProtocol.ts), as a
   * real client sends it. Session messages (login, handshake, ping, raw bytes) are refused. It is
   * queued and acted on at the start of the player's turn, as a client's click is: a bot's brain
   * runs before the players' turns, so a click it makes is acted on in the same tick, and its
   * result is seen in the next update, as a client sees it.
   */
  send(message) {
    return this._dispatch(message);
  }

  /** Click the logout button (refused in combat, as for a player). */
  logout() {
    return this.send({ type: "logout" });
  }
}

module.exports = { Sdk: SdkWriteSession };
