import type { HitsplatEventPayload } from "./GameRenderer";
import type { HealthBarEvent } from "./plugins/ClientPluginManager";

/** `removed`: the graphic ran out or gave way to a new one. The server's own changes don't have it. */
export type ActorGraphicUpdate = { type: "player" | "npc"; serverId: number; graphic: number; removed?: true };
/** A player or NPC update from the server is about to be applied, or has been. */
export type ActorUpdate = { type: "player" | "npc"; applied: boolean };
const updateListeners = new Set<(event: ActorUpdate) => void>();
const graphicListeners = new Set<(event: ActorGraphicUpdate) => void>();
const hitsplatListeners = new Set<(event: HitsplatEventPayload) => void>();
const healthListeners = new Set<(event: HealthBarEvent) => void>();
export function subscribeActorHealth(listener: (event: HealthBarEvent) => void): () => void {
    healthListeners.add(listener); return () => { healthListeners.delete(listener); };
}
export function notifyActorHealth(event: HealthBarEvent): void {
    for (const listener of healthListeners) listener(event);
}
export function subscribeActorGraphics(listener: (event: ActorGraphicUpdate) => void): () => void {
    graphicListeners.add(listener); return () => { graphicListeners.delete(listener); };
}
export function subscribeActorHitsplats(listener: (event: HitsplatEventPayload) => void): () => void {
    hitsplatListeners.add(listener); return () => { hitsplatListeners.delete(listener); };
}
export function notifyActorGraphic(event: ActorGraphicUpdate): void {
    for (const listener of graphicListeners) listener(event);
}
export function notifyActorHitsplat(event: HitsplatEventPayload): void {
    for (const listener of hitsplatListeners) listener(event);
}
export function subscribeActorUpdates(listener: (event: ActorUpdate) => void): () => void {
    updateListeners.add(listener); return () => { updateListeners.delete(listener); };
}
/** Applies a player or NPC update between its two notices. */
export function applyActorUpdate(type: ActorUpdate["type"], apply: () => void): void {
    for (const listener of updateListeners) listener({ type, applied: false });
    try {
        apply();
    } finally {
        for (const listener of updateListeners) listener({ type, applied: true });
    }
}
