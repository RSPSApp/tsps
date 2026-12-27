"use strict";

/**
 * The Sophanem Dungeon's hazards that nothing warns of or disarms (plane 2): its wall crushers (../QuestWallCrushers),
 * sand pits (contact_floor_trap 20335, four) and scarab traps (quest_contact_scarab 20336, the eight scarab symbols on
 * the walls). Each acts on the tile its loc stands on, when a player's tick ends there. The spike and spear traps are
 * in Traps.Contact.
 *
 * Sand pit, recorded (rsprox rec 3016, rev 231, ticks 16-80; local 1002026, rev 242, ticks 2287-2298):
 * - The tick after the step: "You've disturbed a swarm of scarabs!", synth 1478 (delay 10) and a Scarab Swarm (4192)
 *   two or three tiles away, playing scarab_spiral (1949) over the cracking ground (spotanim 356 on its tile). The player
 *   walks on freely.
 * - The swarm faces the player from the next tick and first moves or bites four ticks after it came up.
 * - The pit stays quiet for a while: rec 3016 stepped on it nine more times 22 to 47 ticks after the swarm came up with
 *   nothing, and at 50 ticks another came.
 * - The swarm gives up and is gone a tick later once the player is away (1002026: five tiles from where it came up).
 *   Wiki (Scarab Swarm): aggressive only to the player who disturbed it.
 *
 * Scarab trap, recorded twice (rsprox rec 3015, rev 231, arrivals at ticks 5871 and 6074). Ticks after the arrival:
 *   1 "You accidentally trigger a trap..."; 2 ics_comedy_fall (2311), the pitfall (6521, shape 22) opening (1939) under
 *   the player, synth 2478; 6 spotanim 354 and synth 2476, both delay 10; 7 the fade out; 8 the minimap off; 9 the
 *   pitfall gone; 10 the cavern below (256 east, 128 south, plane 0); 12 the fade in, the light source out (synth
 *   2412) and 5 damage.
 *
 * Ours (not recorded): the swarm's tile is any the pit reaches in two or three steps; one swarm a player at a time; the
 * player is held from the trap's line to the fade in, and can't attack or hit back while they fall; synth 2412 only when
 * a light went out. The minimap goes off for the fall and back on with the fade in, unless the dungeon's darkness hides
 * it there (level 3: Darkness owns darkness_level and the minimap). The lights a trap puts out are LightSources' extinguishable
 * ones, so the Wiki's bruma torch, Kandarin headgear, Firemaking cape and abyssal lantern stay lit.
 */

const { createWallCrushers } = require("../QuestWallCrushers");
const PlayerHitSounds = require("../../combat/PlayerHitSounds.plugin");
const LightSources = require("../../items/LightSources.plugin");
const Darkness = require("../../world/Darkness.plugin");

const PLANE = 2;
const MAZE = { minX: 2112, maxX: 2175, minY: 4352, maxY: 4415 };

const PIT = {
  gameval: "contact_floor_trap", npc: "ics_scarab_swarm", message: "You've disturbed a swarm of scarabs!",
  sound: 1478, soundDelay: 10, spiral: 1949, cracks: 356, idleTicks: 4, quietTicks: 50, near: 2, far: 3, leash: 5,
};
const FALL = {
  gameval: "quest_contact_scarab", message: "You accidentally trigger a trap...", sequence: 2311,
  pitfall: "deserttreasure_pitfall", shape: 22, opening: 1939, openSound: 2478,
  smoke: 354, smokeSound: 2476, smokeDelay: 10, dx: 256, dy: -128, plane: 0, damage: 5, lightSound: 2412,
};
/** fade_overlay (174) in the atmosphere slot, script 948 [from colour, from alpha, to colour, to alpha, cycles]. */
const FADE = { uid: (161 << 16) | 1, group: 174, script: 948, out: [0, 200, 0, 0, 50], in: [0, 0, 0, 50, 50], ticks: 2 };
const MINIMAP_STATE_VARBIT = 6719;
const MINIMAP_OFF = 2;

let core;
let api;
let crushers;
let random = Math.random;
/** Player -> { until, npc }: the cycle a sand pit can disturb another swarm for them, and the one they have. */
const swarms = new WeakMap();
/** Players in a scarab trap's fall. */
const falling = new WeakSet();

const now = () => core.World.getProcessCycle();
const alive = (player) => player.isRegistered() && player.getHitpoints() > 0;
const distance = (a, b) => Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY()));

