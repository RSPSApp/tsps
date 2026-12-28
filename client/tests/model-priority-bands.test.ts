import assert from "node:assert/strict";
import { test } from "node:test";

import { SceneBuffer, getModelFaces } from "../render/buffer/SceneBuffer";
import { VertexBuffer } from "../render/buffer/VertexBuffer";
import { CacheSystem } from "../rs/cache/CacheSystem";
import { getCacheLoaderFactory } from "../rs/cache/loader/CacheLoaderFactory";
import { loadCache, loadCacheInfos, loadCacheList } from "../scripts/cache/load-util";

const info = loadCacheList(loadCacheInfos()).latest;
const factory = getCacheLoaderFactory(info, CacheSystem.fromFiles(info, loadCache(info).files));
const textureLoader = factory.getTextureLoader();

/** The 3-bit band each face's vertices carry (VertexBuffer.addVertex: v2 bits 8..6). */
function vertexBands(buffer: SceneBuffer): Map<number, number> {
    const packed = new DataView(buffer.vertexBuf.byteArray().buffer);
    const indices = buffer.indices;
    const bands = new Map<number, number>();
    for (let face = 0; face < indices.length / 3; face++) {
        const faceBands = [0, 1, 2].map((corner) => (packed.getUint32(indices.get(face * 3 + corner) * 12 + 8, true) >>> 6) & 7);
        assert.equal(new Set(faceBands).size, 1, "a face's corners share its band");
        bands.set(face, faceBands[0]);
    }
    return bands;
}

// #8881: the Alchemical Hydra lair's floor tiles (locs 32171 and 32175, floor decorations at
// 1363,10264) are cache models 34692 and 34695: every face lies flat at y -1, the star at priority 5
// over the tile at priority 4. Both used to pack into band 4, so the star z-fought with the tile.
test("the Hydra lair floor tile's star is a band over its tile", () => {
    for (const id of [34692, 34695]) {
        const model = factory.getModelLoader().getModel(id)!.light(textureLoader, 64, 850, -30, -50, -30);
        const ys = new Set(Array.from(model.verticesY.subarray(0, model.verticesCount)));
        assert.deepEqual([...ys], [-1], `model ${id} is flat`);
        assert.deepEqual([...new Set(model.faceRenderPriorities)].sort(), [4, 5], `model ${id} priorities`);

        const layers = new Map(textureLoader.getTextureIds().map((tid, index) => [tid, index + 1]));
        const buffer = new SceneBuffer(textureLoader, layers, model.verticesCount);
        const faces = getModelFaces(model);
        buffer.addModel(model, faces);
        const bands = vertexBands(buffer);
        const byPriority = new Map<number, Set<number>>();
        faces.forEach((face, i) => {
            const set = byPriority.get(face.priority) ?? new Set();
            set.add(bands.get(i)!);
            byPriority.set(face.priority, set);
        });
        assert.deepEqual([...byPriority.get(4)!], [4], `model ${id}: the tile keeps band 4`);
        assert.deepEqual([...byPriority.get(5)!], [5], `model ${id}: the star is drawn over it`);
    }
});

test("a model's priorities keep their order and bands of their own", () => {
    const bands = (priorities: number[]) => {
        const table = VertexBuffer.packedPriorities(Int8Array.from(priorities));
        return [...new Set(priorities)].sort((a, b) => a - b).map((p) => table[p]);
    };
    // Where the shared bands do not collide, nothing moves.
    assert.deepEqual(bands([0, 1, 2, 3]), [0, 1, 2, 3]);
    assert.deepEqual(bands([0, 4, 6, 8, 10]), [0, 4, 5, 6, 7]);
    // Pairs that shared a band move apart, up where there is room, down at the top.
    assert.deepEqual(bands([4, 5]), [4, 5]);
    assert.deepEqual(bands([0, 6, 7]), [0, 5, 6]);
    assert.deepEqual(bands([10, 11]), [6, 7]);
    assert.deepEqual(bands([0, 8, 9, 10, 11]), [0, 4, 5, 6, 7]);
    assert.deepEqual(bands([0, 1, 2, 3, 4, 5, 10, 11]), [0, 1, 2, 3, 4, 5, 6, 7]);
    // More than 8 cannot all be told apart: they keep the shared bands, in order.
    assert.deepEqual(bands([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]), [0, 1, 2, 3, 4, 4, 5, 5, 6, 6, 7, 7]);
});
