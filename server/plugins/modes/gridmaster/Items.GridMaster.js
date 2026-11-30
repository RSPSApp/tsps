/**
 * The effects of the grid's reward items that are not their cache stats (Wiki, each item's page);
 * ids and numbers in data `items`:
 *  - Battlehat: also an imbued slayer helmet
 *  - Thousand-dragon ward: worn, no poison, venom, dragonfire or disease takes
 *  - Sunlit bracers: worn, healing is doubled
 * The corrupted shark is food (items/data/food.json) and the Gloves of the Damned count as the
 * amulet of the damned (core Barrows).
 */
const Common = require("./Common.GridMaster");

const { items } = Common.DATA;

function wears(entity, slot, gameval) {
  if (!entity?.isPlayer?.()) return false;
  const worn = entity.getAsPlayer().getEquipment().get(Common.core.Equipment[slot])?.getId?.() ?? -1;
  return worn > 0 && worn === Common.core.CacheDefinitions.getObjId(gameval);
}

/** `slayer:helmet`: asked when the head is no black mask or slayer helmet. */
function slayerHelmet(request) {
  if (wears(request.player, "HEAD_SLOT", items.battlehat)) request.worn = "imbued";
}

/** `combat:status-apply`. */
function immunity(status) {
  if (items.ward.immune.includes(status.kind) && wears(status.target, "SHIELD_SLOT", items.ward.item)) status.allow = false;
}

/** `desert-heat:protect`: the heat's own question, not a status. */
function heatProtect(request) {
  if (items.ward.immune.includes("desert-heat") && wears(request.player, "SHIELD_SLOT", items.ward.item)) request.protected = true;
}

function heal(healing) {
  if (healing.amount > 0 && wears(healing.player, "HANDS_SLOT", items.bracers.item)) healing.amount *= items.bracers.healMultiplier;
}

module.exports = function attach(api) {
  api.onCustomEvent("slayer:helmet", slayerHelmet);
  api.onCustomEvent("combat:status-apply", immunity);
  api.onCustomEvent("desert-heat:protect", heatProtect);
  // Every rise in hitpoints, natural regeneration too (core Player.setHitpoints).
  api.onCustomEvent("stats:heal", heal);
};

Object.assign(module.exports, { slayerHelmet, immunity, heatProtect, heal });
