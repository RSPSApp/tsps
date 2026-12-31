"use strict";

/**
 * Puro-Puro's imp defenders (npc 5738, spawned by npc-spawns.json) freeing jarred implings.
 *
 * Wiki (Imp defender, Imp repellent): they try whenever the player is near; the lowest tier jarred
 * impling is freed first (never a crystal one); Thieving and carried imp repellent lower the chance;
 * the freed impling can't be caught by another player; the jar is knocked a few steps away. Its Bug
 * note: a defender that has freed one impling never tries again until the server restarts, a
 * respawn included. That is how the live game plays, so it is kept.
 *
 * One theft is recorded (rsprox database 100688, ticks 1651-1653): the messages, animations,
 * sounds, spotanims, projectile and the one-tick gaps below are its.
 *
 * Guessed, as neither source gives them: the numbers under "Guesses", the formula in
 * stealChance, where the jar lands, how long a freed impling stays and the refusal line.
 */
const Roaming = require("./Roaming.ImpetuousImpulses");
const Area = require("./Area.ImpetuousImpulses");

const TRIED_MESSAGE = "The imp tried to steal one of your implings, but you stopped him!";
const STOLEN_MESSAGE = "The imp steals one of your imps and sets it free!";
const FREED_SHOUT = "Be free!";
const TRY_SEQ = 6629;
const STEAL_SEQ = 6630;
const FREED_SEQ = 6617;
const STEAL_SPOTANIM = 1136;
const JAR_PROJECTILE = 1146;
const LAND_SPOTANIM = 1126;
const TRY_SOUND = 3724;
const STEAL_SOUND = 3725;
const LAND_SOUND = 3722;
const SOUND_RADIUS = 10;
const LAND_SOUND_RADIUS = 8;
const JAR_DESPAWN_TICKS = 99;
/** From the theft to the impling appearing and the jar landing. */
const LAND_TICKS = 1;
/** From the theft to the defender walking on. */
const RESUME_TICKS = 2;

// Guesses.
/** The recorded player stood a tile away. */
const RANGE = 1;
/**
 * Chance per tick that an idle defender in range starts trying. The two recordings with defenders
 * beside a player holding jars (100688, 101492) have one start in 117 such ticks.
 */
const NOTICE_CHANCE = 1 / 50;
/** Tries per start, one a tick: recorded as one that failed and then one that worked. */
const TRIES = 2;
/** Before the same defender can start again. */
const COOLDOWN_TICKS = 10;
const STEAL_CHANCE_AT_1 = 0.75;
const STEAL_CHANCE_AT_99 = 0.25;
const REPELLENT_FACTOR = 0.5;
const FREED_TICKS = 100;
const CAUGHT_TICKS = 2;
const JAR_THROW = 2;
const REFUSE_MESSAGE = "You can't catch that impling.";

/** Lowest tier first, by Hunter level. Crystal implings can't be freed. */
const TIERS = ["BABY", "YOUNG", "GOURMET", "EARTH", "ESSENCE", "ECLECTIC", "NATURE", "MAGPIE", "NINJA", "DRAGON", "LUCKY"];
const DIRECTIONS = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping";

let core;
let api;
let task;
let tick = 0;
/** defender npc -> { player, tries, resumeAt, readyAt }; player is set while it is still trying */
const defenders = new Map();
/** Spawn tiles of the defenders that have had their one theft; by tile, so a respawn stays spent. */
const spent = new Set();
/** thefts waiting to land */
let landing = [];
/** freed impling npc -> { owner, removeAt } */
const freed = new Map();

function init(pluginApi) {
  api = pluginApi;
  core = api.core;
}

const roll = () => Math.random();
const pick = (list) => list[Math.floor(roll() * list.length)];

/** Thieving 1 to 99 on a straight line, halved by carried repellent. */
function stealChance(thieving, repellent) {
  const level = Math.max(1, Math.min(99, thieving));
  const chance = STEAL_CHANCE_AT_1 + (STEAL_CHANCE_AT_99 - STEAL_CHANCE_AT_1) * (level - 1) / 98;
  return repellent ? chance * REPELLENT_FACTOR : chance;
}

