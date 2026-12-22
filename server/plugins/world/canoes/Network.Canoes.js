// Wiki mechanics and RSProx 4005/4045; current-cache widgets and transforms: docs/canoes.md.
const { stations } = require("../data/canoes.json");
// shortcut: Ferox/pond arrivals use checked cache-bank tiles; replace with captured landings when available.
const { createQuestScenes } = require("../../quests/QuestScenes");
const TYPES = [
  { id: 1, button: 20, level: 12, xp: 30, name: "log" },
  { id: 2, button: 18, level: 27, xp: 60, name: "dugout" },
  { id: 3, button: 12, level: 42, xp: 90, name: "stable dugout" },
  { id: 4, button: 11, level: 57, xp: 150, name: "waka" },
];
const SHAPE_INTERFACE = 416;
const MAP_LUM = 953;
const MAP_DOUGNE = 952;
const MAIN_MODAL = (161 << 16) | 16;
const OP1 = 1 << 1;
/** toplevel_mainmodal_open arguments: the shaping menu passes these, the travel maps -1, -1. */
const SHAPE_MODAL_ARGS = [3612928, 0];
const MAP_MODAL_ARGS = [-1, -1];
/** wildy_canoe_warning: All Settings "Show warning on taking a canoe to the Wilderness" off. */
const WILDERNESS_WARNING_DISABLED_VARBIT = 13988;
const CANOE_ATTRIBUTE = "canoes:canoe";
const MENU_ATTRIBUTE = "canoes:menu";
const AXE_ATTRIBUTE = "canoes:stored-axe";
const RETURN_ATTRIBUTE = "canoes:return";
const ASSISTANTS = ["Barfy Bill", "Tarquin", "Sigurd", "Hari", "Marten", "Lara", "Porkai", "Pete", "Amergin", "Kaiquir"];
const SHAPE_CHANCES = [[32, 100], [48, 150], [64, 200], [72, 225], [80, 250], [96, 300], [112, 350], [112, 350]];
const CHOP_CHANCES = [[70, 200], [96, 296], [144, 360], [128, 496]];
// shortcut: the Wiki only charts bronze through black tree rolls; higher axes fell the tree on their first attempt.
/** Ticks from standing at the chop tile to the first swing (rsprox 4005, and rsprox.com 9bb0c6e2 ticks 1116-1119). */
const CHOP_DELAY_TICKS = 3;
/** Ticks from standing at the chop tile to the refusal without an axe (rsprox 4045 ticks 52-54). */
const CHOP_CHECK_TICKS = 2;
/**
 * Shaping starts the tick after the choice, rolls 4 ticks into each attempt, and a failed attempt starts over 2 ticks later
 * (9bb0c6e2 ticks 1130-1141). Recorded with a steel axe (dugout, stable dugout) and, without a failed attempt, with a dragon
 * and an infernal axe (waka: rsprox 3996, 4005, 4045); the same for every other axe and canoe by inference.
 */
const CARVE_START_TICKS = 1;
const CARVE_ROLL_TICKS = 4;
const CARVE_RETRY_TICKS = 2;
/** The Woodcutting level every station needs, and the station varbit's values for the standing and the felled tree. */
const CHOP_LEVEL = 12;
const STATE_TREE = 0;
const STATE_FELLED = 10;
/** The longest walk round a station to its chop or shape tile. */
const MAX_STATION_STEPS = 20;
const DIRECTIONS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];
const TREE_FALL_SOUND = 2734;
/** Pushing the canoe into the water, on the Float click. */
const FLOAT_SOUND = 2731;
/** Arrival, as the canoe sinks. */
const ARRIVAL_SOUND = 2732;
const RIDE_SOUND = 2728;
const RIDE_VARBITS = ["fov_clamp", "draw_distance_max_override"];
const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping";
/**
 * The two rowing scenes. The player is moved to `tile` a tick before the rowing starts (see `row`). Ticks count from the rowing start, with
 * its animation, camera and river loop (`loops`): the fade clears on +1, the fade to black starts on `fadeOut` and the canoe arrives on
 * `arrive`. Scenery pieces are NPCs that step one tile north per tick, ignoring the map, from `delay`
 * ticks after the rowing starts: to `endY`, then (with `respawn`) one tick later they are deleted and come back
 * `respawn.delay` ticks after that at `respawn.at` to drift again.
 *
 * - `river` (rsprox 4005, 4045, every ride but the Wilderness ones): the bullrushes; scenery_2 stops at 4523 and stays.
 * - `cave` (rsprox local 1002252, 1002291, 1002297: five Ferox -> Edgeville rides, rev 242): the cave scenery, which
 *   walks north until the ride ends. Live moves the player to the landing on +15, under the black fade, and ends the
 *   cutscene on +21; here both happen on +21, as the river ride also lands in one step.
 */
