/**
 * Fossil Island's Magic Mushtrees (the Mycelium Transportation System;
 * https://oldschool.runescape.wiki/w/Mycelium_Transportation_System; docs/spirit-trees.md), as
 * live OSRS plays them (rsprox.com rev 242-243 normal worlds, e.g. 80a08834 t9966-9977,
 * fbaa54ea t1052-1063, 832babad t1346-1356):
 *
 * - Use opens fossil_mushtrees (608) in the main modal, with each discovered tree's name written
 *   in ("<col=8f8f8f>2.</col> Verdant Valley", "<col=8f8f8f>4.</col> Mushroom Meadow") and each
 *   undiscovered tree written as "<col=8f8f8f>N.</col> Not yet found". One tick later varbit
 *   busy (12393) becomes 1 while the menu stays open. Its buttons (608:4, 8, 12, 16) come back
 *   as pause buttons.
 * - Choosing one: the player faces the mushtree, crawls in (animation 844, sound 2266), chat
 *   input restores (2158), fade_overlay:message (174:4) clears, the screen fades out and the
 *   interface closes (busy stays 1); three ticks later they come out of that mushtree with
 *   animation -1. The server clears busy, resets animation and fades in at crawl +4, then
 *   closes its overlay at +6. Live also shows +5/+7 and +6/+8. The cause is unknown.
 * - The mushtree they're at: "You are already at that Magic Mushtree."
 *
 * Discovery (Wiki: "they must be discovered by walking to their locations. After attempting to
 * use them, the location will be unlocked."): using a mushtree unlocks it, saved per player; one
 * not yet used shows "Not yet found" and can't be travelled to (the refusal's wording is
 * calibrated: no public recording clicks an undiscovered button).
 */
const fs = require("fs");
const path = require("path");
const { maySetOff, tileOf } = require("./LastClick");
const { died } = require("./Landing");
const { sceneLayers } = require("./AtmosphereOverlay");

const INTERFACE = 608;
const BANK_INTERFACE_ID = 12;
const BUSY_VARBIT = 12393;
const MENU_ATTRIBUTE = "magic-mushtrees:from";
/** The mushtrees the player has used, one bit per tree in data order. */
const DISCOVERED_ATTRIBUTE = "magic-mushtrees:discovered";
/** The name components and buttons, one per tree in data order. */
const NAME_COMPONENTS = [5, 9, 13, 17];
const BUTTONS = [4, 8, 12, 16];
const MAIN_MODAL = (161 << 16) | 16;
const CHATBOX_MODAL = (162 << 16) | 568;
const SCRIPT_MAINMODAL_OPEN = 2524;
/** chatdefault_restoreinput: the chatbox's input back after the menu, as the game sends it. */
const SCRIPT_RESTORE_INPUT = 2158;
const OVERLAY_ATMOSPHERE_UID = (161 << 16) | 1;
const HP_HUD_UID = (161 << 16) | 2;
const FADE_OVERLAY = 174;
const FADE_OVERLAY_MESSAGE = (FADE_OVERLAY << 16) | 4;
const FADE_SCRIPT = 948;
const FADE_CYCLES = 50;
const CRAWL_ANIMATION = 844;
const CRAWL_SOUND = 2266;
const MOVE_TICKS = 3;
const FADE_IN_TICKS = 4;
const CLOSE_OVERLAY_TICKS = 6;
const ALREADY_THERE = "You are already at that Magic Mushtree.";
const UNDISCOVERED_LABEL = "Not yet found";
/** Calibrated: no public recording clicks an undiscovered button. */
const UNDISCOVERED = "You haven't discovered that Magic Mushtree yet.";

/** Open menu sessions keyed by player: { from, fromTile, mount }. */
const openMenus = new WeakMap();
/** Players with an open mushtree menu, for safe iteration on server shutdown. */
const openMenuPlayers = new Set();
/** Active crawls keyed by player: { task }. */
const activeCrawls = new Map();
/** The write that claimed busy (12393). Even another write of 1 transfers ownership. */
const busyHeld = new WeakMap();
/** A close can precede TeleportHandler claiming busy in the same call stack. */
const pendingReleases = new Map();
/** Watch the menu for prompts even after the initial busy write. */
const menuBusyTasks = new WeakMap();

