import { Model } from "../../rs/model/Model";

export function yawToRs(degrees = 0): number {
    return Math.round(degrees * 2048 / 360);
}

export function applyLocRenderYaw(model: Model, degrees = 0): Model {
    if (!degrees) return model;
    const copy = Model.copyAnimated(model, true, true);
    copy.rotate(yawToRs(degrees) & 2047);
    return copy;
}
