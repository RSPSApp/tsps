import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeHdosItem } from "../game/plugins/hdps/tools/import/HdosItemFormats";
import { decodeHdosTexture } from "../game/plugins/hdps/tools/import/HdosFormats";
import type { VisualAssetBundle } from "../common/cache/VisualAssetBundle";
import { invalidateVisualAssetRevision } from "../common/cache/VisualAssetRevision";
import { visualModelId } from "../common/cache/VisualObject";
import { LiveCacheLoaderFactory } from "../rs/cache/loader/LiveCacheLoaderFactory";
import { withVisualAssets } from "../rs/cache/loader/VisualAssetLoaders";
import { withVisualItems } from "../rs/cache/loader/VisualItemLoader";
import { ObjModelLoader } from "../rs/config/objtype/ObjModelLoader";
import { ObjType } from "../rs/config/objtype/ObjType";
import { PlayerAppearance } from "../rs/config/player/PlayerAppearance";
import { PlayerModelLoader } from "../rs/config/player/PlayerModelLoader";
import { ModelData } from "../rs/model/ModelData";
import { CustomDefinitionLoader, replaceCustomDefinitions } from "../custom/definitions/CustomDefinitionStore";
import { CustomItemRegistry } from "../custom/items/CustomItemRegistry";
import { CustomObjTypeLoader } from "../custom/items/CustomObjTypeLoader";
import { GearTextureLoader } from "../custom/items/GearTextureLoader";
import { ItemIconRenderer } from "../ui/item/ItemIconRenderer";

const aliases = { aliasModel: visualModelId, aliasTexture: (id: number) => 10000 + id };
const info: any = { game: "oldschool", name: "test", revision: 242, environment: "local", timestamp: "", size: 0 };
const bytes = () => Int8Array.from([1, 0, 9, 23, 0, 7, 24, 0, 8, 25, 0, 10, 26, 0, 11,
    78, 0, 12, 79, 0, 13, 90, 0, 14, 91, 0, 15, 92, 0, 16, 93, 0, 17,
    4, 5, 220, 5, 0, 100, 6, 0, 200, 95, 1, 44, 7, 255, 251, 8, 0, 6,
    40, 1, 0, 1, 0, 2, 41, 1, 0, 3, 0, 4, 110, 0, 150, 111, 0, 160, 112, 0, 170,
    113, -2, 114, -3, 125, -5, 6, 7, 126, 8, -9, 10, 0]);

test("native item layouts retain all visual references without reading OSRS wearable offset bytes", () => {
    const row = decodeHdosItem(100, bytes(), aliases);
    assert.deepEqual([row.model, row.maleModel, row.maleModel1, row.maleModel2], [9, 7, 8, 12].map(visualModelId));
    assert.deepEqual([row.femaleModel, row.femaleModel1, row.femaleModel2], [10, 11, 13].map(visualModelId));
    assert.deepEqual([row.maleHeadModel, row.maleHeadModel2, row.femaleHeadModel, row.femaleHeadModel2], [14, 16, 15, 17].map(visualModelId));
    assert.deepEqual([row.zoom2d, row.xan2d, row.yan2d, row.zan2d, row.offsetX2d, row.offsetY2d], [1500, 100, 200, 300, -5, 6]);
    assert.deepEqual([row.manwearXOff, row.manwearYOff, row.manwearZOff, row.womanwearXOff, row.womanwearYOff, row.womanwearZOff], [-5, 6, 7, 8, -9, 10]);
    assert.deepEqual([row.resizeX, row.resizeY, row.resizeZ, row.ambient, row.contrast], [150, 160, 170, -2, -15]);
    assert.deepEqual(row.recolorFrom, [1]); assert.deepEqual(row.recolorTo, [2]);
    assert.deepEqual(row.retextureFrom, [10003]); assert.deepEqual(row.retextureTo, [10004]);
    assert.equal("wearPos" in row, false); assert.equal("noteTemplate" in row, false);
    const large = decodeHdosItem(100, Int8Array.from([44, 0, 1, 0, 1, 45, 0, 1, 0, 2, 48, 0, 1, 0, 3, 0]), aliases);
    assert.deepEqual([large.model, large.maleModel, large.femaleModel], [65537, 65538, 65539].map(visualModelId));
    assert.equal(large.maleHeadModel, -1);
    assert.equal(decodeHdosItem(100, Int8Array.from([110, 8, 0, 0]), aliases).resizeX, 2048, "native scales cannot silently pass through the OSRS scale clamp");
    assert.throws(() => decodeHdosItem(100, bytes().subarray(0, -1), aliases), /terminator/);
    assert.throws(() => decodeHdosItem(100, Int8Array.from([...bytes(), 0]), aliases), /trailing/);
    assert.throws(() => decodeHdosItem(100, Int8Array.from([42, 1, 2, 0]), aliases), /palette/);
    assert.throws(() => decodeHdosItem(100, Int8Array.from([14, 1, 0]), aliases), /opcode/);
    assert.throws(() => decodeHdosItem(100, Int8Array.from([125, 1, 0]), aliases), /overflow/);
    assert.throws(() => decodeHdosItem(100, bytes(), { ...aliases, aliasModel: () => -1 }), /model reference/);
    assert.throws(() => withVisualItems({} as any, [row, row]), /Invalid visual item/);
});

