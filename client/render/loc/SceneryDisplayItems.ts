import type { ObjModelLoader } from "../../rs/config/objtype/ObjModelLoader";
import { Model } from "../../rs/model/Model";
import { getIdFromTag } from "../../rs/scene/entity/EntityTag";
import { ContourGroundType, type SceneModel } from "../buffer/SceneBuffer";
import { InteractType } from "../InteractType";
import { yawToRs } from "./LocRenderYaw";
import { type VariantDisplaySurface, variantLocKey } from "./SceneryVariants";

const MAX_ITEM_DIAMETER = 38;
const MAX_ITEM_HEIGHT = 52;

/** Fit each item inside its display slot and rest the base of its model on the surface. */
function fitItem(source: Model, yaw: number): Model | undefined {
    if (!source.verticesCount) return undefined;
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity, front = Infinity, back = -Infinity;
    for (let i = 0; i < source.verticesCount; i++) {
        left = Math.min(left, source.verticesX[i]);
        right = Math.max(right, source.verticesX[i]);
        top = Math.min(top, source.verticesY[i]);
        bottom = Math.max(bottom, source.verticesY[i]);
        front = Math.min(front, source.verticesZ[i]);
        back = Math.max(back, source.verticesZ[i]);
    }
    // Leave room for integer rounding during the final turn.
    const scale = 128 * Math.min(1.25,
        (MAX_ITEM_DIAMETER - 2) / Math.hypot(right - left, back - front), MAX_ITEM_HEIGHT / (bottom - top));
    const model = Model.copyAnimated(source, true, true);
    model.translate(-Math.round((left + right) / 2), -bottom, -Math.round((front + back) / 2));
    if (scale !== 128) model.scale(scale, scale, scale);
    if (yaw) model.rotate(yawToRs(yaw) & 2047);
    return model;
}

/** Render display goods with their scenery anchor's plane and height. */
export function sceneryDisplayModels(
    surfaces: readonly VariantDisplaySurface[],
    anchors: readonly SceneModel[],
    loader: Pick<ObjModelLoader, "getModel">,
    baseX: number,
    baseY: number,
): SceneModel[] {
    if (!surfaces.length) return [];
    const byAnchor = new Map<string, SceneModel>();
    for (const anchor of anchors) {
        if (!anchor.sourceLoc) continue;
        const { tag, flags } = anchor.sourceLoc;
        const tile = Number(tag & 0x3fffn);
        const identity = variantLocKey(baseX + (tile & 127), baseY + (tile >> 7), anchor.level,
            getIdFromTag(tag), flags & 63, (flags >> 6) & 3);
        byAnchor.set(identity, anchor);
    }
    const result: SceneModel[] = [];
    for (const { x, y, plane, id, shape, face, items } of surfaces) {
        const anchor = byAnchor.get(variantLocKey(x, y, plane, id, shape, face));
        if (!anchor) continue;
        for (const [itemId, quantity, offsetX, offsetY, height, yaw] of items) {
            const source = loader.getModel(itemId, quantity);
            const model = source && fitItem(source, yaw);
            if (!model) continue;
            result.push({
                model,
                sceneX: anchor.sceneX + offsetX,
                sceneZ: anchor.sceneZ + offsetY,
                sceneHeight: anchor.sceneHeight - height - 1,
                heightOffset: 0,
                level: anchor.level,
                planeCullLevel: anchor.planeCullLevel,
                lowDetail: anchor.lowDetail,
                forceMerge: true,
                priority: anchor.priority,
                contourGround: ContourGroundType.NONE,
                interactType: InteractType.NONE,
                interactId: 0xffff,
                visibility: anchor.visibility,
            });
        }
    }
    return result;
}