/** The inventory slot and tier of the jar a defender would open, or null. */
function lowestJar(player) {
  const items = player.getInventory().getItems();
  for (const tier of TIERS) {
    const id = core.ItemIdentifiers[`${tier}_IMPLING_JAR`];
    const slot = items.findIndex(item => item.getId() === id && item.getAmount() === 1
      && !item.isPresetItem() && !item.getMetaValue(core.Item.UNTRADEABLE_META) && !item.getMetaValue(core.Item.UNBANKABLE_META));
    if (slot >= 0) return { slot, tier };
  }
  return null;
}

function targetable(player) {
  if (!player.isRegistered() || player.isLeavingWorld?.() || player.getHitpoints() <= 0) return false;
  const at = player.getLocation(), [minX, maxX, minY, maxY] = Roaming.MAZE_BOUNDS;
  return at.getZ() === 0 && at.getX() >= minX && at.getX() <= maxX && at.getY() >= minY && at.getY() <= maxY;
}

function inRange(npc, player) {
  const a = npc.getLocation(), b = player.getLocation();
  return a.getZ() === b.getZ() && npc.getPrivateArea() === player.getPrivateArea()
    && Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY())) <= RANGE;
}

function sound(soundId, at, radius, source) {
  core.Sounds.playAreaSound({ soundId, x: at.getX(), y: at.getY(), level: at.getZ(), loops: 1, delay: 0, radius, source });
}

/** One or two clear steps from the defender in one direction; its own tile when walled in. */
function jarTile(from, area) {
  const tiles = [];
  for (const [dx, dy] of DIRECTIONS) {
    let at = from;
    for (let step = 0; step < JAR_THROW; step++) {
      const x = at.getX() + dx, y = at.getY() + dy;
      if (!core.RegionManager.canMove(at.getX(), at.getY(), x, y, at.getZ(), 1, 1, area)) break;
      at = new core.Location(x, y, at.getZ());
      if (core.RegionManager.blocked(at, area)) break;
      tiles.push(at);
    }
  }
  return tiles.length ? pick(tiles) : from.clone();
}

const spawnKey = (npc) => {
  const home = npc.getSpawnPosition();
  return `${home.getX()},${home.getY()},${home.getZ()}`;
};

/** Stop trying; the defender stands until `ticks` from now. */
function finish(state, ticks) {
  state.player = null;
  state.resumeAt = tick + ticks;
  state.readyAt = tick + COOLDOWN_TICKS;
}

function resume(npc, state) {
  state.resumeAt = 0;
  npc.setMobileInteraction(null);
  npc.getMovementQueue().setBlockMovement(false);
}

function attempt(npc, state) {
  const player = state.player, jar = lowestJar(player);
  const level = player.getSkillManager().getCurrentLevel(core.Skill.THIEVING);
  const repellent = player.getInventory().contains(core.ItemIdentifiers.IMP_REPELLENT);
  const at = npc.getLocation().clone();
  if (roll() >= stealChance(level, repellent)) {
    npc.setMobileInteraction(player);
    npc.performAnimation(new core.Animation(TRY_SEQ));
    player.sendMessage(TRIED_MESSAGE);
    sound(TRY_SOUND, at, SOUND_RADIUS, npc);
    if (++state.tries >= TRIES) finish(state, 1);
    return;
  }
  // Recorded facing the player from the failed try, and letting go on the theft.
  if (state.tries) npc.setMobileInteraction(null);
  else npc.setPositionToFace(player.getLocation().clone());
  npc.performAnimation(new core.Animation(STEAL_SEQ));
  npc.performGraphic(new core.Graphic(STEAL_SPOTANIM));
  npc.forceChat(FREED_SHOUT);
  const area = player.getPrivateArea(), tile = jarTile(at, area);
  new core.Projectile(at, tile, null, JAR_PROJECTILE, 0, 30, 25, 0, area).withAngle(10).withProgress(10).sendProjectile();
  sound(STEAL_SOUND, at, SOUND_RADIUS, npc);
  player.getInventory().deleteAtSlot(jar.slot, 1);
  player.sendMessage(STOLEN_MESSAGE);
  landing.push({ at: tick + LAND_TICKS, player, area, tier: jar.tier, from: at, tile });
  spent.add(spawnKey(npc));
  finish(state, RESUME_TICKS);
}

