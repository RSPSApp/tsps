"use strict";

/**
 * Sailors' amulet (https://oldschool.runescape.wiki/w/Sailors%27_amulet).
 *
 * A law or water rune used on the amulet, inert or charged, with both kinds in the inventory,
 * asks how many charges to add, ten at a time, up to 10,000. Every ten charges cost one law rune
 * and ten water runes, from the inventory only (a staff of water doesn't count). The amulet then
 * shows in an object box with the new total. Charges can't be taken back out. Check gives the
 * count in the chat.
 *
 * Teleport, from the pack's submenu or worn, costs a charge and works up to level 20 Wilderness;
 * the last charge leaves the inert amulet. The Pandemonium is open from the start, the other three
 * once the player has inspected the Sailors' Marker on their docks, amulet or not. Recorded:
 * rsprox.net 907 (Port Roberts, ticks 6490 and 10004: the standard teleport 714 and 111 and
 * the landing on tick 3, two of the Wiki's 3x3 tiles; its marker, tick 1432), 935 (Deepfin
 * Point's marker, tick 639) and 4152 (Red Rock's, tick 508). The other lines are the Wiki's
 * transcripts of the amulet and the marker.
 */

const BankCharges = require("./BankCharges");

const MAX_CHARGES = 10000;
const CHARGES_PER_SET = 10;
const WATER_RUNES_PER_SET = 10;
const LAW_RUNES_PER_SET = 1;
const CHARGES_META_KEY = "sailors-amulet:charges";
const CHARGE_SOUND = 30;
// Cache params for equipment actions, shared with Jewellery.plugin.js.
const WORN_OPTION_PARAM = 451;
const FIRST_WORN_OPTION_CLICK = 2;
const WILDERNESS_LEVEL = 20;
const MARKERS_ATTRIBUTE = "sailors-amulet:markers";
const MARKER_SOUND = 2655; // rec 907 tick 1432.

/** By the cache's option names: the middle of the 3x3 landing (Wiki), and the marker's loc and varbit gamevals. */
const DESTINATIONS = [
  { label: "The Pandemonium", tile: [3058, 2974, 0] },
  { label: "Port Roberts", tile: [1889, 3292, 0], marker: "sailors_marker_roberts", varbit: "sailors_amulet_roberts" },
  { label: "Red Rock", tile: [2797, 2521, 0], marker: "sailors_marker_redrock", varbit: "sailors_amulet_redrock" },
  { label: "Deepfin Point", tile: [1943, 2758, 0], marker: "sailors_marker_deepfin", varbit: "sailors_amulet_deepfin" },
];

let core = null;

function ids() {
  const I = core.ItemIdentifiers;
  return { charged: I.SAILORS_AMULET, inert: I.SAILORS_AMULET_INERT_, law: I.LAW_RUNE, water: I.WATER_RUNE };
}

function charges(item) {
  if (item?.getId?.() !== ids().charged) return 0;
  const saved = Number(item.getMetaValue?.(CHARGES_META_KEY));
  return Number.isFinite(saved) ? Math.max(0, Math.min(MAX_CHARGES, Math.floor(saved))) : 0;
}

function format(count) {
  return count.toLocaleString("en-US");
}

function plural(count) {
  return `${format(count)} charge${count === 1 ? "" : "s"}`;
}

function held(player, amulet) {
  return [player.getInventory(), player.getEquipment()].some((container) => container.getItems().includes(amulet));
}

/** The most charges the carried runes and the room left allow, in whole sets of ten. */
function chargeable(player, amulet) {
  const { law, water } = ids();
  const inventory = player.getInventory();
  const sets = Math.min(
    Math.floor(inventory.getAmount(law) / LAW_RUNES_PER_SET),
    Math.floor(inventory.getAmount(water) / WATER_RUNES_PER_SET),
    Math.floor((MAX_CHARGES - charges(amulet)) / CHARGES_PER_SET),
  );
  return Math.max(0, sets) * CHARGES_PER_SET;
}

