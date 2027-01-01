/** Takes component ids apart and makes them (RuneLite's `WidgetUtil`). */
export const WidgetUtil = {
    componentToInterface: (component: number): number => component >>> 16,
    componentToId: (component: number): number => component & 0xffff,
    packComponentId: (interfaceId: number, childId: number): number => (interfaceId << 16) | childId,
};
