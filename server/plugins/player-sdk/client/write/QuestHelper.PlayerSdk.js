"use strict";

// The `write` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Quest Helper

// Installed on PlayerSDK by Sdk.PlayerSdk.js, which holds the class, its state and its shared helpers.
class SdkWriteQuestHelper {
  /**
   * One frame to the client's Quest Helper channel, as its panel sends it: `{ type: "catalog" | "select" | "evaluate" | "close" |
   * "chunk", protocol: 1, session, ... }` (QuestHelperRuntime.receive). A frame over the plugin packet's size goes as chunks
   * (actions.questHelper does that).
   */
  sendQuestHelper(frame) {
    if (!frame || typeof frame !== "object" || Array.isArray(frame)) throw new Error("questHelper needs a frame object");
    return this._dispatch({ type: "plugin_message", channel: "quest-helper", data: frame });
  }
}

module.exports = { Sdk: SdkWriteQuestHelper };
