"use strict";

/**
 * The sticky tar on the floor of the Poison Waste Dungeon (docs/slayer.md, "Warped creatures"): somebody who runs over it
 * gets a message and run goes off. https://oldschool.runescape.wiki/w/The_Path_of_Glouphrie (revision 15438957) and four
 * recorded runs over it: rsprox.net 1694 (revision 226, normal world 367, ticks 3991 and 4050) and rsprox.com
 * 2325d95e5ef64b31aebeca3c6ba4ca78 (revision 243, normal world 394, ticks 5827 and 5923). Both come on the next tick, before
 * the player moves again; running over a tile is enough (4050); walking on is safe (1694, tick 3993; 2325d95e, tick 6381).
 *
 * The tar is the map's: ground decoration laid as pools with edges, all on plane 1. The edge that covers a quarter of its
 * tile doesn't count (2325d95e, tick 5826), nor do the loose puddles (102: ticks 4044 and 5916). Ours: the other edges that
 * cover less than half of theirs don't count either, and those that cover more do.
 *
 * The gas jets blow in a cycle and hurt whoever stands on one: poisonwastedungeon/GasJets.PoisonWasteDungeon.js.
 */
const GasJets = require("./poisonwastedungeon/GasJets.PoisonWasteDungeon");

const GROUND_DECORATION = 22;
/** The pools' middle and the edges over more than half a tile; not 49792, 49795, 49796, 49799 or the puddles 49801-49804. */
const TAR = new Set([49789, 49790, 49791, 49793, 49794, 49797, 49798, 49800]);
const MESSAGE = "<col=ef1020>You accidentally step in some sticky tar!</col>";
/** The dungeon's map squares that have tar. */
const SQUARES = [[21, 68], [23, 66], [23, 67]];
const TAR_PLANE = 1;

let core;

function tarAt(location) {
  const object = core.MapObjects.getType(location, GROUND_DECORATION, null);
  return object != null && TAR.has(object.getId());
}

/** Whether this tick's run crossed tar: on the tile it ended on, or on the one between. */
function ranOverTar(player) {
  if (!player.getMovementQueue().didRunThisCycle()) return false;
  const end = player.getLocation(), step = player.getRunningDirection();
  return tarAt(end) || tarAt(new core.Location(end.getX() - step.getX(), end.getY() - step.getY(), end.getZ()));
}

function stopRunning(player) {
  player.setRunning(false);
  player.getPacketSender().sendRunStatus();
  // Ours: a Ctrl-click's run ends too. It holds for the whole of its route, so a walk is asked for again without it.
  const movement = player.getMovementQueue();
  movement.endClickRunOverride();
  const destination = movement.getDestination();
  if (movement.isRunToggled() && destination) movement.requestWalk(destination);
}

/** On the next tick, before the player moves. */
function stickSoon(player) {
  core.TaskManager.submit(new (class StickyTar extends core.Task {
    constructor() {
      super(1, player, false);
    }

    execute() {
      this.stop();
      stopRunning(player);
      player.sendMessage(MESSAGE);
    }
  })());
}

function tarArea() {
  class PoisonWasteDungeon extends core.Area {
    getName() {
      return "Poison Waste Dungeon";
    }

    postEnter(mobile) {
      if (mobile.isPlayer()) GasJets.start(this, SQUARES);
    }

    process(mobile) {
      if (mobile.isPlayer() && ranOverTar(mobile.getAsPlayer())) stickSoon(mobile.getAsPlayer());
    }
  }
  return new PoisonWasteDungeon(SQUARES.map(([x, y]) => new core.Boundary(x * 64, x * 64 + 63, y * 64, y * 64 + 63, TAR_PLANE)));
}

function bindCore(api) {
  core = api.core;
}

module.exports = {
  name: "PoisonWasteDungeon",
  description: "The Poison Waste Dungeon's sticky tar, which switches run off, and its gas jets, which hurt whoever stands on one as they blow.",
  members: true,
  register(api) {
    bindCore(api);
    GasJets.attach(api);
    api.registerArea(tarArea());
  },
};
