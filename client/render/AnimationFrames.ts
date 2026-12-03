import { DrawRange } from "./DrawRange";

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
    /** The unanimated model OSRS draws after a one-shot loc sequence ends. */
    baseFrame?: number;
};
