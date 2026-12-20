"use strict";

// PlayerSDK methods of the `read` group: For the agent MCP's per-call reporting.
// Installed on PlayerSDK.prototype by Sdk.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

const { takeClient, takeMessages } = require("../../Sdk.PlayerSdk").shared;

class PlayerSDKAgentReporting {
  // ---------------------------------------------------------------------------------------
  // For the agent MCP's per-call reporting
  // ---------------------------------------------------------------------------------------


  /** Game messages since the last call, each once (the MCP's per-call view). */
  takeMessages() {
    return takeMessages(this.player(), this.core.World);
  }

  /** Client updates since the last call (the MCP's per-call view). */
  takeClient() {
    return takeClient(this.player(), this.core.World);
  }
}

module.exports = PlayerSDKAgentReporting;
