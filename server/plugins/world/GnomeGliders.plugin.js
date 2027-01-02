/**
 * Gnome gliders (https://oldschool.runescape.wiki/w/Gnome_glider), from
 * plugins/world/data/gnome-gliders.json.
 *
 * The cache's glider map (interface 138) draws the flight itself from pilot_journey (varp 153,
 * from << 14 | to), and the pilots are multi-NPCs whose "Glider-to <last destination>" option
 * follows pilot_previous_destination (varbit 9584). As in an rsprox capture of a flight to every
 * destination, on the click: the journey and a fade-out; a tick later the player lands; two
 * ticks after that the last destination and the fade-in; and a tick later all is closed again.
 * The quick option ("Glider-to ...") opens the map with the fade on the click tick.
 *
 * A destination the player may not go to (a league's locked area) is refused before the flight.
 *
 * Needs The Grand Tree. Feldip Hills needs stage 200 of One Small Favour and Ape Atoll needs Monkey Madness II.
 * Script 1288 hides their buttons until the quests' own varps say otherwise.
 */
const fs = require("fs");
const path = require("path");
const { Location } = require("../../src/main/typescript/elvarg/game/model/Location");
const { Task } = require("../../src/main/typescript/elvarg/game/task/Task");
const QuestRuntime = require("../quests/QuestRuntime");
const { isThere, maySetOff, tileOf } = require("./LastClick");
const { onNextLine } = require("./NextLine");
const { gone } = require("./ScopedTalks");
const { holdSceneClicks } = require("../quests/QuestScenes");

const GLIDER_MAP = 138;
const CLOSE_BUTTON = 26;
const MAIN_MODAL_OPEN = 2524;
const PILOT_JOURNEY_VARP = 153;
const PREVIOUS_DESTINATION_VARBIT = 9584;
/** Feldip Hills' and Ape Atoll's pilots read these (as pilot_multinpc_var 9567) instead. */
const MULTINPC_DEST_VARBIT = 9575;
const MULTINPC_VISIBLE_VARBIT = 9576;
const BUSY_VARBIT = 12393;
const { OVERLAY_ATMOSPHERE_UID } = require("./AtmosphereOverlay");
const FADE_OVERLAY = 174;
const FADE_SCRIPT = 948;
const FADE_MESSAGE = (FADE_OVERLAY << 16) | 4;
/** The captured fade: colour 1512708 over 20 client cycles. */
const FADE_COLOUR = 1512708;
const FADE_CYCLES = 20;
/** How far a pilot may stand from his glider's landing tile. */
const PILOT_RANGE = 16;

const PREVIOUS_ATTRIBUTE = "gnome-gliders:previous";
const MULTINPC_ATTRIBUTE = "gnome-gliders:multinpc-dest";
const ORIGIN_ATTRIBUTE = "gnome-gliders:origin";
const FLYING_ATTRIBUTE = "gnome-gliders:flying";

const DATA = JSON.parse(
  fs.readFileSync(path.join(__dirname, "data", "gnome-gliders.json"), "utf8"),
);
const DESTINATIONS = DATA.destinations.map((entry) => ({
  ...entry,
  location: new Location(entry.x, entry.y, entry.z ?? 0),
}));
const BY_BUTTON = new Map(DESTINATIONS.map((destination) => [destination.button, destination]));
const BY_OPTION = new Map(DESTINATIONS.map((destination) => [`Glider-to ${destination.name}`, destination]));
const PILOT_NAMES = [...new Set(DESTINATIONS.flatMap((destination) => destination.pilots))];

const MAIN_MODAL = (161 << 16) | 16;
const CHATBOX = (162 << 16) | 568;
const BANK = 12;
const trips = new Map();
const pendingReleases = new Set();

const BOARDING_PILOT = "Captain Klemfoodle";
const BOARDING_VARIANT = "attempting-to-use-the-glider-with-karamjan-rum-in-inventory";
const BOARDING_ITEM_STEP = "Cpl_fu";
const BOARDING_MAP_STEP = "-SrJkX";
const boardingTalks = new Map();
const boardingMounts = new WeakSet();

