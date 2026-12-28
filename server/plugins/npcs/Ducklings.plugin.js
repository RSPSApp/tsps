"use strict";

/**
 * Ducklings (2001 `duckling`, 2002 `duck_update_ducklings`) follow a female duck (1839) with the core's follow movement,
 * a tile a tick, facing her.
 *
 * rsprox 242/911923 (Lumbridge, 7,460 ticks: two ducklings of one mother), 243/970549 (18,913) and 243/975815 (five, 900 to
 * 2,000 ticks each): a duckling is within 1 tile of the duck it faces on 100%, 88% and 42-63% of ticks, and 2 tiles off, rarely
 * 3, on the rest. It steps when she is 2 tiles off or on a
 * diagonal and stays when it stands straight beside her. With several females near, it stays with one.
 *
 * Ours: how live picks the mother is not in any source, so it is the female whose spawn is nearest its own (all but two of
 * the placed ducklings have one within 3 tiles). With nobody to follow a duckling wanders on its own: those two, in Varlamore
 * (as in rsprox 243/922384), and any other while its mother is dead. One that someone fights follows nobody either.
 * Docs: docs/npc-chatter.md.
 */
const YOUNG = ["duckling", "duck_update_ducklings"];
const MOTHER = "duck_female";
/** Ticks between looks for ducklings that follow nobody. */
const LOOK_TICKS = 4;
/** The farthest she may be: past 15 tiles the core ends a follow. */
const SEARCH_TILES = 15;
const SPAWN_TILES = 5;
/** The wander radius while following: past its radius an NPC walks home, and her own takes the duckling farther than its. */
const FOLLOW_RADIUS = SEARCH_TILES + SPAWN_TILES;
/** The wander radius each following duckling had before. A dead one's clone copies its radius, so it has to be back by then. */
const ownRadius = new Map();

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

/** Lets go of the ducklings that are busy or gone, and gives those and any whose follow has ended their own radius back. */
function letGo() {
  for (const [npc, radius] of ownRadius) {
    const following = npc.getFollowing()?.getId?.() === motherId;
    if (following && npc.isRegistered() && !busy(npc)) continue;
    if (following) {
      npc.setFollowing(null);
      npc.getMovementQueue().reset();
    }
    npc.getMovementCoordinator().setRadius(radius);
    ownRadius.delete(npc);
  }
}

function look(npcs) {
  for (const npc of npcs) {
    if (!npc || !youngIds.has(npc.getId()) || busy(npc) || npc.getFollowing()) continue;
    const mother = motherOf(npc);
    if (!mother) continue;
    const movement = npc.getMovementCoordinator();
    ownRadius.set(npc, movement.getRadius());
    movement.setRadius(FOLLOW_RADIUS);
    npc.setFollowing(mother);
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
        constructor() { super(1, null, false); this.ticks = 0; }
        execute() {
          letGo(); // each tick, before a duckling can wander or come back with the wide radius
          if (++this.ticks % LOOK_TICKS === 0) look(core.World.getActiveNpcsForUpdate());
        }
      })());
    });
  },
  _test: { letGo, look, setCore },
};