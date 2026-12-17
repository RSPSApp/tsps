import assert from "node:assert/strict";
import { test } from "node:test";

import {
    HD_FACE_BAKED_SHADOW, HD_FACE_FLAT_NORMALS, HD_FACE_PREFER_PVM_CASTER, HD_FACE_PRESERVE_SHADING, HD_FACE_RIPPLE,
    HD_LOC_HIDDEN, HD_LOC_HIDE_EXCEPT_WINTER,
    createHdLocFaceProfileResolver, hdAuthoredFaceFlags, hdAuthoredFaceProfileIndex, hdAuthoredMaterialProfile, hdAuthoredModelFlags,
    hdFaceFlagsForProfile, hdLocVisibilityFlags, resolveHdLocFaceProfile,
} from "../game/plugins/hd/HdFaceOverrides";
import {
    fillHdFaceUvs, fitHdFaceUvsForPacking, packHdAuthoredVertex, selectHdMaterialFromProfile,
    type HdAuthoredMaterialProfile, type HdAuthoredMaterialRule, type HdUvType,
} from "../game/plugins/hd/HdAuthoredMaterials";
import { createEmptyTemplateChunks, INSTANCE_SIZE, packTemplateChunk } from "../common/instance/InstanceTypes";
import { finishBuild } from "../common/utils/BuildSteps";
import { FloatUtil } from "../common/utils/FloatUtil";
import { HD_BACKFACES_ROUTE, hdSceneryPassMatches } from "../render/DrawRange";
import { InteractType } from "../render/InteractType";
import type { LocAnimated } from "../render/loc/LocAnimated";
import { LocAnimationUpdater } from "../render/loc/LocAnimationUpdater";
import { packHdModelColor } from "../game/plugins/hd/HdModelShading";
import { HD_TZHAAR_FACE_UV_TAG, hdTzHaarFaceVariant, hdTzHaarProfileIndex } from "../game/plugins/hd/HdTzHaarReskin";
import { ACTOR_AUTHORED_MATERIAL_OFFSET, ACTOR_FACE_NORMAL, ACTOR_VERTEX_STRIDE, buildActorNormalData, packActorNormal } from "../render/buffer/ActorNormals";
import { getModelHash, ModelHashBuffer } from "../render/buffer/ModelHashBuffer";
import { ContourGroundType, createModelInfoTextureData, getModelFaces, isModelFaceTransparent, SceneBuffer, type DrawCommand, type SceneModel } from "../render/buffer/SceneBuffer";
import { VertexBuffer } from "../render/buffer/VertexBuffer";
import { addLocEntities, addSceneModels, buildLocGeometryData } from "../render/loader/SdMapDataLoader";
import { compactFarGeometry } from "../render/loader/FarMapData";
import { getSceneLocs } from "../render/loc/SceneLocs";
import { GfxCache } from "../render/gfx/GfxCache";
import { resolveGfxFaceProfile } from "../render/gfx/GfxFaceScope";
import type { GfxInstance } from "../render/gfx/GfxManager";
import { npcAppearanceKey } from "../render/npc/DynamicNpcAnimLoader";
import { CacheSystem } from "../rs/cache/CacheSystem";
import { getCacheLoaderFactory } from "../rs/cache/loader/CacheLoaderFactory";
import { LocModelLoader } from "../rs/config/loctype/LocModelLoader";
import { LocModelType } from "../rs/config/loctype/LocModelType";
import { VarManager } from "../rs/config/vartype/VarManager";
import { LocLoadType, SceneBuilder } from "../rs/scene/SceneBuilder";
import { loadCache, loadCacheInfos, loadCacheList } from "../scripts/cache/load-util";
import type { NpcType } from "../rs/config/npctype/NpcType";
import { Model } from "../rs/model/Model";
import { ModelData } from "../rs/model/ModelData";
import type { TextureLoader } from "../rs/texture/TextureLoader";

function triangle(transparency = 0, texture = -1, heights = [0, 0, 0]): Model {
    const model = new Model();
    model.faceAlphas = Int8Array.of(transparency);
    model.faceTextures = Int16Array.of(texture);
    model.verticesY = Int32Array.from(heights);
    model.indices1 = Int32Array.of(0);
    model.indices2 = Int32Array.of(1);
    model.indices3 = Int32Array.of(2);
    return model;
}

test("117 HD hides authored ripple faces without hiding neighboring faces or similarly numbered NPCs", () => {
    assert.equal(hdAuthoredModelFlags("loc", 41009), HD_FACE_RIPPLE); // Tempoross ripple.
    assert.equal(hdAuthoredFaceFlags("loc", 41009, triangle(0, 1), 0, 0), HD_FACE_RIPPLE);
    assert.equal(hdAuthoredFaceFlags("npc", 41009, triangle(), 0, 0), 0);

    // In a mixed model, exceptions precede the translucent ripple predicate.
    assert.equal(hdAuthoredFaceFlags("loc", 21634, triangle(30), 0, 7 << 10), 0);
    assert.equal(hdAuthoredFaceFlags("loc", 21634, triangle(30), 0, 6 << 10), HD_FACE_RIPPLE);
    assert.equal(hdAuthoredFaceFlags("loc", 21634, triangle(0), 0, 6 << 10), 0);
    assert.equal(hdAuthoredFaceFlags("loc", 21634, triangle(30, 1), 0, 6 << 10), 0);
    assert.equal(hdAuthoredFaceFlags("npc", 1838, triangle(), 0, 37 << 10 | 71), HD_FACE_RIPPLE); // Duck.
    assert.equal(hdAuthoredFaceFlags("npc", 1838, triangle(), 0, 37 << 10 | 70), 0);
});

test("117 HD recognizes only authored, translucent, flat ground shadows", () => {
    assert.equal(hdAuthoredFaceFlags("npc", 85, triangle(101), 0, 0), HD_FACE_BAKED_SHADOW); // Ghost.
    assert.equal(hdAuthoredFaceFlags("npc", 85, triangle(100), 0, 0), 0);
    assert.equal(hdAuthoredFaceFlags("npc", 85, triangle(101, -1, [-8, -8, -8]), 0, 0), HD_FACE_BAKED_SHADOW);
    assert.equal(hdAuthoredFaceFlags("npc", 85, triangle(101, -1, [-9, -9, -9]), 0, 0), 0);
    assert.equal(hdAuthoredFaceFlags("npc", 85, triangle(101, -1, [0, -1, 0]), 0, 0), 0);
    assert.equal(hdAuthoredFaceFlags("npc", 85, triangle(101, 1), 0, 0), 0);
    assert.equal(hdAuthoredFaceFlags("loc", 47411, triangle(101), 0, 0), 0); // Keep the hairdresser painting.
    assert.equal(hdAuthoredModelFlags("projectile", 1357) & HD_FACE_PREFER_PVM_CASTER, HD_FACE_PREFER_PVM_CASTER);
    assert.equal(hdAuthoredModelFlags("gfx", 1357) & HD_FACE_PREFER_PVM_CASTER, 0);
});

test("117 HD keeps authored shading on whole locs and individual colors", () => {
    assert.equal(hdAuthoredFaceFlags("loc", 7141, triangle(), 0, 0), HD_FACE_PRESERVE_SHADING);
    assert.equal(hdAuthoredFaceFlags("loc", 4496, triangle(), 0, 14 << 10), HD_FACE_PRESERVE_SHADING);
    assert.equal(hdAuthoredFaceFlags("loc", 4496, triangle(), 0, 13 << 10), 0);
    assert.equal(hdAuthoredFaceProfileIndex("loc", 4496), hdAuthoredFaceProfileIndex("loc", 4498));
    assert.notEqual(hdAuthoredFaceProfileIndex("loc", 4496), hdAuthoredFaceProfileIndex("loc", 7141));
});

