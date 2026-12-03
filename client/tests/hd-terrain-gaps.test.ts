import assert from "node:assert/strict";
import { test } from "node:test";

import { finishBuild } from "../common/utils/BuildSteps";
import { createEmptyTemplateChunks, packTemplateChunk } from "../common/instance/InstanceTypes";
import { hdTerrainGapFilter, hdTerrainGapsActive } from "../game/plugins/hd/HdSceneArea";
import { Scene } from "../rs/scene/Scene";
import { SceneTile } from "../rs/scene/SceneTile";
import { SceneTileModel } from "../rs/scene/SceneTileModel";

(globalThis as any).self = globalThis;
const { SceneBuffer } = require("../render/buffer/SceneBuffer") as typeof import("../render/buffer/SceneBuffer");
const { drawWithRoofPlaneFilter } = require("../render/render/draw2") as typeof import("../render/render/draw2");

const mainX = 3200, mainZ = 3392;
const overworld = { instanceActive: false, instanceTemplateChunks: null, instanceRegionX: 0, instanceRegionY: 0 };
const enabled = { hideUnrelatedAreas: true, fillGapsInTerrain: true };

function paint(scene: Scene, x: number, z: number, shape = 0, hiddenOverlay = false): SceneTile {
    const h = scene.tileHeights[0];
    const tile = new SceneTile(0, x, z);
    tile.tileModel = new SceneTileModel(shape, 0, -1, x, z, h[x][z], h[x + 1][z], h[x + 1][z + 1], h[x][z + 1],
        96, 96, 96, 96, 10000, 10000, 10000, 10000, hiddenOverlay ? -2 : 10000, 10000, 0, 0);
    return tile;
}

test("the render-only caps preserve hidden faces, corner heights, and linked bridges", () => {
    const size = 16;
    const scene = new Scene(4, size, size);
    for (let x = 0; x <= size; x++) for (let z = 0; z <= size; z++) scene.tileHeights[0][x][z] = -(x + z * z);
    for (let x = 0; x < 8; x++) for (let z = 0; z < 8; z++) scene.tiles[0][x][z] = paint(scene, x, z);
    scene.tiles[0][3][3] = undefined!;
    const hole = scene.tiles[0][5][5].tileModel!;
    hole.isFloorHole = true;
    const partial = scene.tiles[0][4][4] = paint(scene, 4, 4, 3, true);
    const bridge = scene.tiles[0][6][6] = paint(scene, 6, 6, 1, true);
    bridge.linkedBelow = paint(scene, 6, 6);
    const hidden = partial.tileModel!.hiddenFaces;
    assert.ok(hidden.length && partial.tileModel!.faces.length);
    assert.equal(bridge.tileModel!.faces.length, 0);

    for (const farOnly of [false, true]) {
        const buffer = new SceneBuffer({} as any, new Map(), 128, false, true);
        finishBuild(buffer.addTerrainSteps(scene, 0, 3, size, 0, farOnly));
        const before = structuredClone({
            height: scene.tileHeights, flags: scene.tileRenderFlags, underlays: scene.tileUnderlays, overlays: scene.tileOverlays,
            picks: buffer.drawCommandsInteract, lodPicks: buffer.drawCommandsInteractLod,
        });
        finishBuild(buffer.addTerrainGapSteps(scene, 0, size, farOnly, hdTerrainGapFilter(mainX, mainZ, size, size)!, []));

        const gaps = buffer.drawCommandsLod.filter(command => command.hdTerrainGap);
        assert.equal(gaps.length, 1, "only the populated chunk has gap geometry");
        const [gap] = gaps;
        assert.equal(gap.elements, (4 + hidden.length) * 3);
        assert.equal(buffer.drawCommands.includes(gap), !farOnly);
        assert.equal(structuredClone(buffer.createDrawRange(gap)).hdTerrainGap, true);
        const packed = buffer.indices.slice(gap.offset / 4, gap.offset / 4 + gap.elements).map(index => {
            const offset = index * buffer.vertexBuf.stride, view = buffer.vertexBuf.view;
            return [(view.getUint32(offset, true) >>> 17) - 16384,
                16384 - (view.getUint32(offset + 4, true) & 32767),
                (view.getUint32(offset + 8, true) >>> 17) - 16384];
        });
        assert.deepEqual(packed.slice(0, 6), [
            [512, -20, 512], [384, -19, 512], [512, -13, 384],
            [384, -12, 384], [512, -13, 384], [384, -19, 512],
        ], "the two cap triangles follow all four corner heights");
        assert.deepEqual(packed.slice(6, 6 + hidden.length * 3), hidden.flatMap(face =>
            face.vertices.map(v => [v.x, v.y, v.z])));
        assert.deepEqual({
            height: scene.tileHeights, flags: scene.tileRenderFlags, underlays: scene.tileUnderlays, overlays: scene.tileOverlays,
            picks: buffer.drawCommandsInteract, lodPicks: buffer.drawCommandsInteractLod,
        }, before, "rendering does not change collision, minimap sources or picks");
    }
});

