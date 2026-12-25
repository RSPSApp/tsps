import assert from "node:assert/strict";

import { CacheSystem } from "../rs/cache/CacheSystem";
import { getCacheLoaderFactory } from "../rs/cache/loader/CacheLoaderFactory";
import { loadCache, loadCacheInfos, loadCacheList } from "../scripts/cache/load-util";
import { Model2DRenderer } from "../ui/model/Model2DRenderer";
import { MODEL_VERTEX_FLOATS, ModelTriangles } from "../ui/model/ModelTriangles";
import { currentAnimatedModel } from "../widgets/gl/widgetsGl/animatedModelMemo";

// An animated interface model's triangles go to the GPU rather than being filled in software (the
// smoke, interface 313, and the snow, 167). Filled here by the software fill's own rule, they must
// give its picture: same size, place, coverage and colours.
const cacheInfo = loadCacheList(loadCacheInfos()).latest;
const factory = getCacheLoaderFactory(cacheInfo, CacheSystem.fromFiles(cacheInfo, loadCache(cacheInfo).files));
const renderer = new Model2DRenderer(
    factory.getObjTypeLoader(), factory.getModelLoader(), factory.getTextureLoader(),
    factory.getSeqTypeLoader(), factory.getSeqFrameLoader(), undefined as any,
);
(globalThis as any).document = {
    createElement: () => {
        const surface: any = { width: 0, height: 0 };
        surface.getContext = () => ({
            createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
            putImageData: (image: any) => { surface.pixels = image.data.slice(); },
        });
        return surface;
    },
};

/** Premultiplied RGBA, 0-255 floats. */
function fill(triangles: ModelTriangles): Float32Array {
    const { width, height, data } = triangles;
    const out = new Float32Array(width * height * 4);
    for (let i = 0; i < triangles.vertexCount; i += 3) {
        const [a, b, c] = [0, 1, 2].map((n) => data.subarray((i + n) * MODEL_VERTEX_FLOATS, (i + n + 1) * MODEL_VERTEX_FLOATS));
        const denom = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
        const minX = Math.max(0, Math.min(a[0], b[0], c[0])), maxX = Math.min(width, Math.max(a[0], b[0], c[0]));
        const minY = Math.max(0, Math.min(a[1], b[1], c[1])), maxY = Math.min(height, Math.max(a[1], b[1], c[1]));
        for (let y = minY; y < maxY; y++) for (let x = minX; x < maxX; x++) {
            const w0 = ((b[1] - c[1]) * (x + 0.5 - c[0]) + (c[0] - b[0]) * (y + 0.5 - c[1])) / denom;
            const w1 = ((c[1] - a[1]) * (x + 0.5 - c[0]) + (a[0] - c[0]) * (y + 0.5 - c[1])) / denom;
            const w2 = 1 - w0 - w1;
            if (w0 < 0 || w1 < 0 || w2 < 0) continue;
            const at = (y * width + x) * 4;
            const alpha = a[6];
            for (let n = 0; n < 3; n++) {
                out[at + n] = (w0 * a[3 + n] + w1 * b[3 + n] + w2 * c[3 + n]) * alpha + out[at + n] * (1 - alpha);
            }
            out[at + 3] = 255 * alpha + out[at + 3] * (1 - alpha);
        }
    }
    return out;
}

const triangles = new ModelTriangles();
for (const { name, model, sequenceId, zoom2d, offsetY2d, width, height } of [
    { name: "the smoke", model: 29229, sequenceId: 1921, zoom2d: 30, offsetY2d: 0, width: 640, height: 400 },
    { name: "the snow", model: 4961, sequenceId: 1489, zoom2d: 80, offsetY2d: 20, width: 512, height: 700 },
    { name: "the snow's other layer", model: 4962, sequenceId: 1490, zoom2d: 180, offsetY2d: 20, width: 512, height: 334 },
]) {
    const params = { zoom2d, offsetY2d, sequenceId, sequenceFrame: 20 };
    const drawn: any = renderer.renderToCanvasExtents(model, params, width, height)!;
    const sent = renderer.renderToCanvasExtents(model, { ...params, triangles }, width, height)!;
    assert.equal(triangles.filled, true, `${name} goes to the GPU`);
    assert.deepEqual([sent.canvas.width, sent.canvas.height, sent.offsetX, sent.offsetY],
        [drawn.canvas.width, drawn.canvas.height, drawn.offsetX, drawn.offsetY], `${name} keeps its size and place`);
    const pixels = fill(triangles);
    let painted = 0, off = 0;
    for (let i = 0; i < pixels.length; i += 4) {
        const alpha = drawn.canvas.pixels[i + 3];
        if (alpha > 0) painted++;
        // The software fill rounds at every layer.
        if (Math.abs(pixels[i + 3] - alpha) > 4) { off++; continue; }
        for (let n = 0; n < 3; n++) {
            if (Math.abs(pixels[i + n] - (drawn.canvas.pixels[i + n] * alpha) / 255) > 6) { off++; break; }
        }
    }
    assert.ok(painted > 1000, `${name} is on screen: ${painted} pixels`);
    assert.ok(off <= painted * 0.001, `${name} looks the same: ${off} of ${painted} pixels differ`);
}

// A model that needs a depth buffer is still drawn in software.
const layered: any = renderer.renderToCanvasExtents(4961, { zoom2d: 200, sequenceId: 1489, depthTest: true, triangles }, 100, 100);
assert.equal(triangles.filled, false);
assert.ok(layered.canvas.pixels.length > 0);

// Widgets drawing the same picture share it; one whose picture has moved on is drawn again.
const tex: any = {}, moved: any = {};
const textures = new Map([["wm:dyn:1", tex], ["wm:dyn:2", moved]]);
const glr: any = { getTexture: (key: string) => textures.get(key) };
const entry = (key: string, of: any) => ({ key, tex: of, offsetX: 0, offsetY: 0, w: 1, h: 1 });
const memo = new Map([[1, entry("frame 5", tex)], [2, entry("frame 4", moved)]]);
assert.equal(currentAnimatedModel(glr, memo, 1, "frame 5"), memo.get(1));
assert.equal(currentAnimatedModel(glr, memo, 2, "frame 5"), memo.get(1), "another widget's picture");
assert.equal(currentAnimatedModel(glr, memo, 1, "frame 6"), null);
textures.set("wm:dyn:1", {} as any);
assert.equal(currentAnimatedModel(glr, memo, 2, "frame 5"), null, "a picture deleted or replaced is not used");

console.log("widget-model-triangles: ok");