/** Runs `step(n)` on each tick from the next one (n = 1) until it answers false. */
function eachTick(step) {
  let ticks = 0;
  core.TaskManager.submit(new (class extends core.Task {
    constructor() { super(1, undefined, false); }
    execute() { if (step(++ticks) === false) this.stop(); }
  })());
}

function locAt(gameval, tile) {
  return core.MapObjects.get(core.CacheDefinitions.getLocId(gameval), tile, null);
}

function moved({ player, location }) {
  if (location.getZ() !== PLANE || location.getX() < MAZE.minX || location.getX() > MAZE.maxX
    || location.getY() < MAZE.minY || location.getY() > MAZE.maxY || player.getPrivateArea()) return;
  if (falling.has(player) || crushers.stepped(player, location)) return;
  if (locAt(PIT.gameval, location)) stepOnPit(player, location);
  else if (locAt(FALL.gameval, location)) stepByScarab(player, location);
}

// ---------------------------------------------------------------------------
// Sand pits
// ---------------------------------------------------------------------------

function stepOnPit(player, pit) {
  const last = swarms.get(player);
  if (last && (now() + 1 < last.until || last.npc.isRegistered())) return;
  eachTick(() => {
    if (alive(player) && player.getLocation().getZ() === PLANE && distance(player.getLocation(), pit) <= 2) disturb(player, pit);
    return false;
  });
}

/** The tiles a walk from the pit reaches in two or three steps. */
function swarmTiles(pit) {
  const steps = new Map([[`${pit.getX()},${pit.getY()}`, { x: pit.getX(), y: pit.getY(), n: 0 }]]);
  for (const from of steps.values()) {
    if (from.n === PIT.far) continue;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const x = from.x + dx;
      const y = from.y + dy;
      if (steps.has(`${x},${y}`) || !core.RegionManager.canMove(from.x, from.y, x, y, PLANE, 1, 1, null)) continue;
      steps.set(`${x},${y}`, { x, y, n: from.n + 1 });
    }
  }
  return [...steps.values()].filter(({ n }) => n >= PIT.near);
}

function disturb(player, pit) {
  const tiles = swarmTiles(pit);
  const { x, y } = tiles[Math.floor(random() * tiles.length)];
  const npc = api.spawnNpc({ id: core.CacheDefinitions.getNpcId(PIT.npc), x, y, z: PLANE, owner: player, ownerOnly: true, wanderRadius: 0 });
  if (!npc) return;
  // Everyone sees it; ownerOnly keeps its aggression on the player who disturbed it.
  npc.setAdditionalObservers(() => true);
  swarms.set(player, { until: now() + PIT.quietTicks, npc });
  player.sendMessage(PIT.message);
  player.getPacketSender().sendSound(PIT.sound, 255, PIT.soundDelay);
  npc.performAnimation(new core.Animation(PIT.spiral));
  player.getPacketSender().sendGlobalGraphic(core.Graphic.atHeight(PIT.cracks, 0), npc.getLocation());
  npc.getMovementQueue().setBlockMovement(true);
  npc.getCombat().setAttackDelay(PIT.idleTicks);
  watchSwarm(player, npc, npc.getLocation().clone());
}

/** Up for four ticks, then after its player until it is killed or they are away. */
function watchSwarm(player, npc, home) {
  let givenUp = false;
  eachTick((tick) => {
    if (tick > 1 && !npc.isRegistered()) return false;
    if (npc.getHitpoints() <= 0) return false;
    if (givenUp || !alive(player)) {
      api.removeNpc(npc);
      return false;
    }
    if (tick === 1) npc.setMobileInteraction(player);
    if (tick < PIT.idleTicks) return true;
    if (tick === PIT.idleTicks) npc.getMovementQueue().setBlockMovement(false);
    const at = npc.getLocation();
    const there = player.getLocation();
    const away = there.getZ() !== PLANE || player.getPrivateArea() ? Infinity : distance(at, there);
    if (away > 15 || (away > 1 && distance(at, home) >= PIT.leash)) {
      npc.getCombat().reset();
      givenUp = true;
    } else if (npc.getCombat().getTarget() !== player) npc.getCombat().attack(player);
    return true;
  });
}

// ---------------------------------------------------------------------------
// Scarab traps
// ---------------------------------------------------------------------------

