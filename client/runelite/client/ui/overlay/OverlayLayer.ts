/** RuneLite's OverlayLayer. */
export const OverlayLayer = {
    /** Above the scene, under every interface. */
    ABOVE_SCENE: "ABOVE_SCENE",
    /** Above the scene and what is over actors' heads, under every interface. The default. */
    UNDER_WIDGETS: "UNDER_WIDGETS",
    /** Above the interfaces, under the right-click menu. */
    ABOVE_WIDGETS: "ABOVE_WIDGETS",
    /** Above the interfaces and tooltips. RuneLite also covers the right-click menu; here the menu stays on top. */
    ALWAYS_ON_TOP: "ALWAYS_ON_TOP",
    /** Only after what the overlay names with `drawAfterInterface` or `drawAfterLayer`. */
    MANUAL: "MANUAL",
} as const;
export type OverlayLayer = (typeof OverlayLayer)[keyof typeof OverlayLayer];
