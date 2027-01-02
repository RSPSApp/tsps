// Boarding and disembarking a boat at a dock's gangplank (varbit 19104 switches its op between
// Board and Disembark), and docking at a port's buoy. Fade out, move a tick later, fade back in
// the tick after, and close the fade the tick after that. Docking and disembarking at another port follow a live capture at Port Sarim
// (docs/sailing-osrs-reference.md); every port and its level are the cache's.
//
// Board-friend (and the boat list's "Board friend's boat") puts a player on somebody else's boat
// as a guest: "Enter name:", then aboard, or one of the captured refusals (rsprox 697 and 698).
//
// Board-previous boards the boat last used, without asking which (rsprox 242, local 1002482 3613).
//
// Every refusal is a message box on the click's tick, before any fade: no boat here, the boat
// docked at another port or lost at sea, the boat too far from the dock to disembark, or the
// port's quest or Sailing level (lost at sea: beside the shipwright icon). A port's gangplank answers a
// click from the deck however far off the boat is; other gangplanks (a ship's Cross) don't.
//
// Disembark within reach lowers the sails on the click, whatever comes next (rsprox, 75 recorded clicks
// under way): going ashore, the level refusal (235/3837 t8996 and t9435) or the cargo question (3467 t1120).
// The helmsman keeps the helm.
const { Task } = require("../../../src/main/typescript/elvarg/game/task/Task");
const { TaskManager } = require("../../../src/main/typescript/elvarg/game/task/TaskManager");
const { Sailing } = require("../../../src/main/typescript/elvarg/game/content/sailing/Sailing");
const { Skill } = require("../../../src/main/typescript/elvarg/game/model/Skill");
const { World } = require("../../../src/main/typescript/elvarg/game/World");
const { CacheDefinitions } = require("../../../src/main/typescript/elvarg/game/cache/CacheDefinitions");
const { DialogueChainBuilder } = require("../../../src/main/typescript/elvarg/game/model/dialogues/builders/DialogueChainBuilder");
const { StatementDialogue } = require("../../../src/main/typescript/elvarg/game/model/dialogues/entries/impl/StatementDialogue");
const { ItemStatementDialogue } = require("../../../src/main/typescript/elvarg/game/model/dialogues/entries/impl/ItemStatementDialogue");
const { BoatMoveMode } = require("../../../src/main/typescript/elvarg/game/content/sailing/Boat");
const { content, boatType, suppliedBoatAboard, dockAtGangplank, dockAtBuoy, fade, fadeBackIn, playSound, spam } = require("./SailingContent.Sailing");
const { sendBoatVarbits } = require("./BoatVarbits.Sailing");
const { setSailMode } = require("./Helm.Sailing");
const { MODE, openBoatSelection } = require("./BoatSelection.Sailing");
const holdWarning = require("./porttasks/HoldWarning.PortTasks");
const { setLanding, warnLeaving } = require("./trawling/Storage.Trawling");

const SOUND_BOARD_BOAT = 10754;
const SOUND_DOCK = 1794;
/** The chatbox's name prompt; the client answers with `resume_p_namedialog` (rsprox 697). */
const SCRIPT_NAME_INPUT = 109;
const BOAT_TABLE = 166;
/** Ours: a port's gangplank is used from a deck anywhere in view, so a boat too far off hears why. */
const GANGPLANK_DECK_REACH = 64;
/** shipwright_icon_dummy: the object box's icon beside the lost-at-sea refusal. */
const SHIPWRIGHT_ICON = 32916;
const TOO_FAR = "The boat isn't close enough for you to be able to disembark here.";

/** Boarding somebody else's boat, as captured (rsprox 697). The first is a plain game message, the rest message boxes. */
const FRIEND_PROMPT = "Enter name:";
const FRIEND_OFFLINE = "That player is offline, or has privacy mode enabled.";
const FRIEND_REFUSALS = {
  aboard: "You're already on a boat.",
  "not-aboard": "The player is not on their own boat, so you cannot join them.",
  "not-here": "That player does not have a boat for you to board right now.",
  full: "There's no space for you on that boat.",
};

