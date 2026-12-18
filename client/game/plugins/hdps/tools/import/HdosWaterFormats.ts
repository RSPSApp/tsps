import type { VisualFileReference } from "../../../../../common/cache/VisualFile";
import type { VisualWater } from "../../../../../common/cache/VisualWater";
import { decodeHdosFluidNoise, validateHdosWaterFile } from "../../src/HdpsWaterData";

export const HDOS_WATER_ARCHIVES = ["water_noise_high", "water_noise_low", "waterwave_diffuse", "waterfall_diffuse"] as const;
type WaterArchive = (typeof HDOS_WATER_ARCHIVES)[number];

/** vI.o, vI.b and vI.X read these named index10 assets. */
export function decodeHdosWater(
    read: (name: WaterArchive) => Int8Array,
    reference?: (name: WaterArchive) => VisualFileReference,
): VisualWater {
    const high = validateHdosWaterFile("fluid-noise table", read("water_noise_high"), 256 ** 2 * 4);
    const low = validateHdosWaterFile("fluid-noise table", read("water_noise_low"), 256 ** 2 * 4);
    const waves = validateHdosWaterFile("water-volume", read("waterwave_diffuse"), 128 ** 3 * 2);
    const waterfall = validateHdosWaterFile("water-volume", read("waterfall_diffuse"), 128 ** 3 * 2);
    if (reference) {
        return {
            fluidNoise: { size: 256, high: reference("water_noise_high"), low: reference("water_noise_low") },
            waves: { size: 128, pixels: reference("waterwave_diffuse") },
            waterfall: { size: 128, pixels: reference("waterfall_diffuse") },
        };
    }

    const noise = decodeHdosFluidNoise(high, low);
    const noiseBytes = Buffer.alloc(noise.byteLength);
    for (let i = 0; i < noise.length; i++) noiseBytes.writeFloatLE(noise[i], i * 4);
    const base64 = (data: ArrayBufferView) => Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString("base64");
    return {
        fluidNoise: { size: 256, pixels: base64(noiseBytes) },
        waves: { size: 128, pixels: base64(waves) },
        waterfall: { size: 128, pixels: base64(waterfall) },
    };
}
