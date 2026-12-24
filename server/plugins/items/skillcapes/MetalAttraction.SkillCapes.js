/**
 * Metal attraction: the undead chicken in a worn Ranging cape, max cape or Ava's device finds a
 * metal item about every 3.5 minutes (Wiki: Ranging cape, "Metal attraction"; Ava's attractor,
 * Ava's accumulator and Ava's assembler, "Collected items"). The player must have moved at least
 * three tiles since the last one. "Commune" turns it off (Options.SkillCapes' JUNK_OFF_ATTRIBUTE,
 * one setting for all of them).
 *
 * The timer is the one rsprox recording 3139 shows (rev 232, a max cape): it goes off every 350
 * ticks from putting the cape on (10349; finds at 10699, 11749, 12449 and 12799), a turn without
 * the three tiles is skipped, and neither Commune nor taking the cape off for a while (10360-10467)
 * moves it. A turn waits for an open window to close, and the next one is counted from there
 * (recording 3329, a max cape: due at 2203 with the bank open, found at 2209 as it closes).
 *
 * - Capes: steel, or mithril once Vorkath's head has been used on the cape, into the inventory.
 * - Devices: iron for the attractor, steel for the accumulator, mithril for the assembler, worn
 *   if it can be, else carried, else dropped underfoot, or swallowed with a burp in the places the
 *   Wiki lists (Ava's device: "Burping undead fowl").
 *
 * Nothing comes while a metal torso is worn (Wiki: "Like Ava's devices, the ranging cape is affected by metallic
 * interference", and the same line for the max cape); AvasAccumulator.plugin.js knows which torsos do that.
 */
const Capes = require("./Common.SkillCapes");

/** The table each Ava's device draws from (Wiki: each device's page). */
const DEVICE_TABLES = { attractor: "iron", accumulator: "steel", assembler: "mithril" };
const BURP = "Ava's contraption makes an odd burping sound.";
/**
 * `anma_magnet`: a find going into the inventory or onto the ground (a device's in rsprox 243/923070
 * and eight more, a max cape's in 3139 and 3329).
 */
const MAGNET_SOUND = 3282;
/** How long a find lies on the ground, where only its finder ever sees it (243/923070 t11275, 243/970676 t3680). */
const GROUND_TICKS = 200;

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

/** Per-player timer of what gathers in the cape slot: ticks since it last went off, and the last find's tile. */
const timers = new WeakMap();

function reset(timer, location) {
  timer.ticks = 0;
  timer.x = location.getX();
  timer.y = location.getY();
}

function movedEnough(from, location) {
  return Math.max(Math.abs(location.getX() - from.x), Math.abs(location.getY() - from.y)) >= Capes.DATA.metalAttraction.moveTiles;
}

/**
 * What gathers in the cape slot, or null: its table, whether it can't find anything now, and what
 * becomes of a find. A cape's go into the inventory only, so a full one stops it.
 */
function gatherer(player) {
  const worn = { player, device: null, blocked: false };
  Capes.api.emitCustomEvent("avas-device:worn", worn);
  if (Capes.hasPerk(player, "RANGED")) {
    const inventory = player.getInventory();
    return {
      table: tableFor(player),
      blocked: worn.blocked || inventory.getFreeSlots() === 0,
      take: (id) => {
        inventory.adds(id, 1);
        playMagnet(player);
      },
    };
  }
  if (!worn.device) return null;
  return {
    table: tables[DEVICE_TABLES[worn.device]],
    blocked: worn.blocked || player.getHitpoints() <= 0,
    take: (id) => wearCarryOrDrop(player, new Capes.core.Item(id, 1)),
  };
}

/** Whether a turn that has come up must wait, as the game's other timers do: a window is open or the player is delayed. */
function mustWait(player) {
  return player.hasBlockingInterface?.() === true || player.isDelayed?.() === true;
}

function process({ player }) {
  if (!player) return;
  let timer = timers.get(player);
  if (timer && (++timer.ticks < Capes.DATA.metalAttraction.intervalTicks || mustWait(player))) return;
  if (!timer && Capes.capeSlotId(player) <= 0) return;
  const source = gatherer(player);
  if (!source) {
    timers.delete(player);
    return;
  }
  const location = player.getLocation();
  if (!timer) {
    timer = {};
    reset(timer, location);
    timers.set(player, timer);
    return;
  }
  timer.ticks = 0;
  if (source.blocked || player.getAttribute(Capes.JUNK_OFF_ATTRIBUTE) === true || !movedEnough(timer, location)) return;
  source.take(roll(source.table));
  reset(timer, location);
}

// --- Where a device's find goes ---------------------------------------------------------------

function wearCarryOrDrop(player, item) {
  if (!wear(player, item)) carryOrDrop(player, item);
}

/**
 * Into the inventory, else onto the ground. "avas-device:drop" `{ player, refused }` asks whether the
 * player stands in one of the places where the Wiki has the chicken swallow the item instead.
 */
function carryOrDrop(player, item) {
  const inventory = player.getInventory();
  if (inventory.getAddableAmount(item) >= 1) {
    inventory.forceAdd(player, item);
  } else {
    const drop = { player, refused: false };
    Capes.api.emitCustomEvent("avas-device:drop", drop);
    if (drop.refused) {
      player.sendMessage(BURP);
      return;
    }
    leaveOnGround(player, item);
  }
  playMagnet(player);
}

function playMagnet(player) {
  player.getPacketSender().sendSoundEffect(MAGNET_SOUND, 1, 0, 255);
}

/** An instance with its own floor lifetime keeps it, as for a monster's drop. */
function leaveOnGround(player, item) {
  const area = player.getPrivateArea();
  Capes.core.ItemOnGroundManager.registerLocation(player, item, player.getLocation().clone(), area,
    { goesGlobal: false, despawnDelay: area?.groundItemDespawnDelay?.() ?? GROUND_TICKS });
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
  timers.delete(player);
}

module.exports = function attachMetalAttraction(api) {
  tables = {
    iron: resolve(Capes.DATA.metalAttraction.iron),
    steel: resolve(Capes.DATA.metalAttraction.steel),
    mithril: resolve(Capes.DATA.metalAttraction.mithril),
  };
  api.onPlayerProcess(process);
  api.onPlayerLogin(forget);
  api.onPlayerLogout(forget);
};

module.exports._test = { process, roll, tableFor, resolve };