let shutdowns = 0;
function unavailable(player) {
  return gone(player) || player.isLeavingWorld?.() || api.core.Server?.isShuttingDown();
}

function movementGeneration(player) {
  return player.getMovementQueue?.()?.getBlockMovementGeneration?.() ?? 0;
}

function movementInterrupted(player, generation) {
  return player.getMovementQueue?.()?.isMovementBlocked?.() || movementGeneration(player) !== generation;
}

let TaskManager;
let api;

/**
 * Asked before a pilot's glider is used: content that flies the player its own way (The Grand
 * Tree's escape with Captain Errdo) sets `handled`. Payload: { player, npc, handled }.
 */
const GLIDER_REQUEST_EVENT = "gnome-gliders:glider";

function claimedByContent(player, npc) {
  const request = { player, npc, handled: false };
  api.emitCustomEvent(GLIDER_REQUEST_EVENT, request);
  return request.handled;
}

/** A quest this server does not have counts as not done: its gliders stay locked. */
function questComplete(player, name, minimumStage) {
  if (!name) return true;
  const quest = QuestRuntime.getRegisteredQuests().find((entry) => entry.name === name);
  if (!quest) return false;
  return minimumStage == null ? quest.isComplete(player) : quest.getStage?.(player) >= minimumStage;
}

function mayFly(player) {
  if (questComplete(player, DATA.requires)) return true;
  player.sendMessage(`You need to have completed ${DATA.requires} to use the gnome gliders.`);
  return false;
}

/** The glider a pilot flies from: one listing his name whose landing tile he stands by. */
function originOf(npc, name) {
  const at = npc.getLocation();
  return DESTINATIONS.find((destination) => destination.pilots.includes(name) &&
    destination.location.getZ() === at.getZ() &&
    Math.abs(destination.location.getX() - at.getX()) <= PILOT_RANGE &&
    Math.abs(destination.location.getY() - at.getY()) <= PILOT_RANGE) ?? null;
}

function fade(player, out, scope, quick) {
  const args = out ? [FADE_COLOUR, 255, FADE_COLOUR, 0, FADE_CYCLES] : [FADE_COLOUR, 0, FADE_COLOUR, 255, FADE_CYCLES];
  const sender = player.getPacketSender();
  sender.sendString("", FADE_MESSAGE);
  const mount = sender.mountSubInterface(OVERLAY_ATMOSPHERE_UID, FADE_OVERLAY, 1, {
    postScripts: [{ scriptId: FADE_SCRIPT, args }],
  });
  api.emitCustomEvent("boss-hud:reset", { player, scope, clearValues: out && !quick });
  return mount;
}

/** The map and the flight share one lifetime. A prompt can open and be answered
 * between ticks, so checking only the currently visible window is insufficient. */
class GliderTrip extends Task {
  constructor(player, pilot, origin) {
    super(1);
    this.player = player;
    this.pilot = pilot;
    this.origin = origin;
    this.elapsed = 0;
    this.landed = false;
    this.idleMovement = movementGeneration(player);
    this.force = player.getForceMovementGeneration?.();
    this.rememberPosition();
    const sender = player.getPacketSender();
    this.busyWrite = sender.getBusyWrites?.();
    // A map reopened before the previous close's deferred release inherits that claim.
    for (const old of pendingReleases) {
      if (old.player === player && old.busyWrite === this.busyWrite) this.busy = true;
    }
    sender.sendInterfaceScript(MAIN_MODAL_OPEN, [-1, -1]);
    sender.sendInterface(GLIDER_MAP);
    this.map = sender.getSubInterfaceAt(MAIN_MODAL);
    // Some sessions open only a logical interface. Keep the original absence as
    // part of the identity, so losing a rendered map never becomes a logical one.
    this.interfaceOpens = player.getInterfaceOpens();
    this.opens = sender.getInterruptibleInterfaceOpens();
    trips.set(player, this);
    TaskManager.submit(this);
  }

