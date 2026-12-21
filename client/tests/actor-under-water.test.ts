import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

import {
    HEIGHT_MAP_LAYERS, TILE_SURFACE_PLAIN, TILE_SURFACE_WATER, tileSurfaceIsWater, tileSurfaceKind,
} from "../game/scene/TileSurface";
import { isSubmergingWaterTile, loadHeightMapTextureData } from "../render/loader/SdMapDataLoader";
import { createActorShaderModule } from "../render/webgpu/shaders/actor.wgsl";
import { CacheSystem } from "../rs/cache/CacheSystem";
import { getCacheLoaderFactory } from "../rs/cache/loader/CacheLoaderFactory";
import { LocModelLoader } from "../rs/config/loctype/LocModelLoader";
import { NpcModelLoader } from "../rs/config/npctype/NpcModelLoader";
import { VarManager } from "../rs/config/vartype/VarManager";
import { LocLoadType, SceneBuilder } from "../rs/scene/SceneBuilder";
import { loadCache, loadCacheInfos, loadCacheList } from "../scripts/cache/load-util";

/**
 * A sea creature swims under the surface with only its fin out. The sea here is the water floor
 * itself, and an NPC's parts under it were drawn whole over it: a Bull shark lay on top of the
 * sea. Parts under a water floor now fade out over the water types' visibility (cache config
 * group 73: all five see 0.6 metres into the water; a metre taken as a tile).
 */

const info = loadCacheList(loadCacheInfos()).latest;
const cache = loadCache(info);
const factory: any = getCacheLoaderFactory(info, CacheSystem.fromFiles(info, cache.files));

const BULL_SHARK = 15194;
/** The actor's ground clearance: an NPC stands this far above its floor (RENDER_CONSTANTS). */
const GROUND_CLEARANCE = 10;
const VISIBILITY = 0.6 * 128;

/** main.frag.glsl actorWaterVisibility. */
function visibility(depth: number): number {
    return Math.min(Math.max(1 - depth / VISIBILITY, 0), 1);
}

test("the map loader flags water floors in the actor height map, and the kind is kept", () => {
    const locs = factory.getLocTypeLoader();
    const builder = new SceneBuilder(info, factory.getMapFileLoader(), factory.getUnderlayTypeLoader(),
        factory.getOverlayTypeLoader(), locs, new LocModelLoader(locs, factory.getModelLoader(),
            factory.getTextureLoader(), factory.getSeqTypeLoader(), factory.getSeqFrameLoader(),
            factory.getSkeletalSeqLoader()), cache.xteas);
    // The Bull sharks off Brimhaven (issue #8881): 2846,3209 is sea, 2846,3200 the shore's grass.
    const baseX = 2816, baseY = 3176;
    const scene = builder.buildScene(baseX, baseY, 64, 64, true, LocLoadType.NO_MODELS);
    const data = loadHeightMapTextureData(scene);
    assert.equal(data.length, HEIGHT_MAP_LAYERS * 64 * 64);
    const sea = [2846 - baseX, 3209 - baseY] as const;
    const land = [2846 - baseX, 3200 - baseY] as const;
    assert.ok(tileSurfaceIsWater(data, 64, 0, ...sea), "the sea is water");
    assert.ok(!tileSurfaceIsWater(data, 64, 0, ...land), "the shore is not");
    assert.equal(tileSurfaceKind(data, 64, 0, ...sea), TILE_SURFACE_PLAIN, "the flag leaves the kind as it was");
    const raw = data[(4 * 64 + sea[1]) * 64 + sea[0]];
    assert.equal(raw, TILE_SURFACE_PLAIN | TILE_SURFACE_WATER);
    // 2827,3201 is a shore tile cut into water and grass (shape 11): the water mask counts it,
    // but an actor on its land half is not under water, so it is not flagged.
    const shore = scene.tiles[0][2827 - baseX][3201 - baseY];
    const textures = shore.tileModel!.faces.flatMap((face) => face.vertices.map((v) => v.textureId));
    assert.ok(shore.tileModel!.shape > 2 && textures.includes(1) && textures.some((t) => t !== 1), "half water");
    assert.ok(!tileSurfaceIsWater(data, 64, 0, 2827 - baseX, 3201 - baseY), "a shore tile half on land is not");
});

test("ice is a water texture for the water mask but a solid floor", () => {
    const tile = (textureId: number) => ({ tileModel: { faces: [{ vertices: [{ textureId }, { textureId }, { textureId }] }] } }) as any;
    assert.ok(isSubmergingWaterTile(tile(1)), "classic water");
    assert.ok(isSubmergingWaterTile(tile(25)), "swamp water");
    assert.ok(!isSubmergingWaterTile(tile(91)), "ice (overlay 195)");
    assert.ok(!isSubmergingWaterTile(tile(-1)), "untextured ground");
});

