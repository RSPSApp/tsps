import assert from "node:assert/strict";
import { HdLights, collectHdLights, isHdLightSourceFace, writeHdPlayerLight, type HdLightsHost } from "../game/plugins/hd/HdLights";
import { HdLightGrid, hdLightBudgets, HD_LIGHT_GRID_WIDTH, HD_LIGHT_GRID_HEIGHT } from "../game/plugins/hd/HdLightGrid";
import { HD_LIGHT_SOURCE_FACE } from "../game/plugins/hd/HdModelShading";
import { SceneBuffer, getModelFaces } from "../render/buffer/SceneBuffer";
import { CacheSystem } from "../rs/cache/CacheSystem";
import { getCacheLoaderFactory } from "../rs/cache/loader/CacheLoaderFactory";
import { loadCache, loadCacheInfos, loadCacheList } from "../scripts/cache/load-util";

const info = loadCacheList(loadCacheInfos()).latest;
const factory = getCacheLoaderFactory(info, CacheSystem.fromFiles(info, loadCache(info).files));
const textures = factory.getTextureLoader();
for (const id of [196, 205]) {
    const loc = factory.getLocTypeLoader().load(id);
    const data = factory.getModelLoader().getModel(loc.models[0][0])!;
    const model = data.light(textures, 64, 850, -30, -50, -30);
    let sources = 0, frames = 0;
    for (let f = 0; f < model.faceCount; f++) {
        const lit = isHdLightSourceFace(id, model, f);
        if (((model.faceColors[f] >> 7) & 7) === 0) {
            assert.equal(lit, false, "metal frames must still receive normal lighting");
            frames++;
        }
        assert.equal(isHdLightSourceFace(-1, model, f), false, "ordinary scenery cannot become emissive");
        if (lit) sources++;
    }
    assert.ok(sources > 0 && frames > 0, `cache object ${id} has separate source and frame faces`);
    for (const animated of [false, true]) {
        const buffer = new SceneBuffer(textures, new Map(), 128, false, true);
        if (animated) buffer.addModelAnimFrame(model, false, undefined, false, id);
        else buffer.addModel(model, getModelFaces(model), undefined, true, undefined, false, id);
        let marked = 0;
        for (let v = 0; v < buffer.vertexCount(); v++) {
            const word = buffer.vertexBuf.view.getUint32(v * buffer.vertexBuf.stride, true);
            const lowTextureBits = buffer.vertexBuf.view.getUint32(v * buffer.vertexBuf.stride + 8, true) & 31;
            const data = (lowTextureBits << 15) | (((word >>> 11) & 63) << 9) | (word & 511);
            if ((word & 0x600) === 0x600 && (data & HD_LIGHT_SOURCE_FACE) !== 0) marked++;
        }
        assert.ok(marked > 0 && marked < buffer.vertexCount(), "source marker survives packed static/animated geometry");
        if (!animated) {
            const vanilla = new SceneBuffer(textures, new Map(), 128);
            vanilla.addModel(model, getModelFaces(model));
            assert.equal(vanilla.indices.length, buffer.indices.length);
            for (let i = 0; i < buffer.indices.length; i++) {
                const litWord = buffer.vertexBuf.view.getUint32(buffer.indices.get(i) * buffer.vertexBuf.stride + 4, true);
                const vanillaWord = vanilla.vertexBuf.view.getUint32(vanilla.indices.get(i) * vanilla.vertexBuf.stride + 4, true);
                assert.equal(litWord, vanillaWord, "vanilla colours, alpha and geometry are preserved");
            }
        }
    }
}

const tile = 16 * 64 + 16, offsets = new Uint32Array(4097);
offsets.fill(1, tile + 1);
const host = {
    playerPosUni: [16.5, 16.5], getPlayerRawPlane: () => 0,
    sampleHeightAtExactPlane: () => -4,
    mapManager: { visibleMapCount: 1, visibleMaps: [{
        getRenderBaseWorldX: () => 0, getRenderBaseWorldY: () => 0,
        tileLocOffsetsByLevel: [offsets], tileLocIdsByLevel: [new Int32Array([205])],
        tileLocTypeRotByLevel: [new Uint8Array([69])],
    }] },
    osrsClient: { locTypeLoader: { load: () => ({ sizeX: 1, sizeY: 1 }) } },
};
const positions = new Float32Array(64), colors = new Float32Array(64);
assert.equal(collectHdLights(host, positions, colors, 0), 1);
assert.equal(colors[3], 7.5 / 12 * 0.75, "lamp spill is 25% dimmer");
assert.equal(positions[3], 450 / 128, "light radius is unchanged");
assert.equal(colors[0], 1, "light keeps its warm colour");

const lightOptions = { objectLights: false, npcLights: true, petLights: true, thrallLights: true,
    spotanimLights: true, projectileLights: true };
const objectLights = new HdLights();
const torchOptions = { ...lightOptions, objectLights: true };
assert.equal(objectLights.collect(host, positions, colors, 0, 1, torchOptions), 1);
const torchRadius = positions[3], torchStrength = colors[3];
assert.equal(objectLights.collect(host, positions, colors, 0, 1,
    { ...torchOptions, objectLightStrength: 200, objectLightRange: 150 }), 1);
