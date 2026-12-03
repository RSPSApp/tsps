import assert from "node:assert/strict";
import { test } from "node:test";
import { selectHdpsAssets } from "../game/plugins/hdps/src/HdpsAssets";
import { migrateHdpsModelChoices } from "../game/plugins/hdps/src/HdpsConfig";
import { withVisualAssets } from "../rs/cache/loader/VisualAssetLoaders";
import { visualModelId } from "../common/cache/VisualObject";
import type { VisualAssetBundle } from "../common/cache/VisualAssetBundle";
import { visualSequenceId } from "../common/cache/VisualAssetBundle";
import { decodeHdosKit, decodeHdosNpc } from "../game/plugins/hdps/tools/import/HdosActorFormats";
import { decodeHdosItem } from "../game/plugins/hdps/tools/import/HdosItemFormats";
import { decodeHdosObject } from "../game/plugins/hdps/tools/import/HdosObjectFormats";
import { ObjType } from "../rs/config/objtype/ObjType";
import { NpcType } from "../rs/config/npctype/NpcType";
import { IdkType } from "../rs/config/idktype/IdkType";
import { LocType } from "../rs/config/loctype/LocType";
import { UnderlayFloorType } from "../rs/config/floortype/UnderlayFloorType";
import { ModelData } from "../rs/model/ModelData";
import { PlayerModelLoader } from "../rs/config/player/PlayerModelLoader";
import { PlayerAppearance } from "../rs/config/player/PlayerAppearance";
import { PlayerChatheadFactory } from "../render/PlayerChatheadFactory";
import { replaceCustomDefinitions } from "../custom/definitions/CustomDefinitionStore";

const info: any = { name: "test", game: "oldschool", revision: 242, environment: "local", timestamp: "", size: 0 };
const aliases = { aliasModel: visualModelId, aliasTexture: (id: number) => 10000 + id };
const alias = visualModelId(7);
const bytes = Int8Array.from([0, 1, 3, 1, 11, 64, 65, 65, 16, 0, 74, 54, 54,
    0, 3, 0, 1, 0, 0, 255, 0, 0, 0, 0, 2, 0, 1, 0, 0, 0, 3]);
const baseModel = ModelData.decode(bytes);
const item = new ObjType(9, info); item.name = "Test gear"; item.model = item.maleModel = 7; item.wearPos = 4;
item.maleHeadModel = 7;
item.recolorFrom = [10]; item.recolorTo = [20]; item.retextureFrom = [30]; item.retextureTo = [40];
const npc = new NpcType(9, info); npc.modelIds = [7];
const kit = new IdkType(9, info); kit.modelIds = [7];
const loc = new LocType(9, info); loc.models = [[7]]; loc.modelTypes = [10];
const floor = new UnderlayFloorType(0, info); floor.rgbColor = 1;
const loader = <T>(value: T) => ({ load: () => value, getCount: () => 10, clearCache() {} });
const base: any = { getModelLoader: () => ({ getModel: () => baseModel }), getObjTypeLoader: () => loader(item),
    getNpcTypeLoader: () => loader(npc), getIdkTypeLoader: () => loader(kit), getLocTypeLoader: () => loader(loc),
    getUnderlayTypeLoader: () => loader(floor), getTextureLoader: () => ({ getTextureIds: () => [] }) };
const bundle: VisualAssetBundle = {
    format: 1, target: { game: info.game, revision: info.revision, cacheName: info.name }, source: { name: "test", sha256: "test" }, contentHash: "test-pack",
    models: [{ id: 7, data: Buffer.from(bytes).toString("base64") }], modelAliases: [[alias, 7]],
    objects: [decodeHdosObject(9, Int8Array.from([1, 1, 0, 7, 10, 0]), aliases)],
    kits: [decodeHdosKit(9, Int8Array.from([2, 1, 0, 7, 0]), aliases)],
    npcs: [decodeHdosNpc(9, Int8Array.from([1, 1, 0, 7, 0]), aliases)],
    items: [decodeHdosItem(9, Int8Array.from([1, 0, 7, 23, 0, 7, 90, 0, 7, 40, 1, 0, 1, 0, 2, 41, 1, 0, 3, 0, 4, 0]), aliases)],
    underlays: [{ id: 0, rgb: 1234, textureId: -1, textureSize: 128 }],
    textures: [{ id: 10000, size: 1, pixels: "AAAAAA==", averageHsl: 0, transparent: false,
        material: { animU: 0, animV: 0, alphaCutOff: 0, frameCount: 1, animSpeed: 0 } }],
    sequences: [], frames: [], bases: [],
};

