"use strict";

/**
 * The creature an Arceuus reanimation spell raises (docs/arceuus-reanimation.md). ArceuusItemSpells asks whether the
 * cast may go ahead, then hands the raising over.
 *
 * rsprox 1672 (27 casts at the Dark Altar): the spell's projectile flies to the tile east of the caster (23 casts) or
 * west (4). The raising graphic plays there 3 ticks after the cast, and 9 ticks after the cast the creature is there
 * and attacks its caster on the same tick.
 * Wiki: with one still alive, or without room for the creature, the spell is refused (Reanimation spells); "the monster
 * will attack after the animation completes, and they will override Single-way combat rules" (Ensouled head).
 */
const REFUSAL = "You should finish off your last one first.";
const NO_ROOM = "The creature wouldn't have room to re-animate there.";
const RAISING_TICKS = 3;
const APPEARS_TICKS = 9;
const FLIGHT = { name: "arceuus_necromancy_projanim", start: 30, end: 90, startHeight: 23, endHeight: 5, angle: 5, progress: 48 };
const RAISING_GRAPHIC = "arceuus_necromancy_spawning";
/** watchtower_spell_cast at the caster; watchtower_spell_hit and golem_teleport where the creature rises. */
const CAST_SOUND = { soundId: 3270, radius: 4 };
const RAISING_SOUNDS = [{ soundId: 3271, radius: 6 }, { soundId: 1851, radius: 6, delay: 15 }];
/** The tiles tried in turn. Recorded: east and west, but not what decides between them; the order is ours, and so are the other two. */
const SIDES = [[1, 0, "blockedEast"], [-1, 0, "blockedWest"], [0, 1, "blockedNorth"], [0, -1, "blockedSouth"]];
/** The biggest creature's south-west tile can be this far from a tile it covers (the dragon is 5 by 5). */
const FOOTPRINT_SCAN = 6;
/** Ours, as for a superior slayer monster: how often a creature looks for its caster, and how far off is gone. */
const CHECK_TICKS = 50;
const NEAR_TILES = 15;
const RISING = "rising";

let api = null;
let core = null;
/** Caster -> their creature, or RISING while it is on its way. */
const raised = new Map();

function hasOne(player) {
  const creature = raised.get(player);
  return creature === RISING || (creature != null && creature.isRegistered() && !creature.isDyingFunction());
}

/** "reanimation:may-cast" { player, npcId, item, refused }: asked before the head and runes are spent. */
function mayCast(request) {
  if (request.refused) return;
  const refusal = hasOne(request.player) ? REFUSAL : risingPlace(request.player, request.npcId) ? null : NO_ROOM;
  if (!refusal) return;
  request.refused = true;
  request.player.sendMessage(refusal);
}

/** Whether a monster lies over `tile`. */
function covered(tile, area) {
  return core.World.getNpcsNear(tile, FOOTPRINT_SCAN, area).some((npc) => {
    const at = npc.getLocation();
    const size = Math.max(1, npc.getSize());
    return tile.getX() >= at.getX() && tile.getX() < at.getX() + size && tile.getY() >= at.getY() && tile.getY() < at.getY() + size;
  });
}

/**
 * Where a creature raised now would stand: `tile` beside the caster and `at`, its south-west tile. Null without room on
 * any side. A side under another monster comes last: a dying creature can lie over it, but it is no wall.
 */
function risingPlace(player, npcId) {
  const from = player.getLocation();
  const area = player.getPrivateArea();
  const size = Math.max(1, core.CacheDefinitions.getNpc(npcId)?.size ?? 1);
  let taken = null;
  for (const [dx, dy, wall] of SIDES) {
    if (core.RegionManager[wall](from, area)) continue;
    const tile = from.transform(dx, dy);
    const at = footprint(tile, size, area);
    if (!at) continue;
    if (!covered(tile, area)) return { tile, at };
    taken ??= { tile, at };
  }
  return taken;
}

