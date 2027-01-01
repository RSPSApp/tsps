/** RuneLite's EquipmentInventorySlot: the slots of the worn equipment container. Plain numbers here, without `getSlotIdx()`. */
export const EquipmentInventorySlot = {
    HEAD: 0,
    CAPE: 1,
    AMULET: 2,
    WEAPON: 3,
    BODY: 4,
    SHIELD: 5,
    ARMS: 6,
    LEGS: 7,
    HAIR: 8,
    GLOVES: 9,
    BOOTS: 10,
    JAW: 11,
    RING: 12,
    AMMO: 13,
} as const;

export type EquipmentInventorySlot = (typeof EquipmentInventorySlot)[keyof typeof EquipmentInventorySlot];
