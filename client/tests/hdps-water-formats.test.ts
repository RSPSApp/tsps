import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeHdosWater, HDOS_WATER_ARCHIVES } from "../game/plugins/hdps/tools/import/HdosWaterFormats";
import { HdpsGpuWaterResources, HdpsGlWaterResources, HDPS_WATER_LAYOUT } from "../game/plugins/hdps/src/HdpsWaterResources";
import { resolveHdpsWater, type HdpsWaterData } from "../game/plugins/hdps/src/HdpsWaterData";

test("native water assets preserve volume channels and convert signed noise to portable floats", () => {
    const high = Buffer.alloc(256 * 256 * 4), low = Buffer.alloc(high.length);
    high.writeInt32BE(-324, 0); low.writeInt32BE(2048, 0);
    high.writeInt32BE(4096, 4); low.writeInt32BE(-4096, 4);
    const waves = Buffer.alloc(128 ** 3 * 2), waterfall = Buffer.alloc(waves.length);
    waves.set([23, 63, 21, 56]); waterfall.set([127, 127, 162, 162]);
    const input = { water_noise_high: high, water_noise_low: low, waterwave_diffuse: waves, waterfall_diffuse: waterfall };
    const read = (name: keyof typeof input) => new Int8Array(input[name].buffer, input[name].byteOffset, input[name].byteLength);
    const legacy = resolveHdpsWater(decodeHdosWater(read));
    const reference = decodeHdosWater(read, name => ({ cache: "hdps", index: 10, archive: HDOS_WATER_ARCHIVES.indexOf(name), file: 0 }));
    const files: number[] = [];
    const native = resolveHdpsWater(reference, ref => {
        assert.equal(ref.cache, "hdps");
        assert.equal(ref.index, 10);
        files.push(ref.archive);
        return read(HDOS_WATER_ARCHIVES[ref.archive]);
    });
    assert.deepEqual(files, [0, 1, 2, 3]);
    assert.deepEqual(native, legacy, "both manifest formats upload identical texture data");
    assert.deepEqual(Array.from(native.fluidNoise.subarray(0, 4)), [-324 / 4096, 0.5, 1, -1]);
    assert.deepEqual(Array.from(native.waves.subarray(0, 4)), [23, 63, 21, 56]);
    assert.deepEqual(Array.from(native.waterfall.subarray(0, 4)), [127, 127, 162, 162]);
    assert.throws(() => decodeHdosWater(name => new Int8Array(input[name].subarray(name === "water_noise_high" ? 1 : 0))), /fluid-noise table/);
    assert.throws(() => decodeHdosWater(name => new Int8Array(input[name].subarray(name === "waterwave_diffuse" ? 1 : 0))), /water-volume/);
});

test("native water resource owners provide typed placeholders and release failed or repeated loads", () => {
    const water: HdpsWaterData = { waves: new Uint8Array(128 ** 3 * 2),
        waterfall: new Uint8Array(128 ** 3 * 2), fluidNoise: new Float32Array(256 ** 2 * 2) };
    let destroyed = 0, uploads = 0;
    const descriptors: GPUTextureDescriptor[] = [];
    const device = {
        createTexture(descriptor: GPUTextureDescriptor) {
            descriptors.push(descriptor);
            return { createView: () => ({}), destroy: () => destroyed++ };
        },
        createSampler: () => ({}),
        queue: { writeTexture() { uploads++; } },
    } as unknown as GPUDevice;
    const resources = new HdpsGpuWaterResources(device);
    assert.deepEqual(descriptors.map(row => [row.dimension ?? "2d", row.format]),
        [["3d", "rg8unorm"], ["3d", "rg8unorm"], ["2d", "rg32float"]]);
    assert.deepEqual(resources.entries.map(row => row.binding), HDPS_WATER_LAYOUT.map(row => row.binding));
    assert.equal(uploads, 0, "WebGPU guarantees zero initialization before native resources load");
    const entries = resources.entries;
    resources.update(water); resources.update(water);
    assert.equal(uploads, 3, "repeated frames must not decode or upload the same native resource pack again");
    assert.equal(resources.entries, entries, "a late asset load must keep existing bind groups valid");
    assert.equal(descriptors.length, 3);
    resources.dispose(); resources.dispose();
    assert.equal(destroyed, 3);
    uploads = 0; destroyed = 0;
    device.queue.writeTexture = () => { if (++uploads === 2) throw new Error("failed upload"); };
    assert.throws(() => new HdpsGpuWaterResources(device, water), /failed upload/);
    assert.equal(destroyed, 3, "a partial volume upload cannot leak its GPU allocation");

    let deleted = 0;
    let glUploads = 0;
    const texture = () => ({ delete: () => deleted++, resize() { return this; }, data() { glUploads++; return this; } });
    const app = { createTexture3D: texture, createTexture2D: texture };
    const gl = { RG8: 33323, RG32F: 33328, UNSIGNED_BYTE: 5121, FLOAT: 5126, LINEAR: 9729, NEAREST: 9728, REPEAT: 10497 };
    const glResources = new HdpsGlWaterResources(app as any, gl as any);
    const waves = glResources.waves;
    glResources.update(water); glResources.update(water);
    assert.equal(glResources.waves, waves, "PicoGL draw calls must keep their existing texture references");
    assert.equal(glUploads, 3);
    glResources.dispose(); glResources.dispose();
    assert.equal(deleted, 3);
});
