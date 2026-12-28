"use strict";

// STASH units (Wiki "STASH"): an emote step's hidey-hole loc is built with Construction,
// then stores that step's full outfit. The loc is a multiloc on its own cache varbit.
const Catalogue = require("./Catalogue.TreasureTrails");
const Runtime = require("./Runtime.TreasureTrails");
const { TIERS } = require("./Tiers.TreasureTrails");
const BeginnerData = require("../beginner/Data.BeginnerTreasureTrails");
const Saws = require("../../items/Saws");
const Hammers = require("../../items/Hammers");
const BUILT_ATTRIBUTE = "treasure-trails:stash-built";
const STORED_ATTRIBUTE = "treasure-trails:stash-stored";
const NAILS_PER_UNIT = 10;
const PLANKS_PER_UNIT = 2;
// rsprox_transcripts/227/01768.txt ticks 10836-10837, 227/01858.txt ticks 10728-10729: on reaching the
// unit, busy, human_poh_build and synth 938; a tick later the materials go, the XP and spam line come,
// the unit's varbit is set and busy clears.
const BUILD_SOUND = 938; // synth "poh_build_wood"
const BUILD_TICKS = 1;
// Beginner trails are their own runtime (beginner/), so their tier is not one of TIERS. Costs: Wiki
// "STASH"; rsprox 227/1862 ticks 5132, 5305 and 5528 build all three beginner units.
const BEGINNER = { name: "beginner", label: "Beginner", stash: { level: 12, xp: 150, plank: "PLANK" } };
const building = new WeakSet();
let api;
let core;
let units;

/** Every STASH unit by its base loc id, with the outfit of the emote step it serves. */
function stashes() {
  if (units) return units;
  units = new Map();
  const add = (tier, step) => {
    const definition = core.CacheDefinitions.getObject(step.stash.locId);
    units.set(step.stash.locId, { tier, step, location: step.stash.location, varbit: definition?.transformVarbit ?? -1 });
  };
  for (const step of BeginnerData.load(core).steps) {
    // A beginner outfit is a list of exact items; a unit takes one requirement per item.
    if (step.stash) add(BEGINNER, { ...step, equipment: step.equipment.map(id => ({ anyOf: [id] })) });
  }
  for (const tier of TIERS) {
    if (!tier.stash) continue;
    for (const step of Runtime.data(tier).steps) {
      if (step.family === "emote" && step.stash) add(tier, step);
    }
  }
  return units;
}

function built(player) {
  const value = player.getAttribute(BUILT_ATTRIBUTE);
  return Array.isArray(value) ? value : [];
}

