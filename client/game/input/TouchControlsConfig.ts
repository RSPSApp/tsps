/**
 * Tunables for mobile touch → OSRS click / camera mapping.
 */
export type TouchControlsConfig = {
    /** Hold duration (ms) before a stationary finger becomes a right-click. */
    holdMs: number;
    /**
     * Hold duration (ms) before moving a finger on an item in a scrolling list (the bank) drags
     * the item; moving sooner scrolls the list. Below {@link holdMs}, which opens the menu.
     */
    itemDragHoldMs: number;
    /**
     * Movement on either axis, in interface pixels, a pending touch may make and still be a tap;
     * past it the touch is a drag / orbit. Checked per axis, as the mobile client does.
     */
    dragThresholdPx: number;
    /**
     * Canvas pixels per interface pixel. Touch positions arrive in canvas pixels, so without it
     * the tolerance shrank on the screen as the canvas got denser (4 points on a 3x phone).
     */
    pointerScale: number;
    /** Multiplier applied to orbit deltas before they reach the camera. */
    orbitSensitivity: number;
    /**
     * When true, past-threshold one-finger drag orbits the camera (middle-mouse path).
     * When false (e.g. login world list), drag scrolls / cancels tap without orbiting.
     */
    enableCameraOrbit: boolean;
};

export const DEFAULT_TOUCH_CONTROLS: TouchControlsConfig = {
    holdMs: 600,
    itemDragHoldMs: 200,
    dragThresholdPx: 12,
    pointerScale: 1,
    orbitSensitivity: 1,
    enableCameraOrbit: true,
};
