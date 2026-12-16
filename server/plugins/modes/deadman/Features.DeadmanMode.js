"use strict";

/**
 * Features permanent Deadman closes (Wiki: Deadman Mode#Other disabled content and restrictions: "Loot keys",
 * "Scrying pool", "Pools of refreshment in the Ferox Enclave"): loot keys are off for Deadman characters
 * (`loot-keys:allowed`), and the Scrying pool and the Pool of Refreshment refuse before their handlers. The refusal
 * line is ours. Not built: the bolt pouch (the plugin has no before-hook to veto its use, store and Open).
 */
const Common = require("./Common.DeadmanMode");

const REFUSAL = "That isn't available on this world.";
const CLOSED = new Set(["Scrying pool", "Pool of Refreshment"]);

module.exports = function attach(api) {
  if (!Common.enabled(api)) return;
  api.onCustomEvent("loot-keys:allowed", (request) => {
    if (Common.participant(request.player)) request.allowed = false;
  });
  api.onBeforeObjectInteraction((event) => {
    if (!Common.participant(event.player) || !CLOSED.has(event.definition?.getName?.())) return;
    event.player.sendMessage(REFUSAL);
    event.handled = true;
  });
};
