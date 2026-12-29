import { mat4 } from "gl-matrix";

import type { SeqTypeLoader } from "../rs/config/seqtype/SeqTypeLoader";
import type { WorldEntityTypeLoader } from "../rs/config/worldentitytype/WorldEntityTypeLoader";
import type { SkeletalBase } from "../rs/model/skeletal/SkeletalBase";
import type { SkeletalSeq } from "../rs/model/skeletal/SkeletalSeq";
import type { SkeletalSeqLoader } from "../rs/model/skeletal/SkeletalSeqLoader";

interface WorldEntityAnimState {
    skeletalSeq: SkeletalSeq;
    skeletalBase: SkeletalBase;
    skeletalStart: number;
    duration: number;
    startCycle: number;
    rootTransform: Float32Array;
}

/** OSRS draws a flattened boat's scene moved 1200 units up and then this much lower. */
const FLATTENED_LIFT = -1200 / 128;
const FLATTENED_HEIGHT_SCALE = 0.01;

export class WorldEntityAnimator {
    private entities: Map<number, WorldEntityAnimState> = new Map();
    /** World-space placement of each moving entity's deck scene (tile units). */
    private readonly movement = new Map<number, Float32Array>();
    /** Each moving entity's hull centre in its own deck scene (tile units): x, 0, z. */
    private readonly centres = new Map<number, Float32Array>();
    /** Bobbing and movement combined for the view-space shader uniform. */
    private readonly composed = new Map<number, Float32Array>();
    /** Boats drawn as a flat shape this frame. */
    private readonly flattened = new Set<number>();
    private readonly viewInverse = mat4.create();
    private readonly animated = mat4.create();
    private readonly scratchCentre = new Float32Array(3);

    constructor(
        private worldEntityTypeLoader: WorldEntityTypeLoader | undefined,
        private seqTypeLoader: SeqTypeLoader | undefined,
        private skeletalSeqLoader: SkeletalSeqLoader | undefined,
    ) {}

    addEntity(entityIndex: number, configId: number, clientCycle: number): void {
        if (!this.worldEntityTypeLoader || !this.seqTypeLoader || !this.skeletalSeqLoader) {
            return;
        }

        try {
            const weType = this.worldEntityTypeLoader.load(configId);
            if (!weType || weType.idleAnimationId < 0) {
                return;
            }

            const seqType = this.seqTypeLoader.load(weType.idleAnimationId);
            if (!seqType || !seqType.isSkeletalSeq()) {
                return;
            }

            const skeletalSeq = this.skeletalSeqLoader.load(seqType.skeletalId);
            if (!skeletalSeq) {
                return;
            }

            const skeletalBase = skeletalSeq.skeletalBase;
            const duration = seqType.getSkeletalDuration();
            if (duration <= 0) {
                return;
            }

            this.entities.set(entityIndex, {
                skeletalSeq,
                skeletalBase,
                skeletalStart: seqType.skeletalStart,
                duration,
                startCycle: clientCycle,
                rootTransform: mat4.create() as Float32Array,
            });
        } catch (e) {
            console.log(
                `[WorldEntityAnimator] Failed to load animation for config ${configId}:`,
                e,
            );
        }
    }

    /**
     * Override the active animation for a world entity (sequence animation from mask update).
     * Pass animId = -1 to revert to the config idle animation.
     */
    setSequenceAnimation(
        entityIndex: number,
        animId: number,
        configId: number,
        clientCycle: number,
    ): void {
        if (animId < 0) {
            // Revert to idle: re-add with config idle animation
            this.entities.delete(entityIndex);
            this.addEntity(entityIndex, configId, clientCycle);
            return;
        }
        if (!this.seqTypeLoader || !this.skeletalSeqLoader) return;
        try {
            const seqType = this.seqTypeLoader.load(animId);
            if (!seqType || !seqType.isSkeletalSeq()) return;
            const skeletalSeq = this.skeletalSeqLoader.load(seqType.skeletalId);
            if (!skeletalSeq) return;
            const duration = seqType.getSkeletalDuration();
            if (duration <= 0) return;

            this.entities.set(entityIndex, {
                skeletalSeq,
                skeletalBase: skeletalSeq.skeletalBase,
                skeletalStart: seqType.skeletalStart,
                duration,
                startCycle: clientCycle,
                rootTransform:
                    this.entities.get(entityIndex)?.rootTransform ??
                    (mat4.create() as Float32Array),
            });
        } catch (e) {
            console.log(`[WorldEntityAnimator] Failed to set sequence animation ${animId}:`, e);
        }
    }

    removeEntity(entityIndex: number): void {
        this.entities.delete(entityIndex);
        this.movement.delete(entityIndex);
        this.centres.delete(entityIndex);
        this.composed.delete(entityIndex);
        this.flattened.delete(entityIndex);
    }

    clear(): void {
        this.entities.clear();
        this.movement.clear();
        this.centres.clear();
        this.composed.clear();
        this.flattened.clear();
    }

