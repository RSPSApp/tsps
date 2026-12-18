import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { ArchiveFile } from "../rs/cache/ArchiveFile";
import type { CacheIndex } from "../rs/cache/CacheIndex";
import type { HdpsUiAssets } from "../game/plugins/hdps/src/HdpsUiThemeData";
import { collectHdosFloorTextures, decodeHdosBase, decodeHdosFloor, decodeHdosFrame, decodeHdosSequence, decodeHdosTexture, parseCompactModelMapping, parseMapping, uiSpriteMappings } from "../game/plugins/hdps/tools/import/HdosFormats";
import { readHdosUiWidgetRules } from "../game/plugins/hdps/tools/import/HdosUiThemes";
import { mergeRuneLite2010Ui } from "../game/plugins/hdps/tools/import/RuneLite2010Ui";

test("widget theme rules retain inherited selectors and independently match repeated tables", () => {
    const rules = readHdosUiWidgetRules(`
[panel]
interface=12
scripts=[600, 601]
children=[3]
color=0x554433

[[panel.border]]
children=[6]
dynamicChildren=[0, 2]
color=0x112233
opacity=12

[[panel.border]]
children=[7]
dynamicChildren=true
color=0x111111
opacity=88
`, `
panel.color=0x123456
panel.border.opacity=140
overlay.color=0x9c463d32
`);
    assert.deepEqual(rules.widgets.map(rule => [rule.group, rule.scripts, rule.children, rule.dynamicChildren, rule.baseColor, rule.color, rule.opacity]), [
        [12, [600, 601], [6], [0, 2], 0x112233, 0x123456, 140],
        [12, [600, 601], [3], undefined, 0x112233, 0x123456, 140],
        [12, [600, 601], [7], true, 0x111111, 0x123456, 140],
        [12, [600, 601], [3], undefined, 0x111111, 0x123456, 140],
        [12, [600, 601], [3], undefined, 0x554433, 0x123456, undefined],
    ]);
    assert.equal(rules.colors?.overlay, 0x9c463d32);
});

test("native floor mappings preserve texture references and world scale with strict decoding", () => {
    const bytes = Int8Array.from([1, 0x28, 0x28, 0x20, 2, 2, 2, 3, 1, 0, 0]);
    const requested: number[] = [];
    const row = decodeHdosFloor(0, bytes, false, id => { requested.push(id); return 10000 + id; });
    assert.deepEqual(requested, [514]);
    assert.deepEqual(row, { id: 0, rgb: 0x282820, textureId: 10514, textureSize: 256 });
    assert.throws(() => decodeHdosFloor(0, bytes.subarray(0, -1), false, id => id), /overflow/);
    assert.throws(() => decodeHdosFloor(0, Int8Array.from([...bytes, 1]), false, id => id), /Trailing/);
    assert.throws(() => decodeHdosFloor(0, bytes, false, () => { throw new Error("unsupported shader"); }), /unsupported shader/);
});

test("regional floor dependencies cover sparse native underlays and overlays", () => {
    const files = new Map([
        [1, new Map([[160, Int8Array.of(2, 0x01, 0x10, 0)], [1, Int8Array.of(0)]])],
        [4, new Map([[211, Int8Array.of(3, 0x02, 0x33, 0)], [218, Int8Array.of(3, 0x04)],
            [229, Int8Array.of(3, 0x01, 0x10, 0)], [237, Int8Array.of(3, 0x02, 0x34, 0)]])],
    ]);
    const failures: unknown[] = [];
    const textures = collectHdosFloorTextures({
        getFileIds: archive => Int32Array.from(files.get(archive)?.keys() ?? []),
        getFile: (archive, id) => {
            const bytes = files.get(archive)?.get(id);
            return bytes && new ArchiveFile(id, archive, bytes);
        },
    }, id => {
        if (id === 0x234) throw new Error("unsupported shader");
        return 10000 + id;
    }, error => failures.push(error));
    assert.deepEqual(textures, new Set([10272, 10563]));
    assert.equal(failures.length, 2);
});

