import { ObjType } from "../objtype/ObjType";
import { PlayerAppearance } from "./PlayerAppearance";
import { CustomItemRegistry } from "../../../custom/items/CustomItemRegistry";
import {
    CHAIR_READY_DIAGONAL_CHAIR1,
    CHAIR_READY_DIAGONAL_CHAIR2,
    CHAIR_READY_DIAGONAL_CHAIR3,
    CHAIR_READY_DIAGONAL_CHAIR4,
    CHAIR_READY_DIAGONAL_CHAIR5,
    CHAIR_READY_DIAGONAL_CHAIR6,
    CHAIR_READY_DIAGONAL_CHAIR7,
    CHAIR_READY_DIAGONAL_ROCKING_CHAIR3,
    CHAIR_SIT_READY_CHAIR1,
    CHAIR_SIT_READY_CHAIR2,
    CHAIR_SIT_READY_CHAIR3,
    CHAIR_SIT_READY_CHAIR4,
    CHAIR_SIT_READY_CHAIR5,
    CHAIR_SIT_READY_CHAIR6,
    CHAIR_SIT_READY_CHAIR7,
    CHAIR_SIT_READY_DININGCHAIRS_1,
    CHAIR_SIT_READY_DININGCHAIRS_2,
    CHAIR_SIT_READY_DININGCHAIRS_3,
    CHAIR_SIT_READY_DININGCHAIRS_4,
    CHAIR_SIT_READY_DININGCHAIRS_5,
    CHAIR_SIT_READY_DININGCHAIRS_6,
    CHAIR_SIT_READY_DININGCHAIRS_7,
    CHAIR_SIT_READY_GARDEN_BENCH_GNOME_LEFT,
    CHAIR_SIT_READY_GARDEN_BENCH_GNOME_RIGHT,
    CHAIR_SIT_READY_GARDEN_BENCH_MARBLE_LEFT,
    CHAIR_SIT_READY_GARDEN_BENCH_MARBLE_RIGHT,
    CHAIR_SIT_READY_GARDEN_BENCH_OBSIDIAN_LEFT,
    CHAIR_SIT_READY_GARDEN_BENCH_OBSIDIAN_RIGHT,
    CHAIR_SIT_READY_GARDEN_BENCH_TEAK_LEFT,
    CHAIR_SIT_READY_GARDEN_BENCH_TEAK_RIGHT,
    CHAIR_SIT_READY_ROCKING_CHAIR3,
    CHAIR_SIT_READY_STOOL_1,
    CHAIR_SIT_READY_STOOL_2,
    CHAIR_SIT_READY_THRONE_1,
    CHAIR_SIT_READY_THRONE_1B,
    CHAIR_SIT_READY_THRONE_2,
    CHAIR_SIT_READY_THRONE_2B,
    CHAIR_SIT_READY_THRONE_3,
    CHAIR_SIT_READY_THRONE_3B,
    CHAIR_SIT_READY_THRONE_4,
    CHAIR_SIT_READY_THRONE_4B,
    CHAIR_SIT_READY_THRONE_5,
    CHAIR_SIT_READY_THRONE_5B,
    CHAIR_SIT_READY_THRONE_6,
    CHAIR_SIT_READY_THRONE_6B,
    CHAIR_SIT_READY_THRONE_7,
    CHAIR_SIT_READY_THRONE_7B,
    CHAIR_SIT_READY_THRONE_8,
    CHAIR_SIT_READY_THRONE_B,
    CLAN_MEDIEVAL_BARSTOOL_SITTING,
    CLAN_MEDIEVAL_DININGCHAIR_SITTING,
} from "../../../runelite/api/gameval/AnimationID";

/**
 * Ready poses a seat keeps after the sit action ends. The server sends each of
 * these as the player's idle set, so the posed sequence is what still holds the
 * seat model. Movement sequences such as 762 store 0 in both hands and are not
 * in this set.
 */