let core = null;
let mushtrees = [];
let api = null;

function loadMushtrees() {
  const file = path.join(__dirname, "data", "magic-mushtrees.json");
  return JSON.parse(fs.readFileSync(file, "utf8")).mushtrees;
}

/** The index of the mushtree at a location, or -1. */
function mushtreeAt(location) {
  return mushtrees.findIndex(({ tree }) => tree[2] === location.getZ()
    && tree[0] === location.getX() && tree[1] === location.getY());
}

function anotherBusyHolder(player) {
  const sender = player.getPacketSender?.();
  return sender?.isBusyModal?.() === true
    || player.getInterfaceId?.() === BANK_INTERFACE_ID
    || (core?.PlayerStatus && player.getStatus?.() === core.PlayerStatus.BANKING)
    || player.isTeleportingReturn?.() === true;
}

function deferRelease(player) {
  if (!busyHeld.has(player)) return;
  const { Task, TaskManager } = core;
  const task = new (class extends Task {
    constructor() { super(1, player, false); }
    execute() {
      this.stop();
      if (pendingReleases.get(player) === this) clearBusy(player);
    }
  })();
  pendingReleases.set(player, task);
  TaskManager.submit(task);
}

function setBusy(player) {
  pendingReleases.delete(player);
  if (busyHeld.has(player) || anotherBusyHolder(player)) return;
  const sender = player.getPacketSender();
  sender.sendVarbit(BUSY_VARBIT, 1);
  busyHeld.set(player, sender.getBusyWrites?.());
}

function clearBusy(player) {
  pendingReleases.delete(player);
  if (!busyHeld.has(player)) return;
  const write = busyHeld.get(player);
  busyHeld.delete(player);
  if (!player.isRegistered?.() || anotherBusyHolder(player)) return;
  const sender = player.getPacketSender();
  if (sender.getBusyWrites?.() === write) sender.sendVarbit(BUSY_VARBIT, 0);
}

function cancelMenuBusyTask(player) {
  const task = menuBusyTasks.get(player);
  if (!task) return;
  menuBusyTasks.delete(player);
  task.stop();
}

function dropMenu(player, { keepBusy = false } = {}) {
  cancelMenuBusyTask(player);
  openMenus.delete(player);
  openMenuPlayers.delete(player);
  player.setAttribute(MENU_ATTRIBUTE, null);
  if (!keepBusy) clearBusy(player);
}

// A short forced step or movement hold can begin and end between two packets.
const forceGeneration = player => player.getForceMovementGeneration?.() ?? 0;
const blockGeneration = player => player.getMovementQueue?.()?.getBlockMovementGeneration?.() ?? 0;
const unavailable = player => player.isLeavingWorld?.() || player.isForceMoving?.()
  || player.getForceMovement?.() != null;
const blocked = player => unavailable(player) || player.getMovementQueue?.()?.isMovementBlocked?.();

function menuStillActive(player, session) {
  if (!session || openMenus.get(player) !== session) return false;
  if (blocked(player) || session.force !== forceGeneration(player) || session.block !== blockGeneration(player)) return false;
  if (player.getInterfaceId?.() !== INTERFACE) return false;
  const sender = player.getPacketSender?.();
  if (sender?.getInterruptibleInterfaceOpens?.() !== session.opens) return false;
  if (session.mount && sender?.getSubInterfaceAt?.(MAIN_MODAL) !== session.mount) return false;
  if (player.getCreationMenu?.() != null) return false;
  if (player.getEnteredAmountAction?.() != null || player.getEnteredSyntaxAction?.() != null) return false;
  if (player.getDialogueManager?.()?.isActive?.() === true) return false;
  const chatbox = sender?.getChatboxGroupId?.();
  if (Number.isInteger(chatbox) && chatbox >= 0) return false;
  return true;
}

