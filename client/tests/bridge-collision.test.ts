import { strict as assert } from "node:assert";
import { resolve } from "node:path";

import { packTemplateChunk } from "../common/instance/InstanceTypes";
import { CacheSystem } from "../rs/cache/CacheSystem";
import { getCacheLoaderFactory } from "../rs/cache/loader/CacheLoaderFactory";
import { LocModelLoader } from "../rs/config/loctype/LocModelLoader";
import { LocModelType } from "../rs/config/loctype/LocModelType";
import { LOC_OVERRIDE_REMOVED } from "../rs/scene/LocOverride";
import { LocLoadType, SceneBuilder } from "../rs/scene/SceneBuilder";
import { Scene } from "../rs/scene/Scene";
import { loadCache, loadCacheInfos, loadCacheList } from "../scripts/cache/load-util";

// A bridge is stored a plane above where it is walked. Its scenery blocks the plane below, and so
// does every tile a loc on it touches, such as the bank beside a railing. The client must block
// what the server blocks, on the normal map and in an instance that copies the same chunks.
const SIZE = 104;
/** All that both keep: what stops a step and what stops a projectile. */
const FLAGS = 0x26ffff;
const WALL_NORTH = 0x2;
const WALL_SOUTH = 0x20;

const info = loadCacheList(loadCacheInfos()).latest;
const cache = loadCache(info);
const factory = getCacheLoaderFactory(info, CacheSystem.fromFiles(info, cache.files));
const locTypes = factory.getLocTypeLoader();
const builder = new SceneBuilder(info, factory.getMapFileLoader(), factory.getUnderlayTypeLoader(),
    factory.getOverlayTypeLoader(), locTypes, new LocModelLoader(locTypes, factory.getModelLoader(),
        factory.getTextureLoader(), factory.getSeqTypeLoader(), factory.getSeqFrameLoader(),
        factory.getSkeletalSeqLoader()), cache.xteas);

const buildNormal = (x: number, y: number) => builder.buildScene(x, y, SIZE, SIZE, false, LocLoadType.NO_MODELS);
const buildInstance = (x: number, y: number) => builder.buildInstanceScene(
    [0, 1, 2, 3].map((plane) => Array.from({ length: 13 }, (_, cx) => Array.from({ length: 13 }, (_, cy) =>
        packTemplateChunk(plane, x / 8 + cx, y / 8 + cy, 0)))),
    x, y, SIZE, SIZE, false, LocLoadType.NO_MODELS);
const isBridge = (scene: Scene, x: number, y: number) => (scene.tileRenderFlags[1][x][y] & 0x2) !== 0;

async function collisionIsTheServers(): Promise<void> {
    process.chdir(resolve(__dirname, "../../server"));
    const { CachePipeline } = await import("../../server/src/main/typescript/elvarg/game/cache/CachePipeline");
    const { ObjectDefinition } = await import("../../server/src/main/typescript/elvarg/game/definition/ObjectDefinition");
    const { RegionManager } = await import("../../server/src/main/typescript/elvarg/game/collision/RegionManager");
    await CachePipeline.initialize(process.cwd());
    try {
        await ObjectDefinition.init();
        await RegionManager.init();
        for (const [name, baseX, baseY] of [
            ["Lumbridge", 3200, 3200], ["Motherlode Mine", 3712, 5632], ["Vorkath", 2240, 4032],
            ["Theatre of Blood", 3136, 4416], ["Fortis Colosseum", 1792, 3072],
        ] as const) {
            for (const [kind, scene] of [["map", buildNormal(baseX, baseY)], ["instance", buildInstance(baseX, baseY)]] as const) {
                const wrong: string[] = [];
                let bridges = 0;
                // The outermost tiles are always blocked in a client's scene.
                for (let x = 2; x < SIZE - 8; x++) {
                    for (let y = 2; y < SIZE - 8; y++) {
                        if (isBridge(scene, x, y)) bridges++;
                        RegionManager.loadMapFiles(baseX + x, baseY + y);
                        for (let plane = 0; plane < 4; plane++) {
                            const client = scene.collisionMaps[plane].getFlag(x, y) & FLAGS;
                            const server = RegionManager.getClipping(baseX + x, baseY + y, plane, null) & FLAGS;
                            if (client !== server) wrong.push(`${baseX + x},${baseY + y},${plane}`);
                        }
                    }
                }
                assert.ok(bridges > 0, `${name} has bridges`);
                assert.deepEqual(wrong.slice(0, 5), [], `${name}, ${kind}: ${wrong.length} tiles differ from the server's`);
            }
        }
    } finally {
        CachePipeline.getStore().close();
    }
}

