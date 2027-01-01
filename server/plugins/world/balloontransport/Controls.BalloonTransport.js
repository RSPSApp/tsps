/**
 * The balloon controls: the flight that opens a route from Entrana, as rsprox recording 226/01702
 * plays it (the Crafting Guild, 57 moves) and the Wiki describes it:
 *
 * - Take-off: the logs are paid, zep_if_current_map / screen_dist / balloon_height / sandbags (8)
 *   / logs (10) are set, the first screen's obstacles drawn into zep_interface's 13x20 grid (the
 *   birds, storm creatures and sharks turned to their captured IF_SETANGLE), song 206, the side
 *   tabs closed, the main modal's backdrop set solid black, zep_interface in the main modal and
 *   zep_interface_side beside it.
 * - Every control moves the balloon one column right: sandbags +2 (one sandbag), logs +1 (one
 *   log), relax 0, the rope -1, the red rope -2 - the counters, the height and the column, the
 *   control's sound, the balloon's two parts placed and the whoosh (3246). One move a tick at
 *   most: a second click in the same tick waits for the next (rsprox local enlightened-journey,
 *   rev 242: 111 moves a tick apart over its six flights, two clicks in one tick moved twice).
 * - The balloon fills two cells (its envelope's row and the basket's below); an obstacle in either
 *   crashes it. From column 19 of screens 1 and 2 the next move draws the next screen, at column
 *   1, after clearing every cell's model and angle. It lands from screen 3's column 19 at height
 *   5, the basket on the pad.
 * - Landing: the interfaces close as the screen goes black; a tick later the tabs come back, the
 *   route opens and 2,000 Firemaking XP; three ticks after that "You arrive safely at <place>."
 *   and the landing; the fade back in a tick later.
 * - Over Entrana (screen 1) a bail, or a crash, lands safely there: the controls close on black, a
 *   tick later the player is beside the basket with the tabs back, the fade in and the message box
 *   "You bail, but land safely on Entrana.", whose continue clears the overlay (rev 242 recording
 *   ticks 1653 and 3025, the red rope and a crash). Past Entrana it's a crash (Wiki): the logs are
 *   gone, no XP, the route still shut. A logout mid-flight loses the logs too.
 * - The flight is a cutscene to the client as live runs it: cutscene_status, gravestone_tli_hide
 *   and cutscene_force_sidepanel on at take-off, off as the controls hand back (ticks 1640, 2099).
 * - Enlightened Journey's own flight to Taverley ("balloon-transport:quest-flight") flies the same
 *   controls without opening a route or giving XP; a landing is told to the quest
 *   ("balloon-transport:flight-landed") on the tick a route would open, three before the player is moved, a crash
 *   ("balloon-transport:flight-crashed") as the screen fades back in, and a route's crashSites can
 *   name where each screen's crash comes down.
 * - A death, a teleport or any other move away calls the flight off, at the controls and on every tick of its way down:
 *   the controls, the black screen and the music go and the side tabs come back, wherever the player then is. What the
 *   landing gave a tick after the controls closed (the quest's stage, or the route and its XP) stays given; called off
 *   before that, nothing is. The logs are gone, as after a crash. Ours: no public recording shows one.
 * - While the flight has the player, Escape, world clicks, the run orb and the side tabs do nothing.
 *
 * The routes' screens are plugins/world/data/balloon-routes.json, every one captured: the Crafting
 * Guild's in rsprox 226/01702, Taverley's, the Grand Tree's, Castle Wars' and Varrock's in the
 * rsprox local enlightened-journey recording (rev 242).
 */
const fs = require("fs");
const path = require("path");
const Common = require("./Common.BalloonTransport");
const Storage = require("./Storage.BalloonTransport");
const { question, endQuestion } = require("./Questions.BalloonTransport");
const { taken } = require("../Landing");
const { holdSceneClicks } = require("../../quests/QuestScenes");

