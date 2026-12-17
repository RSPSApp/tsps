import assert from "node:assert/strict";
import { test } from "node:test";

import type { Archive } from "../rs/cache/Archive";
import type { CacheInfo } from "../rs/cache/CacheInfo";
import { ByteBuffer } from "../rs/io/ByteBuffer";
import { ArchivedTypeLoader } from "../rs/config/ArchivedTypeLoader";
import { ArchiveTypeLoader } from "../rs/config/TypeLoader";
import { Type } from "../rs/config/Type";

const cacheInfo: CacheInfo = { name: "test", game: "oldschool", environment: "live", revision: 242, timestamp: "", size: 0 };

class FakeType extends Type {
    decodeOpcode(): void {}
}

/** A loader of `max` entries over ids 1..99, counting the cache's deletes (LRU touches and evictions). */
function loader(max: number) {
    const archive = {
        id: 0,
        fileCount: 99,
        getFile: () => ({ getDataAsBuffer: () => new ByteBuffer(new Int8Array([0])) }),
    } as unknown as Archive;
    const types = new ArchiveTypeLoader(FakeType, cacheInfo, archive);
    (types as any).maxCacheSize = max;
    let deletes = 0;
    const del = types.cache.delete.bind(types.cache);
    types.cache.delete = (id: number) => { deletes++; return del(id); };
    return { types, deletes: () => deletes };
}

test("a type cache far from full returns hits without reordering itself", () => {
    const { types, deletes } = loader(8);
    const first = types.load(1);
    for (let id = 2; id <= 6; id++) types.load(id);
    for (let frame = 0; frame < 100; frame++) for (let id = 1; id <= 6; id++) types.load(id);
    assert.equal(deletes(), 0, "6 of 8 entries: no LRU touch, no eviction");
    assert.equal(types.load(1), first, "a hit returns the same object");
});

test("a type cache near full keeps the entries in use and evicts the oldest unused", () => {
    const { types } = loader(8);
    const hot = types.load(1);
    for (let id = 2; id <= 7; id++) types.load(id);
    types.load(1); // 7 of 8: in the last quarter, so this hit moves it to the back
    types.load(8);
    types.load(9);
    types.load(10);
    assert.equal(types.cache.size, 8);
    assert.equal(types.load(1), hot, "the entry in use survived the evictions");
    assert.equal(types.cache.has(2), false, "the oldest unused entries went first");
    assert.equal(types.cache.has(3), false);
});

test("a native type load does not touch the empty archived map", () => {
    const base = { load: (id: number) => ({ id }) as any, getCount: () => 10, clearCache() {} };
    const archived = new ArchivedTypeLoader<any>(base, FakeType, () => undefined);
    const map = (archived as any).archived as Map<number, unknown>;
    let deletes = 0;
    const del = map.delete.bind(map);
    map.delete = (id: number) => { deletes++; return del(id); };
    for (let id = 0; id < 50; id++) assert.equal(archived.load(id).id, id);
    assert.equal(deletes, 0);
    map.set(3, {});
    archived.load(3);
    assert.equal(map.has(3), false, "an archived entry whose source went away is still dropped");
});
