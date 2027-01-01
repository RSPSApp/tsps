import type { ChatRequest } from "../chatRequests";
import { ClickMode } from "../InputManager";
import type { InputManager } from "../InputManager";
import type { WidgetManager } from "../../widgets/WidgetManager";
import {
    clearDragWidgetVisualState,
    getDragParentDepth,
    isInventoryContainer,
    isWidgetDraggable,
    resolveClickedWidgetParent,
    resolveDragParentByFlags,
} from "./interaction/widgetDragHelpers";
import {
    getUiClickRegistry,
    getWorldClickBlockingWidgetAtPoint,
    handleTradeRequestChatClick,
    isPointerOverMinimapClickTarget,
} from "./interaction/widgetClickProbe";

export type WidgetInteractionControllerDeps = {
    getWidgetManager: () => WidgetManager | undefined;
    getInputManager: () => InputManager | undefined;
    getRendererCanvas: () => unknown;
    getChatRequestsByName: () => ReadonlyMap<string, ChatRequest>;
    /** Whether the transparent chatbox's message area is click-through now. */
    isChatboxClickThrough?: () => boolean;
};

/**
 * Widget drag, click-state, and UI click-probe helpers extracted from OsrsClient.
 */
export class WidgetInteractionController {
    /**
     * RuneLite's WidgetDrag event: once per client cycle while a widget is dragged, after the
     * widget under the cursor (draggedOnWidget) is found, and once more on release before the
     * drop is handled (`released`). A listener may set draggedOnWidget to null to cancel the drop.
     */
    static readonly dragListeners = new Set<(event: { released: boolean }) => void>();

    dragSourceWidget: any = null;
    clickedWidget: any = null;
    clickedWidgetParent: any = null;
    clickedWidgetX: number = 0;
    clickedWidgetY: number = 0;
    clickedWidgetHandled: boolean = false;
    /** A press-only widget the click passed through to the op beneath it: its onRelease fires on release too. */
    pressedWidget: any = null;

    widgetDragDuration: number = 0;
    /** Client cycle (20ms) at which the current press started; drag dead time counts from it. */
    dragClickCycle: number = 0;
    isDraggingWidget: boolean = false;
    dragClickX: number = 0;
    dragClickY: number = 0;
    draggedOnWidget: any = null;
    /** A plugin cancelled the drop: draggedOnWidget is null then, but so it is over an empty slot. */
    dropCancelled: boolean = false;

    /** The coordinates the dragged widget's onDrag script was last given. */
    dragScriptX: number = 0;
    dragScriptY: number = 0;
    lastDragHitX: number = -1;
    lastDragHitY: number = -1;

    deferredWidgetAction: any = null;
    /**
     * The widget beneath a pressed script-draggable item that offers the menu op (the bolt pouch's
     * slot under its bolts): a release without a drag runs this widget's op.
     */
    dragPassThroughWidget: any = null;
    /**
     * The left-click action a picked-up widget offered when it was pressed. Natively the top
     * menu entry is saved at the pickup and a release without a drag runs that entry, whatever
     * the menu would offer by then (Shift pressed or let go in between).
     */
    pickupAction: { widget: any; action: any } | null = null;

    dragRenderAreaAbsX?: number;
    dragRenderAreaAbsY?: number;

    constructor(private readonly deps: WidgetInteractionControllerDeps) {}

    isInventoryContainer(parentUid: number): boolean {
        return isInventoryContainer(this.deps.getWidgetManager(), parentUid);
    }

    getDragParentDepth(w: any): number {
        return getDragParentDepth(this.deps.getWidgetManager(), w);
    }

    resolveDragParentByFlags(w: any): any | null {
        return resolveDragParentByFlags(this.deps.getWidgetManager(), w);
    }

    resolveClickedWidgetParent(w: any): any | null {
        return resolveClickedWidgetParent(this.deps.getWidgetManager(), w);
    }

    isWidgetDraggable(w: any): boolean {
        return isWidgetDraggable(this.deps.getWidgetManager(), w);
    }

    /**
     * cc_dragpickup: a script starts a drag of `widget`, held at the offset it named (a click on a
     * scrollbar's track picks up the handle by its middle). As in OSRS, a widget already held stays
     * the one held: a press on the handle runs the track's script too.
     */
    pickUp(widget: any): void {
        if (this.clickedWidget && this.isWidgetDraggable(this.clickedWidget)) return;
        this.dragSourceWidget = widget;
        this.isDraggingWidget = true;
        // Set clickedWidget to the dragged widget so drag handling works
        this.clickedWidget = widget;
        this.clickedWidgetParent = this.resolveClickedWidgetParent(widget);
        // The pickup offset is in logical (widget) coordinates, but clickedWidgetX/Y are
        // subtracted from pixel-space mouse coordinates, so scale it to pixel space.
        const [scaleX, scaleY] = this.getUiRenderScale();
        this.clickedWidgetX = (widget._dragPickupOffsetX ?? 0) * scaleX;
        this.clickedWidgetY = (widget._dragPickupOffsetY ?? 0) * scaleY;

        // Absolute position of the drag render area: the explicit area, else derived from the
        // dragged widget's own position, else relative positions.
        const renderArea = this.clickedWidgetParent ?? widget;
        if (renderArea._absX !== undefined && renderArea._absY !== undefined) {
            this.dragRenderAreaAbsX = renderArea._absX;
            this.dragRenderAreaAbsY = renderArea._absY;
        } else if (widget._absX !== undefined && widget._absY !== undefined) {
            this.dragRenderAreaAbsX = widget._absX - (widget.x ?? 0);
            this.dragRenderAreaAbsY = widget._absY - (widget.y ?? 0);
        } else {
            this.dragRenderAreaAbsX = renderArea.x ?? 0;
            this.dragRenderAreaAbsY = renderArea.y ?? 0;
        }
    }

