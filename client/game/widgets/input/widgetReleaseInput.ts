import { clickMenuEntry } from "../../../ui/menu/menuEvents";
import { sendWidgetDrag } from "../../../network/ServerConnection";
import type { ScriptEvent } from "../../../rs/cs2/Cs2Vm";
import { jsListeners } from "../../../widgets/custom/dynamicWidgets";
import type { WidgetManager } from "../../../widgets/WidgetManager";
import type { InputManager } from "../../InputManager";
import { WidgetInteractionController } from "../WidgetInteractionController";
import { resolveDynamicWidgetParentId } from "../widgetActionPayload";
import { updateDropTarget } from "./widgetDragInput";
import type { WidgetInputControllerDeps, WidgetInputFrame } from "./widgetInputTypes";

function resolveInventoryDropTargetSlot(
    widgetManager: WidgetManager,
    dragTarget: any,
    mouseX: number,
    mouseY: number,
): number | undefined {
    const targetSlotFromWidget = dragTarget?.childIndex;
    const targetGroupId = dragTarget ? (dragTarget.uid >>> 16) & 0xffff : -1;
    if (
        typeof targetSlotFromWidget === "number" &&
        targetGroupId === 149 &&
        targetSlotFromWidget >= 0 &&
        targetSlotFromWidget < 28
    ) {
        return targetSlotFromWidget | 0;
    }

    // Fallback for inventory layouts whose dynamic slot widget was not present
    // in the drag hit result.
    const inventoryContainer = widgetManager.getWidgetByUid(9764864); // 149 << 16
    const firstSlot = inventoryContainer?.children?.[0];
    if (
        !inventoryContainer ||
        !firstSlot ||
        inventoryContainer._absX === undefined ||
        inventoryContainer._absY === undefined
    ) {
        return undefined;
    }

    const gridOriginX = inventoryContainer._absX + (firstSlot.x || 0);
    const gridOriginY = inventoryContainer._absY + (firstSlot.y || 0);
    const col = Math.floor((mouseX - gridOriginX) / 42); // 36px slot + 6px gap
    const row = Math.floor((mouseY - gridOriginY) / 36); // 32px slot + 4px gap
    if (col < 0 || col >= 4 || row < 0 || row >= 7) {
        return undefined;
    }
    return row * 4 + col;
}

/**
 * Saves the left-click action of a widget picked up by this press, for the release to run.
 */
export function storePickupAction(
    widgetInteraction: WidgetInteractionController,
    getPrimaryWidgetAction: (w: any) => import("./widgetPrimaryAction").PrimaryWidgetAction,
): void {
    widgetInteraction.pickupAction = null;
    const pressed = widgetInteraction.clickedWidget;
    if (!pressed || !widgetInteraction.isWidgetDraggable(pressed)) return;
    const widget = widgetInteraction.dragPassThroughWidget ?? pressed;
    widgetInteraction.pickupAction = { widget, action: getPrimaryWidgetAction(widget) };
}

/**
 * The widget now in the place of `widget`, which a script may have rebuilt, its layers included; null
 * when it or its interface is gone. A child is known by its static component and child index.
 */
function currentWidgetFor(widgetManager: WidgetManager, widget: any): any | null {
    const registered = widgetManager.getWidgetByUid(widget.uid);
    if (registered === widget) return widget;
    if ((widget.fileId | 0) !== -1) return registered ?? null;
    const component = widgetManager.getWidgetByUid(resolveDynamicWidgetParentId(widgetManager, widget) ?? -1);
    return (component && widgetManager.findComponentChild(component, widget.childIndex)) ?? null;
}

/**
 * A picked-up widget that is no longer drawn before its drag started (an F-key hid its tab, a
 * script rebuilt it) runs the action saved at the press at once, the button still down or not.
 * Natively handleDrag does so, and finds the widget again by its id and slot: with its interface
 * closed nothing runs, while an emptied inventory slot, only hidden, still sends the item pressed
 * for the server to refuse. It acts even where a release would open the menu (`opensMenu`).
 * Dropping the press here lost the Wield of a quick Wield, F1 (#11357).
 */
