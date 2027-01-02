import type { Model } from "@runelite/api/Model";
import type { ModelData } from "@runelite/api/ModelData";
import { ModelData as EngineModelData } from "../../rs/model/ModelData";
import type { TextureLoader } from "../../rs/texture/TextureLoader";
import { ModelImpl } from "./ModelImpl";

export class ModelDataImpl implements ModelData {
    private readonly data: EngineModelData;

    constructor(shared: EngineModelData, private readonly textures: TextureLoader) {
        this.data = EngineModelData.copyFrom(shared, true, false, false, true);
    }

    cloneVertices(): this {
        return this;
    }

    cloneColors(): this {
        return this;
    }

    translate(x: number, y: number, z: number): this {
        this.data.translate(x, y, z);
        return this;
    }

    scale(x: number, y: number, z: number): this {
        this.data.resize(x, y, z);
        return this;
    }

    getFaceColors(): Uint16Array {
        return this.data.faceColors;
    }

    recolor(colorToReplace: number, colorToReplaceWith: number): this {
        this.data.recolor(colorToReplace & 0xffff, colorToReplaceWith);
        return this;
    }

    light(ambient = 64, contrast = 768, x = -50, y = -10, z = -50): Model {
        // The model keeps the arrays it is made of.
        const data = EngineModelData.copyFrom(this.data, true, false, false, true);
        return new ModelImpl(data.light(this.textures, ambient, contrast, x, y, z));
    }
}
