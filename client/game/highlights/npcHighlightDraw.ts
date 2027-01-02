import {
    HIGHLIGHT_FLAG_OUTLINE,
    HIGHLIGHT_FLAG_TILE,
    HIGHLIGHT_FLAG_TILE_FILL,
    type ModelHighlightStyle,
} from "./ModelHighlightManager";
import { FONT_BOLD_12, FONT_PLAIN_12 } from "../../ui/fonts";
import type { TileHighlightRenderEntry } from "./TileHighlightManager";
import { NPC_HIGHLIGHT_SLOT, npcHighlightGroupKey } from "../menu/ClientOwnedOps";

const VARBIT_CUTSCENE = 542;
const VARBIT_NPC_HIGHLIGHT_ENABLED = 14168;
const VARBIT_NPC_HIGHLIGHT_NAME = 14169;
const VARBIT_ALL_NPC_NAMES = 14178;
const VARP_NPC_HIGHLIGHT_TEXT_COLOUR = 3541;
const VARP_ALL_NPC_NAME_COLOUR = 3542;
/** Cache structs 318/320/324 param 1230: default NPC highlight and name colour. */
export const DEFAULT_NPC_HIGHLIGHT_COLOUR = 0x05f8f8;
const NPC_TILE_SLOT = 6;

type HighlightClient = {
    modelHighlightManager?: any;
    npcEcs?: any;
    npcTypeLoader?: any;
    varManager?: any;
    entityOverlayManager?: any;
};

export function highlightDrawsOutline(style: ModelHighlightStyle | undefined): boolean {
    if (!style) return false;
    return (style.flags & HIGHLIGHT_FLAG_OUTLINE) !== 0;
}

export function highlightDrawsTile(style: ModelHighlightStyle | undefined): boolean {
    if (!style) return false;
    return (style.flags & HIGHLIGHT_FLAG_TILE) !== 0;
}

export function npcHighlightStyleFor(
    client: HighlightClient,
    serverId: number,
    typeId: number,
    groupKey: string,
): ModelHighlightStyle | undefined {
    const highlights = client.modelHighlightManager;
    if (!highlights) return undefined;
    return (
        highlights.npc.styleFor(serverId) ??
        highlights.npcType.styleFor(typeId) ??
        highlights.group.styleFor(groupKey)
    );
}

function npcIsTagged(client: HighlightClient, serverId: number, groupKey: string): boolean {
    const highlights = client.modelHighlightManager;
    if (!highlights) return false;
    return (
        highlights.npc.has(NPC_HIGHLIGHT_SLOT, serverId, 0) ||
        highlights.group.has(NPC_HIGHLIGHT_SLOT, groupKey, 0)
    );
}

/** Fine coords sit at the actor centre; the footprint starts on the southwest tile. */
function npcSouthwestWorldTile(
    ne: NonNullable<HighlightClient["npcEcs"]>,
    ecsId: number,
    size: number,
): { x: number; y: number } {
    const mapId = ne.getMapId(ecsId) | 0;
    const mapX = (mapId >> 8) & 0xff;
    const mapY = mapId & 0xff;
    const half = (Math.max(1, size | 0) * 64) | 0;
    return {
        x: mapX * 64 + (((ne.getX(ecsId) | 0) - half) >> 7),
        y: mapY * 64 + (((ne.getY(ecsId) | 0) - half) >> 7),
    };
}

/** An individual Tag and its name overlay belong to this NPC index's current actor. */
export function retireNpcHighlight(
    client: HighlightClient,
    serverId: number,
    widgets?: { unregisterWidget?(uid: number): void },
): void {
    client.modelHighlightManager?.npc.removeTarget(serverId | 0);
    client.entityOverlayManager?.deleteNpc(serverId | 0, widgets);
}

