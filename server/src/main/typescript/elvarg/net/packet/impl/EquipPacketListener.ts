import { WeaponInterfaceManager } from "../../../game/content/combat/WeaponInterfaceManager";
import { Server } from "../../../Server";
import { PluginManager } from "../../../plugins/PluginManager";
import { EquipmentSounds } from "../../../game/definition/EquipmentSounds";
import { Sounds } from "../../../game/Sounds";
import { Wilderness } from "../../../game/content/wilderness/Wilderness";
import { EquipmentRequirements } from "../../../game/model/equipment/EquipmentRequirements";
import { lazyRequire } from "../../../util/LazyRequire";

const getInventoryCtor = lazyRequire(() =>
  require("../../../game/model/container/impl/Inventory")
    .Inventory as typeof import("../../../game/model/container/impl/Inventory").Inventory);
const getEquipmentCtor = lazyRequire(() =>
  require("../../../game/model/container/impl/Equipment")
    .Equipment as typeof import("../../../game/model/container/impl/Equipment").Equipment);
const getItemCtor = lazyRequire(() =>
  require("../../../game/model/Item")
    .Item as typeof import("../../../game/model/Item").Item);
const getFlagEnum = lazyRequire(() =>
  require("../../../game/model/Flag")
    .Flag as typeof import("../../../game/model/Flag").Flag);
const getBonusManager = lazyRequire(() =>
  require("../../../game/model/equipment/BonusManager")
    .BonusManager as typeof import("../../../game/model/equipment/BonusManager").BonusManager);
const getCombatSpecial = lazyRequire(() =>
  require("../../../game/content/combat/CombatSpecial")
    .CombatSpecial as typeof import("../../../game/content/combat/CombatSpecial").CombatSpecial);
const getAutocasting = lazyRequire(() =>
  require("../../../game/content/combat/magic/Autocasting")
    .Autocasting as typeof import("../../../game/content/combat/magic/Autocasting").Autocasting);

export class EquipPacketListener {
  private static readonly EQUIPMENT_SLOTS = [0, 1, 2, 3, 4, 5, 7, 9, 10, 12, 13];
  public static readonly PRESERVE_INTERFACE_ON_EQUIP_ATTRIBUTE = "interface:preserve-on-equip";

  public static preservesInterfaceOnEquip(player: any): boolean {
    return player?.getAttribute?.(this.PRESERVE_INTERFACE_ON_EQUIP_ATTRIBUTE) === player?.getInterfaceId?.();
  }

  /** Whether add() merges these: a stack's id and metadata both have to match. */
  private static sameStack(a: any, b: any): boolean {
    return a.getId() === b.getId() && JSON.stringify(a.getMeta() ?? null) === JSON.stringify(b.getMeta() ?? null);
  }

  /**
   * Empties the clicked slot for a worn item: it joins a stack it matches, else takes the slot, so a
   * worn stack never sits beside its own kind. False, with nothing changed, if the stack has no room.
   */
  private static displace(inventory: any, slot: number, worn: any): boolean {
    const joinsStack = worn.getDefinition().isStackable() &&
      inventory.getItems().some((held: any) => EquipPacketListener.sameStack(held, worn));
    if (!joinsStack) {
      inventory.setItem(slot, worn);
      return true;
    }
    if (inventory.getAddableAmount(worn) < worn.getAmount()) {
      inventory.full();
      return false;
    }
    inventory.deleteAtSlot(slot, inventory.getItems()[slot].getAmount(), false);
    inventory.add(worn, false);
    return true;
  }

  /** The worn slots `item` would push into the pack: its own, and the other hand's when either item takes both. */
  private static displacedSlots(equipment: any, item: any, equipmentSlot: number): number[] {
    const { WEAPON_SLOT, SHIELD_SLOT } = getEquipmentCtor();
    const slots = [equipmentSlot];
    if (equipmentSlot === WEAPON_SLOT && item.getDefinition().isDoubleHanded()) {
      slots.push(SHIELD_SLOT);
    } else if (equipmentSlot === SHIELD_SLOT && equipment.getItems()[WEAPON_SLOT].getDefinition().isDoubleHanded()) {
      slots.push(WEAPON_SLOT);
    }
    return slots.filter((slot) => equipment.isSlotOccupied(slot));
  }

  public static resolveEquipmentSlot(groupId: number, childId: number): number {
    // Bankmain's worn slots (enum 2777) follow the same order as the equipment screens.
    const firstChild = groupId === 387 ? 15 : groupId === 84 ? 10 : groupId === 12 ? 68 : -1;
    return firstChild < 0
      ? -1
      : EquipPacketListener.EQUIPMENT_SLOTS[childId - firstChild] ?? -1;
  }

  /**
   * Update of 25 March 2026: "In PvP areas, if you have not attacked another player in the last 20 ticks (12 seconds),
   * swapping between weapons will retain any autocast settings that have been set."
   */
  private static readonly PVP_AUTOCAST_TICKS = 20;

