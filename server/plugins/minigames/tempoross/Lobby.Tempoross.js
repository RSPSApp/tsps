"use strict";

/**
 * The Ruins of Unkah: the ferries, the waiting ship's rope ladder and its departures.
 *
 * Captures (lobby and ferries from ordinary worlds; the ladder's Solo-start from 552/1858/3275):
 * - Climb / Quick-climb: `human_reachforladder` and the player is on the ship at (3134, 2840);
 *   the first aboard starts the departure: "The mission will begin in the next 30 seconds...".
 * - The lobby HUD (687) in the ruins: "Players Ready<br><col=ffffff>None</col>" or the count,
 *   "Next Departure<br><col=ffffff>Awaiting players</col>" or "<n> seconds" in steps of five.
 * - Departure / Solo-start: "The Spirit Anglers weigh anchor and sail you out to face
 *   Tempoross.", jingle 171, sound 2163, the lobby HUD closes and the screen fades; 7 ticks
 *   later the player is aboard the cove's west ship.
 * - Ferries: Sathwood "You ride the little boat south to the Ruins of Unkah.", Nathwood "You ride
 *   the little boat north to Al Kharid.", each with the fade, jingle 171 and sound 2163.
 * Wiki: 35 Fishing; the ship leaves 30 seconds after the first player boards, or at 40 aboard.
 */

const Shared = require("./Shared.Tempoross");
const { Cove } = require("./Cove.Tempoross");
const { Fight } = require("./Fight.Tempoross");
const { died, onTheWay } = require("../../world/Landing");
const { loadTranscripts } = require("../../quests/QuestRuntime");

const { DATA, LOC, INTERFACE, LOBBY_HUD, JINGLE, SOUND, ANIM } = Shared;
const LOBBY = DATA.lobby;

const SAIL_TICKS = 7;
const FERRY_TICKS = 3;
const PUDI = 10583;
/** Spoken to Pudi at the ruins with the Fishing level to board (Wiki, Transcript:Captain Pudi). */
const PUDI_SPOKEN_ATTRIBUTE = "tempoross:pudi-spoken";

/** Ferryman Sathwood's "If the player has (not) spoken to Captain Pudi with level 35 Fishing:", on its own or after the kind of world. */
const PUDI_SPOKEN = /has (not )?spoken to Captain Pudi with level 35 Fishing:$/;
/** His "Yes" to the crossing. The box after it repeats the ferry's own message. */
const SATHWOOD_SAILS = "The player travels to the Ruins of Unkah.";
/** His box below 35 Fishing. The Wiki carries on from it to the fare and the crossing, which the export keeps in the 35+ branch only. */
const SATHWOOD_LEVEL_BOX = "jBQU64", SATHWOOD_SKILLED = "5_B6Fr";

/** His initial talk's level branch (Wiki): the 35-Fishing gate, as boarding checks it; and who Sathwood takes for a friend of Pudi's. */
function answerPudiCondition({ player, stepId, text }) {
  if (!player) return null;
  const spoken = PUDI_SPOKEN.exec(text ?? "");
  if (spoken) {
    if (text.includes("on a free-to-play world") && Shared.core().WorldDefinition.isMembersWorld()) return false;
    return (player.getAttribute(PUDI_SPOKEN_ATTRIBUTE) === true) !== Boolean(spoken[1]);
  }
  if (stepId === "5cNDw4") return Shared.baseLevel(player, "FISHING") < DATA.fishingLevel;
  if (stepId === "O98yyi") return Shared.baseLevel(player, "FISHING") >= DATA.fishingLevel;
  return null;
}

/** Hearing the initial talk through at level 35 ("Aye aye cap'n!") makes later talks subsequent. */
function handlePudiLine(event) {
  const { player, text } = event ?? {};
  if (!player || text !== "Aye aye cap'n!") return;
  if (Shared.baseLevel(player, "FISHING") < DATA.fishingLevel) return;
  const previous = event.before;
  event.before = () => {
    previous?.();
    player.setAttribute(PUDI_SPOKEN_ATTRIBUTE, true);
  };
}

const lobby = {
  /** Players aboard the waiting ship. */
  aboard: new Set(),
  /** Players in the ruins, who see the lobby HUD. */
  watching: new Set(),
  departAt: -1,
  ticks: 0,
  task: null,
};

// ------------------------------------------------------------------ the lobby HUD

function departureText() {
  if (lobby.departAt < 0) return "Awaiting players";
  const seconds = Math.max(0, (lobby.departAt - lobby.ticks) * 0.6);
  return `${Math.max(5, Math.ceil(seconds / 5) * 5)} seconds`;
}

function sendLobbyHud(player) {
  const sender = player.getPacketSender();
  const ready = lobby.aboard.size === 0 ? "None" : String(lobby.aboard.size);
  sender.sendString(`Players Ready<br><col=ffffff>${ready}</col>`, LOBBY_HUD.PLAYERS);
  sender.sendString(`Next Departure<br><col=ffffff>${departureText()}</col>`, LOBBY_HUD.DEPARTURE);
}

