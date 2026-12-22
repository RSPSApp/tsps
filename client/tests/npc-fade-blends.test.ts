import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

// The native client fades an NPC by alpha blending the whole model: each face's transparency t
// (0 opaque, 255 invisible) becomes t + ((253 - t) * fade >> 8). It does not thin the model out
// pixel by pixel. As opacity (1 - t / 255) that is a - fade / 256 * (a - 2 / 255).
const root = path.resolve(__dirname, "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

function nativeOpacity(faceTransparency: number, fade: number): number {
    const t = faceTransparency < 253 && fade > 0
        ? faceTransparency + (((253 - faceTransparency) * fade) >> 8)
        : faceTransparency;
    return 1 - t / 255;
}

function shaderOpacity(faceTransparency: number, fadeByte: number): number {
    let alpha = 1 - faceTransparency / 255;
    const fade = ((fadeByte / 255) * 255) / 256;
    alpha -= fade * Math.max(alpha - 2 / 255, 0);
    return alpha;
}

for (const t of [0, 64, 128, 200, 252, 253, 255]) {
    for (const fade of [0, 1, 64, 128, 200, 255]) {
        const difference = Math.abs(shaderOpacity(t, fade) - nativeOpacity(t, fade));
        // The native shift truncates to a whole transparency step.
        assert.ok(difference <= 1 / 255 + 1e-9, `face ${t}, fade ${fade}: off by ${difference}`);
    }
}
assert.equal(shaderOpacity(0, 0), 1, "an NPC that is not fading stays opaque");

const glsl = read("render/shaders/main.frag.glsl");
const wgsl = read("render/webgpu/shaders/actor.wgsl.ts");
for (const [name, source] of [["main.frag.glsl", glsl], ["actor.wgsl.ts", wgsl]] as const) {
    assert.doesNotMatch(source, /fadeThreshold|bayer/, `${name}: no screen-door dither`);
    assert.match(source, /fade = (?:input\.)?v_transparency \* 255\.0 \/ 256\.0;\n\s*alpha -= fade \* max\(alpha - 2\.0 \/ 255\.0, 0\.0\);/, name);
}

// A fading NPC's opaque faces are drawn in the opaque pass, so that pass blends NPC draws.
assert.match(read("render/webgpu/actors/WebGPUActors.ts"), /blend: alpha \|\| kind === "npc" \|\| kind === "gfx" \? blend : undefined/);
const pass = read("render/render/frame/render4.ts");
const opaque = pass.slice(pass.indexOf("export function renderOpaqueActorPass"));
assert.doesNotMatch(opaque.slice(0, opaque.indexOf("\nexport function", 10) >>> 0 || undefined), /host\.draw\((?:drawCall|dynDrawCall)/, "NPC draws go through drawNpcBlended");
assert.match(pass, /function drawNpcBlended[^}]*enable\(GL_BLEND\)[\s\S]*?disable\(GL_BLEND\)/);

console.log("npc-fade-blends: ok");
