// A boat's cargo hold and the account-wide tools compartment, as plain state operations shared
// by the cargo hold, the sidepanel and the shipwright. What the hold accepts comes from
// plugins/skills/sailing/data/sailing-cargo.json (OSRS Wiki, Cargo hold); behaviour from live captures
// (docs/sailing-osrs-reference.md).
const { ItemDefinition } = require("../../../src/main/typescript/elvarg/game/definition/ItemDefinition");
const { content } = require("./SailingContent.Sailing");
const { cargoCapacityOf } = require("./BoatFacilities.Sailing");

const REPAIR_KIT = 31964;

/** The plugin api, for the one event this module emits (`init`, as Common.PortTasks does). */
let core = null;
let warnedNoCore = false;

function init(pluginApi) {
  core = pluginApi.core;
}

/**
 * Each repair kit and the hitpoints it repairs (Wiki: Repair kits). The sidepanel counts the
 * hold's kits by what they repair: 5 per (wooden) repair kit, as captured.
 */
const REPAIR_KITS = Object.freeze({
  31964: 5, // Repair kit
  31967: 10, // Oak repair kit
  31970: 20, // Teak repair kit
  31973: 30, // Mahogany repair kit
  31976: 40, // Camphor repair kit
  31979: 45, // Ironwood repair kit
  31982: 50, // Rosewood repair kit
});
/** Boat slot 0's hold is inventory 963 (`sailing_boat_1_cargohold`), up to 967. */
const FIRST_CARGO_INVENTORY = 963;
/**
 * The hold is sent as an "other" inventory (id + 32768), which the cache scripts read with
 * invother_getobj; live OSRS does the same (its stop-transmit names 33731 = 963 + 32768).
 */
const OTHER_INVENTORY = 32768;

/**
 * Script 9138 shows a tool in the tools compartment once its quest progress varbit is reached
 * (the captain's log always). Quest plugins normally publish them; the developer command
 * `::sailingtools` can also unlock them for testing.
 */
const TOOL_UNLOCK_VARBITS = { 18314: 50, 18282: 40, 18317: 20, 1895: 40 };
const TOOLS_UNLOCKED_ATTRIBUTE = "sailing:tools-unlocked";

const categoryCache = new Map();

/** The storable category of an item (salvage, cargo, fish, supplies, equipment), or null. */
function categoryOf(itemId) {
  if (categoryCache.has(itemId)) return categoryCache.get(itemId);
  const definition = ItemDefinition.forId(itemId);
  // Part-emptied fish crates: a hold keeps only ids and amounts, so their fish would be lost.
  const unstorable = definition?.isNoted?.() || content().cargo.unstorable.includes(itemId);
  const name = unstorable ? "" : definition?.getName?.() ?? "";
  let found = null;
  for (const [category, rule] of Object.entries(content().cargo.categories)) {
    if (rule.names?.includes(name) || rule.namePrefixes?.some((prefix) => name.startsWith(prefix))) {
      found = category;
      break;
    }
  }
  categoryCache.set(itemId, found);
  return found;
}

/** The tools compartment entry an item belongs to, or undefined. */
function toolFor(itemId) {
  return content().cargo.tools.find((tool) => tool.accept.includes(itemId));
}

function toolAt(slot) {
  return content().cargo.tools.find((tool) => tool.slot === slot);
}

function isStorable(itemId) {
  return toolFor(itemId) !== undefined || categoryOf(itemId) !== null;
}

function isStackable(itemId) {
  return ItemDefinition.forId(itemId)?.isStackable?.() === true;
}

/** The hold's slots: its tier's for the boat's size (BoatFacilities.cargoCapacityOf). */
function capacityOf(boat) {
  return cargoCapacityOf(boat);
}

/** What a hold without room says (video jQSgW57nehw, 1184 s, 28 November 2025: a max capacity of 210). */
function fullLine(boat) {
  return `The cargo hold is full. It has a max capacity of ${capacityOf(boat)}.`;
}

function inventoryIdOf(boat) {
  return FIRST_CARGO_INVENTORY + boat.slot;
}

function sentInventoryIdOf(boat) {
  return inventoryIdOf(boat) + OTHER_INVENTORY;
}

function countIn(boat, itemId) {
  return boat.cargo.reduce((total, slot) => total + (slot?.id === itemId ? slot.amount : 0), 0);
}

function repairKitUses(boat) {
  return Object.entries(REPAIR_KITS).reduce((total, [kit, heals]) => total + countIn(boat, Number(kit)) * heals, 0);
}

/**
 * Stores up to `amount` of an item: a stackable joins its stack (or takes one slot), anything
 * else takes a slot per item. Returns how many were stored.
 */
