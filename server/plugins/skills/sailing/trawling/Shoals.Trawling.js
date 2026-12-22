// The 16 shoals: public world entities of type 4 that nobody boards, each moved along its route by
// the clock (Routes.Trawling.js). On a shoal's deck are the ripples, an NPC that plays its depth
// and shows the stop's timer bar, ten wandering fish and the loc its Rod-fish option is on.
// Ticks, sequences, sounds and models are from rsprox (rev 235 to 238; docs/deep-sea-trawling.md):
// - a tick after it arrives at a stop a shoal swims to one of the stop's depths and its timer bar starts,
//   and halfway through the stop it goes back to the depth it travels at (985 ticks 877 and 927, 960 ticks
//   756 and 781);
// - on the last tick it stands a shoal may turn into the mixed kind of its species, for the next two
//   stops: the fish change at once, the loc on the ripples' next two-tick turn (1004 ticks 781 and
//   783, 907 ticks 2774 and 2776).
const common = require("./Common.Trawling");
const routes = require("./Routes.Trawling");

const { DEPTH, species, mixed } = common;

const ENTITY_TYPE = 4;
const SIZE = 8;
const NPC_RIPPLES = 15382;
const NPC_FISH = 15383;
const FISH_COUNT = 10;
const FISH_MODEL = 58743;
/** The first fish never leaves the middle (all 207 recorded appearances); the rest keep to these tiles. */
const MIDDLE = 3;
const FISH_MIN = 1;
const FISH_MAX = 5;
/** The ripples take a turn every two ticks: the bar and the late loc. */
const TURN_TICKS = 2;
/**
 * A resting fish sets off one tick in eight and crawls, a step every two ticks from the one it set off on
 * (rsprox, 7,686 rests). It heads up to three tiles from the middle, cut off at the edge: that fits how
 * often one rests in a corner, at an edge and inside (30, 49 and 21% of the time).
 */
const FISH_SETS_OFF = 1 / 8;
const FISH_WANDERS = 3;
const FISH_STEP_TICKS = 2;
const CLICKBOX = Object.freeze({ x: 1, y: 1, level: 0, shape: 10, rotation: 0 });
const HEADBAR = 73;
const HEADBAR_FILL = 89;
/** Each depth's sequence on the ripples, and on the fish, which play it without its sound. */
const DEPTH_SEQ = Object.freeze({ [DEPTH.shallow]: 13430, [DEPTH.moderate]: 13431, [DEPTH.deep]: 13432 });
const FISH_SEQ_OFFSET = 3;
const SOUND_DEPTH = 2163;
const SOUND_RANGE = 10;
/** Within this many tiles it is at full volume. */
const SOUND_SIZE = 10;
/** How far from the tile an area sound is sent, as Sounds.playAreaSound does. */
const SOUND_HEARD = 15;
/** OSRS Wiki, Deep sea trawling (15435465): one departure in ten, for two stops. */
const MIXED_CHANCE = 0.1;
const MIXED_STOPS = 2;

const shoals = [];

function specOf(route) {
  const walkable = [];
  for (let x = FISH_MIN; x <= FISH_MAX + 1; x++) for (let y = FISH_MIN; y <= FISH_MAX + 1; y++) walkable.push({ x, y });
  const loc = { ...CLICKBOX, id: species[route.species].loc };
  const half = (SIZE / 2) * routes.FINE;
  return {
    type: "shoal", configId: ENTITY_TYPE,
    templateChunkX: route.zone[0], templateChunkY: route.zone[1], sizeX: SIZE, sizeZ: SIZE,
    hull: { offsetX: 0, offsetY: 0, width: half, length: half },
    deckCentreX: half, deckCentreY: half, deckLevel: 0,
    walkableDeck: walkable, boardingTile: { x: MIDDLE, y: MIDDLE }, locs: [loc], syncLocs: [loc],
  };
}