test("NPC, player, world and item selections never replace another category's shared raw OSRS mesh", () => {
    const identities = new Set<string>();
    for (let bits = 0; bits < 16; bits++) {
        const npcModels = !!(bits & 1), playerModels = !!(bits & 2), worldModels = !!(bits & 4), itemIcons = !!(bits & 8);
        const selected = selectHdpsAssets(bundle, { npcModels, playerModels, worldModels, itemIcons, textures: true, animations: false });
        identities.add(selected.contentHash!);
        const factory = withVisualAssets(base, info, selected);
        assert.equal(factory.getModelLoader().nativeActorLighting, true);
        assert.equal(factory.getModelLoader().getModel(7), baseModel, "a native payload backed by OSRS id7 cannot change raw id7 for a disabled category");
        assert.equal(factory.getNpcTypeLoader().load(9).modelIds[0], npcModels ? alias : 7);
        assert.equal(factory.getIdkTypeLoader().load(9).modelIds[0], playerModels ? alias : 7);
        assert.equal(factory.getLocTypeLoader().load(9).models[0][0], worldModels ? alias : 7);
        assert.equal(factory.getUnderlayTypeLoader().load(0).rgbColor, worldModels ? 1234 : 1);
        const items = factory.getObjTypeLoader();
        const inventory = items.load(9), worn = items.loadWearable?.(9) ?? items.load(9);
        assert.equal(inventory.model, itemIcons ? alias : 7);
        assert.equal(worn.maleModel, playerModels ? alias : 7);
        assert.deepEqual(inventory.recolorTo, itemIcons ? [2] : [20]);
        assert.deepEqual(worn.recolorTo, playerModels ? [2] : [20]);
        assert.deepEqual(inventory.retextureTo, itemIcons ? [10004] : [40]);
        assert.deepEqual(worn.retextureTo, playerModels ? [10004] : [40]);
        if (playerModels && itemIcons) {
            assert.notEqual(inventory, worn); assert.notEqual(inventory.recolorTo, worn.recolorTo);
            inventory.recolorTo[0] = 99;
            assert.deepEqual(worn.recolorTo, [2], "inventory and equipment cannot share a mutable visual clone");
        }
        if (npcModels || playerModels || worldModels || itemIcons) {
            assert.deepEqual(Array.from(factory.getModelLoader().getModel(alias)!.faceDepthPriorities!), [11]);
            assert.equal(selected.textures.length, 1, "World off cannot remove texture resources used by enabled actor/item contexts");
        }
    }
    assert.equal(identities.size, 16, "every geometry combination has a separate persistent cache identity");
    assert.deepEqual(item.recolorTo, [20]); assert.deepEqual(item.retextureTo, [40]);
});

test("world mesh aliases preserve stock scenery fields and respect authored and server definitions", () => {
    const stock = new LocType(50008, info);
    stock.models = [[7, 20], [21]];
    stock.types = [10, 4];
    stock.transforms = [9, -1];
    stock.recolorTo = [30];
    stock.seqId = 123;
    const worldBase = { ...base, getLocTypeLoader: () => ({ ...loader(stock), load: (id: number) => id === stock.id ? stock : loc }) };
    const translated = visualModelId(12);
    const worldBundle: VisualAssetBundle = {
        ...bundle,
        models: [...bundle.models, { id: translated, data: bundle.models[0].data, textureIds: [[0, 10000]] }],
        worldModelAliases: [[7, translated]],
    };
    const assets = (worldModels: boolean, textures: boolean) => withVisualAssets(worldBase, info,
        selectHdpsAssets(worldBundle, { playerModels: true, worldModels, textures, animations: false }));
    try {
        const factory = assets(true, true);
        const locs = factory.getLocTypeLoader();
        const replacement = locs.load(stock.id);
        assert.deepEqual(replacement.models, [[translated, 20], [21]]);
        assert.deepEqual(replacement.types, [10, 4]);
        assert.deepEqual(replacement.transforms, [9, -1]);
        assert.deepEqual(replacement.recolorTo, [30]);
        assert.equal(replacement.seqId, 123);
        assert.deepEqual(stock.models, [[7, 20], [21]]);
        assert.deepEqual(locs.load(9).models, [[alias]]);
        assert.equal(factory.getModelLoader().getModel(7), baseModel);
        assert.equal(assets(false, true).getLocTypeLoader().load(stock.id), stock);
        assert.equal(assets(true, false).getLocTypeLoader().load(stock.id), stock);
        replaceCustomDefinitions([{ kind: "loc", id: stock.id, baseId: null, fields: { name: "Server loc" } }]);
        assert.equal(locs.load(stock.id), stock);
        replaceCustomDefinitions([]);
        assert.deepEqual(locs.load(stock.id).models, [[translated, 20], [21]]);
        assert.throws(() => withVisualAssets(worldBase, info, { ...worldBundle, worldModelAliases: [[7, 12]] }),
            /Invalid world model alias/);
    } finally { replaceCustomDefinitions([]); }
});

