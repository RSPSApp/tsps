import { mat4 } from "gl-matrix";

import { clientPlugins, isRaised, npcsOn, raisedDeck } from "./Hooks";

// MapManager.onMapAdded and the normal NPC flush rebuild geometry. While a transformed
// NPC waits for that refresh, reuse its predecessor's slot for this frame.
function keepPlace(host: any, entity: number): void {
    const { npcEcs: npcs, worldViewManager } = host.osrsClient;
    const list: number[] = host.mapManager.mapSquares?.get(worldViewManager.getWorldView(entity)?.overlayMapId)?.npcEntityIds ?? [];
    if (!list.length) return;
    const missing = npcsOn(host.osrsClient, entity).filter((npc) => !list.includes(npc));
    for (const npc of missing) {
        const left = list.findIndex((old) => !npcs.isActive(old) || npcs.getWorldViewId(old) !== entity);
        if (left >= 0) list[left] = npc;
    }
}

function showAboard(host: any): void {
    for (const [entity, overlay] of host.worldEntityOverlays) {
        if (isRaised(overlay.configId, host.osrsClient.clientPlugins)) keepPlace(host, entity);
    }
}

/** The middle of a raised deck is the middle of a tile, half a tile from where that of a boat of this size is. */
const HALF = 0.5;

/** Once for each picture, when the boats have their place: lifts the raised decks. */
export function liftDecks(host: any): void {
    if (!clientPlugins(host.osrsClient)?.updateRaisedDecks(host, () => showAboard(host))) return;
    for (const [entity, overlay] of host.worldEntityOverlays) {
        const deck = raisedDeck(entity, host.osrsClient.clientPlugins), matrix = deck && host.worldEntityAnimator?.getMovement(entity);
        if (!matrix) continue;
        mat4.translate(matrix, matrix, [-HALF, 0, -HALF]);
        matrix[13] = -deck.at.up;
        const middle = (region: number, size: number) => region * 8 + size / 2 + HALF;
        host.worldEntityAnimator.setMovement(entity, matrix, middle(overlay.regionX, overlay.sizeX), middle(overlay.regionY, overlay.sizeZ));
    }
}