/** Keep a continuing Tag, and rewrite its overlay text for the actor's current name. */
export function syncNpcHighlightName(client: HighlightClient, serverId: number): void {
    const overlays = client.entityOverlayManager;
    if (!overlays) return;
    const overlayId = overlays.getNpc(serverId | 0);
    if (overlayId < 0) return;
    const ne = client.npcEcs;
    if (!ne) return;
    let typeId = -1;
    ne.forEachActive((ecsId: number) => {
        if ((ne.getServerId(ecsId) | 0) === (serverId | 0)) typeId = ne.getNpcTypeId(ecsId) | 0;
    });
    if (typeId < 0) return;
    let type = client.npcTypeLoader?.load(typeId);
    if (type?.transforms) type = type.transform?.(client.varManager, client.npcTypeLoader) ?? type;
    const name = String(type?.name ?? "");
    if (!name) return;
    overlays.setNpcName?.(serverId | 0, name);
}

function npcFootprint(client: HighlightClient, ecsId: number, typeId: number): number {
    const size = (client.npcEcs?.getSize?.(ecsId) ?? 0) | 0;
    if (size > 0) return size;
    const typeSize = (client.npcTypeLoader?.load(typeId)?.size ?? 0) | 0;
    return typeSize > 0 ? typeSize : 1;
}

/** Tiles under tagged NPCs, from cache script 6687's tile flags. */
export function collectNpcHighlightTileEntries(client: HighlightClient): TileHighlightRenderEntry[] {
    const ne = client.npcEcs;
    const highlights = client.modelHighlightManager;
    if (!ne || !highlights) return [];
    const mode = client.varManager?.getVarbit?.(VARBIT_NPC_HIGHLIGHT_ENABLED);
    if (mode !== undefined && (mode | 0) !== 1) return [];
    const out: TileHighlightRenderEntry[] = [];
    ne.forEachActive((ecsId: number) => {
        if ((ne.getWorldViewId?.(ecsId) ?? -1) >= 0) return;
        const typeId = ne.getNpcTypeId(ecsId) | 0;
        const serverId = ne.getServerId(ecsId) | 0;
        let type = client.npcTypeLoader?.load(typeId);
        if (type?.transforms) type = type.transform?.(client.varManager, client.npcTypeLoader) ?? type;
        const groupKey = npcHighlightGroupKey(type as any, client.varManager);
        // The tag's own style: a tap's outline, in another slot, has no tile.
        const tags = highlights.npc.has(NPC_HIGHLIGHT_SLOT, serverId, 0) ? highlights.npc : highlights.group;
        const style: ModelHighlightStyle | undefined = tags.slotStyle(NPC_HIGHLIGHT_SLOT);
        if (!style || !highlightDrawsTile(style) || !npcIsTagged(client, serverId, groupKey)) return;
        const size = npcFootprint(client, ecsId, typeId);
        const origin = npcSouthwestWorldTile(ne, ecsId, size);
        const plane = ne.getLevel(ecsId) | 0;
        for (let dx = 0; dx < size; dx++) {
            for (let dy = 0; dy < size; dy++) {
                out.push({
                    x: origin.x + dx,
                    y: origin.y + dy,
                    plane,
                    colorRgb: style.color,
                    fillAlpha: (style.flags & HIGHLIGHT_FLAG_TILE_FILL) !== 0 ? style.alpha : 0,
                    alwaysOnTop: true,
                    thickness: Math.max(1, style.width | 0),
                    flags: style.flags,
                    slot: NPC_TILE_SLOT,
                    group: 0,
                });
            }
        }
    });
    return out;
}

/** Cache scripts 4181/5329: colour varps store colour+1, and 0 means the struct default. */
function varpColour(client: HighlightClient, varp: number): number {
    const raw = client.varManager?.getVarp?.(varp);
    if (raw === undefined) return DEFAULT_NPC_HIGHLIGHT_COLOUR;
    const colour = (raw | 0) - 1;
    if (colour < 0) return DEFAULT_NPC_HIGHLIGHT_COLOUR;
    return colour & 0xffffff;
}

