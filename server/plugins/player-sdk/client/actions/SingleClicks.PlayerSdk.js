"use strict";

// PlayerSDK methods of the `actions` group: Single clicks.
// Installed on PlayerSDK.prototype by Sdk.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

const { Messages, toRegex } = require("../../Sdk.PlayerSdk").shared;

class PlayerSDKSingleClicks {
  // ---------------------------------------------------------------------------------------
  // Single clicks
  // ---------------------------------------------------------------------------------------


  /** Pick the open dialogue's option whose text matches (exact first, then partial). */
  clickDialogByText(pattern) {
    const dialog = this.getDialog();
    if (dialog?.kind !== "options") throw new Error(dialog ? "This dialogue has no options" : "No dialogue is open");
    const regex = toRegex(pattern);
    const index = dialog.options.findIndex((option) => regex.test(option));
    if (index < 0) throw new Error(`No option matching ${pattern}; options: ${dialog.options.join(" | ")}`);
    return this.send(Messages.chooseDialogueOption(this.core, this.player(), index));
  }
}

module.exports = PlayerSDKSingleClicks;
