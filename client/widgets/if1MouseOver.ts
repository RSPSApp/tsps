import type { WidgetNode } from "./WidgetNode";

/**
 * The legacy (IF1) component under the pointer: a component with a mouse-over redirect names
 * another component of its group, one with a mouse-over colour names itself. A hidden layer
 * that is named this way is shown, with everything in it, buttons included.
 *
 * The pointer is tested against every such component that was drawn, not only against the
 * topmost click target: a redirecting sprite has no options of its own, and the button it
 * reveals lies over it.
 */
interface WidgetLookup {
    getWidgetByUid(uid: number): WidgetNode | undefined;
    isEffectivelyHidden(uid: number): boolean;
    isClippedAt(uid: number, x: number, y: number): boolean;
    invalidateWidgetRender(w: WidgetNode, source?: string): void;
}

export class If1MouseOver {
    /** The named component, or null. */
    uid: number | null = null;
    private readonly drawn = new Set<WidgetNode>();
    private source: WidgetNode | null = null;
    private named: WidgetNode | undefined;

    static isSource(w: WidgetNode): boolean {
        return w.isIf3 === false && ((w.mouseOverRedirect ?? -1) >= 0 || !!w.mouseOverColor);
    }

    add(w: WidgetNode): void {
        this.drawn.add(w);
    }

    /** A full redraw draws every visible component again. */
    clear(): void {
        this.drawn.clear();
    }

    /**
     * Names what the point is over (canvas pixels; null: no pointer, so nothing is named).
     * A change redraws the component that named the old one and the one naming the new one:
     * a layer not yet drawn has no place of its own to redraw.
     */
    update(point: { x: number; y: number } | null, widgets: WidgetLookup): void {
        const lookup = (uid: number) => widgets.getWidgetByUid(uid);
        const hidden = (uid: number) => widgets.isEffectivelyHidden(uid);
        let source: WidgetNode | null = null;
        if (point) {
            for (const w of this.drawn) {
                if (lookup(w.uid) === w && visibleAt(w, point.x, point.y, widgets) && !hidden(w.uid)) source = w;
            }
        }
        const redirect = source?.mouseOverRedirect ?? -1;
        const next = !source ? null : redirect >= 0 ? (((source.uid >>> 16) << 16) | redirect) | 0 : source.uid | 0;
        const named = next === null ? undefined : lookup(next);
        if (named !== this.named) {
            if (this.named) this.named.if1Shown = false;
            if (named) named.if1Shown = true;
            this.named = named;
        }
        if (next === this.uid) return;
        const previous = this.source;
        this.uid = next;
        this.source = source;
        for (const w of [previous, source]) {
            if (w) widgets.invalidateWidgetRender(w, "widget-hover");
        }
    }
}

/** Inside the component's drawn box, and not cut off by the layers or the mount around it. */
function visibleAt(w: WidgetNode, x: number, y: number, widgets: WidgetLookup): boolean {
    // Never placed on screen: there is nothing to point at.
    if (w._absX === undefined || w._absY === undefined || w._absWidth === undefined || w._absHeight === undefined) {
        return false;
    }
    return !widgets.isClippedAt(w.uid, x, y);
}
