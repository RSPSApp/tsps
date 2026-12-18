import assert from "node:assert/strict";
import { test } from "node:test";

import { packTemplateChunk } from "../common/instance/InstanceTypes";
import type { CacheInfo } from "../rs/cache/CacheInfo";
import { DatTypeLoader } from "../rs/config/TypeLoader";
import { OverlayFloorType } from "../rs/config/floortype/OverlayFloorType";
import { UnderlayFloorType } from "../rs/config/floortype/UnderlayFloorType";
import type { LocModelLoader } from "../rs/config/loctype/LocModelLoader";
import { LocModelType } from "../rs/config/loctype/LocModelType";
import { LocType } from "../rs/config/loctype/LocType";
import type { MapFileLoader } from "../rs/map/MapFileLoader";
import { Model } from "../rs/model/Model";
import { ModelData } from "../rs/model/ModelData";
import { Scene } from "../rs/scene/Scene";
import { LocLoadType, SceneBuilder } from "../rs/scene/SceneBuilder";
import { Entity } from "../rs/scene/entity/Entity";
import type { SceneTileModel } from "../rs/scene/SceneTileModel";
import type { TerrainAppearanceProvider, TerrainPaint } from "../rs/scene/TerrainAppearance";
import type { TextureLoader } from "../rs/texture/TextureLoader";

const cacheInfo: CacheInfo = { name: "terrain-test", game: "oldschool", environment: "local", revision: 242, timestamp: "", size: 0 };
const mapX = 50, mapY = 50, sourcePlane = 1;
const tileIndex = (x: number, y: number) => (sourcePlane * 64 + x) * 64 + y;
const painted = tileIndex(26, 28);
const edited = tileIndex(27, 28);
const missingFloor = tileIndex(29, 28);
const cutoutFloor = tileIndex(28, 30);
const solidFloor = tileIndex(26, 26);
const removedFloor = tileIndex(27, 26);
const partialCover = tileIndex(25, 26);
const partialOpening = tileIndex(28, 29);
const blockedGroundCleared = 24 * 64 + 27;
const blockedGroundFilled = 24 * 64 + 28;

function makeTerrain(): Int8Array {
    const bytes: number[] = [];
    for (let index = 0; index < 4 * 64 * 64; index++) {
        const plane = index >> 12;
        if (plane > sourcePlane) {
            bytes.push(0, 0);
            continue;
        }
        if (index !== missingFloor && index !== partialOpening && index !== blockedGroundFilled) bytes.push(0, 82); // Underlay reference 1.
        if (index === painted || index === edited) bytes.push(0, 3, 0, 1); // Overlay reference 1, rotation 1.
        if (index === partialOpening) bytes.push(0, 7, 0, 2); // Shaped overlay with no underlay.
        if (index === cutoutFloor) bytes.push(0, 2, 0, 3); // Full magenta cutout.
        if (index === painted || index === solidFloor) bytes.push(0, 50); // Blocked by floor.
        if (index === blockedGroundCleared || index === blockedGroundFilled) bytes.push(0, 50);
        if (index === removedFloor) bytes.push(0, 65); // Roof visibility without a collision block.
        bytes.push(0, 1, plane === 0 ? 9 : 13);
    }
    return Int8Array.from(bytes);
}

function makeOverlay(id: number, rgb: number, textureId = -1): OverlayFloorType {
    const overlay = new OverlayFloorType(id, cacheInfo);
    overlay.primaryRgb = rgb;
    overlay.textureId = textureId;
    if (textureId >= 0) overlay.visualTexture = { id: textureId, size: 128 };
    overlay.post();
    return overlay;
}

