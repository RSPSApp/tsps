import assert from "node:assert/strict";

import { ContourGroundType, SceneBuffer } from "../render/buffer/SceneBuffer";
import { addLocEntities } from "../render/loader/SdMapDataLoader";
import { getSceneLocs } from "../render/loc/SceneLocs";
import { CacheSystem } from "../rs/cache/CacheSystem";
import { getCacheLoaderFactory } from "../rs/cache/loader/CacheLoaderFactory";
import { LocModelLoader } from "../rs/config/loctype/LocModelLoader";
import { VarManager } from "../rs/config/vartype/VarManager";
import { LocLoadType, SceneBuilder } from "../rs/scene/SceneBuilder";
import { loadCache, loadCacheInfos, loadCacheList } from "../scripts/cache/load-util";

// An animated multiloc follows the ground when the variant it shows does. It took the map parent's
// setting: the Sophanem pyramid doors, whose models already hold the pyramid's slope, were sloped a
// second time and stretched up the wall. The other way round, the spirit trees' roots stayed level
// on a slope.
const info = loadCacheList(loadCacheInfos()).latest;
const cache = loadCache(info);
const factory: any = getCacheLoaderFactory(info, CacheSystem.fromFiles(info, cache.files));
const locTypeLoader = factory.getLocTypeLoader();
const textureLoader = factory.getTextureLoader();
const locModelLoader = new LocModelLoader(locTypeLoader, factory.getModelLoader(), textureLoader,
    factory.getSeqTypeLoader(), factory.getSeqFrameLoader(), factory.getSkeletalSeqLoader());
const builder = new SceneBuilder(info, factory.getMapFileLoader(), factory.getUnderlayTypeLoader(),
    factory.getOverlayTypeLoader(), locTypeLoader, locModelLoader, cache.xteas);
const border = 6;

/** The square's animated locs, by "id,x,y" of their centre in fine units, with the contour mode each is drawn with. */
function drawnContours(mapX: number, mapY: number) {
    const scene = builder.buildScene(mapX * 64 - border, mapY * 64 - border, 76, 76, true, LocLoadType.NO_MODELS);
    const { locEntities } = getSceneLocs(locTypeLoader, scene, border, 3);
    return (varbits: Record<number, number>) => {
        const vars = new VarManager(factory.getVarBitTypeLoader());
        for (const [id, value] of Object.entries(varbits)) vars.setVarbit(Number(id), value);
        const buffer = new SceneBuffer(textureLoader, new Map(), 1000);
        const groups = addLocEntities(builder.centerLocHeightWithSize, locModelLoader, vars, scene, [], [],
            buffer, locEntities);
        const drawn = new Map<string, ContourGroundType>();
        for (const loc of buffer.addLocAnimatedGroups(groups)) {
            const modes = [buffer.drawCommands[loc.drawRangeIndex], buffer.drawCommandsInteract[loc.drawRangeInteractIndex]]
                .map((command) => command.instances[0].contourGround);
            assert.equal(modes[0], modes[1], "the drawn and the interact pass agree");
            const follows = locTypeLoader.load(loc.locId).contourGroundType > 0;
            assert.equal(modes[0], follows ? ContourGroundType.VERTEX : ContourGroundType.CENTER_TILE,
                `loc ${loc.locId} is drawn as its own type says`);
            drawn.set(`${loc.locId},${loc.x},${loc.y}`, modes[0]);
        }
        return drawn;
    };
}

// The pyramid's four doors: parent, south-west tile, and the closed, opening and open variants.
const DOORS: Array<[number, number, number, number, number[]]> = [
    [26622, 2371, 3288, 2799, [20974, 20956, 20975]],
    [26623, 2372, 3293, 2794, [20977, 20976, 20978]],
    [26624, 2373, 3288, 2789, [20987, 20979, 21251]],
    [26625, 2374, 3283, 2794, [21253, 21252, 21254]],
];
const pyramid = drawnContours(51, 43);
for (const state of [0, 1, 2]) {
    const drawn = pyramid(Object.fromEntries(DOORS.map(([, varbit]) => [varbit, state])));
    for (const [parent, varbit, x, y, variants] of DOORS) {
        assert.ok(locTypeLoader.load(parent).contourGroundType > 0, `parent ${parent} follows the ground`);
        assert.equal(locTypeLoader.load(parent).transformVarbit, varbit);
        const key = `${variants[state]},${((x - 51 * 64) << 7) + 128},${((y - 43 * 64) << 7) + 128}`;
        assert.equal(drawn.get(key), ContourGroundType.CENTER_TILE, `door ${variants[state]} keeps its model's own slope`);
    }
}

// The other way round: the trail 50100 at (3325, 3477) follows the hillside, its parent 50685 does not.
assert.equal(locTypeLoader.load(50685).contourGroundType, 0);
const trail = drawnContours(51, 54)({ 9663: 1 });
assert.equal(trail.get(`50100,${((3325 - 51 * 64) << 7) + 64},${((3477 - 54 * 64) << 7) + 64}`),
    ContourGroundType.VERTEX, "the trail follows the hillside");
console.log("Multiloc ground contour regression passed");
