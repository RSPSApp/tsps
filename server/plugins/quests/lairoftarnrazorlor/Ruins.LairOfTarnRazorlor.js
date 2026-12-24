"use strict";

/**
 * The ruins of Tarn's Lair: the Passageways, the pillar jumps, the traps, and the terror dog cave's prayer drain.
 *
 * Captured (LairOfTarnRazorlor.bin, "T243" below, and local captures 3064, 3065, 3066, 3081, 3085; ticks in the PR):
 * - Passageways (LOTR_RUINS_DOOR_nA/B): the player stands one tile past the partner door, on the click's tick. 19 of the
 *   52 directions were captured and all fit that rule; LocTeleports plays those, this module the 33 others.
 * - Pillars and ledges, Jump-to (op5): only from exactly 2 tiles away in a straight line, else at once "You can't jump
 *   from where you are; you need to get closer to jump here." A jump: the player on the pillar with an exact move from
 *   the old tile (60/95), seq 4721 (delay 30), sound 2461 (delay 64); busy for four ticks.
 * - Floor spikes (20583, 20584): stepping on one: "You triggered a floor trap!", seq 1113, loc anim 1111, sound 1383, the
 *   walk stops; two ticks later 8 damage and the activated spikes (20587), back after 16 ticks. A step next to one
 *   sometimes sets it off harmlessly: "You triggered a floor trap, but fortunately weren't standing on it!", the loc
 *   anim and sound only. Search (op5) disarms it: seq 2244, sound 2387; +2 "You try to disarm the trap..." and the
 *   player steps onto it (20587); +3 "...and succeed."; disarmed for 49 ticks.
 * - Spear walls (20588, 20590, 20594, 20596, two locs along the corridor): Search: "You try to disarm the trap...",
 *   seq 881, sound 1631; +2 "...and succeed! You quickly walk past." and the player walks through, a tile a tick, each
 *   loc turning to its dummy (+1) as they pass; back after 49 ticks. Stepping into an armed wall: "You activate a spear
 *   trap, but quickly escape.", the player back on the tile they came from saying "Ouch!", loc anim 459, sound 1394,
 *   and a tick later floor(current Hitpoints / 10) damage (9 of 9 captured hits).
 * - Floor buttons (20634, 20636): Search: "You try to disarm the trap...", seq 881, sound 1631; +2 "...you hear a
 *   click.", the pressed button (20635, also for 20636 as captured), sounds 3316 and 2402; up for 99 ticks. Again while
 *   down: "That flagstone has already been pressed down. You'll need to wait until it reactivates."
 * - The hanging log (20572, 3141,4596,1): landing on the pillar at 3144,4597 with neither nearby button down (3081
 *   tick 1611): +5 loc anim 5588, an exact move off the pillar (seq 734, area sound 3318), +8 spotanim 354, +9 the
 *   floor below (same tile, plane 0) with seq 836 and "The huge log knocks you off!" (sound 2455), +11 18 damage.
 * - Wall crushers (20613, 20616, `lotr_trap_block_push`): stepping into one: "You run into a wall crusher.", an exact move one tile on in the
 *   crusher's facing (seq 2311), sounds 1181 and 1477; +2 spotanim 354; +3 the plane below, seq 836, "Ouch!"; +5 hits
 *   of 6 and 10 (6 and the trapdoor's 7 when pushed onto a trapdoor).
 * - Trapdoors (20628, plane 2): stopping on one: "You accidentally trigger a trap...", seq 2311, the open trapdoor
 *   (20629) with loc anim 1939, sound 1477; +2 spotanim 354; +3 plane 0 below, 7 damage.
 * - The terror dog cave (post-quest): "The inherent evil of the area rapidly drains your Prayer points!" on entering;
 *   Prayer drains a point every 2 ticks, prayers on or off (T243 ticks 838-889, captures 3068 and 3085).
 *
 * Inferred, not captured: trap states are each player's own here (live changes the loc for everyone); a harmless
 * spike trigger comes on a quarter of steps next to it (the captures show it is a chance, not its odds); the other
 * hanging logs, disarm failures and the trapdoors' reset; which tile a wall crusher guards (its own tile and the tile
 * it faces, from the three captured crushes).
 */
const PASSAGES = require("./data/passages.json").passages;
const TRAPS = require("./data/traps.json");

const JUMP = { seq: 4721, seqDelay: 30, sound: 2461, soundDelay: 64, start: 60, end: 95, busy: 4 };
const TOO_FAR = "You can't jump from where you are; you need to get closer to jump here.";
// Damage ranges from the Wiki (Tarn's Lair: spikes 7-8, the log 15-20); the recorded hits (8, 18) are within them.
const SPIKE = { seq: 1113, locAnim: 1111, sound: 1383, damage: [7, 8], activeTicks: 16, disarmSeq: 2244, disarmSound: 2387,
  disarmTicks: 49, nearChance: 0.25 };
const SPEAR = { seq: 881, sound: 1631, locAnim: 459, hitSound: 1394, resetTicks: 49 };
const BUTTON = { pressedTicks: 99, sounds: [3316, 2402] };
const LOG = { tile: [3141, 4596, 1], pillar: [3144, 4597, 1], buttons: [[3138, 4595, 1], [3143, 4602, 1]], locAnim: 5588,
  seq: 734, sound: 3318, fallSeq: 836, fallSound: 2455, damage: [15, 20] };
