/**
 * Metal attraction: the undead chicken in a worn Ranging cape, max cape or Ava's device finds a
 * metal item about every 3.5 minutes (Wiki: Ranging cape, "Metal attraction"; Ava's attractor,
 * Ava's accumulator and Ava's assembler, "Collected items"). The player must have moved at least
 * three tiles since the last one. "Commune" turns it off (Options.SkillCapes' JUNK_OFF_ATTRIBUTE,
 * one setting for all of them).
 *
 * - Capes: steel, or mithril once Vorkath's head has been used on the cape, into the inventory.
 *   The cape must stay worn: removing it resets the timer.
 * - Devices: iron for the attractor, steel for the accumulator, mithril for the assembler, worn
 *   if it can be, else carried, else dropped underfoot, or swallowed with a burp in the places the
 *   Wiki lists (Ava's device: "Burping undead fowl"). Nothing comes while a metal torso
 *   interferes. The timer is the one rsprox recording 3139 shows (rev 232, a max cape): it goes
 *   off every 350 ticks from putting the cape on (10349; finds at 10699, 11749, 12449 and 12799),
 *   a turn without the three tiles is skipped, and neither Commune nor taking the cape off for a
 *   while (10360-10467) moves it.
 */
const Capes = require("./Common.SkillCapes");

/** The table each Ava's device draws from (Wiki: each device's page). */
const DEVICE_TABLES = { attractor: "iron", accumulator: "steel", assembler: "mithril" };
const BURP = "Ava's contraption makes an odd burping sound.";

let tables;

function resolve(rows) {
  return rows.map(([name, weight]) => ({ id: Capes.objId(name), weight }));
}

function tableFor(player) {
  return player.getAttribute(Capes.VORKATH_UPGRADE_ATTRIBUTE) === true ? tables.mithril : tables.steel;
}

function roll(table, random = Math.random) {
  let value = random() * 2000;
  for (const entry of table) {
    value -= entry.weight;
    if (value < 0) return entry.id;
  }
  return table[table.length - 1].id;
}

/** Per-player tick and last-attraction tile, so the timer survives equipment changes. */
const states = new WeakMap();

function stateFor(player) {
  let state = states.get(player);
  if (!state) {
    const location = player.getLocation();
    state = { ticks: 0, x: location.getX(), y: location.getY(), z: location.getZ() };
    states.set(player, state);
  }
  return state;
}

function reset(state, location) {
  state.ticks = 0;
  state.x = location.getX();
  state.y = location.getY();
  state.z = location.getZ();
}

function movedEnough(from, location) {
  return Math.max(Math.abs(location.getX() - from.x), Math.abs(location.getY() - from.y)) >= Capes.DATA.metalAttraction.moveTiles;
}

function process({ player }) {
  if (!player) return;
  const state = stateFor(player);
  const location = player.getLocation();
  if (!Capes.hasPerk(player, "RANGED") || player.getAttribute(Capes.JUNK_OFF_ATTRIBUTE) === true) {
    reset(state, location);
    return;
  }
  state.ticks++;
  if (state.ticks < Capes.DATA.metalAttraction.intervalTicks) return;
  if (!movedEnough(state, location)) return;
  if (player.getInventory().getFreeSlots() === 0) return;
  player.getInventory().adds(roll(tableFor(player)), 1);
  reset(state, location);
}

// --- Ava's devices --------------------------------------------------------------------------

/** Per-player timer of a worn device: ticks since it last went off, and the last find's tile. */
const deviceTimers = new WeakMap();

function processDevice({ player }) {
  if (!player) return;
  let timer = deviceTimers.get(player);
  if (timer && ++timer.ticks < Capes.DATA.metalAttraction.intervalTicks) return;
  if (!timer && Capes.capeSlotId(player) <= 0) return;
  const worn = { player, device: null, blocked: false };
  Capes.api.emitCustomEvent("avas-device:worn", worn);
  if (!worn.device) {
    deviceTimers.delete(player);
    return;
  }
  const location = player.getLocation();
  if (!timer) {
    timer = {};
    reset(timer, location);
    deviceTimers.set(player, timer);
    return;
  }
  timer.ticks = 0;
  if (worn.blocked || player.getHitpoints() <= 0 || player.getAttribute(Capes.JUNK_OFF_ATTRIBUTE) === true
    || !movedEnough(timer, location)) return;
  const item = new Capes.core.Item(roll(tables[DEVICE_TABLES[worn.device]]), 1);
  if (!wear(player, item)) carryOrDrop(player, item);
  reset(timer, location);
}

/**
 * Into the inventory, else onto the ground. "avas-device:drop" `{ player, refused }` asks whether the
 * player stands in one of the places where the Wiki has the chicken swallow the item instead.
 */
function carryOrDrop(player, item) {
  const inventory = player.getInventory();
  if (inventory.getAddableAmount(item) >= 1) {
    inventory.forceAdd(player, item);
    return;
  }
  const drop = { player, refused: false };
  Capes.api.emitCustomEvent("avas-device:drop", drop);
  if (drop.refused) player.sendMessage(BURP);
  else Capes.core.ItemOnGroundManager.registers(player, item);
}

/**
 * Puts a device's find on when its slot is empty or holds the same stack and the player could
 * equip it (Wiki, Ava's accumulator: the item "will prioritise being equipped over going to the
 * inventory", and a boosted level doesn't count). False leaves it for the inventory. Nobody clicked,
 * so the equip rules are asked with `unprompted`: they refuse without a message or a penalty.
 */
function wear(player, item) {
  const { BonusManager, Equipment, EquipmentRequirements, EquipPacketListener, Flag, PluginManager } = Capes.core;
  const definition = item.getDefinition();
  const slot = definition.getEquipmentType().getSlot();
  if (slot < 0) return false;
  const equipment = player.getEquipment();
  const worn = equipment.forSlot(slot);
  const occupied = equipment.isSlotOccupied(slot);
  // A preset's stack carries its own meta, so a find never joins it.
  const joins = definition.isStackable() && worn.getId() === item.getId() && !worn.getMeta() && equipment.getAddableAmount(item) > 0;
  if (occupied && !joins) return false;
  if (!EquipmentRequirements.meets(player, definition)) return false;
  if (PluginManager.emitCanEquip(player, slot, item, true) === false) return false;
  if (occupied) worn.incrementAmountBy(1);
  else {
    equipment.setItem(slot, item);
    if (slot === Equipment.WEAPON_SLOT) EquipPacketListener.resetWeapon(player, true);
  }
  BonusManager.update(player);
  equipment.refreshItems({ equipped: true, itemId: item.getId(), slot });
  player.getUpdateFlag().flag(Flag.APPEARANCE);
  return true;
}

function forget({ player }) {
  states.delete(player);
  deviceTimers.delete(player);
}

module.exports = function attachMetalAttraction(api) {
  tables = {
    iron: resolve(Capes.DATA.metalAttraction.iron),
    steel: resolve(Capes.DATA.metalAttraction.steel),
    mithril: resolve(Capes.DATA.metalAttraction.mithril),
  };
  api.onPlayerProcess(process);
  api.onPlayerProcess(processDevice);
  api.onPlayerLogin(forget);
  api.onPlayerLogout(forget);
};

module.exports._test = { process, roll, tableFor, resolve };
