"use strict";

/**
 * Puro-Puro's roaming gate and the Wandering impling (5737) in the Zanaris wheat field who shows it.
 *
 * The gate is the 3x3 crop circle, laid over the wheat of one of the Wiki's rotating fields
 * (https://oldschool.runescape.wiki/w/Crop_circle, "Rotating crop circle", in its listed order). The
 * layout is the same at every field captured: rsprox.net 67 (Draynor), 129 and 484 (Mos Le'Harmless)
 * and 1871 (south of Varrock). Its centre (24988) is entered as the Zanaris one is (Entry). How long
 * it stays is not recorded: ours moves on every half hour of real time, the impling's "refuses to stay
 * in the same place for more than half an hour", so every world agrees on where it is.
 *
 * Check-gates, and Talk-to's "Let me show you.", play the impling's glimpse of it, as rsprox.net 67
 * (rev 227) has it tick by tick from the click; 129, 484 and 1871 match it, relative to the
 * circle's centre C: fade out (+1), busy (+2), cutscene on and the player out to the circle (+4),
 * the camera on C and fade in (+5), a pan over it at height 2000 (+5, +12, +17), fade out (+22), back
 * to the tile they clicked from (+24), cutscene off, the camera back and fade in (+26), busy off (+27).
 * Where the player stands meanwhile differs between captures; ours is the camera's first tile.
 * On a league world a gate in a locked area is refused instead (121, 483: the message; the Talk-to
 * line is the Wiki transcript's).
 */
const { createQuestScenes, setCutsceneInterface } = require("../../quests/QuestScenes");

/** Centres of the Wiki's rotating fields, in its order. */
const FIELDS = [
  [2953, 3444], [2582, 3104], [3115, 3273], [2978, 3216], [3141, 3461], [1302, 3711], [1738, 3533],
  [3810, 2852], [2195, 3402], [2819, 3470], [2435, 3472], [2808, 3200], [3703, 2975], [2896, 3406],
  [1660, 3636], [3160, 3299], [1396, 2902], [2647, 3348], [3212, 3345], [2538, 3845], [1674, 3049],
];
/** [dx, dy, loc, rotation] from the centre, all shape 10, as every capture lays it. */
const LAYOUT = [
  [-1, -1, 24984, 2], [-1, 0, 24987, 2], [-1, 1, 24985, 0],
  [0, -1, 24985, 0], [0, 0, 24988, 0], [0, 1, 24985, 2],
  [1, -1, 24986, 0], [1, 0, 24987, 0], [1, 1, 24984, 2],
];
const ROTATION_MS = 30 * 60 * 1000;
const CHECK_TICKS = 100;
const BUSY_VARBIT = 12393;
const START_RATES = { rate: 232, rate2: 232 };
const PAN_RATES = { rate: 5, rate2: 5 };
const PAN_HEIGHT = 2000;
/** [tick, [dx, dy]] of each pan point from the centre. */
const PANS = [[5, [-11, -11]], [12, [-1, -13]], [17, [9, -11]]];
const CUTSCENE_STEP = "fhFwYg";
const LOCKED_TALK = "leagues-only-if-the-sister-portal-is-in-a-locked-region-talking-to-the-impling";

let api;
let core;
let Scenes;
let current = null;
let task = null;
/** player -> the tile to come back to while the glimpse plays. */
const watching = new Map();

function fieldAt(now = Date.now()) {
  return FIELDS[Math.floor(now / ROTATION_MS) % FIELDS.length];
}

function lay([x, y]) {
  const { GameObject, Location, MapObjects, ObjectManager, RegionManager } = core;
  RegionManager.loadMapFiles(x, y);
  const pieces = LAYOUT.map(([dx, dy, id, rotation]) => {
    const tile = new Location(x + dx, y + dy, 0);
    const original = MapObjects.getType(tile, 10, null);
    const placed = new GameObject(id, tile, 10, rotation, null);
    if (original) ObjectManager.replaceInPlace(original, placed);
    else ObjectManager.register(placed, true);
    return { placed, original };
  });
  return { field: [x, y], pieces };
}

function lift(gate) {
  const { GameObject, ObjectManager } = core;
  for (const { placed, original } of gate.pieces) {
    if (!original) ObjectManager.deregister(placed, true);
    else ObjectManager.replaceInPlace(placed, new GameObject(original.getId(), placed.getLocation().clone(), original.getType(), original.getFace(), null));
  }
}

