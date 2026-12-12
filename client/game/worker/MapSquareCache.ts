import { getCustomDefinitionKey } from "../../custom/definitions/CustomDefinitionStore";
import type { CacheInfo } from "../../rs/cache/CacheInfo";
import type { SdMapData } from "../../render/loader/SdMapData";
import type { SdMapLoaderInput } from "../../render/loader/SdMapLoaderInput";
import type { VarManager } from "../../rs/config/vartype/VarManager";
import { Scene } from "../../rs/scene/Scene";
import { BaseTypeLoader } from "../../rs/config/TypeLoader";
import type { SceneChunkCache } from "../../render/loader/SceneChunkCache";
import { getTextureLayerLimit } from "../../render/loader/TextureAtlasBudget";

/**
 * Bump when SdMapData or the geometry the loader emits changes, so old entries stop matching.
 * 6: loc id 0 is built (Dwarf Cannon's remains multiloc); format 5 squares left it out.
 * 7: rev 242 multilocs (loc opcodes 97/98) are built. Until #4007/#4135 the browser decoded them
 *    with a stale ByteBuffer.js and drew none, and the squares stored then kept serving that
 *    (Edgeville's poll booth and loot chest, issue #4240).
 * 25: 117 HD texture slots, projected UVs, face routing, wind and terrain gap metadata.
 * 29: shared 117 HD ground metadata and repaired shoreline geometry.
 * 30: the height map carries each tile's surface kind, which actors are grounded by.
 * 32: foreground squares seed reusable loc chunks, with offsets past any animation geometry.
 */
export const CACHE_FORMAT = 33;
// Desktop HD scenes can cover 64 squares before walking into the next scene.
// Retain several scene windows rather than evicting the previous login's squares.
// The Performance preset overrides this through setMapSquareCacheLimit (handhelds cap at 64).
export let MAX_SQUARES = 256;
/** Byte budget for the persisted square cache. */
export let MAX_BYTES = 256 << 20;

export function setMapSquareCacheLimit(limit: number): void {
    MAX_SQUARES = Math.max(1, Math.min(256, limit | 0));
}

export function setMapSquareCacheByteLimit(limit: number): void {
    MAX_BYTES = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 256 << 20;
}

/**
 * Rough retained size of a stored square. The cache stores typed-array geometry; strings and
 * decoded source objects are already dropped before this runs. Shared buffers are counted once.
 */
export function estimateEntryBytes(entry: unknown): number {
    const buffers = new Set<ArrayBufferLike>();
    const visit = (value: unknown, depth: number): number => {
        if (!value || depth > 6) return 0;
        if (ArrayBuffer.isView(value)) {
            if (buffers.has(value.buffer)) return 0;
            buffers.add(value.buffer);
            return value.byteLength;
        }
        if (value instanceof ArrayBuffer) {
            if (buffers.has(value)) return 0;
            buffers.add(value);
            return value.byteLength;
        }
        if (typeof Blob !== "undefined" && value instanceof Blob) return value.size;
        if (Array.isArray(value)) {
            let bytes = 0;
            for (const item of value) bytes += visit(item, depth + 1);
            return bytes;
        }
        if (value instanceof Map) {
            let bytes = 0;
            for (const item of value.values()) bytes += visit(item, depth + 1);
            return bytes;
        }
        if (typeof value === "object") {
            const record = value as Record<string, unknown>;
            // Source snapshots, icons and profile data are not retained in IndexedDB.
            let bytes = 0;
            for (const [key, item] of Object.entries(record)) {
                if (key === "minimapInput" || key === "minimapIcons" || key === "worldMapIcons" ||
                    key === "mapProfile" || key === "cacheName") continue;
                bytes += visit(item, depth + 1);
            }
            return bytes;
        }
        return 0;
    };
    return visit(entry, 0);
}

const DB_NAME = "map-square-cache";

/** [0 = varbit, 1 = varp, id, value] read while building; a hit needs the same values now. */
export type VarRead = [number, number, number];

/**
 * Cache base builds with no runtime changes in their source scene. Global changes elsewhere
 * cannot affect them; changes in the full border can affect lighting, collision and metadata.
 */
