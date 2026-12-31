"use strict";

/**
 * Puro-Puro's roaming gate and the Wandering impling (5737) in the Zanaris wheat field who shows it.
 *
 * The gate is the 3x3 crop circle, laid over the wheat of one of the Wiki's rotating fields
 * (https://oldschool.runescape.wiki/w/Crop_circle, "Rotating crop circle", in its listed order). The
 * layout is the same at every field captured: rsprox.net 67 (Draynor), 129 and 484 (Mos Le'Harmless)
 * and 1871 (south of Varrock). Its centre (24988) is entered as the Zanaris one is (Entry). No capture
 * records how long it stays. The Wiki's Crop circle has most of them "appearing for around 15 minutes
 * and then disappearing", and the impling's transcript has a branch for none being up ("she's asleep
 * at the moment. I'm sure she'll go somewhere in the next half an hour"). So ours takes each half hour
 * of real time (every world agrees) to the next field, up for its first 15 minutes and asleep for the
 * rest. A wheat that respawns on one of its tiles is laid over again.
 *
 * Check-gates, and Talk-to's "Let me show you.", play the impling's glimpse of it, as rsprox.net 67
 * (rev 227) has it tick by tick from the click; 129, 484 and 1871 match it, relative to the
 * circle's centre C: fade out (+1), busy (+2), cutscene on and the player out to the circle (+4),
 * the camera on C and fade in (+5), a pan over it at height 2000 (+5, +12, +17), fade out (+22), back
 * to the tile they clicked from (+24), cutscene off, the camera back and fade in (+26), busy off (+27).
 * The player stands off to the side, out of reach: 67 has C-8,+10, 484 C-4,-8 and 1871 C-9,-4 (67's is
 * a blocked tile; they can't move meanwhile). Ours takes the recorded tile where there is one, else the
 * nearest open tile to C-8,+10. The return tile is
 * saved until the glimpse ends, so a save mid-glimpse comes back in Zanaris. A player who is no longer
 * on that tile at the end (a death, say) is not pulled back. While the gate is asleep, Check-gates has
 * the impling say the transcript's asleep line (not recorded) and Talk-to plays that branch.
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
const STAY_MS = 15 * 60 * 1000;
const CHECK_TICKS = 5;
/** Where the captures stand the player during the glimpse, by field centre. */
const VIEW_TILES = new Map([["3115,3273", [3107, 3283]], ["3703,2975", [3699, 2967]], ["3212,3345", [3203, 3341]]]);
const VIEW_OFFSET = [-8, 10];
const RETURN_ATTRIBUTE = "impetuous-impulses:glimpse-return";
const BUSY_VARBIT = 12393;
const START_RATES = { rate: 232, rate2: 232 };
const PAN_RATES = { rate: 5, rate2: 5 };
const PAN_HEIGHT = 2000;
/** [tick, [dx, dy]] of each pan point from the centre. */
const PANS = [[5, [-11, -11]], [12, [-1, -13]], [17, [9, -11]]];
const CUTSCENE_STEP = "fhFwYg";
const LOCKED_TALK = "leagues-only-if-the-sister-portal-is-in-a-locked-region-talking-to-the-impling";
const ASLEEP_TALK = "no-crop-circle-available";

let api;
let core;
let Scenes;
let current = null;
let task = null;
/** player -> { back, tile }: where they clicked from and where the glimpse stands them. */
const watching = new Map();

/** The field the gate is up in, or null while it is asleep. */
function fieldAt(now = Date.now()) {
  if (now % ROTATION_MS >= STAY_MS) return null;
  return FIELDS[Math.floor(now / ROTATION_MS) % FIELDS.length];
}

/** `field` is the FIELDS entry itself: move() tells the same field by reference. */
function lay(field) {
  const [x, y] = field;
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
  return { field, pieces };
}

function lift(gate) {
  const { GameObject, ObjectManager } = core;
  for (const { placed, original } of gate.pieces) {
    if (!original) ObjectManager.deregister(placed, true);
    else ObjectManager.replaceInPlace(placed, new GameObject(original.getId(), placed.getLocation().clone(), original.getType(), original.getFace(), null));
  }
}

/** A wheat that respawned on a gate tile (picked just before the gate came) is laid over again. */
function repair(gate) {
  const { GameObject, MapObjects, ObjectManager } = core;
  gate.pieces = gate.pieces.map((piece) => {
    const tile = piece.placed.getLocation();
    const there = MapObjects.getType(tile, 10, null);
    if (there?.getId() === piece.placed.getId()) return piece;
    const placed = new GameObject(piece.placed.getId(), tile.clone(), 10, piece.placed.getFace(), null);
    if (there) ObjectManager.replaceInPlace(there, placed);
    else ObjectManager.register(placed, true);
    return { placed, original: there ?? piece.original };
  });
}

function move(now = Date.now()) {
  const field = fieldAt(now);
  if (current?.field === field) {
    if (current) repair(current);
    return;
  }
  if (current) lift(current);
  current = field ? lay(field) : null;
}