const FLIGHT_INTERFACE = "zep_interface";
const SIDE_INTERFACE = "zep_interface_side";
const BALLOON = "zep_interface:zep_if_balloon";
const BASKET = "zep_interface:zep_if_balloon2";
const GRID = (row, col) => `zep_interface:zep_grid_${row}_${col}`;
const MAIN_MODAL = (161 << 16) | 16;
const SIDE_MODAL = (161 << 16) | 74;
const VARBITS = { sandbags: "zep_if_sandbags", logs: "zep_if_logs", dist: "zep_if_screen_dist", height: "zep_if_balloon_height", map: "zep_if_current_map" };
const CONTROLS = {
  zep_btn_sandbags: { rise: 2, uses: "sandbags", sound: 3249 },
  zep_btn_logs: { rise: 1, uses: "logs", sound: 3251 },
  zep_btn_relax: { rise: 0, sound: 3242 },
  zep_btn_tug: { rise: -1, sound: 3241 },
  zep_btn_tug_emerg: { rise: -2, sound: 3239 },
};
const BAIL = "zep_btn_close";
/**
 * toplevel_mainmodal_background (917) with (0, 0): the backdrop behind the main modal, solid black. Live runs it just
 * before zep_interface opens, at every take-off (rev 242 recording ticks 1640, 2001, 2995, 3045, 3355, 3519, 3696);
 * the open's toplevel_resize draws the backdrop from the varcs it sets. Without it the world showed round the controls
 * (issue 6636). The bank sets its own (-1, -2) back, as live does.
 */
const MAINMODAL_BACKGROUND_SCRIPT = 917;
const MAINMODAL_BACKGROUND = [0, 0];
const MOVE_SOUND = 3246;
const FLIGHT_SONG = 206;
const GNOME_VILLAGE_2 = 101;
const BUSY = "busy";
const landingMusic = new WeakSet();
const START = { sandbags: 8, logs: 10 };
const ROWS = 13;
const OBSTACLE_ROWS = 11;
const COLUMNS = 20;
const LAST_COLUMN = COLUMNS - 1;
const PAD_HEIGHT = 5;
/** Calibrated: the cloud ceiling covers rows 11-12; nothing flies lower than the ground strip. */
const MAX_HEIGHT = 10;
const MIN_HEIGHT = 2;
const MOVE_TICKS = 1;
const EMPTY_MODEL = 65535;
/** The grid cells' angle x, angle y and zoom in the cache, which a screen change puts back. */
const DEFAULT_ANGLE = [0, 0, 2576];
const MINIMAP_STATE = "minimap_state";
const MINIMAP_OFF = 2;
/** Set with the minimap at take-off and cleared with it (rev 242 recording ticks 1640, 1654, 2099). */
const CUTSCENE_VARBITS = ["cutscene_status", "gravestone_tli_hide", "cutscene_force_sidepanel"];
/** The side tabs the flight closes (combat to magic, settings, emotes); friends, account and music stay. */
const COMBAT_TAB = { slot: 76, index: 0, group: 593 };
const PRAYER_TAB = { slot: 81, index: 5, group: 541 };
const MAGIC_TAB = { slot: 82, index: 6 };
const CLOSED_TABS = [
  { slot: 77, group: 320 },
  { slot: 78, group: 629 },
  { slot: 79, group: 149 },
  { slot: 80, group: 387 },
  { slot: 87, group: 116 },
  { slot: 88, group: 216 },
];
/** The groups whose clicks wait while a flight has the player: every side tab it closes, the quest list and the spellbooks. */
const QUEST_LIST = 399;
const SPELLBOOK = 218;
const HELD_GROUPS = new Set([COMBAT_TAB.group, PRAYER_TAB.group, SPELLBOOK, QUEST_LIST, ...CLOSED_TABS.map(({ group }) => group)]);
/** The option Examine arrives as. */
const EXAMINE_OP = 10;
const SUCCESS = { closeAt: 0, routeAt: 1, landAt: 4, fadeInAt: 5, overlayAt: 8 };
const BLACK_OUT = [0, 0, 0, 0, 0];
const FADE_IN = [0, 0, 0, 255, 50];

let routes = null;
/** Players at the controls -> their flight. */
const flights = new Map();
/** Players with the Entrana bail box up -> the fade overlay it left mounted, which its continue or an Escape clears. */
const bailBoxes = new Map();
/** Delayed quest launches are invalidated by logout, even if the same player reconnects. */
const pendingQuestFlights = new Map();

function data() {
  routes ??= JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "balloon-routes.json"), "utf8"));
  return routes;
}

function hasRoute(station) {
  return Boolean(data().routes[station?.key]);
}

