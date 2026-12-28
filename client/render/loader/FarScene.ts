import { Model } from "../../rs/model/Model";
import { Scene } from "../../rs/scene/Scene";
import type { SceneTile } from "../../rs/scene/SceneTile";
import type { SceneTileModel } from "../../rs/scene/SceneTileModel";
import { getBridgeLinkedBelow, isBridgeSurfaceTile, isVisibleFromBelow } from "../../game/scene/BridgeTiles";
import { hdGroundFaceRecipe, type HdGroundBlend } from "../../game/plugins/hd/HdGroundBlend";
import type { SceneBuffer } from "../buffer/SceneBuffer";

export const SCENERY_CHUNK_SIZE = 8;

/** The tile above the ground on scene level `above`, if it draws with the ground and so stays when roofs are hidden. */
export function getForcedGroundTerrainTile(scene: Scene, above: number, x: number, y: number): SceneTile | undefined {
    const tile = above > 0 ? scene.tiles[above][x][y] : undefined;
    if (tile && isVisibleFromBelow(scene, tile, x, y)) return tile;
}

function hasForcedGround(scene: Scene, x: number, y: number): boolean {
    for (let above = 1; above < scene.levels; above++) {
        if (getForcedGroundTerrainTile(scene, above, x, y)) return true;
    }
    return false;
}

export function getRenderableTerrainTile(scene: Scene, level: number, x: number, y: number, maxLevel: number) {
    const tile = scene.tiles[level][x][y];
    if (level > 0 && tile && isVisibleFromBelow(scene, tile, x, y)) return;
    if (tile && !tile.skipRender && scene.isPlayerLevel(level, x, y, maxLevel)) return tile;
}

export function addTerrainCell(buffer: SceneBuffer, scene: Scene, level: number, x: number, y: number, maxLevel: number, offset: number,
    blend?: HdGroundBlend): void {
    if (level === 0) {
        for (let above = scene.levels - 1; above > 0; above--) {
            const forcedGround = getForcedGroundTerrainTile(scene, above, x, y);
            if (forcedGround) buffer.addTerrainTile(forcedGround, offset, offset, blend, level);
        }
    }
    const tile = getRenderableTerrainTile(scene, level, x, y, maxLevel);
    if (!tile) return;
    buffer.addTerrainTile(tile, offset, offset, blend, level);
    if (level === 0) {
        const linked = getBridgeLinkedBelow(tile);
        if (linked) buffer.addTerrainTile(linked, offset, offset, blend, level);
    }
}

