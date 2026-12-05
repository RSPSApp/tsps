import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeHdosKit } from "../game/plugins/hdps/tools/import/HdosActorFormats";
import { visualModelId } from "../common/cache/VisualObject";
import { withVisualKits } from "../rs/cache/loader/VisualKitLoader";
import { IdkType } from "../rs/config/idktype/IdkType";
import { ArchiveFile } from "../rs/cache/ArchiveFile";
import { ByteBuffer } from "../rs/io/ByteBuffer";
import { crc32 } from "../rs/util/Crc32";
import { PlayerAppearance } from "../rs/config/player/PlayerAppearance";
import { PlayerChatheadFactory } from "../render/PlayerChatheadFactory";
import { ModelData } from "../rs/model/ModelData";
import { importHdosKits } from "../game/plugins/hdps/tools/import/HdosKitMappings";

const aliases = { aliasModel: visualModelId, aliasTexture: (id: number) => 10000 + id };
const info: any = { game: "oldschool", name: "test", revision: 242, environment: "local", timestamp: "", size: 0 };

test("complete native kits replace changed OSRS model references and keep matching limb seams", () => {
    const arms = new IdkType(26, info), hands = new IdkType(34, info);
    arms.modelIds = [26632]; arms.bodyPartyId = 3;
    hands.modelIds = [10218]; hands.bodyPartyId = 4; hands.nonSelectable = true;
    const originals = new Map([[26, arms], [34, hands]]);
    const nativeArms = decodeHdosKit(26, Int8Array.from([1, 3, 2, 1, 0, 151, 0]), aliases);
    const nativeHands = decodeHdosKit(34, Int8Array.from([1, 4, 2, 1, 39, 234, 0]), aliases);
    const loader = withVisualKits({ load: id => originals.get(id)!, getCount: () => 400, clearCache() {} }, [nativeArms, nativeHands]);
    // The game updated the arm definition to a new mesh id. Replacing only the old
    // hand mesh leaves a 14-unit gap even in the rest pose, before GPU or animation.
    const seams = new Map([[26632, -114], [10218, -114], [visualModelId(151), -100], [visualModelId(10218), -100]]);
    assert.equal(Math.abs(seams.get(arms.modelIds[0])! - seams.get(nativeHands.modelIds[0])!), 14);
    assert.equal(seams.get(loader.load(26).modelIds[0]), seams.get(loader.load(34).modelIds[0]),
        "both body parts must resolve the native definition's model ids");
    assert.equal(loader.load(34).bodyPartyId, 4); assert.equal(loader.load(34).nonSelectable, true);
    assert.deepEqual(arms.modelIds, [26632], "native translation cannot mutate the original kit");
    assert.equal(loader.getCount(), 400);
});

test("native kit head, recolour and retexture references resolve fully with strict input validation", () => {
    const row = decodeHdosKit(3, Int8Array.from([1, 0, 60, 0, 9, 2, 1, 0, 7, 40, 1, 0, 1, 0, 2, 41, 1, 0, 3, 0, 4, 0]), aliases);
    assert.deepEqual(row.modelIds, [visualModelId(7)]);
    assert.deepEqual(row.ifModelIds, [visualModelId(9), -1, -1, -1, -1]);
    assert.deepEqual(row.recolorFrom, [1]); assert.deepEqual(row.recolorTo, [2]);
    assert.deepEqual(row.retextureFrom, [10003]); assert.deepEqual(row.retextureTo, [10004]);
    for (const bytes of [[1, 0], [2, 1, 0], [0, 1], [42, 0]]) {
        assert.throws(() => decodeHdosKit(3, Int8Array.from(bytes), aliases));
    }
    assert.throws(() => decodeHdosKit(3, Int8Array.from([2, 1, 0, 7, 0]), { ...aliases, aliasModel: () => -1 }), /model reference/);
    assert.throws(() => withVisualKits({} as any, [row, row]), /Invalid visual kit/);
    const wide = decodeHdosKit(3, Int8Array.of(1, 0, 5, 1, 0, 1, 0, 2, 70, 0, 1, 0, 3, 0), aliases);
    assert.deepEqual(wide.modelIds, [visualModelId(65538)]);
    assert.deepEqual(wide.ifModelIds, [visualModelId(65539), -1, -1, -1, -1], "native opcodes 5/70 preserve wide model references");
});

