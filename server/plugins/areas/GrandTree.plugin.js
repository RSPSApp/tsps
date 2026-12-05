"use strict";

/**
 * The Grand Tree's front doors (Tree Door 1967 west leaf, 1968 east leaf; 2x1 scenery).
 *
 * As captured (rsprox 1150 tick 3209, 3434 tick 77, 4263 tick 692): Open swaps only the clicked
 * leaf for its open model in place (1967 -> 1969, 1968 -> 1970, same tile, shape and rotation)
 * with door sound 62. The player waits that tick, then walks across the doorway a tile a tick:
 * onto the door's row, then the row past it. Five ticks after opening, the leaf is shut again.
 * The open leaves block like the closed ones, so the crossing is a forced walk.
 *
 * The Tree Gnome Stronghold's main gate (190) south of it is passed the same way (rsprox 1694, 2769 and 2916 going
 * out; local 105974, 106172 and 106173 going in): the player lines up with the middle of the gate, two ticks later it
 * opens into two leaves and an invisible wall, the player walks the three tiles through and it shuts four ticks after
 * opening. No sound is sent for it.
 */

const ObstacleRunner = require("../skills/agility/ObstacleRunner.Agility");

/** Cache-nameless open leaves: the closed leaf's id + 2, same size, model 1352. */
const TREE_DOOR_OPEN = 1969;
const TREE_DOOR_2_OPEN = 1970;
const SCENERY_SHAPE = 10;
const SHUT_TICKS = 5;

/** The main gate, its passage's middle column and the row each side of it. */
const GATE_CLOSED = { x: 2459, y: 3383, face: 2 };
const GATE_PASSAGE_X = 2461;
const GATE_SOUTH_ROW = 3382;
const GATE_NORTH_ROW = 3385;
const GATE_SHUT_TICKS = 4;
/** The open gate, [id, x, y, face]: the nameless leaves 191 and 192 and inviswalls (38848) down the passage. */
const GATE_OPEN = [[191, 2459, 3383, 2], [192, 2462, 3383, 0], [38848, 2461, 3383, 3], [38848, 2461, 3384, 1]];

let api;
let core;
let OPEN_IDS;
let mainGateOpen = false;

/** Leaves swung open right now: [tile key, private area] pairs. */
const openLeaves = [];

function defineDoors({ ObjectIdentifiers: O }) {
  OPEN_IDS = new Map([[O.TREE_DOOR, TREE_DOOR_OPEN], [O.TREE_DOOR_2, TREE_DOOR_2_OPEN]]);
}

/**
 * The tile column the player crosses: the leaf's tile beside the doorway's middle. The west
 * leaf (rotation 0) is crossed on its east tile, the east leaf (rotation 2) on its own tile.
 */
function crossingX(x, face) {
  return (face & 0x3) === 0 ? x + 1 : x;
}

/** From the side the player stands on to the row past the door, a tile a tick. */
function crossingPath(from, x, y, face) {
  const column = crossingX(x, face);
  const north = from.getY() > y;
  const path = [];
  if (from.getX() !== column) path.push([column, from.getY()]);
  path.push([column, y], [column, north ? y - 1 : y + 1]);
  return path;
}

function leaf(id, x, y, z, face, privateArea) {
  return new core.GameObject(id, new core.Location(x, y, z), SCENERY_SHAPE, face, privateArea);
}

function shutLater(entry, closed, opened) {
  const task = new core.Task(SHUT_TICKS, entry[0]);
  task.execute = () => {
    task.stop();
    openLeaves.splice(openLeaves.indexOf(entry), 1);
    core.ObjectManager.deregister(opened, true);
    core.ObjectManager.register(closed, true);
  };
  core.TaskManager.submit(task);
}

function openLeaf(player, objectId, x, y, z, face) {
  const privateArea = player.getPrivateArea?.() ?? null;
  const key = `${x},${y},${z}`;
  if (openLeaves.some(([openKey, area]) => openKey === key && area === privateArea)) return;
  const entry = [key, privateArea];
  openLeaves.push(entry);
  const closed = leaf(objectId, x, y, z, face, privateArea);
  const opened = leaf(OPEN_IDS.get(objectId), x, y, z, face, privateArea);
  core.ObjectManager.deregister(closed, true);
  core.ObjectManager.register(opened, true);
  core.Sounds.sendSound(player, core.Sound.DOOR_OPEN);
  shutLater(entry, closed, opened);
}

