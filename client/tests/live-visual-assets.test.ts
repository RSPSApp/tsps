import assert from "node:assert/strict";
import "./browser-self";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { GearTextureLoader } from "../custom/items/GearTextureLoader";
import { GEAR_TEXTURE_START } from "../custom/items/GearVisualRegistry";
import { LiveCacheLoaderFactory } from "../rs/cache/loader/LiveCacheLoaderFactory";
import { PlayerRenderer } from "../render/player/PlayerRenderer";
import { Dat2CacheLoaderFactory } from "../rs/cache/loader/Dat2CacheLoaderFactory";
import type { CacheLoaderFactory } from "../rs/cache/loader/CacheLoaderFactory";

test("existing model consumers and borrowed methods follow asset changes in both directions", () => {
    class Loader {
        #prefix: string;
        constructor(prefix: string) { this.#prefix = prefix; }
        load(id: number): string { return this.#prefix + id; }
    }
    const vanilla = new Loader("osrs:"), native = new Loader("native:");
    const source = (loader: Loader) => ({ getModelLoader: () => loader }) as any;
    const live = new LiveCacheLoaderFactory(source(vanilla));
    const consumer = live.factory.getModelLoader() as any;
    const borrowed = consumer.load;
    for (const [loader, expected] of [[native, "native:7"], [vanilla, "osrs:7"], [native, "native:7"]] as const) {
        live.replace(source(loader));
        assert.equal(live.factory.getModelLoader(), consumer);
        assert.equal(consumer.load(7), expected);
        assert.equal(borrowed(7), expected, "a captured method must use the latest loader and its private state");
    }
});

test("a non-memoized real cache factory getter is resolved only once per visual generation", () => {
    const info = { name: "osrs-test", game: "oldschool", revision: 242 } as any;
    const actual = new Dat2CacheLoaderFactory(info, "dat2", {} as any);
    let constructions = 0;
    const get = actual.getBasTypeLoader.bind(actual);
    actual.getBasTypeLoader = () => { constructions++; return get(); };
    const live = new LiveCacheLoaderFactory(actual);
    const bas = live.factory.getBasTypeLoader();
    for (let i = 0; i < 100; i++) {
        bas.load(0); bas.getCount();
        assert.equal(live.factory.getBasTypeLoader(), bas);
    }
    assert.equal(constructions, 1, "a retained loader must retain its decoded caches and identity within a generation");
    live.replace(actual);
    bas.load(0); bas.load(0);
    assert.equal(constructions, 2, "a mode switch replaces each actual delegate exactly once");
});

test("the renderer texture loader follows optional cutout coverage across visual asset changes", () => {
    const source = (textures: object) => ({ getTextureLoader: () => textures }) as CacheLoaderFactory;
    const stock = source({});
    const cutout = source({ isAlphaMasked: (id: number) => id === 7 });
    const live = new LiveCacheLoaderFactory(stock);
    const rendererTextures = new GearTextureLoader(live.factory.getTextureLoader());
    assert.equal(rendererTextures.isAlphaMasked(7), false);

    live.replace(cutout);
    assert.equal(rendererTextures.isAlphaMasked(7), true);
    assert.equal(rendererTextures.isAlphaMasked(8), false);
    assert.equal(rendererTextures.isAlphaMasked(GEAR_TEXTURE_START), false);

    live.replace(stock);
    assert.equal(rendererTextures.isAlphaMasked(7), false);
    live.replace(cutout);
    assert.equal(rendererTextures.isAlphaMasked(7), true);
});

test("full player invalidation cannot retain same-ID poses or graphics from the previous visual mode", () => {
    const renderer = new PlayerRenderer({} as any) as any;
    renderer.poseCache.set("same-sequence-frame", new Float32Array(16));
    renderer.skeletalDurationCache.set(808, 10);
    renderer.variantCache.set("idle", {});
    let released = 0;
    const resource = () => ({ delete() { released++; } });
    renderer.spotRenderCache.set("spot", { vao: resource(), vb: resource(), ib: resource(), drawCall: resource() });
    renderer.cleanupAppearanceCache();
    for (const key of ["poseCache", "skeletalDurationCache", "variantCache", "spotRenderCache"]) assert.equal(renderer[key].size, 0, key);
    assert.equal(released, 4, "retired graphics release their GPU buffers");
});

test("live asset refresh replaces workers and visual caches while preserving session state", async () => {
    require.extensions[".glsl"] = (module, file) => { module.exports = readFileSync(file, "utf8"); };
    for (const extension of [".png", ".jpg", ".webp"]) require.extensions[extension] = (module, file) => { module.exports = file; };
    const { OsrsClient } = await import("../game/OsrsClient");
    const events: string[] = [], inventory = {}, variables = {}, actor = { x: 3200, hp: 42 };
    let finishWorker = () => {};
    const client = Object.assign(Object.create(OsrsClient.prototype), {
        visualRefreshTask: Promise.resolve(),
        loadedCache: { info: { name: "osrs-test", game: "oldschool", revision: 242 } },
        cacheSystem: {}, inventory, varManager: variables, actor,
        visualLoaders: { replace() { events.push("loaders"); } },
        objModelLoader: { clearCache() { events.push("item-models"); } },
        playerEcs: {
            cleanupAppearanceCache() { events.push("player-cache"); },
            getAllActiveIndices: () => [2],
            setBaseModel(index: number, value: unknown) { assert.equal(index, 2); assert.equal(value, undefined); },
        },
        npcInstances: { instanceMap: new Map([["npc", actor]]), applyNameOverrides() { events.push("npc-names"); } },
        clearMinimapImageUrls() {}, clearWorldMapImages() {},
        workerPool: { initCache(_cache: unknown, instances: unknown[]) {
            assert.deepEqual(instances, [actor]); events.push("workers");
            return new Promise<void>(resolve => { finishWorker = resolve; });
        } },
        renderer: {
            visualAssetsRefreshing: false,
            invalidateAnimationCaches() { events.push("animations"); },
            invalidateDefinitionCaches() { events.push("cancel-old-maps"); },
            async refreshVisualAssets() { events.push("renderer-resources"); },
        },
        widgetManager: { invalidateAll() { events.push("widgets"); } },
    }) as any;
    const pending = client.refreshVisualAssets();
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(client.renderer.visualAssetsRefreshing, true, "drawing pauses while workers/resources disagree");
    assert.ok(events.indexOf("cancel-old-maps") < events.indexOf("workers"));
    assert.ok(!events.includes("renderer-resources"), "worker preparation completes before GPU rebuilding");
    finishWorker(); await pending;
    assert.equal(client.renderer.visualAssetsRefreshing, false);
    assert.deepEqual(events, ["animations", "cancel-old-maps", "loaders", "npc-names", "item-models", "player-cache", "workers", "renderer-resources", "widgets"]);
    assert.equal(client.inventory, inventory); assert.equal(client.varManager, variables);
    assert.deepEqual(client.actor, { x: 3200, hp: 42 });
});
