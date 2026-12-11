import { strict as assert } from "node:assert";

import { ClientScriptLoader } from "../game/cs2/ClientScriptLoader";
import {
    DEFAULT_BACKGROUND_FPS,
    DEFAULT_FOREGROUND_FPS,
    DEVICE_OPTION_BACKGROUND_FPS,
    DEVICE_OPTION_FOREGROUND_FPS,
    DEVICE_OPTION_VIEW_DISTANCE,
    chooseViewDistance,
    forgetSavedLoginDefaults,
    viewDistanceChosen,
} from "../game/settings/allSettingsClient";
import { PerformanceConfig, PerformanceMode } from "../game/performance/PerformanceConfig";
import { initPerformancePolicy, refreshPerformancePolicy } from "../game/performance/PerformancePolicy";
import { GpuConfig } from "../game/plugins/gpu/GpuConfig";
import { CacheSystem } from "../rs/cache/CacheSystem";
import { getCacheLoaderFactory } from "../rs/cache/loader/CacheLoaderFactory";
import { VarManager } from "../rs/config/vartype/VarManager";
import { Cs2Vm } from "../rs/cs2/Cs2Vm";
import { ConfigManager } from "../runelite/client/config/ConfigManager";
import { loadCache, loadCacheInfos, loadCacheList } from "../scripts/cache/load-util";

// The login script's display defaults are not the player's choices (#7510 saved them as such).
// Runs the real cache scripts.
const FPS_DEFAULTS = 6554, VIEW_DISTANCE = 5193, SLIDER_SET = 3966, SLIDER_DRAW = 3939, SLIDER_CLICK = 439;
const WHEEL_ZOOM = 39;
const VIEW_DISTANCE_SETTING = 168;
const FOV_CLAMP_VARBIT = 4606, DRAW_DISTANCE_OVERRIDE_VARBIT = 18141;
const ZOOM_MIN_VARCS = [1338, 1340], ZOOM_MAX_VARCS = [1339, 1341];

const log = console.log;
console.log = () => {}; // clienttype and on_mobile log each call
const info = loadCacheList(loadCacheInfos()).latest;
const cache = CacheSystem.fromFiles(info, loadCache(info).files);
const loaders = getCacheLoaderFactory(info, cache);
const scripts = new ClientScriptLoader({ getCacheSystem: () => cache });

function client() {
    const vars = new VarManager(loaders.getVarBitTypeLoader());
    const options = new Map([
        [DEVICE_OPTION_FOREGROUND_FPS, DEFAULT_FOREGROUND_FPS],
        [DEVICE_OPTION_BACKGROUND_FPS, DEFAULT_BACKGROUND_FPS],
    ]);
    const set: number[] = [];
    const chosen: number[] = [];
    let fov = { low: 256, high: 256 };
    const vm: Cs2Vm = new Cs2Vm({
        varManager: vars,
        widgetManager: new Proxy({}, { get: () => () => undefined }),
        loadScript: (id: number) => scripts.load(id),
        enumTypeLoader: loaders.getEnumTypeLoader(),
        structTypeLoader: loaders.getStructTypeLoader(),
        paramTypeLoader: loaders.getParamTypeLoader(),
        getDeviceOption: (id: number) => options.get(id) ?? 0,
        setDeviceOption: (id: number, value: number) => {
            options.set(id, value);
            set.push(id);
            if (id === DEVICE_OPTION_VIEW_DISTANCE && viewDistanceChosen(vm.runningScriptIds())) chosen.push(value);
        },
        getViewportFovValues: () => fov,
        setViewportFovValues: (low: number, high: number) => { fov = { low, high }; },
        canvasWidth: 1280, canvasHeight: 900, windowMode: 2,
    } as any);
    const run = (id: number, args: number[] = []) => vm.execute(scripts.load(id)!, args);
    return { vars, options, set, chosen, run, fov: () => fov };
}

{
    const { run, set, options } = client();
    run(FPS_DEFAULTS);
    assert.deepEqual(set, [], "login leaves this client's FPS defaults alone");
    options.set(DEVICE_OPTION_FOREGROUND_FPS, 0);
    run(FPS_DEFAULTS);
    assert.equal(options.get(DEVICE_OPTION_FOREGROUND_FPS), 120, "an option that reads 0 would get live's 120");
}

