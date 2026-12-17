/**
 * The follow camera's focal point: it eases toward the player every frame, as natively, by
 * 1/16 of the remaining distance per 20 ms client cycle of frame time. More than 500 units
 * away it jumps there.
 */
export interface FollowFocalState {
    followCamFocalXSub: number;
    followCamFocalZSub: number;
    /** The client cycle, with its fraction, of the last frame that moved the focal point. */
    followCamFocalLastClientCycle: number;
    followCamFocalInitialized: boolean;
}

const SNAP_DISTANCE = 500;
/** After a stall this long (a hidden tab) the focal point starts over at the player. */
const MAX_CATCH_UP_CYCLES = 32;

/**
 * Moves the focal point for a frame at client cycle `cycle` (fractional). Returns the whole
 * cycles that began since the last frame, for the easing that still runs per cycle.
 */
export function easeFollowFocal(state: FollowFocalState, targetX: number, targetZ: number, cycle: number): number {
    if (!state.followCamFocalInitialized || state.followCamFocalLastClientCycle < 0) {
        state.followCamFocalXSub = targetX;
        state.followCamFocalZSub = targetZ;
        state.followCamFocalLastClientCycle = cycle;
        state.followCamFocalInitialized = true;
        return 0;
    }
    const elapsed = cycle - state.followCamFocalLastClientCycle;
    const wholeCycles = Math.floor(cycle) - Math.floor(state.followCamFocalLastClientCycle);
    state.followCamFocalLastClientCycle = cycle;
    if (elapsed < 0 || elapsed > MAX_CATCH_UP_CYCLES) {
        state.followCamFocalXSub = targetX;
        state.followCamFocalZSub = targetZ;
        return 1;
    }
    const dx = targetX - state.followCamFocalXSub;
    const dz = targetZ - state.followCamFocalZSub;
    if (dx < -SNAP_DISTANCE || dx > SNAP_DISTANCE || dz < -SNAP_DISTANCE || dz > SNAP_DISTANCE) {
        state.followCamFocalXSub = targetX;
        state.followCamFocalZSub = targetZ;
    } else {
        const factor = Math.min(1, elapsed / 16);
        state.followCamFocalXSub += dx * factor;
        state.followCamFocalZSub += dz * factor;
    }
    return wholeCycles;
}
