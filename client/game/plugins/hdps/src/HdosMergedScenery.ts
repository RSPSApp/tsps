import { ByteBuffer } from "../../../../rs/io/ByteBuffer";

export interface HdosPlacement {
    position: number;
    attributes: number;
    originalId?: number;
    nativeId?: number;
}

const MAX_POSITIONS = 4 * 64 * 64;
const MAX_LOCATIONS = 100_000;
export const FLOOR_DECORATION_SHAPE = 22;

function locationId(id: number): boolean {
    return Number.isSafeInteger(id) && id >= 0 && id < 0x100000;
}

function readScenery(buffer: ByteBuffer, readPlacement: (id: number, position: number, attributes: number) => void): void {
    let id = -1;
    let count = 0;
    for (let deltaId; (deltaId = buffer.readSmart3()) !== 0;) {
        id += deltaId;
        if (!locationId(id)) throw new Error("Invalid scenery id");
        let position = 0;
        for (let delta; (delta = buffer.readUnsignedSmart()) !== 0;) {
            position += delta - 1;
            const attributes = buffer.readUnsignedByte();
            if (position >= MAX_POSITIONS || (attributes >> 2) > 22 || ++count > MAX_LOCATIONS) {
                throw new Error("Invalid scenery placement");
            }
            readPlacement(id, position, attributes);
        }
    }
    if (buffer.remaining !== 0) throw new Error("Trailing scenery bytes");
}

export function sceneryPlacementKey(id: number, position: number, attributes: number): number {
    return (id * MAX_POSITIONS + position) * 128 + attributes;
}

export function originalSceneryKeys(original: Int8Array): Set<number> {
    const keys = new Set<number>();
    readScenery(new ByteBuffer(original), (id, position, attributes) => {
        keys.add(sceneryPlacementKey(id, position, attributes));
    });
    return keys;
}

export function originalFloorDecorationPositions(original: Int8Array): Set<number> {
    const positions = new Set<number>();
    readScenery(new ByteBuffer(original), (_id, position, attributes) => {
        if ((attributes >> 2) === FLOOR_DECORATION_SHAPE) positions.add(position);
    });
    return positions;
}

type OriginalPlacement = HdosPlacement & { originalId: number; count: number };

export function countSceneryPlacements(data: Int8Array): Map<number, OriginalPlacement> {
    const placements = new Map<number, OriginalPlacement>();
    readScenery(new ByteBuffer(data), (originalId, position, attributes) => {
        const key = sceneryPlacementKey(originalId, position, attributes);
        const row = placements.get(key);
        if (row) row.count++;
        else placements.set(key, { originalId, position, attributes, count: 1 });
    });
    return placements;
}

function markChangedNeighborhood(changed: Set<number>, position: number): void {
    const plane = position >> 12;
    const x = (position >> 6) & 63;
    const z = position & 63;
    // Additions and relocated scenery can depend on adjoining walls, floors and roofs.
    for (let p = Math.max(0, plane - 1); p <= Math.min(3, plane + 1); p++) {
        for (let i = Math.max(0, x - 1); i <= Math.min(63, x + 1); i++) {
            for (let j = Math.max(0, z - 1); j <= Math.min(63, z + 1); j++) {
                changed.add((p << 12) | (i << 6) | j);
            }
        }
    }
}

function reconcileScenery(merged: HdosPlacement[], authoredBase: Int8Array, activeBase: Int8Array): HdosPlacement[] | undefined {
    const authored = countSceneryPlacements(authoredBase);
    let active: Map<number, OriginalPlacement>;
    try { active = countSceneryPlacements(activeBase); }
    catch { return undefined; }

    const changed = new Set<number>();
    let sharedPlacement = false;
    for (const [key, row] of authored) {
        const current = active.get(key);
        if (current) sharedPlacement = true;
        if (current?.count !== row.count) markChangedNeighborhood(changed, row.position);
    }
    if (!sharedPlacement) return undefined;
    for (const [key, row] of active) {
        if (!authored.has(key)) markChangedNeighborhood(changed, row.position);
    }

    const result: HdosPlacement[] = [];
    for (const row of merged) {
        if (!changed.has(row.position)) {
            result.push(row);
            continue;
        }
        if (row.originalId === undefined) continue;
        const key = sceneryPlacementKey(row.originalId, row.position, row.attributes);
        const previous = authored.get(key);
        const current = active.get(key);
        if (!previous?.count || !current?.count) continue;
        previous.count--;
        current.count--;
        result.push(row);
    }
    for (const { originalId, position, attributes, count } of active.values()) {
        if (!changed.has(position)) continue;
        for (let i = 0; i < count; i++) result.push({ originalId, position, attributes });
    }
    return result;
}

/** Apply authored edits even when an unrelated placement changed in the active cache. */
export function decodeHdosMergedScenery(archive: Int8Array, original: Int8Array): HdosPlacement[] | undefined {
    const buffer = new ByteBuffer(archive);
    if (buffer.readUnsignedByte() !== 2) return;
    const originalLength = buffer.readInt();
    if (originalLength <= 0 || originalLength > buffer.remaining) return;
    const authoredBase = archive.subarray(buffer.offset, buffer.offset + originalLength);
    const exact = authoredBase.length === original.length && authoredBase.every((value, index) => value === original[index]);
    buffer.offset += originalLength;
    const count = buffer.readInt();
    if (count < 0 || count > buffer.remaining / 8) throw new Error("Invalid native scenery alias count");
    const aliases = new Map<number, number>();
    for (let index = 0; index < count; index++) {
        const originalId = buffer.readInt();
        const nativeId = buffer.readInt();
        if (!locationId(originalId) || (nativeId !== -1 && !locationId(nativeId)) || aliases.has(originalId)) {
            throw new Error("Invalid native scenery alias");
        }
        aliases.set(originalId, nativeId);
    }
    const placements: HdosPlacement[] = [];
    readScenery(buffer, (id, position, attributes) => {
        // HDOS's merged reader uses the group ID as the original for flag 0 and as the native ID for flags 1 and 2.
        switch (buffer.readUnsignedByte()) {
            case 0: {
                const alias = aliases.get(id);
                placements.push({ position, attributes, originalId: id, nativeId: alias === -1 ? undefined : alias });
                break;
            }
            case 1: placements.push({ position, attributes, nativeId: id }); break;
            case 2: {
                const originalId = buffer.readInt();
                if (!locationId(originalId)) throw new Error("Invalid original scenery fallback id");
                placements.push({ position, attributes, originalId, nativeId: id });
                break;
            }
            default: throw new Error("Unsupported native scenery placement flag");
        }
    });
    return exact ? placements : reconcileScenery(placements, authoredBase, original);
}

export function encodeTitleScenery(rows: readonly (HdosPlacement & { id: number })[]): Int8Array {
    const bytes: number[] = [];
    function smart(value: number): void {
        if (value < 128) bytes.push(value);
        else bytes.push((value >> 8) + 128, value & 255);
    }
    let previousId = -1;
    let previousPosition = 0;
    for (const row of rows.slice().sort((a, b) => a.id - b.id || a.position - b.position)) {
        if (row.id !== previousId) {
            if (previousId >= 0) bytes.push(0);
            let delta = row.id - previousId;
            while (delta >= 32767) { smart(32767); delta -= 32767; }
            smart(delta);
            previousId = row.id;
            previousPosition = 0;
        }
        smart(row.position - previousPosition + 1);
        bytes.push(row.attributes);
        previousPosition = row.position;
    }
    if (previousId >= 0) bytes.push(0);
    bytes.push(0);
    return Int8Array.from(bytes);
}