  public static resetWeapon(player: any, deactivateSpecialAttack: boolean) {
    if (deactivateSpecialAttack) {
      player.setSpecialActivated(false);
    }
    player.getPacketSender().sendSpecialAttackState(false);
    const autocastSpell = player.getCombat().getAutocastSpell();
    // A staff that can't cast it drops it before the styles are assigned, so the new weapon takes its own style.
    const forgotten = autocastSpell != null && ((Wilderness.isIn(player)
      && player.getCombat().ticksSinceSwingAtPlayer() < EquipPacketListener.PVP_AUTOCAST_TICKS)
      || (player.getEquipment().hasStaffEquipped() && !getAutocasting().canAutocast(player, autocastSpell)));
    if (forgotten) {
      getAutocasting().setAutocast(player, null);
    }
    WeaponInterfaceManager.assign(player);
    if (autocastSpell != null && !forgotten && player.getEquipment().hasStaffEquipped()) {
      getAutocasting().setAutocast(player, autocastSpell);
    }
  }

  public static equipFromInventory(player: any, itemInSlot: any) {
    if (!player || !itemInSlot) {
      return;
    }
    const Inventory = getInventoryCtor();
    EquipPacketListener.equip(
      player,
      itemInSlot.getId(),
      itemInSlot.getSlot(),
      Inventory.INTERFACE_ID
    );
  }

  public static equip(
    player: any,
    id: number,
    slot: number,
    interfaceId: number
  ): void {
    if (!player || player.getHitpoints() <= 0) {
      return;
    }

    const Inventory = getInventoryCtor();
    const Equipment = getEquipmentCtor();
    const Item = getItemCtor();
    const Flag = getFlagEnum();

    if (slot < 0 || slot >= player.getInventory().capacity()) {
      return;
    }

    const inventory = player.getInventory();
    const equipment = player.getEquipment();
    const itemInSlot = inventory.getItems()[slot];
    if (!itemInSlot || itemInSlot.getId() !== id) {
      return;
    }

    // Equipping from the inventory is a hard interruption (osrs-docs: Entity
    // Interactions), so it ends any player follow that was running.
    const following = player.getFollowing?.();
    if (following) {
      player.setFollowing(null);
      if (player.getInteractingMobile?.() === following) player.setMobileInteraction(null);
      if (player.getPositionToFace?.()?.equals?.(following.getLocation())) player.setPositionToFace(null);
    }

    if (
      player.getInterfaceId() > 0 &&
      player.getInterfaceId() !== Equipment.EQUIPMENT_SCREEN_INTERFACE_ID &&
      !EquipPacketListener.preservesInterfaceOnEquip(player)
    ) {
      player.getPacketSender().sendInterfaceRemoval(true);
    }

    player.getSkillManager().stopSkillable();

    if (interfaceId !== Inventory.INTERFACE_ID) {
      return;
    }

    const item = itemInSlot.clone();
    const unmetRequirement = EquipmentRequirements.getUnmet(player, item.getDefinition());
    if (unmetRequirement != null) {
      player.sendMessage(EquipmentRequirements.refusal(player, item.getDefinition(), unmetRequirement));
      return;
    }

    const equipmentSlot = item.getDefinition().getEquipmentType().getSlot();
    if (equipmentSlot === -1) {
      Server.getLogger().info(
        `Attempting to equip item ${item.getId()} which has no defined equipment slot.`
      );
      return;
    }

    if (PluginManager.emitCanEquip(player, equipmentSlot, item) === false) {
      return;
    }

    const currentlyEquipped = equipment.forSlot(equipmentSlot).clone();
    const stackableAndSameItem =
      EquipPacketListener.sameStack(currentlyEquipped, item) &&
      item.getDefinition().isStackable();

    // What can't be taken off can't be pushed off either. Asked after onCanEquip, whose rules may empty a slot.
    if (!stackableAndSameItem && EquipPacketListener.displacedSlots(equipment, item, equipmentSlot).some((worn) =>
      PluginManager.emitCanUnequip(player, worn, equipment.getItems()[worn], item) === false)) {
      return;
    }

    if (stackableAndSameItem) {
      if (equipment.getAddableAmount(item) < item.getAmount()) {
        inventory.full();
        return;
      }
      inventory.deleteAtSlot(slot, item.getAmount(), false);
      equipment.getItems()[equipmentSlot].setAmount(currentlyEquipped.getAmount() + item.getAmount());
    } else if (
      item.getDefinition().isDoubleHanded() &&
      equipmentSlot === Equipment.WEAPON_SLOT
    ) {
      // The displaced weapon lands in the slot the two-handed weapon came from, so the shield
      // only needs a spare slot when there is a weapon to fill it. Wielding a two-hander into
      // empty hands vacates its own slot, which the stowed shield takes.
      const slotsRequired = equipment.isSlotOccupied(Equipment.SHIELD_SLOT) &&
        equipment.isSlotOccupied(Equipment.WEAPON_SLOT) ? 1 : 0;
      if (inventory.getFreeSlots() < slotsRequired) {
        inventory.full();
        return;
      }

      const shield = equipment.getItems()[Equipment.SHIELD_SLOT].clone();
      const weapon = equipment.getItems()[Equipment.WEAPON_SLOT].clone();
      if (weapon.getId() === -1) {
        inventory.setItem(slot, new Item(-1, 0));
      } else if (!EquipPacketListener.displace(inventory, slot, weapon)) {
        return;
      }
      equipment.setItem(Equipment.SHIELD_SLOT, new Item(-1, 0));
      equipment.setItem(Equipment.WEAPON_SLOT, item);

      if (shield.getId() !== -1) {
        inventory.add(shield, false);
      }
    } else if (
      equipmentSlot === Equipment.SHIELD_SLOT &&
      equipment.getItems()[Equipment.WEAPON_SLOT].getDefinition().isDoubleHanded()
    ) {
      const weapon = equipment.getItems()[Equipment.WEAPON_SLOT].clone();
      if (!EquipPacketListener.displace(inventory, slot, weapon)) return;
      equipment.setItem(Equipment.WEAPON_SLOT, new Item(-1, 0));
      equipment.setItem(Equipment.SHIELD_SLOT, item);
      EquipPacketListener.resetWeapon(player, true);
    } else {
      // Any item in the slot goes to the pack, even one not worn there (rod dust, which a spent
      // Rod of Ivandis leaves in the weapon slot).
      if (currentlyEquipped.getId() !== -1) {
        if (!EquipPacketListener.displace(inventory, slot, currentlyEquipped)) return;
        equipment.setItem(equipmentSlot, item);
      } else {
        inventory.setItem(slot, new Item(-1, 0));
        equipment.setItem(equipmentSlot, item);
      }
    }

    if (equipmentSlot === Equipment.WEAPON_SLOT) {
      EquipPacketListener.resetWeapon(player, true);
    }

    getBonusManager().update(player);
    const equipChange = { equipped: true as const, itemId: item.getId(), slot: equipmentSlot };
    equipment.refreshItems(equipChange);
    inventory.refreshItems();
    player.getUpdateFlag().flag(Flag.APPEARANCE);
    Sounds.sendSound(player, EquipmentSounds.soundFor(item.getDefinition()));
  }

