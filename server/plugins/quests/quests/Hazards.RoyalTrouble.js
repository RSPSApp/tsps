"use strict";

/**
 * Royal Trouble's cave hazards on the way to the meddling kids, as the OSRS Wiki gives them. "Steam Vent": stepping on
 * the single vents (15215, the walkable ones; the double vents, 15214, block the way) hits the player 9 every tick with
 * "As you walk over a steam vent, a plume of steam shoots up and hits you!". "Rockfall (Miscellania Dungeon)": the rocks
 * on the cliff (15122) can fall and deal 9, with the transcript's "Rocks tumble from the cave walls as you walk under
 * them!". The 15122 loc tiles themselves are blocked cave wall, so the trigger is each one's walkable neighbour across
 * its wall edge (from the map's collision: exactly one neighbour of each is walkable), which is the tile under the cliff
 * the Wiki and its map pins name. Capture 91 (rsprox-91-rev227, rev 227, a Leagues V world) crosses the vent at
 * 2554,10272 between run steps and ends ticks on two rockfall tiles unhurt (t21548, t21552), so a rockfall is not a
 * sure hit, although the Wiki's "Miscellania and Etceteria dungeon" page says "Don't walk directly under them, or you'll
 * be hit by them."
 *
 * Ours: a rockfall is a chance, rolled once each time a player steps under it (not per tick standing there): 1 in 3, as
 * no source gives a rate; the recording's two unhurt passes rule out a sure hit. The quest guide's "depending on your
 * Hitpoints level" is not followed, as both object pages give 9.
 */
const { taken } = require("../../world/Landing");

/** Ours: the chance a step under the rocks is hit (no source gives a rate). Read at each roll; a test pins it. */
const DEFAULT_ROCKFALL_CHANCE = 1 / 3;

const PLANE = 0;
const DAMAGE = 9;
/** royal_steam_vent_2 (15215). */
const VENT_TILES = [[2552, 10268], [2552, 10273], [2553, 10270], [2554, 10267], [2554, 10272]];
/** The walkable tile under each royal_rocky_cavewall (15122), across its wall edge: 2564,10258S, 2566,10254N, 2568,10252E, 2572,10252W, 2572,10255W. */
const ROCKFALL_TILES = [[2564, 10257], [2566, 10255], [2569, 10252], [2571, 10252], [2571, 10255]];

const tileKey = (x, y) => (x << 16) | y;
const VENTS = new Set(VENT_TILES.map(([x, y]) => tileKey(x, y)));
const ROCKFALLS = new Set(ROCKFALL_TILES.map(([x, y]) => tileKey(x, y)));

/**
 * The hazards' area: their tiles alone. `onVent(player)` / `onRockfall(player)` send each hit's message.
 * `rockfallChance` is read at each roll, so a test can pin it.
 */
function createHazards(api, { onVent, onRockfall }) {
  const { Area, Boundary, HitDamage, HitMask } = api.core;
  /** The rockfall tile a player last had their roll on, until they step off it. */
  const rolledUnder = new WeakMap();

  function strike(player, message) {
    player.getCombat().getHitQueue().addPendingDamage([new HitDamage(DAMAGE, HitMask.RED)]);
    message(player);
  }

  class CaveHazards extends Area {
    getName() { return "Royal Trouble cave hazards"; }

    /** A vent hits every tick. */
    runsEveryTurnForBots() { return true; }

    process(mobile) {
      if (!mobile.isPlayer()) return;
      const player = mobile.getAsPlayer();
      const at = player.getLocation();
      if (at.getZ() !== PLANE || taken(player)) return;
      const tile = tileKey(at.getX(), at.getY());
      if (VENTS.has(tile)) {
        strike(player, onVent);
        return;
      }
      if (!ROCKFALLS.has(tile) || rolledUnder.get(player) === tile) return;
      rolledUnder.set(player, tile);
      if (Math.random() < module.exports.rockfallChance) strike(player, onRockfall);
    }

    postLeave(mobile) {
      if (mobile.isPlayer()) rolledUnder.delete(mobile.getAsPlayer());
    }
  }
  return new CaveHazards([...VENT_TILES, ...ROCKFALL_TILES].map(([x, y]) => new Boundary(x, x, y, y, PLANE)));
}

module.exports = { createHazards, VENT_TILES, ROCKFALL_TILES, DAMAGE, rockfallChance: DEFAULT_ROCKFALL_CHANCE };
