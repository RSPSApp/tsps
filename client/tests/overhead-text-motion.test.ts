import "./browser-self";

import assert from "node:assert/strict";
import { createRequire } from "node:module";

import { OverheadTextLayer } from "../render/webgpu/overlays/OverheadTextLayer";
import { OverheadTextOverlay } from "../ui/devoverlay/OverheadTextOverlay";
import { RenderPhase } from "../ui/devoverlay/Overlay";

// Moving overhead text, as both renderers draw it. Wave, wave2 and shake move letters by up to seven
// pixels, which the text's texture had no room for, so their tops and tails were cut off. Slide's
// window moved along with the text, so the text jumped about in view instead of sliding in and out.
// Outside the bundler picogl's build has no named PicoGL export for the overlay to read.
const picogl = createRequire(__filename)("picogl");
picogl.PicoGL ??= picogl;

const ASCENT = 12;
const DESCENT = 4;
const ADVANCE = 6;
const ANCHOR = { x: 400, y: 300 };
const VIEW = { width: 800, height: 600 };

type Letter = { x: number; y: number };
let letters: Letter[] = [];
let canvasSize = { width: 0, height: 0 };
(globalThis as any).document = {
    createElement: () => {
        const canvas: any = { width: 0, height: 0 };
        canvas.getContext = () => ({ clearRect: () => (canvasSize = { width: canvas.width, height: canvas.height }) });
        return canvas;
    },
};
const font = {
    ascent: ASCENT, maxAscent: ASCENT, maxDescent: DESCENT,
    measure: (text: string) => text.length * ADVANCE,
    drawWithShadow: (_ctx: unknown, _text: string, x: number, y: number) => letters.push({ x, y }),
};

type Rect = { x: number; y: number; width: number; height: number };
type Drawn = { quad: Rect; clip: Rect };
type DrawText = (effect: number, progress: number, time: number, scale: number) => Drawn;

function updateArgs(effect: number, progress: number, time: number): any {
    return {
        time,
        state: {
            overheadTexts: [{
                worldX: 0, worldZ: 0, plane: 0, heightOffsetTiles: 0, text: "Typing", colorId: 0, color: 0xffff00,
                effect, duration: 150, remaining: 150 - progress, life: 1,
            }],
        },
        helpers: { getMinTileHeightInRadius: () => 0, worldToScreen: () => [ANCHOR.x, ANCHOR.y] },
    };
}

const webgl: DrawText = (effect, progress, time, scale) => {
    const overlay: any = new OverheadTextOverlay({} as any, {} as any);
    let scissor: number[] = [];
    let quad: Float32Array | undefined;
    let drawn: Drawn | undefined;
    const drawCall: any = {
        uniform: () => drawCall,
        texture: () => drawCall,
        draw: () => {
            const [x, y] = quad!;
            drawn = {
                quad: { x, y, width: quad![4] - x, height: quad![5] - y },
                // Scissor rows count up from the bottom of the frame.
                clip: { x: scissor[0], y: VIEW.height - scissor[1] - scissor[3], width: scissor[2], height: scissor[3] },
            };
        },
    };
    overlay.app = {
        ...VIEW, enable: () => {}, disable: () => {}, createTexture2D: () => ({ delete: () => {} }),
        scissor: (...rect: number[]) => (scissor = rect),
    };
    Object.assign(overlay, { drawCall, font, scale, positions: { data: (verts: Float32Array) => (quad = verts.slice()) }, uvs: { data: () => {} } });
    overlay.update(updateArgs(effect, progress, time));
    overlay.draw(RenderPhase.ToFrameTexture);
    return drawn!;
};

const webgpu: DrawText = (effect, progress, time, scale) => {
    let drawn: Drawn | undefined;
    const screen = {
        getCanvasTexture: () => ({}),
        releaseTexture: () => {},
        queueTexture: (_texture: unknown, x: number, y: number, width: number, height: number, ...rest: any[]) => {
            drawn = { quad: { x, y, width, height }, clip: rest[8] ?? { x: 0, y: 0, ...VIEW } };
        },
    };
    const layer: any = new OverheadTextLayer({ canvas: VIEW, buildUpdateArgs: () => updateArgs(effect, progress, time) } as any, screen as any);
    Object.assign(layer, { font, scale });
    layer.draw();
    return drawn!;
};

const NAMES = ["none", "wave", "wave2", "shake", "scroll", "slide"];
for (const [renderer, drawText] of [["WebGL", webgl], ["WebGPU", webgpu]] as Array<[string, DrawText]>) {
    for (const scale of [1, 2]) {
        const still = drawText(0, 60, 0, scale);
        const restingBaseline = still.quad.y + (2 + ASCENT) * scale;

        for (const effect of [1, 2, 3]) {
            let furthest = 0;
            for (let cycle = 0; cycle < 150; cycle++) {
                letters = [];
                const { quad } = drawText(effect, cycle, cycle * 20, scale);
                const label = `${renderer} x${scale} ${NAMES[effect]} at ${cycle}`;
                assert.equal(letters.length, "Typing".length, label);
                for (const [i, letter] of letters.entries()) {
                    assert.ok(letter.y - ASCENT >= 0 && letter.y + DESCENT + 1 <= canvasSize.height, `${label}: letter ${i} cut off above or below`);
                    assert.ok(letter.x >= 0 && letter.x + ADVANCE + 1 <= canvasSize.width, `${label}: letter ${i} cut off at the side`);
                    // On screen each letter stays within seven pixels of where still text puts it.
                    const dy = (quad.y + letter.y * scale - restingBaseline) / scale;
                    const dx = (quad.x + letter.x * scale - (still.quad.x + (2 + i * ADVANCE) * scale)) / scale;
                    assert.ok(Math.abs(dy) <= 7 && Math.abs(dx) <= (effect === 2 ? 5 : 0), `${label}: letter ${i} at ${dx},${dy}`);
                    furthest = Math.max(furthest, Math.abs(dy));
                }
            }
            assert.ok(furthest >= 4, `${renderer} ${NAMES[effect]} moves its letters`);
        }

        // Slide drops in from above over 25 cycles, rests, then drops out below, behind a window that
        // stays on the resting line.
        const rest = drawText(5, 75, 0, scale);
        assert.deepEqual(rest.quad, still.quad, "between the two slides the text rests where still text is");
        const window = { y: restingBaseline - (ASCENT + 1) * scale, height: (ASCENT + 6) * scale };
        for (const [progress, offset] of [[0, -25], [10, -15], [25, 0], [75, 0], [125, 0], [140, 15], [149, 24]]) {
            const { quad, clip } = drawText(5, progress, 0, scale);
            const label = `${renderer} x${scale} slide at ${progress}`;
            assert.equal(quad.y - still.quad.y, offset * scale, label);
            assert.deepEqual({ y: clip.y, height: clip.height }, window, `${label}: the window stays put`);
        }
        const first = drawText(5, 0, 0, scale);
        assert.ok(first.quad.y + first.quad.height <= first.clip.y, `${renderer}: slide starts out of sight`);
        const last = drawText(5, 149, 0, scale);
        assert.ok(last.quad.y + 2 * scale >= last.clip.y + last.clip.height, `${renderer}: slide ends out of sight`);
    }
}

console.log("overhead-text-motion: ok");