function addCharges(player, amulet, requested) {
  const wanted = Math.floor(Number(requested)) || 0;
  // Ours: an amount between the tens rounds down to them.
  const sets = Math.floor(Math.min(wanted, chargeable(player, amulet)) / CHARGES_PER_SET);
  if (sets <= 0) return;
  const { charged, law, water } = ids();
  const amount = sets * CHARGES_PER_SET;
  const total = charges(amulet) + amount;
  const inventory = player.getInventory();
  inventory.deleteNumber(law, sets * LAW_RUNES_PER_SET);
  inventory.deleteNumber(water, sets * WATER_RUNES_PER_SET);
  amulet.setId(charged);
  amulet.setMetaValue(CHARGES_META_KEY, total);
  inventory.refreshItems();
  player.getEquipment().refreshItems();
  player.getPacketSender().sendSound(CHARGE_SOUND, 100, 0);
  const text = `You add ${plural(amount)} to your amulet. It now has ${plural(total)}.`;
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
    .add(new core.ItemStatementDialogue(0, charged, core.ChatTextLayout.wrap(text).join("<br>"))));
}

function charge(player, amulet) {
  if (charges(amulet) >= MAX_CHARGES) {
    // Ours: the full amulet's line.
    player.sendMessage("Your amulet can't hold any more charges.");
    return;
  }
  const most = chargeable(player, amulet);
  if (most <= 0) {
    player.sendMessage("You need one law rune and ten water runes to charge the sailors' amulet.");
    return;
  }
  player.setEnteredAmountAction({ execute: (amount) => {
    // A moved or equipped item may have been cloned since the prompt opened.
    if (!held(player, amulet)) return;
    addCharges(player, amulet, amount);
  } });
  player.getPacketSender().sendEnterAmountPrompt(`How many charges would you like to add? (${CHARGES_PER_SET} - ${format(most)})`);
}

function isAmulet(itemId) {
  const { charged, inert } = ids();
  return itemId === charged || itemId === inert;
}

function isRune(itemId) {
  const { law, water } = ids();
  return itemId === law || itemId === water;
}

function chargeWithRunes(event) {
  const amulet = isAmulet(event.usedItemId) ? event.usedItem : isAmulet(event.usedWithItemId) ? event.usedWithItem : null;
  const otherId = amulet === event.usedItem ? event.usedWithItemId : event.usedItemId;
  if (!amulet || !isRune(otherId)) return;
  event.handled = true;
  charge(event.player, amulet);
}

// ------------------------------------------------------------------ markers

/** The saved markers are one bit each, by the destination's place in DESTINATIONS. */
function unlocked(player, destination) {
  return !destination.marker || (Number(player.getAttribute(MARKERS_ATTRIBUTE)) & (1 << DESTINATIONS.indexOf(destination))) !== 0;
}

function sendMarker(player, destination) {
  player.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId(destination.varbit), 1);
}

/** The varbits aren't saved with the player. */
function sendMarkers({ player }) {
  for (const destination of DESTINATIONS) if (destination.marker && unlocked(player, destination)) sendMarker(player, destination);
}

function inspectMarker({ player, object }) {
  const destination = DESTINATIONS.find(({ marker }) => marker && core.CacheDefinitions.getLocId(marker) === object.getId());
  if (!destination) return false;
  if (unlocked(player, destination)) {
    player.sendMessage("You don't think you can gain anything else by looking at this marker.");
    return true;
  }
  player.setAttribute(MARKERS_ATTRIBUTE, Number(player.getAttribute(MARKERS_ATTRIBUTE)) | (1 << DESTINATIONS.indexOf(destination)));
  sendMarker(player, destination);
  player.getPacketSender().sendSound(MARKER_SOUND, 100, 0);
  const { DialogueChainBuilder, ItemStatementDialogue, StatementDialogue, ChatTextLayout } = core;
  const carried = [player.getInventory(), player.getEquipment()].some((container) => container.getItems().some((item) => isAmulet(item?.getId?.())));
  const feeling = "After inspecting the marker, you get the feeling that you could get back here";
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(carried
    ? new ItemStatementDialogue(0, ids().charged, ChatTextLayout.wrap(`${feeling} with your sailors' amulet.`).join("<br>"))
    : new StatementDialogue(0, `${feeling} somehow.`)));
  return true;
}

// ------------------------------------------------------------------ teleporting