const FOREST_TREE = 40790; // DARKWOOD_TREE_DEFAULT03
const DARK_TRUNK = 40809; // DARKWOOD_TREE_TRUNK02_DARK01
const REEF_CORAL = 60528; // RED_CORAL01_1X1
const FOREST_INSIDE = [2837, 7646, 0] as const;
const FOREST_OUTSIDE = [2840, 7647, 0] as const;
const REEF_INSIDE = [2828, 8933, 1] as const;
const REEF_OUTSIDE = [2815, 8933, 1] as const;

test("area profiles preserve only the authored tree and coral shading", () => {
    const model = triangle();
    const forest = resolveHdLocFaceProfile(FOREST_TREE, ...FOREST_INSIDE);
    const outside = resolveHdLocFaceProfile(FOREST_TREE, ...FOREST_OUTSIDE);
    assert.notEqual(forest, outside);
    assert.equal(outside, hdAuthoredFaceProfileIndex("loc", FOREST_TREE));
    const unmapped = createHdLocFaceProfileResolver(FOREST_INSIDE[0], FOREST_INSIDE[1], createEmptyTemplateChunks());
    assert.equal(unmapped(FOREST_TREE, 0, 0, FOREST_INSIDE[2]), outside,
        "unmapped instance tiles use the global model profile");
    assert.equal(hdFaceFlagsForProfile(forest, model, 0, 2) & HD_FACE_PRESERVE_SHADING, HD_FACE_PRESERVE_SHADING);
    assert.equal(hdFaceFlagsForProfile(forest, model, 0, 3) & HD_FACE_PRESERVE_SHADING, 0);
    assert.equal(hdFaceFlagsForProfile(outside, model, 0, 3) & HD_FACE_PRESERVE_SHADING, HD_FACE_PRESERVE_SHADING,
        "the clearing profile replaces the global tree's preserve-shading rule");

    const trunk = resolveHdLocFaceProfile(DARK_TRUNK, 2902, 8019, 0);
    assert.equal(hdFaceFlagsForProfile(trunk, model, 0, 0x1234) & HD_FACE_PRESERVE_SHADING, HD_FACE_PRESERVE_SHADING);
    assert.equal(resolveHdLocFaceProfile(DARK_TRUNK, 2903, 8019, 0), hdAuthoredFaceProfileIndex("loc", DARK_TRUNK));
    const reef = resolveHdLocFaceProfile(REEF_CORAL, ...REEF_INSIDE);
    assert.equal(hdFaceFlagsForProfile(reef, model, 0, 0x1234) & HD_FACE_PRESERVE_SHADING, HD_FACE_PRESERVE_SHADING);
    assert.equal(hdFaceFlagsForProfile(reef, model, 0, (1 << 7) | 8) & HD_FACE_PRESERVE_SHADING, 0,
        "the separately authored light-colored coral faces bypass preservation");
    assert.equal(resolveHdLocFaceProfile(REEF_CORAL, ...REEF_OUTSIDE), hdAuthoredFaceProfileIndex("loc", REEF_CORAL));
});

test("cache scenery and rotated instances apply area profiles before sharing packed meshes", () => {
    const cache = loadCache(loadCacheList(loadCacheInfos()).latest);
    const factory = getCacheLoaderFactory(cache.info, CacheSystem.fromFiles(cache.info, cache.files));
    const types = factory.getLocTypeLoader();
    const textures = factory.getTextureLoader();
    const models = new LocModelLoader(types, factory.getModelLoader(), textures,
        factory.getSeqTypeLoader(), factory.getSeqFrameLoader(), factory.getSkeletalSeqLoader());
    const builder = new SceneBuilder(cache.info, factory.getMapFileLoader(), factory.getUnderlayTypeLoader(),
        factory.getOverlayTypeLoader(), types, models, cache.xteas);

    const square = (x: number, y: number) => {
        const originX = (x & ~63) - 6, originY = (y & ~63) - 6;
        const scene = builder.buildScene(originX, originY, 76, 76, true, LocLoadType.MODELS);
        return getSceneLocs(types, scene, 6, 3, 64, 6, createHdLocFaceProfileResolver(originX, originY)).locs;
    };
    const findLoc = (locs: SceneModel[], id: number, x: number, y: number, level: number) => {
        const { sizeX, sizeY } = types.load(id);
        return locs.find(loc => loc.interactId === id && loc.level === level &&
            loc.sceneX === x * 128 + sizeX * 64 && loc.sceneZ === y * 128 + sizeY * 64);
    };
    const findWorldLoc = (locs: SceneModel[], id: number, [x, y, level]: readonly [number, number, number]) =>
        findLoc(locs, id, x & 63, y & 63, level);

    const trees = square(FOREST_INSIDE[0], FOREST_INSIDE[1]);
    const insideTree = findWorldLoc(trees, FOREST_TREE, FOREST_INSIDE);
    const outsideTree = findWorldLoc(trees, FOREST_TREE, FOREST_OUTSIDE);
    assert.ok(insideTree && outsideTree, "the forest area boundary separates two copies of the cache tree");
    assert.equal(insideTree.hdFaceProfile, resolveHdLocFaceProfile(FOREST_TREE, ...FOREST_INSIDE));
    assert.equal(outsideTree.hdFaceProfile, resolveHdLocFaceProfile(FOREST_TREE, ...FOREST_OUTSIDE));
    assert.notEqual(insideTree.hdFaceProfile, outsideTree.hdFaceProfile);

    const templates = createEmptyTemplateChunks();
    templates[2][3][2] = packTemplateChunk(FOREST_INSIDE[2], FOREST_INSIDE[0] >> 3, FOREST_INSIDE[1] >> 3, 1);
    const instance = builder.buildInstanceScene(templates, 8000, 4000, INSTANCE_SIZE, INSTANCE_SIZE, true, LocLoadType.MODELS);
    const instanceLocs = getSceneLocs(types, instance, 0, 3, INSTANCE_SIZE, 0,
        createHdLocFaceProfileResolver(8000, 4000, templates)).locs;
    const copiedTree = findLoc(instanceLocs, FOREST_TREE, 30, 17, 2);
    assert.ok(copiedTree, "the forest tree was decoded into the rotated plane-2 chunk");
    assert.equal(copiedTree.hdFaceProfile, insideTree.hdFaceProfile, "the copied tree uses the source area's shading");

    const coral = findWorldLoc(square(REEF_INSIDE[0], REEF_INSIDE[1]), REEF_CORAL, REEF_INSIDE);
    assert.ok(coral && !coral.forceMerge, "the cache coral supports instancing");
    assert.equal(coral.hdFaceProfile, resolveHdLocFaceProfile(REEF_CORAL, ...REEF_INSIDE));
    const outsideCoral = { ...coral, hdFaceProfile: resolveHdLocFaceProfile(REEF_CORAL, ...REEF_OUTSIDE) };
    assert.notEqual(coral.hdFaceProfile, outsideCoral.hdFaceProfile);

    // Isolate the group key by keeping the identical coral mesh and chunk in both populations.
    // Use enough repetitions to take the production instanced-mesh path instead of flat merging.
    const opaque = getModelFaces(coral.model).filter(face => !isModelFaceTransparent(textures, face));
    assert.ok(opaque.length > 0);
    const count = Math.ceil(3000 / opaque.length) + 1;
    const packed = new SceneBuffer(textures, new Map(), coral.model.verticesCount * 2, false, true);
    finishBuild(addSceneModels(new ModelHashBuffer(5000), textures, packed,
        [...Array<SceneModel>(count).fill(coral), ...Array<SceneModel>(count).fill(outsideCoral)], false));
    assert.equal(packed.drawCommands.length, 2, "two effective profiles require two opaque meshes");
    const [scopedDraw, normalDraw] = packed.drawCommands;
    assert.notEqual(scopedDraw.offset, normalDraw.offset);
    for (const command of [scopedDraw, normalDraw]) {
        assert.equal(command.instances.length, count);
        assert.equal(command.elements, opaque.length * 3);
        assert.ok(packed.drawCommandsInteract.includes(command), "the rendered triangles still back interaction");
    }

    const preserveBit = packHdModelColor(0, 0, 0, false, HD_FACE_PRESERVE_SHADING);
    const hasPreserve = ({ offset, elements }: DrawCommand) =>
        packed.indices.slice(offset / 4, offset / 4 + elements).some(index => {
            const vertex = index * packed.vertexBuf.stride;
            const v0 = packed.vertexBuf.view.getUint32(vertex, true);
            const v1 = packed.vertexBuf.view.getUint32(vertex + 4, true);
            const v2 = packed.vertexBuf.view.getUint32(vertex + 8, true);
            const data = (v0 & 511) | ((v0 >>> 11 & 63) << 9) | ((v2 & 63) << 15);
            return (v1 >>> 31) === 0 && (data & preserveBit) !== 0;
        });
    assert.ok(hasPreserve(scopedDraw), "the scoped cache coral's draw data preserves shading");
    assert.ok(!hasPreserve(normalDraw), "a shared model outside the region has no preserve-shading flags");

    const SOIL = 4342;
    const soilLocs = square(3185, 3447);
    const hiddenSoil = findWorldLoc(soilLocs, SOIL, [3185, 3447, 0]);
    const visibleSoil = findWorldLoc(soilLocs, SOIL, [3185, 3405, 0]);
    assert.ok(hiddenSoil && visibleSoil, "Varrock contains both scoped and normal copies of the soil loc");
    assert.equal(hdLocVisibilityFlags(SOIL, hiddenSoil.hdFaceProfile), HD_LOC_HIDDEN);
    assert.equal(hdLocVisibilityFlags(SOIL, visibleSoil.hdFaceProfile), 0);
    // Keep the same model and chunk and exercise the distant packer even if
    // the ordinary detail policy would drop a small decoration at this range.
    const normalSoil = { ...visibleSoil, lowDetail: false };
    const sameChunkHiddenSoil = { ...normalSoil, hdFaceProfile: hiddenSoil.hdFaceProfile };
    for (const farOnly of [false, true]) {
        const soil = new SceneBuffer(textures, new Map(), 128, false, true);
        finishBuild(addSceneModels(new ModelHashBuffer(5000), textures, soil,
            [sameChunkHiddenSoil, normalSoil], true, false, farOnly));
        const batches = farOnly ? [
            [soil.drawCommandsLod, undefined], [soil.drawCommandsLodAlpha, undefined],
        ] as const : [
            [soil.drawCommands, soil.drawCommandsInteract], [soil.drawCommandsAlpha, soil.drawCommandsInteractAlpha],
        ] as const;
        assert.ok(batches.some(([draws]) => draws.length > 0));
        for (const [draws, interactions] of batches) {
            if (!draws.length) continue;
            assert.equal(draws.length, 2, "merged draws must carry one visibility rule each");
            const headers = createModelInfoTextureData(draws);
            assert.deepEqual([headers[1] & HD_LOC_HIDDEN, headers[5] & HD_LOC_HIDDEN], [HD_LOC_HIDDEN, 0]);
            const [hidden, visible] = draws;
            assert.equal(hidden.elements, visible.elements, "the normal mesh still has every triangle");
            if (interactions) assert.ok(interactions.some(command => command.offset === hidden.offset));
        }
    }

    const wizardGrass = 9485;
    assert.equal(hdLocVisibilityFlags(wizardGrass, resolveHdLocFaceProfile(wizardGrass, 2663, 3325, 0)),
        HD_LOC_HIDDEN | HD_LOC_HIDE_EXCEPT_WINTER);
    assert.equal(hdLocVisibilityFlags(wizardGrass, resolveHdLocFaceProfile(wizardGrass, 2662, 3326, 0)), 0);
});

