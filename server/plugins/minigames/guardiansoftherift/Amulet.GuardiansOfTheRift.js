"use strict";

// Wiki: Amulet_of_the_eye and the original Transcript:Lumbridge_Guide.
// GOTR's cache flags distinguish finding the locket from actually exchanging it.
const Shared = require("./Shared.GuardiansOfTheRift");
const Records = require("./Records.GuardiansOfTheRift");
const Game = require("./Game.GuardiansOfTheRift");
const PAGE = "Lumbridge Guide";
const QUEST_KEY = "temple_of_the_eye";
const UNLOCK = "gotr_amulet_of_the_eye_obtained";
const OPENED = "gotr_locket_opened";
const AMULETS = ["gotr_amulet_of_the_eye", "gotr_amulet_of_the_eye_red", "gotr_amulet_of_the_eye_green", "gotr_amulet_of_the_eye_blue"];
const LOCKET = "gotr_tarnished_locket";
/** Wiki (Amulet of the Eye): "just south of the portal" (43692 at 3613,9468); TeleportLocationLine 3615,9460. */
const ARRIVAL_TILE = { x: 3615, y: 9460 };
// Cache params for equipment actions, shared with Jewellery.plugin.js.
const WORN_OPTION_PARAM = 451;
const FIRST_WORN_OPTION_CLICK = 2;
// Step ids in Transcript:Lumbridge Guide's standard dialogue ("I lost that amulet you gave me.") and the locket exchange.
const NO_SPACE = "ZSerBk";
const RECLAIM = "z2W5bj";
const EXCHANGE = "HnwS8y";

/**
 * Wiki (Amulet of the Eye): "If the amulet was recoloured before it was destroyed, then it will still be recoloured
 * when it is reclaimed." The last colour seen on the player is kept (index into AMULETS).
 */
const COLOUR_ATTRIBUTE = "guardians-of-the-rift:amulet-colour";

function owns(player) {
  const { Bank } = Shared.core();
  // Bank.owns: inventory, worn and the bank tabs; a placeholder (the id at amount 0) owns nothing.
  const index = AMULETS.findIndex(name => Bank.owns(player, Shared.obj(name)));
  if (index >= 0) player.setAttribute(COLOUR_ATTRIBUTE, index);
  return index >= 0;
}
function rememberColour(player, itemId) {
  Shared.rememberColour(player, itemId, AMULETS, COLOUR_ATTRIBUTE);
}
function noteColour({ player }) {
  if (player?.getInventory && player.getBanks) owns(player);
}
function onApplied({ player, result }) {
  rememberColour(player, result);
}
function onDestroyed({ player, itemId }) {
  rememberColour(player, itemId);
}
/** On a free-to-play world, Destroy on the amulet drops it on the ground (Wiki: Amulet of the Eye). */
function destroyOnFreeWorld(event) {
  return Shared.destroyOnFreeWorld(event, AMULETS.map(Shared.obj));
}
function questDone(player) {
  const request = { player, key: QUEST_KEY, complete: false };
  Shared.api().emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}
