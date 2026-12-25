/**
 * Port Roberts' market guards (https://oldschool.runescape.wiki/w/Port_Roberts#Marketplace_thieving and
 * /w/Market_Guard_(Port_Roberts)): three of them walk round the nine stalls clockwise, and whoever steals from the stall
 * one is looking at, or on his way to, is arrested and put in the jail (PortRobertsJail.Thieving.js). Nothing can be done
 * to them, and neither they nor the stalls' owners mind a theft at any other stall.
 *
 * The round is the same in all seven rsprox.net recordings that show it (907, 998, 1007, 1008, 1029, 3856 and 4290): a guard
 * sets off for the next stall every ten ticks, walking a tile a tick, and turns to it the tick after he gets there, so the
 * round takes 90. They keep three stalls apart: 14882 leads, 14881 is 30 ticks behind him and 14883 another 30 (907, tick
 * 925: 14881 at the fish and 14882 at the cannonballs; tick 955: 14883 at the fish).
 *
 * A stall is therefore free for 20 ticks after a guard sets off from it: four thefts, as the Wiki says, and the fifth is
 * made as the next guard sets off for it.
 *
 * We found no recording of an arrest on rsprox.net or rsprox.com. Ours: the guard's line (the Wiki's) is a chat box that the
 * thief is held under for three ticks, as Shantay's guards hold theirs, before they are in the cell; and the guards walk
 * through anybody in their way, since a held-up guard would lose his place in the round.
 */
const { aboard } = require("../../world/Landing");
const Common = require("./Common.Thieving");
const Jail = require("./PortRobertsJail.Thieving");

const WEST = Object.freeze([-1, 0]);
const NORTH = Object.freeze([0, 1]);
const EAST = Object.freeze([1, 0]);
const SOUTH = Object.freeze([0, -1]);

/** The round: each stall by its cache loc name, the steps there from the stall before it, and the way its guard looks. */
const STATIONS = Object.freeze([
  { stall: "port_roberts_market_stall_fish", steps: [[1863, 3291], [1863, 3292]], looks: WEST },
  { stall: "port_roberts_market_stall_ore", steps: [[1863, 3293], [1863, 3294]], looks: WEST },
  { stall: "port_roberts_market_stall_veg", steps: [[1864, 3295], [1865, 3295]], looks: NORTH },
  { stall: "port_roberts_market_stall_cball", steps: [[1866, 3295], [1867, 3295]], looks: NORTH },
  { stall: "port_roberts_market_stall_silk", steps: [[1868, 3295], [1869, 3295]], looks: EAST },
  { stall: "port_roberts_market_stall_fur", steps: [[1869, 3294], [1869, 3293], [1869, 3292]], looks: EAST },
  { stall: "port_roberts_market_stall_gems", steps: [[1869, 3291], [1869, 3290]], looks: SOUTH },
  { stall: "port_roberts_market_stall_silver", steps: [[1868, 3290], [1867, 3290], [1866, 3290]], looks: SOUTH },
  { stall: "port_roberts_market_stall_spice", steps: [[1865, 3290], [1864, 3290]], looks: SOUTH },
]);
const TICKS_A_STALL = 10;
/** The guards by cache name, and the stall each one starts at. */
const GUARDS = Object.freeze([
  { name: "port_roberts_market_guard_2", starts: 6 },
  { name: "port_roberts_market_guard", starts: 3 },
  { name: "port_roberts_market_guard_3", starts: 0 },
]);

const ARREST_TICKS = 3;
const ARREST_VARIANT = "getting-caught";

/** The guards on their round: `{ npc, starts }`. */
let guards = [];
/** Ticks into the round. */
let clock = 0;
/** Thieves held for the jail. */
const arrested = new WeakSet();

const stationOf = (guard) => (Math.floor(clock / TICKS_A_STALL) + guard.starts) % STATIONS.length;

function stand(guard) {
  const { steps, looks } = STATIONS[stationOf(guard)];
  const [x, y] = steps.at(-1);
  return { x, y, facing: new Common.core.Location(x + looks[0], y + looks[1], 0) };
}

