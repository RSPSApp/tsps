"use strict";

/**
 * Crab trapping on the Pandemonium (red), the Great Conch (blue) and the Crown Jewel (rainbow).
 *
 * A trap is built once and stays. Baited, it is always full the same time later (Wiki: Crab trapping): 15 ticks (25 for a
 * rainbow crab) until a crab that emerged nearby walks to it, its walk, and the lid. rsprox captures of others' traps on
 * the Pandemonium (rsprox.net 3834, rsprox.com e4743648d0064c71a0e470612b472269 and, for the fifth trap,
 * fd0bac444d80456e8e231693d3fd0b26, all on normal worlds) give the rest:
 * - the lid falls (`hunting_crab01_trap01_triggered`) 18 ticks after the bait, 19 at the third and fifth trap, so the walk
 *   takes 3 or 4 ticks;
 * - the soonest a trap is emptied is 4 ticks after its lid. That it is full 3 ticks after it, as the lid's animation and
 *   the crab's end, is inferred;
 * - everyone nearby sees the lid. No recording shows another player's crab, so only the trapper sees it;
 * - an emptied trap's loc is sent again to everyone nearby, which lifts the lid they saw fall;
 * - a trap is baited again by itself 3 ticks after it was emptied, or the tick after with a click (also the Wiki's).
 * The crab's own times follow from its animations in the cache: it doesn't move while it emerges (67 client cycles), and
 * the end of its trapping (120 cycles) is the lid's (90 cycles) frame for frame, so it starts a tick before the lid. In
 * that tick it slides a tile forward, after which its frames are drawn from the trap's tile.
 * Ours, for want of a recording of a trapper's own screen: the messages, where the crab comes up, the building animation
 * and a walk of 3 ticks on the other islands (rsprox.net 960 shows the Crown Jewel's lids, but not when they were baited).
 */
const C = require("./Context.Hunter"), { H } = C;
const { nailIds } = require("../construction/Core.Construction");
const ATTRIBUTE = "hunter.crabs";

/** A trap's varbit: its hole, the empty trap, the baited one, and from FULL on the crab in it (three kinds of rainbow crab). */
const UNBUILT = 0, EMPTY = 1, BAITED = 2, FULL = 3;
const BUILD_LEVEL = 10, BUILD_XP = 30, BUILD_TICKS = 4, NAILS = 2;
/** From the first step until the lid falls; the last tick of it the crab stands at the trap. */
const WALK_TICKS = 3;
/** The traps a crab takes longer to reach. */
const LONG_WALKS = { crab_trap_pandemonium_3: 4, crab_trap_pandemonium_5: 4 };
const EMERGE_TICKS = 3, LID_TICKS = 3;
const REBAIT_TICKS = 3;
/** How far the trapper can go before their traps reset (Ours: the Wiki says "leaves the area", and that the island's bank is within it). */
const AREA_RANGE = 48;
const SEQ = { build: "human_poh_build", lid: "hunting_crab01_trap01_triggered", emerge: "hunting_crab_spawn", caught: "hunting_crab_trap_success" };
const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping";
/** The ways a crab can come from, straight lines first. */
const DIRECTIONS = [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [1, -1], [-1, -1], [-1, 1]];

/** Trap multilocs by id; the baited and full traps' catches by their saved state; and the varbits each player was sent. */
const bases = new Map(), active = new Map(), rendered = new WeakMap();
const walks = new Map();

function initialize() {
  bases.clear(); walks.clear();
  const O = H.core.ObjectIdentifiers;
  for (let id = 0; id < H.core.CacheDefinitions.getCounts().objects; id++) {
    const d = H.core.CacheDefinitions.getObject(id);
    if (d.transforms?.includes(O.CRAB_TRAP_EMPTY_)) bases.set(id, d);
  }
  for (const [name, ticks] of Object.entries(LONG_WALKS)) walks.set(H.core.CacheDefinitions.getLocId(name), ticks);
}

function states(player) {
  let s = player.getAttribute(ATTRIBUTE);
  if (!s || typeof s !== "object" || Array.isArray(s)) player.setAttribute(ATTRIBUTE, s = {});
  return s;
}

function sync({ player }, force = false) {
  let prev = rendered.get(player);
  if (!prev || force) rendered.set(player, prev = new Map());
  for (const [id, d] of bases) {
    const value = states(player)[id]?.value ?? UNBUILT;
    if (prev.get(id) !== value) {
      player.getPacketSender().sendVarbit(d.transformVarbit, value);
      prev.set(id, value);
    }
  }
}

/** Empties every trap the player has baited, and takes away the crabs on their way. */
function reset(player) {
  for (const [state, hunt] of active) {
    if (hunt.player !== player) continue;
    removeCrab(hunt);
    active.delete(state);
  }
  for (const state of Object.values(states(player))) if (state.value >= BAITED) state.value = EMPTY;
}