function later(player, ticks, action) {
  TaskManager.submit(new (class extends Task {
    constructor() { super(ticks, player); }
    execute() {
      action();
      this.stop();
    }
  })());
}

/** Check again at the delayed commit: a condition may change while a boat is selected. */
function boardingAllowed(api, player, dock) {
  const event = { player, dock, allow: true, reason: null };
  api.emitCustomEvent("sailing:can-board", event);
  if (event.allow !== false) return true;
  if (event.reason) player.sendMessage(event.reason);
  return false;
}

/**
 * No dock is moored here, such as a copy of a pier in an instance. `sailing:can-board` still goes out, with a null
 * `dock`, so its owner can answer the click (Crab Quest's dream); otherwise nothing happens.
 */
function boardNowhere(api, player) {
  return !boardingAllowed(api, player, null);
}

/**
 * Why the player can't `verb` ("dock" or "disembark") at `dock`, as { reason, requirement }, or null. `tooLow` is the
 * port's level refusal, if any. "sailing:can-land" { player, dock, verb, allow, reason, requirement } is another plugin's
 * rule for the port. One that sets `requirement` is the port's own, as its level is, and is told before the level, as
 * recorded for Red Rock's quest only (rsprox 2010069 t1384 and t1452, at Sailing level 1); any other rule comes after it.
 */
function landingRefusal(api, player, dock, verb, tooLow = null) {
  const event = { player, dock, verb, allow: true, reason: null, requirement: false };
  api.emitCustomEvent?.("sailing:can-land", event);
  const refused = event.allow === false;
  if (refused && event.requirement) return { reason: event.reason, requirement: true };
  if (tooLow) return { reason: tooLow, requirement: true };
  return refused ? { reason: event.reason, requirement: false } : null;
}

/** Tells the player why they can't land, in a message box. */
function refuseLanding(player, { reason }) {
  if (reason) messageBox(player, reason);
}

/** With more than one boat, Board asks which (the boat selection interface, as in OSRS). */
function boardBoat({ player, location }) {
  const dock = dockAtGangplank(location);
  if (!dock) return boardNowhere(this, player);
  if (!boardingAllowed(this, player, dock)) return true;
  if (player.getSailing().boats.length > 1) {
    openBoatSelection(player, MODE.BOARD, dock, (slot) => boardSlot(this, player, dock, slot),
      () => askWhoseBoat(this, player, dock));
  } else {
    boardSlot(this, player, dock, undefined);
  }
}

/** The last boat used, or as Board for a player who hasn't one. */
function boardPrevious(event) {
  const { player, location } = event;
  const last = Sailing.activeBoat(player);
  if (!last) return boardBoat.call(this, event);
  const dock = dockAtGangplank(location);
  if (!dock) return boardNowhere(this, player);
  if (!boardingAllowed(this, player, dock)) return true;
  const refusal = Sailing.previousBoatRefusal(player, dock.id);
  if (refusal) boardingRefused(player, refusal);
  else boardSlot(this, player, dock, last.slot);
}

/** Boards the boat in `slot`, or with none given the one moored here. */
function boardSlot(api, player, dock, slot) {
  const refusal = Sailing.boardRefusal(player, dock.id, slot);
  if (refusal) {
    boardingRefused(player, refusal);
    return;
  }
  fade(player, true);
  later(player, 1, () => {
    if (!boardingAllowed(api, player, dock)) {
      fadeBackIn(player);
      return;
    }
    const refused = Sailing.board(player, dock.id, slot);
    if (refused) {
      fadeBackIn(player);
      boardingRefused(player, refused);
      return;
    }
    playSound(player, SOUND_BOARD_BOAT);
    spam(player, "You board your boat.");
    later(player, 1, () => fadeBackIn(player));
  });
}

/** How many players a boat holds, its owner included (table 166 `player_capacity`: raft 2, skiff 5, sloop 10). */
function playerCapacity(owned) {
  const row = CacheDefinitions.getDbRow(boatType(owned.type)?.sidepanelBoatType);
  const column = CacheDefinitions.getDbColumn(BOAT_TABLE, "player_capacity");
  return (column === null ? undefined : row?.int(column, 0)) || 1;
}

