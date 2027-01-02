/** What a widget's original x and y are measured from (RuneLite's `WidgetPositionMode`). */
export const WidgetPositionMode = {
    ABSOLUTE_LEFT: 0,
    ABSOLUTE_TOP: 0,
    ABSOLUTE_CENTER: 1,
    ABSOLUTE_RIGHT: 2,
    ABSOLUTE_BOTTOM: 2,
    LEFT_16384THS: 3,
    TOP_16384THS: 3,
    CENTER_16384THS: 4,
    RIGHT_16384THS: 5,
    BOTTOM_16384THS: 5,
} as const;
