import assert from "node:assert/strict";

import { MinimapRenderer } from "../widgets/gl/MinimapRenderer";

const uploads: Float32Array[] = [];
const draws: { count: number; texture: unknown; vertices: Float32Array }[] = [];
let texture: unknown;
let vertices: Float32Array;
const gl: any = {
    TRIANGLES: 4, ARRAY_BUFFER: 34962,
    useProgram() {}, uniformMatrix4fv() {}, uniform2f() {}, uniform1f() {}, uniform1i() {}, uniform4f() {},
    activeTexture() {}, bindVertexArray() {}, bindBuffer() {}, texParameteri() {},
    bindTexture(_target: number, value: unknown) { texture = value; },
    bufferData(_target: number, data: Float32Array) {
        vertices = data.slice();
        uploads.push(vertices);
    },
    drawElements(_mode: number, count: number) {
        draws.push({ count, texture, vertices });
    },
    drawArrays(_mode: number, start: number, count: number) {
        assert.equal(start, 0);
        assert.equal(vertices.length, count * 4);
        draws.push({ count, texture, vertices });
    },
};
const renderer: any = Object.assign(Object.create(MinimapRenderer.prototype), {
    gl, proj: new Float32Array(16), dotLength: 0, dotBuffer: new Float32Array(24),
    quadVerts: new Float32Array(16), mask: null,
    nearestTextures: new WeakSet(), preparedPrograms: new Set(),
});
const a = { tex: {} as WebGLTexture, w: 4, h: 6 };
const b = { tex: {} as WebGLTexture, w: 2, h: 2 };
const mask = (scale = 1) => ({ tex: {} as WebGLTexture, x: 10, y: 20, width: 152 * scale, height: 152 * scale,
    spriteWidth: 152, spriteHeight: 152, scale, pixelsPerTile: 4 });
const at = (east: number, north: number, distanceSquared = 0) => ({ east, north, distanceSquared });
renderer.begin(86, 96, 76, 0, 1, mask());
renderer.queueDot(a, at(0, 0));
renderer.queueDot(a, at(5, 7));
renderer.queueDot(b, at(10, -20));
renderer.queueDot(a, at(2, 4));
renderer.flushDots();

assert.deepEqual(draws.map(d => [d.texture, d.count]), [[a.tex, 12], [b.tex, 6], [a.tex, 6]],
    "neighbours of one sprite share a draw, and a later dot still covers an earlier one");
assert.equal(uploads.length, 3, "one vertex upload per draw");
const quad = (x0: number, y0: number, x1: number, y1: number) => [
    x0, y0, 0, 0, x1, y0, 1, 0, x1, y1, 1, 1,
    x0, y0, 0, 0, x1, y1, 1, 1, x0, y1, 0, 1,
];
assert.deepEqual([...draws[0].vertices], [...quad(84, 93, 88, 99), ...quad(89, 86, 93, 92)]);
assert.deepEqual([...draws[1].vertices], quad(95, 115, 97, 117));
const capacity = renderer.dotBuffer;
renderer.flushDots();
assert.equal(draws.length, 3, "an empty queue draws nothing");
renderer.begin(200, 200, 152, 0, 2, mask(2));
renderer.queueDot(a, at(1, 0));
renderer.flushDots();
assert.equal(renderer.dotBuffer, capacity, "reuse staging storage between frames");
assert.deepEqual([...draws[3].vertices], quad(160, 166, 168, 178), "twice the size on a 2x interface");

// Past 50 pixels the client places a sprite by its trimmed corner.
const trimmed = { ...a, tex: {} as WebGLTexture, trim: { x: 1, y: 2, w: 2, h: 3 } };
renderer.begin(86, 96, 76, 0, 1, mask());
renderer.queueDot(trimmed, at(50, 0, 2500));
renderer.queueDot(trimmed, at(51, 0, 2601));
renderer.flushDots();
assert.deepEqual([...draws[4].vertices], [...quad(134, 93, 138, 99), ...quad(134, 91, 138, 97)]);

renderer.begin(86, 96, 76, 0, 1, mask());
for (let i = 0; i < 17000; i++) renderer.queueDot(a, at(0, 0));
renderer.flushDots();
assert.equal(draws.length, 6, "large groups stay one draw without a 16-bit index limit");
assert.equal(draws[5].count, 17000 * 6);
console.log("minimap dot batching tests passed");

// GL state: a texture's sampling is set once, and a program's frame uniforms once per begin().
{
    const calls: string[] = [];
    const counting: any = new Proxy({ TRIANGLES: 4, ARRAY_BUFFER: 34962, TEXTURE_2D: 3553, TEXTURE0: 33984, TEXTURE1: 33985 }, {
        get: (target, name: string) => name in target ? target[name as keyof typeof target] : (..._args: unknown[]) => { calls.push(name); },
    });
    const r: any = Object.assign(Object.create(MinimapRenderer.prototype), {
        gl: counting, proj: new Float32Array(16), dotLength: 0, dotBuffer: new Float32Array(24),
        quadVerts: new Float32Array(16), mask: null,
        nearestTextures: new WeakSet(), preparedPrograms: new Set(),
        progOverlay: { name: "overlay" }, progSolid: { name: "solid" },
    });
    const icon = { tex: {} as WebGLTexture, w: 9, h: 9 };
    const maskTex = {} as WebGLTexture;
    const count = (name: string) => calls.filter((c) => c === name).length;
    const frame = () => {
        r.begin(100, 100, 76, 0, 1, { tex: maskTex, x: 0, y: 0, width: 152, height: 152,
            spriteWidth: 152, spriteHeight: 152, scale: 1, pixelsPerTile: 4 });
        for (let i = 0; i < 9; i++) r.drawIcon(icon, i * 32, 0);
        for (let i = 0; i < 5; i++) r.drawMarker(icon, { east: i, north: i, distanceSquared: 0 });
        r.drawLocalPlayer();
    };
    frame();
    assert.equal(count("texParameteri"), 8, "icon and mask textures each get their 4 sampler params once");
    assert.equal(count("drawElements"), 15, "every icon and the marker still draws");
    assert.equal(count("useProgram"), 15, "the program is still made current for every draw");
    assert.equal(count("uniformMatrix4fv"), 2, "each program's projection is set once per frame");
    assert.equal(count("uniform4f"), 2, "and its mask bounds");
    calls.length = 0;
    frame();
    assert.equal(count("texParameteri"), 0, "known textures keep their sampling");
    assert.equal(count("uniformMatrix4fv"), 2, "the next begin() sets the frame uniforms again");
    assert.equal(count("bindTexture"), 14 * 2 + 1, "each textured draw binds its texture and the mask; the marker the mask");
    console.log("minimap GL state test passed");
}
