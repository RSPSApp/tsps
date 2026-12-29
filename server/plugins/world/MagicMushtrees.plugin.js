/**
 * Fossil Island's Magic Mushtrees (the Mycelium Transportation System;
 * https://oldschool.runescape.wiki/w/Mycelium_Transportation_System; docs/spirit-trees.md), as
 * live OSRS plays them (rsprox.com rev 242-243 normal worlds, e.g. 80a08834 t9966-9977,
 * fbaa54ea t1052-1063, 832babad t1346-1356):
 *
 * - Use opens fossil_mushtrees (608) in the main modal, with each discovered tree's name written
 *   in ("<col=8f8f8f>2.</col> Verdant Valley", "<col=8f8f8f>4.</col> Mushroom Meadow") and each
 *   undiscovered tree written as "<col=8f8f8f>N.</col> Not yet found". Its buttons (608:4, 8,
 *   12, 16) come back as pause buttons.
 * - Choosing one: the player crawls in (sound 2266), the screen fades out and the interface
 *   closes, three ticks later they come out of that mushtree, and the screen fades back in a
 *   tick after that (the overlay closed two ticks later).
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

const INTERFACE = 608;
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

function fade(player, out) {
  const args = out ? [0, 255, 0, 0, FADE_CYCLES] : [0, 0, 0, 255, FADE_CYCLES];
  player.getPacketSender().sendSubInterface(OVERLAY_ATMOSPHERE_UID, FADE_OVERLAY, 1, { postScripts: [{ scriptId: FADE_SCRIPT, args }] });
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
}

/** The captured crawl: out, three ticks later the move, a tick later back in. */
function crawlTo(player, landing) {
  const { Task, TaskManager, Animation, Location } = core;
  const sender = player.getPacketSender();
  player.performAnimation(new Animation(CRAWL_ANIMATION));
  sender.sendSound(CRAWL_SOUND, 1, 0);
  fade(player, true);
  const movement = player.getMovementQueue();
  movement.setBlockMovement(true).reset();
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
      if (tick === MOVE_TICKS && stillAboard()) player.moveTo(new Location(landing[0], landing[1], landing[2]));
      if (tick === FADE_IN_TICKS) {
        movement.setBlockMovement(false);
        fade(player, false);
      }
      if (tick >= CLOSE_OVERLAY_TICKS) {
        sender.closeSubInterface(OVERLAY_ATMOSPHERE_UID);
        this.stop();
      }
    }
    stop() {
      movement.setBlockMovement(false);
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
  player.setAttribute(MENU_ATTRIBUTE, null);
  if (maySetOff(player, { from: openedOn.get(player), menu: INTERFACE })) crawlTo(player, mushtrees[index].landing);
  // As captured: the interface closes once the fade has started.
  player.getPacketSender().closeSubInterface(MAIN_MODAL);
  player.getPacketSender().sendInterfaceScript(SCRIPT_RESTORE_INPUT);
  player.setInterfaceId(-1);
}

function menuClosed({ player, interfaceId }) {
  if (interfaceId !== INTERFACE) return;
  player.setAttribute(MENU_ATTRIBUTE, null);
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