    /**
     * Sets (or clears) where an entity's deck scene is placed in the world this frame.
     * `centreX`/`centreZ` are the hull centre in the deck scene, in tiles: the placement
     * turns the deck about it, and so does the idle animation.
     */
    setMovement(
        entityIndex: number,
        worldTransform: Float32Array | undefined,
        centreX?: number,
        centreZ?: number,
    ): void {
        if (worldTransform) {
            this.movement.set(entityIndex, worldTransform);
            if (centreX !== undefined && centreZ !== undefined) {
                let centre = this.centres.get(entityIndex);
                if (!centre) {
                    centre = new Float32Array(3);
                    this.centres.set(entityIndex, centre);
                }
                centre[0] = centreX;
                centre[2] = centreZ;
            } else {
                this.centres.delete(entityIndex);
            }
        } else {
            this.movement.delete(entityIndex);
            this.centres.delete(entityIndex);
            this.composed.delete(entityIndex);
        }
    }

    /** Whether the deck is squashed flat this frame (WorldEntity.flattened). */
    setFlattened(entityIndex: number, flattened: boolean): void {
        if (flattened) this.flattened.add(entityIndex);
        else this.flattened.delete(entityIndex);
    }

    getMovement(entityIndex: number): Float32Array | undefined {
        return this.movement.get(entityIndex);
    }

    /**
     * Rebuilds the shader transforms for the current camera. The shader applies
     * `u_worldEntityTransform` after the view matrix, so a world-space placement M becomes
     * `V * M * V^-1` in view space. Call whenever the view matrix changes.
     *
     * The idle animation is part of the placement, as in OSRS (Scene.drawInternal): the deck
     * is moved to its hull centre, animated there, then turned to its heading and put in the
     * world. So the hull pitches and rolls about its own centre along its own axes. Applied
     * after the view matrix instead, the same small pitch turns the hull about the camera,
     * and the boat rises and sinks further the further away the camera is.
     */
    compose(viewMatrix: Float32Array): void {
        if (this.movement.size === 0) return;
        if (!mat4.invert(this.viewInverse, viewMatrix)) return;
        for (const [entityIndex, worldTransform] of this.movement) {
            let out = this.composed.get(entityIndex);
            if (!out) {
                out = mat4.create() as Float32Array;
                this.composed.set(entityIndex, out);
            }
            const bob = this.entities.get(entityIndex)?.rootTransform;
            const centre = this.centres.get(entityIndex);
            let placement = worldTransform;
            const flat = this.flattened.has(entityIndex);
            if (centre && (bob || flat)) {
                // worldTransform is T(position) * R(heading) * T(-centre): put the animation
                // between the heading and the move to the centre.
                const animated = this.animated;
                mat4.translate(animated, worldTransform, centre);
                if (bob) mat4.multiply(animated, animated, bob);
                if (flat) {
                    mat4.scale(animated, animated, [1, FLATTENED_HEIGHT_SCALE, 1]);
                    mat4.translate(animated, animated, [0, FLATTENED_LIFT, 0]);
                }
                const back = this.scratchCentre;
                back[0] = -centre[0];
                back[2] = -centre[2];
                mat4.translate(animated, animated, back);
                placement = animated as Float32Array;
            }
            mat4.multiply(out, placement, this.viewInverse);
            mat4.multiply(out, viewMatrix, out);
        }
    }

    tick(clientCycle: number): void {
        for (const [_, state] of this.entities) {
            const elapsed = clientCycle - state.startCycle;
            const frame =
                state.skeletalStart +
                (((elapsed % state.duration) + state.duration) % state.duration);

            state.skeletalBase.updateAnimMatrices(state.skeletalSeq, frame);

            const rootBone = state.skeletalBase.getBone(0);
            if (rootBone) {
                const src = rootBone.getAnimModelMatrix();

                // compose() applies this about the hull centre, before the heading, as OSRS
                // does (WorldEntity.applyDrawState, Scene.drawInternal).
                // Rotation (upper 3x3) is dimensionless — copy as-is.
                // Translation must be scaled from fine units to tile units.
                // Negate Y translation per OSRS (m13 = -m13).
                const dst = state.rootTransform;
                dst[0] = src[0];
                dst[1] = src[1];
                dst[2] = src[2];
                dst[3] = 0;
                dst[4] = src[4];
                dst[5] = src[5];
                dst[6] = src[6];
                dst[7] = 0;
                dst[8] = src[8];
                dst[9] = src[9];
                dst[10] = src[10];
                dst[11] = 0;
                dst[12] = src[12] / 128.0;
                dst[13] = -src[13] / 128.0;
                dst[14] = src[14] / 128.0;
                dst[15] = 1;
            }
        }
    }

    getTransform(entityIndex: number): Float32Array | undefined {
        return this.composed.get(entityIndex) ?? this.entities.get(entityIndex)?.rootTransform;
    }
}
