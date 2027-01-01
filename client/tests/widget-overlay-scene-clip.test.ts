import assert from "node:assert/strict";

import type { WidgetOverlay } from "../game/plugins/ClientPluginManager";
import {
    WidgetsOverlay,
    intersectRect,
    planWidgetOverlayRedraw,
    sceneViewportClip,
} from "../ui/devoverlay/WidgetsOverlay";

// RuneLite clips ABOVE_SCENE overlays (ground item labels, NPC and tile highlights) to the scene
// viewport. In fixed mode that is a 512x334 box inside a 765x503 gameframe centred between black
// pillarboxes; the native 3D overlays were scissored to it, but the 2D below-widget overlays drew
// over the whole widget canvas, so a label at the viewport's edge spilled into the pillarboxes.

type Rect = { x: number; y: number; w: number; h: number };
const W = 1600, H = 600;
// Fixed mode's viewport on a 1600x600 canvas: the gameframe at (417, 48), the view 4 in.
const VIEWPORT = { x: 421, y: 52, width: 512, height: 334 };
const CLIP: Rect = { x: 421, y: 52, w: 512, h: 334 };

// --- The clip rect -------------------------------------------------------------------------
assert.deepEqual(sceneViewportClip(VIEWPORT, 1, 1, W, H), CLIP, "fixed mode: the viewport");
assert.deepEqual(sceneViewportClip(VIEWPORT, 2, 2, 2 * W, 2 * H), { x: 842, y: 104, w: 1024, h: 668 },
    "scaled onto a larger widget canvas");
assert.equal(sceneViewportClip({ x: 0, y: 0, width: W, height: H }, 1, 1, W, H), undefined,
    "resizable mode / HUD hidden: the whole canvas, nothing to clip");
assert.equal(sceneViewportClip({ x: -5, y: -5, width: W + 10, height: H + 10 }, 1, 1, W, H), undefined,
    "past the canvas is still the whole canvas");
assert.deepEqual(sceneViewportClip({ x: 1500, y: 0, width: 300, height: 300 }, 1, 1, W, H), { x: 1500, y: 0, w: 100, h: 300 },
    "clamped to the canvas");
assert.equal(sceneViewportClip({ x: 10, y: 10, width: 2, height: 200 }, 1, 1, W, H), undefined, "no usable viewport");
assert.equal(sceneViewportClip({ x: NaN, y: 0, width: 512, height: 334 }, 1, 1, W, H), undefined, "no usable viewport");
assert.equal(sceneViewportClip(undefined, 1, 1, W, H), undefined);

assert.deepEqual(intersectRect({ x: 400, y: 40, w: 60, h: 30 }, CLIP), { x: 421, y: 52, w: 39, h: 18 });
assert.equal(intersectRect({ x: 100, y: 40, w: 60, h: 30 }, CLIP), undefined, "in the pillarbox");
assert.equal(intersectRect({ x: 361, y: 52, w: 60, h: 30 }, CLIP), undefined, "touching is not overlapping");

// --- A widgets overlay with a GL that records the scissor each overlay draws under ------------
const gl: any = {
    SCISSOR_TEST: 3089,
    enabled: false,
    box: undefined as Rect | undefined,
    enable(cap: number) { if (cap === this.SCISSOR_TEST) this.enabled = true; },
    disable(cap: number) { if (cap === this.SCISSOR_TEST) this.enabled = false; },
    scissor(x: number, y: number, w: number, h: number) { this.box = { x, y: H - (y + h), w, h }; },
};
const clipNow = (): Rect | undefined => (gl.enabled ? { ...gl.box } : undefined);
let flushes = 0;

let sceneRenderer: any = { getSceneViewportWidgetRect: () => VIEWPORT };
const overlay: any = new WidgetsOverlay({} as any, {
    getGameContext: () => ({ osrsClient: { renderer: sceneRenderer, clientPlugins: { placeOverlay: () => undefined } } }),
} as any);
overlay.glRenderer = { width: W, height: H, gl, canvas: {}, flush() { flushes++; } };
overlay.app = { width: W, height: H, gl: { canvas: { clientWidth: W, clientHeight: H, getBoundingClientRect: () => ({ width: W, height: H }) } } };

// A ground item label straddling the viewport's left edge, into the pillarbox.
const LABEL: Rect = { x: 380, y: 100, w: 80, h: 16 };
const draws: (Rect | undefined)[] = [];
const labels: WidgetOverlay = {
    drawBelowWidgets: true,
    signature: () => "labels",
    coverage: () => [LABEL],
    draw: () => { draws.push(clipNow()); return [LABEL]; },
};
// A minimap overlay (above the widgets) is not the scene's: never clipped to it.
const minimapDots: WidgetOverlay = { signature: () => "dots", draw: () => [{ x: 1400, y: 20, w: 10, h: 10 }] };