  public static readonly UNEQUIP_NO_SPACE_MESSAGE = "You don't have enough free space to do that.";

  public static unequip(player: any, slot: number): boolean {
    return this.unequipSlots(player, [slot]);
  }

  /** Check all vetoes and combined stack capacity before changing either container. */
  public static unequipSlots(player: any, slots: number[], checkOnly = false): boolean {
    if (!player || player.getHitpoints() <= 0 || new Set(slots).size !== slots.length) return false;
    const equipment = player.getEquipment();
    const inventory = player.getInventory();
    const preview = slots.length > 1
      ? new (getInventoryCtor())(player).setItems(inventory.getCopiedItems())
      : inventory;
    const moves = [];
    for (const slot of slots) {
      if (slot < 0 || slot >= equipment.capacity()) return false;
      const item = equipment.getItems()[slot];
      if (!item || item.getId() < 0 || PluginManager.emitCanUnequip(player, slot, item) === false) return false;
      const merge = item.getDefinition().isStackable() &&
        preview.getItems().some((held: any) => EquipPacketListener.sameStack(held, item));
      const target = preview.getEmptySlot();
      if (merge ? preview.getAddableAmount(item) < item.getAmount() : target === -1) {
        player.sendMessage(EquipPacketListener.UNEQUIP_NO_SPACE_MESSAGE);
        return false;
      }
      moves.push({ slot, item, merge, target });
      if (preview !== inventory) {
        if (merge) preview.add(item, false);
        else preview.setItem(target, item.clone());
      }
    }
    if (checkOnly || !moves.length) return true;

    const Item = getItemCtor();
    for (const { slot, item, merge, target } of moves) {
      equipment.setItem(slot, new Item(-1, 0));
      if (merge) inventory.add(item, false);
      else inventory.setItem(target, item);
    }
    getBonusManager().update(player);
    if (slots.includes(getEquipmentCtor().WEAPON_SLOT)) {
      EquipPacketListener.resetWeapon(player, true);
      getCombatSpecial().updateBar(player);
    }
    equipment.refreshItems();
    inventory.refreshItems();
    player.getUpdateFlag().flag(getFlagEnum().APPEARANCE);
    for (const { item } of moves) Sounds.sendSound(player, EquipmentSounds.soundFor(item.getDefinition()));
    return true;
  }
}
