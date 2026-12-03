import { strict as assert } from "node:assert";

import { Scene } from "../rs/scene/Scene";
import { SceneBuilder } from "../rs/scene/SceneBuilder";

// A tile the map gives neither an underlay nor an overlay has no ground in the native client:
// a ladder or trapdoor opening shows whatever lies below it (the level beneath, or the void).
const scene = new Scene(1, 12, 12);
for (let x = 0; x < scene.sizeX; x++) {
    for (let y = 0; y < scene.sizeY; y++) {
        scene.tileUnderlays[0][x][y] = 1;
    }
}
scene.tileUnderlays[0][6][6] = 0; // enclosed by floor on every side
scene.tileUnderlays[0][0][6] = 0; // map edge

const floorType = { getHueBlend: () => 0, getHueMultiplier: () => 1, saturation: 0, lightness: 0 };
const builder = new SceneBuilder(
    {} as any,
    {} as any,
    { load: () => floorType } as any,
    {} as any,
    {} as any,
    {} as any,
    new Map(),
);
builder.addTileModels(scene, false);

assert.equal(scene.tiles[0][6][6]?.tileModel, undefined, "an enclosed opening has no geometry");
assert.equal(scene.tiles[0][0][6]?.tileModel, undefined, "a map edge has no geometry");
assert.ok(scene.tiles[0][5][6]?.tileModel, "floor tiles still build");

console.log("floor-holes-stay-open: ok");
