// A browser that cached a map square before a geometry change must not keep serving it. Format 6
// builds loc id 0 (the Dwarf Cannon remains at the watchtower, square 40,53); format 5 squares
// left it out, and their tile-loc metadata has no loc 0 whose varp could trigger a rebuild.
// Format 7 builds rev 242 multilocs: format 6 squares stored while the browser failed to decode
// them (stale ByteBuffer.js, #4007/#4135) left out Edgeville's poll booth and loot chest (#4240).
import assert from "node:assert/strict";
import { CACHE_FORMAT, cacheKey, cachePrefix, readSquare, writeSquare } from "../game/worker/MapSquareCache";

const info: any = { game: "oldschool", environment: "live", name: "c1", revision: 230, timestamp: "t", size: 5 };
const watchtower: any = {
    persistentCache: true, mapX: 40, mapY: 53, maxLevel: 3, loadNpcs: false,
    smoothTerrain: true, minimizeDrawCalls: false, loadedTextureIds: new Set(),
};

// In-memory IndexedDB with the two stores MapSquareCache opens.
const stores = { data: new Map<string, any>(), meta: new Map<string, any>() };
const request = (read: () => unknown): any => {
    const result: any = {};
    queueMicrotask(() => {
        result.result = read();
        result.onsuccess?.();
    });
    return result;
};
const store = (map: Map<string, any>) => ({
    get: (key: string) => request(() => map.get(key)),
    put: (value: any, key: string) => request(() => map.set(key, value)),
    delete: (key: string) => map.delete(key),
    getAllKeys: () => request(() => [...map.keys()]),
    count: () => request(() => map.size),
    createIndex: () => {},
    index: () => ({ openKeyCursor: () => request(() => null) }),
});
const db = {
    createObjectStore: (name: "data" | "meta") => store(stores[name]),
    transaction: () => ({
        objectStore: (name: "data" | "meta") => store(stores[name]),
        set oncomplete(callback: () => void) { setTimeout(callback, 0); },
    }),
};
(globalThis as any).indexedDB = {
    open: () => {
        const open: any = { result: db };
        queueMicrotask(() => {
            open.onupgradeneeded?.();
            open.onsuccess?.();
        });
        return open;
    },
};

async function main(): Promise<void> {
    assert.ok(CACHE_FORMAT >= 39, "squares cached with a minimap picture instead of its floors use a different format");
    assert.ok(CACHE_FORMAT >= 40, "squares cached with a bridge's collision on the wrong plane use a different format");
    const key = cacheKey(info, watchtower, "");
    assert.notEqual(cacheKey(info, { ...watchtower, hdMaterials: true }, ""), key,
        "compact and 117 HD geometry occupy different cache entries");
    const cutawayKey = cacheKey(info, { ...watchtower, roofCutawayGeometry: true }, "");
    assert.notEqual(cutawayKey, key, "tile-split geometry must have a separate cache entry");
    assert.equal(cacheKey(info, { ...watchtower, roofCutawayGeometry: false }, ""), key);
    assert.equal(cacheKey(info, { ...watchtower, farOnly: true, roofCutawayGeometry: true }, ""),
        cacheKey(info, { ...watchtower, farOnly: true }, ""), "far geometry stays shared across plugin settings");
    const weatherKey = cacheKey(info, { ...watchtower, weatherGround: true }, "");
    const bothKey = cacheKey(info, { ...watchtower, roofCutawayGeometry: true, weatherGround: true }, "");
    assert.equal(new Set([key, cutawayKey, weatherKey, bothKey]).size, 4,
        "weather coverage and roof cutaway geometry use independent cache entries");
    assert.equal(cacheKey(info, { ...watchtower, weatherGround: false }, ""), key);
    assert.equal(cacheKey(info, { ...watchtower, farOnly: true, roofCutawayGeometry: true, weatherGround: true }, ""),
        cacheKey(info, { ...watchtower, farOnly: true }, ""));
    const staleKeys = [5, 6, 7, 8, 20, 21, 22, 23, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39].map((format) => key.replace(`/v${CACHE_FORMAT}|`, `/v${format}|`));
    for (const staleKey of staleKeys) {
        assert.notEqual(staleKey, key);
        assert.notEqual(cachePrefix(staleKey), cachePrefix(key));
        stores.data.set(staleKey, { data: { missingLocs: true }, reads: [] });
        stores.meta.set(staleKey, { lastUsed: 1 });
    }

    assert.equal(await readSquare(key), undefined, "old geometry is rebuilt under the new cache format");
    const fresh = { data: { locZero: true }, reads: [[1, 0, 3]] };
    await writeSquare(key, fresh as any);
    for (const staleKey of staleKeys) {
        assert.equal(stores.data.has(staleKey), false, "storing the rebuilt square purges the old formats");
        assert.equal(stores.meta.has(staleKey), false);
    }
    assert.deepEqual((await readSquare(key))?.data, fresh.data, "the rebuilt square is the one served");

    // Of a square's builds with runtime changes only the last is kept; the unchanged one, and other
    // squares' changed builds, stay.
    const changed = (x: number, newId: number) => ({
        ...watchtower, mapX: x >> 6, locOverrides: new Map([[`${x},3410,0,1`, { newId }]]),
    });
    const [felled, regrown, other] = [changed(2600, 1), changed(2600, 2), changed(2700, 1)].map((input) => cacheKey(info, input, ""));
    for (const stored of [other, felled, regrown]) await writeSquare(stored, { data: { stored }, reads: [] } as any);
    assert.equal(await readSquare(felled), undefined, "the square's earlier changed build is replaced");
    for (const kept of [key, other, regrown]) assert.ok(await readSquare(kept), kept);
    console.log("map-square-cache-format: ok");
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
