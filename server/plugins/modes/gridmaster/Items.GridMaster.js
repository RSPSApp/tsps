/**
 * The effects of the grid's reward items that are not their cache stats (Wiki, each item's page);
 * ids and numbers in data `items`:
 *  - Battlehat: also an imbued slayer helmet
 *  - Thousand-dragon ward: worn, no poison, venom, dragonfire or disease takes, and desert heat,
 *    swamp decay and chill do nothing (data `items.ward.immune`)
 *  - Sunlit bracers: worn, base healing is doubled (not a modifier of it: bloodbark's extra, via `stats:heal-doubled`)
 * The corrupted shark is food (items/data/food.json) and the Gloves of the Damned count as the
 * amulet of the damned (core Barrows).
 */
const Common = require("./Common.GridMaster");

const { items } = Common.DATA;

// `core` is the attaching plugin's when no Grid Master world set Common's (Raging Echoes' ward and bracers are these items).
let attachedCore = null;
const ctx = { get core() { return Common.api ? Common.core : attachedCore; } };

function wears(entity, slot, gameval) {
  if (!entity?.isPlayer?.()) return false;
  const worn = entity.getAsPlayer().getEquipment().get(ctx.core.Equipment[slot])?.getId?.() ?? -1;
  return worn > 0 && worn === ctx.core.CacheDefinitions.getObjId(gameval);
}

/** `slayer:helmet`: asked when the head is no black mask or slayer helmet. */
function slayerHelmet(request) {
  if (wears(request.player, "HEAD_SLOT", items.battlehat)) request.worn = "imbued";
}

/** `combat:status-apply`. */
function immunity(status) {
  if (items.ward.immune.includes(status.kind) && wears(status.target, "SHIELD_SLOT", items.ward.item)) status.allow = false;
}

/** An area effect's own question ("<kind>:protect"), for those that are no status. */
function protect(kind, request) {
  if (items.ward.immune.includes(kind) && wears(request.player, "SHIELD_SLOT", items.ward.item)) request.protected = true;
}

const heatProtect = (request) => protect("desert-heat", request);
/** Asked without a strike, by the sunbaked seas. */
const carriesHeatProtection = (request) => {
  const asked = { player: request.player, protected: false };
  heatProtect(asked);
  if (asked.protected) request.found = true;
};
const decayProtect = (request) => protect("swamp-decay", request);
const chillProtect = (request) => protect("chill", request);

function heal(healing) {
  if (healing.player?.getAttribute?.("stats:heal-modifier") || !(healing.amount > 0) || !wears(healing.player, "HANDS_SLOT", items.bracers.item)) return;
  // What the bracers add, for a modifier of this heal (bloodbark) that adds its own on top.
  healing.player.setAttribute?.("stats:heal-doubled", (Number(healing.player.getAttribute?.("stats:heal-doubled")) || 0) + healing.amount * (items.bracers.healMultiplier - 1));
  healing.amount *= items.bracers.healMultiplier;
}

let attached = false;

module.exports = function attach(api) {
  if (attached) return;
  attached = true;
  attachedCore = api.core;
  api.onCustomEvent("slayer:helmet", slayerHelmet);
  api.onCustomEvent("combat:status-apply", immunity);
  api.onCustomEvent("desert-heat:protect", heatProtect);
  api.onCustomEvent("desert-heat:carries-protection", carriesHeatProtection);
  api.onCustomEvent("swamp-decay:protect", decayProtect);
  api.onCustomEvent("chill:protect", chillProtect);
  // Every rise in hitpoints, natural regeneration too (core Player.setHitpoints).
  api.onCustomEvent("stats:heal", heal);
};

Object.assign(module.exports, { slayerHelmet, immunity, heatProtect, carriesHeatProtection, decayProtect, chillProtect, heal });