function inFlight(player) {
  return flights.has(player);
}

function cache() {
  return Common.core.CacheDefinitions;
}

function component(name) {
  return cache().getComponentId(name);
}

function setVarbit(player, name, value) {
  const id = cache().getVarbitId(name);
  if (id != null) player.getPacketSender().sendVarbit(id, value);
}

function place(player, flight) {
  const sender = player.getPacketSender();
  const x = 13 + 24 * flight.dist;
  const y = 296 - 24 * flight.height;
  sender.sendInterfacePosition(component(BALLOON), x, y);
  sender.sendInterfacePosition(component(BASKET), x, y + 24);
}

/**
 * A screen's cells: each model, the animated ones' camera angle (IF_SETANGLE), then their animation. A cell's own
 * angle (its fifth entry) replaces its model's: the Grand Tree's second screen turns one bat (rsprox local
 * enlightened-journey tick 3075).
 */
function drawScreen(player, cells) {
  const sender = player.getPacketSender();
  const angles = data().angles;
  for (const [row, col, model, anim, own] of cells) {
    const uid = component(GRID(row, col));
    sender.sendInterfaceRawModel(uid, model);
    const angle = own ?? angles[model];
    if (angle) sender.sendInterfaceAngle(uid, ...angle);
    if (anim != null && anim >= 0) sender.sendInterfaceAnimation(uid, anim);
  }
}

/** The next screen wipes the grid row by row: every model, then every cell's angle back to the default. */
function clearScreen(player) {
  const sender = player.getPacketSender();
  for (let row = 0; row < OBSTACLE_ROWS; row++) {
    for (let col = 0; col < COLUMNS; col++) sender.sendInterfaceRawModel(component(GRID(row, col)), EMPTY_MODEL);
  }
  for (let row = 0; row < OBSTACLE_ROWS; row++) {
    for (let col = 0; col < COLUMNS; col++) sender.sendInterfaceAngle(component(GRID(row, col)), ...DEFAULT_ANGLE);
  }
}

function occupied(flight) {
  const cells = flight.route.screens[flight.screen];
  return (row, col) => cells.some(([r, c]) => r === row && c === col);
}

function closeSideTabs(player) {
  const sender = player.getPacketSender();
  for (const { slot } of [COMBAT_TAB, PRAYER_TAB, MAGIC_TAB, ...CLOSED_TABS]) {
    sender.closeSubInterface((161 << 16) | slot);
  }
}

/**
 * Combat, prayer and the spellbook come back by tab index. A re-mount drops the flags the login
 * gave each tab, so every re-mounted content tab gets its login setup again (the inventory's
 * `if_setevents 149:0 0-27` among them); otherwise its item options stop transmitting until a
 * relog. The tab-mounted event lets the plugins that own the other tabs restore their flags too.
 */
function reopenSideTabs(player) {
  const sender = player.getPacketSender();
  sender.sendTabInterface(COMBAT_TAB.index, COMBAT_TAB.group);
  sender.sendTabInterface(PRAYER_TAB.index, PRAYER_TAB.group);
  sender.sendTabInterface(MAGIC_TAB.index, player.getSpellbook().getInterfaceId());
  for (const { slot, group } of CLOSED_TABS) {
    sender.sendTabInterface(slot, group).sendGameframeTabSetup(group);
    Common.api.emitCustomEvent("gameframe:tab-mounted", { player, group });
  }
  player.getInventory().refreshItems();
  player.getEquipment().refreshItems();
}

/**
 * Takes off from Entrana to open `station`'s route (or, with `opensRoute` false, only to fly
 * there); `logs` were checked by the caller. `heldBusy` gives over the busy write the boarding already holds, if it does.
 */
