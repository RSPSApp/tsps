// A browser that cached a map square before a geometry change must not keep serving it. Format 6
// builds loc id 0 (the Dwarf Cannon remains at the watchtower, square 40,53); format 5 squares
// left it out, and their tile-loc metadata has no loc 0 whose varp could trigger a rebuild.
// Format 7 builds rev 242 multilocs: format 6 squares stored while the browser failed to decode
// them (stale ByteBuffer.js, #4007/#4135) left out Edgeville's poll booth and loot chest (#4240).
// Format 8 adds a fourth static vertex word, so old 12-byte buffers cannot be reused.
// Format 9 corrects optional floor textures whose world UVs exceeded the packed range.
import assert from "node:assert/strict";
import { ACTOR_VERTEX_STRIDE, NATIVE_ACTOR_VERTEX_STRIDE } from "../render/buffer/ActorNormals";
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
    assert.ok(CACHE_FORMAT >= 37, "older squares lack native layouts with shared 117 HD blending and shoreline repair");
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
    const staleKeys = Array.from({ length: CACHE_FORMAT - 5 }, (_, i) => i + 5)
        .map((format) => key.replace(`/v${CACHE_FORMAT}|`, `/v${format}|`));
    for (const staleKey of staleKeys) {
        assert.notEqual(staleKey, key);
        assert.notEqual(cachePrefix(staleKey), cachePrefix(key));
        stores.data.set(staleKey, { data: { missingLocs: true }, reads: [] });
        stores.meta.set(staleKey, { lastUsed: 1 });
    }

    assert.equal(await readSquare(key), undefined, "old geometry formats are not served: the loader builds them again");
    const fresh = { data: { locZero: true }, reads: [[1, 0, 3]] };
    await writeSquare(key, fresh as any);
    for (const staleKey of staleKeys) {
        assert.equal(stores.data.has(staleKey), false, "storing the rebuilt square purges the old formats");
        assert.equal(stores.meta.has(staleKey), false);
    }
    assert.deepEqual((await readSquare(key))?.data, fresh.data, "the rebuilt square is the one served");
    const nativeKey = cacheKey(info, watchtower, "", "", "bundle:models1-textures1-animations1");
    const otherChoices = cacheKey(info, watchtower, "", "", "bundle:models0-textures1-animations1");
    await writeSquare(nativeKey, { data: { native: true }, reads: [] } as any);
    await writeSquare(otherChoices, { data: { native: "textures-only" }, reads: [] } as any);
    assert.deepEqual((await readSquare(key))?.data, fresh.data, "turning visual replacements off restores base geometry");
    assert.deepEqual((await readSquare(nativeKey))?.data, { native: true });
    assert.deepEqual((await readSquare(otherChoices))?.data, { native: "textures-only" },
        "each selected visual variant retains its own persisted geometry");
    assert.notEqual(nativeKey, cacheKey(info, { ...watchtower, titleScenery: true }, "", "", "bundle:models1-textures1-animations1"));
    assert.notEqual(nativeKey, cacheKey(info, { ...watchtower, sceneryDecorations: true }, "", "", "bundle:models1-textures1-animations1"));
    const npcInput = { ...watchtower, loadNpcs: true };
    for (const [mount, stride] of [["", ACTOR_VERTEX_STRIDE], ["pack-a", NATIVE_ACTOR_VERTEX_STRIDE],
        ["pack-b", NATIVE_ACTOR_VERTEX_STRIDE]] as const) {
        const mountKey = cacheKey(info, npcInput, "npcs", "", "", mount);
        assert.equal(await readSquare(mountKey), undefined, "a new mount cannot reuse another stride or pack");
        const npcVertices = new Uint8Array(2 * stride).subarray(stride);
        npcVertices[0] = stride;
        await writeSquare(mountKey, { data: { npcVertices, npcVertexStride: stride }, reads: [] } as any);
        const data = (await readSquare(mountKey))!.data;
        assert.equal(data.npcVertexStride, stride);
        assert.equal(data.npcVertices.byteLength, stride);
        assert.equal(data.npcVertices.buffer.byteLength, stride);
    }
    const unmounted = (await readSquare(cacheKey(info, npcInput, "npcs")))!.data;
    assert.equal(unmounted.npcVertexStride, ACTOR_VERTEX_STRIDE, "unmount restores the compact persisted geometry");
    console.log("map-square-cache-format: ok");
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