  rememberPosition() {
    this.tile = tileOf(this.player);
    this.serial = this.player.getTeleportSerial();
  }

  current() {
    const { player } = this;
    const sender = player.getPacketSender();
    return (!this.map || this.map.groupId === GLIDER_MAP) && !unavailable(player)
      && player.getForceMovementGeneration?.() === this.force
      && (this.to || !movementInterrupted(player, this.idleMovement))
      && player.getTeleportSerial() === this.serial && isThere(player, { from: this.tile })
      && player.getInterfaceId() === GLIDER_MAP && player.getInterfaceOpens() === this.interfaceOpens
      && sender.getSubInterfaceAt(MAIN_MODAL) === this.map
      && sender.getInterruptibleInterfaceOpens() === this.opens && !sender.hasInputPrompt()
      && sender.getChatboxGroupId() < 0
      && (!this.to || sender.getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID) === this.overlay);
  }

  execute() {
    const { player, to } = this;
    if (pendingReleases.has(this)) return this.releaseBusy();
    if (trips.get(player) !== this) return this.stop();
    if (!this.current()) return this.close();
    const sender = player.getPacketSender();
    if (!this.busy && sender.getBusyWrites?.() === this.busyWrite && !sender.getVarbit?.(BUSY_VARBIT)) {
      sender.sendVarbit(BUSY_VARBIT, 1);
      this.busyWrite = sender.getBusyWrites?.();
      this.busy = true;
    }
    if (!to) return;
    this.elapsed++;
    if (this.elapsed === 1) {
      if (!questComplete(player, DATA.requires) || !questComplete(player, to.requires, to.minimumStage)
          || !mayLand(player, to) || needsBoardingTalk(player, this.origin)) return this.close();
      player.moveTo(to.location.clone());
      this.landed = true;
      this.rememberPosition();
      api.emitCustomEvent("gnome-gliders:arrived", { player, destination: to });
    } else if (this.elapsed === 3) {
      sender.sendVarbit(PREVIOUS_DESTINATION_VARBIT, to.index);
      player.setAttribute(PREVIOUS_ATTRIBUTE, to.index);
      this.overlay = fade(player, false, this.hud);
    } else if (this.elapsed === 4) {
      this.close();
    }
  }

  releaseBusy() {
    const deferred = pendingReleases.delete(this);
    this.stop();
    const { player } = this;
    const sender = player.getPacketSender();
    if (sender.getBusyWrites?.() === this.busyWrite && !trips.has(player) && !sender.isBusyModal() && player.getInterfaceId() !== BANK
        && (!deferred || player.getInterfaceId() !== GLIDER_MAP) && !player.isTeleportingReturn()) {
      sender.sendVarbit(BUSY_VARBIT, 0);
    }
  }

  close(deferBusy = false) {
    const { player, to } = this;
    if (trips.get(player) !== this) return;
    trips.delete(player);
    const sender = player.getPacketSender();
    const main = sender.getSubInterfaceAt(MAIN_MODAL);
    const replacement = (main?.groupId === GLIDER_MAP && main !== this.map)
      || (player.getInterfaceId() === GLIDER_MAP && player.getInterfaceOpens() !== this.interfaceOpens);
    player.setAttribute(ORIGIN_ATTRIBUTE, null);
    if (to && !replacement && sender.getVarp(PILOT_JOURNEY_VARP) === this.journey) {
      sender.sendConfig(PILOT_JOURNEY_VARP, -1);
    }
    if (!this.busy || replacement) this.stop();
    else if (deferBusy) pendingReleases.add(this);
    else this.releaseBusy();
    if (this.landed && to.multinpcVar) {
      sender.sendVarbit(MULTINPC_VISIBLE_VARBIT, 1);
      sender.sendVarbit(MULTINPC_DEST_VARBIT, to.index);
      player.setAttribute(MULTINPC_ATTRIBUTE, to.index);
    }
    if (to) sender.closeSubInterfaceMount(this.overlay);
    if (this.map?.groupId === GLIDER_MAP && !replacement) sender.closeSubInterfaceMount(this.map);
    if (!replacement && player.getInterfaceId() === GLIDER_MAP) player.setInterfaceId(-1);
    if (to) {
      const queue = player.getMovementQueue();
      if (queue.getBlockMovementGeneration() === this.hold) queue.setBlockMovement(false);
      player.setAttribute(FLYING_ATTRIBUTE, null);
    }
  }
}