export function npcHighlightNameColour(client: HighlightClient): number {
    return varpColour(client, VARP_NPC_HIGHLIGHT_TEXT_COLOUR);
}

export function allNpcNameColour(client: HighlightClient): number {
    return varpColour(client, VARP_ALL_NPC_NAME_COLOUR);
}

/** Cache script 6698: setting 1 is p12_full (495), otherwise b12_full (496). */
export function npcNameFontId(setting: number): number {
    return (setting | 0) === 1 ? FONT_PLAIN_12 : FONT_BOLD_12;
}

export function npcHighlightNameFontId(client: HighlightClient): number {
    return npcNameFontId(client.varManager?.getVarbit?.(VARBIT_NPC_HIGHLIGHT_NAME) | 0);
}

/**
 * Names cache script 6698 would draw: tagged NPCs while Display name is on, or every
 * visible NPC while Display all NPC names is on. Cutscene varbit 542 hides them.
 */
export function collectTaggedNpcHighlightNames(
    client: HighlightClient,
): Array<{ ecsId: number; serverId: number; text: string; color: number; fontId: number }> {
    const ne = client.npcEcs;
    if (!ne) return [];
    if ((client.varManager?.getVarbit?.(VARBIT_CUTSCENE) | 0) === 1) return [];
    const overlayByUid = new Map<number, { text: string; color: number; fontId: number }>();
    for (const label of client.entityOverlayManager?.npcNameLabels() ?? []) {
        if (label.text) overlayByUid.set(label.npcUid, label);
    }
    const highlightOn = (client.varManager?.getVarbit?.(VARBIT_NPC_HIGHLIGHT_ENABLED) | 0) === 1;
    const taggedName = client.varManager?.getVarbit?.(VARBIT_NPC_HIGHLIGHT_NAME) | 0;
    const allNames = client.varManager?.getVarbit?.(VARBIT_ALL_NPC_NAMES) | 0;
    const taggedColour = npcHighlightNameColour(client);
    const allColour = allNpcNameColour(client);
    const out: Array<{ ecsId: number; serverId: number; text: string; color: number; fontId: number }> = [];
    ne.forEachActive((ecsId: number) => {
        const serverId = ne.getServerId(ecsId) | 0;
        const typeId = ne.getNpcTypeId(ecsId) | 0;
        let type = client.npcTypeLoader?.load(typeId);
        if (type?.transforms) type = type.transform?.(client.varManager, client.npcTypeLoader) ?? type;
        const groupKey = npcHighlightGroupKey(type as any, client.varManager);
        const tagged = highlightOn && npcIsTagged(client, serverId, groupKey);
        const overlay = overlayByUid.get(serverId);
        const currentName = String(type?.name ?? "");
        if (overlay?.text && ((tagged && taggedName > 0) || allNames > 0)) {
            // Overlay text is written at Tag time. A later type change keeps the
            // Tag, so the drawn label follows the actor's current display name.
            const text = currentName || overlay.text;
            if (!text) return;
            out.push({
                ecsId,
                serverId,
                text,
                color: overlay.color,
                fontId: overlay.fontId > 0 ? overlay.fontId : FONT_PLAIN_12,
            });
            return;
        }
        let color = 0;
        let fontId = 0;
        if (tagged && taggedName > 0) {
            color = taggedColour;
            fontId = npcNameFontId(taggedName);
        } else if (allNames > 0) {
            color = allColour;
            fontId = npcNameFontId(allNames);
        } else {
            return;
        }
        const text = String(type?.name ?? "");
        if (!text) return;
        out.push({ ecsId, serverId, text, color, fontId });
    });
    return out;
}

export function mergeTileHighlightEntries(
    native: readonly TileHighlightRenderEntry[],
    extra: readonly TileHighlightRenderEntry[],
): TileHighlightRenderEntry[] {
    if (extra.length === 0) return native as TileHighlightRenderEntry[];
    if (native.length === 0) return extra as TileHighlightRenderEntry[];
    return [...native, ...extra];
}
