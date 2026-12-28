"use strict";

/**
 * The Gauntlet: shared state, ids and small helpers every unit uses.
 *
 * Wiki: https://oldschool.runescape.wiki/w/The_Gauntlet
 */

const { besideInventory, setBesideInventory } = require("../../interface/WindowItems");

const state = { api: null, core: null };

function bind(api) {
  state.api = api;
  state.core = api.core;
}

function core() {
  return state.core;
}

function api() {
  return state.api;
}

/** Copied maps lie from here eastwards. */
const FIRST_INSTANCE_X = 8192;
// The lobby beneath Prifddinas, where runs start and end, and the way up to the city.
const LOBBY = { x: 3032, y: 6127, z: 1 };
// Where the Gauntlet Portal down from Prifddinas lands, two tiles south of where runs end (rsprox captures).
const LOBBY_ENTRY = { x: 3032, y: 6125, z: 1 };
const LOBBY_ZONE = { minX: 3016, maxX: 3047, minY: 6112, maxY: 6143, levels: [1] };
// Where the lobby's platform puts you in Prifddinas, beside the Gauntlet Portal (36081): 5 of 5 recorded ways up
// (227/910289 tick 594, 910485 tick 4512, 910497 tick 2565, 910597 tick 33952, 910661 tick 7188).
const PRIFDDINAS = { x: 3228, y: 6116, z: 0 };
// Every Gauntlet room is played on this plane.
const PLANE = 1;

/** Ticks to prepare before the Hunllef (Wiki: 10 minutes, Corrupted 7 minutes 30). */
const PREP_TICKS = { regular: 1000, corrupted: 750 };

const NPC = { BRYN: 9020 };

const OBJECT = {
  ENTRANCE: "The Gauntlet",
  PORTAL: "Gauntlet Portal",
  TELEPORT_PLATFORM: "Teleport Platform",
  BARRIER: "Barrier",
  // The in-maze exit platforms; the lobby's one (36082) only channels you up to the city.
  EXIT_PLATFORMS: [36062, 35965],
  LOBBY_PLATFORM: 36082,
};

const VARP = {
  // Shows "Enter-corrupted" on the entrance once a Gauntlet has been completed.
  COMPLETED: 2353,
};

const VARBIT = {
  // Turns the barrier from Pass to Escape and the timer into "Final Encounter".
  BOSS_PHASE: 9177,
  // Swaps the world map for the maze map.
  MAZE_MAP: 9178,
  // The reward chest is waiting.
  REWARD: 9179,
  // Lit rooms, one bit each: 9240 + gridY * 7 + gridX.
  ROOM_LIT_FIRST: 9240,
  CURRENT_ROOM_X: 9289,
  CURRENT_ROOM_Y: 9290,
  START_ROOM: 9291,
  CORRUPTED: 9292,
};

const INTERFACE = {
  TIMER: 637,
  // The Prifddinas portal's overlay, with its two scripts: prif_overlay_portal and prif_remove_portal.
  PRIF_OVERLAY: 641,
};

const SCRIPT = {
  // timer_start(ticks): counts down on the overlay.
  TIMER_START: 2914,
  // "Final Encounter" on the overlay.
  TIMER_BOSS: 2916,
  FADE: 948,
  PORTAL_OPEN: 2921,
  PORTAL_CLOSE: 2922,
};

const OVERLAY_HUD_UID = (161 << 16) | 8;
const OVERLAY_ATMOSPHERE_UID = (161 << 16) | 1;
const FADE_OVERLAY_GROUP = 174;
/** The fade script's length in client cycles: 50 (a second) in every recorded Gauntlet fade (rsprox 3276, 3285). */
const FADE_CYCLES = 50;

function loc(tile) {
  const { Location } = core();
  return new Location(tile.x, tile.y, tile.z);
}

function later(key, ticks, action) {
  const { Task, TaskManager } = core();
  const task = new (class extends Task {
    constructor() {
      super(Math.max(0, ticks), key, ticks <= 0);
    }
    execute() {
      this.stop();
      action();
    }
  })();
  TaskManager.submit(task);
  return task;
}

/** Runs `action` every `ticks` ticks until it returns false, keyed to `key`. */
function repeat(key, ticks, action) {
  const { Task, TaskManager } = core();
  const task = new (class extends Task {
    constructor() {
      super(Math.max(1, ticks), key, false);
    }
    execute() {
      if (action() === false) this.stop();
    }
  })();
  TaskManager.submit(task);
  return task;
}

/** A chatbox message box; `then` runs as the player continues it. */
function statement(player, text, then) {
  const { DialogueChainBuilder, StatementDialogue, EndDialogue, ActionDialogue } = core();
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new StatementDialogue(0, text),
    then ? new ActionDialogue(1, { execute: then }) : new EndDialogue(1),
  ));
}