/** Whether a creature of `size` fits with its south-west tile here: no scenery on its tiles and no wall between them. */
function fits(corner, size, area) {
  const map = core.RegionManager;
  for (let dx = 0; dx < size; dx++) {
    for (let dy = 0; dy < size; dy++) {
      const tile = corner.transform(dx, dy);
      if (map.blocked(tile, area)) return false;
      if (dx + 1 < size && map.blockedEast(tile, area)) return false;
      if (dy + 1 < size && map.blockedNorth(tile, area)) return false;
    }
  }
  return true;
}

/**
 * The south-west tile of a creature of `size` over `tile`, or null without room. As recorded, that is `tile` itself, or
 * `tile` is the creature's far corner (rsprox 1672: a dragon by the altar's north wall). In between is ours.
 */
function footprint(tile, size, area) {
  const shifts = [...new Set([0, size - 1, ...Array(size).keys()])];
  for (const west of shifts) {
    for (const south of shifts) {
      const corner = tile.transform(-west, -south);
      if (fits(corner, size, area)) return corner;
    }
  }
  return null;
}

function sound(source, tile, played) {
  core.Sounds.playAreaSound({ ...played, x: tile.getX(), y: tile.getY(), level: tile.getZ(), source });
}

/** "reanimation:cast" { player, npcId }: the head is spent; its creature is on its way. */
function raise({ player, npcId }) {
  const from = player.getLocation().clone();
  const area = player.getPrivateArea();
  const place = risingPlace(player, npcId);
  if (!place) return; // may-cast has already refused this one
  const { tile, at } = place;
  raised.set(player, RISING);
  sound(player, from, CAST_SOUND);
  new core.Projectile(from, tile, null, core.CacheDefinitions.getSpotanimId(FLIGHT.name), FLIGHT.start, FLIGHT.end,
    FLIGHT.startHeight, FLIGHT.endHeight, area).withAngle(FLIGHT.angle).withProgress(FLIGHT.progress).sendProjectile();
  let ticks = 0;
  core.TaskManager.submit(new (class CreatureRises extends core.Task {
    constructor() { super(1, tile); }
    execute() {
      ticks++;
      // Its caster logged out, or left the house or instance it was to rise in.
      if (raised.get(player) !== RISING || player.getPrivateArea() !== area) {
        this.stop();
        if (raised.get(player) === RISING) raised.delete(player);
        return;
      }
      if (ticks === RAISING_TICKS) {
        player.getPacketSender().sendGlobalGraphic(new core.Graphic(core.CacheDefinitions.getSpotanimId(RAISING_GRAPHIC)), tile);
        for (const played of RAISING_SOUNDS) sound(player, tile, played);
      }
      if (ticks < APPEARS_TICKS) return;
      this.stop();
      appear(player, npcId, at, area);
    }
  })());
}

function appear(player, npcId, at, area) {
  raised.delete(player);
  const creature = api.spawnNpc({ id: npcId, x: at.getX(), y: at.getY(), z: at.getZ(), owner: player });
  if (!creature) return;
  if (area) area.add(creature);
  creature.setMultiCombat(true);
  creature.isAggressiveTo = (other) => other === player;
  raised.set(player, creature);
  creature.getCombat().attack(player);
  watch(creature, player);
}

/** Ours (no source has a creature left behind): one whose caster has gone goes too, or it would hold off their next cast for good. */
function watch(creature, player) {
  core.TaskManager.submit(new (class CreatureLeaves extends core.Task {
    constructor() { super(CHECK_TICKS, creature); }
    execute() {
      if (creature.isRegistered() && !creature.isDyingFunction()) {
        const near = player.getPrivateArea() === creature.getPrivateArea()
          && player.getLocation().isViewableFromWithin(creature.getLocation(), NEAR_TILES);
        if (near) return;
        api.removeNpc(creature);
      }
      this.stop();
    }
  })());
}

function loggedOut({ player }) {
  const creature = raised.get(player);
  raised.delete(player);
  if (creature && creature !== RISING && creature.isRegistered() && !creature.isDyingFunction()) api.removeNpc(creature);
}

function attach(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  api.onCustomEvent("reanimation:may-cast", mayCast);
  api.onCustomEvent("reanimation:cast", raise);
  api.onPlayerLogout(loggedOut);
}

module.exports = { attach, APPEARS_TICKS };
