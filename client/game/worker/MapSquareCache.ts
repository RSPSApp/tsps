import { getCustomDefinitionKey } from "../../custom/definitions/CustomDefinitionStore";
import type { CacheInfo } from "../../rs/cache/CacheInfo";
import type { SdMapData } from "../../render/loader/SdMapData";
import type { SdMapLoaderInput } from "../../render/loader/SdMapLoaderInput";
import type { VarManager } from "../../rs/config/vartype/VarManager";
import { Scene } from "../../rs/scene/Scene";
import { BaseTypeLoader } from "../../rs/config/TypeLoader";
import type { SceneChunkCache } from "../../render/loader/SceneChunkCache";

/**
 * Bump when SdMapData or the geometry the loader emits changes, so old entries stop matching.
 * 6: loc id 0 is built (Dwarf Cannon's remains multiloc); format 5 squares left it out.
 * 7: rev 242 multilocs (loc opcodes 97/98) are built. Until #4007/#4135 the browser decoded them
 *    with a stale ByteBuffer.js and drew none, and the squares stored then kept serving that
 *    (Edgeville's poll booth and loot chest, issue #4240).
 * 25: 117 HD texture slots, projected UVs, face routing, wind and terrain gap metadata.
 * 29: shared 117 HD ground metadata and repaired shoreline geometry.
 * 30: the height map carries each tile's surface kind, which actors are grounded by.
 * 31: optional Real Weather ground coverage and foliage wind with compact stock and HD geometry.
 * 32: Real Weather roof, overhang and wall coverage masks, and NPC snow contact.
 * 33: combine the shared HD ground and shoreline layout with Real Weather coverage and wind.
 * 34: combine native actor tile surface metadata with Real Weather coverage and wind.
 * 35: combine foreground loc chunk seeding and animation offsets with weather geometry.
 * 36: upper ground and roofs flagged to show from below (0x8) draw with the ground on every plane, not only plane 1.
 * 37: an animated multiloc follows the ground when the variant it shows does, not its map parent.
 * 38: floor decorations are cut and lifted where their tile's drawn ground covered them.
 * 39: minimap floors are ground colours, walls and sprites instead of a picture.
 * 40: a bridge's scenery blocks the plane it is walked on, also on the bank beside it and in instances.
 */
export const CACHE_FORMAT = 40;
// Desktop HD scenes can cover 64 squares before walking into the next scene.
// Retain several scene windows rather than evicting the previous login's squares.
// The Performance preset overrides this through setMapSquareCacheLimit (handhelds cap at 64).
export let MAX_SQUARES = 256;

export function setMapSquareCacheLimit(limit: number): void {
    MAX_SQUARES = Math.max(1, Math.min(256, limit | 0));
}

const DB_NAME = "map-square-cache";

/** [0 = varbit, 1 = varp, id, value] read while building; a hit needs the same values now. */
export type VarRead = [number, number, number];

/** 53-bit hash (cyrb53): region data and change lists are too varied for the 32-bit `fnv`. */
function hash53(values: ArrayLike<number>): string {
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < values.length; i++) {
        a = Math.imul(a ^ (values[i] & 0xff), 2654435761);
        b = Math.imul(b ^ (values[i] & 0xff), 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return `${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}.${values.length.toString(36)}`;
}

/** Region data is replaced, never edited, so its hash is kept while the array lives. */
const regionHashes = new WeakMap<object, string>();
function regionHash(bytes: ArrayLike<number> | undefined): string {
    if (!bytes) return "";
    let hash = regionHashes.get(bytes);
    if (hash === undefined) regionHashes.set(bytes, hash = hash53(bytes));
    return hash;
}

/**
 * The runtime changes (loc overrides, spawned and added locs, terrain edits, replaced regions) that
 * can affect this square's build, as key fields. SdMapDataLoader builds a 64-tile core with six
 * source tiles on every side: a change in that border can affect lighting, collision and metadata,
 * one outside it can't. Undefined when a change can't be placed, or is a plugin's paint: never cache that.
 */
export function sceneChanges(input: SdMapLoaderInput): string[] | undefined {
    const minX = input.mapX * Scene.MAP_SQUARE_SIZE - 6;
    const minY = input.mapY * Scene.MAP_SQUARE_SIZE - 6;
    const maxX = minX + Scene.MAP_SQUARE_SIZE + 12;
    const maxY = minY + Scene.MAP_SQUARE_SIZE + 12;
    const inside = (x: number, y: number) => x >= minX && x < maxX && y >= minY && y < maxY;
    // The builder looks these up by tile or region, so the order they arrived in makes no difference.
    const lookedUp: string[] = [];
    // These it places one after another: locs sharing a tile come out in this order.
    const placed: string[] = [];
    const collections = [
        ["o", input.locOverrides, lookedUp], ["s", input.locSpawns, placed], ["t", input.terrainOverrides, lookedUp],
    ] as const;
    for (const [kind, entries, changes] of collections) {
        for (const [key, value] of (entries ?? []) as Iterable<[string, { moveToX?: number; moveToY?: number }]>) {
            const [x, y, level] = key.split(",").map(Number);
            if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(level) ||
                level < 0 || level >= Scene.MAX_LEVELS) return undefined;
            let affects = inside(x, y);
            if (value.moveToX !== undefined || value.moveToY !== undefined) {
                if (!Number.isInteger(value.moveToX) || !Number.isInteger(value.moveToY)) return undefined;
                affects ||= inside(value.moveToX!, value.moveToY!);
            }
            if (affects) changes.push(`${kind}${key}=${JSON.stringify(value, Object.keys(value).sort())}`);
        }
    }
    for (const key of input.hiddenLocs ?? []) {
        const [x, y] = key.split(",").map(Number);
        if (inside(x, y)) lookedUp.push(`h${key}`);
    }
    for (const key of input.paintedLocs?.keys() ?? []) {
        const [x, y] = key.split(",").map(Number);
        if (inside(x, y)) return undefined;
    }
    for (const { id, x, y, level, shape, rotation } of input.extraLocs ?? []) {
        const loc = [id, x, y, level, shape, rotation];
        if (!loc.every(Number.isInteger)) return undefined;
        placed.push(`x${loc}`);
    }
    for (const [regionId, region] of input.mapRegionReplacements ?? []) {
        if (!Number.isInteger(regionId) || regionId < 0 || regionId > 0xffff) return undefined;
        const x = (regionId >> 8) * Scene.MAP_SQUARE_SIZE;
        const y = (regionId & 0xff) * Scene.MAP_SQUARE_SIZE;
        if (x < maxX && x + Scene.MAP_SQUARE_SIZE > minX && y < maxY && y + Scene.MAP_SQUARE_SIZE > minY) {
            lookedUp.push(`r${regionId}=${regionHash(region.terrainData)}/${regionHash(region.objectData)}`);
        }
    }
    return [...lookedUp.sort(), ...placed];
}