function npcSay(player, npcId, text) {
  const { DialogueChainBuilder, NpcDialogue, EndDialogue } = core();
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new NpcDialogue(0, npcId, text),
    new EndDialogue(1),
  ));
}

/** A chatbox choice: options("Title?", "Yes.", onYes, "No.", onNo). */
function options(player, title, ...pairs) {
  const args = [];
  for (let i = 0; i < pairs.length; i += 2) args.push(pairs[i], pairs[i + 1] ?? (() => {}));
  api().sendMultiChatboxPrompt(player, title, ...args);
}

/** Fades the screen out (or back in) with interface 174 and its fade script. */
function fade(player, out) {
  const args = out ? [0, 255, 0, 0, FADE_CYCLES] : [0, 0, 0, 255, FADE_CYCLES];
  player.getPacketSender().sendSubInterface(OVERLAY_ATMOSPHERE_UID, FADE_OVERLAY_GROUP, 1, {
    postScripts: [{ scriptId: SCRIPT.FADE, args }],
  });
}

/**
 * Fades out, runs `action` while the screen is black, then fades back in: with the action, or `lift` ticks after
 * it. Entering and finishing a run (rsprox 3276 ticks 11076-11080, 3285 ticks 2352-2356): the move comes 3 ticks
 * after the fade-out and the fade-in the tick after the move.
 */
function fadeMove(player, action, ticks = 2, lift = 0) {
  fade(player, true);
  later(player, ticks, () => {
    action();
    if (lift > 0) later(player, lift, () => fade(player, false));
    else fade(player, false);
  });
}

/**
 * The lobby's portal and platform (rsprox 3276 tick 9728, 3285 tick 1441, 911325 tick 6230; 227/910289 ticks 536 and 594,
 * 910497 tick 2565, 910661 tick 7188 for the way up): no fade. The Prifddinas overlay (641) opens with
 * prif_overlay_portal, the player moves the next tick, prif_remove_portal runs the tick after that and the overlay closes
 * the tick after it.
 */
function portalMove(player, action) {
  const sender = player.getPacketSender();
  sender.sendSubInterface(OVERLAY_ATMOSPHERE_UID, INTERFACE.PRIF_OVERLAY, 1, {
    postScripts: [{ scriptId: SCRIPT.PORTAL_OPEN, args: [] }],
  });
  later(player, 1, () => {
    action();
    later(player, 1, () => {
      sender.sendClientScript(SCRIPT.PORTAL_CLOSE);
      later(player, 1, () => sender.closeSubInterface(OVERLAY_ATMOSPHERE_UID));
    });
  });
}

/** A run's own fades: entering and finishing (fadeMove). */
const RUN_FADE = { move: 3, lift: 1 };

function isEmptyHanded(player) {
  return player.getInventory().getValidItems().length === 0
    && player.getEquipment().getValidItems().length === 0;
}

/** Everything carried goes: nothing made in the Gauntlet leaves it. */
function clearItems(player) {
  player.getInventory().resetItems().refreshItems();
  player.getEquipment().resetItems().refreshItems();
}

/** Takes the run's kit out of what the player carries, wears and had waiting beside a full inventory; the rest is theirs. */
function takeKit(player) {
  const { Item, Flag, WeaponInterfaceManager, BonusManager } = core();
  const kit = require("./Items.Gauntlet").allItemIds();
  for (const container of [player.getInventory(), player.getEquipment()]) {
    container.getItems().forEach((item, slot) => {
      if (item && kit.has(item.getId())) container.setItem(slot, new Item(-1, 0));
    });
    container.refreshItems();
  }
  setBesideInventory(player, besideInventory(player).filter((item) => !kit.has(item.getId())));
  WeaponInterfaceManager.assign(player);
  BonusManager.update(player);
  player.getUpdateFlag().flag(Flag.APPEARANCE);
}

/** Whether a login finds the player where a run left them: on a copied map, or in the lobby. */
function whereRunsAre(location) {
  const { minX, maxX, minY, maxY, levels } = LOBBY_ZONE;
  return location.getX() >= FIRST_INSTANCE_X || (location.getX() >= minX && location.getX() <= maxX
    && location.getY() >= minY && location.getY() <= maxY && levels.includes(location.getZ()));
}

module.exports = {
  bind, core, api,
  LOBBY, LOBBY_ENTRY, LOBBY_ZONE, PRIFDDINAS, PLANE, PREP_TICKS, NPC, OBJECT, VARP, VARBIT, INTERFACE, SCRIPT,
  OVERLAY_HUD_UID,
  loc, later, repeat, statement, npcSay, options, fade, fadeMove, portalMove, RUN_FADE, isEmptyHanded, clearItems, takeKit, whereRunsAre,
};