/** A message box, with its line in the chat as live sends it (a mesbox message); with `itemId`, the object box. */
function messageBox(player, text, itemId) {
  const box = itemId === undefined ? new StatementDialogue(0, text) : new ItemStatementDialogue(0, itemId, text);
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(box));
}

/** A boat lost at sea is refused beside the shipwright icon, the rest in a plain message box. */
function boardingRefused(player, refusal) {
  messageBox(player, refusal, refusal === Sailing.LOST_AT_SEA ? SHIPWRIGHT_ICON : undefined);
}

/**
 * The ports' gangplanks and mooring points: the multilocs that turn into a Sailing gangplank with
 * Board-friend (varbit 19104), not every loc that shares the name.
 */
function portGangplankIds() {
  const total = CacheDefinitions.getCounts().objects;
  const boardable = new Set();
  for (let id = 0; id < total; id++) {
    if (CacheDefinitions.getObject(id)?.actions?.includes("Board-friend")) boardable.add(id);
  }
  const ports = [];
  for (let id = 0; id < total; id++) {
    const transforms = CacheDefinitions.getObject(id)?.transforms;
    if (Array.isArray(transforms) && transforms.some((variant) => boardable.has(variant))) ports.push(id);
  }
  return ports;
}

/** Board-friend: boards somebody else's boat, moored at this dock with them aboard. */
function boardFriendsBoat({ player, location }) {
  const dock = dockAtGangplank(location);
  if (!dock) return boardNowhere(this, player);
  if (!boardingAllowed(this, player, dock)) return true;
  askWhoseBoat(this, player, dock);
}

function askWhoseBoat(api, player, dock) {
  player.getPacketSender().sendInterfaceRemoval();
  player.setEnteredSyntaxAction({ execute: (name) => boardBoatOf(api, player, dock, String(name ?? "").trim()) });
  player.getPacketSender().sendClientScript(SCRIPT_NAME_INPUT, FRIEND_PROMPT);
}

/**
 * The named player has to be someone this player could see online (their private chat on, or on
 * friends with this player a friend), and aboard their own boat at this dock with room to spare.
 */
function boardBoatOf(api, player, dock, name) {
  if (!name || !nearDock(player, dock)) return;
  const owner = World.getPlayerByName(name);
  if (!owner || owner === player || !owner.getRelations().isVisibleTo(player)) {
    player.sendMessage(FRIEND_OFFLINE);
    return;
  }
  if (!boardingAllowed(api, player, dock)) return;
  const refusal = guestRefusal(player, owner, dock, false);
  if (refusal) {
    messageBox(player, FRIEND_REFUSALS[refusal]);
    return;
  }
  // As boarding your own boat: fade out, aboard a tick later, fade back in the tick after.
  fade(player, true);
  later(player, 1, () => {
    const refused = !owner.isRegistered() || !boardingAllowed(api, player, dock)
      ? "not-aboard" : guestRefusal(player, owner, dock, true);
    if (refused) {
      fadeBackIn(player);
      messageBox(player, FRIEND_REFUSALS[refused]);
      return;
    }
    playSound(player, SOUND_BOARD_BOAT);
    later(player, 1, () => fadeBackIn(player));
  });
}

/** Why the player can't board `owner`'s boat here, or null; with `board`, puts them aboard. */
function guestRefusal(player, owner, dock, board) {
  const instance = Sailing.instanceAboard(owner);
  const owned = instance && Sailing.ownedOf(instance);
  if (!owned) return "not-aboard";
  return (board ? Sailing.boardAsGuest : Sailing.guestRefusal)(player, owner, dock.id, playerCapacity(owned));
}

/** Still by the dock when the name arrives: the prompt stays up while the player walks off. */
function nearDock(player, dock) {
  const here = player.getLocation();
  const distance = (tile) => Math.max(Math.abs(tile.x - here.getX()), Math.abs(tile.y - here.getY()));
  return distance(dock.gangplank) <= 2 || distance(dock.landing) <= 2;
}

