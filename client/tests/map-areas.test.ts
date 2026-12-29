import assert from "node:assert/strict";
import { test } from "node:test";
import { mat4, vec3 } from "gl-matrix";

(globalThis as any).self = globalThis;
const { mapAreaAt, mapSquareInArea, visibleMapArea } = require("../render/MapAreas");
const { newDrawRange } = require("../render/DrawRange");
const { drawWithRoofPlaneFilter } = require("../render/render/draw2");
const { pickSceneTerrain } = require("../render/render/terrain/pick");
const { WebGPUMapSquare } = require("../render/webgpu/WebGPUMapSquare");
const { GroundItemMeshes } = require("../render/webgpu/overlays/GroundItemMeshes");
const { SceneRaycaster } = require("../game/scene/SceneRaycaster");
const { Ray } = require("../game/math/Raycast");

// The report: from Lumbridge Castle's cellar, the H.A.M. Hideout one map square west was drawn.
const CELLAR = [3209, 9616], HAM = [3165, 9630], LUMBRIDGE = [3222, 3218];
const everything = { intersectsBox: () => true };

function client(options: { hd?: boolean; gpu?: object; editor?: number } = {}) {
    return {
        editorRenderDistance: options.editor,
        clientPlugins: { hdEnabled: () => !!options.hd, gpuSettings: () => options.gpu },
        camera: { frustum: everything },
    };
}

test("the cellar and the H.A.M. Hideout are separate areas, and the overworld is none of them", () => {
    assert.notEqual(mapAreaAt(...CELLAR), mapAreaAt(...HAM));
    assert.ok(mapAreaAt(...CELLAR) > 0 && mapAreaAt(...HAM) > 0);
    assert.equal(mapAreaAt(...LUMBRIDGE), 0);
    // Either side of the border between them.
    assert.equal(mapAreaAt(3199.9, 9620), mapAreaAt(...HAM));
    assert.equal(mapAreaAt(3200, 9620), mapAreaAt(...CELLAR));
    // No overworld tile is in a listed area: walking the surface never hides anything on it.
    for (let x = 1024; x < 4096; x += 8) for (let y = 2496; y < 4160; y += 8) assert.equal(mapAreaAt(x, y), 0, `${x},${y}`);
});

test("a map square is wholly in, wholly out or split", () => {
    assert.equal(mapSquareInArea(mapAreaAt(...CELLAR), 3200, 9600), 1);
    assert.equal(mapSquareInArea(mapAreaAt(...CELLAR), 3136, 9600), -1);
    assert.equal(mapSquareInArea(0, 3200, 3200), 1);
    assert.equal(mapSquareInArea(mapAreaAt(...CELLAR), 3200, 3200), -1);
    // The body altar's square has a strip that is not the altar's (regions.txt: "C 0 1 6 7").
    assert.equal(mapSquareInArea(mapAreaAt(39 * 64 + 8, 75 * 64 + 8), 39 * 64, 75 * 64), 0);
});

test("the filter is off in instances, in the editor, under 117 HD and with the GPU setting off", () => {
    const host = (options = {}, extra = {}) => ({ playerPosUni: CELLAR, osrsClient: client(options), ...extra });
    const cellar = mapAreaAt(...CELLAR);
    assert.equal(visibleMapArea(host()), cellar, "on without any graphics plugin");
    assert.equal(visibleMapArea(host({ gpu: {} })), cellar, "on for a GPU plugin release without the setting");
    assert.equal(visibleMapArea(host({ gpu: { hideUnrelatedMaps: true } })), cellar);
    assert.equal(visibleMapArea(host({ gpu: { hideUnrelatedMaps: false } })), undefined);
    assert.equal(visibleMapArea(host({ hd: true })), undefined);
    assert.equal(visibleMapArea(host({ editor: 90 })), undefined);
    assert.equal(visibleMapArea(host({}, { instanceActive: true })), undefined);
});

