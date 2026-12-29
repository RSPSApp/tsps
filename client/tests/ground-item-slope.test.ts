import assert from "node:assert/strict";
import { test } from "node:test";

import { buildGroundItemGeometry } from "../render/ground/GroundItemMeshBuilder";
import { tiltModelToGround } from "../render/ground/GroundItemTilt";
import { Model } from "../rs/model/Model";

/**
 * Native leans an item on sloped ground with the slope (GroundItemPile.updateItemPile takes the
 * tile's normal, TileItem.getModel turns the model to it). Here every item lay level at the
 * height of the tile's centre, so on a hillside its uphill half was in the ground.
 */
function item(vertices: [number, number, number][]): Model {
    const model = new Model();
    model.verticesCount = vertices.length;
    model.verticesX = Int32Array.from(vertices, (v) => v[0]);
    model.verticesY = Int32Array.from(vertices, (v) => v[1]);
    model.verticesZ = Int32Array.from(vertices, (v) => v[2]);
    return model;
}
const at = (model: Model, i: number) => [model.verticesX[i], model.verticesY[i], model.verticesZ[i]];

test("an item on a slope lies along it and points away from it", () => {
    // Rises 128 over the tile to the east: 45 degrees.
    const tilted = tiltModelToGround(item([[-40, 0, 0], [40, 0, 0], [0, 0, 40], [0, -20, 0]]), [0, 128, 0, 128]);
    assert.deepEqual(at(tilted, 0), [-28, 27, 0], "the downhill end is lower, just clear of the ground");
    assert.deepEqual(at(tilted, 1), [28, -29, 0], "the uphill end is higher");
    assert.deepEqual(at(tilted, 2), [0, -1, 40], "across the slope nothing changes");
    assert.deepEqual(at(tilted, 3), [-14, -14, 0], "its top leans downhill");
});

test("the same slope to the north turns the other axis", () => {
    const tilted = tiltModelToGround(item([[0, 0, 40], [40, 0, 0]]), [0, 0, 128, 128]);
    assert.deepEqual(at(tilted, 0), [0, -29, 28]);
    assert.deepEqual(at(tilted, 1), [40, -1, 0]);
});

test("a level tile keeps the item's own model", () => {
    const model = item([[-40, 0, 0]]);
    assert.equal(tiltModelToGround(model, [64, 64, 64, 64]), model);
});

test("the ground item mesh leans on open ground, and lies level on a table", () => {
    const size = 66;
    const heightMapData = new Int16Array(size * size * 4);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) heightMapData[y * size + x] = x * 16;
    const model = item([[-40, 0, -40], [40, 0, -40], [40, 0, 40]]);
    Object.assign(model, { faceCount: 1, indices1: Int32Array.of(0), indices2: Int32Array.of(1), indices3: Int32Array.of(2),
        faceColors1: Int32Array.of(100), faceColors2: Int32Array.of(100), faceColors3: Int32Array.of(100),
        faceColors: Uint16Array.of(100) });
    const build = (surface: number) => buildGroundItemGeometry(
        { mapX: 50, mapY: 50, borderSize: 1, heightMapSize: size, heightMapData, getTileRenderFlag: () => 0,
            getObjSurfaceHeight: () => surface } as any,
        [{ id: 1, itemId: 1127, quantity: 1, tile: { x: 3210, y: 3210, level: 0 } } as any],
        { getModel: () => model } as any, { isTransparent: () => false, getTextureIndex: () => -1 } as any, new Map());
    const open = build(0), table = build(60);
    assert.ok(open && table);
    assert.notDeepEqual([...open.vertices], [...table.vertices]);
});

test("the hover outline follows the item: up a slope, and onto a table", async () => {
    const { buildItemModelHighlightTriangles } = await import("../render/render/interact/highlightItem");
    const size = 66;
    const heightMapData = new Int16Array(size * size * 4);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) heightMapData[y * size + x] = x * 16;
    const outline = (surface: number) => {
        const map = { mapX: 50, mapY: 50, borderSize: 1, heightMapSize: size, heightMapData, getTileRenderFlag: () => 0,
            getRenderBaseTileX: () => 3200, getRenderBaseTileY: () => 3200, getObjSurfaceHeight: () => surface };
        const host = { mapManager: { getMapForWorldTile: () => map },
            osrsClient: { objModelLoader: { getModel: () => item([[-40, 0, 0], [40, 0, 0]]) } },
            buildModelTrianglePoints: (_: unknown, point: (i: number) => { y: number }) => [point(0).y * 128, point(1).y * 128] };
        return buildItemModelHighlightTriangles(host as any,
            { kind: "item", itemId: 1127, quantity: 1, tileX: 3210, tileY: 3210, plane: 0 }) as unknown as number[];
    };
    const [low, high] = outline(0);
    assert.equal(low - high, 56, "one end above the other");
    const [left, right] = outline(60);
    assert.equal(left, right, "level on a table");
    assert.equal(Math.round((low + high) / 2 + 1 - left), 60, "at the table's height");
});
