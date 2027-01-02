import { npcHeightOffset } from "../../../game/scene/ActorHeight";
import type { SceneGeometry } from "../../../game/scene/SceneGeometry";
import { baseNpcTypeId } from "../../../custom/npcs/NpcModelOverrideRegistry";
import type { GfxManager } from "../../gfx/GfxManager";
import type { WebGLOsrsRendererHost } from "../hostInterface";
import { buildLocModels, buildNpcModel } from "./highlight2";
import { buildPlayerModel } from "./highlightPlayer";

/** The part of the scene geometry about models, the same for both renderers. */
export function modelGeometry(host: WebGLOsrsRendererHost, graphics: () => GfxManager | undefined): Pick<Required<SceneGeometry>,
    "playerModelPoints" | "npcModel" | "playerModel" | "locModels" | "clearActorGraphics" | "npcHeightOffset"> {
    return {
        playerModelPoints: (slot) => host.buildPlayerModelHighlightTriangles(slot),
        npcModel: (ecsId, serverId) => buildNpcModel(host, {
            kind: "npc", ecsId, serverId, npcTypeId: baseNpcTypeId(host.osrsClient.npcEcs.getNpcTypeId(ecsId)), plane: 0,
        }),
        playerModel: (slot) => buildPlayerModel(host.osrsClient, slot),
        locModels: (loc) => buildLocModels(host, {
            kind: "loc", locId: loc.id, tileX: loc.tileX, tileY: loc.tileY, plane: loc.plane, locModelType: loc.shape, locRotation: loc.rotation,
        }),
        clearActorGraphics: (type, serverId) => graphics()?.clearActorGraphics(type, serverId),
        npcHeightOffset: (ecsId) => {
            const { npcEcs, seqTypeLoader } = host.osrsClient;
            return npcHeightOffset(npcEcs, seqTypeLoader, ecsId, () => host.resolveNpcMovementSequenceIds(npcEcs, ecsId));
        },
    };
}
