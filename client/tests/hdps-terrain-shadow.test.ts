import { strict as assert } from "node:assert";
import { test } from "node:test";
import { expandTerrainShadowMask } from "../render/loader/TerrainShadowMask";
import { buildHdpsTerrainShadow } from "../game/plugins/hdps/src/HdpsTerrainShadow";

type Builder = typeof buildHdpsTerrainShadow;
type Fixture = Parameters<Builder>;

function fixture(sun: [number, number, number], transparency = 0): Fixture {
    const entity = { verticesCount: 3, faceCount: 1,
        verticesX: new Int32Array([0, 64, 0]), verticesY: new Int32Array([-32, -32, -32]), verticesZ: new Int32Array([0, 0, 64]),
        indices1: new Int32Array([0]), indices2: new Int32Array([1]), indices3: new Int32Array([2]),
        faceAlphas: new Int8Array([transparency]) };
    const caster = { entity, x: 64, y: 64, height: 0 };
    const tile = { originalLevel: 0, renderFloorDecoration: caster, locs: [] };
    const data = { objects: [{}], environments: [{ regionId: 0, sun }] } as Fixture[0];
    const scene = { levels: 1, tiles: [[[tile]]], tileHeights: [[new Int32Array(3), new Int32Array(3)]] } as unknown as Fixture[1];
    return [data, scene, 0, 0, 0, 2, 0];
}

test("static scenery projects floor silhouettes at native resolution and opacity", () => {
    const mask = buildHdpsTerrainShadow(...fixture([0, -100, 0]))!;
    const projected = buildHdpsTerrainShadow(...fixture([-100, -100, 0]))!;
    assert.equal(mask.size, 36);
    assert.equal(mask.coverage.length, 162);
    const opacity = expandTerrainShadowMask(mask), shifted = expandTerrainShadowMask(projected);
    const at = (x: number, z: number) => z * mask.size + x;
    assert.equal(opacity[at(10, 10)], 68);
    assert.equal(opacity[at(9, 10)], 17);
    assert.equal(opacity[at(8, 10)], 0);
    assert.equal(shifted[at(14, 10)], 68);
    assert.equal(shifted[at(10, 10)], 0);
    assert.equal(buildHdpsTerrainShadow(...fixture([0, -100, 0], 129)), undefined);
});