function fixture() {
    const data = makeTerrain();
    const baseUnderlay = new UnderlayFloorType(0, cacheInfo);
    baseUnderlay.rgbColor = 0x475242;
    baseUnderlay.post();
    const nativeUnderlay = new UnderlayFloorType(21, cacheInfo);
    nativeUnderlay.rgbColor = 0x6b705d;
    nativeUnderlay.textureId = 100;
    nativeUnderlay.visualTexture = { id: 100, size: 128 };
    nativeUnderlay.post();
    const cutout = makeOverlay(2, 0xff00ff);
    const paint: TerrainPaint = { underlay: nativeUnderlay, overlay: makeOverlay(20, 0x4b575c, 101), shape: 3, rotation: 3 };
    const replacements = new Map<number, TerrainPaint>([
        [painted, paint], [edited, paint], [missingFloor, paint], [cutoutFloor, paint], [partialOpening, paint],
        [solidFloor, { underlay: nativeUnderlay, overlay: cutout, shape: 0, rotation: 0 }],
        [removedFloor, { shape: 0, rotation: 0 }],
        [partialCover, { overlay: paint.overlay, shape: 1, rotation: 0 }],
        [blockedGroundCleared, { shape: 0, rotation: 0 }],
        [blockedGroundFilled, { underlay: nativeUnderlay, shape: 0, rotation: 0 }],
    ]);
    const calls: Array<{ x: number; y: number; data: Int8Array; wide: boolean }> = [];
    const originalLocs = Int8Array.of(0);
    let regionReplaced = false;
    const mapFileLoader = {
        getTerrainData: (x: number, y: number) => x === mapX && y === mapY ? data : undefined,
        getLocData: (x: number, y: number) => x === mapX && y === mapY ? originalLocs : undefined,
        hasRegionReplacement: () => regionReplaced,
    } satisfies Pick<MapFileLoader, "getTerrainData" | "getLocData" | "hasRegionReplacement">;
    const textureLoader: Pick<LocModelLoader["textureLoader"], "isSd"> = { isSd: () => false };
    const decoration = new LocType(1, cacheInfo);
    decoration.visualOnly = true;
    decoration.isInteractive = 0;
    decoration.clipType = 0;
    const plainLoc = new LocType(0, cacheInfo);
    const getModel = () => new class extends Entity {}();
    const appearance: TerrainAppearanceProvider = (x, y, current, wide) => {
        calls.push({ x, y, data: current, wide });
        return replacements;
    };
    appearance.titleTopology = () => new Map([[painted, { height: 4, renderFlags: 0 }]]);
    appearance.worldTopology = () => new Map([
        [painted, { height: 4, renderFlags: 0 }],
        [solidFloor, { height: 13, renderFlags: 0 }],
        [removedFloor, { height: 13, renderFlags: 0 }],
        [missingFloor, { height: 13, renderFlags: 0 }],
        [blockedGroundCleared, { height: 9, renderFlags: 1 }],
        [blockedGroundFilled, { height: 9, renderFlags: 1 }],
    ]);
    const builder = new SceneBuilder(cacheInfo, mapFileLoader as unknown as MapFileLoader, new DatTypeLoader([baseUnderlay]),
        new DatTypeLoader([makeOverlay(0, 0x827b53), makeOverlay(1, 0x996342, 77), cutout]), new DatTypeLoader([plainLoc, decoration]),
        { textureLoader, getModel, getModelAnimated: () => undefined } as unknown as LocModelLoader, new Map(), appearance, undefined, (_x, _y, original) => {
            assert.equal(original, originalLocs);
            return [painted, edited, solidFloor, missingFloor].map(position => ({ id: 1, position, rotation: 1 }));
        });
    return { builder, data, calls, replaceRegion: () => { regionReplaced = true; } };
}

function textureIds(model?: SceneTileModel): Set<number> {
    assert.ok(model);
    return new Set(model.faces.flatMap(face => face.vertices.map(vertex => vertex.textureId)));
}

