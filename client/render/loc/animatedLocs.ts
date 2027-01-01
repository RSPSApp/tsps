import type { LocType } from "../../rs/config/loctype/LocType";
import type { LocAnimated } from "./LocAnimated";

/** A loc type's own default sequence: its seq, else the first of its random ones, else -1. */
export function defaultLocSequence(locType: LocType): number {
    return locType.seqId !== -1 ? locType.seqId : locType.randomSeqIds?.[0] ?? -1;
}

/** Each square's list by loc and place. A square that changes gets another list. */
const indexes = new WeakMap<readonly LocAnimated[], Map<number, LocAnimated[]>>();

/** A loc id and fine position as one exact number; positions stay within [-1024, 31744). */
const keyOf = (id: number, x: number, y: number): number => ((id | 0) * 32768 + (x | 0) + 1024) * 32768 + (y | 0) + 1024;

/**
 * The animation of the loc whose middle is at this fine position in its square. The scene
 * animates a multiloc under the form it draws (`drawnId`): the Interdimensional rift is 11355 on
 * the map and animates as 11354.
 */
export function animatedLocAt(animated: readonly LocAnimated[] | undefined, locId: number, level: number, x: number, y: number, drawnId = locId): LocAnimated | undefined {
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
    return matches?.find((loc) => (loc.level | 0) === (level | 0)) ?? matches?.[0];
}