/** `door:toggle` is emitted by Doors.plugin.js before it swings a door. */
function crossTreeDoor(event) {
  if (event.handled || !event.player || !event.object || !OPEN_IDS.has(event.objectId)) return;
  const { player, object } = event;
  event.handled = true;
  if (ObstacleRunner.isBusy(player)) return;
  const location = object.getLocation();
  const [x, y, z] = [location.getX(), location.getY(), location.getZ()];
  const face = Number(object.getFace?.() ?? 0) & 0x3;
  openLeaf(player, event.objectId, x, y, z, face);
  ObstacleRunner.run({ player }, [{ wait: 1 }, { walk: crossingPath(player.getLocation(), x, y, face) }]);
}

/** Swaps the main gate open for everyone and shuts it again; one already open is just walked through. */
function openMainGate(gateId) {
  if (mainGateOpen) return;
  mainGateOpen = true;
  const closed = leaf(gateId, GATE_CLOSED.x, GATE_CLOSED.y, 0, GATE_CLOSED.face, null);
  const opened = GATE_OPEN.map(([id, x, y, face]) => leaf(id, x, y, 0, face, null));
  core.ObjectManager.deregister(closed, true);
  for (const part of opened) core.ObjectManager.register(part, true);
  const task = new core.Task(GATE_SHUT_TICKS, "grand-tree:main-gate");
  task.execute = () => {
    task.stop();
    mainGateOpen = false;
    for (const part of opened) core.ObjectManager.deregister(part, true);
    core.ObjectManager.register(closed, true);
  };
  core.TaskManager.submit(task);
}

/** The steps from beside the main gate to its other side. */
function mainGateSteps(from, gateId) {
  const entering = from.getY() <= GATE_CLOSED.y;
  const row = entering ? GATE_SOUTH_ROW : GATE_NORTH_ROW;
  const lineUp = [];
  if (from.getY() !== row) lineUp.push([from.getX(), row]);
  if (from.getX() !== GATE_PASSAGE_X) lineUp.push([GATE_PASSAGE_X, row]);
  return [
    ...(lineUp.length ? [{ walk: lineUp }] : []),
    { wait: 1 },
    { run: () => openMainGate(gateId) },
    { wait: 1 },
    { walk: [[GATE_PASSAGE_X, entering ? GATE_NORTH_ROW : GATE_SOUTH_ROW]] },
  ];
}

/**
 * `door:toggle` for the main gate. On the way in, `stronghold-gate:enter` goes first: whoever takes it (Femi, the
 * first time) keeps the gate shut.
 */
function passMainGate(event) {
  const { player, object, objectId } = event;
  if (event.handled || !player || !object || objectId !== core.ObjectIdentifiers.GATE_16) return;
  const gate = object.getLocation();
  if (gate.getX() !== GATE_CLOSED.x || gate.getY() !== GATE_CLOSED.y || player.getPrivateArea?.()) return;
  event.handled = true;
  if (ObstacleRunner.isBusy(player)) return;
  if (player.getLocation().getY() <= GATE_CLOSED.y) {
    const entry = { player, handled: false };
    api.emitCustomEvent("stronghold-gate:enter", entry);
    if (entry.handled) return;
  }
  ObstacleRunner.run({ player }, mainGateSteps(player.getLocation(), objectId));
}

module.exports = {
  name: "GrandTree",
  description: "Opens and shuts the Grand Tree's front doors and the stronghold's main gate and walks the player through, as captured.",
  members: true,
  _test: { crossTreeDoor, crossingPath, openLeaves },
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    defineDoors(core);
    ObstacleRunner.init(pluginApi);
    pluginApi.onCustomEvent("door:toggle", crossTreeDoor);
    pluginApi.onCustomEvent("door:toggle", passMainGate);
  },
};