test("regional paint changes drawn materials while preserving edited tiles, holes and collision", () => {
    const { builder, data, calls } = fixture();
    builder.setTerrainOverride(7, 8, sourcePlane, { overlay: 2, shape: 1, rotation: 2 });
    const scene = builder.buildScene(mapX * 64 + 20, mapY * 64 + 20, 20, 16, false, LocLoadType.NO_MODELS);
    assert.equal(calls.length, 1);
    assert.deepEqual([calls[0].x, calls[0].y, calls[0].wide], [mapX, mapY, true]);
    assert.equal(calls[0].data, data);

    const model = scene.tiles[sourcePlane][6][8]?.tileModel;
    assert.equal(model?.shape, 4);
    assert.equal(model.rotation, 3);
    assert.deepEqual(textureIds(model), new Set([100, 101]));
    assert.equal(scene.tileOverlays[sourcePlane][6][8], 1);
    assert.equal(scene.tileRotations[sourcePlane][6][8], 1);
    assert.equal(scene.tileHeights[sourcePlane][6][8], -176);
    assert.equal(model.faces.flatMap(face => face.vertices).find(v => v.x === 6 * 128 && v.z === 8 * 128)?.y, -176);
    assert.ok(scene.collisionMaps[sourcePlane].hasFlag(6, 8, 0x200000));

    const editedModel = scene.tiles[sourcePlane][7][8]?.tileModel;
    assert.equal(editedModel?.shape, 2);
    assert.equal(editedModel.rotation, 2);
    assert.deepEqual(textureIds(editedModel), new Set([-1, 77]));

    for (const [x, y] of [[9, 8], [8, 10]]) {
        const hole = scene.tiles[sourcePlane][x][y]?.tileModel;
        assert.ok(hole?.floorHoleBottomY !== undefined);
        assert.deepEqual(textureIds(hole), new Set([-1]));
    }
    const solid = scene.tiles[sourcePlane][6][6]?.tileModel;
    assert.equal(solid?.shape, 0);
    assert.deepEqual(textureIds(solid), new Set([-1]));
    assert.ok(scene.collisionMaps[sourcePlane].hasFlag(6, 6, 0x200000));
    assert.ok(scene.tiles[sourcePlane][7][6]?.tileModel);
    const partial = scene.tiles[sourcePlane][5][6]?.tileModel;
    assert.equal(partial?.shape, 2);
    assert.deepEqual(textureIds(partial), new Set([-1, 101]));
    assert.ok(partial.faces.some(face => !face.isOverlay));
    assert.equal(partial.hiddenFaces.length, 0);
});

test("instance paint follows its source plane, rotated tile destination and overlay rotation", () => {
    const { builder, calls } = fixture();
    const templates = Array.from({ length: 4 }, () => Array.from({ length: 13 }, () => Array(13).fill(-1)));
    templates[0][2][3] = packTemplateChunk(sourcePlane, mapX * 8 + 3, mapY * 8 + 3, 1);
    const scene = builder.buildInstanceScene(templates, 0, 0, 104, 104, false, LocLoadType.NO_MODELS);
    assert.equal(calls.length, 1);
    // Source tile (2, 4) rotates to local (4, 5) in destination chunk (2, 3).
    const model = scene.tiles[0][20][29]?.tileModel;
    assert.equal(model?.shape, 4);
    assert.equal(model.rotation, 0);
    assert.deepEqual(textureIds(model), new Set([100, 101]));
    assert.equal(scene.tileRotations[0][20][29], 2);
    assert.equal(scene.tileHeights[0][20][29], -104);
    assert.ok(scene.collisionMaps[0].hasFlag(20, 29, 0x200000));
    assert.deepEqual(textureIds(scene.tiles[0][18][28]?.tileModel), new Set([-1]));
    assert.ok(scene.tiles[0][20][26]?.tileModel?.floorHoleBottomY !== undefined);
});

