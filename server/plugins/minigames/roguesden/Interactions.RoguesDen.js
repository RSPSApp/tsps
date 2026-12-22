"use strict";

/**
 * Object interactions inside the Den: the pub trapdoor, the gallery doors, and the routing of every
 * maze loc to its unit (the obstacles themselves are in Obstacles.RoguesDen). Everything is keyed
 * on the cache's ids and placements from Common.
 */
const Common = require("./Common.RoguesDen");
const Run = require("./Run.RoguesDen");
const Maze = require("./Obstacles.RoguesDen");

function location(x, y, z) {
  return new (Common.core().Location)(x, y, z);
}

function valid(x, y, z) {
  return x > 0 && y > 0 && Common.walkable(x, y, z);
}

/** The tile on the far side of a one-tile obstacle, up to `limit` tiles away. */
function across(object, player, limit = 4) {
  const at = object.getLocation();
  const here = player.getLocation();
  let dx = Math.sign(at.getX() - here.getX());
  let dy = Math.sign(at.getY() - here.getY());
  if (dx === 0 && dy === 0) {
    const [fx, fy] = Common.FACING[object.getFace() & 3];
    dx = fx;
    dy = fy;
  }
  for (let step = 1; step <= limit; step++) {
    const x = at.getX() + dx * step;
    const y = at.getY() + dy * step;
    if (valid(x, y, at.getZ())) return location(x, y, at.getZ());
  }
  // Diagonal approaches (some ledges and corners): try the two axes on their own.
  for (const [ax, ay] of [[dx, 0], [0, dy]]) {
    if (ax === 0 && ay === 0) continue;
    for (let step = 1; step <= limit; step++) {
      const x = at.getX() + ax * step;
      const y = at.getY() + ay * step;
      if (valid(x, y, at.getZ())) return location(x, y, at.getZ());
    }
  }
  return null;
}

function moveThrough(player, to, ticks = 1, onArrive = null) {
  const run = Run.runOf(player);
  const { TaskManager, Task } = Common.core();
  player.getMovementQueue().reset();
  player.getMovementQueue().setBlockMovement?.(true);
  if (run) run.ignoreTrapUntil = run.ticks + ticks + 1;
  TaskManager.submit(new (class extends Task {
    constructor() { super(Math.max(1, ticks), player, false); }
    execute() {
      this.stop();
      if (!player.isRegistered?.()) return;
      player.moveTo(to);
      player.getMovementQueue().setBlockMovement?.(false);
      onArrive?.();
    }
    stop() {
      player.getMovementQueue().setBlockMovement?.(false);
      super.stop();
    }
  })());
}

function passageway(event) {
  const { player, object } = event;
  const to = across(object, player, 4);
  if (!to) return false;
  moveThrough(player, to, 1);
  event.handled = true;
  return true;
}

function trapdoor(event) {
  const { player } = event;
  const [x, y, z] = Common.DATA.lobby.entryTile;
  player.moveTo(location(x, y, z));
  event.handled = true;
  return true;
}

function pubExit(event) {
  const { player } = event;
  const [x, y, z] = Common.DATA.lobby.pubTile;
  player.moveTo(location(x, y, z));
  event.handled = true;
  return true;
}

function viewingLadder(event) {
  if (!Run.runOf(event.player)) return false;
  Run.leave(event.player, { hold: 0 });
  event.handled = true;
  return true;
}

function mazeDoor(event) {
  if (String(event.option).toLowerCase() !== "open") return false;
  // The maze doors are one-way barriers; carrying the player across keeps the cache's swing
  // from deciding which side they end on.
  const to = across(event.object, event.player, 3);
  if (!to) return false;
  moveThrough(event.player, to, 1);
  event.handled = true;
  return true;
}

function gearDoor(event) {
  return require("./Puzzles.RoguesDen").gearDoor(event);
}

function mosaicDoor(event) {
  return require("./Puzzles.RoguesDen").mosaicDoor(event);
}

function chest(event) {
  return require("./Puzzles.RoguesDen").chest(event);
}

function mazeSafe(event) {
  return require("./Safes.RoguesDen").crackMaze(event);
}

function lobbySafe(event) {
  return require("./Safes.RoguesDen").crackLobby(event);
}

function mazeDoorway(event) {
  return require("./Lobby.RoguesDen").enterMaze(event);
}

/** All ids this unit intercepts before the generic door/ladder handlers. */
function attach(api) {
  const ids = Common.ids;
  api.onBeforeObjectInteraction((event) => {
    const id = event.objectId;
    if (id === ids.trapdoor) return trapdoor(event);
    if (id === ids.mazeDoorway) return mazeDoorway(event);
    if (id === ids.pubPassageway) return pubExit(event);
    if (id === ids.viewingLadder) return viewingLadder(event);
    if (id === ids.contortionBars) return Maze.contortionBars(event);
    if (id === ids.ledgeBalance || id === ids.ledgeHandholds) return Maze.ledge(event);
    if (id === ids.passagewayA) return Maze.passage(event);
    if (id === ids.passagewayB) return passageway(event);
    if (id === ids.grill) return Maze.grill(event);
    if (id === ids.shortcutDoor) return Maze.shortcutDoor(event);
    if (id === ids.mazeDoor) return mazeDoor(event);
    if (id === ids.gearDoor) return gearDoor(event);
    if (id === ids.mosaicDoor) return mosaicDoor(event);
    if (id === ids.chest) return chest(event);
    if (id === ids.mazeSafe) return mazeSafe(event);
    if (id === ids.lobbySafe) return lobbySafe(event);
    if (id === ids.wallSpikes || id === ids.wallGas || id === ids.wallCrusher
      || id === ids.floorSpikes || id === ids.floorSpring || id === ids.floorExplosive) {
      return Maze.searchTrap(event);
    }
    return false;
  });
}

module.exports = {
  attach, moveThrough, across, passageway,
};