test("the authored Mainland scope excludes caves, unmapped, and rotated instance chunks", () => {
    assert.equal(hdTerrainGapsActive(overworld, mainX, mainZ, 0, enabled), true);
    assert.equal(hdTerrainGapsActive(overworld, mainX, mainZ, 0, { ...enabled, hideUnrelatedAreas: false }), false);
    assert.equal(hdTerrainGapsActive(overworld, mainX, mainZ, 0, { ...enabled, fillGapsInTerrain: false }), false);
    assert.equal(hdTerrainGapsActive(overworld, 2840, 4830, 0, enabled), false); // Air Altar opts out.
    assert.equal(hdTerrainGapFilter(2840, 4830, 16, 16), undefined);

    const chunks = createEmptyTemplateChunks();
    chunks[0][0][0] = packTemplateChunk(0, mainX >> 3, mainZ >> 3, 0);
    const instance = { instanceActive: true, instanceTemplateChunks: chunks, instanceRegionX: 650, instanceRegionY: 660 };
    const x = (instance.instanceRegionX - 6) * 8, z = (instance.instanceRegionY - 6) * 8;
    assert.equal(hdTerrainGapsActive(instance, x + 2, z + 2, 0, enabled), true);
    const filter = hdTerrainGapFilter(x, z, 104, 104, chunks)!;
    assert.equal(filter(5, 7), true);
    assert.equal(filter(8, 7), false);
    const rotated = structuredClone(chunks);
    rotated[0][0][0] = packTemplateChunk(0, mainX >> 3, mainZ >> 3, 1);
    assert.equal(hdTerrainGapFilter(x, z, 104, 104, rotated), undefined);
    assert.equal(hdTerrainGapsActive({ ...instance, instanceTemplateChunks: rotated }, x + 2, z + 2, 0, enabled), false);
});

test("WebGL skips the extra terrain range unless HD gap filling applies", () => {
    const range = Object.assign([0, 6, 1] as [number, number, number], { hdTerrainGap: true as const });
    let draws = 0;
    const host = {
        ...overworld, playerPosUni: [mainX, mainZ], getPlayerRawPlane: () => 0,
        osrsClient: { clientPlugins: { hdSettings: () => undefined as typeof enabled | undefined } },
        frameRoofTotalRangeCount: 0, frameRoofFilteredRangeCount: 0, roofFilteredDrawIndices: [],
        draw: () => ++draws,
    };
    const render = () => drawWithRoofPlaneFilter(host as any, {} as any, [range], undefined, 3);
    render();
    assert.equal(draws, 0);
    host.osrsClient.clientPlugins.hdSettings = () => enabled;
    render();
    assert.equal(draws, 1);
    host.osrsClient.clientPlugins.hdSettings = () => ({ ...enabled, fillGapsInTerrain: false });
    render();
    assert.equal(draws, 1);
});
