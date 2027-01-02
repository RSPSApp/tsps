/**
 * NPCs that lie dormant until woken, from data/definitions/dormant-npcs.json. Each family has
 * its dormant and awake ids, its rise and sink animations, and what wakes it:
 * - "approach": crabs disguised as scenery (Rocks, Boulder, Sandy rocks, Fossil Rock, Swampy
 *   log, Sandy Boulder). A player who steps next to one, on any side, wakes it, unless the crab has
 *   become tolerant of them (crabs can only be fought while they are aggressive, Wiki). A family
 *   with a noticeRange (rock lobsters) creeps up to a player that near, still a rock, and wakes
 *   beside them;
 * - "attacked": wyrms and wyrmlings slithering on the ground rise when a player attacks them
 *   (Wiki), the tick after the swing (rsprox captures, docs/wyrms.md). Until then they lie
 *   still, a superior Shadow Wyrm that has just spawned included;
 * - "picked": Zanaris' zygomites stand as Fungi until a player picks one (rsprox captures,
 *   docs/dormant-npcs.md): the tick after arriving the player plays the pick animation, and
 *   on the next tick the cap leaps out as the zygomite, which can't be attacked until it has
 *   risen. Fossil Island's and the Stalker Den's Ancient Fungi play their rise (family.capRise)
 *   while still a cap, then turn into the zygomite, which fights at once.
 * Woken, it rises as its awake form, with that form's hitpoints, standing still and not
 * attacking until the rise is over, then attacks whoever woke it. Out of combat for a while it
 * walks back to where it lay, sinks and is dormant again, healed.
 * Crabs sit on coasts all over the map, so this follows players by map square and drives one
 * task each tick over the players in crab squares and the NPCs awake right now.
 */
const fs = require("fs");
const path = require("path");

/** Rock crabs killed towards the Fremennik easy task, the one diary task that counts. */
const ROCK_CRAB_KILLS_ATTRIBUTE = "disguised-crabs:rock-crab-kills";
/** Emitted when an awake NPC turns back into its dormant form. */
const SLEPT_EVENT = "dormant-npcs:slept";
/** Core's flag for a scripted NPC that keeps facing its player outside combat. */
const KEEP_FACING_FLAG = "interaction:keep";

let api = null;
let core = null;
let DATA = null;
/** Dormant npc id -> { family, awakeId }. */
const dormantIds = new Map();
/** "x,y,z" of each 64x64 map square with a tile from which a dormant spawn can be woken by approach. */
const crabSquares = new Set();
/** Players standing in a crab square. */
const watched = new Set();
/** Awake NPCs -> { family, awakeId, idle, hiding (ticks left), rising (ticks left), target, wokenBy }. */
const awake = new Map();
/** Dormant NPCs creeping up to a player -> that player, or null once they have lost them and go home. */
const creeping = new Map();
/** Dormant "attacked" NPCs a player attacked this tick -> that player; they rise on the next. */
const struck = new Map();
/** Picked caps, not yet risen -> { player, at (where they picked), wait (ticks to the pick), ticks (then to the rise), leaping (its capRise is playing) }. */
const picking = new Map();

const squareKey = (location) => `${location.getX() >> 6},${location.getY() >> 6},${location.getZ()}`;

function readJson(file) {
  return JSON.parse(fs.readFileSync(path.join(core.GameConstants.DEFINITIONS_DIRECTORY, file), "utf8"));
}

/** Loads the data, finds the crab squares from the spawns and starts the task. */
function start(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  DATA = readJson("dormant-npcs.json");
  for (const family of DATA.families) {
    for (const id of family.dormant) dormantIds.set(id, { family, awakeId: family.awake[id] });
    if (family.maxRange == null) continue;
    for (const id of Object.values(family.awake)) Object.assign(core.NpcDefinition.forId(id), { combatFollowDistance: family.maxRange });
  }
  for (const spawn of readJson("npc-spawns.json")) {
    const family = dormantIds.get(spawn.id)?.family;
    if (family?.trigger === "approach") watchSquares(spawn, family.noticeRange ?? DATA.wakeRange);
  }
  core.TaskManager.submit(new (class CrabsTask extends core.Task {
    constructor() {
      super(1, null, false);
    }
    execute() {
      tick();
    }
  })());
}

