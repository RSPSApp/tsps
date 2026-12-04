/**
 * How the arrow keys and a middle-mouse drag turn the camera in the native client.
 *
 * Both drive one pair of velocities, updated once per 20 ms client cycle:
 *
 * - A held arrow key moves the velocity halfway to its target each cycle (24 for yaw, 12 for
 *   pitch, times the camera speed); with no key held the velocity halves. Integer division
 *   makes it settle at 23 and 11, and gives the short ramp up and the glide to a stop.
 * - A drag sets the velocity to twice the cursor's distance from an anchor, and the anchor then
 *   moves halfway to the cursor. A drag of d pixels therefore turns 2d units in all, most of
 *   it within a few cycles. Letting go halves the velocity like a released key.
 *
 * The camera turns by half the velocity per cycle, spread over the frames in between.
 *
 * Units are the native ones: 2048 per turn, the cursor in game pixels. A positive yaw velocity is
 * the right arrow, a positive pitch velocity the up arrow.
 */
export interface CameraTurnKeys {
    left: boolean;
    right: boolean;
    up: boolean;
    down: boolean;
}

export interface CameraTurnSettings {
    /** Multiplies the key targets and the drag (the Camera plugin's camera speed). */
    speed: number;
    /** Inverts a drag only, as natively; the keys keep their direction. */
    invertYaw: boolean;
    invertPitch: boolean;
}

export const NO_CAMERA_KEYS: Readonly<CameraTurnKeys> = { left: false, right: false, up: false, down: false };
export const DEFAULT_CAMERA_TURN_SETTINGS: Readonly<CameraTurnSettings> = { speed: 1, invertYaw: false, invertPitch: false };

export const CAMERA_CYCLE_MS = 20;
const YAW_KEY_VELOCITY = 24;
const PITCH_KEY_VELOCITY = 12;
/** Keeps the virtual cursor positive, as screen coordinates are, so halving rounds the same way. */
const CURSOR_ORIGIN = 1 << 20;
const MAX_CATCH_UP_CYCLES = 32;

export class NativeCameraTurn {
    yawVelocity = 0;
    pitchVelocity = 0;

    private cursorX = 0;
    private cursorY = 0;
    private anchorX = CURSOR_ORIGIN;
    private anchorY = CURSOR_ORIGIN;
    private lastCycle?: number;

    /** Cursor movement in game pixels (right and down positive). */
    moveCursor(deltaX: number, deltaY: number): void {
        this.cursorX += deltaX;
        this.cursorY += deltaY;
    }

    /** One client cycle. */
    tick(keys: Readonly<CameraTurnKeys>, dragging: boolean, settings: Readonly<CameraTurnSettings>): void {
        const mouseX = CURSOR_ORIGIN + Math.round(this.cursorX);
        const mouseY = CURSOR_ORIGIN + Math.round(this.cursorY);
        const speed = settings.speed;
        if (dragging) {
            const deltaY = mouseY - this.anchorY;
            const deltaX = this.anchorX - mouseX;
            this.pitchVelocity = toInt(deltaY * 2 * speed);
            this.yawVelocity = toInt(deltaX * 2 * speed);
            if (settings.invertPitch) this.pitchVelocity = -this.pitchVelocity;
            if (settings.invertYaw) this.yawVelocity = -this.yawVelocity;
            // One pixel away, halving would never arrive: the anchor jumps to the cursor.
            this.anchorY = deltaY !== -1 && deltaY !== 1 ? toInt((mouseY + this.anchorY) / 2) : mouseY;
            this.anchorX = deltaX !== -1 && deltaX !== 1 ? toInt((mouseX + this.anchorX) / 2) : mouseX;
            return;
        }
        if (keys.left) this.yawVelocity = approach(this.yawVelocity, toInt(-YAW_KEY_VELOCITY * speed));
        else if (keys.right) this.yawVelocity = approach(this.yawVelocity, toInt(YAW_KEY_VELOCITY * speed));
        else this.yawVelocity = toInt(this.yawVelocity / 2);

        if (keys.up) this.pitchVelocity = approach(this.pitchVelocity, toInt(PITCH_KEY_VELOCITY * speed));
        else if (keys.down) this.pitchVelocity = approach(this.pitchVelocity, toInt(-PITCH_KEY_VELOCITY * speed));
        else this.pitchVelocity = toInt(this.pitchVelocity / 2);

        this.anchorX = mouseX;
        this.anchorY = mouseY;
    }

