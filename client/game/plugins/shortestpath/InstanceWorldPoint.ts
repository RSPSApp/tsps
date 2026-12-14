import {
    CHUNK_SIZE,
    INSTANCE_SIZE,
    unpackTemplateChunk,
} from "../../../common/instance/InstanceTypes";
import { ClientState } from "../../ClientState";
import {
    fromLocalInstance,
    rotateInChunk,
    toLocalInstance,
    type InstanceScene,
    type WorldPoint,
} from "../../scene/worldPoint";
import {
    packWorldPoint,
    UNDEFINED,
    unpackWorldPlane,
    unpackWorldX,
    unpackWorldY,
} from "./WorldPointUtil";

/**
 * Minimal client shape accepted by `isInInstance` and `toRealWorldPoint`.
 * Accepts either a real `OsrsClient` (falling back to `ClientState` when instance
 * fields are not attached directly to the client object) or a lightweight test/mock
 * object providing `inInstance`, `instanceTemplateChunks`, `baseX`, and `baseY`.
 */
export type InstanceClientLike = {
    readonly inInstance?: boolean;
    readonly isInstance?: boolean;
    readonly instanceActive?: boolean;
    readonly instanceTemplateChunks?: number[][][] | null;
    readonly baseX?: number;
    readonly baseY?: number;
    readonly plane?: number;
};

/** Resolve the active instance scene metadata from a client (or ClientState fallback). */
export function getInstanceScene(client: InstanceClientLike | null | undefined): InstanceScene {
    const hasExplicitFlag =
        client?.inInstance !== undefined ||
        client?.isInstance !== undefined ||
        client?.instanceActive !== undefined;
    const active = hasExplicitFlag
        ? Boolean(client?.inInstance ?? client?.isInstance ?? client?.instanceActive)
        : ClientState.inInstance;

    const templates =
        client && client.instanceTemplateChunks !== undefined
            ? client.instanceTemplateChunks
            : ClientState.instanceTemplateChunks;

    const baseX =
        client && typeof client.baseX === "number" ? client.baseX : ClientState.baseX;
    const baseY =
        client && typeof client.baseY === "number" ? client.baseY : ClientState.baseY;

    return {
        templates: active && templates ? templates : null,
        baseX,
        baseY,
    };
}

/**
 * Returns true when the client is currently in a dynamic instance (`REBUILD_REGION`)
 * with a populated `instanceTemplateChunks` grid.
 */
export function isInInstance(client: InstanceClientLike | null | undefined): boolean {
    return getInstanceScene(client).templates !== null;
}

/** Normalize a packed world point or `WorldPoint` object into `{ x, y, plane }`. */
function toPoint(packedOrPoint: number | WorldPoint): WorldPoint {
    if (typeof packedOrPoint === "number") {
        return {
            x: unpackWorldX(packedOrPoint),
            y: unpackWorldY(packedOrPoint),
            plane: unpackWorldPlane(packedOrPoint),
        };
    }
    return { x: packedOrPoint.x, y: packedOrPoint.y, plane: packedOrPoint.plane };
}

/**
 * Converts an instanced local/world tile into its real-world template `WorldPoint`
 * using OSRS's `instanceTemplateChunks` formula (`chunkX`, `chunkY`, `plane`, `rotation`),
 * matching RuneLite's `WorldPoint.fromLocalInstance` / `PluginMessageHandler.realTile`.
 *
 * Returns the input point unchanged when:
 * - the client is not in an instance,
 * - the tile lies outside the 104x104 instanced scene, or
 * - the corresponding template chunk slot is empty (`-1` / `undefined`).
 */
export function toRealWorldPoint(
    client: InstanceClientLike | null | undefined,
    packedOrPoint: number | WorldPoint,
): WorldPoint {
    const point = toPoint(packedOrPoint);
    const scene = getInstanceScene(client);
    if (!scene.templates) return point;

    const sceneX = point.x - scene.baseX;
    const sceneY = point.y - scene.baseY;
    if (
        sceneX < 0 ||
        sceneY < 0 ||
        sceneX >= INSTANCE_SIZE ||
        sceneY >= INSTANCE_SIZE
    ) {
        return point;
    }

    const chunkX = sceneX >> 3;
    const chunkY = sceneY >> 3;
    const templateChunk = scene.templates[point.plane]?.[chunkX]?.[chunkY];
    if (templateChunk === undefined || templateChunk === -1) {
        return point;
    }

    const t = unpackTemplateChunk(templateChunk);
    const templateX = t.chunkX * CHUNK_SIZE + (sceneX & (CHUNK_SIZE - 1));
    const templateY = t.chunkY * CHUNK_SIZE + (sceneY & (CHUNK_SIZE - 1));
    return rotateInChunk({ x: templateX, y: templateY, plane: t.plane }, 4 - t.rotation);
}

/**
 * Packed-int convenience wrapper around `toRealWorldPoint` (mirrors upstream
 * `PluginMessageHandler.realTile`). Returns `UNDEFINED` (`-1`) if given `UNDEFINED`.
 */
export function toRealPackedPoint(
    client: InstanceClientLike | null | undefined,
    packedOrPoint: number | WorldPoint,
): number {
    if (typeof packedOrPoint === "number" && packedOrPoint === UNDEFINED) {
        return UNDEFINED;
    }
    const real = toRealWorldPoint(client, packedOrPoint);
    return packWorldPoint(real.x, real.y, real.plane);
}

/**
 * Re-exports for convenience when mapping real-world tiles back to instanced scene tiles.
 */
export function toInstanceWorldPoints(
    client: InstanceClientLike | null | undefined,
    packedOrPoint: number | WorldPoint,
): WorldPoint[] {
    return toLocalInstance(getInstanceScene(client), toPoint(packedOrPoint));
}

export { fromLocalInstance, toLocalInstance, type InstanceScene, type WorldPoint };