test("animated Cerberus scenery keeps its stock frames and gets an area-scoped HD hide header", () => {
    const cache = loadCache(loadCacheList(loadCacheInfos()).latest);
    const factory = getCacheLoaderFactory(cache.info, CacheSystem.fromFiles(cache.info, cache.files));
    const types = factory.getLocTypeLoader(), textures = factory.getTextureLoader();
    const models = new LocModelLoader(types, factory.getModelLoader(), textures,
        factory.getSeqTypeLoader(), factory.getSeqFrameLoader(), factory.getSkeletalSeqLoader());
    const vars = new VarManager(factory.getVarBitTypeLoader());
    const builder = new SceneBuilder(cache.info, factory.getMapFileLoader(), factory.getUnderlayTypeLoader(),
        factory.getOverlayTypeLoader(), types, models, cache.xteas);

    const locId = 17118, x = 1236, y = 1268;
    const originX = (x & ~63) - 6, originY = (y & ~63) - 6;
    const scene = builder.buildScene(originX, originY, 76, 76, true, LocLoadType.MODELS);
    const loc = getSceneLocs(types, scene, 6, 3, 64, 6).locEntities.find(
        ({ entity }) => entity.id === locId && entity.tileX + originX === x && entity.tileY + originY === y,
    );
    assert.ok(loc, "the real Cerberus animation is in the cache square");
    assert.equal(loc.entity.seqId, 493);

    const bake = (baseX: number, baseY: number) => {
        const buffer = new SceneBuffer(textures, new Map(), 1024, false, true);
        const groups = addLocEntities(builder.centerLocHeightWithSize, models, vars, scene, [], [],
            buffer, [loc], false, 4, false, undefined,
            createHdLocFaceProfileResolver(baseX, baseY));
        const [entry] = buffer.addLocAnimatedGroups(groups);
        assert.ok(entry?.anim.frames.length > 1, "the stock sequence is submitted with its animated frames");
        assert.equal(entry.seqId, 493);
        assert.equal(entry.locId, locId);
        return { buffer, entry };
    };
    const inside = bake(originX, originY);
    const outside = bake(3200, 3200); // Same cached model and sequence at a non-Cerberus lookup.
    assert.ok(inside.entry.anim.frames.every(([, elements], frame) =>
        elements > 0 || (inside.entry.anim.framesAlpha?.[frame]?.[1] ?? 0) > 0),
        "every animation frame still has drawable stock geometry");
    assert.deepEqual(inside.entry.anim, outside.entry.anim);
    assert.deepEqual(inside.buffer.indices.toArray(), outside.buffer.indices.toArray());
    assert.deepEqual(inside.buffer.vertexBuf.byteArray(), outside.buffer.vertexBuf.byteArray());

    function flags({ buffer, entry }: ReturnType<typeof bake>) {
        return createModelInfoTextureData(buffer.drawCommands)[4 * entry.drawRangeIndex + 1] & HD_LOC_HIDDEN;
    }
    assert.equal(flags(inside), HD_LOC_HIDDEN);
    assert.equal(flags(outside), 0);
});

