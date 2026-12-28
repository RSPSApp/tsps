import assert from "node:assert/strict";

import type { SceneModel } from "../render/buffer/SceneBuffer";
import { fitFloorDecoration } from "../render/loc/FloorDecorationFit";
import { getSceneLocs } from "../render/loc/SceneLocs";
import { CacheSystem } from "../rs/cache/CacheSystem";
import { getCacheLoaderFactory } from "../rs/cache/loader/CacheLoaderFactory";
import { LocModelLoader } from "../rs/config/loctype/LocModelLoader";
import { LocLoadType, SceneBuilder } from "../rs/scene/SceneBuilder";
import { getIdFromTag } from "../rs/scene/entity/EntityTag";
import { loadCache, loadCacheInfos, loadCacheList } from "../scripts/cache/load-util";

// The OSRS client paints a floor decoration over its tile's ground. With a depth buffer, ground
// folded along the other diagonal came through the patterned floor of the Stronghold of Security.
const info = loadCacheList(loadCacheInfos()).latest;
const cache = loadCache(info);
const factory: any = getCacheLoaderFactory(info, CacheSystem.fromFiles(info, cache.files));
const locTypeLoader = factory.getLocTypeLoader();
const locModelLoader = new LocModelLoader(locTypeLoader, factory.getModelLoader(), factory.getTextureLoader(),
    factory.getSeqTypeLoader(), factory.getSeqFrameLoader(), factory.getSkeletalSeqLoader());
const builder = new SceneBuilder(info, factory.getMapFileLoader(), factory.getUnderlayTypeLoader(),
    factory.getOverlayTypeLoader(), locTypeLoader, locModelLoader, cache.xteas);
const border = 6;

/** How far the tile's drawn ground lies over a decoration's floor-level faces, sampled across them. */
function coveredBy(scene: any, { model, sceneX, sceneZ, sceneHeight, level }: SceneModel): number {
    const x = sceneX + border * 128, z = sceneZ + border * 128;
    const heights = model.contourVerticesY ?? model.verticesY;
    const ground = scene.tiles[level][x >> 7][z >> 7].tileModel.faces;
    let most = 0;
    for (let face = 0; face < model.faceCount; face++) {
        const corners = [model.indices1[face], model.indices2[face], model.indices3[face]];
        if (corners.some((v) => Math.abs(model.verticesY[v]) > 4)) continue;
        for (let i = 0; i <= 8; i++) for (let j = 0; i + j <= 8; j++) {
            const share = [i / 8, j / 8, (8 - i - j) / 8];
            const at = (values: ArrayLike<number>) => corners.reduce((sum, v, corner) => sum + values[v] * share[corner], 0);
            const px = x + at(model.verticesX), pz = z + at(model.verticesZ);
            for (const { vertices: [a, b, c] } of ground) {
                const area = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
                const wa = ((b.z - c.z) * (px - c.x) + (c.x - b.x) * (pz - c.z)) / area;
                const wb = ((c.z - a.z) * (px - c.x) + (a.x - c.x) * (pz - c.z)) / area;
                if (wa < 0 || wb < 0 || wa + wb > 1) continue;
                most = Math.max(most, sceneHeight + at(heights) - (wa * a.y + wb * b.y + (1 - wa - wb) * c.y));
            }
        }
    }
    return most;
}

const mapX = 29, mapY = 81;
const scene = builder.buildScene(mapX * 64 - border, mapY * 64 - border, 76, 76, true, LocLoadType.MODELS);
const STRONGHOLD_FLOOR = 20655;
const floors = getSceneLocs(locTypeLoader, scene, border, 3).locs.filter((loc) => loc.interactId === STRONGHOLD_FLOOR);
assert.ok(floors.length > 100, "the room's floor is laid");
for (const floor of floors) {
    const x = (floor.sceneX >> 7) + mapX * 64, y = (floor.sceneZ >> 7) + mapY * 64;
    assert.ok(coveredBy(scene, floor) <= 0.25, `the ground shows through the floor at ${x},${y},${floor.level}`);
}

// (1859, 5243): the ground's fold lay 1.5 units over the map's own model.
const tile = scene.tiles[0][1859 - mapX * 64 + border][5243 - mapY * 64 + border];
const placed = tile.floorDecoration!;
const own = placed.entity as any;
const before = JSON.stringify([...own.contourVerticesY]);
const fitted = fitFloorDecoration(own, placed.x, placed.y, placed.height, tile.tileModel);
assert.notEqual(fitted, own);
assert.equal(JSON.stringify([...own.contourVerticesY]), before, "the scene's model is left alone");
assert.ok(coveredBy(scene, { model: own, sceneX: placed.x - border * 128, sceneZ: placed.y - border * 128, sceneHeight: placed.height, level: 0 } as any) > 1,
    "the unfitted model is covered, so this tile tests the fit");

// Cutting keeps the floor whole, wound the same way, and coloured as it was.
const area = (model: any) => {
    let sum = 0;
    for (let face = 0; face < model.faceCount; face++) {
        const [a, b, c] = [model.indices1[face], model.indices2[face], model.indices3[face]];
        sum += (model.verticesX[b] - model.verticesX[a]) * (model.verticesZ[c] - model.verticesZ[a]) -
            (model.verticesZ[b] - model.verticesZ[a]) * (model.verticesX[c] - model.verticesX[a]);
    }
    return sum;
};
assert.ok(Math.abs(area(fitted) - area(own)) <= Math.abs(area(own)) * 0.01, "the same area is laid");

// Every corner of every floor in the room is lit between the colours its own face had. The low 16
// bits are the drawn HSL, so blending the whole number showed as rainbow stripes.
let cutFaces = 0;
const hslRange = (model: any) => {
    const drawn = [model.faceColors1, model.faceColors2, model.faceColors3].flatMap((values) => [...values] as number[]).map((color) => color & 0xffff);
    return [Math.min(...drawn), Math.max(...drawn)];
};
for (let x = border; x < border + 64; x++) for (let y = border; y < border + 64; y++) {
    const { floorDecoration, tileModel } = scene.tiles[0][x][y] ?? {};
    if (!floorDecoration || getIdFromTag(floorDecoration.tag) !== STRONGHOLD_FLOOR) continue;
    const source = floorDecoration.entity as any;
    const result = fitFloorDecoration(source, floorDecoration.x, floorDecoration.y, floorDecoration.height, tileModel);
    cutFaces += result.faceCount - source.faceCount;
    const [low, high] = hslRange(source), [fittedLow, fittedHigh] = hslRange(result);
    assert.ok(fittedLow >= low && fittedHigh <= high, `the floor at ${x},${y} keeps its colours`);
}
assert.ok(cutFaces > 0, "some of the floor is cut, so the colours are tested");
for (const values of [fitted.indices2, fitted.indices3, fitted.faceColors1, fitted.faceColors2, fitted.faceColors3, fitted.faceColors])
    assert.equal(values.length, fitted.faceCount);
assert.ok([...fitted.indices1, ...fitted.indices2, ...fitted.indices3].every((v) => v < fitted.verticesCount));

// A flat tile's decoration, and one over no drawn ground, stay the map's own model.
const flat = scene.tiles[0][1860 - mapX * 64 + border][5243 - mapY * 64 + border];
const flatLoc = flat.floorDecoration!;
assert.equal(fitFloorDecoration(flatLoc.entity as any, flatLoc.x, flatLoc.y, flatLoc.height, flat.tileModel), flatLoc.entity);
assert.equal(fitFloorDecoration(own, placed.x, placed.y, placed.height, undefined), own);
console.log("Floor decoration fit regression passed");
