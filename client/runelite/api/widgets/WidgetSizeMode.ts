/** How a widget's original width and height give its size (RuneLite's `WidgetSizeMode`). */
export const WidgetSizeMode = {
    ABSOLUTE: 0,
    /** The parent's size less the original one. */
    MINUS: 1,
    /** 16384ths of the parent's size. */
    ABSOLUTE_16384THS: 2,
} as const;