test("the TzHaar reskin follows face height, color and opacity rules", () => {
    const tint = (h: number, s: number, l: number) => (h << 10) | (s << 7) | l;
    const dark = tint(3, 4, 8);
    const bright = tint(3, 4, 35);
    const wall = hdTzHaarProfileIndex(11818);
    const floor = hdTzHaarProfileIndex(11847);
    assert.equal(hdTzHaarProfileIndex(1), -1);
    assert.equal(hdTzHaarFaceVariant(wall, triangle(0, -1, [-200, -100, 0]), 0, bright, dark, bright), 11);
    assert.equal(hdTzHaarFaceVariant(wall, triangle(0, -1, [-250, -250, -250]), 0, dark, dark, dark), 3);
    assert.equal(hdTzHaarFaceVariant(wall, triangle(), 0, dark, dark, dark), 19);
    assert.equal(hdTzHaarFaceVariant(wall, triangle(), 0, bright, bright, bright), 1);
    assert.equal(hdTzHaarFaceVariant(wall, triangle(1), 0, dark, dark, dark), 0);
    assert.equal(hdTzHaarFaceVariant(wall, triangle(), 0, tint(6, 4, 8), dark, dark), 0);
    assert.equal(hdTzHaarFaceVariant(floor, triangle(), 0, tint(3, 7, 35), bright, bright), 2);
    assert.equal(hdTzHaarFaceVariant(floor, triangle(), 0, bright, bright, bright), 0);
});

test("packed TzHaar scenery retains vanilla color and alpha and leaves textured faces alone", () => {
    const original = (3 << 10) | (4 << 7) | 8;
    const mesh = (id: number, texture = -1, rawColor = original) => {
        const model = triangle(15, texture, [-200, -100, 0]);
        model.verticesCount = model.usedVertexCount = 3;
        model.faceCount = 1;
        model.verticesX = Int32Array.of(0, 16, 0);
        model.verticesZ = Int32Array.of(0, 0, 16);
        model.faceColors1 = model.faceColors2 = model.faceColors3 = Int32Array.of(original);
        model.faceColors = Uint16Array.of(rawColor);
        model.uvs = Float32Array.of(0, 0, 0.5, 1, 1, 0.5);
        const scene = new SceneBuffer({} as TextureLoader, new Map([[1, 1]]), 3, false, true);
        scene.addModel(model, getModelFaces(model), [0, 500, 0], true, undefined, false, id);
        const [v0, v1, v2] = [0, 4, 8].map(at => scene.vertexBuf.view.getUint32(at, true));
        const data = (v0 & 511) | ((v0 >>> 11 & 63) << 9) | ((v2 & 31) << 15) | ((v2 & 32) << 15);
        return { v0, v1, v2, data };
    };
    // Fences keep alpha and receive the local-height gradient. The full raw HSL
    // form is relevant for special cache render types whose baked hue differs.
    for (const color of [original, original ^ (1 << 10)]) {
        const ordinary = mesh(1, -1, color);
        const reskinned = mesh(11837, -1, color);
        assert.equal(reskinned.v0 & 0x600, HD_TZHAAR_FACE_UV_TAG);
        assert.equal(reskinned.v1, ordinary.v1);
        assert.equal(reskinned.v2 & 0x1fffe00, ordinary.v2 & 0x1fffe00);
        const compact = color === original;
        const base = compact ? reskinned.data & 0x3fff : (reskinned.data & 0xffff) | 0x10000;
        const variant = compact ? (reskinned.data - 0x190000) >> 14 : reskinned.data >> 16;
        assert.equal(base, ordinary.data);
        assert.equal(variant, 11);
    }
    assert.deepEqual(mesh(11837, 1), mesh(1, 1));
    assert.deepEqual(mesh(11818), mesh(1)); // Translucent walls use excluded child rules.
});

test("identical NPC models only share packed poses if their authored face profile matches", () => {
    const type = { modelIds: [26873], widthScale: 128, heightScale: 128 };
    const key = (id: number) => npcAppearanceKey({ ...type, id } as NpcType);
    assert.notEqual(key(1838), key(100_000));
    assert.equal(key(100_000), key(100_001));
});

test("an NPC type's appearance key is built once per face profile, not every frame", () => {
    const type = { id: 100_002, modelIds: [26873], widthScale: 128, heightScale: 128 } as NpcType;
    const stringify = JSON.stringify;
    let builds = 0;
    JSON.stringify = ((...args: Parameters<typeof stringify>) => { builds++; return stringify(...args); }) as typeof stringify;
    let first: string, again: string, profiled: string;
    try {
        first = npcAppearanceKey(type);
        for (let frame = 0; frame < 5; frame++) again = npcAppearanceKey(type);
        profiled = npcAppearanceKey(type, 7);
        npcAppearanceKey(type, 7);
    } finally {
        JSON.stringify = stringify;
    }
    assert.equal(builds, 2, "one build for the default profile and one for profile 7");
    assert.equal(again!, first);
    assert.notEqual(profiled, first, "a different face profile is a different appearance");
    assert.equal(npcAppearanceKey({ ...type } as NpcType), first, "an identical clone shares the key");
    type.modelIds = [26874];
    assert.notEqual(npcAppearanceKey(type), first, "a replaced model list is a new appearance");
    type.modelIds = [26873];
    assert.equal(npcAppearanceKey(type), first);
});

test("identical baked loc colors keep distinct unlit colors and face opacity", () => {
    const model = triangle();
    model.verticesX = Int32Array.of(0, 16, 0);
    model.verticesZ = Int32Array.of(0, 0, 16);
    model.faceColors1 = model.faceColors2 = model.faceColors3 = Int32Array.of(26);
    model.faceColors = Uint16Array.of(32);
    const buffer = new ModelHashBuffer(16);
    const first = getModelHash(buffer, model);
    model.faceColors[0] = 33;
    const second = getModelHash(buffer, model);
    assert.notEqual(first, second);
    model.faceAlphas![0] = 100;
    assert.notEqual(second, getModelHash(buffer, model));
});

function materialRule(
    base: number, texture: number, uvType: HdUvType, scale = 1, angle = 0, retainVanillaUvs = true,
): HdAuthoredMaterialRule {
    return [base, texture, uvType, scale, angle, 0, 0, 0, retainVanillaUvs, false];
}

test("authored material selection follows face order, raw cache texture ID and unlit AHSL", () => {
    const base = materialRule(2, 0, "BOX", 1, 0, false);
    const profile: HdAuthoredMaterialProfile = [
        base,
        [
            [materialRule(3, 0, "VANILLA"), [[[0, 2, 235], [5, 0, 5000]]]],
            [materialRule(4, 0, "BOX"), [[]]],
        ],
        { 0: materialRule(0, 5, "MODEL_XZ"), 23: materialRule(0, 6, "MODEL_XY", 1, 0, false) },
        null,
        [materialRule(1, 0, "VANILLA"), null],
        7,
    ];
    const select = (texture: number, face: number, alpha = 212) =>
        selectHdMaterialFromProfile(profile, texture >= 0 ? 23 : -1, texture, 5000, alpha, face, 2);
    assert.equal(select(0, 0)?.slot, 1, "ordered face material suppresses the cache texture");
    assert.equal(select(0, 1)?.slot, 5, "raw cache ID zero is distinct from packed index 23");
    assert.equal(select(0, 1)?.uvType, "VANILLA", "the child retains the stock mapping");
    assert.equal(select(23, 1)?.uvType, "MODEL_XY");
    assert.equal(select(-1, 1)?.slot, 3, "the first matching unlit AHSL rule wins");
    assert.equal(select(-1, 1, 240)?.slot, 4);
    assert.equal(select(101, 1)?.slot, 7, "UV-only mapping keeps the original texture");
    assert.equal(selectHdMaterialFromProfile(profile, -1, 101, 5000, 255, 1, 2), undefined,
        "the projection-only row needs an available stock layer");
    const textureOverAll: HdAuthoredMaterialProfile = [materialRule(2, 8, "BOX"), [], profile[2]];
    assert.equal(selectHdMaterialFromProfile(textureOverAll, 23, 0, 5000, 255, 1, 2)?.slot, 8,
        "the top-level texture replaces every textured face before a texture-specific rule can match");
});

