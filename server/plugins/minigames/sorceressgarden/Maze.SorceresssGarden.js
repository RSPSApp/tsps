"use strict";

/**
 * The four seasonal mazes: their elemental patrols, the catch rule and the sq'irk trees.
 *
 * The elementals are world-spawned and walk the loops in Routes.SorceresssGarden.js, a tile
 * a tick.
 *
 * An elemental catches a player straight ahead of it (the way it last stepped), up to three
 * tiles off ("two or fewer squares between them", Wiki) with nothing in the way, or standing
 * on its tile. It takes one player at a time: until that player's teleport it sees nobody
 * else (Wiki, Trivia and Mass worlds). In rsprox captures 227/01842, 227/01843 and 227/01863
 * no player was left alone in that line. The catch, by tick from the elemental's cast (same
 * captures): the elemental stands and casts; +2 the message and fade; +4 the player is put
 * outside that maze's gate; +5 fade back; +7 the fade interface closes.
 *
 * Not copied: 1801 and 1802 are recorded turning back on a player who ran onto their tile
 * before casting; here that player is caught from the shared tile.
 *
 * Picking a fruit, by the ticks from the pick animation (rsprox 227/01863: click t3134, the
 * animation and synth 3407 at t3138, the fruit and its Farming XP at t3140, the
 * elemental-force line and the teleport to the central garden at t3143), grants exactly one
 * sq'irk, so one fruit per trip by construction. A pick already under way is cancelled when
 * the player is caught, logs out, dies or leaves the tile.
 */

const Gardens = require("./Gardens.SorceresssGarden");
const { routeTiles } = require("./Routes.SorceresssGarden");

const {
  CENTRAL_GARDEN,
  PLANE,
  SEASONS,
  SEASON_ORDER,
  meetsLevel,
  seasonForTree,
} = Gardens;

/** How far ahead of itself an elemental sees. */
const SIGHT_TILES = 3;
/** The catch line, as live OSRS sends it (rsprox captures). */
const CAUGHT_MESSAGE = "You've been spotted by an elemental and teleported out of its garden.";
/** The cast as recorded: the elemental's animation, the shot, the hit and both sounds. */
const CATCH = Object.freeze({
  animation: 5803,
  castSound: 187,
  projectile: 109,
  impact: 110,
  impactHeight: 124,
  landSound: 2727,
  // Client cycles: the shot leaves at 61 and ends at 46 + 10 a tile, when the hit shows.
  launch: 61,
  landBase: 46,
  height: 31,
  angle: 16,
});
/** Ticks after the cast. */
const CAUGHT_TICKS = Object.freeze({ message: 2, teleport: 4, fadeIn: 5, close: 7 });
const FADE_OVERLAY_UID = (161 << 16) | 1;
const FADE_OVERLAY = 174;
const FADE_SCRIPT = 948;
const FADE_CYCLES = 50;
const LEVEL_MESSAGE = (season) => `You need a Thieving level of ${season.level} to enter this garden.`;
const PICK_LEVEL_MESSAGE = (season) => `You need a Thieving level of ${season.level} to pick fruit from this garden.`;

let api;
let core;

/** player -> pending catch; cancelled when the player leaves the garden before the teleport. */
const sessions = new Map();
/** player -> the pick under way; a new pick replaces it, and an interruption cancels it for good (see pickFruit). */
const activePicks = new Map();

function invalidatePick(player) {
  const pick = activePicks.get(player);
  if (!pick) return;
  // Only a pending pick can be cancelled; a committed one finishes (see pickFruit).
  if (pick.state === "pending") pick.state = "cancelled";
  activePicks.delete(player);
}
/** Whether `npc` is still on a catch, from seeing its player until their teleport. */
const isCatching = (npc) => [...sessions.values()].some((pending) => pending.npc === npc);

const tile = (x, y) => new core.Location(x, y, PLANE);
const centralGarden = () => tile(CENTRAL_GARDEN.x, CENTRAL_GARDEN.y);
const thievingLevel = (player) => player.getSkillManager().getCurrentLevel(core.Skill.THIEVING);
const canSee = (px, py, ex, ey) =>
  core.RegionManager.canProjectileAttackReturn(tile(px, py), tile(ex, ey), 1, null);

function later(ticks, action) {
  const { Task, TaskManager } = core;
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(ticks);
    }
    execute() {
      this.stop();
      action();
    }
  })());
}

// --- The catch rule

