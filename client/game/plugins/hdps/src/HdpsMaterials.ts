import type { VisualTexture } from "../../../../common/cache/VisualAssetBundle";

export const HDPS_MATERIAL_LAYERS = 1024;
export const HDPS_MATERIAL_ROWS = 2;
export const HDPS_FILTERED_ALPHA_CUTOUT = 1 << 17;
export const HDPS_MATERIAL_TRANSFER = 1 << 18;
export type HdpsMaterialColor = Pick<VisualTexture, "id" | "color"> & { alphaCutOff?: number; nativeMaterialId?: number };

// The shipped v761 material configuration is outside DAT2. This is MN.h's
// complete native-material table, keyed by the file ID in index 30.
const V761_CACHE_SHA256 = "b3b4836d6c2a26db0a50838a9658edd6f61591fd0adf3dc9df63aa7e80d4db7a";
const V761_BLOOM_STRENGTH = new Map([
    [31, 48], [40, 128], [61, 128], [89, 128], [110, 192], [339, 128], [521, 48],
    [718, 256], [719, 128], [744, 32], [759, 256], [813, 1024], [818, 64],
    [827, 256], [828, 256], [829, 256], [830, 128], [847, 512], [848, 128],
    [849, 256], [876, 128], [877, 128], [878, 128], [913, 128], [914, 256],
    [915, 512], [916, 1024], [917, 1536], [918, 2048], [919, 2560],
    [920, 3072], [921, 3584], [922, 4096], [967, 192], [968, 128], [969, 192],
]);
// MN.w leaves the emission gain at unity for this torch material when bloom is off.
const V761_BLOOM_ONLY_MATERIAL = 110;

export function hdpsMaterialColor({ id, color, material, pixels }: VisualTexture, cacheHash: string): HdpsMaterialColor {
    const nativeMaterialId = cacheHash === V761_CACHE_SHA256 && typeof pixels === "object" &&
        pixels.cache === "hdps" && pixels.index === 30 && pixels.file === 7 ? pixels.archive - 1 : undefined;
    return { id, color, alphaCutOff: material.alphaCutOff, nativeMaterialId };
}

/** Atlas-layer indexed flags and native colour controls. Zero marks an ordinary OSRS face. */
export function hdpsMaterialColors(rows: readonly HdpsMaterialColor[], layers: ReadonlyMap<number, number>,
    filteredLayers?: ReadonlyMap<number, number>): Float32Array {
    const colors = new Float32Array(HDPS_MATERIAL_ROWS * HDPS_MATERIAL_LAYERS * 4);
    for (const row of rows) {
        const layer = layers.get(row.id);
        if (layer === undefined || layer <= 0 || layer >= HDPS_MATERIAL_LAYERS) continue;
        const effect = row.color?.effect ?? 0;
        const argument = row.color?.effectArgument ?? 0;
        // Low nibble = effect; next byte = argument; bits 12/13 = clamp U/V.
        const filteredLayer = filteredLayers?.get(row.id);
        const cutout = filteredLayer !== undefined && (row.alphaCutOff ?? 0) > 0;
        const bloom = row.nativeMaterialId === undefined ? undefined : V761_BLOOM_STRENGTH.get(row.nativeMaterialId);
        const flags = effect + argument * 16 + (row.color?.clampU ? 4096 : 0) + (row.color?.clampV ? 8192 : 0)
            + (cutout ? HDPS_FILTERED_ALPHA_CUTOUT : 0) + (bloom ? HDPS_MATERIAL_TRANSFER : 0);
        colors.set([filteredLayer === undefined ? 1 : filteredLayer + 2, row.color?.grayBlend ?? 0, row.color?.brightness ?? 1, flags], layer * 4);
        if (bloom) {
            const gain = 1 + bloom * (31 / 4096);
            const emission = row.nativeMaterialId === V761_BLOOM_ONLY_MATERIAL ? 1 : gain;
            colors.set([emission, gain], (HDPS_MATERIAL_LAYERS + layer) * 4);
        }
    }
    return colors;
}