test("authored UV projection matches model-local, box, vanilla and custom mappings", () => {
    const model = triangle(0, 0, [0, 0, 128]);
    model.faceCount = 1;
    model.verticesX = Int32Array.of(0, 0, 0);
    model.verticesZ = Int32Array.of(0, -128, 0);
    model.hdUvOrientation = 512;
    model.uvs = Float32Array.of(0.125, 0.25, 0.375, 0.5, 0.625, 0.75);
    const out = new Float32Array(6);
    const project = (rule: HdAuthoredMaterialRule, texture = -1, customUVs?: readonly number[]) => {
        const selection = selectHdMaterialFromProfile([rule, [], {}, customUVs], 0, texture, 0, 255, 0, model.faceCount);
        assert.ok(selection);
        fillHdFaceUvs(out, selection, model, 0);
        return [...out].map(value => Number(value.toFixed(6)));
    };
    assert.deepEqual(project(materialRule(2, 0, "MODEL_XY")), [0.5, 0.5, 1.5, 0.5, 0.5, 1.5],
        "stock placement rotation is reversed before projection");
    assert.deepEqual(project(materialRule(2, 0, "MODEL_XY_MIRROR_A")), [0.5, 0.5, 1.5, 0.5, 1.5, 0.5]);
    assert.deepEqual(project(materialRule(2, 0, "MODEL_XY_MIRROR_B", 1, 512)), [0.5, 0.5, 0.5, 1.5, 1.5, 0.5]);
    assert.deepEqual(project([2, 0, "BOX", 2, 0, 0, 0, 512, true, false]), [0.75, 0.25, 0.75, 0.75, 0.25, 0.25],
        "the box projection uses the dominant normal axis and its rotation");
    assert.deepEqual(project(materialRule(2, 0, "WORLD_XZ")), [0, 0, 0, 0, 0, 0],
        "world projection uses the final drawn position on the GPU");
    const vanilla = materialRule(0, 2, "BOX");
    assert.deepEqual(project(vanilla, 0), [0, 0, 1, 0, 0, 1]);
    model.textureCoords = Int8Array.of(0);
    assert.deepEqual(project(vanilla, 0), [...model.uvs]);
    assert.deepEqual(project(vanilla, 0, [0.5, 0.5]), [...model.uvs], "mismatched custom UVs leave the fallback intact");
    assert.deepEqual(project(vanilla, 0, [-2, 1, 2, 3, 4, 5]), [-2, 1, 2, 3, 4, 5]);
});

test("packed authored UVs retain local repeats, and mesh keys retain orientation and mapping", () => {
    const uv = Float32Array.of(24.25, -23.75, 26.5, -23.75, 24.25, -20.5);
    fitHdFaceUvsForPacking(uv);
    assert.equal(uv[2] - uv[0], 2.25);
    assert.equal(uv[5] - uv[1], 3.25);
    const pixel = packHdAuthoredVertex(1023, uv[0], uv[1]);
    assert.equal(pixel >>> 22, 1023);
    assert.equal(FloatUtil.unpackFloat11(pixel & 0x7ff) % 1, -0.75);
    assert.equal(FloatUtil.unpackFloat11((pixel >>> 11) & 0x7ff) % 1, -0.75);

    const model = triangle();
    model.verticesX = Int32Array.of(0, 0, 128);
    model.verticesZ = Int32Array.of(0, 128, 0);
    model.uvs = Float32Array.of(0, 0, 1, 0, 0, 1);
    const buffer = new ModelHashBuffer(16);
    const vanilla = getModelHash(buffer, model);
    const neutral = getModelHash(buffer, model, true);
    model.hdUvOrientation = 512;
    const rotated = getModelHash(buffer, model, true);
    assert.notEqual(neutral, rotated);
    model.uvs[0] = 0.125;
    const projected = getModelHash(buffer, model, true);
    assert.notEqual(rotated, projected);
    model.indices1[0] = 1;
    assert.notEqual(projected, getModelHash(buffer, model, true));
    assert.equal(vanilla, getModelHash(buffer, model));
});

test("the scenery mesh writes the imported material and UVs beside its existing vertex data", () => {
    const model = triangle();
    model.faceTextures = undefined;
    model.faceCount = 1;
    model.verticesX = Int32Array.of(0, 128, 0);
    model.verticesZ = Int32Array.of(0, 0, 128);
    model.faceColors1 = model.faceColors2 = model.faceColors3 = Int32Array.of(41000);
    model.faceColors = Uint16Array.of((6 << 10) | (7 << 7));
    const woodenDoor = 1530;
    const profileIndex = hdAuthoredFaceProfileIndex("loc", woodenDoor);
    const profile = hdAuthoredMaterialProfile(profileIndex);
    assert.ok(profile?.[1].length);
    const handleMaterial = profile[1][0][0][0];
    assert.notEqual(handleMaterial, profile[0][0]);
    const pack = (faceProfile: number) => {
        const buffer = new SceneBuffer({} as TextureLoader, new Map(), 3, false, true);
        buffer.addModel(model, getModelFaces(model), undefined, false, undefined, false, woodenDoor, "loc",
            undefined, faceProfile);
        return buffer.vertexBuf.view;
    };
    const authored = pack(profileIndex);
    const neutral = pack(-1);
    const expectedUvs = [0, 0, 1, 0, 0, 1];
    for (let i = 0; i < 3; i++) {
        const start = i * VertexBuffer.HD_STRIDE;
        for (let offset = 0; offset < 12; offset += 4) {
            assert.equal(authored.getUint32(start + offset, true), neutral.getUint32(start + offset, true));
        }
        assert.equal(neutral.getUint32(start + 12, true), 0);
        assert.equal(authored.getUint32(start + 12, true),
            packHdAuthoredVertex(handleMaterial, expectedUvs[i * 2], expectedUvs[i * 2 + 1]));
    }
});

function authoredBlendFixture() {
    const locId = 750; // RLHD uses WATER_DROPS on its cache-textured faces.
    const faceProfile = hdAuthoredFaceProfileIndex("loc", locId);
    const slot = hdAuthoredMaterialProfile(faceProfile)![0][1];
    const model = triangle(0, 5);
    model.verticesX = Int32Array.of(0, 128, 0);
    model.verticesZ = Int32Array.of(0, 0, 128);
    model.verticesCount = model.usedVertexCount = 3;
    model.faceCount = 4;
    model.indices1 = Int32Array.of(0, 0, 0, 0);
    model.indices2 = Int32Array.of(1, 1, 1, 1);
    model.indices3 = Int32Array.of(2, 2, 2, 2);
    model.faceColors1 = model.faceColors2 = model.faceColors3 = Int32Array.of(1, 2, 3, 4);
    model.faceAlphas = Int8Array.of(0, 0, 0, 95);
    model.faceTextures = Int16Array.of(-1, 5, -1, 5);
    model.uvs = Float32Array.from({ length: 24 }, (_, i) => Number(i % 6 === 2 || i % 6 === 5));
    const textureLoader = { isTransparent: () => false } as unknown as TextureLoader;
    const scene = new SceneBuffer(textureLoader, new Map([[5, 0]]), 3, false, true);
    const placement: SceneModel = {
        model, hdFaceProfile: faceProfile, sceneX: 0, sceneZ: 0, sceneHeight: 0, heightOffset: 0,
        level: 0, contourGround: ContourGroundType.NONE, priority: 0, lowDetail: false, forceMerge: true,
        interactType: InteractType.LOC, interactId: locId,
    };
    return { scene, textureLoader, slot, placement };
}

