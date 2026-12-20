"use strict";

// PlayerActions methods of the `actions` group: Waits.
// Installed on PlayerActions.prototype by PlayerActions.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

const { fail, ok } = require("../../PlayerActions.PlayerSdk").shared;

class PlayerActionsWaits {
  // ---------------------------------------------------------------------------------------
  // Waits
  // ---------------------------------------------------------------------------------------


  /** Wait until the player is doing nothing (not moving, animating or fighting). */
  async waitForIdle(timeoutTicks = 20) {
    const settled = await this.sdk.client.actions.waitForSettle(timeoutTicks);
    return settled.result === "timeout" ? fail("timeout", "Still busy", settled) : ok(settled.result, settled);
  }

  /** Wait until a skill reaches a level. */
  async waitForSkillLevel(skill, level, timeoutTicks = 1000) {
    return this.sdk.client.actions.waitForCondition((sdk) => (sdk.client.read.getSkill(skill)?.baseLevel ?? 0) >= level && sdk.client.read.getSkill(skill), timeoutTicks);
  }

  /** Wait until an item matching a name or pattern is in the inventory. */
  async waitForInventoryItem(pattern, timeoutTicks = 50) {
    return this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.findInventoryItem(pattern), timeoutTicks);
  }

  /** Wait until no dialogue is open. */
  async waitForDialogClose(timeoutTicks = 50) {
    await this.sdk.client.actions.waitForCondition((sdk) => !sdk.client.read.getDialog(), timeoutTicks);
  }
}

module.exports = PlayerActionsWaits;