/** Whole squares of the world map can be stored; the changes inside them are part of the key. */
export function isCacheable(input: SdMapLoaderInput): boolean {
    return input.persistentCache === true &&
        Number.isInteger(input.mapX) && Number.isInteger(input.mapY) &&
        !input.doorOnly &&
        !input.locOnly &&
        !input.minimapOnly &&
        !input.instance &&
        !input.overrideRenderPos &&
        !input.extraNpcs?.length &&
        sceneChanges(input) !== undefined;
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
    return `${prefix}|${squareKey(input, npcsHash, definitionArchiveKey)}`;
}

/** Everything but the cache itself that decides what a square's build looks like. */
export function squareKey(input: SdMapLoaderInput, npcsHash = "", definitionArchiveKey = ""): string {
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
        ...(input.weatherGround && !input.farOnly ? ["weatherGround"] : []),
        input.loadNpcs ? npcsHash : "",
        ...(getCustomDefinitionKey() ? [`customDefinitions:${getCustomDefinitionKey()}`] : []),
        ...(definitionArchiveKey ? [`definitionArchives:${definitionArchiveKey}`] : []),
        // Only when on, so squares cached before this option keep their keys.
        ...(input.smoothLocAnimations ? [`smoothLocAnimations:${input.smoothLocAnimationSteps ?? 4}`] : []),
    ];
    const changes = sceneChanges(input);
    return `${fnv(JSON.stringify(fields))}-${input.mapX},${input.mapY}` +
        (changes?.length ? CHANGED + hash53(new TextEncoder().encode(JSON.stringify(changes))) : "");
}

/** Between a square's own key and the hash of the runtime changes built into it. */
const CHANGED = "~";

/** What the keys of all changed builds of `key`'s square start with; undefined for an unchanged build. */
export function changedVariants(key: string): string | undefined {
    const end = key.indexOf(CHANGED, key.indexOf("|") + 1);
    return end < 0 ? undefined : key.slice(0, end + CHANGED.length);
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

export type SquareEntry = { data: SdMapData; reads: VarRead[]; chunks?: ReturnType<SceneChunkCache["geometryView"]> };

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
export async function readSquare(key: string): Promise<SquareEntry | undefined> {
    try {
        const db = await openDb();
        if (!db) return undefined;
        // Read-only, so the workers' reads after a teleport run together instead of in turn.
        const entry = (await req(db.transaction("data", "readonly").objectStore("data").get(key))) as SquareEntry | undefined;
        if (entry) {
            const compacted = compactSquareGeometry(entry.data);
            const tx = db.transaction(compacted ? ["data", "meta"] : "meta", "readwrite");
            if (compacted) {
                try { tx.objectStore("data").put(entry, key); } catch {}
            }
            tx.objectStore("meta").put({ lastUsed: Date.now() }, key);
        }
        return entry;
    } catch {
        return undefined;
    }
}

export async function writeSquare(key: string, entry: SquareEntry): Promise<void> {
    try {
        const db = await openDb();
        if (!db) return;
        const tx = db.transaction(["data", "meta"], "readwrite");
        const data = tx.objectStore("data");
        const meta = tx.objectStore("meta");
        data.put(entry, key); // clones now, before the caller transfers the buffers away
        meta.put({ lastUsed: Date.now() }, key);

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
        const variants = changedVariants(key);
        if (variants) {
            // Felled trees and opened doors make a new variant on nearly every visit. Only the last
            // one is kept, or a few busy squares would push all the others out.
            const all = (await req(meta.getAllKeys())) as string[];
            for (const k of all) if (k !== key && k.startsWith(variants)) drop(k);
        }
        const count = await req(meta.count());
        if (count > MAX_SQUARES) {
            let excess = count - MAX_SQUARES;
            const cursor = meta.index("lastUsed").openKeyCursor();
            await new Promise<void>((resolve, reject) => {
                cursor.onerror = () => reject(cursor.error);
                cursor.onsuccess = () => {
                    const c = cursor.result;
                    if (!c || excess <= 0) return resolve();
                    if (c.primaryKey !== key) {
                        drop(c.primaryKey);
                        excess--;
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