/** Half-resolution interiors; keep edges exact wherever the adjacent patch stays detailed. */
export function addFarTerrainChunk(buffer: SceneBuffer, scene: Scene, level: number, startX: number, startY: number, endX: number, endY: number,
    maxLevel: number, offset: number, blend?: HdGroundBlend): void {
    const simplePatches = new Map<number, boolean>();
    const isSimplePatch = (x: number, y: number): boolean => {
        if (x < startX || y < startY || x + 2 > endX || y + 2 > endY) return false;
        const key = x * scene.sizeY + y;
        const cached = simplePatches.get(key);
        if (cached !== undefined) return cached;
        const tiles = [scene.tiles[level][x]?.[y], scene.tiles[level][x + 1]?.[y],
            scene.tiles[level][x]?.[y + 1], scene.tiles[level][x + 1]?.[y + 1]];
        const first = tiles[0]?.tileModel;
        const recipe = blend && first ? hdGroundFaceRecipe(first, first.faces[0]?.isOverlay ?? false) : 0;
        const hueSat = (first?.faces[0]?.vertices[0]?.hsl ?? -1) >> 7;
        const heights = scene.tileHeights[level];
        const smooth = x + 2 <= endX && y + 2 <= endY &&
            Math.abs(heights[x + 1][y] - (heights[x][y] + heights[x + 2][y]) / 2) <= 16 &&
            Math.abs(heights[x + 1][y + 2] - (heights[x][y + 2] + heights[x + 2][y + 2]) / 2) <= 16 &&
            Math.abs(heights[x][y + 1] - (heights[x][y] + heights[x][y + 2]) / 2) <= 16 &&
            Math.abs(heights[x + 2][y + 1] - (heights[x + 2][y] + heights[x + 2][y + 2]) / 2) <= 16;
        const simple = !!(smooth && first && tiles.every((tile, i) => {
            const tx = x + (i & 1), ty = y + (i >> 1), model = tile?.tileModel;
            return tile && !tile.skipRender && !isBridgeSurfaceTile(tile) && !getBridgeLinkedBelow(tile) &&
                // Keep the ground profile under scenery: its mesh was fitted to the original terrain.
                !tile.floorDecoration && !tile.wall && !tile.wallDecoration && tile.locs.length === 0 &&
                getRenderableTerrainTile(scene, level, tx, ty, maxLevel) === tile && !(level === 0 && hasForcedGround(scene, tx, ty)) &&
                model && model.shape <= 1 && model.faces.length === 2 && model.underlayId === first.underlayId &&
                model.overlayId === first.overlayId && model.faces.every(face =>
                    face.isOverlay === first.faces[0].isOverlay && !blend?.edgeSplit(tile, level, face.vertices, recipe) &&
                    face.vertices.every(v => v.textureId === -1 && v.hsl >= 0 &&
                        // The per-pixel palette lookup interpolates the packed HSL, so a fan whose
                        // corners come from tiles of different hues would sweep whole palette rows.
                        (blend || v.hsl >> 7 === hueSat) &&
                        // Preserve exact path transitions when a neighbouring overlay donates to this patch.
                        (!blend || blend.recipeAt(tile, level, v, recipe) === recipe)));
        }));
        simplePatches.set(key, simple);
        return simple;
    };
    for (let x = startX; x < endX; x += 2) for (let y = startY; y < endY; y += 2) {
        if (!isSimplePatch(x, y)) {
            for (let dx = 0; dx < 2 && x + dx < endX; dx++) for (let dy = 0; dy < 2 && y + dy < endY; dy++)
                addTerrainCell(buffer, scene, level, x + dx, y + dy, maxLevel, offset, blend);
            continue;
        }
        const tiles = [scene.tiles[level][x][y], scene.tiles[level][x + 1][y],
            scene.tiles[level][x][y + 1], scene.tiles[level][x + 1][y + 1]];
        const first = tiles[0]!.tileModel!;
        type Vertex = SceneTileModel["faces"][number]["vertices"][number];
        const sample = (px: number, py: number): Vertex => {
            const tile = tiles[Math.min(py, 1) * 2 + Math.min(px, 1)]!;
            return tile.tileModel!.faces.flatMap(face => face.vertices).find(v => v.x === (x + px) * 128 && v.z === (y + py) * 128)!;
        };
        const recipe = hdGroundFaceRecipe(first, first.faces[0].isOverlay);
        const ring = [sample(0, 0)];
        if (!isSimplePatch(x, y - 2)) ring.push(sample(1, 0));
        ring.push(sample(2, 0));
        if (!isSimplePatch(x + 2, y)) ring.push(sample(2, 1));
        ring.push(sample(2, 2));
        if (!isSimplePatch(x, y + 2)) ring.push(sample(1, 2));
        ring.push(sample(0, 2));
        if (!isSimplePatch(x - 2, y)) ring.push(sample(0, 1));
        const center = sample(1, 1);
        if (blend) {
            for (let i = 0; i < ring.length; i++) {
                buffer.addTerrainTriangle(tiles[0]!, [center, ring[i], ring[(i + 1) % ring.length]], recipe, offset, offset, blend, level);
            }
        } else {
            // Preserve the compact renderer's existing vertex ordering and UV metadata.
            const vertex = (v: Vertex) => buffer.vertexBuf.addVertex(v.x + offset, v.y, v.z + offset, v.hsl, 255, -recipe / 64, 0, -1);
            const indices = ring.map(vertex), centerIndex = vertex(center);
            for (let i = 0; i < indices.length; i++) buffer.indices.push3(centerIndex, indices[i], indices[(i + 1) % indices.length]);
        }
    }
}