/** The map squares from which a player can wake this spawn: its own, and the next one where it lies on the edge. */
function watchSquares(spawn, range) {
  const reach = range + (core.NpcDefinition.forId(spawn.id)?.getSize?.() ?? 1) - 1;
  for (const x of [spawn.x - range, spawn.x + reach]) {
    for (const y of [spawn.y - range, spawn.y + reach]) crabSquares.add(`${x >> 6},${y >> 6},${spawn.level ?? spawn.z ?? 0}`);
  }
}

function track({ player }) {
  if (crabSquares.has(squareKey(player.getLocation()))) watched.add(player);
  else watched.delete(player);
}

function forget({ player }) {
  watched.delete(player);
}

/**
 * Tiles from the nearest of the NPC's own to the player (diagonal counts as one), after a step of (dx, dy) or as if it
 * stood `at` another tile; no floor is near another.
 */
function distance(npc, player, [dx, dy] = [0, 0], at = npc.getLocation()) {
  const to = player.getLocation();
  if (at.getZ() !== to.getZ()) return Infinity;
  const reach = npc.getSize() - 1;
  const [x, y] = [at.getX() + dx, at.getY() + dy];
  return Math.max(x - to.getX(), to.getX() - x - reach, y - to.getY(), to.getY() - y - reach, 0);
}

/**
 * Every crab beside the player rises; whether each may attack is the combat rules' call. The distance is from the
 * nearest of its tiles: Ammonite, Giant Rock and King Sand Crabs are 2x2. One that creeps up counts its notice range
 * from where it lay, however far it has come (Wiki, Aggressiveness; docs/dormant-npcs.md), and goes into `noticed`,
 * npc -> the nearest such player.
 */
function wakeNear(player, noticed) {
  if (!canBeWokenBy(player)) return;
  for (const npc of player.getLocalNpcs?.() ?? []) {
    const entry = npc ? dormantIds.get(npc.getId()) : null;
    if (entry?.family.trigger !== "approach" || npc.getHitpoints() <= 0) continue;
    const { noticeRange } = entry.family;
    const tiles = distance(npc, player);
    const inRange = noticeRange == null ? tiles <= DATA.wakeRange : distance(npc, player, [0, 0], npc.getSpawnPosition()) <= noticeRange;
    if (!inRange || !aggressiveTo(player, npc, entry.awakeId)) continue;
    if (isBeside(entry.family, tiles)) wake(npc, player);
    else if (!noticed.has(npc) || tiles < distance(npc, noticed.get(npc))) noticed.set(npc, player);
  }
}

/** Near enough to wake. One that creeps up doesn't wake right under a player: it steps aside first (recorded 3 of 3 times). */
function isBeside(family, tiles) {
  return tiles <= DATA.wakeRange && (tiles > 0 || family.noticeRange == null);
}

/** A step from under the player, in any direction that is open (recorded: west, south, south). Null when none is. */
function stepAside(npc) {
  const at = npc.getLocation();
  const open = [[-1, 0], [1, 0], [0, -1], [0, 1]].filter(([x, y]) => npc.getMovementQueue().canWalkTo(at.transform(x, y)));
  return open[Math.floor(Math.random() * open.length)] ?? null;
}

/** The step towards the player: diagonal, else east or west, else north or south. Null when none is open. */
function stepTowards(npc, player) {
  const at = npc.getLocation();
  const goal = core.PathFinder.naiveEntityDestination(npc, player);
  const dx = Math.sign(goal.getX() - at.getX());
  const dy = Math.sign(goal.getY() - at.getY());
  const queue = npc.getMovementQueue();
  return [[dx, dy], [dx, 0], [0, dy]].find(([x, y]) => (x !== 0 || y !== 0) && queue.canWalkTo(at.transform(x, y))) ?? null;
}

