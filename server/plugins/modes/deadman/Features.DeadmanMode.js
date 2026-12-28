"use strict";

/**
 * Features permanent Deadman closes (Wiki: Deadman Mode#Other disabled content and restrictions: "Loot keys",
 * "Scrying pool", "Pools of refreshment in the Ferox Enclave"): loot keys are off for Deadman characters
 * (`loot-keys:disabled`; Skully says so as in his transcript), and the Scrying pool and the Pool of Refreshment refuse
 * before their handlers. Their refusal line is ours.
 */
const PROFILE = "deadman";
const CONFIG = "DeadmanMode:enabled";
const Common = {
  enabled: (api) => api.getPluginConfig(CONFIG, false) === true,
  participant: (player) => player?.getProfile?.() === PROFILE,
};

const SKULLY_REFUSES = "interacting-with-skully-in-deadman-mode";
const REFUSAL = "That isn't available on this world.";
const { isInsideEnclave } = require("../../areas/ferox/Bounds.FeroxEnclave");

/** Only scrying closes (Remove and Direct-portal stay), and only the enclave's pool, not Bounty Hunter's. */
function closed(event) {
  const name = event.definition?.getName?.();
  if (name === "Scrying pool") return event.option?.toLowerCase() === "scry";
  return name === "Pool of Refreshment" && isInsideEnclave(event.location);
}

module.exports = function attach(api) {
  if (!Common.enabled(api)) return;
  api.onCustomEvent("loot-keys:disabled", (request) => {
    if (Common.participant(request.player)) Object.assign(request, { disabled: true, skullyVariant: SKULLY_REFUSES });
  });
  api.onBeforeObjectInteraction((event) => {
    if (!Common.participant(event.player) || !closed(event)) return;
    event.player.sendMessage(REFUSAL);
    event.handled = true;
  });
};
