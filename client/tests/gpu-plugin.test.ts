import assert from "node:assert/strict";
import { test } from "node:test";
import { ConfigManager } from "../runelite/client/config/ConfigManager";
import { EventBus } from "../runelite/client/eventbus/EventBus";
import { PluginManager } from "../runelite/client/plugins/PluginManager";
import { CLIENT_TOKEN } from "../runelite/client/plugins/PluginInjector";
import { AntiAliasingMode, GpuConfig } from "../game/plugins/gpu/GpuConfig";
import { getPerformancePolicy, initPerformancePolicy } from "../game/performance/PerformancePolicy";
import { fogSettings, resolveFogRange } from "../render/RenderDistancePolicy";
import { freshGpuDefaults, GpuPlugin, resolveGpuSettings } from "../game/plugins/gpu/GpuPlugin";
import { createScenePipeline, WEBGPU_MSAA_SAMPLES, withSampleCount } from "../render/webgpu/multisample";

const settings = (antiAliasingMode: string, extra: Partial<Parameters<typeof resolveGpuSettings>[0]> = {}) =>
    resolveGpuSettings({ antiAliasingMode, drawDistance: 25, fpsLimit: 240, colorBanding: 0, autoFog: true, fogStart: 85, manualFogStart: 24, ...extra });

// RuneLite's GPU defaults on an ordinary desktop: MSAA x2, 50 tiles, fog depth 0. What the panel
// shows for an untouched setting is what an untouched profile renders with.
assert.equal(GpuConfig.items.antiAliasingMode.default, AntiAliasingMode.MSAA_2);
assert.equal(GpuConfig.items.drawDistance.default, 50);
assert.equal(GpuConfig.items.fogDepth.default, 0);
assert.equal(GpuConfig.items.fpsLimit.default, 240, "desktop FPS default is preserved");
{
    const high = { preset: "high", sceneMsaaSamples: 4, autoFogDepthFactor: 0.85 };
    assert.deepEqual(freshGpuDefaults(high, 25), {
        antiAliasingMode: GpuConfig.items.antiAliasingMode.default,
        drawDistance: GpuConfig.items.drawDistance.default,
        fogDepth: GpuConfig.items.fogDepth.default,
    });
    assert.equal(freshGpuDefaults(high, 80).drawDistance, 80, "a distance chosen elsewhere in the client is kept");
    assert.deepEqual(freshGpuDefaults({ preset: "high", sceneMsaaSamples: 0, autoFogDepthFactor: 0.85 }, 25), {
        antiAliasingMode: AntiAliasingMode.DISABLED,
        drawDistance: GpuConfig.items.drawDistance.default,
        fogDepth: GpuConfig.items.fogDepth.default,
    }, "handheld High keeps the desktop distance/fog but takes the preset's no-MSAA cap");
    // Weaker presets keep their own: no anti-aliasing, the client's distance, the preset's fog.
    for (const preset of ["medium", "low", "auto-mobile"]) {
        assert.deepEqual(freshGpuDefaults({ preset, sceneMsaaSamples: 0, autoFogDepthFactor: 0.7 }, 25), {
            antiAliasingMode: AntiAliasingMode.DISABLED,
            drawDistance: 25,
            fogDepth: undefined,
        }, preset);
    }
    assert.match(String(GpuConfig.items.antiAliasingMode.warning), /WebGPU renderer draws every MSAA level as x4/);
}

// Fog depth is RuneLite's: tiles in from the edge of the view. The shaders take a start, in tiles
// out from the player, and fade to the draw distance; a start at the draw distance is no fog.
{
    const fog = (fogDepth: number, drawDistance = 50) => {
        const s = settings(AntiAliasingMode.DISABLED, { fogDepth, drawDistance });
        return [s.autoFogDepth, s.fogDepth];
    };
    assert.deepEqual(fog(0), [false, 50], "0: no fog");
    // What the shaders get: a negative fog end, which is no fog at all. A start at the draw
    // distance would still fade the outermost tile.
    const shaderFog = (fogDepth: number, renderDistance = 50) => {
        const gpu = settings(AntiAliasingMode.DISABLED, { fogDepth, drawDistance: renderDistance });
        const host = { osrsClient: { clientPlugins: { gpuSettings: () => gpu } }, autoFogDepth: true, autoFogDepthFactor: 0.85, fogDepth: 24 };
        return resolveFogRange({ renderDistance, ...fogSettings(host) });
    };
    assert.deepEqual(shaderFog(0), { fogEnd: -1, fogDepth: 0 }, "0: the shaders draw no fog");
    assert.deepEqual(shaderFog(0, 160), { fogEnd: -1, fogDepth: 0 });
    assert.deepEqual(shaderFog(10), { fogEnd: 50, fogDepth: 40 }, "10: fades over the last 10 tiles");
    assert.deepEqual(fog(10), [false, 40], "the last 10 tiles fade");
    assert.deepEqual(fog(100), [false, 0], "deeper than the view: fog from the player");
    assert.deepEqual(fog(500, 160), [false, 60], "clamped to 100");
    for (const key of ["autoFog", "fogStart", "manualFogStart"]) {
        assert.equal(GpuConfig.items[key].hidden, true, `${key} is the older fog setting, no longer shown`);
    }
}

