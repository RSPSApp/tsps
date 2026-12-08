import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

(globalThis as any).self = globalThis;
import { spawnClickCross } from "../render/render/interact/highlight4";
import {
    CLICK_CROSS_SPRITE,
    clearClickCross,
    clickCrossOverlay,
    clickCrossRect,
    currentClickCross,
    showClickCross,
} from "../ui/ClickCross";

/**
 * The click cross as the native client draws it: one at a time, fixed on the screen at the press,
 * over the interfaces and under the menu, yellow for a walk or a heading and red for the rest.
 * It used to be a scene overlay anchored to the clicked tile: interfaces hid it, it moved with the
 * camera, a click without a tile showed none and several could show at once.
 */

// --- Four frames of 100 ms; frames 4-7 are the red ones.
clearClickCross();
showClickCross(200, 150, "yellow", 1000);
assert.deepEqual(currentClickCross(1000), { x: 200, y: 150, frame: 0 });
assert.deepEqual(currentClickCross(1099), { x: 200, y: 150, frame: 0 });
assert.deepEqual(currentClickCross(1100), { x: 200, y: 150, frame: 1 });
assert.deepEqual(currentClickCross(1399), { x: 200, y: 150, frame: 3 });
assert.equal(currentClickCross(1400), undefined, "gone after 400 ms");

showClickCross(10, 20, "red", 0);
assert.equal(currentClickCross(250)?.frame, 6);

// --- One cross: a new press replaces the one showing.
showClickCross(10, 20, "red", 0);
showClickCross(300, 40, "yellow", 50);
assert.deepEqual(currentClickCross(60), { x: 300, y: 40, frame: 0 });

// --- A click that found no tile still shows its cross, at the press.
clearClickCross();
spawnClickCross({} as any, undefined, { sx: 77, sy: 88 }, "red");
const shown = currentClickCross();
assert.equal(shown?.x, 77);
assert.equal(shown?.y, 88);

// --- Drawn 8 interface pixels up and left of the press, scaled with the interface.
assert.deepEqual(clickCrossRect({ x: 100, y: 50 }, { x: 1, y: 1 }, { x: 1, y: 1 }), { x: 92, y: 42, w: 16, h: 16 });
assert.deepEqual(clickCrossRect({ x: 100, y: 50 }, { x: 2, y: 2 }, { x: 2, y: 2 }), { x: 184, y: 84, w: 32, h: 32 });

// --- In the UI pass, after the interfaces and before the menu, with the frame's sprite.
assert.equal(clickCrossOverlay.drawBeforeMenu, true);
{
    clearClickCross();
    showClickCross(100, 50, "red");
    const drawn: unknown[][] = [];
    const frames: number[][] = [];
    const sprite = { w: 16, h: 16 };
    const renderer: any = {
        canvas: { __textureCache: { getSpriteByArchiveFrame: (id: number, frame: number) => (frames.push([id, frame]), sprite) } },
        drawTexture: (...args: unknown[]) => drawn.push(args),
    };
    const rects = clickCrossOverlay.draw({ renderer, inputScale: () => ({ x: 1, y: 1 }), overlayTextScale: () => ({ x: 1, y: 1 }) } as any);
    assert.deepEqual(frames, [[CLICK_CROSS_SPRITE, 4]]);
    assert.deepEqual(drawn, [[sprite, 92, 42, 16, 16]]);
    assert.deepEqual(rects, [{ x: 92, y: 42, w: 16, h: 16 }]);
    assert.deepEqual(clickCrossOverlay.coverage?.(), rects, "a frame change redraws only this rect");
    assert.notEqual(clickCrossOverlay.signature(), "");
    clearClickCross();
    assert.equal(clickCrossOverlay.signature(), "");
    assert.deepEqual(clickCrossOverlay.draw({ renderer } as any), []);
}

// --- The UI pass draws it.
const src = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
// Last of the overlays, so over the plugins' and over the server pointer whose click it marks.
assert.match(src("../ui/devoverlay/WidgetsOverlay.ts"), /serverPointerOverlay,\s*clickCrossOverlay,\s*\], this\.ctx\.getWidgetManager/);

console.log("click-cross-native: ok");
