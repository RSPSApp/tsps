import assert from "node:assert/strict";

import { overlayFontsVersion } from "../runelite/client/ui/overlay/OverlayFonts";
import { clickCrossOverlay } from "../ui/ClickCross";
import { tapLabelOverlay } from "../ui/TapLabel";
import { RenderPhase } from "../ui/devoverlay/Overlay";
import { WidgetsOverlay } from "../ui/devoverlay/WidgetsOverlay";

// A rebuilt layer whose children alone changed (the mouseover box following the mouse) no longer
// marks its root dirty: the widget manager hands the overlay device rects instead
// (getPreciseDirtyRects). The overlay has to redraw them, or the old box stays on the canvas and
// the new one is never drawn. This drives the overlay's own draw() with those rects as the only
// dirt.

type Rect = { x: number; y: number; w: number; h: number };
const W = 800, H = 600;
const gl: any = { SCISSOR_TEST: 3089, enable() {}, disable() {}, scissor() {} };
const canvas: any = { width: W, height: H, clientWidth: W, clientHeight: H, getBoundingClientRect: () => ({ width: W, height: H }) };

let preciseRects: Rect[] = [];
let rootDirty = false;
const calls: string[] = [];
const widgetManager: any = {
    rootInterface: 161,
    rootWidgetCount: 1, rootWidgetXs: [0], rootWidgetYs: [0], rootWidgetWidths: [W], rootWidgetHeights: [H],
    updateCompassAngle() {}, updateMinimap() {},
    getWidgetByUid: () => undefined,
    flushChildRebuilds() { calls.push("flush"); },
    isAnyRootDirty: () => rootDirty,
    isRootDirty: () => rootDirty,
    consumeRootDirty() {}, consumeAllRootDirty() {},
    getPreciseDirtyWidgets: () => [],
    getPreciseDirtyRects: () => preciseRects,
    consumePreciseDirty() { preciseRects = []; },
    beginFrame() { calls.push("beginFrame"); },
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

const frame = () => {
    cleared.length = redrawn.length = presented.length = calls.length = 0;
    overlay.draw(RenderPhase.PostPresent);
};

// Nothing dirty: nothing is drawn.
frame();
assert.deepEqual(calls.filter((c) => c === "flush"), ["flush"], "rebuilds are flushed before the dirt is read");
assert.equal(presented.length, 0, "a clean frame draws nothing");

// Only the rebuilt children's rects are dirty.
const OLD = { x: 300, y: 200, w: 95, h: 26 }, NEW = { x: 520, y: 340, w: 95, h: 26 };
preciseRects = [OLD, NEW];
frame();
assert.equal(presented.length, 1, "rects alone are enough to draw");
assert.equal(presented[0].full, false, "as a partial pass, not the whole UI");
assert.deepEqual(redrawn, [[OLD, NEW]], "the tree is redrawn inside exactly those rects");
assert.deepEqual(cleared, [OLD, NEW], "which are cleared first");
assert.deepEqual(presented[0].rects, [OLD, NEW], "and presented");
assert.ok(calls.includes("beginFrame"), "the frame ends");

// Consumed: the next frame is clean again.
frame();
assert.equal(presented.length, 0, "the rects are drawn once");

// Rects reaching past the canvas are clamped to it; one wholly outside is dropped.
preciseRects = [{ x: 760, y: 580, w: 95, h: 26 }, { x: 900, y: 700, w: 10, h: 10 }, OLD];
frame();
assert.deepEqual(redrawn, [[{ x: 760, y: 580, w: 40, h: 20 }, OLD]]);

// Overlapping rects merge, as the pass's other dirty rects do.
preciseRects = [OLD, { x: 310, y: 210, w: 95, h: 26 }];
frame();
assert.deepEqual(redrawn, [[{ x: 300, y: 200, w: 105, h: 36 }]]);

// With a dirty root as well, the rects join the root's rect in the same partial pass.
preciseRects = [OLD];
rootDirty = true;
frame();
rootDirty = false;
assert.equal(presented.length, 1);
assert.deepEqual(redrawn, [[{ x: 0, y: 0, w: W, h: H }]], "the root's rect covers them");

console.log("The widget overlay redraws the widget manager's precise dirty rects");