function takeOff(player, station, logs, source, { opensRoute = true, heldBusy } = {}) {
  const route = data().routes[station.key];
  const sender = player.getPacketSender();
  if (!route || inFlight(player) || taken(player) || player.getForceMovement?.()
      || player.getMovementQueue().isMovementBlocked?.() || sender.hasInputPrompt?.()
      || sender.getSubInterfaceAt?.(Common.OVERLAY_ATMOSPHERE_UID)?.groupId != null
      || player.getInterfaceId?.() >= 0 || sender.hasModalInterface?.()) return false;
  if (!Storage.pay(player, station, logs, source)) return false;
  Storage.tellPaid(player, station, source);
  const flight = { station, route, opensRoute, screen: 0, dist: 0, height: route.startHeight, sandbags: START.sandbags, logs: START.logs, queue: [], waiting: 0, done: false };
  flights.set(player, flight);
  setVarbit(player, VARBITS.map, route.maps[0]);
  setVarbit(player, VARBITS.dist, 0);
  setVarbit(player, VARBITS.height, flight.height);
  setVarbit(player, VARBITS.sandbags, flight.sandbags);
  setVarbit(player, VARBITS.logs, flight.logs);
  drawScreen(player, route.screens[0]);
  sender.sendSong(FLIGHT_SONG);
  closeSideTabs(player);
  sender.sendInterfaceScript(MAINMODAL_BACKGROUND_SCRIPT, MAINMODAL_BACKGROUND);
  sender.sendInterface(cache().getInterfaceId(FLIGHT_INTERFACE));
  sender.sendSubInterface(SIDE_MODAL, cache().getInterfaceId(SIDE_INTERFACE), 0);
  flight.main = sender.getSubInterfaceAt?.(MAIN_MODAL);
  flight.side = sender.getSubInterfaceAt?.(SIDE_MODAL);
  flight.opens = sender.getInterruptibleInterfaceOpens?.();
  flight.interfaces = player.getInterfaceOpens?.();
  flight.starts = player.getTeleportStarts?.();
  place(player, flight);
  sender.sendSound(MOVE_SOUND, 1, 0);
  setVarbit(player, MINIMAP_STATE, MINIMAP_OFF);
  flight.minimap = sender.getMinimapStateWrites?.();
  for (const name of CUTSCENE_VARBITS) setVarbit(player, name, 1);
  hold(player, flight);
  if (opensRoute) {
    flight.busyWrite = heldBusy?.();
    flight.busy = flight.busyWrite !== undefined;
    beginBusy(player, flight);
  }
  flight.serial = player.getTeleportSerial?.();
  tickLoop(player, flight);
  return true;
}

/**
 * The flight's own clock, until it is over. At the controls one move a tick at most, clicks queued (the recordings'
 * cadence); after them its `steps`, by ticks since the controls closed. Each tick first makes sure the player is still in it.
 */
function tickLoop(player, flight) {
  const { Task, TaskManager } = Common.core;
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(1, null, false);
    }

    execute() {
      if (flights.get(player) !== flight) return this.stop();
      if (!aboard(player, flight)) return callOff(player, flight);
      if (flight.done) return flight.steps[++flight.age]?.();
      if (flight.waiting > 0) flight.waiting--;
      if (flight.waiting === 0 && flight.queue.length) move(player, flight, flight.queue.shift());
    }
  })());
}

function move(player, flight, name) {
  const control = CONTROLS[name];
  if (!control) return;
  if (control.uses && flight[control.uses] <= 0) return;
  const sender = player.getPacketSender();
  if (control.uses) {
    flight[control.uses]--;
    setVarbit(player, VARBITS[control.uses], flight[control.uses]);
  }
  if (control.rise) {
    flight.height += control.rise;
    setVarbit(player, VARBITS.height, flight.height);
  }
  let redraw = false;
  if (flight.dist === LAST_COLUMN && flight.screen < flight.route.screens.length - 1) {
    flight.screen++;
    flight.dist = 1;
    setVarbit(player, VARBITS.map, flight.route.maps[flight.screen]);
    redraw = true;
  } else {
    flight.dist++;
  }
  setVarbit(player, VARBITS.dist, flight.dist);
  sender.sendSound(control.sound, 1, 0);
  if (redraw) {
    clearScreen(player);
    place(player, flight);
    drawScreen(player, flight.route.screens[flight.screen]);
  }
  place(player, flight);
  sender.sendSound(MOVE_SOUND, 1, 0);
  flight.waiting = MOVE_TICKS;
  judge(player, flight);
}

/** After a move: a crash, the landing, or flying on. */
function judge(player, flight) {
  const blocked = occupied(flight);
  const lastScreen = flight.screen === flight.route.screens.length - 1;
  const out = flight.height > MAX_HEIGHT || flight.height < MIN_HEIGHT;
  if (out || blocked(flight.height, flight.dist) || blocked(flight.height - 1, flight.dist)) return crash(player, flight);
  if (lastScreen && flight.dist === LAST_COLUMN) {
    if (flight.height === PAD_HEIGHT) return land(player, flight);
    return crash(player, flight);
  }
  if (lastScreen && flight.dist > LAST_COLUMN) crash(player, flight);
}