function stored(player) {
  const value = player.getAttribute(STORED_ATTRIBUTE);
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

/** A stored entry is an item id, or `{ id, meta }` for an item with state of its own, such as a staff's charges. */
const idOf = entry => typeof entry === "object" ? entry?.id : entry;

function entryFor(item) {
  const meta = item.getMeta();
  return meta && Object.keys(meta).length ? { id: item.getId(), meta: core.Item.cloneMeta(meta) } : item.getId();
}

/** Read-only ownership question; a built unit alone does not own any outfit items. */
function containsAnyItem(request) {
  if (!request?.player || !Array.isArray(request.itemIds)) return;
  if (Object.values(stored(request.player)).some(items => Array.isArray(items)
      && items.some(entry => request.itemIds.includes(idOf(entry))))) request.contains = true;
}

function nails(inventory) {
  const I = core.ItemIdentifiers;
  // Any one metal except dragon (Wiki "STASH": dragon nails do not work).
  return [I.BRONZE_NAILS, I.IRON_NAILS, I.STEEL_NAILS, I.BLACK_NAILS, I.MITHRIL_NAILS, I.ADAMANTITE_NAILS, I.RUNE_NAILS]
    .find(id => count(inventory, id) >= NAILS_PER_UNIT);
}

function count(inventory, id) {
  return inventory.getItems().reduce((sum, item) => sum + (item && item.getId() === id ? item.getAmount() : 0), 0);
}

/** The level, tools and materials a build needs; the first missing one's line, unless quiet. */
function canBuild(player, unit, quiet = false) {
  const { stash } = unit.tier;
  const inventory = player.getInventory();
  const I = core.ItemIdentifiers;
  const refuse = message => { if (!quiet) player.sendMessage(message); return false; };
  if (player.getSkillManager().getCurrentLevel(core.Skill.CONSTRUCTION) < stash.level) {
    // rsprox_transcripts/227/910209.txt, 910443.txt.
    return refuse("You do not have the required construction level in order to build a STASH unit here.");
  }
  const nail = nails(inventory);
  // Wiki (STASH): "any hammer and saw", carried or wielded (items/Hammers.js, items/Saws.js).
  if (!Hammers.holdsHammer(core, player) || !Saws.holdsSaw(core, player)) {
    // rsprox_transcripts/242/912100.txt; rev 227 (01768.txt ticks 10208, 14258) read "a saw and hammer".
    return refuse("You need a saw and a hammer in order to build a STASH unit here.");
  }
  // Master units also take a gold leaf (Wiki "STASH").
  const extra = (stash.extra ?? []).map(([name, amount]) => [I[name], amount]);
  if (count(inventory, I[stash.plank]) < PLANKS_PER_UNIT || nail == null || extra.some(([id, amount]) => count(inventory, id) < amount)) {
    // rsprox_transcripts/227/910308.txt, 910597.txt.
    return refuse("You do not have the required materials to build a STASH unit here.");
  }
  return true;
}

function build(player, unit) {
  if (building.has(player) || !canBuild(player, unit)) return;
  building.add(player);
  const busy = core.CacheDefinitions.getVarbitId("busy");
  if (busy != null) player.getPacketSender().sendVarbit(busy, 1);
  player.performAnimation(new core.Animation(core.CacheDefinitions.getSeqId("human_poh_build")));
  player.getPacketSender().sendSound(BUILD_SOUND, 1, 0);
  core.TaskManager.submit(new core.CountdownTask(player, BUILD_TICKS, () => {
    building.delete(player);
    if (busy != null) player.getPacketSender().sendVarbit(busy, 0);
    // Not recorded: the materials or tools gone by the next tick; nothing is built then.
    if (player.isRegistered?.() === false || built(player).includes(unit.step.stash.locId) || !canBuild(player, unit, true)) return;
    finishBuild(player, unit);
  }));
}

function finishBuild(player, unit) {
  const { stash } = unit.tier;
  const inventory = player.getInventory();
  const I = core.ItemIdentifiers;
  const extra = (stash.extra ?? []).map(([name, amount]) => [I[name], amount]);
  const nail = nails(inventory);
  inventory.delete(I[stash.plank], PLANKS_PER_UNIT);
  for (const [id, amount] of extra) inventory.delete(id, amount);
  inventory.delete(nail, NAILS_PER_UNIT);
  player.getSkillManager().addExperiences(core.Skill.CONSTRUCTION, stash.xp);
  // rsprox_transcripts/227/01768.txt: a spam line as it is built.
  player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, "You build a STASH unit.");
  player.setAttribute(BUILT_ATTRIBUTE, [...built(player), unit.step.stash.locId]);
  if (unit.varbit >= 0) player.getPacketSender().sendVarbit(unit.varbit, 1);
}

/** Not captured: the shared powered-staff wording for a preset copy. */
const PRESET_TEXT = "Preset items cannot be used for this.";

/**
 * A preset or meta-untradeable copy (Presets.PvpMode tags them) is never stored: it is not the player's own item.
 */
function restricted(item) {
  return item.isPresetItem?.() === true || item.isUntradeable?.() === true || item.isUnbankable?.() === true;
}

/** All Settings "STASH units take equipped items" (451). */
const TAKE_EQUIPPED_VARBIT = 17938;

/** The items of one outfit in `sources`, earlier ones first; `taken` is null when one is missing. */
function findOutfit(outfit, sources) {
  const taken = [];
  for (const requirement of outfit) {
    if (requirement.emptySlot != null) continue;
    const fits = id => requirement.anyOf ? requirement.anyOf.includes(id) :
      core.CacheDefinitions.getItem(id)?.params?.get?.(Catalogue.TRAIL_ITEM_GROUP_PARAM) === requirement.group;
    let found = null, restrictedOnly = false;
    for (const container of sources) {
      const free = (item, index) => item && item.getAmount() > 0 && fits(item.getId())
        && !taken.some(entry => entry.container === container && entry.slot === index);
      const slot = container.getItems().findIndex((item, index) => free(item, index) && !restricted(item));
      if (slot >= 0) { found = { container, slot, entry: entryFor(container.getItems()[slot]) }; break; }
      if (container.getItems().some(free)) restrictedOnly = true;
    }
    if (!found) return { taken: null, restrictedOnly };
    taken.push(found);
  }
  return { taken, restrictedOnly: false };
}

