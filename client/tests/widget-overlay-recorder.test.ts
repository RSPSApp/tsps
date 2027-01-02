import assert from "node:assert/strict";

import { RenderStats } from "../game/render/RenderStats";

// With ?profile the frame recorder notes how much of the interface each frame drew again, and why
// when that was all of it. The recorder is made when its module loads, so the page comes first.
Object.assign(globalThis, {
    window: { location: { search: "?profile" } },
    document: { addEventListener() {} },
});

type Rect = { x: number; y: number; w: number; h: number };
async function main() {
const { recorder, UI_FULL, UI_REDRAW } = await import("../common/debug/FrameRecorder");
const { overlayFontsVersion } = await import("../runelite/client/ui/overlay/OverlayFonts");
const { clickCrossOverlay } = await import("../ui/ClickCross");
const { tapLabelOverlay } = await import("../ui/TapLabel");
const { RenderPhase } = await import("../ui/devoverlay/Overlay");
const { WidgetsOverlay } = await import("../ui/devoverlay/WidgetsOverlay");
assert.ok(recorder);

const W = 800, H = 600;
const gl: any = { SCISSOR_TEST: 3089, enable() {}, disable() {}, scissor() {} };
const canvas: any = { width: W, height: H, clientWidth: W, clientHeight: H, getBoundingClientRect: () => ({ width: W, height: H }) };

let preciseRects: Rect[] = [];
let preciseWidgets: any[] = [];
let rootDirty = false;
let staleRootDirty = false;
let globalDirty = false;
let consumedAll = 0;
const calls: string[] = [];
const widgetManager: any = {
    rootInterface: 161,
    rootWidgetCount: 1, rootWidgetXs: [0], rootWidgetYs: [0], rootWidgetWidths: [W], rootWidgetHeights: [H],
    updateCompassAngle() {}, updateMinimap() {},
    getWidgetByUid: () => undefined,
    flushChildRebuilds() { calls.push("flush"); },
    isAnyRootDirty: () => rootDirty || staleRootDirty || globalDirty,
    isRootDirty: () => rootDirty,
    isGlobalDirty: () => globalDirty,
    consumeRootDirty() {},
    consumeAllRootDirty() { consumedAll++; rootDirty = false; staleRootDirty = false; globalDirty = false; },
    getPreciseDirtyWidgets: () => preciseWidgets,
    getPreciseDirtyRects: () => preciseRects,
    beginFrame() { calls.push("beginFrame"); preciseRects = []; preciseWidgets = []; },
};

const overlay: any = new WidgetsOverlay(undefined as any, {
    getWidgetManager: () => widgetManager,
    getGameContext: () => ({ osrsClient: { clientPlugins: { widgetOverlays: () => [], placeOverlay: () => undefined } } }),
} as any);
const cleared: Rect[] = [], redrawn: Rect[][] = [], presented: { full: boolean; rects: Rect[] }[] = [];
Object.assign(overlay, {
    app: { width: W, height: H, gl: { canvas } },
    glRenderer: { width: W, height: H, gl, canvas, setUiScalingMode: () => false, clear() {}, flush() {} },
    overlayCanvas: canvas,
    hasPresentedFrame: true,
    widgetEntries: [{ root: { rootIndex: 0 }, renderOpts: {} }],
    // The pass's drawing, recorded rather than run against a GL context.
    clearOffscreenRect: (rect: Rect) => cleared.push(rect),
    redrawDirtyRects: (_manager: unknown, rects: Rect[]) => redrawn.push(rects.map((r) => ({ ...r }))),
    presentOverlayCanvas: (full: boolean, rects: Rect[]) => presented.push({ full, rects: rects.map((r) => ({ ...r })) }),
    drawTradeAmountOverlay() {},
    drawMouseOverText() {},
});
// What the overlay compares between passes, recorded as it is now (as a first full pass leaves
// it), so nothing of its own is dirty.
overlay.rootSetChanged = false;
overlay.lastWidgetOverlays = [clickCrossOverlay, tapLabelOverlay];
overlay.lastOverlaySignatures.set(clickCrossOverlay, clickCrossOverlay.signature());
overlay.lastOverlaySignatures.set(tapLabelOverlay, tapLabelOverlay.signature());
overlay.lastOverlayFontsVersion = overlayFontsVersion();
overlay.lastMenuVisualSignature = overlay.getMenuVisualState(canvas.__ui).signature;
overlay.lastTradeAmountOverlaySignature = overlay.getTradeAmountOverlaySignature(widgetManager);
overlay.lastMouseOverTextSignature = overlay.getMouseOverTextVisualState(false).signature;

const stats = new RenderStats();
const frame = () => {
    recorder.begin("webgpu", "high", stats);
    overlay.draw(RenderPhase.PostPresent);
    recorder.end();
    return recorder.snapshot().traceEvents.filter((e) => e.name === "Frame").at(-1)!.args!;
};

let args = frame();
assert.equal(args.uiRedraw, UI_REDRAW.none);
assert.equal(args.uiPixels, undefined, "a clean frame redraws nothing");
assert.ok(args.uiCheckMs >= 0, "but still looks for changes");

preciseRects = [{ x: 10, y: 10, w: 20, h: 5 }, { x: 300, y: 10, w: 10, h: 10 }];
args = frame();
assert.equal(args.uiRedraw, UI_REDRAW.partial);
assert.equal(args.uiRects, 2);
assert.equal(args.uiPixels, 200);
assert.equal(args.uiFullReasons, 0);

// A dirty root with no size has nothing to clip to, so everything is drawn.
widgetManager.rootWidgetWidths = [0];
rootDirty = true;
// Hidden, so the tree is walked without drawing on the fake canvas.
overlay.widgetEntries = [{ root: { rootIndex: 0, hidden: true }, renderOpts: { visible: new Map() } }];
args = frame();
assert.equal(args.uiRedraw, UI_REDRAW.full);
assert.equal(args.uiPixels, W * H);
assert.equal(args.uiFullReasons, UI_FULL.noRects);
assert.equal(args.uiTrees, 1);

overlay.rootSetChanged = true;
assert.equal(frame().uiFullReasons, UI_FULL.rootsChanged);

// Precise dirt that clamps to nothing (an offscreen rect or a widget off the canvas) has no
// pixels to repaint and must not force a full pass.
preciseRects = [{ x: 900, y: 700, w: 10, h: 10 }];
args = frame();
assert.equal(args.uiRedraw, UI_REDRAW.none);
assert.equal(args.uiRects, undefined);
assert.equal(args.uiPixels, undefined);
preciseWidgets = [{ _absX: 900, _absY: 700, _absWidth: 10, _absHeight: 10 }];
args = frame();
assert.equal(args.uiRedraw, UI_REDRAW.none);

// A dirty root that is no longer among the drawn roots is stale: consume it without redrawing
// or rebuilding the whole UI.
staleRootDirty = true;
const consumedBefore = consumedAll;
args = frame();
assert.equal(args.uiRedraw, UI_REDRAW.none);
assert.equal(consumedAll, consumedBefore + 1, "the stale dirty root is consumed");
assert.equal(staleRootDirty, false);

// A whole-UI invalidation still takes the full pass.
globalDirty = true;
args = frame();
assert.equal(args.uiRedraw, UI_REDRAW.full);
assert.equal(args.uiFullReasons, UI_FULL.noRects);

console.log("The frame recorder notes how much of the interface was redrawn, and why");
}
void main();