/**
 * A rock that has noticed a player turns to them and takes a step towards them each tick; on the step that brings it
 * beside them it wakes (rsprox.com, revision 243: 22 of 22, docs/dormant-npcs.md).
 */
function creep(npc, player) {
  const queue = npc.getMovementQueue();
  queue.reset();
  creeping.set(npc, player);
  npc.setFlag(KEEP_FACING_FLAG, true);
  npc.setMobileInteraction(player);
  const step = distance(npc, player) === 0 ? stepAside(npc) : stepTowards(npc, player);
  if (!step) return;
  queue.walkStep(step[0], step[1]);
  if (isBeside(dormantIds.get(npc.getId()).family, distance(npc, player, step))) wake(npc, player, true);
}

/** Its player is out of range: it looks away and stands for a tick (as recorded), then walks back to where it lay. */
function loseTrack(npc, player) {
  if (awake.has(npc) || !npc.isRegistered() || npc.getHitpoints() <= 0) {
    creeping.delete(npc);
    return;
  }
  const queue = npc.getMovementQueue();
  const home = npc.getSpawnPosition();
  if (player) {
    creeping.set(npc, null);
    queue.reset();
    npc.setFlag(KEEP_FACING_FLAG, false);
    npc.setMobileInteraction(null);
  } else if (npc.getLocation().equals(home)) {
    creeping.delete(npc);
  } else if (queue.size() === 0 && !queue.isMovings()) {
    core.PathFinder.calculateWalkRoute(npc, home.getX(), home.getY());
  }
}

/**
 * Whether this crab would still be aggressive towards the player (Wiki, Tolerance). Plugins that
 * keep monsters aggressive past tolerance (::aggro) answer through the same hook as for any NPC.
 */
function aggressiveTo(player, npc, awakeId) {
  const definition = core.NpcDefinition.forId(awakeId);
  return !definition?.buildsAggressionTolerance?.() || !player.getAggressionTolerance().finished()
    || core.PluginManager.emitNpcAggressionTolerance(player, npc) === true;
}

function canBeWokenBy(player) {
  return player.isRegistered() && player.getHitpoints() > 0;
}

/** `stepping`: it has a step to take on this very tick, which its rise doesn't cut short. */
function wake(npc, player, stepping = false) {
  const { family, awakeId } = dormantIds.get(npc.getId());
  const definition = core.NpcDefinition.forId(awakeId);
  npc.setNpcTransformationId(awakeId);
  npc.setMaxHitpoints(definition.getHitpoints());
  npc.setHitpoints(definition.getHitpoints());
  if (family.revealAnim != null) npc.performAnimation(new core.Animation(family.revealAnim));
  if (family.revealSound != null) player.getPacketSender?.().sendSound(family.revealSound, 1, 0);
  if (family.noticeRange != null) {
    npc.setFlag(KEEP_FACING_FLAG, true);
    npc.setMobileInteraction(player);
  }
  // It stays put while it rises: walking (to a side tile, say) would cut the rise short.
  if (!stepping) {
    npc.getMovementQueue().reset();
    npc.getMovementQueue().setBlockMovement(true);
  }
  creeping.delete(npc);
  const state = {
    family, awakeId, idle: 0, hiding: 0, rising: family.revealTicks, target: player, wokenBy: player,
  };
  awake.set(npc, state);
  if (state.rising === 0) risen(npc, state);
}

/**
 * Pick on a dormant "picked" NPC (a zygomite's Fungi), on arrival: refused while the player is
 * fighting something; otherwise the pick animation and sound come a tick later, and the NPC
 * rises the tick after that (rsprox captures).
 */
