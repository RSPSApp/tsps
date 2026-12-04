import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
    interpolateActorHeight, interpolateTerrainHeight, sampleActorHeightForWorldTile, sampleBridgeHeightForWorldTile,
} from "../game/scene/BridgeHeightSampler";
import {
    HEIGHT_MAP_LAYERS, TILE_SURFACE_NONE, TILE_SURFACE_PLAIN, TILE_SURFACE_SHAPED, tileSurfaceKind, withSurfaceLayers,
} from "../game/scene/TileSurface";
import { loadHeightMapTextureData } from "../render/loader/SdMapDataLoader";
import { createActorShaderModule } from "../render/webgpu/shaders/actor.wgsl";
import { CacheSystem } from "../rs/cache/CacheSystem";
import { getCacheLoaderFactory } from "../rs/cache/loader/CacheLoaderFactory";
import { LocModelLoader } from "../rs/config/loctype/LocModelLoader";
import { LocLoadType, SceneBuilder } from "../rs/scene/SceneBuilder";
import { loadCache, loadCacheInfos, loadCacheList } from "../scripts/cache/load-util";

// The native client stands an actor on its tile's own ground: a plain tile is two triangles
// split south-east to north-west, the same two the ground is drawn with. Actors here took the
// smooth blend of the four corners on every tile, which sinks them into a twisted tile.

// North of Edgeville, 3087,3515: the south-east corner is 144 units above the other three.
// Heights are positive up, in the order south-west, south-east, north-west, north-east.
{
    const corners = [392, 536, 392, 392] as const;
    assert.equal(interpolateActorHeight(...corners, 0.5, 0.5), 428, "the smooth blend at the centre");
    assert.equal(interpolateActorHeight(...corners, 0.5, 0.5, TILE_SURFACE_NONE), 428, "a tile with no ground keeps it");
    assert.equal(interpolateActorHeight(...corners, 0.5, 0.5, TILE_SURFACE_SHAPED), 428);
    assert.equal(interpolateActorHeight(...corners, 0.5, 0.5, TILE_SURFACE_PLAIN), 464, "the diagonal: 36 units higher");
    assert.equal(interpolateTerrainHeight(...corners, 0.5, 0.5), 464, "where the ground is");
    // Each triangle is flat between its own three corners.
    assert.equal(interpolateActorHeight(...corners, 0.25, 0.25, TILE_SURFACE_PLAIN), 428);
    assert.equal(interpolateActorHeight(...corners, 0.75, 0.75, TILE_SURFACE_PLAIN), 428);
    assert.equal(interpolateActorHeight(...corners, 1, 0, TILE_SURFACE_PLAIN), 536);
    for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0], [0, 0.5], [1, 0.5], [0.5, 1]]) {
        assert.equal(interpolateActorHeight(...corners, x, y, TILE_SURFACE_PLAIN), interpolateActorHeight(...corners, x, y),
            `the edges agree with the neighbouring tile (${x}, ${y})`);
    }
}

// From the cache: the map loader marks the tile plain, and an actor at its centre stands on the
// ground that is drawn there.
{
    const info = loadCacheList(loadCacheInfos()).latest;
    const cache = loadCache(info);
    const factory: any = getCacheLoaderFactory(info, CacheSystem.fromFiles(info, cache.files));
    const locs = factory.getLocTypeLoader();
    const builder = new SceneBuilder(info, factory.getMapFileLoader(), factory.getUnderlayTypeLoader(),
        factory.getOverlayTypeLoader(), locs,
        new LocModelLoader(locs, factory.getModelLoader(), factory.getTextureLoader(), factory.getSeqTypeLoader(),
            factory.getSeqFrameLoader(), factory.getSkeletalSeqLoader()), cache.xteas);
    const mapFor = (mapX: number, mapY: number) => {
        const scene = builder.buildScene(mapX * 64, mapY * 64, 64, 64, false, LocLoadType.NO_MODELS);
        const data = loadHeightMapTextureData(scene);
        assert.equal(data.length, HEIGHT_MAP_LAYERS * 64 * 64);
        const map = { mapX, mapY, heightMapSize: 64, borderSize: 0, heightMapData: data };
        return { scene, data, maps: { getMapForWorldTile: () => map } as any };
    };

    const edgeville = mapFor(48, 54);
    const lx = 3087 - 48 * 64, ly = 3515 - 54 * 64;
    assert.equal(tileSurfaceKind(edgeville.data, 64, 0, lx, ly), TILE_SURFACE_PLAIN);
    const actor = sampleActorHeightForWorldTile(edgeville.maps, 3087.5, 3515.5, 0);
    assert.equal(actor.height, -464 / 128);
    assert.equal(actor.height, sampleBridgeHeightForWorldTile(edgeville.maps, 3087.5, 3515.5, 0).height,
        "the actor is on the drawn ground, not 36 units under it");

    // Every kind occurs, and a kind is only plain where the tile really is two triangles.
    const kinds = new Set<number>();
    for (let level = 0; level < 4; level++) for (let x = 0; x < 64; x++) for (let y = 0; y < 64; y++) {
        const kind = tileSurfaceKind(edgeville.data, 64, level, x, y);
        kinds.add(kind);
        const model = edgeville.scene.tiles[level]?.[x]?.[y]?.tileModel;
        assert.equal(kind, !model || model.faces.length === 0 ? TILE_SURFACE_NONE
            : model.shape <= 2 ? TILE_SURFACE_PLAIN : TILE_SURFACE_SHAPED);
    }
    assert.deepEqual([...kinds].sort(), [TILE_SURFACE_NONE, TILE_SURFACE_PLAIN, TILE_SURFACE_SHAPED]);

    // The first Falador rooftop tightrope hangs over tiles whose ground is hidden: an actor
    // crossing it keeps the smooth blend, which is the height the rope is drawn at.
    const falador = mapFor(47, 52);
    for (let x = 3041; x <= 3046; x++) {
        assert.equal(tileSurfaceKind(falador.data, 64, 3, x - 47 * 64, 3343 - 52 * 64), TILE_SURFACE_NONE, `rope tile ${x}`);
    }
}