function closeOwnMenu(player, session, { keepBusy = false, restoreInput = true } = {}) {
  if (!session || openMenus.get(player) !== session) return;
  const sender = player.getPacketSender();
  const stillMounted = session.mount ? sender.getSubInterfaceAt(MAIN_MODAL) === session.mount
    : player.getInterfaceId?.() === INTERFACE;
  dropMenu(player, { keepBusy });
  if (player.getInterfaceId?.() === INTERFACE) player.setInterfaceId(-1);
  if (!stillMounted) return;
  if (restoreInput) sender.sendInterfaceScript(SCRIPT_RESTORE_INPUT);
  if (session.mount) sender.closeSubInterfaceMount(session.mount);
  else sender.closeSubInterface(MAIN_MODAL);
}

function scheduleMenuBusy(player, session) {
  cancelMenuBusyTask(player);
  const { Task, TaskManager } = core;
  const task = new (class extends Task {
    constructor() { super(1, player, false); }
    execute() {
      if (openMenus.get(player) !== session) return this.stop();
      if (!player.isRegistered?.()) return dropMenu(player);
      if (!menuStillActive(player, session)) return closeOwnMenu(player, session, { restoreInput: false });
      setBusy(player);
    }
  })();
  menuBusyTasks.set(player, task);
  TaskManager.submit(task);
}

function fade(player, out, hud) {
  const sender = player.getPacketSender();
  const args = out ? [0, 255, 0, 0, FADE_CYCLES] : [0, 0, 0, 255, FADE_CYCLES];
  sender.sendString("", FADE_OVERLAY_MESSAGE);
  const mount = sender.mountSubInterface(OVERLAY_ATMOSPHERE_UID, FADE_OVERLAY, 1, { postScripts: [{ scriptId: FADE_SCRIPT, args }] });
  if (sender.getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID) !== mount) return mount;
  // Login supplies 303. Never reset a replacement slot or a HUD shown between fades.
  if (!sender.getSubInterfaceAt(HP_HUD_UID) && (out || hud.generation != null)) {
    api.emitCustomEvent("boss-hud:reset", { player, scope: hud });
  }
  return mount;
}

function discovered(player, index) {
  return ((Number(player.getAttribute(DISCOVERED_ATTRIBUTE)) || 0) & (1 << index)) !== 0;
}

function discover(player, index) {
  if (index < 0) return;
  const bits = (Number(player.getAttribute(DISCOVERED_ATTRIBUTE)) || 0) | (1 << index);
  player.setAttribute(DISCOVERED_ATTRIBUTE, bits);
  // `all`: every tree discovered (the league's "Fully Unlock the Mycelium Transportation System").
  api?.emitCustomEvent("magic-mushtrees:discovered", { player, index, all: bits === (1 << mushtrees.length) - 1 });
}

function useMushtree(event) {
  const { player, object } = event;
  if (activeCrawls.has(player) || blocked(player)) return;
  if (died(player) || (player.getHitpoints?.() ?? 1) <= 0 || player.isTeleportingReturn?.() === true) return;
  const sender = player.getPacketSender();
  const here = mushtreeAt(object.getLocation());
  if (here < 0) return;
  // At Use the recorded target is sized (80a08834 t9967). PlayerSession sends
  // an angle, so aim at the footprint centre. The crawl faces the anchor instead.
  const definition = object.getDefinition?.();
  if (definition?.getSizeX() === 2 && definition.getSizeY() === 2) {
    const [x, y, z] = mushtrees[here].tree;
    player.setPositionToFace?.(new core.Location(x + 0.5, y + 0.5, z));
  }
  discover(player, here);
  cancelMenuBusyTask(player);
  player.setAttribute(MENU_ATTRIBUTE, here);
  const fromTile = tileOf(player);
  sender.sendInterfaceScript(SCRIPT_MAINMODAL_OPEN, [-1, -1]);
  player.setInterfaceId(INTERFACE);
  const mount = sender.mountSubInterface(MAIN_MODAL, INTERFACE, 0);
  pendingReleases.delete(player);
  const session = {
    from: here, fromTile, mount, opens: sender.getInterruptibleInterfaceOpens?.(),
    force: forceGeneration(player), block: blockGeneration(player),
  };
  openMenus.set(player, session);
  openMenuPlayers.add(player);
  mushtrees.forEach(({ name }, index) => {
    const label = discovered(player, index) ? name : UNDISCOVERED_LABEL;
    sender.sendString(`<col=8f8f8f>${index + 1}.</col> ${label}`, (INTERFACE << 16) | NAME_COMPONENTS[index]);
  });
  scheduleMenuBusy(player, session);
}

