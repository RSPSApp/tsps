import { HapticEvent, haptic } from "../../input/Haptics";
import type { ScriptEvent } from "../../../rs/cs2/Cs2Vm";
import { clientDisplayState } from "../../../rs/cs2/ClientDisplayState";
import {
    VARBIT_ANTIDRAG_DELAY,
    VARBIT_ANTIDRAG_DISABLEKEY,
    VARBIT_ANTIDRAG_ENABLED,
    VARBIT_ANTIDRAG_KEY,
    antiDragHoldCycles,
} from "../../antiDrag";
import { findDropTarget } from "../../../widgets/menu/utils";
import { type WidgetInputControllerDeps, type WidgetInputFrame, cyclesSince } from "./widgetInputTypes";
import { WidgetInteractionController } from "../WidgetInteractionController";
import type { WidgetManager } from "../../../widgets/WidgetManager";

/**
 * Where a dragged widget's top-left corner goes for a cursor position: the cursor less the
 * offset it was picked up at, held inside the drag parent. Canvas pixels.
 */
export function clampDragTarget(
    targetX: number,
    targetY: number,
    widget: { width?: number; height?: number },
    parent: { width?: number; height?: number },
    parentAbsX: number,
    parentAbsY: number,
    renderScaleX: number,
    renderScaleY: number,
): { x: number; y: number } {
    const widgetW = (widget.width ?? 0) * renderScaleX;
    const widgetH = (widget.height ?? 0) * renderScaleY;
    const parentW = (parent.width ?? 0) * renderScaleX;
    const parentH = (parent.height ?? 0) * renderScaleY;
    let x = targetX;
    let y = targetY;
    if (x < parentAbsX) x = parentAbsX;
    if (x + widgetW > parentAbsX + parentW) x = parentAbsX + parentW - widgetW;
    if (y < parentAbsY) y = parentAbsY;
    if (y + widgetH > parentAbsY + parentH) y = parentAbsY + parentH - widgetH;
    return { x, y };
}

/** Sets draggedOnWidget: the topmost widget under the cursor that can take the dragged one. */
export function updateDropTarget(
    frame: WidgetInputFrame,
    widgetManager: WidgetManager,
    widgetInteraction: WidgetInteractionController,
): void {
    const { mx, my } = frame;
    widgetInteraction.lastDragHitX = mx;
    widgetInteraction.lastDragHitY = my;
    widgetInteraction.dropCancelled = false;
    widgetInteraction.draggedOnWidget = findDropTarget(
        frame.allRoots,
        mx,
        my,
        frame.visibleMap,
        frame.getStaticChildren,
        (widget: any) => (widgetManager?.getWidgetFlags?.(widget) ?? widget?.flags ?? 0) | 0,
        widgetInteraction.clickedWidget.uid,
        frame.getInterfaceParentRoots,
    );
}

