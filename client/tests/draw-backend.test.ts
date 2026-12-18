import assert from "node:assert/strict";
import { test } from "node:test";
import { GL as PicoGL } from "picogl/build/module/constants.js";
import { Texture } from "picogl/build/module/texture.js";
import { newDrawRange } from "../render/DrawRange";

(globalThis as any).self = globalThis;
const { createDrawBackend } = require("../render/DrawBackend");

/** Real PicoGL texture state tracking over a GL recorder, including deleted handles. */
function fixture() {
    let activeUnit = 0, nextTexture = 0;
    const actualBindings = new Map<number, unknown>();
    const handles = new Set<unknown>();
    const uploads: Array<{ texture: unknown; pixels: Int32Array }> = [];
    const state = { activeTexture: -1, textures: [] as any[] };
    const gl = {
        ...PicoGL,
        createTexture() { const handle = { id: ++nextTexture }; handles.add(handle); return handle; },
        deleteTexture(handle: unknown) {
            handles.delete(handle);
            for (const [unit, bound] of actualBindings) if (bound === handle) actualBindings.set(unit, null);
        },
        activeTexture(unit: number) { activeUnit = unit - PicoGL.TEXTURE0; },
        bindTexture(_target: number, handle: unknown) {
            assert.ok(handle === null || handles.has(handle), "binding a deleted texture is invalid");
            actualBindings.set(activeUnit, handle);
        },
        texParameteri() {}, texParameterf() {}, texStorage2D() {}, pixelStorei() {},
        texSubImage2D(_target: number, _level: number, _x: number, _y: number, _w: number, _h: number,
            _format: number, _type: number, pixels: Int32Array) {
            const texture = actualBindings.get(activeUnit);
            assert.ok(handles.has(texture), "uploads need a live bound texture");
            uploads.push({ texture, pixels: pixels.slice() });
        },
    };
    const textures: Texture[] = [];
    const app = {
        createTexture2D(width: number, height: number, options = {}) {
            const texture = new Texture(gl, state, PicoGL.TEXTURE_2D, null, width, height, 0, false, options);
            textures.push(texture);
            return texture;
        },
    };
    const backend = createDrawBackend(true);
    backend.init(app as any, gl as any);
    let remap: Texture;
    const draws: Array<{ texture: Texture; offsets: number[]; counts: number[]; instances: number[] }> = [];
    const drawCall = {
        offsets: new Int32Array([100]), numElements: new Int32Array([200]), numInstances: new Int32Array([1]), numDraws: 1,
        texture(_name: string, texture: Texture) { remap = texture; return this; },
        uniform() { return this; },
        draw() {
            assert.ok(remap.texture, "capacity growth must select the new remap before drawing");
            remap.bind(2);
            draws.push({ texture: remap, offsets: Array.from(this.offsets.subarray(0, this.numDraws)),
                counts: Array.from(this.numElements.subarray(0, this.numDraws)),
                instances: Array.from(this.numInstances.subarray(0, this.numDraws)) });
        },
    };
    return { backend, app, gl, state, actualBindings, uploads, draws, textures, drawCall };
}

test("filtered draws keep PicoGL texture bindings synchronized across sampler changes", () => {
    const f = fixture();
    try {
        const ranges = [newDrawRange(0, 3), newDrawRange(12, 6, 2)];
        f.backend.draw(f.drawCall as any, ranges, [1]);
        const other = f.app.createTexture2D(1, 1);
        other.bind(7);
        assert.equal(f.actualBindings.get(7), other.texture);
        f.backend.draw(f.drawCall as any, ranges, [0]);
        other.bind(7);
        assert.equal(f.actualBindings.get(7), other.texture,
            "a remap upload must not replace another program's sampler behind PicoGL's cache");
        assert.equal(f.actualBindings.get(f.state.activeTexture), f.state.textures[f.state.activeTexture].texture);
        assert.deepEqual(f.uploads.at(-1)!.pixels.subarray(0, 1), new Int32Array([0]));
    } finally { f.backend.dispose(); for (const texture of f.textures) texture.delete(); }
});

test("the first filtered draw that grows the remap samples the replacement texture", () => {
    const f = fixture();
    try {
        const remap = f.textures[0];
        const original = remap.texture;
        const ranges = Array.from({ length: 300 }, (_, index) => newDrawRange(index * 12, 3, index % 4 + 1));
        const selected = Array.from({ length: 300 }, (_, index) => 299 - index);
        const offsets = f.drawCall.offsets, counts = f.drawCall.numElements, instances = f.drawCall.numInstances;
        f.backend.draw(f.drawCall as any, ranges, selected);
        assert.equal(f.textures.length, 1, "prepared draw calls keep the same texture wrapper");
        assert.notEqual(remap.texture, original, "growth replaces the underlying texture allocation");
        assert.equal(f.draws[0].texture, remap);
        assert.equal(f.uploads.at(-1)!.texture, remap.texture);
        assert.deepEqual(f.draws[0].offsets, selected.map(index => index * 12));
        assert.deepEqual(f.draws[0].instances, selected.map(index => index % 4 + 1));
        assert.deepEqual(Array.from(f.uploads.at(-1)!.pixels.subarray(0, 300)), selected);
        assert.equal(f.drawCall.offsets, offsets);
        assert.equal(f.drawCall.numElements, counts);
        assert.equal(f.drawCall.numInstances, instances);
    } finally { f.backend.dispose(); for (const texture of f.textures) texture.delete(); }
});