function addNpc(boat, id, x, y) {
  const npc = common.api().spawnNpc({ id, x: boat.deckBaseX + x, y: boat.deckBaseY + y, z: 0 });
  if (!npc) return undefined;
  // The fish swim through each other and the ripples.
  npc.setFlag(common.core().NPC.WALK_THROUGH_ENTITIES_FLAG, true);
  common.core().BoatManager.getDeck(boat)?.enter(npc);
  return npc;
}

function fishTile() {
  const tile = MIDDLE - FISH_WANDERS + Math.floor(Math.random() * (2 * FISH_WANDERS + 1));
  return Math.max(FISH_MIN, Math.min(FISH_MAX, tile));
}

function spawn(route) {
  const at = route.at(common.clock());
  const boat = common.core().BoatManager.spawnStatic(-1, specOf(route), { fineX: at.x, fineY: at.z, level: 0, angle: at.angle });
  if (!boat) return;
  const own = species[route.species];
  const shoal = {
    route, boat, at, key: route.species, own, kind: own, mixed: undefined, mixedStops: 0,
    depth: DEPTH[own.movingDepth], depthChangedAt: undefined, fish: [], ripples: undefined,
  };
  if (at.stop >= 0 && at.elapsed > 0 && at.elapsed <= route.stopTicks / 2) shoal.depth = stopDepth(own);
  for (let i = 0; i < FISH_COUNT; i++) {
    const [x, y] = i === 0 ? [MIDDLE, MIDDLE] : [fishTile(), fishTile()];
    const npc = addNpc(boat, NPC_FISH, x, y);
    if (!npc) continue;
    npc.setScriptedMovement(true);
    npc.setCrawling(true);
    shoal.fish.push({ npc, wanders: i > 0, to: undefined, setOff: 0 });
  }
  shoal.ripples = addNpc(boat, NPC_RIPPLES, CLICKBOX.x, CLICKBOX.y);
  shoals.push(shoal);
}

function spawnAll() {
  if (shoals.length === 0) routes.all().forEach(spawn);
}

function despawnAll() {
  const { BoatManager } = common.core();
  for (const { boat, fish, ripples } of shoals.splice(0)) {
    for (const npc of [...fish.map((one) => one.npc), ripples]) if (npc) common.api().removeNpc(npc);
    BoatManager.dispose(boat);
  }
}

/**
 * A stop with two possible depths takes either as often, whatever the last one was (video W1Qb5fZe0TY, 8
 * October 2026: 147 deep and 130 shallow over 277 stops of a marlin shoal, vibrant ones included).
 */
function stopDepth({ stopDepths }) {
  return DEPTH[stopDepths[Math.floor(Math.random() * stopDepths.length)]];
}

/** Plays the shoal's depth on the ripples and the fish. */
function showDepth({ ripples, fish, depth }) {
  const { Animation } = common.core();
  ripples?.performAnimation(new Animation(DEPTH_SEQ[depth]));
  for (const { npc } of fish) npc.performAnimation(new Animation(DEPTH_SEQ[depth] + FISH_SEQ_OFFSET));
}

function setDepth(shoal, depth, seen) {
  if (depth === shoal.depth) return;
  shoal.previousDepth = shoal.depth;
  shoal.depth = depth;
  shoal.depthChangedAt = common.clock();
  if (!seen) return;
  showDepth(shoal);
  const { tileX: x, tileY: y } = shoal.boat;
  const { BoatManager, World } = common.core();
  for (const player of World.getPlayers()) {
    if (!player) continue;
    // Heard at sea: from the tile under a player on a deck.
    const from = BoatManager.rootLocation(player);
    if (from.getZ() !== 0 || Math.max(Math.abs(from.getX() - x), Math.abs(from.getY() - y)) > SOUND_HEARD) continue;
    player.getPacketSender().sendAreaSound(SOUND_DEPTH, x, y, 0, 1, 0, SOUND_RANGE, SOUND_SIZE);
  }
}

