import { resolveInstanceSourceTile } from "../../common/instance/InstanceTypes";
import { hasHdFaceScopes, resolveHdFaceProfile } from "../../game/plugins/hd/HdFaceOverrides";
import { Scene } from "../../rs/scene/Scene";
import type { WebGLMapSquare } from "../WebGLMapSquare";
import type { WebGLOsrsRenderer } from "../WebGLOsrsRenderer";
import type { GfxInstance } from "./GfxManager";

type GfxScopeRenderer = Pick<WebGLOsrsRenderer, "osrsClient" | "instanceActive" | "instanceTemplateChunks">;
type GfxScopeMap = Pick<WebGLMapSquare, "id" | "getLocalTileSpan" | "getRenderBaseTileX" | "getRenderBaseTileY">;
export type GfxAttachment = { pid?: number; ecsId?: number };

/** Actor and effect placements in copied maps use the source tile for authored rules. */
export function resolveActorFaceProfile(
    renderer: GfxScopeRenderer,
    map: GfxScopeMap,
    kind: "npc" | "gfx",
    id: number,
    x: number,
    y: number,
    plane: number,
): number | undefined {
    if (!hasHdFaceScopes(kind, id)) return undefined;
    const deck = renderer.osrsClient.worldViewManager?.getWorldViewByOverlayMapId(map.id);
    const templates = deck?.templateChunks ?? (renderer.instanceActive && map.getLocalTileSpan() > Scene.MAP_SQUARE_SIZE
        ? renderer.instanceTemplateChunks : undefined);
    if (templates) {
        const source = resolveInstanceSourceTile(templates,
            x - map.getRenderBaseTileX(), y - map.getRenderBaseTileY(), plane);
        return source ? resolveHdFaceProfile(kind, id, ...source) : undefined;
    }
    return resolveHdFaceProfile(kind, id, x, y, plane);
}

/** The currently drawn tile, using the owner’s live position for attached effects. */
export function resolveGfxFaceProfile(
    renderer: GfxScopeRenderer,
    map: GfxScopeMap,
    inst: GfxInstance,
    attachment?: GfxAttachment,
): number | undefined {
    if (!hasHdFaceScopes("gfx", inst.spotId)) return undefined;

    const client = renderer.osrsClient;
    let x: number, y: number, plane: number;
    if (attachment?.pid !== undefined) {
        const { pid } = attachment;
        const players = client.playerEcs;
        x = players.getX(pid) >> 7;
        y = players.getY(pid) >> 7;
        plane = players.getLevel(pid);
    } else if (attachment?.ecsId !== undefined) {
        const { ecsId } = attachment;
        const npcs = client.npcEcs;
        x = npcs.getWorldX(ecsId) >> 7;
        y = npcs.getWorldY(ecsId) >> 7;
        plane = npcs.getLevel(ecsId);
    } else if (inst.world) {
        ({ tileX: x, tileY: y, level: plane } = inst.world);
    } else return undefined;

    return resolveActorFaceProfile(renderer, map, "gfx", inst.spotId, x, y, plane);
}
