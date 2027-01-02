import assert from "node:assert/strict";

// choose-option measures its menu with a 2D canvas when a menu is open.
(globalThis as any).document ??= {
    createElement: () => ({
        getContext: () => ({ font: "", measureText: (text: string) => ({ width: text.length * 7 }) }),
    }),
};

import { overlayFontsVersion } from "../runelite/client/ui/overlay/OverlayFonts";
import { clickCrossOverlay } from "../ui/ClickCross";
import { tapLabelOverlay } from "../ui/TapLabel";
import { RenderPhase } from "../ui/devoverlay/Overlay";
import { WidgetsOverlay } from "../ui/devoverlay/WidgetsOverlay";

// Precise dirty entries can be stale/hidden: a widget whose layout box is not finite or lies off
// the canvas has nothing to redraw. Counting those entries as dirt used to leave the overlay with
// no dirty rect and force a full-screen noRects redraw. They must be ignored instead.

type Rect = { x: number; y: number; w: number; h: number };
const W = 800, H = 600;
const gl: any = { SCISSOR_TEST: 3089, enable() {}, disable() {}, scissor() {} };
const canvas: any = { width: W, height: H, clientWidth: W, clientHeight: H, getBoundingClientRect: () => ({ width: W, height: H }) };

let preciseWidgets: any[] = [];
let preciseRects: Rect[] = [];
const widgetManager: any = {
    rootInterface: 161,
    rootWidgetCount: 1, rootWidgetXs: [0], rootWidgetYs: [0], rootWidgetWidths: [W], rootWidgetHeights: [H],
    updateCompassAngle() {}, updateMinimap() {},
    getWidgetByUid: () => undefined,
    flushChildRebuilds() {},
    isAnyRootDirty: () => false,
    isRootDirty: () => false,
    consumeRootDirty() {}, consumeAllRootDirty() {},
    getPreciseDirtyWidgets: () => preciseWidgets,
    getPreciseDirtyRects: () => preciseRects,
    beginFrame() { preciseWidgets = []; preciseRects = []; },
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
    clearOffscreenRect: (rect: Rect) => cleared.push(rect),
    redrawDirtyRects: (_manager: unknown, rects: Rect[]) => redrawn.push(rects.map((r) => ({ ...r }))),
    presentOverlayCanvas: (full: boolean, rects: Rect[]) => presented.push({ full, rects: rects.map((r) => ({ ...r })) }),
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

const frame = () => {
    cleared.length = redrawn.length = presented.length = 0;
    overlay.draw(RenderPhase.PostPresent);
};

// No layout box yet: nothing to draw, and not a reason to repaint the whole UI.
preciseWidgets = [{ _absX: undefined, _absY: undefined, _absWidth: undefined, _absHeight: undefined }];
frame();
assert.equal(presented.length, 0, "a precise widget with no box draws nothing");

// Completely off the canvas: same.
preciseWidgets = [{ _absX: -500, _absY: -500, _absWidth: 20, _absHeight: 20 }];
frame();
assert.equal(presented.length, 0, "an offscreen precise widget draws nothing");

preciseRects = [{ x: 900, y: 700, w: 20, h: 20 }];
frame();
assert.equal(presented.length, 0, "an offscreen precise rect draws nothing");

// A real box beside an invalid one draws only the real box.
const REAL = { x: 12, y: 14, w: 30, h: 20 };
preciseWidgets = [{}, { _absX: REAL.x, _absY: REAL.y, _absWidth: REAL.w, _absHeight: REAL.h }];
preciseRects = [{ x: 900, y: 700, w: 20, h: 20 }];
frame();
assert.equal(presented.length, 1, "a valid precise widget still draws");
assert.equal(presented[0].full, false, "as a partial pass");
assert.deepEqual(redrawn, [[{ x: REAL.x - 1, y: REAL.y - 1, w: REAL.w + 2, h: REAL.h + 2 }]]);

// An open menu with only offscreen precise dirt is still a menu-only frame: the offscreen
// widget must not turn it into a partial tree pass. On main, preciseDirtyCount > 0 kept it out
// of drawMenuAlone and redrew the tree inside the menu rect instead.
let menuOnlyDraws = 0;
overlay.drawMenuAlone = () => { menuOnlyDraws++; };
canvas.__ui = {
    menu: { open: true, entries: [{ option: "Walk here", target: "" }], x: 100, y: 100 },
};
const menuState = overlay.getMenuVisualState(canvas.__ui);
assert.ok(menuState.rect, "the open menu has a rect");
overlay.lastMenuVisualSignature = menuState.signature;
overlay.menuRects = [menuState.rect];
overlay.menuNeedsRestore = false;
preciseWidgets = [{ _absX: -500, _absY: -500, _absWidth: 20, _absHeight: 20 }];
frame();
assert.equal(menuOnlyDraws, 1, "offscreen precise dirt does not block the menu-only path");
assert.equal(redrawn.length, 0, "the widget tree is not redrawn for a menu-only frame");
canvas.__ui = {};

console.log("Offscreen precise widget dirt does not force a full HUD redraw");
