/**
 * Junior Jim on Limbo, the island south-west of the Isle of Souls (Wiki: Limbo).
 *
 * - He takes the player to The Pandemonium (ferries.json "limbo-pandemonium"; its fade and
 *   landing on the dock are ours, no recording has the trip).
 * - "I want to get back on the boat." names the world of the boat the player hopped away from
 *   (rsprox 229/00699 tick 209) and offers to open the world switcher. TSPS is one world, whose
 *   client World Switcher numbers it world 1; the guest hop remembers that world (Sailing).
 *   Opening the switcher mounts the cache's own interface 69 in the logout tab, a tick after
 *   the conversation closes (ours: no recording shows the packet order).
 */
const Common = require("./Common.Ferries");

const LIMBO_JIM_NPC_ID = 15238; // sailing_assistant_limbo
const BACK_TO_LAND = "I want to get back to land.";
const BOAT_MESSAGE_STEP = "7rcWDy";
const OPEN_WORLD_SWITCHER = "The world switcher";
/** The client's World Switcher interface (69) in the logout tab's content pane (161:86). */
const WORLDSWITCHER_GROUP = 69;
const LOGOUT_TAB = 10;
const LOGOUT_TAB_PANE = (161 << 16) | 86;
const DEFAULT_WORLD = 1;

function boatWorld(player) {
  return Common.core?.Sailing?.guestHop?.(player)?.world ?? DEFAULT_WORLD;
}

/** The message step's "<number>" is the boat's world. */
function boatWorldMessage(event) {
  if (event.kind !== "message" || event.stepId !== BOAT_MESSAGE_STEP) return;
  const template = typeof event.step?.styled === "string" && event.step.styled.includes("<number>")
    ? event.step.styled : String(event.text ?? "");
  event.handled = true;
  event.player.sendMessage(template.replace("<number>", String(boatWorld(event.player))));
}

/** "Yes." to the world switcher question: close the talk, then open the switcher in the logout tab. */
function openWorldSwitcher(player) {
  const sender = player.getPacketSender();
  sender.sendTab(LOGOUT_TAB);
  sender.sendSubInterface(LOGOUT_TAB_PANE, WORLDSWITCHER_GROUP, 1);
}

function worldSwitcherAction(event) {
  if (event.action !== "open_interface" || event.target !== OPEN_WORLD_SWITCHER) return;
  event.handled = true;
  event.end = true;
  Common.later(event.player, 1, () => openWorldSwitcher(event.player));
}

/** Leaving for The Pandemonium ends the boat hop: the player is no longer waiting to hop back. */
function clearHopOnTravel(event) {
  if (event.npcId !== LIMBO_JIM_NPC_ID || event.option !== BACK_TO_LAND) return;
  Common.core?.Sailing?.clearGuestHop?.(event.player);
}

function attach(api) {
  api.onCustomEvent("npc-dialogue:action", boatWorldMessage);
  api.onCustomEvent("npc-dialogue:action", worldSwitcherAction);
  api.onCustomEvent("npc-dialogue:choice", clearHopOnTravel);
}

module.exports = { attach, openWorldSwitcher, boatWorld };
