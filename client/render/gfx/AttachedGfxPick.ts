/**
 * The graphics attached to an actor, as meshes to click: OSRS draws each under its actor's own tag
 * (WorldView.addPlayerToScene, addNpcsToScene), so one is clicked as the actor is, unless its
 * config says otherwise (`SpotAnimType.clickable`).
 */
import type { AttachedGfxMesh } from "../../game/scene/SceneRaycaster";
import type { SpotAnimType } from "../../rs/config/spotanimtype/SpotAnimType";
import type { Model } from "../../rs/model/Model";
import { getClientCycle } from "../../network/ServerConnection";
import type { GfxCache } from "./GfxCache";
import type { GfxManager } from "./GfxManager";

/** Meshes kept per cache: the frames of the graphics around the player. */
const MAX_MESHES = 128;

/** Three points a face, in model units, without the faces that are never drawn. */
export function modelPickPoints(model: Model): Float32Array {
    const { verticesX: x, verticesY: y, verticesZ: z, indices1, indices2, indices3, faceColors3 } = model;
    const points: number[] = [];
    for (let face = 0; face < model.faceCount; face++) {
        if (faceColors3?.[face] === -2) continue;
        for (const vertex of [indices1[face], indices2[face], indices3[face]]) points.push(x[vertex], y[vertex], z[vertex]);
    }
    return Float32Array.from(points);
}

export function attachedGfxMeshes(
    manager: GfxManager | undefined,
    cache: GfxCache | undefined,
    types: { load(id: number): SpotAnimType | undefined } | undefined,
    kind: "player" | "npc",
    serverId: number,
): AttachedGfxMesh[] | undefined {
    if (!manager || !cache) return undefined;
    let meshes: AttachedGfxMesh[] | undefined;
    for (const instance of manager.getActorInstances(kind, serverId)) {
        // A plugin's own visuals are decoration, not the actor's graphics.
        if (instance.visualToken || instance.startCycle > getClientCycle() || !types?.load(instance.spotId)?.clickable) continue;
        const { frame, cycle: elapsed } = manager.getActorFrame(instance);
        if (frame < 0) continue;
        // As the renderers pose it: they count a frame's cycles from one.
        const cycle = cache.smoothingCycle(instance.spotId, frame, elapsed + 1);
        const kept = cache.pickPoints;
        const key = `${instance.spotId}|${frame}|${cycle}`;
        let points = kept.get(key);
        if (!points) {
            const model = cache.getModel(instance.spotId, frame, cycle);
            if (!model) continue;
            points = modelPickPoints(model);
            if (kept.size >= MAX_MESHES) kept.clear();
            kept.set(key, points);
        }
        const height = instance.anchor === "offset" ? instance.yOffsetTiles ?? 0 : 0;
        (meshes ??= []).push({ points, height });
    }
    return meshes;
}
