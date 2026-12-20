import assert from "node:assert/strict";

import { CacheSystem } from "../rs/cache/CacheSystem";
import { getCacheLoaderFactory } from "../rs/cache/loader/CacheLoaderFactory";
import { EquipmentSlot } from "../rs/config/player/Equipment";
import { Gender, PlayerAppearance } from "../rs/config/player/PlayerAppearance";
import { PlayerModelLoader } from "../rs/config/player/PlayerModelLoader";
import { decalRankAlpha } from "../render/buffer/ActorNormals";
import { readFileSync } from "node:fs";
import { loadCache, loadCacheInfos, loadCacheList } from "../scripts/cache/load-util";

// Issue 1884: a skillcape showed the legs through its hem and the lining through its emblem,
// because legs shared the cape's depth layer and the cape's own face priorities were flattened.
const cacheInfo = loadCacheList(loadCacheInfos()).latest;
const factory = getCacheLoaderFactory(cacheInfo, CacheSystem.fromFiles(cacheInfo, loadCache(cacheInfo).files));
const idkTypeLoader = factory.getIdkTypeLoader();
const objTypeLoader = factory.getObjTypeLoader();
const modelLoader = factory.getModelLoader();
const loader = new PlayerModelLoader(idkTypeLoader, objTypeLoader, modelLoader, factory.getTextureLoader());

const STRENGTH_CAPE_T = 9751;
const CABBAGE_CAPE = 13679;
const ICTHLARIN_SHROUD = 27265;
const appearance = PlayerAppearance.defaultMale(idkTypeLoader);
const expectedCapeLayers = new Map([[0, 0], [5, 4], [6, 6], [7, 7]]);
const assertCapeLayers = (itemId: number, label: string) => {
    const equip = new Array(14).fill(-1);
    equip[EquipmentSlot.CAPE] = itemId;
    const playerModel = loader.buildStaticModelFromEquipment(appearance, equip);
    assert.ok(playerModel, `${label}: the player model should build`);

    // Faces are merged kit by kit (parts 0..6), then the equipment: find the cape's face range.
    const ranges: Array<{ part: number; start: number; end: number; id: number }> = [];
    let offset = 0;
    for (let part = 0; part <= 6; part++) {
        const kitId = appearance.kits[part] ?? -1;
        if (kitId === -1) continue;
        for (const id of idkTypeLoader.load(kitId).modelIds ?? []) {
            const count = modelLoader.getModel(id)!.faceCount;
            ranges.push({ part, start: offset, end: offset + count, id });
            offset += count;
        }
    }

    const capeModelData = modelLoader.getModel(objTypeLoader.load(itemId).maleModel)!;
    const capeStart = offset;
    assert.equal(playerModel.faceCount, capeStart + capeModelData.faceCount, `${label}: cape faces append after the body`);

    const layersOf = (start: number, end: number) =>
        new Set(playerModel.faceRenderLayers!.subarray(start, end));
    for (const { part, start, end, id } of ranges) {
        if (part === 5 || part === 6) {
            assert.deepEqual([...layersOf(start, end)], [0], `${label}: legs and feet (${id}) stay under the cape`);
        }
    }

    // Keep the cape's cache priority order and widen the cloth-to-panel gap to two bias bands.
    const priorities = capeModelData.faceRenderPriorities;
    assert.ok(priorities, `${label}: cape model should have per-face priorities`);
    const seen = new Set<number>();
    const priorityCounts = new Map<number, number>();
    for (let f = 0; f < capeModelData.faceCount; f++) {
        const priority = priorities[f];
        assert.ok(expectedCapeLayers.has(priority), `${label}: unexpected cape priority ${priority}`);
        assert.equal(
            playerModel.faceRenderLayers![capeStart + f],
            expectedCapeLayers.get(priority),
            `${label}: cape face ${f} (priority ${priority})`,
        );
        seen.add(priority);
        priorityCounts.set(priority, (priorityCounts.get(priority) ?? 0) + 1);
    }
    assert.deepEqual([...seen].sort(), [0, 5, 6, 7], `${label}: expected all four cape priority groups`);
    if (itemId === CABBAGE_CAPE) {
        assert.equal(priorityCounts.get(7), 2, "Cabbage cape priority 7 is the pair of collar-detail faces");
        assert.ok((priorityCounts.get(6) ?? 0) > 2, "Cabbage cape priority 6 carries the broad panel/emblem group");
    }
    if (itemId === ICTHLARIN_SHROUD) {
        assert.equal(objTypeLoader.load(itemId).maleModel, 45250, "Icthlarin's shroud uses the reviewed cache model");
        assert.ok((priorityCounts.get(7) ?? 0) >= 50, "Icthlarin's shroud priority 7 carries its broad central emblem");
        const priority7Ys: number[] = [];
        for (let face = 0; face < capeModelData.faceCount; face++) {
            if (priorities[face] !== 7) continue;
            priority7Ys.push(
                capeModelData.verticesY[capeModelData.indices1[face]],
                capeModelData.verticesY[capeModelData.indices2[face]],
                capeModelData.verticesY[capeModelData.indices3[face]],
            );
        }
        assert.ok(Math.min(...priority7Ys) <= -150 && Math.max(...priority7Ys) >= -100,
            "Icthlarin's priority-7 faces span its central back emblem");
        const layerForPriority = (priority: number) =>
            playerModel.faceRenderLayers![capeStart + priorities.findIndex((value) => value === priority)];
        assert.ok(layerForPriority(7) > layerForPriority(6),
            "priority-7 shroud emblem remains above the priority-6 panel");
    }
};

