"use strict";

/**
 * Ducklings (2001 `duckling`, 2002 `duck_update_ducklings`) follow a female duck (1839) with the core's follow movement,
 * a tile a tick, facing her.
 *
 * rsprox 242/911923 (Lumbridge, 7,460 ticks: two ducklings of one mother), 243/970549 (18,913) and 243/975815: a duckling
 * is within 1 tile of her on 75-99% of ticks and nearly always 2 behind on the rest. It steps when she is 2 tiles off or on a
 * diagonal and stays when it stands straight beside her. With several females near, it stays with one.
 *
 * Ours: which one is the mother is not in any source, so it is the female whose spawn is nearest its own (all but two of the
 * placed ducklings have one within 3 tiles; those two, in Varlamore, stand still). While she is dead,
 * or someone fights the duckling, it follows nobody and stands where it is.
 * Docs: docs/npc-chatter.md.
 */
const YOUNG = ["duckling", "duck_update_ducklings"];
const MOTHER = "duck_female";
/** Ticks between looks for ducklings that follow nobody. */
const LOOK_TICKS = 4;
/** The farthest she may be: past 15 tiles the core ends a follow. */
const SEARCH_TILES = 15;
const SPAWN_TILES = 5;

let core = null;
let youngIds = new Set();
let motherId = null;

function tilesApart(a, b) {
  return Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY()));
}

function busy(npc) {
  const combat = npc.getCombat();
  return npc.isDyingFunction() || combat.getTarget() != null || combat.getAttacker() != null;
}

/** The living female whose spawn is nearest the duckling's, or null. */
function motherOf(young) {
  let mother = null, best = SPAWN_TILES + 1;
  for (const other of core.World.getNpcsNear(young.getLocation(), SEARCH_TILES, young.getPrivateArea())) {
    if (other.getId() !== motherId || other.isDyingFunction()) continue;
    const apart = tilesApart(other.getSpawnPosition(), young.getSpawnPosition());
    if (apart < best) [mother, best] = [other, apart];
  }
  return mother;
}

function look(npcs) {
  for (const npc of npcs) {
    if (!npc || !youngIds.has(npc.getId())) continue;
    if (busy(npc)) {
      if (npc.getFollowing()?.getId?.() !== motherId) continue;
      npc.setFollowing(null);
      npc.getMovementQueue().reset();
    } else if (!npc.getFollowing()) {
      npc.setFollowing(motherOf(npc));
    }
  }
}

function setCore(value) {
  core = value;
  youngIds = new Set(YOUNG.map((name) => core.CacheDefinitions.getNpcId(name)));
  motherId = core.CacheDefinitions.getNpcId(MOTHER);
}

module.exports = {
  name: "Ducklings",
  description: "Ducklings follow their mother, a female duck, around the pond.",
  register(api) {
    api.onServerStartup(() => {
      setCore(api.core);
      core.TaskManager.submit(new (class DucklingsTask extends core.Task {
        constructor() { super(LOOK_TICKS, null, false); }
        execute() { look(core.World.getActiveNpcsForUpdate()); }
      })());
    });
  },
  _test: { look, setCore },
};