// cec4b21f t1713-1721: busy ends with the controls, then returns from unlock to overlay close.
// Never clear or reclaim a later write, even if it wrote the same value.
function beginBusy(player, flight) {
  const sender = player.getPacketSender();
  if (sender.getBusyWrites?.() !== flight.busyWrite && flight.busyWrite !== undefined) return;
  if (sender.getVarbit?.(cache().getVarbitId(BUSY))) return;
  setVarbit(player, BUSY, 1);
  flight.busyWrite = sender.getBusyWrites?.();
  flight.busy = true;
}

function endBusy(player, flight, closingControls = false) {
  if (!flight.busy) return;
  flight.busy = false;
  const sender = player.getPacketSender(), write = flight.busyWrite;
  function clear() {
    if (sender.getBusyWrites?.() !== write) return;
    // A teleport or obstacle can take movement without ever writing busy.
    if (!closingControls && player.isRegistered() &&
        (player.isTeleportingReturn?.() || player.getMovementQueue().isMovementBlocked?.())) {
      return Common.later(1, clear);
    }
    setVarbit(player, BUSY, 0);
    flight.busyWrite = sender.getBusyWrites?.();
  }
  clear();
}

// Repeat only the recorded track if area music actually selects it on this tick.
// The area picker remains responsible for alternate songs, Shuffle and Single.
function landingSong({ player, trackId }) {
  if (!landingMusic.delete(player) || trackId !== GNOME_VILLAGE_2) return;
  const { Music } = Common.core;
  if ((player.getAudioSettings?.()?.[Music.MODE_VARP] ?? Music.AREA_MODE) === Music.AREA_MODE
      && player.getSession().getCurrentMusicTrack() === trackId) player.getPacketSender().sendSong(trackId);
}

function closeControls(player, flight) {
  const sender = player.getPacketSender();
  const main = sender.getSubInterfaceAt?.(MAIN_MODAL);
  if (flight.main) sender.closeSubInterfaceMount(flight.main);
  if (flight.side) sender.closeSubInterfaceMount(flight.side);
  if ((!main || main === flight.main || main.groupId !== cache().getInterfaceId(FLIGHT_INTERFACE))
      && (!player.getInterfaceId || player.getInterfaceId() === cache().getInterfaceId(FLIGHT_INTERFACE))
      && player.getInterfaceOpens?.() === flight.interfaces) player.setInterfaceId(-1);
}

/**
 * The controls are done, but the flight stays the player's until its last step: no other flight starts meanwhile.
 * `steps`: what happens how many ticks after this one.
 */
function comeDown(player, flight, steps) {
  flight.done = true;
  flight.age = 0;
  flight.steps = steps;
  endBusy(player, flight, true);
  closeControls(player, flight);
  fade(player, flight, BLACK_OUT);
}

/** The flight's fade, remembered so that only this one is ever closed: a later trip's own is left alone. */
function fade(player, flight, args) {
  // interface:opened runs inside the mount. Retire the old fade before replacing it ourselves.
  flight.overlay = null;
  flight.overlay = Common.fade(player, args);
}

function closeOverlay(player, overlay) {
  if (overlay) player.getPacketSender().closeSubInterfaceMount(overlay);
}

/** Whether the player is still where the flight has them. */
function ownHold(player, flight) {
  return player.getMovementQueue().getBlockMovementGeneration?.() === flight.hold;
}

function aboard(player, flight, logout = false) {
  const sender = player.getPacketSender();
  if ((!logout && !player.isRegistered()) || taken(player) || player.getForceMovement?.()
      || player.getTeleportSerial?.() !== flight.serial || player.getTeleportStarts?.() !== flight.starts
      || player.getInterfaceOpens?.() !== flight.interfaces || sender.getInterruptibleInterfaceOpens?.() !== flight.opens
      || sender.hasInputPrompt?.()) return false;
  // Logout hooks can already have unblocked movement. A newer active hold still wins.
  if (!ownHold(player, flight) && (!logout || player.getMovementQueue().isMovementBlocked())) return false;
  const overlay = sender.getSubInterfaceAt?.(Common.OVERLAY_ATMOSPHERE_UID);
  if (overlay?.groupId != null && overlay !== flight.overlay) return false;
  if (flight.done) return logout || overlay === flight.overlay;
  return sender.getSubInterfaceAt?.(MAIN_MODAL) === flight.main && sender.getSubInterfaceAt?.(SIDE_MODAL) === flight.side
    && (!player.getInterfaceId || player.getInterfaceId() === cache().getInterfaceId(FLIGHT_INTERFACE));
}

