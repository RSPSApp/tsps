import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import path from "node:path";
import { decodeHdosTexture } from "../game/plugins/hdps/tools/import/HdosFormats";
import { HDPS_FILTERED_ALPHA_CUTOUT, HDPS_MATERIAL_LAYERS, HDPS_MATERIAL_TRANSFER, hdpsMaterialColor, hdpsMaterialColors } from "../game/plugins/hdps/src/HdpsMaterials";
import { hdpsSpecularTexel } from "../game/plugins/hdps/src/HdpsSpecular";
import { createHdpsProgram, HDPS_SCENE_SHADERS } from "../game/plugins/hdps/src/HdpsShader";
import { buildHdpsTextureAtlas } from "../game/plugins/hdps/src/HdpsTextureAtlas";
import { hdpsAmbientHsl } from "../game/plugins/hdps/src/HdpsNormals";

function material(effect: number, argument = 0): Int8Array {
    const bytes = new Uint8Array(22);
    bytes[6] = effect; bytes[7] = argument;
    bytes[11] = bytes[12] = 1;
    return new Int8Array(bytes);
}

test("native scenery preserves black and the full highlight range while actor palette bounds remain intact", () => {
    assert.equal(hdpsAmbientHsl(0, 89, true), 0);
    assert.equal(hdpsAmbientHsl(0, 89, false), 2);
    assert.equal(hdpsAmbientHsl(0x2a7f, 192, true), 0x2a7f);
    assert.equal(hdpsAmbientHsl(0x2a7f, 192, false), 0x2a7e);
    assert.equal(hdpsAmbientHsl(0x2a32, 80, true), 0x2a1f);
    assert.equal(hdpsAmbientHsl(0x2a32, 80, false), 0x2a1f);
});

test("ordinary and cutout native textures share unbiased mip levels while coverage remains separate", () => {
    const rows = [{ id: 10008, alphaCutOff: 0.5 }, { id: 10080, alphaCutOff: 0 }, { id: 10081, alphaCutOff: 0.5 }];
    const atlas = buildHdpsTextureAtlas(rows, {
        isSd: id => id !== 10081,
        getPixelsArgb: (id, size, flip) => {
            assert.equal(size, 2);
            assert.equal(flip, true);
            return id === 10008 ? Int32Array.of(0xff406020, 0, 0xff205040, 0) : new Int32Array(4).fill(0x80112233);
        },
    }, 3, 2);
    assert.deepEqual([...atlas.layers], [[10008, 0], [10080, 1]]);
    const mip = new DataView(atlas.levels[1].buffer);
    assert.equal(mip.getUint32(0, true), 0xff2a5535);
    assert.equal(mip.getUint32(4, true), 0x80112233);
    const table = hdpsMaterialColors(rows, new Map([[8, 1], [10008, 2], [10080, 3], [10081, 4]]), atlas.layers);
    assert.deepEqual([table[4], table[8], table[12], table[16]], [0, 2, 3, 1]);
    assert.deepEqual([table[7], table[11], table[15], table[19]], [0, HDPS_FILTERED_ALPHA_CUTOUT, 0, 0]);
});

test("native specular masks preserve their bytes while face alpha controls coverage", () => {
    const pixels = Buffer.alloc(16);
    [0xff112233, 0x80445566, 0x00112233, 0xff778899].forEach((argb, i) => pixels.writeUInt32BE(argb, i * 4));
    const texture = decodeHdosTexture(10007, material(1, 2), new Int8Array(pixels), 2);
    assert.equal(texture.transparent, false, "a zero reflection mask must not erase the surface");
    assert.equal(texture.material.alphaCutOff, 0);
    assert.equal(Buffer.from(texture.pixels, "base64").readUInt32LE(8), 0x00112233,
        "shading still needs the original mask and RGB values");
    assert.deepEqual(texture.color, { grayBlend: 0, brightness: 1, effect: 1, effectArgument: 2 });
    const table = hdpsMaterialColors([texture], new Map([[10007, 9]]));
    assert.deepEqual(Array.from(table.subarray(36, 40)), [1, 0, 1, 33]);
});

test("native emissive surfaces retain transparency and carry their own lighting mode", () => {
    const texture = decodeHdosTexture(10008, material(6), Int8Array.from([0, 0x11, 0x22, 0x33]), 1);
    assert.equal(texture.transparent, true);
    assert.equal(texture.color?.effect, 6);
    assert.equal(hdpsMaterialColors([texture], new Map([[10008, 10]]))[43], 6);
    for (const effect of [3, 255]) {
        assert.throws(() => decodeHdosTexture(10008, material(effect), new Int8Array(4), 1), /unported material shader/);
    }
});

