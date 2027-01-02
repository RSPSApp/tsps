import { DrawRange } from "./DrawRange";
import type { NpcGroundContact } from "./npc/NpcGroundContact";

export type AnimationDrawRange = DrawRange & {
    hdParts?: { base: DrawRange; byRoute: Readonly<Record<number, DrawRange>> };
};

export type AnimationFrames = {
    frames: AnimationDrawRange[];
    framesAlpha: AnimationDrawRange[] | undefined;
    /** Conditional ranges follow each regular opaque and alpha animation command. */
    hdRoutes?: { opaque: number[]; alpha: number[] };
    /**
     * Set when a keyframe animation is baked smoothed (Animation Smoothing): `frames` then
     * holds one blended frame per client cycle, and keyframe i's run starts at frameStarts[i].
     */
    frameStarts?: number[];
    /** Static NPCs can be measured when snow collection starts, even on an already loaded map. */
    staticNpcTypeId?: number;
    npcSnowContact?: NpcGroundContact | null;
    /** The unanimated model OSRS draws after a one-shot loc sequence ends. */
    baseFrame?: number;
    /** A floor tile's looks (LocLooks) instead of a sequence: `frames` holds one range per object id here. */
    looks?: readonly number[];
};
