import assert from "node:assert/strict";
import { test } from "node:test";

import { LocModelType } from "../rs/config/loctype/LocModelType";
import { Model } from "../rs/model/Model";
import { EntityType, calculateEntityTag } from "../rs/scene/entity/EntityTag";
import { Scene } from "../rs/scene/Scene";
import type { SceneTileModel } from "../rs/scene/SceneTileModel";

(globalThis as any).self = globalThis;
const { SceneBuffer } = require("../render/buffer/SceneBuffer");
const { buildTerrainPickData } = require("../render/loader/SdMapDataLoader");
const { getSceneLocs } = require("../render/loc/SceneLocs");
const { TILE_FLAG_BRIDGE, TILE_FLAG_FORCE_LOWEST_PLANE } = require("../game/scene/TileRenderFlags");

// Issue 10932: with Hide roofs on, the mountain tops at 2320,3121 vanished and left their pebbles
// floating. Their ground is on plane 2 with flag 0x8, "visible from below", which OSRS and
// RuneLite's GPU plugin read from the tile's own map plane; terrain only read plane 1's.
const VISIBLE = TILE_FLAG_FORCE_LOWEST_PLANE;

/** A plane's height in the scene, which tells its triangles apart after building. */
const heightOf = (plane: number) => -240 * plane;

function face(x: number, z: number, plane: number): SceneTileModel["faces"][number] {
    const at = (dx: number, dz: number) => ({ x: (x + dx) * 128, y: heightOf(plane), z: (z + dz) * 128, hsl: 100, u: 0, v: 0, textureId: -1 });
    return { isOverlay: false, vertices: [at(0, 0), at(1, 0), at(0, 1)] };
}

/** A scene with one tile per plane at 3,3, each with `flags` for its plane. */
function column(flags: number[], hidden: number[] = []): Scene {
    const scene = new Scene(4, 8, 8);
    for (let plane = 0; plane < 4; plane++) {
        const faces = [face(3, 3, plane)];
        scene.newTileModel(plane, 3, 3, (hidden.includes(plane)
            ? { faces: [], hiddenFaces: faces, shape: 2 } : { faces, hiddenFaces: [], shape: 2 }) as unknown as SceneTileModel);
        scene.tileRenderFlags[plane][3][3] = flags[plane];
    }
    if (flags[1] & TILE_FLAG_BRIDGE) scene.applyBridgeLinks();
    return scene;
}

/** Which map planes each draw level holds, near (`drawCommands`) or far (`drawCommandsLod`). */
function drawnPlanes(scene: Scene, commands: "drawCommands" | "drawCommandsLod"): number[][] {
    const buffer = new SceneBuffer({} as any, new Map(), 128);
    const heights: number[] = [];
    const addVertex = buffer.vertexBuf.addVertex.bind(buffer.vertexBuf);
    buffer.vertexBuf.addVertex = (x: number, y: number, ...rest: unknown[]) => {
        const index = addVertex(x, y, ...rest);
        heights[index] = y;
        return index;
    };
    buffer.addTerrain(scene, 0, 3, 8);
    const levels: number[][] = [[], [], [], []];
    for (const { offset, elements, instances } of buffer[commands]) {
        for (let i = offset / 4; i < offset / 4 + elements; i += 3) levels[instances[0].level].push(heights[buffer.indices.get(i)] / -240 + 0);
    }
    return levels.map((planes) => planes.sort());
}

/** The pick triangles of the tile at 3,3 as [draw level, map plane]. */
function picks(scene: Scene): number[][] {
    const { tileOffsets, planes } = buildTerrainPickData(scene, 0, 3, 8);
    const tile = 3 * 8 + 3;
    return [...planes.slice(tileOffsets[tile], tileOffsets[tile + 1])].map((packed: number) => [packed >> 2, packed & 3]).sort();
}