test("player equipment and chatheads resolve their context even when inventory visuals use the other mode", (t) => {
    t.mock.method(console, "log", () => {});
    t.mock.method(console, "warn", () => {});
    for (const playerModels of [false, true]) {
        const selected = selectHdpsAssets(bundle, { npcModels: false, worldModels: false, playerModels, itemIcons: !playerModels, textures: true, animations: false });
        const factory = withVisualAssets(base, info, selected);
        const requested: number[] = [];
        const player = new PlayerModelLoader({ load: () => ({ modelIds: [] }), getCount: () => 0 } as any, factory.getObjTypeLoader(),
            { getModel(id: number) { requested.push(id); return ModelData.decode(bytes); } } as any, {} as any);
        const equip = new Array<number>(12).fill(-1); equip[4] = 9;
        const appearance = new PlayerAppearance(0, [], new Array(7).fill(-1), equip);
        assert.ok(player.buildStaticModelFromEquipment(appearance, equip));
        assert.deepEqual(requested, [playerModels ? alias : 7]);
        requested.length = 0;
        const headEquip = new Array<number>(12).fill(-1); headEquip[0] = 9;
        const head = new PlayerChatheadFactory({ getModel(id: number) { requested.push(id); return ModelData.decode(bytes); } } as any,
            {} as any, { getCount: () => 1, load: () => ({ ifModelIds: [] }) } as any, factory.getObjTypeLoader());
        assert.ok(head.get(new PlayerAppearance(0, [], [0, 0, -1, -1, -1, -1, -1], headEquip)));
        assert.ok(requested.length > 0);
        assert.ok(requested.every(id => id === (playerModels ? alias : 7)), "equipped chatheads follow Players, independently of Item icons");
    }
});

test("scenery that needs a native default animation uses its vanilla mesh when that asset is disabled", () => {
    const animated = { ...bundle.objects![0], id: 10, visualSequenceId: visualSequenceId(21) };
    const source: VisualAssetBundle = { ...bundle, objects: [...bundle.objects!, animated], worldModelAliases: [[7, alias]] };
    const withAnimations = selectHdpsAssets(source, { worldModels: true, textures: true, animations: true });
    const withoutAnimations = selectHdpsAssets(source, { worldModels: true, textures: true, animations: false });
    assert.deepEqual(withAnimations.objects?.map(row => row.id), [9, 10]);
    assert.deepEqual(withoutAnimations.objects?.map(row => row.id), [9]);
    const factory = withVisualAssets(base, info, withoutAnimations);
    assert.equal(factory.getLocTypeLoader().load(10), loc);
    assert.deepEqual(factory.getLocTypeLoader().load(11).models, [[alias]]);
});

test("native NPC movement aliases follow the mesh category and animation settings", () => {
    const animated = { ...bundle.npcs![0], id: 10, visualIdleSequenceId: visualSequenceId(21) };
    const compactNpc = visualModelId(12);
    const source: VisualAssetBundle = { ...bundle, npcs: [...bundle.npcs!, animated],
        models: [...bundle.models, { id: compactNpc, data: bundle.models[0].data, textureIds: [[0, 10000]] }],
        npcModelAliases: [[7, compactNpc]] };
    assert.deepEqual(selectHdpsAssets(source, { npcModels: true, textures: true, animations: true }).npcs?.map(row => row.id), [9, 10]);
    const selected = selectHdpsAssets(source, { npcModels: true, worldModels: false, textures: true, animations: false });
    assert.deepEqual(selected.npcs?.map(row => row.id), [9]);
    const factory = withVisualAssets(base, info, selected);
    assert.deepEqual(factory.getNpcTypeLoader().load(9).modelIds, [alias]);
    assert.equal(factory.getNpcTypeLoader().load(10), npc);
    assert.deepEqual(factory.getNpcTypeLoader().load(11).modelIds, [compactNpc]);
    assert.equal(factory.getModelLoader().getModel(7), baseModel);
    assert.equal(factory.getLocTypeLoader().load(9), loc);
    for (const [npcModels, textures] of [[false, true], [true, false]]) {
        const without = selectHdpsAssets(source, { npcModels, textures, worldModels: true, animations: false });
        assert.equal(withVisualAssets(base, info, without).getNpcTypeLoader().load(11), npc);
    }
    assert.deepEqual(selectHdpsAssets(source, { npcModels: false, textures: true, animations: true }).npcs, []);
});

test("legacy models settings migrate once without overriding individual category or UI choices", () => {
    const values = new Map([["models", "false"], ["playerModels", "true"], ["interfaceTheme", "true"]]);
    const manager = { getConfiguration: (_group: string, key: string) => values.get(key),
        setConfiguration: (_group: string, key: string, value: unknown) => { values.set(key, String(value)); } };
    migrateHdpsModelChoices(manager);
    assert.deepEqual(["npcModels", "playerModels", "worldModels", "itemIcons", "interfaceTheme"].map(key => values.get(key)),
        ["false", "true", "false", "false", "true"]);
    values.set("npcModels", "true"); migrateHdpsModelChoices(manager);
    assert.equal(values.get("npcModels"), "true");
    const selected = selectHdpsAssets(bundle, { textures: true, animations: false });
    assert.equal(selectHdpsAssets({ ...bundle, sprites: [{ id: 0, data: "", width: 1, height: 1 }] },
        { textures: true, animations: false }).contentHash, selected.contentHash, "UI choices do not change geometry cache identity");
});