function isClosedMesh(model: Model): boolean {
    // Weld by position for this check; cache meshes may split a shared vertex for colour/UVs.
    // Integer ids and one sorted edge array instead of "x:y:z" strings per vertex and edge: those
    // strings were a large share of the garbage a map square's build made.
    const xs = model.verticesX, ys = model.verticesY, zs = model.verticesZ;
    const order = new Int32Array(model.verticesCount);
    for (let i = 0; i < order.length; i++) order[i] = i;
    order.sort((a, b) => xs[a] - xs[b] || ys[a] - ys[b] || zs[a] - zs[b]);
    const ids = new Int32Array(order.length);
    let unique = 0;
    for (let k = 0; k < order.length; k++) {
        const v = order[k], p = order[k - 1];
        if (k > 0 && (xs[v] !== xs[p] || ys[v] !== ys[p] || zs[v] !== zs[p])) unique++;
        ids[v] = unique;
    }
    unique++;
    const edges = new Float64Array(model.faceCount * 3);
    let count = 0;
    const edge = (a: number, b: number) => {
        if (a !== b) edges[count++] = a < b ? a * unique + b : b * unique + a;
    };
    for (let f = 0; f < model.faceCount; f++) {
        if (model.faceColors3[f] === -2) continue;
        const a = ids[model.indices1[f]], b = ids[model.indices2[f]], c = ids[model.indices3[f]];
        edge(a, b);
        edge(b, c);
        edge(c, a);
    }
    if (count === 0) return false;
    // Closed: every edge is shared by exactly two faces.
    const sorted = edges.subarray(0, count).sort();
    for (let i = 0; i < count;) {
        let j = i + 1;
        while (j < count && sorted[j] === sorted[i]) j++;
        if (j - i !== 2) return false;
        i = j;
    }
    return true;
}

/** Only cluster closed, un-contoured props. Open scenery often stitches to another model. */
export function simplifyFarModel(model: Model): Model {
    if (model.contourVerticesY || model.faceCount < 4 || !isClosedMesh(model)) return model;
    model.calculateBounds();
    const result = Object.assign(new Model(), model);
    result.verticesX = model.verticesX.slice();
    result.verticesY = model.verticesY.slice();
    result.verticesZ = model.verticesZ.slice();
    const groups = new Map<string, number[]>();
    for (let i = 0; i < model.verticesCount; i++) {
        // Closed architectural pieces can also meet at their outer planes.
        if (model.verticesX[i] === model.minX || model.verticesX[i] === model.maxX ||
            model.verticesY[i] === model.minY || model.verticesY[i] === model.maxY ||
            model.verticesZ[i] === model.minZ || model.verticesZ[i] === model.maxZ) continue;
        const key = `${Math.floor(model.verticesX[i] / 32)}:${Math.floor(model.verticesY[i] / 32)}:${Math.floor(model.verticesZ[i] / 32)}`;
        const group = groups.get(key);
        if (group) group.push(i); else groups.set(key, [i]);
    }
    for (const group of groups.values()) {
        if (group.length < 2) continue;
        for (const field of ["verticesX", "verticesY", "verticesZ"] as const) {
            const values = result[field];
            if (!values) continue;
            const mean = Math.round(group.reduce((sum, i) => sum + values[i], 0) / group.length);
            for (const i of group) values[i] = mean;
        }
    }
    result.faceColors3 = model.faceColors3.slice();
    let remaining = 0;
    for (let i = 0; i < model.faceCount; i++) {
        if (!farFaceHasArea(result, i)) result.faceColors3[i] = -2;
        if (result.faceColors3[i] !== -2) remaining++;
    }
    // Reject a collapse that opens the prop or joins unrelated parts of its surface.
    return remaining >= 4 && isClosedMesh(result) ? result : model;
}

export function farFaceHasArea(model: Model, face: number): boolean {
    const a = model.indices1[face], b = model.indices2[face], c = model.indices3[face];
    const y = model.contourVerticesY ?? model.verticesY;
    const ux = model.verticesX[b] - model.verticesX[a], uy = y[b] - y[a], uz = model.verticesZ[b] - model.verticesZ[a];
    const vx = model.verticesX[c] - model.verticesX[a], vy = y[c] - y[a], vz = model.verticesZ[c] - model.verticesZ[a];
    return ux * vy !== uy * vx || uy * vz !== uz * vy || uz * vx !== ux * vz;
}
