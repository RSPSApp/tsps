/**
 * How a player on deck gets to an ocean encounter in the water beside the boat (the clue turtle, a lost crate): its
 * option works from REACH tiles off, "I can't reach that!" beyond; a player at the helm lets go of it (the boat stops as
 * leaving the helm does) and walks to the deck tile nearest the encounter.
 */
const seaCommon = require("./seacombat/Common.SeaCombat");

/** Ours: how far off the boat an encounter can be reached (live took one 8 tiles off, refused at 10). */
const REACH = 8;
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

module.exports = {
  onDeck,
  fromDeck,
  underTheBoat,
  later,
  approach,
  attach(pluginApi) {
    api = pluginApi;
    core = api.core;
  },
};