overlay.sceneClip = overlay.getSceneViewportClip();
assert.deepEqual(overlay.sceneClip, CLIP, "read from the renderer's viewport");
sceneRenderer = { getSceneViewportClipRect: () => ({ x: 450, y: 60, width: 400, height: 300 }), getSceneViewportWidgetRect: () => VIEWPORT };
assert.deepEqual(overlay.getSceneViewportClip(), { x: 450, y: 60, w: 400, h: 300 },
    "the camera's clip rect (native viewport clamping) wins over the viewport widget");
sceneRenderer = { getSceneViewportWidgetRect: () => VIEWPORT };

// Full pass: scissored to the viewport, scissoring off afterwards, the drawn rect clipped to it.
draws.length = 0;
flushes = 0;
overlay.drawBelowWidgetOverlays([labels]);
assert.deepEqual(draws, [CLIP], "drawn under the viewport scissor");
assert.equal(gl.enabled, false, "scissoring is off afterwards");
assert.ok(flushes >= 2, "flushed before and after the scissor changes");
const CLIPPED_LABEL = { x: 421, y: 100, w: 40, h: 17 };
assert.deepEqual(overlay.lastOverlayRects.get(labels), [CLIPPED_LABEL], "only the visible part is recorded");
assert.deepEqual(overlay.belowWidgetOverlayRects, [CLIPPED_LABEL]);

// Above-widget overlays keep their whole rect.
overlay.drawWidgetOverlays([minimapDots], true, []);
assert.deepEqual(overlay.lastOverlayRects.get(minimapDots), [{ x: 1400, y: 20, w: 11, h: 11 }]);

// Partial pass: each cleared rect's part of the viewport; a rect wholly outside it is skipped.
draws.length = 0;
overlay.drawBelowWidgetOverlays([labels], [
    { x: 400, y: 90, w: 50, h: 40 }, // straddles the edge
    { x: 0, y: 0, w: 300, h: 600 }, // the left pillarbox
    { x: 1200, y: 400, w: 100, h: 100 }, // the side panel
]);
assert.deepEqual(draws, [{ x: 421, y: 90, w: 29, h: 40 }], "only inside the viewport, once");
assert.equal(gl.enabled, false);

// No viewport to clip to (resizable mode): drawn whole, unscissored.
overlay.sceneClip = undefined;
draws.length = 0;
overlay.drawBelowWidgetOverlays([labels]);
assert.deepEqual(draws, [undefined]);
assert.deepEqual(overlay.lastOverlayRects.get(labels), [{ x: 380, y: 100, w: 81, h: 17 }]);
draws.length = 0;
overlay.drawBelowWidgetOverlays([labels], [{ x: 0, y: 0, w: 300, h: 600 }]);
assert.deepEqual(draws, [{ x: 0, y: 0, w: 300, h: 600 }], "partial: the cleared rect, as before");
assert.equal(gl.enabled, false);

// --- Planning: below-widget coverage only counts inside the viewport ------------------------
overlay.sceneClip = CLIP;
const clamp = (x: number, y: number, w: number, h: number, o: WidgetOverlay) => overlay.clampOverlayRect(o, x, y, w, h);
const signatures = new WeakMap<WidgetOverlay, string>();
const rects = new WeakMap<WidgetOverlay, Rect[]>();
let sig = "a";
let cover: Rect[] = [{ x: 100, y: 100, w: 80, h: 16 }];
const moving: WidgetOverlay = { drawBelowWidgets: true, signature: () => sig, coverage: () => cover, draw: () => [] };
const above: WidgetOverlay = { signature: () => sig, coverage: () => cover, draw: () => [] };
planWidgetOverlayRedraw([moving, above], [], signatures, rects, clamp);

// Moved, but still in the pillarbox: nothing of it shows, nothing to redraw.
sig = "b";
cover = [{ x: 200, y: 100, w: 80, h: 16 }];
let plan = planWidgetOverlayRedraw([moving], [moving], signatures, rects, clamp);
assert.deepEqual(plan.dirtyRects, [], "off-viewport labels force no redraw");
// Across the viewport's edge: only the part inside it.
sig = "c";
cover = [{ x: 380, y: 100, w: 80, h: 16 }];
plan = planWidgetOverlayRedraw([moving], [moving], signatures, rects, clamp);
assert.deepEqual(plan.dirtyRects, [CLIPPED_LABEL]);
// An above-widget overlay's coverage is clamped to the canvas only.
plan = planWidgetOverlayRedraw([above], [above], signatures, rects, clamp);
assert.deepEqual(plan.dirtyRects, [{ x: 380, y: 100, w: 81, h: 17 }]);

