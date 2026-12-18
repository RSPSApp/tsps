import assert from "node:assert/strict";

import { openCache } from "../rs/cache/CacheFiles";
import { Js5Persistence } from "../rs/cache/js5/Js5Persistence";
import { Js5RangeClient } from "../rs/cache/js5/Js5RangeClient";
import { PresenceBitset } from "../rs/cache/js5/PresenceBitset";
import { Sector } from "../rs/cache/store/Sector";
import { SparseDat2 } from "../rs/cache/store/SparseDat2";
import { SparseMemoryStore } from "../rs/cache/store/SparseMemoryStore";

// A CacheStorage shared by every Js5Persistence, like the browser's across sessions.
const entries = new Map<string, { body: ArrayBuffer; headers: [string, string][] }>();
let puts = 0;
const cache = {
    async match(request: string) {
        const entry = entries.get(request);
        return entry && new Response(entry.body.slice(0), { headers: entry.headers });
    },
    async matchAll(request: string) {
        return [...entries].filter(([url]) => url.split("?")[0] === request)
            .map(([, entry]) => new Response(entry.body.slice(0), { headers: entry.headers }));
    },
    async put(request: string, response: Response) {
        puts++;
        entries.set(request, { body: await response.arrayBuffer(), headers: [...response.headers] });
    },
    async delete(request: string) {
        return entries.delete(request);
    },
};
(globalThis as any).caches = { open: async () => cache };

async function evictedChunkRestoresWithoutNetwork(): Promise<void> {
    const originalFetch = globalThis.fetch;
    let requests = 0;
    const totalSize = SparseDat2.CHUNK_BYTES * 2;
    const index = new ArrayBuffer(12);
    const idx = new DataView(index);
    for (const [archiveId, sector] of [[0, 1], [1, SparseDat2.CHUNK_SECTORS + 1]] as const) {
        idx.setUint8(archiveId * 6 + 2, 10);
        idx.setUint8(archiveId * 6 + 3, (sector >> 16) & 255);
        idx.setUint8(archiveId * 6 + 4, (sector >> 8) & 255);
        idx.setUint8(archiveId * 6 + 5, sector & 255);
    }
    const dat2 = new SparseDat2(totalSize, false);
    const presence = PresenceBitset.forSectorCount(Math.ceil(totalSize / Sector.SIZE), false);
    const store = new SparseMemoryStore(dat2, [index], presence);
    const persistence = new Js5Persistence("restore-evict", "/caches/restore-evict", dat2, presence);
    persistence.setMemoryBudget(SparseDat2.CHUNK_BYTES);
    const client = new Js5RangeClient("https://example.test/cache", store);
    client.readStored = (start, length) => persistence.read(start, length);
    client.onFetched((offset, bytes) => persistence.queue(offset, bytes.byteLength));
    globalThis.fetch = async (_url, options) => {
        requests++;
        const range = (options!.headers as Record<string, string>).Range;
        const [, start, end] = /bytes=(\d+)-(\d+)/.exec(range)!;
        return new Response(new Uint8Array(Number(end) - Number(start) + 1), {
            status: 206,
            headers: { "Content-Range": `bytes ${start}-${end}/${totalSize}` },
        });
    };
    try {
        await Promise.all([client.requestGroup(0, 0), client.requestGroup(0, 1)]);
        assert.equal(requests, 2, "the two groups' blocks are fetched once");
        await persistence.flush();
        persistence.evictNow();
        assert.equal(dat2.allocatedBytes, SparseDat2.CHUNK_BYTES, "the budget keeps one chunk resident");
        const evictedGroup = store.isGroupPresent(0, 0) ? 1 : 0;
        assert.equal(store.isGroupPresent(0, evictedGroup), false, "the evicted group reports a miss");
        requests = 0;
        await client.requestGroup(0, evictedGroup);
        assert.equal(requests, 0, "the evicted group is restored from CacheStorage, not the network");
        assert.equal(store.isGroupPresent(0, evictedGroup), true);
    } finally {
        globalThis.fetch = originalFetch;
    }
}

