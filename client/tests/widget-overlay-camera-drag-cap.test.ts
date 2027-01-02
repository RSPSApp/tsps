import assert from "node:assert/strict";

// Low/auto-mobile caps HUD redraws at 25 Hz. Moving the pointer is urgent so hover and menus
// respond at once, but dragging the camera also moves the touch/mouse pointer every frame. That
// drag changes the world view, not the HUD, so it must stay on the capped cadence instead of
// redrawing the full HUD at display rate for the whole drag.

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
    let dragging = false;
    const inputManager = { mouseX: 0, mouseY: 0, isCameraDragging: () => dragging };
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
    const countDraws = (drag: boolean, menuOpen: boolean): number => {
        dragging = drag;
        canvas.__ui = menuOpen ? { menu: { open: true } } : {};
        const before = draws;
        for (let i = 0; i < 61; i++) {
            now = 1000 + i * (1000 / 60);
            inputManager.mouseX = i * 3;
            inputManager.mouseY = i * 2;
            overlay.draw(RenderPhase.PostPresent);
        }
        return draws - before;
    };
    try {
        const draggingDraws = countDraws(true, false);
        assert.ok(draggingDraws >= 22 && draggingDraws <= 28, `camera drag keeps the 25 Hz HUD cadence, drew ${draggingDraws} times in 1s`);

        const movingDraws = countDraws(false, false);
        assert.ok(movingDraws >= 55, `a moving pointer outside a camera drag is urgent, drew ${movingDraws} times in 1s`);

        const menuDraws = countDraws(true, true);
        assert.ok(menuDraws >= 55, `an open menu stays urgent during a camera drag, drew ${menuDraws} times in 1s`);
    } finally {
        Object.defineProperty(globalThis, "performance", originalPerformance);
    }

    console.log("Camera drag does not bypass the capped HUD redraw cadence");
}

void main();