// --- A new clip on the same canvas forces a full redraw -------------------------------------
// Stretched mode's aspect ratio or the camera's FOV gutters can move the scene viewport with no
// canvas resize and no root widget change. A label that did not move plans no dirty rect, so
// only a full pass draws it again, clipped to the new viewport.
sceneRenderer = { getSceneViewportWidgetRect: () => VIEWPORT };
overlay.sceneClip = undefined;
assert.equal(overlay.updateSceneClip(), true, "first clip read is a change");
assert.equal(overlay.updateSceneClip(), false, "same clip next frame: no change");
const still: WidgetOverlay = { drawBelowWidgets: true, signature: () => "still", coverage: () => [LABEL], draw: () => [] };
const stillSignatures = new WeakMap<WidgetOverlay, string>();
const stillRects = new WeakMap<WidgetOverlay, Rect[]>();
planWidgetOverlayRedraw([still], [], stillSignatures, stillRects, clamp);

const NARROWED = { x: 370, y: 52, width: 614, height: 334 };
sceneRenderer = { getSceneViewportClipRect: () => NARROWED, getSceneViewportWidgetRect: () => VIEWPORT };
assert.equal(overlay.updateSceneClip(), true, "a new clip on the same canvas is a change");
assert.deepEqual(overlay.sceneClip, { x: 370, y: 52, w: 614, h: 334 });
plan = planWidgetOverlayRedraw([still], [still], stillSignatures, stillRects, clamp);
assert.deepEqual(plan.dirtyRects, [], "the still label plans nothing by itself");
assert.equal(plan.needsFullRedraw, false);
draws.length = 0;
overlay.drawBelowWidgetOverlays([labels]);
assert.deepEqual(draws, [{ x: 370, y: 52, w: 614, h: 334 }], "the full pass re-clips it to the new viewport");
assert.deepEqual(overlay.lastOverlayRects.get(labels), [{ x: 380, y: 100, w: 81, h: 17 }], "now wholly inside");
assert.equal(overlay.updateSceneClip(), false, "settled");
sceneRenderer = { getSceneViewportWidgetRect: () => ({ x: 0, y: 0, width: W, height: H }) };
assert.equal(overlay.updateSceneClip(), true, "clip to no clip (resizable mode) is a change");
assert.equal(overlay.sceneClip, undefined);
assert.equal(overlay.updateSceneClip(), false);

// --- A placed overlay under the widgets is placed once a pass ----------------------------------
{
    let slot = 0;
    sceneRenderer = { getSceneViewportWidgetRect: () => VIEWPORT };
    const wide: any = new WidgetsOverlay({} as any, {
        getGameContext: () => ({ osrsClient: { renderer: sceneRenderer, clientPlugins: {
            // A corner: each placement goes under the one before.
            placeOverlay: () => ({ x: 430, y: 60 + 50 * slot++, scaleX: 1, scaleY: 1 }),
        } } }),
    } as any);
    wide.glRenderer = overlay.glRenderer;
    wide.app = overlay.app;
    wide.sceneClip = CLIP;
    const at: number[] = [];
    const panel: WidgetOverlay = {
        drawBelowWidgets: true, movable: { name: "panel", position: "TOP_LEFT" as any }, signature: () => "panel",
        draw: (context) => { const p = context.place(panel, 40, 40)!; at.push(p.y); return [{ x: p.x, y: p.y, w: 40, h: 40 }]; },
    };
    const inScene = [{ x: 430, y: 60, w: 5, h: 5 }, { x: 460, y: 90, w: 5, h: 5 }], outside = [{ x: 5, y: 5, w: 5, h: 5 }];
    wide.drawBelowWidgetOverlays([panel]);
    wide.drawBelowWidgetOverlays([panel], inScene);
    assert.deepEqual(at, [60, 60, 60], "a partial pass puts it back where it was, in every rect");
    wide.drawBelowWidgetOverlays([panel], outside);
    assert.equal(at.length, 3, "nothing of it was cleared");
    // All overlays are placed anew: it takes its slot although no rect touches the scene.
    slot = 0;
    wide.placements.clear();
    wide.drawBelowWidgetOverlays([panel], outside);
    assert.deepEqual([at.at(-1), slot], [60, 1]);
}

// dispose() forgets the clip.
overlay.sceneClip = CLIP;
overlay.dispose();
assert.equal(overlay.sceneClip, undefined);

console.log("widget overlay scene clip test passed");
