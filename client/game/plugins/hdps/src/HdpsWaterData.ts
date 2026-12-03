import { visualBytes, type VisualBytes, type VisualFileReader } from "../../../../common/cache/VisualFile";
import type { VisualWater } from "../../../../common/cache/VisualWater";

const NOISE_PIXELS = 256 ** 2;
const VOLUME_BYTES = 128 ** 3 * 2;

export interface HdpsWaterData {
    fluidNoise: Float32Array<ArrayBuffer>;
    waves: Uint8Array<ArrayBuffer>;
    waterfall: Uint8Array<ArrayBuffer>;
}

export function validateHdosWaterFile(name: string, data: Int8Array, bytes: number): Int8Array {
    if (data.byteLength !== bytes) throw new Error(`Invalid native ${name} size`);
    return data;
}

export function decodeHdosFluidNoise(high: Int8Array, low: Int8Array): Float32Array<ArrayBuffer> {
    const highView = dataView(validateHdosWaterFile("fluid-noise table", high, NOISE_PIXELS * 4));
    const lowView = dataView(validateHdosWaterFile("fluid-noise table", low, NOISE_PIXELS * 4));
    const result = new Float32Array(NOISE_PIXELS * 2);
    for (let i = 0; i < NOISE_PIXELS; i++) {
        result[i * 2] = highView.getInt32(i * 4) / 4096;
        result[i * 2 + 1] = lowView.getInt32(i * 4) / 4096;
    }
    return result;
}

function dataView(data: Int8Array): DataView {
    return new DataView(data.buffer, data.byteOffset, data.byteLength);
}

function readVolume(pixels: VisualBytes, read?: VisualFileReader): Uint8Array<ArrayBuffer> {
    const data = validateHdosWaterFile("water-volume", visualBytes(pixels, read), VOLUME_BYTES);
    return data.buffer instanceof ArrayBuffer
        ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
        : Uint8Array.from(data);
}

function readLegacyFluidNoise(pixels: string): Float32Array<ArrayBuffer> {
    const data = dataView(validateHdosWaterFile("fluid-noise table", visualBytes(pixels), NOISE_PIXELS * 8));
    const result = new Float32Array(NOISE_PIXELS * 2);
    for (let i = 0; i < result.length; i++) result[i] = data.getFloat32(i * 4, true);
    return result;
}

export function resolveHdpsWater(water: VisualWater, read?: VisualFileReader): HdpsWaterData {
    const noise = water.fluidNoise;
    return {
        fluidNoise: "pixels" in noise ? readLegacyFluidNoise(noise.pixels)
            : decodeHdosFluidNoise(visualBytes(noise.high, read), visualBytes(noise.low, read)),
        waves: readVolume(water.waves.pixels, read),
        waterfall: readVolume(water.waterfall.pixels, read),
    };
}