test("item translations preserve gameplay, equipment metadata and processed note links, with custom definitions taking precedence", () => {
    const original = new ObjType(50001, info);
    original.name = "Server armour"; original.model = 100; original.maleModel = 101;
    original.inventoryActions = [null, "Wear", null, null, "Drop"]; original.groundActions = [null, null, "Take", null, null];
    original.price = 999; original.isMembers = true; original.wearPos = 4; original.wearPos2 = 6; original.wearPos3 = 8;
    original.params = new Map([[451, 50]]); original.note = 12; original.noteTemplate = 799;
    original.notedId = 14; original.unnotedId = 15; original.placeholder = 16; original.placeholderTemplate = 17;
    (original as any).__postProcessed = true;
    const base = { load: () => original, getCount: () => 60000, clearCache() {} };
    const custom = new CustomDefinitionLoader(new CustomObjTypeLoader(base, info), "item");
    const loader = withVisualItems(custom, [decodeHdosItem(50001, bytes(), aliases)]);
    try {
        replaceCustomDefinitions([]); CustomItemRegistry.clear();
        const replacement = loader.load(50001);
        assert.notEqual(replacement, original); assert.equal(replacement.maleModel, visualModelId(7));
        for (const key of ["name", "inventoryActions", "groundActions", "wearPos", "wearPos2", "wearPos3", "price", "isMembers", "params",
            "note", "noteTemplate", "notedId", "unnotedId", "placeholder", "placeholderTemplate"] as const) assert.deepEqual(replacement[key], original[key]);
        assert.equal((replacement as any).__postProcessed, true);
        assert.deepEqual([original.model, original.maleModel], [100, 101]);
        replaceCustomDefinitions([{ kind: "item", id: 50001, baseId: null, fields: { name: "Custom armour", maleModel: 321 } }]);
        assert.equal(loader.load(50001).maleModel, 321);
        replaceCustomDefinitions([]);
        CustomItemRegistry.register({ id: 50001, objType: { name: "Custom gear", maleModel: 432 } });
        assert.equal(loader.load(50001).maleModel, 432);
        CustomItemRegistry.clear();
        assert.equal(loader.load(50001).maleModel, visualModelId(7));
        replacement.recolorTo[0] = 999;
        loader.clearCache();
        assert.deepEqual(loader.load(50001).recolorTo, [2], "item colour mutation cannot alter pack rows");
    } finally { replaceCustomDefinitions([]); CustomItemRegistry.clear(); }
});

