import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeHdosUnderwaterLocs, decodeHdosUnderwaterTerrain, importHdosUnderwater } from "../game/plugins/hdps/tools/import/HdosUnderwaterFormats";
import { UNDERWATER_REGION_BYTES } from "../common/cache/VisualUnderwater";
import { VISUAL_MODEL_NAMESPACE } from "../common/cache/VisualObject";

function terrain(): Int8Array {
    // Native um50_50 begins [2,42,129,0]. One-byte depth1 means8, unlike overworld's special zero.
    return Int8Array.from([2, 42, 129, 1, 1, 53, 0, ...new Uint8Array(4094)]);
}

test("native underwater terrain keeps source floor ids, shape/rotation and relative depths", () => {
    const row = decodeHdosUnderwaterTerrain(12850, terrain());
    const tiles = Buffer.from(row.tiles, "base64");
    assert.equal(tiles.length, UNDERWATER_REGION_BYTES);
    assert.deepEqual(Array.from(tiles.subarray(0, 8)), [1, 48, 42, 0, 0, 0, 0, 0]);
    assert.equal(row.regionId, 12850);
    assert.throws(() => decodeHdosUnderwaterTerrain(12850, terrain().subarray(0, -1)), /overflow/);
    assert.throws(() => decodeHdosUnderwaterTerrain(12850, Int8Array.from([...terrain(), 0])), /Trailing/);
    assert.throws(() => decodeHdosUnderwaterTerrain(65536, terrain()), /region/);
});

test("native underwater scenery uses delta-smart ids and stays on its own visual plane", () => {
    assert.deepEqual(decodeHdosUnderwaterLocs(Int8Array.from([3, 67, 43, 0, 0])), [[2, 1, 2, 10, 3]]);
    assert.deepEqual(decodeHdosUnderwaterLocs(Int8Array.from([255, 255, 5, 1, 0, 0, 0])), [[32771, 0, 0, 0, 0]]);
    assert.throws(() => decodeHdosUnderwaterLocs(Int8Array.from([1, 144, 1, 0, 0, 0])), /single region plane/);
    assert.throws(() => decodeHdosUnderwaterLocs(Int8Array.from([1, 1])), /overflow/);
    assert.throws(() => decodeHdosUnderwaterLocs(Int8Array.from([0, 0])), /Trailing/);
});

test("underwater import resolves native definitions globally without overwriting gameplay ids", () => {
    const floors: [boolean, number][] = [];
    const result = importHdosUnderwater({
        maps: { getArchiveId: name => name === "um50_50" ? 2394 : name === "ul50_50" ? 2395 : -1,
            getFile: archive => ({ data: archive === 2394 ? terrain() : Int8Array.from([3, 67, 43, 0, 0]) }) as any },
        floor: (overlay, id) => { floors.push([overlay, id]); return overlay
            ? Int8Array.from([1, 255, 0, 255, 5, 13, 0x12, 0x2b, 0x3d, 14, 16, 0])
            : Int8Array.from([1, 0x33, 0x72, 0x0a, 0]); },
        object: id => { assert.equal(id, 2); return Int8Array.from([1, 1, 0, 7, 10, 14, 2, 15, 3, 24, 0, 5, 94, 0]); },
        aliasModel: id => VISUAL_MODEL_NAMESPACE + id,
        aliasTexture: id => id + 10000,
    });
    assert.deepEqual(floors, [[false, 47], [true, 41]], "native stream floor ids are one-based, independently of OSRS mappings");
    const { underwater, report } = result;
    assert.equal(report.regions, 1); assert.equal(report.locs, 1);
    assert.equal(underwater.overlays[0].hideUnderlay, false);
    assert.equal(underwater.overlays[0].underwaterColor, 0x122b3d);
    assert.equal(underwater.overlays[0].waterOpacity, 16);
    assert.deepEqual(underwater.objects[0].models, [[VISUAL_MODEL_NAMESPACE + 7]]);
    assert.equal(underwater.objects[0].width, 2); assert.equal(underwater.objects[0].length, 3);
    assert.equal(underwater.objects[0].sequenceId, 5);
    assert.equal(underwater.objects[0].contourGroundType, 4, "native scenery can align to both bed and surface height maps");
});