test("UI import selects named interface sprites and ignores unrelated or duplicate ids", () => {
    assert.deepEqual(uiSpriteMappings("tab/inventory=900\nchatbox/background=1017\nother/minimap_orb_frame=1071\nother/npc=55\nfixed_mode/duplicate=900\n../outside=1\ntab/negative=-1"), [
        { name: "tab/inventory", id: 900 }, { name: "chatbox/background", id: 1017 }, { name: "other/minimap_orb_frame", id: 1071 },
    ]);
});

test("RuneLite 2010 art replaces compatible gameframe roles while preserving historical ones", () => {
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "hdps-ui-test-"));
    try {
        const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAACEAAAAkCAYAAAAHKVPcAAAAPklEQVR4nO3OMRHAIAAAMYpmbNZLHcD0d3XAkijI871rj8vm7cCQ+JGIRCQiEYlIRCISkYhEJCIRiUhEIhI5TYQDeHhtiQ8AAAAASUVORK5CYII=", "base64");
        const source = path.join(scratch, "2010");
        fs.mkdirSync(source);
        for (const id of [1030, 1031, 1032]) fs.writeFileSync(path.join(source, `${id}.png`), png);
        const widths = new Map([[1030, 38], [1031, 72]]);
        const cache = {
            archiveExists: (id: number) => widths.has(id),
            getFile: (id: number, file: number) => {
                const width = widths.get(id);
                if (file !== 0 || width === undefined) return undefined;
                // One trimmed pixel in the full dimensions stored by the cache.
                const bytes = Int8Array.of(0, 0, 0, width, 0, 36, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 1);
                return new ArchiveFile(file, id, bytes);
            },
        } as CacheIndex;
        const historical = { id: "2010", name: "2010", sprites: [1030, 1031, 1017].map(id =>
            ({ id, width: 38, height: 36, data: "historical" })), widgets: [] };
        const bundle: HdpsUiAssets = { uiThemes: [historical] };
        assert.equal(mergeRuneLite2010Ui(bundle, scratch, cache), 1);
        const sprites = bundle.uiThemes?.[0].sprites ?? [];
        assert.deepEqual(sprites.map(({ id, data }) => [id, data]), [
            [1017, "historical"], [1030, png.toString("base64")], [1031, "historical"],
        ]);
    } finally {
        fs.rmSync(scratch, { recursive: true, force: true });
    }
});

test("HDOS mapping triples preserve source CRCs and reject malformed tables", () => {
    const bytes = Buffer.alloc(16);
    [1, 824, -1922936766, 9721].forEach((value, index) => bytes.writeInt32BE(value, index * 4));
    assert.deepEqual(parseMapping(bytes), [{ id: 824, crc: -1922936766, target: 9721 }]);
    assert.throws(() => parseMapping(bytes.subarray(0, 15)), /length/);
    assert.throws(() => parseMapping(Buffer.alloc(3)), /Truncated/);
});

test("compact model mappings keep unsigned ids and separate the base and native namespaces", () => {
    const bytes = Buffer.alloc(20);
    [3, 52008, 54027, 0, 52008, 54028, 1, 52009, 54029, 2]
        .forEach((value, index) => bytes.writeUInt16BE(value, index * 2));
    assert.deepEqual(parseCompactModelMapping(bytes), [
        { id: 52008, target: 54027, native: false },
        { id: 52008, target: 54028, native: true },
        { id: 52009, target: 54029, native: false },
    ]);
    assert.throws(() => parseCompactModelMapping(bytes.subarray(0, -1)), /length/);
    bytes.writeUInt16BE(52008, 14);
    assert.throws(() => parseCompactModelMapping(bytes), /Duplicate/);
    bytes.writeUInt16BE(3, 18);
    assert.throws(() => parseCompactModelMapping(bytes), /flag/);
});

