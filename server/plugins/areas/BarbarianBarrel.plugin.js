/**
 * The beer barrel in the Barbarian Village longhall (loc 11590 at 3081,3436):
 * using a beer glass on it gets "The barbarians probably don't like people
 * messing with their barrels.", simultaneous "Oi - that's ours!" overheads
 * from the barbarians beside the player, and the barbarians turn aggressive (Wiki, Transcript:Barbarian,
 * "Using a beer glass on their beer barrel"; rsprox 3211 rev 232: use at tick
 * 2368 on the Village barrel, message and two shouts at 2370, first hit taken
 * at 2371). The same barrel loc also stands at the Barbarian Outpost
 * (2549,3561), so both the handler and the area are scoped to the Village
 * hall's bounds. The aggression radius and how long the offence lasts are
 * ours (no recording settles them); the bandit camp's trouble window is the
 * precedent for a short, labelled window.
 */
const MESSAGE = "The barbarians probably don't like people messing with their barrels.";
const OVERHEAD = "Oi - that's ours!";
/** How long the longhall's barbarians stay on an offending player, in ticks. Ours. */
const OFFENCE_TICKS = 100;
/**
 * Overhead shout range from the player, in tiles. Ours: in rsprox 3211 the
 * two shouters stand 1 and 2 tiles from the player (ticks 2368-2370) while
 * the next barbarians, 7+ tiles away, stay silent.
 */
const SHOUT_RANGE = 3;
/** The Village longhall bounds: the Outpost barrels and other villages don't care. */
const HALL = { minX: 3070, maxX: 3096, minY: 3422, maxY: 3452 };

let api = null;
let core = null;
/** player -> process cycle until which the longhall's barbarians hunt them. */
const offended = new WeakMap();

function offenceActive(player) {
  const until = offended.get(player);
  return until != null && core.World.getProcessCycle() < until;
}

function isHallBarbarian(npc) {
  if (!npc?.isNpc?.() || npc.getDefinition?.()?.getName?.() !== "Barbarian") return false;
  const at = npc.getLocation();
  return at.getX() >= HALL.minX && at.getX() <= HALL.maxX && at.getY() >= HALL.minY && at.getY() <= HALL.maxY;
}

function useBeerGlass(event) {
  const { player, itemId } = event;
  const objectId = event.objectId ?? event.target?.getId?.();
  if (!player || event.handled || objectId !== core.ObjectIdentifiers.BARREL_51 || itemId !== core.ItemIdentifiers.BEER_GLASS) return;
  const at = event.object?.getLocation?.() ?? null;
  const atX = at?.getX?.() ?? event.location?.x;
  const atY = at?.getY?.() ?? event.location?.y;
  if (atX == null || atY == null || atX < HALL.minX || atX > HALL.maxX || atY < HALL.minY || atY > HALL.maxY) return;
  event.handled = true;
  offended.set(player, core.World.getProcessCycle() + OFFENCE_TICKS);
  player.sendMessage(MESSAGE);
  for (const npc of core.World.getNpcs()) {
    if (!isHallBarbarian(npc)) continue;
    const distance = Math.max(Math.abs(npc.getLocation().getX() - player.getLocation().getX()), Math.abs(npc.getLocation().getY() - player.getLocation().getY()));
    if (distance <= SHOUT_RANGE) npc.forceChat?.(OVERHEAD);
  }
}

function createHallArea() {
  const boundary = new core.Boundary(HALL.minX, HALL.maxX, HALL.minY, HALL.maxY, 0);
  class BarbarianHallArea extends core.Area {
    npcAggressionOverride(player, npc) {
      return isHallBarbarian(npc) && offenceActive(player) ? { aggressive: true, ignoreCombatLevel: true } : null;
    }
    npcAggressionTolerance(player, npc) {
      return isHallBarbarian(npc) && offenceActive(player) ? true : null;
    }
  }
  return new BarbarianHallArea([boundary]);
}

module.exports = {
  name: "BarbarianBarrel",
  description: "Using a beer glass on the longhall beer barrel offends the Barbarian Village barbarians.",
  members: true,
  _test: { MESSAGE, OVERHEAD, OFFENCE_TICKS, offenceActive, aggressive: (player, npc) => isHallBarbarian(npc) && offenceActive(player) },
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    pluginApi.registerArea(createHallArea());
    pluginApi.onItemOnObject(useBeerGlass);
  },
};
