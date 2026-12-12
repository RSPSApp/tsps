/** Keep in sync with MAX_TEXTURES in render/render/constants.ts. Kept local so workers do not
 * import the UI-heavy constants module just for an atlas cap. */
export const MAX_TEXTURE_LAYERS = 1024;

/**
 * One atlas-layer assignment for the whole client. Map geometry bakes the layer index into its
 * vertices, so the main thread, every render worker and the WebGPU actor/overlay meshes must all
 * use the same list. The Performance preset owns the budget; this module is the shared value.
 */
let layerLimit = MAX_TEXTURE_LAYERS;

export function setTextureLayerLimit(limit: number): void {
    const next = Number(limit);
    layerLimit = Number.isFinite(next)
        ? Math.max(2, Math.min(MAX_TEXTURE_LAYERS, Math.floor(next)))
        : MAX_TEXTURE_LAYERS;
}

export function getTextureLayerLimit(): number {
    return layerLimit;
}

type TextureIdSource = {
    getTextureIds(): number[];
    isSd(id: number): boolean;
};

/** Texture ids in stable layer order; layer 0 is the white fallback. */
export function getCappedTextureIds(loader: TextureIdSource): number[] {
    return loader
        .getTextureIds()
        .filter((id) => loader.isSd(id))
        .slice(0, Math.max(0, getTextureLayerLimit() - 1));
}

export function getCappedTextureIdIndexMap(loader: TextureIdSource): Map<number, number> {
    const map = new Map<number, number>();
    const ids = getCappedTextureIds(loader);
    for (let i = 0; i < ids.length; i++) map.set(ids[i], i + 1);
    return map;
}

/** GPU bytes for an RGBA8 texture array, including its full mip chain. */
export function textureAtlasBytes(layers: number, size = 128): number {
    const count = Math.max(1, Math.floor(layers));
    const raw = count * size * size * 4;
    return Math.ceil(raw * (4 / 3));
}