test("native lava materials carry their authored transfer without modifying ordinary textures or alpha flags", () => {
    const rows = [
        { id: 10061, nativeMaterialId: 61, alphaCutOff: 0.5 },
        { id: 10521, nativeMaterialId: 521 },
        { id: 10110, nativeMaterialId: 110 },
        { id: 10001, nativeMaterialId: 1 },
        { id: 20061 },
    ];
    const table = hdpsMaterialColors(rows, new Map(rows.map(({ id }, i) => [id, i + 1])), new Map([[10061, 0]]));
    const secondRow = HDPS_MATERIAL_LAYERS * 4;
    const transfer = HDPS_MATERIAL_TRANSFER;
    assert.equal(table[7], HDPS_FILTERED_ALPHA_CUTOUT | transfer);
    assert.equal(table[11], transfer);
    assert.equal(table[15], transfer);
    assert.deepEqual(Array.from(table.subarray(secondRow + 4, secondRow + 24)), [
        1.96875, 1.96875, 0, 0,
        1.36328125, 1.36328125, 0, 0,
        1, 2.453125, 0, 0,
        0, 0, 0, 0,
        0, 0, 0, 0,
    ]);
});

test("material transfer uses cache provenance even when the runtime alias differs", () => {
    const decoded = decodeHdosTexture(20521, material(0), Int8Array.from([-1, 0x11, 0x22, 0x33]), 1);
    const texture = { ...decoded, pixels: { cache: "hdps", index: 30, archive: 522, file: 7 } };
    const cacheHash = "b3b4836d6c2a26db0a50838a9658edd6f61591fd0adf3dc9df63aa7e80d4db7a";
    assert.equal(hdpsMaterialColor(texture, cacheHash).nativeMaterialId, 521);
    assert.equal(hdpsMaterialColor(texture, "unknown source").nativeMaterialId, undefined);
    assert.equal(hdpsMaterialColor({ ...texture, pixels: { ...texture.pixels, index: 9 } }, cacheHash).nativeMaterialId, undefined);
});

test("native water materials blend using their volume alpha without source-image cutouts", () => {
    for (const effect of [2, 4, 5]) {
        const texture = decodeHdosTexture(10012, material(effect, 65), Int8Array.from([0, 0x11, 0x22, 0x33]), 1);
        assert.equal(texture.color?.effect, effect);
        assert.equal(texture.color?.effectArgument, 65);
        assert.equal(texture.transparent, true);
        assert.equal(texture.material.alphaCutOff, 0, "zero image alpha must not discard animated water-volume coverage");
    }
    for (const effect of [4, 5]) {
        const texture = decodeHdosTexture(10012, material(effect), Int8Array.from([-1, 0x11, 0x22, 0x33]), 1);
        assert.equal(texture.transparent, true, "the 2D fallback cannot classify procedural volume opacity");
    }
});

test("native material preprocessing normalizes legacy effects before shading", () => {
    const seven = decodeHdosTexture(10010, material(7), Int8Array.from([0, 0x11, 0x22, 0x33]), 1);
    assert.equal(seven.color?.effect, 1);
    assert.equal(seven.color?.effectArgument, 0);
    assert.equal(seven.transparent, false);
    const eight = decodeHdosTexture(10011, material(8, 57), Int8Array.from([0, 0x11, 0x22, 0x33]), 1);
    assert.equal(eight.color?.effect ?? 0, 0);
    assert.equal(eight.color?.effectArgument ?? 0, 0);
    assert.equal(eight.transparent, true);
});

test("native per-axis clamp flags remain independent of effect arguments and animation", () => {
    const metadata = material(1, 3);
    metadata[11] = 0;
    new DataView(metadata.buffer).setFloat32(13, 3);
    const texture = decodeHdosTexture(10009, metadata, Int8Array.from([-1, 0x11, 0x22, 0x33]), 1);
    assert.equal(texture.color?.clampU, true);
    assert.equal(texture.color?.clampV, undefined);
    assert.equal(texture.material.animU, 3);
    const flags = hdpsMaterialColors([texture], new Map([[10009, 11]]))[47];
    assert.equal(flags & 15, 1);
    assert.equal((flags >> 4) & 255, 3);
    assert.equal(flags & 4096, 4096);
    assert.equal(flags & 8192, 0);
});