export function processWidgetDragInput(
    deps: WidgetInputControllerDeps,
    frame: WidgetInputFrame,
    widgetManager: WidgetManager,
    widgetInteraction: WidgetInteractionController,
    isHolding: boolean,
): void {
    const { mx, my } = frame;
    // Drag handling - drag only initiates for widgets with drag capability
    if (widgetInteraction.clickedWidget && isHolding && widgetInteraction.isWidgetDraggable(widgetInteraction.clickedWidget)) {
        // OSRS counts drag dead time in 20ms client cycles, not render frames; counting
        // frames made the dead time ~40ms at 144Hz and turned fast clicks into drags.
        // The native timer ticks before it is tested, in the cycle of the press too, so that
        // cycle already counts as one.
        widgetInteraction.widgetDragDuration =
            ((deps.getTransmitCycles().cycleCntr | 0) - widgetInteraction.dragClickCycle + 1) | 0;

        // Check for drag initiation if not yet dragging
        if (!widgetInteraction.isDraggingWidget) {
            // Dead zone is in logical UI pixels; mouse coords are canvas buffer pixels.
            const [renderScaleX, renderScaleY] = widgetInteraction.getUiRenderScale();
            let dx = (mx - widgetInteraction.dragClickX) / renderScaleX;
            let dy = (my - widgetInteraction.dragClickY) / renderScaleY;
            // Natively the dead zone is measured on where the widget would be drawn, held
            // inside its drag parent: moving the cursor where the widget cannot follow (a
            // scrollbar handle sideways, an item already at its parent's edge) starts no drag.
            const held: any = widgetInteraction.clickedWidget;
            if (!widgetInteraction.clickedWidgetParent) {
                widgetInteraction.clickedWidgetParent = widgetInteraction.resolveClickedWidgetParent(held);
            }
            const dragParent: any = widgetInteraction.clickedWidgetParent;
            if (dragParent && held._absX !== undefined && held._absY !== undefined &&
                dragParent._absX !== undefined && dragParent._absY !== undefined) {
                const target = clampDragTarget(
                    mx - widgetInteraction.clickedWidgetX,
                    my - widgetInteraction.clickedWidgetY,
                    held, dragParent, dragParent._absX, dragParent._absY, renderScaleX, renderScaleY,
                );
                dx = (target.x - held._absX) / renderScaleX;
                dy = (target.y - held._absY) / renderScaleY;
            }
            const dist = Math.max(Math.abs(dx), Math.abs(dy));
            const zone = widgetInteraction.clickedWidget.dragZoneSize ?? 0;
            let threshold = widgetInteraction.clickedWidget.dragThreshold ?? 0;
            const heldItemId = (widgetInteraction.clickedWidget as { itemId?: number }).itemId;
            if (typeof heldItemId === "number" && (heldItemId | 0) >= 0) {
                const varManager = deps.getVarManager?.();
                const codes: number[] = frame.input?.keyDownCodes ?? deps.getInputManager?.()?.keyDownCodes ?? [];
                threshold = Math.max(threshold, deps.getItemDragDelay?.(codes) ?? 0);
                const fromSetting = varManager
                    ? antiDragHoldCycles(
                        varManager.getVarbit(VARBIT_ANTIDRAG_ENABLED) | 0,
                        varManager.getVarbit(VARBIT_ANTIDRAG_DELAY) | 0,
                        varManager.getVarbit(VARBIT_ANTIDRAG_KEY) | 0,
                        varManager.getVarbit(VARBIT_ANTIDRAG_DISABLEKEY) | 0,
                        (code) => codes.includes(code),
                    )
                    : (clientDisplayState.antiDrag | 0);
                // While the hold is on, a script's setantidrag counts too. While it is off, a stale
                // store must not keep the long wait: the toggle and the disable key apply at once.
                if (fromSetting > 0) threshold = Math.max(threshold, fromSetting, clientDisplayState.antiDrag | 0);
            }

            if (widgetInteraction.widgetDragDuration > threshold && dist > zone) {
                if (!widgetInteraction.isDraggingWidget) haptic(HapticEvent.DRAG);
                widgetInteraction.isDraggingWidget = true;
                // A new drag owes one cycle, not the cycles since this widget was last dragged.
                (widgetInteraction.clickedWidget as any)._lastDragEventCycle = undefined;
                widgetInteraction.dragSourceWidget = widgetInteraction.clickedWidget;

                // Initialize offsets if needed (matches old logic)
                if ((widgetInteraction.clickedWidget as any)._dragPickupOffsetX === undefined) {
                    (widgetInteraction.clickedWidget as any)._dragPickupOffsetX =
                        widgetInteraction.dragClickX - (widgetInteraction.clickedWidget._absX ?? 0);
                }
                if ((widgetInteraction.clickedWidget as any)._dragPickupOffsetY === undefined) {
                    (widgetInteraction.clickedWidget as any)._dragPickupOffsetY =
                        widgetInteraction.dragClickY - (widgetInteraction.clickedWidget._absY ?? 0);
                }

                // clickedWidgetParent defines clamp/coordinate space.
                // Ensure it's resolved before we cache absolute coordinates for drag math.
                if (!widgetInteraction.clickedWidgetParent) {
                    widgetInteraction.clickedWidgetParent = widgetInteraction.resolveClickedWidgetParent(
                        widgetInteraction.clickedWidget,
                    );
                }
                const renderArea = widgetInteraction.clickedWidgetParent ?? widgetInteraction.clickedWidget;
                // Cache absolute position of clickedWidgetParent for coord calculations
                let renderAreaAbsX: number;
                let renderAreaAbsY: number;
                if (renderArea._absX !== undefined && renderArea._absY !== undefined) {
                    renderAreaAbsX = renderArea._absX;
                    renderAreaAbsY = renderArea._absY;
                } else if (
                    widgetInteraction.clickedWidget._absX !== undefined &&
                    widgetInteraction.clickedWidget._absY !== undefined
                ) {
                    // Derive parent's absolute position from the child's absolute position
                    renderAreaAbsX = widgetInteraction.clickedWidget._absX - (widgetInteraction.clickedWidget.x ?? 0);
                    renderAreaAbsY = widgetInteraction.clickedWidget._absY - (widgetInteraction.clickedWidget.y ?? 0);
                } else {
                    renderAreaAbsX = renderArea.x ?? 0;
                    renderAreaAbsY = renderArea.y ?? 0;
                }
                widgetInteraction.dragRenderAreaAbsX = renderAreaAbsX;
                widgetInteraction.dragRenderAreaAbsY = renderAreaAbsY;
            }
        }

        // Execute onDrag if dragging is active
        if (widgetInteraction.isDraggingWidget) {
            const w = widgetInteraction.clickedWidget;
            // UI input can run more often than the native 20 ms client cycle.
            const cycle = deps.getTransmitCycles().cycleCntr | 0;
            const dragCycles = cyclesSince((w as any)._lastDragEventCycle ?? -1, cycle);
            const dragEventDue = dragCycles > 0;
            if (dragEventDue) (w as any)._lastDragEventCycle = cycle;

            // clickedWidgetParent defines clamp/coordinate space.
            // If null, widget can be dragged freely without clamping (like bank items).
            if (!widgetInteraction.clickedWidgetParent) {
                widgetInteraction.clickedWidgetParent = widgetInteraction.resolveClickedWidgetParent(w);
            }
            const renderArea = widgetInteraction.clickedWidgetParent;
            const hasExplicitDragParent = renderArea !== null;


            // UI render scale: maps logical widget coordinates to canvas pixel coordinates.
            // All absolute positions (_absX/_absY, mouse coords) are in pixel space,
            // but widget dimensions (width/height) and CS2 script coordinates are in
            // logical space. We need the scale to convert between them.
            const [renderScaleX, renderScaleY] = widgetInteraction.getUiRenderScale();

            // Calculate target absolute position (Mouse - Offset)
            let targetAbsX = mx - widgetInteraction.clickedWidgetX;
            let targetAbsY = my - widgetInteraction.clickedWidgetY;

            // Only clamp to parent bounds if there's an explicit drag parent
            // Widgets without explicit drag parent (like bank items) can drag freely
            let parentAbsX = 0;
            let parentAbsY = 0;
            let parentScrollX = 0;
            let parentScrollY = 0;

            if (hasExplicitDragParent) {
                parentAbsX = renderArea._absX ?? widgetInteraction.dragRenderAreaAbsX ?? 0;
                parentAbsY = renderArea._absY ?? widgetInteraction.dragRenderAreaAbsY ?? 0;
                parentScrollX = renderArea.scrollX ?? 0;
                parentScrollY = renderArea.scrollY ?? 0;

                // Clamp to parent bounds (only when explicit drag parent is set)
                // parentAbsX/Y are in pixel space; widget dimensions are logical so
                // scale them to pixel space for consistent clamping.
                const target = clampDragTarget(
                    targetAbsX, targetAbsY, w, renderArea, parentAbsX, parentAbsY, renderScaleX, renderScaleY,
                );
                targetAbsX = target.x;
                targetAbsY = target.y;
            }

            // Calculate visual position relative to the widget's ACTUAL RENDER PARENT
            // The drag render area (used for clamping and script coords) may be different
            // from the widget's parent (e.g., scrollbar dragger clamps to track but renders
            // as a child of the scrollbar container).
            //
            // OSRS uses the clamped absolute position directly for rendering.
            // Our renderer does: finalPos = parentOffset + visualPos
            // So we need visualPos relative to the actual parent, not the drag render area.
            let actualParent =
                w.parentUid !== undefined && w.parentUid !== -1
                    ? widgetManager.getWidgetByUid(w.parentUid)
                    : null;

            // Get the actual parent's absolute position (or fallback to drag render area)
            const actualParentAbsX = actualParent?._absX ?? parentAbsX;
            const actualParentAbsY = actualParent?._absY ?? parentAbsY;

            // Visual position is relative to actual parent (for renderer)
            const visualPosX = targetAbsX - actualParentAbsX;
            const visualPosY = targetAbsY - actualParentAbsY;

            // Script coordinates for CS2 event_mousex/event_mousey.
            // Position within the drag render area plus its scroll offset.
            //
            // For widgets without explicit drag parent (like bank items),
            // use the actual parent's position for script coordinates. The script
            // (e.g., bankmain_dragscroll) subtracts if_gety(container) which returns
            // position relative to parent, so event_mousey must also be relative to
            // the same coordinate space.
            //
            // The pixel-space difference is divided by renderScale to convert to logical
            // widget coordinates, which is what CS2 scripts expect. Scroll offsets are
            // already in logical space.
            const scriptParentAbsX = hasExplicitDragParent ? parentAbsX : actualParentAbsX;
            const scriptParentAbsY = hasExplicitDragParent ? parentAbsY : actualParentAbsY;
            const scriptParentScrollX = hasExplicitDragParent
                ? parentScrollX
                : (actualParent?.scrollX ?? 0);
            const scriptParentScrollY = hasExplicitDragParent
                ? parentScrollY
                : (actualParent?.scrollY ?? 0);
            const scriptX =
                ((targetAbsX - scriptParentAbsX) / renderScaleX + scriptParentScrollX) | 0;
            const scriptY =
                ((targetAbsY - scriptParentAbsY) / renderScaleY + scriptParentScrollY) | 0;

            // Store visual position for renderer to use
            // The widget's actual .x/.y stays unchanged until dragComplete
            // Visual position is parent-relative (no scroll) so renderer can do: ox + visualX
            //
            // Note: In Java client, dragRenderBehaviour (isScrollBar) only affects whether
            // the widget is rendered semi-transparent. All dragged widgets follow the cursor.
            // dragRenderBehaviour values:
            //   0 = hide during drag (but we still want to track position)
            //   1 = follow cursor (scrollbar style, opaque)
            //   other = follow cursor with transparency (inventory item style)
            //
            // We always set the visual position - the renderer decides visibility/transparency
            // Also store absolute position for deferred rendering (avoids scroll offset issues)
            (w as any)._dragAbsX = targetAbsX;
            (w as any)._dragAbsY = targetAbsY;

            // Store visual position in LOGICAL (widget-layout) coordinates so it uses
            // the same coordinate space as CS2 script positions (event_mousey, cc_setposition).
            //
            // When the drag parent differs from the actual parent (e.g.,
            // scrollbar dragger clamped to track but parented to container), scriptY and
            // the naive logicalVisualY are truncated independently from different reference
            // points. At fractional pixel offsets this causes ±1 logical pixel misalignment
            // between the dragged widget and script-positioned siblings (cap sprites).
            // Fix: derive logicalVisualY from scriptY + the drag parent's logical offset
            // from the actual parent, sharing one truncation point.
            let logicalVisualX: number;
            let logicalVisualY: number;
            if (hasExplicitDragParent && actualParent && renderArea !== actualParent) {
                const scriptParentLogicalY = (renderArea as any)?._absLogicalY ?? 0;
                const actualParentLogicalY = (actualParent as any)?._absLogicalY ?? 0;
                const scriptParentLogicalX = (renderArea as any)?._absLogicalX ?? 0;
                const actualParentLogicalX = (actualParent as any)?._absLogicalX ?? 0;
                logicalVisualX =
                    scriptX -
                    scriptParentScrollX +
                    (scriptParentLogicalX - actualParentLogicalX);
                logicalVisualY =
                    scriptY -
                    scriptParentScrollY +
                    (scriptParentLogicalY - actualParentLogicalY);
            } else {
                logicalVisualX = (visualPosX / renderScaleX) | 0;
                logicalVisualY = (visualPosY / renderScaleY) | 0;
            }

            // PERF: Only invalidate render if position actually changed
            const prevVisualX = (w as any)._dragVisualX;
            const prevVisualY = (w as any)._dragVisualY;
            const positionChanged =
                prevVisualX !== logicalVisualX || prevVisualY !== logicalVisualY;

            (w as any)._dragVisualX = logicalVisualX;
            (w as any)._dragVisualY = logicalVisualY;
            (w as any)._isDragActive = true;

            // dragged widget is invalidated every tick during drag (FaceNormal.invalidateWidget).
            // Our overlay renderer uses dirty-region tracking, so force a redraw while the cursor moves.
            // PERF: Only invalidate when position has actually changed
            if (positionChanged) {
                try {
                    widgetManager?.invalidateWidgetRender?.(w);
                } catch {}
            }

            // Looked up again each client cycle, not only as the cursor moves: a list that scrolls
            // under a cursor held still puts another row beneath it.
            if (dragEventDue || mx !== widgetInteraction.lastDragHitX || my !== widgetInteraction.lastDragHitY) {
                updateDropTarget(frame, widgetManager, widgetInteraction);
            }

            if (dragEventDue) {
                for (const listener of WidgetInteractionController.dragListeners) listener({ released: false });
            }

            const dragCtx: Partial<ScriptEvent> = {
                mouseX: scriptX,
                mouseY: scriptY,
            };
            widgetInteraction.dragScriptX = scriptX;
            widgetInteraction.dragScriptY = scriptY;

            // Once per client cycle, as natively: the bank scrolls from this script while an item
            // is held near its edge, and per frame it scrolled faster the higher the frame rate.
            // A slow frame makes up the cycles it spans.
            for (let i = 0; i < dragCycles && widgetInteraction.clickedWidget === w; i++) {
                if (w.eventHandlers?.onDrag) {
                    deps.getCs2Vm().invokeEventHandler(w, "onDrag", dragCtx);
                } else if (w.onDrag) {
                    deps.executeScriptListener(w, w.onDrag, dragCtx);
                }
            }
        }
    }
}