    getUiRenderScale(): [number, number] {
        const canvas = this.deps.getInputManager()?.element as HTMLCanvasElement | undefined;
        const widgetManager = this.deps.getWidgetManager();
        const widgetScaleX = Number(this.clickedWidget?._absScaleX);
        const widgetScaleY = Number(this.clickedWidget?._absScaleY);
        if (widgetScaleX > 0 && widgetScaleY > 0) return [widgetScaleX, widgetScaleY];
        // The renderer records the scale it drew the gameframe at on its root. Canvas over
        // layout size is not that in fixed mode, which is centred and can stretch unevenly.
        const root = widgetManager?.getAllGroupRoots?.(widgetManager.rootInterface)?.[0] as any;
        const rootScaleX = Number(root?.__widgetRenderScaleX);
        const rootScaleY = Number(root?.__widgetRenderScaleY);
        if (rootScaleX > 0 && rootScaleY > 0) return [rootScaleX, rootScaleY];
        const layoutW = widgetManager?.canvasWidth || 0;
        const layoutH = widgetManager?.canvasHeight || 0;
        const bufW = canvas?.width || 0;
        const bufH = canvas?.height || 0;
        const sx = layoutW > 0 && bufW > 0 ? bufW / layoutW : 1;
        const sy = layoutH > 0 && bufH > 0 ? bufH / layoutH : 1;
        return [sx, sy];
    }

    isWidgetInteractionStale(widget: any): boolean {
        const uid = typeof widget?.uid === "number" ? widget.uid | 0 : 0;
        const widgetManager = this.deps.getWidgetManager();
        if (uid === 0 || !widgetManager) return true;
        return (
            widgetManager.getWidgetByUid(uid) !== widget ||
            widgetManager.isEffectivelyHidden(uid)
        );
    }

    clearDragWidgetVisualState(widget: any): void {
        clearDragWidgetVisualState(this.deps.getWidgetManager(), widget);
    }

    cancelActiveUiClickIfHeld(): void {
        const inputManager = this.deps.getInputManager();
        const isHeld =
            inputManager?.clickMode2 === ClickMode.LEFT ||
            inputManager?.isDragging?.() === true;
        if (!isHeld) return;
        (this.deps.getRendererCanvas() as any)?.__inputBridge?.consumeClick?.();
    }

    clearWidgetInteractionState(): void {
        const clicked = this.clickedWidget;
        const dragSource = this.dragSourceWidget;

        this.clearDragWidgetVisualState(clicked);
        if (dragSource && dragSource !== clicked) {
            this.clearDragWidgetVisualState(dragSource);
        }

        this.clickedWidget = null;
        this.clickedWidgetParent = null;
        this.clickedWidgetX = 0;
        this.clickedWidgetY = 0;
        this.clickedWidgetHandled = false;
        this.pressedWidget = null;
        this.widgetDragDuration = 0;
        this.isDraggingWidget = false;
        this.dragClickX = 0;
        this.dragClickY = 0;
        this.dragSourceWidget = null;
        this.draggedOnWidget = null;
        this.dropCancelled = false;
        this.deferredWidgetAction = null;
        this.dragPassThroughWidget = null;
        this.pickupAction = null;
        this.lastDragHitX = -1;
        this.lastDragHitY = -1;
        delete this.dragRenderAreaAbsX;
        delete this.dragRenderAreaAbsY;
        this.cancelActiveUiClickIfHeld();
    }

    clearStaleWidgetInteractionState(): void {
        if (this.clickedWidget && this.isWidgetInteractionStale(this.clickedWidget)) {
            this.clearWidgetInteractionState();
            return;
        }

        if (this.dragSourceWidget && this.isWidgetInteractionStale(this.dragSourceWidget)) {
            this.clearWidgetInteractionState();
            return;
        }

        if (
            this.deferredWidgetAction?.widget &&
            this.isWidgetInteractionStale(this.deferredWidgetAction.widget)
        ) {
            this.deferredWidgetAction = null;
            this.cancelActiveUiClickIfHeld();
        }

        if (this.draggedOnWidget && this.isWidgetInteractionStale(this.draggedOnWidget)) {
            this.draggedOnWidget = null;
        }
    }

    getWorldClickBlockingWidgetAtPoint(px: number, py: number): any | null {
        return getWorldClickBlockingWidgetAtPoint(
            this.deps.getWidgetManager(),
            this.clickedWidget,
            px,
            py,
            this.deps.isChatboxClickThrough?.() ?? false,
        );
    }

    isPointOverWidget(px: number, py: number): boolean {
        return this.getWorldClickBlockingWidgetAtPoint(px, py) !== null;
    }

    handleTradeRequestChatClick(widgets: readonly any[]): boolean {
        return handleTradeRequestChatClick(
            widgets,
            this.deps.getChatRequestsByName(),
        );
    }

    getUiClickRegistry() {
        return getUiClickRegistry(this.deps.getRendererCanvas());
    }

    isPointerOverMinimapClickTarget(screenX: number, screenY: number): boolean {
        return isPointerOverMinimapClickTarget(
            this.deps.getRendererCanvas(),
            screenX,
            screenY,
        );
    }
}
