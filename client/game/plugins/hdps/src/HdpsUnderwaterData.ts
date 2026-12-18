import type { VisualFloor } from "../../../../common/cache/VisualAssetBundle";
import { UNDERWATER_REGION_BYTES, UNDERWATER_TILE_STRIDE,
    type VisualUnderwater, type VisualUnderwaterObject, type VisualUnderwaterRegion } from "../../../../common/cache/VisualUnderwater";

export interface HdpsUnderwaterTile {
    depth: number;
    underlayId: number;
    overlayId: number;
    shape: number;
    rotation: number;
}

/** Lazily decode only nearby regions. The full-world pack never expands into one giant grid. */
export class HdpsUnderwaterData {
    readonly regions: ReadonlyMap<number, VisualUnderwaterRegion>;
    readonly underlays: ReadonlyMap<number, VisualFloor>;
    readonly overlays: ReadonlyMap<number, VisualFloor>;
    readonly objects: ReadonlyMap<number, VisualUnderwaterObject>;
    private readonly decoded = new Map<number, Uint8Array>();

    constructor(source: VisualUnderwater, private readonly maxDecodedRegions = 8) {
        this.regions = new Map(source.regions.map(row => [row.regionId, row]));
        this.underlays = new Map(source.underlays.map(row => [row.id, row]));
        this.overlays = new Map(source.overlays.map(row => [row.id, row]));
        this.objects = new Map(source.objects.map(row => [row.id, row]));
    }

    tileAt(x: number, z: number): HdpsUnderwaterTile | undefined {
        if (!Number.isInteger(x) || !Number.isInteger(z) || x < 0 || z < 0 || x >= 16384 || z >= 16384) return;
        const id = ((x >> 6) << 8) | (z >> 6);
        const row = this.regions.get(id);
        if (!row) return;
        let bytes = this.decoded.get(id);
        if (bytes) this.decoded.delete(id);
        else {
            const raw = atob(row.tiles);
            if (raw.length !== UNDERWATER_REGION_BYTES) throw new Error(`Invalid HDPS underwater region ${id}`);
            bytes = Uint8Array.from(raw, character => character.charCodeAt(0));
        }
        this.decoded.set(id, bytes);
        while (this.decoded.size > Math.max(1, this.maxDecodedRegions)) this.decoded.delete(this.decoded.keys().next().value!);
        const offset = (((x & 63) << 6) | (z & 63)) * UNDERWATER_TILE_STRIDE;
        return { depth: bytes[offset] * 8, underlayId: bytes[offset + 1] - 1, overlayId: bytes[offset + 2] - 1,
            shape: bytes[offset + 3] >> 2, rotation: bytes[offset + 3] & 3 };
    }

    heightAt(x: number, z: number, surfaceHeight: (x: number, z: number) => number): number {
        const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
        const corner = (x: number, z: number) => surfaceHeight(x, z) + (this.tileAt(x, z)?.depth ?? 0);
        if (!fx && !fz) return corner(ix, iz);
        const south = corner(ix, iz) * (1 - fx) + corner(ix + 1, iz) * fx;
        const north = corner(ix, iz + 1) * (1 - fx) + corner(ix + 1, iz + 1) * fx;
        return south * (1 - fz) + north * fz;
    }

    clearDecoded(): void { this.decoded.clear(); }
    get decodedBytes(): number { return this.decoded.size * UNDERWATER_REGION_BYTES; }
}