function pick({ player, npc }) {
  const entry = dormantIds.get(npc.getId());
  if (entry?.family.trigger !== "picked") return false;
  const { family } = entry;
  if (core.CombatFactory.inCombat(player)) {
    player.sendMessage(family.inCombatMessage);
    return true;
  }
  // Ours: a cap someone has just picked is theirs until it rises; a second pick does nothing.
  if (picking.has(npc) || npc.getHitpoints() <= 0) return true;
  picking.set(npc, { player, at: player.getLocation(), wait: family.pickDelay, ticks: family.pickTicks });
  return true;
}

/**
 * The pick plays once its delay is over, then the cap rises for its picker, if they are still
 * there to fight. Ours: a picker who has walked off by then doesn't pick. A family with a
 * capRise shows it on the cap first, and turns into its awake form once that is over.
 */
function pickTick(npc, state) {
  if (state.wait > 0) {
    if (--state.wait > 0) return;
    const { family } = dormantIds.get(npc.getId()) ?? {};
    if (!family || !canBeWokenBy(state.player) || !state.player.getLocation().equals(state.at)) {
      picking.delete(npc);
      return;
    }
    state.player.performAnimation(new core.Animation(family.pickAnim));
    state.player.getPacketSender().sendSound(family.pickSound, 1, 0);
    return;
  }
  if (--state.ticks > 0) return;
  const capRise = dormantIds.get(npc.getId())?.family.capRise;
  if (capRise && !state.leaping && npc.isRegistered()) {
    state.leaping = true;
    state.ticks = capRise.ticks;
    npc.performAnimation(new core.Animation(capRise.anim));
    npc.performGraphic(core.Graphic.delayed(capRise.graphic, capRise.graphicDelay));
    state.player.getPacketSender().sendSound(capRise.sound, 1, 0);
    return;
  }
  picking.delete(npc);
  if (!npc.isRegistered() || npc.getHitpoints() <= 0 || awake.has(npc) || !canBeWokenBy(state.player)) return;
  wake(npc, state.player);
}

/** Whether the NPC is dormant now and only a player's attack wakes it. */
function liesUntilAttacked(npc) {
  return !awake.has(npc) && dormantIds.get(npc.getId())?.family.trigger === "attacked";
}

/**
 * An "attacked" NPC never attacks in its dormant form (hit wakes it); nothing that is still
 * rising attacks back; and a picked one can't be attacked until it has risen (live disables its options).
 */
function onAttack(event) {
  const { attacker, target } = event;
  if (attacker?.isNpc?.() && (awake.get(attacker)?.rising ?? 0) > 0) {
    event.allow = false;
    return;
  }
  // It never starts a fight; damaged by something that queued no hit, it rises to answer.
  if (attacker?.isNpc?.() && target?.isPlayer?.() && liesUntilAttacked(attacker)) {
    if (attacker.getHitpoints() > 0 && attacker.getCombat().getAttacker?.() === target) struck.set(attacker, target);
    event.allow = false;
    return;
  }
  const rising = awake.get(target);
  if (attacker?.isPlayer?.() && rising?.rising > 0 && rising.family.trigger === "picked") {
    event.allow = false;
  }
}

/**
 * "combat:hit-queued" { player, target }: a player's swing, shot, cast or cannonball at a dormant
 * "attacked" NPC, hit or miss. Not the canAttack check, which also runs for clicks from afar and
 * ones refused later (too low a Slayer level).
 */
function hit({ player, target }) {
  if (target?.isNpc?.() && target.getHitpoints() > 0 && liesUntilAttacked(target) && !struck.has(target)) struck.set(target, player);
}

/**
 * Risen: free to move, and goes for whoever woke it. A hit landing while a wyrm rises doesn't
 * delay its first attack (rsprox 1150: 2 ticks after the rise in 26 of 26, docs/wyrms.md), so
 * its flinch delay is dropped.
 */
