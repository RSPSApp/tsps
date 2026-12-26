import assert from "node:assert/strict";
import { test } from "node:test";

import { getPrefetchIndexIds } from "../game/Caches";
import { SoundEffectLoader } from "../rs/audio/SoundEffectLoader";
import { CacheSystem } from "../rs/cache/CacheSystem";
import { IndexType } from "../rs/cache/IndexType";
import { GroupMissingError } from "../rs/cache/js5/GroupMissingError";

const { loadCache, loadCacheInfos, loadCacheList } = require("../scripts/cache/load-util");

const SOUND = 2393;

function soundBytes(): Int8Array {
    const info = loadCacheList(loadCacheInfos()).latest;
    const cache = CacheSystem.fromFiles(info, loadCache(info).files);
    const file = cache.getIndex(IndexType.DAT2.soundEffects).getFileSmart(SOUND);
    assert.ok(file, `sound ${SOUND} is in the cache`);
    return file.data;
}

function missingThenPresent(bytes: Int8Array) {
    let present = false;
    const reads: number[] = [];
    const index = {
        getFileIds: () => [0],
        getFileSmart: (id: number) => {
            reads.push(id);
            if (!present) throw new GroupMissingError(IndexType.DAT2.soundEffects, id, 0, bytes.length);
            return { data: bytes };
        },
    };
    const cacheSystem = {
        indexExists: () => true,
        getIndex: () => index,
    };
    return {
        cacheSystem: cacheSystem as any,
        reads,
        arrive: () => {
            present = true;
        },
    };
}

test("a cold sound retries as soon as its group fetch lands", async () => {
    const cache = missingThenPresent(soundBytes());
    const info = loadCacheList(loadCacheInfos()).latest;
    const waited: string[] = [];
    const loader = new SoundEffectLoader(info, cache.cacheSystem, undefined, async (indexId, archiveId) => {
        waited.push(`${indexId}:${archiveId}`);
        await new Promise((resolve) => setTimeout(resolve, 5));
        cache.arrive();
    });
    const t0 = performance.now();
    const raw = await loader.loadWithRetry(SOUND);
    assert.ok(raw && raw.samples.length > 0, "the sound decodes once its group is present");
    assert.deepEqual(waited, [`${IndexType.DAT2.soundEffects}:${SOUND}`]);
    assert.ok(performance.now() - t0 < 150, "well under the 250ms poll");
    assert.equal(cache.reads.length, 2);
});

test("without a group waiter a cold sound still polls", async () => {
    const cache = missingThenPresent(soundBytes());
    const info = loadCacheList(loadCacheInfos()).latest;
    const loader = new SoundEffectLoader(info, cache.cacheSystem);
    const pending = loader.loadWithRetry(SOUND);
    await new Promise((resolve) => setTimeout(resolve, 20));
    cache.arrive();
    const t0 = performance.now();
    const raw = await pending;
    assert.ok(raw && raw.samples.length > 0);
    assert.ok(performance.now() - t0 >= 200, "the retry waited out the poll");
});

test("background prefetch includes sound effects", () => {
    const info = loadCacheList(loadCacheInfos()).latest;
    assert.deepEqual(getPrefetchIndexIds(info), [
        IndexType.DAT2.models,
        IndexType.DAT2.animations,
        IndexType.DAT2.soundEffects,
    ]);
});