const RIDES = {
  river: {
    bounds: [1792, 1855, 4480, 4543, 0],
    tile: [1817, 4515],
    /** Rowing faces west (face_angle 512). */
    face: [1816, 4515],
    camera: [[1812, 4515, 255], [1817, 4515, 255]],
    loops: 16,
    fadeOut: 22,
    arrive: 26,
    scenery: [
      { name: "canoeing_bullrush", at: [1820, 4516], endY: 4522, respawn: { at: [1820, 4501], delay: 3 } },
      { name: "canoeing_bullrush_leaf", at: [1819, 4516], endY: 4522, respawn: { at: [1819, 4505], delay: 3 } },
      { name: "canoeing_scenery_1", at: [1822, 4516], endY: 4522, respawn: { at: [1821, 4500], delay: 0 } },
      { name: "canoeing_scenery_2", at: [1821, 4503], endY: 4523 },
    ],
  },
  cave: {
    bounds: [1832, 1855, 4480, 4511, 0],
    tile: [1845, 4492],
    face: [1844, 4492],
    camera: [[1838, 4492, 275], [1845, 4492, 100]],
    loops: 10,
    fadeOut: 12,
    arrive: 21,
    scenery: [
      { name: "canoeing_cave_scenery_1", at: [1842, 4489], endY: 4511, delay: 0 },
      { name: "canoeing_cave_scenery_2", at: [1846, 4489], endY: 4511, delay: 1 },
      { name: "canoeing_cave_scenery_1", at: [1842, 4483], endY: 4511, delay: 2 },
      { name: "canoeing_cave_scenery_2", at: [1846, 4485], endY: 4511, delay: 3 },
      { name: "canoeing_cave_scenery_3", at: [1846, 4481], endY: 4511, delay: 5 },
    ],
  },
};
const jobs = new WeakMap();
let core;
let api;
let scenes;

function setVar(player, name, value) {
  player.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId(name), value);
}

function state(player, station) {
  return player.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId(station.state));
}

function stationOf(object) {
  const at = object.getLocation();
  return stations.find((s) => s.tree && s.tree[0] === at.getX() && s.tree[1] === at.getY() && at.getZ() === 0);
}

function near(player, station) {
  return inReach(player.getLocation(), station);
}

function inReach(at, station) {
  return at.getZ() === 0 && Math.max(Math.abs(at.getX() - station.tree[0]), Math.abs(at.getY() - station.tree[1])) <= 8;
}

function level(player) {
  return player.getSkillManager().getCurrentLevel(core.Skill.WOODCUTTING);
}

function axeFor(player) {
  const request = { player, axe: null };
  api.emitCustomEvent("woodcutting:axe", request);
  const stored = { player, itemId: player.getAttribute(AXE_ATTRIBUTE)?.id, axe: null };
  if (stored.itemId) api.emitCustomEvent("woodcutting:axe", stored);
  if (stored.axe && (!request.axe || stored.axe.tier > request.axe.tier)) return stored.axe;
  return request.axe;
}

function chance(level, [low, high]) {
  const l = Math.max(1, Math.min(99, level));
  return Math.min(1, (1 + Math.floor(low * (99 - l) / 98) + Math.floor(high * (l - 1) / 98)) / 256);
}

function usable(player, station) {
  if (!station || jobs.has(player)) return false;
  if (station.river === 1 && !core.WorldDefinition.isMembersWorld()) {
    player.sendMessage("You need to be on a members world to use the River Dougne canoes.");
    return false;
  }
  return near(player, station);
}

function requireAxe(player) {
  const axe = axeFor(player);
  if (!axe) player.sendMessage("You need an axe which you have the required Woodcutting level to use to be able to chop down this tree.");
  return axe;
}