/**
 * Whether an elemental at (ex, ey) facing `facing` sees a player at (px, py): on its tile,
 * or 1-3 tiles straight ahead with the line to it clear.
 */
function sees(ex, ey, facing, px, py, sight = canSee) {
  const dx = px - ex;
  const dy = py - ey;
  if (dx === 0 && dy === 0) return true;
  const distance = Math.max(Math.abs(dx), Math.abs(dy));
  if (!facing || distance > SIGHT_TILES) return false;
  if (dx !== facing[0] * distance || dy !== facing[1] * distance) return false;
  return sight(px, py, ex, ey);
}

function fade(player, out) {
  const args = out ? [0, 255, 0, 0, FADE_CYCLES] : [0, 0, 0, 255, FADE_CYCLES];
  player.getPacketSender().sendSubInterface(FADE_OVERLAY_UID, FADE_OVERLAY, 1, {
    postScripts: [{ scriptId: FADE_SCRIPT, args }],
  });
}

function playSound(player, id) {
  player.getPacketSender().sendSoundEffect(id, 1, 0, 1);
}

function castAt(npc, player) {
  const from = npc.getLocation();
  const at = player.getLocation();
  const distance = Math.max(1, Math.abs(from.getX() - at.getX()), Math.abs(from.getY() - at.getY()));
  const lands = CATCH.landBase + 10 * distance;
  npc.setPositionToFace(at.clone());
  npc.performAnimation(new core.Animation(CATCH.animation));
  new core.Projectile(from, at, player, CATCH.projectile, CATCH.launch, lands, CATCH.height, CATCH.height, null)
    .withAngle(CATCH.angle)
    .withProgress(0)
    .sendProjectile();
  player.performGraphic(core.Graphic.delayed(CATCH.impact, lands, CATCH.impactHeight));
  playSound(player, CATCH.castSound);
}

/** Drops a catch that will not teleport any more (the player left, or logged out). */
function release(player) {
  const pending = sessions.get(player);
  if (!pending) return;
  sessions.delete(player);
  player.getMovementQueue().setBlockMovement(false);
  if (pending.faded) player.getPacketSender().closeSubInterface(FADE_OVERLAY_UID);
}

/** The teleport out, then the screen coming back. */
function eject(player, season) {
  player.moveTo(tile(season.caught[0], season.caught[1]));
  later(CAUGHT_TICKS.fadeIn - CAUGHT_TICKS.teleport, () => {
    if (player.isRegistered?.() === false) return;
    fade(player, false);
    playSound(player, CATCH.landSound);
    later(CAUGHT_TICKS.close - CAUGHT_TICKS.fadeIn, () => {
      if (player.isRegistered?.() === false || sessions.has(player)) return;
      player.getPacketSender().closeSubInterface(FADE_OVERLAY_UID);
    });
  });
}

function catchPlayer(player, npc, season) {
  if (sessions.has(player)) return;
  // Being caught abandons any pick under way, permanently.
  invalidatePick(player);
  const pending = { npc, faded: false };
  sessions.set(player, pending);
  const movement = player.getMovementQueue();
  movement.reset();
  movement.setBlockMovement(true);
  // The step already queued is dropped, so the elemental stands for the tick it casts.
  npc.getMovementQueue().reset();
  const stillCaught = () => sessions.get(player) === pending && player.isRegistered?.() !== false;

  // The cast goes out on the tick after the one the player was seen on.
  later(1, () => {
    if (!stillCaught()) return;
    castAt(npc, player);
    later(CAUGHT_TICKS.message, () => {
      if (!stillCaught()) return;
      player.sendMessage(CAUGHT_MESSAGE);
      pending.faded = true;
      fade(player, true);
      later(CAUGHT_TICKS.teleport - CAUGHT_TICKS.message, () => {
        if (!stillCaught()) return;
        // Done first: the teleport itself leaves the garden.
        sessions.delete(player);
        movement.setBlockMovement(false);
        eject(player, season);
      });
    });
  });
}

// --- Patrols

const stepBetween = (from, to) => [to[0] - from[0], to[1] - from[1]];

/** Where a patrol stands on its loop from `spawn`, facing the way it walked there. */
function startState(tiles, spawn) {
  const found = tiles.findIndex(([x, y]) => x === spawn.getX() && y === spawn.getY());
  const index = Math.max(0, found);
  const previous = tiles[(index + tiles.length - 1) % tiles.length];
  return { index, facing: stepBetween(previous, tiles[index]) };
}

