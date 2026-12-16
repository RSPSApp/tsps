import assert from "node:assert/strict";
import { test } from "node:test";

import { finishBuild } from "../common/utils/BuildSteps";
import { createEmptyTemplateChunks, packTemplateChunk } from "../common/instance/InstanceTypes";
import { hdTerrainGapFilter, hdTerrainGapsActive } from "../game/plugins/hd/HdSceneArea";
import { HdGroundMaterial } from "../game/plugins/hd/HdGroundMaterials";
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
        const packed = buffer.indices.toArray().slice(gap.offset / 4, gap.offset / 4 + gap.elements).map(index => {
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

test("HD fills only the missing dry faces of a shaped water tile with the adjacent bank palette", () => {
    const scene = new Scene(4, 6, 6);
    const shore = new SceneTile(0, 2, 2);
    shore.tileModel = new SceneTileModel(4, 0, 1, 2, 2, 0, 0, 0, 0,
        96, 96, 96, 96, -1, -1, -1, -1, -1, 10000, 0, 0);
    shore.tileModel.overlayId = 6;
    scene.tiles[0][2][2] = shore;
    const donors = [];
    for (const [x, z] of [[1, 2], [2, 1], [2, 3]]) {
        const donor = scene.tiles[0][x][z] = paint(scene, x, z);
        donors.push(donor.tileModel!);
    }
    const land = scene.tiles[0][2][3].tileModel!;
    const hsl = land.underlayHslSw;
    const original = structuredClone(shore.tileModel);
    // Known natural ground and an unclassified authored underlay both retain their palette.
    for (const [id, recipe] of [[7, HdGroundMaterial.GRASS], [2, HdGroundMaterial.NONE]]) for (const farOnly of [false, true]) {
        for (const donor of donors) donor.underlayId = id;
        const buffer = new SceneBuffer({} as any, new Map([[1, 0]]), 32, false, true);
        finishBuild(buffer.addTerrainSteps(scene, 1, 3, 4, 1, farOnly));
        const read = (command: import("../render/buffer/SceneBuffer").DrawCommand) => buffer.indices.toArray().slice(
            command.offset / 4, command.offset / 4 + command.elements).map(index => {
            const v = buffer.vertexBuf.view, at = index * buffer.vertexBuf.stride;
            return { x: (v.getUint32(at, true) >>> 17) - 16384,
                z: (v.getUint32(at + 8, true) >>> 17) - 16384,
                hsl: (v.getUint32(at + 4, true) >>> 15) & 65535, blend: v.getUint32(at + 12, true) };
        });
        const draws = farOnly ? buffer.drawCommandsLod : buffer.drawCommands;
        const vertices = draws.flatMap(read);
        const midpoint = vertices.find((v, i) => v.x === 192 && v.z === 256 &&
            vertices.slice(i - i % 3, i - i % 3 + 3).some(corner => corner.z > 256));
        assert.ok(midpoint, "The neighboring unsplit landscape edge gains the matching midpoint");
        const pickCount = buffer.drawCommandsInteract.length;
        finishBuild(buffer.addTerrainGapSteps(scene, 1, 4, farOnly, (x, z) => x === 2 && z === 2, []));
        const [gap] = buffer.drawCommandsLod.filter(command => command.hdTerrainGap);
        assert.equal(gap.elements, 6, "The original two missing dry triangles are emitted");
        const fills = read(gap);
        assert.ok(fills.every(v => v.hsl === hsl && v.blend >>> 31 === 1 && (v.blend >>> 16 & 31) === recipe));
        assert.equal(buffer.drawCommandsInteract.length, pickCount);
        assert.deepEqual(structuredClone(shore.tileModel), original, "Water and hidden cache triangles remain intact");
    }
});

test("shoreline repair preserves isolated water openings and excludes other floors", () => {
    const scene = new Scene(4, 5, 5);
    const shore = new SceneTile(0, 2, 2);
    shore.tileModel = new SceneTileModel(4, 0, 1, 2, 2, 0, 0, 0, 0,
        96, 96, 96, 96, -1, -1, -1, -1, -1, 10000, 0, 0);
    shore.tileModel.overlayId = 6;
    shore.tileModel.hiddenFaces[0].waterFillsGap = true;
    scene.tiles[0][2][2] = shore;
    const donor = paint(scene, 2, 3);
    donor.level = donor.originalLevel = 1;
    donor.tileModel!.underlayId = 7;
    scene.tiles[1][2][3] = donor;
    const buffer = new SceneBuffer({} as any, new Map([[1, 0]]), 32, false, true);
    finishBuild(buffer.addTerrainSteps(scene, 1, 3, 3, 1));
    finishBuild(buffer.addTerrainGapSteps(scene, 1, 3, false, (x, z) => x === 2 && z === 2, []));
    const [gap] = buffer.drawCommands.filter(command => command.hdTerrainGap);
    assert.equal(gap.elements, 3, "Model-water openings stay clear, while the remaining donorless void keeps its original cap");
    for (let i = gap.offset / 4; i < gap.offset / 4 + gap.elements; i++) {
        const at = buffer.indices.get(i) * buffer.vertexBuf.stride;
        assert.equal((buffer.vertexBuf.view.getUint32(at + 4, true) >>> 15) & 65535, 0);
        assert.equal(buffer.vertexBuf.view.getUint32(at + 12, true), 0);
    }
});

test("a partially painted shoreline face inherits its proven neighboring bank edge", () => {
    const scene = new Scene(4, 7, 6);
    const donor = scene.tiles[0][1][2] = paint(scene, 1, 2);
    donor.tileModel!.underlayId = 7;
    for (const [x, rotation] of [[2, 0], [3, 2]]) {
        const tile = new SceneTile(0, x, 2);
        tile.tileModel = new SceneTileModel(2, rotation, 1, x, 2, 0, 0, 0, 0,
            96, 96, 96, 96, -1, -1, -1, -1, -1, 10000, 0, 0);
        tile.tileModel.overlayId = 6;
        scene.tiles[0][x][2] = tile;
    }
    const buffer = new SceneBuffer({} as any, new Map([[1, 0]]), 32, false, true);
    finishBuild(buffer.addTerrainSteps(scene, 1, 3, 4, 1));
    finishBuild(buffer.addTerrainGapSteps(scene, 1, 4, false, (x, z) => x >= 2 && x <= 3 && z === 2, []));
    const [gap] = buffer.drawCommandsLod.filter(command => command.hdTerrainGap);
    assert.equal(gap.elements, 6);
    for (let i = gap.offset / 4; i < gap.offset / 4 + gap.elements; i++) {
        const at = buffer.indices.get(i) * buffer.vertexBuf.stride;
        assert.equal((buffer.vertexBuf.view.getUint32(at + 4, true) >>> 15) & 65535, donor.tileModel!.underlayHslSw);
        assert.equal((buffer.vertexBuf.view.getUint32(at + 12, true) >>> 16) & 31, HdGroundMaterial.GRASS);
    }
});

test("a level opening enclosed by the same water surface inherits the water texture", () => {
    const scene = new Scene(4, 6, 6);
    // A nearby bank can supply a color without actually touching the missing face.
    // Exact compatible water vertices are stronger evidence in the interior of a water body.
    const nearbyLand = scene.tiles[0][4][3] = paint(scene, 4, 3);
    nearbyLand.tileModel!.underlayId = 7;
    for (const neighborTexture of [25, 150, 91]) {
        for (const [x, z] of [[2, 2], [1, 2], [2, 1], [2, 3], [3, 2]]) {
            const tile = scene.tiles[0][x][z] = new SceneTile(0, x, z);
            const center = x === 2 && z === 2;
            tile.tileModel = new SceneTileModel(center ? 2 : 1, 0, center ? 25 : neighborTexture,
                x, z, 0, 0, 0, 0, 96, 96, 96, 96, -1, -1, -1, -1, -1, 10000, 0, 0);
            tile.tileModel.overlayId = 6;
        }
        const center = scene.tiles[0][2][2];
        for (const occupied of [false, true]) for (const farOnly of [false, true]) {
            center.locs = occupied ? [{} as typeof center.locs[number]] : [];
            const buffer = new SceneBuffer({} as any, new Map([[25, 4], [150, 5], [91, 6]]), 32, false, true);
            finishBuild(buffer.addTerrainSteps(scene, 1, 3, 4, 1, farOnly));
            finishBuild(buffer.addTerrainGapSteps(scene, 1, 4, farOnly, (x, z) => x === 2 && z === 2, []));
            const [gap] = buffer.drawCommandsLod.filter(command => command.hdTerrainGap);
            assert.equal(gap.elements, 3);
            for (let i = gap.offset / 4; i < gap.offset / 4 + gap.elements; i++) {
                const at = buffer.indices.get(i) * buffer.vertexBuf.stride;
                const word = buffer.vertexBuf.view.getUint32(at + 4, true);
                const shouldFill = !occupied && neighborTexture !== 91;
                assert.equal(word >>> 31, Number(shouldFill), "Only an unobstructed, geometrically matched water opening gets a water face");
                if (shouldFill) assert.equal(word >>> 22 & 511, neighborTexture === 25 ? 4 : 5, "Water uses the material that matches the adjacent triangle");
            }
        }
    }
});

test("compatible water can meet a single authored bank edge without covering dry land", () => {
    const scene = new Scene(4, 6, 6);
    for (const [x, z] of [[2, 2], [2, 1], [2, 3], [3, 2]]) {
        const tile = scene.tiles[0][x][z] = new SceneTile(0, x, z);
        const center = x === 2 && z === 2;
        tile.tileModel = new SceneTileModel(center ? 4 : 1, center ? 1 : 0, center ? 25 : 150,
            x, z, 0, 0, 0, 0, 96, 96, 96, 96, -1, -1, -1, -1, -1, 10000, 0, 0);
        tile.tileModel.overlayId = 6;
    }
    const bank = scene.tiles[0][1][2] = paint(scene, 1, 2);
    bank.tileModel!.underlayId = 7;
    for (const extraBank of [false, true]) {
        if (extraBank) scene.tiles[0][2][1] = paint(scene, 2, 1);
        const buffer = new SceneBuffer({} as any, new Map([[25, 4], [150, 5]]), 32, false, true);
        finishBuild(buffer.addTerrainSteps(scene, 1, 3, 4, 1));
        finishBuild(buffer.addTerrainGapSteps(scene, 1, 4, false, (x, z) => x === 2 && z === 2, []));
        const [gap] = buffer.drawCommandsLod.filter(command => command.hdTerrainGap);
        assert.equal(gap.elements, 6);
        for (let i = gap.offset / 4; i < gap.offset / 4 + gap.elements; i++) {
            const at = buffer.indices.get(i) * buffer.vertexBuf.stride;
            assert.equal(buffer.vertexBuf.view.getUint32(at + 4, true) >>> 31, Number(!extraBank),
                "The missing water can touch one bank edge, but must not cover a corner of dry land");
        }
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
