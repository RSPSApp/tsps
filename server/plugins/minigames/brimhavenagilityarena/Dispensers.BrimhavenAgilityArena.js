"use strict";

/**
 * The world's ticket cycle, the two ways in and out, Cap'n Izzy's fee and the dispensers'
 * Tag option. The cycle is one module-level object in the shared unit: every 100 ticks a new
 * dispenser becomes active, the native hint arrow is moved over it, and each player may tag
 * once per cycle.
 */

const Transitions = require("./Transitions.BrimhavenAgilityArena");
const Shared = require("./Shared.BrimhavenAgilityArena");
const Area = require("./Area.BrimhavenAgilityArena");
const Obstacles = require("./Obstacles.BrimhavenAgilityArena");
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
const { died } = require("../../world/Landing");
const { tileOf } = require("../../world/LastClick");
const { onNextLine } = require("../../world/NextLine");
const HiddenPets = require("../../npcs/pets/Hidden.Pets");

/**
 * Paying and the ladders, as rsprox captures show them (rev 227-237). Paying Cap'n Izzy
 * (Pay, or "Okay, here's 200 coins." in his transcript) takes the fee and sets varbit
 * agilityarena_canenter (5964); it does not move the player. The hut ladder (3617) then climbs
 * down (827, a tick) onto the 3x3 by the exit ladder, sets current_hint_arrow (14192) to 6 and
 * shows the arrow. Unpaid, the Parrot says "Clap 'em in irons!" and continuing takes the fee.
 * The exit ladder (3618) climbs up (828, a tick) to (2808, 3193) and clears both varbits;
 * the fee is paid again for the next visit.
 */
const PARROT = 3853;
const CANENTER_VARBIT = 5964;
const HINT_ARROW_VARBIT = 14192;
const HINT_ARROW_ARENA = 6;
const CLIMB_DOWN = 827;
const CLIMB_UP = 828;
const IZZY_NO_COINS = "No coins, no entrance!";
const IZZY_PAID = "May the wind be in ye sails!";
/** Wiki (Pet, as of 9 September 2026, before one-off pets were let in): said at the way in with a follower. */
const PARROT_SQUAWK = "Squawk!";
const IZZY_NO_FOLLOWERS = "Oi matey! No followers allowed in the arena!";
const REENTRY_DELAY_MS = 60_000;
const REENTRY_AFTER_ATTRIBUTE = "brimhaven-agility-arena:reenter-after";
/** rsprox 227/01738.txt:3031-3046: only the ladder refuses, in the message box (229). */
const REENTRY_WAIT_MESSAGE = "You've only just left the arena. You need a wait at least a minute<br>after leaving before re-entering.";
/** The transcript's hand-over step in "I'd like to use the Agility Arena, please.". */
const TRANSCRIPT_PAY_STEP = "geqhzb";

function hasPaid(player) {
  return player.getAttribute(Shared.PAID_ATTRIBUTE) === true;
}

function reentryCooldownRemaining(player) {
  const until = Number(player.getAttribute(REENTRY_AFTER_ATTRIBUTE)) || 0;
  const remaining = until - Date.now();
  if (until && remaining <= 0) player.setAttribute(REENTRY_AFTER_ATTRIBUTE, null);
  return Math.max(0, remaining);
}

function refuseReentry(player) {
  if (reentryCooldownRemaining(player) === 0) return false;
  const { DialogueChainBuilder, StatementDialogue } = Shared.core();
  // 227/01738.txt:3031-3046: the box's mesbox chat line goes with it, its <br> a space.
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, REENTRY_WAIT_MESSAGE)));
  return true;
}

function markReentryCooldown(player) {
  player.setAttribute(REENTRY_AFTER_ATTRIBUTE, Date.now() + REENTRY_DELAY_MS);
}

function teleportLanded({ player, from, to }) {
  if (!player || !from || !Shared.isInArenaLocation(from)) return;
  if (to && Shared.isInArenaLocation(to)) return;
  markReentryCooldown(player);
  resetOnLeaving(player);
}

