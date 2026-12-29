"use strict";

/**
 * What a player knows of Tempoross before going out, for sdk.data.server.bossFight("Tempoross"): how the ship is boarded, where things
 * stand in the cove, what the HUD's numbers mean, what the fish do and how long a wave takes. The ids and numbers are the plugin's own.
 */

const { DATA, NPC, LOC, ITEM, VARBIT, SCRIPT } = require("./Shared.Tempoross");
const { HARPOONS } = require("./Spots.Tempoross");

const { lobby: LOBBY, cove: COVE, fight: F } = DATA;
const box = ({ minX, minY, maxX, maxY }) => ({ minX, minY, maxX, maxY, z: 0 });
/** A disabled cannon's loc comes this many after its own (Cannons.disable). */
const DISABLED = 4;
/** The shrines that cook, one on each island (docs/tempoross.md). */
const SHRINES = { south: [3035, 2827], north: [3039, 2873] };

/** The fight's facts; the names of scenery come from the cache. Tiles in the cove are the template's: each crew has a copy. */
function bossFight(core) {
  const itemName = (id) => core.ItemDefinition.forId(id).getName();
  return {
    npc: "Tempoross",
    camp: box(LOBBY.zone),
    bank: [3155, 2834, 0],
    entrance: { object: "Rope ladder", option: "Quick-climb", alone: "Solo-start", tile: LOBBY.dockTile, deck: box(LOBBY.boat) },
    reward: { object: "Reward pool", option: "Big-search", varbit: VARBIT.PERMITS, tool: { id: core.ItemIdentifiers.SMALL_FISHING_NET, name: itemName(core.ItemIdentifiers.SMALL_FISHING_NET), npc: NPC.REWARD_ANGLER, option: "Take-net" } },
    skill: { name: "fishing", level: DATA.fishingLevel },
    cove: {
      shrine: LOC.SHRINE,
      islands: ["south", "north"].map((name) => ({ name, shrine: SHRINES[name], spots: COVE.spotSites[name], pool: name === "south" ? COVE.spiritPools[0] : COVE.spiritPools[1] })),
      // In the order the HUD has them.
      tethers: [...COVE.tethers].sort((a, b) => a.hud - b.hud).map(({ key, tile }) => ({ name: key, tile })),
      crates: COVE.crates.map(({ tile, cannon, cannonTile }) => ({ tile, cannon: { tile: cannonTile, disabled: cannon + DISABLED } })),
      // The HUD's script: before he surfaces, points, energy, essence, the most of each, the storm, which tethers are whole, where it burns.
      hud: { script: SCRIPT.HUD_UPDATE, storm: F.stormMax },
      varbits: { tethered: VARBIT.TETHERED },
      waveTicks: F.waveTicks,
      torrentTicks: F.torrentTicks,
      ticks: { fish: DATA.ticks.harpoon, cook: DATA.ticks.cook, load: DATA.ticks.load },
      damage: { raw: DATA.damage.raw, cooked: DATA.damage.cooked },
      // At this share of his energy he sends no wave, lightning or torrent.
      calm: F.lowEnergyCalm,
      // What a spirit pool gives while he is under: essence a scatter, how often, and the ticks it stays open.
      pool: { damage: [DATA.damage.poolMin, DATA.damage.poolMax], ticks: DATA.ticks.pool, open: F.regenFullTicks },
      points: DATA.points.firstPermit,
      npcs: { spots: [NPC.SPOT_NORTH, NPC.SPOT_SOUTH], jumping: NPC.SPOT_SPECIAL, pool: NPC.POOL, fire: NPC.FIRE },
      // Things by id: a bank note has the name of what it is for and does none of its work.
      // What catches the fish, and the levels it takes to use it; a boost counts.
      harpoons: HARPOONS.flatMap(({ ids, level, agility = 1 }) => ids.map((id) => ({ id: core.ItemIdentifiers[id], levels: { fishing: level, agility } }))),
      items: {
        raw: ITEM.RAW, cooked: ITEM.COOKED, crystallised: ITEM.CRYSTALLISED, rope: ITEM.ROPE, hammer: ITEM.HAMMER, bucket: ITEM.BUCKET, water: ITEM.BUCKET_OF_WATER,
      },
    },
  };
}

module.exports = { bossFight };