test("complete native wearable definitions align equipment with native body kits in the actual player assembly", () => {
    function triangle(x: number, left: boolean): ModelData {
        const model = new ModelData(); model.verticesCount = 3; model.faceCount = 1; model.textureFaceCount = 0;
        model.verticesX = Int32Array.from([x, x + (left ? -10 : 10), x]);
        model.verticesY = Int32Array.from([0, 0, left ? 10 : -10]); model.verticesZ = new Int32Array(3);
        model.indices1 = Int32Array.from([0]); model.indices2 = Int32Array.from([1]); model.indices3 = Int32Array.from([2]);
        model.faceColors = Uint16Array.from([1000]); model.vertexSkins = new Int32Array(3);
        return model;
    }
    const original = new ObjType(100, info); original.maleModel = 99;
    const base = { load: () => original, getCount: () => 1000, clearCache() {} };
    const loader = withVisualItems(base, [decodeHdosItem(100, Int8Array.from([1, 0, 9, 23, 0, 7, 0]), aliases)]);
    const modelLoader = { getModel(id: number) {
        if (id === 99) return triangle(14, false);
        if (id === visualModelId(7)) return triangle(0, false);
        if (id === visualModelId(1)) return triangle(0, true);
        throw new Error(`Unexpected model ${id}`);
    } };
    const kits = { load: () => ({ modelIds: [visualModelId(1)] }) };
    const player = new PlayerModelLoader(kits as any, loader, modelLoader as any, {} as any);
    const appearance = new PlayerAppearance(0, [], [-1, -1, -1, -1, 34, -1, -1]);
    assert.equal(player.buildStaticModel(appearance, [original])!.verticesCount, 6, "modern gear and native hands leave separate wrist vertices");
    assert.equal(player.buildStaticModel(appearance, [loader.load(100)])!.verticesCount, 5, "the complete native item closes and welds the wrist seam");
});

test("inventory icons use the face colour when the material disables software texturing", () => {
    const texture = (id: number, software: number) => {
        const metadata = new Int8Array(22);
        metadata[0] = software;
        return decodeHdosTexture(id, metadata, Int8Array.from([-1, -1, -1, -1]), 1);
    };
    const bundle: VisualAssetBundle = {
        format: 1, target: { game: info.game, cacheName: info.name, revision: info.revision },
        source: { name: "test", sha256: "test" }, contentHash: "test",
        models: [], sequences: [], frames: [], bases: [], textures: [texture(10020, 0), texture(10021, 1)],
    };
    const base = { getTextureLoader: () => ({
        getTextureIds: () => [], isSd: () => true,
        getPixelsArgb: (_id: number, size: number) => new Int32Array(size * size).fill(-1),
    }) } as any;
    const live = new LiveCacheLoaderFactory(base);
    const textures = new GearTextureLoader(live.factory.getTextureLoader());
    const items = { load(id: number) { const item = new ObjType(id, info); item.model = id; return item; } } as any;
    const models = { getModel(textureId: number) {
        const model = new ModelData();
        model.verticesCount = 3; model.usedVertexCount = 3; model.faceCount = 1;
        model.verticesX = Int32Array.from([-32, -32, 32]);
        model.verticesY = Int32Array.from([-32, 32, -32]);
        model.verticesZ = new Int32Array(3);
        model.indices1 = Int32Array.of(0); model.indices2 = Int32Array.of(1); model.indices3 = Int32Array.of(2);
        model.faceColors = Uint16Array.of(10004);
        model.faceTextures = Int16Array.of(textureId === 10022 ? -1 : textureId);
        return model;
    } };
    const renderer = new ItemIconRenderer(items, models, textures);
    const pixels = (id: number): Int32Array => renderer["getItemSpriteEntry"](id, 1, 0, 0, 0, false)!.pixels;
    const baseline = pixels(10020);
    const faceColor = pixels(10022);
    assert.notDeepEqual(baseline, faceColor, "stock texture still shades the icon");
    live.replace(withVisualAssets(base, info, bundle));
    invalidateVisualAssetRevision();
    assert.deepEqual(pixels(10020), faceColor, "disabled texture leaves the original lit face colour intact");
    assert.deepEqual(pixels(10021), baseline, "enabled texture still reaches the icon rasterizer");
    assert.equal(new ObjModelLoader(items, models, textures).getModel(10020, 1)?.faceTextures[0], 10020,
        "the world model still uses the full material");
    live.replace(base);
    invalidateVisualAssetRevision();
    assert.deepEqual(pixels(10020), baseline, "removing the visual assets restores the original texture rendering");
});
