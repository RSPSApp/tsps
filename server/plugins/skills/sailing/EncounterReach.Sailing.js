/**
 * How a player on deck gets to an ocean encounter in the water beside the boat (the clue turtle, a lost crate): its
 * option works from REACH tiles off, "I can't reach that!" beyond; a player at the helm lets go of it (the boat stops as
 * leaving the helm does) and walks to the deck tile nearest the encounter.
 */
const seaCommon = require("./seacombat/Common.SeaCombat");
const Creatures = require("./seacombat/Creatures.SeaCombat");

/** Ours: how far off the boat an encounter can be reached (live took one 8 tiles off, refused at 10). */
const REACH = 8;
/** One coming over is beside the player this near. */
const BESIDE = 1;
const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping";
const UNDER_THE_BOAT = "You can't interact with something under the boat!";

let api;
let core;

/** An encounter's option is reached from the deck. */
function fromDeck(event) {
  event.range = REACH;
  event.ignoreProjectileClip = true;
}

/**
 * Whether an NPC lies under the hull of the boat the player is aboard (any sea NPC can: its options then answer "You can't
 * interact with something under the boat!"), but not under the deck they walk on: from there live takes it. That is the one
 * rule we found for all of rsprox 235/940: refused off a sloop's bow (t2649, t9958) and at its side (t5380), taken under the
 * deck's outer row (t428).
 */
function underTheBoat(player, npc) {
  const boat = core.BoatManager.getBoatAboard(player);
  const at = npc.getLocation();
  return !!boat && core.BoatManager.isUnderHull(boat, at.getX(), at.getY()) && seaCommon.distanceToBoat(npc, boat) > 0;
}

/** Whether an encounter can go on with a player: alive and still aboard. */
function onDeck(player) {
  return player.isRegistered() && player.getHitpoints() > 0 && !player.isDying && !!core.BoatManager.getBoatAboard(player);
}

function later(entity, ticks, action) {
  const { Task, TaskManager } = core;
  TaskManager.submit(new (class extends Task {
    constructor() { super(Math.max(1, ticks), entity, false); }
    execute() {
      this.stop();
      action();
    }
  })());
}

/**
 * Lets go of the helm, walks the player to the deck tile nearest the encounter, faces it and calls `arrive`, unless it
 * lies under the boat. `state.walking` is the player on their way; `here()` is false once the encounter is gone.
 */
function approach(player, npc, state, here, arrive) {
  api.emitCustomEvent("sailing:leave-helm", { player });
  const arrived = () => {
    player.setPositionToFace(npc.getLocation());
    if (underTheBoat(player, npc)) player.sendMessage(UNDER_THE_BOAT);
    else arrive();
  };
  const tile = core.BoatManager.deckTileToward(player, npc);
  if (!tile) return void arrived();
  const movement = player.getMovementQueue();
  movement.reset();
  core.PathFinder.calculateWalkRoute(player, tile.getX(), tile.getY());
  const { Task, TaskManager } = core;
  const start = player.getLocation();
  state.walking = player;
  TaskManager.submit(new (class extends Task {
    constructor() { super(1, player, false); }
    stop() {
      if (state.walking === player) state.walking = undefined;
      super.stop();
    }
    execute() {
      if (!here() || !core.BoatManager.getBoatAboard(player)) return void this.stop();
      const at = player.getLocation();
      if (movement.isMovings?.() || movement.size?.() > 0) return;
      this.stop();
      // Walking elsewhere (a click on the deck) drops it.
      const there = at.getX() === tile.getX() && at.getY() === tile.getY();
      if (there || (at.getX() === start.getX() && at.getY() === start.getY())) arrived();
    }
  })());
}

function distance(player, npc) {
  const at = npc.getLocation();
  const from = core.BoatManager.rootLocation(player);
  return Math.max(Math.abs(at.getX() - from.getX()), Math.abs(at.getY() - from.getY()));
}

/**
 * Brings an encounter over to the player, a tile every `every` ticks and at most `tiles`, then calls `beside` the tick after
 * the last (at once if it needn't move, or with `singleAtOnce` has a single tile to come). `lost` is called instead if the player is gone from the deck or still too far off.
 */
function comeOver(player, npc, { every, tiles, here, beside, lost, singleAtOnce = false }) {
  npc.setScriptedMovement?.(true);
  npc.setFlag?.(IGNORE_CLIPPING_FLAG, true);
  const arrive = () => (onDeck(player) ? beside() : lost());
  const step = (left) => {
    if (!here()) return;
    if (!onDeck(player) || left <= 0) return void lost();
    const off = distance(player, npc);
    const towards = core.BoatManager.rootLocation(player);
    if (off <= BESIDE || !Creatures.step(npc, towards.getX(), towards.getY())) return void arrive();
    const there = off - 1 <= BESIDE;
    if (there && singleAtOnce && left === tiles) return void arrive();
    later(npc, there ? 1 : every, () => (there ? here() && arrive() : step(left - 1)));
  };
  step(tiles);
}

/** An encounter that is taken away no longer moves as comeOver had it. */
function stopComing(npc) {
  npc.setScriptedMovement?.(false);
  npc.setFlag?.(IGNORE_CLIPPING_FLAG, false);
}

module.exports = {
  onDeck,
  comeOver,
  stopComing,
  fromDeck,
  underTheBoat,
  later,
  approach,
  attach(pluginApi) {
    api = pluginApi;
    core = api.core;
  },
};