// Keep the previously fixed Strength cape layering covered while reproducing Cabbage cape's
// angle-dependent emblem issue against its actual cache model.
assertCapeLayers(STRENGTH_CAPE_T, "Strength cape");
assertCapeLayers(CABBAGE_CAPE, "Cabbage cape");
assertCapeLayers(ICTHLARIN_SHROUD, "Icthlarin's shroud");

// Items with a single priority keep the old flat layer.
const whip = new Array(14).fill(-1);
whip[EquipmentSlot.WEAPON] = 4151;
const armed = loader.buildStaticModelFromEquipment(appearance, whip)!;
const whipFaces = modelLoader.getModel(objTypeLoader.load(4151).maleModel)!.faceCount;
assert.deepEqual([...new Set(armed.faceRenderLayers!.subarray(armed.faceCount - whipFaces))], [7]);

const female = PlayerAppearance.defaultFemale(idkTypeLoader);
assert.equal(female.gender, Gender.FEMALE);
const strengthCapeEquip = new Array(14).fill(-1);
strengthCapeEquip[EquipmentSlot.CAPE] = STRENGTH_CAPE_T;
assert.ok(loader.buildStaticModelFromEquipment(female, strengthCapeEquip), "the female Strength cape model should build");

// Issue 8763: a full helm's visor and the Lederhosen top's straps are decal faces drawn over the
// base at a higher cache priority. One flat layer per item made them z-fight with the base.
const build = (items: Array<[EquipmentSlot, number]>) => {
    const equip = new Array(14).fill(-1);
    for (const [slot, itemId] of items) equip[slot] = itemId;
    return loader.buildStaticModelFromEquipment(appearance, equip)!;
};
const partsOf = (itemId: number) => {
    const obj = objTypeLoader.load(itemId);
    return [obj.maleModel, obj.maleModel1, obj.maleModel2].filter((id) => id !== -1).map((id) => modelLoader.getModel(id)!);
};
const facesOf = (itemId: number) => partsOf(itemId).reduce((sum, part) => sum + part.faceCount, 0);
// Per model part of the item: [cache priority, [layers], [decal ranks]], the item's faces starting at start.
const byPriority = (model: ReturnType<typeof build>, itemId: number, start: number) => partsOf(itemId).map((part) => {
    const groups = new Map<number, [Set<number>, Set<number>]>();
    for (let f = 0; f < part.faceCount; f++, start++) {
        const priority = part.faceRenderPriorities?.[f] ?? -1;
        if (!groups.has(priority)) groups.set(priority, [new Set(), new Set()]);
        groups.get(priority)![0].add(model.faceRenderLayers![start]);
        groups.get(priority)![1].add(model.faceDecalRanks?.[start] ?? 0);
    }
    return [...groups].sort((x, y) => x[0] - y[0]).map(([priority, [layers, ranks]]) => [priority, [...layers], [...ranks]]);
});
const wornLayers = (slot: EquipmentSlot, itemId: number) => {
    const model = build([[slot, itemId]]);
    return byPriority(model, itemId, model.faceCount - facesOf(itemId));
};
// Kit faces by body part (0 head, 1 jaw, 3 arms, 4 hands), skipping kits the items hide.
const kitLayers = (model: ReturnType<typeof build>, itemIds: number[], parts: number[]) => {
    const kitPartOfSlot: Record<number, number> = { 4: 2, 6: 3, 7: 5, 8: 0, 9: 4, 10: 6, 11: 1 };
    const hidden = new Set(itemIds.flatMap((id) => {
        const obj = objTypeLoader.load(id);
        return [obj.wearPos2, obj.wearPos3].map((s) => kitPartOfSlot[s]).filter((part) => part !== undefined);
    }));
    const layers = new Set<number>();
    let offset = 0;
    for (let part = 0; part <= 6; part++) {
        const kitId = appearance.kits[part] ?? -1;
        if (kitId === -1 || hidden.has(part)) continue;
        for (const id of idkTypeLoader.load(kitId).modelIds ?? []) {
            const count = modelLoader.getModel(id)!.faceCount;
            if (parts.includes(part)) {
                for (let f = offset; f < offset + count; f++) {
                    layers.add(model.faceRenderLayers![f]);
                    assert.equal(model.faceDecalRanks?.[f] ?? 0, 0, "kits carry no decal rank");
                }
            }
            offset += count;
        }
    }
    assert.equal(offset + itemIds.reduce((sum, id) => sum + facesOf(id), 0), model.faceCount, "kit faces plus item faces make the model");
    return [...layers];
};