async function idbFallbackKeepsRangeBodiesLazy(): Promise<void> {
    const globals = globalThis as any;
    const original = { caches: globals.caches, indexedDB: globals.indexedDB,
        IDBKeyRange: globals.IDBKeyRange, Response: globals.Response };
    const records = new Map<string, any>();
    const cacheName = "http-range-cache";
    const prefix = "/caches/dat2/range/";
    let denyWrites = false;
    const request = (read: () => unknown, complete?: () => void): any => {
        const result: any = {};
        queueMicrotask(() => {
            result.result = read();
            result.onsuccess?.({ target: result });
            complete?.();
        });
        return result;
    };
    // IndexedDB structured-clones values. Blob payloads stay out of JS ArrayBuffers while
    // the cursor enumerates range headers; legacy records still clone their ArrayBuffers.
    const db = { transaction: () => {
        const tx: any = {};
        tx.objectStore = () => ({
            get: (key: string) => request(() => structuredClone(records.get(key))),
            put: (value: any) => {
                if (denyWrites) throw new Error("storage full");
                return request(() => records.set(value.key, structuredClone(value)), () => tx.oncomplete?.());
            },
            index: () => ({ openCursor: (name: string) => {
                const values = [...records.values()].filter(value => value.cacheName === name);
                const cursorRequest: any = {};
                let index = 0;
                const advance = () => queueMicrotask(() => {
                    cursorRequest.result = index === values.length ? null : {
                        get value() { return structuredClone(values[index]); },
                        continue() { index++; advance(); },
                    };
                    cursorRequest.onsuccess?.({ target: cursorRequest });
                });
                advance();
                return cursorRequest;
            } }),
        });
        return tx;
    } };
    try {
        globals.caches = undefined;
        globals.indexedDB = { open: () => request(() => db) };
        globals.IDBKeyRange = { only: (value: unknown) => value };
        const fallback = await openCache(cacheName);
        const payload = new Uint8Array(512 * 1024).fill(42);
        for (let i = 0; i < 4; i++) {
            await fallback.put(`${prefix}?s=${i}`, new Response(payload, {
                status: 206, statusText: "Partial Content", headers: {
                    "Content-Type": "application/octet-stream", "Range-Start": String(i * payload.byteLength),
                    "Content-Length": String(payload.byteLength),
                },
            }));
        }
        let copiedBytes = 0;
        globals.Response = class extends Response {
            constructor(body?: BodyInit | null, init?: ResponseInit) {
                if (body instanceof ArrayBuffer) copiedBytes += body.byteLength;
                super(body, init);
            }
        };
        const listed = await fallback.matchAll!(prefix, { ignoreSearch: true });
        assert.equal(listed.length, 4);
        assert.equal(copiedBytes, 0, "listing saved range headers must not copy every payload into a Response");
        for (let i = 0; i < listed.length; i++) {
            assert.equal(listed[i].headers.get("Range-Start"), String(i * payload.byteLength));
            assert.equal(listed[i].status, 206);
            assert.equal(listed[i].statusText, "Partial Content");
            assert.deepEqual(new Uint8Array(await listed[i].arrayBuffer()), payload);
        }
        globals.Response = original.Response;
        // Consuming one response must not consume the stored Blob or another response.
        for (let i = 0; i < 2; i++) {
            const hit = await fallback.match(`${prefix}?s=0`);
            assert.equal(hit?.url, `${prefix}?s=0`);
            assert.equal(hit?.headers.get("Content-Type"), "application/octet-stream");
            assert.deepEqual(new Uint8Array(await hit!.arrayBuffer()), payload);
        }
        const legacyUrl = "/legacy-cache-entry";
        records.set(`${cacheName}::${legacyUrl}`, { key: `${cacheName}::${legacyUrl}`, cacheName,
            requestUrl: legacyUrl, body: Uint8Array.of(3, 7, 9).buffer,
            headers: [["X-Legacy", "yes"]], status: 201, statusText: "Created" });
        for (const hit of [await fallback.match(legacyUrl), ...(await fallback.matchAll!(legacyUrl))]) {
            assert.equal(hit?.status, 201);
            assert.equal(hit?.statusText, "Created");
            assert.equal(hit?.headers.get("X-Legacy"), "yes");
            assert.deepEqual([...new Uint8Array(await hit!.arrayBuffer())], [3, 7, 9]);
        }
        denyWrites = true;
        const memoryFallback = await openCache("storage-full");
        await memoryFallback.put("/memory", new Response("still readable", { status: 202 }));
        assert.equal((await memoryFallback.match("/memory"))?.status, 202);
        assert.equal(await (await memoryFallback.match("/memory"))?.text(), "still readable");
        const native = { provider: "CacheStorage" };
        globals.caches = { open: async (name: string) => {
            assert.equal(name, `osrs-typescript::cache::${cacheName}`);
            return native;
        } };
        assert.equal(await openCache(cacheName), native, "secure contexts retain the native CacheStorage provider");
    } finally {
        Object.assign(globals, original);
    }
}