function initPatrol(garden, npc) {
  const tiles = routeTiles(npc.getId());
  if (!tiles) return null;
  const spawn = (npc.getSpawnPosition?.() ?? npc.getLocation()).clone();
  const state = { tiles, spawn, ...startState(tiles, spawn) };
  garden.patrols.set(npc, state);
  npc.setScriptedMovement?.(true);
  // Elementals pass through each other (two swap tiles in the winter garden) and players.
  npc.setFlag?.(core.NPC.WALK_THROUGH_ENTITIES_FLAG);
  npc.getMovementCoordinator?.().setRadius(0);
  npc.getMovementQueue().reset();
  return state;
}

/** Runs after the NPC has moved this tick: notes the step taken and queues the next one. */
function patrolTick(garden, npc) {
  const state = garden.patrols.get(npc) ?? initPatrol(garden, npc);
  if (!state) return;
  const { tiles } = state;
  const at = npc.getLocation();
  const isAt = ([x, y]) => at.getX() === x && at.getY() === y;
  const following = (state.index + 1) % tiles.length;
  if (isAt(tiles[following])) {
    state.facing = stepBetween(tiles[state.index], tiles[following]);
    state.index = following;
  }
  const queue = npc.getMovementQueue();
  if (queue.size() > 0) return;
  // Off the loop (wandered before the garden took it over): back onto it.
  if (!isAt(tiles[state.index])) {
    npc.moveTo(tile(...tiles[state.index]));
    return;
  }
  queue.walkStep(...stepBetween(tiles[state.index], tiles[(state.index + 1) % tiles.length]));
}

function resetPatrols(garden) {
  for (const [npc, state] of garden.patrols) {
    Object.assign(state, startState(state.tiles, state.spawn));
    npc.getMovementQueue().reset();
    const start = tile(...state.tiles[state.index]);
    if (!npc.getLocation().equals(start)) npc.moveTo(start);
  }
}

// --- Entry and the tree

/** True (and sends the player back) when their current Thieving level is too low. */
function entryBlocked(player, season) {
  if (meetsLevel(season, thievingLevel(player))) return false;
  player.sendMessage(LEVEL_MESSAGE(season));
  player.moveTo(centralGarden());
  return true;
}

const ROCKY_SQIRK_BASE = 10339;
/** Picking a fruit (rsprox 227/01863 ticks 3138-3143, counted from the pick animation): sequence 2280 and synth 3407 at once, the fruit and its XP two ticks on, the line below and the teleport out five ticks on. */
const PICK_ANIMATION = 2280;
const PICK_SOUND = 3407;
const PICK_MESSAGE = "An elemental force emanating from the garden teleports you away.";
const PICK_TICKS = Object.freeze({ fruit: 2, teleport: 5 });