function risen(npc, state) {
  state.rising = 0;
  if (state.family.noticeRange != null) npc.setFlag(KEEP_FACING_FLAG, false);
  npc.getMovementQueue().setBlockMovement(false);
  if (state.target?.isRegistered?.() && state.target.getHitpoints() > 0) {
    if (state.family.trigger === "attacked") npc.getCombat().setAttackDelay?.(0);
    npc.getCombat().attack(state.target);
  }
  state.target = null;
  if (state.family.rests === false) staysAwake(npc, state.family);
}

/** A family that doesn't rest: awake until it is killed, wandering round where it lay. */
function staysAwake(npc, family) {
  awake.delete(npc);
  npc.getMovementCoordinator().setRadius(family.wanderRadius);
}

/** It comes back lying still, whoever or whatever killed it: a respawn takes over the wander radius it had awake. */
function added({ npc }) {
  if (dormantIds.get(npc.getId())?.family.rests === false) npc.getMovementCoordinator().setRadius(0);
}

/**
 * Back to scenery (its base form, as it spawned), healed, with its last fight's damage forgotten
 * so a later kill goes to whoever fights it next. `dormant-npcs:slept` { npc } tells
 * whatever kept state on the awake form (a Slayer finisher's last-legs line) to forget it.
 */
function sleep(npc) {
  npc.setNpcTransformationId(-1);
  npc.setMaxHitpoints(-1);
  npc.setHitpoints(npc.getMaxHitpoints());
  npc.getCombat?.()?.clearDamageMap?.();
  awake.delete(npc);
  api?.emitCustomEvent?.(SLEPT_EVENT, { npc });
}

/**
 * Awake: resting resets in combat; after a while it walks home, sinks, and sleeps. One left on
 * 0 hitpoints without dying (a zygomite waiting for its fungicide) rests and heals the same way.
 */
function restTick(npc, state) {
  if (!npc.isRegistered() || npc.isDyingFunction?.() === true) {
    awake.delete(npc);
    return;
  }
  if (state.rising > 0) {
    if (--state.rising === 0) risen(npc, state);
    return;
  }
  if (state.hiding > 0) {
    if (--state.hiding === 0) sleep(npc);
    return;
  }
  const beside = state.family.trigger === "approach" ? nearbyAggressors(npc, state) : [];
  if (beside.length > 0) {
    state.idle = 0;
    attackAgain(npc, beside);
    return;
  }
  if (core.CombatFactory.inCombat(npc)) {
    state.idle = 0;
    return;
  }
  state.idle++;
  if (state.idle < DATA.restTicks) return;
  const home = npc.getSpawnPosition();
  const atHome = npc.getLocation().equals(home);
  if (!atHome && state.idle < DATA.restTicks + DATA.returnGraceTicks) {
    const movement = npc.getMovementQueue();
    if (movement.size() === 0 && !movement.isMovings()) core.PathFinder.calculateWalkRoute(npc, home.getX(), home.getY());
    return;
  }
  npc.getMovementQueue().reset();
  npc.setMobileInteraction?.(null);
  if (state.family.hideAnim != null) npc.performAnimation(new core.Animation(state.family.hideAnim));
  state.hiding = state.family.hideTicks;
}

/** The players beside it who could still wake it: an approach-triggered NPC stays awake for them. */
function nearbyAggressors(npc, state) {
  const candidates = new Set([
    ...watched,
    ...(npc.getPlayersWithinDistance?.(DATA.wakeRange) ?? []),
    ...(state.wokenBy ? [state.wokenBy] : []),
  ]);
  return [...candidates].filter((player) => {
    return canBeWokenBy(player) && distance(npc, player) <= DATA.wakeRange && aggressiveTo(player, npc, state.awakeId);
  });
}

/**
 * One that is awake but has lost its player (they stepped away, or it was refused in single-way combat) goes for a
 * player it would wake for, whatever their combat level, as it does on waking. The core's aggression leaves out anyone
 * over twice its level, so it stood beside them doing nothing, and couldn't sink to be woken again (#12127).
 */
