/**
 * Felling axe handles (https://oldschool.runescape.wiki/w/Felling_axe_handle,
 * https://oldschool.runescape.wiki/w/Transcript:Felling_axe_handle): use the handle on any regular
 * axe within a 3x3 area of an anvil with a hammer and confirm; the axe head is reshaped onto the
 * handle. The handle and standard axe are consumed and the matching felling axe is made, with 5
 * Smithing experience and the axe tier's Smithing requirement (Wiki: Felling axe).
 *
 * No recording shows the conversion; the wording, the refusal lines, the confirmation, the
 * levels, the experience and the resulting item are the Wiki's.
 */
const Hammers = require("../../items/Hammers");
const PendingCraft = require("../PendingCraft");

let core = null;
let api = null;
/** Every real item id by display name, built once (the felling axe name is derived from the axe). */
let itemIds = null;

const HANDLE = "Felling axe handle";
const ANVIL_NAMES = new Set(["Anvil", "An experimental anvil", "Rusted anvil"]);
/** A 3x3 area around the anvil, which is one tile in every direction (Wiki). */
const ANVIL_RANGE = 1;
const CONVERT_TICKS = 3;
const SMITHING_XP = 5;
/** The Smithing level each regular axe's conversion needs (Wiki: Felling axe). */
const AXE_NAMES = ["Bronze axe", "Iron axe", "Steel axe", "Black axe", "Mithril axe", "Adamant axe", "Rune axe", "Dragon axe", "3rd Age axe"];
const AXE_LEVELS = new Map([
  ["bronze axe", 1],
  ["iron axe", 1],
  ["steel axe", 6],
  ["black axe", 11],
  ["mithril axe", 21],
  ["adamant axe", 31],
  ["rune axe", 41],
  ["dragon axe", 61],
  ["3rd age axe", 61],
]);
const NEED_ANVIL = (axe) => `You need to be near an anvil to convert your ${axe}.`;
const NEED_HAMMER = (axe) => `You'll need a hammer to convert your ${axe}.`;
const ON_ANVIL = "Use the axe you wish to convert on the anvil or on the felling axe handle.";
const CONFIRM = (axe) => `Are you sure you want to convert your ${axe} into a felling axe? This cannot be undone.`;
const YES = "Yes, convert into a felling axe.";
const NO = "No, keep my standard axe.";
const RESHAPE = "You carefully remove and reshape the axe head...";
const ATTACH = "...and attach it to the felling axe handle.";


function itemId(name) {
  if (!itemIds) {
    itemIds = new Map();
    const count = core.CacheDefinitions.getCounts().items;
    for (let id = 0; id < count; id++) {
      const item = core.CacheDefinitions.getItem(id);
      if (!item || item.noteTemplate >= 0 || item.placeholderTemplate >= 0 || !item.name || item.name === "null") continue;
      if (!itemIds.has(item.name)) itemIds.set(item.name, id);
    }
  }
  return itemIds.get(name) ?? -1;
}

/** The axe's lowercase name without an ornament/inactive suffix, or null when it is not a regular axe. */
function axeBase(name) {
  if (!name) return null;
  const base = name.replace(/ \(or\)$/, "").replace(/ \(inactive\)$/, "");
  return AXE_LEVELS.has(base.toLowerCase()) ? base : null;
}

/** The felling axe a regular axe converts to, or -1. */
function convertibleAxe(id) {
  const name = core.ItemDefinition.forId(id)?.getName?.();
  const base = axeBase(name);
  if (!base) return -1;
  // The ornamented names have no felling counterpart in the cache.
  if (base !== name) return -1;
  return itemId(`${base.slice(0, -4)} felling axe`);
}

/** The Smithing level the axe's conversion needs, or 0 when it does not convert. */
function requiredLevel(id) {
  const base = axeBase(core.ItemDefinition.forId(id)?.getName?.());
  return base ? AXE_LEVELS.get(base.toLowerCase()) : 0;
}

function isAnvil(object) {
  const name = object?.getDefinition?.()?.getName?.() ?? core.CacheDefinitions.getObject(object?.getId?.())?.name;
  return ANVIL_NAMES.has(name);
}