function setPaid(player, paid) {
  player.setAttribute(Shared.PAID_ATTRIBUTE, paid ? true : null);
  player.getPacketSender().sendVarbit(CANENTER_VARBIT, paid ? 1 : 0);
}

/** Takes the fee. Returns false (and says so) when the player cannot pay. */
function takeFee(player) {
  const core = Shared.core();
  const inventory = player.getInventory();
  if (inventory.getAmount(core.ItemIdentifiers.COINS) < Shared.ENTRY_FEE) return false;
  inventory.deleteNumber(core.ItemIdentifiers.COINS, Shared.ENTRY_FEE);
  setPaid(player, true);
  return true;
}

function izzySays(player, text, talk) {
  const { DialogueChainBuilder, NpcIdentifiers } = Shared.core();
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    arenaLine(0, NpcIdentifiers.CAPN_IZZY_NO_BEARD, text, talk),
  ));
}

/** Pay (op3): the coins item box, or Izzy's refusal. `talk`: what this answers, if anything. */
function payIzzy({ player }, talk = {}) {
  // Paying during the cooldown is accepted (227/01738.txt:2509-2514); the ladder refuses.
  if (hasPaid(player)) {
    izzySays(player, IZZY_PAID, talk);
    return;
  }
  if (!takeFee(player)) {
    izzySays(player, IZZY_NO_COINS, talk);
    return;
  }
  const { DialogueChainBuilder, ItemStatementDialogue, ItemIdentifiers } = Shared.core();
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new ItemStatementDialogue(0, ItemIdentifiers.COINS, Shared.FEE_MESSAGE),
  ));
}

/** The transcript's "You hand Cap'n Izzy 200 coins." takes the fee, shown with the coins. */
function transcriptPayment(event) {
  if (event.kind !== "message" || event.stepId !== TRANSCRIPT_PAY_STEP) return;
  if (!Transitions.stillTalking(event)) {
    event.end = true;
    return;
  }
  // A fee already paid is not taken again: no coins change hands and Izzy's next line, IZZY_PAID's words, follows (inferred).
  if (hasPaid(event.player)) {
    event.handled = true;
    return;
  }
  if (!takeFee(event.player)) {
    event.end = true;
    return;
  }
  event.box = { items: [Shared.core().ItemIdentifiers.COINS] };
}

/** Izzy's transcript conditions about the fee. */
function answerCondition({ definition, text, player }) {
  if (definition?.getName?.() !== Shared.NPC.IZZY) return null;
  const coins = player.getInventory().getAmount(Shared.core().ItemIdentifiers.COINS);
  if (text === "If the player doesn't have enough coins:") return coins < Shared.ENTRY_FEE;
  if (text === "If the player has enough coins:") return coins >= Shared.ENTRY_FEE;
  return null;
}

const CHATBOX = (162 << 16) | 568;
/** Mount -> the talk it is a line of: an object of its own, as these chains have no owner. */
const arenaMounts = new WeakMap();

function arenaLine(index, npc, text, talk) {
  const { NpcDialogue } = Shared.core();
  return new (class extends NpcDialogue {
    // Play redraws the same line on a new mount. A queued click can still name the old one.
    send(player) {
      super.send(player);
      const mount = player.getPacketSender().getSubInterfaceAt(CHATBOX);
      if (mount?.groupId === 231) arenaMounts.set(mount, talk);
    }
  })(index, npc, text);
}

function guardArenaReply(input) {
  const { player, packet, clickedMount } = input;
  if (clickedMount === undefined || (packet.type !== "dialogue_continue" && packet.type !== "widget_action")) return;
  const group = packet.type === "widget_action" ? packet.groupId : packet.widgetId >>> 16;
  if (group !== 231) return;
  const current = player.getPacketSender().getSubInterfaceAt(CHATBOX);
  if (!onNextLine(input, arenaMounts.get(current)) && clickedMount !== current && (arenaMounts.has(clickedMount) || arenaMounts.has(current))) input.handled = true;
}