export function runHiddenPickupAction(
    deps: Pick<WidgetInputControllerDeps, "handleWidgetAction">,
    input: Pick<InputManager, "isTouch" | "touchPressMoved">,
    widgetManager: WidgetManager,
    widgetInteraction: WidgetInteractionController,
): void {
    const { clickedWidget: held, pickupAction: pickup } = widgetInteraction;
    if (!held || !pickup || widgetInteraction.isDraggingWidget) return;
    if (!widgetInteraction.isWidgetInteractionStale(held)) return;
    // A moved finger presses anything but an item only to drag it (processWidgetReleaseInput).
    const isSwipe = input.isTouch && input.touchPressMoved && !(held.itemId >= 0);
    const { option, target, slot, itemId, opIndex, opSubIndex, entry, removed } = pickup.action;
    const widget = currentWidgetFor(widgetManager, pickup.widget);
    if (widget && !isSwipe) {
        clickMenuEntry(entry, () => !removed && deps.handleWidgetAction({
            widget,
            option,
            target,
            source: "primary",
            pressEnded: true,
            cursorX: (widgetInteraction.clickedWidgetX / (held._absScaleX ?? 1)) | 0,
            cursorY: (widgetInteraction.clickedWidgetY / (held._absScaleY ?? 1)) | 0,
            slot,
            itemId,
            opIndex,
            opSubIndex,
        }));
    }
    widgetInteraction.clearWidgetInteractionState();
}

