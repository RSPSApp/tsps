import { ByteBuffer } from "../../../../rs/io/ByteBuffer";
import { readHdosMergedTerrainHeader } from "./HdosMapMetadata";

export interface HdosTerrainLayer {
    /** Definition index. Tile archives store this value plus one. */
    readonly id: number;
    readonly native: boolean;
}

export interface HdosTileAppearance {
    readonly underlay: HdosTerrainLayer | undefined;
    readonly overlay: HdosTerrainLayer | undefined;
    readonly shape: number;
    readonly rotation: number;
}

export interface HdosTileTopology {
    /** -1 uses the map's normal implicit height. Other values are raw eight-unit deltas. */
    readonly height: number;
    readonly renderFlags: number;
}

interface TerrainTile {
    underlay: number;
    overlay: number;
    nativeUnderlay: boolean;
    nativeOverlay: boolean;
    shape: number;
    rotation: number;
    height: number;
    flags: number;
}

const PLANE_TILES = 64 * 64;
const TILE_COUNT = 4 * PLANE_TILES;

function readTile(buffer: ByteBuffer, wide: boolean, merged: boolean): TerrainTile {
    const tile: TerrainTile = {
        underlay: 0, overlay: 0, nativeUnderlay: false, nativeOverlay: false,
        shape: 0, rotation: 0, height: -1, flags: 0,
    };
    for (;;) {
        const opcode = wide ? buffer.readUnsignedShort() : buffer.readUnsignedByte();
        if (opcode === 0) return tile;
        if (opcode === 1) {
            const height = buffer.readUnsignedByte();
            tile.height = height === 1 ? 0 : height;
            return tile;
        }
        if (opcode <= 49) {
            tile.overlay = wide ? buffer.readUnsignedShort() : buffer.readUnsignedByte();
            tile.shape = tile.overlay === 0 ? 0 : (opcode - 2) >> 2;
            tile.rotation = tile.overlay === 0 ? 0 : (opcode - 2) & 3;
            tile.nativeOverlay = merged && buffer.readUnsignedByte() !== 0;
        } else if (opcode <= 81) {
            tile.flags = opcode - 49;
        } else {
            tile.underlay = opcode - 81;
            tile.nativeUnderlay = merged && buffer.readUnsignedByte() !== 0;
        }
    }
}

function samePaint(left: TerrainTile, right: TerrainTile): boolean {
    return left.underlay === right.underlay && left.overlay === right.overlay &&
        left.shape === right.shape && left.rotation === right.rotation;
}

function layer(tileId: number, native: boolean): HdosTerrainLayer | undefined {
    return tileId > 0 ? { id: tileId - 1, native } : undefined;
}

function visitCompatibleTerrainTiles(archive: Int8Array, currentTerrain: Int8Array, currentWide: boolean,
    visit: (i: number, baseline: TerrainTile, authored: TerrainTile, compatibleColumn: boolean) => void): Uint8Array {
    const { originalOffset, mergedOffset, wide } = readHdosMergedTerrainHeader(archive);
    const original = new ByteBuffer(archive.subarray(originalOffset, mergedOffset));
    const merged = new ByteBuffer(archive);
    merged.offset = mergedOffset;
    const current = new ByteBuffer(currentTerrain);
    const changedColumns = new Uint8Array(PLANE_TILES);
    for (let i = 0; i < TILE_COUNT; i++) {
        const baseline = readTile(original, wide, false);
        const appearance = readTile(merged, wide, true);
        const column = i % PLANE_TILES;
        if (current.remaining === 0) {
            changedColumns[column] = 1;
            continue;
        }
        let active: TerrainTile;
        try {
            active = readTile(current, currentWide, false);
        } catch (error) {
            // The scene reader permits a truncated map square at the world edge.
            // Only fully decoded tiles can qualify in that square.
            if (!(error instanceof Error) || error.message !== "Buffer overflow") throw error;
            changedColumns[column] = 1;
            continue;
        }
        if (!samePaint(baseline, active) || baseline.height !== active.height || baseline.flags !== active.flags) {
            changedColumns[column] = 1;
            continue;
        }
        visit(i, baseline, appearance, changedColumns[column] === 0);
    }
    return changedColumns;
}

/** Compatible paint uses cache order (plane * 64 + x) * 64 + z. Gameplay keeps its own topology. */
export function resolveHdosTerrainAppearance(archive: Int8Array, currentTerrain: Int8Array,
    currentWide: boolean): ReadonlyMap<number, HdosTileAppearance> {
    const result = new Map<number, HdosTileAppearance>();
    visitCompatibleTerrainTiles(archive, currentTerrain, currentWide, (i, baseline, appearance) => {
        if (appearance.overlay > 2048 || appearance.underlay > 2048) return;
        if (samePaint(baseline, appearance) && !appearance.nativeUnderlay && !appearance.nativeOverlay) return;
        result.set(i, {
            underlay: layer(appearance.underlay, appearance.nativeUnderlay),
            overlay: layer(appearance.overlay, appearance.nativeOverlay),
            shape: appearance.shape,
            rotation: appearance.rotation,
        });
    });
    return result;
}

/** Preview heights depend on the lower planes of the same tile column. */
export function resolveHdosTitleTopology(archive: Int8Array, currentTerrain: Int8Array,
    currentWide: boolean): ReadonlyMap<number, HdosTileTopology> {
    const result = new Map<number, HdosTileTopology>();
    visitCompatibleTerrainTiles(archive, currentTerrain, currentWide, (i, baseline, authored, compatibleColumn) => {
        if (!compatibleColumn || (authored.height === baseline.height && authored.flags === baseline.flags)) return;
        result.set(i, { height: authored.height, renderFlags: authored.flags });
    });
    return result;
}

/** A live column moves as a unit, including any floors whose coverage changed. */
export function resolveHdosWorldTopology(archive: Int8Array, currentTerrain: Int8Array,
    currentWide: boolean): ReadonlyMap<number, HdosTileTopology> {
    const result = new Map<number, HdosTileTopology>();
    const changedColumns = visitCompatibleTerrainTiles(archive, currentTerrain, currentWide, (i, baseline, authored, compatible) => {
        if (!compatible || (authored.height === baseline.height && authored.flags === baseline.flags &&
            samePaint(baseline, authored))) return;
        result.set(i, { height: authored.height, renderFlags: authored.flags });
    });
    for (const i of result.keys()) {
        if (changedColumns[i % PLANE_TILES]) result.delete(i);
    }
    return result;
}
