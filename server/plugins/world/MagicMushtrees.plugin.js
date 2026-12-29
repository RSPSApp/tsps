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
const { aboard } = require("./Landing");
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
const SCRIPT_MAINMODAL_OPEN = 2524;
/** chatdefault_restoreinput: the chatbox's input back after the menu, as the game sends it. */
const SCRIPT_RESTORE_INPUT = 2158;
const OVERLAY_ATMOSPHERE_UID = (161 << 16) | 1;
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

/** The tile each player opened the menu on. */
const openedOn = new WeakMap();
/** Players whose busy varbit (12393) is currently held by this plugin. */
const busyHeld = new WeakSet();
/** Pending 1-tick menu-open busy tasks, keyed by player. */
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
    || player.isTeleportingReturn?.() === true;
}

function setBusy(player) {
  if (busyHeld.has(player)) return;
  busyHeld.add(player);
  if (!anotherBusyHolder(player)) player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
}

function clearBusy(player) {
  if (!busyHeld.has(player)) return;
  busyHeld.delete(player);
  if (!player.isRegistered?.() || anotherBusyHolder(player)) return;
  player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
}

function cancelMenuBusyTask(player) {
  const task = menuBusyTasks.get(player);
  if (!task) return;
  menuBusyTasks.delete(player);
  task.stop();
}

function scheduleMenuBusy(player) {
  cancelMenuBusyTask(player);
  const { Task, TaskManager } = core;
  const task = new (class extends Task {
    constructor() { super(1, player, false); }
    execute() {
      if (menuBusyTasks.get(player) === this) menuBusyTasks.delete(player);
      this.stop();
      if (!player.isRegistered?.() || player.getInterfaceId?.() !== INTERFACE) return;
      const from = player.getAttribute(MENU_ATTRIBUTE);
      if (from === null || from === undefined) return;
      setBusy(player);
    }
  })();
  menuBusyTasks.set(player, task);
  TaskManager.submit(task);
}

function fade(player, out) {
  const sender = player.getPacketSender();
  const args = out ? [0, 255, 0, 0, FADE_CYCLES] : [0, 0, 0, 255, FADE_CYCLES];
  sender.sendString("", FADE_OVERLAY_MESSAGE);
  sender.sendSubInterface(OVERLAY_ATMOSPHERE_UID, FADE_OVERLAY, 1, { postScripts: [{ scriptId: FADE_SCRIPT, args }] });
  return sender.getSubInterfaceAt?.(OVERLAY_ATMOSPHERE_UID) ?? null;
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
  const sender = player.getPacketSender();
  const here = mushtreeAt(object.getLocation());
  if (here < 0) return;
  discover(player, here);
  player.setAttribute(MENU_ATTRIBUTE, here);
  openedOn.set(player, tileOf(player));
  sender.sendInterfaceScript(SCRIPT_MAINMODAL_OPEN, [-1, -1]);
  player.setInterfaceId(INTERFACE);
  sender.sendSubInterface(MAIN_MODAL, INTERFACE, 0);
  mushtrees.forEach(({ name }, index) => {
    const label = discovered(player, index) ? name : UNDISCOVERED_LABEL;
    sender.sendString(`<col=8f8f8f>${index + 1}.</col> ${label}`, (INTERFACE << 16) | NAME_COMPONENTS[index]);
  });
  scheduleMenuBusy(player);
}

/** The captured crawl: face & fade out, three ticks later move + anim -1, a tick later busy 0 + fade in, two ticks later close overlay. */
function crawlTo(player, fromTree, landing) {
  const { Task, TaskManager, Animation, Location } = core;
  const sender = player.getPacketSender();
  setBusy(player);
  if (fromTree) player.setPositionToFace?.(new Location(fromTree[0], fromTree[1], fromTree[2]));
  player.performAnimation(new Animation(CRAWL_ANIMATION));
  sender.sendInterfaceScript(SCRIPT_RESTORE_INPUT);
  sender.sendSound(CRAWL_SOUND, 1, 0);
  const layers = sceneLayers(player);
  layers.darken(() => fade(player, true));
  const movement = player.getMovementQueue();
  movement.setBlockMovement(true).reset();
  const holdGeneration = movement.getBlockMovementGeneration?.();
  const releaseHold = () => {
    if (holdGeneration === undefined || movement.getBlockMovementGeneration?.() === holdGeneration) {
      movement.setBlockMovement(false);
    }
  };
  const stillAboard = aboard(player);
  let tick = 0;
  TaskManager.submit(new (class extends Task {
    constructor() { super(1, player, false); }
    execute() {
      tick++;
      if (!player.isRegistered()) {
        this.stop();
        return;
      }
      if (tick === MOVE_TICKS && stillAboard()) {
        player.moveTo(new Location(landing[0], landing[1], landing[2]));
        player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
      }
      if (tick === FADE_IN_TICKS) {
        releaseHold();
        clearBusy(player);
        player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
        layers.lift(() => fade(player, false), true);
      }
      if (tick >= CLOSE_OVERLAY_TICKS) {
        layers.close();
        this.stop();
      }
    }
    stop() {
      releaseHold();
      clearBusy(player);
      super.stop();
    }
  })());
}

function chooseMushtree(event) {
  const buttonId = Number(event.buttonId ?? 0);
  if ((event.groupId ?? (buttonId >>> 16)) !== INTERFACE) return;
  const index = BUTTONS.indexOf(event.childId ?? (buttonId & 0xffff));
  const { player } = event;
  const from = player.getAttribute(MENU_ATTRIBUTE);
  if (index < 0 || from === null || from === undefined) return;
  event.handled = true;
  if (index === from) {
    player.sendMessage(ALREADY_THERE);
    return;
  }
  if (!discovered(player, index)) {
    player.sendMessage(UNDISCOVERED);
    return;
  }
  cancelMenuBusyTask(player);
  player.setAttribute(MENU_ATTRIBUTE, null);
  const target = mushtrees[index].landing;
  const allowed = core.TeleportHandler?.destinationAllowed
    ? core.TeleportHandler.destinationAllowed(player, new core.Location(target[0], target[1], target[2]))
    : true;
  const going = allowed && maySetOff(player, { from: openedOn.get(player), menu: INTERFACE });
  if (going) {
    crawlTo(player, mushtrees[from]?.tree, target);
  } else {
    clearBusy(player);
    player.getPacketSender().sendInterfaceScript(SCRIPT_RESTORE_INPUT);
  }
  // As captured: the interface closes once the fade has started.
  player.getPacketSender().closeSubInterface(MAIN_MODAL);
  player.setInterfaceId(-1);
}

function menuClosed({ player, interfaceId }) {
  if (interfaceId !== INTERFACE) return;
  cancelMenuBusyTask(player);
  player.setAttribute(MENU_ATTRIBUTE, null);
  clearBusy(player);
  player.getPacketSender().sendInterfaceScript(SCRIPT_RESTORE_INPUT);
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
  },
};