function range(offset: number, x: number, z: number) {
    const r = newDrawRange(offset, 6);
    r.chunk = [x, z];
    r.bounds = [x, -1, z, x + 8, 1, z + 8];
    return r;
}

const mapSquare = (id: number, baseX: number, baseY: number) => ({
    id, getRenderBaseTileX: () => baseX, getRenderBaseTileY: () => baseY,
});

/** The ranges WebGL draws of one map square, for a player at `player`. */
function webglDraws(player: number[], baseX: number, baseY: number, ranges: any[], options = {}, extra: any = {}) {
    let drawn: number[] = [];
    const host = {
        playerPosUni: player, osrsClient: client(options), mapManager: { worldEntityMapIds: new Set(extra.boat ? [1] : []) },
        getRenderCullTile: () => ({ x: player[0], y: player[1] }),
        getFrameRenderDistanceTiles: () => 90, getFrameLodThresholdTiles: () => 88, frameFogEnd: -1, frameFogHeight: 0,
        frameRoofTotalRangeCount: 0, frameRoofFilteredRangeCount: 0, roofFilteredDrawIndices: [],
        draw: (_call: unknown, all: any[], indices?: number[]) => { drawn = indices ? [...indices] : all.map((_, i) => i); },
        ...extra,
    };
    drawWithRoofPlaneFilter(host, {}, ranges, undefined, 3, mapSquare(1, baseX, baseY));
    return drawn;
}

test("WebGL draws only the player's own area", () => {
    const ranges = [range(0, 8, 16), range(24, 40, 24)];
    assert.deepEqual(webglDraws(CELLAR, 3200, 9600, ranges), [0, 1], "the cellar's own square");
    assert.deepEqual(webglDraws(CELLAR, 3136, 9600, ranges), [], "the hideout, seen from the cellar");
    assert.deepEqual(webglDraws(HAM, 3136, 9600, ranges), [0, 1], "the hideout, from inside it");
    assert.deepEqual(webglDraws(HAM, 3200, 9600, ranges), [], "the cellar, seen from the hideout");
    assert.deepEqual(webglDraws(LUMBRIDGE, 3200, 3200, ranges), [0, 1], "the overworld");
    assert.deepEqual(webglDraws(CELLAR, 3136, 9600, ranges, { gpu: { hideUnrelatedMaps: false } }), [0, 1], "switched off");
    assert.deepEqual(webglDraws(CELLAR, 3136, 9600, ranges, {}, { boat: true }), [0, 1], "a boat's deck is never filtered");
    // The body altar's square: chunk row 0 is outside the altar's area.
    const altar = [39 * 64 + 20, 75 * 64 + 20];
    assert.deepEqual(webglDraws(altar, 39 * 64, 75 * 64, [range(0, 16, 0), range(24, 16, 16)]), [1], "a split square, chunk by chunk");
    const unplaced = newDrawRange(48, 6);
    assert.deepEqual(webglDraws(altar, 39 * 64, 75 * 64, [unplaced]), [0], "a range that records no place stays");
});

