import { getResourceLedger } from "./ResourceLedger";

export const SCENE_TARGET_BYTES_PER_PIXEL = 8; // RGBA8 colour + 4-byte depth

/** Bytes for a multisampled scene target, including its single-sample resolve colour. */
export function sceneTargetBytes(width: number, height: number, samples: number): number {
    const pixels = Math.max(1, Math.floor(width)) * Math.max(1, Math.floor(height));
    return pixels * (SCENE_TARGET_BYTES_PER_PIXEL * Math.max(1, Math.floor(samples)) + 4);
}

/**
 * Largest supported MSAA level that fits the GPU budget. WebGL accepts 2/4/8/16; no MSAA is 0.
 */
export function chooseMsaaSamples(
    width: number,
    height: number,
    requested: number,
    budgetBytes = getResourceLedger().poolCeiling("gpu"),
): number {
    if (!Number.isFinite(requested) || requested < 2 || budgetBytes <= 0) return 0;
    for (const samples of [16, 8, 4, 2]) {
        if (samples <= requested && sceneTargetBytes(width, height, samples) <= budgetBytes) return samples;
    }
    return 0;
}

/** WebGPU currently has one multisampled level; use 4 only when the whole target fits. */
export function chooseWebGPUSampleCount(
    width: number,
    height: number,
    requested: number,
    budgetBytes = getResourceLedger().poolCeiling("gpu"),
): number {
    if (!Number.isFinite(requested) || requested < 4 || budgetBytes <= 0) return 1;
    return sceneTargetBytes(width, height, 4) <= budgetBytes ? 4 : 1;
}
