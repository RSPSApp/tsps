import { Model } from "../../rs/model/Model";
import type { Scene } from "../../rs/scene/Scene";
import { LocEntity } from "../../rs/scene/entity/LocEntity";
import { locsAt } from "./hiddenLocs";

/** The colours of a model's faces, as its `faceColors1` to `faceColors3`. */
export type FaceColors = readonly [Int32Array, Int32Array, Int32Array];

/** The same model in other colours, or itself when those are for a model with another number of faces. */
export function paintModel(model: Model, colors: FaceColors | undefined): Model {
    if (!colors || colors.some((corner) => corner.length !== model.faceCount)) return model;
    const painted: Model = Object.assign(Object.create(Object.getPrototypeOf(model)), model);
    [painted.faceColors1, painted.faceColors2, painted.faceColors3] = colors;
    // What HD takes a face's material from.
    if (model.faceColors) {
        painted.faceColors = model.faceColors.map((color, face) => colors[0][face] === model.faceColors1[face] ? color : colors[0][face]);
    }
    return painted;
}

/** Gives objects (`hiddenLocKey`) of a scene that is otherwise complete other colours. One with two models has only its first painted. */
export function paintLocs(scene: Scene, painted: ReadonlyMap<string, FaceColors>, baseX: number, baseY: number): void {
    for (const [key, colors] of painted) {
        for (const loc of locsAt(scene, key, baseX, baseY)) {
            const part = "entity0" in loc ? "entity0" : "entity", entity = loc[part];
            if (entity instanceof Model) loc[part] = paintModel(entity, colors);
            else if (entity instanceof LocEntity) entity.paint = colors;
        }
    }
}