/** The captured crawl: face & fade out, three ticks later move + anim -1, a tick later busy 0 + fade in, two ticks later close overlay. */
function crawlTo(player, fromTree, landing) {
  const { Task, TaskManager, Animation, Location } = core;
  const sender = player.getPacketSender();
  setBusy(player);
  const facing = new Location(...fromTree);
  player.setPositionToFace?.(facing);
  player.performAnimation(new Animation(CRAWL_ANIMATION));
  sender.sendInterfaceScript(SCRIPT_RESTORE_INPUT);
  sender.sendSound(CRAWL_SOUND, 1, 0);
  const layers = sceneLayers(player);
  const hud = {};
  layers.darken(() => fade(player, true, hud));
  const movement = player.getMovementQueue();
  movement.setBlockMovement(true).reset();
  const force = forceGeneration(player);
  const holdGeneration = blockGeneration(player);
  const releaseHold = () => {
    if (blockGeneration(player) === holdGeneration) {
      movement.setBlockMovement(false);
    }
  };
  const startTile = player.getLocation().clone();
  const startArea = player.getPrivateArea?.() ?? null;
  const startSerial = player.getTeleportSerial?.();
  let landed = false;
  let finished = false;
  let landedArea = null;
  let landedSerial = null;
  let tick = 0;

  const takenAway = () => !player.isRegistered?.()
    || died(player)
    || (player.getHitpoints?.() ?? 1) <= 0
    || player.isTeleportingReturn?.() === true
    || unavailable(player)
    || forceGeneration(player) !== force
    || (tick <= FADE_IN_TICKS && blockGeneration(player) !== holdGeneration);

  const interruptedBeforeLanding = () => takenAway()
    || (player.getPrivateArea?.() ?? null) !== startArea
    || (startSerial !== undefined && player.getTeleportSerial?.() !== startSerial)
    || !startTile.equals(player.getLocation());

  const interruptedAfterLanding = () => takenAway()
    || (player.getPrivateArea?.() ?? null) !== landedArea
    || (landedSerial !== undefined && player.getTeleportSerial?.() !== landedSerial);

  const crawl = { task: null };
  const task = new (class extends Task {
    constructor() { super(1, player, false); }
    execute() {
      tick++;
      if (!landed && interruptedBeforeLanding()) {
        this.stop();
        return;
      }
      if (landed && interruptedAfterLanding()) {
        this.stop();
        return;
      }
      if (tick === MOVE_TICKS) {
        player.moveTo(new Location(landing[0], landing[1], landing[2]));
        player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
        if (player.getPositionToFace?.() === facing) player.setPositionToFace(null);
        landed = true;
        landedArea = player.getPrivateArea?.() ?? null;
        landedSerial = player.getTeleportSerial?.();
      }
      if (tick === FADE_IN_TICKS) {
        releaseHold();
        clearBusy(player);
        player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
        layers.lift(() => fade(player, false, hud), true);
      }
      if (tick >= CLOSE_OVERLAY_TICKS) {
        finished = true;
        layers.close();
        this.stop();
      }
    }
    stop() {
      if (activeCrawls.get(player) === crawl) activeCrawls.delete(player);
      releaseHold();
      clearBusy(player);
      if (!finished && player.isRegistered?.()) {
        layers.close();
        if (!landed && !died(player) && (player.getHitpoints?.() ?? 1) > 0 && player.isTeleportingReturn?.() !== true) {
          player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
        }
      }
      super.stop();
    }
  })();
  crawl.task = task;
  activeCrawls.set(player, crawl);
  TaskManager.submit(task);
}