function leave({ player }) {
  retireReply(player);
  stopBoardingTalk(player);
  cancelPendingDialogueOpen(player);
  trips.get(player)?.close();
}

function shutdown() {
  shutdowns++;
  for (const player of replies.keys()) retireReply(player);
  for (const player of boardingTalks.keys()) stopBoardingTalk(player);
  for (const trip of pendingReleases) trip.releaseBusy();
  for (const trip of [...trips.values()]) trip.close();
}

function flying(player) {
  return !!trips.get(player)?.to;
}
/**
 * Whether the player may go where the glider lands: a league area still locked refuses, with its
 * own line, through the checks teleports ask (Wiki, Demonic_Pacts_League/Areas: gnome gliders
 * "will require the destination area be unlocked"), so no flight starts only to be sent back.
 */
function mayLand(player, to) {
  return api.core.TeleportHandler.destinationAllowed(player, to.location);
}

function needsBoardingTalk(player, origin) {
  return origin?.pilots.includes(BOARDING_PILOT)
    && player.getInventory().getAmount(api.core.ItemIdentifiers.KARAMJAN_RUM) > 0;
}

function stopBoardingTalk(player) {
  const talk = boardingTalks.get(player);
  if (!talk) return;
  boardingTalks.delete(player);
  player.getPacketSender().closeChatboxFor(talk.owner, talk.mount);
  talk.cancel();
}

function pinBoardingLine(player, talk) {
  const sender = player.getPacketSender();
  if (sender.getChatboxOwner() !== talk.owner || player.getDialogueManager().getOwner() !== talk.owner) {
    boardingTalks.delete(player);
    return;
  }
  talk.mount = sender.getSubInterfaceAt(CHATBOX);
  if (!talk.mount) return stopBoardingTalk(player);
  boardingMounts.add(talk.mount);
  talk.opens = sender.getInterruptibleInterfaceOpens();
}

function currentBoardingTalk(player, talk) {
  const sender = player.getPacketSender();
  const queue = player.getMovementQueue();
  return !gone(player) && !player.isLeavingWorld() && !api.core.Server.isShuttingDown()
    && !queue.isMovementBlocked() && queue.getBlockMovementGeneration() === talk.hold
    && player.getTeleportSerial() === talk.serial && player.getForceMovementGeneration() === talk.force
    && isThere(player, { from: talk.from }) && isThere(player, { npc: talk.pilot })
    && player.getInterfaceId() < 0 && !sender.hasInputPrompt() && sender.getInterruptibleInterfaceOpens() === talk.opens
    && sender.getChatboxOwner() === talk.owner && player.getDialogueManager().getOwner() === talk.owner
    && sender.getSubInterfaceAt(CHATBOX) === talk.mount;
}

function startBoardingTalk(player, pilot) {
  if (!pilot || !isThere(player, { npc: pilot }) || gone(player) || player.isLeavingWorld()
      || api.core.Server.isShuttingDown() || player.getMovementQueue().isMovementBlocked()) return;
  leave({ player });
  const definition = pilot.getCurrentDefinition(player);
  const request = {
    player, npc: pilot, npcId: definition.getId(),
    variant: { page: BOARDING_PILOT, variant: BOARDING_VARIANT }, exact: true, whileTalking: true,
  };
  api.emitCustomEvent("npc-dialogue:start", request);
  const owner = player.getPacketSender().getChatboxOwner();
  if (!request.handled || !owner) return;
  const talk = {
    pilot, owner, cancel: request.cancel, from: tileOf(player), serial: player.getTeleportSerial(),
    force: player.getForceMovementGeneration(), hold: player.getMovementQueue().getBlockMovementGeneration(),
    processed: false,
  };
  boardingTalks.set(player, talk);
  pinBoardingLine(player, talk);
  TaskManager.submit(new class extends Task {
    constructor() { super(1); }
    execute() {
      if (boardingTalks.get(player) === talk && !currentBoardingTalk(player, talk)) stopBoardingTalk(player);
      if (boardingTalks.get(player) !== talk) this.stop();
    }
  }());
}

