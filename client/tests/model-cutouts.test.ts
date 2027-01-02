import assert from "node:assert/strict";
import { test } from "node:test";

import { buildModelTrianglePoints } from "../render/render/interact/highlight3";
import { cutoutsOf, joinCutouts } from "../render/render/interact/modelCutouts";
import { InteractHighlightLayer } from "../render/webgpu/overlays/InteractHighlightLayer";

/** Three faces: one hidden, one with leaves (texture 8) and one plain. */
const tree = (textures: number[] | undefined = [8, 8, -1]): any => ({
    verticesX: [0, 128, 0, 128], verticesY: [0, 0, -128, -128], verticesZ: [0, 0, 0, 0], verticesCount: 4,
    indices1: [0, 0, 1], indices2: [1, 1, 3], indices3: [2, 2, 2], faceCount: 3,
    faceColors1: [1, 1, 1], faceColors2: [1, 1, 1], faceColors3: [-2, 1, 1],
    faceTextures: textures && Int16Array.from(textures),
    uvs: Float32Array.from({ length: 18 }, (_, i) => i / 32),
});
const points = (model: any) => buildModelTrianglePoints({} as any, model, (i: number) => ({ x: model.verticesX[i], y: model.verticesY[i], z: 0 }))!;

const LEAVES = [6 / 32, 7 / 32, 8, 8 / 32, 9 / 32, 8, 10 / 32, 11 / 32, 8];
const PLAIN = [12 / 32, 13 / 32, -1, 14 / 32, 15 / 32, -1, 16 / 32, 17 / 32, -1];

test("each corner keeps the texture of its own face, past faces that aren't drawn", () => {
    const built = points(tree());
    assert.equal(built.length, 6);
    assert.deepEqual([...cutoutsOf(built)!], [...LEAVES, ...PLAIN]);
    assert.equal(cutoutsOf(built), cutoutsOf(built), "worked out once");
});

test("a model without textures has none", () => {
    assert.equal(cutoutsOf(points(tree([-1, -1, -1]))), undefined);
    const { faceTextures: _, ...plain } = tree();
    assert.equal(cutoutsOf(points(plain)), undefined);
});

test("joined models keep theirs in order", () => {
    const parts = [points(tree([-1, -1, -1])), points(tree())], joined = parts.flat();
    joinCutouts(joined, parts);
    assert.deepEqual([...cutoutsOf(joined)!], [...new Array(18).fill(-1), ...LEAVES, ...PLAIN]);
});

test("WebGPU sends the texture layers only for an outline that fills its gaps", () => {
    const sent: number[][] = [];
    const device: any = new Proxy({
        createCommandEncoder: () => ({ beginRenderPass: () => new Proxy({}, { get: () => () => {} }), finish() {} }),
        createTexture: () => ({ createView: () => ({}), destroy() {} }),
        queue: { writeBuffer: (_b: unknown, _o: number, data: Float32Array) => { if (data.length === 36) sent.push([...data]); }, submit() {} },
    }, { get: (own: any, name) => own[name] ?? (() => ({ destroy() {} })) });
    const built = points(tree()), look = { trianglePoints: built, color: 0xffff, alpha: 1, feather: 0 };
    const layer = new InteractHighlightLayer({ canvas: { width: 800, height: 600 },
        getInteractHighlightDrawTargets: () => [look, { ...look, cutouts: cutoutsOf(built) }] } as any, device, "bgra8unorm", {} as any, {} as any,
        { bindGroup: {}, layout: {}, layerOf: (id: number) => id === 8 ? 3 : 0 } as any);
    layer.init();
    layer.update();
    const layers = sent.map((data) => data.filter((_, i) => i % 6 === 5));
    assert.deepEqual(layers, [[-1, -1, -1, -1, -1, -1], [3, 3, 3, 0, 0, 0]]);
});