const CRUSH = { seq: 2311, sounds: [1181, 1477], push: 6, fall: 10, fallSeq: 836 };
/**
 * The crushers. A pair of walls (two crushers two tiles apart, facing the same way) rests until a player comes near one
 * of its walls (at most 2 tiles along the wall's line, 1 across it), then starts its cycle 2-4 ticks later, rolled, on
 * its own clock (3081: first moves 4, 3, 2, 4, 4, 2 and 3 ticks after the player comes near, at 1517, 1759, 1904,
 * 4270, 5032, 5852 and 6859; the two pairs on the y 4600 ledge start a tick apart). A player 3 tiles along leaves it at
 * rest (3081: about 2,200 ticks on 3167,4600 and two cycles), and so does one 2 tiles across: 3175,4598, where the east
 * passage lands (3081 ticks 1744-1751, nothing moves until the player steps onto 3174,4600).
 * The cycle: the wall's Anim id for 4 ticks, then its static id for 2 (3081 ticks 4270-4658: 78 four-tick Anim spells,
 * 67 two-tick static ones; repeats 5 or 6 ticks apart, 6 used). Once nobody is near as it goes back, the pair rests.
 * A player on a guarded tile is crushed as the wall changes either way: going out (3081 tick 1759, 3085 tick 3005) or
 * back (3081 ticks 6863 and 7625). Loc anim 5631 plays only on the wall that crushes someone (those are the only 5631s
 * in more than 100 cycles). 3085 tick 7339, 3 ticks into a spell, fits neither change. The wake rule (2 tiles along,
 * 1 across, 2-4 ticks) is the closest fit, not a recorded rule; the state is kept per player.
 */
const CRUSHER_CYCLE = { anim: 4, rest: 2, along: 2, across: 1, delay: [2, 4], locAnim: 5631 };
const CRUSHER_ANIM = new Map([[20613, 20615], [20616, 20618]]);
const TRAPDOOR = { seq: 2311, locAnim: 1939, sound: 1477, damage: 7 };
const FALL_SPOT = 354;
const BUSY_VARBIT = 12393;
const DOG_ROOM = { minX: 3136, maxX: 3167, minY: 4640, maxY: 4662, z: 0 };
/** The ruins, every plane: where the traps' delayed steps may still play. */
const RUINS = { minX: 3136, maxX: 3199, minY: 4544, maxY: 4607 };
const DRAIN_MESSAGE = "The inherent evil of the area rapidly drains your Prayer points!";

const MESSAGES = {
  spike: "You triggered a floor trap!",
  nearMiss: "You triggered a floor trap, but fortunately weren't standing on it!",
  tryDisarm: "You try to disarm the trap...",
  spikeDisarmed: "...and succeed.",
  spearDisarmed: "...and succeed! You quickly walk past.",
  spear: "You activate a spear trap, but quickly escape.",
  click: "...you hear a click.",
  pressed: "That flagstone has already been pressed down. You'll need to wait until it reactivates.",
  log: "The huge log knocks you off!",
  crusher: "You run into a wall crusher.",
  trapdoor: "You accidentally trigger a trap...",
};

/** Rotation to the facing step (0 west, 1 north, 2 east, 3 south). */
const FACING = [[-1, 0], [0, 1], [1, 0], [0, -1]];

const key = (x, y, z) => `${x},${y},${z}`;

