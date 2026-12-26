"use strict";

const C = require("./Context.Hunter");
const { H } = C;
const Traps = require("./Traps.Hunter");
const Catching = require("./Catching.Hunter");
const SkillingTimer = require("../SkillingTimer");
const Birdhouses = require("./Birdhouses.Hunter");
const Tracking = require("./Tracking.Hunter");
const Pitfalls = require("./Pitfalls.Hunter");
const Aerial = require("./Aerial.Hunter");
const MagicBoxes = require("./MagicBoxes.Hunter");
const Rabbits = require("./Rabbits.Hunter");
const Herbiboar = require("./Herbiboar.Hunter");
const Crabs = require("./Crabs.Hunter");
const DriftNets = require("./DriftNets.Hunter");
const Dungeon = require("./Dungeon.Hunter");
const Broavs = require("./Broavs.Hunter");
const Overworld = require("./Overworld.Hunter");
const Goats = require("./Goats.Hunter");
let task;
// Bird house status only changes when a full house finishes, so a slow sweep is enough.
const BIRDHOUSE_SYNC_TICKS = 50;

function start(api) {
  H.api = api; H.core = api.core; H.data = require("./Data.Hunter").build(api.core); H.tick = 0;
  Birdhouses.initialize(); Tracking.initialize(); Crabs.initialize(); DriftNets.initialize();
  class HunterTask extends H.core.Task { execute() { tick(); } }
  task = new HunterTask(1);
  H.core.TaskManager.submit(task);
}

function tick() {
  H.tick++;
  SkillingTimer.step("hunter");
  C.processActions(); Traps.process(); C.processHidden(); Catching.process(); Aerial.process(); Tracking.process(); Pitfalls.process(); Rabbits.process(); Herbiboar.process(); Crabs.process(); DriftNets.process(); Dungeon.process(); Broavs.process(); Overworld.process(); Goats.process();
  if (H.tick % BIRDHOUSE_SYNC_TICKS === 0) {
    for (const player of H.players) Birdhouses.sync({ player });
  }
}

/**
 * Ends what the player is doing: their hunts, chases and laid traps. Set drift nets go on catching without them, so a
 * player who died stays in `H.players`.
 */
function cleanup(event) {
  endHunts(event); Catching.cleanup(event);
}

function endHunts(event) {
  C.cancel(event.player); Traps.cleanup(event); Tracking.clear(event); Pitfalls.clear(event); Aerial.cleanup(event); Herbiboar.clear(event); Crabs.cleanup(event); DriftNets.cleanup(event); Dungeon.cleanup(event); Broavs.cleanup(event); Goats.cleanup(event);
}

/** The player has left the world. */
function leave(event) {
  endHunts(event); Catching.logout(event);
  H.players.delete(event.player);
}

function shutdown() {
  task?.stop(); Rabbits.shutdown(); Pitfalls.shutdown(); Overworld.clear();
  for (const player of H.players) leave({ player });
  for (const npc of H.hidden.keys()) C.reveal(npc);
}

function catchNpc(event) { return Aerial.fish(event) || Dungeon.catchBat(event) || Catching.catchNpc(event); }
function npcRoute(event) {
  if (event.definition?.getActions()?.[event.clickType - 1] !== "Catch") return;
  if (event.npcId === H.core.NpcIdentifiers.FISHING_SPOT_12) event.range = 9;
  else if (H.data.falconry.some(c => c.npc === event.npcId)) event.range = 8;
}
function objectUse(event) {
  for (const handler of [Birdhouses.use, Rabbits.use, Crabs.use, DriftNets.use, Dungeon.use, Broavs.use, Goats.use, Traps.useNet, Traps.bait]) { handler(event); if (event.handled) return; }
}
function itemUse(event) {
  for (const handler of [Birdhouses.craft, Aerial.cut, Crabs.cut, MagicBoxes.use, Catching.makeMix, Traps.combineNet]) { handler(event); if (event.handled) return; }
}
function inspect(event) { return Herbiboar.inspect(event) || Tracking.inspect(event); }
function npcUse(event) { Aerial.tench(event); if (!event.handled) Broavs.train(event); }
function pitBuild(event) { return Broavs.build(event) || Pitfalls.build(event); }
function dismantle(event) { return Broavs.dismantle(event) || Traps.dismantle(event); }
function attack(event) { return Herbiboar.attack(event) || Tracking.catchPrey(event); }
function login(event) { H.players.add(event.player); Birdhouses.login(event); Crabs.login(event); DriftNets.login(event); Catching.login(event); Goats.login(event); }
function equipment(event) { Catching.equipment(event); Aerial.equipment(event); }

/** The spam line for letting a caught creature go. Ours: red, black and adult tecu salamanders take the salamander line. */
function releaseLine(itemId) {
  const I = H.core.ItemIdentifiers;
  if (itemId === I.FERRET) return "You release the ferret and it runs away.";
  if (itemId === I.SWAMP_LIZARD) return "You release the lizard and it darts away.";
  if ([I.ORANGE_SALAMANDER, I.RED_SALAMANDER, I.BLACK_SALAMANDER, I.TECU_SALAMANDER, I.IMMATURE_TECU_SALAMANDER].includes(itemId)) {
    return "You release the salamander and it darts away.";
  }
  return null;
}

function release({ player, itemId }) {
  const line = releaseLine(itemId);
  if (!line) return false;
  if (C.exchange(player, [[itemId, 1]], [])) player.getPacketSender().sendTypedMessage(H.core.ChatType.SPAM, line);
  return true;
}

module.exports = { start, tick, shutdown, login, inspect, attack, cleanup, leave, catchNpc, npcRoute, objectUse, itemUse, equipment, release, npcUse, pitBuild, dismantle };