/** Sends each guard a step on, or turns him to his stall once he stands at it. */
function walkRound() {
  clock = (clock + 1) % (TICKS_A_STALL * STATIONS.length);
  const tick = clock % TICKS_A_STALL;
  for (const guard of guards) {
    if (!guard.npc.isRegistered()) continue;
    const step = STATIONS[stationOf(guard)].steps[tick];
    if (!step) {
      guard.npc.setPositionToFace(stand(guard).facing);
      continue;
    }
    // His spawn turn is over, even if nobody was near enough to be shown him.
    guard.npc.setNeedsPlacement(false);
    // A checkpoint, unlike a plain step, keeps him walking while nobody is near.
    guard.npc.getMovementQueue().addCheckpoint(new Common.core.Location(step[0], step[1], 0));
  }
}

function start() {
  // Standing at their stalls, facing them.
  clock = TICKS_A_STALL - 1;
  guards = GUARDS.map(({ name, starts }) => {
    const { x, y } = stand({ starts });
    const npc = Common.api.spawnNpc({ id: Common.core.CacheDefinitions.getNpcId(name), x, y, z: 0, wanderRadius: 0 });
    npc?.setScriptedMovement(true);
    npc?.setUntargetable(true);
    npc?.setMovementSteps(1);
    npc?.setFlag("movement:walk-through-entities", true);
    return { npc, starts };
  }).filter(({ npc }) => npc);
  Common.core.TaskManager.submit(new (class MarketRound extends Common.core.Task {
    constructor() { super(1, "port-roberts:market-round", false); }
    execute() { walkRound(); }
  })());
}

/** The guard looking at this stall or on his way to it, or null. */
function guardAt(object) {
  const stall = Common.core.CacheDefinitions.getLocNames().get(object.getId());
  return guards.find((guard) => guard.npc.isRegistered() && STATIONS[stationOf(guard)].stall === stall)?.npc ?? null;
}

/**
 * The guard's line, and three ticks later the cell, unless something else has moved the thief (or killed them) by then.
 * Logging out under arrest ends in the cell too.
 */
function arrest(player, guard) {
  if (arrested.has(player)) return;
  arrested.add(player);
  const stillThere = aboard(player);
  const movement = player.getMovementQueue();
  movement.reset();
  movement.setBlockMovement(true);
  const hold = movement.getBlockMovementGeneration();
  Common.api.emitCustomEvent("npc-dialogue:start", { player, npcId: guard.getId(), variant: ARREST_VARIANT });
  const jail = () => { if (stillThere()) Jail.lockUp(player); };
  Common.core.TaskManager.submit(new (class Arrest extends Common.core.Task {
    constructor() { super(ARREST_TICKS, player, false); }
    execute() {
      this.stop();
      jail();
    }
    stop() {
      const cut = arrested.delete(player) && player.isLoggingOut?.() === true;
      if (movement.getBlockMovementGeneration() === hold) movement.setBlockMovement(false);
      super.stop();
      if (cut) jail();
    }
  })());
}

/** `player:world-input`: an arrested thief does nothing more on the spot. */
function holdInput(event) {
  if (arrested.has(event.player)) event.handled = true;
}

/** The transcript's "The player is taken to the Port Roberts jail." is the arrest's own doing. */
function taken(action) {
  if (action.step?.type === "action" && action.step.action === "teleport" && guards.some(({ npc }) => npc.getId() === action.npcId)) {
    action.handled = true;
  }
}

module.exports = function attach(api) {
  api.onServerStartup(start);
  api.onCustomEvent("player:world-input", holdInput);
  api.onCustomEvent("npc-dialogue:action", taken);
};
module.exports.guardAt = guardAt;
module.exports.arrest = arrest;
module.exports._test = { STATIONS, GUARDS, TICKS_A_STALL, ARREST_TICKS, clock: () => clock, guards: () => guards };
