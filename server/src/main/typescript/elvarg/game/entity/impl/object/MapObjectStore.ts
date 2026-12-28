import { Location } from "../../../model/Location";
import { GameObject } from "./GameObject";

const REGION_TILES = 4 * 64 * 64;
const KEY_LIMIT = 4 * 16384 * 16384;
/** Set on a packed row once its tile is held as objects (or was deleted): the row is spent. */
const TAKEN = 1 << 30;
const TILE_SHIFT = 7;
/** How many region ids one {@link MapObjectStore.repackQuiet} goes past. A round ends at the highest region loaded: about 80 seconds for the whole map. */
const REPACK_REGIONS = 128;

/** One region's map objects, sorted by tile; the objects of one tile keep the order they were added in. */
interface PackedRegion {
    /** tile << 7 | type << 2 | face, plus TAKEN. The tile is plane << 12 | localX << 6 | localY. */
    readonly rows: Int32Array;
    readonly ids: Int32Array;
    /** Tiles with rows that are not TAKEN. */
    tiles: number;
    /** Tiles made into objects by a read: {@link MapObjectStore.repackQuiet} packs those left as they were. */
    opened: number[];
}

/**
 * Every shared object by tile key ({@link MapObjects.getHash}), as an ordinary Map.
 *
 * The cache's map has about five million objects and nearly all of them are never looked at, yet
 * as a GameObject, a Location, an array and a Map entry each they made up most of the heap, and a
 * full garbage collection visits every one. So the region loader's objects are kept as two numbers
 * each, and a tile's GameObjects are made the first time the tile is read. From then on the tile is
 * an ordinary entry: the same array and the same instances on every read, free to be changed.
 * Far-off reads (a route across the world) add up as well, so {@link repackQuiet} puts the tiles
 * nobody is near and nothing has changed back into their numbers.
 */
export class MapObjectStore extends Map<number, GameObject[]> {
    private regions: (PackedRegion | undefined)[] = [];
    /** Rows of regions still being loaded: tile row, id, tile row, id... */
    private readonly loading = new Map<number, number[]>();
    /** Tiles that only exist packed. */
    private packedTiles = 0;
    /** The region {@link repackQuiet} looks at next. */
    private repackAt = 0;

    /** Adds one of the cache map's own objects. {@link seal} the region once all are in. */
    public addPacked(id: number, x: number, y: number, z: number, type: number, face: number): void {
        const regionId = (x >> 6) << 8 | y >> 6;
        let rows = this.loading.get(regionId);
        if (!rows) this.loading.set(regionId, rows = []);
        rows.push((z << 12 | (x & 63) << 6 | y & 63) << TILE_SHIFT | type << 2 | face, id);
    }

    /** Sorts what {@link addPacked} collected for a region, so its tiles can be found. */
    public seal(regionId: number): void {
        const added = this.loading.get(regionId);
        if (!added) return;
        this.loading.delete(regionId);
        const earlier = this.regions[regionId];
        const before = earlier?.rows.length ?? 0;
        const total = before + added.length / 2;
        const row = (i: number) => i < before ? earlier!.rows[i] : added[(i - before) * 2];
        const id = (i: number) => i < before ? earlier!.ids[i] : added[(i - before) * 2 + 1];

        // Counting sort by tile: stable, so a tile's objects stay in the order they were added.
        const next = new Int32Array(REGION_TILES + 1);
        for (let i = 0; i < total; i++) next[tileOf(row(i)) + 1]++;
        for (let tile = 0; tile < REGION_TILES; tile++) next[tile + 1] += next[tile];
        const rows = new Int32Array(total);
        const ids = new Int32Array(total);
        for (let i = 0; i < total; i++) {
            const at = next[tileOf(row(i))]++;
            rows[at] = row(i);
            ids[at] = id(i);
        }
        let tiles = 0;
        for (let i = 0; i < total;) {
            const tile = tileOf(rows[i]);
            let end = i + 1;
            while (end < total && tileOf(rows[end]) === tile) end++;
            const key = keyOf(regionId, tile);
            const held = super.get(key);
            if (held) {
                // Something already stands here as an object (a spawn placed before the region loaded).
                for (let j = i; j < end; j++) {
                    if (rows[j] & TAKEN) continue;
                    held.push(unpack(key, rows[j], ids[j]));
                    rows[j] |= TAKEN;
                }
            } else if (!(rows[end - 1] & TAKEN)) {
                tiles++;
            }
            i = end;
        }
        this.packedTiles += tiles - (earlier?.tiles ?? 0);
        this.regions[regionId] = { rows, ids, tiles, opened: earlier?.opened ?? [] };
    }

    public override get(key: number): GameObject[] | undefined {
        if (this.loading.size > 0) this.sealFor(key);
        const held = super.get(key);
        if (held) return held;
        const region = this.packedAt(key);
        if (!region) return undefined;
        const { rows, ids } = region;
        const tile = localTile(key);
        const objects: GameObject[] = [];
        for (let i = firstRow(rows, tile); i < rows.length && tileOf(rows[i]) === tile; i++) {
            if (rows[i] & TAKEN) continue;
            objects.push(unpack(key, rows[i], ids[i]));
            rows[i] |= TAKEN;
        }
        if (objects.length === 0) return undefined;
        region.tiles--;
        this.packedTiles--;
        // An array that was pushed to keeps room for more, which adds up over millions of tiles.
        const exact = objects.length === 1 ? [objects[0]] : objects.slice();
        super.set(key, exact);
        region.opened.push(tile);
        return exact;
    }