/** A random tile of the 3x3 beside the exit ladder (captures land on all of 2804-2806, 9589-9591). */
function entryTile() {
  const core = Shared.core();
  const dx = Math.floor(Math.random() * 3) - 1;
  const dy = Math.floor(Math.random() * 3) - 1;
  return new core.Location(Shared.ENTRY.x + dx, Shared.ENTRY.y + dy, Shared.ENTRY.z);
}

function enterArena(player) {
  if (refuseReentry(player)) return false;
  const core = Shared.core();
  player.performAnimation(new core.Animation(CLIMB_DOWN));
  Transitions.nextTick(player, Transitions.stillComing(player), () => {
    if (!hasPaid(player) || reentryCooldownRemaining(player) > 0 || HiddenPets.refuses(Shared.api(), player)) return;
    player.moveTo(entryTile());
    Shared.stateOf(player);
    player.getPacketSender().sendVarbit(HINT_ARROW_VARBIT, HINT_ARROW_ARENA);
    Shared.sendArrow(player);
  });
  return true;
}

function leaveArena(player) {
  const core = Shared.core();
  player.performAnimation(new core.Animation(CLIMB_UP));
  // Out also for a player whose connection is lost: logging out inside starts the wait before the next visit.
  Transitions.nextTick(player, () => !died(player) && Shared.isInArena(player), () => {
    player.moveTo(new core.Location(Shared.HUT.x, Shared.HUT.y, Shared.HUT.z));
    resetOnLeaving(player);
  });
}

/** Out of the arena by any way: the fee is spent and the arrow goes. */
function resetOnLeaving(player) {
  setPaid(player, false);
  player.getPacketSender().sendVarbit(HINT_ARROW_VARBIT, 0);
  player.getPacketSender().clearHintArrow?.();
  Shared.clearState(player);
}

function climbDown(player) {
  const talk = {};
  // Before the fee, which "Clap 'em in irons!" takes.
  if (HiddenPets.refuses(Shared.api(), player)) {
    const { DialogueChainBuilder, NpcIdentifiers } = Shared.core();
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      arenaLine(0, PARROT, PARROT_SQUAWK, talk),
      arenaLine(1, NpcIdentifiers.CAPN_IZZY_NO_BEARD, IZZY_NO_FOLLOWERS, talk),
    ));
    return;
  }
  // Unpaid, the parrot answers even during the cooldown (227/01738.txt:2448-2454); paid, the ladder refuses.
  if (hasPaid(player)) {
    if (refuseReentry(player)) return;
    enterArena(player);
    return;
  }
  const { DialogueChainBuilder, ActionDialogue } = Shared.core();
  const startedOn = tileOf(player);
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    arenaLine(0, PARROT, "Clap 'em in irons!", talk),
    new ActionDialogue(1, { execute: () => {
      if (Transitions.stillTalking({ player, startedOn })) payIzzy({ player }, talk);
    } }),
  ));
}

/** The hut ladder and the arena's exit ladder, claimed before the generic Ladders plugin moves anyone. */
function claimLadder(request) {
  const { player, objectId } = request;
  if (objectId === Shared.OBJECTS.ENTRANCE_LADDER) {
    climbDown(player);
    request.handled = true;
  } else if (objectId === Shared.OBJECTS.EXIT_LADDER) {
    leaveArena(player);
    request.handled = true;
  }
}

/**
 * Tagging a dispenser: the active one pays a ticket, a voucher and the level-scaled XP. The darts
 * version (3581) tags the same way: its darts are a walk-over trap in the corridors between them
 * (Area unit), and a tag on it pays only the tag XP (rsprox 75 ticks 13549/13580, 1863 tick
 * 2030). An inactive one only complains, and a second tag in the same cycle is refused.
 */
function tagDispenser(event) {
  const { player, objectId, location } = event;
  if (objectId !== Shared.OBJECTS.TICKET_DISPENSER && objectId !== Shared.OBJECTS.DARTS_DISPENSER) return false;
  if (!location) return false;
  const active = Shared.activeTile();
  if (!active || location.x !== active.x || location.y !== active.y) {
    player.sendMessage(Shared.INACTIVE_MESSAGE);
    return;
  }
  if (Shared.stateOf(player).taggedCycle === Shared.cycle.index) {
    player.sendMessage(Shared.REPEAT_MESSAGE);
    return;
  }
  Shared.rewardTag(player);
}

