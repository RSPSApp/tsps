import { TILE_FLAG_BRIDGE } from "../../game/scene/TileRenderFlags";
import type { LocType } from "../../rs/config/loctype/LocType";
import type { LocAnimated } from "./LocAnimated";

/** A loc type's own default sequence: its seq, else the first of its random ones, else -1. */
export function defaultLocSequence(locType: LocType): number {
    return locType.seqId !== -1 ? locType.seqId : locType.randomSeqIds?.[0] ?? -1;
}

/** Each square's list by loc and place. A square that changes gets another list. */
const indexes = new WeakMap<readonly LocAnimated[], Map<number, LocAnimated[]>>();

/** A loc id and a tile as one number. */
const keyOf = (id: number, x: number, y: number): number => ((id | 0) * 512 + (x >> 7) + 8) * 512 + (y >> 7) + 8;

interface AnimatedSquare {
    locsAnimated?: readonly LocAnimated[];
    getTileRenderFlag?(level: number, tileX: number, tileY: number): number;
}

/**
 * The animation of the loc whose middle is at this fine position in its square. What hangs on a
 * wall is drawn a little beside its tile's middle, so the nearest one on the tile counts. The
 * scene animates a multiloc under the form it draws (`drawnId`): the Interdimensional rift is
 * 11355 on the map and animates as 11354. What stands on a bridge is animated a level higher.
 */
export function animatedLocAt(square: AnimatedSquare, locId: number, level: number, x: number, y: number, drawnId = locId): LocAnimated | undefined {
    const animated = square.locsAnimated;
    if (!animated?.length) return undefined;
    let index = indexes.get(animated);
    if (!index) {
        indexes.set(animated, index = new Map());
        for (const loc of animated) {
            const key = keyOf(loc.id, loc.x, loc.y), at = index.get(key);
            if (at) at.push(loc);
            else index.set(key, [loc]);
        }
    }
    const matches = index.get(keyOf(locId, x, y)) ?? index.get(keyOf(drawnId, x, y));
    if (!matches) return undefined;
    const nearest = (on: number): LocAnimated | undefined => {
        let found: LocAnimated | undefined, distance = Infinity;
        for (const loc of matches) {
            const away = Math.abs(loc.x - x) + Math.abs(loc.y - y);
            if ((loc.level | 0) === on && away < distance) [found, distance] = [loc, away];
        }
        return found;
    };
    // The middle of a loc of 2 by 2 is a corner of four tiles: look at one it stands on.
    const onBridge = () => ((square.getTileRenderFlag?.(1, (x - 1) >> 7, (y - 1) >> 7) ?? 0) & TILE_FLAG_BRIDGE) !== 0;
    return nearest(level | 0) ?? (onBridge() ? nearest((level | 0) + 1) : undefined);
}