test("a ready HD replacement switches only its stock-opaque faces to the blended pass", () => {
    const { scene, textureLoader, slot, placement } = authoredBlendFixture();
    const stock = new SceneBuffer(textureLoader, scene.textureIdIndexMap, 3);
    finishBuild(addSceneModels(new ModelHashBuffer(64), textureLoader, stock, [placement], true));
    const stockData = buildLocGeometryData(stock);
    assert.equal(stockData.vertexStride, 12);
    assert.deepEqual(stockData.drawRanges.map(range => [range[1], range.hdBlendSlot]), [[9, undefined]]);
    assert.deepEqual(stockData.drawRangesAlpha.map(range => [range[1], range.hdBlendSlot]), [[3, undefined]]);
    finishBuild(addSceneModels(new ModelHashBuffer(64), textureLoader, scene, [placement], true));
    const data = buildLocGeometryData(scene);
    const { drawRanges: opaque, drawRangesAlpha: alpha } = data;
    assert.deepEqual(opaque.map(range => range[1]), [6, 3]);
    assert.deepEqual(alpha.map(range => range[1]), [3, 3]);
    assert.equal(opaque[1].hdBlendSlot, slot);
    assert.equal(opaque[1], alpha[1], "both passes share the same flagged index span");
    assert.deepEqual(data.drawRangesLod[1], data.drawRangesLodAlpha[1], "LOD also shares the conditional span");
    assert.deepEqual(data.drawRangesInteract.map(range => [range[1], range.hdBlendSlot]), [[9, undefined]]);
    assert.deepEqual(data.drawRangesInteractAlpha.map(range => [range[1], range.hdBlendSlot]), [[3, undefined]]);

    const far = compactFarGeometry(data.vertices, data.indices, [data.drawRangesLod, data.drawRangesLodAlpha], data.vertexStride);
    const distantOpaque = far.ranges[0].find(range => range.hdBlendSlot === slot)!;
    const distantAlpha = far.ranges[1].find(range => range.hdBlendSlot === slot)!;
    assert.deepEqual(distantOpaque, distantAlpha);
    assert.equal(far.indices.length, 12, "far compaction writes the promoted span only once");

    require("./register-render-assets");
    (globalThis as any).self ??= globalThis;
    const { drawWithRoofPlaneFilter } = require("../render/render/draw2") as typeof import("../render/render/draw2");
    const { WebGPUMapSquare } = require("../render/webgpu/WebGPUMapSquare") as typeof import("../render/webgpu/WebGPUMapSquare");
    let ready = false;
    const isReady = (id: number) => {
        assert.equal(id, slot, "untagged ranges never query texture readiness");
        return ready;
    };
    let draws: number[] = [];
    const host = {
        osrsClient: { clientPlugins: { hdAuthoredAlphaReady: (_host: unknown, id: number) => isReady(id) } },
        roofFilteredDrawIndices: [], frameRoofTotalRangeCount: 0, frameRoofFilteredRangeCount: 0,
        draw: (_drawCall: unknown, ranges: typeof opaque, indices?: number[]) =>
            draws.push(...(indices ?? ranges.map((_, i) => i)).map(i => ranges[i][1])),
    } as any;
    const drawGl = (alphaPass: boolean) => {
        draws = [];
        drawWithRoofPlaneFilter(host, {} as any, alphaPass ? alpha : opaque, undefined, 3, undefined, false, alphaPass);
        return draws;
    };
    const depthOpaque = { mode: "opaque" }, depthAlpha = { mode: "alpha" };
    const gpuResources = {
        extensionActive: true, extension: { authoredAlphaReady: isReady },
        mapPipeline: (_stride: number, alpha: boolean, depth = false) => depth ? (alpha ? depthAlpha : depthOpaque) : {},
        depthTextureBindGroup: {},
        canvasFormat: "rgba8unorm", sampleCount: 1,
    };
    const gpu = Object.assign(Object.create(WebGPUMapSquare.prototype), {
        resources: gpuResources, device: {}, worldEntity: true, transformCount: 1,
        getRenderBaseTileX: () => 0, getRenderBaseTileY: () => 0,
        opaqueBatches: [{ ranges: opaque }], alphaBatches: [{ ranges: alpha }],
    });
    let pipeline: unknown;
    let pipelines: unknown[] = [];
    const pass = {
        setPipeline(value: unknown) { pipeline = value; },
        setBindGroup() {}, setVertexBuffer() {}, setIndexBuffer() {},
        drawIndexed(elements: number) { draws.push(elements); pipelines.push(pipeline); },
    };
    const drawGpu = (method: string) => {
        draws = [];
        pipelines = [];
        gpu[method](pass, 3, {});
        return draws;
    };
    for (const loaded of [false, true, false]) {
        ready = loaded;
        assert.deepEqual(drawGl(false), loaded ? [6] : [6, 3]);
        assert.deepEqual(drawGl(true), loaded ? [3, 3] : [3]);
        assert.deepEqual(drawGpu("drawOpaque"), loaded ? [6] : [6, 3]);
        assert.deepEqual(drawGpu("drawAlpha"), loaded ? [3, 3] : [3]);
        assert.deepEqual(drawGpu("drawDepth"), [6, 3, 3]);
        assert.deepEqual(pipelines, loaded
            ? [depthOpaque, depthAlpha, depthAlpha] : [depthOpaque, depthOpaque, depthAlpha]);
    }
    ready = true;
    gpuResources.extensionActive = false;
    assert.deepEqual(drawGpu("drawOpaque"), [6, 3]);
    assert.deepEqual(drawGpu("drawAlpha"), [3]);
});

test("animated authored blend spans follow the current frame and preserve pick topology", () => {
    const { scene, slot, placement } = authoredBlendFixture();
    const untextured = Object.assign(new Model(), placement.model, { faceTextures: Int16Array.of(-1, -1, -1, 5) });
    const first = scene.addModelAnimFrame(placement.model, false, undefined, false, placement.interactId);
    const second = scene.addModelAnimFrame(untextured, false, undefined, false, placement.interactId);
    const alphaFrame = scene.addModelAnimFrame(placement.model, true, undefined, false, placement.interactId);
    const anim = { frames: [first, second], framesAlpha: [alphaFrame, alphaFrame], hdRoutes: { opaque: [slot], alpha: [slot] } };
    const loc = { ...placement, entity: { seqId: 1, seqRandomStart: false, rotation: 0 } } as any;
    const metadata = scene.addLocAnimated({ anim, locs: [loc] }, loc);
    const data = buildLocGeometryData(scene);
    const geometry = {
        drawCall: { drawRanges: data.drawRanges },
        drawCallAlpha: { drawRanges: data.drawRangesAlpha },
        drawCallLod: { drawRanges: data.drawRangesLod },
        drawCallLodAlpha: { drawRanges: data.drawRangesLodAlpha },
    };
    let current = 0;
    const animated = { ...metadata, update() {}, drawFrame: () => current } as unknown as LocAnimated;
    const locs = [animated];
    const update = new LocAnimationUpdater();
    const count = (ranges: typeof data.drawRanges, alpha: boolean, ready: boolean) =>
        ranges.filter(range => hdSceneryPassMatches(range, alpha, () => ready, () => true)).map(range => range[1]);
    update.update(locs, geometry, {} as any, 0);
    assert.deepEqual(count(data.drawRanges, false, false), [6, 3]);
    assert.deepEqual(count(data.drawRanges, false, true), [6]);
    assert.deepEqual(count(data.drawRangesAlpha, true, true), [3, 3]);
    assert.equal(data.drawRanges[1][0], data.drawRangesAlpha[1][0]);
    assert.equal(first[1], 9, "the original frame remains available for interaction");
    assert.equal(data.drawRangesInteract.length, 1, "conditional spans add no interaction commands");
    current = 1;
    update.update(locs, geometry, {} as any, 1);
    assert.deepEqual(count(data.drawRanges, false, true), [9]);
    assert.deepEqual(count(data.drawRangesAlpha, true, true), [3, 0]);
    assert.deepEqual(count(data.drawRangesLodAlpha, true, true), [3, 0]);
});