function openLobbyHud({ player }) {
  lobby.watching.add(player);
  player.getPacketSender().sendSubInterface(Shared.OVERLAY_HUD_UID, INTERFACE.LOBBY_HUD, 1);
  sendLobbyHud(player);
  ensureTicking();
}

function closeLobbyHud({ player }) {
  lobby.watching.delete(player);
  lobby.aboard.delete(player);
  if (player.isRegistered() && player.getPacketSender().isSubInterfaceOpen(INTERFACE.LOBBY_HUD)) {
    player.getPacketSender().closeSubInterface(Shared.OVERLAY_HUD_UID);
  }
}

function ensureTicking() {
  if (lobby.task) return;
  lobby.task = Shared.repeat(lobby, 1, tickLobby);
}

function tickLobby() {
  lobby.ticks += 1;
  for (const player of [...lobby.aboard]) {
    if (!player.isRegistered() || !Shared.inBox(LOBBY.boat, player.getLocation())) lobby.aboard.delete(player);
  }
  if (lobby.aboard.size === 0) lobby.departAt = -1;
  if (lobby.departAt >= 0 && (lobby.ticks >= lobby.departAt || lobby.aboard.size >= LOBBY.maxPlayers)) {
    lobby.departAt = -1;
    depart([...lobby.aboard]);
    lobby.aboard.clear();
  }
  for (const player of [...lobby.watching]) {
    if (player.isRegistered()) sendLobbyHud(player);
    else lobby.watching.delete(player);
  }
  if (lobby.watching.size === 0 && lobby.aboard.size === 0) {
    lobby.task = null;
    return false;
  }
  return true;
}

// ------------------------------------------------------------------ boarding

function canBoard(player) {
  // A league that locks bosses (Shattered Relics) refuses the way in, and says so.
  const lock = { player: player, name: "Tempoross", notify: true, locked: false };
  Shared.api().emitCustomEvent("league:boss-locked", lock);
  if (lock.locked) return false;
  if (Shared.baseLevel(player, "FISHING") >= DATA.fishingLevel) return true;
  const { DialogueChainBuilder, NpcDialogue, StatementDialogue, EndDialogue } = Shared.core();
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new NpcDialogue(0, PUDI, "Sorry, it's pretty rough out there and you look like you could do with more experience."),
    new StatementDialogue(1, `You need a Fishing level of ${DATA.fishingLevel} to fight Tempoross.`),
    new EndDialogue(2),
  ));
  return false;
}

function onBoat(player) {
  return Shared.inBox(LOBBY.boat, player.getLocation());
}

function climbLadder(player, after) {
  Shared.stopAction(player);
  player.getMovementQueue().reset();
  Shared.later(player, 1, () => Shared.animate(player, ANIM.LADDER));
  Shared.later(player, 2, () => {
    if (player.isRegistered() && !died(player)) after();
  });
}

function board(player, announce) {
  climbLadder(player, () => {
    player.moveTo(Shared.loc(LOBBY.boatTile));
    lobby.aboard.add(player);
    ensureTicking();
    if (lobby.departAt < 0) lobby.departAt = lobby.ticks + LOBBY.departureTicks;
    if (!announce) return;
    Shared.later(player, 1, () => {
      player.getPacketSender().sendSound(SOUND.LADDER_WAIT, 100, 0);
      const seconds = Math.max(5, Math.ceil(((lobby.departAt - lobby.ticks) * 0.6) / 5) * 5);
      player.sendMessage(`The mission will begin in the next ${seconds} seconds...`);
    });
  });
}

function climb({ player, objectId }) {
  if (objectId !== LOC.LADDER) return false;
  if (onBoat(player)) {
    climbLadder(player, () => {
      lobby.aboard.delete(player);
      player.moveTo(Shared.loc(LOBBY.dockTile));
    });
    return true;
  }
  if (canBoard(player)) board(player, true);
  return true;
}

function quickClimb({ player, objectId }) {
  if (objectId !== LOC.LADDER) return false;
  if (onBoat(player)) return climb({ player, objectId });
  if (canBoard(player)) board(player, false);
  return true;
}

function soloStart({ player, objectId }) {
  if (objectId !== LOC.LADDER) return false;
  if (!canBoard(player)) return true;
  lobby.aboard.delete(player);
  climbLadder(player, () => depart([player]));
  return true;
}