module.exports = function createRuins(api) {
  const {
    Animation, Area, Boundary, CacheDefinitions, CountdownTask, ForceMovement, GameObject, Graphic, HitDamage, HitMask,
    Location, Skill, TaskManager, World,
  } = api.core;

  const loc = (name) => {
    const id = CacheDefinitions.getLocId(name);
    if (!Number.isInteger(id)) throw new Error(`Lair of Tarn Razorlor: cache has no loc "${name}"`);
    return id;
  };
  const SPIKES = new Set([loc("lotr_trap_floor_spike"), loc("lotr_trap_floor_spike_lvl1")]);
  const SPIKE_ACTIVE = loc("lotr_trap_floor_spike_activated");
  const SPEARS = new Set([loc("lotr_trap_spear_wall"), loc("lotr_trap_spear_wall_lvl1"),
    loc("lotr_trap_spear_wall_no_water"), loc("lotr_trap_spear_wall_lvl1_no_water")]);
  const BUTTONS = new Set([loc("lotr_trap_button_lvl1"), loc("lotr_trap_button_lvl2")]);
  const BUTTON_PRESSED = loc("lotr_trap_button_pressed_lvl1");
  const TRAPDOOR_CLOSED = loc("lotr_trap_trap_door_closed_lvl2");
  const TRAPDOOR_OPEN = loc("lotr_trap_trap_door_open_lvl2");
  const PASSAGE_IDS = new Set(PASSAGES.map((entry) => entry.id));

  /** Placements, from the map: spikes and trapdoors by tile; spear walls and crushers as their tiles. */
  const spikes = new Map();
  const trapdoors = new Map();
  const spearTiles = new Map();
  const spearLanes = new Map();
  const crusherTiles = new Map();
  const crushers = [];
  const crusherPairs = [];
  let mapped = false;

  function mapTraps() {
    if (mapped) return;
    mapped = true;
    const placement = ([id, x, y, z, type, face]) => ({ id, tile: [x, y, z], type, face });
    for (const row of TRAPS.spikes) spikes.set(key(row[1], row[2], row[3]), placement(row));
    for (const row of TRAPS.trapdoors) trapdoors.set(key(row[1], row[2], row[3]), placement(row));
    for (const row of TRAPS.crushers) {
      const crusher = placement(row);
      crusher.step = FACING[crusher.face & 3];
      crushers.push(crusher);
      const [x, y, z] = crusher.tile;
      crusher.guards = [[x, y, z], [x + crusher.step[0], y + crusher.step[1], z]];
      for (const tile of crusher.guards) crusherTiles.set(key(...tile), crusher);
    }
    // Pairs: two crushers on one plane, facing the same way, two tiles apart. A lone crusher is its own pair.
    for (const crusher of crushers) {
      if (crusher.pair) continue;
      const [x, y, z] = crusher.tile;
      const partner = crushers.find((other) => other !== crusher && !other.pair && other.face === crusher.face
        && other.tile[2] === z && Math.abs(other.tile[0] - x) + Math.abs(other.tile[1] - y) === 2
        && (other.tile[0] === x || other.tile[1] === y));
      const pair = { key: key(x, y, z), z, walls: partner ? [crusher, partner] : [crusher] };
      pair.guards = pair.walls.flatMap((wall) => wall.guards);
      for (const wall of pair.walls) wall.pair = pair;
      crusherPairs.push(pair);
    }
    // A spear wall is two locs side by side along the corridor.
    const walls = TRAPS.spears.map(placement);
    for (const wall of walls) {
      if (wall.pair) continue;
      const partner = walls.find((other) => other !== wall && !other.pair && other.id === wall.id && other.tile[2] === wall.tile[2]
        && Math.abs(other.tile[0] - wall.tile[0]) + Math.abs(other.tile[1] - wall.tile[1]) === 1);
      const pair = { locs: partner ? [wall, partner] : [wall] };
      wall.pair = pair;
      if (partner) partner.pair = pair;
      // Rotations 1/2 put the walkable lane on the far edge of the 2x1 loc.
      // Its origin is in the wall, not on the corridor (cache map square 49,71).
      const [ox, oy] = wall.face === 2 ? [1, 0] : wall.face === 1 ? [0, 1] : [0, 0];
      pair.lane = pair.locs.map(({ tile: [x, y, z] }) => [x + ox, y + oy, z])
        .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const axis = wall.face % 2 ? [1, 0] : [0, 1];
      const first = pair.lane[0], last = pair.lane.at(-1);
      pair.ends = [[first[0] - axis[0], first[1] - axis[1], first[2]],
        [last[0] + axis[0], last[1] + axis[1], last[2]]];
      for (const part of pair.locs) spearTiles.set(key(...part.tile), pair);
      for (const tile of pair.lane) spearLanes.set(key(...tile), pair);
    }
  }

  // ---------------------------------------------------------------------------------------------- shared helpers

  /** Per-player trap state: key -> tick it lasts until. */
  const states = new WeakMap();
  const now = () => World.getProcessCycle();
  function stateOf(player) {
    let state = states.get(player);
    if (!state) states.set(player, state = new Map());
    return state;
  }
  const isSet = (player, id) => (stateOf(player).get(id) ?? -1) > now();
  const setFor = (player, id, ticks) => stateOf(player).set(id, now() + ticks);

  function inRuins(player) {
    const at = player.getLocation();
    return at.getX() >= RUINS.minX && at.getX() <= RUINS.maxX && at.getY() >= RUINS.minY && at.getY() <= RUINS.maxY;
  }

  /**
   * A trap's next step, unless the player has died or left the ruins since (a respawn in Lumbridge took the log's
   * knock and its 18 damage there). A dropped sequence clears the trap's hold on the player.
   */
  function later(player, ticks, callback) {
    if (ticks <= 0) return callback();
    TaskManager.submit(new CountdownTask(player, ticks, () => {
      if (player.isRegistered?.() === false) return;
      if (player.getHitpoints?.() <= 0 || !inRuins(player)) {
        player.__lotrTrapBusy = false;
        player.__lotrDisarming = false;
        return;
      }
      callback();
    }));
  }

  /** A whole number from `low` to `high`, both included. */
  function roll([low, high]) {
    return low + Math.floor(Math.random() * (high - low + 1));
  }

  function hit(player, damage) {
    player.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, HitMask.RED)]);
  }

  function sound(player, id, delay = 0) {
    player.getPacketSender().sendSound(id, 1, delay);
  }

  function object(id, { tile, type, face }) {
    return new GameObject(id, new Location(...tile), type, face, null);
  }

  /** A trap loc as this player sees it (live changes it for everyone; here it is the player's own). */
  function show(player, id, placement) {
    player.getPacketSender().sendObject(object(id, placement));
  }

  function lock(player, ticks) {
    player.getMovementQueue().reset();
    player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
    const movement = player.getMovementQueue();
    movement.setBlockMovement(true);
    const held = movement.getBlockMovementGeneration?.();
    // Each has its own owner. The movement hold is released only while it is still this trap's: a death (or anything
    // else) that took it since keeps it. The busy varbit is cleared unless a newer trap lock has taken it (a crusher
    // pushing onto a trapdoor), so a death in a trap doesn't leave the player marked busy.
    const token = player.__lotrBusyToken = {};
    TaskManager.submit(new CountdownTask(player, ticks, () => {
      if (held === undefined || movement.getBlockMovementGeneration() === held) movement.setBlockMovement(false);
      if (player.__lotrBusyToken === token) player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
    }));
  }

  /**
   * An exact move, cleared once it has played (`end` client cycles, 30 a tick): a player left with one keeps
   * ignoring clicks until they relog.
   */
  function exactMove(player, movement, end) {
    player.setForceMovement(movement);
    TaskManager.submit(new CountdownTask(player, Math.max(1, Math.ceil(end / 30)), () => {
      if (player.getForceMovement?.() === movement) player.setForceMovement(null);
    }));
  }

  const busy = (player) => player.getMovementQueue().isMovementBlocked?.() === true || player.__lotrTrapBusy === true;

  /** One plane down (or `to` planes), same tile: the falls of the log, the crushers and the trapdoors. */
  function fall(player, z) {
    const at = player.getLocation();
    player.moveTo(new Location(at.getX(), at.getY(), z));
  }

  // ---------------------------------------------------------------------------------------------- passages

  function passage(event) {
    const { player, object: clicked, objectId } = event;
    if (!PASSAGE_IDS.has(objectId) || event.clickType !== 1 || !clicked) return false;
    const at = clicked.getLocation();
    const entry = PASSAGES.find((row) => row.id === objectId && row.at[0] === at.getX() && row.at[1] === at.getY()
      && row.at[2] === at.getZ());
    if (!entry) return false;
    const request = { object: clicked, clickType: 1, captured: false };
    api.emitCustomEvent("loc-teleports:captured", request);
    if (request.captured) return false;
    player.moveTo(new Location(...entry.to));
    return true;
  }

  // ---------------------------------------------------------------------------------------------- pillar jumps

  function isJumpLoc(definition) {
    const name = definition?.getName?.() ?? definition?.name;
    return name === "Pillar" || name === "Ledge";
  }

  function jumpRoute(event) {
    if (event.clickType !== 5 || !isLotrJump(event.objectId)) return;
    // Live answers a jump at once from where the player stands: no walk up to the pillar.
    const at = event.player.getLocation();
    event.destination = { x: at.getX(), y: at.getY(), z: at.getZ() };
  }

  const JUMP_IDS = new Set();
  for (let id = 20540; id <= 20569; id++) JUMP_IDS.add(id);
  const isLotrJump = (id) => JUMP_IDS.has(id);

  function jump(event) {
    const { player, object: clicked } = event;
    if (!isLotrJump(event.objectId) || !isJumpLoc(event.definition ?? clicked?.getDefinition?.())) return false;
    const wait = (player.__lotrJumpUntil ?? 0) - now();
    if (wait > 0 || busy(player)) {
      // Ignore repeated clicks; replaying an old event can restart a jump after a teleport.
      return true;
    }
    const from = player.getLocation();
    const to = clicked.getLocation();
    const dx = to.getX() - from.getX();
    const dy = to.getY() - from.getY();
    const straight = (Math.abs(dx) === 2 && dy === 0) || (Math.abs(dy) === 2 && dx === 0);
    if (!straight || to.getZ() !== from.getZ()) {
      player.sendMessage(TOO_FAR);
      return true;
    }
    const start = from.clone();
    const direction = dy > 0 ? 0 : dx > 0 ? 1 : dy < 0 ? 2 : 3;
    player.moveTo(to.clone());
    exactMove(player, new ForceMovement(start, new Location(dx, dy), JUMP.start, JUMP.end, direction, JUMP.seq), JUMP.end);
    const animation = new Animation(JUMP.seq);
    animation.delay = JUMP.seqDelay;
    player.performAnimation(animation);
    sound(player, JUMP.sound, JUMP.soundDelay);
    const sequence = CacheDefinitions.getSeq(JUMP.seq);
    const cycles = (sequence?.frameLengths ?? []).reduce((sum, length) => sum + length, 0);
    const duration = Math.max(JUMP.busy + 1, Math.ceil((cycles + JUMP.seqDelay) / 30));
    lock(player, duration);
    player.__lotrJumpUntil = now() + duration;
    if (to.getX() === LOG.pillar[0] && to.getY() === LOG.pillar[1] && to.getZ() === LOG.pillar[2]) swingLog(player);
    return true;
  }

  // ---------------------------------------------------------------------------------------------- the hanging log

  function swingLog(player) {
    if (LOG.buttons.some((tile) => isSet(player, `button:${key(...tile)}`))) return;
    player.__lotrTrapBusy = true;
    later(player, 5, () => {
      const at = player.getLocation();
      if (at.getX() !== LOG.pillar[0] || at.getY() !== LOG.pillar[1] || at.getZ() !== LOG.pillar[2]) {
        player.__lotrTrapBusy = false;
        return;
      }
      const sender = player.getPacketSender();
      sender.sendObjectAnimation(object(-1, { tile: LOG.tile, type: 10, face: 3 }), new Animation(LOG.locAnim));
      sender.sendAreaSound(LOG.sound, at.getX(), at.getY(), at.getZ(), 1, 0, 10);
      const off = new Location(at.getX() + 1, at.getY(), at.getZ());
      player.moveTo(off);
      exactMove(player, new ForceMovement(at.clone(), new Location(1, 0), 20, 40, 3, LOG.seq), 40);
      lock(player, 7);
      later(player, 3, () => player.getPacketSender().sendGraphic(Graphic.atHeight(FALL_SPOT, 0, 10), off));
      later(player, 4, () => {
        fall(player, 0);
        fallPose(player, LOG.fallSeq);
        player.sendMessage(MESSAGES.log);
        sound(player, LOG.fallSound);
        player.__lotrTrapBusy = false;
      });
      later(player, 6, () => hit(player, roll(LOG.damage)));
    });
  }

  // ---------------------------------------------------------------------------------------------- floor spikes

  function stepOnSpike(player, spike) {
    const id = `spike:${key(...spike.tile)}`;
    if (isSet(player, id)) return;
    setFor(player, id, 2 + SPIKE.activeTicks);
    player.getMovementQueue().reset();
    player.sendMessage(MESSAGES.spike);
    const animation = new Animation(SPIKE.seq);
    animation.delay = 1;
    player.performAnimation(animation);
    player.getPacketSender().sendObjectAnimation(object(spike.id, spike), new Animation(SPIKE.locAnim));
    sound(player, SPIKE.sound);
    later(player, 2, () => {
      hit(player, roll(SPIKE.damage));
      player.performAnimation(new Animation(-1));
      show(player, SPIKE_ACTIVE, spike);
    });
    later(player, 2 + SPIKE.activeTicks, () => show(player, spike.id, spike));
  }

  function nearSpike(player, spike) {
    const id = `spike:${key(...spike.tile)}`;
    if (isSet(player, id) || Math.random() >= SPIKE.nearChance) return;
    player.sendMessage(MESSAGES.nearMiss);
    player.getPacketSender().sendObjectAnimation(object(spike.id, spike), new Animation(SPIKE.locAnim));
    sound(player, SPIKE.sound);
  }

  function disarmSpike(player, spike) {
    const id = `spike:${key(...spike.tile)}`;
    if (busy(player)) return;
    player.setPositionToFace(new Location(...spike.tile));
    player.performAnimation(new Animation(SPIKE.disarmSeq));
    sound(player, SPIKE.disarmSound);
    setFor(player, id, 2 + SPIKE.disarmTicks);
    lock(player, 3);
    later(player, 2, () => {
      player.sendMessage(MESSAGES.tryDisarm);
      show(player, SPIKE_ACTIVE, spike);
      player.__lotrDisarming = true;
      player.moveTo(new Location(...spike.tile));
      player.__lotrDisarming = false;
    });
    later(player, 3, () => player.sendMessage(MESSAGES.spikeDisarmed));
    later(player, 2 + SPIKE.disarmTicks, () => show(player, spike.id, spike));
  }

  // ---------------------------------------------------------------------------------------------- spear walls

  function wallId(pair) {
    return `spear:${key(...pair.locs[0].tile)}`;
  }

  function spearRoute(event) {
    if (event.clickType !== 5 || !SPEARS.has(event.objectId) || !event.object) return;
    mapTraps();
    const at = event.object.getLocation();
    const pair = spearTiles.get(key(at.getX(), at.getY(), at.getZ()));
    if (!pair) return;
    const from = event.player.getLocation();
    // The end the player can walk to without crossing the armed lane, nearest by steps; straight-line distance
    // only breaks ties. From (3191,4558) the north end of 20588 (3195,4557) is a tile closer as the crow flies
    // but lies past the lane, so the route goes round to the south end. That choice is inferred from the map: no
    // recording starts a Search from (3191,4558). rsprox_transcripts/243/930044.txt:4222-4517 only shows a player who
    // came up from the south, clicked along y 4555 to (3196,4556) and searched standing on that end (oploc5).
    const steps = stepsAvoiding(from, pair, event.player.getPrivateArea());
    const manhattan = (end) => Math.abs(end[0] - from.getX()) + Math.abs(end[1] - from.getY());
    const ends = pair.ends.slice().sort((a, b) => (steps(a) - steps(b)) || (manhattan(a) - manhattan(b)));
    const [x, y, z] = ends[0];
    event.destination = { x, y, z };
  }

  /** Walking steps from `from` to each tile, with the spear lane treated as solid (Infinity when unreachable). */
  function stepsAvoiding(from, pair, area, radius = 24) {
    const z = from.getZ();
    const fx = from.getX(), fy = from.getY();
    const lane = new Set(pair.lane.map((tile) => key(...tile)));
    const dist = new Map([[key(fx, fy, z), 0]]);
    const queue = [[fx, fy]];
    for (let head = 0; head < queue.length; head++) {
      const [x, y] = queue[head];
      const d = dist.get(key(x, y, z));
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        if (!dx && !dy) continue;
        const nx = x + dx, ny = y + dy;
        const id = key(nx, ny, z);
        if (dist.has(id) || lane.has(id) || Math.abs(nx - fx) > radius || Math.abs(ny - fy) > radius) continue;
        // A diagonal may not cut the corner of a lane tile either.
        if (dx && dy && (lane.has(key(x + dx, y, z)) || lane.has(key(x, y + dy, z)))) continue;
        if (!api.core.RegionManager.canMove(x, y, nx, ny, z, 1, 1, area)) continue;
        dist.set(id, d + 1);
        queue.push([nx, ny]);
      }
    }
    return ([x, y, tz]) => (tz === z ? dist.get(key(x, y, z)) ?? Infinity : Infinity);
  }

  // 836's final frame lasts 20,000 client cycles. Stop our fall pose after landing,
  // even on leaving the ruins, but never interrupt a newer animation/death.
  function fallPose(player, id) {
    player.performAnimation(new Animation(id));
    const generation = player.getAnimationGeneration();
    TaskManager.submit(new CountdownTask(player, 2, () => {
      if (player.getAnimationGeneration() === generation && player.getHitpoints() > 0) {
        player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
      }
    }));
  }

  function disarmSpears(player, pair) {
    if (busy(player)) return;
    const from = player.getLocation();
    const side = pair.ends.findIndex(([x, y, z]) => from.getX() === x && from.getY() === y && from.getZ() === z);
    if (side < 0) return;
    const sorted = side === 0 ? pair.locs.slice().sort((a, b) => a.tile[0] - b.tile[0] || a.tile[1] - b.tile[1])
      : pair.locs.slice().sort((a, b) => b.tile[0] - a.tile[0] || b.tile[1] - a.tile[1]);
    const path = side === 0 ? [...pair.lane, pair.ends[1]] : [...pair.lane].reverse().concat([pair.ends[0]]);
    // Refuse corrupt placements instead of stranding a player in solid terrain.
    if (path.some((tile) => api.core.RegionManager.blocked(new Location(...tile), player.getPrivateArea()))) return;
    player.sendMessage(MESSAGES.tryDisarm);
    player.performAnimation(new Animation(SPEAR.seq));
    sound(player, SPEAR.sound);
    setFor(player, wallId(pair), 3 + SPEAR.resetTicks);
    const steps = path.length;
    lock(player, 2 + steps);
    later(player, 2, () => {
      player.sendMessage(MESSAGES.spearDisarmed);
      player.__lotrTrapBusy = true;
    });
    for (let i = 1; i <= steps; i++) {
      later(player, 1 + i, () => {
        const expected = i === 1 ? pair.ends[side] : path[i - 2];
        const at = player.getLocation();
        if (at.getX() !== expected[0] || at.getY() !== expected[1] || at.getZ() !== expected[2]) {
          player.__lotrTrapBusy = false;
          return;
        }
        player.__lotrDisarming = true;
        player.moveTo(new Location(...path[i - 1]));
        player.__lotrDisarming = false;
        const part = sorted[i - 1];
        if (part) later(player, 1, () => show(player, part.id + 1, part));
        if (i === steps) player.__lotrTrapBusy = false;
      });
    }
    for (const part of sorted) later(player, 3 + SPEAR.resetTicks, () => show(player, part.id, part));
  }

  function stepIntoSpears(player, pair, previous) {
    if (isSet(player, wallId(pair)) || isSet(player, `sprung:${wallId(pair)}`)) return;
    setFor(player, `sprung:${wallId(pair)}`, 1);
    player.getMovementQueue().reset();
    player.sendMessage(MESSAGES.spear);
    const back = previous.clone();
    player.__lotrDisarming = true;
    player.moveTo(back);
    player.__lotrDisarming = false;
    player.forceChat("Ouch!");
    const nearest = pair.locs.slice().sort((a, b) =>
      (Math.abs(a.tile[0] - back.getX()) + Math.abs(a.tile[1] - back.getY()))
      - (Math.abs(b.tile[0] - back.getX()) + Math.abs(b.tile[1] - back.getY())))[0];
    player.getPacketSender().sendObjectAnimation(object(nearest.id, nearest), new Animation(SPEAR.locAnim));
    sound(player, SPEAR.hitSound);
    const damage = Math.floor(player.getSkillManager().getCurrentLevel(Skill.HITPOINTS) / 10);
    later(player, 1, () => { if (damage > 0) hit(player, damage); });
  }

  // ---------------------------------------------------------------------------------------------- buttons

  function pressButton(player, clicked) {
    const at = clicked.getLocation();
    const id = `button:${key(at.getX(), at.getY(), at.getZ())}`;
    if (isSet(player, id)) {
      player.sendMessage(MESSAGES.pressed);
      return;
    }
    if (busy(player)) return;
    const placement = { tile: [at.getX(), at.getY(), at.getZ()], type: clicked.getType(), face: clicked.getFace() };
    player.sendMessage(MESSAGES.tryDisarm);
    player.performAnimation(new Animation(SPEAR.seq));
    sound(player, SPEAR.sound);
    setFor(player, id, 2 + BUTTON.pressedTicks);
    lock(player, 2);
    later(player, 2, () => {
      player.sendMessage(MESSAGES.click);
      show(player, BUTTON_PRESSED, placement);
      for (const effect of BUTTON.sounds) sound(player, effect);
    });
    later(player, 2 + BUTTON.pressedTicks, () => show(player, clicked.getId(), placement));
  }

  // ---------------------------------------------------------------------------------------------- crushers and trapdoors

  function crush(player, crusher, wallId = crusher.id) {
    if (busy(player)) return;
    player.getPacketSender().sendObjectAnimation(object(wallId, crusher), new Animation(CRUSHER_CYCLE.locAnim));
    const at = player.getLocation();
    const [dx, dy] = crusher.step;
    const landing = new Location(at.getX() + dx, at.getY() + dy, at.getZ());
    player.__lotrTrapBusy = true;
    player.getMovementQueue().reset();
    player.sendMessage(MESSAGES.crusher);
    player.moveTo(landing);
    const direction = dy > 0 ? 0 : dx > 0 ? 1 : dy < 0 ? 2 : 3;
    exactMove(player, new ForceMovement(at.clone(), new Location(dx, dy), 10, 30, direction, CRUSH.seq), 30);
    for (const effect of CRUSH.sounds) sound(player, effect);
    lock(player, 4);
    const trapdoor = trapdoors.get(key(landing.getX(), landing.getY(), landing.getZ()));
    if (trapdoor) {
      player.__lotrTrapBusy = false;
      later(player, 1, () => openTrapdoor(player, trapdoor));
      later(player, 5, () => hit(player, CRUSH.push));
      return;
    }
    later(player, 2, () => player.getPacketSender().sendGraphic(Graphic.atHeight(FALL_SPOT, 0, 10), landing));
    later(player, 3, () => {
      fall(player, Math.max(0, landing.getZ() - 1));
      fallPose(player, CRUSH.fallSeq);
      player.forceChat("Ouch!");
      player.__lotrTrapBusy = false;
    });
    later(player, 5, () => {
      hit(player, CRUSH.push);
      hit(player, CRUSH.fall);
    });
  }

  function openTrapdoor(player, trapdoor) {
    const id = `trapdoor:${key(...trapdoor.tile)}`;
    if (isSet(player, id)) return;
    setFor(player, id, 6);
    player.__lotrTrapBusy = true;
    player.getMovementQueue().reset();
    player.sendMessage(MESSAGES.trapdoor);
    player.performAnimation(new Animation(TRAPDOOR.seq));
    show(player, TRAPDOOR_OPEN, trapdoor);
    player.getPacketSender().sendObjectAnimation(object(TRAPDOOR_OPEN, trapdoor), new Animation(TRAPDOOR.locAnim));
    sound(player, TRAPDOOR.sound);
    lock(player, 3);
    later(player, 2, () => player.getPacketSender().sendGraphic(Graphic.atHeight(FALL_SPOT, 0, 10), new Location(...trapdoor.tile)));
    later(player, 3, () => {
      fall(player, 0);
      hit(player, TRAPDOOR.damage);
      player.__lotrTrapBusy = false;
      show(player, TRAPDOOR_CLOSED, trapdoor);
    });
  }

  // ---------------------------------------------------------------------------------------------- stepping

  function inLair(location) {
    return location.getX() >= 3136 && location.getX() <= 3199 && location.getY() >= 4544 && location.getY() <= 4607;
  }

  function moved({ player, previous, location }) {
    if (!location || !inLair(location) || player.__lotrDisarming) return;
    mapTraps();
    const [x, y, z] = [location.getX(), location.getY(), location.getZ()];
    if (player.__lotrTrapBusy) return;
    const spike = spikes.get(key(x, y, z));
    if (spike) return stepOnSpike(player, spike);
    const pair = spearLanes.get(key(x, y, z));
    if (pair && previous) return stepIntoSpears(player, pair, previous);
    const trapdoor = trapdoors.get(key(x, y, z));
    if (trapdoor) return later(player, 1, () => {
      const at = player.getLocation();
      if (at.getX() === x && at.getY() === y && at.getZ() === z) openTrapdoor(player, trapdoor);
    });
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const near = (dx || dy) ? spikes.get(key(x + dx, y + dy, z)) : null;
        if (near) nearSpike(player, near);
      }
    }
  }

  function search(event) {
    const { player, object: clicked, objectId } = event;
    if (!clicked) return false;
    mapTraps();
    const at = clicked.getLocation();
    const tile = key(at.getX(), at.getY(), at.getZ());
    if (SPIKES.has(objectId) && event.clickType === 5) {
      const spike = spikes.get(tile);
      if (spike) disarmSpike(player, spike);
      return true;
    }
    if (SPEARS.has(objectId) && event.clickType === 5) {
      const pair = spearTiles.get(tile);
      if (pair) disarmSpears(player, pair);
      return true;
    }
    if (BUTTONS.has(objectId) && event.clickType === 1) {
      pressButton(player, clicked);
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------------------------------------------- the dog cave

  class DogCave extends Area {
    /** Prayer drains every second tick. */
    runsEveryTurnForBots() { return true; }

    constructor() {
      super([new Boundary(DOG_ROOM.minX, DOG_ROOM.maxX, DOG_ROOM.minY, DOG_ROOM.maxY, DOG_ROOM.z)]);
      this.ticks = new WeakMap();
    }
    getName() { return "Tarn's Lair terror dog cave"; }
    isMulti() { return true; }
    postEnter(mobile) {
      if (!mobile?.isPlayer?.()) return;
      this.ticks.set(mobile, 0);
      mobile.sendMessage(DRAIN_MESSAGE);
    }
    process(mobile) {
      if (!mobile?.isPlayer?.()) return;
      const ticks = (this.ticks.get(mobile) ?? 0) + 1;
      this.ticks.set(mobile, ticks);
      if (ticks % 2 !== 0) return;
      const skills = mobile.getSkillManager();
      if (skills.getCurrentLevel(Skill.PRAYER) > 0) skills.decreaseCurrentLevel(Skill.PRAYER, 1, 0);
    }
  }

  // ---------------------------------------------------------------------------------------------- the crushers' cycle

  /** Each player's running pairs: pair key -> the tick its cycle started. A pair not in it is at rest. */
  const crusherClocks = new WeakMap();

  /** A running pair's change this tick: "out" as the Anim spell starts, "back" as it ends, else null. */
  function crusherPhase(start, tick = now()) {
    if (tick < start) return null;
    const phase = (tick - start) % (CRUSHER_CYCLE.anim + CRUSHER_CYCLE.rest);
    return phase === 0 ? "out" : phase === CRUSHER_CYCLE.anim ? "back" : null;
  }

  /** Near one of the pair's walls: measured from the wall's own tile, along its line and across it (its facing). */
  function nearPair(player, pair) {
    const at = player.getLocation();
    if (at.getZ() !== pair.z) return false;
    return pair.walls.some(({ tile: [x, y], step: [sx] }) => {
      const dx = Math.abs(at.getX() - x);
      const dy = Math.abs(at.getY() - y);
      const [across, along] = sx !== 0 ? [dx, dy] : [dy, dx];
      return along <= CRUSHER_CYCLE.along && across <= CRUSHER_CYCLE.across;
    });
  }

  /** A pair back at rest for this player: its walls shown static, its clock gone (a fall, leaving the ruins). */
  function restPair(player, clocks, pair) {
    for (const wall of pair.walls) show(player, wall.id, wall);
    clocks.delete(pair.key);
  }

  function restAll(player) {
    const clocks = crusherClocks.get(player);
    if (!clocks) return;
    for (const pair of crusherPairs) if (clocks.has(pair.key)) restPair(player, clocks, pair);
  }

  const wallFor = (crusher, phase) => phase === "out" ? CRUSHER_ANIM.get(crusher.id) ?? crusher.id : crusher.id;

  /**
   * Each tick in the ruins: a pair wakes when the player comes near, its walls change on its own clock, either change
   * crushes the player if they stand on one of its tiles, and it rests again once they have moved off as it goes back.
   */
  function crusherTick(player) {
    mapTraps();
    let clocks = crusherClocks.get(player);
    if (!clocks) crusherClocks.set(player, clocks = new Map());
    const tick = now();
    const at = player.getLocation();
    const standing = crusherTiles.get(key(at.getX(), at.getY(), at.getZ()));
    for (const pair of crusherPairs) {
      const near = nearPair(player, pair);
      if (!clocks.has(pair.key)) {
        if (near) clocks.set(pair.key, tick + roll(CRUSHER_CYCLE.delay));
        continue;
      }
      // Off the pair's plane (crushed off the ledge, a trapdoor): its walls go back to rest for this player.
      if (pair.z !== at.getZ()) {
        restPair(player, clocks, pair);
        continue;
      }
      const phase = crusherPhase(clocks.get(pair.key), tick);
      if (!phase) continue;
      if (pair.z === at.getZ()) for (const wall of pair.walls) show(player, wallFor(wall, phase), wall);
      if (phase === "back" && !near) clocks.delete(pair.key);
      if (standing?.pair === pair && !player.__lotrTrapBusy && !player.__lotrDisarming) {
        crush(player, standing, wallFor(standing, phase));
      }
    }
  }

  /** The ruins' upper planes, where the crushers are: multi-combat, as the world's zone for the lair. */
  class Ruins extends Area {
    constructor() {
      super([1, 2].map((z) => new Boundary(RUINS.minX, RUINS.maxX, RUINS.minY, RUINS.maxY, z)));
    }
    getName() { return "Tarn's Lair ruins"; }
    isMulti() { return true; }
    process(mobile) {
      if (mobile?.isPlayer?.()) crusherTick(mobile);
    }
    postLeave(mobile) {
      if (mobile?.isPlayer?.()) restAll(mobile);
    }
  }

  function attach() {
    api.onObjectRoute(jumpRoute);
    api.onObjectRoute(spearRoute);
    api.onObjectInteraction((event) => {
      if (event.handled) return;
      if (jump(event) || passage(event) || search(event)) event.handled = true;
    });
    api.onPlayerLocationChange(moved);
    api.registerArea(new DogCave());
    api.registerArea(new Ruins());
  }

  return { attach, _test: { moved, search, jump, passage, mapTraps, spikes, spearTiles, crusherTiles, trapdoors, MESSAGES, crusherPhase, crusherTick, crusherPairs, CRUSHER_CYCLE } };
};
