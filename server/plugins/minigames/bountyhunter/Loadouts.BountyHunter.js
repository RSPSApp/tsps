"use strict";

const GEAR = require("./data/bot-gear.json");
const { canEquipPresetItem, canWearAtStats } = require("../../modes/pvp/Presets.PvpMode");

let core;
let bh;
let upgrades;

/**
 * Upgrade eligible crater kits before the PvP engine equips and indexes their specs: a PlayerScripts
 * bot's `kit` ({ id, amount } items, its stats) or a preset (Presetable).
 */
function upgradeLoadout({ player, preset, kit }) {
  if (!player || !bh.isArenaTile(player.getLocation())) return;
  if (kit) {
    const upgradeEntry = (entry) => {
      const id = upgrades.get(entry?.id);
      return id !== undefined && canWearAtStats(kit.stats, id) ? { ...entry, id } : entry;
    };
    kit.equipment = (kit.equipment ?? []).map(upgradeEntry);
    kit.inventory = (kit.inventory ?? []).map(upgradeEntry);
    return;
  }
  if (!preset) return;
  const upgrade = (item) => {
    const id = upgrades.get(item?.getId());
    if (id === undefined) return item;
    const upgraded = new core.Item(id, item.getAmount());
    return canEquipPresetItem(preset, upgraded) ? upgraded : item;
  };
  preset.setEquipment(preset.getEquipment().map(upgrade));
  preset.setInventory(preset.getInventory().map(upgrade));
}

module.exports = function attachLoadouts(api, state) {
  core = api.core;
  bh = state;
  upgrades = new Map(Object.entries(GEAR).map(([from, to]) => {
    const source = core.ItemIdentifiers[from], target = core.ItemIdentifiers[to];
    if (!Number.isInteger(source) || !Number.isInteger(target)) throw new Error(`Unknown Bounty Hunter bot gear: ${from}/${to}`);
    return [source, target];
  }));
  api.onCustomEvent("player-scripts:pvp-loadout", upgradeLoadout);
};
