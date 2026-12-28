"use strict";

/**
 * Inside the arena: Minimus's Start-wave and Leave, the intermission screen's buttons, and
 * what death, logging out and logging back in do to a run.
 *
 * Capture: a death shows "Oh dear, you are dead!" and puts you back in the lobby beside Minimus.
 * Wiki: dying is unsafe and your grave is in the lobby; dying, teleporting out or logging out
 * during a run forfeits it. The grave hook below puts the run's death drops there.
 */

const Shared = require("./Shared.Colosseum");
const Run = require("./Run.Colosseum");
const Hud = require("./Hud.Colosseum");
const Scoreboard = require("./Scoreboard.Colosseum");

const MOD_BUTTONS = Shared.COMPONENT.MOD_BUTTONS.map((component) => (Shared.INTERFACE.INTERMISSION << 16) | component);
const CONFIRM_BUTTON = (Shared.INTERFACE.INTERMISSION << 16) | Shared.COMPONENT.CONFIRM;
const CLAIM_CONFIRM_BUTTON = (Shared.INTERFACE.INTERMISSION << 16) | Shared.COMPONENT.CLAIM_CONFIRM;

function ownRun(event) {
  const run = Run.runOf(event.player);
  return run && event.npc?.__colosseumRun === run ? run : null;
}

/** Minimus answers from anywhere in the arena: no walking up to him (as live). */
const MINIMUS_REACH = 64;

/**
 * Live: the intermission screen is a modal - every world click through it is dead input, and not
 * one player move lands inside an intermission window in any of the three live captures. The busy
 * lock covers movement from the tick it lands, but the screen opens a tick before busy on a
 * Start-wave re-open (rsprox.net 1150, t12401-12402), and the world-interaction close would
 * otherwise clear busy and let the very same click walk (the move and the screen's close on one
 * tick). The screen's own buttons are widget clicks, not world interactions, so the offer and
 * Confirm are untouched.
 *
 * Only between waves (a wave already completed): a player can walk away from the pre-wave-1
 * screen on live, so before the first wave the screen is an ordinary interruptible modal and this
 * refusal stands down (Run.openIntermission sets no busy there either).
 */
function refuseWorldInputWhileIntermission(event) {
  const { player } = event;
  const run = Run.runOf(player);
  if (run?.stage !== "intermission" || run.wave < 1 || player.getInterfaceId() !== Shared.INTERFACE.INTERMISSION) return;
  // The inventory click is NOT dead: four live drinks go through the screen and close it (R1
  // t1066 ranging, t3208 restore, t3513 brew, R2 t585 - busy cleared and the screen closed on
  // the drink's own tick, and the click on Minimus after re-opens with the choice warning), so
  // inventory actions are let through to the ordinary world-interaction close.
  if (event.packet) {
    const type = event.packet.type;
    if (type === "inventory_action" || type === "inventory_use_on") return;
    // A click on Minimus himself is not dead either. Live closes the screen and answers with the
    // choice warning (rsprox.net 1156 t16666, t17860, t18186 - each the tick after the screen opened, a click
    // already in flight - and rsprox.net 1234 t116 on a modifier-button press); the interaction then retries
    // two ticks later, warns again and re-opens the screen. Letting the click through gives the
    // same shape in one tick: the ordinary close below, then Start-wave's warning and re-open.
    if (type === "npc_option" && targetsMinimus(event.packet, run)) return;
  }
  event.handled = true;
}

/** The packets that walk the player. */
const WALK_PACKETS = new Set(["move", "pathfind"]);

/**
 * Live: the entrance walk, Sol's landing, the Doom scene and the claim are locked with the busy
 * varbit and no screen, and a walk click through them is dead input (R1 t11 on the entrance).
 * The lock is the Colosseum's own: the core's busy modals (equipment stats, the diary journal,
 * the CA screens) still close and walk on a world click, as on live, so a click is refused only
 * when busy is up with no main screen open, and only for a player in a run or on the entrance.
 * The refusal also keeps the world-interaction close from clearing busy for the same click.
 */
function refuseWalkWhileLocked(event) {
  const { player, packet } = event;
  if (!packet || !WALK_PACKETS.has(packet.type)) return;
  if (!player.getPacketSender().isBusyModal() || player.getInterfaceId() !== -1) return;
  if (!Run.runOf(player) && player.getAttribute(Shared.ATTR.ENTERING) !== true) return;
  event.handled = true;
}

/** Whether an `npc_option` click names this run's Minimus (Start-wave or Leave). */
function targetsMinimus(packet, run) {
  return run.minimus != null && packet.index === run.minimus.getIndex();
}

// The screen's X closes it between waves like any modal: the web client closes its own copy of the
// screen the moment X is clicked and only then tells the server, so the close must run. Minimus,
// who stays where he is, re-opens the same offer. (The old X-close refusal left the server certain
// that 865 was still open while the client showed nothing, and the run was stuck.)

/**
 * The Manticore is "venomous" in the monster data, so the engine's own on-hit roll would envenom
 * the player every fight - live venoms only under Mantimayhem II or III (the venom message is in 7 of 7 public
 * captures that took one of them and in none of the 5 that did not; the plugin's own check, on the
 * orb's land tick, is the only source).
 * The event's handled flag is the engine's own opt-out.
 */
