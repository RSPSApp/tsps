import type { EnumComposition } from "@runelite/api/EnumComposition";
import type { ItemComposition } from "@runelite/api/ItemComposition";
import type { ObjectComposition } from "@runelite/api/ObjectComposition";
import type { StructComposition } from "@runelite/api/StructComposition";
import { getStructParamOverride } from "../../common/gamemode/GamemodeContentStore";
import type { OsrsClient } from "../../game/OsrsClient";
import type { EnumType } from "../../rs/config/enumtype/EnumType";
import type { EnumTypeLoader } from "../../rs/config/enumtype/EnumTypeLoader";
import type { LocType } from "../../rs/config/loctype/LocType";
import { ObjStackability } from "../../rs/config/objtype/ObjStackability";
import type { ObjType } from "../../rs/config/objtype/ObjType";
import { paramHolder, typeParams } from "./Params";

/** RuneLite's ItemComposition over a cache ObjType. */
export function itemComposition(client: OsrsClient, type: ObjType): ItemComposition {
    return {
        ...typeParams(client, type),
        getId: () => type.id | 0,
        getName: () => type.name ?? "null",
        // The cache's `note` is the other half of a note pair (unnoted <-> noted); `noteTemplate` marks a note.
        getLinkedNoteId: () => (type.note >= 0 ? type.note : -1),
        getNote: () => (type.noteTemplate >= 0 ? type.noteTemplate : -1),
        isStackable: () => type.stackability === ObjStackability.ALWAYS,
        isMembers: () => type.isMembers === true,
        getMembersName: () => type.membersName ?? type.name ?? "null",
        // As with notes: `placeholder` is the other half, `placeholderTemplate` marks the placeholder.
        getPlaceholderId: () => type.placeholder ?? -1,
        getPlaceholderTemplateId: () => type.placeholderTemplate ?? -1,
        getPrice: () => type.price,
        getHaPrice: () => Math.floor(type.price * 0.6),
        isTradeable: () => type.isTradable === true,
        getInventoryActions: () => [...type.inventoryActions],
        getShiftClickActionIndex: () => {
            // -2 is the cache's "not set": Drop, when the item can be dropped.
            if (type.shiftClickIndex !== -2) return type.inventoryActions[type.shiftClickIndex] ? type.shiftClickIndex : -1;
            return type.inventoryActions[4]?.toLowerCase() === "drop" ? 4 : -1;
        },
        getInventoryModel: () => type.model ?? -1,
    };
}

/** RuneLite's EnumComposition over a cache EnumType. */
export function enumComposition(type: EnumType): EnumComposition {
    const keys = () => type.keys ?? [];
    const indexOf = (key: number) => keys().indexOf(key | 0);
    return {
        getId: () => type.id | 0,
        getKeys: () => [...keys()],
        getIntVals: () => [...(type.intValues ?? [])],
        getStringVals: () => [...(((type as any).stringValues as string[] | undefined) ?? [])],
        getIntValue: (key) => {
            const index = indexOf(key);
            return index >= 0 && type.intValues ? type.intValues[index] : type.defaultInt ?? -1;
        },
        getStringValue: (key) => {
            const index = indexOf(key);
            const values = (type as any).stringValues as string[] | undefined;
            return index >= 0 && values ? values[index] : type.defaultString ?? "";
        },
        size: () => keys().length,
    };
}

/** RuneLite's ObjectComposition over a cache LocType, with the player's vars picking the impostor. */
export function objectComposition(client: OsrsClient, type: LocType): ObjectComposition {
    return {
        ...typeParams(client, type),
        getId: () => type.id | 0,
        getName: () => type.name ?? "null",
        getActions: () => (type as any).actions ?? [],
        getImpostorIds: () => (type.transforms ? [...type.transforms] : null),
        getImpostor: () => {
            if (!type.transforms || !client.varManager || !client.locTypeLoader) return null;
            const impostor = type.transform(client.varManager, client.locTypeLoader);
            return impostor ? objectComposition(client, impostor) : null;
        },
        getSizeX: () => (type as any).sizeX ?? 1,
        getSizeY: () => (type as any).sizeY ?? 1,
    };
}

/** `Client.getItemDefinition`: null for an id the cache does not define. */
export function getItemDefinition(client: OsrsClient, id: number): ItemComposition | null {
    if (!(id >= 0)) return null;
    const type = client.objTypeLoader?.load(id | 0);
    return type ? itemComposition(client, type) : null;
}

/** The engine keeps the enum loader on its loader factory; a test stub may hand one in directly. */
type EnumLoaderSource = { enumTypeLoader?: EnumTypeLoader; loaderFactory?: { getEnumTypeLoader?(): EnumTypeLoader | undefined } };

export function getEnum(client: OsrsClient, id: number): EnumComposition | null {
    if (!(id >= 0)) return null;
    const source = client as unknown as EnumLoaderSource;
    const loader = source.enumTypeLoader ?? source.loaderFactory?.getEnumTypeLoader?.();
    const type = loader?.load(id | 0);
    return type ? enumComposition(type) : null;
}

export function getObjectDefinition(client: OsrsClient, id: number): ObjectComposition | null {
    if (!(id >= 0)) return null;
    const type = client.locTypeLoader?.load(id | 0);
    return type ? objectComposition(client, type) : null;
}

/** `Client.getStructComposition`, with what scripts read in place of the cache's. */
export function getStructComposition(client: OsrsClient, id: number): StructComposition {
    const type = client.loaderFactory?.getStructTypeLoader()?.load(id | 0);
    return { getId: () => id | 0, ...paramHolder(client, (paramId) => getStructParamOverride(id | 0, paramId) ?? type?.params?.get(paramId)) };
}
