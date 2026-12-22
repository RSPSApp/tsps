"use strict";

// The `actions` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Waits

const { fail, ok } = require("../../runtime/PlayerActions.PlayerSdk").shared;
const { CHECKPOINTS_PER_TICK, DEFAULT_WAIT_TICKS, ExecutionStopped, MAX_WAIT_TICKS, STILL_TICKS, cannotReach, toRegex, track } = require("../../runtime/Sdk.PlayerSdk").shared;

// Installed on PlayerActions by PlayerActions.PlayerSdk.js, which holds the class, its state and its shared helpers.
class ActionsActionsWaits {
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

// Installed on PlayerSDK by Sdk.PlayerSdk.js, which holds the class, its state and its shared helpers.
class SdkActionsWaits {
  /** Wait `ticks` game ticks. */
  async waitForTicks(ticks = 1) {
    const target = this.tick() + Math.max(0, Math.min(ticks, MAX_WAIT_TICKS));
    while (this.tick() < target) await this._pause();
    await this.checkpoint();
  }

  /**
   * Wait until `predicate(sdk)` is truthy, checked once per tick; returns its value. Throws
   * after `timeoutTicks`.
   */
  async waitForCondition(predicate, timeoutTicks = DEFAULT_WAIT_TICKS) {
    const deadline = this.tick() + Math.min(timeoutTicks, MAX_WAIT_TICKS);
    for (;;) {
      await this.checkpoint();
      const value = await predicate(this);
      if (value) return value;
      if (this.tick() >= deadline) throw new Error(`Condition not met within ${timeoutTicks} ticks`);
      await this.waitForTicks(1);
    }
  }

  /** Wait for the next tick on which anything in this player's view changed. */
  async waitForStateChange(timeoutTicks = DEFAULT_WAIT_TICKS) {
    const fingerprint = () => JSON.stringify([this.getPlayer(), this.getInventory(), this.getDialog(), track(this.player(), this.core.World).eventSerial]);
    const before = fingerprint();
    return this.waitForCondition(() => fingerprint() !== before, timeoutTicks);
  }

  /** Wait for a chat message: `{ from, matching, types, timeoutTicks }`. */
  async waitForChat({ from, matching, types, timeoutTicks = DEFAULT_WAIT_TICKS } = {}) {
    const after = track(this.player(), this.core.World).chatSerial;
    const regex = matching ? toRegex(matching) : null;
    return this.waitForCondition(() => this.getChat({ from, types, limit: Infinity })
      .find((entry) => entry.serial > after && (!regex || regex.test(entry.text))), timeoutTicks);
  }

  /**
   * Wait until the player settles: `arrived` (on `target`), `dialogue`/`interface` (input
   * needed), `idle` (no activity on the same tile for 2 ticks; `stuck` when a target was given)
   * or `timeout`. Returns `{ result, ticks, player }`.
   */
  async waitForSettle(maxTicks = DEFAULT_WAIT_TICKS, target = null) {
    const at = () => {
      return this._here();
    };
    let last = at();
    let idle = 0;
    // "I can't reach that!" in the chatbox ends the wait: the click will not happen, though the server's walk-to-interact
    // keeps the player busy for up to 30 ticks after it (a player reads it and clicks something else).
    const since = track(this.player(), this.core.World).chatSerial;
    for (let ticks = 1; ticks <= maxTicks; ticks++) {
      await this.waitForTicks(1);
      if (cannotReach(this.getChat({ types: ["game"], limit: 10 }), since)) return { result: "cant_reach", ticks, player: this.getPlayer() };
      const p = this.player();
      const here = at();
      // No tile of its own yet: the client's stream restarted (a viewer began watching) and its first player update is
      // still to come, as after a login. Not idle and not arrived: wait for it.
      if (!here) continue;
      if (target && here.x === target.x && here.y === target.y) return { result: "arrived", ticks, player: this.getPlayer() };
      const open = this._waitingOn(p);
      if (open) return { result: open, ticks, player: this.getPlayer() };
      const moved = !last || here.x !== last.x || here.y !== last.y || here.z !== last.z;
      idle = moved || this._activity(p).length ? 0 : idle + 1;
      last = here;
      if (idle >= STILL_TICKS) return { result: target ? "stuck" : "idle", ticks, player: this.getPlayer() };
    }
    return { result: "timeout", ticks: maxTicks, player: this.getPlayer() };
  }

  /** Wait until someone asks this player to trade; returns the request. */
  async waitForTradeRequest(timeoutTicks = DEFAULT_WAIT_TICKS) {
    return this.waitForChat({ types: ["request"], matching: /trade/i, timeoutTicks });
  }

  /**
   * Throws when this SDK's execution was stopped; holds while it is paused. Past CHECKPOINTS_PER_TICK in one tick it waits for
   * the next: a loop whose every step is already done (attack, while fighting) never lets a tick pass, and stops the whole server.
   */
  async checkpoint() {
    const execution = this.execution;
    if (!execution) return;
    if (execution.signal?.aborted) throw execution.signal.reason ?? new ExecutionStopped("cancelled", "Stopped");
    while (execution.gate) {
      await execution.gate;
      if (execution.signal?.aborted) throw execution.signal.reason ?? new ExecutionStopped("cancelled", "Stopped");
    }
    const now = this.tick();
    if (this._checkpointTick !== now) { this._checkpointTick = now; this._checkpoints = 0; }
    if (++this._checkpoints > CHECKPOINTS_PER_TICK) await this.waitForTicks(1);
  }

  /** The state once the player is in the game: at once, as there is nothing to load. */
  async waitForReady() {
    await this.checkpoint();
    return this.getState();
  }

  /** The state after the next game tick. */
  async waitForStateUpdate() {
    await this.waitForTicks(1);
    return this.getState();
  }

  /** Wait `ticks` game ticks; rs-sdk's form of waitForTicks. */
  async sendWait(ticks = 1) {
    await this.waitForTicks(ticks);
    return { success: true, message: `Waited ${ticks} ticks` };
  }
}

module.exports = { Actions: ActionsActionsWaits, Sdk: SdkActionsWaits };