/**
 * Each outfit item comes from the inventory first, then, with "STASH units take equipped items"
 * on, from what the player wears. Where the clue accepts several outfits, any whole one is stored.
 */
function deposit(player, unit) {
  const inventory = player.getInventory();
  const equipment = player.getEquipment();
  const sources = player.getPacketSender().getVarbit?.(TAKE_EQUIPPED_VARBIT) === 1 ? [inventory, equipment] : [inventory];
  const tried = Catalogue.outfitsOf(unit.step).map(outfit => findOutfit(outfit, sources));
  const taken = tried.find(entry => entry.taken)?.taken;
  if (!taken) {
    player.sendMessage(tried.some(entry => entry.restrictedOnly) ? PRESET_TEXT : "You need all the items for this STASH unit's emote clue to store them.");
    return;
  }
  for (const { container, slot } of taken) container.deleteAtSlot(slot, 1);
  inventory.refreshItems();
  if (taken.some(entry => entry.container === equipment)) {
    equipment.refreshItems();
    core.BonusManager.update(player);
    core.WeaponInterfaceManager.assign(player);
    player.getUpdateFlag().flag(core.Flag.APPEARANCE);
    api.emitCustomEvent("equipment:changed", { player });
  }
  player.setAttribute(STORED_ATTRIBUTE, { ...stored(player), [unit.step.stash.locId]: taken.map(({ entry }) => entry) });
  player.sendMessage("You deposit your items into the STASH unit.");
  // A STASH filled, by its tier ("fill a Medium STASH unit"): content that credits the deed.
  api.emitCustomEvent("stash:filled", { player, tier: unit.tier.name });
}

function withdraw(player, unit, items) {
  const inventory = player.getInventory();
  if (inventory.getFreeSlots() < items.length) {
    // rsprox_transcripts/227/910403.txt tick 24413: two items stored, "you need at least 2 free slots".
    player.sendMessage(`You do not have enough free space to withdraw your items from the STASH unit; you need at least ${items.length} free slots.`);
    return;
  }
  // As it went in: a STASH takes a staff at any charge (Wiki, STASH: Iban's staff "can be uncharged"), so an empty one
  // must not come back full, nor a charged one empty.
  for (const entry of items) inventory.forceAdd(player, new core.Item(idOf(entry), 1, entry?.meta));
  const remaining = { ...stored(player) };
  delete remaining[unit.step.stash.locId];
  player.setAttribute(STORED_ATTRIBUTE, remaining);
  player.sendMessage("You withdraw your items from the STASH unit.");
}

function interact(event) {
  if (event.handled) return;
  if (noticeboard(event)) return;
  const unit = stashes().get(event.objectId);
  if (!unit) return;
  event.handled = true;
  const { player } = event;
  if (!built(player).includes(event.objectId)) { build(player, unit); return; }
  // The Bank PIN guards this (Wiki: Bank_PIN); a locked PIN asks first, then reopens it.
  const pin = { player, feature: "stash", resume: () => interact({ ...event, handled: false }) };
  api.emitCustomEvent("bank-pin:guard", pin);
  if (pin.locked) return;
  const items = stored(player)[event.objectId];
  if (Array.isArray(items) && items.length) withdraw(player, unit, items);
  else deposit(player, unit);
}

/**
 * The STASH noticeboard in Watson's house (hidey_hole_noticeboard, Read) charts every unit, built
 * and filled (rsprox.net rec 2804, rev 229, tick 5140). The cache's hidey_build script reads the
 * built bits from the units' own varbits (hh_constructed_*, sent at login and on building) and the
 * filled state two ways: enum 1525's units from hh_inv (576), the stored items in that unit's
 * slot range, and enum 1440's units from the three bitmask arguments (coord x = word, z = bit).
 * Live sends hh_inv in full, runs toplevel_mainmodal_open, opens hidey_holes (493) in the main
 * modal and runs hidey_build; hh_inv stops transmitting when the board closes.
 */
