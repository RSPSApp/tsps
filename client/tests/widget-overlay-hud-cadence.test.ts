import assert from "node:assert/strict";

// Low/auto-mobile caps HUD redraws at 25 Hz. With a 30 FPS render loop, a plain elapsed check
// (33 ms < 40 ms) skipped every other frame and drew the HUD at 15 Hz. The cap keeps its target
// cadence instead: most frames draw and an occasional frame is skipped, averaging 25 Hz.

const noop = () => {};
(globalThis as any).window ??= { addEventListener: noop, removeEventListener: noop, devicePixelRatio: 1 };
(globalThis as any).document ??= { createElement: () => ({}), addEventListener: noop, removeEventListener: noop };
Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { userAgent: "Chrome", maxTouchPoints: 1 },
});
(globalThis as any).matchMedia = (query: string) => ({ matches: query === "(pointer: coarse)" });

async function main(): Promise<void> {
    const { ConfigManager } = await import("../runelite/client/config/ConfigManager");
    const { PerformanceConfig, PerformanceMode } = await import("../game/performance/PerformanceConfig");
    const { initPerformancePolicy } = await import("../game/performance/PerformancePolicy");
    const config = new ConfigManager();
    config.setConfigValue(PerformanceConfig, "mode", PerformanceMode.LOW);
    initPerformancePolicy(config);

    const { overlayFontsVersion } = await import("../runelite/client/ui/overlay/OverlayFonts");
    const { clickCrossOverlay } = await import("../ui/ClickCross");
    const { tapLabelOverlay } = await import("../ui/TapLabel");
    const { RenderPhase } = await import("../ui/devoverlay/Overlay");
    const { WidgetsOverlay } = await import("../ui/devoverlay/WidgetsOverlay");

    const W = 800, H = 600;
    const gl: any = { SCISSOR_TEST: 3089, enable() {}, disable() {}, scissor() {} };
    const canvas: any = { width: W, height: H, clientWidth: W, clientHeight: H, getBoundingClientRect: () => ({ width: W, height: H }) };
    let draws = 0;
    const widgetManager: any = {
        rootInterface: 161,
        rootWidgetCount: 1, rootWidgetXs: [0], rootWidgetYs: [0], rootWidgetWidths: [W], rootWidgetHeights: [H],
        updateCompassAngle() { draws++; },
        updateMinimap() {},
        getWidgetByUid: () => undefined,
        flushChildRebuilds() {},
        isAnyRootDirty: () => false,
        isRootDirty: () => false,
        consumeRootDirty() {}, consumeAllRootDirty() {},
        getPreciseDirtyWidgets: () => [],
        getPreciseDirtyRects: () => [],
        beginFrame() {},
    };
    const inputManager = { mouseX: 0, mouseY: 0 };
    const overlay: any = new WidgetsOverlay(undefined as any, {
        getWidgetManager: () => widgetManager,
        getGameContext: () => ({ osrsClient: { inputManager, clientPlugins: { widgetOverlays: () => [], placeOverlay: () => undefined } } }),
    } as any);
    Object.assign(overlay, {
        app: { width: W, height: H, gl: { canvas } },
        glRenderer: { width: W, height: H, gl, canvas, setUiScalingMode: () => false, clear() {}, flush() {} },
        overlayCanvas: canvas,
        hasPresentedFrame: true,
        widgetEntries: [{ root: { rootIndex: 0 }, renderOpts: {} }],
        drawTradeAmountOverlay() {},
        drawMouseOverText() {},
    });
    overlay.rootSetChanged = false;
    overlay.lastWidgetOverlays = [clickCrossOverlay, tapLabelOverlay];
    overlay.lastOverlaySignatures.set(clickCrossOverlay, clickCrossOverlay.signature());
    overlay.lastOverlaySignatures.set(tapLabelOverlay, tapLabelOverlay.signature());
    overlay.lastOverlayFontsVersion = overlayFontsVersion();
    overlay.lastMenuVisualSignature = overlay.getMenuVisualState(canvas.__ui).signature;
    overlay.lastTradeAmountOverlaySignature = overlay.getTradeAmountOverlaySignature(widgetManager);
    overlay.lastMouseOverTextSignature = overlay.getMouseOverTextVisualState(false).signature;

    const originalPerformance = Object.getOwnPropertyDescriptor(globalThis, "performance")!;
    let now = 1000;
    Object.defineProperty(globalThis, "performance", { configurable: true, value: { now: () => now } });
    const frameTimes: number[] = [];
    try {
        for (let i = 0; i < 31; i++) {
            now = 1000 + i * (1000 / 30);
            const before = draws;
            overlay.draw(RenderPhase.PostPresent);
            if (draws > before) frameTimes.push(now);
        }
    } finally {
        Object.defineProperty(globalThis, "performance", originalPerformance);
    }
    const intervals = frameTimes.slice(1).map((t, i) => t - frameTimes[i]);
    assert.ok(frameTimes.length >= 23 && frameTimes.length <= 27, `about 25 HUD draws per second, got ${frameTimes.length}`);
    assert.ok(intervals.every((ms) => ms <= 67), `never halved to 15 Hz (66 ms every frame), got ${intervals.slice(0, 8)}`);
    const mean = intervals.reduce((a, b) => a + b, 0) / intervals.length;
    assert.ok(Math.abs(mean - 40) < 4, `25 Hz average interval, got ${mean}`);

    console.log("HUD redraw cap keeps its cadence at 30 FPS");
}

void main();
