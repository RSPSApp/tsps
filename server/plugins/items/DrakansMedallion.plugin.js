"use strict";

/**
 * Drakan's medallion (https://oldschool.runescape.wiki/w/Drakan%27s_medallion).
 *
 * Inventory "Teleport" asks where, and its submenu entries (the cache's subops, same four names)
 * go straight to one (rsprox 4266, 4269, 4288); the worn amulet lists the destinations as its own options
 * (the cache's worn params 451-454: Ver Sinhaza, Darkmeyer, Slepe, Castle Drakan). Each is a
 * standard teleport (rsprox recordings 396, 403, 1429, 4266, 4269, 4288: teleport_casting and
 * human_castteleport on the click, the move on tick 3) that cannot go past level 20 Wilderness.
 *
 * - Ver Sinhaza (3649,3230) has no unlock, so A Taste of Hope's reward works at once;
 * - Darkmeyer (3592,3337) is added by Sins of the Father, Castle Drakan by The Blood Moon Rises,
 *   through the "drakan-medallion:destinations" event;
 * - Slepe (3808,9700 on plane 1, the Sisterhood Sanctuary: rsprox 3389 tick 1933) is unlocked by using a Slepey tablet on the
 *   medallion, which uses the tablet up (Wiki: Slepey tablet); a second tablet picked up while one is
 *   held crumbles to dust (Wiki: Slepey tablet). The use sets varbit `slepe_teleport_unlocked`, plays
 *   synth sounds 581 and 3146 (delay 10) and shows both items in objectbox_double; the tablet's
 *   Inspect shows two objectbox pages (rsprox 3389 ticks 1830-1832 and 1888; 3346). docs/drakans-medallion.md.
 */
const SLEPE_UNLOCKED_ATTRIBUTE = "drakans-medallion:slepe-unlocked";
const DESTINATIONS_EVENT = "drakan-medallion:destinations";
const WILDERNESS_LIMIT = 20;
const WORN_OPTION_PARAM = 451;
const FIRST_WORN_OPTION_CLICK = 2;
const PROMPT = "Where would you like to teleport?";
const LOCKED_MESSAGE = "You haven't unlocked that teleport yet.";
const SPARE_TABLET_MESSAGE = "The tablet crumbles to dust as you touch it.";
const SLEPE_UNLOCKED_VARBIT = "slepe_teleport_unlocked";
const TABLET_USED_MESSAGE = "As the medallion and tablet are held together, a surge of power connects the two. "
  + "After a brief moment, the tablet crumbles, and the medallion feels somehow different.";
const INSPECT_MESSAGES = [
  "You inspect the tablet, and sense a magical power, running your fingers over the inscriptions, they tingle as you get a feel for Drakan's power.",
  "He must have stored one of his best spells in this tablet, perhaps he has some sort of device which could utilise it?",
];
const TABLET_USED_SOUNDS = [[581, 0], [3146, 10]];

const VER_SINHAZA = { label: "Ver Sinhaza", tile: { x: 3649, y: 3230, z: 0 } };
const SLEPE = { label: "Slepe", tile: { x: 3808, y: 9700, z: 1 } };
/** The cache's worn option order, which the menu keeps. */
const DESTINATION_ORDER = ["Ver Sinhaza", "Darkmeyer", "Slepe", "Castle Drakan"];

let api = null;
let core = null;

/** Quests label theirs "Castle Drakan." for the prompt; the worn options have no full stop. */
function labelOf(destination) {
  return String(destination.label).replace(/\.$/, "");
}

function destinationsFor(player) {
  const destinations = [VER_SINHAZA];
  if (player.getAttribute(SLEPE_UNLOCKED_ATTRIBUTE) === true) destinations.push(SLEPE);
  api.emitCustomEvent(DESTINATIONS_EVENT, { player, destinations });
  return destinations
    .map((destination) => ({ ...destination, label: labelOf(destination) }))
    .sort((a, b) => DESTINATION_ORDER.indexOf(a.label) - DESTINATION_ORDER.indexOf(b.label));
}

function teleportTo(player, destination) {
  const target = new core.Location(destination.tile.x, destination.tile.y, destination.tile.z);
  if (!core.TeleportHandler.checkReqs(player, target, WILDERNESS_LIMIT)) return;
  core.TeleportHandler.confirm(player, target,
    () => core.TeleportHandler.teleport(player, target, core.TeleportType.NORMAL, false, () => destination.onTeleport?.()), WILDERNESS_LIMIT);
}

function chooseDestination(player) {
  const options = destinationsFor(player).flatMap((destination) => [
    `${destination.label}.`,
    () => teleportTo(player, destination),
  ]);
  api.sendMultiChatboxPrompt(player, PROMPT, ...options);
}

function wornOptionName(itemId, clickType) {
  const index = clickType - FIRST_WORN_OPTION_CLICK;
  if (index < 0) return null;
  return core.CacheDefinitions.getItem(itemId)?.params?.get?.(WORN_OPTION_PARAM + index) ?? null;
}