/** The ship weighs anchor with everyone aboard; seven ticks later they're in a new cove. */
function depart(players) {
  const crew = players.filter((player) => player.isRegistered());
  if (crew.length === 0) return;
  const onWay = new Map(crew.map((player) => [player, onTheWay(player)]));
  for (const player of crew) {
    lobby.aboard.delete(player);
    Shared.spam(player, "The Spirit Anglers weigh anchor and sail you out to face Tempoross.");
    player.getPacketSender().sendJingle(JINGLE.BOAT, 0);
    player.getPacketSender().sendSound(SOUND.BOAT, 100, 10);
    closeLobbyHud({ player });
    Shared.fade(player, true);
  }
  Shared.later(lobby, SAIL_TICKS, () => {
    const present = crew.filter((player) => player.isRegistered());
    const sailing = present.filter((player) => onWay.get(player)());
    for (const player of present) if (!sailing.includes(player)) Shared.fade(player, false);
    if (sailing.length === 0) return;
    const cove = new Cove();
    sailing.forEach((player, index) => cove.arrive(player, index));
    cove.fight = new Fight(cove);
    cove.fight.setUp();
    for (const player of sailing) Shared.fade(player, false);
  });
}

/** The ladder is climbed from the dock or from the ship's deck beside it. */
function routeToLadder(event) {
  if (event.objectId !== LOC.LADDER) return;
  const { x, y } = event.sourceLocation;
  const tile = Shared.inBox(LOBBY.boat, Shared.loc([x, y, 0])) ? LOBBY.boatTile : LOBBY.dockTile;
  event.destination = { x: tile[0], y: tile[1], z: 0 };
}

// ------------------------------------------------------------------ ferries

function ferry(player, tile, arrive) {
  Shared.stopAction(player);
  Shared.fade(player, true);
  Shared.later(player, FERRY_TICKS, () => {
    if (!player.isRegistered()) return;
    if (died(player)) return void Shared.fade(player, false);
    player.moveTo(Shared.loc(tile));
    arrive();
    player.getPacketSender().sendJingle(JINGLE.BOAT, 0);
    player.getPacketSender().sendSound(SOUND.BOAT, 100, 10);
    Shared.fade(player, false);
  });
}

function toRuins({ player }) {
  ferry(player, LOBBY.ferryArrival, () => Shared.spam(player, "You ride the little boat south to the Ruins of Unkah."));
  return true;
}

/** The step with this id, at any depth. */
function findStep(steps, id) {
  for (const step of steps ?? []) {
    const found = step.id === id ? step : findStep(step.steps, id) ?? findStep(step.options, id);
    if (found) return found;
  }
  return null;
}

/** What both of Sathwood's level branches end with: the fare and the offer to sail. */
function sathwoodOffer() {
  const { steps } = findStep(loadTranscripts(Shared.api())["Ferryman Sathwood"].variants["standard-dialogue"], SATHWOOD_SKILLED);
  return steps.slice(steps.findIndex((step) => step.type === "jump") + 1);
}

/** Sathwood's talk: the offer also follows his level box, and agreeing to it sails. */
function sathwoodTalk(event) {
  if (event.stepId === SATHWOOD_LEVEL_BOX) {
    event.player.sendMessage(event.text);
    event.steps = sathwoodOffer();
    return;
  }
  if (event.handled || event.text !== SATHWOOD_SAILS) return;
  event.handled = true;
  event.end = true;
  toRuins(event);
}

function toAlKharid({ player }) {
  ferry(player, LOBBY.alKharidArrival, () => Shared.spam(player, "You ride the little boat north to Al Kharid."));
  return true;
}

/** The little boats: the one at Al Kharid goes south, the one in the ruins north. */
function boardFerry(event) {
  if (event.objectId !== LOC.FERRY) return false;
  if (Shared.inBox(LOBBY.zone, event.object.getLocation())) return toAlKharid(event);
  return toRuins(event);
}

function pudiVariant(event) {
  if (event?.npcId !== PUDI || !event.player) return null;
  return event.player.getAttribute?.(PUDI_SPOKEN_ATTRIBUTE)
    ? "at-ruins-of-unkah-subsequent-dialogue" : "at-ruins-of-unkah-initial-dialogue";
}

function attachLobby(api) {
  api.persistAttribute(PUDI_SPOKEN_ATTRIBUTE, false);
  api.onNpcDialogueVariant(pudiVariant);
  api.onNpcDialogueCondition(answerPudiCondition);
  api.onCustomEvent("npc-dialogue:line", handlePudiLine);
  api.onCustomEvent("npc-dialogue:action", sathwoodTalk);
  api.onObjectInteraction("Rope ladder", { Climb: climb, "Quick-climb": quickClimb, "Solo-start": soloStart });
  api.onObjectInteraction("Ferry", { Board: boardFerry });
  api.onObjectRoute(routeToLadder);
  api.onNpcInteraction("Ferryman Sathwood", { Ferry: toRuins });
  api.onNpcInteraction("Ferryman Nathwood", { Ferry: toAlKharid });
  api.onZoneEnter(LOBBY.zone, openLobbyHud);
  api.onZoneExit(LOBBY.zone, closeLobbyHud);
}

module.exports = { attachLobby, depart, lobby };
