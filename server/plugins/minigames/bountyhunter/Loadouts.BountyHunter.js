"use strict";

const GEAR = require("./data/bot-gear.json");
const { canWearAtStats } = require("../../modes/pvp/Presets.PvpMode");

let bh;
let upgrades;

/** Upgrade eligible crater kits (plain `{ id, amount }` entries) before the bot loads them. */
function upgradeLoadout({ player, kit }) {
  if (!kit || !bh.isArenaTile(player.getLocation())) return;
  const upgrade = (entry) => {
    const id = upgrades.get(entry?.id);
    if (id === undefined) return entry;
    return canWearAtStats(kit.stats, id) ? { ...entry, id } : entry;
  };
  kit.equipment = kit.equipment.map(upgrade);
  kit.inventory = kit.inventory.map(upgrade);
}

module.exports = function attachLoadouts(api, state) {
  const core = api.core;
  bh = state;
  upgrades = new Map(Object.entries(GEAR).map(([from, to]) => {
    const source = core.ItemIdentifiers[from], target = core.ItemIdentifiers[to];
    if (!Number.isInteger(source) || !Number.isInteger(target)) throw new Error(`Unknown Bounty Hunter bot gear: ${from}/${to}`);
    return [source, target];
  }));
  api.onCustomEvent("player-bots:pvp-loadout", upgradeLoadout);
};
