/**
 * RuneLite's OverlayPosition: DYNAMIC, or the snap corner an overlay sits in. BELOW_MINIMAP is
 * ours. DETACHED and TOOLTIP are not ported.
 */
export const OverlayPosition = {
    /** The overlay draws where it wants, in canvas pixels. */
    DYNAMIC: "DYNAMIC",
    TOP_LEFT: "TOP_LEFT",
    TOP_CENTER: "TOP_CENTER",
    TOP_RIGHT: "TOP_RIGHT",
    BELOW_MINIMAP: "BELOW_MINIMAP",
    BOTTOM_LEFT: "BOTTOM_LEFT",
    BOTTOM_RIGHT: "BOTTOM_RIGHT",
    ABOVE_CHATBOX_RIGHT: "ABOVE_CHATBOX_RIGHT",
    CANVAS_TOP_RIGHT: "CANVAS_TOP_RIGHT",
} as const;
export type OverlayPosition = (typeof OverlayPosition)[keyof typeof OverlayPosition];
