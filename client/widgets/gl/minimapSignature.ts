import { ClientState } from "../../game/ClientState";
import { hintArrow } from "../../game/HintArrow";
import { marksHash, viewHash } from "../../content/Views";

/**
 * Longest the minimap goes without a redraw while nothing it shows has changed. Its own draw
 * refreshes `minimapGeometry.drawnAt`, which minimap plugin overlays treat as stale after
 * 500 ms; it also picks up what the signature leaves out (map-scene sprites finishing
 * loading, a friend's dot colour, an NPC's map-dot varbit).
 */
export const MINIMAP_REFRESH_MS = 200;

/**
 * Shortest time between redraws caused only by other players' and NPCs' dots. A dot crosses about
 * a pixel in this time, and among NPCs one is nearly always moving, so without it a player standing
 * still redraws the minimap every frame.
 */
export const MINIMAP_DOTS_MS = 100;

/** The parts of the client the minimap signature reads (OsrsClient fits it). */
export type MinimapSignatureSource = {
    controlledPlayerServerId: number;
    minimapZoom?: number;
    camera?: { yaw?: number };
    playerMovementSync?: { getState?: (serverId: number) => { level?: number } | undefined };
    playerEcs?: {
        getIndexForServerId?: (serverId: number) => number | undefined;
        getAllServerIds?: () => Iterable<number>;
        getX: (index: number) => number;
        getY: (index: number) => number;
        getLevel?: (index: number) => number;
        getWorldViewId?: (index: number) => number;
        getIsHidden?: (index: number) => boolean;
    };
    npcEcs?: {
        getAllActiveIds?: () => Iterable<number>;
        getX: (id: number) => number;
        getY: (id: number) => number;
        getMapId: (id: number) => number;
        getLevel?: (id: number) => number;
        getNpcTypeId?: (id: number) => number;
    };
    groundItems?: { getVersion?: () => number };
    minimapFloors?: { version: number };
    activeWorldEntityIds?: readonly number[];
    worldViewManager?: {
        getWorldEntity(id: number): { position: { x: number; z: number; orientation: number } } | undefined;
    };
};

const mix = (hash: number, value: number): number => Math.imul(hash ^ (value | 0), 0x01000193);

/**
 * A hash of what must redraw the minimap at once: the player's position, plane and camera yaw,
 * zoom, the floors (a door, a felled tree), boats, the destination flag and ground item dots
 * (minimapDotsSignature has the moving dots). NaN (never equal) while it cannot tell, so the minimap redraws: on a boat (the deck moves under the
 * player), or with a hint arrow up (it blinks and follows its target).
 */
export function minimapSignature(client: MinimapSignatureSource): number {
    if (hintArrow.type !== 0) return NaN;
    const players = client.playerEcs;
    const localId = client.controlledPlayerServerId | 0;
    let h = mix(0x811c9dc5, viewHash());
    if (players) {
        const local = players.getIndexForServerId?.(localId);
        if (local !== undefined && local >= 0) {
            if (((players.getWorldViewId?.(local) ?? -1) | 0) >= 0) return NaN;
            h = mix(h, players.getX(local));
            h = mix(h, players.getY(local));
            h = mix(h, players.getIsHidden?.(local) ? 1 : 0);
        }
    }
    h = mix(h, client.playerMovementSync?.getState?.(localId)?.level ?? -1);
    h = mix(h, Math.round((client.camera?.yaw ?? 0) * 64));
    h = mix(h, Math.round((client.minimapZoom ?? 4) * 1024));
    h = mix(h, ClientState.destinationWorldX);
    h = mix(h, ClientState.destinationWorldY);
    h = mix(h, client.groundItems?.getVersion?.() ?? 0);
    h = mix(h, client.minimapFloors?.version ?? 0);
    for (const id of client.activeWorldEntityIds ?? []) {
        const position = client.worldViewManager?.getWorldEntity(id)?.position;
        h = mix(h, id);
        if (position) h = mix(mix(mix(h, position.x), position.z), position.orientation);
    }
    return h >>> 0;
}

/** A hash of every other player's and NPC's dot (see MINIMAP_DOTS_MS). */
export function minimapDotsSignature(client: MinimapSignatureSource): number {
    const players = client.playerEcs;
    const localId = client.controlledPlayerServerId | 0;
    let h = mix(0x811c9dc5, marksHash());
    if (players?.getAllServerIds) {
        for (const id of players.getAllServerIds()) {
            if (id === localId) continue;
            const index = players.getIndexForServerId?.(id);
            if (index === undefined || index < 0) continue;
            h = mix(h, id);
            h = mix(h, players.getX(index));
            h = mix(h, players.getY(index));
            h = mix(h, players.getLevel?.(index) ?? 0);
            h = mix(h, players.getIsHidden?.(index) ? 1 : 0);
        }
    }
    const npcs = client.npcEcs;
    if (npcs?.getAllActiveIds) {
        for (const id of npcs.getAllActiveIds()) {
            h = mix(h, id);
            h = mix(h, npcs.getX(id));
            h = mix(h, npcs.getY(id));
            h = mix(h, npcs.getMapId(id));
            h = mix(h, npcs.getLevel?.(id) ?? 0);
            h = mix(h, npcs.getNpcTypeId?.(id) ?? -1);
        }
    }
    return h >>> 0;
}