test("HDOS flag opcode15 consumes no following sequence bytes", () => {
    const bytes = Int8Array.from([15, 1, 0, 2, 0, 1, 0, 2, 0, 3, 0, 4, 0, 5, 0, 5, 0]);
    const sequence = decodeHdosSequence(42, bytes);
    assert.deepEqual(sequence.frameLengths, [1, 2]);
    assert.deepEqual(sequence.frameIds, [0x50003, 0x50004]);
    assert.throws(() => decodeHdosSequence(42, bytes.subarray(0, -1)), /terminator/);
    assert.throws(() => decodeHdosSequence(42, Int8Array.from([...bytes, 1])), /trailing/);
    assert.throws(() => decodeHdosSequence(42, Int8Array.from([17, 0])), /Unsupported/);
});

test("ordinary HD frames combine their short header with the separate HD skeleton layout", () => {
    const base = decodeHdosBase(7, Int8Array.from([2, 0, 1, 1, 1, -1, -1, -1, -1, 1, 1, 0, 0]));
    assert.deepEqual(base.types, [0, 1]);
    assert.deepEqual(base.masks, [65535, 65535]);
    const frame = decodeHdosFrame(0x10002, Int8Array.from([0, 7, 2, 0, 1, 67]), base);
    assert.deepEqual(frame.groups, [1]);
    assert.deepEqual(frame.x, [3], "OSRS-style native frames must not receive the version610 translation shift");
    assert.deepEqual(frame.reset, [0]);
    assert.throws(() => decodeHdosFrame(0, Int8Array.from([0, 7, 0, 1]), base), /header/);
    assert.throws(() => decodeHdosBase(7, Int8Array.from([1, 7, 1, -1, -1, 0])), /unsupported transform/);
});

test("HD mip pixels preserve ARGB endian order and reject unported texture effects", () => {
    const metadata = Buffer.alloc(22);
    metadata.writeUInt16BE(0x3456, 8);
    const pixels = Buffer.alloc(16);
    [0xff112233, 0x80445566, 0, 0xff778899].forEach((argb, i) => pixels.writeUInt32BE(argb, i * 4));
    const texture = decodeHdosTexture(10001, new Int8Array(metadata), new Int8Array(pixels), 2);
    assert.equal(Buffer.from(texture.pixels, "base64").readUInt32LE(), 0xff112233);
    assert.equal(texture.averageHsl, 0x3456);
    assert.equal(texture.transparent, true);
    assert.equal(texture.material.alphaCutOff, 0, "fractional source alpha must not become a cutout");
    metadata[6] = 3;
    assert.throws(() => decodeHdosTexture(10001, new Int8Array(metadata), new Int8Array(pixels), 2), /material shader/);
    metadata[6] = 0;
    metadata[11] = metadata[12] = 1;
    metadata.writeFloatBE(3, 13);
    metadata.writeFloatBE(-6, 17);
    const scrolling = decodeHdosTexture(10001, new Int8Array(metadata), new Int8Array(pixels), 2);
    assert.equal(scrolling.material.animU, 3);
    assert.equal(scrolling.material.animV, -6);
    assert.equal(scrolling.material.animSpeed, 6);
    assert.equal(scrolling.material.frameCount, 1);
    const seconds = 2.25;
    assert.equal((seconds / 0.02) * scrolling.material.animV / 128, seconds * 50 * -6 / 128,
        "OSRS UV scrolling must preserve native shader-time units");
    metadata.writeFloatBE(0.5, 13);
    assert.throws(() => decodeHdosTexture(10001, new Int8Array(metadata), new Int8Array(pixels), 2), /UV scrolling/);
    metadata.writeFloatBE(128, 13);
    assert.throws(() => decodeHdosTexture(10001, new Int8Array(metadata), new Int8Array(pixels), 2), /UV scrolling/);
    metadata.writeFloatBE(3, 13);
    metadata[11] = 0;
    const clamped = decodeHdosTexture(10001, new Int8Array(metadata), new Int8Array(pixels), 2);
    assert.equal(clamped.color?.clampU, true);
    assert.equal(clamped.material.animU, 3);
    assert.equal(clamped.material.animV, -6);
});
