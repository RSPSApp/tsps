import { Model } from "../../rs/model/Model";
import type { Scene } from "../../rs/scene/Scene";
import { LocEntity } from "../../rs/scene/entity/LocEntity";
import { getIdFromTag } from "../../rs/scene/entity/EntityTag";
import { locsAt } from "./hiddenLocs";

/** The colours of a model's faces, as its `faceColors1` to `faceColors3`. */
export type FaceColors = readonly [Int32Array, Int32Array, Int32Array];

/** What a plugin made of an object's colours: for the form it showed then, which had its `own`. */
export type LocPaint = { readonly form: number; readonly own: FaceColors; readonly colors: FaceColors };

/** The same model with the faces that were painted in their new colours. Another form of the object stays as it is. */
export function paintModel(model: Model, paint: LocPaint | undefined, form: number): Model {
    if (!paint || paint.form !== form || paint.own[0].length !== model.faceCount) return model;
    const painted: Model = Object.assign(Object.create(Object.getPrototypeOf(model)), model);
    const corners = [painted.faceColors1, painted.faceColors2, painted.faceColors3] = [model.faceColors1.slice(), model.faceColors2.slice(), model.faceColors3.slice()];
    // What HD takes a face's material from.
    if (model.faceColors) painted.faceColors = model.faceColors.slice();
    for (let face = 0; face < model.faceCount; face++) {
        // The rest keep the scene's shade, which plugins don't see: it depends on what stands next to the object.
        if (paint.colors.every((corner, i) => corner[face] === paint.own[i][face])) continue;
        paint.colors.forEach((corner, i) => corners[i][face] = corner[face]);
        if (model.faceColors) painted.faceColors[face] = paint.colors[0][face];
    }
    return painted;
}

/** Gives objects (`hiddenLocKey`) of a scene that is otherwise complete other colours. One with two models has only its first painted. */
export function paintLocs(scene: Scene, painted: ReadonlyMap<string, LocPaint>, baseX: number, baseY: number): void {
    for (const [key, paint] of painted) {
        for (const loc of locsAt(scene, key, baseX, baseY)) {
            const part = "entity0" in loc ? "entity0" : "entity", entity = loc[part];
            if (entity instanceof Model) loc[part] = paintModel(entity, paint, getIdFromTag(loc.tag));
            else if (entity instanceof LocEntity) entity.paint = paint;
        }
    }
}
