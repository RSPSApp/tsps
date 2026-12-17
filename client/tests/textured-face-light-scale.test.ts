import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// The native rasteriser takes a textured vertex's lightness L (2..126) as L << 9, reads
// shade >> 8 (2L) per span and writes texel * 2L >> 8: the texel is scaled by L / 128.
const nativeScale = (texel: number, lightness: number) => (texel * ((lightness << 9) >> 8)) >> 8;
assert.equal(nativeScale(200, 100), 156);
assert.equal(nativeScale(255, 126), 251);

for (const file of [
    "render/shaders/includes/vertex.glsl",
    "render/webgpu/shaders/main.vert.wgsl.ts",
    "render/webgpu/shaders/actor.wgsl.ts",
]) {
    const source = fs.readFileSync(path.resolve(__dirname, "..", file), "utf8");
    const match = /(?:float|f32)\(texturedLight\) \/ ([\d.]+)/.exec(source);
    assert.ok(match, `${file} scales textured faces by the vertex lightness`);
    const divisor = Number(match[1]);
    assert.equal(divisor, 128, `${file} divides the lightness by 128`);
    assert.ok(Math.abs((200 * 100) / divisor - nativeScale(200, 100)) < 1, "within the native truncation");
}

console.log("textured-face-light-scale: ok");