test("WebGPU draws only the player's own area", () => {
    const device = {
        queue: { writeBuffer() {}, writeTexture() {} },
        createBuffer: () => ({ destroy() {} }), createTexture: () => ({ createView: () => ({}), destroy() {} }),
        createBindGroup: (descriptor: unknown) => descriptor,
    };
    const resources = { depthTextureBindGroup: {}, mapPipeline: () => ({}) };
    const load = (mapX: number, mapY: number, ranges: any[]) => {
        const geometry = {
            vertices: new Uint8Array(48), indices: new Int32Array(256),
            modelTextureData: new Uint16Array(64), modelTextureDataAlpha: new Uint16Array(64),
            modelTextureDataLod: new Uint16Array(64), modelTextureDataLodAlpha: new Uint16Array(64),
            drawRanges: ranges, drawRangesAlpha: [], drawRangesLod: [], drawRangesLodAlpha: [],
        };
        return WebGPUMapSquare.load(device, resources, {
            ...geometry, drawRanges: [], mapX, mapY, borderSize: 0, heightMapSize: 1,
            heightMapTextureData: new Int16Array(4), waterMaskTextureData: new Uint8Array(16),
            doorVertices: new Uint8Array(), doorIndices: new Int32Array(), doorDrawRanges: [], doorDrawRangesAlpha: [],
            tileRenderFlags: [], locsAnimated: [], loc: geometry,
        }, 0, 0);
    };
    const draws = (square: any, player: number[], area?: number) => {
        const first: number[] = [];
        const pass = {
            setPipeline() {}, setVertexBuffer() {}, setIndexBuffer() {}, setBindGroup() {},
            drawIndexed: (_count: number, _instances: number, index: number) => first.push(index),
        };
        square.drawOpaque(pass, 3, { tileX: player[0], tileZ: player[1], distance: 90, lodDistance: 88, camera: everything, area });
        return first;
    };
    const cellar = mapAreaAt(...CELLAR);
    const ranges = () => [range(0, 8, 16), range(48, 40, 24)];
    assert.deepEqual(draws(load(50, 150, ranges()), CELLAR, cellar), [0, 12]);
    assert.deepEqual(draws(load(49, 150, ranges()), CELLAR, cellar), []);
    assert.deepEqual(draws(load(49, 150, ranges()), CELLAR), [0, 12], "no area: everything");
    const altar = [39 * 64 + 20, 75 * 64 + 20];
    assert.deepEqual(draws(load(39, 75, [range(0, 16, 0), range(48, 16, 16)]), altar, mapAreaAt(...altar)), [12]);
    const boat = load(49, 150, ranges());
    boat.setWorldEntityTransform(new Float32Array(16));
    assert.deepEqual(draws(boat, CELLAR, cellar), [0, 12], "a boat's deck is never filtered");
});

test("WebGPU draws only the player's own area's ground items", () => {
    const draws = (mapX: number, mapY: number, ranges: any[], area?: number, boats: number[] = []) => {
        const world = {
            opaquePipeline: "opaque", alphaPipeline: "alpha", sceneBindGroup: {}, mapWorldTextureBindGroup: {},
        };
        const meshes = new GroundItemMeshes({
            world, resources: world, worldEntityOverlays: new Map(),
            osrsClient: { worldViewManager: { isFlattenedMap: () => false } },
            mapManager: { worldEntityMapIds: new Set(boats) },
        }, { queue: { writeBuffer() {} } });
        const id = (mapX << 8) | mapY;
        meshes.maps.set(id, { mapId: id, rangeCount: ranges.length, opaque: { ranges }, alpha: { ranges } });
        const drawn: string[] = [];
        let pipeline = "";
        meshes.drawWorld({
            setPipeline: (next: string) => { pipeline = next; }, setBindGroup() {}, setVertexBuffer() {}, setIndexBuffer() {},
            drawIndexed: (_count: number, _instances: number, index: number) => drawn.push(`${pipeline} ${index}`),
        }, area);
        return drawn;
    };
    const cellar = mapAreaAt(...CELLAR);
    assert.deepEqual(draws(50, 150, [range(0, 8, 16)], cellar), ["opaque 0", "alpha 0"], "the cellar's own item");
    assert.deepEqual(draws(49, 150, [range(0, 40, 24)], cellar), [], "an item in the hideout, seen from the cellar");
    assert.deepEqual(draws(49, 150, [range(0, 40, 24)]), ["opaque 0", "alpha 0"], "no area: everything");
    assert.deepEqual(draws(49, 150, [range(0, 40, 24)], cellar, [(49 << 8) | 150]), ["opaque 0", "alpha 0"], "a boat's deck");
    const altar = mapAreaAt(39 * 64 + 20, 75 * 64 + 20);
    assert.deepEqual(draws(39, 75, [range(0, 16, 0), range(48, 16, 16)], altar), ["opaque 12", "alpha 12"], "a split square");
});

