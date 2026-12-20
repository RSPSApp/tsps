import assert from "node:assert/strict";

import { CacheSystem } from "../rs/cache/CacheSystem";
import { getCacheLoaderFactory } from "../rs/cache/loader/CacheLoaderFactory";
import { EquipmentSlot } from "../rs/config/player/Equipment";
import { Gender, PlayerAppearance } from "../rs/config/player/PlayerAppearance";
import { PlayerModelLoader } from "../rs/config/player/PlayerModelLoader";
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
const wornLayers = (slot: EquipmentSlot, itemId: number) => {
    const equip = new Array(14).fill(-1);
    equip[slot] = itemId;
    const model = loader.buildStaticModelFromEquipment(appearance, equip)!;
    const obj = objTypeLoader.load(itemId);
    const parts = [obj.maleModel, obj.maleModel1, obj.maleModel2]
        .filter((id) => id !== -1)
        .map((id) => modelLoader.getModel(id)!);
    let start = model.faceCount - parts.reduce((sum, part) => sum + part.faceCount, 0);
    return parts.map((part) => {
        const byPriority = new Map<number, Set<number>>();
        for (let f = 0; f < part.faceCount; f++) {
            const priority = part.faceRenderPriorities?.[f] ?? -1;
            if (!byPriority.has(priority)) byPriority.set(priority, new Set());
            byPriority.get(priority)!.add(model.faceRenderLayers![start + f]);
        }
        start += part.faceCount;
        return [...byPriority].sort((a, b) => a[0] - b[0]).map(([priority, layers]) => [priority, [...layers]]);
    });
};
// Adamant full helm: 149 base faces at priority 6, the 8 visor faces at 7.
assert.deepEqual(wornLayers(EquipmentSlot.HEAD, 1161), [[[6, [6]], [7, [7]]]], "full helm visor sits a layer over the helm");

// An item whose base drops under its decals takes the kits it covers down with it: the hair under a
// Robin Hood hat, the arms and hands holding a weapon, must never draw through the item's base.
const kitLayersUnder = (slot: EquipmentSlot, itemId: number, parts: number[]) => {
    const equip = new Array(14).fill(-1);
    equip[slot] = itemId;
    const model = loader.buildStaticModelFromEquipment(appearance, equip)!;
    const obj = objTypeLoader.load(itemId);
    const itemFaces = [obj.maleModel, obj.maleModel1, obj.maleModel2]
        .filter((id) => id !== -1)
        .reduce((sum, id) => sum + modelLoader.getModel(id)!.faceCount, 0);
    const itemLayers = model.faceRenderLayers!.subarray(model.faceCount - itemFaces);
    // An item hides the kits named by its wearpos2/wearpos3 composition slots (head 8, jaw 11,
    // arms 6, hands 9); walk the kits the loader kept, in part order.
    const kitPartOfSlot: Record<number, number> = { 4: 2, 6: 3, 7: 5, 8: 0, 9: 4, 10: 6, 11: 1 };
    const hidden = new Set([obj.wearPos2, obj.wearPos3].map((s) => kitPartOfSlot[s]).filter((p) => p !== undefined));
    for (const part of parts) assert.ok(!hidden.has(part), `item ${itemId} must leave kit part ${part} showing`);
    const layers = new Set<number>();
    let offset = 0;
    for (let part = 0; part <= 6; part++) {
        const kitId = appearance.kits[part] ?? -1;
        if (kitId === -1 || hidden.has(part)) continue;
        for (const id of idkTypeLoader.load(kitId).modelIds ?? []) {
            const count = modelLoader.getModel(id)!.faceCount;
            if (parts.includes(part)) for (let f = offset; f < offset + count; f++) layers.add(model.faceRenderLayers![f]);
            offset += count;
        }
    }
    assert.equal(offset + itemFaces, model.faceCount, `item ${itemId}: kit faces plus item faces make the model`);
    return { item: new Set(itemLayers), kits: layers };
};
const ROBIN_HOOD_HAT = 2581;
const robin = kitLayersUnder(EquipmentSlot.HEAD, ROBIN_HOOD_HAT, [0, 1]);
assert.ok(robin.item.size > 1, "Robin Hood hat keeps its decals over its base");
assert.ok(Math.max(...robin.kits) <= Math.min(...robin.item), `the head kit stays under the hat's base: kits ${[...robin.kits]}, hat ${[...robin.item]}`);
const DRAGON_SQ_SHIELD = 1187;
const shield = kitLayersUnder(EquipmentSlot.SHIELD, DRAGON_SQ_SHIELD, [3, 4]);
assert.ok(shield.item.size > 1, "Dragon sq shield keeps its decals over its base");
assert.ok(Math.max(...shield.kits) <= Math.min(...shield.item), `arms and hands stay under the shield's base: kits ${[...shield.kits]}, shield ${[...shield.item]}`);
// Kits the item does not cover keep layer 7 (a hat leaves the hands alone).
assert.deepEqual([...kitLayersUnder(EquipmentSlot.HEAD, ROBIN_HOOD_HAT, [3, 4]).kits], [7], "a hat leaves the arm and hand kits at 7");
// A banner held overhead covers the head: the hair stays under the banner's base.
const WESTERN_BANNER = 13144;
const banner = kitLayersUnder(EquipmentSlot.WEAPON, WESTERN_BANNER, [0, 1]);
assert.ok(banner.item.size > 1, "Western banner keeps its decals over its base");
assert.ok(Math.max(...banner.kits) <= Math.min(...banner.item), `the head kit stays under the banner's base: kits ${[...banner.kits]}, banner ${[...banner.item]}`);

