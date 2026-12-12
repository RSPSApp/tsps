// Spot animation 456 (the Mogre's water splash) showed as a black square two tiles wide: its model
// has faces lying in its ground plane that face down. OSRS culls back faces, so they never show from
// above; graphics are drawn two-sided here, so their geometry leaves those faces out. Projectiles
// pitch and can show an underside, so they keep every face.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

import { ACTOR_VERTEX_STRIDE } from "../render/buffer/ActorNormals";
import { GfxCache, type GfxFrameGeometry } from "../render/gfx/GfxCache";
import { CacheSystem } from "../rs/cache/CacheSystem";
import { getCacheLoaderFactory } from "../rs/cache/loader/CacheLoaderFactory";
import { loadCache, loadCacheInfos, loadCacheList } from "../scripts/cache/load-util";

require.extensions[".glsl"] = (module, file) => { module.exports = fs.readFileSync(file, "utf8"); };
for (const ext of [".png", ".jpg", ".webp"]) require.extensions[ext] = (module, file) => { module.exports = file; };
(globalThis as any).self = globalThis;
const { SpotAnimGpuCache } = require("../render/gfx/SpotAnimGpuCache");
const { WebGPUActors } = require("../render/webgpu/actors/WebGPUActors");

const SPLASH = 456;
const FISHING_CAPE_POOL = 819;
/** Graphics with no downward face in their ground plane. */
const UNAFFECTED = [111, 369];
const TILE_AREA = 128 * 128;

const info = loadCacheList(loadCacheInfos()).latest;
const cache = loadCache(info);
const factory: any = getCacheLoaderFactory(info, CacheSystem.fromFiles(info, cache.files));
const osrsClient = {
    spotAnimTypeLoader: factory.getSpotAnimTypeLoader(),
    modelLoader: factory.getModelLoader(),
    textureLoader: factory.getTextureLoader(),
    seqTypeLoader: factory.getSeqTypeLoader(),
    seqFrameLoader: factory.getSeqFrameLoader(),
    skeletalSeqLoader: factory.getSkeletalSeqLoader?.(),
};
const newCache = () => new GfxCache({ osrsClient } as any);

type Vertex = [x: number, y: number, z: number];
type Triangle = [Vertex, Vertex, Vertex];

/** The packed geometry's triangles, in model units (y points down). */
function triangles(geometry: GfxFrameGeometry | undefined): Triangle[] {
    assert.ok(geometry, "geometry");
    const view = new DataView(geometry.vertices.buffer, geometry.vertices.byteOffset, geometry.vertices.byteLength);
    const vertex = (index: number): Vertex => {
        const offset = geometry.indices[index] * ACTOR_VERTEX_STRIDE;
        return [
            (view.getUint32(offset, true) >>> 17) - 16384,
            16384 - (view.getUint32(offset + 4, true) & 32767),
            (view.getUint32(offset + 8, true) >>> 17) - 16384,
        ];
    };
    return Array.from({ length: geometry.indices.length / 3 }, (_, i) =>
        [vertex(i * 3), vertex(i * 3 + 1), vertex(i * 3 + 2)] as Triangle);
}

/**
 * Twice the triangle's signed screen area seen from straight above (screen x = model x, screen
 * y = -model z), as the OSRS rasterizer computes it: it draws a face only when this is positive.
 */
function seenFromAbove([a, b, c]: Triangle): number {
    return (a[0] - b[0]) * (-c[2] + b[2]) - (-a[2] + b[2]) * (c[0] - b[0]);
}

const inGroundPlane = (triangle: Triangle) => triangle.every((vertex) => vertex[1] === 0);
const groundBack = (triangle: Triangle) => inGroundPlane(triangle) && seenFromAbove(triangle) < 0;

test("a graphic's ground faces that OSRS culls from above are left out of every frame", () => {
    const gfx = newCache();
    const frames = gfx.getFrameCount(SPLASH);
    assert.ok(frames > 1);
    let largestRemoved: number[] = [];
    for (let frame = 0; frame < frames; frame++) {
        const removedAreas: number[] = [];
        for (const transparent of [false, true]) {
            const every = triangles(gfx.ensureFrameGeometry(SPLASH, frame, transparent, 0, "projectile"));
            const drawn = triangles(gfx.ensureFrameGeometry(SPLASH, frame, transparent));
            // Exactly those faces go; every other face stays, in order.
            assert.deepEqual(drawn, every.filter((t) => !groundBack(t)), `frame ${frame}`);
            for (const t of every.filter(groundBack)) removedAreas.push(-seenFromAbove(t) / 2 / TILE_AREA);
        }
        assert.ok(removedAreas.length > 0, `frame ${frame} has ground faces to leave out`);
        removedAreas.sort((a, b) => b - a);
        if ((removedAreas[0] ?? 0) > (largestRemoved[0] ?? 0)) largestRemoved = removedAreas;
    }
    // The black square: two triangles of about two tiles' area each.
    assert.ok(largestRemoved[0] > 1.9 && largestRemoved[1] > 1.9, `square halves, got ${largestRemoved.slice(0, 2)}`);
});