/** The axe the player can use now. Ends the job when they have none, lost the level, left, or the station is not in `stage` any more. */
function axeToContinue(player, station, minLevel, stage) {
  const fit = near(player, station) && level(player) >= minLevel && state(player, station) === stage;
  const axe = fit ? requireAxe(player) : null;
  if (!axe) finishJob(player, jobs.get(player));
  return axe;
}

function clearCanoe(player) {
  const old = player.getAttribute(CANOE_ATTRIBUTE);
  if (old) setVar(player, old.state, 0);
  player.setAttribute(CANOE_ATTRIBUTE, null);
  setVar(player, "canoe_type", 0);
  setVar(player, "canoe_avoid_if", 0);
}

function closeMenu(player) {
  player.setAttribute(MENU_ATTRIBUTE, null);
  player.setInterfaceId(-1);
  player.getPacketSender().closeSubInterface(MAIN_MODAL).sendInterfaceScript(2158);
}

function openMenu(player, station, group, buttons, modalArgs) {
  player.setAttribute(MENU_ATTRIBUTE, { station, group });
  player.getPacketSender().sendInterfaceScript(2524, modalArgs);
  player.setInterfaceId(group);
  player.getPacketSender().sendSubInterface(MAIN_MODAL, group, 0);
  for (const button of buttons) player.getPacketSender().sendInterfaceFlagsRange((group << 16) | button, 0, 0, OP1);
}

function finishJob(player, job) {
  if (!job || jobs.get(player) !== job) return;
  jobs.delete(player);
  core.TaskManager.cancelTasks(job);
  if (!scenes.get(player) && player.getAttribute(RETURN_ATTRIBUTE)) {
    player.setAttribute(RETURN_ATTRIBUTE, null);
    scenes.closeFade(player);
  }
  setVar(player, "canoe_avoid_if", 0);
  // A teleport that began meanwhile holds the player and plays its own animation until it lands.
  if (player.isTeleportingReturn()) return;
  player.getMovementQueue().setBlockMovement(false);
  player.performAnimation(new core.Animation(-1));
}

function later(player, ticks, run) {
  const job = jobs.get(player);
  core.TaskManager.submit(new core.CountdownTask(job, ticks, () => {
    if (jobs.get(player) !== job) return;
    if (!player.isRegistered() || player.getHitpoints() <= 0 || player.isTeleportingReturn()) { finishJob(player, job); return; }
    run(job);
  }));
}

function startJob(player) {
  const job = {};
  jobs.set(player, job);
  player.getMovementQueue().reset().setBlockMovement(true);
  return job;
}

/** The first step of the shortest walk to the station's `spot` within its reach, straight where it can be; undefined without one. */
function stepTowards(player, station, spot) {
  const at = player.getLocation();
  const [targetX, targetY] = station[spot];
  const seen = new Set([`${targetX},${targetY}`]);
  // Outwards from the spot, so the tile that first meets the player is their next one.
  const queue = [new core.Location(targetX, targetY, 0)];
  for (const to of queue) {
    for (const [dx, dy] of DIRECTIONS) {
      const from = new core.Location(to.getX() + dx, to.getY() + dy, 0);
      const key = `${from.getX()},${from.getY()}`;
      if (seen.has(key) || !inReach(from, station) || !player.getMovementQueue().canWalkTo(to, from)) continue;
      if (from.getX() === at.getX() && from.getY() === at.getY()) return [-dx, -dy];
      seen.add(key);
      queue.push(from);
    }
  }
}

/**
 * Walks the held player to the station's `spot` ("chop" or "shape"), one tile a tick from the tick after the click, and runs
 * `then` on the tick of the last step (at once when already there). A player at a station without recorded tiles, or with no
 * way to the spot, acts where they stand.
 */
function walkToSpot(player, station, spot, then) {
  const target = station[spot];
  let steps = 0;
  function advance() {
    if (!near(player, station)) { finishJob(player, jobs.get(player)); return; }
    const at = player.getLocation();
    const step = steps++ < MAX_STATION_STEPS ? stepTowards(player, station, spot) : null;
    if (!step) { then(); return; }
    player.getMovementQueue().stepWhileHeld(...step);
    if (at.getX() + step[0] === target[0] && at.getY() + step[1] === target[1]) then();
    else later(player, 1, advance);
  }
  const at = player.getLocation();
  if (!target || (at.getX() === target[0] && at.getY() === target[1])) then();
  else later(player, 1, advance);
}