function noAutoVenom(event) {
  if (event.attacker?.__colosseumRun) event.handled = true;
}

function reachMinimus(event) {
  const run = ownRun(event);
  if (run && event.npc === run.minimus) event.range = MINIMUS_REACH;
}

function startWave(event) {
  const run = ownRun(event);
  if (!run || event.npc !== run.minimus) return false;
  // The click's answer: between waves, live warns that the pending choice must be made
  // (Run.openIntermission sends it), then the screen comes back.
  run.openIntermission({ choiceWarning: true });
  return true;
}

function leave(event) {
  const run = ownRun(event);
  if (!run || event.npc !== run.minimus) return false;
  run.askToLeave();
  return true;
}

function pickModifier(event) {
  const run = Run.runOf(event.player);
  if (!run) return false;
  const uid = event.buttonId ?? (((event.groupId ?? 0) << 16) | (event.childId ?? 0));
  run.selectModifier(MOD_BUTTONS.indexOf(uid) + 1);
  return true;
}

function confirm(event) {
  const run = Run.runOf(event.player);
  if (!run) return false;
  run.confirm();
  return true;
}

function claim(event) {
  const run = Run.runOf(event.player);
  if (!run) return false;
  run.claim();
  return true;
}

/**
 * Nothing in a run is safe, and the grave stands in the lobby (Wiki, Fortis Colosseum: "Their grave is also located there. All
 * unprotected items are moved to the grave"). Tradeables went to the lobby floor here instead, and untradeables to a
 * grave at the world spawn (an instance that names no grave tile): one death split in two.
 * The fee is 75% off "until they have completed 100 waves", and "Waves completed in runs where the
 * player died also count" (Wiki, Fortis Colosseum): the scoreboard's waves-completed count.
 */
const DISCOUNTED_WAVES = 100;

function graveInLobby(request) {
  if (!Run.runOf(request.player)) return;
  const at = Shared.loc(Shared.LOBBY_RESPAWN);
  request.tile = { x: at.getX(), y: at.getY(), z: at.getZ() };
  const waves = Number(request.player.getAttribute(Scoreboard.ATTR.WAVES)) || 0;
  if (waves < DISCOUNTED_WAVES) request.feeMultiplier = 0.25;
}

function dieInRun(event) {
  const run = Run.runOf(event.player);
  if (!run) return;
  event.handled = true;
  run.end("death");
  event.player.moveTo(Shared.loc(Shared.LOBBY_RESPAWN));
}

/**
 * The death has the player (the tick after the blow): whatever moves the player out next is that death. A first death that loses items
 * goes to Death's Office (its death hook can answer before dieInRun), and leaving the arena that way was ended as a
 * teleport: the run's Glory and the death on the scoreboard were lost.
 */
function dyingInRun({ player }) {
  const run = Run.runOf(player);
  if (!run) return;
  run.dying = true;
  Hud.drop(run);
}

/** Logged out inside (a crash, or the server stopping mid-run): the run is gone, back to the lobby. */
function returnToLobby({ player }) {
  if (Run.runOf(player)) return;
  if (player.getAttribute(Run.ATTR_RUN) !== true && !Shared.inArena(player.getLocation())) return;
  player.setAttribute(Run.ATTR_RUN, null);
  player.moveTo(Shared.loc(Shared.LOBBY_RESPAWN));
}

/** A surge potion's wait stands still between two waves (Wiki); the Echo Sol Heredit fight has none before it. */
function pauseSurge(query) {
  const run = Run.runOf(query.player);
  if (run && !run.echoToken && run.wave > 0 && (run.stage === "intermission" || run.stage === "starting")) query.paused = true;
}

module.exports = function registerColosseumArena(api) {
  Shared.bind(api);
  api.persistAttribute(Run.ATTR_RUN, undefined, { boundToPlace: true });
  api.onNpcRoute(reachMinimus);
  api.onNpcInteraction("Minimus", { "Start-wave": startWave, Leave: leave });
  api.onInterfaceActionButton(MOD_BUTTONS, pickModifier);
  api.onInterfaceActionButton(CONFIRM_BUTTON, confirm);
  api.onInterfaceActionButton(CLAIM_CONFIRM_BUTTON, claim);
  api.onCustomEvent("gravestones:grave-location", graveInLobby);
  api.onCustomEvent("player:world-input", refuseWorldInputWhileIntermission);
  api.onCustomEvent("player:world-input", refuseWalkWhileLocked);
  api.onCustomEvent("combat:npc-poison", noAutoVenom);
  api.onCustomEvent("surge-potion:paused", pauseSurge);
  api.onPlayerDeath(dieInRun);
  api.onCustomEvent("player:death-held", dyingInRun);
  api.onPlayerLogin(returnToLobby);
};

module.exports.pickModifier = pickModifier;
module.exports.confirm = confirm;
module.exports.dieInRun = dieInRun;
module.exports.dyingInRun = dyingInRun;
