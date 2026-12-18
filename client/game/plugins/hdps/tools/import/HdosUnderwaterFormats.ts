import type { CacheIndex } from "../../../../../rs/cache/CacheIndex";
import { ByteBuffer } from "../../../../../rs/io/ByteBuffer";
import { decodeHdosFloor } from "./HdosFormats";
import { decodeHdosUnderwaterObject, type HdosObjectAliases } from "./HdosObjectFormats";
import { UNDERWATER_REGION_BYTES, UNDERWATER_TILE_STRIDE,
    type VisualUnderwater, type VisualUnderwaterLoc, type VisualUnderwaterRegion } from "../../../../../common/cache/VisualUnderwater";

/** NW.k's single underworld plane. Heights are offsets from current overworld plane zero. */
export function decodeHdosUnderwaterTerrain(regionId: number, bytes: Int8Array): VisualUnderwaterRegion {
    if (!Number.isInteger(regionId) || regionId < 0 || regionId > 65535) throw new Error("Invalid native underwater region");
    const buffer = new ByteBuffer(bytes);
    const tiles = Buffer.alloc(UNDERWATER_REGION_BYTES);
    for (let tile = 0; tile < 4096; tile++) {
        const offset = tile * UNDERWATER_TILE_STRIDE;
        for (;;) {
            const opcode = buffer.readUnsignedByte();
            if (opcode === 0) break;
            if (opcode === 1) { tiles[offset] = buffer.readUnsignedByte(); break; }
            if (opcode <= 49) {
                tiles[offset + 2] = buffer.readUnsignedByte();
                tiles[offset + 3] = opcode - 2;
            } else if (opcode > 81) tiles[offset + 1] = opcode - 81;
            // Native underworld mode consumes but does not apply render flags 50..81.
        }
    }
    if (buffer.remaining !== 0) throw new Error("Trailing native underwater terrain bytes");
    return { regionId, tiles: tiles.toString("base64"), locs: [] };
}

/** Native ul archives use delta-smart object ids and packed single-plane tile locations. */
export function decodeHdosUnderwaterLocs(bytes: Int8Array): VisualUnderwaterLoc[] {
    const buffer = new ByteBuffer(bytes);
    const locs: VisualUnderwaterLoc[] = [];
    let id = -1;
    for (;;) {
        const delta = buffer.readSmart3();
        if (delta === 0) break;
        id += delta;
        if (!Number.isSafeInteger(id) || id < 0 || id >= 0x10000000) throw new Error("Invalid native underwater object id");
        let location = 0;
        for (;;) {
            const delta = buffer.readUnsignedSmart();
            if (delta === 0) break;
            location += delta - 1;
            if (location >= 4096) throw new Error("Native underwater object lies outside its single region plane");
            const flags = buffer.readUnsignedByte();
            const shape = flags >> 2;
            if (shape > 22 || locs.length >= 100000) throw new Error("Unsupported native underwater object placement");
            locs.push([id, location >> 6, location & 63, shape, flags & 3]);
        }
    }
    if (buffer.remaining !== 0) throw new Error("Trailing native underwater scenery bytes");
    return locs;
}

type NativeIndex = Pick<CacheIndex, "getArchiveId" | "getFile">;
export interface HdosUnderwaterSource extends HdosObjectAliases {
    maps: NativeIndex;
    floor(overlay: boolean, id: number): Int8Array;
    object(id: number): Int8Array;
}

export function importHdosUnderwater(source: HdosUnderwaterSource): { underwater: VisualUnderwater; report: {
    maps: number; regions: number; locs: number; underlays: number; overlays: number; objects: number;
    skipped: Record<string, number>; examples: string[];
} } {
    const underwater: VisualUnderwater = { regions: [], underlays: [], overlays: [], objects: [] };
    const report = { maps: 0, regions: 0, locs: 0, underlays: 0, overlays: 0, objects: 0,
        skipped: {} as Record<string, number>, examples: [] as string[] };
    const skip = (kind: string, id: number, error: unknown) => {
        report.skipped[kind] = (report.skipped[kind] ?? 0) + 1;
        if (report.examples.length < 8) report.examples.push(`${kind} ${id}: ${error instanceof Error ? error.message : String(error)}`);
    };
    const underlays = new Set<number>(), overlays = new Set<number>(), objects = new Set<number>();
    for (let regionId = 0; regionId < 65536; regionId++) {
        const suffix = `${regionId >> 8}_${regionId & 255}`;
        const terrain = source.maps.getArchiveId(`um${suffix}`);
        if (terrain < 0) continue;
        report.maps++;
        try {
            const bytes = source.maps.getFile(terrain, 0)?.data;
            if (!bytes) throw new Error("Missing native underwater terrain");
            const region = decodeHdosUnderwaterTerrain(regionId, bytes);
            const tiles = Buffer.from(region.tiles, "base64");
            for (let offset = 0; offset < tiles.length; offset += UNDERWATER_TILE_STRIDE) {
                if (tiles[offset + 1]) underlays.add(tiles[offset + 1] - 1);
                if (tiles[offset + 2]) overlays.add(tiles[offset + 2] - 1);
            }
            const scenery = source.maps.getArchiveId(`ul${suffix}`);
            if (scenery >= 0) {
                try {
                    const bytes = source.maps.getFile(scenery, 0)?.data;
                    if (!bytes) throw new Error("Missing native underwater scenery");
                    region.locs = decodeHdosUnderwaterLocs(bytes);
                    for (const [id] of region.locs) objects.add(id);
                } catch (error) { skip("scenery", regionId, error); }
            }
            // Empty source regions intentionally contain no underwater geometry.
            if (tiles.some(byte => byte !== 0) || region.locs.length) underwater.regions.push(region);
        } catch (error) { skip("terrain", regionId, error); }
    }
    for (const [overlay, ids, output] of [[false, underlays, underwater.underlays], [true, overlays, underwater.overlays]] as const) {
        for (const id of [...ids].sort((a, b) => a - b)) {
            try { output.push(decodeHdosFloor(id, source.floor(overlay, id), overlay, source.aliasTexture)); }
            catch (error) { skip(overlay ? "overlay" : "underlay", id, error); }
        }
    }
    for (const id of [...objects].sort((a, b) => a - b)) {
        try { underwater.objects.push(decodeHdosUnderwaterObject(id, source.object(id), source)); }
        catch (error) { skip("object", id, error); }
    }
    const availableObjects = new Set(underwater.objects.map(row => row.id));
    for (const region of underwater.regions) region.locs = region.locs.filter(([id]) => availableObjects.has(id));
    report.regions = underwater.regions.length;
    report.locs = underwater.regions.reduce((sum, row) => sum + row.locs.length, 0);
    report.underlays = underwater.underlays.length; report.overlays = underwater.overlays.length; report.objects = underwater.objects.length;
    return { underwater, report };
}