/** The server names a loc on a bridge by plane 0, where it is walked. */
function aRemovedLocBlocksNothing(): void {
    const RAILING = 814, x = 31, y = 61;
    for (const [kind, build] of [["map", buildNormal], ["instance", buildInstance]] as const) {
        const flags = () => build(3200, 3200).collisionMaps[0].getFlag(x, y) & FLAGS;
        assert.equal(flags(), 0x60, `${kind}: the railing and its neighbour`);
        builder.setLocOverride(x, y, 0, RAILING, LOC_OVERRIDE_REMOVED);
        assert.equal(flags(), 0x40, `${kind}: its neighbour alone`);
        builder.clearLocOverrides();
    }
}

// A wall on a bridge's edge blocks plane 0 on both sides of it, whether the map has it there or the
// server spawns or moves it there.
function changedLocsBlockTheSamePlane(): void {
    const WALL = 4;
    const wall = { sizeX: 1, sizeY: 1, contourGroundType: -1, isInteractive: 0, seqId: -1, clipType: 2, clipped: false, blocksProjectile: false };
    const walls = new SceneBuilder(info, {} as any, {} as any, {} as any, { load: () => wall } as any, {} as any, new Map());
    /** The map's locs: one wall on its tile's north edge, or none. */
    const stored = (...at: [] | [plane: number, x: number, y: number]) => {
        if (at.length === 0) return new Int8Array([0]);
        const position = ((at[0] << 12) | (at[1] << 6) | at[2]) + 1;
        return new Int8Array([WALL + 1, 0x80 | (position >> 8), position & 0xff, (LocModelType.WALL << 2) | 1, 0, 0]);
    };
    const check = (how: string, data: Int8Array) => {
        const scene = new Scene(4, 64, 64);
        scene.tileRenderFlags[1][20][30] = 2;
        walls.decodeLocs(scene, data, 0, 0, LocLoadType.NO_MODELS);
        scene.applyBridgeLinks();
        const flags = (plane: number) => [scene.collisionMaps[plane].getFlag(20, 30), scene.collisionMaps[plane].getFlag(20, 31)];
        assert.deepEqual(flags(0), [WALL_NORTH, WALL_SOUTH], `${how}: plane 0 of the bridge's tile and the bank's`);
        assert.deepEqual(flags(1), [0, 0], `${how}: nothing a plane up`);
    };

    check("stored", stored(1, 20, 30));
    walls.setLocSpawn(20, 30, 0, WALL, LocModelType.WALL, 1);
    check("spawned", stored());
    walls.clearLocSpawns();
    walls.setLocOverride(10, 10, 1, WALL, WALL, 1, 20, 30);
    check("moved", stored(1, 10, 10));
    walls.clearLocOverrides();

    const under = new Scene(4, 64, 64);
    under.tileRenderFlags[1][20][30] = 2;
    walls.decodeLocs(under, stored(0, 20, 30), 0, 0, LocLoadType.NO_MODELS);
    assert.ok(under.collisionMaps.every((map) => map.getFlag(20, 30) === 0), "what lies under a bridge blocks nothing");
}

collisionIsTheServers()
    .then(changedLocsBlockTheSamePlane)
    .then(aRemovedLocBlocksNothing)
    .then(() => console.log("Bridge collision: passed"))
    .catch((error) => { console.error(error); process.exitCode = 1; });