    /**
     * Packs the tiles that were read but are still as the map has them, in the regions `isQuiet`
     * says nobody is or was lately near: a few regions a call, no more than about `most` tiles.
     * A tile read again afterwards has new instances of the same objects. Returns the tiles packed.
     */
    public repackQuiet(isQuiet: (regionId: number) => boolean, most = 2000): number {
        let looked = 0;
        let packed = 0;
        for (let i = 0; i < REPACK_REGIONS && looked < most && i < this.regions.length; i++) {
            if (this.repackAt >= this.regions.length) this.repackAt = 0;
            const regionId = this.repackAt++;
            const region = this.regions[regionId];
            if (!region || region.opened.length === 0 || this.loading.has(regionId) || !isQuiet(regionId)) continue;
            looked += region.opened.length;
            packed += this.repackRegion(regionId, region);
        }
        return packed;
    }

    private repackRegion(regionId: number, region: PackedRegion): number {
        const { rows, ids, opened } = region;
        const kept: number[] = [];
        for (const tile of opened) {
            const key = keyOf(regionId, tile);
            const held = super.get(key);
            if (!held) continue;
            const from = firstRow(rows, tile);
            let same = held.length > 0 && held.length === firstRow(rows, tile + 1) - from;
            for (let i = 0; same && i < held.length; i++) same = isAsPacked(held[i], key, rows[from + i], ids[from + i]);
            if (!same) {
                kept.push(tile);
                continue;
            }
            super.delete(key);
            for (let i = 0; i < held.length; i++) rows[from + i] &= ~TAKEN;
            region.tiles++;
            this.packedTiles++;
        }
        region.opened = kept;
        return opened.length - kept.length;
    }

    public override has(key: number): boolean {
        if (this.loading.size > 0) this.sealFor(key);
        return super.has(key) || this.isPacked(key);
    }

    public override set(key: number, objects: GameObject[]): this {
        if (this.loading.size > 0) this.sealFor(key);
        if (!super.has(key)) this.dropPacked(key);
        return super.set(key, objects);
    }

    public override delete(key: number): boolean {
        if (this.loading.size > 0) this.sealFor(key);
        return super.delete(key) || this.dropPacked(key);
    }

    /** Drops every object standing in a region, packed or not. */
    public deleteRegion(regionId: number): void {
        this.loading.delete(regionId);
        this.packedTiles -= this.regions[regionId]?.tiles ?? 0;
        this.regions[regionId] = undefined;
        for (let tile = 0; tile < REGION_TILES; tile++) super.delete(keyOf(regionId, tile));
    }

    public override clear(): void {
        this.regions = [];
        this.loading.clear();
        this.packedTiles = 0;
        super.clear();
    }

    public override get size(): number {
        this.sealAll();
        return super.size + this.packedTiles;
    }

    /** The tiles held as objects rather than packed (for measurements). */
    public get unpackedTiles(): number {
        return super.size;
    }

    /**
     * Every loaded object with one of these ids. Only the tiles that have one are unpacked, so
     * use this rather than walking values(), which has to make every object of the map.
     */
    public withIds(ids: Iterable<number>): GameObject[] {
        const wanted = new Set(ids);
        this.sealAll();
        for (let regionId = 0; regionId < this.regions.length; regionId++) {
            const region = this.regions[regionId];
            if (!region) continue;
            for (let i = 0; i < region.ids.length; i++) {
                if (wanted.has(region.ids[i]) && !(region.rows[i] & TAKEN)) this.get(keyOf(regionId, tileOf(region.rows[i])));
            }
        }
        const found: GameObject[] = [];
        for (const objects of super.values()) {
            for (const object of objects) if (wanted.has(object.getId())) found.push(object);
        }
        return found;
    }

    /**
     * Every loaded object standing in a box of tiles (both corners included), on one plane or on
     * all four. Only that box is unpacked, so use this rather than walking values().
     */
    public inArea(minX: number, minY: number, maxX: number, maxY: number, plane?: number): GameObject[] {
        const found: GameObject[] = [];
        for (let z = plane ?? 0; z <= (plane ?? 3); z++) {
            for (let x = Math.max(0, minX); x <= maxX; x++) {
                for (let y = Math.max(0, minY); y <= maxY; y++) {
                    const objects = this.get((z * 16384 + x) * 16384 + y);
                    if (objects) found.push(...objects);
                }
            }
        }
        return found;
    }