// Each anti-aliasing mode maps to MSAA samples or FXAA, never both.
assert.deepEqual(
    Object.values(AntiAliasingMode).map((mode) => [settings(mode).msaaSamples, settings(mode).fxaa]),
    [[0, false], [0, true], [2, false], [4, false], [8, false], [16, false]],
);
assert.equal(settings("unknown").msaaSamples, 0, "an unknown stored mode is no anti-aliasing");

// Draw distance and the FPS cap are clamped to their ranges.
assert.equal(settings(AntiAliasingMode.DISABLED, { drawDistance: 5 }).drawDistance, 25);
assert.equal(settings(AntiAliasingMode.DISABLED, { drawDistance: 500 }).drawDistance, 160);
assert.equal(settings(AntiAliasingMode.DISABLED, { fpsLimit: -1 }).fpsLimit, 0);

// Colour banding uses the dev panel's mapping: 0% is the smooth 255.
assert.equal(settings(AntiAliasingMode.DISABLED).colorBanding, 255);
assert.equal(settings(AntiAliasingMode.DISABLED, { colorBanding: 100 }).colorBanding, 55);

// Fog options and the renderer choice are plugin settings, not just debug-panel ones.
assert.deepEqual(
    [settings(AntiAliasingMode.DISABLED).autoFogDepth, settings(AntiAliasingMode.DISABLED).autoFogDepthFactor, settings(AntiAliasingMode.DISABLED).fogDepth],
    [true, 0.85, 24],
);
assert.equal(settings(AntiAliasingMode.DISABLED, { fogStart: 500, manualFogStart: 999 }).autoFogDepthFactor, 1);
assert.equal(settings(AntiAliasingMode.DISABLED, { manualFogStart: 999 }).fogDepth, 400);
assert.equal(settings(AntiAliasingMode.DISABLED).overrideDeviceCaps, true,
    "explicit GPU choices outrank the mobile profile's distance caps");
for (const key of ["renderer", "brightness", "autoFog", "fogStart", "manualFogStart", "skyColor"]) assert.ok(key in GpuConfig.items, key);
assert.equal(GpuConfig.items.skyColor.color, true, "the area sky colour is editable outside the debug panel");

// Scene pipelines get one multisampled twin, built on first use.
const created: GPURenderPipelineDescriptor[] = [];
const device = {
    createRenderPipeline(descriptor: GPURenderPipelineDescriptor) {
        created.push(descriptor);
        return { label: descriptor.label } as GPURenderPipeline;
    },
} as unknown as GPUDevice;
const base = createScenePipeline(device, { label: "main", layout: "auto", vertex: {} as GPUVertexState });
const single = withSampleCount(base, 1);
assert.equal(created[0].multisample?.count, 1);
assert.equal(withSampleCount(base, 1), single, "single-sampled passes keep the pipeline");
const twin = withSampleCount(base, WEBGPU_MSAA_SAMPLES);
assert.notEqual(twin, single);
assert.equal(created[1].multisample?.count, WEBGPU_MSAA_SAMPLES);
assert.equal(withSampleCount(base, WEBGPU_MSAA_SAMPLES), twin, "the twin is reused");
assert.equal(created.length, 2);

console.log("gpu-plugin tests passed");


