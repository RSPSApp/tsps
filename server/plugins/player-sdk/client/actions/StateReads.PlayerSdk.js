"use strict";

// PlayerSDK methods of the `actions` group: State reads.
// Installed on PlayerSDK.prototype by Sdk.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

const { travelFor } = require("../../Sdk.PlayerSdk").shared;

class PlayerSDKStateReads {
  // ---------------------------------------------------------------------------------------
  // State reads
  // ---------------------------------------------------------------------------------------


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

  /**
   * Click the loc or NPC a planned transport takes (a planTravel leg's `transport`), from near its
   * origin: `{ kind, name, id, x, y, option, opensFirst? }`, where opensFirst means the click
   * opened a closed loc and the transport's own click is still to come. `{ error }` when nothing
   * near offers it.
   */
  clickTransport(transport) {
    const p = this.player();
    const travel = travelFor(this.core);
    const click = travel.resolveClick(p, transport);
    if (click.error) return { error: click.error };
    this.send(travel.clickPacket(p, click));
    // An "Open trapdoor" multiloc only opens: its descent is a second click (the Edgeville trapdoor 12266,
    // which now opens only from its east side, #7942). The floor check keeps multiloc doors stepping through.
    const [, fromY, fromZ] = transport.from, [, toY, toZ] = transport.to;
    const opensFirst = click.opensFirst || (click.kind === "object" && /^open$/i.test(click.option)
      && travel.family(click.thing.id, transport) && (toZ !== fromZ || Math.abs(toY - fromY) >= 6400));
    return { kind: click.kind, name: click.thing.name, id: click.thing.id, x: click.thing.x, y: click.thing.y, option: click.option,
      ...(opensFirst ? { opensFirst: true } : {}) };
  }

  /** A door `walkTo` gave up on stays out of routes for `ticks` (rs-sdk's temporary door block). */
  blockDoorTemporarily(x, y, z, ticks = 100) {
    this.blockedDoors.set(`${x},${y},${z}`, this.tick() + ticks);
  }
}

module.exports = PlayerSDKStateReads;
