/**
 * Swap on the Imcando hammer and Amy's saw: each becomes its off-hand copy, which goes in the shield slot, or the main one
 * again (Wiki, Imcando hammer and Amy's saw (off-hand)). OffHandSwap.js moves them as it does the bruma torch; Hammers.js
 * and Saws.js count both copies.
 */
const { offHandSwap } = require("./OffHandSwap");

function swapHammer(api, event) {
  const { core } = api;
  return offHandSwap(core, event, core.ItemIdentifiers.IMCANDO_HAMMER, core.ItemIdentifiers.IMCANDO_HAMMER_OFF_HAND_);
}

function swapSaw(api, event) {
  const { core } = api;
  return offHandSwap(core, event, core.ItemIdentifiers.AMYS_SAW, core.ItemIdentifiers.AMYS_SAW_OFF_HAND_);
}

module.exports = {
  name: "OffHandTools",
  description: "Swap turns an Imcando hammer or Amy's saw into its off-hand version and back, in the pack or in the other hand.",
  members: true,
  register(api) {
    api.onItemAction("Imcando hammer", { Swap: swapHammer.bind(null, api) });
    api.onItemAction("Imcando hammer (off-hand)", { Swap: swapHammer.bind(null, api) });
    api.onItemAction("Amy's saw", { Swap: swapSaw.bind(null, api) });
    api.onItemAction("Amy's saw (off-hand)", { Swap: swapSaw.bind(null, api) });
  },
};
