import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { Scene } from "../rs/scene/Scene";
import { SceneBuilder } from "../rs/scene/SceneBuilder";

// The native client gives the four corners of a tile one blended hue and saturation; only the
// lightness differs per corner. The per-pixel palette lookup interpolates the packed HSL, so a
// face whose corners differ in hue would sweep through whole palette rows (bright stripes).
function build(smooth: boolean): Scene {
    const scene = new Scene(1, 16, 16);
    for (let x = 0; x < scene.sizeX; x++) {
        for (let y = 0; y < scene.sizeY; y++) {
            scene.tileUnderlays[0][x][y] = x < 8 ? 1 : 2;
            scene.tileHeights[0][x][y] = -x * 40;
        }
    }
    const floor = (hue: number) => ({ getHueBlend: () => hue, getHueMultiplier: () => 256, saturation: 120, lightness: 100 });
    const builder = new SceneBuilder(
        {} as any, {} as any,
        { load: (id: number) => floor(id === 0 ? 20 : 200) } as any,
        {} as any, {} as any, {} as any, new Map(),
    );
    builder.addTileModels(scene, smooth);
    return scene;
}

function mixedHueTiles(scene: Scene): number {
    let mixed = 0;
    for (let x = 1; x < scene.sizeX - 1; x++) {
        for (let y = 1; y < scene.sizeY - 1; y++) {
            const model = scene.tiles[0][x][y]?.tileModel;
            if (!model) continue;
            const hues = new Set([model.underlayHslSw, model.underlayHslSe, model.underlayHslNe, model.underlayHslNw].map((hsl) => hsl >> 7));
            if (hues.size > 1) mixed++;
        }
    }
    return mixed;
}

assert.equal(mixedHueTiles(build(false)), 0, "native terrain: one hue and saturation per tile");
assert.ok(mixedHueTiles(build(true)) > 0, "smooth terrain mixes hues within a tile");

// So neither backend builds smooth terrain for the per-pixel lookup.
const root = path.resolve(__dirname, "..");
for (const file of ["render/webgpu/WebGPURenderer.ts", "render/webgpu/instances.ts", "render/webgpu/worldEntity.ts"]) {
    assert.doesNotMatch(readFileSync(path.join(root, file), "utf8"), /smoothTerrain: true/, file);
}
assert.match(readFileSync(path.join(root, "render/render/frame/render.ts"), "utf8"),
    /host\.smoothTerrain \|\| smoothBandingEnabled\(/, "WebGL's smooth terrain option uses the RGB path");

console.log("terrain-corner-hues: ok");
