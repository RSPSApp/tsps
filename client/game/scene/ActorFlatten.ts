import type { OsrsClient } from "../OsrsClient";

/**
 * An NPC that may hide under boats (a kraken, an iceberg) is drawn flat and in its overlap tint
 * while one lies over it (WorldEntityOverlap), its attached graphics with it. It stays clickable.
 * Bit 14 of the actor data slot with the colour override's hue (0-6) and saturation (7-13).
 */
export const ACTOR_FLATTENED = 0x4000;

/** A height of a flattened model, as the actor shaders place it: a hundredth, five units up. */
export const flattenedHeight = (y: number): number => y * 0.01 - 5;

/**
 * How high a graphic is attached to a flattened NPC: OSRS lifts the graphic first and flattens it
 * with its lift (ActorSpotAnim.getModelInternal), so (y - height) * 0.01 - 5.
 */
export const flattenedGraphicHeight = (height: number): number => height * 0.01;

/** Turns an NPC's packed actor data (8 values from `offset`) into its flattened look, if it has one. */
export function packFlattenedNpc(
    client: Pick<OsrsClient, "worldViewManager" | "npcEcs" | "npcTypeLoader">,
    ecsId: number,
    data: Uint16Array,
    offset: number,
): void {
    if (!client.worldViewManager?.flattenedNpcs?.has(ecsId)) return;
    const tint = client.npcTypeLoader.load(client.npcEcs.getNpcTypeId(ecsId) | 0).overlapTintHsl;
    data[offset + 4] = ((tint >> 10) & 63) | (((tint >> 7) & 7) << 7) | ACTOR_FLATTENED;
    data[offset + 5] = (data[offset + 5] & 0x8000) | (tint & 127) | (127 << 7);
}
