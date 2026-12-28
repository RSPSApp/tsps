/**
 * The game lends the cache's own copies of real items (items/ItemCopies.js). They are registered here as well, so the
 * special attacks, ranged weapons, ammunition, weapon profiles and potions of the real ones work with them.
 */
const Copies = require("../../items/ItemCopies");
const Common = require("./Common.LastManStanding");

/** Whether an item is one of the game's own copies: all it lends, and all that is looted in it. */
function isLent(id) {
  return Copies.isCopy(Common.core.CacheDefinitions.getObjNames().get(id) ?? "");
}

const registerAliases = () => Copies.registerAliases(Common.core);
const registerPotions = () => Copies.registerPotions(Common.api);
const potionChains = () => Copies.potionChains(Common.core);
const registerCopies = () => Copies.registerCopies(Common.api);

function attachItems(api) {
  api.onServerStartup(registerCopies);
}

module.exports = { attachItems, isLent, registerAliases, registerPotions, potionChains, signature: Copies.signature };