function land({ player, area, tier, from, tile }) {
  const npc = api.spawnNpc({ id: core.NpcIdentifiers[`${tier}_IMPLING`], x: from.getX(), y: from.getY(), z: from.getZ(),
    wanderRadius: Roaming.wanderRadius([from.getX(), from.getY()]) });
  if (npc) {
    npc.setFlag(IGNORE_CLIPPING_FLAG, true);
    npc.performAnimation(new core.Animation(FREED_SEQ));
    freed.set(npc, { owner: player.getUsername(), removeAt: tick + FREED_TICKS });
  }
  player.getPacketSender().sendGlobalGraphic(new core.Graphic(LAND_SPOTANIM), tile);
  sound(LAND_SOUND, tile, LAND_SOUND_RADIUS, player);
  core.ItemOnGroundManager.registerLocation(player, new core.Item(core.ItemIdentifiers.IMPLING_JAR, 1), tile, area,
    { public: true, despawnDelay: JAR_DESPAWN_TICKS });
}

/** The first idle defender beside the player that notices them. */
function notice(player) {
  for (const npc of core.World.getNpcsNear(player.getLocation(), RANGE, player.getPrivateArea())) {
    if (npc.getId() !== core.NpcIdentifiers.IMP_DEFENDER || spent.has(spawnKey(npc))) continue;
    const state = defenders.get(npc);
    if (state && (state.resumeAt || state.player || tick < state.readyAt)) continue;
    if (roll() >= NOTICE_CHANCE) continue;
    const started = { player, tries: 0, resumeAt: 0, readyAt: 0 };
    defenders.set(npc, started);
    npc.getMovementQueue().setBlockMovement(true).reset();
    attempt(npc, started);
    return;
  }
}

function process() {
  tick++;
  const due = landing.filter(theft => tick >= theft.at);
  landing = landing.filter(theft => tick < theft.at);
  due.forEach(land);

  const busy = new Set();
  for (const [npc, state] of [...defenders]) {
    if (state.player) {
      busy.add(state.player);
      if (targetable(state.player) && inRange(npc, state.player) && lowestJar(state.player)) attempt(npc, state);
      else finish(state, 0);
    }
    if (state.resumeAt && tick >= state.resumeAt) resume(npc, state);
    if (!state.player && !state.resumeAt && tick >= state.readyAt) defenders.delete(npc);
  }

  for (const [npc, state] of [...freed]) {
    if (tick < state.removeAt) continue;
    api.removeNpc(npc);
    freed.delete(npc);
  }

  for (const player of Area.players()) {
    if (!busy.has(player) && targetable(player) && lowestJar(player)) notice(player);
  }
}

/** hunter:impling-catch: a freed impling is only for the player it was freed from. */
function catching(event) {
  const state = freed.get(event.npc);
  if (!state || state.owner === event.player.getUsername()) return;
  event.allow = false;
  event.player.sendMessage(REFUSE_MESSAGE);
}

/** hunter:impling-caught: a freed impling goes once caught and isn't replaced. */
function caught(event) {
  const state = freed.get(event.npc);
  if (!state) return;
  event.handled = true;
  state.removeAt = tick + CAUGHT_TICKS;
  event.npc.untargetable = true;
}

function start() {
  class DefenderTask extends core.Task {
    execute() { process(); }
  }
  task = new DefenderTask(1);
  core.TaskManager.submit(task);
}

function shutdown(event) {
  if (event?.stopCalledOff || core?.Server?.isShuttingDown()) return;
  task?.stop();
  for (const [npc, state] of defenders) if (state.player || state.resumeAt) resume(npc, state);
  for (const npc of freed.keys()) api.removeNpc(npc);
  defenders.clear();
  spent.clear();
  freed.clear();
  landing = [];
}

function register(pluginApi) {
  init(pluginApi);
  pluginApi.onServerStartup(start);
  pluginApi.onServerShutdown(shutdown);
  pluginApi.onCustomEvent("hunter:impling-catch", catching);
  pluginApi.onCustomEvent("hunter:impling-caught", caught);
}

module.exports = register;
Object.assign(module.exports, { init, process, start, shutdown, catching, caught, stealChance, lowestJar, jarTile,
  defenders, freed, TRIED_MESSAGE, STOLEN_MESSAGE, REFUSE_MESSAGE, NOTICE_CHANCE, TRIES, COOLDOWN_TICKS, FREED_TICKS,
  CAUGHT_TICKS, JAR_DESPAWN_TICKS, TIERS });