test("unmapped and changed styles use the first selectable native kit of the same body part before head assembly", () => {
    const native = new Map([
        [11, Int8Array.of(1, 1, 60, 0, 83, 0)],
        [10, Int8Array.of(1, 1, 60, 0, 82, 0)],
        [8, Int8Array.of(1, 1, 3, 60, 0, 81, 0)],
        [3, Int8Array.of(1, 0, 60, 0, 65, 0)],
        [0, Int8Array.of(1, 0, 60, 0, 64, 0)],
    ]);
    const stock = new Map([
        [0, Int8Array.of(1, 0, 70, 0, 0, 0, 63, 0)],
        [3, Int8Array.of(1, 0, 70, 0, 0, 0, 62, 0)],
        [10, Int8Array.of(1, 1, 70, 0, 0, 0, 81, 0)],
        [14, Int8Array.of(1, 1, 3, 70, 0, 0, 0, 80, 0)],
        [20, Int8Array.of(1, 4, 0)],
    ]);
    const index = (files: Map<number, Int8Array>) => ({
        getFileIds: () => Int32Array.from(files.keys()),
        getFile: (archive: number, id: number) => files.has(id) ? new ArchiveFile(id, archive, files.get(id)!) : undefined,
    });
    const skipped: string[] = [];
    const result = importHdosKits(index(native), index(stock), info, [
        { id: 3, crc: crc32(new Uint8Array(stock.get(3)!.buffer)) | 0, target: 3 },
        { id: 10, crc: crc32(new Uint8Array(stock.get(10)!.buffer)) | 0, target: 11 },
        { id: 14, crc: 123, target: 11 },
    ], aliases, reason => skipped.push(reason));
    const byId = new Map(result.kits.map(row => [row.id, row]));
    assert.deepEqual(byId.get(0)?.ifModelIds, [visualModelId(64), -1, -1, -1, -1],
        "a style absent from the native CRC map must never mix a stock head with a native jaw");
    assert.deepEqual(byId.get(3)?.ifModelIds, [visualModelId(65), -1, -1, -1, -1]);
    assert.deepEqual(byId.get(10)?.ifModelIds, [visualModelId(83), -1, -1, -1, -1], "verified mappings win over body-part defaults");
    assert.deepEqual(byId.get(14)?.ifModelIds, [visualModelId(82), -1, -1, -1, -1],
        "CRC mismatches also fall back, skipping non-selectable native kits and unordered index entries");
    assert.deepEqual(byId.get(20)?.modelIds, [], "a body part absent from the native cache is intentionally empty");
    assert.deepEqual(byId.get(20)?.ifModelIds, [-1, -1, -1, -1, -1]);
    assert.equal(result.fallbacks, 3);
    assert.equal(result.emptyFallbacks, 1);
    assert.deepEqual(skipped, ["kit CRC mismatch"]);

    const originals = new Map([...stock].map(([id, data]) => {
        const kit = new IdkType(id, info); kit.decode(new ByteBuffer(data)); return [id, kit];
    }));
    const loader = withVisualKits({ load: id => originals.get(id)!, getCount: () => 21, clearCache() {} }, result.kits);
    assert.equal(loader.load(14).nonSelectable, true, "the target's gameplay selection metadata is preserved");
    const loaded: number[] = [];
    const heads = new PlayerChatheadFactory({ getModel: id => {
        loaded.push(id);
        const model = new ModelData();
        Object.assign(model, { verticesCount: 3, faceCount: 1, textureFaceCount: 0,
            verticesX: Int32Array.of(id, id + 10, id), verticesY: Int32Array.of(0, 0, 10), verticesZ: new Int32Array(3),
            indices1: Int32Array.of(0), indices2: Int32Array.of(1), indices3: Int32Array.of(2), faceColors: Uint16Array.of(2000) });
        return model;
    } }, {} as any, loader);
    const head = heads.get(PlayerAppearance.defaultMale(loader))!;
    assert.ok(head && head.faceCount === 2, "both native parts reach actual chathead assembly");
    assert.deepEqual(loaded, [visualModelId(64), visualModelId(83)]);
    assert.deepEqual(originals.get(0)!.ifModelIds, [63, -1, -1, -1, -1], "base kit references remain immutable");
});
