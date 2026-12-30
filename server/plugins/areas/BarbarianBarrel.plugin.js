/**
 * The beer barrel in the Barbarian Village longhall (loc 11590 at 2549,3561):
 * using a beer glass on it gets "The barbarians probably don't like people
 * messing with their barrels.", an "Oi - That's ours!" overhead from a nearby
 * barbarian, and the barbarians turn aggressive (Wiki, Transcript:Barbarian,
 * "Using a beer glass on their beer barrel"). The aggression radius and how
 * long the offence lasts are ours (no recording settles them); the bandit
 * camp's trouble window is the precedent for a short, labelled window.
 */
const MESSAGE = "The barbarians probably don't like people messing with their barrels.";
const OVERHEAD = "Oi - That's ours!";
/** How long the longhall's barbarians stay on an offending player, in ticks. Ours. */
const OFFENCE_TICKS = 100;
/** Overhead shout range from the player, in tiles. Ours. */
const SHOUT_RANGE = 8;
/** The longhall bounds: barbarians elsewhere in the village don't care. */
const HALL = { minX: 2543, maxX: 2563, minY: 3553, maxY: 3573 };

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
  event.handled = true;
  offended.set(player, core.World.getProcessCycle() + OFFENCE_TICKS);
  player.sendMessage(MESSAGE);
  let nearest = null;
  let nearestDistance = SHOUT_RANGE + 1;
  for (const npc of core.World.getNpcs()) {
    if (!isHallBarbarian(npc)) continue;
    const distance = Math.max(Math.abs(npc.getLocation().getX() - player.getLocation().getX()), Math.abs(npc.getLocation().getY() - player.getLocation().getY()));
    if (distance < nearestDistance) { nearest = npc; nearestDistance = distance; }
  }
  nearest?.forceChat?.(OVERHEAD);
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
  _test: { MESSAGE, OVERHEAD, OFFENCE_TICKS, offenceActive },
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    pluginApi.registerArea(createHallArea());
    pluginApi.onItemOnObject(useBeerGlass);
  },
};