/**
 * A guest steps off somebody else's boat at the port it's moored at. The line isn't captured. A
 * mooring point still needs the guest's own Sailing level.
 */
function disembarkAsGuest(api, player, dock) {
  const tooLow = dock.mooringPoint ? levelRefusal(player, dock, "disembark") : null;
  const refusal = landingRefusal(api, player, dock, "disembark", tooLow);
  if (refusal) return void refuseLanding(player, refusal);
  const leave = () => {
    if (Sailing.guestBoat(player)) leaveAsGuest(player, dock);
  };
  if (!warnLeaving(player, leave)) leave();
}

function leaveAsGuest(player, dock) {
  setLanding(player, Sailing.guestBoat(player));
  fade(player, true);
  later(player, 1, () => {
    setLanding(player);
    if (Sailing.guestBoat(player)) {
      const refused = Sailing.disembarkGuest(player, dock.id);
      if (refused) {
        player.sendMessage(refused);
      } else {
        spam(player, `You disembark at ${dock.theName}.`);
        playSound(player, SOUND_BOARD_BOAT);
      }
    }
    later(player, 1, () => fadeBackIn(player));
  });
}

/**
 * Why the player can't dock or disembark (`verb`) at a port: its Sailing level (table 194), or
 * null. A mooring point's level can't be boosted.
 */
function levelRefusal(player, dock, verb) {
  const level = dock.level ?? 1;
  const skills = player.getSkillManager();
  const sailing = dock.mooringPoint ? skills.getMaxLevel(Skill.SAILING) : skills.getCurrentLevel(Skill.SAILING);
  return sailing < level
    ? `You need a Sailing level of ${level} to ${verb} here.`
    : null;
}

/** A port's buoy: dock there and stay aboard; the port becomes the boat's and the return point. */
function dockAtBuoyOp({ player, location }) {
  const dock = dockAtBuoy(location);
  if (!dock || !Sailing.instanceAboard(player)) return false;
  const notAllowed = landingRefusal(this, player, dock, "dock", levelRefusal(player, dock, "dock"));
  if (notAllowed) return void refuseLanding(player, notAllowed);
  const refusal = Sailing.dock(player, dock.id);
  if (refusal) {
    player.sendMessage(refusal);
    return;
  }
  sendBoatVarbits(player);
  player.sendMessage(`You dock the boat at ${dock.theName}. You will return here if you have to abandon your boat for any reason.`);
  playSound(player, SOUND_DOCK);
}

/**
 * A port's gangplank, from the boat: disembark there, which docks the boat if it wasn't. Both
 * lines are spam; docking says so (rsprox captures, rev 235: both lines in the same recordings at
 * Port Sarim, the Pandemonium and Musa Point).
 */
function disembarkBoat({ player, location }) {
  if (landing.has(player)) return;
  const dock = dockAtGangplank(location);
  if (dock && Sailing.guestBoat(player)) return disembarkAsGuest(this, player, dock);
  if (!dock) return false;
  if (!Sailing.instanceAboard(player)) {
    const supplied = suppliedBoatAboard(player);
    return supplied ? disembarkSupplied(this, player, supplied, dock) : false;
  }
  if (!Sailing.boatNearDock(player, dock.id)) {
    messageBox(player, TOO_FAR);
    return;
  }
  lowerSails(player);
  const docked = Sailing.lastPortOf(Sailing.activeBoat(player)) === dock.id;
  const refusal = landingRefusal(this, player, dock, "disembark", docked ? null : levelRefusal(player, dock, "disembark"));
  if (refusal) {
    // A castaway can go ashore at a port whose requirements the player lacks (Wiki).
    if (!refusal.requirement || !comingAshore(this, player, dock, true).droppedOff) refuseLanding(player, refusal);
    return;
  }
  // Checked again at the answer: the boat may have sailed off while the question was open.
  const leave = () => {
    if (!Sailing.instanceAboard(player)) return;
    if (!Sailing.boatNearDock(player, dock.id)) return void messageBox(player, TOO_FAR);
    const late = landingRefusal(this, player, dock, "disembark");
    if (late) refuseLanding(player, late);
    else leaveBoat(this, player, dock, docked);
  };
  const leaveNets = () => {
    if (!warnLeaving(player, leave)) leave();
  };
  if (holdWarning.warn(player, Sailing.activeBoat(player), dock.id, leaveNets) || warnLeaving(player, leave)) return;
  leaveBoat(this, player, dock, docked);
}

