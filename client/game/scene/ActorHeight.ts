/**
 * How far an actor's model is lifted off the ground it stands on: the height offset of the
 * animation it shows (the native Actor.getAnimationHeightOffset, sequence opcode heightOffset),
 * 8 units for most walks and stands and 0 for many. That is its walk or stand, unless an
 * animation plays over a stand still.
 */
import type { NpcEcs } from "../ecs/NpcEcs";
import type { PlayerEcs } from "../ecs/PlayerEcs";

type SeqTypes = { load?: (id: number) => { verticalOffset?: number } | undefined } | undefined;

/**
 * The actor shaders place the floor's depth this far up, so soles and flat shadows at ground
 * level are not lost in the terrain. It moves no model: `packActorLift` takes it off again.
 */
export const ACTOR_FLOOR_CLEARANCE = 10;

const offsetsByLoader = new WeakMap<object, Map<number, number>>();

export function sequenceHeightOffset(seqTypes: SeqTypes, seqId: number | undefined): number {
    if (!seqTypes || seqId === undefined || seqId < 0) return 0;
    let offsets = offsetsByLoader.get(seqTypes);
    if (!offsets) offsetsByLoader.set(seqTypes, (offsets = new Map()));
    let offset = offsets.get(seqId);
    if (offset === undefined) {
        try {
            const type = seqTypes.load?.(seqId);
            if (!type) return 0;
            offset = (type.verticalOffset ?? 0) | 0;
        } catch {
            return 0;
        }
        offsets.set(seqId, offset);
    }
    return offset;
}

/** `idleSeqId` is only asked for while an animation plays. */
function displayedHeightOffset(
    seqTypes: SeqTypes, actionSeqId: number, movementSeqId: number, idleSeqId: () => number,
): number {
    const shown = actionSeqId >= 0 && (movementSeqId < 0 || movementSeqId === idleSeqId()) ? actionSeqId : movementSeqId;
    return sequenceHeightOffset(seqTypes, shown);
}

export function playerHeightOffset(
    players: Partial<Pick<PlayerEcs, "getAnimSeqId" | "getAnimSeqDelay" | "getAnimMovementSeqId" | "getAnimSeq">>,
    seqTypes: SeqTypes,
    index: number,
): number {
    const action = (players.getAnimSeqDelay?.(index) ?? 0) === 0 ? players.getAnimSeqId?.(index) ?? -1 : -1;
    return displayedHeightOffset(seqTypes, action, players.getAnimMovementSeqId?.(index) ?? -1,
        () => players.getAnimSeq?.(index, "idle") ?? -1);
}

/** `resolveMovement` is the renderer's resolveNpcMovementSequenceIds, asked for only when needed. */
export function npcHeightOffset(
    npcs: Partial<Pick<NpcEcs, "getSeqId" | "getSeqDelay" | "getMovementSeqId">>,
    seqTypes: SeqTypes,
    ecsId: number,
    resolveMovement: () => { movementSeqId: number; idleSeqId: number },
): number {
    const action = (npcs.getSeqDelay?.(ecsId) ?? 0) === 0 ? npcs.getSeqId?.(ecsId) ?? -1 : -1;
    let movement = npcs.getMovementSeqId?.(ecsId) ?? -1;
    if (movement < 0) movement = resolveMovement().movementSeqId;
    return displayedHeightOffset(seqTypes, action, movement, () => resolveMovement().idleSeqId);
}

/** The actor data slot that carries the lift, less the clearance every actor is drawn with. */
export function packActorLift(heightOffset: number): number {
    return (heightOffset - ACTOR_FLOOR_CLEARANCE) & 0xffff;
}