function continueBoardingTalk(event) {
  const { player, clickedMount } = event;
  const sender = player.getPacketSender(), next = onNextLine(event);
  if (!next && boardingMounts.has(clickedMount) && clickedMount !== sender.getSubInterfaceAt(CHATBOX)) {
    event.handled = true;
    return;
  }
  const talk = boardingTalks.get(player);
  if (!talk || sender.getChatboxOwner() !== talk.owner || sender.getChatboxGroupId() !== event.groupId) return;
  event.handled = true;
  if (!currentBoardingTalk(player, talk)) return stopBoardingTalk(player);
  if (!next && clickedMount !== undefined && clickedMount !== talk.mount) return;
  player.getDialogueManager().handleResume(event.buttonId, event.slot ?? event.action);
  pinBoardingLine(player, talk);
}

function boardingAction(event) {
  if (event.stepId !== BOARDING_ITEM_STEP || event.definition?.getName() !== BOARDING_PILOT) return;
  event.handled = true;
  const { player } = event;
  const talk = boardingTalks.get(player);
  if (!talk || talk.pilot !== event.npc || !currentBoardingTalk(player, talk) || talk.processed) return;
  talk.processed = true;
  const inventory = player.getInventory();
  const id = api.core.ItemIdentifiers.KARAMJAN_RUM;
  if (inventory.getAmount(id) > 0) inventory.deleteNumber(id, 1);
}

function fly(player, from, to, quick, pilot) {
  if (player.getAttribute(FLYING_ATTRIBUTE)) return;
  if (unavailable(player) || player.getMovementQueue?.()?.isMovementBlocked?.() || !mayLand(player, to)) return;
  // Never replace a layer (even another fade) that was there before takeoff.
  if (player.getPacketSender().getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID)) return;
  if (needsBoardingTalk(player, from)) return startBoardingTalk(player, pilot);
  if (quick) leave({ player });
  player.setAttribute(FLYING_ATTRIBUTE, true);
  player.setAttribute(ORIGIN_ATTRIBUTE, null);
  player.getMovementQueue().reset();
  player.getMovementQueue().setBlockMovement(true);
  const sender = player.getPacketSender();
  const journey = (from.index << 14) | to.index;
  sender.sendConfig(PILOT_JOURNEY_VARP, journey);
  const trip = quick ? new GliderTrip(player, pilot, from) : trips.get(player);
  trip.to = to;
  trip.journey = journey;
  trip.hold = player.getMovementQueue().getBlockMovementGeneration();
  trip.hud = {};
  trip.overlay = fade(player, true, trip.hud, quick);
}

function openMap(event, completedBoarding = false) {
  const { player, npc, definition } = event;
  const origin = originOf(npc, definition.getName());
  if (!origin) return false;
  if (unavailable(player) || player.getMovementQueue?.()?.isMovementBlocked?.() || claimedByContent(player, npc)) return true;
  if (!mayFly(player) || player.getAttribute(FLYING_ATTRIBUTE)) return true;
  if (!completedBoarding && needsBoardingTalk(player, origin)) {
    startBoardingTalk(player, npc);
    return true;
  }
  leave({ player });
  player.setAttribute(ORIGIN_ATTRIBUTE, origin.index);
  new GliderTrip(player, npc, origin);
  return true;
}

/**
 * A transcript's "open_interface Gnome glider map" step (Bleemadge's post-Grand Tree menu)
 * opens the same map as the direct Glider option. It cannot open inside the action: the
 * dialogue's own close removes the main interface as the branch ends. So it opens one tick
 * later, allowing that dialogue cleanup to settle (the transcript only establishes the
 * order of actions, not a delay), under a per-request token captured with the player's
 * tile, teleport serial, movement state and interface generation. A walk, close or new
 * dialogue before that tick invalidates the token.
 */