/**
 * Turns the shoal into a mixed one, or back into its own kind (`undefined`). A sequence nobody sees would
 * wait for the first player to come, and play them a depth it has left by then.
 */
function setMixed(shoal, key, seen) {
  shoal.mixed = key;
  shoal.kind = key ? mixed[key] : shoal.own;
  shoal.mixedStops = key ? MIXED_STOPS : 0;
  shoal.locDue = true;
  for (const { npc } of shoal.fish) npc.setTypeCustomisation(key ? { models: [FISH_MODEL, mixed[key].model] } : null);
  if (seen) showDepth(shoal);
}

/** The last tick at a stop: a mixed shoal has one stop fewer left, another may turn into one. */
function leaveStop(shoal, seen) {
  if (shoal.mixed) {
    if (--shoal.mixedStops <= 0) setMixed(shoal, undefined, seen);
  } else if (Math.random() < MIXED_CHANCE) {
    setMixed(shoal, shoal.own.mixed, seen);
  }
}

/** The ripples' turn: the loc of a shoal that changed kind, and the bar of the time left at a stop. */
function turnRipples(shoal, seen) {
  if (shoal.locDue) {
    shoal.locDue = false;
    common.core().BoatManager.setDeckLoc(shoal.boat, { ...CLICKBOX, id: shoal.kind.loc });
  }
  if (!seen || !shoal.ripples) return;
  const { at, route: { stopTicks } } = shoal;
  if (at.stop < 0 || at.elapsed === 0) shoal.ripples.removeHeadbar(HEADBAR);
  else shoal.ripples.showHeadbar(HEADBAR, { fill: Math.ceil((HEADBAR_FILL * (stopTicks - at.elapsed)) / stopTicks) });
}

/** Each fish wanders over the shoal in its own time, with rests between. */
function moveFish({ boat, fish }, now) {
  for (const one of fish) {
    if (!one.wanders) continue;
    if (!one.to) {
      if (Math.random() >= FISH_SETS_OFF) continue;
      one.to = { x: boat.deckBaseX + fishTile(), y: boat.deckBaseY + fishTile() };
      one.setOff = now;
    }
    if ((now - one.setOff) % FISH_STEP_TICKS !== 0) continue;
    const here = one.npc.getLocation();
    const [dx, dy] = [Math.sign(one.to.x - here.getX()), Math.sign(one.to.y - here.getY())];
    if (dx === 0 && dy === 0) one.to = undefined;
    else one.npc.getMovementQueue().reset().walkStep(dx, dy);
  }
}

/** Every tick, once the boats have moved: puts each shoal where the clock has it. */
function tick() {
  const now = common.clock();
  const { World, Location } = common.core();
  for (const shoal of shoals) {
    const { boat, route } = shoal;
    const at = route.at(now);
    shoal.at = at;
    boat.fineX = at.x;
    boat.fineY = at.z;
    boat.angle = at.angle;
    boat.heading = at.angle;
    const seen = World.isLocationActive(new Location(boat.tileX, boat.tileY, 0));
    if (at.stop >= 0) {
      if (at.elapsed === 1) setDepth(shoal, stopDepth(shoal.own), seen);
      else if (at.elapsed === route.stopTicks / 2 + 1) setDepth(shoal, DEPTH[shoal.own.movingDepth], seen);
    }
    if (now % TURN_TICKS === 0) turnRipples(shoal, seen);
    // After the ripples' turn, so that a loc due by a swap waits for the next one.
    if (at.elapsed === route.stopTicks) leaveStop(shoal, seen);
    if (seen) moveFish(shoal, now);
  }
}

/** The shoal a world entity is, or undefined. */
function byBoat(boat) {
  return shoals.find((shoal) => shoal.boat === boat);
}

module.exports = { spawnAll, despawnAll, tick, byBoat, all: () => shoals };
