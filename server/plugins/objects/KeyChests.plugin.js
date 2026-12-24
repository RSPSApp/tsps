"use strict";

/**
 * Chests opened with a key (docs/key-chests.md): the crystal chest in Taverley, the sinister
 * chest in the Yanille Agility Dungeon, the brimstone
 * chest on Mount Karuulm, Larran's small and big chests in the Wilderness, the Elven Crystal
 * Chest in Prifddinas, the Grubby Chest, the Zombie Pirate's Locker, the moon key chest, the
 * H.A.M. storerooms' small chests and the Hunter Guild's Guildmaster's chest; joining the crystal and moon key halves, singing the enhanced crystal key and finding the moon key's loop half in Varlamore.
 * Units in ./keychests/.
 */
const UNITS = [
  require("./keychests/Data.KeyChests"),
  require("./keychests/Loot.KeyChests"),
  require("./keychests/Chests.KeyChests"),
  require("./keychests/CrystalKey.KeyChests"),
  require("./keychests/LoopHalf.KeyChests"),
];

module.exports = {
  name: "KeyChests",
  description: "Key-opened chests: Taverley crystal chest, Yanille Agility Dungeon's sinister chest, Mount Karuulm brimstone chest, Larran's Wilderness chests, Prifddinas' Elven chest, Forthos' Grubby Chest, the Zombie Pirate's Locker, the Ruins of Tapoyauik moon key chest, the H.A.M. storerooms' small chests and the Hunter Guild's Guildmaster's chest, plus crystal and moon key crafting and the moon key's loop half from gathering in Varlamore.",
  members: true,
  register(api) {
    for (const unit of UNITS) unit.init?.(api);
    for (const unit of UNITS) unit.attach?.(api);
  },
};