{
    const { run, vars, options, chosen } = client();
    run(VIEW_DISTANCE);
    assert.equal(options.get(DEVICE_OPTION_VIEW_DISTANCE), 25, "login sends the slider's lowest value");
    vars.setVarbit(DRAW_DISTANCE_OVERRIDE_VARBIT, 1);
    run(VIEW_DISTANCE);
    assert.equal(options.get(DEVICE_OPTION_VIEW_DISTANCE), 90, "a cutscene sends 90");
    vars.setVarbit(DRAW_DISTANCE_OVERRIDE_VARBIT, 0);
    run(SLIDER_DRAW, [VIEW_DISTANCE_SETTING, 0, 0, 0, 0, 0, 0]);
    assert.equal(options.get(DEVICE_OPTION_VIEW_DISTANCE), 25, "drawing the settings page sends it again");
    run(SLIDER_SET, [VIEW_DISTANCE_SETTING, 0]);
    assert.deepEqual(chosen, [], "none of them is the player's choice");
    run(SLIDER_CLICK, [VIEW_DISTANCE_SETTING, 16, 0, 0, 0, 0]);
    assert.equal(chosen.length, 1, "a click on the slider is");
    assert.ok(chosen[0] > 25 && chosen[0] < 90);
}

{
    const { run, vars, fov } = client();
    for (const id of ZOOM_MIN_VARCS) vars.setVarcInt(id, 128);
    for (const id of ZOOM_MAX_VARCS) vars.setVarcInt(id, 896);
    run(WHEEL_ZOOM, [-1]);
    assert.deepEqual(fov(), { low: 281, high: 281 }, "the wheel zooms while fov_clamp is 0");
    vars.setVarbit(FOV_CLAMP_VARBIT, 2);
    run(WHEEL_ZOOM, [-1]);
    assert.deepEqual(fov(), { low: 281, high: 281 }, "fov_clamp locks the zoom, so the client must not set it");
}

{
    const saved = new Map<string, string>();
    (globalThis as any).localStorage = {
        getItem: (key: string) => saved.get(key) ?? null,
        setItem: (key: string, value: string) => void saved.set(key, value),
        removeItem: (key: string) => void saved.delete(key),
    };
    const PERFORMANCE = "rl.config.performance.drawDistance", GPU = "rl.config.gpu.drawDistance";
    const seed = (view: string | undefined, performance: string, gpu: string) => {
        saved.clear();
        saved.set("osrs.foregroundFps", "120").set("osrs.backgroundFps", "30").set(PERFORMANCE, performance).set(GPU, gpu);
        if (view !== undefined) saved.set("osrs.viewDistance", view);
        forgetSavedLoginDefaults();
        return Object.fromEntries(saved);
    };
    assert.deepEqual(seed("25", "25", "25"), {}, "the login defaults are forgotten");
    assert.deepEqual(seed("25", "25", "90"), { [GPU]: "90" }, "a distance set since then stays");
    assert.deepEqual(seed("60", "60", "60"), { [PERFORMANCE]: "60", [GPU]: "60" }, "a slider choice stays");
    assert.deepEqual(seed(undefined, "25", "25"), { [PERFORMANCE]: "25", [GPU]: "25" }, "a 25 the login script did not write stays");
}

// A slider choice after a reload: the distance drawn is the distance that can be clicked, and the
// GPU plugin's own distance is kept.
{
    (globalThis as any).self = globalThis; // PicoGL expects it when SceneRaycaster loads
    const { SceneRaycaster } = require("../game/scene/SceneRaycaster");
    const { resolveWebGPURenderDistance } = require("../render/webgpu/frameConfig");
    const config = new ConfigManager();
    config.setConfigValue(PerformanceConfig, "mode", PerformanceMode.HIGH);
    initPerformancePolicy(config);
    config.setConfigValue(GpuConfig, "drawDistance", 90);
    chooseViewDistance(config, 60);
    assert.equal(config.getConfig(PerformanceConfig).drawDistance(), 60);
    assert.equal(config.getConfig(GpuConfig).drawDistance(), 90, "the GPU plugin's distance is not overwritten");

    let hd = false;
    const osrsClient = { renderDistance: 25, clientPlugins: { gpuSettings: () => undefined, hdEnabled: () => hd } };
    const raycaster = new SceneRaycaster({}, osrsClient);
    const clickable = () => raycaster.drawDistance();
    const drawn = () => resolveWebGPURenderDistance({ osrsClient });
    assert.deepEqual([drawn(), clickable()], [60, 60]);
    config.setConfigValue(PerformanceConfig, "drawDistance", 150);
    refreshPerformancePolicy();
    assert.deepEqual([drawn(), clickable()], [90, 90], "90 at most without 117 HD");
    hd = true;
    assert.deepEqual([drawn(), clickable()], [150, 150]);
    config.setConfigValue(PerformanceConfig, "drawDistance", 0);
    refreshPerformancePolicy();
    assert.deepEqual([drawn(), clickable()], [25, 25], "0 goes back to the client's own distance");
}

log("login display defaults: ok");