test("native specular cube quantization uses three original shininess powers", () => {
    for (const argument of [1, 2, 3]) {
        assert.equal(hdpsSpecularTexel(4, 32, 32, argument), 127,
            "native power*255 truncates before integer division by two");
        assert.equal(hdpsSpecularTexel(5, 32, 32, argument), 0);
        assert.equal(hdpsSpecularTexel(0, 63, 32, argument), 0);
    }
    assert.equal(hdpsSpecularTexel(4, 0, 32, 1), 0);
    assert.equal(hdpsSpecularTexel(4, 0, 32, 2), 0);
    assert.equal(hdpsSpecularTexel(4, 0, 32, 3), 1);
    assert.equal(hdpsSpecularTexel(4, 32, 32, 0), 0);
    assert.equal(hdpsSpecularTexel(4, 32, 32, 4), 0);
});

test("the world fragment entry handles native specular alpha and overlay tint", () => {
    const readShader = (file: string): string => fs.readFileSync(file, "utf8").replace(/^#include "([^"]+)";?/gm,
        (_, include) => readShader(path.resolve(path.dirname(file), include)));
    const [vertex, fragment] = createHdpsProgram([
        readShader(path.resolve(__dirname, "../render/shaders/main.vert.glsl")),
        readShader(path.resolve(__dirname, "../render/shaders/main.frag.glsl")),
    ]);
    const mask = fragment.indexOf("float hdpsReflectionMask = textureColor.a;");
    assert.ok(mask > fragment.indexOf("void main()"), "injecting into shadeWater leaves its texture and varying names undefined");
    assert.ok(mask < fragment.lastIndexOf("float alpha = textureColor.a * v_color.a;"));
    assert.match(vertex, /hdpsGamma = 0\.7;/);
    assert.match(vertex, /hdpsAmbientHsl\(hdpsHsl, ambient, true\)/);
    assert.match(vertex, /floor\(mix\(hdpsPaletteBytes\(hsl, gamma\), vec3\(light\), material\.g\)\)/);
    assert.match(vertex, /min\(floor\(tint \* material\.b\), vec3\(255\.0\)\) \/ 255\.0/);
    assert.match(vertex, /hdpsBaseLight = min\(float\(ambient\) \* 2\.0, 255\.0\)/);
    assert.match(fragment, /if \(v_hdpsTextureLayer >= -1 \|\|/);
    assert.match(fragment, /paletteColor = v_color\.rgb;\s*surface = shiftVisualHue\(textureColor\.rgb \* paletteColor, u_visualHueShift\);/);
    assert.match(fragment, /textureColor\.rgb = pow\(textureColor\.rgb, vec3\(1\.0 \/ 0\.7\)\) \* emission;/);
    assert.match(HDPS_SCENE_SHADERS.world.vertex, /hdpsGamma = 0\.7;/);
    assert.match(HDPS_SCENE_SHADERS.world.vertex, /hdpsAmbientHsl\(hdpsHsl, ambient, true\)/);
    assert.match(HDPS_SCENE_SHADERS.world.shade, /if \(hasVisualTint\) \{ surface = textureColor\.rgb \* tint; \}/);
    assert.match(fragment, /if \(u_hdEnabled && v_hdpsTextureLayer >= 0\) \{\s*textureColor = textureGrad\(u_hdpsFilteredTextures,/);
    assert.match(fragment, /texture\(u_textures, vec3\(texCoord, float\(textureId\)\), -2\.0\)/);
    for (const shader of [HDPS_SCENE_SHADERS.world, HDPS_SCENE_SHADERS.actor]) {
        assert.match(shader.declarations, /floor\(mix\(hdpsPaletteBytes\(hsl, gamma\), vec3<f32>\(light\), material\.g\)\)/);
        assert.match(shader.vertex, /hdpsBaseLight = min\(f32\(ambient\) \* 2\.0, 255\.0\)/);
        assert.match(shader.shade!, /let hasVisualTint = input\.v_hdpsTextureLayer >= -1/);
        assert.match(shader.textureSample!, /if \(input\.v_hdpsTextureLayer >= 0\) \{\s*textureColor = textureSampleGrad\(u_hdpsFilteredTextures,/);
        assert.match(shader.textureSample!, /else \{\s*textureColor = sampleModelTexture\(input\.v_texId,/);
        assert.match(shader.textureSample!, /vec4<f32>\(pow\(textureColor\.rgb, vec3<f32>\(1\.0 \/ 0\.7\)\) \* gain, textureColor\.a\)/);
    }
});