/** Turns a player standing on the station's `spot` to the tree. */
function faceTree(player, station, spot) {
  const at = player.getLocation();
  const target = station[spot];
  if (!target || at.getX() !== target[0] || at.getY() !== target[1]) return;
  player.setPositionToFace(new core.Location(target[0] + station.facing[0], target[1] + station.facing[1], 0));
}

/** Gives up the canoe at any other station for this one. */
function claimStation(player, station) {
  clearCanoe(player);
  player.setAttribute(CANOE_ATTRIBUTE, station);
}

function chop({ player, object }) {
  const station = stationOf(object);
  if (!usable(player, station)) return false;
  if (level(player) < CHOP_LEVEL) {
    player.sendMessage("You must have at least level 12 woodcutting to start making canoes.");
    return;
  }
  if (axeFor(player)) claimStation(player, station);
  // Without an axe the player still walks to the tree and is refused there (rsprox 4045 ticks 48-54); where no walk is recorded, at once.
  else if (!station.chop) { requireAxe(player); return; }
  setVar(player, "canoe_river", station.river);
  setVar(player, "canoe_startfrom", station.id);
  startJob(player);
  function attempt() {
    const swung = axeToContinue(player, station, CHOP_LEVEL, STATE_TREE);
    if (!swung) return;
    player.performAnimation(new core.Animation(swung.animationId));
    later(player, 1, () => {
      const axe = axeToContinue(player, station, CHOP_LEVEL, STATE_TREE);
      if (!axe) return;
      if (Math.random() >= (axe.tier >= CHOP_CHANCES.length ? 1 : chance(level(player), CHOP_CHANCES[axe.tier]))) {
        later(player, 3, attempt);
        return;
      }
      player.performAnimation(new core.Animation(-1));
      setVar(player, station.state, 9);
      player.getPacketSender().sendSound(TREE_FALL_SOUND, 1, 0);
      player.getPacketSender().sendObjectAnimation(object, new core.Animation(core.CacheDefinitions.getSeqId("canoeing_station_animations")));
      later(player, 1, (job) => {
        setVar(player, station.state, STATE_FELLED);
        finishJob(player, job);
      });
    });
  }
  walkToSpot(player, station, "chop", () => {
    later(player, 1, () => faceTree(player, station, "chop"));
    later(player, CHOP_CHECK_TICKS, () => {
      if (axeToContinue(player, station, CHOP_LEVEL, STATE_TREE) && player.getAttribute(CANOE_ATTRIBUTE) !== station) claimStation(player, station);
    });
    later(player, CHOP_DELAY_TICKS, attempt);
  });
}

function shape({ player, object }) {
  const station = stationOf(object);
  if (!usable(player, station)) return false;
  if (state(player, station) !== STATE_FELLED || !requireAxe(player)) return;
  startJob(player);
  walkToSpot(player, station, "shape", () => {
    // Any level: the menu itself shows what the player can shape.
    if (!axeToContinue(player, station, 0, STATE_FELLED)) return;
    finishJob(player, jobs.get(player));
    openMenu(player, station, SHAPE_INTERFACE, [...TYPES.map((t) => t.button), 9], SHAPE_MODAL_ARGS);
    // On the click's tick when already on the shape tile, a tick after the last step otherwise (rsprox.com 2548e99e ticks 8712-8731).
    faceTree(player, station, "shape");
    scenes.later(player, 1, () => faceTree(player, station, "shape"));
  });
}