test("ground faces that face up, and graphics without downward ground faces, are unchanged", () => {
    const gfx = newCache();
    const upwards = (list: Triangle[]) => list.filter((t) => inGroundPlane(t) && seenFromAbove(t) > 0);
    let kept = 0;
    for (const transparent of [false, true]) {
        const every = triangles(gfx.ensureFrameGeometry(FISHING_CAPE_POOL, 12, transparent, 0, "projectile"));
        const drawn = triangles(gfx.ensureFrameGeometry(FISHING_CAPE_POOL, 12, transparent));
        assert.deepEqual(upwards(drawn), upwards(every));
        kept += upwards(drawn).length;
    }
    assert.ok(kept > 0, "the pool still lies on the floor");

    for (const spot of UNAFFECTED) {
        for (let frame = 0; frame < gfx.getFrameCount(spot); frame++) {
            for (const transparent of [false, true]) {
                const every = gfx.ensureFrameGeometry(spot, frame, transparent, 0, "projectile");
                const drawn = gfx.ensureFrameGeometry(spot, frame, transparent);
                const { key: _graphicKey, ...graphicGeometry } = drawn!;
                const { key: _projectileKey, ...projectileGeometry } = every!;
                assert.deepEqual(graphicGeometry, projectileGeometry, `spot ${spot} frame ${frame}`);
            }
        }
    }
});

/** Whether the splash's pass holding the square differs between the two uses. */
function splashPass(gfx: GfxCache): { transparent: boolean; every: number; drawn: number } {
    for (const transparent of [false, true]) {
        const every = gfx.ensureFrameGeometry(SPLASH, 0, transparent, 0, "projectile")!.indices.length;
        const drawn = gfx.ensureFrameGeometry(SPLASH, 0, transparent)!.indices.length;
        if (every !== drawn) return { transparent, every, drawn };
    }
    throw new Error("no pass differs");
}

test("WebGL: the same spot used as a graphic and a projectile keeps two GPU meshes", () => {
    const gfx = newCache();
    const { transparent, every, drawn } = splashPass(gfx);
    const buffer = (itemSize: number) => ({ itemSize, gl: { disableVertexAttribArray() {}, vertexAttribI4ui() {} }, delete() {} });
    const app = {
        createInterleavedBuffer: buffer,
        createIndexBuffer: buffer,
        createVertexArray: () => {
            const vao: any = { delete() {}, vertexAttributeBuffer: () => vao, indexBuffer: () => vao };
            return vao;
        },
        createDrawCall: () => ({}),
    };
    const gpu = new SpotAnimGpuCache({ app } as any, gfx);
    for (let round = 0; round < 2; round++) {
        assert.equal(gpu.getOrCreate(SPLASH, 0, transparent, "npc", {})!.indexCount, drawn);
        assert.equal(gpu.getOrCreate(SPLASH, 0, transparent, "projectile", {}, 0, "projectile")!.indexCount, every);
    }
});

test("WebGPU: only projectiles upload the ground back faces, under their own cache key", () => {
    const gfx = newCache();
    const { transparent, every, drawn } = splashPass(gfx);
    const actors = Object.create(WebGPUActors.prototype);
    const uploads = new Map<string, number>();
    const geometry = {
        getOrCreate: (key: string, _vertices: Uint8Array, indices: Int32Array) => {
            uploads.set(key, indices.length);
            return { indexCount: indices.length };
        },
    };
    Object.assign(actors, {
        gfx: { cache: gfx },
        geometry,
        priorityGeometry: geometry,
        pipelines: new Map([["gfx", [{}, {}]], ["projectile", [{}, {}]]]),
        actorEntry: () => 0,
        renderer: { osrsClient: { camera: { viewMatrix: new Float32Array(16) } } },
        writer: { data: new Uint16Array(8) },
    });
    const push = (kind: "gfx" | "projectile") => {
        const state = { opaque: [] as any[], alpha: [] as any[] };
        actors.pushSpotGeometry(state, {}, -1, SPLASH, 0, 0, 0, 0, 0, 0, kind);
        return state[transparent ? "alpha" : "opaque"][0].geometry.indexCount;
    };
    assert.equal(push("gfx"), drawn);
    assert.equal(push("projectile"), every);
    assert.ok(uploads.size >= 2, "distinct keys");
});