function chooseMushtree(event) {
  const buttonId = Number(event.buttonId ?? 0);
  if ((event.groupId ?? (buttonId >>> 16)) !== INTERFACE) return;
  const index = BUTTONS.indexOf(event.childId ?? (buttonId & 0xffff));
  const { player } = event;
  const session = openMenus.get(player);
  const from = session?.from ?? player.getAttribute(MENU_ATTRIBUTE);
  if (index < 0 || from === null || from === undefined) return;
  event.handled = true;
  if (session?.mount && event.clickedMount !== undefined && event.clickedMount !== session.mount) return;
  if (activeCrawls.has(player)) return;
  if (!menuStillActive(player, session)) {
    closeOwnMenu(player, session, { restoreInput: false });
    return;
  }
  if (!maySetOff(player, { from: session.fromTile, menu: INTERFACE })) {
    closeOwnMenu(player, session);
    return;
  }
  if (index === from) {
    player.sendMessage(ALREADY_THERE);
    return;
  }
  if (!discovered(player, index)) {
    player.sendMessage(UNDISCOVERED);
    return;
  }
  const target = mushtrees[index].landing;
  const allowed = core.TeleportHandler?.destinationAllowed
    ? core.TeleportHandler.destinationAllowed(player, new core.Location(target[0], target[1], target[2]))
    : true;
  if (!allowed || !menuStillActive(player, session)) {
    closeOwnMenu(player, session);
    return;
  }
  crawlTo(player, mushtrees[from]?.tree, target);
  // As captured: the interface closes once the fade has started (restore input was already sent by crawlTo).
  closeOwnMenu(player, session, { keepBusy: true, restoreInput: false });
}

function menuClosed({ player, interfaceId }) {
  if (interfaceId !== INTERFACE) return;
  if (!openMenus.has(player) && player.getAttribute(MENU_ATTRIBUTE) == null) return;
  dropMenu(player, { keepBusy: true });
  // TeleportHandler blocks movement before closing the menu and claims busy afterwards.
  if (player.getMovementQueue().isMovementBlocked()) deferRelease(player);
  else clearBusy(player);
  player.getPacketSender().sendInterfaceScript(SCRIPT_RESTORE_INPUT);
}

function interfaceOpened({ player, groupId, targetUid }) {
  if (!player || !openMenus.has(player)) return;
  if ((targetUid === MAIN_MODAL && groupId !== INTERFACE) || targetUid === CHATBOX_MODAL) {
    closeOwnMenu(player, openMenus.get(player), { restoreInput: false });
  }
}

function playerLoggedOut({ player }) {
  if (!player) return;
  dropMenu(player);
  const crawl = activeCrawls.get(player);
  if (crawl) crawl.task.stop();
}

/** Called-off shutdown safe: release every open menu and active crawl without stranding the player. */
function settleOnShutdown() {
  for (const player of pendingReleases.keys()) clearBusy(player);
  for (const player of [...openMenuPlayers]) {
    const session = openMenus.get(player);
    if (session) closeOwnMenu(player, session);
  }
  for (const crawl of [...activeCrawls.values()]) {
    crawl.task.stop();
  }
}

module.exports = {
  name: "MagicMushtrees",
  description: "Fossil Island's Magic Mushtrees: the four-tree travel menu, with each tree unlocked per player once used.",
  members: true,
  _test: { mushtreeAt, useMushtree, chooseMushtree, discovered, DISCOVERED_ATTRIBUTE, get mushtrees() { return mushtrees; } },
  register(pluginApi) {
    api = pluginApi;
    core = api.core;
    mushtrees = loadMushtrees();
    api.persistAttribute(DISCOVERED_ATTRIBUTE, 0);
    api.onObjectInteraction("Magic Mushtree", { Use: useMushtree });
    api.onInterfaceActionClick(chooseMushtree);
    api.onCustomEvent("interface:closed", menuClosed);
    api.onCustomEvent("interface:opened", interfaceOpened);
    api.onPlayerLogout(playerLoggedOut);
    api.onServerShutdown(settleOnShutdown);
  },
};
