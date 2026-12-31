import type { WidgetManager } from "../widgets/WidgetManager";
import type { WidgetNode } from "../widgets/WidgetNode";

/** A field of a widget and the one it is laid out from. */
const RAW = { x: "rawX", y: "rawY", width: "rawWidth", height: "rawHeight" } as const;

/** Changes a widget only when something is different, so that it can be called every frame. */
export function put(manager: WidgetManager, widget: WidgetNode | undefined | null, values: Record<string, unknown>): void {
    if (!widget) return;
    const target = widget as any;
    let changed = false;
    for (const [key, value] of Object.entries(values)) {
        const field = RAW[key as keyof typeof RAW] ?? key;
        if (target[field] === value) continue;
        target[field] = value;
        if (field !== key) target[key] = value;
        changed = true;
    }
    if (!changed) return;
    manager.invalidateWidget(widget);
    manager.invalidateWidgetRender(widget);
}