// Adamant full helm: 149 base faces at priority 6, the 8 visor faces at 7. The helm stays at layer 7
// with the kits; the visor lifts one decal step over it.
assert.deepEqual(wornLayers(EquipmentSlot.HEAD, 1161), [[[6, [7], [0]], [7, [7], [1]]]], "full helm visor sits a step over the helm");
// Karil's coif has four groups: one step each.
assert.deepEqual(wornLayers(EquipmentSlot.HEAD, 4732)[0].map(([, , ranks]) => ranks), [[0], [1], [2], [3]], "Karil's coif keeps four steps");

// A top-layer item's base keeps tying with what it covers, as before this fix: the hair under a hat,
// the arms and hands holding a shield or banner, all at layer 7 with the item.
const ROBIN_HOOD_HAT = 2581;
const DRAGON_SQ_SHIELD = 1187;
const WESTERN_BANNER = 13144;
for (const [slot, itemId, parts] of [
    [EquipmentSlot.HEAD, ROBIN_HOOD_HAT, [0, 1, 3, 4]],
    [EquipmentSlot.SHIELD, DRAGON_SQ_SHIELD, [0, 1, 3, 4]],
    [EquipmentSlot.WEAPON, WESTERN_BANNER, [0, 1, 3, 4]],
] as Array<[EquipmentSlot, number, number[]]>) {
    const model = build([[slot, itemId]]);
    const groups = byPriority(model, itemId, model.faceCount - facesOf(itemId)).flat();
    assert.ok(groups.length > 1, `item ${itemId} has decal groups`);
    assert.deepEqual([...new Set(groups.flatMap(([, layers]) => layers as number[]))], [7], `item ${itemId} stays at layer 7`);
    assert.deepEqual(kitLayers(model, [itemId], parts), [7], `the kits around item ${itemId} stay at layer 7`);
}

// A spread helm changes nothing around it: a Max cape keeps the layers it has without one, and the
// arms stay at 7 (lowering the cape under the helm let the arms and the helm's decals through it).
const SERPENTINE_HELM = 12931;
const MAX_CAPE = 13280;
const capeAlone = build([[EquipmentSlot.CAPE, MAX_CAPE]]);
const capeWithHelm = build([[EquipmentSlot.HEAD, SERPENTINE_HELM], [EquipmentSlot.CAPE, MAX_CAPE]]);
const capeGroups = byPriority(capeAlone, MAX_CAPE, capeAlone.faceCount - facesOf(MAX_CAPE));
assert.deepEqual(capeGroups, [[[1, [0], [0]], [4, [6], [0]], [5, [7], [0]]]], "Max cape: lining with the legs, cloth 6, trim 7");
assert.deepEqual(byPriority(capeWithHelm, MAX_CAPE, capeWithHelm.faceCount - facesOf(MAX_CAPE)), capeGroups, "a helm leaves the cape's layers alone");
const helmStart = capeWithHelm.faceCount - facesOf(MAX_CAPE) - facesOf(SERPENTINE_HELM);
assert.deepEqual(byPriority(capeWithHelm, SERPENTINE_HELM, helmStart), [[[5, [7], [0]], [6, [7], [1]], [7, [7], [2]]]], "Serpentine helm: layer 7, steps 0/1/2");
assert.deepEqual(kitLayers(capeWithHelm, [SERPENTINE_HELM, MAX_CAPE], [3, 4]), [7], "the arms stay at 7 with a helm and cape");

// Lederhosen top: shirt 2/3/4 spread like the torso kit, under the amulet (5); its arms stay flat.
assert.deepEqual(wornLayers(EquipmentSlot.BODY, 6180), [[[2, [0], [0]], [3, [1], [0]], [4, [3], [0]]], [[-1, [0], [0]]]], "Lederhosen straps keep their order");

// The rank reaches the shaders as opaque vertex alpha 255 - rank; translucent faces keep their alpha.
assert.deepEqual([decalRankAlpha(0xff, 0), decalRankAlpha(0xff, 1), decalRankAlpha(0xff, 3), decalRankAlpha(0x80, 2)], [0xff, 0xfe, 0xfc, 0x80]);
for (const file of ["render/shaders/player.vert.glsl", "render/webgpu/shaders/actor.wgsl.ts"]) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.match(source, /DECAL_RANK_BIAS/, `${file} lifts decal ranks`);
}

console.log("Player cape layer tests passed");