/** The world cycle: ticked once a server tick, advanced every minute. */
let cycleTask = null;

function startCycle() {
  const { Task, TaskManager } = Shared.core();
  Shared.advanceCycle();
  // RSProx recordings show the broken plank sections changing with the one-minute cycle.
  Obstacles.advancePlanks();
  let plankCycle = Shared.cycle.index;
  Area.startBlades();
  cycleTask = new (class extends Task {
    constructor() {
      super(1, Shared.CYCLE_TASK_KEY, false);
    }
    execute() {
      Shared.tick();
      if (Shared.cycle.index !== plankCycle) {
        plankCycle = Shared.cycle.index;
        Obstacles.advancePlanks();
      }
      Area.tickBlades();
    }
  })();
  TaskManager.submit(cycleTask);
}

function shutdown() {
  cycleTask?.stop();
  cycleTask = null;
  Area.stopBlades();
}

/** Logging out inside the arena throws the player into the entrance hut and forgets them. */
function logout({ player }) {
  if (!player) return;
  const core = Shared.core();
  if (Shared.isInArena(player)) {
    // Finish before relocating: Agility's later logout hook must not land us back inside.
    ObstacleRunner.completeNow(player);
    markReentryCooldown(player);
    player.setLocation(new core.Location(Shared.HUT.x, Shared.HUT.y, Shared.HUT.z));
    player.setAttribute(Shared.PAID_ATTRIBUTE, null);
  }
  Shared.clearState(player);
}

/** Any login that still thinks it is in the arena starts outside. */
function login({ player }) {
  if (!player) return;
  if (Shared.isInArena(player)) {
    const core = Shared.core();
    markReentryCooldown(player);
    player.moveTo(new core.Location(Shared.HUT.x, Shared.HUT.y, Shared.HUT.z));
    resetOnLeaving(player);
    return;
  }
  if (hasPaid(player)) player.getPacketSender().sendVarbit(CANENTER_VARBIT, 1);
}

/** Death respawns outside; the world cycle keeps running. */
function death(event) {
  const player = event?.player;
  if (!player || !Shared.isInArena(player)) return;
  const core = Shared.core();
  resetOnLeaving(player);
  player.moveTo(new core.Location(Shared.HUT.x, Shared.HUT.y, Shared.HUT.z));
  event.handled = true;
}

module.exports = (api) => {
  api.persistAttribute(Shared.PAID_ATTRIBUTE);
  api.persistAttribute(Shared.LAPS_ATTRIBUTE);
  api.persistAttribute(REENTRY_AFTER_ATTRIBUTE, 0);
  api.onNpcInteraction(Shared.NPC.IZZY, { Pay: payIzzy });
  api.onCustomEvent("player:input", guardArenaReply);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:action", transcriptPayment);
  api.onCustomEvent("teleport:landed", teleportLanded);
  api.onObjectInteraction("Ticket Dispenser", { Tag: tagDispenser });
  api.onCustomEvent("ladders:climb", claimLadder);
  api.onServerStartup(startCycle);
  api.onServerShutdown(shutdown);
  api.onPlayerLogout(logout);
  api.onPlayerLogin(login);
  api.onPlayerDeath(death);
};

module.exports.enterArena = enterArena;
module.exports.leaveArena = leaveArena;
module.exports.payIzzy = payIzzy;
module.exports.climbDown = climbDown;
module.exports.answerCondition = answerCondition;
module.exports.transcriptPayment = transcriptPayment;
module.exports.hasPaid = hasPaid;
module.exports.tagDispenser = tagDispenser;
module.exports.startCycle = startCycle;
module.exports.shutdown = shutdown;
module.exports.logout = logout;
module.exports.login = login;
module.exports.death = death;
module.exports.claimLadder = claimLadder;
module.exports.reentryCooldownRemaining = reentryCooldownRemaining;
module.exports.refuseReentry = refuseReentry;
module.exports.markReentryCooldown = markReentryCooldown;
module.exports.teleportLanded = teleportLanded;
