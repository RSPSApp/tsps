import assert from "node:assert/strict";

Object.defineProperty(globalThis, "navigator", { configurable: true, value: {
    userAgent: "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/156.0.0.0 Mobile Safari/537.36",
    maxTouchPoints: 5,
} });
(globalThis as any).self = globalThis;
for (const ext of [".png", ".jpg", ".webp", ".glsl"]) {
    require.extensions[ext] = (module, file) => { module.exports = file; };
}

async function main(): Promise<void> {
    const { GameRenderer } = await import("../game/GameRenderer");
    const { AntiAliasingMode, GpuConfig } = await import("../game/plugins/gpu/GpuConfig");
    const { ConfigManager } = await import("../runelite/client/config/ConfigManager");
    const { PerformanceConfig, PerformanceMode } = await import("../game/performance/PerformanceConfig");
    const {
        computePerformancePolicy, getPerformancePolicy, initPerformancePolicy, refreshPerformancePolicy,
        requestedMsaaSamples, webgpuSampleCount,
    } = await import("../game/performance/PerformancePolicy");
    const { getCanvasResolutionScale } = await import("../render/render/quality");

    const config = new ConfigManager();
    initPerformancePolicy(config);
    assert.equal(getPerformancePolicy().preset, "low");
    assert.equal(getPerformancePolicy().fpsLimit, 30, "Auto keeps the mobile 30 FPS preset");
    assert.equal(getPerformancePolicy().sceneMsaaSamples, 0, "Auto mobile has no scene MSAA");

    let gpu: { fpsLimit: number } | undefined = undefined;
    let hd: { unlockFps: boolean; fpsTarget: number; powerSaving?: boolean } | undefined;
    const host: any = {
        fpsLimit: 120,
        osrsClient: { targetFps: 20, clientPlugins: { gpuSettings: () => gpu, hdSettings: () => hd } },
    };
    const limit = () => (GameRenderer.prototype as any).getEffectiveFpsLimit.call(host);
    assert.equal(limit(), 20, "the mobile battery cap still lowers the preset cap");
    host.osrsClient.targetFps = 0;
    assert.equal(limit(), 30, "without a battery cap the preset's 30 FPS applies");
    gpu = { fpsLimit: 10 };
    assert.equal(limit(), 10, "an explicit GPU cap still applies");
    gpu = undefined;
    hd = { unlockFps: true, fpsTarget: 60 };
    assert.equal(limit(), 60, "an active HD plugin uses its selected cap");
    host.osrsClient.targetFps = 20;
    assert.equal(limit(), 20, "the battery cap also lowers the HD cap");
    host.osrsClient.targetFps = 240;
    hd.powerSaving = true;
    const previousDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
    const oldNow = performance.now;
    let now = 100;
    let focused = false;
    host.isHdPowerSaving = GameRenderer.prototype.isHdPowerSaving;
    let sceneReady = true;
    host.mapManager = { isWaitingForFullScene: () => false, isSceneReady: () => sceneReady };
    host.stats = { frameCount: 0 };
    Object.defineProperty(globalThis, "document", { configurable: true, value: { hidden: false, hasFocus: () => focused } });
    performance.now = () => now;
    try {
        assert.equal(limit(), 60);
        now = 15_099;
        assert.equal(limit(), 60, "Unfocused pacing waits 15 seconds");
        now = 15_100;
        assert.equal(limit(), 30);
        assert.equal(GameRenderer.prototype.shouldPauseAdaptiveQuality.call(host, now), true);
        focused = true;
        assert.equal(limit(), 60, "Focus immediately restores the player's requested cap");
        assert.equal(GameRenderer.prototype.shouldPauseAdaptiveQuality.call(host, now), false);
        sceneReady = false;
        assert.equal(GameRenderer.prototype.shouldPauseAdaptiveQuality.call(host, now), true,
            "A held near scene must pause quality adaptation even with HD zone streaming enabled");
        sceneReady = true;
        assert.equal(GameRenderer.prototype.shouldPauseAdaptiveQuality.call(host, now), false);
    } finally {
        performance.now = oldNow;
        if (previousDocument) Object.defineProperty(globalThis, "document", previousDocument);
        else delete (globalThis as any).document;
    }
    hd = undefined;

    config.setConfigValue(PerformanceConfig, "mode", PerformanceMode.HIGH);
    refreshPerformancePolicy();
    const handheldHigh = getPerformancePolicy();
    assert.equal(handheldHigh.fpsLimit, 60);
    assert.equal(handheldHigh.sceneMsaaSamples, 0, "High on a phone caps preset MSAA off");
    assert.equal(requestedMsaaSamples(undefined, handheldHigh.sceneMsaaSamples > 0, handheldHigh.sceneMsaaSamples), 0,
        "WebGL resolves the handheld High preset to no MSAA");
    assert.equal(webgpuSampleCount(undefined, handheldHigh.sceneMsaaSamples), 1,
        "WebGPU resolves the handheld High preset to a single sample");
    assert.equal(requestedMsaaSamples(4, handheldHigh.sceneMsaaSamples > 0, handheldHigh.sceneMsaaSamples), 4,
        "an explicit GPU MSAA choice is still left alone on a handheld");
    assert.equal(handheldHigh.workerCount, 1, "High on a phone still caps workers at 1");
    assert.equal(handheldHigh.mapSquareCacheLimit, 64);
    const desktopHigh = computePerformancePolicy(config, { facts: {
        handheld: false, ios: false, phone: false, coarsePointer: false,
        cores: 8, coresKnown: true, deviceMemoryGb: 8, signature: "desktop-high-msaa",
    }, probe: false });
    assert.equal(desktopHigh.sceneMsaaSamples, 4, "desktop High keeps the preset's 4x MSAA");
    assert.equal(requestedMsaaSamples(undefined, true, desktopHigh.sceneMsaaSamples), 4,
        "WebGL keeps 4x on desktop High");
    assert.equal(webgpuSampleCount(undefined, desktopHigh.sceneMsaaSamples), 4,
        "WebGPU keeps 4x on desktop High");
    host.osrsClient.targetFps = 20;
    assert.equal(limit(), 20, "a phone battery cap also caps High");

    config.setConfigValue(PerformanceConfig, "mode", PerformanceMode.LOW);
    refreshPerformancePolicy();
    assert.equal(getPerformancePolicy().fpsLimit, 30);
    assert.equal(getPerformancePolicy().sceneMsaaSamples, 0);
    assert.equal(GpuConfig.items.antiAliasingMode.default, AntiAliasingMode.MSAA_2,
        "the GPU config's desktop default (RuneLite's x2) is unchanged by the preset");
    assert.equal(getPerformancePolicy().sceneMsaaSamples, 0,
        "Low uses the preset default until the GPU plugin's AA is changed");

    // Handheld canvas caps: 2x on Low, the pixel budget on every preset.
    Object.defineProperty(globalThis, "window", { configurable: true, value: {
        innerWidth: 1200, innerHeight: 800, devicePixelRatio: 3, location: { search: "" },
        addEventListener() {},
    } });
    const canvasHost: any = { osrsClient: { gameState: 30, isOnLoginScreen: () => false } };
    assert.equal(getCanvasResolutionScale(canvasHost, 400, 300), 2,
        "the Low preset keeps a phone at its old 2x DPR cap");
    const large = getCanvasResolutionScale(canvasHost, 2000, 1500);
    assert.ok(large < 2 && large >= 1, `a huge phone canvas is pixel-capped (${large})`);
    // Auto on an unknown phone starts at Low: it keeps the 2x cap. Medium/High draw a 3x
    // phone at its own resolution, so the browser does not stretch the frame and soften text;
    // the pixel budget still applies.
    config.setConfigValue(PerformanceConfig, "mode", PerformanceMode.AUTO);
    refreshPerformancePolicy();
    assert.equal(getCanvasResolutionScale(canvasHost, 852, 393), 2,
        "Auto on an unknown phone starts at Low and keeps the 2x cap");
    for (const mode of [PerformanceMode.MEDIUM, PerformanceMode.HIGH]) {
        config.setConfigValue(PerformanceConfig, "mode", mode);
        refreshPerformancePolicy();
        assert.equal(getCanvasResolutionScale(canvasHost, 852, 393), 3, `a 3x phone draws at 3x on ${mode}`);
        const capped = getCanvasResolutionScale(canvasHost, 2000, 1500);
        assert.ok(capped < 2 && capped >= 1, `the pixel budget still caps a huge canvas on ${mode} (${capped})`);
    }
    // WebGL: Auto's Low scene stays at CSS resolution on the 2x canvas (a half of 2x).
    const { getSceneResolutionScale } = await import("../render/render/quality");
    const sceneHost: any = {
        sceneResolutionScale: 1,
        osrsClient: { isOnLoginScreen: () => false, clientPlugins: { sceneResolutionScale: () => 1, hdSettings: () => undefined } },
    };
    config.setConfigValue(PerformanceConfig, "mode", PerformanceMode.AUTO);
    refreshPerformancePolicy();
    assert.ok(Math.abs(getSceneResolutionScale(sceneHost) * 2 - 1) < 1e-9, "Auto Low: a half of the 2x canvas");
    // Medium's 0.75 and High's 1.0 are compensated for the 3x canvas, so their scene pixel
    // counts stay what they were on the old 2x cap.
    config.setConfigValue(PerformanceConfig, "mode", PerformanceMode.MEDIUM);
    refreshPerformancePolicy();
    assert.ok(Math.abs(getSceneResolutionScale(sceneHost) * 3 - 1.5) < 1e-9,
        "Medium: three quarters of the old 2x scene on a 3x canvas");
    config.setConfigValue(PerformanceConfig, "mode", PerformanceMode.HIGH);
    refreshPerformancePolicy();
    assert.ok(Math.abs(getSceneResolutionScale(sceneHost) * 3 - 2) < 1e-9,
        "High: the old 2x scene on a 3x canvas");
    config.setConfigValue(PerformanceConfig, "mode", PerformanceMode.LOW);
    refreshPerformancePolicy();
    assert.equal(getSceneResolutionScale(sceneHost), 0.5, "Low: half of its 2x canvas, as before");

    const { getMobileGameplayUiScale } = await import("../render/render/quality");
    const { setPortraitModeEnabled } = await import("../game/plugins/portraitmode/PortraitLayout");
    const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
    Object.defineProperty(globalThis, "window", { configurable: true, value: { innerWidth: 1320, innerHeight: 1340 } });
    setPortraitModeEnabled(true);
    try {
        const scale = getMobileGameplayUiScale({} as never, 1320, 1304, 1320, 1304);
        assert.ok(1304 * scale >= 800, "portrait minimum height applies even when the toolbar makes the canvas landscape");
        assert.ok(1320 * scale >= 523, "portrait inventory and chat still fit horizontally");
        (globalThis as any).window.innerHeight = 864;
        for (const width of [1300, 1200, 1100, 1000, 900, 865]) {
            (globalThis as any).window.innerWidth = width;
            const canvasWidth = width - 36;
            const fit = getMobileGameplayUiScale({} as never, canvasWidth, 864, canvasWidth, 864);
            assert.ok(Math.round(canvasWidth * fit) >= 816, "landscape keeps room for the native safezone, the side panel and edge padding at " + width);
        }
        Object.assign((globalThis as any).window, { innerWidth: 667, innerHeight: 375 });
        const phoneScale = getMobileGameplayUiScale({} as never, 631, 375, 631, 375);
        assert.ok(375 * phoneScale >= 503,
            "a landscape phone keeps the native 503px gameframe height instead of squeezing the HUD");

        const { setMobileInterfaceScalingPercent } = await import("../ui/UiScale");
        const tabletWidth = 1180, tabletHeight = 820;
        const atDefault = getMobileGameplayUiScale(
            {} as never, tabletWidth, tabletHeight, tabletWidth, tabletHeight);
        setMobileInterfaceScalingPercent(175);
        const atSmall = getMobileGameplayUiScale(
            {} as never, tabletWidth, tabletHeight, tabletWidth, tabletHeight);
        assert.ok(atSmall > atDefault,
            "175% spreads the interface over more layout pixels than the 400% default");
        assert.equal(Math.round(tabletWidth * atSmall) > Math.round(tabletWidth * atDefault), true,
            "lowering the mobile scale makes the interface smaller, not larger");
        assert.ok(tabletHeight * atDefault >= 503, "the default tablet layout keeps the 503px height");
        // A phone keeps the interface tappable: 175% may shrink it, but not below 0.6 CSS px
        // per interface pixel; a tablet still gets the whole range.
        Object.assign((globalThis as any).window, { innerWidth: 844, innerHeight: 390 });
        const phoneSmall = getMobileGameplayUiScale({} as never, 808, 390, 808, 390);
        setMobileInterfaceScalingPercent(400);
        const phoneDefault = getMobileGameplayUiScale({} as never, 808, 390, 808, 390);
        assert.ok(phoneSmall > phoneDefault, "a phone can still make the interface smaller than the default");
        assert.ok(1 / phoneSmall >= 0.6 - 1e-9, `a phone never draws an interface pixel below 0.6 CSS px (${1 / phoneSmall})`);
        setMobileInterfaceScalingPercent(175);
        const tabletSmall = getMobileGameplayUiScale(
            {} as never, tabletWidth, tabletHeight, tabletWidth, tabletHeight);
        assert.equal(tabletSmall, atSmall, "the phone floor leaves a tablet's 175% alone");
        setMobileInterfaceScalingPercent(400);
    } finally {
        if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
        else delete (globalThis as any).window;
        setPortraitModeEnabled(false);
    }
    console.log("Mobile GPU budget regression tests passed");
}

void main();