function stepByScarab(player, location) {
  const tile = location.clone();
  falling.add(player);
  const movement = player.getMovementQueue();
  const sender = player.getPacketSender();
  let hold = null;
  let viewers = [];
  let minimapOff = false;
  let overlay = null;
  const pitfall = new core.GameObject(core.CacheDefinitions.getLocId(FALL.pitfall), tile, FALL.shape, 0, null);
  const landing = new core.Location(tile.getX() + FALL.dx, tile.getY() + FALL.dy, FALL.plane);

  const closePitfall = () => {
    for (const viewer of viewers) if (viewer.isRegistered()) viewer.getPacketSender().sendObjectRemoval(pitfall);
    viewers = [];
  };
  const end = () => {
    falling.delete(player);
    closePitfall();
    if (hold !== null && movement.getBlockMovementGeneration() === hold) movement.setBlockMovement(false);
    // Back on with the fade in, unless the dark here hides it (Darkness sends that when its level reaches 3).
    const dark = minimapOff && Darkness.darkAreaAt(player.getLocation());
    if (minimapOff && !(dark && Darkness.darknessLevel(player, dark) === 3)) sender.sendVarbit(MINIMAP_STATE_VARBIT, 0);
    return false;
  };
  const fade = (values) => {
    overlay = sender.mountSubInterface(FADE.uid, FADE.group, 1, { postScripts: [{ scriptId: FADE.script, args: values }] });
  };

  eachTick((tick) => {
    // A death, a logout or a teleport out of the fall ends it where it is.
    if (!alive(player) || !player.getLocation().equals(tick > 10 ? landing : tile)) {
      if (overlay) sender.closeSubInterfaceMount(overlay);
      // Out of the fall's pose and its stall; a death plays its own.
      if (alive(player) && tick > 2 && tick <= 10) player.performAnimation(core.Animation.DEFAULT_RESET_ANIMATION);
      return end();
    }
    if (tick === 1) {
      player.getCombat().reset();
      movement.reset();
      movement.setBlockMovement(true);
      hold = movement.getBlockMovementGeneration();
      player.sendMessage(FALL.message);
    } else if (tick === 2) {
      player.performAnimation(new core.Animation(FALL.sequence));
      // Up to the landing's reset: a refused attack would otherwise put the player back on their feet.
      player.getCombat().setAnimationStall(10 - tick);
      viewers = [player, ...player.getLocalPlayers()];
      for (const viewer of viewers) {
        viewer.getPacketSender().sendObject(pitfall);
        viewer.getPacketSender().sendObjectAnimation(pitfall, new core.Animation(FALL.opening));
      }
      sender.sendSound(FALL.openSound, 255, 0);
    } else if (tick === 6) {
      const smoke = core.Graphic.atHeight(FALL.smoke, 0, FALL.smokeDelay);
      for (const viewer of viewers) if (viewer.isRegistered()) viewer.getPacketSender().sendGraphic(smoke, tile);
      sender.sendSound(FALL.smokeSound, 255, FALL.smokeDelay);
    } else if (tick === 7) fade(FADE.out);
    else if (tick === 8) {
      minimapOff = true;
      sender.sendVarbit(MINIMAP_STATE_VARBIT, MINIMAP_OFF);
    } else if (tick === 9) closePitfall();
    else if (tick === 10) {
      player.performAnimation(core.Animation.DEFAULT_RESET_ANIMATION);
      player.moveTo(landing);
    } else if (tick === 12) {
      land(player);
      fade(FADE.in);
      const mounted = overlay;
      eachTick((n) => {
        if (n < FADE.ticks) return true;
        if (player.isRegistered()) sender.closeSubInterfaceMount(mounted);
        return false;
      });
      return end();
    }
    return true;
  });
}

/** No attack, clicked or in return, by a player who is falling. Asked by others too (plugins.md), so it only answers. */
function noAttackWhileFalling(event) {
  if (falling.has(event.attacker)) event.allow = false;
}

function land(player) {
  if (LightSources.extinguishAll(player) > 0) player.getPacketSender().sendSound(FALL.lightSound, 255, 0);
  const damage = new core.HitDamage(FALL.damage, core.HitMask.RED).onApplied((taken) => {
    if (taken > 0) PlayerHitSounds.playOwnHurtSound(player);
  });
  player.getCombat().getHitQueue().addPendingDamage([damage]);
}

module.exports = function registerContactHazards(pluginApi) {
  api = pluginApi;
  core = api.core;
  crushers = createWallCrushers(api);
  api.onPlayerLocationChange(moved);
  api.onCanAttack(noAttackWhileFalling);
};

module.exports._test = {
  PIT, FALL, swarmTiles,
  setRandom(fn) { random = fn ?? Math.random; },
};
