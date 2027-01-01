import type { RecordingGraphics2D } from "@runelite/awt/Graphics2D";
import type { WidgetItem } from "@runelite/api/widgets/WidgetItem";
import type { WidgetOverlay, WidgetOverlayDrawContext } from "../../../../game/plugins/ClientPluginManager";
import { type DrawnRect, GLGraphics2D } from "./GLGraphics2D";
import { lastMeasure, type Measure, measureOf, type Overlay, sameMeasure } from "./Overlay";
import { tooltipManager } from "./tooltip/TooltipManager";
import { WidgetItemOverlay } from "./WidgetItemOverlay";

/** The items in an interface or layer, none unless `wanted`; undefined while it isn't on screen. */
export type ItemsIn = (key: number, wanted: boolean) => WidgetItem[] | undefined;

type Part = { graphics: RecordingGraphics2D; coverage: DrawnRect[] };
type Recording = { measure: Measure | undefined; items: string; shown: Part; dragged?: Part };

const describe = (items: WidgetItem[]): string => JSON.stringify(items.map((item) => {
    const { x, y, width, height } = item.getCanvasBounds();
    return [item.getId(), item.getQuantity(), x, y, width, height];
}));

/**
 * Draws an overlay after the interfaces and layers it names (`drawAfterInterface`,
 * `drawAfterLayer`): RuneLite's OverlayRenderer.renderAfterInterface and renderAfterLayer.
 *
 * `render` runs once a frame for each that is on screen. Scrolling and dragging move items only
 * as the interface is drawn, so one whose items have moved by then is recorded again.
 */
export class InterfaceOverlay implements WidgetOverlay {
    readonly drawAfter: ReadonlySet<number>;
    private readonly recordings = new Map<number, Recording>();

    constructor(
        private readonly overlay: Overlay,
        private readonly itemsIn: ItemsIn,
    ) {
        this.drawAfter = overlay.getDrawHooks();
    }

    signature(): string {
        const signatures: unknown[] = [];
        for (const key of this.drawAfter) {
            const items = this.items(key);
            if (!items) {
                this.recordings.delete(key);
                continue;
            }
            const { shown, dragged } = this.record(key, items, lastMeasure());
            if (!shown.graphics.isEmpty()) signatures.push([key, shown.graphics.signature()]);
            if (dragged) signatures.push([key, "dragged", dragged.graphics.signature()]);
        }
        return signatures.length > 0 ? JSON.stringify(signatures) : "";
    }

    coverage(): DrawnRect[] {
        return [...this.recordings.values()].flatMap(({ shown, dragged }) => [...shown.coverage, ...(dragged?.coverage ?? [])]);
    }

    draw(context: WidgetOverlayDrawContext, after?: number): DrawnRect[] {
        const now = measureOf(context);
        for (const key of after === undefined ? this.drawAfter : [after]) {
            const items = this.items(key);
            let recording = this.recordings.get(key);
            if (!items || !recording) continue;
            if (!sameMeasure(recording.measure, now) || recording.items !== describe(items)) {
                // This frame has its tooltips already.
                recording = tooltipManager.ignoring(() => this.record(key, items, now));
            }
            const part = after === undefined ? recording.dragged : recording.shown;
            if (part && !part.graphics.isEmpty()) {
                part.graphics.replay(new GLGraphics2D(context, { x: 0, y: 0, scaleX: 1, scaleY: 1 }, "dynamic"));
            }
        }
        return this.coverage();
    }

    private items(key: number): WidgetItem[] | undefined {
        return this.itemsIn(key, this.overlay instanceof WidgetItemOverlay);
    }

    private record(key: number, items: WidgetItem[], measure: Measure | undefined): Recording {
        const render = (shown: WidgetItem[]): Part => {
            if (this.overlay instanceof WidgetItemOverlay) this.overlay.setWidgetItems(shown);
            const { graphics } = this.overlay.record(measure);
            return { graphics, coverage: graphics.coverage() };
        };
        const isDragged = (item: WidgetItem) => item.getDraggingCanvasBounds() !== null;
        const dragged = this.overlay instanceof WidgetItemOverlay ? items.filter(isDragged) : [];
        const recording: Recording = {
            measure,
            items: describe(items),
            shown: render(dragged.length > 0 ? items.filter((item) => !isDragged(item)) : items),
            dragged: dragged.length > 0 ? render(dragged) : undefined,
        };
        this.recordings.set(key, recording);
        return recording;
    }
}
