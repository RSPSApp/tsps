import { clamp } from "../../../common/utils/MathUtil";
import type { HdEnvironment } from "./HdEnvironment";
import { HD_SURFACE_ENVIRONMENT_FLOATS, writeHdSurfaceEnvironment } from "./HdSurfaceEnvironment";

const TRANSITION_MS = 3000;
const TELEPORT_TILES = 41;
const GROUND_FOG_OFFSET = HD_SURFACE_ENVIRONMENT_FLOATS;
const FLOAT_COUNT = GROUND_FOG_OFFSET + 3;

interface SurfaceEnvironmentFrame {
    now: number;
    x: number;
    z: number;
    useLighting: boolean;
    instantTransition?: boolean;
    /** Undefined when the daylight cycle is off. */
    fixedSun?: boolean;
}

/** Smooth the material values shared by both renderers, following RLHD EnvironmentManager. */
export class HdSurfaceEnvironmentTransition {
    private readonly current = new Float32Array(FLOAT_COUNT);
    private readonly from = new Float32Array(FLOAT_COUNT);
    private readonly to = new Float32Array(FLOAT_COUNT);
    private environment?: HdEnvironment;
    private previousFrame?: SurfaceEnvironmentFrame;
    private startedAt = -Infinity;

    /** Linear authored water RGB and its weight, caustics, then underglow. */
    readonly surface = this.current.subarray(0, GROUND_FOG_OFFSET);
    /** Start/end in tiles and authored opacity. Renderers apply the user's fog settings on upload. */
    readonly groundFog = this.current.subarray(GROUND_FOG_OFFSET);

    reset(): void {
        this.environment = undefined;
        this.previousFrame = undefined;
        this.startedAt = -Infinity;
    }

    update(environment: HdEnvironment, frame: SurfaceEnvironmentFrame): void {
        const previous = this.previousFrame;
        const changedEnvironment = environment !== this.environment;
        const changedLighting = previous?.useLighting !== frame.useLighting;
        if (changedEnvironment || changedLighting) {
            const teleported = previous && Math.max(Math.abs(frame.x - previous.x), Math.abs(frame.z - previous.z)) >= TELEPORT_TILES;
            const fixedSunChanged = previous?.fixedSun !== undefined && frame.fixedSun !== undefined &&
                previous.fixedSun !== frame.fixedSun;
            if (!previous || teleported || previous.instantTransition || frame.instantTransition || fixedSunChanged || !changedEnvironment) {
                this.startedAt = -Infinity;
            } else {
                // A new transition starts at the currently displayed values even if it interrupts another.
                this.sample(frame.now);
                this.from.set(this.current);
                this.startedAt = frame.now;
            }
            writeHdSurfaceEnvironment(this.to, 0, environment, frame.useLighting);
            this.to[GROUND_FOG_OFFSET] = environment.groundFogStart / 128;
            this.to[GROUND_FOG_OFFSET + 1] = environment.groundFogEnd / 128;
            this.to[GROUND_FOG_OFFSET + 2] = environment.groundFogOpacity;
            this.environment = environment;
        }
        this.previousFrame = frame;
        this.sample(frame.now);
    }

    private sample(now: number): void {
        const t = clamp((now - this.startedAt) / TRANSITION_MS, 0, 1);
        if (t === 1) {
            this.current.set(this.to);
            this.startedAt = -Infinity;
            return;
        }
        const smooth = t * t * (3 - 2 * t);
        for (let i = 0; i < FLOAT_COUNT; i++) this.current[i] = this.from[i] + (this.to[i] - this.from[i]) * smooth;
    }
}
