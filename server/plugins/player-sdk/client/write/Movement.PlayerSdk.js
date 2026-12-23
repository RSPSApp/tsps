"use strict";

// The `write` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Movement

const { Messages } = require("../../runtime/Sdk.PlayerSdk").shared;

// Installed on PlayerSDK by Sdk.PlayerSdk.js, which holds the class, its state and its shared helpers.
class SdkWriteMovement {
  /** Click a tile to walk there (run: force running on or off for this walk). */
  sendWalk(x, y, run) {
    return this.send(Messages.walk(x, y, run));
  }

  /** A held movement key (direction dx, dy for `duration` ms, `active` while a key is down). Not a walk: the server hands it to whatever mode listens for it (a boat's helm), and ignores it elsewhere. */
  sendMovementInput(seq, dx, dy, rotation = 0, duration = 600, active = true, running = false) {
    return this.send(Messages.movementInput(seq, dx, dy, rotation, duration, active, running));
  }

  /** Switch running on or off. */
  sendSetRun(on) {
    return this.send(Messages.setRun(on));
  }

  /** Steer a boat at the helm: one of the 16 compass headings (0-15). */
  sendSetHeading(heading) {
    return this.send(Messages.setHeading(heading));
  }

  /** Turn the character: to a camera rotation (0-2047) or towards a tile. */
  sendFace(target = {}) {
    return this.send(Messages.face(target));
  }

  /** Cancel what the player is doing: stop walking, following, fighting and facing (a click on its own tile). */
  sendInteractionStop() {
    return this.send(Messages.interactionStop());
  }

  /** Perform an emote by its index in the emote tab (data.cache.emotes() lists them by name and sprite). */
  sendEmote(index, loop = false) {
    const emote = this.data.cache.emotes().find((entry) => entry.index === index);
    if (!emote) throw new Error("An emote is its place in the emote tab (data.cache.emotes())");
    return this.send(Messages.emote(index, loop, emote.loopFirst));
  }
}

module.exports = { Sdk: SdkWriteMovement };
