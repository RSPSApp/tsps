/**
 * The arena's pickaxe for the Slagilith (Wiki: Pickaxe (Nightmare Zone), scenery 26290 "Pickaxe",
 * examine "You might want this for a Slagilith."): "found on the floor inside the Nightmare Zone when
 * Slagilith is present in the session. Picking it up gives the player a pickaxe variant with the (nz)
 * suffix [...]. The pickaxe can also be equipped directly from the ground, placing the player's
 * currently equipped weapon in their inventory." By Attack level: iron below 20, mithril below 40, rune
 * at 40 and up. Wiki (Rune pickaxe (nz)): "it cannot be taken outside of the Nightmare Zone, and if
 * discarded, can be retrieved from the same place it spawned" (its options: Wield, Discard).
 * Ours: it appears on both of the Wiki map's pins when the dream's first Slagilith spawns, and stays
 * until the dream ends, so Pick-up works as often as the player likes (a discarded pickaxe can be
 * "retrieved from the same place"); the Attack level is the player's base level, as equipment
 * requirements read it too, so the pickaxe given can always be wielded; Equip goes through the
 * inventory, so it needs a free slot even with no weapon wielded; Pick-up and Discard play nothing, and
 * Equip only the wield sound (none recorded); the (nz) pickaxes leave the inventory and the weapon slot
 * as the dream ends.
 */
const Common = require("./Common.NightmareZone");

const PICKAXE_LOC = "nzone_pickaxe";
const PICKAXE_NAME = "<col=ff9040>Pickaxe";
/** The Wiki map's pins, on the dream's template map (nightmare-zone.json `arena`). */
const TILES = Object.freeze([[2268, 4703, 0], [2273, 4683, 0]]);
/** [lowest Attack level, item]: the first row the player's Attack reaches. */
const TIERS = Object.freeze([[40, "RUNE_PICKAXE_NZ_"], [20, "MITHRIL_PICKAXE_NZ_"], [1, "IRON_PICKAXE_NZ_"]]);
const NZ_PICKAXES = Object.freeze(["RUNE_PICKAXE_NZ_", "MITHRIL_PICKAXE_NZ_", "IRON_PICKAXE_NZ_"]);
const NO_SPACE = "You don't have enough inventory space.";

const itemId = (name) => Common.core.ItemIdentifiers[name];

function isSlagilith(boss) {
  return Common.data.bosses[boss]?.forms?.includes("slagilith") === true;
}

/** A boss joined the dream: the first Slagilith brings the pickaxes. */
function bossSpawned(state, boss) {
  if (state.pickaxes || !isSlagilith(boss)) return;
  state.pickaxes = true;
  const { GameObject, ObjectManager, CacheDefinitions } = Common.core;
  const id = CacheDefinitions.getLocId(PICKAXE_LOC);
  for (const tile of TILES) {
    const object = new GameObject(id, state.area.at(tile), 10, 0, state.area);
    ObjectManager.register(object, true);
    state.locs.push(object);
  }
}

function tierFor(player) {
  const attack = player.getSkillManager().getMaxLevel(Common.core.Skill.ATTACK);
  return itemId(TIERS.find(([level]) => attack >= level)[1]);
}

function isArenaPickaxe(player, object) {
  return Common.dreamOf(player) != null && object?.getId?.() === Common.core.CacheDefinitions.getLocId(PICKAXE_LOC);
}

/** Pick-up: the player's (nz) pickaxe goes to the inventory. */
function pickUp({ player, object }) {
  if (!isArenaPickaxe(player, object)) return false;
  const inventory = player.getInventory();
  if (inventory.getFreeSlots() < 1) {
    player.sendMessage(NO_SPACE);
    return true;
  }
  inventory.add(new Common.core.Item(tierFor(player), 1));
  return true;
}

/** Equip: the (nz) pickaxe is wielded; the weapon held moves to the inventory. */
function equip({ player, object }) {
  if (!isArenaPickaxe(player, object)) return false;
  const inventory = player.getInventory();
  if (inventory.getFreeSlots() < 1) {
    player.sendMessage(NO_SPACE);
    return true;
  }
  const id = tierFor(player);
  inventory.add(new Common.core.Item(id, 1));
  const { EquipPacketListener, Inventory } = Common.core;
  EquipPacketListener.equip(player, id, inventory.getSlotForItemId(id), Inventory.INTERFACE_ID);
  return true;
}

/** Discard (in the drop slot, so it is answered before any drop): the (nz) pickaxe is gone, not dropped. */
function discard({ player, slot }) {
  player.getInventory().setItem(slot, new Common.core.Item(-1, 0)).refreshItems();
  return true;
}

/** A dream's end: no (nz) pickaxe leaves the Nightmare Zone. */
function dreamEnded(player) {
  const ids = new Set(NZ_PICKAXES.map(itemId));
  const { BonusManager, Equipment, EquipPacketListener, Flag, Item } = Common.core;
  const inventory = player.getInventory();
  for (const id of ids) {
    const amount = inventory.getAmount(id);
    if (amount > 0) inventory.delete(id, amount);
  }
  const equipment = player.getEquipment();
  if (ids.has(equipment.get?.(Equipment.WEAPON_SLOT)?.getId?.())) {
    equipment.setItem(Equipment.WEAPON_SLOT, new Item(-1, 0)).refreshItems();
    EquipPacketListener.resetWeapon(player, true);
    BonusManager.update(player);
    player.getUpdateFlag().flag(Flag.APPEARANCE);
  }
}

function attachPickaxe(api) {
  api.onObjectInteraction(PICKAXE_NAME, { "Pick-up": pickUp, Equip: equip });
  api.onItemAction("Rune pickaxe (nz)", { Discard: discard });
  api.onItemAction("Mithril pickaxe (nz)", { Discard: discard });
  api.onItemAction("Iron pickaxe (nz)", { Discard: discard });
}

module.exports = { attachPickaxe, bossSpawned, pickUp, equip, dreamEnded, TILES };
