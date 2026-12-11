import assert from "node:assert/strict";
import { ConfigManager } from "../runelite/client/config/ConfigManager";
import { PerformanceConfig, PerformanceMode } from "../game/performance/PerformanceConfig";
import { resolveFramePlan, frameCapForRefresh, resolveSceneDistances } from "../game/performance/FramePlan";
import { computePerformancePolicy, type PerformanceFacts } from "../game/performance/PerformancePolicy";

const desktop: PerformanceFacts = {
    handheld: false, ios: false, phone: false, coarsePointer: false,
    cores: 8, coresKnown: true, deviceMemoryGb: 8, signature: "frame-plan-desktop",
};

const policyFor = (mode: PerformanceMode) => {
    const config = new ConfigManager();
    config.setConfigValue(PerformanceConfig, "mode", mode);
    return computePerformancePolicy(config, { facts: desktop, probe: false });
};

// Preset caps must divide the refresh rate; otherwise a 60 Hz panel paced at 45 FPS alternates
// 16/33 ms frames.
assert.equal(frameCapForRefresh(60, 60), 60);
assert.equal(frameCapForRefresh(60, 30), 30);
assert.equal(frameCapForRefresh(90, 60), 45);
assert.equal(frameCapForRefresh(144, 60), 48);
assert.equal(frameCapForRefresh(60, 240), 60);
assert.equal(frameCapForRefresh(0, 60), 60, "unknown refresh leaves the preset cap alone");

const medium = policyFor(PerformanceMode.MEDIUM);
const mediumPlan = resolveFramePlan({ policy: medium, refreshHz: 90 });
assert.equal(mediumPlan.qualityLevel, "medium");
assert.equal(mediumPlan.sceneScale, 0.75);
assert.equal(mediumPlan.fpsLimit, 45, "Medium follows a 90 Hz panel with 45 FPS");
assert.equal(mediumPlan.drawDistance, 20);
assert.equal(mediumPlan.lodDistance, 14);

const minimum = policyFor(PerformanceMode.MINIMUM);
const lowPlan = resolveFramePlan({ policy: minimum, sceneScale: 0.1 });
assert.equal(lowPlan.sceneScale, 0.35, "the preset's floor wins over an unsafe override");
const explicitPlan = resolveFramePlan({ policy: minimum, sceneScale: 0.6, drawDistance: 30, fpsLimit: 24 });
assert.equal(explicitPlan.sceneScale, 0.5, "the preset's ceiling wins over an unsafe override");
assert.equal(explicitPlan.drawDistance, 30);
assert.equal(explicitPlan.fpsLimit, 24);

const distances = resolveSceneDistances({
    policy: medium,
    baseDrawDistance: 25,
    baseLodDistance: 23,
    maxDrawDistance: 90,
    hd: false,
    capToProfile: true,
});
assert.deepEqual(distances, { drawDistance: 20, lodDistance: 14 });

const explicitDistances = resolveSceneDistances({
    policy: { ...medium, explicitDrawDistance: 70 },
    baseDrawDistance: 25,
    baseLodDistance: 23,
    maxDrawDistance: 90,
    hd: false,
    capToProfile: true,
});
assert.deepEqual(explicitDistances, { drawDistance: 70, lodDistance: 68 });

const pluginOwned = resolveSceneDistances({
    policy: medium,
    baseDrawDistance: 70,
    baseLodDistance: 60,
    maxDrawDistance: 90,
    hd: false,
    capToProfile: false,
});
assert.deepEqual(pluginOwned, { drawDistance: 70, lodDistance: 60 }, "an explicit GPU choice is not lowered");

const hdUltra = policyFor(PerformanceMode.ULTRA);
const hdDistances = resolveSceneDistances({
    policy: hdUltra,
    baseDrawDistance: 150,
    baseLodDistance: 150,
    maxDrawDistance: 184,
    hd: true,
    capToProfile: true,
});
assert.deepEqual(hdDistances, { drawDistance: 150, lodDistance: 150 }, "Ultra keeps HD's longer caps");

console.log("frame plan: refresh divisors, scene-scale clamp, shared draw/LOD caps");