function canReclaim(player) {
  return Records.setting(player, UNLOCK) === 1 && questDone(player) && !owns(player);
}
function status(request) {
  request.reclaim = canReclaim(request.player);
}
function onPage(event) {
  return event.pages?.some(({ page }) => page === PAGE);
}
function condition(event) {
  if (!onPage(event) || event.stepId !== NO_SPACE) return null;
  return event.player.getInventory().getFreeSlots() < 1;
}
function action(event) {
  if (!onPage(event) || event.kind !== "message" || ![RECLAIM, EXCHANGE].includes(event.stepId)) return;
  const { player } = event;
  const inventory = player.getInventory();
  const exchange = event.stepId === EXCHANGE;
  const locket = Shared.obj(LOCKET);
  const eligible = exchange ? questDone(player) && Records.setting(player, OPENED) === 1 && !owns(player) && inventory.contains(locket) : canReclaim(player);
  event.handled = true;
  if (!eligible || inventory.getFreeSlots() + (exchange ? 1 : 0) < 1) {
    event.end = true;
    return;
  }
  if (exchange) inventory.deleteNumber(locket, 1);
  const colour = exchange ? 0 : Number(player.getAttribute(COLOUR_ATTRIBUTE)) || 0;
  const amulet = Shared.obj(AMULETS[colour] ?? AMULETS[0]);
  inventory.adds(amulet, 1);
  if (exchange) Records.setSetting(player, UNLOCK, 1);
  event.box = { items: exchange ? [locket, amulet] : [amulet] };
}
function locketOnGuide(event) {
  if (event.itemId !== Shared.obj(LOCKET) || (event.definition ?? event.target?.getDefinition?.())?.getName?.() !== PAGE) return;
  if (!questDone(event.player) || Records.setting(event.player, OPENED) !== 1 || owns(event.player)) return;
  Shared.api().emitCustomEvent("npc-dialogue:start", {
    player: event.player, npc: event.target, npcId: event.target.getId(),
    variant: "giving-him-the-tarnished-locket-first-time",
  });
  event.handled = true;
}
/** The Wiki gives the amulet unlimited teleports to the Temple of the Eye, just south of its portal. */
function teleport(player) {
  const { Location, TeleportHandler, TeleportType } = Shared.core();
  const target = new Location(ARRIVAL_TILE.x, ARRIVAL_TILE.y, 0);
  if (!TeleportHandler.checkReqs(player, target)) return;
  // Leave the game on arrival, as walking out through the barrier does: a teleport from inside the
  // rift does not always pass the temple Area's postLeave (the arrival, by the portal, is south of it).
  TeleportHandler.confirm(player, target, () => TeleportHandler.teleport(player, target, TeleportType.NORMAL, false, () => Game.leave(player)));
}
function wornOption(event) {
  const { CacheDefinitions, Equipment } = Shared.core();
  if (event.interfaceId !== Equipment.INVENTORY_INTERFACE_ID || event.clickType < FIRST_WORN_OPTION_CLICK) return null;
  return CacheDefinitions.getItem(event.itemId)?.params?.get(WORN_OPTION_PARAM + event.clickType - FIRST_WORN_OPTION_CLICK);
}
function amuletAction(event) {
  if (!event.item || !AMULETS.some(name => Shared.obj(name) === event.itemId)) return;
  if (String(event.option ?? wornOption(event) ?? "").toLowerCase() !== "teleport") return;
  event.handled = true;
  teleport(event.player);
}
/**
 * The note inside (Wiki: Transcript:Tarnished locket, "Locket note"; local rsprox recording
 * 20261020T153228 tick 5044 sends these on note's lines 1-12).
 */
const NOTE_LINES = [
  "", "", "To my beloved,", "",
  "While I can't be with you in person right now, I hope",
  "that this locket will remind you of me in the years to",
  "come. I think of you daily, and look forward to our",
  "inevitable reunion.", "", "Your dearest Philly.", "", "",
];
const LOCKET_OPENS = "The locket opens, revealing a note inside.";
const READ_TITLE = "Would you like to read it?";

/** Read it.: gotr_locket_opened is set (what the Lumbridge Guide checks) and the note opens. */
function readLocketNote(player) {
  const { CacheDefinitions } = Shared.core();
  Records.setSetting(player, OPENED, 1);
  const sender = player.getPacketSender();
  NOTE_LINES.forEach((line, index) => sender.sendString(line, CacheDefinitions.getComponentId(`note:line${index + 1}`)));
  sender.sendInterface(Shared.iface("note"));
}

/**
 * Inspect, as the Wiki transcript and the local recording (ticks 4968 and 5040) give it: the
 * locket in an item box, then "Would you like to read it?" with Read it. / Leave it alone.
 * Only Read it. counts as inspecting it (the varbit is set on that choice, tick 5044).
 */
function inspectLocket({ player }) {
  const { DialogueChainBuilder, ItemStatementDialogue, OptionDialogue } = Shared.core();
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new ItemStatementDialogue(0, Shared.obj(LOCKET), LOCKET_OPENS),
    new OptionDialogue(1, {
      executeOption(option) {
        player.getPacketSender().sendInterfaceRemoval();
        if (Number(option) === 1) readLocketNote(player);
      },
    }, "Read it.", "Leave it alone.").setTitle(READ_TITLE),
  ));
  return true;
}
module.exports = {
  _test: { readLocketNote },
  attach(api) {
    api.onCustomEvent("lumbridge-guide:amulet-status", status);
    api.onNpcDialogueCondition(condition);
    api.onCustomEvent("npc-dialogue:action", action);
    api.onItemOnNpc(locketOnGuide);
    api.onItemAction(amuletAction);
    api.persistAttribute(COLOUR_ATTRIBUTE);
    api.onCustomEvent("equipment:changed", noteColour);
    api.onPlayerLogin(noteColour);
    api.onItemAction("Tarnished locket", { Inspect: inspectLocket });
    api.onItemAction("Amulet of the Eye", { Destroy: destroyOnFreeWorld });
    api.onCustomEvent("ornament-kits:applied", onApplied);
    api.onCustomEvent("ornament-kits:reverted", onApplied);
    api.onCustomEvent("destroy-item:destroyed", onDestroyed);
  },
};