const SEATED_READY_POSES = new Set<number>([
    CHAIR_SIT_READY_CHAIR1,
    CHAIR_SIT_READY_CHAIR2,
    CHAIR_SIT_READY_CHAIR3,
    CHAIR_SIT_READY_ROCKING_CHAIR3,
    CHAIR_SIT_READY_CHAIR4,
    CHAIR_SIT_READY_CHAIR5,
    CHAIR_SIT_READY_CHAIR6,
    CHAIR_SIT_READY_CHAIR7,
    CHAIR_READY_DIAGONAL_CHAIR1,
    CHAIR_READY_DIAGONAL_CHAIR2,
    CHAIR_READY_DIAGONAL_CHAIR3,
    CHAIR_READY_DIAGONAL_ROCKING_CHAIR3,
    CHAIR_READY_DIAGONAL_CHAIR4,
    CHAIR_READY_DIAGONAL_CHAIR5,
    CHAIR_READY_DIAGONAL_CHAIR6,
    CHAIR_READY_DIAGONAL_CHAIR7,
    CHAIR_SIT_READY_DININGCHAIRS_1,
    CHAIR_SIT_READY_DININGCHAIRS_2,
    CHAIR_SIT_READY_DININGCHAIRS_3,
    CHAIR_SIT_READY_DININGCHAIRS_4,
    CHAIR_SIT_READY_DININGCHAIRS_5,
    CHAIR_SIT_READY_DININGCHAIRS_6,
    CHAIR_SIT_READY_DININGCHAIRS_7,
    CHAIR_SIT_READY_STOOL_1,
    CHAIR_SIT_READY_STOOL_2,
    CHAIR_SIT_READY_THRONE_1,
    CHAIR_SIT_READY_THRONE_2,
    CHAIR_SIT_READY_THRONE_3,
    CHAIR_SIT_READY_THRONE_4,
    CHAIR_SIT_READY_THRONE_5,
    CHAIR_SIT_READY_THRONE_6,
    CHAIR_SIT_READY_THRONE_7,
    CHAIR_SIT_READY_THRONE_8,
    CHAIR_SIT_READY_THRONE_B,
    CHAIR_SIT_READY_THRONE_1B,
    CHAIR_SIT_READY_THRONE_2B,
    CHAIR_SIT_READY_THRONE_3B,
    CHAIR_SIT_READY_THRONE_4B,
    CHAIR_SIT_READY_THRONE_5B,
    CHAIR_SIT_READY_THRONE_6B,
    CHAIR_SIT_READY_THRONE_7B,
    CHAIR_SIT_READY_GARDEN_BENCH_TEAK_LEFT,
    CHAIR_SIT_READY_GARDEN_BENCH_TEAK_RIGHT,
    CHAIR_SIT_READY_GARDEN_BENCH_GNOME_LEFT,
    CHAIR_SIT_READY_GARDEN_BENCH_GNOME_RIGHT,
    CHAIR_SIT_READY_GARDEN_BENCH_MARBLE_LEFT,
    CHAIR_SIT_READY_GARDEN_BENCH_MARBLE_RIGHT,
    CHAIR_SIT_READY_GARDEN_BENCH_OBSIDIAN_LEFT,
    CHAIR_SIT_READY_GARDEN_BENCH_OBSIDIAN_RIGHT,
    CLAN_MEDIEVAL_DININGCHAIR_SITTING,
    CLAN_MEDIEVAL_BARSTOOL_SITTING,
]);

export function isSeatedReadyPose(sequenceId: number): boolean {
    return SEATED_READY_POSES.has(sequenceId | 0);
}

// Mirrors OSRS slot ordering used by PlayerComposition.equipment (12 slots)
export enum EquipmentSlot {
    HEAD = 0,
    CAPE = 1,
    AMULET = 2,
    WEAPON = 3,
    BODY = 4,
    SHIELD = 5,
    LEGS = 6,
    GLOVES = 7,
    BOOTS = 8,
    RING = 9,
    AMMO = 10,
    HEAD2 = 11, // secondary head/chat-head component slot
}

// OSRS IF3/wornicons display indices used by enum_904 and sprite tokens
export enum EquipmentDisplaySlot {
    HEAD = 0,
    CAPE = 1,
    AMULET = 2,
    WEAPON = 3,
    BODY = 4,
    SHIELD = 5,
    LEGS = 7,
    GLOVES = 9,
    BOOTS = 10,
    RING = 12,
    AMMO = 13,
}