    /** Reads every object standing in a loaded region, tile by tile, without unpacking any. */
    public visitRegion(regionId: number, visit: (id: number, x: number, y: number, z: number, type: number, face: number) => void): void {
        this.seal(regionId);
        const region = this.regions[regionId];
        let row = 0;
        for (let tile = 0; tile < REGION_TILES; tile++) {
            const key = keyOf(regionId, tile);
            const held = super.get(key);
            if (held) {
                for (const object of held) {
                    const at = object.getLocation();
                    visit(object.getId(), at.getX(), at.getY(), at.getZ(), object.getType(), object.getFace());
                }
            }
            if (!region) continue;
            const { rows, ids } = region;
            for (; row < rows.length && tileOf(rows[row]) === tile; row++) {
                if (rows[row] & TAKEN) continue;
                visit(ids[row], key >> 14 & 16383, key & 16383, key >> 28, rows[row] >> 2 & 31, rows[row] & 3);
            }
        }
    }

    public override values(): MapIterator<GameObject[]> {
        this.unpackAll();
        return super.values();
    }

    public override keys(): MapIterator<number> {
        this.unpackAll();
        return super.keys();
    }

    public override entries(): MapIterator<[number, GameObject[]]> {
        this.unpackAll();
        return super.entries();
    }

    public override [Symbol.iterator](): MapIterator<[number, GameObject[]]> {
        return this.entries();
    }

    public override forEach(callback: (value: GameObject[], key: number, map: Map<number, GameObject[]>) => void, thisArg?: any): void {
        this.unpackAll();
        super.forEach(callback, thisArg);
    }

    private unpackAll(): void {
        this.sealAll();
        if (this.packedTiles === 0) return;
        for (let regionId = 0; regionId < this.regions.length; regionId++) {
            const rows = this.regions[regionId]?.rows;
            if (!rows) continue;
            for (let i = 0; i < rows.length; i++) if (!(rows[i] & TAKEN)) this.get(keyOf(regionId, tileOf(rows[i])));
        }
    }

    /** The packed region a key belongs to, if it has one. */
    private packedAt(key: number): PackedRegion | undefined {
        if (!isTile(key)) return undefined;
        return this.regions[regionOf(key)];
    }

    /** A tile used while its region is still loading (a neighbour's load can look over the border). */
    private sealFor(key: number): void {
        if (isTile(key)) this.seal(regionOf(key));
    }

    private sealAll(): void {
        for (const regionId of [...this.loading.keys()]) this.seal(regionId);
    }

    private isPacked(key: number): boolean {
        const rows = this.packedAt(key)?.rows;
        if (!rows) return false;
        const tile = localTile(key);
        for (let i = firstRow(rows, tile); i < rows.length && tileOf(rows[i]) === tile; i++) {
            if (!(rows[i] & TAKEN)) return true;
        }
        return false;
    }

    private dropPacked(key: number): boolean {
        const region = this.packedAt(key);
        if (!region) return false;
        const { rows } = region;
        const tile = localTile(key);
        let dropped = false;
        for (let i = firstRow(rows, tile); i < rows.length && tileOf(rows[i]) === tile; i++) {
            if (rows[i] & TAKEN) continue;
            rows[i] |= TAKEN;
            dropped = true;
        }
        if (dropped) {
            region.tiles--;
            this.packedTiles--;
        }
        return dropped;
    }
}

/** Whether a key is a tile of the map. A caller's coordinates may have a fraction, which no tile has. */
function isTile(key: number): boolean {
    return Number.isInteger(key) && key >= 0 && key < KEY_LIMIT;
}

function tileOf(row: number): number {
    return (row & ~TAKEN) >> TILE_SHIFT;
}

function regionOf(key: number): number {
    return (key >> 20 & 0xff) << 8 | key >> 6 & 0xff;
}

/** The tile within its region, from a key: MapObjects.getHash is (z * 16384 + x) * 16384 + y. */
function localTile(key: number): number {
    return key >> 28 << 12 | (key >> 14 & 63) << 6 | key & 63;
}

function keyOf(regionId: number, tile: number): number {
    return ((tile >> 12) * 16384 + ((regionId >> 8) * 64 + (tile >> 6 & 63))) * 16384 + (regionId & 0xff) * 64 + (tile & 63);
}

/** The first row of a tile, or where it would be. */
function firstRow(rows: Int32Array, tile: number): number {
    let low = 0;
    let high = rows.length;
    while (low < high) {
        const middle = (low + high) >> 1;
        if (tileOf(rows[middle]) < tile) low = middle + 1;
        else high = middle;
    }
    return low;
}

/** Whether an object is still what {@link unpack} made of this row, with nothing added to it. */
function isAsPacked(object: GameObject, key: number, row: number, id: number): boolean {
    const at = object.getLocation();
    return object.isMapOriginal() && object.getId() === id && object.getType() === (row >> 2 & 31) && object.getFace() === (row & 3)
        && at.getX() === (key >> 14 & 16383) && at.getY() === (key & 16383) && at.getZ() === key >> 28
        && !object.getOwner() && !object.getPrivateArea() && !object.getSpawnedBy() && object.getFlags().length === 0;
}

function unpack(key: number, row: number, id: number): GameObject {
    const location = new Location(key >> 14 & 16383, key & 16383, key >> 28);
    return new GameObject(id, location, row >> 2 & 31, row & 3, null).markMapOriginal();
}