export function isCacheable(input: SdMapLoaderInput): boolean {
    if (!(
        input.persistentCache === true &&
        Number.isInteger(input.mapX) && Number.isInteger(input.mapY) &&
        !input.doorOnly &&
        !input.locOnly &&
        !input.minimapOnly &&
        !input.instance &&
        !input.overrideRenderPos &&
        !input.extraLocs?.length &&
        !input.extraNpcs?.length
    )) return false;

    // SdMapDataLoader builds a 64-tile core with six source tiles on every side.
    const minX = input.mapX * Scene.MAP_SQUARE_SIZE - 6;
    const minY = input.mapY * Scene.MAP_SQUARE_SIZE - 6;
    const maxX = minX + Scene.MAP_SQUARE_SIZE + 12;
    const maxY = minY + Scene.MAP_SQUARE_SIZE + 12;
    const affectsPoint = (x: number, y: number) =>
        !Number.isInteger(x) || !Number.isInteger(y) ||
        (x >= minX && x < maxX && y >= minY && y < maxY);
    const affectsKey = (key: string) => {
        const [x, y, level] = key.split(",").map(Number);
        return !Number.isInteger(level) || level < 0 || level >= Scene.MAX_LEVELS || affectsPoint(x, y);
    };
    for (const [key, override] of input.locOverrides ?? []) {
        if (affectsKey(key)) return false;
        if (override.moveToX !== undefined || override.moveToY !== undefined) {
            if (override.moveToX === undefined || override.moveToY === undefined ||
                affectsPoint(override.moveToX, override.moveToY)) return false;
        }
    }
    for (const changes of [input.locSpawns, input.terrainOverrides]) {
        for (const key of changes?.keys() ?? []) if (affectsKey(key)) return false;
    }
    for (const regionId of input.mapRegionReplacements?.keys() ?? []) {
        if (!Number.isInteger(regionId) || regionId < 0 || regionId > 0xffff) return false;
        const x = (regionId >> 8) * Scene.MAP_SQUARE_SIZE;
        const y = (regionId & 0xff) * Scene.MAP_SQUARE_SIZE;
        if (x < maxX && x + Scene.MAP_SQUARE_SIZE > minX &&
            y < maxY && y + Scene.MAP_SQUARE_SIZE > minY) return false;
    }
    return true;
}

/**
 * A build is storable only if its final pass hit no missing groups (those render as gaps), and
 * while no config type has failed to decode in this worker: a failed type stays cached
 * half-decoded (BaseTypeLoader), so its locs, NPCs or items are missing from the geometry, and a
 * stored square would keep them missing after the decoder is fixed.
 */
export function shouldStore(complete: boolean, data: unknown): boolean {
    return complete && !!data && BaseTypeLoader.decodeFailures.size === 0;
}

export function fnv(text: string): string {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
    }
    return (h >>> 0).toString(36);
}

/** "<cache identity>|<hash of every input that changes the output>". */
export function cacheKey(info: CacheInfo, input: SdMapLoaderInput, npcsHash: string, definitionArchiveKey = ""): string {
    const prefix = `${info.game}/${info.environment}/${info.name}/${info.revision}/${info.timestamp}/${info.size}/v${CACHE_FORMAT}`;
    const fields = [
        input.mapX,
        input.mapY,
        input.maxLevel,
        input.loadNpcs,
        input.smoothTerrain,
        input.minimizeDrawCalls,
        ...(input.hdMaterials ? ["hdMaterials"] : []),
        // The opt-in geometry has its own cache entry. Stock and far geometry keep their keys.
        ...(input.roofCutawayGeometry && !input.farOnly ? ["roofCutawayGeometry:v1"] : []),
        ...(input.farOnly ? ["farOnly:v2"] : []),
        input.loadNpcs ? npcsHash : "",
        // Layer indices are baked into vertices; a different atlas budget is a different build.
        `textureAtlas:${getTextureLayerLimit()}`,
        ...(getCustomDefinitionKey() ? [`customDefinitions:${getCustomDefinitionKey()}`] : []),
        ...(definitionArchiveKey ? [`definitionArchives:${definitionArchiveKey}`] : []),
        // Only when on, so squares cached before this option keep their keys.
        ...(input.smoothLocAnimations ? [`smoothLocAnimations:${input.smoothLocAnimationSteps ?? 4}`] : []),
    ];
    return `${prefix}|${fnv(JSON.stringify(fields))}-${input.mapX},${input.mapY}`;
}

export function cachePrefix(key: string): string {
    return key.slice(0, key.indexOf("|") + 1);
}

// Var reads made by any build in this worker; extra reads from a concurrent load only cost hits.
const recorders = new Set<Map<string, VarRead>>();
const tracked = new WeakSet<VarManager>();

export function trackVarReads(vm: VarManager): void {
    if (tracked.has(vm)) return;
    tracked.add(vm);
    const bit = vm.getVarbit.bind(vm);
    const varp = vm.getVarp.bind(vm);
    vm.getVarbit = (id: number) => {
        const v = bit(id);
        for (const r of recorders) r.set(`0,${id}`, [0, id, v]);
        return v;
    };
    vm.getVarp = (id: number) => {
        const v = varp(id);
        for (const r of recorders) r.set(`1,${id}`, [1, id, v]);
        return v;
    };
}