assert.equal(colors[3], torchStrength * 2);
assert.equal(positions[3], torchRadius * 1.5);
assert.equal(objectLights.collect(host, positions, colors, 0, 1, { ...torchOptions, objectLightStrength: 0 }), 0);
const personal = new Float32Array(8);
const personalOptions = { playerLight: true, playerLightStrength: 200, playerLightRange: 12, playerLightFadeStart: 50 };
writeHdPlayerLight(host, personalOptions, 0, true, personal);
assert.deepEqual([...personal], [16.5, -5.25, 16.5, 12, 2, 0.5, 0, 0]);
writeHdPlayerLight({ ...host, playerPosUni: [17.5, 19.5] }, personalOptions, 0, true, personal);
assert.deepEqual([...personal], [17.5, -5.25, 19.5, 12, 2, 0.5, 0, 0]);
writeHdPlayerLight(host, { ...personalOptions, playerLight: false }, 0, true, personal);
assert.ok(personal.every(value => value === 0), "disabling player light clears the previous position and strength");
writeHdPlayerLight(host, personalOptions, 0, false, personal);
assert.ok(personal.every(value => value === 0), "the personal light stays disabled before login");

const npcTypes = [2, 1632, 10878]; // Spectre, lazy hellcat and lesser ghostly thrall from upstream gamevals.
const npcSequence = [-1, -1, -1];
const npcTypeLoader = factory.getNpcTypeLoader();
assert.equal(npcTypeLoader.load(npcTypes[0]).isFollower, false);
assert.equal(npcTypeLoader.load(npcTypes[1]).isFollower, true);
const entityHost = {
    ...host,
    osrsClient: {
        ...host.osrsClient,
        npcTypeLoader,
        spotAnimTypeLoader: factory.getSpotAnimTypeLoader(),
        npcEcs: {
            forEachActive: (visit: (i: number) => void) => npcTypes.forEach((_, i) => visit(i)),
            isLinked: () => true, getWorldViewId: () => -1,
            getWorldX: (i: number) => (16.5 + i) * 128, getWorldY: () => 16.5 * 128,
            getServerId: (i: number) => i + 12, getNpcTypeId: (i: number) => npcTypes[i],
            getLevel: () => 0, getRotation: () => 0, getSize: () => 1, getSeqId: (i: number) => npcSequence[i],
        },
    },
    gfxManager: { activeInstances: () => [{ id: 17, spotId: 90, startTimeMs: 0, endTimeMs: 800,
        world: { tileX: 16, tileY: 18, level: 0 } }] },
    getProjectileManager: () => ({ activeProjectiles: () => [[17, { projectileId: 1227, plane: 0, yaw: 0,
        hasStarted: () => true, getPosition: () => ({ x: 16.5 * 128, y: 17.5 * 128, z: -128 }) }]] }),
} as unknown as HdLightsHost;
const entityLights = new HdLights();
const collectEntities = (now: number, options = lightOptions) => entityLights.collect(entityHost, positions, colors, now, 1, options, now);
assert.equal(collectEntities(0), 0, "New sources fade in using the upstream duration");
assert.equal(collectEntities(400), 5, "NPC, pet, thrall and effects share the light list with object lights off");
assert.equal(positions[0], 16.5, "Nearest eligible source is first in the shared budget");
assert.equal(positions[1], -4 - 300 / 128, "NPC light adds the upstream height to the terrain origin");
assert.equal(collectEntities(401, { ...lightOptions, petLights: false, thrallLights: false }), 3);
npcSequence[0] = 1;
assert.equal(collectEntities(402, { ...lightOptions, petLights: false, thrallLights: false }), 2,
    "An NPC light with an animation allowlist leaves the budget when that animation changes");
assert.equal(collectEntities(403, { ...lightOptions, npcLights: false, petLights: false, thrallLights: false,
    spotanimLights: false }), 1);
assert.equal(positions[1], -1, "A projectile light follows its airborne position");
assert.equal(collectEntities(404, { ...lightOptions, npcLights: false, petLights: false, thrallLights: false,
    spotanimLights: false, projectileLights: false }), 0);
entityLights.dispose();

const lightGrid = new HdLightGrid();
const scenePositions = new Float32Array(100 * 4);
const sceneColors = new Float32Array(100 * 4);
for (let i = 0; i < 13; i++) {
    scenePositions.set([16.5, -2, 16.5, 2], i * 4);
    sceneColors.set([0.9, 0.6, 0.2, 0.5 + i], i * 4);
}
// A 100th light can still reach its own tile, even when nearer lights use every slot elsewhere.
scenePositions.set([42.5, -2, 11.5, 2], 99 * 4);
sceneColors.set([0.2, 0.4, 1, 1], 99 * 4);
const tileIndices = (x: number, z: number) => {
    const [left, bottom] = lightGrid.info;
    const offset = (z - bottom) * HD_LIGHT_GRID_WIDTH * 4 + (x - left) * 12;
    return Array.from(lightGrid.pixels.slice(offset, offset + 12));
};
for (const [mode, tile, count] of [["FEW", 4, 25], ["SOME", 8, 50], ["MANY", 12, 100]] as const) {
    assert.deepEqual(hdLightBudgets(mode), { tile, scene: count });
    lightGrid.update(16.5, 16.5, tile, count, scenePositions, sceneColors);
    assert.deepEqual(tileIndices(16, 16).slice(0, tile), Array.from({ length: tile }, (_, i) => 13 - i));
    assert.equal(tileIndices(42, 11)[0], count === 100 ? 100 : 0);
    assert.equal(tileIndices(34, 11)[0], 0, "Distant tiles do not evaluate lights beyond their own radius");
}
const packedRow = (HD_LIGHT_GRID_HEIGHT - 1) * HD_LIGHT_GRID_WIDTH * 4;
assert.deepEqual(Array.from(lightGrid.pixels.slice(packedRow + 99 * 8, packedRow + 99 * 8 + 4)), [42.5, -2, 11.5, 2]);
lightGrid.update(17.5, 18.5, 12, 0, scenePositions, sceneColors);
assert.deepEqual(Array.from(lightGrid.info.slice(0, 3)), [-31, -30, 0], "An empty grid disables tiled sampling");
console.log("HD lamp and torch tests passed");