function carve(player, station, type) {
  if (state(player, station) !== STATE_FELLED || level(player) < type.level || !requireAxe(player)) return;
  setVar(player, "canoe_type", type.id);
  setVar(player, "canoe_avoid_if", 1);
  startJob(player);
  function attempt() {
    const carving = axeToContinue(player, station, type.level, STATE_FELLED);
    if (!carving) return;
    faceTree(player, station, "shape");
    const animation = core.CacheDefinitions.getSeqName(carving.animationId)?.replace("woodcutting", "canoeing_carve");
    player.performAnimation(new core.Animation(core.CacheDefinitions.getSeqId(animation)));
    later(player, CARVE_ROLL_TICKS, (job) => {
      const axe = axeToContinue(player, station, type.level, STATE_FELLED);
      if (!axe) return;
      if (Math.random() >= chance(level(player), SHAPE_CHANCES[axe.tier])) { later(player, CARVE_RETRY_TICKS, attempt); return; }
      setVar(player, station.state, type.id);
      setVar(player, "canoe_avoid_if", 0);
      player.getSkillManager().addExperience(core.Skill.WOODCUTTING, type.xp);
      // `canoes:shaped` { player, shape }: the canoe carved ("waka", the league's "Build a Waka Canoe", rsprox 1723 tick 9318).
      api.emitCustomEvent("canoes:shaped", { player, shape: type.name });
      if (station.id === 4 && type.id === 4) api.emitCustomEvent("diary:task", { player, diary: "varrock", task: "make-a-waka-canoe-near-edgeville" });
      finishJob(player, job);
    });
  }
  later(player, CARVE_START_TICKS, attempt);
}

function float({ player, object }) {
  const station = stationOf(object);
  if (!usable(player, station)) return false;
  const type = TYPES.find((t) => t.id === state(player, station));
  if (!type) return;
  startJob(player);
  setVar(player, station.state, type.id + 4);
  player.performAnimation(new core.Animation(core.CacheDefinitions.getSeqId("canoeing_pushing_into_water")));
  player.getPacketSender().sendObjectAnimation(object, new core.Animation(core.CacheDefinitions.getSeqId("canoeing_station_animations")));
  player.getPacketSender().sendSound(FLOAT_SOUND, 1, 0);
  later(player, 2, (job) => {
    setVar(player, station.state, type.id + 10);
    finishJob(player, job);
  });
}

function canTravel(from, to, type) {
  return from.river === to.river && from.id !== to.id &&
    (type.id === 4 || (to.id !== 0 && to.id !== 5 && Math.abs(from.id - to.id) <= type.id));
}

function paddle({ player, object }) {
  const station = stationOf(object);
  if (!usable(player, station)) return false;
  if (!TYPES.some((t) => state(player, station) === t.id + 10)) return;
  openMenu(player, station, station.river ? MAP_DOUGNE : MAP_LUM, station.river ? [7, 12, 17, 22, 27] : [7, 12, 17, 22, 27, 28], MAP_MODAL_ARGS);
}

function sceneEnded(player, scene, logout) {
  for (const name of RIDE_VARBITS) setVar(player, name, 0);
  const back = player.getAttribute(RETURN_ATTRIBUTE);
  if (back) player.moveTo(new core.Location(...back));
  player.setAttribute(RETURN_ATTRIBUTE, null);
  scenes.closeFade(player);
  if (!logout) scenes.restoreTabs(player);
  finishJob(player, jobs.get(player));
  if (logout) clearCanoe(player);
}

function arrive(player, from, to, type) {
  player.setAttribute(RETURN_ATTRIBUTE, null);
  scenes.end(player, false);
  player.moveTo(new core.Location(...to.landing, 0));
  scenes.fade(player, false);
  clearCanoe(player);
  player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, `You arrive at ${to.name}.<br>Your canoe sinks into the water after the hard journey.`);
  const sinkId = core.CacheDefinitions.getLocId(`canoeing_${["log", "dugout", "catamaran", "waka"][type.id - 1]}_sinking`);
  const [x, y, face] = to.sink;
  const sinking = new core.GameObject(sinkId, new core.Location(x, y, 0), 10, face);
  player.getPacketSender().sendObject(sinking);
  player.getPacketSender().sendSound(ARRIVAL_SOUND, 1, 0);
  core.TaskManager.submit(new core.CountdownTask({}, 3, () => {
    if (player.isRegistered()) player.getPacketSender().sendObjectRemoval(sinking);
  }));
}

function rideFor(from, to) {
  // A trip that starts or ends at a station with `"ride": "cave"` (Ferox Enclave, the Wilderness pond) rows through the cave.
  return RIDES[from.ride ?? to.ride ?? "river"];
}