test("every combination of flags draws each plane once, with the ground when it is visible from below", () => {
    for (let bits = 0; bits < 16; bits++) {
        const visible = (plane: number) => (bits >> plane) & 1 ? VISIBLE : 0;
        for (const bridge of [false, true]) {
            const flags = [0, 1, 2, 3].map((plane) => visible(plane) | (bridge && plane === 1 ? TILE_FLAG_BRIDGE : 0));
            const expected: number[][] = [[], [], [], []];
            for (let plane = 0; plane < 4; plane++) {
                const level = visible(plane) ? 0 : bridge ? Math.max(0, plane - 1) : plane;
                expected[level].push(plane);
            }
            const label = `flags ${flags}`;
            assert.deepEqual(drawnPlanes(column(flags), "drawCommands"), expected, `${label}, near`);
            assert.deepEqual(drawnPlanes(column(flags), "drawCommandsLod"), expected, `${label}, far`);
            assert.deepEqual(picks(column(flags)), expected.flatMap((planes, level) => planes.map((plane) => [level, plane])).sort(),
                `${label}, clicks`);
        }
    }
});

test("an invisible upper floor is clicked from its own plane only", () => {
    // Nothing is drawn there, so a click from the ground must reach the ground.
    for (const plane of [2, 3]) {
        const flags = [0, 0, 0, 0];
        flags[plane] = VISIBLE;
        const upper = picks(column(flags, [plane])).filter(([, at]) => at === plane);
        assert.deepEqual(upper, [[plane, plane]]);
        // On a bridge the same floor is one level down, where whoever stands on it is too.
        flags[1] = TILE_FLAG_BRIDGE;
        assert.deepEqual(picks(column(flags, [plane])).filter(([, at]) => at === plane), [[plane - 1, plane]]);
    }
    assert.deepEqual(picks(column([0, VISIBLE, 0, 0], [1])).filter(([, at]) => at === 1), []);
});

/** The plane each map plane's piece of scenery is hidden from, for one piece per plane at 3,3. */
function sceneryPlanes(flags: number[], type: LocModelType): number[] {
    const scene = new Scene(4, 8, 8);
    for (let plane = 0; plane < 4; plane++) {
        scene.tileRenderFlags[plane][3][3] = flags[plane];
        scene.newLoc(plane, 3, 3, 0, 1, 1, Object.create(Model.prototype), 0,
            calculateEntityTag(3, 3, EntityType.LOC, true, plane), type);
    }
    if (flags[1] & TILE_FLAG_BRIDGE) scene.applyBridgeLinks();
    const loader = { load: () => ({ contourGroundType: 0, isInteractive: 0 }) } as any;
    const planes: number[] = [];
    for (const loc of getSceneLocs(loader, scene, 0, 3, 8, 0).locs) {
        assert.equal(planes[loc.interactId], undefined, "drawn once");
        planes[loc.interactId] = loc.planeCullLevel;
    }
    return planes;
}

test("scenery and roofs that show from below are never hidden; the rest hide as before", () => {
    for (let bits = 0; bits < 16; bits++) {
        const visible = (plane: number) => (bits >> plane) & 1;
        for (const bridge of [false, true]) {
            const flags = [0, 1, 2, 3].map((plane) => (visible(plane) ? VISIBLE : 0) | (bridge && plane === 1 ? TILE_FLAG_BRIDGE : 0));
            const scenery = [0, 1, 2, 3].map((plane) => visible(plane) ? 0 : bridge ? Math.max(0, plane - 1) : plane);
            assert.deepEqual(sceneryPlanes(flags, LocModelType.NORMAL), scenery, `flags ${flags}, scenery`);
            // Ours: a roof on the two lowest planes hides one plane higher, and a bridge does not lower it.
            const roofs = [0, 1, 2, 3].map((plane) => visible(plane) && plane > 0 ? 0 : plane <= 1 ? plane + 1 : plane);
            assert.deepEqual(sceneryPlanes(flags, LocModelType.ROOF_SLOPED), roofs, `flags ${flags}, roofs`);
        }
    }
});