function store(boat, itemId, amount) {
  const capacity = capacityOf(boat);
  const freeSlot = () => {
    for (let slot = 0; slot < capacity; slot++) if (!boat.cargo[slot]) return slot;
    return -1;
  };
  if (isStackable(itemId)) {
    const stack = boat.cargo.find((slot) => slot?.id === itemId);
    if (stack) {
      stack.amount += amount;
      return amount;
    }
    const slot = freeSlot();
    if (slot < 0) return 0;
    boat.cargo[slot] = { id: itemId, amount };
    return amount;
  }
  let stored = 0;
  while (stored < amount) {
    const slot = freeSlot();
    if (slot < 0) break;
    boat.cargo[slot] = { id: itemId, amount: 1 };
    stored++;
  }
  return stored;
}

/**
 * Takes up to `amount` of the item in `fromSlot`, then from its other slots (a withdraw of 5
 * unstackable items empties five slots). Returns how many were taken.
 */
function take(boat, fromSlot, itemId, amount) {
  const slots = [fromSlot, ...boat.cargo.keys()].filter((slot, index, all) => all.indexOf(slot) === index);
  let taken = 0;
  for (const slot of slots) {
    const entry = boat.cargo[slot];
    if (!entry || entry.id !== itemId || taken >= amount) continue;
    const part = Math.min(entry.amount, amount - taken);
    entry.amount -= part;
    taken += part;
    if (entry.amount <= 0) boat.cargo[slot] = null;
  }
  return taken;
}

/**
 * Makes the hold's cargo fit in `capacity` slots, moving any at or past it into free slots
 * below. False, changing nothing, when there's more cargo than that.
 */
function fitInto(boat, capacity) {
  const occupied = boat.cargo.filter(Boolean).length;
  if (occupied > capacity) return false;
  for (let slot = capacity; slot < boat.cargo.length; slot++) {
    if (!boat.cargo[slot]) continue;
    let free = 0;
    while (boat.cargo[free]) free++;
    boat.cargo[free] = boat.cargo[slot];
    boat.cargo[slot] = null;
  }
  return true;
}

/** Sends the tool unlock varbits if the player has turned them on with `::sailingtools`. */
function sendToolUnlocks(player) {
  if (!player.getAttribute?.(TOOLS_UNLOCKED_ATTRIBUTE)) return;
  for (const [varbit, value] of Object.entries(TOOL_UNLOCK_VARBITS)) {
    player.getPacketSender().sendVarbit(Number(varbit), value);
  }
}

/** Whether the hold carries anything a shipwright's recovery loses. */
function holdsLostOnRecovery(boat) {
  const categories = content().cargo.categories;
  return (boat?.cargo ?? []).some((slot) => slot && categories[categoryOf(slot.id)]?.lostOnRecovery);
}

/** Drops what a shipwright's recovery loses (salvage, courier crates, fish), and says what went. */
function dropLostOnRecovery(boat) {
  const categories = content().cargo.categories;
  const dropped = [];
  boat.cargo = boat.cargo.map((slot) => {
    if (!slot) return null;
    if (!categories[categoryOf(slot.id)]?.lostOnRecovery) return slot;
    dropped.push({ id: slot.id, amount: slot.amount ?? 1 });
    return null;
  });
  return dropped;
}

/**
 * The one way a boat loses hold cargo. Live loses courier crates, bounty items, salvage and
 * trawling fish whenever the boat goes down or is moved with the hold full - a death at sea, a
 * capsize, a teleport off it, Summon Boat, a shipwright's recovery (Wiki: Sailing -> Death &
 * Capsizing; Cargo hold) - and keeps supplies. Every one of those paths calls this, so a lost
 * courier crate's task slot takes the crate back and the source ledger can hand out another
 * (#6878); the port-task plugin does that accounting off `sailing:cargo-lost`.
 */
function loseCargo(player, boat) {
  const crates = dropLostOnRecovery(boat);
  if (crates.length === 0) return crates;
  const emit = core?.PluginManager?.emitCustomEvent;
  if (typeof emit !== "function" || !player) {
    if (!warnedNoCore) {
      warnedNoCore = true;
      console.warn("[sailing cargo] a lost crate was not reported: no plugin api (init) or player, so its task slot still counts it");
    }
    return crates;
  }
  emit.call(core.PluginManager, "sailing:cargo-lost", { player, boat, crates });
  return crates;
}

module.exports = {
  REPAIR_KIT,
  REPAIR_KITS,
  init,
  loseCargo,
  TOOLS_UNLOCKED_ATTRIBUTE,
  sendToolUnlocks,
  categoryOf,
  toolFor,
  toolAt,
  isStorable,
  isStackable,
  capacityOf,
  fullLine,
  inventoryIdOf,
  sentInventoryIdOf,
  countIn,
  repairKitUses,
  store,
  take,
  fitInto,
  dropLostOnRecovery,
  holdsLostOnRecovery,
};
