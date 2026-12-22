"use strict";

/**
 * Features permanent Deadman closes (Wiki: Deadman Mode#Other disabled content and restrictions: "Loot keys",
 * "Scrying pool", "Pools of refreshment in the Ferox Enclave"): loot keys are off for Deadman characters
 * (`loot-keys:disabled`), and the Scrying pool and the Pool of Refreshment refuse before their handlers. The refusal
 * line is ours.
 */
const PROFILE = "deadman";
const CONFIG = "DeadmanMode:enabled";
const Common = {
  enabled: (api) => api.getPluginConfig(CONFIG, false) === true,
  participant: (player) => player?.getProfile?.() === PROFILE,
};

const REFUSAL = "That isn't available on this world.";
const CLOSED = new Set(["Scrying pool", "Pool of Refreshment"]);

module.exports = function attach(api) {
  if (!Common.enabled(api)) return;
  api.onCustomEvent("loot-keys:disabled", (request) => {
    if (Common.participant(request.player)) request.disabled = true;
  });
  api.onBeforeObjectInteraction((event) => {
    if (!Common.participant(event.player) || !CLOSED.has(event.definition?.getName?.())) return;
    event.player.sendMessage(REFUSAL);
    event.handled = true;
  });
};