/** A worn destination option; one the player has not unlocked does nothing. */
function teleportWorn(event) {
  if (event.interfaceId !== core.Equipment.INVENTORY_INTERFACE_ID) return false;
  const option = String(event.option ?? wornOptionName(event.itemId, event.clickType) ?? "");
  const destination = destinationsFor(event.player).find((entry) => entry.label === option);
  if (destination) teleportTo(event.player, destination);
  return destination !== undefined;
}

/**
 * Teleport asks where; one of its submenu entries goes straight there, and an entry the player
 * has not unlocked says so (rsprox 4288: subop 2, Slepe, before the tablet).
 */
function teleportFromInventory(event) {
  const label = event.subOption ? labelOf({ label: event.subOption }) : null;
  if (!label || !DESTINATION_ORDER.includes(label)) {
    chooseDestination(event.player);
    return true;
  }
  const destination = destinationsFor(event.player).find((entry) => entry.label === label);
  if (destination) teleportTo(event.player, destination);
  else event.player.sendMessage(LOCKED_MESSAGE);
  return true;
}

function useSlepeyTablet(event) {
  const { player } = event;
  const tabletSlot = event.usedItemId === core.ItemIdentifiers.SLEPEY_TABLET ? event.usedItemSlot : event.usedWithItemSlot;
  event.handled = true;
  if (player.getAttribute(SLEPE_UNLOCKED_ATTRIBUTE) === true) return;
  player.getInventory().deleteAtSlot(tabletSlot, 1);
  player.setAttribute(SLEPE_UNLOCKED_ATTRIBUTE, true);
  syncSlepeVarbit({ player });
  for (const [sound, delay] of TABLET_USED_SOUNDS) player.getPacketSender().sendSoundEffect(sound, 1, delay, 0);
  const chain = new core.DialogueChainBuilder();
  chain.add(new core.DoubleItemStatementDialogue(0, core.ItemIdentifiers.DRAKANS_MEDALLION, core.ItemIdentifiers.SLEPEY_TABLET,
    TABLET_USED_MESSAGE));
  player.getDialogueManager().startDialogues(chain);
}

/** The cache's own copy of the unlock, sent on the use and again at login. */
function syncSlepeVarbit({ player }) {
  const id = core.CacheDefinitions.getVarbitId(SLEPE_UNLOCKED_VARBIT);
  if (id == null) return;
  const value = player.getAttribute(SLEPE_UNLOCKED_ATTRIBUTE) === true ? 1 : 0;
  const sender = player.getPacketSender();
  if (sender.getVarbit(id) !== value) sender.sendVarbit(id, value);
}

/** Inventory Inspect: two objectbox pages, whether or not Slepe is unlocked (rsprox 3389 tick 1830, 3346). */
function inspectTablet(event) {
  const chain = new core.DialogueChainBuilder();
  INSPECT_MESSAGES.forEach((message, index) => chain.add(new core.ItemStatementDialogue(index, core.ItemIdentifiers.SLEPEY_TABLET, message)));
  event.player.getDialogueManager().startDialogues(chain);
  return true;
}

/** Wiki (Slepey tablet): picking up a second tablet while holding one, it "crumbles to dust as you touch it". */
function crumbleSpareTablet(event) {
  const { player, groundItem } = event;
  const tabletId = core.ItemIdentifiers.SLEPEY_TABLET;
  if (groundItem.getItem?.()?.getId?.() !== tabletId || !player.getInventory().contains(tabletId)) return;
  event.handled = true;
  api.getItemOnGroundManager().deregister(groundItem);
  player.sendMessage(SPARE_TABLET_MESSAGE);
}

function describeTeleports({ list }) {
  // Catalogue event is read-only and includes quest destinations regardless of this target's unlocks.
  const request = { destinations: [VER_SINHAZA, SLEPE] };
  api.emitCustomEvent("drakan-medallion:catalogue", request);
  for (const destination of request.destinations) list.push({ path: ["Jewellery", "Drakan's medallion"],
    key: labelOf(destination), name: labelOf(destination), tile: [destination.tile.x, destination.tile.y, destination.tile.z] });
}

module.exports = {
  name: "DrakansMedallion",
  description: "Drakan's medallion: teleports to Ver Sinhaza, Darkmeyer, Slepe and Castle Drakan from the inventory or worn option, capped at Wilderness level 20.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    api.persistAttribute(SLEPE_UNLOCKED_ATTRIBUTE, false);
    api.onItemAction("Drakan's medallion", {
      Teleport: teleportFromInventory,
      "Ver Sinhaza": teleportWorn,
      Darkmeyer: teleportWorn,
      Slepe: teleportWorn,
      "Castle Drakan": teleportWorn,
    });
    api.onItemOnItem("Slepey tablet", "Drakan's medallion", useSlepeyTablet, { noted: false });
    api.onItemAction("Slepey tablet", { Inspect: inspectTablet });
    api.onCustomEvent("player:bootstrap-complete", syncSlepeVarbit);
    api.onGroundItemPickup(crumbleSpareTablet);
    api.onCustomEvent("adminpanel:teleport-destinations", describeTeleports);
  },
  _test: { crumbleSpareTablet, SPARE_TABLET_MESSAGE, useSlepeyTablet, inspectTablet, syncSlepeVarbit, TABLET_USED_MESSAGE, INSPECT_MESSAGES },
};