function attackAgain(npc, players) {
  const { CombatFactory, CanAttackResponse } = core;
  if (CombatFactory.inCombat(npc) || npc.getMovementCoordinator().getRetreatTarget() != null) return;
  const method = CombatFactory.getMethod(npc);
  const player = players.find((each) => CombatFactory.canAttack(npc, method, each) === CanAttackResponse.CAN_ATTACK);
  if (player) npc.getCombat().attack(player);
}

function tick() {
  const noticed = new Map();
  for (const player of watched) {
    if (!player.isRegistered()) watched.delete(player);
    else wakeNear(player, noticed);
  }
  for (const [npc, player] of creeping) if (!noticed.has(npc)) loseTrack(npc, player);
  for (const [npc, player] of noticed) if (dormantIds.has(npc.getId())) creep(npc, player);
  for (const [npc, state] of awake) restTick(npc, state);
  // After the awake ones, so a cap that rises now starts its rise next tick.
  for (const [npc, state] of picking) pickTick(npc, state);
  for (const [npc, player] of struck) {
    struck.delete(npc);
    if (npc.isRegistered() && npc.getHitpoints() > 0 && liesUntilAttacked(npc)) wake(npc, player);
  }
}

/** Whether a task's optional bounding boxes contain the NPC's tile. */
function inTaskArea(task, location) {
  if (!Array.isArray(task.areas) || task.areas.length === 0) return true;
  if (!location) return false;
  const x = location.getX();
  const y = location.getY();
  return task.areas.some(([minX, maxX, minY, maxY]) => x >= minX && x <= maxX && y >= minY && y <= maxY);
}

/** Kourend easy "Kill a Sandcrab" (not in Varlamore) and Fremennik easy "Kill 5 Rock crabs". */
function killed({ killer, npc }) {
  awake.delete(npc);
  creeping.delete(npc);
  picking.delete(npc);
  struck.delete(npc);
  if (!killer?.isPlayer?.()) return;
  const name = npc.getCurrentDefinition?.()?.getName?.();
  for (const task of DATA?.diary ?? []) {
    if (task.name !== name || !inTaskArea(task, npc.getLocation?.())) continue;
    const kills = task.count > 1 ? (Number(killer.getAttribute(ROCK_CRAB_KILLS_ATTRIBUTE)) || 0) + 1 : 1;
    if (task.count > 1) killer.setAttribute(ROCK_CRAB_KILLS_ATTRIBUTE, kills);
    if (kills >= task.count) api.emitCustomEvent("diary:task", { player: killer, diary: task.diary, task: task.task });
  }
}

/** Playable encounter IDs, read without starting a run or rolling rewards. */
function describeEncounters({ npcIds }) {
  for (const family of DATA?.families ?? []) for (const id of Object.values(family.awake)) npcIds.add(id);
}

module.exports = {
  name: "DormantNpcs",
  description: "Makes disguised crabs, rock lobsters, wyrms and zygomites lie dormant as scenery, rising and sinking when a player steps near, attacks or picks them.",
  members: true,
  register(pluginApi) {
    pluginApi.persistAttribute(ROCK_CRAB_KILLS_ATTRIBUTE);
    pluginApi.onServerStartup(() => start(pluginApi));
    pluginApi.onPlayerLogin(track);
    pluginApi.onPlayerMapSquareChange(track);
    pluginApi.onPlayerLogout(forget);
    pluginApi.onPlayerDisconnect(forget);
    pluginApi.onNpcDeath(killed);
    pluginApi.onCustomEvent("bestiary:encounters", describeEncounters);
    pluginApi.onCustomEvent("combat:hit-queued", hit);
    pluginApi.onCustomEvent("npc:added", added);
    pluginApi.onCanAttack(onAttack);
    for (const cap of ["Fungi", "Ancient Fungi"]) pluginApi.onNpcInteraction(cap, { Pick: pick });
  },
  _test: { start, track, tick, wake, sleep, killed, onAttack, hit, pick, inTaskArea, watched, awake, creeping, picking, struck, crabSquares, dormantIds },
};