// Mapping between display indices and PlayerAppearance.equip indices
export const DisplayToEquipSlot: Record<number, EquipmentSlot> = {
    [EquipmentDisplaySlot.HEAD]: EquipmentSlot.HEAD,
    [EquipmentDisplaySlot.CAPE]: EquipmentSlot.CAPE,
    [EquipmentDisplaySlot.AMULET]: EquipmentSlot.AMULET,
    [EquipmentDisplaySlot.WEAPON]: EquipmentSlot.WEAPON,
    [EquipmentDisplaySlot.BODY]: EquipmentSlot.BODY,
    [EquipmentDisplaySlot.SHIELD]: EquipmentSlot.SHIELD,
    [EquipmentDisplaySlot.LEGS]: EquipmentSlot.LEGS,
    [EquipmentDisplaySlot.GLOVES]: EquipmentSlot.GLOVES,
    [EquipmentDisplaySlot.BOOTS]: EquipmentSlot.BOOTS,
    [EquipmentDisplaySlot.RING]: EquipmentSlot.RING,
    [EquipmentDisplaySlot.AMMO]: EquipmentSlot.AMMO,
};

export const EquipToDisplaySlot: Record<number, EquipmentDisplaySlot> = {
    [EquipmentSlot.HEAD]: EquipmentDisplaySlot.HEAD,
    [EquipmentSlot.CAPE]: EquipmentDisplaySlot.CAPE,
    [EquipmentSlot.AMULET]: EquipmentDisplaySlot.AMULET,
    [EquipmentSlot.WEAPON]: EquipmentDisplaySlot.WEAPON,
    [EquipmentSlot.BODY]: EquipmentDisplaySlot.BODY,
    [EquipmentSlot.SHIELD]: EquipmentDisplaySlot.SHIELD,
    [EquipmentSlot.LEGS]: EquipmentDisplaySlot.LEGS,
    [EquipmentSlot.GLOVES]: EquipmentDisplaySlot.GLOVES,
    [EquipmentSlot.BOOTS]: EquipmentDisplaySlot.BOOTS,
    [EquipmentSlot.RING]: EquipmentDisplaySlot.RING,
    [EquipmentSlot.AMMO]: EquipmentDisplaySlot.AMMO,
};

// OSRS equipment slot param mapping seen in item.params[1564]
// Observed values from dump: 0=head, 3=weapon, 4=body, 5=shield, 7=legs
export const OSRS_EQUIP_SLOT_PARAM_ID = 1564;

export function mapPlayerCompositionSlot(
    slotId: number | undefined | null,
): EquipmentSlot | undefined {
    if (slotId === undefined || slotId === null) return undefined;

    switch (slotId | 0) {
        case 0:
            return EquipmentSlot.HEAD;
        case 1:
            return EquipmentSlot.CAPE;
        case 2:
            return EquipmentSlot.AMULET;
        case 3:
            return EquipmentSlot.WEAPON;
        case 4:
            return EquipmentSlot.BODY;
        case 5:
            return EquipmentSlot.SHIELD;
        case 7:
            return EquipmentSlot.LEGS;
        case 9:
            return EquipmentSlot.GLOVES;
        case 10:
            return EquipmentSlot.BOOTS;
        case 11:
            return EquipmentSlot.HEAD2;
        case 12:
            return EquipmentSlot.RING as any; // some revisions use 12 for ring
        case 13:
            return EquipmentSlot.AMMO as any; // some revisions use 13 for ammo
        default:
            return undefined;
    }
}

export function deriveEquipSlotFromParams(obj: ObjType | undefined): EquipmentSlot | undefined {
    if (!obj) return undefined;
    let slotId: number | undefined;
    if (obj.params) {
        slotId = obj.params.get(OSRS_EQUIP_SLOT_PARAM_ID) as number | undefined;
    }
    // item "wearpos" is stored as opcode 13 in ObjType and indicates the equipment slot
    // using PlayerComposition indices (e.g., 0=head, 3=weapon, 4=body, 5=shield, 7=legs).
    if (slotId === undefined || slotId === null) {
        const wearPos = obj.wearPos;
        if (typeof wearPos === "number" && wearPos >= 0) {
            slotId = wearPos | 0;
        }
    }
    return mapPlayerCompositionSlot(slotId);
}

