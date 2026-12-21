/**
 * An actor's parts under a water floor fade out over the water's visibility depth, so a sea
 * creature shows as a fin (main.frag.glsl, ACTOR_FADE). A model that is itself the water's
 * surface is not under water, although its faces go below the floor: it is drawn whole.
 */
import type { NpcEcs } from "../ecs/NpcEcs";

/**
 * NPCs drawn as part of the sea's surface. The cache has no flag that tells these from an NPC
 * that swims: the sailing creatures' categories (2353, 2354) leave out the Capybaras, the
 * Kebbit-Monkfish and the Dolphin calf, and opcode 145 (worldoverlaphide) is missing on sharks.
 */
export const WATER_SURFACE_NPCS: ReadonlySet<number> = new Set([
    10571, // Tempoross: Spirit pool (tempoross_p2_fishingspot), the glowing whirl you fish from
    // Tempoross surfaced. It turns into this form as its rise (seq 8901) starts, still in the
    // whirlpool's pose; its other poses have next to nothing under water.
    10572,
    10574, // Tempoross while submerged (tempoross_boss_whirlpool), the arena's whirlpool
]);

/** Bit 15 of the actor data slot with the colour override's lum (0-6) and amount (7-14). */
export const ACTOR_NO_WATER_FADE = 0x8000;

/** The bit for an NPC, by the type it currently shows: the pool and the whirlpool are forms of another. */
export function npcWaterFadeBit(npcs: Partial<Pick<NpcEcs, "getNpcTypeId">>, ecsId: number): number {
    const typeId = npcs.getNpcTypeId?.(ecsId);
    return typeId !== undefined && WATER_SURFACE_NPCS.has(typeId) ? ACTOR_NO_WATER_FADE : 0;
}