/** The flight's own move. */
function setDown(player, flight, tile) {
  player.moveTo(Common.tile(tile));
  flight.serial = player.getTeleportSerial?.();
}

/** The flight is over: the player may fly again. */
function finish(player, flight) {
  if (flights.get(player) === flight) flights.delete(player);
}

function hold(player, flight) {
  const movement = player.getMovementQueue();
  movement.reset();
  movement.setBlockMovement(true);
  flight.held = true;
  flight.hold = movement.getBlockMovementGeneration?.();
}

/** The player may move again. A death, a teleport or whoever else has taken hold of them since lets go in its own time. */
function release(player, flight) {
  if (!flight.held) return;
  flight.held = false;
  const movement = player.getMovementQueue();
  if (ownHold(player, flight)) movement.setBlockMovement(false);
  flight.hold = movement.getBlockMovementGeneration?.();
}

/** The minimap and the side tabs come back. */
function restoreScreen(player, flight, logout = false) {
  if (flight.restored) return;
  flight.restored = true;
  if (!logout) reopenSideTabs(player);
  if (flight.minimap === player.getPacketSender().getMinimapStateWrites?.()) setVarbit(player, MINIMAP_STATE, 0);
  for (const name of CUTSCENE_VARBITS) setVarbit(player, name, 0);
}

/** While true the flight's song plays on, whatever area the player stands in. */
function holdMusic(player, held) {
  player.setAttribute(Common.core.PlayerSession.MUSIC_HOLD_ATTRIBUTE, held);
}

// Release at mount time, before the next scene can claim music after mounting its fade.
// A later tick cannot distinguish two writes of true to the shared attribute.
function overlayOpened({ player, targetUid }) {
  if (targetUid !== Common.OVERLAY_ATMOSPHERE_UID) return;
  const flight = flights.get(player);
  if (!flight?.music || !flight.overlay) return;
  flight.music = false;
  holdMusic(player, false);
}

/** Something else has the player: the flight lets go of them on this tick. What a landing has given stays given. */
function callOff(player, flight, logout = false) {
  finish(player, flight);
  if (!flight.done) closeControls(player, flight);
  else closeOverlay(player, flight.overlay);
  restoreScreen(player, flight, logout);
  release(player, flight);
  endBusy(player, flight);
  if (flight.music) holdMusic(player, false);
}

/** What the landing gives: the route with its 2,000 Firemaking XP, or the quest's own stage. */
function give(player, { opensRoute, station }) {
  if (!opensRoute) return Common.api.emitCustomEvent("balloon-transport:flight-landed", { player, station: station.key });
  Common.openRoute(player, station);
  player.getSkillManager().addExperience(Common.core.Skill.FIREMAKING, Common.data.unlockXp, true);
}

/**
 * The captured landing: black; at T+1 the side tabs, and the route or the quest's stage; the arrival at T+4, the fade
 * back at T+5. As its overlay closes the area's music starts and the player may move (rsprox bcc1c3e9 tick 2695, where
 * `busy` ends too, 55eb9510 tick 2198, 0dd7e0e5 tick 1647, 077a870d tick 12086, ff1f4e0f tick 7366).
 */