function anvilNear(player) {
  const here = player.getLocation();
  const area = player.getPrivateArea?.();
  core.RegionManager?.loadMapFiles?.(here.getX(), here.getY());
  // Static scenery lives in MapObjects, not World's registered objects; POH furniture is on the area.
  for (let dx = -ANVIL_RANGE; dx <= ANVIL_RANGE; dx++) {
    for (let dy = -ANVIL_RANGE; dy <= ANVIL_RANGE; dy++) {
      const at = new core.Location(here.getX() + dx, here.getY() + dy, here.getZ());
      const hash = core.MapObjects.getHash(at.getX(), at.getY(), at.getZ());
      const shared = core.MapObjects.mapObjects.get(hash) ?? [];
      const owned = area?.getObjects?.().filter((object) => object.getLocation().equals(at)) ?? [];
      for (const object of [...owned, ...shared]) if (isAnvil(object)) return true;
    }
  }
  return false;
}

function finish(player, axeId, fellingId) {
  if (!player.isRegistered?.() || !anvilNear(player) || !Hammers.holdsHammer(core, player)) return;
  if (player.getSkillManager().getCurrentLevel(core.Skill.SMITHING) < requiredLevel(axeId)) return;
  const inventory = player.getInventory();
  if (!inventory.contains(axeId) || !inventory.contains(itemId(HANDLE))) return;
  inventory.deleteNumber(axeId, 1);
  inventory.deleteNumber(itemId(HANDLE), 1);
  inventory.add(new core.Item(fellingId, 1), true);
  const sequence = core.CacheDefinitions.getSeqId("human_smithing");
  if (sequence != null) player.performAnimation(new core.Animation(sequence));
  player.getSkillManager().addExperience(core.Skill.SMITHING, SMITHING_XP);
  player.sendMessage(RESHAPE);
  player.sendMessage(ATTACH);
}

/** Checks the anvil, hammer and level, then asks for confirmation and converts. */
function beginConversion(player, axeId, fellingId) {
  if (!core.WorldDefinition.isMembersWorld()) {
    player.sendMessage("You need to be on a members' world to make that.");
    return;
  }
  const axe = core.ItemDefinition.forId(axeId).getName();
  if (!anvilNear(player)) {
    player.sendMessage(NEED_ANVIL(axe));
    return;
  }
  if (!Hammers.holdsHammer(core, player)) {
    player.sendMessage(NEED_HAMMER(axe));
    return;
  }
  const level = requiredLevel(axeId);
  const smithing = player.getSkillManager().getCurrentLevel(core.Skill.SMITHING);
  if (smithing < level) {
    player.sendMessage(`You need a Smithing level of ${level} to make that.`);
    return;
  }
  api.sendMultiChatboxPrompt(player, CONFIRM(axe),
    YES, () => {
      PendingCraft.start(api, player, CONVERT_TICKS, () => finish(player, axeId, fellingId));
    },
    NO, () => {});
}

/** The handle on any regular axe. */
function convert(event) {
  const { player, usedItemId, usedWithItemId } = event;
  const handle = itemId(HANDLE);
  if (usedItemId !== handle && usedWithItemId !== handle) return false;
  const axeId = usedItemId === handle ? usedWithItemId : usedItemId;
  const fellingId = convertibleAxe(axeId);
  if (fellingId < 0) return false;
  event.handled = true;
  beginConversion(player, axeId, fellingId);
}

/** The handle on an anvil points at the axe; an axe on the anvil converts with a carried handle. */
function useOnAnvil(event) {
  if (event.itemId === itemId(HANDLE)) {
    if (!isAnvil(event.object)) return false;
    event.handled = true;
    event.player.sendMessage(ON_ANVIL);
    return;
  }
  const fellingId = convertibleAxe(event.itemId);
  if (fellingId < 0 || !isAnvil(event.object)) return false;
  if (!event.player.getInventory().contains(itemId(HANDLE))) return false;
  event.handled = true;
  beginConversion(event.player, event.itemId, fellingId);
}

function attach(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  for (const axe of AXE_NAMES) api.onItemOnItem(HANDLE, axe, convert, { noted: false });
  api.onPlayerLogout(({ player }) => PendingCraft.clear(player));
  for (const anvil of ANVIL_NAMES) {
    api.onItemOnObject(HANDLE, anvil, useOnAnvil, { noted: false });
    for (const axe of AXE_NAMES) api.onItemOnObject(axe, anvil, useOnAnvil, { noted: false });
  }
}

module.exports = { attach, convert, useOnAnvil, convertibleAxe, requiredLevel, anvilNear, SMITHING_XP };
