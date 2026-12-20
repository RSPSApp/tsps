"use strict";

// PlayerSDK methods of the `read` group: The player.
// Installed on PlayerSDK.prototype by Sdk.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

class PlayerSDKPlayer {
  // ---------------------------------------------------------------------------------------
  // The player
  // ---------------------------------------------------------------------------------------


  /** Whether the player is online. */
  isOnline() {
    if (this.owner) return this.owner.isRegistered?.() === true;
    return !!this.core.World.getPlayerByName(this.username);
  }

  /** The game tick now (the world's process cycle). */
  tick() {
    return this.core.World.getProcessCycle();
  }
}

module.exports = PlayerSDKPlayer;