function land(player, flight) {
  const { station } = flight;
  const open = (logout = false) => {
    if (flight.opened) return;
    flight.opened = true;
    restoreScreen(player, flight, logout);
    if (flight.opensRoute && !logout) beginBusy(player, flight);
    give(player, flight);
  };
  flight.arrive = (logout = false) => {
    if (flight.arrived) return;
    open(logout);
    flight.arrived = true;
    player.sendMessage(flight.route.arrive);
    setDown(player, flight, station.land);
  };
  flight.music = true;
  holdMusic(player, true);
  comeDown(player, flight, {
    [SUCCESS.routeAt]: () => open(),
    [SUCCESS.landAt]: () => flight.arrive(),
    [SUCCESS.fadeInAt]: () => fade(player, flight, FADE_IN),
    [SUCCESS.overlayAt]: () => {
      holdMusic(player, false);
      closeOverlay(player, flight.overlay);
      release(player, flight);
      endBusy(player, flight);
      if (station.key === "gnome") {
        landingMusic.add(player);
        Common.later(1, () => landingMusic.delete(player));
      }
      finish(player, flight);
    },
  });
}

/** Set down without having landed: the tile, the side tabs and the player's own steps back. */
function arriveAt(player, flight, site) {
  flight.arrive = (logout = false) => {
    if (flight.arrived) return;
    flight.arrived = true;
    restoreScreen(player, flight, logout);
    release(player, flight);
    setDown(player, flight, data().crashSites[site]);
  };
}

/** Coming down off the route (Wiki): the logs are gone, nothing opens. */
function crashAt(player, flight, site) {
  arriveAt(player, flight, site);
  comeDown(player, flight, {
    [SUCCESS.routeAt]: () => flight.arrive(),
    // Told as the screen fades back in: a conversation started on the teleport's tick is cleared.
    [SUCCESS.landAt]: () => {
      fade(player, flight, FADE_IN);
      Common.api.emitCustomEvent("balloon-transport:flight-crashed", { player, station: flight.station.key, screen: flight.screen, site });
    },
    [SUCCESS.overlayAt]: () => {
      closeOverlay(player, flight.overlay);
      finish(player, flight);
    },
  });
  player.sendMessage(CRASHED);
}

/**
 * Over Entrana (the first screen) a bail or a crash sets the player down beside the basket as recorded: black at once,
 * a tick later the tile, the tabs, the fade in and the message box, its continue clearing the overlay.
 */
function landOnEntrana(player, flight) {
  arriveAt(player, flight, "entrana");
  comeDown(player, flight, {
    [SUCCESS.routeAt]: () => {
      flight.arrive();
      fade(player, flight, FADE_IN);
      finish(player, flight);
      bailBoxes.set(player, flight.overlay);
      messageBox(player, BAILED, () => clearBailBox(player));
      watchBailBox(player, player.getDialogueManager().getCurrent?.());
    },
  });
}

function clearBailBox(player) {
  const overlay = bailBoxes.get(player);
  bailBoxes.delete(player);
  closeOverlay(player, overlay);
}

/** The box can also go without its continue or Escape (the run orb), or its reader (a teleport, a death): the overlay goes too. */
function watchBailBox(player, box, serial = player.getTeleportSerial?.(), overlay = bailBoxes.get(player)) {
  if (!box) return;
  Common.later(1, () => {
    if (!bailBoxes.has(player) || bailBoxes.get(player) !== overlay || !player.isRegistered()) return;
    const reading = player.getDialogueManager().getCurrent() === box && !taken(player) && player.getTeleportSerial?.() === serial;
    if (reading) watchBailBox(player, box, serial);
    else clearBailBox(player);
  });
}

function messageBox(player, text, then) {
  const { ActionDialogue, DialogueChainBuilder, StatementDialogue } = Common.core;
  const chain = new DialogueChainBuilder();
  chain.add(new StatementDialogue(0, text));
  chain.add(new ActionDialogue(1, { execute: () => {
    // Nothing follows the box: the chat closes with it.
    endQuestion(player);
    then();
  } }));
  const manager = player.getDialogueManager();
  if (manager.getOwner) question(player, (owner) => manager.startDialogues(chain, owner));
  else manager.startDialogues(chain);
}

/** Down on Entrana from the first screen, else the route's crash site (per screen where given). */
function crash(player, flight) {
  const { route, screen } = flight;
  if (screen === 0) return landOnEntrana(player, flight);
  crashAt(player, flight, route.crashSites?.[screen] ?? route.crashSite);
}


const CRASHED = "The balloon crashes.";
const BAILED = "You bail, but land safely on Entrana.";

