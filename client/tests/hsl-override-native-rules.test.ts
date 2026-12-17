import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const read = (file: string) => fs.readFileSync(path.resolve(__dirname, "..", file), "utf8");

type Override = { x: number; y: number; z: number; w: number };

// Run the production shader helper instead of repeating its maths.
function productionOverride(file: string): (hsl: number, override: Override) => number {
    const match = /(?:int|fn) applyHslOverride\([^)]*\)[^{]*\{([^]*?)\n\}/.exec(read(file));
    assert.ok(match, `${file} has applyHslOverride`);
    const body = match[1]
        .replace(/\bhslOverride\b/g, "override")
        .replace(/^(\s*)(?:int|var|let) (\w+) =/gm, "$1let $2 =")
        .replace(/\b(?:int|i32)\(/g, "Math.trunc(");
    return new Function("hsl", "override", body) as any;
}

// Native: signed bytes. Only a positive amount is an override, and a component of -1 is left alone.
function nativeOverride(hsl: number, hue: number, sat: number, lum: number, amountByte: number): number {
    const signedAmount = (amountByte << 24) >> 24;
    if (signedAmount <= 0) return hsl;
    let h = (hsl >> 10) & 63, s = (hsl >> 7) & 7, l = hsl & 127;
    const amount = amountByte & 255;
    if (hue !== -1) h += (amount * (hue - h)) >> 7;
    if (sat !== -1) s += (amount * (sat - s)) >> 7;
    if (lum !== -1) l += (amount * (lum - l)) >> 7;
    return ((h << 10) | (s << 7) | l) & 65535;
}

// Actor overrides reach the shaders packed in 7 bits per component (-1 arrives as 127); the
// scene override is uploaded as floats with -1.
const packed = (v: number) => v & 0x7f;
const hsl = (22 << 10) | (5 << 7) | 40;
const cases: [number, number, number, number][] = [
    [10, 6, 60, 64],     // a plain tint
    [-1, -1, 100, 127],  // lightness only, hue and saturation untouched
    [30, -1, -1, 100],   // hue only
    [10, 6, 60, 0],      // no amount
    [10, 6, 60, 128],    // a negative byte: no override
    [10, 6, 60, 255],
];
for (const file of ["render/shaders/includes/vertex.glsl", "render/webgpu/shaders/main.vert.wgsl.ts", "render/webgpu/shaders/actor.wgsl.ts"]) {
    const apply = productionOverride(file);
    for (const [hue, sat, lum, amount] of cases) {
        const expected = nativeOverride(hsl, hue, sat, lum, amount);
        assert.equal(apply(hsl, { x: packed(hue), y: packed(sat), z: packed(lum), w: amount }), expected,
            `${file}: actor override ${[hue, sat, lum, amount]}`);
        assert.equal(apply(hsl, { x: hue, y: sat, z: lum, w: amount }), expected,
            `${file}: scene override ${[hue, sat, lum, amount]}`);
    }
    // -1 as 127 used to drag the hue toward 127 and overflow its six bits.
    assert.equal(apply(hsl, { x: 127, y: 127, z: 100, w: 127 }) >> 10, 22, `${file}: the hue is untouched`);
}

// One override applies (the scene's when it has one, else the actor's), and textured faces keep
// their own lightness: natively only untextured faces go through the override.
const glsl = read("render/shaders/includes/vertex.glsl");
assert.match(glsl, /int texturedLight = hsl & 0x7F;[^]*applyHslOverride\(hsl, sceneOverride \? u_sceneHslOverride : actorHslOverride\)/);
assert.match(glsl, /float\(texturedLight\) \/ 128\.0/);
assert.equal(glsl.match(/hsl = applyHslOverride\(/g)?.length, 1);
for (const file of ["render/webgpu/shaders/main.vert.wgsl.ts", "render/webgpu/shaders/actor.wgsl.ts"]) {
    const source = read(file);
    assert.match(source, /let texturedLight = hsl & 0x7F;[^]*if \(sceneOverride\) \{\s*hsl = applyHslOverride\(hsl, scene\.u_sceneHslOverride\);\s*\} else \{\s*hsl = applyHslOverride\(hsl, actorHslOverride\);/, file);
    assert.match(source, /f32\(texturedLight\) \/ 128\.0/, file);
}

// Terrain is drawn without the scene override natively (models go through it, tiles do not).
// The world shaders mark terrain with a negative actor amount, which switches the override off.
assert.match(glsl, /bool sceneOverride = actorHslOverride\.w >= 0\.0 && u_sceneHslOverride\.w > 0\.0/);
assert.match(read("render/shaders/main.vert.glsl"),
    /overrideAmount = modelInfo\.contourGround == CONTOUR_GROUND_TERRAIN \? -1\.0 : 0\.0;\s*Vertex vertex = decodeVertex\([^;]*vec4\(-1, -1, -1, overrideAmount\)\);/);
const worldWgsl = read("render/webgpu/shaders/main.vert.wgsl.ts");
assert.match(worldWgsl, /let sceneOverride = actorHslOverride\.w >= 0\.0 && scene\.u_sceneHslOverride\.w > 0\.0/);
assert.match(worldWgsl, /overrideAmount = select\(0\.0, -1\.0, modelInfo\.contourGround == CONTOUR_GROUND_TERRAIN\);/);

console.log("hsl-override-native-rules: ok");