export function deriveAdditionalEquipSlotsFromParams(obj: ObjType | undefined): EquipmentSlot[] {
    if (!obj) return [];

    const resolved = [
        mapPlayerCompositionSlot(obj.wearPos2),
        mapPlayerCompositionSlot(obj.wearPos3),
    ];
    const slots: EquipmentSlot[] = [];
    for (const slot of resolved) {
        if (slot === undefined || slots.includes(slot)) continue;
        slots.push(slot);
    }
    return slots;
}

/**
 * The appearance with an animation's held items (a fishing net, a harpoon) in the hands, or the
 * same appearance when the sequence holds none. The cache stores these item ids offset by 512;
 * 0 empties the hand (carpet_sit_down puts the weapon and shield away).
 */
export function withSeqHandItems(
    app: PlayerAppearance,
    seq: { leftHandItem: number; rightHandItem: number } | undefined,
    sequenceId = -1,
): PlayerAppearance {
    if (!seq || (app.npcTransformationId ?? -1) >= 0) return app;
    if (seq.leftHandItem < 0 && seq.rightHandItem < 0) return app;
    const unoffset = (id: number) => (id >= 512 ? id - 512 : -1);
    const equip = app.equip.slice();
    const replace = (slot: EquipmentSlot, heldItem: number) => {
        if (heldItem < 0) return;
        // Authored combat borrows the pose, not the donor's weapon. Explicit hand hiding
        // and unrelated actions (fishing, emotes) keep their native behaviour.
        if (heldItem >= 512 && CustomItemRegistry.get(equip[slot])?.definition.retainWornModelForAnimations?.includes(sequenceId)) return;
        equip[slot] = unoffset(heldItem);
    };
    replace(EquipmentSlot.SHIELD, seq.leftHandItem);
    replace(EquipmentSlot.WEAPON, seq.rightHandItem);
    if (equip[EquipmentSlot.SHIELD] === app.equip[EquipmentSlot.SHIELD] && equip[EquipmentSlot.WEAPON] === app.equip[EquipmentSlot.WEAPON]) return app;
    const held = new PlayerAppearance(app.gender, app.colors, app.kits, equip, app.headIcons,undefined,app.firstPersonArmsOnly,app.visualClockKey);
    app.colorTextureOverrides.forEach((override, slot) => {
        if (!override) return;
        // A replaced hand item must not keep the worn weapon or shield retextures.
        if ((slot === EquipmentSlot.WEAPON || slot === EquipmentSlot.SHIELD) && held.equip[slot] !== app.equip[slot]) return;
        held.colorTextureOverrides[slot] = override;
    });
    return held;
}

/** The appearance with an active action sequence's held items, after its start delay. */
export function withActionSeqHandItems(
    app: PlayerAppearance,
    seq: { leftHandItem: number; rightHandItem: number } | undefined,
    actionSeqId: number,
    actionDelay = 0,
    forcedSequence = false,
): PlayerAppearance {
    if (forcedSequence || (actionSeqId | 0) < 0 || actionDelay !== 0) return app;
    return withSeqHandItems(app, seq, actionSeqId);
}

/**
 * Hand items for the sequence the player is actually posed with. An active action
 * sequence still supplies them only after its start delay, and a forced idle
 * override leaves the worn hands alone. When no action sequence is active, only
 * a seated ready pose supplies its own held items, so the chair stays after the
 * action flag is gone, including after house re-entry. A walk, run, or other
 * movement pose leaves the worn hands alone. A posed sequence with -1 in a hand
 * leaves that hand as worn.
 */
export function withPosedSeqHandItems(
    app: PlayerAppearance,
    actionSeq: { leftHandItem: number; rightHandItem: number } | undefined,
    actionSeqId: number,
    actionDelay = 0,
    forcedSequence = false,
    posedSeq?: { leftHandItem: number; rightHandItem: number },
    posedSeqId = -1,
): PlayerAppearance {
    if (forcedSequence) return app;
    if ((actionSeqId | 0) >= 0 && actionDelay === 0) {
        return withSeqHandItems(app, actionSeq, actionSeqId);
    }
    if (!isSeatedReadyPose(posedSeqId)) return app;
    return withSeqHandItems(app, posedSeq, posedSeqId);
}
