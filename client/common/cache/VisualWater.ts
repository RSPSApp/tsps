import type { VisualBytes, VisualFileReference } from "./VisualFile";

/** Water textures can reference files in the mounted plugin cache. */
export interface VisualWater {
    fluidNoise: { size: 256; pixels: string } | {
        /** The source stores each channel as a big-endian signed fixed-point table. */
        size: 256;
        high: VisualFileReference;
        low: VisualFileReference;
    };
    /** Native 128-cubed two-channel byte volumes, with X varying fastest. */
    waves: { size: 128; pixels: VisualBytes };
    waterfall: { size: 128; pixels: VisualBytes };
}