const HIDEY_BUILD_SCRIPT = 1475;
const MAINMODAL_OPEN_SCRIPT = 2524;
const INV_SLOTS_ENUM = 1525;
const FILLED_BITS_ENUM = 1440;

/** A packed cache coord as [x, z]: here the hh_inv slot range or the bitmask word and bit. */
function coordXZ(coord) {
  return [(coord >> 14) & 0x3fff, coord & 0x3fff];
}

function readNoticeboard(player) {
  const C = core.CacheDefinitions;
  const filled = stored(player);
  const isFilled = locId => Array.isArray(filled[locId]) && filled[locId].length > 0;
  const slots = [];
  let capacity = 0;
  const slotUnits = C.getEnumValues(INV_SLOTS_ENUM);
  for (const [locId, coord] of slotUnits) {
    const [first, last] = coordXZ(Number(coord));
    capacity = Math.max(capacity, last + 1);
    if (!isFilled(locId)) continue;
    filled[locId].slice(0, last - first + 1).forEach((entry, index) => { slots[first + index] = { id: idOf(entry), amount: 1 }; });
  }
  const words = [0, 0, 0];
  for (const [locId, coord] of C.getEnumValues(FILLED_BITS_ENUM)) {
    // hh_get_status reads an enum 1525 unit from hh_inv only, never its 1440 bit; and two of those
    // bits (50739's word 2 bit 31, 34953's word 3 bit 12) are what it reads for 29032 and 29057.
    if (slotUnits.has(locId)) continue;
    const [word, bit] = coordXZ(Number(coord));
    if (isFilled(locId) && word >= 1 && word <= words.length) words[word - 1] |= 1 << bit;
  }
  const board = C.getInterfaceId("hidey_holes");
  const sender = player.getPacketSender();
  sender.sendInventory(C.getInventoryId("hh_inv"), capacity, slots, board);
  sender.sendInterfaceScript(MAINMODAL_OPEN_SCRIPT, [-1, -1]);
  sender.sendInterface(board);
  sender.sendInterfaceScript(HIDEY_BUILD_SCRIPT, words);
}

/** The noticeboard's Read; true when it was the board. */
function noticeboard(event) {
  if (event.objectId !== core.CacheDefinitions.getLocId("hidey_hole_noticeboard")) return false;
  event.handled = true;
  readNoticeboard(event.player);
  return true;
}

/**
 * View on the S.T.A.S.H chart built in a house's study (poh_wallchart_4, a Construction wall chart)
 * opens the same chart as the noticeboard (rsprox.net rec 2804, rev 229, ticks 5337-5338 and 5664:
 * hh_inv, toplevel_mainmodal_open, hidey_holes, hidey_build). Its Remove is build mode's.
 */
function viewChart(event) {
  readNoticeboard(event.player);
  return true;
}

function viewPortableChart(event) {
  if (!event.handled && event.objectId === core.CacheDefinitions.getLocId("poh_wallchart_4") &&
      event.option?.toLowerCase() === "view") event.handled = viewChart(event);
}

function restore({ player }) {
  for (const locId of built(player)) {
    const unit = stashes().get(locId);
    if (unit?.varbit >= 0) player.getPacketSender().sendVarbit(unit.varbit, 1);
  }
}

module.exports = function attachStash(pluginApi) {
  api = pluginApi;
  core = api.core;
  units = null;
  api.persistAttribute(BUILT_ATTRIBUTE, []);
  api.persistAttribute(STORED_ATTRIBUTE, {});
  api.onCustomEvent("treasure-trails:stash-contains-any", containsAnyItem);
  api.onBeforeObjectInteraction(interact);
  api.onObjectInteraction("S.T.A.S.H chart", { View: viewChart });
  api.onCustomEvent("construction:portable-furniture-action", viewPortableChart);
  api.onPlayerLogin(restore);
  // "treasure-trails:stashes" { list }: every STASH unit, built or not, as { tier, location } (a league relic's clue compass).
  api.onCustomEvent("treasure-trails:stashes", (request) => {
    if (!Array.isArray(request?.list)) return;
    for (const unit of stashes().values()) request.list.push({ tier: unit.tier.name, location: unit.location });
  });
};

Object.assign(module.exports, { BUILT_ATTRIBUTE, STORED_ATTRIBUTE, stashes, interact, restore, noticeboard, readNoticeboard, viewChart });
