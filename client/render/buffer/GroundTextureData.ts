import { Scene } from "../../rs/scene/Scene";

/** RGBA texels contain the ground recipe and RGB palette color. Grid input is level/x/y. */
export function packGroundTextureData(
    size: number,
    materials: Uint8Array[][] | undefined,
    colors: Uint32Array[][] | undefined,
    waterMask?: Uint8Array,
): Uint8Array {
    const layerBytes = size * size * 4;
    const groundOffset = waterMask ? layerBytes * Scene.MAX_LEVELS : 0;
    const data = new Uint8Array(groundOffset + layerBytes * Scene.MAX_LEVELS);
    if (waterMask) data.set(waterMask.subarray(0, groundOffset));
    for (let level = 0; level < Scene.MAX_LEVELS; level++) {
        const layerOffset = groundOffset + layerBytes * level;
        for (let x = 0; x < size; x++) {
            const recipeColumn = materials?.[level]?.[x];
            const colorColumn = colors?.[level]?.[x];
            const count = Math.min(size, Math.max(recipeColumn?.length ?? 0, colorColumn?.length ?? 0));
            for (let y = 0; y < count; y++) {
                const index = layerOffset + (y * size + x) * 4;
                const rgb = colorColumn?.[y] ?? 0;
                data[index] = recipeColumn?.[y] ?? 0;
                data[index + 1] = rgb >> 16;
                data[index + 2] = rgb >> 8;
                data[index + 3] = rgb;
            }
        }
    }
    return data;
}
