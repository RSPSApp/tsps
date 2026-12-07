import assert from "node:assert/strict";

import { Scene } from "../rs/scene/Scene";
import { SceneTile } from "../rs/scene/SceneTile";
import { SceneTileModel } from "../rs/scene/SceneTileModel";

(globalThis as any).self = globalThis;
const { SceneBuffer } = require("../render/buffer/SceneBuffer");

// Distant terrain merges flat 2x2 tile patches into one fan whose corners come from four tiles.
// The per-pixel palette lookup interpolates the packed HSL, so a fan over tiles of different hues
// sweeps whole palette rows (bright stripes at the edge of the detail distance). Tiles of one
// underlay still differ in blended hue, so the patch has to compare the colours themselves.
function farTriangles(hslAt: (x: number, z: number) => number): { full: number; far: number } {
    const scene = new Scene(4, 8, 8);
    for (let x = 0; x < 8; x++) for (let z = 0; z < 8; z++) {
        const hsl = hslAt(x, z);
        const tile = new SceneTile(0, x, z);
        tile.tileModel = new SceneTileModel(0, 0, -1, x, z, 0, 0, 0, 0,
            96, 96, 96, 96, hsl, hsl, hsl, hsl, hsl, hsl, 0, 0);
        tile.tileModel.underlayId = 7;
        scene.tiles[0][x][z] = tile;
    }
    const buffer = new SceneBuffer({} as any, new Map(), 128);
    buffer.addTerrain(scene, 0, 3, 8);
    return {
        full: buffer.createDrawRange(buffer.drawCommands[0])[1] / 3,
        far: buffer.createDrawRange(buffer.drawCommandsLod[0])[1] / 3,
    };
}

const GRASS = (40 << 10) | (5 << 7) | 60, DIRT = (41 << 10) | (5 << 7) | 60;

const oneHue = farTriangles(() => GRASS);
assert.equal(oneHue.full, 128);
assert.ok(oneHue.far < oneHue.full, "patches of one hue are merged");

// Every 2x2 patch (even origin) holds both hues: none may merge.
const mixed = farTriangles((x) => (x & 1 ? DIRT : GRASS));
assert.equal(mixed.far, mixed.full, "a patch whose tiles differ in hue keeps its per-tile faces");

// The hue changes between patches, not inside one: every patch still merges.
const split = farTriangles((x) => (x < 4 ? GRASS : DIRT));
assert.equal(split.far, oneHue.far, "patches that are each one hue still merge");

// Lightness alone may differ inside a patch, as it does natively inside a tile.
const shaded = farTriangles((x) => GRASS + (x & 1 ? 10 : 0));
assert.equal(shaded.far, oneHue.far, "lightness differences do not stop a merge");

console.log("far-terrain-hues: ok");
