import { mat4 } from "gl-matrix";

import { attempt, hooksOf, isRaised, npcsOn, raisedDeck } from "./Hooks";

// What stands on a raised deck (Hooks.ts) is drawn, from the first picture on. The crew of a boat is drawn in another way.

/** The decks that we are making the list of NPCs for, and when we last did. */
const asked = new Map<number, number>();
const ASK_AGAIN_MS = 250;
const raised = (host: any, view: number) => view >= 0 && isRaised(host.worldEntityOverlays.get(view)?.configId ?? 0);

/**
 * The client draws the NPCs that are on the list of a deck's scene. The client makes that list anew when an NPC comes in or changes its form,
 * but it looks for NPCs by their tile and not by their deck, finds nobody, and the deck would be empty. So whoever is on a raised deck says which
 * scene it belongs to, each time the list of all NPCs goes to the workers that make the pictures.
 */
let pool: any = null;
function tellScenes(host: any): void {
    const client = host.osrsClient;
    if (!client.workerPool || client.workerPool === pool) return;
    pool = client.workerPool;
    const send = pool.setNpcInstances.bind(pool);
    pool.setNpcInstances = (npcs: any[]) => send(npcs.map((npc) => {
        const map = raised(host, npc.worldViewId) ? client.worldViewManager.getWorldView(npc.worldViewId)?.overlayMapId : undefined;
        return map === undefined ? npc : { ...npc, ownerMapId: map };
    }));
}

/**
 * In another form the client makes the NPC anew, and it can get another number. It takes the place of the one that left on the list, so
 * it doesn't blink until the new list is there. True when somebody on this deck wasn't on the list.
 */
function keepPlace(host: any, entity: number): boolean {
    const { npcEcs: npcs, worldViewManager } = host.osrsClient;
    const list: number[] = host.mapManager.mapSquares?.get(worldViewManager.getWorldView(entity)?.overlayMapId)?.npcEntityIds ?? [];
    const missing = npcsOn(host.osrsClient, entity).filter((npc) => !list.includes(npc));
    for (const npc of missing) {
        const left = list.findIndex((old) => !npcs.isActive(old) || npcs.getWorldViewId(old) !== entity);
        if (left >= 0) list[left] = npc;
    }
    return missing.length > 0;
}

/** Does that as soon as it comes on the deck, before the next picture. */
let watched: any = null;
function watchDecks(host: any): void {
    const npcs = host.osrsClient.npcEcs;
    if (watched === npcs) return;
    watched = npcs;
    const set = npcs.setWorldViewId.bind(npcs);
    npcs.setWorldViewId = (npc: number, view: number) => {
        set(npc, view);
        if (raised(host, view)) keepPlace(host, view);
    };
}

/** Makes that list ourselves for an NPC that came in before the scene of its deck was there. (WebGPU has no such list.) */
async function draw(host: any, entity: number, now: number): Promise<void> {
    const client = host.osrsClient, view = client.worldViewManager.getWorldView(entity), scene = host.mapManager.mapSquares?.get(view?.overlayMapId);
    if (!scene?.refreshNpcGeometry || !host.npcProgram) return;
    if (!keepPlace(host, entity) || now - (asked.get(entity) ?? 0) < ASK_AGAIN_MS) return;
    asked.set(entity, Infinity);
    try {
        await client.workerPool.setNpcInstances(Array.from(client.npcInstances.instanceMap.values(), (npc: any) => ({ ...npc })));
        const corner = { x: scene.getRenderBaseTileX(), y: scene.getRenderBaseTileY() };
        const geometry = await client.workerPool.queueNpcGeometry(scene.mapX, scene.mapY, host.maxLevel ?? 3, [...(host.loadedTextureIds ?? [])], corner);
        if (geometry && host.mapManager.mapSquares.get(view.overlayMapId) === scene) {
            host.updateTextureArray?.(geometry.loadedTextures);
            scene.refreshNpcGeometry(host.app, host.npcProgram, host.textureArray, host.textureMaterials, host.waterTextures, host.sceneUniformBuffer,
                client.seqTypeLoader, client.seqFrameLoader, client.npcTypeLoader, client.basTypeLoader, geometry);
        }
    } catch (error) {
        console.warn("[content] no picture of who is on a raised deck yet", error);
    } finally {
        if (asked.has(entity)) asked.set(entity, performance.now());
    }
}

/** Once for each picture. */
function showAboard(host: any): void {
    tellScenes(host);
    watchDecks(host);
    for (const entity of asked.keys()) if (!raised(host, entity)) asked.delete(entity);
    for (const entity of host.worldEntityOverlays.keys()) if (raised(host, entity) && host.osrsClient.worldViewManager.getWorldEntity(entity)?.hasPosition) void draw(host, entity, performance.now());
}

/** The middle of a raised deck is the middle of a tile, half a tile from where that of a boat of this size is. */
const HALF = 0.5;

/** Once for each picture, when the boats have their place: lifts the raised decks. */
export function liftDecks(host: any): void {
    const decks = hooksOf("decks");
    if (!decks.length) return;
    attempt(() => showAboard(host));
    for (const row of decks) attempt(() => row.update(host));
    for (const [entity, overlay] of host.worldEntityOverlays) {
        const deck = raisedDeck(entity), matrix = deck && host.worldEntityAnimator?.getMovement(entity);
        if (!matrix) continue;
        mat4.translate(matrix, matrix, [-HALF, 0, -HALF]);
        matrix[13] = -deck.at.up;
        const middle = (region: number, size: number) => region * 8 + size / 2 + HALF;
        host.worldEntityAnimator.setMovement(entity, matrix, middle(overlay.regionX, overlay.sizeX), middle(overlay.regionY, overlay.sizeZ));
    }
}
