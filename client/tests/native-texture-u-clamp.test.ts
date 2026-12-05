import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// The native rasteriser (drawTexturedSpanPerspective) clamps a textured span's U to 0..16256
// (1/128 texel units of a 128 px texture), reads the column as U >> 7 and wraps only V. A
// scrolling texture has its pixels moved inside the texture, so the scroll applies after the clamp.
const SIZE = 128;
const nativeColumn = (u: number, scrollTexels: number) => {
    const clamped = Math.min(Math.max(Math.floor(u * SIZE * 128), 0), 16256);
    return ((clamped >> 7) + scrollTexels) & (SIZE - 1);
};
assert.equal(nativeColumn(1.2, 0), 127, "past the edge the last column repeats");
assert.equal(nativeColumn(-0.3, 0), 0, "before the edge the first column repeats");

const read = (file: string) => fs.readFileSync(path.resolve(__dirname, "..", file), "utf8");

/** The shader's nativeTextureUv, run as JavaScript: the texture reads become `env` values. */
function compile(source: string, file: string) {
    const match = /(?:vec2|fn) nativeTextureUv\([^)]*\)(?: -> vec2<f32>)? \{\n([\s\S]*?)\n\}/.exec(source);
    assert.ok(match, `${file} defines nativeTextureUv`);
    const body = match[1]
        .replace(/\/\/.*$/gm, "")
        .replace(/textureId == 0u/, "textureId === 0")
        .replace(/texelFetch\(u_textureMaterials[^;]*\)\.r;/, "env.animU;")
        .replace(/i32\(textureLoad\(u_textureMaterials[^;]*- 128;/, "env.animU;")
        .replace(/textureScroll\(vec2(?:<f32>)?\((?:float|f32)\(animU\), 0\.0\)\)\.x/, "env.scrollU")
        .replace(/(?:float|f32)\(texture(?:Size|Dimensions)\(u_textures(?:, 0)?\)\.x\)/, "env.size")
        .replace(/animU != 0 \? /, "animU !== 0 ? ")
        .replace(/\b(?:int|float|let|var) (\w+) =/g, "let $1 =")
        .replace(/texCoord\.x/g, "texCoord[0]")
        .replace(/texCoord\.y/g, "texCoord[1]")
        .replace(/return vec2(?:<f32>)?\((.*)\);/, "return [$1];")
        .replace(/\bclamp\(/g, "env.clamp(");
    // eslint-disable-next-line no-new-func
    return new Function("textureId", "texCoord", "env", body) as (
        textureId: number,
        texCoord: [number, number],
        env: object,
    ) => [number, number];
}

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);
// What the samplers then do with the result: repeat, nearest texel.
const column = (u: number) => Math.min(Math.floor((u - Math.floor(u)) * SIZE), SIZE - 1);

for (const file of [
    "render/shaders/includes/native-texture-uv.glsl",
    "render/webgpu/shaders/main.frag.wgsl.ts",
    "render/webgpu/shaders/actor.wgsl.ts",
]) {
    const nativeTextureUv = compile(read(file), file);
    for (const scrollTexels of [0, 32, 127, 128 * 40 + 5]) {
        const scrollU = scrollTexels / SIZE;
        const env = { animU: scrollTexels === 0 ? 0 : 1, scrollU, size: SIZE, clamp };
        for (const u of [-3, -0.3, -0.001, 0, 0.004, 0.4, 0.75, 0.996, 1, 1.001, 1.2, 2.62, 15]) {
            // The vertex stage has already added the scroll to the coordinate.
            const [outU, outV] = nativeTextureUv(8, [u + scrollU, 2.62], env);
            assert.equal(
                column(outU),
                nativeColumn(u, scrollTexels),
                `${file}: u=${u} scrolled ${scrollTexels} texels reads the native column`,
            );
            assert.equal(outV, 2.62, `${file}: V is left to repeat`);
            if (u >= 0 && u < 1) {
                assert.equal(outU, u + scrollU - scrollU + scrollU, // the shader's own arithmetic
                    `${file}: inside the texture U is untouched`);
            }
        }
    }
    assert.deepEqual(
        nativeTextureUv(0, [1.5, 0.25], { animU: 0, scrollU: 0, size: SIZE, clamp }),
        [1.5, 0.25],
        `${file}: an untextured face keeps its coordinates (HD reads flags from them)`,
    );
}

// Every cache-texture read goes through the clamp; none samples the raw varying.
const glslMain = read("render/shaders/main.frag.glsl");
const glslPlayer = read("render/shaders/player.frag.glsl");
for (const [file, source] of [["main.frag.glsl", glslMain], ["player.frag.glsl", glslPlayer]] as const) {
    assert.match(source, /vec2 texCoord = nativeTextureUv\(v_texId, v_texCoord\);/, `${file} clamps U`);
    assert.doesNotMatch(source, /u_textures, vec3\(v_texCoord/, `${file} never samples the raw coordinate`);
    assert.doesNotMatch(source, /sampleModelTexture\(v_texId, v_texCoord\)/, `${file} never samples the raw coordinate`);
}
for (const file of ["render/webgpu/shaders/main.frag.wgsl.ts", "render/webgpu/shaders/actor.wgsl.ts"]) {
    const source = read(file);
    assert.doesNotMatch(source, /sampleModelTexture\(input\.v_texId, input\.v_texCoord\)/, `${file} clamps U`);
    assert.match(source, /slots\?\.textureUv \?\? "nativeTextureUv\(input\.v_texId, input\.v_texCoord\)"/, file);
}

// The vertex and fragment stages must agree on the scroll, so there is one definition per language.
for (const file of [
    "render/shaders/main.vert.glsl",
    "render/shaders/npc.vert.glsl",
    "render/shaders/player.vert.glsl",
    "render/shaders/projectile.vert.glsl",
    // Linked with main.frag.glsl for the edit-mode loc placement preview.
    "game/plugins/editmode/loc-placement-preview.vert.glsl",
]) {
    assert.match(read(file), /v_texCoord = vertex\.texCoord \+ textureScroll\(textureAnimation\);/, file);
}
assert.equal(read("render/webgpu/shaders/main.vert.wgsl.ts").split("fn textureScroll(").length, 2);
assert.equal(read("render/webgpu/shaders/actor.wgsl.ts").split("fn textureScroll(").length, 2);

// 117 HD rewrites main.frag.glsl by text: its patterns have to match the lines above, and the
// cache texture keeps the clamp unless the plugin supplies authored UVs.
const hdGlsl = read("game/plugins/hd/HdShader.ts");
assert.match(hdGlsl, /vec2 hdCacheUv = hdUseAuthoredUv \|\| hdAxis != 0 \? hdSourceUv : texCoord;/);
for (const [line, rewritten] of [
    ["    vec4 textureColor = sampleModelTexture(v_texId, texCoord);", "sampleModelTexture(v_texId, texCoord)"],
    ["vec3(texCoord, float(v_texId) + frame", "vec3(texCoord, float(v_texId) + frame"],
]) {
    assert.ok(glslMain.includes(line), `main.frag.glsl still has the line 117 HD rewrites: ${line}`);
    assert.ok(hdGlsl.includes(rewritten), `HdShader.ts rewrites: ${rewritten}`);
}
const playerSample = "texture(u_textures, vec3(texCoord, v_texId), -2.0).bgra";
assert.ok(glslPlayer.includes(`    vec4 textureColor = ${playerSample};`) && hdGlsl.includes(playerSample));
const hdWgsl = read("game/plugins/hd/webgpu/hdSceneShaders.ts");
assert.match(hdWgsl, /let hdCacheUv = select\(nativeTextureUv\(input\.v_texId, input\.v_texCoord\), hdSourceUv, hdUseAuthoredUv\);/);
assert.doesNotMatch(hdWgsl, /sampleModelTexture\(hdTextureId, hdSourceUv\)|u_sampler, hdSourceUv/);

console.log("native-texture-u-clamp: ok");