function landing(destination) {
  const [x, y, z] = destination.tile;
  const tiles = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => new core.Location(x + dx, y + dy, z)))
    .filter((tile) => !core.RegionManager.blocked(tile, null));
  return tiles[Math.floor(Math.random() * tiles.length)] ?? new core.Location(x, y, z);
}

function useCharge(player, amulet) {
  const left = charges(amulet) - 1;
  if (left <= 0) {
    amulet.setId(ids().inert);
    player.getUpdateFlag().flag(core.Flag.APPEARANCE); // Worn, the two look different.
  }
  amulet.setMetaValue(CHARGES_META_KEY, left > 0 ? left : undefined);
  player.getInventory().refreshItems();
  player.getEquipment().refreshItems();
}

function teleport(player, amulet, destination) {
  if (!held(player, amulet)) return;
  if (charges(amulet) <= 0) {
    check(player, amulet);
    return;
  }
  if (!unlocked(player, destination)) {
    player.sendMessage("You must find a sailors' marker at that location before teleporting there.");
    return;
  }
  const { TeleportHandler, TeleportType } = core;
  const target = landing(destination);
  if (!TeleportHandler.checkReqs(player, target, WILDERNESS_LEVEL)) return;
  TeleportHandler.confirm(player, target, (carried) => {
    if (charges(carried) <= 0) return;
    useCharge(player, carried);
    TeleportHandler.teleport(player, target, TeleportType.NORMAL, false);
  }, WILDERNESS_LEVEL, { item: amulet });
}

function describeTeleports({ list }) {
  for (const { label, tile } of DESTINATIONS) list.push({ path: ["Jewellery", "Sailors' amulet"], key: label, name: label, tile: [...tile] });
}

function check(player, amulet) {
  player.sendMessage(`The amulet has ${plural(charges(amulet))}.`);
}

function itemAction(event) {
  if (event.itemId !== ids().charged || !event.item) return;
  let optionName = event.option;
  if (!optionName && event.interfaceId === core.Equipment.INVENTORY_INTERFACE_ID && event.clickType >= FIRST_WORN_OPTION_CLICK) {
    optionName = core.CacheDefinitions.getItem(event.itemId)?.params?.get(WORN_OPTION_PARAM + event.clickType - FIRST_WORN_OPTION_CLICK);
  }
  // The pack's Teleport names its destination in the submenu, the worn options name it themselves.
  const destination = DESTINATIONS.find(({ label }) => label === (event.subOption ?? optionName));
  if (destination) teleport(event.player, event.item, destination);
  else if (String(optionName ?? "").toLowerCase() === "check") check(event.player, event.item);
  else return;
  event.handled = true;
}

const BANK_CHARGES = {
  group: 7040, attribute: "bank-charges:sailors-amulet", max: MAX_CHARGES, step: CHARGES_PER_SET, whole: true,
  materials: [["LAW_RUNE", LAW_RUNES_PER_SET], ["WATER_RUNE", WATER_RUNES_PER_SET]],
  read: charges, write: (item, count) => item.setMetaValue(CHARGES_META_KEY, count),
};

module.exports = {
  name: "SailorsAmulet",
  description: "Charges the sailors' amulet with law and water runes, ten charges for one law and ten water runes, up to 10,000, Check shows its charges, and Teleport spends one to go to The Pandemonium or a dock whose Sailors' Marker the player has inspected.",
  members: true,
  register(pluginApi) {
    core = pluginApi.core;
    pluginApi.onItemAction(itemAction);
    pluginApi.onItemOnItem(chargeWithRunes);
    pluginApi.persistAttribute(MARKERS_ATTRIBUTE, 0);
    BankCharges.register(pluginApi, BANK_CHARGES);
    pluginApi.onPlayerLogin(sendMarkers);
    pluginApi.onObjectInteraction("Sailors' Marker", { Inspect: inspectMarker });
    pluginApi.onCustomEvent("adminpanel:teleport-destinations", describeTeleports);
  },
  CHARGES_META_KEY,
  MAX_CHARGES,
  MARKERS_ATTRIBUTE,
  DESTINATIONS,
  _test: { charges, chargeable, addCharges, charge, chargeWithRunes, itemAction },
};