    /**
     * Runs the cycles that passed since the last call. After a long pause (a hidden tab) the
     * turn starts from rest instead of replaying the gap, as the follow camera does.
     */
    advance(cycle: number, keys: Readonly<CameraTurnKeys>, dragging: boolean, settings: Readonly<CameraTurnSettings>): void {
        let elapsed = this.lastCycle === undefined ? 1 : cycle - this.lastCycle;
        this.lastCycle = cycle;
        if (elapsed < 0 || elapsed > MAX_CATCH_UP_CYCLES) {
            this.reset();
            elapsed = 1;
        }
        for (let i = 0; i < elapsed; i++) this.tick(keys, dragging, settings);
    }

    /** The turn over `elapsedMs` at the current velocity, in native units. */
    integrate(elapsedMs: number): { yaw: number; pitch: number } {
        const cycles = Math.min(Math.max(elapsedMs, 0), MAX_CATCH_UP_CYCLES * CAMERA_CYCLE_MS) / CAMERA_CYCLE_MS;
        return { yaw: (this.yawVelocity * cycles) / 2, pitch: (this.pitchVelocity * cycles) / 2 };
    }

    /** Stops the turn and forgets the drag (input taken away, or a long pause). */
    reset(): void {
        this.yawVelocity = this.pitchVelocity = 0;
        this.cursorX = this.cursorY = 0;
        this.anchorX = this.anchorY = CURSOR_ORIGIN;
    }
}

/** Java's (int): toward zero, and never a negative zero. */
function toInt(value: number): number {
    return value | 0;
}

/** Halfway to the target, with Java's integer division (toward zero). */
function approach(velocity: number, target: number): number {
    return toInt((target - velocity) / 2) + velocity;
}

export interface CameraTurnFrame {
    /** The client cycle (20 ms) this frame falls in. */
    cycle: number;
    keys: Readonly<CameraTurnKeys>;
    settings: Readonly<CameraTurnSettings>;
    touch: boolean;
    /** A camera drag is held (middle mouse, the right-drag option, or one finger). */
    dragging: boolean;
    /** Drag since the last frame in canvas pixels, last position minus this one. */
    dragDeltaX: number;
    dragDeltaY: number;
    /** Canvas pixels per game pixel on each axis (they differ in stretched fixed mode). */
    renderScaleX?: number;
    renderScaleY?: number;
}

/** What a frame turns the camera by, in the renderer's units, split by source. */
export interface CameraTurnBuckets {
    deltaTime: number;
    keyYaw: number;
    keyPitch: number;
    dragYaw: number;
    dragPitch: number;
    /**
     * How far a mouse camera drag moved the cursor sideways this frame, in game pixels, signed
     * like the turn it causes (so inverted with the yaw inversion). That turn arrives in dragYaw
     * over the next cycles, 2 units per pixel, and what is left when the button comes up goes to
     * keyYaw: a reader that counts a drag's length counts this instead.
     */
    dragCursorX?: number;
}

/** A finger turns the camera directly, this far per canvas pixel. */
const TOUCH_DRAG_SCALE = 0.9;

/**
 * One frame of arrow keys and camera drag, added to `rotation`. The renderer's yaw runs the
 * other way from the native one and its pitch covers the native 128-383 as 0-512. A touch drag
 * keeps its direct mapping (with the camera speed and inversion): the native rules are a
 * desktop mouse's.
 */
export function turnCameraFromInput(turn: NativeCameraTurn, rotation: CameraTurnBuckets, frame: CameraTurnFrame): void {
    const { settings } = frame;
    if (frame.touch) {
        rotation.dragYaw += frame.dragDeltaX * -TOUCH_DRAG_SCALE * settings.speed * (settings.invertYaw ? -1 : 1);
        rotation.dragPitch += frame.dragDeltaY * -TOUCH_DRAG_SCALE * settings.speed * (settings.invertPitch ? -1 : 1);
    }
    const dragging = frame.dragging && !frame.touch;
    if (dragging) {
        const movedX = -frame.dragDeltaX / (frame.renderScaleX || 1);
        turn.moveCursor(movedX, -frame.dragDeltaY / (frame.renderScaleY || 1));
        rotation.dragCursorX = (rotation.dragCursorX ?? 0) + (settings.invertYaw ? -movedX : movedX);
    }
    turn.advance(frame.cycle, frame.keys, dragging, settings);
    const turned = turn.integrate(rotation.deltaTime);
    const yaw = -turned.yaw;
    const pitch = (turned.pitch * 512) / 255;
    if (dragging) {
        rotation.dragYaw += yaw;
        rotation.dragPitch += pitch;
    } else {
        rotation.keyYaw += yaw;
        rotation.keyPitch += pitch;
    }
}
