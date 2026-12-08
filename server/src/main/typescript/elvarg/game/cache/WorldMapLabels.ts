import { CacheIndexDat2 } from "./codec/rs/cache/CacheIndex";
import type { CacheInfo } from "./codec/rs/cache/CacheInfo";
import { ConfigType } from "./codec/rs/cache/ConfigType";
import { IndexType } from "./codec/rs/cache/IndexType";
import { MapElementType } from "./codec/rs/config/meltype/MapElementType";
import { ArchiveTypeLoader } from "./codec/rs/config/TypeLoader";
import { ByteBuffer } from "./codec/rs/io/ByteBuffer";
import { CachePipeline } from "./CachePipeline";

/**
 * The world map's place names ("Lumbridge Swamp", "Dwarven Mine"), read from the cache: the
 * text map elements each map area places, with the tile they stand on. `size` is the label's
 * text size (0 small, 1 medium, 2 large): a kingdom's name is larger than a mine's.
 */
export type WorldMapLabel = { text: string; x: number; y: number; plane: number; size: number };

let labels: readonly WorldMapLabel[] | undefined;

/** One composite map file: two lists of map squares and zones (skipped), then its elements. */
function elementsOf(data: Int8Array, withRefs: boolean): { element: number; coord: number }[] {
    const buffer = new ByteBuffer(data);
    const squares = buffer.readUnsignedShort();
    for (let i = 0; i < squares; i++) {
        buffer.offset += 11;
        if (withRefs) { buffer.readBigSmart(); buffer.readBigSmart(); }
    }
    const zones = buffer.readUnsignedShort();
    for (let i = 0; i < zones; i++) {
        buffer.offset += 15;
        if (withRefs) { buffer.readBigSmart(); buffer.readBigSmart(); }
    }
    const count = buffer.readUnsignedShort();
    const found: { element: number; coord: number }[] = [];
    for (let i = 0; i < count; i++) {
        const element = buffer.readBigSmart();
        const coord = buffer.readInt();
        buffer.readUnsignedByte();
        found.push({ element, coord });
    }
    if (buffer.offset !== data.length) throw new Error("world map composite map: format mismatch");
    return found;
}

function read(): WorldMapLabel[] {
    const active = CachePipeline.getActive();
    const info: CacheInfo = { name: active.name, game: "oldschool", environment: "live", revision: active.revision, timestamp: active.timestamp, size: 0 };
    const store = CachePipeline.getStore();
    const elements = new ArchiveTypeLoader(MapElementType, info, CacheIndexDat2.fromStore(IndexType.DAT2.configs, store).getArchive(ConfigType.OSRS.mapFunctions));
    const worldMap = CacheIndexDat2.fromStore(IndexType.OSRS.worldMap, store);
    // The world map index names its groups; where the names are stripped, composite maps are group 1.
    const named = worldMap.getArchiveId("compositemap");
    const group = named >= 0 ? named : 1;
    if (group < 0 || !worldMap.archiveExists(group)) return [];
    const found = new Map<string, WorldMapLabel>();
    for (const file of worldMap.getArchive(group).files) {
        let placed: { element: number; coord: number }[];
        // Rev 241 dropped the squares' and zones' geography refs: either format is read.
        try { placed = elementsOf(file.data, true); } catch {
            try { placed = elementsOf(file.data, false); } catch { continue; }
        }
        for (const { element, coord } of placed) {
            let type: MapElementType | undefined;
            try { type = elements.load(element); } catch { continue; }
            // A place name is text only: an icon's name is its tooltip ("Bank", "Mining site").
            if (!type?.name || type.spriteId >= 0) continue;
            const text = type.name.replace(/<br>/gi, " ").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
            if (!text) continue;
            const label = { text, x: (coord >> 14) & 0x3fff, y: coord & 0x3fff, plane: (coord >> 28) & 0x3, size: type.textSize | 0 };
            found.set(`${label.text}|${label.x}|${label.y}|${label.plane}`, label);
        }
    }
    return [...found.values()];
}

/** Every place name on the world map, read once. Empty when the cache has no world map. */
export function worldMapLabels(): readonly WorldMapLabel[] {
    if (!labels) {
        try { labels = read(); } catch (error) {
            console.warn("[cache] world map labels could not be read", error);
            labels = [];
        }
    }
    return labels;
}
