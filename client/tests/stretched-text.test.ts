import assert from "node:assert/strict";
import { test } from "node:test";

import { ScreenLayer } from "../render/webgpu/overlays/ScreenLayer";
import { HitsplatLayer } from "../render/webgpu/overlays/HitsplatLayer";
import { BitmapFont } from "../rs/font/BitmapFont";
import { drawTextGL } from "../widgets/components/TextRenderer";
import { drawWorldMapLabelGL } from "../widgets/gl/widgetsGl/worldMapLabels";

// Text under Stretched Mode (1.8x at 80%). Every glyph's edges used to be rounded on their own, so
// equal letters came out 1 px different, and a hitsplat's splat and number were rounded differently.

(globalThis as any).document = {
    createElement: () => ({ width: 0, height: 0, getContext: () => ({
        createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData() {},
    }) }),
};
const font = new BitmapFont();
font.ascent = font.maxAscent = 12;
font.maxDescent = 3;
for (let ch = 32; ch < 127; ch++) {
    font.advances[ch] = 2;
    font.widths[ch] = 1;
    font.heights[ch] = 8;
    font.topBearings[ch] = 4;
    font.glyphPixels[ch] = new Uint8Array(8).fill(1);
}

type Quad = { x0: number; y0: number; x1: number; y1: number; texels: number };
function quadsOf(scale: number, blendsTexelSteps: boolean, label = false): Quad[] {
    const quads: Quad[] = [];
    const renderer: any = {
        blendsTexelSteps, width: 4000, height: 4000, drawRect() {},
        createTextureFromCanvas: (_key: string, canvas: any) => ({ tex: {}, w: canvas.width, h: canvas.height }),
        drawTextureQuads(texture: any, d: Float32Array, count: number) {
            for (let o = 0; o < count * 16; o += 16) {
                quads.push({ x0: d[o], y0: d[o + 1], x1: d[o + 8], y1: d[o + 9], texels: (d[o + 10] - d[o + 2]) * texture.w });
            }
        },
    };
    if (label) {
        const metrics = { lines: ["llllllllll"], lineWidths: [20], logicalWidth: 20, lineHeight: 15, logicalHeight: 15 };
        drawWorldMapLabelGL(renderer, font, metrics, 100, 50, 0xffffff, scale, scale);
    } else {
        drawTextGL(renderer, () => font, "llllllllll", 100, 50, 400, 40, 1, 0xffffff, 0, 0, false, 1, undefined, scale, scale);
    }
    return quads;
}
const near = (a: number, b: number) => Math.abs(a - b) < 1e-3;

for (const label of [false, true]) {
    test(`${label ? "world map labels" : "interface text"}: equal letters are drawn equally at 1.8x`, () => {
        const quads = quadsOf(1.8, true, label).slice(0, 10);
        quads.forEach((quad, i) => {
            // Half a pixel of the atlas's gap on each side, at the same 1.8 pixels per texel.
            assert.ok(near(quad.x1 - quad.x0, 1.8 + 1), `letter ${i} is ${quad.x1 - quad.x0} px`);
            assert.ok(near(quad.texels, 2.8 / 1.8));
            assert.ok(near(quad.x0 - quads[0].x0, i * 2 * 1.8), `letter ${i} keeps its exact place`);
        });
    });

    test(`${label ? "world map labels" : "interface text"}: other scales and filters keep whole-pixel letters`, () => {
        for (const [scale, smooth] of [[1, true], [2, true], [3, true], [0.75, true], [1.8, false]] as const) {
            for (const quad of quadsOf(scale, smooth, label)) {
                for (const edge of [quad.x0, quad.y0, quad.x1, quad.y1]) assert.ok(Number.isInteger(edge), `${scale}: ${edge}`);
                assert.ok(near(quad.texels, 1));
            }
        }
        const widths = quadsOf(1.8, false, label).map((quad) => quad.x1 - quad.x0);
        assert.deepEqual([...new Set(widths)].sort(), [1, 2], "which is why 1.8x needed the exact ones");
    });
}

/** A ScreenLayer without a GPU: only its queued vertices are read. */
function screenLayer() {
    const layer: any = Object.create(ScreenLayer.prototype);
    Object.assign(layer, { vertexData: new Float32Array(0), vertexFloats: 0, batches: [] });
    const boxes = () => layer.batches.map((batch: any) => {
        const o = batch.first * 8, d = layer.vertexData;
        return { x0: d[o], y0: d[o + 1], x1: d[o + 16], y1: d[o + 17] };
    });
    return { layer, boxes };
}

test("WebGPU overlay quads start and end on whole pixels", () => {
    const { layer, boxes } = screenLayer();
    layer.queueTexture({}, 10.4, 20.6, 43.2, 19.8);
    assert.deepEqual(boxes(), [{ x0: 10, y0: 21, x1: 54, y1: 40 }]);
});

test("a hitsplat and its number are sized by the same rounding", () => {
    const draw = (scale: number) => {
        const { layer, boxes } = screenLayer();
        const host: any = {
            hitsplatOutput: [{ worldX: 1, worldZ: 1, plane: 0, damage: 18 }],
            buildUpdateArgs: () => ({ helpers: { getMinTileHeightInRadius: () => 0, worldToScreen: () => [300.3, 200.7] } }),
        };
        const splats: any = new HitsplatLayer(host, layer);
        Object.assign(splats, {
            scale, digits: {}, getSpriteTextureForEntry: () => ({ width: 24, height: 23 }),
            buildTextTexture: () => ({ texture: {}, w: 11, h: 14, ascent: 11 }),
        });
        splats.draw();
        return boxes().map((b: any) => [b.x1 - b.x0, b.y1 - b.y0, b.y0]);
    };
    const [splat1, number1] = draw(1), [splat2, number2] = draw(2), [splat, number] = draw(1.8);
    assert.deepEqual([splat1.slice(0, 2), number1.slice(0, 2)], [[24, 23], [11, 14]]);
    assert.deepEqual([splat2.slice(0, 2), number2.slice(0, 2)], [[48, 46], [22, 28]]);
    // 43.2 x 41.4 and 19.8 x 25.2
    assert.deepEqual([splat.slice(0, 2), number.slice(0, 2)], [[43, 41], [20, 25]]);
    assert.ok(Math.abs((number[2] - splat[2]) - (number1[2] - splat1[2]) * 1.8) <= 0.5, "the number keeps its place in the splat");
});
