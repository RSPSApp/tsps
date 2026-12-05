import { Model } from "../rs/model/Model";
import { ModelData } from "../rs/model/ModelData";
import type { ModelLoader } from "../rs/model/ModelLoader";
import type { TextureLoader } from "../rs/texture/TextureLoader";

/**
 * Builds lit, scaled NPC chathead models with recolor/retexture applied.
 * Caches by npcType.id to avoid repeat work.
 */
export class ChatheadFactory {
    private cache = new Map<number, Model>();

    constructor(
        private readonly modelLoader: ModelLoader,
        private readonly textureLoader: TextureLoader,
    ) {}

    get(npcType: any): Model | undefined {
        if (!npcType || !Array.isArray(npcType.chatheadModelIds)) return undefined;
        const key = npcType.id | 0;
        const cached = this.cache.get(key);
        if (cached) return cached;

        const parts: ModelData[] = [];
        for (const mid of npcType.chatheadModelIds) {
            const md = this.modelLoader.getModel(mid);
            if (!md) return undefined;
            parts.push(md);
        }
        if (!parts.length) return undefined;

        const merged = ModelData.merge(parts, parts.length);

        try {
            if (npcType.recolorFrom && npcType.recolorTo) {
                for (let i = 0; i < npcType.recolorFrom.length; i++) {
                    merged.recolor(npcType.recolorFrom[i], npcType.recolorTo[i]);
                }
            }
            if (npcType.retextureFrom && npcType.retextureTo) {
                for (let i = 0; i < npcType.retextureFrom.length; i++) {
                    merged.retexture(npcType.retextureFrom[i], npcType.retextureTo[i]);
                }
            }
        } catch {}

        // Dialogue heads have their own UI light; NPC body scale/lighting is
        // applied to the world model, not to its separate portrait meshes.
        const model = merged.light(
            this.textureLoader,
            64, 768, -50, -10, -50,
        );

        this.cache.set(key, model);
        return model;
    }

    clear(): void {
        this.cache.clear();
    }
}