test("authored leaf materials keep both sides of the real oak and ordinary tree canopies", () => {
    const cache = loadCache(loadCacheList(loadCacheInfos()).latest);
    const factory = getCacheLoaderFactory(cache.info, CacheSystem.fromFiles(cache.info, cache.files));
    const locTypes = factory.getLocTypeLoader();
    const textureLoader = factory.getTextureLoader();
    const models = new LocModelLoader(locTypes, factory.getModelLoader(), textureLoader,
        factory.getSeqTypeLoader(), factory.getSeqFrameLoader(), factory.getSkeletalSeqLoader());
    for (const [id, leaves] of [[10820, 42], [1276, 36], [1278, 54]]) {
        const model = models.getModelAnimated(locTypes.load(id), LocModelType.NORMAL, 0, -1, 0);
        assert.ok(model);
        const scene = new SceneBuffer(textureLoader, new Map([[8, 0], [60, 1]]), model.verticesCount, false, true);
        const placement: SceneModel = {
            model, sceneX: 0, sceneZ: 0, sceneHeight: 0, heightOffset: 0, level: 0,
            contourGround: ContourGroundType.NONE, priority: 0, lowDetail: false, forceMerge: true,
            interactType: InteractType.LOC, interactId: id,
        };
        finishBuild(addSceneModels(new ModelHashBuffer(1024), textureLoader, scene, [placement], true));
        const geometry = buildLocGeometryData(scene);
        const submit = (hdEnabled: boolean, lod: boolean) => {
            const lists = lod ? [geometry.drawRangesLod, geometry.drawRangesLodAlpha]
                : [geometry.drawRanges, geometry.drawRangesAlpha];
            return lists.flatMap((ranges, pass) => ranges.filter(range =>
                hdSceneryPassMatches(range, pass === 1, () => hdEnabled, () => hdEnabled)));
        };
        const faces = getModelFaces(model).length;
        for (const lod of [false, true]) {
            assert.equal(submit(false, lod).reduce((sum, range) => sum + range[1], 0), faces * 3);
            assert.equal(submit(true, lod).filter(range => range.hdBackfaces)
                .reduce((sum, range) => sum + range[1], 0), leaves * 3);
        }
        const originalFaces = new Set<string>();
        for (const range of [...geometry.drawRangesInteract, ...geometry.drawRangesInteractAlpha]) {
            assert.equal(range.hdBackfaces, undefined);
            for (let offset = range[0] / 4; offset < range[0] / 4 + range[1]; offset += 3)
                originalFaces.add(geometry.indices.subarray(offset, offset + 3).join(","));
        }
        for (const range of submit(true, false).filter(range => range.hdBackfaces)) {
            for (let offset = range[0] / 4; offset < range[0] / 4 + range[1]; offset += 3) {
                const [a, b, c] = geometry.indices.subarray(offset, offset + 3);
                assert.ok(originalFaces.has(`${c},${b},${a}`), "the HD opposite side reuses the original foliage vertices");
            }
        }
        const alphaFrame = scene.addModelAnimFrame(model, true, undefined, false, id);
        const opaqueFrame = scene.addModelAnimFrame(model, false, undefined, false, id);
        const routedSides = [opaqueFrame, alphaFrame].flatMap(frame => Object.entries(frame.hdParts?.byRoute ?? {}))
            .filter(([route]) => (Number(route) & HD_BACKFACES_ROUTE) !== 0);
        assert.equal(routedSides.reduce((sum, [, range]) => sum + range[1], 0), leaves * 3,
            "posed scenery retains its authored reverse faces too");
    }
});

test("actor material selection preserves normals, fractional animation and the vanilla vertex words", () => {
    const model = triangle();
    model.faceTextures = undefined;
    model.faceCount = 1;
    model.verticesCount = model.usedVertexCount = 3;
    model.verticesX = Float32Array.of(0.25, 128, 0);
    model.verticesZ = Float32Array.of(0, 0, 128);
    model.faceColors1 = model.faceColors2 = model.faceColors3 = Int32Array.of(41000);
    model.faceColors = Uint16Array.of(12345);
    const normals = Uint16Array.of(packActorNormal(0, -1, 0), packActorNormal(0, -1, 0), packActorNormal(0, -1, 0));
    const man = 2;
    const profileIndex = hdAuthoredFaceProfileIndex("npc", man);
    const profile = hdAuthoredMaterialProfile(profileIndex);
    assert.ok(profile && profile[0][0] > 0);
    const pack = (faceProfile: number) => {
        const buffer = new SceneBuffer({} as TextureLoader, new Map(), 3, true);
        buffer.addModel(model, getModelFaces(model), undefined, true, normals, false, man, "npc", undefined, faceProfile);
        return buffer.vertexBuf.view;
    };
    const authored = pack(profileIndex);
    const neutral = pack(-1);
    const expectedUvs = [0, 0, 1, 0, 0, 1];
    assert.equal(authored.getUint32(16, true) & 1023, 256, "fractional positions remain in word five");
    for (let i = 0; i < 3; i++) {
        const start = i * ACTOR_VERTEX_STRIDE;
        for (let offset = 0; offset < ACTOR_AUTHORED_MATERIAL_OFFSET; offset += 4) {
            assert.equal(authored.getUint32(start + offset, true), neutral.getUint32(start + offset, true));
        }
        assert.equal(neutral.getUint32(start + ACTOR_AUTHORED_MATERIAL_OFFSET, true), 0);
        assert.equal(authored.getUint32(start + ACTOR_AUTHORED_MATERIAL_OFFSET, true),
            packHdAuthoredVertex(profile[0][0], expectedUvs[i * 2], expectedUvs[i * 2 + 1]));
    }
});

test("projectiles and spot animations with a shared ID retain separate face metadata", () => {
    const id = 1357; // Only the projectile has the Olm shadow override.
    const cache = new GfxCache({
        osrsClient: {
            spotAnimTypeLoader: { load: () => ({ sequenceId: -1, widthScale: 128, heightScale: 128, orientation: 0 }) },
            textureLoader: {},
        },
    } as any);
    const model = triangle();
    model.faceTextures = undefined;
    model.verticesCount = model.usedVertexCount = 3;
    model.faceCount = 1;
    model.verticesX = Int32Array.of(0, 16, 0);
    model.verticesZ = Int32Array.of(0, 0, 16);
    model.faceColors1 = model.faceColors2 = model.faceColors3 = Int32Array.of(100);
    cache.ensureBase = () => model;

    const graphic = cache.ensureFrameGeometry(id, 0, false);
    const projectile = cache.ensureFrameGeometry(id, 0, false, 0, "projectile");
    assert.ok(graphic?.vertices.length && projectile?.vertices.length);
    assert.deepEqual(projectile.indices, graphic.indices, "settings keep the same model geometry");
    assert.notDeepEqual(projectile.vertices, graphic.vertices, "only the projectile carries shadow flags");
    assert.equal(cache.ensureFrameGeometry(id, 0, false), graphic);
    assert.equal(cache.ensureFrameGeometry(id, 0, false, 0, "projectile"), projectile);

    const rope = 270;
    model.faceColors = Uint16Array.of(6 << 10);
    const projectileMaterial = cache.ensureFrameGeometry(rope, 0, false, 0, "projectile")!;
    const graphicWithSameId = cache.ensureFrameGeometry(rope, 0, false)!;
    const authoredWord = (vertices: Uint8Array) =>
        new DataView(vertices.buffer, vertices.byteOffset, vertices.byteLength).getUint32(ACTOR_AUTHORED_MATERIAL_OFFSET, true);
    const recipe = hdAuthoredMaterialProfile(hdAuthoredFaceProfileIndex("projectile", rope));
    assert.ok(recipe && recipe[0][0] > 0);
    assert.equal(authoredWord(projectileMaterial.vertices) >>> 22, recipe[0][0]);
    assert.equal(authoredWord(graphicWithSameId.vertices), 0);
});