function move(now = Date.now()) {
  const field = fieldAt(now);
  if (current?.field === field) return;
  if (current) lift(current);
  current = lay(field);
}

function start() {
  move();
  task = new (class extends core.Task {
    constructor() { super(CHECK_TICKS); }
    execute() { move(); }
  })();
  core.TaskManager.submit(task);
}

function shutdown() {
  task?.stop();
  task = null;
  if (current) lift(current);
  current = null;
}

/** The league area's name when the gate is in one the player hasn't unlocked, else null. */
function lockedArea(player, [x, y]) {
  const at = { player, x, y, area: null, name: null };
  api.emitCustomEvent("league:area-at", at);
  if (at.area === null || at.area === undefined) return null;
  const areas = { player, unlocked: null };
  api.emitCustomEvent("league:areas", areas);
  return !Array.isArray(areas.unlocked) || areas.unlocked.includes(at.area) ? null : at.name;
}

function show(player) {
  if (!current || watching.has(player)) return;
  const [x, y] = current.field;
  const back = player.getLocation().clone();
  const sender = player.getPacketSender();
  watching.set(player, back);
  player.getMovementQueue().reset().setBlockMovement(true);
  Scenes.later(player, 1, () => Scenes.fade(player, true));
  Scenes.later(player, 2, () => sender.sendVarbit(BUSY_VARBIT, 1));
  Scenes.later(player, 4, () => {
    setCutsceneInterface(player, true);
    player.moveTo(new core.Location(x - 4, y - 4, 0));
  });
  Scenes.later(player, 5, () => {
    Scenes.camera(player, [x - 4, y - 4, 80], [x - 1, y - 1, 10], START_RATES);
    Scenes.fade(player, false);
  });
  for (const [tick, [dx, dy]] of PANS) {
    Scenes.later(player, tick, () => sender.sendCameraMoveTo(x + dx, y + dy, PAN_HEIGHT, PAN_RATES));
  }
  Scenes.later(player, 22, () => Scenes.fade(player, true));
  Scenes.later(player, 24, () => player.moveTo(back));
  Scenes.later(player, 26, () => {
    setCutsceneInterface(player, false);
    sender.sendCameraReset();
    Scenes.fade(player, false);
  });
  Scenes.later(player, 27, () => {
    sender.sendVarbit(BUSY_VARBIT, 0);
    player.getMovementQueue().setBlockMovement(false);
    watching.delete(player);
  });
}

function checkGates({ player }) {
  const area = current && lockedArea(player, current.field);
  if (area) player.sendMessage(`Your teleport is blocked as you haven't unlocked access to the <col=ff0000>${area}</col> area.`);
  else show(player);
  return true;
}

function talk({ player, npc }) {
  if (!current || !lockedArea(player, current.field)) return false;
  const request = { player, npc, npcId: npc.getId(), variant: LOCKED_TALK, exact: true, handled: false };
  api.emitCustomEvent("npc-dialogue:start", request);
  return request.handled;
}

/** Talk-to's "Let me show you." ends in the same glimpse. */
function cutsceneStep(event) {
  if (event.npcId !== core.NpcIdentifiers.WANDERING_IMPLING || event.stepId !== CUTSCENE_STEP) return;
  event.handled = true;
  event.end = true;
  event.player.getDialogueManager().reset();
  event.player.getPacketSender().sendInterfaceRemoval();
  show(event.player);
}

/** A logout mid-glimpse is saved where the player clicked, not at the far circle. */
function logout({ player }) {
  const back = watching.get(player);
  if (!back) return;
  watching.delete(player);
  Scenes.cancel(player);
  player.setLocation(back);
}

function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  Scenes = createQuestScenes(pluginApi);
}

function register(pluginApi) {
  init(pluginApi);
  pluginApi.onServerStartup(start);
  pluginApi.onServerShutdown(shutdown);
  pluginApi.onNpcInteraction("Wandering impling", { "Talk-to": talk, "Check-gates": checkGates });
  pluginApi.onCustomEvent("npc-dialogue:action", cutsceneStep);
  pluginApi.onPlayerLogout(logout);
}

module.exports = register;
Object.assign(module.exports, {
  init, start, shutdown, move, fieldAt, checkGates, talk, cutsceneStep, logout, FIELDS, LAYOUT, ROTATION_MS,
  current: () => current,
});
