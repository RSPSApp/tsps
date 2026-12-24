/**
 * Skotizo (https://oldschool.runescape.wiki/w/Skotizo), from plugins/bosses/data/skotizo.json, as
 * captured: dark totems and their pieces, the lair a totem opens from the altar in the centre of
 * the Catacombs of Kourend, the fight with its awakened altars, spawns and dark ankou, the kill
 * and its Combat Achievements. Each lives in ./skotizo/. See docs/skotizo.md.
 */
const Common = require("./skotizo/Common.Skotizo");
const Lair = require("./skotizo/Lair.Skotizo");
const Fight = require("./skotizo/Fight.Skotizo");
const CombatAchievements = require("./skotizo/CombatAchievements.Skotizo");

function describeEncounters({ npcIds }) {
  npcIds.add(Common.DATA.npcs.boss);
}

/** The fight's facts as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
function bossFight({ npcs, altars, locs, instance, arena, exit, combat }) {
  const [minX, minY] = [instance.sourceChunkX * 8, instance.sourceChunkY * 8];
  const across = instance.chunks * 8 - 1;
  return {
    npc: npcs.boss,
    // Only the altars: his spawns and the ankou hit with melee alone, and he calls new spawns once all three are dead.
    minions: Object.values(altars).filter(({ open }) => open).map(({ open }) => open),
    lair: { minX, maxX: minX + across, minY, maxY: minY + across, z: 0 },
    floor: { ...arena, z: 0 },
    projectiles: { [combat.magic.projectile]: { style: "magic" } },
    fromAfar: "magic",
    centre: [Math.floor((arena.minX + arena.maxX) / 2), Math.floor((arena.minY + arena.maxY) / 2), 0],
    oneKill: true,
    entrance: { object: locs.catacombsAltar, item: "Dark totem", tile: exit.tile, options: { private: "Use" } },
    exit: { object: locs.portal, option: "Use" },
  };
}

module.exports = {
  get bossFight() { return bossFight(Common.DATA); },
  name: "Skotizo",
  description: "Skotizo in the Catacombs of Kourend: dark totems, the altar that opens the lair, awakened altars, spawns, the kill and Combat Achievements.",
  members: true,
  register(api) {
    Common.init(api);
    api.onCustomEvent("bestiary:encounters", describeEncounters);
    require("./skotizo/Totems.Skotizo")(api);
    require("./skotizo/Teleports.Skotizo")(api);
    Lair.attachLair(api);
    Fight.attachFight(api);
    require("./skotizo/Kills.Skotizo")(api);
    CombatAchievements.attachCombatAchievements(api);
    require("./skotizo/Commands.Skotizo")(api);
  },
};