(async () => {
    const dat2 = new SparseDat2(Sector.SIZE * 100, false);
    const bytes = Uint8Array.from({ length: Sector.SIZE * 10 }, (_, i) => i % 251);
    dat2.write(Sector.SIZE * 20, bytes);

    const first = new Js5Persistence("test", "/caches/dat2", dat2);
    first.queue(Sector.SIZE * 20, bytes.byteLength);
    await first.flush();
    assert.equal(puts, 1);

    // The next session restores nothing into memory and reads stored bytes on demand.
    const next = new Js5Persistence("test", "/caches/dat2", new SparseDat2(dat2.byteLength, false));
    assert.deepEqual(await next.read(Sector.SIZE * 22 + 7, 1000), bytes.subarray(Sector.SIZE * 2 + 7, Sector.SIZE * 2 + 1007),
        "a range inside a stored one reads back from storage");
    assert.equal(await next.read(Sector.SIZE * 29, Sector.SIZE * 2), undefined, "a range running past what is stored goes to the network");
    assert.equal(await next.read(0, 10), undefined);

    next.queue(Sector.SIZE * 20, bytes.byteLength);
    await next.flush();
    assert.equal(puts, 1, "a range an earlier session stored is not stored again");

    // Fetch batching can join groups that previous flushes stored separately.
    const more = Uint8Array.from({ length: Sector.SIZE * 10 }, (_, i) => (i + 7) % 239);
    dat2.write(Sector.SIZE * 30, more);
    first.queue(Sector.SIZE * 30, more.byteLength);
    await first.flush();
    dat2.write(Sector.SIZE * 45, more.subarray(0, Sector.SIZE));
    first.queue(Sector.SIZE * 45, Sector.SIZE);
    await first.flush();
    const later = new Js5Persistence("test", "/caches/dat2", new SparseDat2(dat2.byteLength, false));
    const joined = await later.read(Sector.SIZE * 25, Sector.SIZE * 10);
    assert.ok(joined, "a batch spanning adjacent stored ranges reads entirely from storage");
    assert.deepEqual(joined, dat2.read(Sector.SIZE * 25, Sector.SIZE * 10));
    assert.equal(await later.read(Sector.SIZE * 19, Sector.SIZE * 2), undefined, "a gap before stored data still needs the network");
    assert.equal(await later.read(Sector.SIZE * 39, Sector.SIZE * 2), undefined, "a gap after stored data still needs the network");
    assert.equal(await later.read(Sector.SIZE * 39, Sector.SIZE * 7), undefined, "a gap between stored parts still needs the network");

    const stored = entries.get("/caches/dat2/range/?s=30&n=10")!;
    stored.body = stored.body.slice(0, Sector.SIZE);
    assert.equal(await later.read(Sector.SIZE * 25, Sector.SIZE * 10), undefined, "a truncated stored part is never returned as a complete batch");
    entries.delete("/caches/dat2/range/?s=30&n=10");
    assert.equal(await later.read(Sector.SIZE * 25, Sector.SIZE * 10), undefined, "an evicted part falls back to the network");

    // A mobile memory budget drops least-recently-used chunks once every sector that actually
    // holds data is persisted (absent sectors do not block eviction), and reports the bytes
    // remaining resident.
    const chunkDat2 = new SparseDat2(SparseDat2.CHUNK_BYTES * 2, false);
    const presence = PresenceBitset.forSectorCount(
        Math.ceil(chunkDat2.byteLength / Sector.SIZE),
        false,
    );
    const chunkBytes = new Uint8Array(Sector.SIZE).fill(9);
    chunkDat2.write(0, chunkBytes);
    presence.markSectors(0, 1);
    presence.markSectors(SparseDat2.CHUNK_SECTORS, 1);
    chunkDat2.write(SparseDat2.CHUNK_BYTES, chunkBytes);
    // Reading keeps chunk 0 newer than chunk 1, so chunk 1 is the one evicted.
    chunkDat2.read(SparseDat2.CHUNK_BYTES, 1);
    chunkDat2.read(0, 1);
    const budgeted = new Js5Persistence("budget", "/caches/budget", chunkDat2, presence);
    const evictions: number[] = [];
    budgeted.setEvictListener((freed, _total, resident) => {
        evictions.push(freed);
        assert.ok(resident <= SparseDat2.CHUNK_BYTES);
    });
    budgeted.queue(0, Sector.SIZE);
    budgeted.queue(SparseDat2.CHUNK_BYTES, Sector.SIZE);
    budgeted.setMemoryBudget(SparseDat2.CHUNK_BYTES);
    await budgeted.flush();
    assert.equal(chunkDat2.allocatedBytes, SparseDat2.CHUNK_BYTES, "resident sparse cache fits the budget");
    assert.equal(chunkDat2.chunks[0] !== undefined, true, "the newer chunk stays resident");
    assert.equal(chunkDat2.chunks[1], undefined, "the older persisted chunk was evicted");
    assert.ok(evictions.length >= 1, "eviction callback fires");
    assert.equal(budgeted.getMemoryStats().budgetBytes, SparseDat2.CHUNK_BYTES);
    assert.equal(budgeted.getMemoryStats().evictedBytes, SparseDat2.CHUNK_BYTES);
    assert.equal(presence.hasSectors(0, 1), true, "the resident chunk stays present");
    assert.equal(
        presence.hasSectors(SparseDat2.CHUNK_SECTORS, 1),
        false,
        "eviction clears the evicted chunk's presence bits",
    );
    // The evicted chunk is still readable from CacheStorage without a network request.
    const restored = await budgeted.read(SparseDat2.CHUNK_BYTES, Sector.SIZE);
    assert.deepEqual(restored, chunkBytes, "persisted bytes remain readable after eviction");
    await evictedChunkRestoresWithoutNetwork();

    (globalThis as any).caches = { open: async () => { throw new Error("storage denied"); } };
    const unavailable = new Js5Persistence("test", "/caches/dat2", dat2);
    assert.equal(await unavailable.read(Sector.SIZE * 20, Sector.SIZE), undefined,
        "unavailable storage must let the caller fetch from the network");
    unavailable.queue(Sector.SIZE * 20, Sector.SIZE);
    await unavailable.flush();
    unavailable.queue(Sector.SIZE * 21, Sector.SIZE);
    await unavailable.flush();
    await idbFallbackKeepsRangeBodiesLazy();
    console.log("js5 persistence read ok");
})().catch((error) => {
    console.error(error);
    process.exit(1);
});
