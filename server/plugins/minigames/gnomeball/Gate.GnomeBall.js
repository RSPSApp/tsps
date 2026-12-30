"use strict";

// The panels are visual only. Only the player who clicked steps through the closed clipping.
const { staying } = require("../../world/Landing");
const Pitch = require("./Pitch.GnomeBall");

const BUSY = 12393;
const OPEN_GATE = 2395;
const HINGE = 38848;
const pending = new Map();
/** The panel stays open this long after the last crossing player arrives. */
const GATE_CLOSE_DELAY_TICKS = 2;
/** From the closed panel's face to the tile its open hinge swings onto. */
const PANEL_OFFSETS = Object.freeze([[-1, 0], [0, 1], [1, 0], [0, -1]]);

let core;
let TaskManager;

/** gate key -> crossings in progress; the gate shuts once the last one is through. */
const crossings = new Map();

const gateKey = (gate) => `${gate.x},${gate.z}`;

/** Closed panel face + tile -> where the open panel sits and which way it faces. */
function openPanelPose(x, y, face) {
  const [dx, dy] = PANEL_OFFSETS[face & 0x3];
  return { x: x + dx, y: y + dy, face: (face + 1) & 0x3 };
}

/** The tile one past the gate line on the player's side, along the gate's crossing axis. */
function destinationFor(from, gate, face) {
  const horizontal = (face & 0x1) === 0;
  return horizontal
    ? { x: from.getX() < gate.x ? gate.x : gate.x - 1, y: from.getY(), z: gate.z }
    : { x: from.getX(), y: from.getY() < gate.y ? gate.y : gate.y - 1, z: gate.z };
}

function atGate(location, gate) {
  return location.getZ() === gate.z
    && Math.abs(location.getX() - gate.x) <= 1
    && Math.abs(location.getY() - gate.y) <= 1;
}

function panelAt(id, x, y, z, face) {
  return new core.GameObject(id, new core.Location(x, y, z), 0, face, null);
}

/** Swings the panel for everyone with the gate in view; the server keeps the closed clipping. */
function swingGate(closed, open, opening) {
  const at = closed.getLocation();
  const hinge = panelAt(HINGE, at.getX(), at.getY(), at.getZ(), closed.getFace());
  core.World.forEachNetworkPlayer((viewer) => {
    const area = viewer.getPrivateArea?.();
    if (area && !area.countsAsMainWorld?.()) return;
    const location = closed.getLocation();
    if (!viewer.getSession().isTileInScene(location.getX(), location.getY(), location.getZ())) return;
    const sender = viewer.getPacketSender();
    sender.sendObject(opening ? hinge : closed);
    if (opening) sender.sendObject(open);
    else sender.sendObjectRemoval(open);
  });
}

function release(player) {
  const entry = pending.get(player);
  if (!entry) return;
  pending.delete(player);
  const movement = player.getMovementQueue();
  if (movement.getBlockMovementGeneration() === entry.hold) movement.setBlockMovement(false);
}

function stopCrossings() {
  for (const player of pending.keys()) release(player);
  for (const entry of crossings.values()) swingGate(entry.closed, entry.open, false);
  crossings.clear();
}

function showGate(gate, face, player) {
  const closed = panelAt(core.ObjectIdentifiers.GATE_52, gate.x, gate.y, gate.z, face);
  const pose = openPanelPose(gate.x, gate.y, face);
  const open = panelAt(OPEN_GATE, pose.x, pose.y, gate.z, pose.face);
  const key = gateKey(gate);
  const players = crossings.get(key)?.players ?? new Set();
  players.add(player);
  const entry = { closed, open, players };
  if (!crossings.has(key)) swingGate(closed, open, true);
  crossings.set(key, entry);
  const task = new core.Task(GATE_CLOSE_DELAY_TICKS, false);
  task.execute = () => {
    task.stop();
    if (crossings.get(key) !== entry) return;
    crossings.delete(key);
    swingGate(closed, open, false);
  };
  TaskManager.submit(task);
}

function crossGate(player, clicked) {
  const location = clicked.getLocation();
  const face = clicked.getFace();
  const gate = { x: location.getX(), y: location.getY(), z: location.getZ() };
  const from = player.getLocation().clone();
  const movement = player.getMovementQueue();
  const sender = player.getPacketSender();
  const present = staying(player);
  const to = destinationFor(from, gate, face);
  if (!atGate(from, gate) || crossings.get(gateKey(gate))?.players.has(player)
    || pending.has(player) || movement.isMovementBlocked()
    || sender.getVarbit(BUSY) || !present() || player.getForceMovement()) return false;
  movement.reset();
  movement.setBlockMovement(true);
  const entry = { hold: movement.getBlockMovementGeneration(), write: sender.getBusyWrites() };
  pending.set(player, entry);
  const task = new core.Task(1, false);
  task.execute = () => {
    task.stop();
    if (pending.get(player) !== entry) return;
    const allowed = player.isRegistered() && present() && from.equals(player.getLocation())
      && !player.getForceMovement() && !player.getUpdateFlag().flagged(core.Flag.FORCED_MOVEMENT)
      && movement.getBlockMovementGeneration() === entry.hold && sender.getBusyWrites() === entry.write;
    release(player);
    if (!allowed || (to.x === gate.x && !Pitch.unequipWeapon(player))) return;
    showGate(gate, face, player);
    Pitch.gateSteps.add(player);
    player.setLocation(new core.Location(to.x, to.y, to.z));
    player.setWalkingDirection(core.Direction.fromDeltas(to.x - from.getX(), to.y - from.getY()));
    movement.handleRegionChange();
  };
  TaskManager.submit(task);
  return true;
}

// A click can reach the door handler a tick later, after the panels have closed.
function ignoreRepeat(event) {
  const { player, packet } = event;
  if (packet?.type !== "object_option" || packet.id !== core.ObjectIdentifiers.GATE_52) return;
  const key = gateKey({ x: packet.x, z: player.getLocation().getZ() });
  if (crossings.get(key)?.players.has(player)) event.handled = true;
}

function leave({ player }) {
  release(player);
}

/** `door:toggle` is emitted by Doors.plugin.js before it swings a gate. */
function interceptGate(event) {
  if (event.handled || !event.player || !event.object) return;
  if (event.objectId !== core.ObjectIdentifiers.GATE_52) return;
  event.handled = true;
  crossGate(event.player, event.object);
}

module.exports = function registerGate(registry) {
  core = registry.core;
  TaskManager = core.TaskManager;
  registry.onServerShutdown(stopCrossings);
  registry.onPlayerLogout(leave);
  registry.onPlayerDisconnect(leave);
  registry.onCustomEvent("player:input", ignoreRepeat);
  registry.onCustomEvent("door:toggle", interceptGate);
};

Object.assign(module.exports, {
  crossGate,
  interceptGate,
  atGate,
  openPanelPose,
  destinationFor,
  crossings,
  _test: {
    crossGate,
    interceptGate,
    atGate,
    openPanelPose,
    destinationFor,
    setCore: (value) => {
      core = value;
    },
  },
});