test("brightness stays one setting: the Settings slider wins on start and the option follows it", async () => {
    const events = new EventBus();
    const config = new ConfigManager(events);
    const manager = new PluginManager(events, config);
    let settings = 50;
    const client = {
        screenBrightnessListener: undefined as undefined | ((value: number) => void),
        getScreenBrightness: () => settings,
        applyScreenBrightness(value: number) {
            settings = value;
            client.screenBrightnessListener?.(value);
        },
    };
    manager.getInjector().provide(CLIENT_TOKEN, client);
    manager.loadCorePlugins([GpuPlugin]);
    // A stale saved GPU option, as left by an earlier session.
    config.setConfigValue(GpuConfig, "brightness", 20);
    settings = 100;
    await manager.setPluginEnabled(GpuPlugin, true);
    assert.equal(settings, 100, "starting the plugin does not overwrite the Settings value");
    assert.equal(config.getConfig(GpuConfig).brightness(), 100, "the option shows the Settings value");
    client.applyScreenBrightness(35);
    assert.equal(config.getConfig(GpuConfig).brightness(), 35, "slider changes reach the option");
    config.setConfigValue(GpuConfig, "brightness", 80);
    assert.equal(settings, 80, "the option still drives the Settings value");
    await manager.setPluginEnabled(GpuPlugin, false);
    assert.equal(client.screenBrightnessListener, undefined, "the listener is released on shutdown");
    client.applyScreenBrightness(10);
    settings = 60;
    await manager.setPluginEnabled(GpuPlugin, true);
    assert.equal(config.getConfig(GpuConfig).brightness(), 60, "re-enabling picks up the slider value set while off");
    await manager.setPluginEnabled(GpuPlugin, false);
});

test("a picked sky colour reaches the active renderer, and an unpicked one leaves the area colour", async () => {
    const events = new EventBus();
    const config = new ConfigManager(events);
    const manager = new PluginManager(events, config);
    const colours: number[][] = [];
    let clears = 0;
    manager.getInjector().provide(CLIENT_TOKEN, {
        applyScreenBrightness: () => {},
        getScreenBrightness: () => 50,
        renderer: {
            setSkyColor: (r: number, g: number, b: number) => colours.push([r, g, b]),
            clearSkyColorOverride: () => clears++,
        },
    });
    manager.loadCorePlugins([GpuPlugin]);
    await manager.setPluginEnabled(GpuPlugin, true);
    assert.deepEqual(colours, [], "the area's own sky keeps following the environment");
    config.setConfigValue(GpuConfig, "skyColor", 0x112233);
    assert.deepEqual(colours, [[0x11, 0x22, 0x33]], "the pick applies immediately");
    const beforeReset = clears;
    config.setDefaultConfiguration(GpuConfig, true);
    assert.equal(clears, beforeReset + 1, "Reset releases the picked sky back to the area environment");
});

// A fresh profile with the plugin on renders with the defaults; a fog choice saved under the
// older settings still applies until Fog depth is set.
test("fresh and migrated profiles", async () => {
    const make = async (stored: Record<string, string> = {}) => {
        const values = new Map(Object.entries(stored));
        const storage = {
            getItem: (key: string) => values.get(key) ?? null,
            setItem: (key: string, value: string) => void values.set(key, value),
            removeItem: (key: string) => void values.delete(key),
            key: (index: number) => [...values.keys()][index] ?? null,
            get length() {
                return values.size;
            },
        };
        const events = new EventBus();
        const configManager = new ConfigManager(events, storage);
        const manager = new PluginManager(events, configManager);
        manager.getInjector().provide(CLIENT_TOKEN, { renderDistance: 25, getScreenBrightness: () => 40, renderer: undefined });
        manager.loadCorePlugins([GpuPlugin]);
        await manager.setPluginEnabled(GpuPlugin, true);
        return { plugin: manager.getPlugin(GpuPlugin)!, configManager };
    };
    // The High preset, whatever tier the test machine resolves to.
    {
        const configManager = new ConfigManager(new EventBus(), { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 } as any);
        configManager.setConfiguration("performance", "mode", "high");
        initPerformancePolicy(configManager);
        assert.equal(getPerformancePolicy().preset, "high");
    }
    const fresh = await make();
    const settings = fresh.plugin.gpuSettings()!;
    assert.deepEqual(
        [settings.msaaSamples, settings.fxaa, settings.drawDistance, settings.autoFogDepth, settings.fogDepth],
        [2, false, 50, false, 50],
    );
    fresh.configManager.setConfigValue(GpuConfig, "fogDepth", 20);
    assert.equal(fresh.plugin.gpuSettings()!.fogDepth, 30);

    // Saved under the older settings: fog from 60% of the view, as before.
    const older = await make({ "rl.config.gpu.fogStart": "60" });
    const kept = older.plugin.gpuSettings()!;
    assert.deepEqual([kept.autoFogDepth, kept.autoFogDepthFactor], [true, 0.6]);
    older.configManager.setConfigValue(GpuConfig, "fogDepth", 0);
    assert.deepEqual([older.plugin.gpuSettings()!.autoFogDepth, older.plugin.gpuSettings()!.fogDepth], [false, 50]);
});