function controlClick(event) {
  const buttonId = Number(event.buttonId ?? 0);
  const group = event.groupId ?? (buttonId >>> 16);
  if (group !== cache().getInterfaceId(SIDE_INTERFACE)) return;
  const flight = flights.get(event.player);
  if (!flight || flight.done || !aboard(event.player, flight)) return;
  if (event.clickedMount !== undefined && event.clickedMount !== (flight.side ?? null)) return;
  const child = event.childId ?? (buttonId & 0xffff);
  const name = [...Object.keys(CONTROLS), BAIL].find((button) => (component(`${SIDE_INTERFACE}:${button}`) & 0xffff) === child);
  if (!name) return;
  event.handled = true;
  if (name === BAIL) return crash(event.player, flight); // over Entrana it lands safely; past it the balloon crashes
  flight.queue.push(name);
  if (flight.waiting === 0) move(event.player, flight, flight.queue.shift());
}

/**
 * Logging out at the controls loses the logs (Wiki); the player was never moved off Entrana. On
 * the way down they're set down at once, so the save is where the flight was taking them, unless a death or a teleport
 * has them.
 */
function logout({ player }) {
  pendingQuestFlights.delete(player);
  clearBailBox(player);
  const flight = flights.get(player);
  if (!flight) return;
  if (flight.done && aboard(player, flight, true)) flight.arrive(true);
  callOff(player, flight, true);
}

/**
 * Enlightened Journey's flight ({ player, station, logs, source }): the quest checked the logs and
 * tinderbox; they are paid from `source`, or the other place if it hasn't enough. Its conversation
 * closes the main interface as it ends, so the balloon takes off the tick after.
 */
function questFlight({ player, station: key, logs, source, canStart }) {
  const station = Common.data.stations.find((entry) => entry.key === key);
  if (!station || !Number.isInteger(logs) || logs <= 0 ||
      ![Storage.STORAGE, Storage.INVENTORY].includes(source) || inFlight(player)) return;
  const other = source === Storage.STORAGE ? Storage.INVENTORY : Storage.STORAGE;
  const options = { opensRoute: false };
  const attempt = {};
  pendingQuestFlights.set(player, attempt);
  Common.later(1, () => {
    if (pendingQuestFlights.get(player) !== attempt) return;
    pendingQuestFlights.delete(player);
    if (player.isRegistered() && !taken(player) && (!canStart || canStart())) {
      takeOff(player, station, logs, source, options) || takeOff(player, station, logs, other, options);
    }
  });
}

/** A server stop saves everyone without a logout: the flights end as for one. */
function landEveryone() {
  pendingQuestFlights.clear();
  for (const player of bailBoxes.keys()) clearBailBox(player);
  for (const [player, flight] of flights) {
    if (flight.done && aboard(player, flight)) flight.arrive();
    callOff(player, flight);
  }
}

/**
 * From take-off until the landing's overlay closes (live: `busy`), or a crash has set the player down. Closing zep_interface
 * at the controls would leave them held with the flight still on, and a talk begun on Entrana would follow them. Ours: no
 * public recording tries a click meanwhile.
 */
function isHeld(player) {
  const flight = flights.get(player);
  return flight?.held === true && aboard(player, flight);
}

/** The side tabs wait too, those that close no chat among them. The controls' own side panel is the flight's. */
function holdTabs(event) {
  const { type, groupId, buttonNum } = event.packet ?? {};
  if (type === "widget_action" && buttonNum !== EXAMINE_OP && HELD_GROUPS.has(groupId) && isHeld(event.player)) event.handled = true;
}

/** A bail box's Escape or walk clears the fade it left mounted. */
function leaveBailBox({ player }) {
  if (!isHeld(player)) clearBailBox(player);
}

function attach(api) {
  holdSceneClicks(api, isHeld);
  api.onCustomEvent("interface:opened", overlayOpened);
  api.onCustomEvent("audio:play-song", landingSong);
  api.onCustomEvent("player:widget-action", holdTabs);
  api.onCustomEvent("interface:close", leaveBailBox);
  api.onCustomEvent("player:world-input", leaveBailBox);
  api.onInterfaceActionClick(controlClick);
  api.onPlayerLogout(logout);
  api.onServerShutdown(landEveryone);
  api.onCustomEvent("balloon-transport:quest-flight", questFlight);
}

module.exports = { attach, takeOff, controlClick, logout, landEveryone, questFlight, inFlight, hasRoute, data, CONTROLS, ROWS, COLUMNS };
