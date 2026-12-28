"use strict";
/**
 * What a stand-in player needs for a quest cutscene to close and reopen the side tabs (plugins/quests/QuestScenes.js):
 * a spellbook, a weapon, and an inventory and equipment that can be sent again. Anything the player already has stays.
 */
module.exports = function withSideTabs(player) {
  for (const key of ["getInventory", "getEquipment"]) {
    const get = player[key];
    player[key] = () => {
      const container = get?.() ?? {};
      container.refreshItems ??= () => container;
      return container;
    };
  }
  player.getSpellbook ??= () => ({ getInterfaceId: () => 218 });
  const weapon = player.getWeapon;
  player.getWeapon = () => weapon?.() ?? { getCategory: () => 0 };
  return player;
};