function pickFruit(event) {
  const season = seasonForTree(event.objectId);
  if (!season) return false;
  const player = event.player;
  // Spotted: the elemental has the player now.
  if (sessions.has(player)) return;
  if (!meetsLevel(season, thievingLevel(player))) {
    player.sendMessage(PICK_LEVEL_MESSAGE(season));
    return;
  }
  // Rocky (Wiki, Rocky: Sq'irk tree 10,339, "rolled upon picking a fruit from any of the sq'irk trees"), before the
  // fruit as other skilling pets are (a winning pet takes the last backpack slot).
  api.emitCustomEvent("pets:skilling-roll", { player, skill: core.Skill.THIEVING, petBase: ROCKY_SQIRK_BASE, handled: false });
  const start = player.getLocation();
  // The active pick is one action with explicit states. While pending it is checked by
  // identity at every stage and cancelled for good the moment anything interrupts it:
  // caught (below), logout and death (the hooks in registerMaze), or leaving the tile (the
  // watcher below sees it within a tick) — even if the player is back on the tile, alive or
  // registered again by the time a stage fires; a new pick replaces the token, so a pending
  // pick's callbacks can never finish. The fruit stage is the commit: effects land once,
  // there. Once committed, interruptions no longer cancel the rest — the line, the task
  // credit and the return happen at the finish stage (a catch already under way handles
  // the exit instead of the pick's own put-out; a logged-out player simply is not moved).
  const pick = { state: "pending" };
  activePicks.set(player, pick);
  const stillPending = () => pick.state === "pending" && activePicks.get(player) === pick && !sessions.has(player) && player.isRegistered?.() !== false && !(player.getHitpoints?.() <= 0)
    && !!start && !!player.getLocation()
    && player.getLocation().getX() === start.getX() && player.getLocation().getY() === start.getY() && player.getLocation().getZ() === start.getZ();
  const cancel = () => {
    pick.state = "cancelled";
    if (activePicks.get(player) === pick) activePicks.delete(player);
  };
  const watch = (ticksLeft) => {
    if (ticksLeft <= 0 || pick.state !== "pending") return;
    later(1, () => {
      if (pick.state !== "pending") return;
      if (!stillPending()) {
        cancel();
        return;
      }
      watch(ticksLeft - 1);
    });
  };
  player.performAnimation(new core.Animation(PICK_ANIMATION));
  playSound(player, PICK_SOUND);
  watch(PICK_TICKS.teleport);
  later(PICK_TICKS.fruit, () => {
    // The commit: a still-valid pending pick applies its effects exactly once, here.
    if (!stillPending()) {
      cancel();
      return;
    }
    pick.state = "committed";
    const inventory = player.getInventory();
    const fruit = new core.Item(season.fruitId, 1);
    // A pet that took the last slot leaves the fruit no room: it goes to the owner's floor, as Mining's ore does.
    if (inventory.getAddableAmount(fruit) > 0) inventory.add(fruit, false);
    else core.ItemOnGroundManager.registers(player, fruit);
    inventory.refreshItems();
    player.getSkillManager().addExperiences(core.Skill.FARMING, season.farmingXp);
    later(PICK_TICKS.teleport - PICK_TICKS.fruit, () => {
      if (pick.state !== "committed") return;
      pick.state = "finished";
      if (activePicks.get(player) === pick) activePicks.delete(player);
      // `sorceress-garden:picked` { player, season }: a sq'irk picked, "winter" to "summer" (a league's "Pick a Winter Sq'irk").
      api.emitCustomEvent("sorceress-garden:picked", { player, season: season.name });
      if (player.isRegistered?.() === false || sessions.has(player)) return;
      player.sendMessage(PICK_MESSAGE);
      player.moveTo(centralGarden());
    });
  });
}

function createGarden(season) {
  class SeasonalGarden extends core.Area {
    constructor() {
      super([new core.Boundary(season.area[0], season.area[1], season.area[2], season.area[3], PLANE)]);
      this.patrols = new Map();
      this.season = season;
    }

    process(mobile) {
      if (mobile.isNpc()) {
        if (season.elementalIds.has(mobile.getId())) patrolTick(this, mobile.getAsNpc());
        return;
      }
      if (!mobile.isPlayer()) return;
      const player = mobile.getAsPlayer();
      for (const npc of this.getNpcs()) {
        if (!season.elementalIds.has(npc.getId()) || isCatching(npc)) continue;
        const at = npc.getLocation();
        const me = player.getLocation();
        if (sees(at.getX(), at.getY(), this.patrols.get(npc)?.facing, me.getX(), me.getY())) {
          catchPlayer(player, npc, season);
          return;
        }
      }
    }

    postEnter(mobile) {
      if (!mobile.isPlayer()) return;
      entryBlocked(mobile.getAsPlayer(), season);
    }

    postLeave(mobile) {
      if (!mobile.isPlayer()) return;
      const player = mobile.getAsPlayer();
      release(player);
      // The last player out leaves the gardens as they were found.
      if (this.getPlayers().length === 0) resetPatrols(this);
    }
  }
  return new SeasonalGarden();
}

function logout({ player }) {
  if (!player) return;
  // Logging out abandons any pick under way, permanently (not just the catch).
  invalidatePick(player);
  release(player);
}

/** Death beginning abandons any pick under way, permanently. */
function playerDying({ player }) {
  if (player) invalidatePick(player);
}

module.exports = function registerMaze(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  for (const key of SEASON_ORDER) api.registerArea(createGarden(SEASONS[key]));
  api.onObjectInteraction("Sq'irk tree", { "Pick-Fruit": pickFruit });
  api.onPlayerLogout(logout);
  api.onPlayerBeforeDeath(playerDying);
};

module.exports._test = {
  setCore(value) {
    core = value;
  },
  CAUGHT_MESSAGE,
  CAUGHT_TICKS,
  CATCH,
  sees,
  patrolTick,
  entryBlocked,
  pickFruit,
  PICK_TICKS,
  catchPlayer,
  createGarden,
  sessions,
  activePicks,
  invalidatePick,
  logout,
  playerDying,
  _setApi(value) {
    api = value;
  },
};