function open(x, y) {
  const tile = new core.Location(x, y, 0);
  return !core.RegionManager.blocked(tile, null) && !core.MapObjects.getType(tile, 10, null);
}

/** The recorded tile, else the nearest open tile to C-8,+10. */
function viewTile([x, y]) {
  const recorded = VIEW_TILES.get(`${x},${y}`);
  if (recorded) return recorded;
  const [vx, vy] = [x + VIEW_OFFSET[0], y + VIEW_OFFSET[1]];
  for (let radius = 0; radius <= 6; radius++) {
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dy = -radius; dy <= radius; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) === radius && open(vx + dx, vy + dy)) return [vx + dx, vy + dy];
      }
    }
  }
  return [vx, vy];
}

function start() {
  move();
  task = new (class extends core.Task {
    constructor() { super(CHECK_TICKS); }
    execute() { move(); }
  })();
  core.TaskManager.submit(task);
}

function shutdown(event) {
  if (event?.stopCalledOff || core?.Server?.isShuttingDown()) return;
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
  const [tx, ty] = viewTile(current.field);
  const tile = new core.Location(tx, ty, 0);
  const sender = player.getPacketSender();
  watching.set(player, { back, tile });
  player.setAttribute(RETURN_ATTRIBUTE, [back.getX(), back.getY(), back.getZ()]);
  player.getMovementQueue().reset().setBlockMovement(true);
  player.setUntargetable(true);
  Scenes.later(player, 1, () => Scenes.fade(player, true));
  Scenes.later(player, 2, () => sender.sendVarbit(BUSY_VARBIT, 1));
  Scenes.later(player, 4, () => {
    setCutsceneInterface(player, true);
    player.moveTo(tile.clone());
  });
  Scenes.later(player, 5, () => {
    Scenes.camera(player, [x - 4, y - 4, 80], [x - 1, y - 1, 10], START_RATES);
    Scenes.fade(player, false);
  });
  for (const [tick, [dx, dy]] of PANS) {
    Scenes.later(player, tick, () => sender.sendCameraMoveTo(x + dx, y + dy, PAN_HEIGHT, PAN_RATES));
  }
  Scenes.later(player, 22, () => Scenes.fade(player, true));
  // A player moved meanwhile (a death's respawn) stays where they are.
  Scenes.later(player, 24, () => {
    if (player.getLocation().equals(tile)) player.moveTo(back);
    else player.setAttribute(RETURN_ATTRIBUTE, null);
  });
  Scenes.later(player, 26, () => {
    setCutsceneInterface(player, false);
    sender.sendCameraReset();
    Scenes.fade(player, false);
  });
  Scenes.later(player, 27, () => {
    sender.sendVarbit(BUSY_VARBIT, 0);
    player.getMovementQueue().setBlockMovement(false);
    player.setUntargetable(false);
    player.setAttribute(RETURN_ATTRIBUTE, null);
    watching.delete(player);
  });
}

function play(player, npc, variant, select) {
  const request = { player, npc, npcId: npc?.getId?.() ?? core.NpcIdentifiers.WANDERING_IMPLING, variant, exact: true, select, handled: false };
  api.emitCustomEvent("npc-dialogue:start", request);
  return request.handled;
}

function checkGates({ player, npc }) {
  if (!current) {
    // Not recorded: the transcript's asleep answer on its own.
    play(player, npc, ASLEEP_TALK, (steps) => steps.slice(-1));
    return true;
  }
  const area = lockedArea(player, current.field);
  if (area) player.sendMessage(`Your teleport is blocked as you haven't unlocked access to the <col=ff0000>${area}</col> area.`);
  else show(player);
  return true;
}

function talk({ player, npc }) {
  if (!current) return play(player, npc, ASLEEP_TALK);
  if (!lockedArea(player, current.field)) return false;
  return play(player, npc, LOCKED_TALK);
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
  const glimpse = watching.get(player);
  if (!glimpse) return;
  watching.delete(player);
  Scenes.cancel(player);
  player.setUntargetable(false);
  player.setAttribute(RETURN_ATTRIBUTE, null);
  // Only from the glimpse tile, as at +24: a player moved meanwhile (a death) is saved where they are.
  if (player.getLocation().equals(glimpse.tile)) player.setLocation(glimpse.back);
}

/** A player saved mid-glimpse (an online save, then a crash) logs in where they clicked from. */
function login({ player }) {
  const back = player.getAttribute(RETURN_ATTRIBUTE);
  if (!Array.isArray(back) || back.length !== 3) return;
  player.setAttribute(RETURN_ATTRIBUTE, null);
  player.moveTo(new core.Location(...back));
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
  pluginApi.persistAttribute(RETURN_ATTRIBUTE, null, { boundToPlace: true });
  pluginApi.onPlayerLogin(login);
}

module.exports = register;
Object.assign(module.exports, {
  init, start, shutdown, move, fieldAt, viewTile, checkGates, talk, cutsceneStep, logout, login, FIELDS, LAYOUT, ROTATION_MS,
  STAY_MS, RETURN_ATTRIBUTE,
  current: () => current,
});