const west = () => new Ray([3208.5, -4, 9620.5], vec3.normalize(vec3.create(), [-1, 0.05, 0]));

test("locs and ground items of a hidden area can't be picked, its actors can", () => {
    const pick = (area: number | undefined, boats: number[] = []) => {
        const maps = [49, 50].map((mapX) => ({
            ...mapSquare((mapX << 8) | 150, mapX * 64, 9600), mapX, mapY: 150, interactionPlane: -1, farOnly: false,
            getRenderBaseWorldX: () => mapX * 64, getRenderBaseWorldY: () => 9600,
            getLocalTileSpan: () => 64, getTileRenderFlag: () => 0, getLocIdsAtLocal: () => [], getLocTypeRotsAtLocal: () => [],
        }));
        const picker = new SceneRaycaster({
            visibleMapCount: 2, visibleMaps: maps, worldEntityMapIds: new Set(boats), getMapForWorldTile: () => undefined,
        }, {
            renderDistance: 90, clientPlugins: { gpuSettings: () => undefined, hdEnabled: () => false },
            groundItems: { getStacksAt: (x: number, y: number) => y === 9620 && (x === 3190 || x === 3204) ? [{ id: 995 }] : [] },
            playerEcs: { size: () => 0, getIndexForServerId: () => undefined }, npcEcs: { queryByMap: () => [] },
            worldViewManager: { isWorldEntityTile: () => false, getWorldView: () => undefined }, camera: { viewMatrix: mat4.create() },
        });
        const actors: number[] = [];
        picker.sampleHeightAt = (x: number) => -4 + (3208.5 - x) * 0.05;
        picker.collectNpcHitsForMap = (map: any) => actors.push(map.mapX);
        picker.mapAreaProvider = () => area;
        const items = picker.raycast(west(), { basePlane: 0, sceneryRange: 50 }).map((hit: any) => hit.tileX);
        return { items, actors };
    };
    assert.deepEqual(pick(undefined), { items: [3204, 3190], actors: [49, 50] });
    assert.deepEqual(pick(mapAreaAt(...CELLAR)), { items: [3204], actors: [49, 50] });
    assert.deepEqual(pick(mapAreaAt(...HAM)).items, [3190]);
    assert.deepEqual(pick(mapAreaAt(...CELLAR), [(49 << 8) | 150]).items, [3204, 3190], "a boat's items stay");
});

test("ground of a hidden area can't be clicked", () => {
    const pick = (area: number | undefined) => {
        // One square whose every tile holds a triangle across the ray, west of the player.
        const offsets = Uint32Array.from({ length: 64 * 64 + 1 }, (_, i) => i);
        const map = {
            ...mapSquare((49 << 8) | 150, 3136, 9600), interactionPlane: -1,
            getRenderBaseWorldX: () => 3136, getRenderBaseWorldY: () => 9600, getLocalTileSpan: () => 64,
            terrainPickTileOffsets: offsets, terrainPickVertices: new Float32Array(9), terrainPickPlanes: new Uint8Array(64 * 64),
        };
        return pickSceneTerrain({
            getPlayerRawPlane: () => 0, getRoofPlaneLimit: () => 3, tmpTerrainEntryPoint: vec3.create(),
            mapManager: { visibleMapCount: 1, visibleMaps: [map], worldEntityMapIds: new Set() },
            sceneRaycaster: { mapAreaProvider: () => area },
            getWorldEntityAdjustedTerrainRay: (ray: unknown) => ray,
            intersectTerrainPickTriangle: () => 12,
        } as any, west(), true);
    };
    assert.ok(pick(undefined));
    assert.ok(pick(mapAreaAt(...HAM)));
    assert.equal(pick(mapAreaAt(...CELLAR)), undefined);
});
