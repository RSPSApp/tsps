/** The bits of a widget's click mask (RuneLite's `WidgetConfig`). */
export const WidgetConfig = {
    SHOW_MENU_OPTION_NINE: 1 << 9,
    USE_GROUND_ITEM: 1 << 11,
    USE_NPC: 2 << 11,
    USE_OBJECT: 4 << 11,
    USE_PLAYER: 8 << 11,
    USE_ITEM: 16 << 11,
    USE_WIDGET: 32 << 11,
    DRAG: 1 << 17,
    DRAG_ON: 1 << 20,
    WIDGET_USE_TARGET: 1 << 21,
    /** The bit that sends the 0-based action to the server. */
    transmitAction: (action: number): number => 1 << (action + 1),
} as const;