test("live decorations are render-only and yield to authoritative floors, edits and replacement regions", () => {
    const { builder, replaceRegion } = fixture();
    builder.setLocSpawn(7, 8, sourcePlane, 0, LocModelType.FLOOR_DECORATION, 0);
    builder.setTerrainOverride(6, 6, sourcePlane, { underlay: 1 });
    const build = (scenery?: "decorations") => {
        const steps = builder.buildSceneSteps(mapX * 64 + 20, mapY * 64 + 20, 20, 16, false, LocLoadType.MODELS, scenery);
        let step = steps.next();
        while (!step.done) step = steps.next();
        return step.value;
    };

    const base = build();
    const scene = build("decorations");
    const tile = scene.tiles[sourcePlane][6][8];
    assert.ok(tile.visualFloorDecoration);
    assert.equal(scene.getFloorDecorationTag(sourcePlane, 6, 8), 0n);
    assert.equal(scene.collisionMaps[sourcePlane].getFlag(6, 8), base.collisionMaps[sourcePlane].getFlag(6, 8));
    assert.equal(scene.tiles[sourcePlane][7][8].renderFloorDecoration, scene.tiles[sourcePlane][7][8].floorDecoration);
    assert.equal(scene.tiles[sourcePlane][7][8].visualFloorDecoration, undefined);
    assert.equal(scene.tiles[sourcePlane][6][6].visualFloorDecoration, undefined);
    assert.equal(scene.tiles[sourcePlane][9][8].visualFloorDecoration, undefined);

    builder.addLocToBuiltScene(scene, sourcePlane, 6, 8, 0, LocModelType.FLOOR_DECORATION, 0, LocLoadType.MODELS);
    assert.ok(scene.getFloorDecorationTag(sourcePlane, 6, 8));
    assert.equal(tile.renderFloorDecoration, tile.floorDecoration);
    replaceRegion();
    assert.equal(build("decorations").tiles[sourcePlane][6][8].visualFloorDecoration, undefined);
});

test("floor decoration normals only merge between matching owners", () => {
    function triangle(offsetX: number): ModelData {
        const mesh = new ModelData();
        mesh.verticesCount = mesh.usedVertexCount = 3;
        mesh.verticesX = Int32Array.of(offsetX, offsetX, offsetX + 24);
        mesh.verticesY = Int32Array.of(0, 0, 0);
        mesh.verticesZ = Int32Array.of(0, 24, 0);
        mesh.faceCount = 1;
        mesh.indices1 = Int32Array.of(0);
        mesh.indices2 = Int32Array.of(1);
        mesh.indices3 = Int32Array.of(2);
        mesh.faceColors = Uint16Array.of(3400);
        mesh.ambient = 64;
        mesh.contrast = 768;
        return mesh;
    }

    const textureLoader = {} as TextureLoader; // The fixture has no textured faces.
    for (const [leftCosmetic, rightCosmetic] of [[false, true], [true, false], [false, false], [true, true]]) {
        const scene = new Scene(4, 16, 16);
        // The triangles coincide after translating the right tile by 128 units.
        scene.newFloorDecoration(0, 5, 5, 0, triangle(128), 0n, 0, leftCosmetic);
        scene.newFloorDecoration(0, 6, 5, 0, triangle(0), 0n, 0, rightCosmetic);
        scene.light(textureLoader, -50, -10, -50);

        for (const x of [5, 6]) {
            const model = scene.tiles[0][x][5].renderFloorDecoration?.entity;
            assert.ok(model instanceof Model);
            assert.equal(model.faceColors3[0] === -2, leftCosmetic === rightCosmetic,
                `seam visibility for cosmetic flags ${leftCosmetic}, ${rightCosmetic} on tile ${x}`);
        }
    }
});

test("title scenery uses authored heights, flags and floor coverage", () => {
    const { builder, replaceRegion } = fixture();
    builder.setLocSpawn(6, 8, sourcePlane, 0, LocModelType.FLOOR_DECORATION, 0);
    const buildTitle = () => {
        const steps = builder.buildSceneSteps(mapX * 64 + 20, mapY * 64 + 20, 20, 16, false, LocLoadType.MODELS, "title");
        let step = steps.next();
        while (!step.done) step = steps.next();
        return step.value;
    };
    const scene = buildTitle();
    assert.equal(scene.tileHeights[sourcePlane][6][8], -104);
    assert.equal(scene.tileHeights[sourcePlane + 1][6][8], -344, "unchanged upper planes follow the authored plane below");
    assert.equal(scene.tileRenderFlags[sourcePlane][6][8], 0);
    assert.equal(scene.tiles[sourcePlane][6][8].floorDecoration?.height, -158, "the placement samples all four floor corners");
    for (const [x, y] of [[9, 8], [8, 10]]) {
        const model = scene.tiles[sourcePlane][x][y]?.tileModel;
        assert.deepEqual(textureIds(model), new Set([100, 101]));
        assert.equal(model?.floorHoleBottomY, undefined);
    }
    assert.equal(scene.tiles[sourcePlane][6][6]?.tileModel, undefined, "the authored cutout opens the solid floor");
    assert.equal(scene.tiles[sourcePlane][7][6]?.tileModel, undefined, "the authored empty tile stays open");
    replaceRegion();
    const replacement = buildTitle();
    assert.equal(replacement.tileHeights[sourcePlane][6][8], -176);
    assert.ok(replacement.tiles[sourcePlane][6][6]?.tileModel);
    assert.ok(replacement.tiles[sourcePlane][9][8]?.tileModel?.floorHoleBottomY !== undefined);
});