test("a Bull shark shows its fin and fades out under the surface", () => {
    const npcs = factory.getNpcTypeLoader();
    const models = new NpcModelLoader(npcs, factory.getModelLoader(), factory.getTextureLoader(),
        factory.getSeqTypeLoader(), factory.getSeqFrameLoader(), factory.getSkeletalSeqLoader?.(),
        new VarManager(factory.getVarBitTypeLoader()));
    const shark = npcs.load(BULL_SHARK);
    const model = models.getModel(shark, shark.idleSeqId, 0)! as any;
    // npc.vert.glsl: model y (down) is lifted by the clearance, so the depth under the water
    // floor is the model's y less the clearance.
    const depth = (vertex: number) => Math.max(model.verticesY[vertex] - GROUND_CLEARANCE, 0);
    let clear = 0, faded = 0, gone = 0;
    for (let face = 0; face < model.faceCount; face++) {
        const corners = [model.indices1[face], model.indices2[face], model.indices3[face]];
        const shown = Math.max(...corners.map((v) => visibility(depth(v))));
        if (shown === 1) clear++;
        else if (shown === 0) gone++;
        else faded++;
    }
    // The fin (and the top of the tail) break the surface; most of the body is under it.
    assert.ok(clear > 30 && clear < model.faceCount / 4, `${clear} faces above the water`);
    assert.ok(gone + faded > model.faceCount * 0.75, `${gone} gone and ${faded} fading of ${model.faceCount}`);
    assert.ok(gone > 0, "the deepest parts are not drawn at all");
    // Its mouth (red, 90-107 deep) is gone.
    for (let face = 0; face < model.faceCount; face++) {
        if (model.faceColors[face] !== 910) continue;
        for (const v of [model.indices1[face], model.indices2[face], model.indices3[face]]) {
            assert.equal(visibility(depth(v)), 0, "the mouth is under the visibility depth");
        }
    }
});

function source(name: string): string {
    return fs.readFileSync(path.resolve(__dirname, "../render/shaders", name), "utf8").replace(/\r\n/g, "\n");
}

test("WebGL: npc.vert passes the depth under water, main.frag fades the NPC by it", () => {
    const helper = source("includes/height-map.glsl");
    assert.ok(helper.includes("return getTileSurfaceEntry(x, z, plane) & 0xFF;"), "the kind ignores the water flag");
    assert.ok(helper.includes("return (getTileSurfaceEntry(tile.x, tile.y, plane) & 0x100) != 0;"));
    assert.ok(helper.includes("return max(localPos.y + getHeightInterp(localPos.xz, plane), 0.0);"));
    const vert = source("npc.vert.glsl");
    assert.ok(vert.includes("v_waterDepth = isWorldEntityDraw ? 0.0 : actorWaterDepth(groundedPos, npcInfo.plane);"),
        "measured from the grounded position, never on a boat deck");
    const frag = source("main.frag.glsl");
    assert.ok(frag.includes("const float ACTOR_WATER_VISIBILITY = 0.6 * 128.0;"));
    assert.ok(frag.includes("return clamp(1.0 - depth / ACTOR_WATER_VISIBILITY, 0.0, 1.0);"));
    const fade = frag.indexOf("alpha *= actorWaterVisibility(v_waterDepth);");
    assert.ok(fade > 0 && frag.lastIndexOf("#ifdef ACTOR_FADE", fade) > frag.lastIndexOf("#endif", fade),
        "only the actor program fades");
    assert.match(frag, /if \(v_waterDepth > 0\.0\) \{\s*alpha \*= actorWaterVisibility\(v_waterDepth\);\s*if \(alpha < 1\.0 \/ 255\.0\) \{\s*discard;/);
});

test("WebGPU: the npc and gfx entries pass the depth under water, fs_actor fades by it", () => {
    let code = "";
    createActorShaderModule({
        createShaderModule: (descriptor: GPUShaderModuleDescriptor) => {
            code = descriptor.code;
            return {};
        },
    } as GPUDevice, { alpha: false });
    assert.ok(code.includes("return getTileSurfaceEntry(x, z, plane) & 0xFF;"));
    assert.ok(code.includes("return (getTileSurfaceEntry(tile.x, tile.y, plane) & 0x100) != 0;"));
    assert.ok(code.includes("const ACTOR_WATER_VISIBILITY: f32 = 0.6 * 128.0;"));
    assert.ok(code.includes("@location(12) v_waterDepth: f32,"));
    const entry = (kind: string) => {
        const start = code.indexOf(`fn vs_${kind}(`);
        return code.slice(start, code.indexOf("\n}\n", start));
    };
    for (const kind of ["npc", "gfx"]) {
        assert.ok(entry(kind).includes(
            "out.v_waterDepth = select(actorWaterDepth(groundedPos, info.plane), 0.0, actorU.u_isWorldEntity != 0u);"), kind);
    }
    for (const kind of ["player", "projectile"]) assert.ok(entry(kind).includes("out.v_waterDepth = 0.0;"), kind);
    assert.match(code, /if \(input\.v_waterDepth > 0\.0\) \{\s*alpha \*= actorWaterVisibility\(input\.v_waterDepth\);\s*if \(alpha < 1\.0 \/ 255\.0\) \{\s*discard;/);
});