const pendingDialogueOpens = new WeakMap();
const PILOT_VARIANTS = new Map([
  ["Captain Dalbur", "after-the-grand-tree"],
  ["Captain Klemfoodle", "standard-dialogue-after-the-grand-tree"],
  ["Captain Errdo", "standard-dialogue-tree-gnome-stronghold"],
]);

// Leave the escape, crash sites and One Small Favour overrides to their own handlers.
function pilotVariant({ player, npc, definition }) {
  const name = definition?.getName();
  const variant = PILOT_VARIANTS.get(name);
  if (variant && npc && originOf(npc, name) && questComplete(player, DATA.requires)) return { page: name, variant };
  return null;
}

const MAP_TARGETS = new Set(["Gnome glider map", "Glider", "Glider transport"]);
const menus = new WeakMap();
const replies = new Map();
const replyMounts = new WeakSet();
const opensMap = step => step.action === "open_interface" && MAP_TARGETS.has(step.target);

function offerFlight({ player, npc, definition, startedOn, options }) {
  if (!npc || !startedOn || !PILOT_NAMES.includes(definition?.getName())) return;
  const flight = options.find(option => option.steps?.some(opensMap));
  if (!flight || !originOf(npc, definition.getName())) return;
  menus.set(startedOn, {
    movement: movementGeneration(player),
    flight, shutdowns, force: player.getForceMovementGeneration?.(), serial: player.getTeleportSerial(),
    opens: player.getPacketSender().getInterruptibleInterfaceOpens(),
  });
}

function validReply(player, talk) {
  return !unavailable(player) && !movementInterrupted(player, talk.movement)
    && talk.shutdowns === shutdowns && talk.force === player.getForceMovementGeneration?.()
    && talk.serial === player.getTeleportSerial() && isThere(player, { from: talk.startedOn })
    && talk.npc.isRegistered() && isThere(player, { npc: talk.npc })
    && !player.getPacketSender().hasInputPrompt() && player.getInterfaceId() < 0;
}

function retireReply(player) {
  const talk = replies.get(player);
  if (!talk) return;
  replies.delete(player);
  player.getPacketSender().closeChatboxFor(talk.owner, talk.mount);
  talk.cancel();
}

// The native menu owns its choice. Only the two lines leading to the map need a
// separate owner. Pin each presentation before another packet in the batch runs.
function pinReply(player, talk) {
  const sender = player.getPacketSender();
  if (!talk.owner || sender.getChatboxOwner() !== talk.owner || player.getDialogueManager().getOwner() !== talk.owner) {
    replies.delete(player);
    return;
  }
  talk.mount = sender.getSubInterfaceAt(CHATBOX);
  if (!talk.mount) return retireReply(player);
  replyMounts.add(talk.mount);
  talk.opens = sender.getInterruptibleInterfaceOpens();
}

function acceptFlight(event) {
  const { player, npc, npcId, startedOn } = event;
  const menu = menus.get(startedOn);
  if (!menu || event.option !== menu.flight.text) return;
  event.end = true;
  menus.delete(startedOn);
  const talk = { ...menu, startedOn, npc };
  const sender = player.getPacketSender();
  if (!validReply(player, talk) || sender.getInterruptibleInterfaceOpens() !== menu.opens + 1) return;
  retireReply(player);
  const request = { player, npc, npcId, steps: menu.flight.steps, whileTalking: true };
  api.emitCustomEvent("npc-dialogue:start", request);
  if (!request.handled) return;
  talk.cancel = request.cancel;
  talk.owner = sender.getChatboxOwner();
  replies.set(player, talk);
  pinReply(player, talk);
  TaskManager.submit(new class extends Task {
    constructor() { super(1); }
    execute() {
      if (replies.get(player) === talk && !currentReply(player, talk)) retireReply(player);
      if (replies.get(player) !== talk) this.stop();
    }
  }());
}