/** One drifting piece of scenery; see RIDES. */
function drift(scene, piece, [x, y]) {
  if (scenes.get(scene.owner) !== scene) return;
  const npc = scenes.actor(scene, core.CacheDefinitions.getNpcId(piece.name), [x, y, 0]);
  if (!npc) return;
  npc.setFlag(IGNORE_CLIPPING_FLAG, true);
  npc.getMovementQueue().addSteps(new core.Location(x, piece.endY, 0));
  if (!piece.respawn) return;
  scenes.later(scene, piece.endY - y + 1, () => {
    scenes.removeActor(scene, npc);
    if (piece.respawn.delay > 0) scenes.later(scene, piece.respawn.delay, () => drift(scene, piece, piece.respawn.at));
    else drift(scene, piece, piece.respawn.at);
  });
}

function travel(player, from, to, type) {
  if (!usable(player, from) || !canTravel(from, to, type) || state(player, from) !== type.id + 10) return;
  startJob(player);
  const at = player.getLocation();
  player.setAttribute(RETURN_ATTRIBUTE, [at.getX(), at.getY(), at.getZ()]);
  scenes.fade(player, true);
  later(player, 2, () => {
    const ride = rideFor(from, to);
    const scene = scenes.open(player, "canoe", [ride.bounds], { allowSummonPet: false, barsFollowers: true });
    player.moveTo(new core.Location(...ride.tile, 0));
    scenes.controls(player, true, true);
    scenes.hideTabs(player);
    for (const name of RIDE_VARBITS) setVar(player, name, 1);
    scenes.later(scene, 1, () => row(player, scene, ride, from, to, type));
  });
}

/**
 * Live starts the rowing, and later the arrival, once the client reports its map loaded: 1 or 2 ticks after each move
 * (docs/canoes.md lists every trip). This server doesn't receive that report, so both take live's minimum of 1 tick.
 */
function row(player, scene, ride, from, to, type) {
  // `canoe:departed` { player, from, to } (station ids of data/canoes.json), as the rowing starts: live awards the
  // league task (Take a Canoe to Champions Guild) on this tick, `ride.arrive` ticks (26 river, 21 cave) before the arrival (RSProx 227/1710 tick 6860).
  api.emitCustomEvent("canoe:departed", { player, from: from.id, to: to.id });
  // The Lumbridge Diary's waka counts here too, 26 ticks before the landing (RSProx 227/1723 ticks 9331 and 9357).
  if (from.id === 1 && to.id === 4 && type.id === 4) {
    api.emitCustomEvent("diary:task", { player, diary: "lumbridge", task: "travel-from-lumbridge-to-edgeville-on-a-waka-can" });
  }
  player.performAnimation(new core.Animation(core.CacheDefinitions.getSeqId("canoeing_rowing")));
  scenes.face(player, ride.face);
  scenes.camera(player, ...ride.camera, { rate: 100, rate2: 100 });
  player.getPacketSender().sendSoundEffect(RIDE_SOUND, ride.loops, 0, 255);
  for (const piece of ride.scenery) {
    if (piece.delay > 0) scenes.later(scene, piece.delay, () => drift(scene, piece, piece.at));
    else drift(scene, piece, piece.at);
  }
  scenes.later(scene, 1, () => scenes.fade(player, false));
  scenes.later(scene, ride.fadeOut, () => scenes.fade(player, true));
  scenes.later(scene, ride.arrive, () => arrive(player, from, to, type));
}

function select({ player, buttonId, groupId = buttonId >>> 16, childId = buttonId & 0xffff, opId = 1 }) {
  const menu = player.getAttribute(MENU_ATTRIBUTE);
  if (!menu || menu.group !== groupId || player.getInterfaceId() !== groupId || opId !== 1) return;
  if (!usable(player, menu.station)) { closeMenu(player); return; }
  if (childId === (groupId === SHAPE_INTERFACE ? 9 : 5)) { closeMenu(player); return; }
  if (groupId === SHAPE_INTERFACE) {
    const type = TYPES.find((t) => t.button === childId);
    if (type) { closeMenu(player); carve(player, menu.station, type); }
    return;
  }
  const buttons = groupId === MAP_LUM ? [7, 12, 17, 22, 27, 28] : [7, 12, 17, 22, 27];
  const to = stations.filter((s) => s.river === menu.station.river)[buttons.indexOf(childId)];
  const type = TYPES.find((t) => state(player, menu.station) === t.id + 10);
  if (!to || !type || !canTravel(menu.station, to, type)) return;
  closeMenu(player);
  if (to.id === 0 && player.getPacketSender().getVarbit(WILDERNESS_WARNING_DISABLED_VARBIT) !== 1) {
    api.sendMultiChatboxPrompt(player, "Travel into the Wilderness? This is a one-way trip.", "Yes, take me into the Wilderness.", () => travel(player, menu.station, to, type), "No, stay here.", () => {});
  } else travel(player, menu.station, to, type);
}