/** A save made while a trap was baited (a crash) has no catch under way: the trap is empty. */
function login(event) { reset(event.player); sync(event, true); }

function cleanup(event) { reset(event.player); sync(event); }

function species(object) {
  const t = bases.get(object.getId())?.transforms;
  const O = H.core.ObjectIdentifiers, I = H.core.ItemIdentifiers, N = H.core.NpcIdentifiers;
  if (t?.includes(O.CRAB_TRAP_FULL_)) return { level: 21, xp: 64, ticks: 15, bait: I.FISH_OFFCUTS, npcs: [N.RED_CRAB], items: [I.RED_CRAB_2] };
  if (t?.includes(O.CRAB_TRAP_FULL__2)) return { level: 48, xp: 136, ticks: 15, bait: I.FISH_OFFCUTS, npcs: [N.BLUE_CRAB], items: [I.BLUE_CRAB] };
  if (t?.includes(O.CRAB_TRAP_FULL__3)) {
    return { level: 77, xp: 216, ticks: 25, bait: I.FINE_FISH_OFFCUTS, npcs: [N.RAINBOW_CRAB, N.RAINBOW_CRAB_2, N.RAINBOW_CRAB_3],
      items: [I.RAINBOW_CRAB, I.RAINBOW_CRAB_4, I.RAINBOW_CRAB_7] };
  }
  return null;
}

// Trap limit follows the standard 1 + level/20 formula, capped at 5. Building isn't limited, only baited and full traps.
function allowed(player) { return Math.min(5, 1 + Math.floor(C.level(player) / 20)); }

function atLimit(player) {
  return Object.values(states(player)).filter(state => state.value >= BAITED).length >= allowed(player);
}

function seq(name) { return H.core.CacheDefinitions.getSeqId(name); }

/** What building a trap takes: a plank, a bucket and two of the best nails carried (Wiki: Nails). */
function buildMaterials(player) {
  const I = H.core.ItemIdentifiers;
  const nails = nailIds(I).find(id => player.getInventory().getAmount(id) >= NAILS);
  return nails ? [[I.PLANK, 1], [I.BUCKET, 1], [nails, NAILS]] : null;
}

function canBuild(player, object) {
  const I = H.core.ItemIdentifiers;
  if (states(player)[object.getId()]?.value || !C.requireLevel(player, BUILD_LEVEL, H.core.Skill.CONSTRUCTION)) return false;
  const materials = buildMaterials(player);
  if (materials && C.hasTool(player, I.SAW) && C.hasTool(player, I.HAMMER) && C.exchange(player, materials, [], false)) return true;
  player.sendMessage("You need a saw, hammer, plank, bucket and two nails.");
  return false;
}

function build({ player, object }) {
  if (!bases.has(object.getId())) return false;
  if (!C.nearby(player, object) || !canBuild(player, object)) return true;
  C.cancel(player);
  C.begin(player, BUILD_TICKS, seq(SEQ.build), () => {
    if (!canBuild(player, object) || !C.exchange(player, buildMaterials(player), [])) return;
    states(player)[object.getId()] = { value: EMPTY };
    sync({ player });
    player.getSkillManager().addExperiences(H.core.Skill.CONSTRUCTION, BUILD_XP);
  });
  return true;
}

function bait({ player, object }) {
  const def = species(object);
  if (!def) return false;
  if (states(player)[object.getId()]?.value !== EMPTY || !C.nearby(player, object) || !C.requireLevel(player, def.level)) return true;
  if (atLimit(player)) { player.sendMessage("You have already baited your maximum number of crab traps."); return true; }
  if (!setBait(player, object, def)) {
    player.sendMessage(`You need some ${H.core.ItemDefinition.forId(def.bait).getName().toLowerCase()} to bait this trap.`);
  }
  return true;
}

/** Baits an empty trap at once; false without the bait. The level and the limit are the caller's to check. */
function setBait(player, object, def) {
  const state = states(player)[object.getId()];
  if (state?.value !== EMPTY || !C.active(player) || player.busy() || !C.exchange(player, [[def.bait, 1]], [])) return false;
  C.cancel(player);
  player.getSkillManager().stopSkillable();
  player.performAnimation(new H.core.Animation(C.ANIM.PICKUP));
  const walkAt = H.tick + def.ticks, lidAt = walkAt + (walks.get(object.getId()) ?? WALK_TICKS);
  state.value = BAITED;
  active.set(state, { player, object, def, kind: C.roll(0, def.items.length - 1), walkAt, lidAt, fullAt: lidAt + LID_TICKS, crab: null, way: [] });
  H.players.add(player);
  sync({ player });
  return true;
}

