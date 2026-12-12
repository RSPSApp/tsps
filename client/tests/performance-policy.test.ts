import assert from "node:assert/strict";
import { ConfigManager } from "../runelite/client/config/ConfigManager";
import { PerformanceConfig, PerformanceMode, isWebGPURendererActive } from "../game/performance/PerformanceConfig";
import {
    computePerformancePolicy,
    getWorkerPerformancePolicy,
    initPerformancePolicy,
    resolveAutoTier,
    type PerformanceFacts,
} from "../game/performance/PerformancePolicy";

const desktop: PerformanceFacts = {
    handheld: false, ios: false, phone: false, coarsePointer: false,
    cores: 8, coresKnown: true, deviceMemoryGb: 8, signature: "policy-desktop",
};
const phone: PerformanceFacts = {
    handheld: true, ios: false, phone: true, coarsePointer: true,
    cores: 8, coresKnown: true, deviceMemoryGb: 4, signature: "policy-phone",
};

const policyFor = (mode: PerformanceMode, facts = desktop) => {
    const config = new ConfigManager();
    config.setConfigValue(PerformanceConfig, "mode", mode);
    return computePerformancePolicy(config, { facts, probe: false });
};

const low = policyFor(PerformanceMode.LOW);
assert.deepEqual({
    preset: low.preset, scene: low.sceneResolution, draw: low.drawDistanceCap, lod: low.lodThresholdCap,
    fps: low.fpsLimit, msaa: low.sceneMsaaSamples, workers: low.workerCount,
    map: low.mapSquareCacheLimit, chunkSquares: low.sceneChunkMaxSquares,
    chunkBytes: low.sceneChunkMaxBytes, fullDat2: low.cacheFullDat2, restore: low.cacheRestore,
    prefetch: low.cachePrefetch, nearby: low.nearbyOnlyMaps, oneSquare: low.oneMapSquarePerFrame,
    hudHz: low.hudMaxHz, hudCache: low.hudSizeCacheMs, unanimated: low.unanimatedPlayerCount,
    maxPlayers: low.maxPlayersPerMap, reducedOverlays: low.reducedOverlayWork,
    banding: low.colorBanding, fog: low.autoFogDepthFactor,
}, {
    preset: "low", scene: 0.5, draw: 12, lod: 8, fps: 30, msaa: 0, workers: 1,
    map: 48, chunkSquares: 1, chunkBytes: 24 << 20, fullDat2: false, restore: false,
    prefetch: false, nearby: true, oneSquare: true, hudHz: 25, hudCache: 500,
    unanimated: 25, maxPlayers: 32, reducedOverlays: true, banding: 55, fog: 0.7,
});

const medium = policyFor(PerformanceMode.MEDIUM);
assert.equal(medium.preset, "medium");
assert.equal(medium.sceneResolution, 0.75);
assert.equal(medium.drawDistanceCap, 20);
assert.equal(medium.lodThresholdCap, 14);
assert.equal(medium.fpsLimit, 60);
assert.equal(medium.sceneMsaaSamples, 0);
assert.equal(medium.workerCount, 2);
assert.equal(medium.mapSquareCacheLimit, 96);
assert.equal(medium.sceneChunkMaxSquares, 2);
assert.equal(medium.cacheFullDat2, false);
assert.equal(medium.cacheRestore, true);
assert.equal(medium.cachePrefetch, true);
assert.equal(medium.nearbyOnlyMaps, false);
assert.equal(medium.oneMapSquarePerFrame, false);
assert.equal(medium.hudMaxHz, 30);
assert.equal(medium.unanimatedPlayerCount, 100);
assert.equal(medium.maxPlayersPerMap, 64);
assert.equal(medium.reducedOverlayWork, false);

const high = policyFor(PerformanceMode.HIGH);
assert.equal(high.preset, "high");
assert.equal(high.sceneResolution, 1);
assert.equal(high.drawDistanceCap, 40);
assert.equal(high.lodThresholdCap, 24);
assert.equal(high.fpsLimit, 60);
assert.equal(high.workerCount, 4, "8 cores leaves headroom for four scene workers");
assert.equal(high.mapSquareCacheLimit, 160);
assert.equal(high.sceneChunkMaxSquares, 4);
assert.equal(high.cacheFullDat2, true);
assert.equal(high.nearbyOnlyMaps, false);
assert.equal(high.maxPlayersPerMap, Number.POSITIVE_INFINITY);

// Auto keeps today's mobile preset, including 30 FPS and the reduced scene.
const autoMobile = computePerformancePolicy(new ConfigManager(), { facts: phone, probe: false });
assert.equal(autoMobile.mode, PerformanceMode.AUTO);
assert.equal(autoMobile.preset, "low");
assert.equal(autoMobile.sceneResolution, 0.5);
assert.equal(autoMobile.drawDistanceCap, 12);
assert.equal(autoMobile.lodThresholdCap, 8, "the Low preset owns the mobile LOD cap");
assert.equal(autoMobile.fpsLimit, 30);
assert.equal(autoMobile.workerCount, 1);

