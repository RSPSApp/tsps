/**
 * The local clan's outfit motif (setting 11): two icons packed in bits 0-9 and 10-19, each stored
 * as index + 1. Enum 3821 maps an icon to the texture the cloak and vexillum models retexture to.
 * Unset icons keep the items' default pair, 88 and 12.
 */

const OUTFIT_SETTING = 11;
const ICON_MASK = 0x3ff;
const BOTTOM_ICON_SHIFT = 10;
const MOTIF_TEXTURE_ENUM = 3821;
const DEFAULT_TEXTURES: [number, number] = [88, 12];

const CLAN_MOTIF_ITEMS = new Set([
    25712, 25714, 25715, 25716, 25717, 25718, 25719, 25720,
    25721, 25723, 25724, 25725, 25726, 25727, 25728, 25729,
]);

type EnumLookup = { load(id: number): { keys?: number[]; intValues?: number[] } };

let outfit = 0;
let revision = 0;
let enumLoader: EnumLookup | undefined;
let textureByIcon: Map<number, number> | undefined;

export function setClanMotifEnumLoader(loader: EnumLookup | undefined): void {
    enumLoader = loader;
    textureByIcon = undefined;
}

export function setLocalClanOutfit(setting: number): void {
    const next = setting | 0;
    if (next === outfit) return;
    outfit = next;
    revision++;
}

export function clanMotifRevision(): number {
    return revision;
}

export function isClanMotifItem(itemId: number): boolean {
    return CLAN_MOTIF_ITEMS.has(itemId | 0);
}

/** The two replacement textures for a clan cloak or vexillum, or undefined for any other item. */
export function clanMotifTextures(itemId: number): [number, number] | undefined {
    if (!isClanMotifItem(itemId)) return undefined;
    return [textureForIcon(iconIndex(0), DEFAULT_TEXTURES[0]), textureForIcon(iconIndex(BOTTOM_ICON_SHIFT), DEFAULT_TEXTURES[1])];
}

function iconIndex(shift: number): number {
    return ((outfit >> shift) & ICON_MASK) - 1;
}

function textureForIcon(icon: number, fallback: number): number {
    if (icon < 0) return fallback;
    return motifEnum().get(icon) ?? fallback;
}

function motifEnum(): Map<number, number> {
    if (textureByIcon) return textureByIcon;
    const mapped = new Map<number, number>();
    try {
        const enumeration = enumLoader?.load(MOTIF_TEXTURE_ENUM);
        const keys = enumeration?.keys ?? [];
        const values = enumeration?.intValues ?? [];
        for (let i = 0; i < keys.length; i++) mapped.set(keys[i] | 0, values[i] | 0);
    } catch {}
    textureByIcon = mapped;
    return mapped;
}