/** Stops the player's boat as Un-set sails does, with its sound; nothing if it is at rest. */
function lowerSails(player) {
  const boat = Sailing.instanceAboard(player);
  if (boat.moveMode !== BoatMoveMode.Stopped) setSailMode(player, boat, "stop");
}

/**
 * A quest's ship isn't docked anywhere: the quest takes the player ashore at a port it knows
 * ("sailing:disembark-supplied"); elsewhere, or too far off, the boat isn't close enough.
 */
function disembarkSupplied(api, player, boat, dock) {
  const event = { player, boat, dock, accepted: false };
  if (Sailing.boatNearDock(player, dock.id, boat)) api.emitCustomEvent("sailing:disembark-supplied", event);
  if (!event.accepted) messageBox(player, TOO_FAR);
}

/**
 * "sailing:coming-ashore" { player, dock, refused }: a boat's owner is about to step off at a dock, or was refused for
 * one of its requirements. A listener sets `wait`, how many ticks the landing takes longer, and `droppedOff`.
 */
function comingAshore(api, player, dock, refused = false) {
  const event = { player, dock, refused, wait: 0, droppedOff: false };
  api.emitCustomEvent("sailing:coming-ashore", event);
  return event;
}

/** Players waiting to step ashore (`wait` above): another Disembark meanwhile does nothing. */
const landing = new WeakSet();

/** Whether the player can still step off `boat` at the dock; if not, ends the fade, and says so if the boat has sailed off. */
function stillLanding(player, boat, dock) {
  const aboard = player.getHitpoints() > 0 && !player.isDying && Sailing.instanceAboard(player) === boat;
  if (aboard && Sailing.boatNearDock(player, dock.id)) return true;
  setLanding(player);
  fadeBackIn(player);
  if (aboard) messageBox(player, TOO_FAR);
  return false;
}

function leaveBoat(api, player, dock, docked) {
  const boat = Sailing.instanceAboard(player);
  setLanding(player, boat);
  fade(player, true);
  const ashore = () => {
    setLanding(player);
    const refused = Sailing.disembark(player, dock.id);
    if (refused) {
      player.sendMessage(refused);
    } else {
      spam(player, docked ? `You disembark at ${dock.theName}.` : `You dock the boat at ${dock.theName} and disembark.`);
      playSound(player, SOUND_BOARD_BOAT);
    }
    later(player, 1, () => fadeBackIn(player));
  };
  later(player, 1, () => {
    if (landing.has(player) || !stillLanding(player, boat, dock)) return;
    const { wait } = comingAshore(api, player, dock);
    if (!wait) return void ashore();
    landing.add(player);
    later(player, wait, () => {
      landing.delete(player);
      // Only the box the wait was for: the fade stays up until the player is ashore.
      if (Sailing.instanceAboard(player) === boat) player.getPacketSender().closeChatForPlayerAction();
      if (stillLanding(player, boat, dock)) ashore();
    });
  });
}

module.exports = {
  portGangplankIds,
  register(api) {
    content();
    const options = {
      Board: boardBoat.bind(api),
      "Board-previous": boardPrevious.bind(api),
      "Board-friend": boardFriendsBoat.bind(api),
      Disembark: disembarkBoat.bind(api),
    };
    api.onObjectInteraction("Gangplank", options);
    api.onObjectInteraction("Mooring point", options);
    api.onObjectInteraction("Buoy", { Dock: dockAtBuoyOp.bind(api) });
    api.setUsableFromDeck?.(["Gangplank", "Mooring point", "Buoy"]);
    api.onServerStartup?.(() => api.setDeckReach?.(portGangplankIds(), GANGPLANK_DECK_REACH));
  },
};