// A height map without the surface layers (an older one, or a stub) reads as "no ground" and is
// padded for a texture that always has the layers.
{
    const old = new Int16Array(4 * 8 * 8).fill(7);
    assert.equal(tileSurfaceKind(old, 8, 3, 7, 7), TILE_SURFACE_NONE);
    const padded = withSurfaceLayers(old, 8);
    assert.equal(padded.length, HEIGHT_MAP_LAYERS * 8 * 8);
    assert.deepEqual([padded[0], padded[4 * 64 - 1], padded[4 * 64], padded.at(-1)], [7, 7, 0, 0]);
    const full = new Int16Array(HEIGHT_MAP_LAYERS * 8 * 8);
    assert.equal(withSurfaceLayers(full, 8), full);
}

// Both shaders read the kind from the layer behind the heights and take the same two triangles.
{
    const squash = (source: string) => source.replace(/\s+/g, " ");
    const glsl = squash(fs.readFileSync(path.join(__dirname, "../render/shaders/includes/height-map.glsl"), "utf8"));
    assert.ok(glsl.includes("ivec3(u_sceneBorderSize + x, u_sceneBorderSize + z, plane + 4u)"));
    assert.ok(glsl.includes("if (surface == 1) { return offset.x + offset.y <= 1.0 "
        + "? h.x + (h.y - h.x) * offset.x + (h.z - h.x) * offset.y "
        + ": h.w + (h.z - h.w) * (1.0 - offset.x) + (h.y - h.w) * (1.0 - offset.y); }"));
    assert.ok(glsl.includes("return mix(mix(h.x, h.y, offset.x), mix(h.z, h.w, offset.x), offset.y);"));
    assert.ok(glsl.includes("return actorTileHeight(getTileCornerHeights(tile, plane), getTileSurface(tile.x, tile.y, plane), fract(tilePos));"));
    for (const alpha of [false, true]) {
        const kind = alpha ? "alpha" : "opaque";
        let code = "";
        createActorShaderModule({
            createShaderModule: (descriptor: GPUShaderModuleDescriptor) => { code = descriptor.code; return {}; },
        } as GPUDevice, { alpha });
        const wgsl = squash(code);
        assert.ok(wgsl.includes("i32(plane) + 4,"), kind);
        assert.ok(wgsl.includes("if (surface == 1) { if (offset.x + offset.y <= 1.0) { "
            + "return h.x + (h.y - h.x) * offset.x + (h.z - h.x) * offset.y; } "
            + "return h.w + (h.z - h.w) * (1.0 - offset.x) + (h.y - h.w) * (1.0 - offset.y); }"), kind);
        assert.ok(wgsl.includes("return actorTileHeight(getTileCornerHeights(tile, plane), getTileSurface(tile.x, tile.y, plane), fract(tilePos));"), kind);
    }
}

// The WebGPU square's CPU height lookup (overlays, HD lights) took the map size from the array
// length divided by four, which the surface layers would have thrown off.
{
    const source = fs.readFileSync(path.join(__dirname, "../render/webgpu/WebGPUMapSquare.ts"), "utf8");
    assert.ok(!/Math\.sqrt\(data\.length/.test(source), "size is not derived from the array length");
    assert.ok(source.includes("const size = Math.max(1, this.heightMapSize | 0);"));
}

// WebGPU actors bind their own copy of the height map. It held the four height layers only, so
// the shader read "no surface" there and kept the blend. Squares saved before the surface layers
// existed are rebuilt (cache format 27).
{
    const source = fs.readFileSync(path.join(__dirname, "../render/webgpu/actors/actorGpu.ts"), "utf8");
    assert.ok(source.includes("withSurfaceLayers(mapData.heightMapTextureData"), "actor height map carries the surface layers");
    assert.ok(source.includes("[size, size, HEIGHT_MAP_LAYERS]") && !/depthOrArrayLayers: Scene\.MAX_LEVELS/.test(source));
    const cache = fs.readFileSync(path.join(__dirname, "../game/worker/MapSquareCache.ts"), "utf8");
    assert.ok(Number(/CACHE_FORMAT = (\d+)/.exec(cache)?.[1]) >= 27);
}

console.log("actor-ground-surface: ok");