function currentReply(player, talk) {
  const sender = player.getPacketSender();
  return validReply(player, talk) && sender.getInterruptibleInterfaceOpens() === talk.opens
    && sender.getChatboxOwner() === talk.owner && player.getDialogueManager().getOwner() === talk.owner
    && sender.getSubInterfaceAt(CHATBOX) === talk.mount;
}

function continueFlight(event) {
  const { player, clickedMount } = event;
  // An old pilot Continue must not answer a different conversation, even after
  // the watcher has retired the flight offer.
  if (replyMounts.has(clickedMount) && clickedMount !== player.getPacketSender().getSubInterfaceAt(CHATBOX)) {
    event.handled = true;
    return;
  }
  const talk = replies.get(player);
  if (!talk || event.groupId !== talk.mount.groupId) return;
  if (!currentReply(player, talk)) return retireReply(player);
  event.handled = true;
  if (clickedMount !== undefined && clickedMount !== talk.mount) return;
  player.getDialogueManager().handleResume(event.buttonId, event.slot ?? event.action);
  pinReply(player, talk);
}

function cancelOnInteraction({ player }) {
  if (player) cancelPendingDialogueOpen(player);
}

function cancelPendingDialogueOpen(player) {
  pendingDialogueOpens.delete(player);
}
function openMapFromDialogue(event) {
  if (!opensMap(event)) return;
  const { player, npc, definition } = event;
  if (!npc || !definition || !originOf(npc, definition.getName())) return;
  event.handled = true;
  const boarding = boardingTalks.get(player);
  const completedBoarding = event.stepId === BOARDING_MAP_STEP;
  if (completedBoarding && (!boarding?.processed || boarding.pilot !== npc || !currentBoardingTalk(player, boarding))) return;
  const queue = player.getMovementQueue?.();
  const talk = replies.get(player);
  if (unavailable(player) || queue?.isMovementBlocked?.() || !isThere(player, { npc })) return;
  if (talk && movementInterrupted(player, talk.movement)) return;
  const token = {
    movement: movementGeneration(player),
    shutdowns,
    opens: player.getPacketSender().getInterruptibleInterfaceOpens(),
    force: player.getForceMovementGeneration?.(),
    tile: tileOf(player),
    serial: player.getTeleportSerial?.(),
    destination: queue?.getDestination?.() ?? null,
    lastMove: queue?.getLastMoveCycle?.(),
  };
  pendingDialogueOpens.set(player, token);
  api.core.TaskManager.submit(new api.core.CountdownTask(player, 1, () => {
    if (pendingDialogueOpens.get(player) !== token) return;
    pendingDialogueOpens.delete(player);
    const now = player.getMovementQueue?.();
    if (unavailable(player) || shutdowns !== token.shutdowns || !isThere(player, { from: token.tile })
        || movementInterrupted(player, token.movement)
        || token.force !== player.getForceMovementGeneration?.()
        || token.opens !== player.getPacketSender().getInterruptibleInterfaceOpens()
        || !isThere(player, { npc })) return;
    if (token.serial !== undefined && player.getTeleportSerial?.() !== token.serial) return;
    if (player.busy?.()) return;
    if (token.lastMove !== undefined && now?.getLastMoveCycle?.() !== token.lastMove) return;
    const dest = now?.getDestination?.() ?? null;
    if (dest && !dest.equals?.(token.tile)) return;
    if (!dest && token.destination && !token.destination.equals?.(token.tile)) return;
    openMap({ player, npc, definition }, completedBoarding);
  }));
}

function quickGlide(event) {
  const { player, npc, definition } = event;
  const origin = originOf(npc, definition.getName());
  const to = BY_OPTION.get(definition.getActions()?.[event.clickType - 1]);
  if (!origin || !to) return false;
  if (!mayFly(player) || to.index === origin.index || !questComplete(player, to.requires, to.minimumStage)) return true;
  fly(player, origin, to, true, npc);
  return true;
}