test("authored paving does not cover an original opening with below-floor scenery", () => {
    const { builder } = fixture();
    builder.setLocSpawn(8, 10, sourcePlane, 0, LocModelType.FLOOR_DECORATION, 0);
    builder.setLocSpawn(8, 9, sourcePlane, 0, LocModelType.FLOOR_DECORATION, 0);
    const steps = builder.buildSceneSteps(mapX * 64 + 20, mapY * 64 + 20, 20, 16, false, LocLoadType.MODELS, "title");
    let step = steps.next();
    while (!step.done) step = steps.next();
    const scene = step.value;
    assert.ok(scene.tiles[sourcePlane][8][10]?.floorDecoration, "the source opening contains scenery");
    assert.equal(scene.tiles[sourcePlane][8][10]?.tileModel?.faces.length ?? 0, 0,
        "an authored overlay must leave the scenery below the opening visible");
    const partial = scene.tiles[sourcePlane][8][9]?.tileModel;
    assert.equal(partial?.shape, 2, "the active paving mask keeps its original shape");
    assert.equal(partial.rotation, 1);
    assert.deepEqual(textureIds(partial), new Set([101]), "the remaining paving uses the authored material");
    assert.deepEqual(textureIds(scene.tiles[sourcePlane][9][8]?.tileModel), new Set([100, 101]),
        "the same paint still fills an empty tile with no scenery beneath it");
});

test("live terrain uses authored roof heights and coverage while retaining gameplay floors and collision", () => {
    const { builder, replaceRegion } = fixture();
    const build = () => {
        const steps = builder.buildSceneSteps(mapX * 64 + 20, mapY * 64 + 20, 20, 16, false, LocLoadType.MODELS, "decorations");
        let step = steps.next();
        while (!step.done) step = steps.next();
        return step.value;
    };
    const scene = build();
    assert.equal(scene.tileHeights[sourcePlane][6][8], -104);
    assert.equal(scene.tileHeights[sourcePlane + 1][6][8], -344);
    assert.equal(scene.tileRenderFlags[sourcePlane][6][8], 1);
    assert.ok(scene.collisionMaps[sourcePlane].hasFlag(6, 6, 0x200000));
    assert.equal(scene.tiles[sourcePlane][6][6]?.tileModel, undefined, "an authored blocked roof keeps its opening");
    assert.ok(scene.tiles[sourcePlane][7][6]?.tileModel, "the live walkable floor retains its coverage");
    assert.ok(scene.tiles[sourcePlane][9][8]?.tileModel?.floorHoleBottomY !== undefined);
    assert.equal(!!scene.tiles[0][4][7]?.tileModel, false, "the authored cave edge clears blocked stock terrain");
    assert.deepEqual(textureIds(scene.tiles[0][4][8]?.tileModel), new Set([100]));
    for (const y of [7, 8]) assert.ok(scene.collisionMaps[0].hasFlag(4, y, 0x200000));
    builder.setTerrainOverride(6, 8, sourcePlane, { underlay: 1 });
    assert.equal(build().tileHeights[sourcePlane][6][8], -176);
    replaceRegion();
    assert.ok(build().tiles[sourcePlane][6][6]?.tileModel);
});