test("character flat faces preserve stock normals by posed vertex index, with a geometric fallback", () => {
    const model = new Model();
    model.faceCount = 2;
    model.verticesCount = model.usedVertexCount = 5;
    model.verticesX = Int32Array.of(0, 128, 0, 0, 0);
    model.verticesY = Int32Array.of(0, 0, 128, 0, 0);
    model.verticesZ = Int32Array.of(0, 19, 0, 128, 0);
    model.indices1 = Int32Array.of(0, 4); // Same positions, separate stock vertices.
    model.indices2 = Int32Array.of(1, 2);
    model.indices3 = Int32Array.of(2, 3);
    model.faceRenderTypes = Int8Array.of(0, 1);
    model.faceColors1 = model.faceColors2 = Int32Array.of(100, 200);
    model.faceColors3 = Int32Array.of(100, -1);
    model.faceColors = Uint16Array.of(100, 200);

    const stock = Object.assign(new ModelData(), model);
    stock.calculateVertexNormals();
    const shared = stock.normals![2];
    const tiltedNormal = packActorNormal(shared.x, shared.y, shared.z);
    assert.notEqual(tiltedNormal, packActorNormal(0, 0, 1), "the posed triangle changes the cache normal");
    assert.equal(stock.normals![4].magnitude, 0, "duplicate positions keep their separate normal indices");

    const faces = getModelFaces(model);
    const pack = (preserve: boolean, npcId = -1) => {
        const buffer = new SceneBuffer({} as TextureLoader, new Map(), 6, true);
        buffer.addModel(model, faces, undefined, false, buildActorNormalData(model, model, preserve),
            false, npcId, "npc");
        return [0, 1, 2].map(corner =>
            buffer.vertexBuf.view.getUint32((corner + 3) * ACTOR_VERTEX_STRIDE + 12, true) >>> 16);
    };
    assert.deepEqual(pack(false), [ACTOR_FACE_NORMAL, ACTOR_FACE_NORMAL, ACTOR_FACE_NORMAL]);
    assert.deepEqual(pack(true), [ACTOR_FACE_NORMAL, tiltedNormal, ACTOR_FACE_NORMAL]);
    assert.equal(hdAuthoredModelFlags("npc", 11783) & HD_FACE_FLAT_NORMALS, HD_FACE_FLAT_NORMALS); // Ba-Ba boulder.
    assert.deepEqual(pack(true, 11783), pack(false), "authored flat normals take precedence");
});

test("scoped graphic profiles use live actor positions and the drawn instance's source tiles", () => {
    const map = { id: 1, getLocalTileSpan: () => 104, getRenderBaseTileX: () => 800, getRenderBaseTileY: () => 800 };
    const templates = createEmptyTemplateChunks();
    templates[2][1][2] = packTemplateChunk(1, 360, 1000, 1); // Maggot King arena.
    const inst: GfxInstance = { id: 1, spotId: 3998, startCycle: 0, anchor: "ground", loop: false,
        world: { tileX: 810, tileY: 819, level: 2 } };
    let npcX = 810;
    const renderer = {
        instanceActive: true, instanceTemplateChunks: templates, osrsClient: {
            npcEcs: { getWorldX: () => npcX * 128 + 64, getWorldY: () => 819 * 128 + 64, getLevel: () => 2 },
        },
    } as any;
    const maggotProfile = resolveGfxFaceProfile(renderer, map, inst);
    assert.ok(maggotProfile !== undefined && maggotProfile >= 0);
    assert.equal(resolveGfxFaceProfile(renderer, map, inst, { ecsId: 5 }), maggotProfile);
    npcX = 818;
    assert.equal(resolveGfxFaceProfile(renderer, map, inst, { ecsId: 5 }), undefined, "empty template uses the global fallback");

    renderer.instanceActive = false;
    renderer.osrsClient.worldViewManager = { getWorldViewByOverlayMapId: () => ({ templateChunks: templates }) };
    assert.equal(resolveGfxFaceProfile(renderer, map, inst), maggotProfile, "the deck owns its template grid");

    renderer.osrsClient.worldViewManager = undefined;
    let playerX = 2550;
    renderer.osrsClient.playerEcs = { getX: () => playerX * 128 + 64, getY: () => 2200 * 128 + 64, getLevel: () => 0 };
    const attached = { ...inst, spotId: 1448, world: undefined };
    const wyrmscraig = resolveGfxFaceProfile(renderer, map, attached, { pid: 1 });
    assert.ok(wyrmscraig !== undefined);
    assert.notEqual(wyrmscraig, hdAuthoredFaceProfileIndex("gfx", 1448));
    assert.equal(hdFaceFlagsForProfile(wyrmscraig, triangle(), 0, 0) & HD_FACE_PREFER_PVM_CASTER, 0,
        "Wyrmscraig neutralizes the global shadow rule");
    playerX = 2470;
    assert.equal(resolveGfxFaceProfile(renderer, map, attached, { pid: 1 }), hdAuthoredFaceProfileIndex("gfx", 1448));
});

test("neutral and authored graphic profiles retain separate CPU meshes and WebGL uploads", () => {
    (globalThis as any).self ??= globalThis;
    const { SpotAnimGpuCache } = require("../render/gfx/SpotAnimGpuCache");
    const id = 1448;
    const uploads: Uint8Array[] = [];
    const materialOffsets: number[] = [];
    const renderer = {
        osrsClient: {
            spotAnimTypeLoader: { load: () => ({ sequenceId: -1, widthScale: 128, heightScale: 128, orientation: 0 }) },
            textureLoader: {},
        },
        app: {
            createInterleavedBuffer(stride: number, vertices: Uint8Array) {
                assert.equal(stride, ACTOR_VERTEX_STRIDE);
                uploads.push(vertices);
                return { vertices };
            },
            createIndexBuffer: () => ({}),
            createVertexArray: () => ({
                vertexAttributeBuffer(location: number, _buffer: unknown, layout: { offset?: number }) {
                    if (location === 4) materialOffsets.push(layout.offset!);
                    return this;
                },
                indexBuffer() { return this; },
            }),
            createDrawCall: () => ({}),
        },
    } as any;
    const model = triangle(110);
    model.faceTextures = undefined;
    model.verticesCount = model.usedVertexCount = 3;
    model.faceCount = 1;
    model.verticesX = Int32Array.of(0, 16, 0);
    model.verticesZ = Int32Array.of(0, 0, 16);
    model.faceColors1 = model.faceColors2 = model.faceColors3 = Int32Array.of(100);
    const cache = new GfxCache(renderer);
    cache.ensureBase = () => model;

    const global = cache.ensureFrameGeometry(id, 0, true)!;
    const neutral = cache.ensureFrameGeometry(id, 0, true, 0, "gfx", -1)!;
    assert.notEqual(global.key, neutral.key);
    assert.deepEqual(global.indices, neutral.indices);
    assert.notDeepEqual(global.vertices, neutral.vertices);

    const gpuCache = new SpotAnimGpuCache(renderer, cache);
    const program = {};
    const globalUpload = gpuCache.getOrCreate(id, 0, true, "npc-alpha", program);
    const neutralUpload = gpuCache.getOrCreate(id, 0, true, "npc-alpha", program, 0, "gfx", -1);
    assert.deepEqual(uploads, [global.vertices, neutral.vertices]);
    assert.deepEqual(materialOffsets, [ACTOR_AUTHORED_MATERIAL_OFFSET, ACTOR_AUTHORED_MATERIAL_OFFSET]);
    assert.notEqual(globalUpload?.vb, neutralUpload?.vb);
    assert.equal(gpuCache.getOrCreate(id, 0, true, "npc-alpha", program)?.vb, globalUpload?.vb);
    assert.equal(uploads.length, 2);
});
