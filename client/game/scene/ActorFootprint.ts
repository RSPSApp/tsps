/**
 * An actor stands on the highest ground under its footprint, not on the ground under its
 * centre (the native getMinTileHeightInRadius): the centre, the four points half the footprint
 * out on each diagonal, and every tile corner inside that square. A player's footprint is 0.4
 * of a tile, an NPC's 0.4 of its size unless its config sets one. During an exact move (a
 * forced glide) it is 0, the ground under the centre.
 */
import type { NpcEcs } from "../ecs/NpcEcs";
import type { PlayerEcs } from "../ecs/PlayerEcs";

export const PLAYER_FOOTPRINT = (0.4 * 128) | 0;

/** Half a footprint, as the actor shaders take it: whole units in eight bits. */
export function footprintHalf(footprint: number): number {
    return Math.min(255, Math.max(0, footprint | 0) >> 1);
}

/** The actor data slot that carries the fade (low byte) and half the footprint (high byte). */
export function packFadeAndFootprint(fade: number, footprint: number): number {
    return ((fade | 0) & 0xff) | (footprintHalf(footprint) << 8);
}

type FootprintPlayers = Partial<Pick<PlayerEcs, "isForcedMovementActive" | "getClientCycle">>;
type FootprintNpcs = Partial<Pick<NpcEcs, "isExactMoveActive" | "getNpcTypeId" | "getSize">>;

export function playerFootprint(players: FootprintPlayers, index: number): number {
    return players.isForcedMovementActive?.(index, players.getClientCycle?.() ?? 0) ? 0 : PLAYER_FOOTPRINT;
}

export function npcFootprint(
    npcs: FootprintNpcs,
    types: { load?: (id: number) => { footprintSize?: number } | undefined } | undefined,
    ecsId: number,
): number {
    if (npcs.isExactMoveActive?.(ecsId)) return 0;
    try {
        const typeId = npcs.getNpcTypeId?.(ecsId);
        const footprint = typeId === undefined ? undefined : types?.load?.(typeId)?.footprintSize;
        if (typeof footprint === "number" && footprint >= 0) return footprint | 0;
    } catch {}
    return Math.floor(0.4 * (Math.max(1, npcs.getSize?.(ecsId) ?? 1) * 128));
}