function chooseDestination(event) {
  const buttonId = Number(event.buttonId ?? 0);
  const groupId = event.groupId ?? (buttonId >> 16);
  const childId = event.childId ?? (buttonId & 0xffff);
  if (groupId !== GLIDER_MAP) return;
  const { player } = event;
  const trip = trips.get(player);
  if (!trip || trip.to) return;
  // Both Continue and widget actions carry the mount at enqueue time.
  if (event.clickedMount !== undefined && event.clickedMount !== (trip.map ?? null)) return;
  if (childId === CLOSE_BUTTON) {
    event.handled = true;
    trip.close();
    return;
  }
  const to = BY_BUTTON.get(childId);
  const origin = DESTINATIONS.find((destination) => destination.index === player.getAttribute(ORIGIN_ATTRIBUTE));
  if (!to || !origin || to.index === origin.index || !questComplete(player, to.requires, to.minimumStage)) return;
  if (!trip.current() || !mayFly(player) || !maySetOff(player, { from: trip.tile, menu: GLIDER_MAP })) {
    trip.close();
    return;
  }
  fly(player, origin, to, false, trip.pilot);
}

/** Closing the map without flying. */
function mapClosed({ player, interfaceId }) {
  if (interfaceId === GLIDER_MAP) cancelPendingDialogueOpen(player);
  // Teleports close interfaces before asserting busy. Retire the trip now,
  // but let its next tick see the incoming owner before releasing busy.
  if (interfaceId === GLIDER_MAP && player.getInterfaceId() !== GLIDER_MAP) trips.get(player)?.close(true);
}

function restoreVarbits({ player }) {
  const sender = player.getPacketSender();
  const previous = player.getAttribute(PREVIOUS_ATTRIBUTE);
  if (Number.isInteger(previous)) sender.sendVarbit(PREVIOUS_DESTINATION_VARBIT, previous);
  const multinpc = player.getAttribute(MULTINPC_ATTRIBUTE);
  if (Number.isInteger(multinpc)) {
    sender.sendVarbit(MULTINPC_VISIBLE_VARBIT, 1);
    sender.sendVarbit(MULTINPC_DEST_VARBIT, multinpc);
  }
}

const PILOT_ACTIONS = {
  Glider: openMap,
  ...Object.fromEntries([...BY_OPTION.keys()].map((option) => [option, quickGlide])),
};

module.exports = {
  name: "GnomeGliders",
  description: "Gnome glider pilots: the glider map, flights between destinations with the fade and last-destination option, needing The Grand Tree.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    TaskManager = api.getTaskManager();
    api.persistAttribute(PREVIOUS_ATTRIBUTE);
    api.persistAttribute(MULTINPC_ATTRIBUTE);
    for (const name of PILOT_NAMES) api.onNpcInteraction(name, PILOT_ACTIONS);
    api.onNpcDialogueVariant(pilotVariant);
    api.onCustomEvent("npc-dialogue:menu", offerFlight);
    api.onCustomEvent("npc-dialogue:choice", acceptFlight);
    api.onInterfaceActionClick(continueFlight);
    api.onInterfaceActionClick(continueBoardingTalk);
    api.onInterfaceActionClick(chooseDestination);
    api.onCustomEvent("npc-dialogue:action", boardingAction);
    api.onCustomEvent("npc-dialogue:action", openMapFromDialogue);
    // The client's own close (IF_CLOSE), as opposed to the dialogue's branch-end close.
    api.onCustomEvent("interface:close", cancelOnInteraction);
    api.onBeforeNpcInteraction?.(cancelOnInteraction);
    api.onBeforeObjectInteraction?.(cancelOnInteraction);
    api.onCustomEvent("interface:closed", mapClosed);
    api.onPlayerLogin(restoreVarbits);
    api.onPlayerDisconnect(leave);
    api.onPlayerLogout(leave);
    api.onServerShutdown(shutdown);
    holdSceneClicks(api, flying);
  },
};

module.exports._test = { DESTINATIONS, openMap, quickGlide, chooseDestination, mapClosed, restoreVarbits, originOf, questComplete };