// A cape's upper groups must not rise over a spread head item's base: equipment merges in slot
// order, so the helm's faces come before the cape's at the end of the model.
const SERPENTINE_HELM = 12931;
const MAX_CAPE = 13280;
const helmAndCape = () => {
    const equip = new Array(14).fill(-1);
    equip[EquipmentSlot.HEAD] = SERPENTINE_HELM;
    equip[EquipmentSlot.CAPE] = MAX_CAPE;
    const model = loader.buildStaticModelFromEquipment(appearance, equip)!;
    const facesOf = (itemId: number) => {
        const obj = objTypeLoader.load(itemId);
        return [obj.maleModel, obj.maleModel1, obj.maleModel2].filter((id) => id !== -1).map((id) => modelLoader.getModel(id)!);
    };
    const capeParts = facesOf(MAX_CAPE);
    const capeFaces = capeParts.reduce((sum, part) => sum + part.faceCount, 0);
    const helmFaces = facesOf(SERPENTINE_HELM).reduce((sum, part) => sum + part.faceCount, 0);
    const end = model.faceCount;
    const capeLayerByPriority = new Map<number, Set<number>>();
    let f = end - capeFaces;
    for (const part of capeParts) {
        for (let i = 0; i < part.faceCount; i++, f++) {
            const priority = part.faceRenderPriorities![i];
            if (!capeLayerByPriority.has(priority)) capeLayerByPriority.set(priority, new Set());
            capeLayerByPriority.get(priority)!.add(model.faceRenderLayers![f]);
        }
    }
    return { helm: new Set(model.faceRenderLayers!.subarray(end - capeFaces - helmFaces, end - capeFaces)), cape: capeLayerByPriority };
};
const serpentine = helmAndCape();
assert.ok(serpentine.helm.size > 1, "Serpentine helm keeps its decals over its base");
const capeTop = Math.max(...[...serpentine.cape.values()].flatMap((layers) => [...layers]));
assert.ok(capeTop <= Math.min(...serpentine.helm), `the Max cape stays under the Serpentine helm's base: cape ${capeTop}, helm ${[...serpentine.helm]}`);
// Max cape priorities: 1 (lining), 4, 5. The lining stays with the legs; 5 stays over 4.
const capeLayer = (priority: number) => [...serpentine.cape.get(priority)!];
assert.deepEqual(capeLayer(1), [0], "the Max cape lining stays with the legs");
assert.ok(capeLayer(5)[0] > capeLayer(4)[0], `the Max cape keeps its 4 < 5 order: ${capeLayer(4)} / ${capeLayer(5)}`);

// Lederhosen top: shirt 2/3/4 spread like the torso kit, under the amulet (5); its arms stay flat.
assert.deepEqual(wornLayers(EquipmentSlot.BODY, 6180), [[[2, [0]], [3, [1]], [4, [3]]], [[-1, [0]]]], "Lederhosen straps keep their order");

console.log("Player cape layer tests passed");
