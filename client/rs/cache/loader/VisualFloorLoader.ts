import type { VisualFloor } from "../../../common/cache/VisualAssetBundle";
import type { FloorType } from "../../config/floortype/FloorType";
import type { TypeLoader } from "../../config/TypeLoader";

/** Visual floor fields are cloned; occlusion and map rules stay in the server's definitions. */
export function visualFloorLoader<T extends FloorType>(base: TypeLoader<T>, rows: readonly VisualFloor[]): TypeLoader<T> {
    const replacements = new Map(rows.map(row => [row.id, row]));
    const cache = new Map<number, T>();
    return {
        getCount: () => base.getCount(),
        clearCache() { cache.clear(); base.clearCache(); },
        load(id: number): T {
            const row = replacements.get(id);
            if (!row) return base.load(id);
            const cached = cache.get(id);
            if (cached) return cached;
            const original = base.load(id);
            const type = Object.assign(Object.create(Object.getPrototypeOf(original)), original);
            if ("rgbColor" in type) type.rgbColor = row.rgb;
            else { type.primaryRgb = row.rgb; type.secondaryRgb = row.secondaryRgb ?? -1; }
            type.textureId = row.textureId;
            type.textureSize = row.textureSize;
            type.visualTexture = row.textureId < 0 ? undefined : { id: row.textureId, size: row.textureSize };
            if (row.textureBrightness !== undefined) type.textureBrightness = row.textureBrightness;
            if (row.blendTexture !== undefined) type.blendTexture = row.blendTexture;
            if (row.underwaterColor !== undefined) type.underwaterColor = row.underwaterColor;
            if (row.waterOpacity !== undefined) type.waterOpacity = row.waterOpacity;
            type.post();
            cache.set(id, type);
            return type;
        },
    };
}