export function processWidgetReleaseInput(
    deps: WidgetInputControllerDeps,
    frame: WidgetInputFrame,
    widgetManager: WidgetManager,
    widgetInteraction: WidgetInteractionController,
    getPrimaryWidgetAction: (w: any) => import("./widgetPrimaryAction").PrimaryWidgetAction,
    isHolding: boolean,
): void {
    const { mx, my } = frame;
    // Release
    if (widgetInteraction.clickedWidget && !isHolding) {
        // OSRS: a release before the drag has started (inside its dead time) is a click, even
        // if the mouse already moved on - which is how fast dropping works.
        // Drag complete
        if (widgetInteraction.isDraggingWidget) {
            const w = widgetInteraction.clickedWidget;
            // The cursor may have moved, or the list scrolled, since the last drag frame. A lost
            // cursor (-1, -1: the game lost focus) keeps the last target.
            if (mx !== -1 || my !== -1) updateDropTarget(frame, widgetManager, widgetInteraction);
            for (const listener of WidgetInteractionController.dragListeners) listener({ released: true });
            const dragTarget = widgetInteraction.draggedOnWidget;
            // Ensure clickedWidgetParent is resolved for final clamp/coords.
            if (!widgetInteraction.clickedWidgetParent) {
                widgetInteraction.clickedWidgetParent =
                    widgetInteraction.resolveClickedWidgetParent(w);
            }
            const renderArea = widgetInteraction.clickedWidgetParent;
            const hasExplicitDragParent = renderArea !== null;

            const widgetWidth = w.width ?? 0;
            const widgetHeight = w.height ?? 0;
            const [renderScaleX, renderScaleY] = widgetInteraction.getUiRenderScale();

            let targetAbsX = mx - widgetInteraction.clickedWidgetX;
            let targetAbsY = my - widgetInteraction.clickedWidgetY;

            // Only clamp to parent bounds if there's an explicit drag parent
            let parentAbsX = 0;
            let parentAbsY = 0;
            let parentScrollX = 0;
            let parentScrollY = 0;

            if (hasExplicitDragParent) {
                parentAbsX = renderArea._absX ?? widgetInteraction.dragRenderAreaAbsX ?? 0;
                parentAbsY = renderArea._absY ?? widgetInteraction.dragRenderAreaAbsY ?? 0;
                const parentWidth = renderArea.width ?? 0;
                const parentHeight = renderArea.height ?? 0;
                parentScrollX = renderArea.scrollX ?? 0;
                parentScrollY = renderArea.scrollY ?? 0;

                // Scale logical dimensions to pixel space for consistent clamping
                const widgetPixelW = widgetWidth * renderScaleX;
                const widgetPixelH = widgetHeight * renderScaleY;
                const parentPixelW = parentWidth * renderScaleX;
                const parentPixelH = parentHeight * renderScaleY;
                if (targetAbsX < parentAbsX) targetAbsX = parentAbsX;
                if (targetAbsX + widgetPixelW > parentAbsX + parentPixelW)
                    targetAbsX = parentAbsX + parentPixelW - widgetPixelW;
                if (targetAbsY < parentAbsY) targetAbsY = parentAbsY;
                if (targetAbsY + widgetPixelH > parentAbsY + parentPixelH)
                    targetAbsY = parentAbsY + parentPixelH - widgetPixelH;
            }

            // Convert pixel-space difference to logical coordinates for CS2 scripts
            const scriptX = ((targetAbsX - parentAbsX) / renderScaleX + parentScrollX) | 0;
            const scriptY = ((targetAbsY - parentAbsY) / renderScaleY + parentScrollY) | 0;

            const dragCompleteCtx: Partial<ScriptEvent> = {
                mouseX: scriptX,
                mouseY: scriptY,
                dragTarget,
            };

            const sourceGroupId = (w.uid >>> 16) & 0xffff;
            const sourceSlot = (w as any).childIndex ?? -1;
            const inventorySlotOf = (target: any) =>
                sourceGroupId === 149 && sourceSlot >= 0 && !widgetInteraction.dropCancelled
                    ? resolveInventoryDropTargetSlot(widgetManager, target, mx, my)
                    : undefined;
            let inventoryTargetSlot = inventorySlotOf(dragTarget);

            // The drag-complete script may swap the two widgets' items on screen
            // (the bank does), so read what was dragged onto what beforehand.
            const sourceItemId = (w as any).itemId ?? -1;
            let targetItemId = (dragTarget as any)?.itemId ?? -1;

            // RuneLite's JavaScriptCallback drag-complete listener replaces the widget's script.
            const jsDragComplete = jsListeners(w)?.onDragComplete;
            if (jsDragComplete) {
                try {
                    jsDragComplete({ source: w, target: dragTarget ?? null });
                } catch (error) {
                    console.warn("[widgets] drag complete listener failed", error);
                }
            } else {
                deps.getCs2Vm().invokeEventHandler(w, "onDragComplete", dragCompleteCtx);
            }
            // A listener may have cancelled the drop, or moved it to another widget (RuneLite's
            // setDraggedOnWidget).
            const dropTarget = widgetInteraction.draggedOnWidget;
            if (widgetInteraction.dropCancelled || (dropTarget && dropTarget !== dragTarget)) {
                inventoryTargetSlot = inventorySlotOf(dropTarget);
                targetItemId = dropTarget?.itemId ?? -1;
            }

            // Native drag-complete scripts read and swap the original widget
            // contents. Publish the predicted inventory only after they finish.
            if (inventoryTargetSlot !== undefined && inventoryTargetSlot !== sourceSlot) {
                deps.handleInventorySlotMove(sourceSlot, inventoryTargetSlot);
            }

            // End the visual drag after the optimistic state mutation. This invalidates
            // the dragged root with the slot model already in its predicted final state.
            widgetInteraction.clearDragWidgetVisualState(w);
            widgetInteraction.dragSourceWidget = null;
            widgetInteraction.isDraggingWidget = false;
            widgetInteraction.clickedWidget = null;

            const pluginHandled =
                dropTarget != null && deps.handlePluginWidgetDrag?.(w, dropTarget) === true;

            if (sourceGroupId !== 149 && dropTarget != null && !pluginHandled) {
                // Non-inventory drag-drop - send IF_BUTTOND packet
                // For dynamically created children (fileId === -1),
                // send the PARENT container's UID, not the child's own UID.
                // The childIndex is the slot within the container.
                const resolvedSourceParent =
                    (w as any).fileId === -1
                        ? resolveDynamicWidgetParentId(widgetManager, w)
                        : undefined;
                const resolvedTargetParent =
                    dropTarget.fileId === -1
                        ? resolveDynamicWidgetParentId(widgetManager, dropTarget)
                        : undefined;
                const sourceWidgetId =
                    (w as any).fileId === -1 ? (resolvedSourceParent ?? w.uid) : w.uid;
                const targetWidgetId =
                    dropTarget.fileId === -1
                        ? (resolvedTargetParent ?? dropTarget.uid)
                        : dropTarget.uid;

                const targetSlot = dropTarget.childIndex ?? -1;

                // Send IF_BUTTOND packet for widget drag operations (bank, etc.)
                sendWidgetDrag(
                    sourceWidgetId,
                    sourceSlot,
                    sourceItemId,
                    targetWidgetId,
                    targetSlot,
                    targetItemId,
                );
            }

            // Clear deferred action - drag completed so we don't want the "Use" action
            widgetInteraction.deferredWidgetAction = null;
            widgetInteraction.dragPassThroughWidget = null;

            widgetInteraction.draggedOnWidget = null;
            widgetInteraction.clickedWidgetParent = null;
            delete widgetInteraction.dragRenderAreaAbsX;
            delete widgetInteraction.dragRenderAreaAbsY;
        } else if (frame.input?.isTouch && frame.input.touchPressMoved && !(widgetInteraction.clickedWidget.itemId >= 0)) {
            // A finger presses these only once it has moved, so this was a swipe too quick for the
            // widget's dead time (a bank tab's), not a click.
        } else {
            // Mouse button released without dragging - fire onClick (for draggable widgets) and onRelease
            const widget = widgetInteraction.clickedWidget;
            const eventScaleX = widget._absScaleX ?? 1;
            const eventScaleY = widget._absScaleY ?? 1;
            const releaseCtx: Partial<ScriptEvent> = {
                mouseX: ((mx - (widget._absX ?? widget.x ?? 0)) / eventScaleX) | 0,
                mouseY: ((my - (widget._absY ?? widget.y ?? 0)) / eventScaleY) | 0,
                opIndex: 1,
            };

            // For draggable widgets, onClick fires on release (not mousedown)
            // Check if this was a draggable widget that we deferred onClick for
            if (widgetInteraction.isWidgetDraggable(widgetInteraction.clickedWidget)) {
                // A script-draggable item with no op of its own runs the op of the widget beneath it.
                const actionWidget = widgetInteraction.dragPassThroughWidget ?? widgetInteraction.clickedWidget;
                widgetInteraction.dragPassThroughWidget = null;
                // The action saved at the press, as natively; worked out now only if none was.
                const pickup = widgetInteraction.pickupAction;
                widgetInteraction.pickupAction = null;
                const { option, target, slot, itemId, opIndex, opSubIndex, opensMenu, entry, removed } =
                    pickup && pickup.widget === actionWidget ? pickup.action : getPrimaryWidgetAction(actionWidget);
                if (opensMenu && deps.openWidgetMenuAt) {
                    // A draggable widget's click waits for the release; the menu opens where it was pressed.
                    const pressX = (widget._absX ?? 0) + widgetInteraction.clickedWidgetX;
                    const pressY = (widget._absY ?? 0) + widgetInteraction.clickedWidgetY;
                    widgetInteraction.clearWidgetInteractionState();
                    deps.openWidgetMenuAt(pressX, pressY);
                    return;
                }
                clickMenuEntry(entry, () => !removed && deps.handleWidgetAction({
                    widget: actionWidget,
                    option,
                    target,
                    source: "primary",
                    cursorX: releaseCtx.mouseX,
                    cursorY: releaseCtx.mouseY,
                    slot,
                    itemId,
                    opIndex,
                    opSubIndex,
                }));
            }

            // Fire onRelease, unless the press already ended when the cursor slid off the widget.
            const pressEnded = (widget as any)._pressEnded === true;
            delete (widget as any)._pressEnded;
            // A widget picked up for a drag (one with a drag parent) was never "clicked" in the
            // OSRS sense, so it has no release script to run.
            const pickedUp = widgetInteraction.resolveClickedWidgetParent?.(widget) != null;
            if (pressEnded || pickedUp) {
                // nothing to release
            } else if (widgetInteraction.clickedWidget.eventHandlers?.onRelease) {
                deps.getCs2Vm().invokeEventHandler(
                    widgetInteraction.clickedWidget,
                    "onRelease",
                    releaseCtx,
                );
            } else if (widgetInteraction.clickedWidget.onRelease) {
                deps.executeScriptListener(
                    widgetInteraction.clickedWidget,
                    widgetInteraction.clickedWidget.onRelease,
                    releaseCtx,
                );
            }
        }

        // A press-only widget the click passed through (a button's face) is released too.
        const pressed = widgetInteraction.pressedWidget;
        if (pressed && pressed !== widgetInteraction.clickedWidget) {
            const scaleX = pressed._absScaleX ?? 1;
            const scaleY = pressed._absScaleY ?? 1;
            const pressedCtx: Partial<ScriptEvent> = {
                mouseX: ((mx - (pressed._absX ?? pressed.x ?? 0)) / scaleX) | 0,
                mouseY: ((my - (pressed._absY ?? pressed.y ?? 0)) / scaleY) | 0,
                opIndex: 1,
            };
            if (pressed.eventHandlers?.onRelease) deps.getCs2Vm().invokeEventHandler(pressed, "onRelease", pressedCtx);
            else if (pressed.onRelease) deps.executeScriptListener(pressed, pressed.onRelease, pressedCtx);
        }

        // The release above already dispatched a click or a drag. Do not replay
        // an earlier deferred action, and always clear held-item visuals.
        widgetInteraction.clearWidgetInteractionState();
    }
}