export async function recordVarReads<T>(
    run: () => Promise<T>,
): Promise<{ result: T; reads: VarRead[] }> {
    const rec = new Map<string, VarRead>();
    recorders.add(rec);
    try {
        const result = await run();
        return { result, reads: [...rec.values()] };
    } finally {
        recorders.delete(rec);
    }
}

export function varReadsMatch(vm: VarManager, reads: VarRead[]): boolean {
    return reads.every(([kind, id, value]) => (kind === 0 ? vm.getVarbit(id) : vm.getVarp(id)) === value);
}

type Entry = { data: SdMapData; reads: VarRead[]; chunks?: ReturnType<SceneChunkCache["geometryView"]> };

function req<T>(r: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
    });
}

function done(tx: IDBTransaction): Promise<void> {
    return new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () => reject(tx.error);
    });
}

let dbPromise: Promise<IDBDatabase | undefined> | undefined;
const purged = new Set<string>();

function openDb(): Promise<IDBDatabase | undefined> {
    dbPromise ??= new Promise((resolve) => {
        try {
            const open = indexedDB.open(DB_NAME, 1);
            open.onupgradeneeded = () => {
                const db = open.result;
                db.createObjectStore("data");
                db.createObjectStore("meta").createIndex("lastUsed", "lastUsed");
            };
            open.onsuccess = () => resolve(open.result);
            open.onerror = open.onblocked = () => resolve(undefined);
        } catch {
            resolve(undefined);
        }
    });
    return dbPromise;
}

export function compactSquareGeometry(data: SdMapData): boolean {
    let changed = false;
    for (const key of ["vertices", "doorVertices", "npcVertices"] as const) {
        const bytes = data[key];
        if (bytes && bytes.buffer.byteLength !== bytes.byteLength) {
            data[key] = bytes.slice();
            changed = true;
        }
    }
    const loc = data.loc;
    if (loc && loc.vertices.buffer.byteLength !== loc.vertices.byteLength) {
        loc.vertices = loc.vertices.slice();
        changed = true;
    }
    return changed;
}

/** Every failure resolves to "no cache": map loading must never depend on storage. */
export async function readSquare(key: string): Promise<Entry | undefined> {
    try {
        const db = await openDb();
        if (!db) return undefined;
        const tx = db.transaction(["data", "meta"], "readwrite");
        const entry = (await req(tx.objectStore("data").get(key))) as Entry | undefined;
        if (entry) {
            if (compactSquareGeometry(entry.data)) {
                try { tx.objectStore("data").put(entry, key); } catch {}
            }
            tx.objectStore("meta").put({ lastUsed: Date.now() }, key);
        }
        return entry;
    } catch {
        return undefined;
    }
}

export async function writeSquare(key: string, entry: Entry): Promise<void> {
    try {
        const db = await openDb();
        if (!db) return;
        const tx = db.transaction(["data", "meta"], "readwrite");
        const data = tx.objectStore("data");
        const meta = tx.objectStore("meta");
        data.put(entry, key); // clones now, before the caller transfers the buffers away
        meta.put({ lastUsed: Date.now(), bytes: estimateEntryBytes(entry) }, key);

        const prefix = cachePrefix(key);
        const drop = (k: IDBValidKey) => {
            data.delete(k);
            meta.delete(k);
        };
        if (!purged.has(prefix)) {
            // Entries of another cache revision can never match again.
            purged.add(prefix);
            const all = (await req(meta.getAllKeys())) as string[];
            for (const k of all) if (!k.startsWith(prefix)) drop(k);
        }
        const metas = (await req(meta.getAll())) as Array<{ bytes?: number }>;
        const count = metas.length;
        let totalBytes = metas.reduce((sum, item) => sum + (Number(item.bytes) || 0), 0);
        let excess = Math.max(0, count - MAX_SQUARES);
        if (excess > 0 || totalBytes > MAX_BYTES) {
            const cursor = meta.index("lastUsed").openCursor();
            await new Promise<void>((resolve, reject) => {
                cursor.onerror = () => reject(cursor.error);
                cursor.onsuccess = () => {
                    const c = cursor.result;
                    if (!c || (excess <= 0 && totalBytes <= MAX_BYTES)) return resolve();
                    if (c.primaryKey !== key) {
                        const bytes = Number((c.value as { bytes?: number } | undefined)?.bytes) || 0;
                        drop(c.primaryKey);
                        excess--;
                        totalBytes -= bytes;
                    }
                    c.continue();
                };
            });
        }
        await done(tx);
    } catch {
        // quota or storage disabled: keep going without a cache
    }
}