// Auto desktop: core/memory caps first, then the probe.
assert.equal(resolveAutoTier({ ...desktop, cores: 2 }), "low");
assert.equal(resolveAutoTier({ ...desktop, cores: 4, deviceMemoryGb: undefined }), "medium");
assert.equal(resolveAutoTier(desktop, 2), "high");
assert.equal(resolveAutoTier(desktop, 6), "medium");
assert.equal(resolveAutoTier(desktop, 20), "low");
assert.equal(resolveAutoTier({ ...desktop, handheld: true }), "medium", "a fast flagship without a probe starts at Medium");
assert.equal(resolveAutoTier({ ...desktop, handheld: true }, 2), "high", "a proven fast handheld may reach High");
assert.equal(resolveAutoTier({ ...desktop, cores: 8, coresKnown: false, deviceMemoryGb: undefined }, 2), "high",
    "hidden hardware facts fall back to the probe");
assert.equal(resolveAutoTier(desktop, undefined, { historyTier: "high" }), "high",
    "a proven history wins over the coarse facts");
assert.equal(resolveAutoTier(desktop, undefined, { historyTier: "high", unclean: true }), "medium",
    "an unfinished previous session starts one tier lower");
assert.equal(resolveAutoTier(desktop, undefined, { historyTier: "minimum", unclean: true }), "minimum",
    "Minimum cannot go lower");

// Explicit overrides, including on a phone.
const overridden = new ConfigManager();
overridden.setConfigValue(PerformanceConfig, "mode", PerformanceMode.LOW);
overridden.setConfigValue(PerformanceConfig, "sceneResolution", 80);
overridden.setConfigValue(PerformanceConfig, "drawDistance", 120);
overridden.setConfigValue(PerformanceConfig, "fpsLimit", 0);
const custom = computePerformancePolicy(overridden, { facts: phone, probe: false });
assert.equal(custom.sceneResolution, 0.8);
assert.equal(custom.explicitDrawDistance, 120);
assert.equal(custom.fpsLimit, 0);
assert.equal(custom.explicitFpsLimit, 0);
assert.equal(custom.workerCount, 1, "Low's one-worker choice also satisfies the phone cap");

// Worker payload matches the policy.
const workerConfig = new ConfigManager();
workerConfig.setConfigValue(PerformanceConfig, "mode", PerformanceMode.MEDIUM);
initPerformancePolicy(workerConfig);
assert.deepEqual(getWorkerPerformancePolicy(), {
    mapSquareCacheLimit: 96,
    sceneChunkMaxSquares: 2,
    sceneChunkMaxBytes: 24 << 20,
    textureLayerLimit: 256,
    idbCacheByteLimit: 128 << 20,
});
assert.equal(getWorkerPerformancePolicy(1).sceneChunkMaxBytes, 48 << 20,
    "the worker cache is a total divided by the pool, not a per-worker limit");
assert.equal(medium.gpuMemoryCeiling, 160 << 20);
assert.equal(medium.cpuCacheCeiling, 128 << 20);
assert.equal(medium.idbCacheCeiling, 128 << 20);
assert.equal(medium.workerCacheTotalBytes, 48 << 20);

// WebGPU has no scene-resolution scaling yet: the control is disabled and says so.
(globalThis as any).__osrsClient = { renderer: { type: "webgpu" } };
assert.equal(isWebGPURendererActive(), true);
assert.equal(PerformanceConfig.items.sceneResolution.disabled?.(), true);
assert.match(PerformanceConfig.items.sceneResolution.disabledReason ?? "", /follow-up/);
(globalThis as any).__osrsClient = { renderer: { type: "webgl" } };
assert.equal(PerformanceConfig.items.sceneResolution.disabled?.(), false);
delete (globalThis as any).__osrsClient;

const minimum = policyFor(PerformanceMode.MINIMUM);
assert.equal(minimum.preset, "minimum");
assert.equal(minimum.sceneResolution, 0.4);
assert.equal(minimum.sceneResolutionMin, 0.35);
assert.equal(minimum.scenePixelCeiling, 0.7);

const ultra = policyFor(PerformanceMode.ULTRA);
assert.equal(ultra.preset, "ultra");
assert.equal(ultra.sceneResolutionMax, 1.25);
assert.equal(ultra.drawDistanceCap, 90);
assert.equal(ultra.hdDrawDistanceCap, 160);
assert.equal(ultra.lodThresholdCap, 90);
assert.equal(ultra.hdLodThresholdCap, 160);

console.log("performance policy: tier table, Auto rule, overrides and worker payload");