function menuClosed({ player, interfaceId }) {
  if (player.getAttribute(MENU_ATTRIBUTE)?.group === interfaceId) player.setAttribute(MENU_ATTRIBUTE, null);
}

function restore({ player }) {
  const back = player.getAttribute(RETURN_ATTRIBUTE);
  if (back) { player.moveTo(new core.Location(...back)); player.setAttribute(RETURN_ATTRIBUTE, null); }
}

function logout({ player }) {
  if (scenes.get(player)) scenes.end(player, true);
  finishJob(player, jobs.get(player));
  player.setAttribute(MENU_ATTRIBUTE, null);
  clearCanoe(player);
}

function speak(player, npc, text) {
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.NpcDialogue(0, npc.getId(), text)));
}

function storeAxe({ player, npc }) {
  const stored = player.getAttribute(AXE_ATTRIBUTE);
  if (stored) {
    if (player.getInventory().isFull()) { player.sendMessage("You need some free inventory space to take your axe back."); return; }
    player.getInventory().add(new core.Item(stored.id, 1, stored.meta), true);
    player.setAttribute(AXE_ATTRIBUTE, null);
    speak(player, npc, "Here's your axe.");
    return;
  }
  const axe = axeFor(player);
  if (!axe) { speak(player, npc, "You do not have an axe which you have the Woodcutting level to use, so I can't hold onto it for you."); return; }
  const inventory = player.getInventory();
  const slot = inventory.getItems().findIndex((item) => item?.getId() === axe.id);
  const item = slot >= 0 ? inventory.getItems()[slot] : player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT];
  const saved = { id: item.getId(), meta: core.Item.cloneMeta(item.getMeta()) };
  if (slot >= 0) inventory.deleteAtSlot(slot);
  else {
    player.getEquipment().deleteAtSlot(core.Equipment.WEAPON_SLOT);
    player.getEquipment().refreshItems();
    core.WeaponInterfaceManager.assign(player);
    player.getUpdateFlag().flag(core.Flag.APPEARANCE);
    api.emitCustomEvent("equipment:changed", { player });
  }
  player.setAttribute(AXE_ATTRIBUTE, saved);
  speak(player, npc, "I'll hold onto that axe for you.");
}

function dialogueCondition(event) {
  if (!ASSISTANTS.includes(event.definition?.getName())) return;
  const match = event.text?.match(/(?:has |With )(\d+)-(\d+) Woodcutting:/i);
  if (match) return level(event.player) >= Number(match[1]) && level(event.player) <= Number(match[2]);
}

/** canoes:stored-axe { player, stored }: whether the player has an axe stored with a canoe station assistant. */
function answerStoredAxe(request) {
  if (request?.player) request.stored = !!request.player.getAttribute(AXE_ATTRIBUTE)?.id;
}

function attach(pluginApi) {
  core = pluginApi.core;
  api = pluginApi;
  scenes = createQuestScenes(api, { onEnd: sceneEnded });
  api.persistAttribute(AXE_ATTRIBUTE, null);
  api.persistAttribute(RETURN_ATTRIBUTE, null, { boundToPlace: true });
  api.onObjectInteraction("Canoe Station", { "Chop-down": chop, "Shape-Canoe": shape, "Float Log": float, "Float Canoe": float, "Paddle Log": paddle, "Paddle Canoe": paddle });
  api.onNpcsInteraction(ASSISTANTS, { "Store-axe": storeAxe });
  api.onNpcDialogueCondition(dialogueCondition);
  api.onInterfaceActionClick(select);
  api.onCustomEvent("interface:closed", menuClosed);
  api.onCustomEvent("canoes:stored-axe", answerStoredAxe);
  api.onPlayerLogin(restore);
  api.onPlayerLogout(logout);
}

module.exports = attach;
module.exports._test = { stations, TYPES, RIDES, rideFor, CHOP_DELAY_TICKS, chance, canTravel, stepTowards, chop, shape, carve, float, paddle, select, logout, restore, state, axeFor, storeAxe, answerStoredAxe };
