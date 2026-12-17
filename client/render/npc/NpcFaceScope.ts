import { hasHdFaceScopes, hdAuthoredFaceProfileIndex } from "../../game/plugins/hd/HdFaceOverrides";
import { isGroupMissingError } from "../../rs/cache/js5/GroupMissingError";
import { resolveActorFaceProfile } from "../gfx/GfxFaceScope";
import type { DynamicNpcAnimLoader } from "./DynamicNpcAnimLoader";

type ScopeRenderer = Parameters<typeof resolveActorFaceProfile>[0];
type ScopeMap = Parameters<typeof resolveActorFaceProfile>[1];

function scopedTypeId(loader: DynamicNpcAnimLoader | undefined, id: number): number | undefined {
    try {
        const typeId = loader?.getResolvedNpcType?.(id)?.id ?? id;
        return hasHdFaceScopes("npc", typeId) ? typeId : undefined;
    } catch (error) {
        if (!isGroupMissingError(error)) throw error;
        return undefined;
    }
}

function faceProfileAt(renderer: ScopeRenderer, map: ScopeMap, id: number, x: number, y: number, plane: number) {
    const profile = resolveActorFaceProfile(renderer, map, "npc", id, x, y, plane);
    return profile === hdAuthoredFaceProfileIndex("npc", id) ? undefined : profile;
}

export function resolveNpcFaceProfile(
    loader: DynamicNpcAnimLoader | undefined,
    renderer: ScopeRenderer,
    map: ScopeMap,
    npcTypeId: number,
    x: number,
    y: number,
    plane: number,
): number | undefined {
    const typeId = scopedTypeId(loader, npcTypeId);
    return typeId === undefined ? undefined : faceProfileAt(renderer, map, typeId, x, y, plane);
}

export function resolveLiveNpcFaceProfile(
    loader: DynamicNpcAnimLoader | undefined,
    renderer: ScopeRenderer,
    map: ScopeMap,
    ecsId: number,
): number | undefined {
    const ecs = renderer.osrsClient.npcEcs;
    const typeId = scopedTypeId(loader, ecs.getNpcTypeId(ecsId));
    if (typeId === undefined) return undefined;
    return faceProfileAt(renderer, map, typeId,
        ecs.getWorldX(ecsId) >> 7, ecs.getWorldY(ecsId) >> 7, ecs.getLevel(ecsId));
}