/** Takes the crab out at once. As the Wiki says, neither this nor the bait that follows checks the Hunter level or the trap limit. */
function empty({ player, object }) {
  const def = species(object);
  if (!def) return false;
  const state = states(player)[object.getId()];
  // Wiki (Crab trap (baited)): the bait can't be taken out again, whatever the option says.
  if (!(state?.value >= FULL) || !C.nearby(player, object) || !C.active(player) || player.busy()) return true;
  const crab = [[def.items[state.value - FULL] ?? def.items[0], 1]];
  if (!C.exchange(player, [], crab)) { C.catchRefusal(player, [], crab); return true; }
  C.cancel(player);
  player.performAnimation(new H.core.Animation(C.ANIM.PICKUP));
  state.value = EMPTY;
  active.delete(state);
  sync({ player });
  refresh(object);
  C.xp(player, def.xp, "crab", def.npcs[0]);
  C.begin(player, REBAIT_TICKS, null, () => setBait(player, object, def), undefined, { reset: false });
  return true;
}

/** Sends the trap's loc again to everyone who can see it: the lid they saw fall is up again. */
function refresh(object) {
  H.core.World.forEachNetworkPlayer((viewer) => {
    if (viewer.getPrivateArea() !== object.getPrivateArea() || !viewer.getLocation().isViewableFrom(object.getLocation())) return;
    viewer.getPacketSender().sendObjectRemoval(object).sendObject(object);
  });
}

function use(event) {
  const def = species(event.object);
  if (!def) return;
  event.handled = true;
  if (event.itemId === def.bait) bait(event);
}

/** The shortest free way from the trap to a tile `length` steps off, nearest tile first; a shorter one when it is hemmed in. */
function approach(object, length) {
  const area = object.getPrivateArea(), seen = new Set([object.getLocation().toString()]);
  const ways = [[object.getLocation()]];
  for (const way of ways) {
    if (way.length > length) return way.slice(1);
    for (const [dx, dy] of DIRECTIONS) {
      const tile = way.at(-1).transform(dx, dy);
      if (seen.has(tile.toString()) || H.core.RegionManager.blocked(tile, area)) continue;
      seen.add(tile.toString());
      ways.push([...way, tile]);
    }
  }
  return ways.at(-1).slice(1);
}

/** The crab comes up a few tiles off, seen by the trapper only. It stays there until its walk. */
function emerge(hunt) {
  const { player, object, def, kind } = hunt;
  const way = approach(object, hunt.lidAt - hunt.walkAt).reverse();
  if (!way.length) return;
  const [from, ...steps] = way;
  const crab = H.api.spawnNpc({ id: def.npcs[kind], x: from.getX(), y: from.getY(), z: from.getZ(), wanderRadius: 0, owner: player, ownerOnly: true });
  if (!crab) return;
  if (object.getPrivateArea()) crab.setArea(object.getPrivateArea());
  crab.__skipDefaultRespawn = true;
  crab.setScriptedMovement(true);
  crab.setFlag(H.core.NPC.WALK_THROUGH_ENTITIES_FLAG, true);
  crab.setFlag(IGNORE_CLIPPING_FLAG, true);
  crab.setPositionToFace(object.getLocation());
  crab.performAnimation(new H.core.Animation(seq(SEQ.emerge)));
  hunt.crab = crab;
  hunt.way = steps;
}

function removeCrab(hunt) {
  if (hunt.crab) H.api.removeNpc(hunt.crab);
  hunt.crab = null;
}

function process() {
  for (const [state, hunt] of active) {
    const { player, object } = hunt;
    if (!C.active(player) || !C.nearby(player, object, AREA_RANGE)) {
      removeCrab(hunt); active.delete(state);
      state.value = EMPTY;
      sync({ player });
    } else if (H.tick === hunt.walkAt - EMERGE_TICKS) {
      emerge(hunt);
    } else if (H.tick === hunt.walkAt) {
      for (const step of hunt.way) hunt.crab?.getMovementQueue().addSteps(step);
    } else if (H.tick === hunt.lidAt - 1) {
      hunt.crab?.setPositionToFace(object.getLocation());
      hunt.crab?.performAnimation(new H.core.Animation(seq(SEQ.caught)));
    } else if (H.tick === hunt.lidAt) {
      object.performAnimation(new H.core.Animation(seq(SEQ.lid)));
      // Its animation has slid it a tile forward by now, and goes on from the trap's own tile.
      hunt.crab?.telejump(object.getLocation());
    } else if (H.tick === hunt.fullAt) {
      removeCrab(hunt);
      state.value = FULL + hunt.kind;
      sync({ player });
    }
  }
}

module.exports = { ATTRIBUTE, initialize, build, bait, empty, use, login, sync, cleanup, process, bases, species, states };
