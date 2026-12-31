export interface Position {
    x: number;
    y: number;
    z: number;
    orientation: number;
}

interface PathStep {
    position: Position;
    /** The client cycle the step arrived on. */
    cycle: number;
}

function copyPosition(src: Position, dst: Position): void {
    dst.x = src.x;
    dst.y = src.y;
    dst.z = src.z;
    dst.orientation = src.orientation;
}

function createPosition(): Position {
    return { x: 0, y: 0, z: 0, orientation: 0 };
}

function createPathStep(): PathStep {
    return { position: createPosition(), cycle: 0 };
}

/**
 * OSRS (LinearWorldEntityInterpolator.endOffset): worldEntityInterpolationDurationMs=600 /
 * clientTickDurationMs=20 = 30, + 3 = 33. A move ends this many cycles after its step
 * arrived, not after the move began: a step arrives every 30 cycles, so each move starts
 * about 3 cycles after its step and takes 30, keeping pace with the server.
 */
const INTERPOLATION_END_OFFSET_CYCLES = 33;

export class WorldEntity {
    readonly worldViewId: number;
    ownerWorldViewId: number = -1;

    readonly position: Position = createPosition();
    readonly pathSteps: PathStep[];
    pendingPathStepCount: number = 0;
    interpolationInitialized: boolean = false;
    private hasInterpolated: boolean = false;
    /** False until the first WORLDENTITY_INFO spawn places the entity in the world. */
    hasPosition: boolean = false;

    configId: number = -1;
    actionMask: number = 31;
    /** Whose it is: 0 nobody's, 1 another player's, 2 the player's own (WorldEntityOverlap). */
    drawMode: number = 0;
    /** Drawn this frame as a flat tinted shape with nobody aboard and no clicks (WorldEntityOverlap). */
    flattened: boolean = false;
    /** Active sequence animation id (-1 = none, overrides config idle anim). */
    sequenceAnimationId: number = -1;
    /** Current frame within the active sequence animation. */
    sequenceFrame: number = 0;

    private readonly interpStart: Position = createPosition();
    private readonly interpTarget: Position = createPosition();
    private interpStartCycle: number = 0;
    private interpEndCycle: number = 0;

    constructor(worldViewId: number) {
        this.worldViewId = worldViewId;
        this.pathSteps = new Array(10);
        for (let i = 0; i < 10; i++) {
            this.pathSteps[i] = createPathStep();
        }
    }

    setPosition(pos: Position): void {
        this.hasPosition = true;
        this.hasInterpolated = false;
        copyPosition(pos, this.position);
        copyPosition(pos, this.pathSteps[0].position);
        this.pendingPathStepCount = 0;
        this.interpolationInitialized = false;
    }

    /**
     * Queue a smoothly interpolated move. OSRS sends scene-local positions and snaps anything
     * outside the 104-tile scene; our server sends absolute world fine coordinates, so every
     * queued move interpolates.
     */
    queuePosition(pos: Position, cycle: number): void {
        if (!this.hasPosition) {
            this.setPosition(pos);
            return;
        }
        this.enqueuePathStep(pos, cycle);
    }

    private enqueuePathStep(pos: Position, cycle: number): void {
        if (this.pendingPathStepCount < 9) {
            this.pendingPathStepCount++;
        }

        for (let i = this.pendingPathStepCount; i > 0; i--) {
            const tmp = this.pathSteps[i];
            this.pathSteps[i] = this.pathSteps[i - 1];
            this.pathSteps[i - 1] = tmp;
        }

        copyPosition(pos, this.pathSteps[0].position);
        this.pathSteps[0].cycle = cycle;
    }

    interpolatePath(cycle: number, cycleFraction: number): void {
        if (!this.hasPosition) return;
        if (this.pendingPathStepCount === 0) {
            this.setPosition(this.pathSteps[0].position);
            return;
        }

        // A move that ends during this frame hands the rest of the frame to the next one; waiting
        // for the next frame would hold the boat back for part of a frame every server tick.
        while (this.pendingPathStepCount > 0) {
            if (!this.interpolationInitialized) {
                if (this.hasInterpolated) {
                    this.interpolateAtCycleFloat(cycle - 1);
                }
                this.beginPathStepInterpolation(cycle);
                this.interpolationInitialized = true;
            }
            this.hasInterpolated = true;

            if (!this.interpolateAtCycleFloat(cycle + cycleFraction)) return;
            this.pendingPathStepCount--;
            this.interpolationInitialized = false;
        }
    }

    private beginPathStepInterpolation(cycle: number): void {
        copyPosition(this.position, this.interpStart);
        copyPosition(this.pathSteps[0].position, this.interpTarget);
        this.interpStartCycle = cycle - 1;
        this.interpEndCycle = this.pathSteps[0].cycle + INTERPOLATION_END_OFFSET_CYCLES;
    }

    private interpolateAtCycleFloat(cycle: number): boolean {
        if (this.interpStartCycle >= this.interpEndCycle) {
            copyPosition(this.interpTarget, this.position);
            return true;
        }

        const progress =
            (cycle - this.interpStartCycle) / (this.interpEndCycle - this.interpStartCycle);
        interpolatePosition(this.interpStart, this.interpTarget, progress, this.position);
        return progress >= 1.0;
    }

    getFineBaseX(sizeX: number, baseXOffset: number): number {
        return sizeX * 64 + baseXOffset;
    }

    getFineBaseY(sizeY: number, baseYOffset: number): number {
        return sizeY * 64 + baseYOffset;
    }

    isActionEnabledAt(index: number): boolean {
        if (index < 0 || index > 4) return true;
        return (this.actionMask & (1 << index)) !== 0;
    }
}

function interpolatePosition(
    start: Position,
    target: Position,
    progress: number,
    out: Position,
): void {
    const t = Math.max(0, Math.min(1, progress));

    // Not whole units: a boat covers only a few a frame, so rounding them makes its pace uneven.
    out.x = start.x + (target.x - start.x) * t;
    out.z = start.z + (target.z - start.z) * t;

    // Orientation wraparound: find shortest path around the 2048-unit circle
    let angleDelta = (target.orientation - start.orientation + 2048) % 2048;
    if (angleDelta > 1024) {
        angleDelta = -(2048 - angleDelta);
    }
    out.orientation = (start.orientation + angleDelta * t + 2048) % 2048;
}
